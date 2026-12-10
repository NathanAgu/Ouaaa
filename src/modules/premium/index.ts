import { Events, GatewayIntentBits, type Client, type Partials } from 'discord.js';
import { env } from '../../env.js';
import { replyError } from '../../ui.js';
import { commandNames, commands, handleButton, handleCommand } from './commands.js';

export { commands };
export { configSection } from './config-section.js';

export const intents = [GatewayIntentBits.Guilds];
export const partials: Partials[] = [];

export function setup(client: Client): void {
  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild() || interaction.guildId !== env.guildId) return;
    try {
      if (interaction.isChatInputCommand() && commandNames.has(interaction.commandName)) await handleCommand(interaction);
      else if (interaction.isButton() && interaction.customId.startsWith('prem:')) await handleButton(interaction);
    } catch (err) {
      console.error('[premium] interaction :', err);
      await replyError(interaction);
    }
  });
}
