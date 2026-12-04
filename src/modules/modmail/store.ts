import { JsonStore } from '../../storage.js';

export interface ModmailConfig {
  /** Salon forum où sont créés les tickets. null = module désactivé. */
  forumChannelId: string | null;
  /** Tag indiquant qu'un ticket est actif. */
  openTagId: string | null;
  /** Tag indiquant qu'un ticket est fermé. */
  closedTagId: string | null;
  /** Rôle mentionné à l'ouverture d'un ticket. */
  pingRoleId: string | null;
  /** Les réponses du staff sont signées « Équipe de modération » au lieu du pseudo. */
  anonymous: boolean;
  /** Les messages du staff commençant par ce préfixe restent internes (non transmis). */
  notePrefix: string;
  /** Message envoyé à l'utilisateur à l'ouverture d'un ticket. */
  greeting: string;
  /** Message envoyé à l'utilisateur à la fermeture d'un ticket. */
  closeMessage: string;
  /** Utilisateurs bloqués (leurs DMs sont ignorés). */
  blocked: string[];
}

export const config = new JsonStore<ModmailConfig>('modmail-config.json', {
  forumChannelId: null,
  openTagId: null,
  closedTagId: null,
  pingRoleId: null,
  anonymous: false,
  notePrefix: '//',
  greeting: '📨 Ton message a bien été transmis à l’équipe de modération. Nous te répondrons ici dès que possible.',
  closeMessage: '🔒 Ton ticket a été fermé. Tu peux nous réécrire à tout moment pour en ouvrir un nouveau.',
  blocked: [],
});

export interface Ticket {
  userId: string;
  openedAt: number;
}

/** Association thread → utilisateur. L'état ouvert/fermé, lui, est porté par le tag du thread. */
export const tickets = new JsonStore<Record<string, Ticket>>('modmail-tickets.json', {});
