import {
  ChannelType,
  DiscordAPIError,
  OverwriteType,
  PermissionFlagsBits as F,
  RESTJSONErrorCodes,
  type CategoryChannel,
  type Guild,
  type GuildMember,
  type OverwriteData,
  type VoiceBasedChannel,
  type VoiceChannel,
  type VoiceState,
} from 'discord.js';
import { env } from '../../env.js';
import { fillTemplate } from '../../format.js';
import { sendPanel } from './panel.js';
import { channels, config, userPrefs, type UserPrefs } from './store.js';

const OWNER_ALLOW = F.ViewChannel | F.Connect | F.Speak | F.Stream;
const PERMIT_ALLOW = F.ViewChannel | F.Connect;
const BOT_ALLOW =
  F.ViewChannel | F.Connect | F.ManageChannels | F.MoveMembers | F.SendMessages | F.EmbedLinks | F.ReadMessageHistory;

export const OWNER_PERMS = { ViewChannel: true, Connect: true, Speak: true, Stream: true } as const;
export const PERMIT_PERMS = { ViewChannel: true, Connect: true } as const;
export const REJECT_PERMS = { ViewChannel: false, Connect: false } as const;
export const MEMBER = { type: OverwriteType.Member } as const;

// ---------------------------------------------------------------------------
// Lecture d'état
// ---------------------------------------------------------------------------

export function getTempChannel(guild: Guild, id: string | null | undefined): VoiceChannel | null {
  if (!id || !channels.get()[id]) return null;
  const channel = guild.channels.cache.get(id);
  return channel?.type === ChannelType.GuildVoice ? channel : null;
}

export function findOwnedChannel(guild: Guild, userId: string): VoiceChannel | null {
  const id = Object.keys(channels.get()).find((cid) => channels.get()[cid]?.ownerId === userId);
  return getTempChannel(guild, id);
}

/** Nombre de personnes connectées (basé sur les voice states, fiable même sans cache membres). */
export function connectedCount(channel: VoiceBasedChannel): number {
  return channel.guild.voiceStates.cache.filter((s) => s.channelId === channel.id).size;
}

export function isInChannel(channel: VoiceBasedChannel, userId: string): boolean {
  return channel.guild.voiceStates.cache.get(userId)?.channelId === channel.id;
}

function hasDeny(channel: VoiceChannel, id: string, perm: bigint): boolean {
  return channel.permissionOverwrites.cache.get(id)?.deny.has(perm) ?? false;
}

export const isLocked = (c: VoiceChannel) => hasDeny(c, c.guild.id, F.Connect);
export const isHidden = (c: VoiceChannel) => hasDeny(c, c.guild.id, F.ViewChannel);

/** Valeur d'une permission dans la catégorie parente (pour revenir à l'état "hérité"). */
function parentValue(channel: VoiceChannel, id: string, perm: bigint): boolean | null {
  const overwrite = channel.parent?.permissionOverwrites.cache.get(id);
  if (overwrite?.allow.has(perm)) return true;
  if (overwrite?.deny.has(perm)) return false;
  return null;
}

// ---------------------------------------------------------------------------
// Actions sur un salon
// ---------------------------------------------------------------------------

/** Autorise les personnes déjà présentes, pour qu'elles puissent revenir après un verrouillage/masquage. */
async function permitPresentMembers(channel: VoiceChannel, ownerId: string): Promise<void> {
  const ids = channel.guild.voiceStates.cache
    .filter((s) => s.channelId === channel.id && s.id !== ownerId && s.id !== channel.client.user.id)
    .map((s) => s.id);
  for (const id of ids) {
    const ow = channel.permissionOverwrites.cache.get(id);
    if (ow?.allow.has(PERMIT_ALLOW)) continue;
    await channel.permissionOverwrites.edit(id, PERMIT_PERMS, MEMBER);
  }
}

export async function setLocked(channel: VoiceChannel, locked: boolean, ownerId: string): Promise<void> {
  if (locked) await permitPresentMembers(channel, ownerId);
  const everyone = channel.guild.roles.everyone;
  await channel.permissionOverwrites.edit(everyone, {
    Connect: locked ? false : parentValue(channel, everyone.id, F.Connect),
  });
}

