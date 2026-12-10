import { ChannelType, Events, GatewayIntentBits, Partials, type Client } from 'discord.js';
import { env } from '../../env.js';
import { editNotice, ephemeralNotice, error } from '../../ui.js';
import { commandNames, commands, handleCloseButton, handleCommand } from './commands.js';
import { config, tickets } from './store.js';
import { dmNotice, isTicket, onThreadUpdate, relayFromStaff, relayFromUser } from './tickets.js';

export { commands };
export { configSection } from './config-section.js';

export const intents = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.DirectMessages,
  // Intent privilégié : nécessaire pour lire les réponses du staff dans les threads.
  GatewayIntentBits.MessageContent,
];
// Les salons de MP ne sont pas en cache par défaut.
export const partials = [Partials.Channel];

export function setup(client: Client): void {
  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot || message.system) return;
    try {
      // MP d'un utilisateur → ticket
      if (message.channel.type === ChannelType.DM) {
        if (config.get().blocked.includes(message.author.id)) return;
        const guild = await client.guilds.fetch(env.guildId);
        await relayFromUser(guild, message);
        return;
      }

      // Réponse du staff dans un ticket → MP
      if (message.inGuild() && message.guildId === env.guildId && message.channel.isThread() && isTicket(message.channel)) {
        await relayFromStaff(message.channel, message);
      }
    } catch (err) {
      console.error('[modmail] message :', err);
      if (message.channel.type === ChannelType.DM) {
        await message.reply(dmNotice(error('Une erreur est survenue, ton message n’a pas pu être transmis.'))).catch(() => {});
      }
    }
  });

  client.on(Events.ThreadUpdate, (oldThread, newThread) => {
    onThreadUpdate(oldThread, newThread).catch((err) => console.error('[modmail] threadUpdate :', err));
  });

  client.on(Events.ThreadDelete, (thread) => {
    if (tickets.get()[thread.id]) {
      tickets.update((d) => {
        delete d[thread.id];
      });
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild() || interaction.guildId !== env.guildId) return;
    try {
      if (interaction.isChatInputCommand() && commandNames.has(interaction.commandName)) {
        await handleCommand(interaction);
      } else if (interaction.isButton() && interaction.customId === 'mm:close') {
        await handleCloseButton(interaction);
      }
    } catch (err) {
      console.error('[modmail] interaction :', err);
      const content = error(`Erreur : ${err instanceof Error ? err.message : 'inconnue'}`);
      if (interaction.isRepliable()) {
        if (interaction.deferred || interaction.replied) await interaction.editReply(editNotice(content)).catch(() => {});
        else await interaction.reply(ephemeralNotice(content)).catch(() => {});
      }
    }
  });
}
