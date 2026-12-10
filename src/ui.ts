import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  FileBuilder,
  LabelBuilder,
  MediaGalleryBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThumbnailBuilder,
  type Attachment,
  type Collection,
  type GuildMember,
  type Interaction,
  type MessageActionRowComponentBuilder,
  type MessageMentionOptions,
  type User,
} from 'discord.js';

export const V2 = MessageFlags.IsComponentsV2;
export const EPHEMERAL_V2 = MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral;

/**
 * En Components V2, le texte déclenche les mentions (contrairement aux embeds) :
 * on les bloque par défaut et on les autorise explicitement au cas par cas.
 */
export const NO_MENTIONS: MessageMentionOptions = { parse: [] };

/** Limite Discord : 4000 caractères de texte au total par message. */
export const MAX_TEXT = 3_500;

export const text = (content: string) => new TextDisplayBuilder().setContent(content);
export const separator = (large = false, divider = true) =>
  new SeparatorBuilder().setDivider(divider).setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);

export interface PanelOptions {
  title: string;
  description: string;
}

/** Container commençant par la partie titre commune : titre, description, séparateur. */
export function panel({ title, description }: PanelOptions): ContainerBuilder {
  return new ContainerBuilder()
    .addTextDisplayComponents(text(`## ${title}\n${description}`))
    .addSeparatorComponents(separator());
}

/** Message d'état : emoji, texte, puis détail facultatif en petit texte gris. */
const status = (emoji: string, color: number) => (message: string, detail?: string) =>
  new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(text(`${emoji} ${message}${detail ? `\n-# ${detail}` : ''}`));

/** L'action demandée a été effectuée. */
export const success = status('✅', 5763719);

/** L'action a échoué ou a été refusée. */
export const error = status('❌', 15548997);

/** L'action n'a pas pu se faire pour l'instant, sans que ce soit une erreur. */
export const warning = status('⚠️', 16705372);

/** Information neutre : rien à faire, état actuel, étape en cours. */
export const info = status('ℹ️', 5793266);

// ---------------------------------------------------------------------------
// Blocs de mise en page
// ---------------------------------------------------------------------------

/** Texte à gauche, bouton à droite. */
export const buttonRow = (content: string | TextDisplayBuilder, button: ButtonBuilder) =>
  new SectionBuilder()
    .addTextDisplayComponents(typeof content === 'string' ? text(content) : content)
    .setButtonAccessory(button);

/** Texte à gauche, avatar du membre à droite. */
export const avatarHeader = (who: GuildMember | User, content: string) =>
  new SectionBuilder()
    .addTextDisplayComponents(text(content))
    .setThumbnailAccessory(new ThumbnailBuilder().setURL(who.displayAvatarURL({ size: 256 })));

/** Texte affiché à la place d'une liste vide. */
export const emptyState = (message: string) => text(`*${message}*`);

/** Découpe une liste en pages ; `page` est ramenée dans les limites. */
export function paginate<T>(items: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  page = Math.min(Math.max(1, page), pages);
  const start = (page - 1) * size;
  return { items: items.slice(start, start + size), page, pages, start };
}

/** Navigation ⬅️ Page x/x ➡️ ; `pageId` donne le customId du bouton qui mène à une page. */
export function pagination(pageId: (page: number) => string, page: number, pages: number) {
  const button = (target: number) => new ButtonBuilder().setCustomId(pageId(target)).setStyle(ButtonStyle.Secondary);
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    button(page - 1).setEmoji('⬅️').setDisabled(page <= 1),
    button(page).setLabel(`Page ${page}/${pages}`).setDisabled(true),
    button(page + 1).setEmoji('➡️').setDisabled(page >= pages),
  );
}

export interface ConfirmOptions {
  message: string;
  detail?: string;
  confirmId: string;
  cancelId: string;
  confirmEmoji?: string;
}

/** Demande de confirmation avant une action irréversible. */
export const confirm = ({ message, detail, confirmId, cancelId, confirmEmoji = '✅' }: ConfirmOptions) =>
  warning(message, detail).addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(confirmId).setEmoji(confirmEmoji).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(cancelId).setEmoji('✖️').setStyle(ButtonStyle.Secondary),
    ),
  );

