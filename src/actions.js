'use strict';

/**
 * Ce que la ligne de commande sait faire, sans rien afficher.
 *
 * Chaque action prend un contexte `{ api, choix }` et rend des données : la
 * commande les met en phrases (`affichage.js`), `--json` les rend telles
 * quelles, et le serveur MCP les donne à l'assistant (`mcp.js`). Une seule
 * écriture de chaque geste, donc, et trois façons de le demander.
 *
 * `choix` : `{ bot, serveur }`, tels que la personne les a donnés (un
 * identifiant ou un nom), ou rien. Un compte qui n'a qu'un bot, un bot qui
 * n'est que sur un serveur : il n'y a rien à préciser.
 */

const { ErreurApi } = require('./api');

/** Un refus de ce paquet, avant même d'appeler le site : il dit quoi préciser. */
class Refus extends Error {
    constructor(message, { code = 'refus', choix = null } = {}) {
        super(message);
        this.code = code;
        this.choix = choix;
    }
}

/** Sans accent, sans casse, sans ponctuation : « Général » et « general » se valent. */
const plat = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const estObjet = v => !!v && typeof v === 'object' && !Array.isArray(v);

/** Celui que désigne `dit` dans `liste`, par son identifiant ou son nom. */
function designe(liste, dit, { quoi, option }) {
    const t = String(dit).trim();
    const parId = liste.find(x => String(x.id) === t);
    if (parId) return parId;
    const exacts = liste.filter(x => x.nom === t);
    const proches = exacts.length ? exacts : liste.filter(x => plat(x.nom) && plat(x.nom) === plat(t));
    if (proches.length === 1) return proches[0];
    const choix = (proches.length ? proches : liste).map(x => ({ id: x.id, nom: x.nom }));
    throw new Refus(
        proches.length
            ? `« ${t} » désigne ${proches.length} ${quoi}s. Donnez l'identifiant avec ${option}.`
            : `Aucun ${quoi} « ${t} ».${liste.length ? ` Donnez l'un de ceux-ci avec ${option}.` : ''}`,
        { code: 'a_preciser', choix },
    );
}

/* ─── Le bot et le serveur visés ─────────────────────────────────────── */

/** Le nom retenu avec « utiliser », si c'est bien de celui-là qu'on parle. */
const nomConnu = (connu, dit) => (connu && String(connu.id) === String(dit).trim() ? connu.nom ?? null : null);

function botPublic(b) {
    return {
        id: b.id,
        nom: b.nom,
        enLigne: !!Number(b.en_ligne),
        ...(Array.isArray(b.modules) ? { modules: b.modules } : {}),
        aReparer: Number(b.controle) || 0,
        ...(Number(b.verrouille) ? { verrouille: true } : {}),
        ...(b.commun ? { commun: true } : {}),
    };
}

async function lesBots(cx) {
    const lu = await cx.api.appeler('bots');
    return (Array.isArray(lu.bots) ? lu.bots : []).map(botPublic);
}

/**
 * Le bot visé. Un identifiant donné est cru sur parole : le site refuse de
 * toute façon celui qui n'est pas au compte. `complet` force la lecture de sa
 * fiche, pour qui a besoin de ses modules.
 */
async function leBot(cx, { complet = false } = {}) {
    const dit = cx.choix?.bot;
    if (dit !== undefined && dit !== null && /^\d{1,12}$/.test(String(dit).trim()) && !complet) {
        return { id: Number(dit), nom: nomConnu(cx.connus?.bot, dit) };
    }
    const bots = await lesBots(cx);
    if (dit !== undefined && dit !== null && String(dit).trim()) {
        return designe(bots, dit, { quoi: 'bot', option: '--bot' });
    }
    if (bots.length === 1) return bots[0];
    if (!bots.length) {
        throw new Refus(`Ce compte n'a pas encore de bot. Créez-le dans l'application : ${cx.api.site}/account`, { code: 'aucun_bot' });
    }
    throw new Refus('Ce compte a plusieurs bots : précisez lequel avec --bot, ou choisissez-le une fois pour toutes avec « shardtown utiliser --bot … ».', {
        code: 'a_preciser', choix: bots.map(b => ({ id: b.id, nom: b.nom })),
    });
}

