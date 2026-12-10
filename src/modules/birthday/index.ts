import { Events, GatewayIntentBits, type Client, type Partials } from 'discord.js';
import { env } from '../../env.js';
import { editNotice, ephemeralNotice, error } from '../../ui.js';
import { tick } from './announce.js';
import { commandNames, commands, handleCommand } from './commands.js';

export { commands };
export { configSection } from './config-section.js';

export const intents = [GatewayIntentBits.Guilds];
export const partials: Partials[] = [];

const CHECK_INTERVAL_MS = 60_000;

export function setup(client: Client): void {
  client.once(Events.ClientReady, async (c) => {
    const guild = await c.guilds.fetch(env.guildId).catch(() => null);
    if (!guild) return;
    const run = () => tick(guild).catch((err) => console.error('[birthday] tick :', err));
    await run();
    setInterval(run, CHECK_INTERVAL_MS);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild() || interaction.guildId !== env.guildId) return;
    if (!interaction.isChatInputCommand() || !commandNames.has(interaction.commandName)) return;
    try {
      await handleCommand(interaction);
    } catch (err) {
      console.error('[birthday] interaction :', err);
      const content = error('Une erreur est survenue.');
      if (interaction.deferred || interaction.replied) await interaction.editReply(editNotice(content)).catch(() => {});
      else await interaction.reply(ephemeralNotice(content)).catch(() => {});
    }
  });
}
