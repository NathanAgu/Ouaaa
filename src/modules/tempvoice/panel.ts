import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  type VoiceChannel,
} from 'discord.js';
import { Colors, NO_MENTIONS, separator, text, V2 } from '../../ui.js';
import { connectedCount, isHidden, isInChannel, isLocked } from './channels.js';
import { channels, config } from './store.js';

const button = (action: string, channelId: string, label: string, emoji: string, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(`tv:${action}:${channelId}`).setLabel(label).setEmoji(emoji).setStyle(style);

export function buildPanel(channel: VoiceChannel) {
  const ownerId = channels.get()[channel.id]?.ownerId;
  const owner = ownerId ? channel.guild.members.cache.get(ownerId) : undefined;
  const locked = isLocked(channel);
  const hidden = isHidden(channel);
  const ownerPresent = ownerId ? isInChannel(channel, ownerId) : false;
  const id = channel.id;

  const limit = channel.userLimit === 0 ? '∞' : String(channel.userLimit);
  const header = text(
    `## 🔊 ${channel.name}\n` +
      `👑 ${ownerId ? `<@${ownerId}>` : '*aucun propriétaire*'}` +
      (ownerPresent ? '' : '\n-# Le propriétaire est absent : n’importe qui dans le salon peut le **revendiquer**.'),
  );

  const container = new ContainerBuilder().setAccentColor(locked ? Colors.danger : hidden ? Colors.warning : Colors.success);

  // En-tête avec l'avatar du propriétaire quand il est connu.
  if (owner) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(header)
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(owner.displayAvatarURL({ size: 128 }))),
    );
  } else {
    container.addTextDisplayComponents(header);
  }

  container
    .addTextDisplayComponents(
      text(
        [
          `👥 **${connectedCount(channel)} / ${limit}**`,
          locked ? '🔒 **Verrouillé**' : '🔓 **Ouvert**',
          hidden ? '🙈 **Masqué**' : '👁️ **Visible**',
        ].join('　·　'),
      ),
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text('-# ⚙️ **Paramètres du salon**'))
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button('rename', id, 'Renommer', '✏️'),
        button('limit', id, 'Limite', '👥'),
        button('lock', id, locked ? 'Déverrouiller' : 'Verrouiller', locked ? '🔓' : '🔒'),
        button('hide', id, hidden ? 'Afficher' : 'Masquer', hidden ? '👁️' : '🙈'),
      ),
    )
    .addTextDisplayComponents(text('-# 🛡️ **Gestion des membres**'))
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button('permit', id, 'Autoriser', '✅', ButtonStyle.Success),
        button('reject', id, 'Bloquer', '⛔', ButtonStyle.Danger),
        button('kick', id, 'Expulser', '👢', ButtonStyle.Danger),
      ),
    )
    .addTextDisplayComponents(text('-# 👑 **Propriété**'))
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button('transfer', id, 'Transférer', '👑', ButtonStyle.Primary),
        button('claim', id, 'Revendiquer', '🙋', ButtonStyle.Primary),
        ...(config.get().rememberSettings ? [button('forget', id, 'Oublier mes réglages', '🧹')] : []),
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
