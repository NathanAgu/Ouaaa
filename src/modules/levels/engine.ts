import {
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type Message,
} from 'discord.js';
import { env } from '../../env.js';
import { text, V2 } from '../../ui.js';
import { config, emptyStats, members, sortedRewards, type MemberStats } from './store.js';
import { levelInfo, randomInt } from './xp.js';

export const LEVELS_COLOR = 0xf1c40f;

/** Le membre peut-il gagner de l'XP dans ce salon ? (salon, salon parent et catégorie sont vérifiés) */
function canEarn(member: GuildMember, channel: GuildBasedChannel): boolean {
  const c = config.get();
  if (!c.enabled || member.user.bot) return false;
  if (c.noXpRoleIds.length && member.roles.cache.hasAny(...c.noXpRoleIds)) return false;
  const ids = [channel.id, channel.parentId, channel.parent?.parentId];
  return !ids.some((id) => id && c.ignoredChannelIds.includes(id));
}

/**
 * Modifie les statistiques d'un membre puis gère un éventuel changement de niveau
 * (rôles de récompense, annonce). Renvoie le nouveau niveau.
 */
export async function changeStats(
  member: GuildMember,
  mutate: (s: MemberStats) => void,
  options: { source?: GuildBasedChannel | null; announce?: boolean } = {},
): Promise<number> {
  let before = 0;
  let after = 0;
  members.update((all) => {
    const s = (all[member.id] ??= emptyStats());
    before = s.xp;
    mutate(s);
    s.xp = Math.max(0, Math.round(s.xp));
    after = s.xp;
  });

  const oldLevel = levelInfo(before).level;
  const newLevel = levelInfo(after).level;
  if (oldLevel === newLevel) return newLevel;

  const gained = await syncRewards(member, newLevel);
  if ((options.announce ?? true) && newLevel > oldLevel) await announceLevelUp(member, newLevel, gained, options.source ?? null);
  return newLevel;
}

/** Peut-on attribuer ce rôle ? (existe, pas géré par une intégration, sous le rôle du bot) */
function assignable(guild: Guild, roleId: string): boolean {
  const role = guild.roles.cache.get(roleId);
  const me = guild.members.me;
  return !!role && !role.managed && !!me && role.position < me.roles.highest.position;
}

/** Donne / retire les rôles de récompense selon le niveau. Renvoie les rôles nouvellement obtenus. */
export async function syncRewards(member: GuildMember, level: number): Promise<string[]> {
  const rewards = sortedRewards();
  if (!rewards.length) return [];
  const earned = rewards.filter((r) => r.level <= level);
  const keep = new Set((config.get().stackRewards ? earned : earned.slice(-1)).map((r) => r.roleId));

  const toAdd = [...keep].filter((id) => !member.roles.cache.has(id) && assignable(member.guild, id));
  const toRemove = [...new Set(rewards.map((r) => r.roleId))].filter(
    (id) => !keep.has(id) && member.roles.cache.has(id) && assignable(member.guild, id),
  );

  try {
    if (toAdd.length) await member.roles.add(toAdd, `Niveau ${level}`);
    if (toRemove.length) await member.roles.remove(toRemove, `Niveau ${level}`);
  } catch (err) {
    console.error(`[levels] rôles de ${member.user.tag} :`, err);
    return [];
  }
  return toAdd;
}

/**
 * Réapplique les récompenses à tous les membres classés (après un changement de récompenses).
 * La récupération par identifiants ne nécessite pas l'intent privilégié GuildMembers.
 */
export async function syncAllRewards(guild: Guild): Promise<void> {
  const ids = Object.keys(members.get());
  for (let start = 0; start < ids.length; start += 100) {
    const fetched = await guild.members.fetch({ user: ids.slice(start, start + 100) }).catch(() => null);
    for (const member of fetched?.values() ?? []) {
      await syncRewards(member, levelInfo(members.get()[member.id]?.xp ?? 0).level);
    }
  }
}

export function buildLevelUp(member: GuildMember, level: number, newRoles: string[]) {
  const message = config
    .get()
    .message.replaceAll('{user}', `${member}`)
    .replaceAll('{name}', member.displayName)
    .replaceAll('{level}', String(level));

  const rewards = newRoles.length ? `\n-# 🎁 Récompense : ${newRoles.map((id) => `<@&${id}>`).join(', ')}` : '';
  const container = new ContainerBuilder()
    .setAccentColor(LEVELS_COLOR)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(text(`## ⬆️ Niveau ${level} !\n${message}${rewards}`))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(member.displayAvatarURL({ size: 128 }))),
    );
  return { components: [container], flags: V2 } as const;
}

async function announceLevelUp(member: GuildMember, level: number, newRoles: string[], source: GuildBasedChannel | null) {
  const c = config.get();
  if (!c.announce) return;
  const channel = c.announceChannelId ? member.guild.channels.cache.get(c.announceChannelId) : source;
  if (!channel?.isSendable()) return;
  await channel
    .send({ ...buildLevelUp(member, level, newRoles), allowedMentions: { users: [member.id] } })
    .catch((err) => console.error('[levels] annonce :', err));
}

// ---------------------------------------------------------------------------
// Gains d'XP
// ---------------------------------------------------------------------------

export async function onMessage(message: Message): Promise<void> {
  if (!message.inGuild() || message.guildId !== env.guildId || message.author.bot || message.webhookId) return;
  const member = message.member;
  if (!member || !canEarn(member, message.channel)) return;

  const c = config.get();
  const now = Date.now();
  const stats = members.get()[member.id];
  if (stats && now - stats.lastMessageAt < c.cooldown * 1000) {
    // Pas d'XP, mais on compte le message (sauvegardé à la prochaine écriture, inutile d'écrire le fichier à chaque message).
    stats.messages++;
    return;
  }

  const gain = randomInt(Math.min(c.messageXpMin, c.messageXpMax), Math.max(c.messageXpMin, c.messageXpMax));
  await changeStats(
    member,
    (s) => {
      s.xp += gain;
      s.messages++;
      s.lastMessageAt = now;
    },
    { source: message.channel },
  );
}

/**
 * Appelé chaque minute : XP vocale pour les membres présents dans un salon
 * avec au moins une autre personne, hors salon AFK et sans être en sourdine casque.
 */
export async function voiceTick(guild: Guild): Promise<void> {
  const c = config.get();
  if (!c.enabled || c.voiceXp <= 0) return;

  for (const channel of guild.channels.cache.values()) {
    if (!channel.isVoiceBased() || channel.id === guild.afkChannelId) continue;
    const humans = channel.members.filter((m) => !m.user.bot);
    if (humans.size < 2) continue;

    for (const member of humans.values()) {
      if (member.voice.deaf || !canEarn(member, channel)) continue;
      await changeStats(
        member,
        (s) => {
          s.xp += c.voiceXp;
          s.voiceMinutes++;
        },
        { source: channel },
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Classement
// ---------------------------------------------------------------------------

/** Membres triés par XP décroissante (ceux à 0 XP exclus). */
export function ranking(): { id: string; stats: MemberStats }[] {
  return Object.entries(members.get())
    .filter(([, stats]) => stats.xp > 0)
    .map(([id, stats]) => ({ id, stats }))
    .sort((a, z) => z.stats.xp - a.stats.xp);
}

export function rankOf(userId: string): number | null {
  const index = ranking().findIndex((e) => e.id === userId);
  return index === -1 ? null : index + 1;
}