export async function setHidden(channel: VoiceChannel, hidden: boolean, ownerId: string): Promise<void> {
  if (hidden) await permitPresentMembers(channel, ownerId);
  const everyone = channel.guild.roles.everyone;
  await channel.permissionOverwrites.edit(everyone, {
    ViewChannel: hidden ? false : parentValue(channel, everyone.id, F.ViewChannel),
  });
}

/** Transfère la propriété. L'ancien propriétaire garde l'accès si `keepOldAccess`. */
export async function setOwner(channel: VoiceChannel, newOwner: GuildMember, keepOldAccess: boolean): Promise<void> {
  const oldOwnerId = channels.get()[channel.id]?.ownerId;
  if (oldOwnerId && oldOwnerId !== newOwner.id) {
    if (keepOldAccess) {
      await channel.permissionOverwrites.edit(oldOwnerId, { ...PERMIT_PERMS, Speak: null, Stream: null }, MEMBER);
    } else {
      await channel.permissionOverwrites.delete(oldOwnerId).catch(() => {});
    }
  }
  await channel.permissionOverwrites.edit(newOwner, OWNER_PERMS);
  channels.update((d) => {
    const entry = d[channel.id];
    if (entry) entry.ownerId = newOwner.id;
  });
}

// ---------------------------------------------------------------------------
// Création / suppression
// ---------------------------------------------------------------------------

export function renderName(template: string, member: GuildMember): string {
  const name = fillTemplate(template, {
    user: member.displayName,
    username: member.user.username,
    count: Object.keys(channels.get()).length + 1,
  })
    .trim()
    .slice(0, 100);
  return name || `Salon de ${member.displayName}`.slice(0, 100);
}

/** Ne garde que les IDs d'utilisateurs encore présents sur le serveur. */
async function existingMembers(guild: Guild, ids: string[] = []): Promise<string[]> {
  const results = await Promise.allSettled(ids.map((id) => guild.members.fetch(id)));
  return results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.id] : []));
}

function buildOverwrites(
  category: CategoryChannel | null,
  owner: GuildMember,
  prefs: UserPrefs,
  permitted: string[],
  rejected: string[],
): OverwriteData[] {
  const map = new Map<string, { id: string; type: OverwriteType; allow: bigint; deny: bigint }>();

  // On part des permissions de la catégorie (comme une synchro).
  for (const ow of category?.permissionOverwrites.cache.values() ?? []) {
    map.set(ow.id, { id: ow.id, type: ow.type, allow: ow.allow.bitfield, deny: ow.deny.bitfield });
  }

  const set = (id: string, type: OverwriteType, allow: bigint, deny: bigint) => {
    const cur = map.get(id) ?? { id, type, allow: 0n, deny: 0n };
    cur.allow = (cur.allow & ~deny) | allow;
    cur.deny = (cur.deny & ~allow) | deny;
    map.set(id, cur);
  };

  const guild = owner.guild;
  if (prefs.locked) set(guild.id, OverwriteType.Role, 0n, F.Connect);
  if (prefs.hidden) set(guild.id, OverwriteType.Role, 0n, F.ViewChannel);
  for (const id of permitted) set(id, OverwriteType.Member, PERMIT_ALLOW, 0n);
  for (const id of rejected) set(id, OverwriteType.Member, 0n, PERMIT_ALLOW);
  set(owner.id, OverwriteType.Member, OWNER_ALLOW, 0n);
  set(owner.client.user.id, OverwriteType.Member, BOT_ALLOW, 0n);

  return [...map.values()];
}

const pending = new Set<string>();
const cooldowns = new Map<string, number>();
const CREATE_COOLDOWN_MS = 5_000;

