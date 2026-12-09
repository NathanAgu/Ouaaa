import {
  ChannelType,
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { separator, text, V2 } from '../../ui.js';
import { dateKey, isToday, nowIn, upcomingAge, type LocalDate } from './dates.js';
import { birthdays, config, state, type Birthday } from './store.js';

export const BIRTHDAY_COLOR = 0xff73fa;
const PER_MESSAGE = 8; // reste sous la limite de 40 composants par message

export function renderMessage(member: GuildMember): string {
  return config.get().message.replaceAll('{user}', `${member}`).replaceAll('{name}', member.displayName);
}

/** Annonce d'un ou plusieurs anniversaires (un container, une ligne avec avatar par personne). */
export function buildAnnouncement(entries: { member: GuildMember; birthday: Birthday }[], today: LocalDate) {
  const container = new ContainerBuilder()
    .setAccentColor(BIRTHDAY_COLOR)

  for (const { member, birthday } of entries) {
    const age = config.get().showAge ? upcomingAge(birthday, today) : null;
    container.addTextDisplayComponents(text(renderMessage(member) + (age ? `\n-# 🎈 ${age} ans aujourd’hui` : '')))
  }
  
  return {
    components: [container],
    flags: V2,
    allowedMentions: { users: entries.map((e) => e.member.id) },
  } as const;
}

/** Retire le rôle d'anniversaire de la veille, puis le donne aux membres du jour. */
async function rotateRole(guild: Guild, members: GuildMember[]): Promise<void> {
  const previous = state.get().roleHolders;
  if (previous) {
    for (const id of previous.userIds) {
      const member = await guild.members.fetch(id).catch(() => null);
      await member?.roles.remove(previous.roleId, 'Fin de l’anniversaire').catch(() => {});
    }
  }

  const roleId = config.get().roleId;
  const given: string[] = [];
  if (roleId) {
    for (const member of members) {
      const ok = await member.roles.add(roleId, 'Anniversaire').then(
        () => true,
        (err) => (console.error('[birthday] rôle :', err), false),
      );
      if (ok) given.push(member.id);
    }
  }

  state.update((s) => {
    s.roleHolders = roleId && given.length ? { roleId, userIds: given } : null;
  });
}

/** Traitement quotidien : à partir de l'heure configurée, une fois par jour (rattrapage si le bot était éteint). */
export async function tick(guild: Guild): Promise<void> {
  const cfg = config.get();
  if (!cfg.channelId) return;

  const today = nowIn(cfg.timezone);
  const key = dateKey(today);
  if (today.hour < cfg.hour || state.get().lastRunDate === key) return;
  state.update((s) => {
    s.lastRunDate = key;
  });

  const due = Object.entries(birthdays.get()).filter(
    ([, b]) => isToday(b, today) && b.lastAnnouncedYear !== today.year,
  );

  // Les membres partis du serveur sont ignorés.
  const entries: { member: GuildMember; birthday: Birthday }[] = [];
  for (const [id, birthday] of due) {
    const member = await guild.members.fetch(id).catch(() => null);
    if (member && !member.user.bot) entries.push({ member, birthday });
  }

  await rotateRole(guild, entries.map((e) => e.member));
  if (!entries.length) return;

  const channel = guild.channels.cache.get(cfg.channelId);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    console.error('[birthday] Salon d’annonce introuvable :', cfg.channelId);
    return;
  }

  for (let i = 0; i < entries.length; i += PER_MESSAGE) {
    await channel.send(buildAnnouncement(entries.slice(i, i + PER_MESSAGE), today));
  }

  birthdays.update((all) => {
    for (const { member } of entries) {
      const b = all[member.id];
      if (b) b.lastAnnouncedYear = today.year;
    }
  });
}
