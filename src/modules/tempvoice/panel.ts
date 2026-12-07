import { ButtonBuilder, ButtonStyle, ContainerBuilder, SectionBuilder, type VoiceChannel } from 'discord.js';
import { NO_MENTIONS, separator, text, V2 } from '../../ui.js';
import { isHidden, isLocked } from './channels.js';
import { channels } from './store.js';

/** Ligne du panneau : titre + description à gauche, bouton à droite (vert quand l'option est active). */
function row(action: string, channelId: string, emoji: string, title: string, description: string, active = false) {
  return new SectionBuilder()
    .addTextDisplayComponents(text(`${title}\n-# ${description}`))
    .setButtonAccessory(
      new ButtonBuilder()
        .setCustomId(`tv:${action}:${channelId}`)
        .setEmoji({ name: emoji })
        .setStyle(active ? ButtonStyle.Success : ButtonStyle.Secondary),
    );
}

export function buildPanel(channel: VoiceChannel) {
  const ownerId = channels.get()[channel.id]?.ownerId;
  const locked = isLocked(channel);
  const hidden = isHidden(channel);
  const id = channel.id;

  const state = [locked ? 'Verrouillé' : 'Ouvert', ...(hidden ? ['Invisible'] : [])].join(' · ');
  const name = channel.name.replaceAll('`', 'ˋ');

  const container = new ContainerBuilder()
    .addTextDisplayComponents(text('# 🎛️ Contrôle du salon vocal'))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(`Salon : \`${name}\`\nPropriétaire : ${ownerId ? `<@${ownerId}>` : '`aucun`'}\nÉtat : \`${state}\``),
    )
    .addSeparatorComponents(separator())
    .addSectionComponents(
      row('settings', id, '🖍️', 'Renommer le salon', 'Modifie le nom affiché et la limite de membres de votre salon vocal.'),
      row('lock', id, '🔒', 'Verrouiller le salon', 'Bloque l’entrée aux nouveaux venus tout en gardant les membres autorisés.', locked),
      row('hide', id, '👁️', 'Masquer le salon', 'Rend le salon invisible pour les membres non autorisés.', hidden),
      row('members', id, '🛡️', 'Gérer un membre', 'Autorise l’accès, expulse du vocal ou bloque un utilisateur spécifique.'),
      row(
        'transfer',
        id,
        '👑',
        'Transférer la propriété',
        'Donne les commandes du salon à un autre membre présent. Si le propriétaire est parti, permet de le revendiquer.',
      ),
    );

  return { components: [container], flags: V2, allowedMentions: NO_MENTIONS } as const;
}

export async function sendPanel(channel: VoiceChannel): Promise<void> {
  const message = await channel.send(buildPanel(channel));
  channels.update((d) => {
    const entry = d[channel.id];
    if (entry) entry.panelMessageId = message.id;
  });
}

const timers = new Map<string, NodeJS.Timeout>();

/** Met à jour le panneau (avec un léger délai pour regrouper les changements successifs). */
export function schedulePanelRefresh(channel: VoiceChannel): void {
  clearTimeout(timers.get(channel.id));
  timers.set(
    channel.id,
    setTimeout(async () => {
      timers.delete(channel.id);
      const messageId = channels.get()[channel.id]?.panelMessageId;
      if (!messageId) return;
      const message = await channel.messages.fetch(messageId).catch(() => null);
      // content/embeds vidés pour convertir un éventuel ancien panneau (embed) en V2.
      await message?.edit({ ...buildPanel(channel), content: null, embeds: [] }).catch(() => {});
    }, 1_500),
  );
}
