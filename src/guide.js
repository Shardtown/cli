'use strict';

/**
 * Les deux textes que la commande sait dire : son aide, pour qui la tape, et
 * son guide, pour l'assistant à qui on la confie.
 */

const AIDE = `shardtown : régler les modules de vos bots Discord depuis un terminal.

La session
  shardtown                      Tapé seul : vous connecte, vous fait choisir le bot,
                                 puis attend vos commandes, sans « shardtown » devant.
  shardtown session              La même, si votre terminal ne l'ouvre pas tout seul.

Se connecter
  shardtown connexion            Ouvre le navigateur ; recopiez-y le code affiché.
  shardtown deconnexion          Révoque l'accès de ce terminal.
  shardtown moi                  Qui est connecté, et avec quelle formule.

Choisir
  shardtown bots                 Vos bots.
  shardtown serveurs             Les serveurs où le bot est présent.
  shardtown utiliser --bot <bot> --serveur <serveur>
                                 Retient le bot et le serveur pour les commandes suivantes.
  shardtown salons | roles       Les salons, les rôles du serveur.

Lire
  shardtown modules              Les modules, et où en est chacun sur le serveur.
  shardtown module <module> [réglage]
                                 Les réglages d'un module : type, valeurs permises.
  shardtown reglages <module> [réglage…]
                                 Les réglages en vigueur sur le serveur.
  shardtown controle             Ce qui ne fonctionne pas sur le bot.
  shardtown journal [--module <module>]
                                 Qui a changé quoi.

Régler
  shardtown regler <module> réglage=valeur… [--essai]
                                 Change un ou plusieurs réglages.
                                   salonId=#accueil     un salon ou un rôle, par son nom
                                   liste:='[{…}]'       du JSON, tel quel
                                   réglage=             vide le réglage
                                   réglage:=null        revient à la valeur par défaut
                                   --fichier f.json     un objet { "réglage": valeur }
                                   --essai              relit sans rien enregistrer
  shardtown activer <module>     Active un module sur le serveur.
  shardtown couper <module>      Le coupe.
  shardtown annuler <numéro>     Revient sur une ligne du journal.

Avec un assistant IA
  shardtown guide                Le mode d'emploi à lui donner.
  shardtown mcp                  Démarre le serveur MCP (stdio).

Options
  --bot <identifiant ou nom>     Le bot visé, s'il y en a plusieurs.
  --serveur <identifiant ou nom> Le serveur visé, s'il y en a plusieurs.
  --json                         Répond en JSON, erreurs comprises.
  --site <adresse>               Une autre adresse que https://shardtwn.fr.

La ligne de commande règle les modules, rien d'autre : elle ne supprime pas un
bot, ne touche ni à son token, ni à l'abonnement, ni au compte.
Documentation : https://shardtwn.fr/cli`;

const GUIDE = `SHARDTOWN EN LIGNE DE COMMANDE : MODE D'EMPLOI POUR UN ASSISTANT

Tu règles les modules d'un bot Discord Shardtown pour la personne qui te parle.
Chaque commande accepte --json : utilise-le toujours, réponses et refus sont
alors du JSON sur la sortie standard. Code de sortie : 0 réussi, 1 refusé,
2 commande mal écrite. Lance toujours une commande entière : « shardtown »
seule ouvre une session faite pour une personne qui tape.

1. VÉRIFIER LA CONNEXION
   shardtown moi --json
   Si "connecte" est faux : lance « shardtown connexion --sans-attendre --json ».
   La réponse donne une adresse et un code. Demande à la personne d'ouvrir
   l'adresse, de s'y connecter et d'y recopier le code, puis relance la même
   commande pour terminer. Ne demande jamais son mot de passe ni le token du bot.
   Si "ouverte" est faux, le compte n'a pas le premium : la ligne de commande
   ne lui répondra pas. Dis-le, et arrête-toi là.

2. CHOISIR LE BOT ET LE SERVEUR
   shardtown bots --json
   shardtown serveurs --json
   Un seul bot, un seul serveur : rien à préciser. Sinon demande à la personne
   lesquels, puis « shardtown utiliser --bot <id> --serveur <id> », ou ajoute
   --bot et --serveur à chaque commande. Les réglages sont propres à chaque
   serveur.

3. LIRE AVANT D'ÉCRIRE
   shardtown modules --json            les modules et leur état sur le serveur
   shardtown module <module> --json    chaque réglage : clé, type, valeurs permises
   shardtown reglages <module> --json  les valeurs en vigueur, et "manque" : ce
                                       qu'il faut encore régler pour que le module agisse
   shardtown salons --json             les salons du serveur
   shardtown roles --json              ses rôles
   N'invente jamais une clé ni une valeur : elles viennent du catalogue.

4. RÉGLER
   shardtown regler <module> clé=valeur clé=valeur… --json
   - Mets tous les réglages d'un même module dans une seule commande : les
     écritures sont comptées (60 par quart d'heure).
   - Un salon ou un rôle se donne par son nom (#accueil, @Membre) ou son
     identifiant. Un nom porté par plusieurs salons est refusé : donne l'identifiant.
   - Un choix se donne par sa valeur ("oui", "non", "carte"…).
   - Une liste ou un encadré s'écrit en JSON : questions:='[{"…":"…"}]'.
     La forme attendue (colonnes, clés) est dans le catalogue du module.
   - clé= vide le réglage ; clé:=null le rend à sa valeur par défaut.
   - Dans un message, les variables permises sont dans le catalogue
     ("variables") et s'écrivent entre accolades : {membre}, {serveur}.
   - --essai relit sans rien enregistrer. Sers-t'en quand tu hésites, ou
     pour montrer à la personne ce qui va changer.
   Un refus ("code": "valeurs_refusees") n'a rien enregistré : "refus" dit,
   réglage par réglage, ce qui est attendu. Corrige et renvoie.

5. ACTIVER, VÉRIFIER, REVENIR EN ARRIÈRE
   shardtown activer <module> --json   (ou couper)
   shardtown reglages <module> --json  "manque" doit être vide
   shardtown controle --json           ce qui est cassé : salon supprimé, permission manquante
   shardtown journal --json            les changements, avec leur numéro
   shardtown annuler <numéro> --json   revient sur l'un d'eux
   Une réponse de « regler » porte "journal" : le numéro à annuler.

CE QUE TU NE PEUX PAS FAIRE, ET QU'IL NE FAUT PAS TENTER
   Supprimer, éteindre ou renommer un bot ; lire ou changer son token ; toucher
   à l'abonnement, aux paiements, au compte ou à l'équipe. Le site refuse ces
   demandes à la ligne de commande, quelle que soit la façon de les envoyer.
   Pour cela, renvoie la personne vers l'application : https://shardtwn.fr/account
   Un module "hors formule" ne s'active pas : il demande le premium.
   Un secret (le code d'accès de la vérification) s'affiche masqué et ne se
   règle que dans l'application.

EN CAS DE DOUTE
   Demande à la personne plutôt que de deviner un salon, un rôle ou un texte.
   Avant un changement large, résume ce que tu vas faire et attends son accord.`;

module.exports = { AIDE, GUIDE };
