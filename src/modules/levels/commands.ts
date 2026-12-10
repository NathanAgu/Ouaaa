import {
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  PermissionFlagsBits as F,
  SectionBuilder,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type User,
} from 'discord.js';
import { formatDuration, formatNumber, progressBar } from '../../format.js';
import {
  avatarHeader,
  buttonRow,
  emptyState,
  ephemeral,
  error,
  info,
  paginate,
  pagination,
  panel,
  separator,
  success,
  text,
  v2,
} from '../../ui.js';
import { changeStats, rankOf, ranking } from './engine.js';
import { config, emptyStats, members, sortedRewards } from './store.js';
import { levelInfo, totalXpFor } from './xp.js';

// 8 entrées × 3 composants + carte + navigation : sous la limite de 40 composants par message.
const PAGE_SIZE = 8;
const MAX_LEVEL = 500;
const MEDALS = ['🥇', '🥈', '🥉'];

export const commands = [
  new SlashCommandBuilder()
    .setName('niveau')
    .setDescription('Affiche le niveau d’un membre')
    .addUserOption((o) => o.setName('membre').setDescription('Membre (toi par défaut)')),

  new SlashCommandBuilder()
    .setName('classement')
    .setDescription('Classement des membres par XP')
    .addIntegerOption((o) => o.setName('page').setDescription('Page').setMinValue(1)),

  new SlashCommandBuilder()
    .setName('niveaux-admin')
    .setDescription('Gestion de l’XP des membres')
    .setDefaultMemberPermissions(F.ManageGuild)
    // La configuration du module se fait via /config (voir config-section.ts).
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription('Ajoute de l’XP à un membre')
        .addUserOption((o) => o.setName('membre').setDescription('Membre').setRequired(true))
        .addIntegerOption((o) => o.setName('xp').setDescription('Quantité').setRequired(true).setMinValue(1).setMaxValue(1_000_000)),
    )
    .addSubcommand((s) =>
      s
        .setName('retirer')
        .setDescription('Retire de l’XP à un membre')
        .addUserOption((o) => o.setName('membre').setDescription('Membre').setRequired(true))
        .addIntegerOption((o) => o.setName('xp').setDescription('Quantité').setRequired(true).setMinValue(1).setMaxValue(1_000_000)),
    )
    .addSubcommand((s) =>
      s
        .setName('definir')
        .setDescription('Place un membre au début d’un niveau')
        .addUserOption((o) => o.setName('membre').setDescription('Membre').setRequired(true))
        .addIntegerOption((o) =>
          o.setName('niveau').setDescription('Niveau').setRequired(true).setMinValue(0).setMaxValue(MAX_LEVEL),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('reinitialiser')
        .setDescription('Remet l’XP et les statistiques d’un membre à zéro')
        .addUserOption((o) => o.setName('membre').setDescription('Membre').setRequired(true)),
    ),
];

export const commandNames = new Set(commands.map((c) => c.name));

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  switch (i.commandName) {
    case 'niveau':
      return showLevel(i);
    case 'classement':
      return void (await i.reply(leaderboard(i.options.getInteger('page') ?? 1, i.member)));
    case 'niveaux-admin':
      return admin(i);
  }
}

// ---------------------------------------------------------------------------
// Carte de niveau
// ---------------------------------------------------------------------------

/** En-tête de la carte de niveau (avatar, niveau, rang, progression), partagé avec le classement. */
function levelHeader(who: GuildMember | User): SectionBuilder {
  const stats = members.get()[who.id] ?? emptyStats();
  const { level, current, needed } = levelInfo(stats.xp);
  const rank = rankOf(who.id);
  return avatarHeader(
    who,
    `## ${who.displayName}\nNiveau ${level}${rank ? ` · #${rank}` : ''}\n` +
      `\`${progressBar(current, needed)}\` **${Math.floor((current / needed) * 100)} %**\n` +
      `-# ${formatNumber(current)} / ${formatNumber(needed)} XP vers le niveau ${level + 1} · ${formatNumber(stats.xp)} XP au total`,
  );
}

