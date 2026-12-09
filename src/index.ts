import { Client, Events, type ApplicationCommandDataResolvable, type GatewayIntentBits, type Partials } from 'discord.js';
import { env } from './env.js';
import * as birthday from './modules/birthday/index.js';
import * as modmail from './modules/modmail/index.js';
import * as tempVoice from './modules/tempvoice/index.js';

interface BotModule {
  commands: { toJSON(): ApplicationCommandDataResolvable }[];
  intents: GatewayIntentBits[];
  partials: Partials[];
  setup(client: Client): void;
}

const modules: BotModule[] = [tempVoice, modmail, birthday];

const client = new Client({
  intents: [...new Set(modules.flatMap((m) => m.intents))],
  partials: [...new Set(modules.flatMap((m) => m.partials))],
  // Échoue vite plutôt que d'attendre plusieurs minutes un rate-limit (ex : renommage de salon).
  rest: { rejectOnRateLimit: (data) => data.timeToReset > 15_000 },
});

for (const mod of modules) mod.setup(client);

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Connecté en tant que ${c.user.tag}`);
  const guild = await c.guilds.fetch(env.guildId).catch(() => null);
  if (!guild) {
    console.error(`❌ Le bot n'est pas sur le serveur ${env.guildId}. Invite-le puis relance.`);
    return;
  }
  await guild.commands.set(modules.flatMap((m) => m.commands.map((cmd) => cmd.toJSON())));
  console.log(`📋 Commandes enregistrées sur ${guild.name}`);
});

client.login(env.token);
