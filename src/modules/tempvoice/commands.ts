import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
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
      return void (await i.reply({ embeds: [configEmbed()], flags: MessageFlags.Ephemeral }));
    case 'desactiver':
      config.update((c) => (c.hubChannelId = null));
      return void (await i.reply({ content: '⏸️ Salons temporaires désactivés.', flags: MessageFlags.Ephemeral }));
  }
}

async function vocal(i: ChatInputCommandInteraction<'cached'>) {
  const channel = getTempChannel(i.guild, i.member.voice.channelId) ?? findOwnedChannel(i.guild, i.user.id);
  if (!channel) {
    return void (await i.reply({
      content: '❌ Tu n’es dans aucun salon vocal temporaire.',
      flags: MessageFlags.Ephemeral,
    }));
  }
  await i.reply({ ...buildPanel(channel), flags: MessageFlags.Ephemeral });
}

async function setup(i: ChatInputCommandInteraction<'cached'>) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  let hub = i.options.getChannel('hub', false, [ChannelType.GuildVoice]);
  let category = i.options.getChannel('categorie', false, [ChannelType.GuildCategory]);

  if (!hub) {
    category ??= await i.guild.channels.create({ name: 'Salons temporaires', type: ChannelType.GuildCategory });
    hub = await i.guild.channels.create({ name: '➕ Créer un salon', type: ChannelType.GuildVoice, parent: category.id });
  }

  config.update((c) => {
    c.hubChannelId = hub.id;
    c.categoryId = category?.id ?? null;
  });
  await i.editReply({ content: `✅ Module configuré ! Rejoins ${hub} pour créer un salon.`, embeds: [configEmbed()] });
}

async function configure(i: ChatInputCommandInteraction<'cached'>) {
  const name = i.options.getString('nom');
  const limit = i.options.getInteger('limite');
  const bitrate = i.options.getInteger('bitrate');
  const panel = i.options.getBoolean('panneau');
  const remember = i.options.getBoolean('memoriser');

  if (bitrate !== null && bitrate !== 0 && bitrate < 8) {
    return void (await i.reply({ content: '❌ Le bitrate minimum est 8 kbps.', flags: MessageFlags.Ephemeral }));
  }

  config.update((c) => {
    if (name !== null) c.nameTemplate = name;
    if (limit !== null) c.defaultLimit = limit;
    if (bitrate !== null) c.bitrate = bitrate === 0 ? null : bitrate;
    if (panel !== null) c.sendPanel = panel;
    if (remember !== null) c.rememberSettings = remember;
  });
  await i.reply({ content: '✅ Configuration mise à jour.', embeds: [configEmbed()], flags: MessageFlags.Ephemeral });
}

function configEmbed(): EmbedBuilder {
  const c = config.get();
  const yesNo = (v: boolean) => (v ? '✅ Oui' : '❌ Non');
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('⚙️ Salons vocaux temporaires')
    .addFields(
      { name: 'Hub', value: c.hubChannelId ? `<#${c.hubChannelId}>` : '*désactivé*', inline: true },
      { name: 'Catégorie', value: c.categoryId ? `<#${c.categoryId}>` : '*celle du hub*', inline: true },
      { name: 'Modèle de nom', value: `\`${c.nameTemplate}\``, inline: true },
      { name: 'Limite par défaut', value: c.defaultLimit === 0 ? 'Illimitée' : String(c.defaultLimit), inline: true },
      { name: 'Bitrate', value: c.bitrate ? `${c.bitrate} kbps` : 'Défaut', inline: true },
      { name: 'Panneau auto', value: yesNo(c.sendPanel), inline: true },
      { name: 'Mémoriser les réglages', value: yesNo(c.rememberSettings), inline: true },
    );
}
