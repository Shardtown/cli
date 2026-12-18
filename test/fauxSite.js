'use strict';

/**
 * Un faux site Shardtown, en mémoire, pour les essais de ce paquet.
 *
 * Il répond comme le vrai aux adresses que la ligne de commande appelle, avec
 * un décor minuscule : un compte, des bots, un serveur, deux modules. Il note
 * chaque appel reçu, pour qu'un essai puisse dire ce qui est parti, et vers où.
 */

const SITE = 'https://site.essai';
const SERVEUR = '111111111111111111';
const AUTRE_SERVEUR = '222222222222222222';
const ACCUEIL = '333333333333333333';
const MEMBRE = '444444444444444444';

const CATALOGUE = {
    bienvenue: {
        id: 'bienvenue',
        titre: 'Bienvenue',
        resume: 'Un message à l\'arrivée de chaque membre.',
        formule: 'gratuit',
        note: '',
        commandes: [],
        requis: [{ cles: ['salonId'], manque: 'Salon d\'accueil à choisir' }],
        sections: [],
        reglages: [
            { cle: 'salonId', label: 'Salon d\'accueil', type: 'salon' },
            {
                cle: 'forme', label: 'Forme de l\'accueil', type: 'choix', defaut: 'carte',
                options: [{ valeur: 'carte', label: 'Carte en image' }, { valeur: 'encadre', label: 'Message et encadré' }],
            },
            { cle: 'message', label: 'Message d\'arrivée', type: 'message', longueurMax: 2000, variables: ['membre', 'serveur'] },
            { cle: 'embed', label: 'Encadré', type: 'embed', cles: ['titre', 'description', 'couleur'] },
        ],
    },
    tickets: {
        id: 'tickets',
        titre: 'Tickets',
        resume: 'Des demandes privées.',
        formule: 'premium',
        note: '',
        commandes: [],
        requis: [],
        sections: [],
        reglages: [
            {
                cle: 'motifs', label: 'Motifs', type: 'liste', maxLignes: 10,
                colonnes: [{ cle: 'nom', label: 'Nom', type: 'texte' }],
            },
            { cle: 'roleId', label: 'Rôle de l\'équipe', type: 'role' },
        ],
    },
};

