import { JsonStore } from '../../storage.js';

export interface BirthdayConfig {
  /** Salon des annonces. null = module désactivé. */
  channelId: string | null;
  /** Rôle donné pendant 24 h le jour de l'anniversaire. */
  roleId: string | null;
  /** Heure de l'annonce (0-23), dans le fuseau ci-dessous. */
  hour: number;
  /** Fuseau horaire IANA, ex : Europe/Paris. */
  timezone: string;
  /** Message d'annonce. Variables : {user} (mention), {name} (pseudo). */
  message: string;
  /** Afficher l'âge quand l'année de naissance est connue. */
  showAge: boolean;
}

export const config = new JsonStore<BirthdayConfig>('birthday-config.json', {
  channelId: null,
  roleId: null,
  hour: 9,
  timezone: 'Europe/Paris',
  message: 'Joyeux anniversaire {user} ! 🎉',
  showAge: true,
});

export interface Birthday {
  day: number;
  month: number;
  year?: number;
  /** Année de la dernière annonce : une seule annonce par an, même si la date est modifiée. */
  lastAnnouncedYear?: number;
}

export const birthdays = new JsonStore<Record<string, Birthday>>('birthday-dates.json', {});

export interface BirthdayState {
  /** Dernier jour traité (YYYY-MM-DD dans le fuseau configuré). */
  lastRunDate: string | null;
  /** Membres ayant actuellement le rôle d'anniversaire, et lequel. */
  roleHolders: { roleId: string; userIds: string[] } | null;
}

export const state = new JsonStore<BirthdayState>('birthday-state.json', { lastRunDate: null, roleHolders: null });