/** Le bot tel qu'une réponse le nomme : sans sa fiche, qui n'y apprend rien. */
const nomme = bot => ({ id: bot.id, nom: bot.nom ?? null });

async function lesServeurs(cx, bot) {
    const lu = await cx.api.appeler('serveurs', { requete: { botId: bot.id } });
    return {
        serveurs: (Array.isArray(lu.guildes) ? lu.guildes : []).map(g => ({ id: g.id, nom: g.nom, membres: g.membres ?? null })),
        // La formule gratuite n'agit que sur un serveur : le dire évite de
        // régler les autres pour rien.
        ...(lu.unSeulServeur ? { unSeulServeur: true, serveurPrincipal: lu.serveurPrincipal || null } : {}),
    };
}

/** Le serveur visé, sur ce bot. `complet` force la lecture de la liste, pour qui veut son nom. */
async function leServeur(cx, bot, { complet = false } = {}) {
    const dit = cx.choix?.serveur;
    if (dit !== undefined && dit !== null && /^\d{17,20}$/.test(String(dit).trim()) && !complet) {
        return { id: String(dit).trim(), nom: nomConnu(cx.connus?.serveur, dit) };
    }
    const { serveurs } = await lesServeurs(cx, bot);
    if (dit !== undefined && dit !== null && String(dit).trim()) {
        return designe(serveurs, dit, { quoi: 'serveur', option: '--serveur' });
    }
    if (serveurs.length === 1) return serveurs[0];
    if (!serveurs.length) {
        throw new Refus(`Ce bot n'est encore sur aucun serveur. Invitez-le depuis l'application : ${cx.api.site}/account`, { code: 'aucun_serveur' });
    }
    throw new Refus('Ce bot est sur plusieurs serveurs : précisez lequel avec --serveur, ou choisissez-le une fois pour toutes avec « shardtown utiliser --serveur … ».', {
        code: 'a_preciser', choix: serveurs,
    });
}

/* ─── Lire ───────────────────────────────────────────────────────────── */

async function moi(cx) {
    if (!cx.api.connecte) return { connecte: false, site: cx.api.site };
    const lu = await cx.api.appeler('moi');
    return {
        connecte: true,
        site: cx.api.site,
        compte: lu.compte,
        formule: lu.formule,
        // `ouverte` : le compte a le premium, la ligne de commande lui répond.
        ouverte: !!lu.ouverte,
        terminal: lu.terminal || null,
    };
}

async function bots(cx) {
    return { bots: await lesBots(cx) };
}

async function serveurs(cx) {
    const bot = await leBot(cx);
    return { bot: nomme(bot), ...(await lesServeurs(cx, bot)) };
}

const GENRES_DE_SALON = { 0: 'texte', 2: 'vocal', 4: 'catégorie', 5: 'annonces', 13: 'scène' };

/** Les salons et les rôles d'un serveur, tels qu'un réglage les désigne. */
async function ressources(cx, { frais = false } = {}) {
    const bot = await leBot(cx);
    const serveur = await leServeur(cx, bot);
    const lu = await cx.api.appeler('ressources', { de: serveur.id, requete: { botId: bot.id, frais: frais ? 1 : undefined } });
    const tous = Array.isArray(lu.salons) ? lu.salons : [];
    const categories = new Map(tous.filter(s => s.type === 4).map(s => [s.id, s.nom]));
    return {
        bot: nomme(bot),
        serveur,
        salons: tous.map(s => ({
            id: s.id,
            nom: s.nom,
            genre: GENRES_DE_SALON[s.type] || 'autre',
            ...(s.parent && categories.has(s.parent) ? { categorie: categories.get(s.parent) } : {}),
        })),
        roles: (Array.isArray(lu.roles) ? lu.roles : []).map(r => ({
            id: r.id,
            nom: r.nom,
            // Géré par une intégration : Discord ne le laisse donner par personne.
            ...(r.gere ? { gere: true } : {}),
        })),
    };
}

/** Un réglage est « posé » s'il n'est ni vide, ni « non », ni une liste vide. */
function pose(v) {
    if (v === undefined || v === null || v === '' || v === 'non' || v === false) return false;
    if (Array.isArray(v)) return v.length > 0;
    if (estObjet(v)) return Object.values(v).some(pose);
    return true;
}

