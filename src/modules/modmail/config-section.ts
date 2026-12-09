import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { Colors, separator, text } from '../../ui.js';
import {
  cfgId,
  channelSelect,
  editable,
  field,
  label,
  roleSelect,
  selected,
  toggle,
  userSelect,
  type ConfigSection,
} from '../config/section.js';
import { createForum, useForum } from './commands.js';
import { config } from './store.js';

const ID = 'modmail';

const input = (id: string, labelText: string, value: string, max: number, style: TextInputStyle, required = true) => {
  const builder = new TextInputBuilder().setCustomId(id).setLabel(labelText).setStyle(style).setMaxLength(max).setRequired(required);
  if (value) builder.setValue(value);
  return new ActionRowBuilder<TextInputBuilder>().addComponents(builder);
};

export const configSection: ConfigSection = {
  id: ID,
  emoji: '📨',
  name: 'Modmail',
  description: 'Les MP envoyés au bot deviennent des tickets dans un salon forum.',

  summary() {
    const c = config.get();
    return c.forumChannelId ? `✅ Actif · forum <#${c.forumChannelId}>` : '⏸️ Désactivé';
  },

  render() {
    const c = config.get();
    const container = new ContainerBuilder()
      .setAccentColor(c.forumChannelId ? Colors.success : Colors.neutral)
      .addTextDisplayComponents(text(`## 📨 Modmail\n-# ${this.description}`))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        label('Forum des tickets', 'Les tags 🟢 Ouvert et 🔴 Fermé y sont créés si besoin. Vide la sélection pour désactiver.'),
      )
      .addActionRowComponents(channelSelect(ID, 'forum', [ChannelType.GuildForum], c.forumChannelId, 'Choisir le forum…'));

    if (!c.forumChannelId) {
      container.addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(cfgId(ID, 'create-forum'))
            .setLabel('Créer un forum privé')
            .setEmoji('➕')
            .setStyle(ButtonStyle.Primary),
        ),
      );
    }

    return container
      .addTextDisplayComponents(label('Rôle mentionné', 'Notifié à chaque nouveau ticket.'))
      .addActionRowComponents(roleSelect(ID, 'role', c.pingRoleId, 'Aucun rôle'))
      .addTextDisplayComponents(label('Utilisateurs bloqués', 'Leurs MP sont ignorés.'))
      .addActionRowComponents(userSelect(ID, 'blocked', c.blocked, 'Aucun utilisateur bloqué'))
      .addSeparatorComponents(separator())
      .addSectionComponents(
        toggle(ID, 'anonymous', 'Réponses anonymes', 'Signe les réponses « Équipe de … » au lieu du pseudo du modérateur.', c.anonymous),
        editable(
          ID,
          'messages',
          'Messages et notes internes',
          `Accueil, fermeture · préfixe des notes ${c.notePrefix ? `\`${c.notePrefix}\`` : '*aucun*'}`,
        ),
      );
  },

  modals: {
    messages: () => {
      const c = config.get();
      return new ModalBuilder()
        .setTitle('Messages du modmail')
        .addComponents(
          input('greeting', 'Message à l’ouverture d’un ticket', c.greeting, 1000, TextInputStyle.Paragraph),
          input('close', 'Message à la fermeture', c.closeMessage, 1000, TextInputStyle.Paragraph),
          input('prefix', 'Préfixe des notes internes (vide = aucun)', c.notePrefix, 10, TextInputStyle.Short, false),
        );
    },
  },

  async handle(i, action) {
    switch (action) {
      case 'forum': {
        const [forumId] = selected(i);
        if (!forumId) {
          config.update((c) => (c.forumChannelId = null));
          return '⏸️ Modmail désactivé.';
        }
        const forum = i.guild.channels.cache.get(forumId);
        if (forum?.type !== ChannelType.GuildForum) return '❌ Ce salon n’est pas un forum.';
        await useForum(forum);
        return `✅ Les tickets seront créés dans ${forum}.`;
      }
      case 'create-forum': {
        const forum = await createForum(i.guild);
        await useForum(forum);
        return `✅ Forum créé : ${forum}. Il est privé : donne l’accès à ton équipe dans ses permissions.`;
      }
      case 'role': {
        const [roleId] = selected(i);
        config.update((c) => (c.pingRoleId = roleId ?? null));
        return roleId ? `✅ <@&${roleId}> sera mentionné à chaque ticket.` : '✅ Plus aucun rôle mentionné.';
      }
      case 'blocked': {
        // Le menu n'affiche que les 25 premiers : ceux au-delà sont conservés.
        const hidden = config.get().blocked.slice(25);
        const ids = [...new Set([...selected(i), ...hidden])].filter((id) => id !== i.client.user.id);
        config.update((c) => (c.blocked = ids));
        return `✅ ${ids.length} utilisateur${ids.length > 1 ? 's' : ''} bloqué${ids.length > 1 ? 's' : ''}.`;
      }
      case 'anonymous':
        config.update((c) => (c.anonymous = !c.anonymous));
        return;
      case 'messages': {
        const greeting = field(i, 'greeting');
        const close = field(i, 'close');
        if (!greeting || !close) return '❌ Les messages ne peuvent pas être vides.';
        config.update((c) => {
          c.greeting = greeting;
          c.closeMessage = close;
          c.notePrefix = field(i, 'prefix');
        });
        return '✅ Messages enregistrés.';
      }
    }
  },
};
