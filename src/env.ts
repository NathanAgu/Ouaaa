try {
  process.loadEnvFile();
} catch {
  // Pas de fichier .env : on utilise les variables d'environnement du système.
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Variable d'environnement manquante : ${name} (voir .env.example)`);
    process.exit(1);
  }
  return value;
}

export const env = {
  token: required('DISCORD_TOKEN'),
  guildId: required('GUILD_ID'),
};
