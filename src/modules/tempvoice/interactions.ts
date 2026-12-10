import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits as F,
  RateLimitError,
  SectionBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThumbnailBuilder,
  UserSelectMenuBuilder,
  type AnySelectMenuInteraction,
  type ButtonInteraction,
  type GuildMember,
  type ModalSubmitInteraction,
  type VoiceChannel,
} from 'discord.js';
import {
  editNotice,
  EPHEMERAL_V2,
  ephemeralNotice,
  error,
  info,
  NO_MENTIONS,
  separator,
  success,
  text,
  V2,
  warning,
} from '../../ui.js';
import {
  getTempChannel,
  isHidden,
  isInChannel,
  isLocked,
  MEMBER,
  PERMIT_PERMS,
  REJECT_PERMS,
  setHidden,
  setLocked,
  setOwner,
} from './channels.js';
import { schedulePanelRefresh } from './panel.js';
import { addToList, channels, removeFromList, savePrefs } from './store.js';

type ComponentInteraction =
  | ButtonInteraction<'cached'>
  | AnySelectMenuInteraction<'cached'>
  | ModalSubmitInteraction<'cached'>;

interface Ctx {
  channel: VoiceChannel;
  ownerId: string;
  /** L'auteur est le propriétaire : ses changements sont mémorisés pour ses prochains salons. */
  isOwner: boolean;
  /** L'auteur a « Gérer les salons » : il peut contrôler n'importe quel salon. */
  isStaff: boolean;
}

// Discord limite le renommage d'un salon à 2 fois par 10 minutes.
const RENAME_WINDOW_MS = 10 * 60_000;
const renames = new Map<string, number[]>();

function renameWait(channelId: string): number {
  const now = Date.now();
  const recent = (renames.get(channelId) ?? []).filter((t) => now - t < RENAME_WINDOW_MS);
  renames.set(channelId, recent);
  return recent.length < 2 ? 0 : RENAME_WINDOW_MS - (now - recent[0]!);
}

const ephemeral = ephemeralNotice;
const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));

/** Accuse réception (les actions peuvent prendre plus de 3 s). */
async function defer(i: ComponentInteraction): Promise<void> {
  if (i.isAnySelectMenu()) await i.deferUpdate();
  else await i.deferReply({ flags: MessageFlags.Ephemeral });
}

async function done(i: ComponentInteraction, container: ContainerBuilder): Promise<void> {
  await i.editReply(editNotice(container));
}

