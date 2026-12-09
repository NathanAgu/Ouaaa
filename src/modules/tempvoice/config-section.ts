import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { Colors, separator, text } from '../../ui.js';
import { cfgId, channelSelect, editable, field, label, selected, toggle, type ConfigSection } from '../config/section.js';
import { createCategory, createHub } from './commands.js';
import { config } from './store.js';

const ID = 'tempvoice';

const input = (id: string, labelText: string, value: string, max: number, required = true) => {
  const builder = new TextInputBuilder()
    .setCustomId(id)
    .setLabel(labelText)
    .setStyle(TextInputStyle.Short)
    .setMaxLength(max)
    .setRequired(required);
  if (value) builder.setValue(value);
  return new ActionRowBuilder<TextInputBuilder>().addComponents(builder);
};

export const configSection: ConfigSection = {
  id: ID,
  emoji: '🔊',
  name: 'Salons vocaux temporaires',
  description: 'Un salon « Rejoindre pour créer » qui génère un salon vocal personnel.',

  summary() {
    const c = config.get();
    return c.hubChannelId ? `✅ Actif · hub <#${c.hubChannelId}>` : '⏸️ Désactivé';
  },

  render() {
    const c = config.get();
    const container = new ContainerBuilder()
      .setAccentColor(c.hubChannelId ? Colors.success : Colors.neutral)
      .addTextDisplayComponents(text(`## 🔊 Salons vocaux temporaires\n-# ${this.description}`))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(label('Salon hub', 'Rejoindre ce salon crée un salon vocal. Vide la sélection pour désactiver le module.'))
      .addActionRowComponents(channelSelect(ID, 'hub', [ChannelType.GuildVoice], c.hubChannelId, 'Choisir le salon hub…'));

    if (!c.hubChannelId) {
      container.addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(cfgId(ID, 'create-hub'))
            .setLabel('Créer une catégorie et un hub')
            .setEmoji('➕')
            .setStyle(ButtonStyle.Primary),
        ),
      );
    }

    return container
      .addTextDisplayComponents(label('Catégorie', 'Où créer les salons. Sans sélection : la catégorie du hub.'))
      .addActionRowComponents(channelSelect(ID, 'category', [ChannelType.GuildCategory], c.categoryId, 'Catégorie du hub'))
      .addSeparatorComponents(separator())
      .addSectionComponents(
        editable(
          ID,
          'defaults',
          'Réglages par défaut',
          `Nom \`${c.nameTemplate}\` · limite ${c.defaultLimit || '∞'} · bitrate ${c.bitrate ? `${c.bitrate} kbps` : 'défaut'}`,
        ),
        toggle(ID, 'panel', 'Panneau automatique', 'Poste le panneau de contrôle dans le chat du salon à sa création.', c.sendPanel),
        toggle(
          ID,
          'remember',
          'Mémoriser les réglages',
          'Réapplique le nom, la limite et les accès d’un membre à ses prochains salons.',
          c.rememberSettings,
        ),
      );
  },

  modals: {
    defaults: () => {
      const c = config.get();
      return new ModalBuilder()
        .setTitle('Réglages par défaut')
        .addComponents(
          input('name', 'Nom ({user}, {username}, {count})', c.nameTemplate, 100),
          input('limit', 'Limite de membres (0 = illimité)', String(c.defaultLimit), 2),
          input('bitrate', 'Bitrate en kbps (vide = défaut Discord)', c.bitrate ? String(c.bitrate) : '', 3, false),
        );
    },
  },

  async handle(i, action) {
    switch (action) {
      case 'hub': {
        const [hubId] = selected(i);
        config.update((c) => (c.hubChannelId = hubId ?? null));
        return hubId ? `✅ Hub défini : <#${hubId}>.` : '⏸️ Module désactivé.';
      }
      case 'create-hub': {
        const category = await createCategory(i.guild);
        const hub = await createHub(i.guild, category.id);
        config.update((c) => {
          c.hubChannelId = hub.id;
          c.categoryId = category.id;
        });
        return `✅ Hub créé : ${hub}.`;
      }
      case 'category': {
        const [categoryId] = selected(i);
        config.update((c) => (c.categoryId = categoryId ?? null));
        return categoryId ? `✅ Les salons seront créés dans <#${categoryId}>.` : '✅ Les salons seront créés dans la catégorie du hub.';
      }
      case 'defaults': {
        const name = field(i, 'name');
        const limit = Number(field(i, 'limit'));
        const rawBitrate = field(i, 'bitrate');
        const bitrate = rawBitrate ? Number(rawBitrate) : null;
        if (!name) return '❌ Le nom ne peut pas être vide.';
        if (!Number.isInteger(limit) || limit < 0 || limit > 99) return '❌ La limite doit être un nombre entre 0 et 99.';
        if (bitrate !== null && (!Number.isInteger(bitrate) || bitrate < 8 || bitrate > 384)) {
          return '❌ Le bitrate doit être entre 8 et 384 kbps (ou vide).';
        }
        config.update((c) => {
          c.nameTemplate = name;
          c.defaultLimit = limit;
          c.bitrate = bitrate;
        });
        return '✅ Réglages par défaut enregistrés.';
      }
      case 'panel':
        config.update((c) => (c.sendPanel = !c.sendPanel));
        return;
      case 'remember':
        config.update((c) => (c.rememberSettings = !c.rememberSettings));
        return;
    }
  },
};