// ---------------------------------------------------------------------------
// Formulaires
// ---------------------------------------------------------------------------

export interface TextInputOptions {
  id: string;
  label: string;
  value?: string;
  max: number;
  /** Aide affichée sous le libellé. */
  description?: string;
  /** Champ sur plusieurs lignes. */
  paragraph?: boolean;
  /** Obligatoire par défaut. */
  required?: boolean;
}

/** Champ texte d'une modale, à passer à `addLabelComponents()`. */
export function textInput({ id, label, value, max, description, paragraph = false, required = true }: TextInputOptions) {
  const input = new TextInputBuilder()
    .setCustomId(id)
    .setStyle(paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
    .setMaxLength(max)
    .setRequired(required);
  if (value) input.setValue(value);
  const builder = new LabelBuilder().setLabel(label).setTextInputComponent(input);
  return description ? builder.setDescription(description) : builder;
}

// ---------------------------------------------------------------------------
// Envoi
// ---------------------------------------------------------------------------

type TopLevelComponent = ContainerBuilder | TextDisplayBuilder | ActionRowBuilder<MessageActionRowComponentBuilder>;

/** Options d'un message V2 sans mention : `i.editReply(v2(success('…')))`. */
export const v2 = (...components: TopLevelComponent[]) => ({ components, flags: V2, allowedMentions: NO_MENTIONS }) as const;

/** Options d'une réponse V2 visible par son seul destinataire : `i.reply(ephemeral(error('…')))`. */
export const ephemeral = (...components: TopLevelComponent[]) =>
  ({ components, flags: EPHEMERAL_V2, allowedMentions: NO_MENTIONS }) as const;

/** Affiche une erreur, que l'interaction ait déjà reçu une réponse ou non. */
export async function replyError(i: Interaction, container = error('Une erreur est survenue.')): Promise<void> {
  if (!i.isRepliable()) return;
  if (i.deferred || i.replied) await i.editReply(v2(container)).catch(() => {});
  else await i.reply(ephemeral(container)).catch(() => {});
}

// ---------------------------------------------------------------------------
// Pièces jointes
// ---------------------------------------------------------------------------

/**
 * Prépare des pièces jointes pour un message V2 : les fichiers sont ré-uploadés et
 * affichés via une galerie (images/vidéos) ou des composants Fichier.
 */
export function attachmentsToComponents(attachments: Collection<string, Attachment>) {
  const list = [...attachments.values()].slice(0, 10);
  const files = list.map((a, index) => ({
    attachment: a.url,
    name: `${index}_${a.name.replace(/[^\w.-]/g, '_')}`,
    contentType: a.contentType ?? '',
  }));

  const media = files.filter((f) => /^(image|video)\//.test(f.contentType));
  const others = files.filter((f) => !/^(image|video)\//.test(f.contentType));

  const components: (MediaGalleryBuilder | FileBuilder)[] = [];
  if (media.length) {
    components.push(new MediaGalleryBuilder().addItems(...media.map((f) => ({ media: { url: `attachment://${f.name}` } }))));
  }
  for (const f of others) components.push(new FileBuilder().setURL(`attachment://${f.name}`));

  return { files: files.map(({ attachment, name }) => ({ attachment, name })), components };
}

/** Variante de secours (fichiers trop lourds pour être ré-uploadés) : simples liens. */
export function attachmentLinks(attachments: Collection<string, Attachment>): TextDisplayBuilder {
  return text(`-# 📎 ${attachments.map((a) => `[${a.name}](${a.url})`).join(' · ')}`.slice(0, 1_000));
}
