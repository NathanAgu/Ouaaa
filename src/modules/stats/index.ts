import { Events, GatewayIntentBits, Partials, type Client } from 'discord.js';
import { env } from '../../env.js';
import { replyError } from '../../ui.js';
import { commandNames, commands, handleCommand, handleComponent } from './commands.js';
import { flush } from './store.js';
import { onMessage, onReaction, onVoiceStateUpdate, settleVoice, syncVoice } from './tracker.js';

export { commands };
export { configSection } from './config-section.js';

export const intents = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.GuildVoiceStates,
];
// Nécessaires pour recevoir les réactions sur les messages antérieurs au démarrage du bot.
export const partials = [Partials.Message, Partials.Reaction, Partials.User];

const SAVE_INTERVAL_MS = 60_000;

export function setup(client: Client): void {
  client.once(Events.ClientReady, async (c) => {
    const guild = await c.guilds.fetch(env.guildId).catch(() => null);
    if (!guild) return;
    const run = () => {
      try {
        syncVoice(guild);
        flush();
      } catch (err) {
        console.error('[stats] sauvegarde :', err);
      }
    };
    run();
    setInterval(run, SAVE_INTERVAL_MS);
  });

  // Arrêt du bot : on enregistre ce qui ne l'est pas encore.
  process.once('exit', () => {
    settleVoice();
    flush();
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(0));

  client.on(Events.MessageCreate, onMessage);
  client.on(Events.VoiceStateUpdate, onVoiceStateUpdate);
  client.on(Events.MessageReactionAdd, (reaction, user) => {
    if (!user.bot) onReaction(reaction, user.id, 1);
  });
  client.on(Events.MessageReactionRemove, (reaction, user) => {
    if (!user.bot) onReaction(reaction, user.id, -1);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild() || interaction.guildId !== env.guildId) return;
    try {
      if (interaction.isChatInputCommand() && commandNames.has(interaction.commandName)) await handleCommand(interaction);
      else if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith('st:')) {
        await handleComponent(interaction);
      }
    } catch (err) {
      console.error('[stats] interaction :', err);
      await replyError(interaction);
    }
  });
}