/** Ce qu'il manque à un module pour agir, d'après son catalogue (`requis`). */
function manques(fiche, reglages) {
    const defauts = Object.fromEntries((fiche.reglages || []).map(c => [c.cle, c.defaut]));
    const vaut = cle => reglages[cle] ?? defauts[cle];
    return (fiche.requis || [])
        .filter(ligne => !ligne.actifSi || String(vaut(ligne.actifSi.cle) ?? '') === ligne.actifSi.valeur)
        .filter(ligne => !ligne.cles.some(cle => pose(reglages[cle])))
        .map(ligne => ({ manque: ligne.manque, cles: ligne.cles }));
}

/** Les réglages que ce serveur applique : les siens, sinon ceux communs au bot. */
function enVigueur(config, serveurId, module) {
    const siens = config?.[serveurId]?.[module];
    if (estObjet(siens)) return siens;
    const communs = config?.['']?.[module];
    return estObjet(communs) ? communs : {};
}

/** Les modules, et où en est chacun sur le serveur visé. */
async function modules(cx) {
    const bot = await leBot(cx, { complet: true });
    const serveur = await leServeur(cx, bot);
    const [catalogue, lu] = await Promise.all([
        cx.api.appeler('catalogue'),
        cx.api.appeler('reglages', { requete: { botId: bot.id } }),
    ]);
    const coupes = new Set(lu.coupes?.[serveur.id] || []);
    const ouverts = Array.isArray(bot.modules) ? new Set(bot.modules) : null;
    return {
        bot: nomme(bot),
        serveur,
        modules: (catalogue.modules || []).map(m => ({
            id: m.id,
            titre: m.titre,
            resume: m.resume,
            formule: m.formule,
            etat: ouverts && !ouverts.has(m.id) ? 'hors formule' : coupes.has(m.id) ? 'coupé' : 'activé',
            regle: Object.keys(enVigueur(lu.config, serveur.id, m.id)).length > 0,
        })),
    };
}

/** Un module : ce qu'il fait, et chacun de ses réglages avec ce qu'il accepte. */
async function module_(cx, { module }) {
    if (!module) throw new Refus('Donnez le module : « shardtown module bienvenue ». « shardtown modules » les liste.', { code: 'usage' });
    const lu = await cx.api.appeler('catalogue', { requete: { module } });
    return { module: lu.module };
}

/** Les réglages d'un module sur le serveur visé, chacun avec sa valeur ou son défaut. */
async function reglages(cx, { module, cles = [] }) {
    if (!module) throw new Refus('Donnez le module : « shardtown reglages bienvenue ».', { code: 'usage' });
    const bot = await leBot(cx);
    const serveur = await leServeur(cx, bot);
    const [{ module: fiche }, lu] = await Promise.all([
        cx.api.appeler('catalogue', { requete: { module } }),
        cx.api.appeler('reglages', { requete: { botId: bot.id } }),
    ]);
    const poses = enVigueur(lu.config, serveur.id, module);
    const inconnues = cles.filter(c => !fiche.reglages.some(r => r.cle === c));
    if (inconnues.length) {
        throw new Refus(`Le module ${module} n'a pas de réglage « ${inconnues[0]} ». « shardtown module ${module} » les liste.`, { code: 'cle_inconnue' });
    }
    return {
        bot: nomme(bot),
        serveur,
        module,
        actif: !(lu.coupes?.[serveur.id] || []).includes(module),
        manque: manques(fiche, poses),
        reglages: fiche.reglages
            .filter(r => !cles.length || cles.includes(r.cle))
            .map(r => ({
                cle: r.cle,
                label: r.label,
                type: r.type,
                ...(r.section ? { section: r.section } : {}),
                // `regle: false` : la valeur est celle que le bot prend de lui-même.
                regle: Object.hasOwn(poses, r.cle),
                valeur: Object.hasOwn(poses, r.cle) ? poses[r.cle] : r.defaut ?? null,
            })),
    };
}

async function controle(cx) {
    const bot = await leBot(cx);
    const lu = await cx.api.appeler('controle', { requete: { botId: bot.id } });
    return { bot: nomme(bot), constats: lu.constats || [], echecs: lu.echecs || [], releve: lu.releve || null };
}

