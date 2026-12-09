import {
  ContainerBuilder,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type SlashCommandSubcommandBuilder,
} from 'discord.js';
import { EPHEMERAL_V2, ephemeralNotice, NO_MENTIONS, separator, text, V2 } from '../../ui.js';
import { BIRTHDAY_COLOR, buildAnnouncement } from './announce.js';
import { daysUntil, formatDate, formatDelay, isValidDate, MONTHS, nowIn, upcomingAge } from './dates.js';
import { birthdays, config, type Birthday } from './store.js';

const MONTH_CHOICES = MONTHS.map((name, i) => ({ name: name[0]!.toUpperCase() + name.slice(1), value: i + 1 }));
const CURRENT_YEAR = new Date().getFullYear();

/** Options jour / mois / année partagées par les commandes de définition. */
function dateOptions(s: SlashCommandSubcommandBuilder) {
  return s
    .addIntegerOption((o) => o.setName('jour').setDescription('Jour').setRequired(true).setMinValue(1).setMaxValue(31))
    .addIntegerOption((o) => o.setName('mois').setDescription('Mois').setRequired(true).addChoices(...MONTH_CHOICES))
    .addIntegerOption((o) =>
      o
        .setName('annee')
        .setDescription('Année de naissance (facultatif, pour afficher l’âge)')
        .setMinValue(1900)
        .setMaxValue(CURRENT_YEAR),
    );
}

