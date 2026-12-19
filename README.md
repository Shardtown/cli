# Shardtown en ligne de commande

Réglez les modules de vos bots Discord [Shardtown](https://shardtwn.fr) depuis un terminal, ou confiez-les à votre assistant IA.

```bash
npm install -g @shardtown/cli
```

```bash
shardtown
```

Tapée seule, la commande ouvre une session : elle vous connecte par le navigateur, vous fait choisir le bot, puis attend vos commandes.

```text
shardtown> regler bienvenue salonId=#accueil message="Bienvenue {membre} !"
```

Chaque commande se lance aussi d'un coup, pour un script ou un assistant IA :

```bash
shardtown regler bienvenue salonId=#accueil message="Bienvenue {membre} !"
```

Ce paquet contient deux choses : la commande `shardtown`, et un serveur MCP (`shardtown mcp`) qui propose les mêmes gestes aux assistants IA compatibles.

- [À quoi ça sert](#à-quoi-ça-sert)
- [Installer](#installer)
- [La session](#la-session)
- [Se connecter](#se-connecter)
- [Régler un bot](#régler-un-bot)
- [Toutes les commandes](#toutes-les-commandes)
- [Avec un assistant IA](#avec-un-assistant-ia)
- [Ce que la commande ne peut pas faire](#ce-que-la-commande-ne-peut-pas-faire)
- [Sécurité](#sécurité)
- [Questions fréquentes](#questions-fréquentes)
- [Développer](#développer)
- [English](#english)

## À quoi ça sert

Un bot Shardtown se règle d'habitude dans l'application : on ouvre un module, on choisit un salon, on écrit un message. La ligne de commande fait la même chose avec du texte, ce qui permet deux usages :

- **Aller vite quand on sait ce qu'on veut.** Une commande, plusieurs réglages, sans cliquer.
- **Laisser un assistant IA régler le bot.** Vous dites « mets un message de bienvenue dans #accueil et donne le rôle Membre aux arrivants », et l'assistant lance les commandes à votre place. Il lit lui-même ce que chaque module accepte, et Shardtown relit chaque valeur avant de l'enregistrer.

Tout ce que l'atelier de l'application règle se règle d'ici : les 27 modules et leurs réglages, serveur par serveur.

La ligne de commande fait partie de la formule **premium**. Avec la formule gratuite, les modules se règlent dans l'application.

## Installer

Il faut [Node.js](https://nodejs.org) 18 ou plus récent. Le paquet n'a aucune dépendance.

```bash
npm install -g @shardtown/cli
```

Ou, sans rien installer :

```bash
npx @shardtown/cli aide
```

Fonctionne sur Windows, macOS et Linux, y compris sur une machine distante ou dans un conteneur.

Pour passer à la dernière version, la même commande avec `@latest` :

```bash
npm install -g @shardtown/cli@latest
```

`shardtown version` dit celle que vous avez. La session vous prévient quand une plus récente est sortie.

## La session

```bash
shardtown
```

Sans rien derrière, `shardtown` ouvre sa session : le logo, votre compte, puis une invite dans son cadre. Vous n'avez plus qu'à y taper les commandes, sans « shardtown » devant :

```text
       ▗▄█
      ▗██▙
      ████▙▄       Shardtown CLI v0.3.0
      ███▀▀███▄    pixelune · premium
    ▗▟███  ▗███▙   shardtwn.fr
 ▝███████▛▀▀▀▜██
    ▀▀▀       ▐▌

  Tapez une commande, sans « shardtown » devant. « aide » les liste toutes.

──────────────────────────────────────────────────────────────────────
❯ regler bienvenue forme=
──────────────────────────────────────────────────────────────────────
  carte   encadre
```

Sous l'invite, une ligne dit en permanence quel bot et quel serveur vous réglez (`Lumen › Mon serveur`). Dès que vous tapez, elle montre ce que Tab compléterait, ou ce que le réglage en cours accepte.

- **Elle vous connecte.** Si le terminal ne l'est pas encore, la session commence par la connexion par le navigateur.
- **Elle fait choisir une fois.** Avec plusieurs bots ou plusieurs serveurs, vous en désignez un par son numéro ; il est retenu pour la suite. `utiliser --bot … --serveur …` en change.
- **Tab complète.** Les commandes, les modules, les réglages d'un module, les valeurs d'un réglage à choix, et après `=#` ou `=@` les salons et les rôles du serveur.
- **Elle prévient d'une nouvelle version.** Si une version plus récente est sortie, une ligne le dit sous l'en-tête, avec la commande pour l'avoir.
- **Les guillemets sont les mêmes partout.** `message="Bonjour à tous"` garde l'espace. Du JSON se colle tel quel derrière `:=`, sans rien autour : `embed:={"titre": "Bienvenue", "couleur": "#2b5cff"}`. Hors de la session, PowerShell retire les guillemets du JSON avant de le remettre à la commande ; elle le dit quand cela arrive, et la session ou `--fichier` l'évitent.
- **Ctrl+C** interrompt la commande en cours, ou vide la ligne ; sur une ligne vide, il quitte, comme `quitter` et Ctrl+D. `effacer` vide l'écran.
- **Les couleurs suivent votre terminal.** `NO_COLOR=1` les retire toutes.

La session s'ouvre quand quelqu'un est devant le terminal. Lancée par un script, un tube ou un assistant IA, `shardtown` seule affiche l'aide, comme avant : rien ne reste bloqué à attendre une frappe. Si votre terminal ne l'ouvre pas tout seul (certains terminaux sous Windows), `shardtown session` la demande.

## Se connecter

La connexion passe par le navigateur. Aucun mot de passe ne se tape dans le terminal, et le token de votre bot n'est jamais demandé.

```bash
shardtown connexion
```

1. Le terminal affiche un **code de huit caractères** et ouvre une page de shardtwn.fr.
2. Vous vous connectez à votre compte comme d'habitude (mot de passe, clé d'accès ou Discord, avec votre second facteur).
3. La page montre le nom de la machine et d'où vient la demande. Vous y recopiez le code, puis vous autorisez.
4. Le terminal est connecté.

Sur une machine sans navigateur (un serveur, une session SSH), ouvrez l'adresse affichée sur n'importe quel autre appareil : c'est le code qui fait le lien.

```bash
shardtown moi
```

```bash
shardtown deconnexion
```

`deconnexion` révoque l'accès de ce terminal. Vous pouvez aussi le retirer depuis votre compte, dans « Appareils connectés ».

## Régler un bot

### 1. Choisir le bot et le serveur

```bash
shardtown bots
```

```bash
shardtown serveurs
```

Un seul bot, présent sur un seul serveur : il n'y a rien à préciser. Sinon, ajoutez `--bot` et `--serveur` (un nom ou un identifiant) à vos commandes, ou retenez-les une fois pour toutes :

```bash
shardtown utiliser --bot "Mon bot" --serveur "Mon serveur"
```

Les réglages sont propres à chaque serveur.

### 2. Voir ce qui existe

```bash
shardtown modules
```

```bash
shardtown module bienvenue
```

`module` liste les réglages d'un module : leur nom, leur type, les valeurs permises. Pour le détail d'un seul réglage :

```bash
shardtown module bienvenue forme
```

Et pour lire ce qui est réglé aujourd'hui sur le serveur :

```bash
shardtown reglages bienvenue
```

### 3. Régler

```bash
shardtown regler bienvenue salonId=#accueil forme=encadre message="Bienvenue sur {serveur}, {membre} !"
```

Chaque réglage s'écrit `réglage=valeur`. Plusieurs réglages d'un même module tiennent dans une seule commande.

| Ce qu'on règle | Comment on l'écrit |
| --- | --- |
| Un salon, un rôle | Par son nom ou son identifiant : `salonId=#accueil`, `roleId=@Membre`, `salonId=1234567890123456789` |
| Un choix | Par sa valeur : `forme=encadre`, `actif=oui` |
| Un nombre, une durée | `seuil=5`, `delai=10m` (secondes, ou `m`, `h`, `j`) |
| Une couleur | `couleur=#2b5cff` (entre guillemets dans la plupart des shells : `"couleur=#2b5cff"`) |
| Un texte, un message | Entre guillemets. `\n` fait un retour à la ligne. Les variables comme `{membre}` sont listées par `shardtown module` |
| Une liste, un encadré | En JSON : `questions='[{"question":"Votre âge ?"}]'` |
| Vider un réglage | `salonId=` |
| Revenir à la valeur par défaut | `forme:=null` |

`réglage:=…` envoie du JSON tel quel. Pour un envoi plus long, un fichier :

```bash
shardtown regler tickets --fichier tickets.json
```

où `tickets.json` contient un objet `{ "réglage": valeur }`. `--fichier -` lit l'entrée standard.

**Chaque valeur est relue par Shardtown avant d'être enregistrée.** Un réglage qui n'existe pas, un choix hors de la liste, un nombre hors bornes, un salon introuvable : la commande est refusée en entier, rien n'est écrit, et la réponse dit ce qui est attendu.

```text
$ shardtown regler bienvenue forme=embed
Forme de l'accueil : valeur permise, l'une de carte (Carte en image), encadre (Message et encadré).
```

Pour vérifier sans rien enregistrer :

```bash
shardtown regler bienvenue salonId=#accueil --essai
```

### 4. Activer, vérifier, revenir en arrière

```bash
shardtown activer bienvenue
```

```bash
shardtown couper bienvenue
```

```bash
shardtown controle
```

`controle` dit ce qui ne fonctionne pas : un salon réglé puis supprimé, une permission qui manque au bot.

Chaque changement est une ligne du journal du bot, comme ceux faits dans l'application :

```bash
shardtown journal
```

```bash
shardtown annuler 1234
```

## Toutes les commandes

| Commande | Ce qu'elle fait |
| --- | --- |
| `shardtown`, `shardtown session` | Ouvre la session : une invite où les commandes s'enchaînent. |
| `shardtown connexion` | Connecte ce terminal par le navigateur. `--sans-attendre` rend la main tout de suite ; relancer la commande termine. `--sans-navigateur` n'ouvre rien. |
| `shardtown deconnexion` | Révoque l'accès de ce terminal. |
| `shardtown moi` | Le compte connecté et sa formule. |
| `shardtown bots` | Vos bots et leur état. |
| `shardtown serveurs` | Les serveurs où le bot est présent. |
| `shardtown utiliser --bot … --serveur …` | Retient un bot et un serveur. `--oublier` les oublie. |
| `shardtown salons`, `shardtown roles` | Les salons, les rôles du serveur. |
| `shardtown modules` | Les modules et leur état sur le serveur. |
| `shardtown module <module> [réglage]` | Le catalogue d'un module, ou le détail d'un réglage. |
| `shardtown reglages <module> [réglage…]` | Les réglages en vigueur sur le serveur. |
| `shardtown regler <module> réglage=valeur…` | Change des réglages. `--essai` relit sans enregistrer. `--fichier` lit un fichier JSON. |
| `shardtown activer <module>`, `shardtown couper <module>` | Active ou coupe un module sur le serveur. |
| `shardtown controle` | Ce qui est à réparer sur le bot. |
| `shardtown journal [--module <module>]` | Les derniers changements. |
| `shardtown annuler <numéro>` | Revient sur une ligne du journal. |
| `shardtown guide` | Le mode d'emploi pour un assistant IA. |
| `shardtown mcp` | Démarre le serveur MCP. |
| `shardtown aide` | L'aide. |

Options communes :

| Option | Effet |
| --- | --- |
| `--bot <nom ou identifiant>` | Le bot visé. |
| `--serveur <nom ou identifiant>` | Le serveur visé. |
| `--json` | Répond en JSON, erreurs comprises. |
| `--site <adresse>` | Une autre adresse que `https://shardtwn.fr`. |

Les commandes ont aussi leur nom anglais (`login`, `logout`, `whoami`, `use`, `servers`, `channels`, `get`, `set`, `enable`, `disable`, `check`, `log`, `undo`, `help`), ainsi que les options (`--server`, `--dry-run`, `--file`, `--no-wait`, `--no-browser`).

Code de sortie : `0` réussi, `1` refusé, `2` commande mal écrite.

Variables d'environnement, toutes facultatives :

| Variable | Rôle |
| --- | --- |
| `SHARDTOWN_BOT`, `SHARDTOWN_SERVEUR` | Le bot et le serveur visés, comme `--bot` et `--serveur`. |
| `SHARDTOWN_SITE` | L'adresse du site, comme `--site`. |
| `SHARDTOWN_CONFIG` | Le fichier où ranger la connexion. Par défaut `~/.config/shardtown/config.json` (`%APPDATA%\shardtown\config.json` sous Windows). |
| `SHARDTOWN_JETON` | Un accès donné par l'environnement plutôt que par le fichier. |
| `SHARDTOWN_SANS_NOUVELLES` | Mise à `1`, la session ne demande plus à npm si une version plus récente est sortie. |
| `NO_COLOR` | Mise à `1`, la session s'affiche sans couleur. |

## Avec un assistant IA

Deux façons, au choix. Dans les deux cas, connectez-vous d'abord vous-même avec `shardtown connexion`.

### Laisser l'assistant lancer les commandes

C'est le plus simple avec un assistant qui a accès à votre terminal. Dites-lui :

> Lance `shardtown guide`, puis règle mon bot : je veux un message de bienvenue dans #accueil et le rôle Membre donné à l'arrivée.

`shardtown guide` lui donne le mode d'emploi : dans quel ordre lire, comment écrire une valeur, quoi faire d'un refus. Avec `--json`, chaque réponse est du JSON, refus compris :

```json
{
  "erreur": "Forme de l'accueil : valeur permise, l'une de carte (Carte en image), encadre (Message et encadré).",
  "code": "valeurs_refusees",
  "refus": [
    { "cle": "forme", "raison": "Forme de l'accueil : valeur permise, l'une de carte (Carte en image), encadre (Message et encadré)." }
  ]
}
```

Pour que l'assistant s'en souvienne d'une conversation à l'autre, ajoutez une ligne à son fichier d'instructions (`AGENTS.md` ou son équivalent) :

```markdown
Le bot Discord se règle avec la commande `shardtown`. Lance `shardtown guide` avant de t'en servir.
```

### Le serveur MCP

MCP est le protocole par lequel les assistants reçoivent des outils. `shardtown mcp` en démarre un serveur, sur l'entrée et la sortie standard.

Dans la configuration de votre assistant, la plupart des clients lisent un bloc `mcpServers` :

```json
{
  "mcpServers": {
    "shardtown": {
      "command": "npx",
      "args": ["-y", "@shardtown/cli", "mcp"]
    }
  }
}
```

Si le vôtre demande une commande à lancer, donnez-lui celle-ci :

```bash
npx -y @shardtown/cli mcp
```

Les outils proposés :

| Outil | Ce qu'il fait |
| --- | --- |
| `etat` | Connecté ou non, sous quel compte, avec quelle formule. |
| `connexion` | Rend l'adresse et le code à vous donner pour connecter le terminal. |
| `bots`, `serveurs`, `salons_et_roles` | Ce qu'il y a à viser. |
| `modules`, `module`, `reglages` | Les modules, leur catalogue, leurs réglages en vigueur. |
| `regler` | Change des réglages nommés. `essai: true` relit sans enregistrer. |
| `activer_module` | Active ou coupe un module. |
| `controle`, `journal`, `annuler` | Vérifier, relire, revenir en arrière. |

Ils passent par le même accès que la commande et ont exactement les mêmes limites.

### Garder la main

- `--essai` (ou `essai: true`) relit un changement sans rien enregistrer : de quoi voir ce que l'assistant propose avant de l'appliquer.
- Tout ce qu'il enregistre est au journal du bot, avec son numéro : `shardtown annuler <numéro>`, ou le journal de l'application, y revient.
- Les écritures sont comptées (60 par quart d'heure) : un assistant qui s'emballe est arrêté de lui-même.

## Ce que la commande ne peut pas faire

La ligne de commande règle les modules, et rien d'autre. **C'est le serveur de Shardtown qui le garantit, pas ce paquet** : l'accès qu'un terminal reçoit à la connexion n'ouvre que les adresses listées dans [`src/api.js`](src/api.js). Tout le reste lui est refusé, quoi qu'on envoie.

- Elle ne supprime pas un bot, ne l'éteint pas, ne le redémarre pas, ne le renomme pas.
- Elle ne lit pas et ne change pas le token d'un bot.
- Elle ne touche ni à l'abonnement, ni aux paiements, ni aux factures.
- Elle ne change rien au compte : ni l'adresse e-mail, ni le mot de passe, ni les appareils, ni l'équipe.
- Elle ne lit pas les secrets rangés dans les réglages (le code d'accès de la vérification) : ils s'affichent masqués et se règlent dans l'application.
- Elle ne crée ni salon ni rôle sur Discord : elle désigne ceux qui existent.

## Sécurité

- **Pas de mot de passe dans le terminal.** La connexion se fait sur shardtwn.fr, avec votre second facteur. Le code affiché par le terminal se recopie à la main : un lien reçu d'un inconnu ne suffit pas à connecter sa machine à votre compte.
- **Un accès étroit.** Il ne règle que des modules (voir ci-dessus), et seulement tant que le compte a le premium.
- **Révocable.** Chaque terminal connecté paraît dans « Appareils connectés », dans les réglages du compte, sous le nom de sa machine. `shardtown deconnexion` le révoque aussi.
- **Il expire.** Un terminal qui ne sert plus pendant 90 jours est déconnecté de lui-même. Un compte garde dix terminaux au plus.
- **Rangé chez vous.** L'accès est dans `~/.config/shardtown/config.json`, lisible par votre seul utilisateur, et n'est envoyé qu'à l'adresse du site qui l'a donné.
- **Zéro dépendance.** Ce que vous installez est ce que vous lisez dans ce dépôt : quelques fichiers dans [`src/`](src), et les modules fournis avec Node.js.
- **Une seule demande hors du site.** En s'ouvrant, la session demande à npm (`registry.npmjs.org`) le numéro de la dernière version du paquet, pour vous prévenir d'une mise à jour. Rien de votre compte n'y part, et `SHARDTOWN_SANS_NOUVELLES=1` la coupe. Les commandes lancées une à une, et le serveur MCP, ne la font jamais.

Vous confiez la commande à un assistant IA : il agit avec cet accès-là, ni plus ni moins. Il peut régler vos modules de travers, et le journal permet d'y revenir ; il ne peut pas supprimer le bot ni toucher à votre abonnement.

Une faille ? Écrivez à contact@shardtwn.fr plutôt que d'ouvrir un ticket public.

## Questions fréquentes

**« La ligne de commande vient avec le premium. »**
Le compte connecté est en formule gratuite. `shardtown moi` le confirme. Les formules : <https://shardtwn.fr/premium>.

**« Ce compte a plusieurs bots : précisez lequel avec --bot. »**
Ajoutez `--bot`, ou retenez-le avec `shardtown utiliser --bot …`. Même chose pour `--serveur`.

**Un salon est refusé alors qu'il existe.**
Le bot ne voit que les salons auxquels il a accès. Si deux salons portent le même nom, donnez l'identifiant : `shardtown salons` les liste.

**Un module reste sans effet.**
`shardtown reglages <module>` indique ce qu'il lui manque (« Il manque : Salon d'accueil à choisir »), et `shardtown controle` ce qui est cassé.

**« Trop de demandes d'affilée. »**
Les écritures sont limitées à 60 par quart d'heure. Regroupez les réglages d'un module dans une seule commande.

**La connexion ne s'ouvre pas dans le navigateur.**
Copiez l'adresse affichée dans le navigateur de votre choix, sur n'importe quel appareil.

**Le logo ou le cadre de la session s'affichent mal.**
La session se dessine avec les couleurs et les blocs de votre terminal. Windows Terminal, le terminal de VS Code, iTerm2 et les terminaux Linux récents les rendent bien ; un terminal plus ancien peut les approcher seulement. `NO_COLOR=1 shardtown` retire les couleurs, et les commandes lancées une à une (`shardtown modules`) n'ont aucun habillage.

## Développer

```bash
git clone https://github.com/shardtown/cli.git
```

```bash
npm test
```

Le code tient en quelques fichiers :

| Fichier | Rôle |
| --- | --- |
| `bin/shardtown.js` | Le point d'entrée. |
| `src/principal.js` | Lit la commande, lance l'action, dit le résultat. |
| `src/actions.js` | Les gestes : lire, régler, activer, annuler. Communs à la commande et au serveur MCP. |
| `src/api.js` | Les appels au site, et la liste de toutes les adresses appelées. |
| `src/connexion.js` | La connexion par le navigateur. |
| `src/valeurs.js` | La lecture de `réglage=valeur`. |
| `src/affichage.js` | La mise en phrases, hors `--json`. |
| `src/mcp.js` | Le serveur MCP. |
| `src/session.js` | La session ouverte par `shardtown` tapée seule. |
| `src/ecran.js` | Ce que la session dessine : l'en-tête, le cadre de l'invite, les couleurs. |
| `src/logo.js` | Le logo, en blocs de terminal. |
| `src/guide.js` | L'aide et le guide pour les assistants. |
| `src/rangement.js` | Le fichier où la connexion est rangée. |

Le catalogue des modules n'est pas dans ce paquet : il est lu sur le site à chaque fois, et un module ajouté à Shardtown se règle d'ici sans mise à jour.

## English

`@shardtown/cli` configures the modules of your [Shardtown](https://shardtwn.fr) Discord bots from a terminal, and lets an AI assistant do it for you, either by running the commands or through the bundled MCP server (`shardtown mcp`).

```bash
npm install -g @shardtown/cli
```

```bash
shardtown login
```

```bash
shardtown set bienvenue salonId=#welcome
```

Sign-in happens in the browser: the terminal shows an eight-character code that you type on shardtwn.fr. The access it receives can only read and change module settings. It cannot delete a bot, read its token, or touch billing or the account, and the Shardtown server enforces this whatever the client sends. Requires the premium plan and Node.js 18 or later. Typed alone, `shardtown` opens an interactive session that signs you in, lets you pick the bot, then takes commands one after another with Tab completion. Commands and messages are in French, with English aliases (`login`, `set`, `get`, `enable`, `disable`, `undo`, `--server`, `--dry-run`); `shardtown guide` prints instructions written for AI assistants.

## Licence

[MIT](LICENSE)
