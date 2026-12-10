import {
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  time,
  TimestampStyles,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ContainerBuilder,
} from 'discord.js';
import { buttonRow, emptyState, ephemeral, error, panel, separator, success, text, v2 } from '../../ui.js';
import { profileFailure, syncProfile } from './profile.js';
import {
  isServerPremium,
  isUserGifted,
  ownUserSince,
  serverSubscription,
  setServerPremium,
  setUserPremium,
} from './store.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('premium')
    .setDescription('Abonnements premium utilisateur et serveur (simulation)')
    .setDefaultMemberPermissions(F.ManageGuild),
];

export const commandNames = new Set(commands.map((c) => c.name));

interface Feature {
  emoji: string;
  name: string;
  description: string;
}

/** Avantages affichés dans /premium. */
const USER_FEATURES: Feature[] = [];
const SERVER_FEATURES: Feature[] = [
  { emoji: '🎨', name: 'Profil du bot', description: 'Pseudo, avatar, bannière et bio propres au serveur, à régler dans `/config`.' },
  { emoji: '🎁', name: 'Premium utilisateur offert', description: 'Pour la personne qui prend l’abonnement, tant qu’il est actif.' },
];

const featureList = (features: Feature[]) =>
  features.length
    ? text(features.map((f) => `${f.emoji} **${f.name}**\n-# ${f.description}`).join('\n'))
    : emptyState('Aucun avantage disponible pour l’instant.');

const date = (ms: number) => time(new Date(ms), TimestampStyles.LongDateShortTime);

/** L'état visé est dans l'ID : un double clic ne fait pas l'inverse de ce qui est demandé. */
const subscriptionButton = (kind: 'user' | 'server', active: boolean) =>
  new ButtonBuilder()
    .setCustomId(`prem:${kind}:${active ? 'off' : 'on'}`)
    .setLabel(active ? 'Activé' : 'Désactivé')
    .setStyle(active ? ButtonStyle.Success : ButtonStyle.Danger);

function userStatus(own: number | null, gifted: boolean): string {
  if (own !== null) return `Actif depuis le ${date(own)}.${gifted ? ' Aussi offert avec l’abonnement serveur.' : ''}`;
  return gifted ? '🎁 Offert avec ton abonnement serveur.' : 'Des avantages personnels, pour toi seul.';
}

function premiumPanel(userId: string): ContainerBuilder {
  const own = ownUserSince(userId);
  const gifted = isUserGifted(userId);
  const server = serverSubscription();

  return panel({ title: '💎 Premium', description: 'Simulation des deux abonnements, sans paiement.' })
    .addSectionComponents(
      buttonRow(
        `### 👤 Premium utilisateur\n-# ${userStatus(own, gifted)}`,
        // Offert : il suit l'abonnement serveur, il n'y a rien à désactiver ici.
        subscriptionButton('user', own !== null || gifted).setDisabled(own === null && gifted),
      ),
    )
    .addTextDisplayComponents(featureList(USER_FEATURES))
    .addSeparatorComponents(separator())
    .addSectionComponents(
      buttonRow(
        '### 🏠 Premium serveur\n-# ' +
          (server
            ? `Actif depuis le ${date(server.since)}${server.buyerId ? `, pris par <@${server.buyerId}>` : ''}.`
            : 'Des avantages pour tout le serveur.'),
        subscriptionButton('server', server !== null),
      ),
    )
    .addTextDisplayComponents(featureList(SERVER_FEATURES));
}

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  await i.reply(ephemeral(premiumPanel(i.user.id)));
}

export async function handleButton(i: ButtonInteraction<'cached'>): Promise<void> {
  if (!i.memberPermissions.has(F.ManageGuild)) {
    return void (await i.reply(ephemeral(error('Il faut la permission « Gérer le serveur ».'))));
  }
  await i.deferUpdate();
  const [, kind, state] = i.customId.split(':');
  const active = state === 'on';
  const feedback =
    kind === 'server' ? await toggleServer(i, active) : kind === 'user' ? toggleUser(i.user.id, active) : [];
  await i.editReply(v2(...feedback, premiumPanel(i.user.id)));
}

function toggleUser(userId: string, active: boolean): ContainerBuilder[] {
  if (active === (ownUserSince(userId) !== null)) return [];
  // Panneau resté ouvert pendant que l'abonnement serveur était pris.
  if (active && isUserGifted(userId)) return [];
  setUserPremium(active, userId);
  if (active) return [success('Premium utilisateur activé.')];
  return [
    isUserGifted(userId)
      ? success('Ton abonnement utilisateur est désactivé.', 'Tu gardes ses avantages : ils sont offerts avec l’abonnement serveur.')
      : success('Premium utilisateur désactivé.'),
  ];
}

async function toggleServer(i: ButtonInteraction<'cached'>, active: boolean): Promise<ContainerBuilder[]> {
  if (active === isServerPremium()) return [];
  setServerPremium(active, i.user.id);

  const details = active ? ['Le premium utilisateur t’est offert.'] : ['Le premium utilisateur offert avec lui prend fin aussi.'];
  const failures: ContainerBuilder[] = [];
  try {
    if (await syncProfile(i.guild)) {
      details.push(
        active
          ? 'Le profil personnalisé du bot a été réappliqué.'
          : 'Le bot a repris son profil par défaut. Tes réglages sont conservés.',
      );
    }
  } catch (err) {
    failures.push(profileFailure(err));
  }
  return [success(active ? 'Premium serveur activé.' : 'Premium serveur désactivé.', details.join(' ')), ...failures];
}
