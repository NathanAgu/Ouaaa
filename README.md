# Jonesy

Bot Discord (TypeScript / discord.js v14) pour **un seul serveur**, avec :

- des **salons vocaux temporaires** personnalisables ;
- un **modmail** dont chaque ticket est un post dans un salon forum ;
- des **anniversaires** annoncés automatiquement, avec un rôle du jour ;
- des **niveaux** : XP gagnée en écrivant et en vocal, classement et rôles de récompense ;
- des **statistiques** : messages, temps en vocal et réactions, salon par salon ;
- deux abonnements **premium** simulés, utilisateur et serveur ; le second débloque la personnalisation du profil du bot.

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
   **Changer le pseudo**, **Gérer les salons**, **Gérer les rôles** (pour les permissions de salon), **Gérer les fils**, **Déplacer des membres**, **Voir les salons**, **Se connecter**, **Envoyer des messages**, **Envoyer des messages dans les fils**, **Intégrer des liens**, **Joindre des fichiers**, **Ajouter des réactions**, **Lire l'historique**.
   (Ou plus simplement **Administrateur**.)

Les commandes slash sont enregistrées automatiquement sur le serveur au démarrage.

## Panneau de configuration — `/config`

`/config` (permission « Gérer le serveur ») ouvre un panneau, visible par toi seul, qui regroupe la configuration de **tous les modules** :

- l'accueil affiche l'état de chaque module ;
- un **sélecteur**, en bas de chaque page, mène à l'accueil ou à n'importe quel module ;
- à côté du titre d'un module, un bouton verrouillé indique s'il est **Activé** (vert) ou **Désactivé** (rouge) ;
- chaque module se règle directement depuis le panneau : sélecteurs de salon et de rôle (vider la sélection désactive), interrupteurs (✅ activé, ✖️ désactivé), boutons 🖍️ qui ouvrent un formulaire, 🗑️ pour retirer ou réinitialiser ;
- les boutons ➕ créent automatiquement le hub vocal ou le forum modmail s'ils n'existent pas encore.

C'est le **seul** endroit où se règlent les modules : les autres commandes ne servent qu'à les utiliser.

## Salons vocaux temporaires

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
| `/modmail fermer [raison]` | Ferme le ticket courant (aussi possible via le bouton 🔒 du premier message). |
| `/modmail contacter <membre> <message>` | Écrit à un membre, dans son ticket actif ou un nouveau. |
| `/modmail bloquer` / `debloquer <membre>` | Ignore / réautorise les MP d'un utilisateur. |

Dans un ticket, tout message du staff est envoyé à l'utilisateur (✅ = délivré, ❌ = MP fermés, 🔒 = ticket fermé), **sauf** ceux qui commencent par le préfixe de note interne (`//` par défaut).

## Anniversaires

Chaque membre enregistre sa date ; le bot l'annonce chaque année à l'heure choisie, et peut donner un rôle pendant 24 h.

| Commande | Effet |
| --- | --- |
| `/anniversaire definir <jour> <mois> [annee]` | Enregistre sa date (l'année, facultative, sert à afficher l'âge). |
| `/anniversaire supprimer` | Supprime sa date. |
| `/anniversaire voir [membre]` | Affiche la date d'un membre (l'année n'est visible que par son propriétaire). |
| `/anniversaire prochains` | Les 15 prochains anniversaires. |

| Commande admin (permission « Gérer le serveur ») | Effet |
| --- | --- |
| `/anniversaire-admin definir <membre> …` / `supprimer <membre>` | Gère la date d'un membre. |
| `/anniversaire-admin tester` | Aperçu de l'annonce, visible par toi seul. |

- Les 29 février sont fêtés le 28 les années non bissextiles.
- Si le bot était éteint à l'heure prévue, l'annonce est faite à son redémarrage (le même jour).
- Une seule annonce par membre et par an : changer sa date ne permet pas d'en obtenir une deuxième.
- Le rôle d'anniversaire doit être placé **sous** le rôle du bot dans la liste des rôles.

## Niveaux

Les membres gagnent de l'XP en écrivant (une fois par délai configurable, 60 s par défaut) et en vocal (chaque minute, s'ils ne sont pas seuls, hors salon AFK et sans sourdine casque).
Le module est **désactivé par défaut** : active-le dans `/config`, où se règlent aussi les gains, l'annonce, les récompenses et les exclusions.

| Commande | Effet |
| --- | --- |
| `/niveau [membre]` | Carte de niveau : progression, rang, messages, temps en vocal, prochaine récompense. |
| `/classement [page]` | Classement par XP, avec boutons de pagination. |

| Commande admin (permission « Gérer le serveur ») | Effet |
| --- | --- |
| `/niveaux-admin ajouter` / `retirer <membre> <xp>` | Modifie l'XP d'un membre. |
| `/niveaux-admin definir <membre> <niveau>` | Place un membre au début d'un niveau. |
| `/niveaux-admin reinitialiser <membre>` | Remet ses statistiques à zéro. |

- Passer du niveau *n* au suivant demande `5n² + 50n + 100` XP (100, 155, 220, 295…).
- **Récompenses** : un rôle par niveau. En mode cumul, les membres gardent tous les rôles débloqués ; sinon, seul le plus haut est conservé. Modifier les récompenses met à jour les rôles des membres classés.
- Les rôles de récompense doivent être placés **sous** le rôle du bot.
- Les exclusions s'appliquent aux salons choisis, aux fils qu'ils contiennent et aux salons d'une catégorie exclue.

