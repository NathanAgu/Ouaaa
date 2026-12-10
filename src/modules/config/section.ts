import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContainerBuilder,
  RoleSelectMenuBuilder,
  UserSelectMenuBuilder,
  type AnySelectMenuInteraction,
  type ButtonInteraction,
  type ModalBuilder,
  type ModalSubmitInteraction,
} from 'discord.js';
import { buttonRow, separator, text } from '../../ui.js';

export type ConfigInteraction =
  | ButtonInteraction<'cached'>
  | AnySelectMenuInteraction<'cached'>
  | ModalSubmitInteraction<'cached'>;

/**
 * Section du panneau /config, fournie par chaque module.
 * Les composants utilisent des customId de la forme `cfg:<id>:<action>`.
 */
export interface ConfigSection {
  id: string;
  emoji: string;
  name: string;
  description: string;
  /** Le module fonctionne-t-il actuellement ? */
  active(): boolean;
  /** Ligne d'état affichée sur l'accueil. */
  summary(): string;
  /** Vue détaillée du module, avec ses contrôles. */
  render(): ContainerBuilder;
  /** Actions qui ouvrent une modale (le bouton l'affiche, la soumission revient sur la même action). */
  modals?: Record<string, () => ModalBuilder>;
  /** Applique une action ; renvoie un message de retour (success, error, warning) à afficher au-dessus de la vue. */
  handle(i: ConfigInteraction, action: string): Promise<ContainerBuilder | void>;
}

export const cfgId = (section: string, action: string) => `cfg:${section}:${action}`;

/** Bouton d'action du panneau : un emoji sans libellé, donc toujours à côté d'un texte qui l'explique. */
export const iconButton = (section: string, action: string, emoji: string, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(cfgId(section, action)).setEmoji(emoji).setStyle(style);

/** Début de la page d'un module : partie titre commune, avec son état à droite (bouton verrouillé, le seul avec un libellé). */
export function sectionPanel(section: ConfigSection): ContainerBuilder {
  const active = section.active();
  return new ContainerBuilder()
    .addSectionComponents(
      buttonRow(
        `## ${section.emoji} ${section.name}\n${section.description}`,
        new ButtonBuilder()
          .setCustomId(cfgId(section.id, 'status'))
          .setLabel(active ? 'Activé' : 'Désactivé')
          .setStyle(active ? ButtonStyle.Success : ButtonStyle.Danger)
          .setDisabled(true),
      ),
    )
    .addSeparatorComponents(separator());
}

/** Titre + explication d'un réglage. */
export const label = (title: string, description: string) => text(`**${title}**\n-# ${description}`);

/** Interrupteur : texte à gauche, bouton ✅ vert (activé) ou ✖️ rouge (désactivé) à droite. */
export function toggle(section: string, action: string, title: string, description: string, enabled: boolean) {
  return buttonRow(
    label(title, description),
    iconButton(section, action, enabled ? '✅' : '✖️', enabled ? ButtonStyle.Success : ButtonStyle.Danger),
  );
}

/** Réglage modifiable via une modale : texte à gauche, bouton 🖍️ à droite. */
export function editable(section: string, action: string, title: string, description: string) {
  return buttonRow(label(title, description), iconButton(section, action, '🖍️'));
}

/** Salons où un membre peut être actif (exclusions des niveaux et des statistiques). */
export const TRACKED_CHANNEL_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
  ChannelType.GuildCategory,
];

type Selection = string | string[] | null;

export const MAX_SELECTED = 25;
/** Discord refuse plus de valeurs par défaut que le maximum sélectionnable. */
const defaults = (current: Selection, max: number) => [current ?? []].flat().slice(0, max);

/** Sélecteur de salon (vider la sélection remet la valeur à null) ; `max` > 1 pour un choix multiple. */
export function channelSelect(section: string, action: string, types: ChannelType[], current: Selection, placeholder: string, max = 1) {
  const menu = new ChannelSelectMenuBuilder()
    .setCustomId(cfgId(section, action))
    .setChannelTypes(...types)
    .setPlaceholder(placeholder)
    .setMinValues(0)
    .setMaxValues(max);
  const ids = defaults(current, max);
  if (ids.length) menu.setDefaultChannels(...ids);
  return new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu);
}

export function roleSelect(section: string, action: string, current: Selection, placeholder: string, max = 1) {
  const menu = new RoleSelectMenuBuilder()
    .setCustomId(cfgId(section, action))
    .setPlaceholder(placeholder)
    .setMinValues(0)
    .setMaxValues(max);
  const ids = defaults(current, max);
  if (ids.length) menu.setDefaultRoles(...ids);
  return new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(menu);
}

export function userSelect(section: string, action: string, current: Selection, placeholder: string, max = MAX_SELECTED) {
  const menu = new UserSelectMenuBuilder()
    .setCustomId(cfgId(section, action))
    .setPlaceholder(placeholder)
    .setMinValues(0)
    .setMaxValues(max);
  const ids = defaults(current, max);
  if (ids.length) menu.setDefaultUsers(...ids);
  return new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu);
}

/** Valeurs d'un menu de sélection (vide si l'interaction n'en est pas un). */
export const selected = (i: ConfigInteraction): string[] => (i.isAnySelectMenu() ? i.values : []);

/** Valeur d'un champ de modale (chaîne vide si absent). */
export const field = (i: ConfigInteraction, id: string): string =>
  i.isModalSubmit() ? i.fields.getTextInputValue(id).trim() : '';
