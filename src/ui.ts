import {
  ContainerBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  type Attachment,
  type Collection,
  type MessageMentionOptions,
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
    .addTextDisplayComponents(text(`# ${title}\n${description}`))
    .addSeparatorComponents(separator());
}

/** Message court (confirmation, erreur…) dans un container. */
export function notice(content: string): ContainerBuilder {
  return new ContainerBuilder().addTextDisplayComponents(text(content));
}

/** Options pour une réponse éphémère contenant une notice. */
export function ephemeralNotice(content: string) {
  return { components: [notice(content)], flags: EPHEMERAL_V2, allowedMentions: NO_MENTIONS } as const;
}

/** Options pour éditer une réponse (après defer) avec une notice. */
export function editNotice(content: string) {
  return { components: [notice(content)], flags: V2, allowedMentions: NO_MENTIONS } as const;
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