export async function handleComponent(i: ComponentInteraction): Promise<void> {
  const [, action, channelId, targetId] = i.customId.split(':');
  const channel = getTempChannel(i.guild, channelId);
  if (!action || !channel) {
    await i.reply(ephemeral(error("Ce salon temporaire n'existe plus.")));
    return;
  }

  const ownerId = channels.get()[channel.id]!.ownerId;
  const ctx: Ctx = {
    channel,
    ownerId,
    isOwner: ownerId === i.user.id,
    isStaff: i.memberPermissions.has(F.ManageChannels),
  };

  try {
    // Transférer / revendiquer : accessible à tous, la fonction décide.
    if (action === 'transfer') return await transferOrClaim(i as ButtonInteraction<'cached'>, ctx);

    // Le reste est réservé au propriétaire ou à un modérateur.
    if (!ctx.isOwner && !ctx.isStaff) {
      await i.reply(ephemeral(error('Seul le propriétaire du salon peut faire ça.')));
      return;
    }

    switch (action) {
      case 'settings':
        return await showSettingsModal(i as ButtonInteraction<'cached'>, ctx);
      case 'settings-modal':
        return await applySettings(i as ModalSubmitInteraction<'cached'>, ctx);
      case 'lock':
        return await toggleLock(i, ctx);
      case 'hide':
        return await toggleHide(i, ctx);
      case 'members':
        return await showMemberPicker(i as ButtonInteraction<'cached'>, ctx);
      case 'member-select':
        return await selectMember(i as AnySelectMenuInteraction<'cached'>, ctx);
      case 'member-permit':
      case 'member-unpermit':
      case 'member-kick':
      case 'member-reject':
      case 'member-unreject':
        return await memberAction(i as ButtonInteraction<'cached'>, ctx, action, targetId);
      case 'transfer-select':
        return await transfer(i as AnySelectMenuInteraction<'cached'>, ctx);
    }
  } catch (err) {
    console.error(`[tempvoice] action "${action}" :`, err);
    const content = error('Une erreur est survenue.', 'Vérifie que le bot a bien les permissions nécessaires.');
    if (i.deferred || i.replied) await i.editReply(editNotice(content)).catch(() => {});
    else await i.reply(ephemeral(content)).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Nom & limite
// ---------------------------------------------------------------------------

async function showSettingsModal(i: ButtonInteraction<'cached'>, { channel }: Ctx) {
  const wait = renameWait(channel.id);
  const name = new TextInputBuilder()
    .setCustomId('name')
    .setLabel(wait ? `Nom (renommage possible dans ${minutes(wait)} min)` : 'Nom du salon')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setValue(channel.name)
    .setRequired(true);
  const limit = new TextInputBuilder()
    .setCustomId('limit')
    .setLabel('Limite de membres (0 = illimité)')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(2)
    .setValue(String(channel.userLimit))
    .setRequired(true);

  await i.showModal(
    new ModalBuilder()
      .setCustomId(`tv:settings-modal:${channel.id}`)
      .setTitle('Modifier le salon')
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(name),
        new ActionRowBuilder<TextInputBuilder>().addComponents(limit),
      ),
  );
}

async function applySettings(i: ModalSubmitInteraction<'cached'>, { channel, isOwner, ownerId }: Ctx) {
  const name = i.fields.getTextInputValue('name').trim();
  const rawLimit = i.fields.getTextInputValue('limit').trim();
  const limit = Number(rawLimit);
  if (!name) return void (await i.reply(ephemeral(error('Le nom ne peut pas être vide.'))));
  if (!/^\d+$/.test(rawLimit) || limit > 99) {
    return void (await i.reply(ephemeral(error('La limite doit être un nombre entre 0 et 99.'))));
  }

  await defer(i);
  const results: ContainerBuilder[] = [];

  if (name !== channel.name) {
    const wait = renameWait(channel.id);
    if (wait) {
      results.push(warning(`Discord limite les renommages à 2 toutes les 10 min.`, `Réessaie dans ${minutes(wait)} min.`));
    } else {
      try {
        await channel.setName(name);
        renames.get(channel.id)!.push(Date.now());
        if (isOwner) savePrefs(ownerId, (p) => (p.name = name));
        results.push(success(`Salon renommé en **${name}**.`));
      } catch (err) {
        if (!(err instanceof RateLimitError)) throw err;
        results.push(warning(`Discord bloque temporairement le renommage.`, `Réessaie dans ${minutes(err.timeToReset)} min.`));
      }
    }
  }

  if (limit !== channel.userLimit) {
    await channel.setUserLimit(limit);
    if (isOwner) savePrefs(ownerId, (p) => (p.limit = limit));
    results.push(success(limit === 0 ? 'Limite de membres retirée.' : `Limite fixée à **${limit}** membres.`));
  }

  if (!results.length) results.push(info('Aucun changement.'));
  await i.editReply({ components: results, flags: V2, allowedMentions: NO_MENTIONS });
}

// ---------------------------------------------------------------------------
// Verrouillage & visibilité
// ---------------------------------------------------------------------------

async function toggleLock(i: ComponentInteraction, { channel, isOwner, ownerId }: Ctx) {
  await defer(i);
  const locked = !isLocked(channel);
  await setLocked(channel, locked, ownerId);
  if (isOwner) savePrefs(ownerId, (p) => (p.locked = locked));
  await done(i, locked ? success('Salon verrouillé.', 'Seules les personnes autorisées peuvent rejoindre.') : success('Salon déverrouillé.'));
}

async function toggleHide(i: ComponentInteraction, { channel, isOwner, ownerId }: Ctx) {
  await defer(i);
  const hidden = !isHidden(channel);
  await setHidden(channel, hidden, ownerId);
  if (isOwner) savePrefs(ownerId, (p) => (p.hidden = hidden));
  await done(i, success(hidden ? 'Salon masqué pour les personnes non autorisées.' : 'Salon de nouveau visible.'));
}

// ---------------------------------------------------------------------------
// Gérer un membre : choix du membre, puis actions adaptées à sa situation
// ---------------------------------------------------------------------------

type MemberStatus = 'permitted' | 'rejected' | 'neutral';

function memberStatus(channel: VoiceChannel, userId: string): MemberStatus {
  const ow = channel.permissionOverwrites.cache.get(userId);
  if (ow?.deny.has(F.Connect)) return 'rejected';
  if (ow?.allow.has(F.Connect)) return 'permitted';
  return 'neutral';
}

function memberSelectRow(channelId: string) {
  return new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
    new UserSelectMenuBuilder().setCustomId(`tv:member-select:${channelId}`).setPlaceholder('Choisir un membre…'),
  );
}

