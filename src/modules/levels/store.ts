import { JsonStore } from '../../storage.js';

export interface LevelsConfig {
  /** Gain d'XP actif. */
  enabled: boolean;
  /** XP gagnée par message (tirée au hasard entre min et max). */
  messageXpMin: number;
  messageXpMax: number;
  /** Délai minimum entre deux messages qui rapportent de l'XP (secondes). */
  cooldown: number;
  /** XP gagnée par minute passée en vocal (0 = désactivé). */
  voiceXp: number;
  /** Annoncer les passages de niveau. */
  announce: boolean;
  /** Salon des annonces. null = dans le salon où le membre a gagné son niveau. */
  announceChannelId: string | null;
  /** Message d'annonce. Variables : {user}, {name}, {level}. */
  message: string;
  /** Salons (ou catégories) où l'on ne gagne pas d'XP. */
  ignoredChannelIds: string[];
  /** Rôles qui empêchent de gagner de l'XP. */
  noXpRoleIds: string[];
  /** Récompenses : niveau → rôle. */
  rewards: Record<string, string>;
  /** true : on garde les récompenses précédentes ; false : seule la plus haute est conservée. */
  stackRewards: boolean;
}

export const config = new JsonStore<LevelsConfig>('levels-config.json', {
  enabled: false,
  messageXpMin: 15,
  messageXpMax: 25,
  cooldown: 60,
  voiceXp: 10,
  announce: true,
  announceChannelId: null,
  message: 'Bravo {user}, tu passes au **niveau {level}** ! 🎉',
  ignoredChannelIds: [],
  noXpRoleIds: [],
  rewards: {},
  stackRewards: true,
});

export interface MemberStats {
  xp: number;
  messages: number;
  voiceMinutes: number;
  /** Horodatage (ms) du dernier message ayant rapporté de l'XP. */
  lastMessageAt: number;
}

export const members = new JsonStore<Record<string, MemberStats>>('levels-members.json', {});

export const emptyStats = (): MemberStats => ({ xp: 0, messages: 0, voiceMinutes: 0, lastMessageAt: 0 });

/** Récompenses triées par niveau croissant. */
export function sortedRewards(): { level: number; roleId: string }[] {
  return Object.entries(config.get().rewards)
    .map(([level, roleId]) => ({ level: Number(level), roleId }))
    .sort((a, z) => a.level - z.level);
}