export const commands = [
  new SlashCommandBuilder()
    .setName('anniversaire')
    .setDescription('Anniversaires des membres')
    .addSubcommand((s) => dateOptions(s.setName('definir').setDescription('Enregistre ta date d’anniversaire')))
    .addSubcommand((s) => s.setName('supprimer').setDescription('Supprime ta date d’anniversaire'))
    .addSubcommand((s) =>
      s
        .setName('voir')
        .setDescription('Affiche l’anniversaire d’un membre')
        .addUserOption((o) => o.setName('membre').setDescription('Membre (toi par défaut)')),
    )
    .addSubcommand((s) => s.setName('prochains').setDescription('Liste les prochains anniversaires')),

  new SlashCommandBuilder()
    .setName('anniversaire-admin')
    .setDescription('Gestion des anniversaires des membres')
    .setDefaultMemberPermissions(F.ManageGuild)
    // La configuration du module se fait via /config (voir config-section.ts).
    .addSubcommand((s) =>
      dateOptions(
        s
          .setName('definir')
          .setDescription('Définit l’anniversaire d’un membre')
          .addUserOption((o) => o.setName('membre').setDescription('Membre').setRequired(true)),
      ),
    )
    .addSubcommand((s) =>
      s
        .setName('supprimer')
        .setDescription('Supprime l’anniversaire d’un membre')
        .addUserOption((o) => o.setName('membre').setDescription('Membre').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('tester').setDescription('Affiche un aperçu de l’annonce (pour toi seul)')),
];

export const commandNames = new Set(commands.map((c) => c.name));

export async function handleCommand(i: ChatInputCommandInteraction<'cached'>): Promise<void> {
  const sub = i.options.getSubcommand();
  if (i.commandName === 'anniversaire') {
    switch (sub) {
      case 'definir':
        return setBirthday(i, i.user.id, true);
      case 'supprimer':
        return removeBirthday(i, i.user.id, true);
      case 'voir':
        return show(i);
      case 'prochains':
        return upcoming(i);
    }
    return;
  }

  switch (sub) {
    case 'definir':
      return setBirthday(i, i.options.getUser('membre', true).id, false);
    case 'supprimer':
      return removeBirthday(i, i.options.getUser('membre', true).id, false);
    case 'tester':
      return test(i);
  }
}

// ---------------------------------------------------------------------------
// Membres
// ---------------------------------------------------------------------------

async function setBirthday(i: ChatInputCommandInteraction<'cached'>, userId: string, self: boolean) {
  const day = i.options.getInteger('jour', true);
  const month = i.options.getInteger('mois', true);
  const year = i.options.getInteger('annee') ?? undefined;

  if (!isValidDate(day, month, year)) {
    return void (await i.reply(ephemeralNotice(`❌ Le ${day} ${MONTHS[month - 1]}${year ? ` ${year}` : ''} n’existe pas.`)));
  }
  if (!self && (await i.guild.members.fetch(userId).catch(() => null))?.user.bot) {
    return void (await i.reply(ephemeralNotice('❌ Les bots n’ont pas d’anniversaire.')));
  }

  birthdays.update((all) => {
    // On conserve lastAnnouncedYear : changer sa date ne permet pas d'obtenir une deuxième annonce dans l'année.
    all[userId] = { day, month, ...(year ? { year } : {}), lastAnnouncedYear: all[userId]?.lastAnnouncedYear };
  });

  const b: Birthday = { day, month, year };
  const delay = formatDelay(daysUntil(b, nowIn(config.get().timezone)));
  const who = self ? 'Ton anniversaire' : `L’anniversaire de <@${userId}>`;
  await i.reply(ephemeralNotice(`🎂 ${who} est enregistré : **${formatDate(b)}**\n-# Prochain : ${delay}`, 'success'));
}

async function removeBirthday(i: ChatInputCommandInteraction<'cached'>, userId: string, self: boolean) {
  if (!birthdays.get()[userId]) {
    return void (await i.reply(ephemeralNotice(self ? 'ℹ️ Tu n’as pas enregistré d’anniversaire.' : 'ℹ️ Ce membre n’a pas d’anniversaire enregistré.')));
  }
  birthdays.update((all) => {
    delete all[userId];
  });
  await i.reply(ephemeralNotice(self ? '🗑️ Ton anniversaire a été supprimé.' : `🗑️ L’anniversaire de <@${userId}> a été supprimé.`));
}

async function show(i: ChatInputCommandInteraction<'cached'>) {
  const user = i.options.getUser('membre') ?? i.user;
  const self = user.id === i.user.id;
  const b = birthdays.get()[user.id];
  if (!b) {
    return void (await i.reply(
      ephemeralNotice(
        self
          ? 'ℹ️ Tu n’as pas encore enregistré ton anniversaire.\n-# Utilise `/anniversaire definir`.'
          : `ℹ️ ${user} n’a pas enregistré son anniversaire.`,
      ),
    ));
  }

  const today = nowIn(config.get().timezone);
  const age = config.get().showAge ? upcomingAge(b, today) : null;
  const days = daysUntil(b, today);
  // L'année de naissance n'est montrée qu'à son propriétaire.
  const date = formatDate(self ? b : { day: b.day, month: b.month });
  await i.reply(
    ephemeralNotice(
      `🎂 ${self ? 'Ton anniversaire' : `L’anniversaire de ${user}`} : **${date}**\n` +
        `-# ${days === 0 ? 'C’est aujourd’hui !' : `Prochain ${formatDelay(days)}`}${age ? ` · ${age} ans` : ''}`,
      'primary',
    ),
  );
}

/** Les N prochains anniversaires de membres encore présents sur le serveur. */
async function nextBirthdays(guild: Guild, count: number) {
  const today = nowIn(config.get().timezone);
  const sorted = Object.entries(birthdays.get())
    .map(([id, b]) => ({ id, b, days: daysUntil(b, today) }))
    .sort((a, z) => a.days - z.days);

  const result: typeof sorted = [];
  for (const entry of sorted) {
    if (result.length >= count) break;
    if (await guild.members.fetch(entry.id).catch(() => null)) result.push(entry);
  }
  return { result, today };
}

async function upcoming(i: ChatInputCommandInteraction<'cached'>) {
  await i.deferReply();
  const { result, today } = await nextBirthdays(i.guild, 15);

  const lines = result.map(({ id, b, days }) => {
    const age = config.get().showAge ? upcomingAge(b, today) : null;
    const when = days === 0 ? '**aujourd’hui** 🎂' : formatDelay(days);
    return `\`${formatDate({ day: b.day, month: b.month }).padEnd(12)}\` <@${id}> · ${when}${age ? ` · ${age} ans` : ''}`;
  });

  const container = new ContainerBuilder()
    .setAccentColor(BIRTHDAY_COLOR)
    .addTextDisplayComponents(text('## 📅 Prochains anniversaires'))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(lines.length ? lines.join('\n') : '*Aucun anniversaire enregistré pour le moment.*'))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text('-# Ajoute le tien avec `/anniversaire definir`'));

  await i.editReply({ components: [container], flags: V2, allowedMentions: NO_MENTIONS });
}

// ---------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------

async function test(i: ChatInputCommandInteraction<'cached'>) {
  const today = nowIn(config.get().timezone);
  const birthday = birthdays.get()[i.user.id] ?? { day: today.day, month: today.month };
  const preview = buildAnnouncement([{ member: i.member, birthday }], today);
  await i.reply({ ...preview, flags: EPHEMERAL_V2, allowedMentions: NO_MENTIONS });
}
