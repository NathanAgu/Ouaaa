import type { Guild, GuildBasedChannel, Message, MessageReaction, PartialMessageReaction, VoiceState } from 'discord.js';
import { env } from '../../env.js';
import { channels as tempChannels, config as tempVoiceConfig } from '../tempvoice/store.js';
import { config, record } from './store.js';

/** Les salons temporaires sont supprimés une fois vides : ils sont comptés ensemble. */
export const TEMP_CHANNELS = 'temp';

/** Clé sous laquelle un salon est compté : les fils comptent pour leur salon parent. */
export function channelKey(channel: GuildBasedChannel): string {
  if (tempChannels.get()[channel.id]) return TEMP_CHANNELS;
  return channel.isThread() ? (channel.parentId ?? channel.id) : channel.id;
}

/** Le salon, son parent et sa catégorie : il suffit que l'un d'eux soit exclu. */
const lineage = (channel: GuildBasedChannel) => [channel.id, channel.parentId, channel.parent?.parentId];

function isTracked(ids: (string | null | undefined)[]): boolean {
  const c = config.get();
  return c.enabled && !ids.some((id) => id && c.ignoredChannelIds.includes(id));
}

// ---------------------------------------------------------------------------
// Messages et réactions
// ---------------------------------------------------------------------------

export function onMessage(message: Message): void {
  if (!message.inGuild() || message.guildId !== env.guildId) return;
  if (message.author.bot || message.webhookId || message.system) return;
  if (isTracked(lineage(message.channel))) record(message.author.id, channelKey(message.channel), 'messages', 1);
}

/** Réaction ajoutée (+1) ou retirée (-1) par un membre. */
export function onReaction(reaction: MessageReaction | PartialMessageReaction, userId: string, amount: 1 | -1): void {
  const { channel } = reaction.message;
  if (channel.isDMBased() || channel.guildId !== env.guildId) return;
  if (isTracked(lineage(channel))) record(userId, channelKey(channel), 'reactions', amount);
}

// ---------------------------------------------------------------------------
// Vocal
// ---------------------------------------------------------------------------

interface Session {
  channelId: string;
  key: string;
  /** Salon et catégorie, retenus car un salon temporaire peut être supprimé avant la fin du décompte. */
  ids: (string | null | undefined)[];
  /** Début de la période pas encore comptée (ms). */
  from: number;
}

const sessions = new Map<string, Session>();

/** Compte le temps écoulé depuis le dernier passage. */
function settle(userId: string, session: Session): void {
  const seconds = Math.floor((Date.now() - session.from) / 1000);
  session.from += seconds * 1000;
  if (seconds > 0 && isTracked(session.ids)) record(userId, session.key, 'voice', seconds);
}

function start({ id, channel, guild, member }: VoiceState): void {
  // Ni le salon AFK, ni le hub (on n'y fait que passer).
  if (!channel || member?.user.bot) return;
  if (channel.id === guild.afkChannelId || channel.id === tempVoiceConfig.get().hubChannelId) return;
  sessions.set(id, { channelId: channel.id, key: channelKey(channel), ids: lineage(channel), from: Date.now() });
}

function stop(userId: string): void {
  const session = sessions.get(userId);
  if (session) settle(userId, session);
  sessions.delete(userId);
}

export function onVoiceStateUpdate(oldState: VoiceState, newState: VoiceState): void {
  if (newState.guild.id !== env.guildId || oldState.channelId === newState.channelId) return;
  stop(newState.id);
  start(newState);
}

/** Compte le temps en cours de tout le monde (arrêt du bot). */
export function settleVoice(): void {
  for (const [userId, session] of sessions) settle(userId, session);
}

/** Compte le temps en cours et se recale sur les présences réelles (démarrage, événements manqués). */
export function syncVoice(guild: Guild): void {
  settleVoice();
  for (const [userId, session] of sessions) {
    if (guild.voiceStates.cache.get(userId)?.channelId !== session.channelId) sessions.delete(userId);
  }
  for (const state of guild.voiceStates.cache.values()) if (!sessions.has(state.id)) start(state);
}