## Statistiques

Le bot compte les messages, le temps en vocal et les réactions de chaque membre **par salon**. La collecte est **active par défaut** ; `/config` permet de la couper, d'exclure des salons ou de tout effacer.

| Commande | Effet |
| --- | --- |
| `/stats membre [membre]` | Activité d'un membre, salon par salon. |
| `/stats salon [salon]` | Membres les plus actifs d'un salon. |
| `/stats serveur` | Activité de tout le serveur, salon par salon. |

Un sélecteur passe du résumé au détail complet d'une statistique (messages, vocal, réactions), et des boutons changent la période (7 jours, 30 jours, cette année, depuis le début).

- **Réactions** : celles que le membre donne. Retirer une réaction la décompte.
- **Vocal** : tout le temps passé dans un salon, même seul ou micro coupé, sauf le salon AFK et le hub. C'est différent de `/niveau`, qui ne compte que les minutes qui rapportent de l'XP.
- Les fils comptent pour leur salon parent, et les salons vocaux temporaires sont regroupés, puisqu'ils sont supprimés une fois vides.
- Les salons que la personne qui utilise la commande ne voit pas sont regroupés sous « Salons privés ».
- Le détail par jour est gardé 30 jours ; au-delà, seuls le total de l'année et le total général sont conservés. Les données sont écrites chaque minute et à l'arrêt du bot.

## Premium

`/premium` (permission « Gérer le serveur ») affiche deux abonnements **simulés**, chacun avec ses avantages et un bouton pour l'activer ou le désactiver : aucun paiement, et aucun lien avec la boutique Discord.

| Abonnement | Pour qui | Avantages |
| --- | --- | --- |
| 👤 **Utilisateur** | La personne qui clique | Aucun pour l'instant |
| 🏠 **Serveur** | Tout le serveur | 🎨 **Profil du bot** (pseudo, avatar, bannière et bio, dans `/config` → Profil du bot) et 🎁 premium utilisateur offert à la personne qui prend l'abonnement |

- Le premium utilisateur offert prend fin avec l'abonnement serveur. Un abonnement utilisateur pris à part n'est pas touché.
- À la désactivation de l'abonnement serveur, le bot reprend son profil par défaut. Les réglages sont conservés et réappliqués à la réactivation.
- Ce profil ne vaut que sur le serveur : en message privé (modmail), le bot garde son profil général.
- Pour réserver une autre fonctionnalité au premium, vérifier `isServerPremium()` ou `isUserPremium(userId)` (`src/modules/premium/store.ts`). C'est aussi là que se brancherait la vraie boutique.

## Structure

```
src/
  index.ts              # client, enregistrement des commandes, chargement des modules
  env.ts                # variables d'environnement (.env)
  storage.ts            # stockage JSON persistant (dossier data/)
  ui.ts                 # composants réutilisables : panneaux, messages, formulaires, pagination…
  format.ts             # mise en forme de texte : variables, pluriels, nombres, durées…
  modules/config/
    section.ts          # contrat d'une section du panneau + contrôles réutilisables
    index.ts            # commande /config, accueil et navigation
  modules/tempvoice/
    store.ts            # config du module, salons actifs, préférences membres
    channels.ts         # création/suppression, permissions, événements vocaux
    panel.ts            # panneau de contrôle (embed + boutons)
    interactions.ts     # boutons, menus et modales du panneau
    commands.ts         # /vocal
    config-section.ts   # section du panneau /config
    index.ts            # branchement des événements
  modules/modmail/
    store.ts            # config du module, association thread → utilisateur
    tickets.ts          # recherche du ticket actif (via les tags), création, relais, fermeture
    commands.ts         # /modmail
    config-section.ts   # section du panneau /config
    index.ts            # branchement des événements
  modules/birthday/
    store.ts            # config, dates des membres, état du jour (rôle, dernière annonce)
    dates.ts            # calculs de dates et de fuseau horaire
    announce.ts         # vérification chaque minute, annonce et rôle du jour
    commands.ts         # /anniversaire et /anniversaire-admin
    config-section.ts   # section du panneau /config
    index.ts            # branchement des événements
  modules/levels/
    store.ts            # config, statistiques des membres
    xp.ts               # formules de niveau et formatage
    engine.ts           # gains d'XP (messages, vocal), récompenses, annonces, classement
    commands.ts         # /niveau, /classement et /niveaux-admin
    config-section.ts   # section du panneau /config
    index.ts            # branchement des événements
  modules/stats/
    store.ts            # config, compteurs par membre, salon et jour
    tracker.ts          # collecte : messages, réactions, sessions vocales
    view.ts             # panneau de statistiques
    commands.ts         # /stats
    config-section.ts   # section du panneau /config
    index.ts            # branchement des événements
  modules/premium/
    store.ts            # abonnements simulés (isServerPremium, isUserPremium), profil enregistré
    profile.ts          # application du profil sur Discord, images
    commands.ts         # /premium
    config-section.ts   # section « Profil du bot » du panneau /config
    index.ts            # branchement des événements
```

Les données sont stockées dans `data/` (config, salons actifs pour survivre à un redémarrage, préférences des membres).
Pour ajouter un module : créer `src/modules/<nom>/index.ts` exportant `commands`, `intents`, `partials` et `setup(client)`, puis l'ajouter au tableau `features` dans `src/index.ts`.
Pour qu'il apparaisse dans `/config`, exporter aussi un `configSection` (voir `src/modules/config/section.ts` et les fichiers `config-section.ts` des modules existants).
