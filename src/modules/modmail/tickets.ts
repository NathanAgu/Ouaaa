import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  time,
  TimestampStyles,
  type AnyThreadChannel,
  type Attachment,
  type Collection,
  type ForumChannel,
  type Guild,
  type GuildMember,
  type Message,
  type MessageCreateOptions,
  type User,
} from 'discord.js';
import {
  attachmentLinks,
  attachmentsToComponents,
  Colors,
  MAX_TEXT,
  NO_MENTIONS,
  notice,
  separator,
  text,
  V2,
  type Tone,
} from '../../ui.js';
import { config, tickets } from './store.js';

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
// Mise en forme (Components V2)
// ---------------------------------------------------------------------------

type Target = { send: (options: MessageCreateOptions) => Promise<Message> };

/** Message relayé : en-tête discret, contenu, puis pièces jointes en galerie/fichiers. */
function relayContainer(color: number, header: string, content: string): ContainerBuilder {
  const container = new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(text(`-# ${header}`));
  if (content) container.addTextDisplayComponents(text(content.slice(0, MAX_TEXT)));
  return container;
}

/** Envoie un container en ré-uploadant les pièces jointes, ou en liens si elles sont trop lourdes. */
async function sendRelay(target: Target, build: () => ContainerBuilder, attachments: Collection<string, Attachment>) {
  if (!attachments.size) {
    return target.send({ components: [build()], flags: V2, allowedMentions: NO_MENTIONS });
  }
  try {
    const { files, components } = attachmentsToComponents(attachments);
    const container = build();
    for (const c of components) {
      if ('addItems' in c) container.addMediaGalleryComponents(c);
      else container.addFileComponents(c);
    }
    return await target.send({ components: [container], files, flags: V2, allowedMentions: NO_MENTIONS });
  } catch {
    const container = build().addTextDisplayComponents(attachmentLinks(attachments));
    return target.send({ components: [container], flags: V2, allowedMentions: NO_MENTIONS });
  }
}

/** Bandeau système (accueil, fermeture, réouverture…). */
function systemMessage(content: string, tone: Tone = 'neutral') {
  return { components: [notice(content, tone)], flags: V2, allowedMentions: NO_MENTIONS } as const;
}

function staffHeader(guild: Guild, staff: GuildMember | User): string {
  const team = `Équipe de ${guild.name}`;
  return config.get().anonymous ? `🛡️ **${team}**` : `🛡️ **${staff.displayName}** · ${team}`;
}

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------

function ticketHeader(user: User, member: GuildMember | null, previous: number) {
  const { pingRoleId, notePrefix } = config.get();
  const container = new ContainerBuilder()
    .setAccentColor(Colors.primary)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          text(`## 📨 Nouveau ticket\n${user} · **${user.username}**\n-# ID : \`${user.id}\``),
        )
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(user.displayAvatarURL({ size: 256 }))),
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        [
          `🗓️ **Compte créé** ${time(user.createdAt, TimestampStyles.RelativeTime)}`,
          `📥 **Sur le serveur** ${member?.joinedAt ? time(member.joinedAt, TimestampStyles.RelativeTime) : '*inconnu*'}`,
          `🗂️ **Tickets précédents** ${previous}`,
        ].join('\n'),
      ),
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        '-# 💬 Tout message écrit ici est envoyé à l’utilisateur.' +
          (notePrefix ? `\n-# 📝 Commence par \`${notePrefix}\` pour une note interne.` : ''),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('mm:close').setLabel('Fermer le ticket').setEmoji('🔒').setStyle(ButtonStyle.Danger),
      ),
    );

  return {
    // La mention du rôle est hors du container pour rester bien visible.
    components: pingRoleId ? [text(`<@&${pingRoleId}>`), container] : [container],
    flags: V2,
    allowedMentions: { roles: pingRoleId ? [pingRoleId] : [] },
  } as const;
}

