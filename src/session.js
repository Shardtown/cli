'use strict';

/**
 * La session : `shardtown` tapé seul ouvre une invite où chaque ligne est une
 * commande, sans « shardtown » devant.
 *
 * Rien de neuf ne s'y décide : chaque ligne passe par la même porte que la
 * commande tapée dans le terminal, avec les mêmes refus. La session ajoute
 * seulement ce qui épargne des allers-retours à qui tape : la connexion faite
 * d'entrée, le bot et le serveur choisis une fois, et la touche Tab qui
 * complète les commandes, les modules, les réglages, les salons et les rôles.
 */

const readline = require('node:readline');
const { version } = require('../package.json');
const { A_VALEUR, SANS_VALEUR } = require('./arguments');

const INVITE = 'shardtown> ';

/** Ce qu'on tape pour sortir, et pour vider l'écran. */
const POUR_SORTIR = new Set(['quitter', 'quit', 'exit', 'sortir', 'q']);
const POUR_EFFACER = new Set(['effacer', 'clear', 'cls']);

/** Les commandes qui n'ont pas de sens dans une invite, et pourquoi. */
const HORS_SESSION = {
    mcp: 'Le serveur MCP se lance hors de la session : « shardtown mcp », depuis votre assistant.',
    session: 'La session est déjà ouverte.',
};

/** Les commandes dont le mot suivant est un module, et celles dont la suite est faite de réglages. */
const AVEC_MODULE = new Set(['module', 'reglages', 'regler', 'activer', 'couper']);
const AVEC_REGLAGES = new Set(['module', 'reglages', 'regler']);

class LigneMalEcrite extends Error {}

/**
 * Découpe une ligne comme un terminal le ferait : les espaces séparent, les
 * guillemets simples ou doubles gardent ensemble ce qu'ils entourent. Entre
 * guillemets doubles, `\"` et `\\` donnent le caractère ; entre simples, tout
 * est pris tel quel, ce qui laisse écrire du JSON sans rien échapper.
 */
function decouper(ligne) {
    const mots = [];
    let mot = null;
    let dans = null;
    const texte = String(ligne);
    for (let i = 0; i < texte.length; i++) {
        const c = texte[i];
        if (dans) {
            if (c === dans) dans = null;
            else if (dans === '"' && c === '\\' && (texte[i + 1] === '"' || texte[i + 1] === '\\')) mot += texte[++i];
            else mot += c;
        } else if (c === '"' || c === '\'') {
            dans = c;
            mot ??= '';
        } else if (/\s/.test(c)) {
            if (mot !== null) mots.push(mot);
            mot = null;
        } else {
            mot = (mot ?? '') + c;
        }
    }
    if (dans) throw new LigneMalEcrite(`Il manque un guillemet ${dans} pour fermer la ligne.`);
    if (mot !== null) mots.push(mot);
    return mots;
}

/** Sans accent ni majuscule, comme la commande lit son nom. */
const plat = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Un flux qui retient ce qu'on y écrit, pour lire la réponse d'une commande. */
function retenue() {
    let texte = '';
    return { write: t => ((texte += t), true), lu: () => texte };
}

/** Un signal qui s'arrête dès que l'un des deux s'arrête. `AbortSignal.any` manque à Node 18. */
function lUnOuLAutre(a, b) {
    if (!a) return b;
    const commun = new AbortController();
    for (const s of [a, b]) {
        if (s.aborted) commun.abort(s.reason);
        else s.addEventListener('abort', () => commun.abort(s.reason), { once: true });
    }
    return commun.signal;
}

/**
 * Ouvre la session et rend le code de sortie quand on la quitte.
 * `lancer` est la commande elle-même : la session ne fait que lui passer des lignes.
 */
