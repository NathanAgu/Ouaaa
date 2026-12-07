# Jonesy

Bot Discord (TypeScript / discord.js v14) pour **un seul serveur**, avec :

- des **salons vocaux temporaires** personnalisables ;
- un **modmail** dont chaque ticket est un post dans un salon forum.

## Installation

```bash
npm install
cp .env.example .env   # puis remplir DISCORD_TOKEN et GUILD_ID
npm run dev            # développement (rechargement auto)
# ou
npm run build && npm start
```

### Créer le bot

1. [Discord Developer Portal](https://discord.com/developers/applications) → New Application → **Bot** → copier le token.
2. Dans **Bot → Privileged Gateway Intents**, activer **Message Content Intent** (nécessaire pour transmettre les réponses du staff).
3. Inviter le bot (OAuth2 → URL Generator) avec les scopes `bot` + `applications.commands` et les permissions :
   **Gérer les salons**, **Gérer les rôles** (pour les permissions de salon), **Gérer les fils**, **Déplacer des membres**, **Voir les salons**, **Se connecter**, **Envoyer des messages**, **Envoyer des messages dans les fils**, **Intégrer des liens**, **Joindre des fichiers**, **Ajouter des réactions**, **Lire l'historique**.
   (Ou plus simplement **Administrateur**.)

Les commandes slash sont enregistrées automatiquement sur le serveur au démarrage.

## Utilisation

### Admin — `/tempvoice` (permission « Gérer le serveur »)

| Commande | Effet |
| --- | --- |
| `/tempvoice setup [hub] [categorie]` | Définit le salon « Rejoindre pour créer ». Sans `hub`, le bot crée une catégorie et le salon lui-même. |
| `/tempvoice config [nom] [limite] [bitrate] [panneau] [memoriser]` | Réglages par défaut. `nom` accepte `{user}`, `{username}`, `{count}`. |
| `/tempvoice afficher` | Affiche la configuration. |
| `/tempvoice desactiver` | Désactive la création de salons. |

### Membres

Rejoindre le hub crée un salon dont on devient propriétaire ; il est supprimé dès qu'il est vide.
Un panneau de contrôle est posté dans le chat du salon (et accessible partout via `/vocal`) :

- 🖍️ **Renommer le salon** : nom et limite de membres (Discord limite à 2 renommages / 10 min)
- 🔒 **Verrouiller** / 👁️ **Masquer** le salon (les personnes présentes gardent l'accès)
- 🛡️ **Gérer un membre** : on choisit une personne, puis Autoriser / Retirer l'accès, Expulser, Bloquer / Débloquer
- 👑 **Transférer la propriété** ; si le propriétaire est parti, ce bouton permet à un membre présent de **revendiquer** le salon

Si la mémorisation est activée, le nom, la limite, le verrouillage, la visibilité et les listes autorisés/bloqués d'un membre sont réappliqués à ses prochains salons.
Les membres ayant « Gérer les salons » peuvent utiliser le panneau de n'importe quel salon.

## Modmail

Les membres écrivent au bot en MP ; chaque conversation devient un post dans un salon forum.

L'état d'un ticket est porté par **son tag** dans le forum :

- **🟢 Ouvert** → ticket actif : les nouveaux MP de l'utilisateur y sont ajoutés, et les messages du staff lui sont transmis.
- **🔴 Fermé** (ou pas de tag Ouvert) → ticket terminé : le prochain MP de l'utilisateur crée un **nouveau** post.

Le staff peut donc fermer ou rouvrir un ticket simplement en changeant son tag depuis Discord ; l'utilisateur est prévenu automatiquement. Les deux tags sont « modérés » (seul le staff peut les appliquer).

| Commande (permission « Gérer les fils ») | Effet |
| --- | --- |
| `/modmail setup [forum] [role]` | Définit le forum (créé, privé, si non fourni) et crée les tags Ouvert / Fermé s'ils n'existent pas. |
| `/modmail config [anonyme] [role] [sans_role] [prefixe_note] [message_accueil] [message_fermeture]` | Réglages. |
| `/modmail afficher` | Affiche la configuration. |
| `/modmail fermer [raison]` | Ferme le ticket courant (aussi possible via le bouton 🔒 du premier message). |
| `/modmail contacter <membre> <message>` | Écrit à un membre, dans son ticket actif ou un nouveau. |
| `/modmail bloquer` / `debloquer <membre>` | Ignore / réautorise les MP d'un utilisateur. |

Dans un ticket, tout message du staff est envoyé à l'utilisateur (✅ = délivré, ❌ = MP fermés, 🔒 = ticket fermé), **sauf** ceux qui commencent par le préfixe de note interne (`//` par défaut).

## Structure

```
src/
  index.ts              # client, enregistrement des commandes, chargement des modules
  env.ts                # variables d'environnement (.env)
  storage.ts            # stockage JSON persistant (dossier data/)
  modules/tempvoice/
    store.ts            # config du module, salons actifs, préférences membres
    channels.ts         # création/suppression, permissions, événements vocaux
    panel.ts            # panneau de contrôle (embed + boutons)
    interactions.ts     # boutons, menus et modales du panneau
    commands.ts         # /tempvoice et /vocal
    index.ts            # branchement des événements
  modules/modmail/
    store.ts            # config du module, association thread → utilisateur
    tickets.ts          # recherche du ticket actif (via les tags), création, relais, fermeture
    commands.ts         # /modmail
    index.ts            # branchement des événements
```

Les données sont stockées dans `data/` (config, salons actifs pour survivre à un redémarrage, préférences des membres).
Pour ajouter un module : créer `src/modules/<nom>/index.ts` exportant `commands`, `intents`, `partials` et `setup(client)`, puis l'ajouter au tableau `modules` dans `src/index.ts`.
