import {
  ActionRowBuilder,
  ContainerBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits as F,
  RateLimitError,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type AnySelectMenuInteraction,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type VoiceChannel,
} from 'discord.js';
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
import { Colors, editNotice, EPHEMERAL_V2, ephemeralNotice, NO_MENTIONS, notice, text, V2 } from '../../ui.js';
import { schedulePanelRefresh } from './panel.js';
import { addToList, channels, config, removeFromList, savePrefs, userPrefs } from './store.js';

type ComponentInteraction =
  | ButtonInteraction<'cached'>
  | AnySelectMenuInteraction<'cached'>
  | ModalSubmitInteraction<'cached'>;

interface Ctx {
  channel: VoiceChannel;
  ownerId: string;
  /** L'auteur est le propriétaire : ses changements sont mémorisés pour ses prochains salons. */
  isOwner: boolean;
}

// Discord limite le renommage d'un salon à 2 fois par 10 minutes.
const RENAME_WINDOW_MS = 10 * 60_000;
const renames = new Map<string, number[]>();

function canRename(channelId: string): number {
  const now = Date.now();
  const recent = (renames.get(channelId) ?? []).filter((t) => now - t < RENAME_WINDOW_MS);
  renames.set(channelId, recent);
  return recent.length < 2 ? 0 : RENAME_WINDOW_MS - (now - recent[0]!);
}

const ephemeral = ephemeralNotice;

/** Accuse réception (les actions peuvent prendre plus de 3 s). */
async function defer(i: ComponentInteraction): Promise<void> {
  if (i.isAnySelectMenu()) await i.deferUpdate();
  else await i.deferReply({ flags: MessageFlags.Ephemeral });
}

async function done(i: ComponentInteraction, content: string): Promise<void> {
  await i.editReply(editNotice(content));
}

/** Remplace le menu de sélection éphémère par une notice. */
async function updateNotice(i: AnySelectMenuInteraction<'cached'>, content: string): Promise<void> {
  await i.update({ components: [notice(content)], flags: V2, allowedMentions: NO_MENTIONS });
}

/** Prompt éphémère : titre, explication et menu, regroupés dans un container. */
function prompt(title: string, description: string, row: ActionRowBuilder<UserSelectMenuBuilder | StringSelectMenuBuilder>, color: number) {
  return {
    components: [
      new ContainerBuilder()
        .setAccentColor(color)
        .addTextDisplayComponents(text(`### ${title}\n${description}`))
        .addActionRowComponents(row),
    ],
    flags: EPHEMERAL_V2,
    allowedMentions: NO_MENTIONS,
  };
}

export async function handleComponent(i: ComponentInteraction): Promise<void> {
  const [, action, channelId] = i.customId.split(':');
  const channel = getTempChannel(i.guild, channelId);
  if (!action || !channel) {
    await i.reply(ephemeral("❌ Ce salon temporaire n'existe plus."));
    return;
  }

  const ownerId = channels.get()[channel.id]!.ownerId;
  const isOwner = ownerId === i.user.id;
  const ctx: Ctx = { channel, ownerId, isOwner };

  if (action === 'claim') return claim(i, ctx);

  // Le propriétaire, ou un modérateur (Gérer les salons), peut tout contrôler.
  if (!isOwner && !i.memberPermissions.has(F.ManageChannels)) {
    await i.reply(ephemeral('❌ Seul le propriétaire du salon peut faire ça.'));
    return;
  }

  try {
    switch (action) {
      case 'rename':
        return await showRenameModal(i as ButtonInteraction<'cached'>, ctx);
      case 'rename-modal':
        return await rename(i as ModalSubmitInteraction<'cached'>, ctx);
      case 'limit':
        return await showLimitModal(i as ButtonInteraction<'cached'>, ctx);
      case 'limit-modal':
        return await limit(i as ModalSubmitInteraction<'cached'>, ctx);
      case 'lock':
        return await toggleLock(i, ctx);
      case 'hide':
        return await toggleHide(i, ctx);
      case 'permit':
      case 'reject':
        return await showUserSelect(i as ButtonInteraction<'cached'>, ctx, action);
      case 'permit-select':
        return await permit(i as AnySelectMenuInteraction<'cached'>, ctx);
      case 'reject-select':
        return await reject(i as AnySelectMenuInteraction<'cached'>, ctx);
      case 'kick':
      case 'transfer':
        return await showMemberSelect(i as ButtonInteraction<'cached'>, ctx, action);
      case 'kick-select':
        return await kick(i as AnySelectMenuInteraction<'cached'>, ctx);
      case 'transfer-select':
        return await transfer(i as AnySelectMenuInteraction<'cached'>, ctx);
      case 'forget':
        return await forget(i);
    }
  } catch (err) {
    console.error(`[tempvoice] action "${action}" :`, err);
    const content = '❌ Une erreur est survenue. Vérifie que le bot a bien les permissions nécessaires.';
    if (i.deferred || i.replied) await i.editReply(editNotice(content)).catch(() => {});
    else await i.reply(ephemeral(content)).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Nom & limite (modales)
// ---------------------------------------------------------------------------

async function showRenameModal(i: ButtonInteraction<'cached'>, { channel }: Ctx) {
  const wait = canRename(channel.id);
  if (wait) {
    await i.reply(ephemeral(`⏳ Discord limite les renommages à 2 toutes les 10 min. Réessaie dans ${Math.ceil(wait / 60_000)} min.`));
    return;
  }
  const input = new TextInputBuilder()
    .setCustomId('name')
    .setLabel('Nouveau nom')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setValue(channel.name)
    .setRequired(true);
  await i.showModal(
    new ModalBuilder()
      .setCustomId(`tv:rename-modal:${channel.id}`)
      .setTitle('Renommer le salon')
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input)),
  );
}

