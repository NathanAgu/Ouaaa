import { Events, GatewayIntentBits, Partials, type Client } from 'discord.js';
import { env } from '../../env.js';
import { getTempChannel, onVoiceStateUpdate, resume } from './channels.js';
import { commandNames, commands, handleCommand } from './commands.js';
import { handleComponent } from './interactions.js';
import { schedulePanelRefresh } from './panel.js';
import { channels } from './store.js';

export { commands };
export { configSection } from './config-section.js';

export const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates];
export const partials: Partials[] = [];

export function setup(client: Client): void {
  client.once(Events.ClientReady, async (c) => {
    const guild = await c.guilds.fetch(env.guildId);
    await resume(guild).catch((err) => console.error('[tempvoice] reprise :', err));
  });

  client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
    try {
      await onVoiceStateUpdate(oldState, newState);
      // Met à jour le compteur / la présence du propriétaire sur les panneaux concernés.
      for (const id of new Set([oldState.channelId, newState.channelId])) {
        const channel = getTempChannel(newState.guild, id);
        if (channel) schedulePanelRefresh(channel);
      }
    } catch (err) {
      console.error('[tempvoice] voiceStateUpdate :', err);
    }
  });

  // Nom, limite ou permissions modifiés : on rafraîchit le panneau.
  client.on(Events.ChannelUpdate, (_old, channel) => {
    if (channel.isDMBased()) return;
    const temp = getTempChannel(channel.guild, channel.id);
    if (temp) schedulePanelRefresh(temp);
  });

  // Salon supprimé à la main : on oublie son état.
  client.on(Events.ChannelDelete, (channel) => {
    if (channels.get()[channel.id]) {
      channels.update((d) => {
        delete d[channel.id];
      });
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild() || interaction.guildId !== env.guildId) return;
    try {
      if (interaction.isChatInputCommand() && commandNames.has(interaction.commandName)) {
        await handleCommand(interaction);
      } else if (
        (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) &&
        interaction.customId.startsWith('tv:')
      ) {
        await handleComponent(interaction);
      }
    } catch (err) {
      console.error('[tempvoice] interaction :', err);
    }
  });
}
