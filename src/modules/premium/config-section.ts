import {
  ButtonStyle,
  FileUploadBuilder,
  LabelBuilder,
  MediaGalleryBuilder,
  ModalBuilder,
  SectionBuilder,
  ThumbnailBuilder,
} from 'discord.js';
import { buttonRow, error, info, separator, success, text, textInput } from '../../ui.js';
import { editable, field, iconButton, label, sectionPanel, type ConfigSection } from '../config/section.js';
import { downloadImage, profileFailure, updateProfile, type ProfileChanges } from './profile.js';
import { isCustomized, isServerPremium, profile } from './store.js';

const ID = 'profile';

const imageInput = (id: string, title: string) =>
  new LabelBuilder()
    .setLabel(title)
    .setDescription('PNG, JPG ou GIF, 10 Mo max. Laisse vide pour ne rien changer.')
    .setFileUploadComponent(new FileUploadBuilder().setCustomId(id).setMinValues(0).setMaxValues(1).setRequired(false));

export const configSection: ConfigSection = {
  id: ID,
  emoji: '🎨',
  name: 'Profil du bot',
  description: 'Le pseudo, l’avatar, la bannière et la bio du bot, rien que pour ce serveur.',

  active: () => isServerPremium(),

  summary() {
    if (!isServerPremium()) return '💎 Réservé au premium serveur';
    return isCustomized() ? '✅ Activé · profil personnalisé' : '✅ Activé · profil par défaut';
  },

  render() {
    const container = sectionPanel(this);
    if (!isServerPremium()) {
      return container.addTextDisplayComponents(
        text('💎 **Fonctionnalité premium serveur**\n-# Active l’abonnement serveur avec `/premium` pour personnaliser le profil.'),
      );
    }

    const { nick, bio, avatar, banner } = profile.get();
    const summary = text(
      `**Pseudo** · ${nick ?? '*par défaut*'}\n**Avatar** · ${avatar ? 'personnalisé' : '*par défaut*'}\n` +
        `**Bannière** · ${banner ? 'personnalisée' : '*par défaut*'}\n**Bio** · ${bio ?? '*par défaut*'}`,
    );
    if (avatar?.url) {
      container.addSectionComponents(
        new SectionBuilder().addTextDisplayComponents(summary).setThumbnailAccessory(new ThumbnailBuilder().setURL(avatar.url)),
      );
    } else {
      container.addTextDisplayComponents(summary);
    }
    if (banner?.url) container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems({ media: { url: banner.url } }));

    container
      .addSeparatorComponents(separator())
      .addSectionComponents(editable(ID, 'edit', 'Personnaliser', 'Un pseudo ou une bio vide reprend la valeur par défaut.'));

    const reset = (action: string, title: string) =>
      container.addSectionComponents(
        buttonRow(label(title, 'Retire l’image et reprend celle par défaut.'), iconButton(ID, action, '🗑️', ButtonStyle.Danger)),
      );
    if (avatar) reset('remove-avatar', 'Avatar personnalisé');
    if (banner) reset('remove-banner', 'Bannière personnalisée');
    return container;
  },

  modals: {
    edit: () => {
      const { nick, bio } = profile.get();
      return new ModalBuilder()
        .setTitle('Profil du bot')
        .addLabelComponents(
          textInput({ id: 'nick', label: 'Pseudo', value: nick ?? '', max: 32, required: false }),
          textInput({ id: 'bio', label: 'Bio', value: bio ?? '', max: 190, paragraph: true, required: false }),
          imageInput('avatar', 'Avatar'),
          imageInput('banner', 'Bannière'),
        );
    },
  },

  async handle(i, action) {
    // L'abonnement a pu être désactivé depuis l'ouverture du panneau.
    if (!isServerPremium()) return error('Cette fonctionnalité est réservée au premium serveur.');

    try {
      switch (action) {
        case 'edit': {
          if (!i.isModalSubmit()) return;
          const current = profile.get();
          const changes: ProfileChanges = {};
          const nick = field(i, 'nick') || null;
          const bio = field(i, 'bio') || null;
          if (nick !== current.nick) changes.nick = nick;
          if (bio !== current.bio) changes.bio = bio;
          const avatar = i.fields.getUploadedFiles('avatar')?.first();
          const banner = i.fields.getUploadedFiles('banner')?.first();
          if (avatar) changes.avatar = await downloadImage(avatar);
          if (banner) changes.banner = await downloadImage(banner);

          if (!Object.keys(changes).length) return info('Aucun changement.');
          await updateProfile(i.guild, changes);
          return success('Profil du bot mis à jour.');
        }
        case 'remove-avatar':
          await updateProfile(i.guild, { avatar: null });
          return success('Le bot a repris son avatar par défaut.');
        case 'remove-banner':
          await updateProfile(i.guild, { banner: null });
          return success('Le bot a repris sa bannière par défaut.');
      }
    } catch (err) {
      return profileFailure(err);
    }
  },
};
