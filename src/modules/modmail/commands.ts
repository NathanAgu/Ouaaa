import {
  ChannelType,
  ContainerBuilder,
  MessageFlags,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ForumChannel,
  type Guild,
  type GuildForumTag,
} from 'discord.js';
import { Colors, editNotice, EPHEMERAL_V2, ephemeralNotice, NO_MENTIONS, notice, separator, text, V2 } from '../../ui.js';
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

const ephemeral = ephemeralNotice;

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  switch (i.options.getSubcommand()) {
    case 'setup':
      return setup(i);
    case 'config':
      return configure(i);
    case 'afficher':
      return void (await i.reply(configReply()));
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

/** Crée un forum privé (visible du staff via ses permissions) pour les tickets. */
export function createForum(guild: Guild) {
  return guild.channels.create({
    name: 'modmail',
    type: ChannelType.GuildForum,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [F.ViewChannel] },
      {
        id: guild.client.user.id,
        allow: [F.ViewChannel, F.SendMessages, F.SendMessagesInThreads, F.ManageThreads, F.EmbedLinks, F.AttachFiles],
      },
    ],
  });
}

/** Utilise ce forum pour les tickets, en créant les tags Ouvert / Fermé si besoin. */
export async function useForum(forum: ForumChannel): Promise<void> {
  const { open, closed } = await ensureTags(forum);
  config.update((c) => {
    c.forumChannelId = forum.id;
    c.openTagId = open.id;
    c.closedTagId = closed.id;
  });
}

async function setup(i: ChatInputCommandInteraction<'cached'>) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const forum = i.options.getChannel('forum', false, [ChannelType.GuildForum]) ?? (await createForum(i.guild));
  await useForum(forum);
  const role = i.options.getRole('role');
  if (role) config.update((c) => (c.pingRoleId = role.id));
  await i.editReply({
    components: [
      notice(
        `✅ Modmail configuré dans ${forum}.\n` +
          '-# 🟢 **Ouvert** : ticket actif, les nouveaux MP de l’utilisateur y sont ajoutés.\n' +
          '-# 🔴 **Fermé** (ou sans tag Ouvert) : le prochain MP ouvre un nouveau ticket.',
      ),
      configView(),
    ],
    flags: V2,
    allowedMentions: NO_MENTIONS,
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
  await i.reply(configReply('✅ Configuration mise à jour.'));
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
    await i.editReply(editNotice(`✅ Message envoyé à ${user}.\n-# Conversation : ${thread}`));
  } catch {
    await i.editReply(editNotice(`❌ Impossible d’envoyer le MP (MP probablement fermés).\n-# Ticket : ${thread}`));
  }
}

async function block(i: ChatInputCommandInteraction<'cached'>, blocked: boolean) {
  const user = i.options.getUser('membre', true);
  config.update((c) => {
    c.blocked = blocked ? [...new Set([...c.blocked, user.id])] : c.blocked.filter((id) => id !== user.id);
  });
  await i.reply(ephemeral(blocked ? `⛔ ${user} ne peut plus utiliser le modmail.` : `✅ ${user} peut de nouveau utiliser le modmail.`));
}

function configView(): ContainerBuilder {
  const c = config.get();
  const quote = (s: string) => s.slice(0, 800).replace(/^/gm, '> ');
  return new ContainerBuilder()
    .setAccentColor(c.forumChannelId ? Colors.primary : Colors.neutral)
    .addTextDisplayComponents(text('## 📨 Modmail'))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        [
          '### 📍 Tickets',
          `**Forum** : ${c.forumChannelId ? `<#${c.forumChannelId}>` : '*non configuré*'}`,
          `**Tags** : ${c.openTagId ? '🟢 Ouvert' : '*?*'} · ${c.closedTagId ? '🔴 Fermé' : '*?*'}`,
          `**Rôle mentionné** : ${c.pingRoleId ? `<@&${c.pingRoleId}>` : '*aucun*'}`,
          `**Tickets suivis** : ${Object.keys(tickets.get()).length}`,
        ].join('\n'),
      ),
      text(
        [
          '### 🛡️ Staff',
          `**Réponses anonymes** : ${c.anonymous ? '✅ Activé' : '❌ Désactivé'}`,
          `**Préfixe des notes internes** : ${c.notePrefix ? `\`${c.notePrefix}\`` : '*aucun*'}`,
          `**Utilisateurs bloqués** : ${c.blocked.length}`,
        ].join('\n'),
      ),
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(`### 💬 Message d’accueil\n${quote(c.greeting)}`),
      text(`### 🔒 Message de fermeture\n${quote(c.closeMessage)}`),
    );
}

function configReply(header?: string) {
  return {
    components: header ? [notice(header), configView()] : [configView()],
    flags: EPHEMERAL_V2,
    allowedMentions: NO_MENTIONS,
  };
}
