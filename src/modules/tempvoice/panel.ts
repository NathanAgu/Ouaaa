import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type VoiceChannel,
} from 'discord.js';
import { connectedCount, isHidden, isInChannel, isLocked } from './channels.js';
import { channels, config } from './store.js';

const button = (action: string, channelId: string, label: string, emoji: string, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(`tv:${action}:${channelId}`).setLabel(label).setEmoji(emoji).setStyle(style);

export function buildPanel(channel: VoiceChannel) {
  const ownerId = channels.get()[channel.id]?.ownerId;
  const locked = isLocked(channel);
  const hidden = isHidden(channel);
  const ownerPresent = ownerId ? isInChannel(channel, ownerId) : false;
  const id = channel.id;

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('🎛️ Panneau de contrôle')
    .setDescription(
      `Propriétaire : ${ownerId ? `<@${ownerId}>` : '*aucun*'}${ownerPresent ? '' : ' *(absent — revendicable)*'}\n` +
        'Utilise les boutons ci-dessous pour personnaliser ce salon.',
    )
    .addFields(
      { name: 'Nom', value: channel.name, inline: true },
      {
        name: 'Membres',
        value: `${connectedCount(channel)} / ${channel.userLimit === 0 ? '∞' : channel.userLimit}`,
        inline: true,
      },
      { name: 'Accès', value: locked ? '🔒 Verrouillé' : '🔓 Ouvert', inline: true },
      { name: 'Visibilité', value: hidden ? '🙈 Masqué' : '👁️ Visible', inline: true },
    );

  const rows = [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('rename', id, 'Renommer', '✏️'),
      button('limit', id, 'Limite', '👥'),
      button('lock', id, locked ? 'Déverrouiller' : 'Verrouiller', locked ? '🔓' : '🔒'),
      button('hide', id, hidden ? 'Afficher' : 'Masquer', hidden ? '👁️' : '🙈'),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('permit', id, 'Autoriser', '✅', ButtonStyle.Success),
      button('reject', id, 'Bloquer', '⛔', ButtonStyle.Danger),
      button('kick', id, 'Expulser', '👢', ButtonStyle.Danger),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('transfer', id, 'Transférer', '👑', ButtonStyle.Primary),
      button('claim', id, 'Revendiquer', '🙋', ButtonStyle.Primary),
      ...(config.get().rememberSettings ? [button('forget', id, 'Oublier mes réglages', '🧹')] : []),
    ),
  ];

  return { embeds: [embed], components: rows };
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
      await message?.edit(buildPanel(channel)).catch(() => {});
    }, 1_500),
  );
}
