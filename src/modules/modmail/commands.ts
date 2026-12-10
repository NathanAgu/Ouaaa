import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ForumChannel,
  type Guild,
  type GuildForumTag,
} from 'discord.js';
import { editNotice, ephemeralNotice, error, info, success } from '../../ui.js';
import { config } from './store.js';
import { closeTicket, getForum, getOrCreateTicket, isOpen, isTicket, sendStaffMessage } from './tickets.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('modmail')
    .setDescription('Gestion du modmail')
    .setDefaultMemberPermissions(F.ManageThreads)
    // La configuration du module se fait via /config (voir config-section.ts).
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
    return void (await i.reply(ephemeral(error('Tu n’as pas la permission de fermer ce ticket.'))));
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

async function close(i: ChatInputCommandInteraction<'cached'> | ButtonInteraction<'cached'>, reason?: string) {
  const thread = i.channel;
  if (!thread?.isThread() || !isTicket(thread)) {
    return void (await i.reply(ephemeral(error('Cette commande s’utilise dans un ticket modmail.'))));
  }
  if (!isOpen(thread)) return void (await i.reply(ephemeral(info('Ce ticket est déjà fermé.'))));
  await i.reply(ephemeral(info('Fermeture du ticket…')));
  await closeTicket(thread, reason);
}

async function contact(i: ChatInputCommandInteraction<'cached'>) {
  const user = i.options.getUser('membre', true);
  const content = i.options.getString('message', true);
  if (user.bot) return void (await i.reply(ephemeral(error('Impossible de contacter un bot.'))));
  if (!getForum(i.guild)) return void (await i.reply(ephemeral(error('Le modmail n’est pas configuré (`/config`).'))));

  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const { thread } = await getOrCreateTicket(i.guild, user);
  try {
    await sendStaffMessage(thread, i.member, user, content);
    await i.editReply(editNotice(success(`Message envoyé à ${user}.`, `Conversation : ${thread}`)));
  } catch {
    await i.editReply(editNotice(error(`Impossible d’envoyer le MP à ${user}.`, `Ses MP sont probablement fermés · Ticket : ${thread}`)));
  }
}

async function block(i: ChatInputCommandInteraction<'cached'>, blocked: boolean) {
  const user = i.options.getUser('membre', true);
  config.update((c) => {
    c.blocked = blocked ? [...new Set([...c.blocked, user.id])] : c.blocked.filter((id) => id !== user.id);
  });
  await i.reply(ephemeral(success(blocked ? `${user} ne peut plus utiliser le modmail.` : `${user} peut de nouveau utiliser le modmail.`)));
}
