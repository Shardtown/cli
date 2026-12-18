'use strict';

/**
 * La commande `shardtown` : lire ce qu'on demande, lancer l'action, dire le
 * résultat. Rend le code de sortie : 0 réussi, 1 refusé, 2 mal écrit.
 */

const fs = require('node:fs');
const { version } = require('../package.json');
const { lire: lireArguments, ErreurDUsage } = require('./arguments');
const { ouvrir: ouvrirRangement, siteLu } = require('./rangement');
const { creerClient, ErreurApi } = require('./api');
const actions = require('./actions');
const valeurs = require('./valeurs');
const { connecter, deconnecter } = require('./connexion');
const { AFFICHAGES } = require('./affichage');
const { creerServeur, echecDit } = require('./mcp');
const { AIDE, GUIDE } = require('./guide');
const session = require('./session');

/** Chaque commande sous son nom, et sous ceux qu'on tape par habitude. */
const NOMS = {
    connexion: 'connexion', login: 'connexion', connecter: 'connexion',
    deconnexion: 'deconnexion', logout: 'deconnexion',
    moi: 'moi', whoami: 'moi', etat: 'moi',
    utiliser: 'utiliser', use: 'utiliser',
    bots: 'bots',
    serveurs: 'serveurs', servers: 'serveurs', guilds: 'serveurs',
    salons: 'salons', channels: 'salons',
    roles: 'roles',
    modules: 'modules',
    module: 'module',
    reglages: 'reglages', config: 'reglages', get: 'reglages',
    regler: 'regler', set: 'regler',
    activer: 'activer', enable: 'activer',
    couper: 'couper', disable: 'couper', desactiver: 'couper',
    controle: 'controle', check: 'controle',
    journal: 'journal', log: 'journal',
    annuler: 'annuler', undo: 'annuler',
    mcp: 'mcp',
    session: 'session', shell: 'session',
    guide: 'guide',
    aide: 'aide', help: 'aide',
    version: 'version',
};

/** Sans accent ni majuscule : « Réglages » tapé ainsi reste la commande `reglages`. */
const nomDeCommande = brut => NOMS[String(brut).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()] || null;

/** Tout ce qui arrive sur l'entrée standard, pour `--fichier -`. */
async function toutLire(flux) {
    const morceaux = [];
    for await (const m of flux) morceaux.push(typeof m === 'string' ? Buffer.from(m) : m);
    return Buffer.concat(morceaux).toString('utf8');
}

