import { JsonStore } from '../../storage.js';

interface Subscriptions {
  /** Début de l'abonnement serveur (ms). null = pas d'abonnement. */
  since: number | null;
  /** Membre qui a pris l'abonnement serveur : l'abonnement utilisateur lui est offert. */
  buyerId: string | null;
  /** Abonnements utilisateur : ID du membre → début (ms). */
  users: Record<string, number>;
}

/**
 * Abonnements simulés (/premium). Toutes les fonctionnalités premium passent par isServerPremium()
 * et isUserPremium() : pour brancher la vraie boutique, il suffira d'y lire les droits
 * (« entitlements ») fournis par Discord.
 */
const subscriptions = new JsonStore<Subscriptions>('premium-subscription.json', { since: null, buyerId: null, users: {} });

export const isServerPremium = (): boolean => subscriptions.get().since !== null;
/** Le membre a-t-il les avantages utilisateur, par son propre abonnement ou offerts ? */
export const isUserPremium = (userId: string): boolean => ownUserSince(userId) !== null || isUserGifted(userId);

export const serverSubscription = () => {
  const { since, buyerId } = subscriptions.get();
  return since === null ? null : { since, buyerId };
};
/** Début de l'abonnement utilisateur pris par le membre lui-même. */
export const ownUserSince = (userId: string): number | null => subscriptions.get().users[userId] ?? null;
/** Abonnement utilisateur offert avec l'abonnement serveur. */
export const isUserGifted = (userId: string): boolean => serverSubscription()?.buyerId === userId;

export function setServerPremium(active: boolean, buyerId: string): void {
  subscriptions.update((s) => {
    s.since = active ? Date.now() : null;
    s.buyerId = active ? buyerId : null;
  });
}

export function setUserPremium(active: boolean, userId: string): void {
  subscriptions.update((s) => {
    if (active) s.users[userId] = Date.now();
    else delete s.users[userId];
  });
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
