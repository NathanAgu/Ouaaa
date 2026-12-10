import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  LabelBuilder,
  ModalBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import { plural } from '../../format.js';
import { buttonRow, error, panel, separator, success, textInput } from '../../ui.js';
import {
  cfgId,
  channelSelect,
  editable,
  field,
  label,
  MAX_SELECTED,
  roleSelect,
  selected,
  toggle,
  type ConfigSection,
} from '../config/section.js';
import { syncAllRewards } from './engine.js';
import { config, members, sortedRewards } from './store.js';

const ID = 'levels';
const MAX_REWARDS = 25;
const RESET_WORD = 'RÉINITIALISER';

/** Nombre entier compris dans [min, max], sinon null. */
function intIn(value: string, min: number, max: number): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** Les récompenses ont changé : on remet les rôles à jour en arrière-plan. */
function resync(guild: Parameters<typeof syncAllRewards>[0]) {
  syncAllRewards(guild).catch((err) => console.error('[levels] synchronisation des rôles :', err));
  return 'Les rôles des membres sont en cours de mise à jour.';
}

export const configSection: ConfigSection = {
  id: ID,
  emoji: '⭐',
  name: 'Niveaux',
  description: 'De l’XP pour les messages et le temps en vocal, des rôles à débloquer en montant de niveau.',

  summary() {
    const c = config.get();
    if (!c.enabled) return '⏸️ Désactivé';
    const ranked = Object.values(members.get()).filter((s) => s.xp > 0).length;
    const rewards = Object.keys(c.rewards).length;
    return `✅ Actif · ${plural(ranked, 'membre classé')} · ${plural(rewards, 'récompense')}`;
  },

  render() {
    const c = config.get();
    const rewards = sortedRewards();

    const container = panel({ title: '⭐ Niveaux', description: this.description })
      .addSectionComponents(
        toggle(ID, 'enabled', 'Gain d’XP', 'Les données sont conservées quand le module est désactivé.', c.enabled),
        editable(
          ID,
          'gains',
          'Gains',
          `💬 ${c.messageXpMin}-${c.messageXpMax} XP par message (toutes les ${c.cooldown} s max) · ` +
            `🎙️ ${c.voiceXp ? `${c.voiceXp} XP par minute en vocal` : 'pas d’XP en vocal'}`,
        ),
      )
      .addSeparatorComponents(separator())
      .addSectionComponents(
        toggle(ID, 'announce', 'Annoncer les passages de niveau', 'Message avec l’avatar du membre et ses nouveaux rôles.', c.announce),
        editable(ID, 'message', 'Message d’annonce', `« ${c.message.slice(0, 80)} »`),
      )
      .addActionRowComponents(
        channelSelect(
          ID,
          'channel',
          [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          c.announceChannelId,
          'Annonces dans le salon de l’activité (choisir un salon fixe…)',
        ),
      )
      .addSeparatorComponents(separator())
      .addSectionComponents(
        buttonRow(
          `**Récompenses**\n` +
            (rewards.length
              ? rewards.map((r) => `\`Niv. ${String(r.level).padStart(3)}\` <@&${r.roleId}>`).join('\n')
              : '-# Aucune. Les rôles doivent être placés sous celui du bot.'),
          new ButtonBuilder()
            .setCustomId(cfgId(ID, 'rewardAdd'))
            .setLabel('Ajouter')
            .setEmoji('➕')
            .setStyle(ButtonStyle.Success)
            .setDisabled(rewards.length >= MAX_REWARDS),
        ),
      );

    if (rewards.length) {
      container.addActionRowComponents(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(cfgId(ID, 'rewardRemove'))
            .setPlaceholder('Retirer une récompense…')
            .addOptions(rewards.map((r) => ({ label: `Niveau ${r.level}`, value: String(r.level), emoji: '🗑️' }))),
        ),
      );
    }

    container
      .addSectionComponents(
        toggle(
          ID,
          'stack',
          'Cumuler les récompenses',
          c.stackRewards ? 'Les membres gardent tous les rôles débloqués.' : 'Seul le rôle du plus haut niveau atteint est gardé.',
          c.stackRewards,
        ),
      )
      .addTextDisplayComponents(label('Exclusions', 'Salons/catégories et rôles qui ne rapportent pas d’XP.'))
      .addActionRowComponents(
        channelSelect(
          ID,
          'ignored',
          [
            ChannelType.GuildText,
            ChannelType.GuildAnnouncement,
            ChannelType.GuildVoice,
            ChannelType.GuildStageVoice,
            ChannelType.GuildForum,
            ChannelType.GuildCategory,
          ],
          c.ignoredChannelIds,
          'Aucun salon exclu',
          MAX_SELECTED,
        ),
      )
      .addActionRowComponents(roleSelect(ID, 'noXpRoles', c.noXpRoleIds, 'Aucun rôle exclu', MAX_SELECTED))
      .addSectionComponents(
        buttonRow(
          label('Réinitialiser le classement', 'Remet l’XP de tous les membres à zéro (irréversible).'),
          new ButtonBuilder().setCustomId(cfgId(ID, 'reset')).setLabel('Réinitialiser').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
        ),
      );

    return container;
  },

  modals: {
    gains: () => {
      const c = config.get();
      return new ModalBuilder()
        .setTitle('Gains d’XP')
        .addLabelComponents(
          textInput({ id: 'min', label: 'XP minimum par message (0-1000)', value: String(c.messageXpMin), max: 4 }),
          textInput({ id: 'max', label: 'XP maximum par message (0-1000)', value: String(c.messageXpMax), max: 4 }),
          textInput({ id: 'cooldown', label: 'Délai entre deux gains, en secondes (0-3600)', value: String(c.cooldown), max: 4 }),
          textInput({ id: 'voice', label: 'XP par minute en vocal (0 = désactivé)', value: String(c.voiceXp), max: 4 }),
        );
    },
    message: () =>
      new ModalBuilder()
        .setTitle('Message d’annonce')
        .addLabelComponents(
          textInput({
            id: 'message',
            label: 'Message',
            value: config.get().message,
            max: 500,
            paragraph: true,
            description: '{user} = mention, {name} = pseudo, {level} = niveau atteint',
          }),
        ),
    rewardAdd: () =>
      new ModalBuilder()
        .setTitle('Nouvelle récompense')
        .addLabelComponents(
          textInput({
            id: 'level',
            label: 'Niveau à atteindre (1-500)',
            max: 3,
            description: 'Remplace la récompense existante de ce niveau.',
          }),
          new LabelBuilder()
            .setLabel('Rôle à attribuer')
            .setRoleSelectMenuComponent(new RoleSelectMenuBuilder().setCustomId('role').setMinValues(1).setMaxValues(1)),
        ),
    reset: () =>
      new ModalBuilder()
        .setTitle('Réinitialiser le classement')
        .addLabelComponents(
          textInput({
            id: 'confirm',
            label: `Tape ${RESET_WORD} pour confirmer`,
            max: 20,
            description: 'Efface l’XP et les statistiques de tous les membres (les rôles restent).',
          }),
        ),
  },

  async handle(i, action) {
    switch (action) {
      case 'enabled':
        config.update((c) => (c.enabled = !c.enabled));
        return;

      case 'announce':
        config.update((c) => (c.announce = !c.announce));
        return;

      case 'stack':
        config.update((c) => (c.stackRewards = !c.stackRewards));
        return success(config.get().stackRewards ? 'Les récompenses se cumulent.' : 'Seule la plus haute récompense est gardée.', resync(i.guild));

      case 'gains': {
        const min = intIn(field(i, 'min'), 0, 1000);
        const max = intIn(field(i, 'max'), 0, 1000);
        const cooldown = intIn(field(i, 'cooldown'), 0, 3600);
        const voice = intIn(field(i, 'voice'), 0, 1000);
        if (min === null || max === null || cooldown === null || voice === null) {
          return error('Valeurs invalides : XP entre 0 et 1000, délai entre 0 et 3600 secondes.');
        }
        if (min > max) return error('Le minimum doit être inférieur ou égal au maximum.');
        config.update((c) => {
          c.messageXpMin = min;
          c.messageXpMax = max;
          c.cooldown = cooldown;
          c.voiceXp = voice;
        });
        return success('Gains mis à jour.');
      }

      case 'message': {
        const message = field(i, 'message');
        if (!message) return error('Le message ne peut pas être vide.');
        config.update((c) => (c.message = message));
        return success('Message mis à jour.');
      }

      case 'channel': {
        const [channelId] = selected(i);
        config.update((c) => (c.announceChannelId = channelId ?? null));
        return success(channelId ? `Les passages de niveau seront annoncés dans <#${channelId}>.` : 'Annonces dans le salon de l’activité.');
      }

      case 'ignored':
        config.update((c) => (c.ignoredChannelIds = selected(i)));
        return;

      case 'noXpRoles':
        config.update((c) => (c.noXpRoleIds = selected(i)));
        return;

      case 'rewardAdd': {
        if (!i.isModalSubmit()) return;
        const level = intIn(field(i, 'level'), 1, 500);
        const role = i.fields.getSelectedRoles('role', true).first();
        if (level === null) return error('Le niveau doit être un nombre entre 1 et 500.');
        if (!role) return error('Choisis un rôle.');
        const guildRole = i.guild.roles.cache.get(role.id);
        if (!guildRole || guildRole.managed || guildRole.id === i.guild.id) {
          return error('Ce rôle ne peut pas être attribué (rôle d’intégration ou @everyone).');
        }
        const me = i.guild.members.me;
        if (me && guildRole.position >= me.roles.highest.position) {
          return error(`${guildRole} est au-dessus du rôle du bot : déplace-le plus bas dans la liste des rôles.`);
        }
        if (!(String(level) in config.get().rewards) && Object.keys(config.get().rewards).length >= MAX_REWARDS) {
          return error(`${MAX_REWARDS} récompenses maximum.`);
        }
        config.update((c) => (c.rewards[String(level)] = role.id));
        return success(`${guildRole} sera donné au niveau ${level}.`, resync(i.guild));
      }

      case 'rewardRemove': {
        const [level] = selected(i);
        if (!level) return;
        config.update((c) => {
          delete c.rewards[level];
        });
        return success(`Récompense du niveau ${level} retirée.`, resync(i.guild));
      }

      case 'reset': {
        if (field(i, 'confirm').toUpperCase() !== RESET_WORD && field(i, 'confirm').toUpperCase() !== 'REINITIALISER') {
          return error('Confirmation incorrecte : rien n’a été effacé.');
        }
        members.update((all) => {
          for (const id of Object.keys(all)) delete all[id];
        });
        return success('Le classement a été réinitialisé.');
      }
    }
  },
};