async function createTicket(guild: Guild, user: User, member: GuildMember | null): Promise<AnyThreadChannel> {
  const forum = getForum(guild);
  const { openTagId } = config.get();
  if (!forum || !openTagId) throw new Error('Modmail non configuré');

  const previous = Object.values(tickets.get()).filter((t) => t.userId === user.id).length;
  const thread = await forum.threads.create({
    name: user.username.slice(0, 100),
    appliedTags: [openTagId],
    message: ticketHeader(user, member, previous),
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

/** Réponse en MP à l'utilisateur (erreurs, informations). */
export function dmNotice(content: string, tone?: Tone) {
  return { components: [notice(content, tone)], flags: V2, allowedMentions: NO_MENTIONS } as const;
}

/** DM d'un utilisateur → thread du ticket. */
export function relayFromUser(guild: Guild, message: Message): Promise<void> {
  return enqueue(message.author.id, async () => {
    const forum = getForum(guild);
    if (!forum) {
      await message.reply(dmNotice('❌ Le modmail n’est pas disponible pour le moment.'));
      return;
    }
    const member = await guild.members.fetch(message.author.id).catch(() => null);
    if (!member) {
      await message.reply(dmNotice(`❌ Tu dois être membre de **${guild.name}** pour contacter l’équipe.`));
      return;
    }

    const { thread, created } = await getOrCreateTicket(guild, message.author);

    const header = `👤 **${member.displayName}** · ${time(message.createdAt, TimestampStyles.ShortTime)}`;
    await sendRelay(thread, () => relayContainer(Colors.success, header, message.content), message.attachments);
    await message.react('✅').catch(() => {});

    if (created) {
      await message.author
        .send(systemMessage(`## 📨 Ticket ouvert\n${config.get().greeting}`, 'primary'))
        .catch(() => {});
    }
  });
}

/** Message du staff dans un thread de ticket → DM de l'utilisateur. */
export async function relayFromStaff(thread: AnyThreadChannel, message: Message<true>): Promise<void> {
  const { notePrefix } = config.get();
  if (notePrefix && message.content.startsWith(notePrefix)) return; // note interne

  if (!isOpen(thread)) {
    await message.react('🔒').catch(() => {});
    return;
  }

  const ticket = tickets.get()[thread.id]!;
  const user = await message.client.users.fetch(ticket.userId).catch(() => null);
  if (!user) {
    await message.reply(systemMessage('❌ Utilisateur introuvable.', 'danger'));
    return;
  }

  const header = staffHeader(thread.guild, message.member ?? message.author);
  try {
    await sendRelay(user, () => relayContainer(Colors.primary, header, message.content), message.attachments);
    await message.react('✅').catch(() => {});
  } catch {
    await message.react('❌').catch(() => {});
    await message
      .reply(systemMessage('❌ Impossible d’envoyer le message : l’utilisateur a probablement fermé ses MP.', 'danger'))
      .catch(() => {});
  }
}

/** Envoi d'un message staff hors thread (commande /modmail contacter). */
export async function sendStaffMessage(thread: AnyThreadChannel, staff: GuildMember, user: User, content: string) {
  const header = staffHeader(thread.guild, staff);
  await user.send({ components: [relayContainer(Colors.primary, header, content)], flags: V2, allowedMentions: NO_MENTIONS });
  const copy = relayContainer(Colors.primary, header, content).addTextDisplayComponents(
    text(`-# 📤 Envoyé par ${staff} via \`/modmail contacter\``),
  );
  await thread.send({ components: [copy], flags: V2, allowedMentions: NO_MENTIONS });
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
    const reasonLine = reason ? `\n> **Raison :** ${reason}` : '';
    await user?.send(systemMessage(`## 🔒 Ticket fermé\n${config.get().closeMessage}${reasonLine}`, 'danger')).catch(() => {});
    await newThread.send(systemMessage(`🔒 **Ticket fermé**${reasonLine}`, 'danger')).catch(() => {});
    await newThread.setArchived(true).catch(() => {});
  } else {
    await user
      ?.send(systemMessage('## 🔓 Ticket rouvert\nL’équipe a rouvert ton ticket : tu peux continuer la conversation ici.', 'success'))
      .catch(() => {});
    await newThread.send(systemMessage('🔓 **Ticket rouvert**', 'success')).catch(() => {});
  }
}
