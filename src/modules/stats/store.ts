import { JsonStore } from '../../storage.js';

export interface StatsConfig {
  /** Collecte active. */
  enabled: boolean;
  /** Salons (ou catégories) qui ne sont pas comptés. */
  ignoredChannelIds: string[];
}

export const config = new JsonStore<StatsConfig>('stats-config.json', { enabled: true, ignoredChannelIds: [] });

export interface Counts {
  messages: number;
  /** Temps en vocal, en secondes. */
  voice: number;
  reactions: number;
}

export type Metric = keyof Counts;

/** Membre → salon → compteurs. */
type Bucket = Record<string, Record<string, Counts>>;

interface StatsData {
  /** Début de la collecte (ms). */
  since: number;
  total: Bucket;
  /** Total par année civile. */
  years: Record<string, Bucket>;
  /** Détail par jour (YYYY-MM-DD), limité aux DAYS_KEPT derniers jours. */
  days: Record<string, Bucket>;
}

const data = new JsonStore<StatsData>('stats-data.json', { since: Date.now(), total: {}, years: {}, days: {} });

const currentYear = () => String(new Date().getFullYear());

// Données antérieures au compteur annuel : si la collecte a commencé cette année, le total est celui de l'année.
{
  const { since, total, years } = data.get();
  if (!Object.keys(years).length && String(new Date(since).getFullYear()) === currentYear()) {
    data.update((d) => (d.years[currentYear()] = structuredClone(total)));
  }
}

const DAYS_KEPT = 30;

/** Date locale d'il y a `daysAgo` jours. */
function dayKey(daysAgo = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

let dirty = false;

/** Ajoute (ou retire) une quantité. Gardé en mémoire : `flush()` écrit le fichier. */
export function record(userId: string, channelKey: string, metric: Metric, amount: number): void {
  const { total, years, days } = data.get();
  for (const bucket of [total, (years[currentYear()] ??= {}), (days[dayKey()] ??= {})]) {
    // Retrait d'une réaction plus ancienne que ce compteur : rien à retirer.
    if (amount < 0 && !bucket[userId]?.[channelKey]) continue;
    const counts = ((bucket[userId] ??= {})[channelKey] ??= { messages: 0, voice: 0, reactions: 0 });
    counts[metric] = Math.max(0, counts[metric] + amount);
  }
  dirty = true;
}

/** Écrit les changements en attente et oublie le détail des jours trop anciens. */
export function flush(): void {
  if (!dirty) return;
  dirty = false;
  const oldest = dayKey(DAYS_KEPT - 1);
  data.update(({ days }) => {
    for (const day of Object.keys(days)) if (day < oldest) delete days[day];
  });
}

export function reset(): void {
  data.update((d) => {
    d.since = Date.now();
    d.total = {};
    d.years = {};
    d.days = {};
  });
}

export const since = () => data.get().since;
export const trackedMembers = () => Object.keys(data.get().total).length;

/** Nombre de jours glissants, année en cours, ou depuis le début. */
export type Period = '7' | '30' | 'year' | 'all';

function bucketsFor(period: Period): Bucket[] {
  const { total, years, days } = data.get();
  if (period === 'all') return [total];
  if (period === 'year') return [years[currentYear()] ?? {}];
  const oldest = dayKey(Number(period) - 1);
  return Object.keys(days).filter((day) => day >= oldest).map((day) => days[day]!);
}

export function rows(period: Period): { userId: string; channelKey: string; counts: Counts }[] {
  return bucketsFor(period).flatMap((bucket) =>
    Object.entries(bucket).flatMap(([userId, channels]) =>
      Object.entries(channels).map(([channelKey, counts]) => ({ userId, channelKey, counts })),
    ),
  );
}
