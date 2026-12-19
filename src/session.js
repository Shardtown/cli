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
 *
 * Devant un terminal, elle s'habille (`ecran.js`) : un en-tête, l'invite dans
 * son cadre, et au pied le bot et le serveur visés, ou ce que Tab proposerait
 * pour ce qu'on est en train de taper. Lue par un autre programme, elle reste
 * du texte nu, ligne à ligne.
 */

const readline = require('node:readline');
const { version } = require('../package.json');
const { A_VALEUR, SANS_VALEUR } = require('./arguments');
const ecran = require('./ecran');
const { contrainte } = require('./affichage');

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
 *
 * Du JSON posé nu derrière `:=` est pris tel quel lui aussi, jusqu'à ce que
 * son accolade ou son crochet se referme. Dans un terminal il faut l'entourer
 * d'apostrophes ; ici personne ne les mange, et qui colle un encadré sans y
 * penser voyait ses guillemets disparaître et lisait « JSON illisible ».
 */
function decouper(ligne) {
    const mots = [];
    let mot = null;
    let dans = null;
    const texte = String(ligne);
    for (let i = 0; i < texte.length; i++) {
        const c = texte[i];
        if (!dans && (c === '{' || c === '[') && mot?.endsWith(':=')) {
            const fin = finDuJson(texte, i);
            if (fin < 0) throw new LigneMalEcrite(`Le JSON de « ${mot.slice(0, -2)} » ne se referme pas : il manque ${c === '{' ? 'une accolade }' : 'un crochet ]'}.`);
            mot += texte.slice(i, fin + 1);
            i = fin;
            continue;
        }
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

/** Où se referme le JSON ouvert à `debut` : l'indice de sa dernière accolade, ou -1. */
function finDuJson(texte, debut) {
    let ouverts = 0;
    let chaine = false;
    for (let i = debut; i < texte.length; i++) {
        const c = texte[i];
        if (chaine) {
            if (c === '\\') i++;
            else if (c === '"') chaine = false;
        } else if (c === '"') chaine = true;
        else if (c === '{' || c === '[') ouverts++;
        else if ((c === '}' || c === ']') && --ouverts === 0) return i;
    }
    return -1;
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

/** `a` est-elle une version plus récente que `b` ? Trois nombres, comparés un à un. */
function depasse(a, b) {
    const [x, y] = [a, b].map(v => String(v).split('.').map(n => parseInt(n, 10) || 0));
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
}

/**
 * La dernière version publiée sur npm, si elle dépasse celle-ci ; `null`
 * sinon, et aussi quand npm ne répond pas vite : ce n'est qu'une politesse,
 * elle ne retarde ni ne casse jamais l'ouverture.
 */
async function plusRecente({ recuperer, signal, delai = 1500 }) {
    try {
        const reponse = await recuperer('https://registry.npmjs.org/@shardtown%2fcli/latest', {
            headers: { Accept: 'application/json' },
            signal: lUnOuLAutre(signal, AbortSignal.timeout(delai)),
        });
        if (!reponse.ok) return null;
        const derniere = (await reponse.json()).version;
        return typeof derniere === 'string' && /^\d+\.\d+\.\d+$/.test(derniere) && depasse(derniere, version) ? derniere : null;
    } catch {
        return null;
    }
}

/**
 * Ouvre la session et rend le code de sortie quand on la quitte.
 * `lancer` est la commande elle-même : la session ne fait que lui passer des lignes.
 */
async function ouvrir({ lancer, noms, env, sortie, erreurs, entree, recuperer, ouvrirLaPage, depart = {} }) {
    const enTerminal = !!(entree.isTTY && sortie.isTTY);
    const dire = texte => sortie.write(`${texte}\n`);

    /** L'habillage : seulement devant un terminal. */
    const t = ecran.teintesDe(env, enTerminal);
    const SIGNE = ecran.signe(env);
    const invite = enTerminal ? `${t.bleu(SIGNE)} ` : INVITE;
    const largeur = () => sortie.columns || 80;
    /** Vrai tant que l'invite attend dans son cadre : c'est alors seulement qu'on dessine autour. */
    let cadre = false;
    /** Sur combien de rangées la saisie débordait au dernier dessin, pour remonter d'autant. */
    let rangees = 0;
    /** Ce que Tab proposerait pour ce qui est tapé, montré au pied. */
    let indices = [];
    /** Le bot et le serveur que la session règle. */
    let cible = { bot: null, serveur: null };

    /** Ce qu'on a déjà lu du site pour compléter. Vidé quand le bot ou le serveur change. */
    let connu = {};
    let enQuestion = false;

    /** Arrête tout ce qui est en cours quand on quitte pendant l'ouverture. */
    const arret = new AbortController();

    /** Devant un terminal, un refus se lit en rouge. */
    const enRouge = texte => (enTerminal ? texte.replace(/[^\n]+/g, l => t.rouge(l)) : texte);

    /** Lance une commande. `coupe` arrête ses appels au site ; `muet` retient ce qu'elle dit. */
    const passer = async (mots, { muet = false, coupe = arret.signal } = {}) => {
        // Une commande coupée n'écrit plus rien : l'invite est déjà revenue.
        const tantQue = (flux, teinte = x => x) => ({ write: texte => (coupe.aborted ? true : flux.write(teinte(texte))) });
        const dit = muet ? { sortie: retenue(), erreurs: retenue() } : { sortie: tantQue(sortie), erreurs: tantQue(erreurs, enRouge) };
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
    const ficheConnue = module => liste(`fiche:${module}`, async () => (await lire('module', module)).module?.reglages);
    const reglagesConnus = async module => (await ficheConnue(module)).map(r => r.cle);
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

    /**
     * Ce que Tab propose pour la ligne en cours : `[propositions, morceau complété]`,
     * et en troisième, quand on écrit la valeur d'un réglage, ce que ce réglage accepte.
     */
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
            const valeur = /^([^=:]+)(:?=)(.*)$/.exec(dernier);
            if (valeur && commande === 'regler') {
                const [, cle, egal, tape] = valeur;
                const avec = trouves => trouves.map(x => cle + egal + x);
                if (/^[#@]/.test(tape)) return [avec(parmi(await ressourcesConnues(), tape)[0]), dernier];
                const r = (await ficheConnue(avant[1])).find(x => x.cle === cle);
                if (!r) return [[], dernier];
                const accepte = `${r.cle} : ${contrainte(r)}`;
                // Un choix : ses valeurs se complètent comme le reste.
                if (r.type === 'choix') return [avec(parmi((r.options || []).map(o => String(o.valeur)), tape)[0]), dernier, accepte];
                return [[], dernier, accepte];
            }
            if (dernier.includes('=')) return [[], dernier];
            const cles = await reglagesConnus(avant[1]);
            return parmi(commande === 'regler' ? cles.map(c => `${c}=`) : cles);
        }
        return [[], dernier];
    };

    /** Ce que plusieurs propositions ont en commun, depuis leur début. */
    const debutCommun = (mots) => {
        let n = 0;
        while (mots[0][n] !== undefined && mots.every(m => plat(m[n] ?? '') === plat(mots[0][n]))) n++;
        return mots[0].slice(0, n);
    };

    const rl = readline.createInterface({
        input: entree, output: sortie, terminal: enTerminal, prompt: invite,
        // Plusieurs propositions : Tab avance jusqu'à ce qu'elles ont en commun,
        // et la liste reste au pied de l'invite au lieu de s'imprimer par-dessus.
        completer: (ligne, rendre) => completer(ligne).then(([trouves, morceau]) => {
            const commun = trouves.length > 1 ? debutCommun(trouves) : '';
            rendre(null, [trouves.length > 1 ? (commun.length > morceau.length ? [commun] : []) : trouves, morceau]);
            dessiner();
            apercevoir();
        }, () => rendre(null, [[], ligne])),
    });

    /**
     * Dessine ce qui entoure la saisie : l'exemple grisé tant qu'elle est vide,
     * le filet du bas, la ligne du pied. Tout en déplacements relatifs, et en
     * réservant deux rangées par deux retours à la ligne : au bas de l'écran,
     * c'est ce qui fait défiler au lieu d'écrire par-dessus la saisie.
     * Le terminal efface ce qui suit l'invite à chaque retouche de la ligne :
     * on redessine donc après chaque touche.
     */
    function dessiner() {
        if (!cadre || fermee) return;
        const ici = rl.getCursorPos();
        const curseur = rl.cursor;
        rl.cursor = rl.line.length;
        const fin = rl.getCursorPos();
        rl.cursor = curseur;
        rangees = fin.rows;
        const descente = fin.rows - ici.rows;
        const l = largeur();
        sortie.write([
            descente ? `\x1b[${descente}B` : '',
            `\x1b[${fin.cols + 1}G\x1b[K`,
            rl.line ? '' : t.gris(ecran.couper(ecran.EXEMPLE, l - fin.cols - 2)),
            `\r\n\x1b[2K${ecran.filet(l, t)}`,
            `\r\n\x1b[2K${ecran.pied({ cible, indices, largeur: l, t })}`,
            `\x1b[${2 + descente}A`,
            `\x1b[${ici.cols + 1}G`,
        ].join(''));
    }

    /** Cherche ce que Tab proposerait pour ce qui est tapé, et le montre au pied quand c'est prêt. */
    let tour = 0;
    function apercevoir() {
        if (!cadre) return;
        const mon = ++tour;
        const montrer = (vus) => {
            if (mon !== tour || !cadre || vus.join('\n') === indices.join('\n')) return;
            indices = vus;
            dessiner();
        };
        const tape = rl.line.slice(0, rl.cursor);
        if (!tape.trim()) return montrer([]);
        completer(tape).then(([trouves, morceau, accepte]) => {
            // D'une valeur, on ne montre que la valeur : « #accueil », pas « salonId=#accueil ».
            const debut = /^[^=:]+:?=/.exec(morceau)?.[0] || '';
            const vus = trouves.map(x => x.trim().slice(debut.length)).filter(x => plat(debut + x) !== plat(morceau));
            // Rien à compléter : on dit au moins ce que le réglage accepte.
            montrer(vus.length || !accepte ? vus : [accepte]);
        }, () => {});
    }

    /** Retire le cadre de l'écran, saisie comprise : le curseur revient où était son filet du haut. */
    function retirerLeCadre() {
        if (!cadre) return;
        cadre = false;
        indices = [];
        sortie.write(`\x1b[${rl.getCursorPos().rows + 1}A\r\x1b[J`);
    }
    if (enTerminal) {
        // Un texte collé arrive d'un bloc, et readline l'écrit alors tel quel, sans
        // suivre les passages à la ligne : le cadre ne saurait plus où il est. On
        // lui fait reprendre, touche après touche, le chemin d'une frappe. Seule
        // exception, une tabulation collée : elle reste un caractère, pas un Tab.
        let colle = false;
        entree.prependListener('keypress', (_, touche) => {
            if (rl.isCompletionEnabled === false) {
                colle = true;
                queueMicrotask(() => (colle = false));
            }
            if (colle) rl.isCompletionEnabled = touche?.name !== 'tab';
        });
        // Après celui de readline, posé à la création : la ligne est déjà retouchée.
        entree.on('keypress', (_, touche) => {
            // Ctrl+L vide l'écran : le filet du haut est à reposer.
            if (cadre && touche?.ctrl && touche.name === 'l') {
                sortie.write(`\x1b[H\x1b[2J${ecran.filet(largeur(), t)}\n${'\n'.repeat(rl.getCursorPos().rows)}`);
                rl.prompt(true);
            }
            dessiner();
            apercevoir();
        });
        sortie.on?.('resize', dessiner);
    }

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
    rl.on('line', (l) => {
        if (cadre) {
            // La ligne validée remplace le cadre : il reste « ❯ commande », puis sa réponse.
            cadre = false;
            indices = [];
            sortie.write(`\x1b[${rangees + 2}A\r\x1b[J${l.trim() ? `${t.gris(SIGNE)} ${l}\r\n` : ''}`);
        }
        if (attente) attente(l);
        else lignes.push(l);
    });
    rl.on('close', () => {
        retirerLeCadre();
        fermee = true;
        attente?.(null);
    });
    rl.on('SIGINT', () => {
        if (interrompre) return interrompre();
        // Comme dans un terminal : Ctrl+C vide la ligne en cours, et sort si elle est vide.
        if (rl.line && cadre) {
            rl.write(null, { ctrl: true, name: 'e' });
            rl.write(null, { ctrl: true, name: 'u' });
            indices = [];
            return dessiner();
        }
        if (rl.line) {
            sortie.write('\n');
            rl.line = '';
            rl.cursor = 0;
            return rl.prompt();
        }
        if (!cadre) sortie.write('\n');
        return rl.close();
    });

    /** La ligne suivante, ou `null` quand il n'y en aura plus. */
    const suivante = (question) => {
        if (lignes.length) return Promise.resolve(lignes.shift());
        if (fermee) return Promise.resolve(null);
        // L'invite des commandes a son cadre ; une question posée en route n'en a pas.
        const encadree = enTerminal && question === invite;
        if (encadree) sortie.write(`${ecran.filet(largeur(), t)}\n`);
        rl.setPrompt(question);
        rl.prompt();
        if (encadree) {
            cadre = true;
            dessiner();
        }
        return new Promise(rendre => {
            attente = l => {
                attente = null;
                rendre(l);
            };
        });
    };

    /** Fait choisir dans une liste, par son numéro. Entrée seule : ne rien choisir. */
    let aDemande = false;
    const choisir = async (quoi, choix) => {
        aDemande = true;
        dire(`${enTerminal ? '' : '\n'}Plusieurs ${quoi}s. Lequel régler ?`);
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
        cible = { bot, serveur };
        // Devant un terminal, le pied de l'invite le dit en permanence.
        if (enTerminal) return undefined;
        const nomme = x => (x ? `${x.nom ?? ''} (${x.id})`.trim() : 'à choisir avec « utiliser »');
        return dire(`\nBot : ${nomme(bot)}\nServeur : ${nomme(serveur)}`);
    };

    /** Après « utiliser » ou une reconnexion : ce que la session vise maintenant, sans rien demander. */
    const revoirLaCible = async () => {
        const retenu = await lire('utiliser');
        let bot = env.SHARDTOWN_BOT ? { id: env.SHARDTOWN_BOT } : retenu.bot || null;
        let serveur = env.SHARDTOWN_SERVEUR ? { id: env.SHARDTOWN_SERVEUR } : retenu.serveur || null;
        if (!retenu.refus && !bot) {
            const { bots = [] } = await lire('bots');
            if (bots.length === 1) [bot] = bots;
        }
        if (bot && !serveur) {
            const { serveurs = [] } = await lire('serveurs', '--bot', String(bot.id));
            if (serveurs.length === 1) [serveur] = serveurs;
        }
        cible = { bot, serveur };
    };

    /** L'en-tête de la session habillée, et sous lui une version plus récente s'il y en a une. */
    let nouvelle = null;
    const enTete = (moi) => {
        dire(`\n${ecran.entete({ compte: moi.compte?.pseudo, formule: moi.formule, site: moi.site, t, simple: !ecran.policeComplete(env) })}\n`);
        if (nouvelle) dire(`${t.clair(`  La version ${nouvelle} est sortie.`)} ${t.gris('Pour l\'avoir : npm install -g @shardtown/cli@latest')}\n`);
    };

    /** Le code de qui quitte par Ctrl+C, comme dans un terminal. */
    const QUITTE = 130;

    try {
        if (!enTerminal) dire(`Shardtown ${version}, la ligne de commande.`);
        // La dernière version publiée, demandée pendant le reste : jamais attendue plus d'une seconde et demie.
        const derniere = enTerminal && !env.SHARDTOWN_SANS_NOUVELLES ? plusRecente({ recuperer, signal: arret.signal }) : Promise.resolve(null);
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
        } else if (!enTerminal) {
            dire(`Connecté en tant que ${moi.compte?.pseudo ?? '?'}.`);
        }
        if (enTerminal) {
            nouvelle = await derniere;
            enTete(moi);
        }
        if (!moi.ouverte) {
            erreurs.write(`La ligne de commande vient avec le premium, et ce compte est en formule ${moi.formule}.\nPour l'ouvrir : ${moi.site}/premium\n`);
            return 1;
        }
        await viser();
        if (arret.signal.aborted) return QUITTE;
        interrompre = null;
        if (enTerminal) {
            dire(`${aDemande ? '\n' : ''}${t.gris(ecran.couper('  Tapez une commande, sans « shardtown » devant. « aide » les liste toutes.', largeur() - 1))}\n`);
        } else {
            dire('\nTapez une commande, sans « shardtown » devant : modules, reglages bienvenue, regler bienvenue salonId=#accueil');
            dire('« aide » les liste toutes, Tab complète, « quitter » sort.\n');
        }

        // Un refus dit avant de lancer quoi que ce soit garde le blanc qui sépare de l'invite.
        const refuser = (phrase) => {
            erreurs.write(enRouge(`${phrase}\n`));
            if (enTerminal) dire('');
        };

        for (;;) {
            const ligne = await suivante(invite);
            if (ligne === null) break;
            let mots;
            try {
                mots = decouper(ligne);
            } catch (e) {
                refuser(e.message);
                continue;
            }
            if (mots[0] === 'shardtown') mots.shift();
            if (!mots.length) continue;
            const mot = plat(mots[0]);
            if (POUR_SORTIR.has(mot)) break;
            if (POUR_EFFACER.has(mot)) {
                if (enTerminal) {
                    sortie.write('\x1b[2J\x1b[3J\x1b[H');
                    enTete(moi);
                }
                continue;
            }
            const commande = noms[mot];
            if (HORS_SESSION[commande]) {
                refuser(HORS_SESSION[commande]);
                continue;
            }
            const i = mots.findIndex(m => m === '--fichier' || m === '--file');
            if (i !== -1 && mots[i + 1] === '-') {
                refuser('Dans la session, « --fichier - » n\'a rien à lire : donnez le chemin d\'un fichier.');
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
            if (['utiliser', 'connexion', 'deconnexion'].includes(commande)) {
                connu = {};
                if (enTerminal && !issue.interrompue) await revoirLaCible();
            }
            if (commande === 'aide') dire('\nDans la session, « shardtown » devant est facultatif. « quitter » sort, « effacer » vide l\'écran.');
            // Un blanc entre une réponse et l'invite suivante.
            if (enTerminal) dire('');
        }
        return 0;
    } finally {
        if (!fermee) rl.close();
    }
}

module.exports = { ouvrir, decouper, depasse, plusRecente, INVITE };
