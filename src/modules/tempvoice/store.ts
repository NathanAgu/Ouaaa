import { JsonStore } from '../../storage.js';

/** Configuration unique du module (le bot ne gère qu'un serveur). */
export interface TempVoiceConfig {
  /** Salon vocal "Rejoindre pour créer". null = module désactivé. */
  hubChannelId: string | null;
  /** Catégorie où créer les salons. null = même catégorie que le hub. */
  categoryId: string | null;
  /** Nom par défaut. Variables : {user}, {username}, {count}. */
  nameTemplate: string;
  /** Limite de membres par défaut (0 = illimité). */
  defaultLimit: number;
  /** Bitrate en kbps (null = défaut Discord). */
  bitrate: number | null;
  /** Envoyer le panneau de contrôle dans le chat du salon à sa création. */
  sendPanel: boolean;
  /** Mémoriser les réglages de chaque utilisateur pour ses prochains salons. */
  rememberSettings: boolean;
}

export const config = new JsonStore<TempVoiceConfig>('tempvoice-config.json', {
  hubChannelId: null,
  categoryId: null,
  nameTemplate: 'Salon de {user}',
  defaultLimit: 0,
  bitrate: null,
  sendPanel: true,
  rememberSettings: true,
});

export interface TempChannel {
  ownerId: string;
  createdAt: number;
  panelMessageId?: string;
}

/** Salons temporaires actifs (persistés pour survivre à un redémarrage du bot). */
export const channels = new JsonStore<Record<string, TempChannel>>('tempvoice-channels.json', {});

export interface UserPrefs {
  name?: string;
  limit?: number;
  locked?: boolean;
  hidden?: boolean;
  permitted?: string[];
  rejected?: string[];
}

export const userPrefs = new JsonStore<Record<string, UserPrefs>>('tempvoice-users.json', {});

export function savePrefs(userId: string, mutate: (prefs: UserPrefs) => void): void {
  if (!config.get().rememberSettings) return;
  userPrefs.update((all) => mutate((all[userId] ??= {})));
}

const MAX_LIST = 25;

export function addToList(list: string[] | undefined, ids: string[]): string[] {
  return [...new Set([...(list ?? []), ...ids])].slice(-MAX_LIST);
}

export function removeFromList(list: string[] | undefined, ids: string[]): string[] {
  return (list ?? []).filter((id) => !ids.includes(id));
}