async function lancer(argv, {
    env = process.env, sortie = process.stdout, erreurs = process.stderr, entree = process.stdin,
    recuperer = globalThis.fetch, ouvrirLaPage, enSession = false,
} = {}) {
    const dire = texte => sortie.write(`${texte}\n`);
    let enJson = argv.includes('--json');

    /** Un échec, en phrase sur la sortie d'erreur ou en JSON sur la sortie standard. */
    const echouer = (e, code = 1) => {
        const dit = e instanceof ErreurDUsage ? { erreur: e.message, code: 'usage' } : echecDit(e);
        if (enJson) {
            dire(JSON.stringify(dit, null, 2));
        } else {
            erreurs.write(`${dit.erreur}\n`);
            if (dit.choix?.length) erreurs.write(`${dit.choix.map(c => `  ${c.id}  ${c.nom ?? ''}`).join('\n')}\n`);
        }
        return e instanceof ErreurDUsage || dit.code === 'usage' ? 2 : code;
    };

    let lu;
    try {
        lu = lireArguments(argv);
    } catch (e) {
        return echouer(e);
    }
    const { donnes, options } = lu;
    enJson = !!options.json;
    if (options.version) return dire(version), 0;
    if (options.aide) return dire(AIDE), 0;

    /**
     * La session : une invite où chaque ligne est une commande. Les options
     * données en l'ouvrant valent pour toute sa durée.
     */
    const ouvrirLaSession = () => session.ouvrir({
        lancer, noms: NOMS, sortie, erreurs, entree, recuperer, ouvrirLaPage,
        env: options.site ? { ...env, SHARDTOWN_SITE: options.site } : env,
        depart: { bot: options.bot, serveur: options.serveur },
    });
    if (!lu.commande) {
        // « shardtown » tapé seul par quelqu'un ouvre la session. Lancé par un
        // programme, un assistant ou un tube, il n'y a personne pour taper la
        // suite : on dit l'aide, comme toujours.
        if (!enSession && !enJson && entree?.isTTY && sortie.isTTY) return ouvrirLaSession();
        return dire(AIDE), 0;
    }
    const commande = nomDeCommande(lu.commande);
    if (!commande) {
        return echouer(new ErreurDUsage(`Commande inconnue : ${lu.commande}. « shardtown aide » liste les commandes.`));
    }
    if (commande === 'aide') return dire(AIDE), 0;
    if (commande === 'guide') return dire(GUIDE), 0;
    if (commande === 'version') return dire(version), 0;
    if (commande === 'session') return enSession ? (dire('La session est déjà ouverte.'), 0) : ouvrirLaSession();

    try {
        const site = siteLu(options.site || env.SHARDTOWN_SITE);
        const rangement = ouvrirRangement({ env });

        /**
         * Ce que les actions attendent : de quoi appeler le site, et le bot et
         * le serveur visés. Ce qu'on donne à la commande passe devant ce qu'on
         * a retenu avec « utiliser » ; et le serveur retenu n'est celui de
         * personne si l'on désigne un autre bot que celui retenu avec lui.
         */
        const contexte = (dit = {}) => {
            const su = rangement.duSite(site);
            // Une variable d'environnement vide vaut une variable absente.
            const bot = dit.bot ?? options.bot ?? (env.SHARDTOWN_BOT || su.bot?.id);
            const memeBot = su.bot && (String(bot) === String(su.bot.id) || actions.plat(bot) === actions.plat(su.bot.nom));
            const serveur = dit.serveur ?? options.serveur ?? (env.SHARDTOWN_SERVEUR || (memeBot ? su.serveur?.id : undefined));
            return {
                api: creerClient({ site, jeton: env.SHARDTOWN_JETON || su.jeton || null, recuperer }),
                choix: { bot, serveur },
                connus: { bot: su.bot || null, serveur: su.serveur || null },
                connecter: () => connecter({ site, rangement, recuperer, attendre: false, ouvrir: ouvrirLaPage }),
            };
        };

        /** Rend les données en JSON, ou les met en phrases. */
        const rendre = (nom, d, plus) => dire(enJson ? JSON.stringify(d, null, 2) : AFFICHAGES[nom](d, plus));

        /** Les salons et les rôles par identifiant, pour dire un nom plutôt qu'un numéro. Jamais bloquant. */
        const nomsDuServeur = async (cx, valeursDites) => {
            if (enJson || !valeursDites.some(v => typeof v === 'string' && /^\d{17,20}$/.test(v))) return null;
            try {
                const r = await actions.ressources(cx);
                return new Map([...r.salons.map(s => [s.id, `#${s.nom}`]), ...r.roles.map(x => [x.id, `@${x.nom}`])]);
            } catch {
                return null;
            }
        };

        if (commande === 'mcp') {
            // Rien d'autre que le protocole ne doit sortir sur la sortie standard.
            await creerServeur({ contexte }).servir({ entree, sortie });
            return 0;
        }

        if (commande === 'connexion') {
            const issue = await connecter({
                site, rangement, recuperer, ouvrir: ouvrirLaPage,
                attendre: !options['sans-attendre'],
                navigateur: !options['sans-navigateur'],
                annoncer: (demande, { ouverte }) => {
                    if (enJson) return;
                    dire([
                        ouverte ? 'Votre navigateur s\'ouvre sur cette page :' : 'Ouvrez cette page dans votre navigateur :',
                        `  ${demande.adresse}`,
                        '',
                        'Connectez-vous-y, puis recopiez ce code :',
                        `  ${demande.code}`,
                        '',
                        options['sans-attendre'] ? '' : 'En attente de votre accord…',
                    ].join('\n').trimEnd());
                },
            });
            if (enJson) {
                dire(JSON.stringify(issue.enAttente ? {
                    ...issue,
                    suite: 'Ouvrir l\'adresse, s\'y connecter, y recopier le code, puis relancer « shardtown connexion ».',
                } : issue, null, 2));
            } else if (issue.deja) {
                dire(`Ce terminal est déjà connecté en tant que ${issue.compte?.pseudo ?? '?'}. « shardtown deconnexion » pour changer de compte.`);
            } else if (issue.connecte) {
                dire(`Connecté en tant que ${issue.compte?.pseudo ?? '?'}. « shardtown bots » pour commencer.`);
            } else {
                dire(options['sans-attendre']
                    ? 'Une fois le code recopié, relancez « shardtown connexion » pour terminer.'
                    : 'Le code n\'a pas été recopié à temps. Relancez « shardtown connexion ».');
            }
            return issue.connecte || options['sans-attendre'] ? 0 : 1;
        }

        if (commande === 'deconnexion') {
            const issue = await deconnecter({ site, rangement, recuperer });
            if (enJson) {
                dire(JSON.stringify(issue, null, 2));
            } else {
                dire(issue.deja ? 'Ce terminal n\'était pas connecté.'
                    : issue.revoque ? 'Déconnecté : l\'accès de ce terminal est révoqué.'
                        : `Oublié ici, mais le site n'a pas répondu : retirez ce terminal dans « Appareils connectés », sur ${site}/account.`);
            }
            return 0;
        }

        const cx = contexte();
        // Tout le reste demande d'être connecté : le dire ici, sans un aller-retour.
        if (!cx.api.connecte && commande !== 'moi') {
            throw new actions.Refus('Ce terminal n\'est pas connecté. Lancez « shardtown connexion ».', { code: 'non_connecte' });
        }

        switch (commande) {
            case 'moi':
                rendre('moi', await actions.moi(cx));
                return 0;

            case 'utiliser': {
                if (options.oublier) {
                    rangement.noter(site, { bot: null, serveur: null });
                } else if (options.bot || options.serveur) {
                    const bot = await actions.leBot(cx, { complet: true });
                    const serveur = options.serveur
                        ? await actions.leServeur({ ...cx, choix: { ...cx.choix, serveur: options.serveur } }, bot, { complet: true })
                        : null;
                    // Un autre bot sans serveur désigné : le serveur retenu avec
                    // le précédent n'est plus le bon.
                    const avant = rangement.duSite(site);
                    rangement.noter(site, {
                        bot: { id: bot.id, nom: bot.nom },
                        serveur: serveur ? { id: serveur.id, nom: serveur.nom }
                            : String(avant.bot?.id) === String(bot.id) ? avant.serveur : null,
                    });
                }
                const su = rangement.duSite(site);
                const retenu = { bot: su.bot || null, serveur: su.serveur || null };
                if (enJson) dire(JSON.stringify(retenu, null, 2));
                else if (!retenu.bot && !retenu.serveur) dire('Rien de retenu : le bot et le serveur se désignent avec --bot et --serveur, ou se devinent quand il n\'y en a qu\'un.');
                else dire(`Bot retenu : ${retenu.bot ? `${retenu.bot.nom} (${retenu.bot.id})` : 'aucun'}.\nServeur retenu : ${retenu.serveur ? `${retenu.serveur.nom ?? ''} (${retenu.serveur.id})` : 'aucun'}.`);
                return 0;
            }

            case 'bots':
                rendre('bots', await actions.bots(cx));
                return 0;
            case 'serveurs':
                rendre('serveurs', await actions.serveurs(cx));
                return 0;
            case 'salons':
            case 'roles': {
                const r = await actions.ressources(cx, { frais: !!options.frais });
                const { salons, roles, ...cible } = r;
                rendre(commande, commande === 'salons' ? { ...cible, salons } : { ...cible, roles });
                return 0;
            }
            case 'modules':
                rendre('modules', await actions.modules(cx));
                return 0;
            case 'module': {
                const d = await actions.module(cx, { module: donnes[0] || options.module });
                const cle = donnes[1] || null;
                if (enJson && cle) {
                    const r = d.module.reglages.find(x => x.cle === cle);
                    if (!r) throw new actions.Refus(`Le module ${d.module.id} n'a pas de réglage « ${cle} ».`, { code: 'cle_inconnue' });
                    dire(JSON.stringify({ module: d.module.id, reglage: r }, null, 2));
                } else {
                    rendre('module', d, { cle });
                }
                return 0;
            }
            case 'reglages': {
                const d = await actions.reglages(cx, { module: donnes[0] || options.module, cles: donnes.slice(1) });
                rendre('reglages', d, { noms: await nomsDuServeur(cx, d.reglages.map(r => r.valeur)) });
                return 0;
            }
            case 'regler': {
                const module = donnes[0] && !donnes[0].includes('=') ? donnes[0] : options.module;
                const mots = donnes[0] && !donnes[0].includes('=') ? donnes.slice(1) : donnes;
                if (!module) throw new actions.Refus('Donnez le module : « shardtown regler bienvenue salonId=#accueil ».', { code: 'usage' });
                const duFichier = options.fichier === undefined ? null
                    : options.fichier === '-' ? await toutLire(entree) : fs.readFileSync(options.fichier, 'utf8');
                // Le catalogue dit quel réglage est une liste ou un encadré : sa
                // valeur se lit alors en JSON. Inutile quand tout vient du fichier.
                const fiche = mots.length ? (await actions.module(cx, { module })).module : null;
                const d = await actions.regler(cx, {
                    module, valeurs: valeurs.lire(mots, { fiche, duFichier }), essai: !!options.essai,
                });
                rendre('regler', d, { noms: await nomsDuServeur(cx, Object.values(d.valeurs)) });
                return 0;
            }
            case 'activer':
            case 'couper':
                // Sans ce refus, un « --essai » ajouté par prudence couperait le module pour de bon.
                if (options.essai) throw new actions.Refus('« --essai » ne vaut que pour « regler » : activer et couper agissent tout de suite.', { code: 'usage' });
                rendre('basculer', await actions.basculer(cx, { module: donnes[0] || options.module, actif: commande === 'activer' }));
                return 0;
            case 'controle':
                rendre('controle', await actions.controle(cx));
                return 0;
            case 'journal':
                rendre('journal', await actions.journal(cx, { module: options.module || donnes[0] || null }));
                return 0;
            case 'annuler':
                if (options.essai) throw new actions.Refus('« --essai » ne vaut que pour « regler » : annuler agit tout de suite.', { code: 'usage' });
                rendre('annuler', await actions.annuler(cx, { id: donnes[0] }));
                return 0;
            default:
                return echouer(new ErreurDUsage(`Commande inconnue : ${lu.commande}.`));
        }
    } catch (e) {
        if (e instanceof actions.Refus || e instanceof ErreurApi || e instanceof ErreurDUsage) return echouer(e);
        // Un fichier introuvable, une adresse de site illisible : une phrase, pas une pile d'appels.
        return echouer(new actions.Refus(e?.code === 'ENOENT' ? `Fichier introuvable : ${e.path}` : String(e?.message || e), { code: 'echec' }));
    }
}

module.exports = { lancer, NOMS };
