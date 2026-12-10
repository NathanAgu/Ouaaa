import {
  ChannelType,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import { ephemeral, error, info, v2 } from '../../ui.js';
import { channelKey, syncVoice } from './tracker.js';
import { buildStats, canView, initialState, parseState, type ViewState } from './view.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Messages, temps en vocal et réactions')
    // La configuration du module se fait via /config (voir config-section.ts).
    .addSubcommand((s) =>
      s
        .setName('membre')
        .setDescription('Activité d’un membre, salon par salon')
        .addUserOption((o) => o.setName('membre').setDescription('Membre (toi par défaut)')),
    )
    .addSubcommand((s) =>
      s
        .setName('salon')
        .setDescription('Membres les plus actifs d’un salon')
        .addChannelOption((o) =>
          o
            .setName('salon')
            .setDescription('Salon (celui-ci par défaut)')
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
              ChannelType.GuildVoice,
              ChannelType.GuildStageVoice,
              ChannelType.GuildForum,
            ),
        ),
    )
    .addSubcommand((s) => s.setName('serveur').setDescription('Activité du serveur, salon par salon')),
];

export const commandNames = new Set(commands.map((c) => c.name));

const NO_ACCESS = 'Tu n’as pas accès à ce salon.';

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  syncVoice(i.guild); // inclut le temps des sessions vocales en cours

  switch (i.options.getSubcommand()) {
    case 'membre': {
      const user = i.options.getUser('membre') ?? i.user;
      if (user.bot) return void (await i.reply(ephemeral(info('L’activité des bots n’est pas comptée.'))));
      const who = i.options.getMember('membre') ?? (user.id === i.user.id ? i.member : user);
      return void (await i.reply(v2(buildStats(i.guild, i.member, initialState('member', user.id), who))));
    }
    case 'salon': {
      const channel = i.options.getChannel('salon') ?? i.channel;
      if (!channel) return void (await i.reply(ephemeral(error('Salon introuvable.'))));
      const key = channelKey(channel);
      if (!canView(i.guild, key, i.member)) return void (await i.reply(ephemeral(error(NO_ACCESS))));
      return void (await i.reply(v2(buildStats(i.guild, i.member, initialState('channel', key)))));
    }
    case 'serveur':
      return void (await i.reply(v2(buildStats(i.guild, i.member, initialState('server')))));
  }
}

/** Boutons (période, page) et sélecteur (statistique affichée). */
export async function handleComponent(i: ButtonInteraction<'cached'> | StringSelectMenuInteraction<'cached'>): Promise<void> {
  const state = parseState(i.customId);
  if (i.isStringSelectMenu()) state.metric = i.values[0] as ViewState['metric'];
  if (state.scope === 'channel' && !canView(i.guild, state.target, i.member)) {
    return void (await i.reply(ephemeral(error(NO_ACCESS))));
  }

  syncVoice(i.guild);
  if (state.scope !== 'member') return void (await i.update(v2(buildStats(i.guild, i.member, state))));

  // Le membre peut avoir quitté le serveur depuis.
  const who =
    (await i.guild.members.fetch(state.target).catch(() => null)) ?? (await i.client.users.fetch(state.target).catch(() => null));
  if (!who) return void (await i.reply(ephemeral(error('Membre introuvable.'))));
  await i.update(v2(buildStats(i.guild, i.member, state, who)));
}