export async function createTempChannel(member: GuildMember, hub: VoiceBasedChannel): Promise<void> {
  const guild = member.guild;

  // Déjà propriétaire d'un salon : on l'y renvoie au lieu d'en créer un autre.
  const owned = findOwnedChannel(guild, member.id);
  if (owned) {
    await member.voice.setChannel(owned).catch(() => {});
    return;
  }

  if (pending.has(member.id)) return;
  if (Date.now() - (cooldowns.get(member.id) ?? 0) < CREATE_COOLDOWN_MS) return;
  pending.add(member.id);
  cooldowns.set(member.id, Date.now());

  try {
    const cfg = config.get();
    const parentId = cfg.categoryId ?? hub.parentId;
    const parent = parentId ? guild.channels.cache.get(parentId) : undefined;
    const category = parent?.type === ChannelType.GuildCategory ? parent : null;

    const prefs: UserPrefs = cfg.rememberSettings ? (userPrefs.get()[member.id] ?? {}) : {};
    const [permitted, rejected] = await Promise.all([
      existingMembers(guild, prefs.permitted),
      existingMembers(guild, prefs.rejected),
    ]);

    const channel = await guild.channels.create({
      name: prefs.name ?? renderName(cfg.nameTemplate, member),
      type: ChannelType.GuildVoice,
      parent: category?.id ?? null,
      userLimit: prefs.limit ?? cfg.defaultLimit,
      bitrate: cfg.bitrate ? Math.min(cfg.bitrate * 1000, guild.maximumBitrate) : undefined,
      permissionOverwrites: buildOverwrites(category, member, prefs, permitted, rejected),
      reason: `Salon temporaire de ${member.user.tag}`,
    });
    channels.update((d) => {
      d[channel.id] = { ownerId: member.id, createdAt: Date.now() };
    });

    const moved = await member.voice.setChannel(channel).then(
      () => true,
      () => false,
    );
    if (!moved) {
      // L'utilisateur a quitté le hub entre-temps.
      await deleteTempChannel(channel);
      return;
    }

    if (cfg.sendPanel) await sendPanel(channel).catch((err) => console.error('[tempvoice] panneau :', err));
  } catch (err) {
    console.error('[tempvoice] Échec de création du salon :', err);
  } finally {
    pending.delete(member.id);
  }
}

export async function deleteTempChannel(channel: VoiceBasedChannel): Promise<void> {
  channels.update((d) => {
    delete d[channel.id];
  });
  await channel.delete('Salon temporaire vide').catch((err: unknown) => {
    if (err instanceof DiscordAPIError && err.code === RESTJSONErrorCodes.UnknownChannel) return;
    console.error('[tempvoice] Échec de suppression :', err);
  });
}

// ---------------------------------------------------------------------------
// Événements
// ---------------------------------------------------------------------------

export async function onVoiceStateUpdate(oldState: VoiceState, newState: VoiceState): Promise<void> {
  if (newState.guild.id !== env.guildId || oldState.channelId === newState.channelId) return;

  // Départ d'un salon temporaire : suppression s'il est vide.
  const left = getTempChannel(oldState.guild, oldState.channelId);
  if (left && connectedCount(left) === 0) await deleteTempChannel(left);

  // Arrivée dans le hub : création d'un salon.
  const hubId = config.get().hubChannelId;
  if (hubId && newState.channelId === hubId && newState.channel && newState.member && !newState.member.user.bot) {
    await createTempChannel(newState.member, newState.channel);
  }
}

/** Au démarrage : nettoie les salons orphelins/vides et traite les gens déjà dans le hub. */
export async function resume(guild: Guild): Promise<void> {
  for (const id of Object.keys(channels.get())) {
    const channel = await guild.channels.fetch(id).catch(() => null);
    if (!channel?.isVoiceBased()) {
      channels.update((d) => {
        delete d[id];
      });
    } else if (connectedCount(channel) === 0) {
      await deleteTempChannel(channel);
    }
  }

  const hub = guild.channels.cache.get(config.get().hubChannelId ?? '');
  if (!hub?.isVoiceBased()) return;
  for (const state of guild.voiceStates.cache.filter((s) => s.channelId === hub.id).values()) {
    const member = state.member ?? (await guild.members.fetch(state.id).catch(() => null));
    if (member && !member.user.bot) await createTempChannel(member, hub);
  }
}