async function showLevel(i: ChatInputCommandInteraction<'cached'>) {
  const user: User = i.options.getUser('membre') ?? i.user;
  if (user.bot) return void (await i.reply(ephemeral(info('Les bots ne gagnent pas d’XP.'))));

  const member = i.options.getMember('membre') ?? (user.id === i.user.id ? i.member : null);
  const stats = members.get()[user.id] ?? emptyStats();
  const { level } = levelInfo(stats.xp);
  const next = sortedRewards().find((r) => r.level > level);

  const card = new ContainerBuilder()
    .addSectionComponents(levelHeader(member ?? user))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(`💬 **${formatNumber(stats.messages)}** messages  ·  🎙️ **${formatDuration(stats.voiceMinutes)}** en vocal`),
    );

  if (next) {
    const remaining = totalXpFor(next.level) - stats.xp;
    card.addTextDisplayComponents(text(`-# 🎁 Prochaine récompense : <@&${next.roleId}> au niveau ${next.level} (encore ${formatNumber(remaining)} XP)`));
  }
  if (!config.get().enabled) card.addTextDisplayComponents(text('-# ⏸️ Le gain d’XP est actuellement désactivé.'));

  await i.reply(v2(card));
}

// ---------------------------------------------------------------------------
// Classement
// ---------------------------------------------------------------------------

/**
 * Classement paginé ; `viewer` est la personne dont la carte est affichée en bas
 * (celle qui a lancé la commande : elle reste la même quand on change de page).
 */
export function leaderboard(page: number, viewer: GuildMember | User) {
  const { items, page: current, pages, start } = paginate(ranking(), page, PAGE_SIZE);

  const container = panel({ title: '🏆 Classement', description: 'Les membres les plus actifs, à l’écrit comme en vocal.' });

  if (!items.length) container.addTextDisplayComponents(emptyState('Personne n’a encore gagné d’XP.'));

  items.forEach(({ id, stats }, index) => {
    const position = start + index + 1;
    // Bouton décoratif (désactivé) : médaille pour le podium, rang ensuite.
    const badge = new ButtonBuilder().setCustomId(`lvl:rank:${position}`).setStyle(ButtonStyle.Secondary).setDisabled(true);
    const medal = MEDALS[position - 1];
    if (medal) badge.setEmoji(medal);
    else badge.setLabel(`#${position}`);

    container.addSectionComponents(
      buttonRow(`・<@${id}>\nNiveau \`${levelInfo(stats.xp).level}\` - ${formatNumber(stats.xp)} xp`, badge),
    );
  });

  container
    .addSeparatorComponents(separator())
    .addSectionComponents(levelHeader(viewer))
    .addSeparatorComponents(separator())
    .addActionRowComponents(pagination((target) => `lvl:top:${target}:${viewer.id}`, current, pages));

  return v2(container);
}

export async function handleButton(i: ButtonInteraction<'cached'>): Promise<void> {
  const [, action, page, viewerId] = i.customId.split(':');
  if (action !== 'top') return;
  const viewer =
    (viewerId && (await i.guild.members.fetch(viewerId).catch(() => null))) ||
    (viewerId && (await i.client.users.fetch(viewerId).catch(() => null))) ||
    i.member;
  await i.update(leaderboard(Number(page), viewer));
}

// ---------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------

async function admin(i: ChatInputCommandInteraction<'cached'>) {
  const sub = i.options.getSubcommand();
  const user = i.options.getUser('membre', true);
  if (user.bot) return void (await i.reply(ephemeral(error('Les bots ne gagnent pas d’XP.'))));

  const member = i.options.getMember('membre');
  if (!member) {
    if (sub !== 'reinitialiser') return void (await i.reply(ephemeral(error('Ce membre n’est pas sur le serveur.'))));
    members.update((all) => {
      delete all[user.id];
    });
    return void (await i.reply(ephemeral(success(`Les statistiques de ${user} ont été supprimées.`))));
  }

  await i.deferReply({ flags: MessageFlags.Ephemeral });
  let level: number;
  switch (sub) {
    case 'ajouter': {
      const xp = i.options.getInteger('xp', true);
      level = await changeStats(member, (s) => (s.xp += xp), { announce: false });
      break;
    }
    case 'retirer': {
      const xp = i.options.getInteger('xp', true);
      level = await changeStats(member, (s) => (s.xp -= xp), { announce: false });
      break;
    }
    case 'definir': {
      const target = i.options.getInteger('niveau', true);
      level = await changeStats(member, (s) => (s.xp = totalXpFor(target)), { announce: false });
      break;
    }
    default:
      level = await changeStats(member, (s) => Object.assign(s, emptyStats()), { announce: false });
  }

  const xp = members.get()[member.id]?.xp ?? 0;
  await i.editReply(v2(success(`${member} est maintenant **niveau ${level}** (${formatNumber(xp)} XP).`)));
}
