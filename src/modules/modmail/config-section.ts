import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ModalBuilder } from 'discord.js';
import { plural } from '../../format.js';
import { error, panel, separator, success, textInput } from '../../ui.js';
import {
  cfgId,
  channelSelect,
  editable,
  field,
  label,
  MAX_SELECTED,
  roleSelect,
  selected,
  toggle,
  userSelect,
  type ConfigSection,
} from '../config/section.js';
import { createForum, useForum } from './commands.js';
import { config } from './store.js';

const ID = 'modmail';

export const configSection: ConfigSection = {
  id: ID,
  emoji: '📨',
  name: 'Modmail',
  description: 'Les membres contactent le staff en écrivant au bot. Chaque conversation a son post dans le forum.',

  summary() {
    const c = config.get();
    return c.forumChannelId ? `✅ Actif · forum <#${c.forumChannelId}>` : '⏸️ Désactivé';
  },

  render() {
    const c = config.get();
    const container = panel({ title: '📨 Modmail', description: this.description })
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
        .addLabelComponents(
          textInput({
            id: 'greeting',
            label: 'Message à l’ouverture d’un ticket',
            value: c.greeting,
            max: 1000,
            paragraph: true,
          }),
          textInput({ id: 'close', label: 'Message à la fermeture', value: c.closeMessage, max: 1000, paragraph: true }),
          textInput({
            id: 'prefix',
            label: 'Préfixe des notes internes (vide = aucun)',
            value: c.notePrefix,
            max: 10,
            required: false,
          }),
        );
    },
  },

  async handle(i, action) {
    switch (action) {
      case 'forum': {
        const [forumId] = selected(i);
        if (!forumId) {
          config.update((c) => (c.forumChannelId = null));
          return success('Modmail désactivé.');
        }
        const forum = i.guild.channels.cache.get(forumId);
        if (forum?.type !== ChannelType.GuildForum) return error('Ce salon n’est pas un forum.');
        await useForum(forum);
        return success(`Les tickets seront créés dans ${forum}.`);
      }
      case 'create-forum': {
        const forum = await createForum(i.guild);
        await useForum(forum);
        return success(`Forum créé : ${forum}.`, 'Il est privé : donne l’accès à ton équipe dans ses permissions.');
      }
      case 'role': {
        const [roleId] = selected(i);
        config.update((c) => (c.pingRoleId = roleId ?? null));
        return success(roleId ? `<@&${roleId}> sera mentionné à chaque ticket.` : 'Plus aucun rôle mentionné.');
      }
      case 'blocked': {
        // Le menu n'affiche que les premiers : ceux au-delà sont conservés.
        const hidden = config.get().blocked.slice(MAX_SELECTED);
        const ids = [...new Set([...selected(i), ...hidden])].filter((id) => id !== i.client.user.id);
        config.update((c) => (c.blocked = ids));
        return success(plural(ids.length, 'utilisateur bloqué') + '.');
      }
      case 'anonymous':
        config.update((c) => (c.anonymous = !c.anonymous));
        return;
      case 'messages': {
        const greeting = field(i, 'greeting');
        const close = field(i, 'close');
        if (!greeting || !close) return error('Les messages ne peuvent pas être vides.');
        config.update((c) => {
          c.greeting = greeting;
          c.closeMessage = close;
          c.notePrefix = field(i, 'prefix');
        });
        return success('Messages enregistrés.');
      }
    }
  },
};