async function journal(cx, { module = null, partout = false } = {}) {
    const bot = await leBot(cx);
    // Sans serveur désigné et avec plusieurs serveurs, le journal de tous.
    const serveur = partout ? null : await leServeur(cx, bot).catch(e => {
        if (e instanceof Refus && e.code === 'a_preciser' && !cx.choix?.serveur) return null;
        throw e;
    });
    const lu = await cx.api.appeler('journal', {
        requete: { botId: bot.id, guildId: serveur?.id, module: module || undefined },
    });
    return {
        bot: nomme(bot),
        serveur,
        journal: (lu.journal || []).map(l => ({
            id: l.id,
            quand: l.quand,
            serveur: l.guildId || null,
            module: l.module,
            sens: l.sens,
            par: l.parVous ? 'vous' : l.par || null,
            avant: l.avant,
            apres: l.apres,
        })),
    };
}

/* ─── Écrire ─────────────────────────────────────────────────────────── */

/**
 * Change des réglages nommés d'un module. `valeurs` : `{ réglage: valeur }`,
 * `null` pour revenir à la valeur par défaut. Le site relit chaque valeur ; un
 * refus (`valeurs_refusees`) n'écrit rien et dit, réglage par réglage, ce qui
 * est permis. `essai` relit sans rien enregistrer.
 */
async function regler(cx, { module, valeurs, essai = false }) {
    if (!module) throw new Refus('Donnez le module : « shardtown regler bienvenue salonId=#accueil ».', { code: 'usage' });
    if (!estObjet(valeurs) || !Object.keys(valeurs).length) {
        throw new Refus('Donnez au moins un réglage : réglage=valeur. « shardtown module ' + module + ' » liste ceux du module.', { code: 'usage' });
    }
    const bot = await leBot(cx);
    const serveur = await leServeur(cx, bot);
    try {
        const lu = await cx.api.appeler('regler', {
            corps: { botId: bot.id, guildId: serveur.id, module, valeurs, ...(essai ? { essai: true } : {}) },
            delai: 45_000,
        });
        return {
            bot: nomme(bot),
            serveur,
            module,
            enregistre: !essai,
            ...(essai ? { essai: true } : {}),
            valeurs: lu.valeurs || {},
            retirees: lu.retirees || [],
            // Le numéro de la ligne du journal : « shardtown annuler <numéro> » y revient.
            ...(lu.journal ? { journal: lu.journal } : {}),
            // Enregistrés, mais lus par le bot seulement sous le premium.
            ...(lu.reservees?.length ? { reservees: lu.reservees } : {}),
            ...(!essai && !lu.journal ? { inchange: true } : {}),
        };
    } catch (e) {
        if (e instanceof ErreurApi && e.code === 'valeurs_refusees' && Array.isArray(e.corps?.refus)) {
            const refus = new Refus(e.corps.refus.map(r => r.raison).join('\n'), { code: 'valeurs_refusees' });
            refus.refus = e.corps.refus;
            throw refus;
        }
        throw e;
    }
}

/** Active ou coupe un module sur le serveur visé. */
async function basculer(cx, { module, actif }) {
    if (!module) throw new Refus(`Donnez le module : « shardtown ${actif ? 'activer' : 'couper'} tickets ».`, { code: 'usage' });
    const bot = await leBot(cx);
    const serveur = await leServeur(cx, bot);
    const lu = await cx.api.appeler('basculer', { corps: { botId: bot.id, guildId: serveur.id, module, actif: !!actif } });
    return { bot: nomme(bot), serveur, module, actif: !!actif, coupes: lu.coupes || [] };
}

/** Revient sur une ligne du journal. */
async function annuler(cx, { id }) {
    const numero = Number(id);
    if (!Number.isInteger(numero) || numero <= 0) {
        throw new Refus('Donnez le numéro de la ligne : « shardtown annuler 1234 ». « shardtown journal » les montre.', { code: 'usage' });
    }
    const bot = await leBot(cx);
    const lu = await cx.api.appeler('annuler', { corps: { botId: bot.id, id: numero } });
    return { bot: nomme(bot), annule: numero, ...(lu.journal ? { journal: lu.journal } : {}) };
}

module.exports = {
    Refus, plat, pose, manques, enVigueur, designe, leBot, leServeur,
    moi, bots, serveurs, ressources, modules, module: module_, reglages, controle, journal,
    regler, basculer, annuler,
};
