import { ChannelType, SlashCommandBuilder, type ChatInputCommandInteraction, type Guild } from 'discord.js';
import { EPHEMERAL_V2, ephemeralNotice, error } from '../../ui.js';
import { findOwnedChannel, getTempChannel } from './channels.js';
import { buildPanel } from './panel.js';

// La configuration du module se fait via /config (voir config-section.ts).
export const commands = [
  new SlashCommandBuilder()
    .setName('vocal')
    .setDescription('Affiche le panneau de contrôle de ton salon vocal temporaire'),
];

export const commandNames = new Set(commands.map((c) => c.name));

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  const channel = getTempChannel(i.guild, i.member.voice.channelId) ?? findOwnedChannel(i.guild, i.user.id);
  if (!channel) {
    return void (await i.reply(ephemeralNotice(error('Tu n’es dans aucun salon vocal temporaire.'))));
  }
  await i.reply({ ...buildPanel(channel), flags: EPHEMERAL_V2 });
}

export function createCategory(guild: Guild) {
  return guild.channels.create({ name: 'Salons temporaires', type: ChannelType.GuildCategory });
}

export function createHub(guild: Guild, parentId: string) {
  return guild.channels.create({ name: '➕ Créer un salon', type: ChannelType.GuildVoice, parent: parentId });
}