async function rename(i: ModalSubmitInteraction<'cached'>, { channel, isOwner, ownerId }: Ctx) {
  const name = i.fields.getTextInputValue('name').trim();
  if (!name) return void (await i.reply(ephemeral('❌ Nom invalide.')));
  const wait = canRename(channel.id);
  if (wait) {
    return void (await i.reply(ephemeral(`⏳ Trop de renommages. Réessaie dans ${Math.ceil(wait / 60_000)} min.`)));
  }

  await defer(i);
  try {
    await channel.setName(name);
  } catch (err) {
    if (err instanceof RateLimitError) {
      return done(i, `⏳ Discord bloque temporairement le renommage. Réessaie dans ${Math.ceil(err.timeToReset / 60_000)} min.`);
    }
    throw err;
  }
  renames.get(channel.id)!.push(Date.now());
  if (isOwner) savePrefs(ownerId, (p) => (p.name = name));
  await done(i, `✏️ Salon renommé en **${name}**.`);
}

async function showLimitModal(i: ButtonInteraction<'cached'>, { channel }: Ctx) {
  const input = new TextInputBuilder()
    .setCustomId('limit')
    .setLabel('Nombre max de membres (0 = illimité)')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(2)
    .setValue(String(channel.userLimit))
    .setRequired(true);
  await i.showModal(
    new ModalBuilder()
      .setCustomId(`tv:limit-modal:${channel.id}`)
      .setTitle('Limite de membres')
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input)),
  );
}

async function limit(i: ModalSubmitInteraction<'cached'>, { channel, isOwner, ownerId }: Ctx) {
  const raw = i.fields.getTextInputValue('limit').trim();
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || value > 99) {
    return void (await i.reply(ephemeral('❌ La limite doit être un nombre entre 0 et 99.')));
  }
  await defer(i);
  await channel.setUserLimit(value);
  if (isOwner) savePrefs(ownerId, (p) => (p.limit = value));
  await done(i, value === 0 ? '👥 Limite retirée.' : `👥 Limite fixée à **${value}** membres.`);
}

// ---------------------------------------------------------------------------
// Verrouillage & visibilité
// ---------------------------------------------------------------------------

async function toggleLock(i: ComponentInteraction, { channel, isOwner, ownerId }: Ctx) {
  await defer(i);
  const locked = !isLocked(channel);
  await setLocked(channel, locked, ownerId);
  if (isOwner) savePrefs(ownerId, (p) => (p.locked = locked));
  await done(i, locked ? '🔒 Salon verrouillé : seules les personnes autorisées peuvent rejoindre.' : '🔓 Salon déverrouillé.');
}

async function toggleHide(i: ComponentInteraction, { channel, isOwner, ownerId }: Ctx) {
  await defer(i);
  const hidden = !isHidden(channel);
  await setHidden(channel, hidden, ownerId);
  if (isOwner) savePrefs(ownerId, (p) => (p.hidden = hidden));
  await done(i, hidden ? '🙈 Salon masqué pour les personnes non autorisées.' : '👁️ Salon de nouveau visible.');
}

// ---------------------------------------------------------------------------
// Autoriser / bloquer (n'importe quel membre du serveur)
// ---------------------------------------------------------------------------

async function showUserSelect(i: ButtonInteraction<'cached'>, { channel }: Ctx, action: 'permit' | 'reject') {
  const menu = new UserSelectMenuBuilder()
    .setCustomId(`tv:${action}-select:${channel.id}`)
    .setPlaceholder(action === 'permit' ? 'Qui autoriser ?' : 'Qui bloquer ?')
    .setMinValues(1)
    .setMaxValues(10);
  const row = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu);
  await i.reply(
    action === 'permit'
      ? prompt('✅ Autoriser des membres', 'Ils pourront voir et rejoindre ton salon, même verrouillé ou masqué.', row, Colors.success)
      : prompt('⛔ Bloquer des membres', 'Ils ne pourront plus voir ni rejoindre ton salon, et seront déconnectés s’ils sont présents.', row, Colors.danger),
  );
}

function selectedUsers(i: AnySelectMenuInteraction<'cached'>, ownerId: string): string[] {
  if (!i.isUserSelectMenu()) return [];
  return i.users.filter((u) => !u.bot && u.id !== ownerId).map((u) => u.id);
}