function creer({
    bots = [{ id: 7, nom: 'Lumen', en_ligne: 1, controle: 0, modules: ['bienvenue', 'tickets'], prix_mensuel: 499 }],
    guildes = [{ id: SERVEUR, nom: 'Mon serveur', membres: 42 }],
    premium = true,
} = {}) {
    const appels = [];
    const jetons = new Set(['jr_bon']);
    const config = { [SERVEUR]: {}, '': { bienvenue: { forme: 'encadre' } } };
    const coupes = {};
    const journal = [];
    /** L'état de la demande de connexion : `attente`, `approuve`, `refuse` ou `expire`. */
    const connexion = { etat: 'attente', ouvertures: 0 };

    const json = (statut, corps, entetes = {}) => new Response(JSON.stringify(corps), {
        status: statut, headers: { 'content-type': 'application/json', ...entetes },
    });

    async function recuperer(adresse, init = {}) {
        const url = new URL(adresse);
        const methode = init.method || 'GET';
        const corps = init.body ? JSON.parse(init.body) : null;
        const jeton = /^Bearer (.+)$/.exec(init.headers?.Authorization || '')?.[1] || null;
        appels.push({ methode, origine: url.origin, chemin: url.pathname, requete: Object.fromEntries(url.searchParams), corps, jeton, redirect: init.redirect });
        if (url.origin !== SITE) return json(200, { error: 'mauvaise adresse' });
        const route = `${methode} ${url.pathname}`;

        if (route === 'POST /api/cli/connexion') {
            connexion.ouvertures += 1;
            return json(200, { id: `demande${connexion.ouvertures}`, secret: 'secret', code: 'BCDF-GHJK', adresse: `${SITE}/account/cli?d=demande${connexion.ouvertures}`, duree: 600_000 });
        }
        if (/^POST \/api\/cli\/connexion\/[^/]+\/jeton$/.test(route)) {
            if (corps?.secret !== 'secret' || connexion.etat === 'expire') return json(410, { etat: 'expire' });
            if (connexion.etat === 'approuve') {
                jetons.add('jr_neuf');
                return json(200, { etat: 'approuve', jeton: 'jr_neuf', compte: { pseudo: 'pixelune' } });
            }
            return json(200, { etat: connexion.etat });
        }

        if (!jetons.has(jeton)) return json(401, { error: 'Non authentifié' });
        if (route === 'POST /api/account/logout') {
            jetons.delete(jeton);
            return json(200, { success: true });
        }
        if (route === 'GET /api/cli/moi') {
            return json(200, { compte: { pseudo: 'pixelune' }, formule: premium ? 'premium' : 'gratuit', ouverte: premium, terminal: 'Ligne de commande (poste)' });
        }
        if (!premium) return json(403, { error: 'La ligne de commande vient avec le premium.', code: 'cli_premium' });

        if (route === 'GET /api/cli/catalogue') {
            const module = url.searchParams.get('module');
            if (!module) {
                return json(200, { modules: Object.values(CATALOGUE).map(m => ({ id: m.id, titre: m.titre, resume: m.resume, formule: m.formule, reglages: m.reglages.length })) });
            }
            return CATALOGUE[module] ? json(200, { module: CATALOGUE[module] }) : json(404, { error: 'Module inconnu. Les modules : bienvenue, tickets.' });
        }
        if (route === 'GET /api/client/bots') return json(200, { bots, attente: [], max: 5 });

        const botId = Number(url.searchParams.get('botId') ?? corps?.botId);
        if (!bots.some(b => b.id === botId)) return json(404, { error: 'Bot introuvable' });

        if (route === 'GET /api/client/bot/guildes') {
            return json(200, { unSeulServeur: false, serveurPrincipal: null, guildes: guildes.map(g => ({ ...g, icone: null })) });
        }
        if (/^GET \/api\/client\/bot\/guildes\/\d+\/ressources$/.test(route)) {
            return json(200, {
                salons: [
                    { id: '555555555555555555', nom: 'Général', type: 4, parent: null },
                    { id: ACCUEIL, nom: 'accueil', type: 0, parent: '555555555555555555' },
                ],
                roles: [{ id: MEMBRE, nom: 'Membre', couleur: 0, gere: false, position: 1 }],
                emojis: [],
            });
        }
        if (route === 'GET /api/client/bot/config') return json(200, { config, coupes });
        if (route === 'POST /api/client/bot/config') {
            if (!corps.valeurs) return json(400, { error: 'La ligne de commande règle par valeurs : des réglages nommés, pas le module entier.', code: 'valeurs_attendues' });
            const fiche = CATALOGUE[corps.module];
            const refus = Object.keys(corps.valeurs)
                .filter(cle => !fiche.reglages.some(r => r.cle === cle))
                .map(cle => ({ cle, raison: `Le module ${corps.module} n'a pas de réglage « ${cle} ».` }));
            if (corps.valeurs.forme !== undefined && !['carte', 'encadre', null].includes(corps.valeurs.forme)) {
                refus.push({ cle: 'forme', raison: 'Forme de l\'accueil : valeur permise, l\'une de carte (Carte en image), encadre (Message et encadré).' });
            }
            if (refus.length) return json(400, { error: refus[0].raison, code: 'valeurs_refusees', refus });
            const valeurs = Object.fromEntries(Object.entries(corps.valeurs).filter(([, v]) => v !== null)
                .map(([cle, v]) => [cle, v === '#accueil' ? ACCUEIL : v === '@Membre' ? MEMBRE : v]));
            const retirees = Object.keys(corps.valeurs).filter(cle => corps.valeurs[cle] === null);
            if (corps.essai) return json(200, { success: true, essai: true, valeurs, retirees });
            const ligne = (config[corps.guildId] ||= {});
            ligne[corps.module] = { ...(ligne[corps.module] || config['']?.[corps.module] || {}), ...valeurs };
            for (const cle of retirees) delete ligne[corps.module][cle];
            journal.unshift({ id: 900 + journal.length, guildId: corps.guildId, module: corps.module, sens: 'reglages', avant: {}, apres: valeurs, parVous: true, par: 'pixelune', quand: '2026-12-18T10:00:00.000Z' });
            return json(200, { success: true, journal: journal[0].id, valeurs, retirees });
        }
        if (route === 'POST /api/client/bot/modules/etat') {
            const liste = new Set(coupes[corps.guildId] || []);
            if (corps.actif) liste.delete(corps.module);
            else liste.add(corps.module);
            coupes[corps.guildId] = [...liste];
            return json(200, { success: true, coupes: coupes[corps.guildId] });
        }
        if (route === 'GET /api/client/bot/controle') {
            return json(200, { constats: [{ guildId: SERVEUR, serveur: 'Mon serveur', module: 'bienvenue', genre: 'salon_absent', cle: 'salonId', cible: '999' }], echecs: [], releve: null });
        }
        if (route === 'GET /api/client/bot/journal') return json(200, { journal });
        if (route === 'POST /api/client/bot/journal/annuler') {
            return journal.some(l => l.id === corps.id) ? json(200, { success: true }) : json(404, { error: 'Cette ligne du journal est introuvable.' });
        }
        return json(404, { error: 'Introuvable' });
    }

    return { recuperer, appels, jetons, config, coupes, journal, connexion };
}

/** Un rangement en mémoire, à la place du fichier. */
function rangementEnMemoire(depart = {}) {
    const sites = structuredClone(depart);
    return {
        fichier: '(mémoire)',
        sites,
        duSite: site => sites[site] || {},
        noter(site, changements) {
            const suite = { ...(sites[site] || {}) };
            for (const [cle, v] of Object.entries(changements)) {
                if (v === undefined || v === null) delete suite[cle];
                else suite[cle] = v;
            }
            sites[site] = suite;
        },
    };
}

module.exports = { creer, rangementEnMemoire, SITE, SERVEUR, AUTRE_SERVEUR, ACCUEIL, MEMBRE, CATALOGUE };
