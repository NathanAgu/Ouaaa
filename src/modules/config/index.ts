import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits as F,
  SectionBuilder,
  SlashCommandBuilder,
  type Client,
  type ModalMessageModalSubmitInteraction,
  type ModalSubmitInteraction,
  type Partials,
} from 'discord.js';
import { env } from '../../env.js';
import { Colors, EPHEMERAL_V2, ephemeralNotice, NO_MENTIONS, notice, separator, text, V2 } from '../../ui.js';
import type { ConfigInteraction, ConfigSection } from './section.js';

export type { ConfigSection } from './section.js';

/** Module « panneau de configuration » : regroupe les sections fournies par les autres modules. */
export function createConfigModule(sections: ConfigSection[]) {
  const commands = [
    new SlashCommandBuilder()
      .setName('config')
      .setDescription('Panneau de configuration du bot')
      .setDefaultMemberPermissions(F.ManageGuild),
  ];

  function home(): ContainerBuilder {
    const container = new ContainerBuilder()
      .setAccentColor(Colors.primary)
      .addTextDisplayComponents(text('# ⚙️ Configuration\nChoisis un module pour voir et modifier ses réglages.'))
      .addSeparatorComponents(separator());

    for (const s of sections) {
      container.addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(text(`${s.emoji} **${s.name}**\n-# ${s.summary()}`))
          .setButtonAccessory(
            new ButtonBuilder().setCustomId(`cfg:nav:${s.id}`).setLabel('Configurer').setEmoji('⚙️').setStyle(ButtonStyle.Secondary),
          ),
      );
    }
    return container;
  }

  function sectionView(s: ConfigSection): ContainerBuilder {
    return s
      .render()
      .addSeparatorComponents(separator())
      .addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId('cfg:home').setLabel('Retour').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
        ),
      );
  }

  const view = (container: ContainerBuilder, feedback?: string | void) =>
    ({
      components: feedback ? [notice(feedback), container] : [container],
      flags: V2,
      allowedMentions: NO_MENTIONS,
    }) as const;

  async function handleComponent(i: ConfigInteraction): Promise<void> {
    if (!i.memberPermissions.has(F.ManageGuild)) {
      await i.reply(ephemeralNotice('❌ Il faut la permission « Gérer le serveur ».'));
      return;
    }
    // Une modale est toujours ouverte depuis le panneau ; sinon, le panneau n'existe plus.
    if (i.isModalSubmit() && !i.isFromMessage()) {
      await i.reply(ephemeralNotice('❌ Ce panneau a expiré : relance `/config`.'));
      return;
    }
    const message = i as Exclude<ConfigInteraction, ModalSubmitInteraction<'cached'>> | ModalMessageModalSubmitInteraction<'cached'>;

    const [, target, action] = i.customId.split(':');
    if (target === 'home') return void (await message.update(view(home())));

    const section = sections.find((s) => s.id === (target === 'nav' ? action : target));
    if (!section) return void (await message.update(view(home(), '❌ Module inconnu.')));
    if (target === 'nav' || !action) return void (await message.update(view(sectionView(section))));

    // Un bouton lié à une modale l'ouvre ; sa soumission revient ici avec la même action.
    const modal = section.modals?.[action];
    if (modal && i.isButton()) return void (await i.showModal(modal().setCustomId(i.customId)));

    // Les actions peuvent créer des salons, etc. : on accuse réception avant.
    await message.deferUpdate();
    let feedback: string | void;
    try {
      feedback = await section.handle(i, action);
    } catch (err) {
      console.error(`[config] ${section.id}:${action} :`, err);
      feedback = `❌ Échec : ${err instanceof Error ? err.message : 'erreur inconnue'}.\n-# Vérifie les permissions du bot.`;
    }
    await i.editReply(view(sectionView(section), feedback));
  }

  function setup(client: Client): void {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.inCachedGuild() || interaction.guildId !== env.guildId) return;
      try {
        if (interaction.isChatInputCommand() && interaction.commandName === 'config') {
          await interaction.reply({ components: [home()], flags: EPHEMERAL_V2, allowedMentions: NO_MENTIONS });
        } else if (
          (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) &&
          interaction.customId.startsWith('cfg:')
        ) {
          await handleComponent(interaction);
        }
      } catch (err) {
        console.error('[config] interaction :', err);
      }
    });
  }

  return {
    commands,
    intents: [GatewayIntentBits.Guilds],
    partials: [] as Partials[],
    setup,
  };
}