async function permit(i: AnySelectMenuInteraction<'cached'>, { channel, isOwner, ownerId }: Ctx) {
  const ids = selectedUsers(i, ownerId);
  if (!ids.length) return updateNotice(i, '❌ Aucun membre valide sélectionné.');
  await defer(i);
  for (const id of ids) await channel.permissionOverwrites.edit(id, PERMIT_PERMS, MEMBER);
  if (isOwner) {
    savePrefs(ownerId, (p) => {
      p.permitted = addToList(p.permitted, ids);
      p.rejected = removeFromList(p.rejected, ids);
    });
  }
  await done(i, `✅ Autorisé : ${ids.map((id) => `<@${id}>`).join(', ')}`);
}

async function reject(i: AnySelectMenuInteraction<'cached'>, { channel, isOwner, ownerId }: Ctx) {
  const ids = selectedUsers(i, ownerId).filter((id) => id !== i.user.id);
  if (!ids.length) return updateNotice(i, '❌ Aucun membre valide sélectionné.');
  await defer(i);
  for (const id of ids) {
    await channel.permissionOverwrites.edit(id, REJECT_PERMS, MEMBER);
    if (isInChannel(channel, id)) await i.guild.voiceStates.cache.get(id)?.disconnect('Bloqué du salon temporaire');
  }
  if (isOwner) {
    savePrefs(ownerId, (p) => {
      p.rejected = addToList(p.rejected, ids);
      p.permitted = removeFromList(p.permitted, ids);
    });
  }
  await done(i, `⛔ Bloqué : ${ids.map((id) => `<@${id}>`).join(', ')}`);
}

// ---------------------------------------------------------------------------
// Expulser / transférer (membres présents dans le salon)
// ---------------------------------------------------------------------------

async function showMemberSelect(i: ButtonInteraction<'cached'>, { channel, ownerId }: Ctx, action: 'kick' | 'transfer') {
  const members = channel.members.filter((m) => m.id !== ownerId && !m.user.bot).first(25);
  if (!members.length) {
    return void (await i.reply(ephemeral('🤷 Il n’y a personne d’autre dans le salon.')));
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`tv:${action}-select:${channel.id}`)
    .setPlaceholder(action === 'kick' ? 'Qui expulser ?' : 'À qui donner le salon ?')
    .setMinValues(1)
    .setMaxValues(action === 'kick' ? members.length : 1)
    .addOptions(members.map((m) => ({ label: m.displayName.slice(0, 100), description: m.user.username, value: m.id })));
  const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
  await i.reply(
    action === 'kick'
      ? prompt('👢 Expulser des membres', 'Ils seront déconnectés, mais pourront revenir si le salon est ouvert. Pour les empêcher de revenir, utilise **Bloquer**.', row, Colors.danger)
      : prompt('👑 Transférer la propriété', 'Le nouveau propriétaire contrôlera le salon. Tu garderas l’accès.', row, Colors.primary),
  );
}

async function kick(i: AnySelectMenuInteraction<'cached'>, { channel }: Ctx) {
  await defer(i);
  const kicked: string[] = [];
  for (const id of i.values) {
    if (!isInChannel(channel, id)) continue;
    await i.guild.voiceStates.cache.get(id)?.disconnect('Expulsé du salon temporaire');
    kicked.push(id);
  }
  await done(i, kicked.length ? `👢 Expulsé : ${kicked.map((id) => `<@${id}>`).join(', ')}` : '🤷 Ces membres ne sont plus dans le salon.');
}

async function transfer(i: AnySelectMenuInteraction<'cached'>, { channel }: Ctx) {
  await defer(i);
  const member = await i.guild.members.fetch(i.values[0]!).catch(() => null);
  if (!member || !isInChannel(channel, member.id)) return done(i, '❌ Ce membre n’est plus dans le salon.');
  await setOwner(channel, member, true);
  schedulePanelRefresh(channel);
  await done(i, `👑 <@${member.id}> est maintenant propriétaire du salon.`);
}

async function claim(i: ComponentInteraction, { channel, ownerId }: Ctx) {
  if (ownerId === i.user.id) return void (await i.reply(ephemeral('ℹ️ Tu es déjà propriétaire de ce salon.')));
  if (!isInChannel(channel, i.user.id)) return void (await i.reply(ephemeral('❌ Tu dois être dans le salon pour le revendiquer.')));
  if (isInChannel(channel, ownerId)) return void (await i.reply(ephemeral(`❌ <@${ownerId}> est toujours présent dans le salon.`)));
  await defer(i);
  await setOwner(channel, i.member, false);
  schedulePanelRefresh(channel);
  await done(i, '🙋 Tu es maintenant propriétaire du salon.');
}

async function forget(i: ComponentInteraction) {
  if (!config.get().rememberSettings) return void (await i.reply(ephemeral('ℹ️ La mémorisation des réglages est désactivée.')));
  userPrefs.update((d) => {
    delete d[i.user.id];
  });
  await i.reply(ephemeral('🧹 Réglages mémorisés effacés. Ton prochain salon utilisera les réglages par défaut.'));
}
