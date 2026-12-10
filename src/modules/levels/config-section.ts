import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContainerBuilder,
  LabelBuilder,
  ModalBuilder,
  RoleSelectMenuBuilder,
  SectionBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { Colors, separator, text } from '../../ui.js';
import { cfgId, channelSelect, editable, field, label, selected, toggle, type ConfigSection } from '../config/section.js';
import { LEVELS_COLOR, syncAllRewards } from './engine.js';
import { config, members, sortedRewards } from './store.js';

const ID = 'levels';
const MAX_REWARDS = 25;
const RESET_WORD = 'RÉINITIALISER';

const input = (id: string, labelText: string, value: string, max: number, style = TextInputStyle.Short) =>
  new LabelBuilder()
    .setLabel(labelText)
    .setTextInputComponent(new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(max).setValue(value).setRequired(true));

/** Nombre entier compris dans [min, max], sinon null. */
function intIn(value: string, min: number, max: number): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** Les récompenses ont changé : on remet les rôles à jour en arrière-plan. */
function resync(guild: Parameters<typeof syncAllRewards>[0]) {
  syncAllRewards(guild).catch((err) => console.error('[levels] synchronisation des rôles :', err));
  return '\n-# Les rôles des membres sont en cours de mise à jour.';
}

export const configSection: ConfigSection = {
  id: ID,
  emoji: '⭐',
  name: 'Niveaux',
  description: 'Les membres gagnent de l’XP en écrivant et en vocal, et débloquent des rôles.',

  summary() {
    const c = config.get();
    if (!c.enabled) return '⏸️ Désactivé';
    const ranked = Object.values(members.get()).filter((s) => s.xp > 0).length;
    const rewards = Object.keys(c.rewards).length;
    return `✅ Actif · ${ranked} membre${ranked > 1 ? 's' : ''} classé${ranked > 1 ? 's' : ''} · ${rewards} récompense${rewards > 1 ? 's' : ''}`;
  },

  render() {
    const c = config.get();
    const rewards = sortedRewards();

    const container = new ContainerBuilder()
      .setAccentColor(c.enabled ? LEVELS_COLOR : Colors.neutral)
      .addTextDisplayComponents(text(`## ⭐ Niveaux\n-# ${this.description}`))
      .addSeparatorComponents(separator())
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
        new SectionBuilder()
          .addTextDisplayComponents(
            text(
              `**Récompenses**\n` +
                (rewards.length
                  ? rewards.map((r) => `\`Niv. ${String(r.level).padStart(3)}\` <@&${r.roleId}>`).join('\n')
                  : '-# Aucune. Les rôles doivent être placés sous celui du bot.'),
            ),
          )
          .setButtonAccessory(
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
        new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
          new ChannelSelectMenuBuilder()
            .setCustomId(cfgId(ID, 'ignored'))
            .setChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
              ChannelType.GuildVoice,
              ChannelType.GuildStageVoice,
              ChannelType.GuildForum,
              ChannelType.GuildCategory,
            )
            .setPlaceholder('Aucun salon exclu')
            .setMinValues(0)
            .setMaxValues(25)
            .setDefaultChannels(...c.ignoredChannelIds.slice(0, 25)),
        ),
      )
      .addActionRowComponents(
        new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder()
            .setCustomId(cfgId(ID, 'noXpRoles'))
            .setPlaceholder('Aucun rôle exclu')
            .setMinValues(0)
            .setMaxValues(25)
            .setDefaultRoles(...c.noXpRoleIds.slice(0, 25)),
        ),
      )
      .addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(label('Réinitialiser le classement', 'Remet l’XP de tous les membres à zéro (irréversible).'))
          .setButtonAccessory(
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
          input('min', 'XP minimum par message (0-1000)', String(c.messageXpMin), 4),
          input('max', 'XP maximum par message (0-1000)', String(c.messageXpMax), 4),
          input('cooldown', 'Délai entre deux gains, en secondes (0-3600)', String(c.cooldown), 4),
          input('voice', 'XP par minute en vocal (0 = désactivé)', String(c.voiceXp), 4),
        );
    },
    message: () =>
      new ModalBuilder()
        .setTitle('Message d’annonce')
        .addLabelComponents(
          input('message', 'Message', config.get().message, 500, TextInputStyle.Paragraph).setDescription(
            '{user} = mention, {name} = pseudo, {level} = niveau atteint',
          ),
        ),
    rewardAdd: () =>
      new ModalBuilder()
        .setTitle('Nouvelle récompense')
        .addLabelComponents(
          input('level', 'Niveau à atteindre (1-500)', '', 3).setDescription('Remplace la récompense existante de ce niveau.'),
          new LabelBuilder()
            .setLabel('Rôle à attribuer')
            .setRoleSelectMenuComponent(new RoleSelectMenuBuilder().setCustomId('role').setMinValues(1).setMaxValues(1)),
        ),
    reset: () =>
      new ModalBuilder()
        .setTitle('Réinitialiser le classement')
        .addLabelComponents(
          input('confirm', `Tape ${RESET_WORD} pour confirmer`, '', 20).setDescription(
            'Efface l’XP et les statistiques de tous les membres (les rôles restent).',
          ),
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
        return `✅ ${config.get().stackRewards ? 'Les récompenses se cumulent.' : 'Seule la plus haute récompense est gardée.'}${resync(i.guild)}`;

      case 'gains': {
        const min = intIn(field(i, 'min'), 0, 1000);
        const max = intIn(field(i, 'max'), 0, 1000);
        const cooldown = intIn(field(i, 'cooldown'), 0, 3600);
        const voice = intIn(field(i, 'voice'), 0, 1000);
        if (min === null || max === null || cooldown === null || voice === null) {
          return '❌ Valeurs invalides : XP entre 0 et 1000, délai entre 0 et 3600 secondes.';
        }
        if (min > max) return '❌ Le minimum doit être inférieur ou égal au maximum.';
        config.update((c) => {
          c.messageXpMin = min;
          c.messageXpMax = max;
          c.cooldown = cooldown;
          c.voiceXp = voice;
        });
        return '✅ Gains mis à jour.';
      }

      case 'message': {
        const message = field(i, 'message');
        if (!message) return '❌ Le message ne peut pas être vide.';
        config.update((c) => (c.message = message));
        return '✅ Message mis à jour.';
      }

      case 'channel': {
        const [channelId] = selected(i);
        config.update((c) => (c.announceChannelId = channelId ?? null));
        return channelId ? `✅ Les passages de niveau seront annoncés dans <#${channelId}>.` : '✅ Annonces dans le salon de l’activité.';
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
        if (level === null) return '❌ Le niveau doit être un nombre entre 1 et 500.';
        if (!role) return '❌ Choisis un rôle.';
        const guildRole = i.guild.roles.cache.get(role.id);
        if (!guildRole || guildRole.managed || guildRole.id === i.guild.id) {
          return '❌ Ce rôle ne peut pas être attribué (rôle d’intégration ou @everyone).';
        }
        const me = i.guild.members.me;
        if (me && guildRole.position >= me.roles.highest.position) {
          return `❌ ${guildRole} est au-dessus du rôle du bot : déplace-le plus bas dans la liste des rôles.`;
        }
        if (!(String(level) in config.get().rewards) && Object.keys(config.get().rewards).length >= MAX_REWARDS) {
          return `❌ ${MAX_REWARDS} récompenses maximum.`;
        }
        config.update((c) => (c.rewards[String(level)] = role.id));
        return `✅ ${guildRole} sera donné au niveau ${level}.${resync(i.guild)}`;
      }

      case 'rewardRemove': {
        const [level] = selected(i);
        if (!level) return;
        config.update((c) => {
          delete c.rewards[level];
        });
        return `🗑️ Récompense du niveau ${level} retirée.${resync(i.guild)}`;
      }

      case 'reset': {
        if (field(i, 'confirm').toUpperCase() !== RESET_WORD && field(i, 'confirm').toUpperCase() !== 'REINITIALISER') {
          return '❌ Confirmation incorrecte : rien n’a été effacé.';
        }
        members.update((all) => {
          for (const id of Object.keys(all)) delete all[id];
        });
        return '🗑️ Le classement a été réinitialisé.';
      }
    }
  },
};
