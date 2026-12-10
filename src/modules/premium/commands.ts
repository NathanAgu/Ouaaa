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
import { buttonRow, ephemeral, error, panel, separator, success, text, v2 } from '../../ui.js';
import { profileFailure, syncProfile } from './profile.js';
import { isPremium, premiumSince, setPremium } from './store.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('premium')
    .setDescription('Abonnement premium du serveur (simulation)')
    .setDefaultMemberPermissions(F.ManageGuild),
];

export const commandNames = new Set(commands.map((c) => c.name));

/** Avantages affichés dans /premium. */
const FEATURES = [
  { emoji: '🎨', name: 'Profil du bot', description: 'Pseudo, avatar, bannière et bio propres au serveur, à régler dans `/config`.' },
];

function premiumPanel(): ContainerBuilder {
  const active = isPremium();
  const since = premiumSince();
  return panel({ title: '💎 Premium', description: 'Les avantages de l’abonnement serveur.' })
    .addTextDisplayComponents(text(FEATURES.map((f) => `${f.emoji} **${f.name}**\n-# ${f.description}`).join('\n')))
    .addSeparatorComponents(separator())
    .addSectionComponents(
      buttonRow(
        '**Abonnement simulé**\n-# ' +
          (since ? `Actif depuis le ${time(new Date(since), TimestampStyles.LongDateShortTime)}.` : 'Pour tester les avantages, sans paiement.'),
        // L'état visé est dans l'ID : un double clic ne fait pas l'inverse de ce qui est demandé.
        new ButtonBuilder()
          .setCustomId(`prem:${active ? 'off' : 'on'}`)
          .setLabel(active ? 'Activé' : 'Désactivé')
          .setStyle(active ? ButtonStyle.Success : ButtonStyle.Secondary),
      ),
    );
}

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  await i.reply(ephemeral(premiumPanel()));
}

export async function handleButton(i: ButtonInteraction<'cached'>): Promise<void> {
  if (!i.memberPermissions.has(F.ManageGuild)) {
    return void (await i.reply(ephemeral(error('Il faut la permission « Gérer le serveur ».'))));
  }
  await i.deferUpdate();
  const active = i.customId === 'prem:on';
  if (active === isPremium()) return void (await i.editReply(v2(premiumPanel())));

  setPremium(active);
  const feedback = [success(active ? 'Abonnement premium activé.' : 'Abonnement premium désactivé.')];
  try {
    if (await syncProfile(i.guild)) {
      feedback[0] = active
        ? success('Abonnement premium activé.', 'Le profil personnalisé du bot a été réappliqué.')
        : success('Abonnement premium désactivé.', 'Le bot a repris son profil par défaut. Tes réglages sont conservés.');
    }
  } catch (err) {
    feedback.push(profileFailure(err));
  }
  await i.editReply(v2(...feedback, premiumPanel()));
}
