import type { Birthday } from './store.js';

export const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
] as const;

export interface LocalDate {
  year: number;
  month: number;
  day: number;
  hour: number;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Date et heure actuelles dans un fuseau donné. */
export function nowIn(timezone: string): LocalDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') };
}

export const dateKey = (d: LocalDate) =>
  `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInMonth = (month: number, year: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Vérifie qu'une date existe (le 29 février est accepté sans année). */
export function isValidDate(day: number, month: number, year?: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(month, year ?? 2000);
}

/** Jour effectif de l'anniversaire une année donnée (29 février → 28 février les années non bissextiles). */
function dayIn(b: Birthday, year: number): number {
  return b.month === 2 && b.day === 29 && !isLeap(year) ? 28 : b.day;
}

export function isToday(b: Birthday, today: LocalDate): boolean {
  return b.month === today.month && dayIn(b, today.year) === today.day;
}

/** Nombre de jours avant le prochain anniversaire (0 = aujourd'hui). */
export function daysUntil(b: Birthday, today: LocalDate): number {
  const t = Date.UTC(today.year, today.month - 1, today.day);
  let next = Date.UTC(today.year, b.month - 1, dayIn(b, today.year));
  if (next < t) next = Date.UTC(today.year + 1, b.month - 1, dayIn(b, today.year + 1));
  return Math.round((next - t) / 86_400_000);
}

/** Âge atteint au prochain anniversaire (ou aujourd'hui), si l'année est connue. */
export function upcomingAge(b: Birthday, today: LocalDate): number | null {
  if (!b.year) return null;
  const thisYear =
    Date.UTC(today.year, b.month - 1, dayIn(b, today.year)) >= Date.UTC(today.year, today.month - 1, today.day);
  return (thisYear ? today.year : today.year + 1) - b.year;
}

export const formatDate = (b: Pick<Birthday, 'day' | 'month' | 'year'>) =>
  `${b.day === 1 ? '1er' : b.day} ${MONTHS[b.month - 1]}${b.year ? ` ${b.year}` : ''}`;

export function formatDelay(days: number): string {
  if (days === 0) return 'aujourd’hui 🎂';
  if (days === 1) return 'demain';
  return `dans ${days} jours`;
}