async function showMemberPicker(i: ButtonInteraction<'cached'>, { channel }: Ctx) {
  await i.reply({
    components: [
      new ContainerBuilder()
        .addTextDisplayComponents(text('### 🛡️ Gérer un membre\nChoisis la personne à gérer, puis l’action à effectuer.'))
        .addActionRowComponents(memberSelectRow(channel.id)),
    ],
    flags: EPHEMERAL_V2,
    allowedMentions: NO_MENTIONS,
  });
}

/** Fiche d'un membre : statut actuel et boutons d'action. */
function memberView(channel: VoiceChannel, member: GuildMember, status: MemberStatus, result?: ContainerBuilder) {
  const present = isInChannel(channel, member.id);
  const id = `${channel.id}:${member.id}`;
  const statusLine = {
    permitted: '✅ Autorisé : peut voir et rejoindre le salon, même verrouillé.',
    rejected: '⛔ Bloqué : ne peut ni voir ni rejoindre le salon.',
    neutral: '➖ Aucune règle particulière.',
  }[status];

  const actions = new ActionRowBuilder<ButtonBuilder>().addComponents(
    status === 'permitted'
      ? new ButtonBuilder().setCustomId(`tv:member-unpermit:${id}`).setLabel('Retirer l’accès').setEmoji('➖').setStyle(ButtonStyle.Secondary)
      : new ButtonBuilder()
          .setCustomId(`tv:member-permit:${id}`)
          .setLabel('Autoriser')
          .setEmoji('✅')
          .setStyle(ButtonStyle.Success)
          .setDisabled(status === 'rejected'),
    new ButtonBuilder()
      .setCustomId(`tv:member-kick:${id}`)
      .setLabel('Expulser')
      .setEmoji('👢')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!present),
    status === 'rejected'
      ? new ButtonBuilder().setCustomId(`tv:member-unreject:${id}`).setLabel('Débloquer').setEmoji('🔓').setStyle(ButtonStyle.Secondary)
      : new ButtonBuilder().setCustomId(`tv:member-reject:${id}`).setLabel('Bloquer').setEmoji('⛔').setStyle(ButtonStyle.Danger),
  );

  const container = new ContainerBuilder()
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          text(`### 🛡️ ${member.displayName}\n${member} · ${present ? '🔊 dans le salon' : 'absent du salon'}\n-# ${statusLine}`),
        )
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(member.displayAvatarURL({ size: 128 }))),
    )
    .addActionRowComponents(actions)
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text('-# Gérer quelqu’un d’autre :'))
    .addActionRowComponents(memberSelectRow(channel.id));

  return { components: result ? [result, container] : [container], flags: V2, allowedMentions: NO_MENTIONS } as const;
}

async function selectMember(i: AnySelectMenuInteraction<'cached'>, { channel, ownerId }: Ctx) {
  const userId = i.values[0]!;
  const member = i.isUserSelectMenu() ? i.members.get(userId) : undefined;
  const user = i.isUserSelectMenu() ? i.users.get(userId) : undefined;

  const fail = (message: string) =>
    i.update({
      components: [error(message), new ContainerBuilder().addActionRowComponents(memberSelectRow(channel.id))],
      flags: V2,
      allowedMentions: NO_MENTIONS,
    });

  if (!member || !('displayAvatarURL' in member)) return void (await fail('Ce membre n’est pas sur le serveur.'));
  if (user?.bot) return void (await fail('Impossible de gérer un bot.'));
  if (userId === ownerId) return void (await fail('C’est le propriétaire du salon.'));
  if (userId === i.user.id) return void (await fail('Tu ne peux pas te gérer toi-même.'));

  await i.update(memberView(channel, member, memberStatus(channel, userId)));
}

