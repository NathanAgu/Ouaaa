import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ForumChannel,
  type GuildForumTag,
} from 'discord.js';
import { config, tickets } from './store.js';
import { closeTicket, getForum, getOrCreateTicket, isOpen, isTicket, sendStaffMessage } from './tickets.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('modmail')
    .setDescription('Gestion du modmail')
    .setDefaultMemberPermissions(F.ManageThreads)
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Définit le forum des tickets et crée les tags Ouvert / Fermé si besoin')
        .addChannelOption((o) =>
          o
            .setName('forum')
            .setDescription('Salon forum où créer les tickets (créé si non fourni)')
            .addChannelTypes(ChannelType.GuildForum),
        )
        .addRoleOption((o) => o.setName('role').setDescription('Rôle à mentionner à chaque nouveau ticket')),
    )
    .addSubcommand((s) =>
      s
        .setName('config')
        .setDescription('Modifie les réglages du modmail')
        .addBooleanOption((o) => o.setName('anonyme').setDescription('Signer les réponses « Équipe de … » au lieu du pseudo'))
        .addRoleOption((o) => o.setName('role').setDescription('Rôle à mentionner à chaque nouveau ticket'))
        .addBooleanOption((o) => o.setName('sans_role').setDescription('Ne plus mentionner de rôle'))
        .addStringOption((o) => o.setName('prefixe_note').setDescription('Préfixe des notes internes (non transmises)').setMaxLength(10))
        .addStringOption((o) => o.setName('message_accueil').setDescription('Message envoyé à l’ouverture d’un ticket').setMaxLength(1000))
        .addStringOption((o) => o.setName('message_fermeture').setDescription('Message envoyé à la fermeture').setMaxLength(1000)),
    )
    .addSubcommand((s) => s.setName('afficher').setDescription('Affiche la configuration actuelle'))
    .addSubcommand((s) =>
      s
        .setName('fermer')
        .setDescription('Ferme le ticket courant')
        .addStringOption((o) => o.setName('raison').setDescription('Raison communiquée à l’utilisateur').setMaxLength(1000)),
    )
    .addSubcommand((s) =>
      s
        .setName('contacter')
        .setDescription('Envoie un message à un membre (ouvre un ticket si besoin)')
        .addUserOption((o) => o.setName('membre').setDescription('Membre à contacter').setRequired(true))
        .addStringOption((o) => o.setName('message').setDescription('Message à envoyer').setRequired(true).setMaxLength(4000)),
    )
    .addSubcommand((s) =>
      s
        .setName('bloquer')
        .setDescription('Empêche un utilisateur d’utiliser le modmail')
        .addUserOption((o) => o.setName('membre').setDescription('Utilisateur').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('debloquer')
        .setDescription('Autorise de nouveau un utilisateur à utiliser le modmail')
        .addUserOption((o) => o.setName('membre').setDescription('Utilisateur').setRequired(true)),
    ),
];

export const commandNames = new Set(commands.map((c) => c.name));

const ephemeral = (content: string) => ({ content, flags: MessageFlags.Ephemeral } as const);

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  switch (i.options.getSubcommand()) {
    case 'setup':
      return setup(i);
    case 'config':
      return configure(i);
    case 'afficher':
      return void (await i.reply({ embeds: [configEmbed()], flags: MessageFlags.Ephemeral }));
    case 'fermer':
      return close(i, i.options.getString('raison') ?? undefined);
    case 'contacter':
      return contact(i);
    case 'bloquer':
    case 'debloquer':
      return block(i, i.options.getSubcommand() === 'bloquer');
  }
}

export async function handleCloseButton(i: ButtonInteraction<'cached'>): Promise<void> {
  if (!i.memberPermissions.has(F.ManageThreads)) {
    return void (await i.reply(ephemeral('❌ Tu n’as pas la permission de fermer ce ticket.')));
  }
  return close(i);
}

// ---------------------------------------------------------------------------

/** Trouve un tag par ID enregistré, sinon par nom ; le crée s'il n'existe pas. */
async function ensureTags(forum: ForumChannel): Promise<{ open: GuildForumTag; closed: GuildForumTag }> {
  const { openTagId, closedTagId } = config.get();
  const find = (id: string | null, name: string) =>
    forum.availableTags.find((t) => t.id === id) ??
    forum.availableTags.find((t) => t.name.toLowerCase() === name.toLowerCase());

  let open = find(openTagId, 'Ouvert');
  let closed = find(closedTagId, 'Fermé');

  if (!open || !closed) {
    const toAdd = [
      ...(open ? [] : [{ name: 'Ouvert', moderated: true, emoji: { id: null, name: '🟢' } }]),
      ...(closed ? [] : [{ name: 'Fermé', moderated: true, emoji: { id: null, name: '🔴' } }]),
    ];
    if (forum.availableTags.length + toAdd.length > 20) {
      throw new Error('Le forum a déjà trop de tags (20 max).');
    }
    const updated = await forum.setAvailableTags([...forum.availableTags, ...toAdd]);
    open = updated.availableTags.find((t) => t.name === 'Ouvert') ?? open;
    closed = updated.availableTags.find((t) => t.name === 'Fermé') ?? closed;
  }
  return { open: open!, closed: closed! };
}

