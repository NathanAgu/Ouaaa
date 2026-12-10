import { Events, GatewayIntentBits, type Client, type Partials } from 'discord.js';
import { env } from '../../env.js';
import { editNotice, ephemeralNotice, error } from '../../ui.js';
import { commandNames, commands, handleButton, handleCommand } from './commands.js';
import { onMessage, voiceTick } from './engine.js';

export { commands };
export { configSection } from './config-section.js';

export const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates];
export const partials: Partials[] = [];

const VOICE_INTERVAL_MS = 60_000;

export function setup(client: Client): void {
  client.once(Events.ClientReady, async (c) => {
    const guild = await c.guilds.fetch(env.guildId).catch(() => null);
    if (!guild) return;
    setInterval(() => voiceTick(guild).catch((err) => console.error('[levels] vocal :', err)), VOICE_INTERVAL_MS);
  });

  client.on(Events.MessageCreate, (message) => {
    onMessage(message).catch((err) => console.error('[levels] message :', err));
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild() || interaction.guildId !== env.guildId) return;
    try {
      if (interaction.isChatInputCommand() && commandNames.has(interaction.commandName)) await handleCommand(interaction);
      else if (interaction.isButton() && interaction.customId.startsWith('lvl:')) await handleButton(interaction);
    } catch (err) {
      console.error('[levels] interaction :', err);
      if (!interaction.isRepliable()) return;
      const content = error('Une erreur est survenue.');
      if (interaction.deferred || interaction.replied) await interaction.editReply(editNotice(content)).catch(() => {});
      else await interaction.reply(ephemeralNotice(content)).catch(() => {});
    }
  });
}
