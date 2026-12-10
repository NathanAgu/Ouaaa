import { ButtonStyle } from 'discord.js';
import { plural } from '../../format.js';
import { buttonRow, confirm, separator, success } from '../../ui.js';
import { cfgId, channelSelect, iconButton, label, MAX_SELECTED, sectionPanel, selected, TRACKED_CHANNEL_TYPES, toggle, type ConfigSection } from '../config/section.js';
import { config, reset, trackedMembers } from './store.js';

const ID = 'stats';

export const configSection: ConfigSection = {
  id: ID,
  emoji: '📊',
  name: 'Statistiques',
  description: 'Les messages, le temps en vocal et les réactions de chacun, salon par salon.',

  active: () => config.get().enabled,

  summary() {
    return config.get().enabled ? `✅ Activé · ${plural(trackedMembers(), 'membre suivi')}` : '❌ Désactivé';
  },

  render() {
    const c = config.get();
    return sectionPanel(this)
      .addSectionComponents(
        toggle(ID, 'enabled', 'Collecte', 'Les données sont conservées quand la collecte est désactivée.', c.enabled),
      )
      .addTextDisplayComponents(label('Exclusions', 'Salons et catégories qui ne sont pas comptés.'))
      .addActionRowComponents(
        channelSelect(ID, 'ignored', TRACKED_CHANNEL_TYPES, c.ignoredChannelIds, 'Aucun salon exclu', MAX_SELECTED),
      )
      .addSeparatorComponents(separator())
      .addSectionComponents(
        buttonRow(
          label('Réinitialiser les statistiques', 'Efface l’activité enregistrée de tous les membres.'),
          iconButton(ID, 'reset', '🗑️', ButtonStyle.Danger),
        ),
      );
  },

  async handle(i, action) {
    switch (action) {
      case 'enabled':
        config.update((c) => (c.enabled = !c.enabled));
        return;
      case 'ignored':
        config.update((c) => (c.ignoredChannelIds = selected(i)));
        return;
      case 'reset':
        return confirm({
          message: 'Effacer toutes les statistiques ?',
          detail: '🗑️ pour tout effacer (irréversible), ✖️ pour annuler.',
          confirmId: cfgId(ID, 'reset-confirm'),
          cancelId: cfgId('nav', ID),
          confirmEmoji: '🗑️',
        });
      case 'reset-confirm':
        reset();
        return success('Les statistiques ont été effacées.');
    }
  },
};