async function memberAction(
  i: ButtonInteraction<'cached'>,
  { channel, isOwner, ownerId }: Ctx,
  action: string,
  targetId: string | undefined,
) {
  const member = targetId ? await i.guild.members.fetch(targetId).catch(() => null) : null;
  if (!member) {
    return void (await i.update({ components: [error('Ce membre n’est plus sur le serveur.')], flags: V2 }));
  }
  if (member.id === ownerId) {
    return void (await i.update({ components: [error('C’est le propriétaire du salon.')], flags: V2 }));
  }
  await i.deferUpdate();

  const remember = (fn: Parameters<typeof savePrefs>[1]) => isOwner && savePrefs(ownerId, fn);
  let status = memberStatus(channel, member.id);
  let result: ContainerBuilder;

  switch (action) {
    case 'member-permit':
      await channel.permissionOverwrites.edit(member.id, PERMIT_PERMS, MEMBER);
      remember((p) => {
        p.permitted = addToList(p.permitted, [member.id]);
        p.rejected = removeFromList(p.rejected, [member.id]);
      });
      status = 'permitted';
      result = success(`${member} peut maintenant voir et rejoindre le salon.`);
      break;
    case 'member-unpermit':
    case 'member-unreject':
      await channel.permissionOverwrites.delete(member.id);
      remember((p) => {
        p.permitted = removeFromList(p.permitted, [member.id]);
        p.rejected = removeFromList(p.rejected, [member.id]);
      });
      status = 'neutral';
      result = success(action === 'member-unpermit' ? `Accès spécial de ${member} retiré.` : `${member} est débloqué.`);
      break;
    case 'member-reject': {
      const wasPresent = isInChannel(channel, member.id);
      await channel.permissionOverwrites.edit(member.id, REJECT_PERMS, MEMBER);
      if (wasPresent) await member.voice.disconnect('Bloqué du salon temporaire');
      remember((p) => {
        p.rejected = addToList(p.rejected, [member.id]);
        p.permitted = removeFromList(p.permitted, [member.id]);
      });
      status = 'rejected';
      result = success(`${member} est bloqué${wasPresent ? ' et a été déconnecté' : ''}.`);
      break;
    }
    case 'member-kick':
      if (isInChannel(channel, member.id)) {
        await member.voice.disconnect('Expulsé du salon temporaire');
        result = success(`${member} a été expulsé.`, 'Il pourra revenir sauf si le salon est verrouillé ou s’il est bloqué.');
      } else {
        result = warning(`${member} n’est plus dans le salon.`);
      }
      break;
    default:
      return;
  }

  // Le cache des permissions n'est mis à jour qu'à la réception de l'événement : on passe le statut connu.
  await i.editReply(memberView(channel, member, status, result));
}

// ---------------------------------------------------------------------------
// Transférer / revendiquer
// ---------------------------------------------------------------------------

async function transferOrClaim(i: ButtonInteraction<'cached'>, ctx: Ctx) {
  const { channel, ownerId, isOwner, isStaff } = ctx;

  // Propriétaire absent : un membre présent peut revendiquer le salon.
  if (!isOwner && !isInChannel(channel, ownerId)) {
    if (!isInChannel(channel, i.user.id)) {
      return void (await i.reply(ephemeral(error('Tu dois être dans le salon pour le revendiquer.'))));
    }
    await defer(i);
    await setOwner(channel, i.member, false);
    schedulePanelRefresh(channel);
    return done(i, success('Le propriétaire est parti : tu es maintenant propriétaire du salon.'));
  }

  if (!isOwner && !isStaff) {
    return void (await i.reply(ephemeral(error(`Seul <@${ownerId}> peut transférer ce salon.`))));
  }

  const members = channel.members.filter((m) => m.id !== ownerId && !m.user.bot).first(25);
  if (!members.length) {
    return void (await i.reply(ephemeral(warning('Il n’y a personne d’autre dans le salon.'))));
  }

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`tv:transfer-select:${channel.id}`)
    .setPlaceholder('À qui donner le salon ?')
    .addOptions(members.map((m) => ({ label: m.displayName.slice(0, 100), description: m.user.username, value: m.id })));

  await i.reply({
    components: [
      new ContainerBuilder()
        .addTextDisplayComponents(
          text('### 👑 Transférer la propriété\nLe nouveau propriétaire contrôlera le salon. L’ancien garde l’accès.'),
        )
        .addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)),
    ],
    flags: EPHEMERAL_V2,
    allowedMentions: NO_MENTIONS,
  });
}

async function transfer(i: AnySelectMenuInteraction<'cached'>, { channel }: Ctx) {
  await defer(i);
  const member = await i.guild.members.fetch(i.values[0]!).catch(() => null);
  if (!member || !isInChannel(channel, member.id)) return done(i, error('Ce membre n’est plus dans le salon.'));
  await setOwner(channel, member, true);
  schedulePanelRefresh(channel);
  await done(i, success(`${member} est maintenant propriétaire du salon.`));
}
