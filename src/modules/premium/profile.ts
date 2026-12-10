import { RateLimitError, type Attachment, type ContainerBuilder, type Guild } from 'discord.js';
import { error, warning } from '../../ui.js';
import { isServerPremium, profile, type BotProfile } from './store.js';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif'];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Erreur dont le message est destiné à l'utilisateur. */
export class ProfileError extends Error {}

/** Télécharge une image envoyée dans un formulaire (les liens Discord expirent). */
export async function downloadImage(attachment: Attachment): Promise<string> {
  const type = attachment.contentType?.split(';')[0] ?? '';
  if (!IMAGE_TYPES.includes(type)) throw new ProfileError(`\`${attachment.name}\` n’est pas une image PNG, JPG ou GIF.`);
  if (attachment.size > MAX_IMAGE_BYTES) throw new ProfileError(`\`${attachment.name}\` dépasse 10 Mo.`);
  const response = await fetch(attachment.url);
  if (!response.ok) throw new ProfileError(`Impossible de télécharger \`${attachment.name}\`.`);
  return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`;
}

/** Modifications du profil : seuls les champs présents changent, null remet la valeur par défaut. */
export interface ProfileChanges {
  nick?: string | null;
  bio?: string | null;
  /** Data URI. */
  avatar?: string | null;
  banner?: string | null;
}

/** Applique des modifications sur Discord, puis les enregistre. */
export async function updateProfile(guild: Guild, changes: ProfileChanges): Promise<void> {
  if (!Object.keys(changes).length) return;
  const me = await guild.members.editMe(changes);
  profile.update((p) => {
    if (changes.nick !== undefined) p.nick = changes.nick;
    if (changes.bio !== undefined) p.bio = changes.bio;
    if (changes.avatar !== undefined) p.avatar = !changes.avatar ? null : { data: changes.avatar, url: me.avatarURL({ size: 256 }) };
    if (changes.banner !== undefined) p.banner = !changes.banner ? null : { data: changes.banner, url: me.bannerURL({ size: 1024 }) };
  });
}

/**
 * Met le profil en accord avec l'abonnement : personnalisé si actif, par défaut sinon.
 * Les réglages enregistrés sont conservés. Renvoie false s'il n'y avait rien à faire.
 */
export async function syncProfile(guild: Guild): Promise<boolean> {
  const { nick, bio, avatar, banner }: BotProfile = profile.get();
  const custom = { nick, bio, avatar: avatar?.data ?? null, banner: banner?.data ?? null };
  // On ne touche qu'à ce qui a été personnalisé (un pseudo donné à la main au bot est laissé tel quel).
  const changes = Object.fromEntries(
    Object.entries(custom).flatMap(([key, value]) => (value === null ? [] : [[key, isServerPremium() ? value : null]])),
  ) as ProfileChanges;
  if (!Object.keys(changes).length) return false;

  if (isServerPremium()) await updateProfile(guild, changes);
  else await guild.members.editMe(changes);
  return true;
}

/** Message expliquant pourquoi le profil n'a pas pu être modifié. */
export function profileFailure(err: unknown): ContainerBuilder {
  if (err instanceof ProfileError) return error(err.message);
  if (err instanceof RateLimitError) {
    return warning('Discord limite les changements de profil.', `Réessaie dans ${Math.ceil(err.timeToReset / 60_000)} min.`);
  }
  console.error('[premium] profil :', err);
  return error('Discord a refusé la modification du profil.', err instanceof Error ? err.message.slice(0, 500) : undefined);
}
