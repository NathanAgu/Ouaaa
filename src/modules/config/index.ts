import {
  ActionRowBuilder,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type Client,
  type ContainerBuilder,
  type ModalMessageModalSubmitInteraction,
  type ModalSubmitInteraction,
  type Partials,
} from 'discord.js';
import { env } from '../../env.js';
import { ephemeral, error, panel, text, v2 } from '../../ui.js';
import type { ConfigInteraction, ConfigSection } from './section.js';

export type { ConfigSection } from './section.js';

const HOME = 'home';

/** Module « panneau de configuration » : regroupe les sections fournies par les autres modules. */
export function createConfigModule(sections: ConfigSection[]) {
  const commands = [
    new SlashCommandBuilder()
      .setName('config')
      .setDescription('Panneau de configuration du bot')
      .setDefaultMemberPermissions(F.ManageGuild),
  ];

  /** Sélecteur de page, sous le panneau. `current` est l'id du module affiché, ou HOME. */
  function navigation(current: string) {
    const menu = new StringSelectMenuBuilder()
      // Un ID par page : Discord ne garde pas l'ancien choix affiché en changeant de page.
      .setCustomId(`cfg:goto:${current}`)
      .setPlaceholder('Choisis un module…');
    if (current !== HOME) menu.addOptions({ label: 'Accueil', value: HOME, emoji: '🏠' });
    menu.addOptions(
      sections.map((s) => ({
        label: s.name,
        value: s.id,
        emoji: s.emoji,
        description: s.active() ? 'Activé' : 'Désactivé',
        default: s.id === current,
      })),
    );
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
  }

  /** Accueil : l'état de chaque module. */
  const home = () =>
    panel({ title: '⚙️ Configuration', description: 'Choisis le module à régler dans la liste ci-dessous.' }).addTextDisplayComponents(
      text(sections.map((s) => `${s.emoji} **${s.name}**\n-# ${s.summary()}`).join('\n')),
    );

  /**
   * Page complète : message de retour éventuel, panneau, navigation. Discord accepte 40 composants
   * par message : la navigation et un message de retour en prennent 4, il en reste 36 par module.
   */
  const page = (section?: ConfigSection, feedback?: ContainerBuilder | void) => [
    ...(feedback ? [feedback] : []),
    section ? section.render() : home(),
    navigation(section?.id ?? HOME),
  ];

  async function handleComponent(i: ConfigInteraction): Promise<void> {
    if (!i.memberPermissions.has(F.ManageGuild)) {
      await i.reply(ephemeral(error('Il faut la permission « Gérer le serveur ».')));
      return;
    }
    // Une modale est toujours ouverte depuis le panneau ; sinon, le panneau n'existe plus.
    if (i.isModalSubmit() && !i.isFromMessage()) {
      await i.reply(ephemeral(error('Ce panneau a expiré : relance `/config`.')));
      return;
    }
    const message = i as Exclude<ConfigInteraction, ModalSubmitInteraction<'cached'>> | ModalMessageModalSubmitInteraction<'cached'>;

    const [, target, action] = i.customId.split(':');
    // Navigation : le sélecteur (goto), ou un bouton menant à une page (nav).
    if (target === 'goto' || target === 'nav') {
      const id = i.isStringSelectMenu() ? i.values[0] : action;
      return void (await message.update(v2(...page(sections.find((s) => s.id === id)))));
    }

    const section = sections.find((s) => s.id === target);
    if (!section || !action) return void (await message.update(v2(...page(section))));

    // Un bouton lié à une modale l'ouvre ; sa soumission revient ici avec la même action.
    const modal = section.modals?.[action];
    if (modal && i.isButton()) return void (await i.showModal(modal().setCustomId(i.customId)));

    // Les actions peuvent créer des salons, etc. : on accuse réception avant.
    await message.deferUpdate();
    let feedback: ContainerBuilder | void;
    try {
      feedback = await section.handle(i, action);
    } catch (err) {
      console.error(`[config] ${section.id}:${action} :`, err);
      feedback = error(`Échec : ${err instanceof Error ? err.message : 'erreur inconnue'}.`, 'Vérifie les permissions du bot.');
    }
    await i.editReply(v2(...page(section, feedback)));
  }

  function setup(client: Client): void {
    client.on(Events.InteractionCreate, async (interaction) => {
      if (!interaction.inCachedGuild() || interaction.guildId !== env.guildId) return;
      try {
        if (interaction.isChatInputCommand() && interaction.commandName === 'config') {
          await interaction.reply(ephemeral(...page()));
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
