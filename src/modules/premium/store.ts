import { JsonStore } from '../../storage.js';

interface Subscription {
  /** Début de l'abonnement simulé (ms). null = pas d'abonnement. */
  since: number | null;
}

const subscription = new JsonStore<Subscription>('premium-subscription.json', { since: null });

/**
 * Le serveur est-il abonné ? Toutes les fonctionnalités premium passent par ici.
 * L'abonnement est simulé (/premium) : pour brancher la vraie boutique, il suffira de lire ici
 * les droits (« entitlements ») fournis par Discord.
 */
export const isPremium = (): boolean => subscription.get().since !== null;
export const premiumSince = (): number | null => subscription.get().since;

export function setPremium(active: boolean): void {
  subscription.update((s) => (s.since = active ? (s.since ?? Date.now()) : null));
}

export interface ProfileImage {
  /** Image en data URI, gardée pour pouvoir la réappliquer à la réactivation. */
  data: string;
  /** Adresse de l'image chez Discord, pour l'aperçu. */
  url: string | null;
}

/** Profil du bot sur le serveur. null = valeur par défaut du bot. */
export interface BotProfile {
  nick: string | null;
  bio: string | null;
  avatar: ProfileImage | null;
  banner: ProfileImage | null;
}

export const profile = new JsonStore<BotProfile>('premium-profile.json', { nick: null, bio: null, avatar: null, banner: null });

export const isCustomized = () => Object.values(profile.get()).some((value) => value !== null);
