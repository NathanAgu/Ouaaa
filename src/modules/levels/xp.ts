/** Formules de progression (indépendantes de Discord). */

/** XP nécessaire pour passer du niveau `level` au suivant. */
export const xpToNext = (level: number) => 5 * level * level + 50 * level + 100;

/** XP totale nécessaire pour atteindre `level` depuis zéro. */
export function totalXpFor(level: number): number {
  let total = 0;
  for (let l = 0; l < level; l++) total += xpToNext(l);
  return total;
}

export interface LevelInfo {
  level: number;
  /** XP accumulée dans le niveau actuel. */
  current: number;
  /** XP nécessaire pour finir le niveau actuel. */
  needed: number;
}

export function levelInfo(xp: number): LevelInfo {
  let level = 0;
  let rest = xp;
  while (rest >= xpToNext(level)) {
    rest -= xpToNext(level);
    level++;
  }
  return { level, current: rest, needed: xpToNext(level) };
}

/** Barre de progression textuelle. */
export function progressBar(current: number, needed: number, size = 14): string {
  const filled = Math.min(size, Math.floor((current / needed) * size));
  return '▰'.repeat(filled) + '▱'.repeat(size - filled);
}

export const randomInt = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

/** 1234567 → « 1 234 567 ». */
export const formatNumber = (n: number) => n.toLocaleString('fr-FR').replace(/ | /g, ' ');

/** Minutes → « 3 h 05 » / « 12 min ». */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}
