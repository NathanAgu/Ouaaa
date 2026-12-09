import {
  ChannelType,
  ContainerBuilder,
  MessageFlags,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
} from 'discord.js';
import { Colors, EPHEMERAL_V2, ephemeralNotice, NO_MENTIONS, notice, separator, text, V2 } from '../../ui.js';
import { findOwnedChannel, getTempChannel } from './channels.js';
import { buildPanel } from './panel.js';
import { config } from './store.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('vocal')
    .setDescription('Affiche le panneau de contrôle de ton salon vocal temporaire'),

  new SlashCommandBuilder()
    .setName('tempvoice')
    .setDescription('Configuration des salons vocaux temporaires')
    .setDefaultMemberPermissions(F.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Définit le salon "Rejoindre pour créer" (le crée si non fourni)')
        .addChannelOption((o) =>
          o.setName('hub').setDescription('Salon vocal existant à utiliser comme hub').addChannelTypes(ChannelType.GuildVoice),
        )
        .addChannelOption((o) =>
          o
            .setName('categorie')
            .setDescription('Catégorie où créer les salons (par défaut : celle du hub)')
            .addChannelTypes(ChannelType.GuildCategory),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('config')
        .setDescription('Modifie les réglages par défaut des salons')
        .addStringOption((o) =>
          o.setName('nom').setDescription('Modèle de nom. Variables : {user}, {username}, {count}').setMaxLength(100),
        )
        .addIntegerOption((o) =>
          o.setName('limite').setDescription('Limite de membres par défaut (0 = illimité)').setMinValue(0).setMaxValue(99),
        )
        .addIntegerOption((o) =>
          o.setName('bitrate').setDescription('Bitrate en kbps (0 = défaut Discord)').setMinValue(0).setMaxValue(384),
        )
        .addBooleanOption((o) => o.setName('panneau').setDescription('Envoyer le panneau dans le chat du salon à sa création'))
        .addBooleanOption((o) =>
          o.setName('memoriser').setDescription('Mémoriser les réglages de chaque membre pour ses prochains salons'),
        ),
    )
    .addSubcommand((s) => s.setName('afficher').setDescription('Affiche la configuration actuelle'))
    .addSubcommand((s) => s.setName('desactiver').setDescription('Désactive la création de salons temporaires')),
];

export const commandNames = new Set(commands.map((c) => c.name));

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  if (i.commandName === 'vocal') return vocal(i);

  switch (i.options.getSubcommand()) {
    case 'setup':
      return setup(i);
    case 'config':
      return configure(i);
    case 'afficher':
      return void (await i.reply({ components: [configView()], flags: EPHEMERAL_V2, allowedMentions: NO_MENTIONS }));
    case 'desactiver':
      config.update((c) => (c.hubChannelId = null));
      return void (await i.reply(ephemeralNotice('⏸️ Salons temporaires désactivés. Relance `/tempvoice setup` pour les réactiver.', 'warning')));
  }
}

async function vocal(i: ChatInputCommandInteraction<'cached'>) {
  const channel = getTempChannel(i.guild, i.member.voice.channelId) ?? findOwnedChannel(i.guild, i.user.id);
  if (!channel) {
    return void (await i.reply(ephemeralNotice('❌ Tu n’es dans aucun salon vocal temporaire.')));
  }
  await i.reply({ ...buildPanel(channel), flags: EPHEMERAL_V2 });
}

export function createCategory(guild: Guild) {
  return guild.channels.create({ name: 'Salons temporaires', type: ChannelType.GuildCategory });
}

export function createHub(guild: Guild, parentId: string) {
  return guild.channels.create({ name: '➕ Créer un salon', type: ChannelType.GuildVoice, parent: parentId });
}

async function setup(i: ChatInputCommandInteraction<'cached'>) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  let hub = i.options.getChannel('hub', false, [ChannelType.GuildVoice]);
  let category = i.options.getChannel('categorie', false, [ChannelType.GuildCategory]);

  if (!hub) {
    category ??= await createCategory(i.guild);
    hub = await createHub(i.guild, category.id);
  }

  config.update((c) => {
    c.hubChannelId = hub.id;
    c.categoryId = category?.id ?? null;
  });
  await i.editReply({
    components: [notice(`✅ Module configuré ! Rejoins ${hub} pour créer un salon.`), configView()],
    flags: V2,
    allowedMentions: NO_MENTIONS,
  });
}

async function configure(i: ChatInputCommandInteraction<'cached'>) {
  const name = i.options.getString('nom');
  const limit = i.options.getInteger('limite');
  const bitrate = i.options.getInteger('bitrate');
  const panel = i.options.getBoolean('panneau');
  const remember = i.options.getBoolean('memoriser');

  if (bitrate !== null && bitrate !== 0 && bitrate < 8) {
    return void (await i.reply(ephemeralNotice('❌ Le bitrate minimum est 8 kbps.')));
  }

  config.update((c) => {
    if (name !== null) c.nameTemplate = name;
    if (limit !== null) c.defaultLimit = limit;
    if (bitrate !== null) c.bitrate = bitrate === 0 ? null : bitrate;
    if (panel !== null) c.sendPanel = panel;
    if (remember !== null) c.rememberSettings = remember;
  });
  await i.reply({
    components: [notice('✅ Configuration mise à jour.'), configView()],
    flags: EPHEMERAL_V2,
    allowedMentions: NO_MENTIONS,
  });
}

function configView(): ContainerBuilder {
  const c = config.get();
  const yesNo = (v: boolean) => (v ? '✅ Activé' : '❌ Désactivé');
  return new ContainerBuilder()
    .setAccentColor(c.hubChannelId ? Colors.primary : Colors.neutral)
    .addTextDisplayComponents(text('## ⚙️ Salons vocaux temporaires'))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        [
          '### 📍 Emplacement',
          `**Hub** : ${c.hubChannelId ? `<#${c.hubChannelId}>` : '*désactivé*'}`,
          `**Catégorie** : ${c.categoryId ? `<#${c.categoryId}>` : '*celle du hub*'}`,
        ].join('\n'),
      ),
      text(
        [
          '### 🎚️ Réglages par défaut',
          `**Nom** : \`${c.nameTemplate}\``,
          '-# Variables : `{user}` pseudo serveur · `{username}` nom d’utilisateur · `{count}` numéro du salon',
          `**Limite** : ${c.defaultLimit === 0 ? 'illimitée' : `${c.defaultLimit} membres`}`,
          `**Bitrate** : ${c.bitrate ? `${c.bitrate} kbps` : 'défaut Discord'}`,
        ].join('\n'),
      ),
      text(
        [
          '### 🧩 Options',
          `**Panneau auto** : ${yesNo(c.sendPanel)}`,
          `**Mémoriser les réglages des membres** : ${yesNo(c.rememberSettings)}`,
        ].join('\n'),
      ),
    );
}