async function setup(i: ChatInputCommandInteraction<'cached'>) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const forum =
    i.options.getChannel('forum', false, [ChannelType.GuildForum]) ??
    (await i.guild.channels.create({
      name: 'modmail',
      type: ChannelType.GuildForum,
      permissionOverwrites: [
        { id: i.guild.roles.everyone.id, deny: [F.ViewChannel] },
        { id: i.client.user.id, allow: [F.ViewChannel, F.SendMessages, F.SendMessagesInThreads, F.ManageThreads, F.EmbedLinks, F.AttachFiles] },
      ],
    }));

  const { open, closed } = await ensureTags(forum);
  const role = i.options.getRole('role');
  config.update((c) => {
    c.forumChannelId = forum.id;
    c.openTagId = open.id;
    c.closedTagId = closed.id;
    if (role) c.pingRoleId = role.id;
  });
  await i.editReply({
    content:
      `✅ Modmail configuré dans ${forum}.\n` +
      '-# Un ticket portant le tag **Ouvert** est actif : les nouveaux MP de l’utilisateur y sont ajoutés. ' +
      'Avec le tag **Fermé** (ou sans tag Ouvert), le prochain MP ouvre un nouveau ticket.',
    embeds: [configEmbed()],
  });
}

async function configure(i: ChatInputCommandInteraction<'cached'>) {
  const anonymous = i.options.getBoolean('anonyme');
  const role = i.options.getRole('role');
  const noRole = i.options.getBoolean('sans_role');
  const prefix = i.options.getString('prefixe_note');
  const greeting = i.options.getString('message_accueil');
  const closeMessage = i.options.getString('message_fermeture');

  config.update((c) => {
    if (anonymous !== null) c.anonymous = anonymous;
    if (role) c.pingRoleId = role.id;
    if (noRole) c.pingRoleId = null;
    if (prefix !== null) c.notePrefix = prefix;
    if (greeting !== null) c.greeting = greeting;
    if (closeMessage !== null) c.closeMessage = closeMessage;
  });
  await i.reply({ content: '✅ Configuration mise à jour.', embeds: [configEmbed()], flags: MessageFlags.Ephemeral });
}

async function close(i: ChatInputCommandInteraction<'cached'> | ButtonInteraction<'cached'>, reason?: string) {
  const thread = i.channel;
  if (!thread?.isThread() || !isTicket(thread)) {
    return void (await i.reply(ephemeral('❌ Cette commande s’utilise dans un ticket modmail.')));
  }
  if (!isOpen(thread)) return void (await i.reply(ephemeral('ℹ️ Ce ticket est déjà fermé.')));
  await i.reply(ephemeral('🔒 Fermeture du ticket…'));
  await closeTicket(thread, reason);
}

async function contact(i: ChatInputCommandInteraction<'cached'>) {
  const user = i.options.getUser('membre', true);
  const content = i.options.getString('message', true);
  if (user.bot) return void (await i.reply(ephemeral('❌ Impossible de contacter un bot.')));
  if (!getForum(i.guild)) return void (await i.reply(ephemeral('❌ Le modmail n’est pas configuré (`/modmail setup`).')));

  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const { thread } = await getOrCreateTicket(i.guild, user);
  try {
    await sendStaffMessage(thread, i.member, user, content);
    await i.editReply(`✅ Message envoyé. Conversation : ${thread}`);
  } catch {
    await i.editReply(`❌ Impossible d’envoyer le MP (MP probablement fermés). Ticket : ${thread}`);
  }
}

async function block(i: ChatInputCommandInteraction<'cached'>, blocked: boolean) {
  const user = i.options.getUser('membre', true);
  config.update((c) => {
    c.blocked = blocked ? [...new Set([...c.blocked, user.id])] : c.blocked.filter((id) => id !== user.id);
  });
  await i.reply(ephemeral(blocked ? `⛔ ${user} ne peut plus utiliser le modmail.` : `✅ ${user} peut de nouveau utiliser le modmail.`));
}

function configEmbed(): EmbedBuilder {
  const c = config.get();
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('📨 Modmail')
    .addFields(
      { name: 'Forum', value: c.forumChannelId ? `<#${c.forumChannelId}>` : '*non configuré*', inline: true },
      { name: 'Rôle mentionné', value: c.pingRoleId ? `<@&${c.pingRoleId}>` : '*aucun*', inline: true },
      { name: 'Réponses anonymes', value: c.anonymous ? '✅ Oui' : '❌ Non', inline: true },
      { name: 'Préfixe note interne', value: c.notePrefix ? `\`${c.notePrefix}\`` : '*aucun*', inline: true },
      { name: 'Utilisateurs bloqués', value: String(c.blocked.length), inline: true },
      { name: 'Tickets suivis', value: String(Object.keys(tickets.get()).length), inline: true },
      { name: 'Message d’accueil', value: c.greeting.slice(0, 1024) },
      { name: 'Message de fermeture', value: c.closeMessage.slice(0, 1024) },
    );
}
