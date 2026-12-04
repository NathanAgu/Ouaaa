import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  time,
  TimestampStyles,
  type AnyThreadChannel,
  type Attachment,
  type Collection,
  type ForumChannel,
  type Guild,
  type GuildMember,
  type Message,
  type User,
} from 'discord.js';
import { config, tickets } from './store.js';

const COLOR_USER = 0x57f287;
const COLOR_STAFF = 0x5865f2;
const COLOR_SYSTEM = 0x99aab5;

// ---------------------------------------------------------------------------
// Lecture d'état
// ---------------------------------------------------------------------------

export function getForum(guild: Guild): ForumChannel | null {
  const channel = guild.channels.cache.get(config.get().forumChannelId ?? '');
  return channel?.type === ChannelType.GuildForum ? channel : null;
}

export function isTicket(thread: { id: string; parentId: string | null }): boolean {
  return !!tickets.get()[thread.id] && thread.parentId === config.get().forumChannelId;
}

/** Un ticket est actif s'il porte le tag « ouvert » et pas le tag « fermé ». */
export function isOpen(thread: AnyThreadChannel): boolean {
  const { openTagId, closedTagId } = config.get();
  return !!openTagId && thread.appliedTags.includes(openTagId) && !(closedTagId && thread.appliedTags.includes(closedTagId));
}