async function ouvrir({ lancer, noms, env, sortie, erreurs, entree, recuperer, ouvrirLaPage, depart = {} }) {
    const enTerminal = !!(entree.isTTY && sortie.isTTY);
    const dire = texte => sortie.write(`${texte}\n`);

    /** Ce qu'on a déjà lu du site pour compléter. Vidé quand le bot ou le serveur change. */
    let connu = {};
    let enQuestion = false;

    /** Arrête tout ce qui est en cours quand on quitte pendant l'ouverture. */
    const arret = new AbortController();

    /** Lance une commande. `coupe` arrête ses appels au site ; `muet` retient ce qu'elle dit. */
    const passer = async (mots, { muet = false, coupe = arret.signal } = {}) => {
        // Une commande coupée n'écrit plus rien : l'invite est déjà revenue.
        const tantQue = flux => ({ write: t => (coupe.aborted ? true : flux.write(t)) });
        const dit = muet ? { sortie: retenue(), erreurs: retenue() } : { sortie: tantQue(sortie), erreurs: tantQue(erreurs) };
        const code = await lancer(mots, {
            env, entree, ouvrirLaPage, enSession: true, ...dit,
            recuperer: (adresse, init = {}) => recuperer(adresse, { ...init, signal: lUnOuLAutre(init.signal, coupe) }),
        });
        return muet ? { code, sortie: dit.sortie.lu(), erreurs: dit.erreurs.lu() } : { code };
    };

    /** La réponse d'une commande, lue en JSON ; `null` si elle a été refusée. */
    const lire = async (...mots) => {
        const r = await passer([...mots, '--json'], { muet: true });
        try {
            const lu = JSON.parse(r.sortie);
            return r.code === 0 ? lu : { refus: lu };
        } catch {
            return { refus: { erreur: r.erreurs.trim() || r.sortie.trim() } };
        }
    };

    /** Pour la touche Tab : une liste lue une fois, jamais bloquante en cas de refus. */
    const liste = async (cle, lecture) => {
        connu[cle] ??= lecture().then(v => v || [], () => []);
        return connu[cle];
    };
    const modulesConnus = () => liste('modules', async () => (await lire('modules')).modules?.map(m => m.id));
    const reglagesConnus = module => liste(`reglages:${module}`, async () => (await lire('module', module)).module?.reglages?.map(r => r.cle));
    // Un nom qui porte un espace demanderait des guillemets : on ne le propose pas.
    const ressourcesConnues = () => liste('ressources', async () => {
        const lu = await lire('salons');
        const roles = await lire('roles');
        const sansEspace = x => !/\s/.test(x.nom);
        return [
            ...(lu.salons || []).filter(s => s.genre !== 'catégorie' && sansEspace(s)).map(s => `#${s.nom}`),
            ...(roles.roles || []).filter(sansEspace).map(r => `@${r.nom}`),
        ];
    });

    /** Ce que Tab propose pour la ligne en cours : `[propositions, morceau complété]`. */
    const completer = async ligne => {
        if (enQuestion) return [[], ligne];
        const dernier = /\S*$/.exec(ligne)[0];
        const avant = ligne.slice(0, ligne.length - dernier.length).trim().split(/\s+/).filter(Boolean);
        if (avant[0] === 'shardtown') avant.shift();
        // Une seule proposition : l'espace suit, sauf après « = », où la valeur s'écrit collée.
        const finie = trouves => (trouves.length === 1 && !trouves[0].endsWith('=') ? [`${trouves[0]} `] : trouves);
        const parmi = (choix, morceau = dernier) => [finie(choix.filter(c => plat(c).startsWith(plat(morceau)))), morceau];

        if (dernier.startsWith('--')) return parmi([...A_VALEUR, ...SANS_VALEUR].map(o => `--${o}`).sort());
        if (!avant.length) return parmi([...new Set(Object.values(noms))].filter(n => !HORS_SESSION[n]).concat('quitter').sort());
        const commande = noms[plat(avant[0])];
        if (avant.length === 1 && AVEC_MODULE.has(commande)) return parmi(await modulesConnus());
        if (avant.length >= 2 && AVEC_REGLAGES.has(commande) && !avant[1].startsWith('--')) {
            const valeur = /^([^=]+:?=)([#@].*)$/.exec(dernier);
            if (valeur && commande === 'regler') {
                const [trouves] = parmi(await ressourcesConnues(), valeur[2]);
                return [trouves.map(t => valeur[1] + t), dernier];
            }
            if (dernier.includes('=')) return [[], dernier];
            const cles = await reglagesConnus(avant[1]);
            return parmi(commande === 'regler' ? cles.map(c => `${c}=`) : cles);
        }
        return [[], dernier];
    };

    const rl = readline.createInterface({
        input: entree, output: sortie, terminal: enTerminal, prompt: INVITE,
        completer: (ligne, rendre) => completer(ligne).then(r => rendre(null, r), () => rendre(null, [[], ligne])),
    });

    // Les lignes arrivent quand elles veulent : on les range, et chacun vient
    // chercher la suivante. Sans cela, celles tapées pendant une commande, ou
    // envoyées d'un coup par un autre programme, seraient perdues.
    const lignes = [];
    let attente = null;
    let fermee = false;
    /**
     * Appelé à Ctrl+C pendant qu'une commande tourne. Pendant l'ouverture,
     * c'est toute la session qui s'arrête : il n'y a pas encore d'invite où revenir.
     */
    let interrompre = () => {
        arret.abort();
        rl.close();
    };
    rl.on('line', l => (attente ? attente(l) : lignes.push(l)));
    rl.on('close', () => {
        fermee = true;
        attente?.(null);
    });
    rl.on('SIGINT', () => {
        if (interrompre) return interrompre();
        // Comme dans un terminal : Ctrl+C vide la ligne en cours, et sort si elle est vide.
        if (rl.line) {
            sortie.write('\n');
            rl.line = '';
            rl.cursor = 0;
            return rl.prompt();
        }
        sortie.write('\n');
        return rl.close();
    });

    /** La ligne suivante, ou `null` quand il n'y en aura plus. */
    const suivante = invite => {
        if (lignes.length) return Promise.resolve(lignes.shift());
        if (fermee) return Promise.resolve(null);
        rl.setPrompt(invite);
        rl.prompt();
        return new Promise(rendre => {
            attente = l => {
                attente = null;
                rendre(l);
            };
        });
    };

    /** Fait choisir dans une liste, par son numéro. Entrée seule : ne rien choisir. */
    const choisir = async (quoi, choix) => {
        dire(`\nPlusieurs ${quoi}s. Lequel régler ?`);
        choix.forEach((c, i) => dire(`  ${i + 1}. ${c.nom ?? ''} (${c.id})`));
        enQuestion = true;
        try {
            for (;;) {
                const lu = await suivante(`Numéro du ${quoi} (Entrée pour passer) : `);
                if (lu === null || !lu.trim()) return null;
                const n = Number(lu.trim());
                if (Number.isInteger(n) && n >= 1 && n <= choix.length) return choix[n - 1];
                dire(`Tapez un numéro de 1 à ${choix.length}.`);
            }
        } finally {
            enQuestion = false;
        }
    };

    /**
     * Le bot et le serveur de la session. Ceux retenus servent tels quels ;
     * un seul se devine ; plusieurs se choisissent une fois, et sont retenus.
     */
    const viser = async () => {
        if (depart.bot || depart.serveur) {
            const dits = [...(depart.bot ? ['--bot', depart.bot] : []), ...(depart.serveur ? ['--serveur', depart.serveur] : [])];
            const r = await passer(['utiliser', ...dits], { muet: true });
            if (r.code !== 0) erreurs.write(r.erreurs);
        }
        let { bot = null, serveur = null } = await lire('utiliser');
        // Désignés par l'environnement : ils passent devant, il n'y a rien à choisir.
        if (env.SHARDTOWN_BOT) bot = { id: env.SHARDTOWN_BOT };
        if (env.SHARDTOWN_SERVEUR) serveur = { id: env.SHARDTOWN_SERVEUR };
        if (!bot) {
            const { bots = [] } = await lire('bots');
            if (!bots.length) return dire('\nCe compte n\'a pas encore de bot : créez-le dans l\'application, puis revenez.');
            bot = bots.length === 1 ? bots[0] : await choisir('bot', bots);
            if (bot && bots.length > 1) await passer(['utiliser', '--bot', String(bot.id)], { muet: true });
        }
        if (bot && !serveur) {
            const { serveurs = [] } = await lire('serveurs', '--bot', String(bot.id));
            if (!serveurs.length) return dire(`\n${bot.nom ?? 'Ce bot'} n'est encore sur aucun serveur : invitez-le, puis tapez « serveurs ».`);
            serveur = serveurs.length === 1 ? serveurs[0] : await choisir('serveur', serveurs);
            if (serveur && serveurs.length > 1) await passer(['utiliser', '--bot', String(bot.id), '--serveur', String(serveur.id)], { muet: true });
        }
        const nomme = x => (x ? `${x.nom ?? ''} (${x.id})`.trim() : 'à choisir avec « utiliser »');
        return dire(`\nBot : ${nomme(bot)}\nServeur : ${nomme(serveur)}`);
    };

    /** Le code de qui quitte par Ctrl+C, comme dans un terminal. */
    const QUITTE = 130;

    try {
        dire(`Shardtown ${version}, la ligne de commande.`);
        let moi = await lire('moi');
        if (arret.signal.aborted) return QUITTE;
        if (moi.refus) return erreurs.write(`${moi.refus.erreur}\n`), 1;
        if (!moi.connecte) {
            dire('Ce terminal n\'est pas encore connecté : on commence par là.\n');
            const r = await passer(['connexion']);
            if (arret.signal.aborted) return QUITTE;
            if (r.code !== 0) return r.code;
            moi = await lire('moi');
            if (arret.signal.aborted) return QUITTE;
            if (moi.refus) return erreurs.write(`${moi.refus.erreur}\n`), 1;
        } else {
            dire(`Connecté en tant que ${moi.compte?.pseudo ?? '?'}.`);
        }
        if (!moi.ouverte) {
            erreurs.write(`La ligne de commande vient avec le premium, et ce compte est en formule ${moi.formule}.\nPour l'ouvrir : ${moi.site}/premium\n`);
            return 1;
        }
        await viser();
        if (arret.signal.aborted) return QUITTE;
        interrompre = null;
        dire('\nTapez une commande, sans « shardtown » devant : modules, reglages bienvenue, regler bienvenue salonId=#accueil');
        dire('« aide » les liste toutes, Tab complète, « quitter » sort.\n');

        for (;;) {
            const ligne = await suivante(INVITE);
            if (ligne === null) break;
            let mots;
            try {
                mots = decouper(ligne);
            } catch (e) {
                erreurs.write(`${e.message}\n`);
                continue;
            }
            if (mots[0] === 'shardtown') mots.shift();
            if (!mots.length) continue;
            const mot = plat(mots[0]);
            if (POUR_SORTIR.has(mot)) break;
            if (POUR_EFFACER.has(mot)) {
                if (enTerminal) sortie.write('\x1b[2J\x1b[H');
                continue;
            }
            const commande = noms[mot];
            if (HORS_SESSION[commande]) {
                erreurs.write(`${HORS_SESSION[commande]}\n`);
                continue;
            }
            const i = mots.findIndex(m => m === '--fichier' || m === '--file');
            if (i !== -1 && mots[i + 1] === '-') {
                erreurs.write('Dans la session, « --fichier - » n\'a rien à lire : donnez le chemin d\'un fichier.\n');
                continue;
            }

            // Ctrl+C rend la main tout de suite : la commande est coupée, et ce
            // qu'elle dirait encore n'est plus écrit.
            const coupe = new AbortController();
            const interrompue = new Promise(rendre => {
                interrompre = () => {
                    coupe.abort();
                    rendre({ interrompue: true });
                };
            });
            const issue = await Promise.race([passer(mots, { coupe: coupe.signal }).catch(e => ({ echec: e })), interrompue]);
            interrompre = null;
            if (issue.interrompue) dire('\nInterrompu.');
            else if (issue.echec) erreurs.write(`${issue.echec?.message || issue.echec}\n`);
            // Un autre bot, un autre serveur, un autre compte : ce qu'on savait pour compléter ne vaut plus.
            if (['utiliser', 'connexion', 'deconnexion'].includes(commande)) connu = {};
            if (commande === 'aide') dire('\nDans la session, « shardtown » devant est facultatif. « quitter » sort, « effacer » vide l\'écran.');
        }
        return 0;
    } finally {
        if (!fermee) rl.close();
    }
}

module.exports = { ouvrir, decouper, INVITE };
