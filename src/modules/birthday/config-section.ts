import { ActionRowBuilder, ChannelType, ContainerBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { Colors, separator, text } from '../../ui.js';
import { channelSelect, editable, field, label, roleSelect, selected, toggle, type ConfigSection } from '../config/section.js';
import { BIRTHDAY_COLOR } from './announce.js';
import { isValidTimezone } from './dates.js';
import { birthdays, config } from './store.js';

const ID = 'birthday';

const input = (id: string, labelText: string, value: string, max: number, style = TextInputStyle.Short) =>
  new ActionRowBuilder<TextInputBuilder>().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(labelText).setStyle(style).setMaxLength(max).setValue(value).setRequired(true),
  );

export const configSection: ConfigSection = {
  id: ID,
  emoji: '🎂',
  name: 'Anniversaires',
  description: 'Annonce les anniversaires des membres et leur donne un rôle pour la journée.',

  summary() {
    const c = config.get();
    const count = Object.keys(birthdays.get()).length;
    return c.channelId
      ? `✅ Actif · <#${c.channelId}> à ${c.hour}h · ${count} date${count > 1 ? 's' : ''} enregistrée${count > 1 ? 's' : ''}`
      : '⏸️ Désactivé';
  },

  render() {
    const c = config.get();
    return new ContainerBuilder()
      .setAccentColor(c.channelId ? BIRTHDAY_COLOR : Colors.neutral)
      .addTextDisplayComponents(text(`## 🎂 Anniversaires\n-# ${this.description}`))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(label('Salon des annonces', 'Vide la sélection pour désactiver les annonces.'))
      .addActionRowComponents(
        channelSelect(ID, 'channel', [ChannelType.GuildText, ChannelType.GuildAnnouncement], c.channelId, 'Choisir le salon…'),
      )
      .addTextDisplayComponents(label('Rôle du jour', 'Donné pendant 24 h. Il doit être placé sous le rôle du bot.'))
      .addActionRowComponents(roleSelect(ID, 'role', c.roleId, 'Aucun rôle'))
      .addSeparatorComponents(separator())
      .addSectionComponents(
        editable(ID, 'schedule', 'Heure, fuseau et message', `${c.hour}h00 (${c.timezone}) · « ${c.message.slice(0, 60)} »`),
        toggle(ID, 'age', 'Afficher l’âge', 'Quand le membre a indiqué son année de naissance.', c.showAge),
      );
  },

  modals: {
    schedule: () => {
      const c = config.get();
      return new ModalBuilder()
        .setTitle('Annonces d’anniversaire')
        .addComponents(
          input('hour', 'Heure de l’annonce (0-23)', String(c.hour), 2),
          input('timezone', 'Fuseau horaire (ex : Europe/Paris)', c.timezone, 50),
          input('message', 'Message ({user} = mention, {name} = pseudo)', c.message, 500, TextInputStyle.Paragraph),
        );
    },
  },

  async handle(i, action) {
    switch (action) {
      case 'channel': {
        const [channelId] = selected(i);
        config.update((c) => (c.channelId = channelId ?? null));
        return channelId ? `✅ Les anniversaires seront annoncés dans <#${channelId}>.` : '⏸️ Annonces désactivées.';
      }
      case 'role': {
        const [roleId] = selected(i);
        if (roleId && i.guild.roles.cache.get(roleId)?.managed) {
          return '❌ Ce rôle est géré par une intégration et ne peut pas être attribué.';
        }
        config.update((c) => (c.roleId = roleId ?? null));
        return roleId ? `✅ Rôle du jour : <@&${roleId}>.` : '✅ Plus de rôle d’anniversaire.';
      }
      case 'schedule': {
        const hour = Number(field(i, 'hour'));
        const timezone = field(i, 'timezone');
        const message = field(i, 'message');
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) return '❌ L’heure doit être un nombre entre 0 et 23.';
        if (!isValidTimezone(timezone)) return `❌ Fuseau horaire inconnu : \`${timezone}\` (ex : \`Europe/Paris\`, \`UTC\`).`;
        if (!message) return '❌ Le message ne peut pas être vide.';
        config.update((c) => {
          c.hour = hour;
          c.timezone = timezone;
          c.message = message;
        });
        return '✅ Annonces mises à jour.';
      }
      case 'age':
        config.update((c) => (c.showAge = !c.showAge));
        return;
    }
  },
};
