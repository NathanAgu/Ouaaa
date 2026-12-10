import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  PermissionFlagsBits as F,
  StringSelectMenuBuilder,
  time,
  TimestampStyles,
  type Guild,
  type GuildMember,
  type User,
} from 'discord.js';
import { formatDuration, formatNumber } from '../../format.js';
import { avatarHeader, emptyState, paginate, pagination, panel, separator, text } from '../../ui.js';
import { config, rows, since, type Counts, type Metric, type Period } from './store.js';
import { TEMP_CHANNELS } from './tracker.js';

const PAGE_SIZE = 10;
const OVERVIEW_SIZE = 3;

const METRICS: Record<Metric, { emoji: string; name: string; format: (n: number) => string }> = {
  messages: { emoji: '💬', name: 'Messages', format: formatNumber },
  voice: { emoji: '🎙️', name: 'Vocal', format: (s) => (s > 0 && s < 60 ? '< 1 min' : formatDuration(Math.floor(s / 60))) },
  reactions: { emoji: '❤️', name: 'Réactions', format: formatNumber },
};
const METRIC_IDS = Object.keys(METRICS) as Metric[];

const PERIODS: { id: Period; label: string }[] = [
  { id: '7', label: '7 jours' },
  { id: '30', label: '30 jours' },
  { id: 'year', label: 'Cette année' },
  { id: 'all', label: 'Depuis le début' },
];

export interface ViewState {
  scope: 'member' | 'server' | 'channel';
  /** ID du membre ou clé du salon ; '-' pour le serveur. */
  target: string;
  /** 'all' = vue d'ensemble. */
  metric: Metric | 'all';
  period: Period;
  page: number;
}

export const initialState = (scope: ViewState['scope'], target = '-'): ViewState => ({
  scope,
  target,
  metric: 'all',
  period: '30',
  page: 1,
});

/** `tag` distingue deux composants de la même vue qui mèneraient au même état (Discord exige des IDs uniques). */
const stateId = (s: ViewState, tag: string) => ['st', s.scope, s.target, s.metric, s.period, s.page, tag].join(':');

export function parseState(customId: string): ViewState {
  const [, scope, target, metric, period, page] = customId.split(':');
  return { scope, target, metric, period, page: Number(page) } as ViewState;
}

export function canView(guild: Guild, key: string, viewer: GuildMember): boolean {
  const channel = guild.channels.cache.get(key);
  return !channel || !!channel.permissionsFor(viewer)?.has(F.ViewChannel);
}

/** Nom d'un salon ; ceux que la personne ne voit pas et ceux supprimés sont regroupés. */
function channelLabel(guild: Guild, key: string, viewer: GuildMember): string {
  if (key === TEMP_CHANNELS) return '🔊 Salons temporaires';
  if (!guild.channels.cache.has(key)) return '🗑️ Salons supprimés';
  return canView(guild, key, viewer) ? `<#${key}>` : '🔒 Salons privés';
}

function header(guild: Guild, viewer: GuildMember, state: ViewState, who: GuildMember | User): ContainerBuilder {
  switch (state.scope) {
    case 'member':
      return new ContainerBuilder()
        .addSectionComponents(avatarHeader(who, `## 📊 ${who.displayName}\nSon activité, salon par salon.`))
        .addSeparatorComponents(separator());
    case 'channel':
      return panel({ title: '📊 Activité du salon', description: `Les membres actifs dans ${channelLabel(guild, state.target, viewer)}.` });
    case 'server':
      return panel({ title: '📊 Activité du serveur', description: 'L’activité de tous les membres, salon par salon.' });
  }
}

/** Panneau de statistiques. `viewer` : qui regarde ; `who` : le membre concerné (vue membre). */
export function buildStats(guild: Guild, viewer: GuildMember, state: ViewState, who: GuildMember | User = viewer): ContainerBuilder {
  // Regroupe par salon, ou par membre quand on regarde un seul salon.
  const groups = new Map<string, Counts>();
  const totals: Counts = { messages: 0, voice: 0, reactions: 0 };
  for (const { userId, channelKey, counts } of rows(state.period)) {
    if (state.scope === 'member' && userId !== state.target) continue;
    if (state.scope === 'channel' && channelKey !== state.target) continue;
    const name = state.scope === 'channel' ? `<@${userId}>` : channelLabel(guild, channelKey, viewer);
    const group = groups.get(name) ?? { messages: 0, voice: 0, reactions: 0 };
    groups.set(name, group);
    for (const m of METRIC_IDS) {
      group[m] += counts[m];
      totals[m] += counts[m];
    }
  }

  const ranked = (m: Metric) => [...groups].filter(([, c]) => c[m] > 0).sort(([, a], [, z]) => z[m] - a[m]);
  const title = (m: Metric) => `**${METRICS[m].emoji} ${METRICS[m].name} · ${METRICS[m].format(totals[m])}**`;
  const line = ([name, counts]: [string, Counts], m: Metric, rank: number) =>
    `\`#${rank}\` ${name} · ${METRICS[m].format(counts[m])} (${Math.round((counts[m] / totals[m]) * 100)} %)`;

  const container = header(guild, viewer, state, who);
  const { metric } = state;

  if (metric === 'all') {
    for (const m of METRIC_IDS) {
      const list = ranked(m);
      const lines = list.slice(0, OVERVIEW_SIZE).map((entry, i) => line(entry, m, i + 1));
      const more = list.length - OVERVIEW_SIZE;
      const unit = state.scope === 'channel' ? 'membre' : 'salon';
      if (more > 0) lines.push(`-# et ${more} autre${more > 1 ? 's' : ''} ${unit}${more > 1 ? 's' : ''}`);
      container.addTextDisplayComponents(text([title(m), ...(lines.length ? lines : ['-# Aucune activité.'])].join('\n')));
    }
  } else {
    const { items, page, pages, start } = paginate(ranked(metric), state.page, PAGE_SIZE);
    container.addTextDisplayComponents(
      text(title(metric)),
      items.length ? text(items.map((entry, i) => line(entry, metric, start + i + 1)).join('\n')) : emptyState('Aucune activité sur cette période.'),
    );
    if (pages > 1) container.addActionRowComponents(pagination((target) => stateId({ ...state, page: target }, 'page'), page, pages));
  }

  const metricSelect = new StringSelectMenuBuilder()
    .setCustomId(stateId({ ...state, page: 1 }, 'metric'))
    .addOptions(
      { label: 'Résumé', value: 'all', emoji: '📊', default: metric === 'all' },
      ...METRIC_IDS.map((m) => ({ label: METRICS[m].name, value: m, emoji: METRICS[m].emoji, default: metric === m })),
    );
  const periodButtons = PERIODS.map((p) =>
    new ButtonBuilder()
      .setCustomId(stateId({ ...state, period: p.id, page: 1 }, 'period'))
      .setLabel(p.label)
      .setStyle(state.period === p.id ? ButtonStyle.Success : ButtonStyle.Secondary),
  );

  return container
    .addSeparatorComponents(separator())
    .addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(metricSelect))
    .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(periodButtons))
    .addTextDisplayComponents(
      text(
        `-# Données collectées depuis le ${time(new Date(since()), TimestampStyles.LongDate)}` +
          (config.get().enabled ? '' : ' · ⏸️ collecte désactivée'),
      ),
    );
}