/** Cherche le ticket actif le plus récent d'un utilisateur, en relisant les tags depuis Discord. */
export async function findOpenTicket(guild: Guild, userId: string): Promise<AnyThreadChannel | null> {
  const ids = Object.entries(tickets.get())
    .filter(([, t]) => t.userId === userId)
    .sort(([, a], [, b]) => b.openedAt - a.openedAt)
    .map(([id]) => id);

  for (const id of ids) {
    const thread = await guild.channels.fetch(id, { force: true }).catch(() => null);
    if (!thread) {
      // Thread supprimé : on oublie le ticket.
      tickets.update((d) => {
        delete d[id];
      });
      continue;
    }
    if (thread.isThread() && isTicket(thread) && isOpen(thread)) return thread;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

function files(attachments: Collection<string, Attachment>) {
  return attachments.map((a) => ({ attachment: a.url, name: a.name }));
}

function attachmentLinks(attachments: Collection<string, Attachment>): string {
  return attachments.map((a) => `[${a.name}](${a.url})`).join('\n');
}

/** Envoie avec les pièces jointes ré-uploadées, ou en liens si elles sont trop lourdes. */
async function sendWithAttachments(
  target: { send: (options: object) => Promise<Message> },
  embed: EmbedBuilder,
  attachments: Collection<string, Attachment>,
): Promise<Message> {
  if (!attachments.size) return target.send({ embeds: [embed] });
  try {
    return await target.send({ embeds: [embed], files: files(attachments) });
  } catch {
    embed.addFields({ name: 'Pièces jointes', value: attachmentLinks(attachments).slice(0, 1024) });
    return target.send({ embeds: [embed] });
  }
}

function systemEmbed(description: string) {
  return new EmbedBuilder().setColor(COLOR_SYSTEM).setDescription(description);
}

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------

async function createTicket(guild: Guild, user: User, member: GuildMember | null): Promise<AnyThreadChannel> {
  const forum = getForum(guild);
  const { openTagId, pingRoleId } = config.get();
  if (!forum || !openTagId) throw new Error('Modmail non configuré');

  const previous = Object.values(tickets.get()).filter((t) => t.userId === user.id).length;
  const info = new EmbedBuilder()
    .setColor(COLOR_SYSTEM)
    .setAuthor({ name: user.tag, iconURL: user.displayAvatarURL() })
    .setThumbnail(user.displayAvatarURL())
    .setDescription(`Nouveau ticket de ${user} \`${user.id}\``)
    .addFields(
      { name: 'Compte créé', value: time(user.createdAt, TimestampStyles.RelativeTime), inline: true },
      {
        name: 'Sur le serveur depuis',
        value: member?.joinedAt ? time(member.joinedAt, TimestampStyles.RelativeTime) : '*inconnu*',
        inline: true,
      },
      { name: 'Tickets précédents', value: String(previous), inline: true },
    )
    .setFooter({
      text: `Tout message ici est envoyé à l'utilisateur. Préfixe « ${config.get().notePrefix} » pour une note interne.`,
    });

  const closeButton = new ButtonBuilder()
    .setCustomId('mm:close')
    .setLabel('Fermer le ticket')
    .setEmoji('🔒')
    .setStyle(ButtonStyle.Danger);

  const thread = await forum.threads.create({
    name: `${user.username}`.slice(0, 100),
    appliedTags: [openTagId],
    message: {
      content: pingRoleId ? `<@&${pingRoleId}>` : undefined,
      embeds: [info],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(closeButton)],
      allowedMentions: { roles: pingRoleId ? [pingRoleId] : [] },
    },
    reason: `Ticket modmail de ${user.tag}`,
  });

  tickets.update((d) => {
    d[thread.id] = { userId: user.id, openedAt: Date.now() };
  });
  return thread;
}

/** Retourne le ticket actif de l'utilisateur, ou en crée un nouveau. */
export async function getOrCreateTicket(
  guild: Guild,
  user: User,
): Promise<{ thread: AnyThreadChannel; created: boolean }> {
  const existing = await findOpenTicket(guild, user.id);
  if (existing) {
    if (existing.archived) await existing.setArchived(false);
    return { thread: existing, created: false };
  }
  const member = await guild.members.fetch(user.id).catch(() => null);
  return { thread: await createTicket(guild, user, member), created: true };
}

// ---------------------------------------------------------------------------
// Relais
// ---------------------------------------------------------------------------

// Une file par utilisateur pour éviter de créer deux tickets si plusieurs DMs arrivent d'un coup.
const queues = new Map<string, Promise<unknown>>();

function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(task, task);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

/** DM d'un utilisateur → thread du ticket. */
export function relayFromUser(guild: Guild, message: Message): Promise<void> {
  return enqueue(message.author.id, async () => {
    const forum = getForum(guild);
    if (!forum) {
      await message.reply('❌ Le modmail n’est pas disponible pour le moment.');
      return;
    }
    const member = await guild.members.fetch(message.author.id).catch(() => null);
    if (!member) {
      await message.reply(`❌ Tu dois être membre de **${guild.name}** pour contacter l’équipe.`);
      return;
    }

    const { thread, created } = await getOrCreateTicket(guild, message.author);

    const embed = new EmbedBuilder()
      .setColor(COLOR_USER)
      .setAuthor({ name: message.author.tag, iconURL: message.author.displayAvatarURL() })
      .setFooter({ text: `ID : ${message.author.id}` })
      .setTimestamp(message.createdAt);
    if (message.content) embed.setDescription(message.content.slice(0, 4096));

    await sendWithAttachments(thread, embed, message.attachments);
    await message.react('✅').catch(() => {});
    if (created) await message.author.send({ embeds: [systemEmbed(config.get().greeting)] }).catch(() => {});
  });
}

/** Message du staff dans un thread de ticket → DM de l'utilisateur. */
export async function relayFromStaff(thread: AnyThreadChannel, message: Message<true>): Promise<void> {
  const { notePrefix, anonymous } = config.get();
  if (notePrefix && message.content.startsWith(notePrefix)) return; // note interne

  if (!isOpen(thread)) {
    await message.react('🔒').catch(() => {});
    return;
  }

  const ticket = tickets.get()[thread.id]!;
  const user = await message.client.users.fetch(ticket.userId).catch(() => null);
  if (!user) {
    await message.reply('❌ Utilisateur introuvable.');
    return;
  }

  const author = message.member ?? message.author;
  const embed = new EmbedBuilder()
    .setColor(COLOR_STAFF)
    .setAuthor(
      anonymous
        ? { name: `Équipe de ${thread.guild.name}`, iconURL: thread.guild.iconURL() ?? undefined }
        : { name: `${author.displayName} — Équipe de ${thread.guild.name}`, iconURL: author.displayAvatarURL() },
    )
    .setTimestamp(message.createdAt);
  if (message.content) embed.setDescription(message.content.slice(0, 4096));

  try {
    await sendWithAttachments(user, embed, message.attachments);
    await message.react('✅').catch(() => {});
  } catch {
    await message.react('❌').catch(() => {});
    await message.reply('❌ Impossible d’envoyer le message : l’utilisateur a probablement fermé ses MP.').catch(() => {});
  }
}

/** Envoi d'un message staff hors thread (commande /modmail contacter). */
export async function sendStaffMessage(thread: AnyThreadChannel, staff: GuildMember, user: User, content: string) {
  const { anonymous } = config.get();
  const embed = new EmbedBuilder()
    .setColor(COLOR_STAFF)
    .setAuthor(
      anonymous
        ? { name: `Équipe de ${thread.guild.name}`, iconURL: thread.guild.iconURL() ?? undefined }
        : { name: `${staff.displayName} — Équipe de ${thread.guild.name}`, iconURL: staff.displayAvatarURL() },
    )
    .setDescription(content)
    .setTimestamp();
  await user.send({ embeds: [embed] });
  await thread.send({ embeds: [embed.setFooter({ text: `Envoyé par ${staff.user.tag} via /modmail contacter` })] });
}

// ---------------------------------------------------------------------------
// Fermeture / réouverture (pilotées par les tags)
// ---------------------------------------------------------------------------

const closeReasons = new Map<string, string>();

/** Ferme un ticket en changeant son tag. La notification est gérée par onThreadUpdate. */
export async function closeTicket(thread: AnyThreadChannel, reason?: string): Promise<void> {
  const { openTagId, closedTagId } = config.get();
  if (reason) closeReasons.set(thread.id, reason);
  const tags = thread.appliedTags.filter((t) => t !== openTagId && t !== closedTagId);
  if (closedTagId) tags.push(closedTagId);
  if (thread.archived) await thread.setArchived(false);
  await thread.setAppliedTags(tags.slice(0, 5));
}

/** Réagit aux changements de tag, qu'ils viennent du bot ou d'un modérateur dans l'interface. */
export async function onThreadUpdate(oldThread: AnyThreadChannel, newThread: AnyThreadChannel): Promise<void> {
  if (!isTicket(newThread)) return;
  const wasOpen = isOpen(oldThread);
  const nowOpen = isOpen(newThread);
  if (wasOpen === nowOpen) return;

  const ticket = tickets.get()[newThread.id]!;
  const user = await newThread.client.users.fetch(ticket.userId).catch(() => null);

  if (!nowOpen) {
    const reason = closeReasons.get(newThread.id);
    closeReasons.delete(newThread.id);
    const text = config.get().closeMessage + (reason ? `\n\n**Raison :** ${reason}` : '');
    await user?.send({ embeds: [systemEmbed(text)] }).catch(() => {});
    await newThread.send({ embeds: [systemEmbed(`🔒 Ticket fermé${reason ? ` — ${reason}` : ''}.`)] }).catch(() => {});
    await newThread.setArchived(true).catch(() => {});
  } else {
    await user?.send({ embeds: [systemEmbed('🔓 Ton ticket a été rouvert par l’équipe. Tu peux continuer la conversation ici.')] }).catch(() => {});
    await newThread.send({ embeds: [systemEmbed('🔓 Ticket rouvert.')] }).catch(() => {});
  }
}
