'use strict';

/**
 * Le serveur MCP : les mêmes gestes que la commande, proposés comme outils à
 * un assistant IA, sur l'entrée et la sortie
 * standard.
 *
 * Le protocole est écrit ici à la main : JSON-RPC 2.0, un message par ligne.
 * Il n'en faut que quatre méthodes (`initialize`, `ping`, `tools/list`,
 * `tools/call`), et le paquet reste sans dépendance.
 *
 * Les outils n'ouvrent rien de plus que la commande : ils passent par les
 * mêmes actions, avec le même accès, que le site tient aux mêmes adresses.
 */

const readline = require('node:readline');
const { version } = require('../package.json');
const actions = require('./actions');
const { ErreurApi } = require('./api');

/** Les versions du protocole que ce serveur parle, la plus récente d'abord. */
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const CIBLE = {
    bot: { type: 'string', description: 'Le bot visé, par son identifiant ou son nom. Inutile si le compte n\'a qu\'un bot.' },
    serveur: { type: 'string', description: 'Le serveur Discord visé, par son identifiant ou son nom. Inutile si le bot n\'est que sur un serveur.' },
};
const MODULE = { type: 'string', description: 'L\'identifiant du module, par exemple "bienvenue". L\'outil "modules" les liste.' };

const lecture = { readOnlyHint: true, openWorldHint: false };
const ecriture = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/**
 * Chaque outil : son nom, ce qu'il dit de lui à l'assistant, ce qu'il attend,
 * et l'action qu'il lance. `cible` : ce qu'il lui faut du bot et du serveur.
 */
const OUTILS = [
    {
        nom: 'etat',
        description: 'Dit si ce terminal est connecté à Shardtown, sous quel compte et avec quelle formule. À appeler en premier. Si "connecte" est faux, appeler "connexion". Si "ouverte" est faux, le compte n\'a pas le premium et les autres outils seront refusés.',
        proprietes: {},
        annotations: lecture,
        lancer: cx => actions.moi(cx),
    },
    {
        nom: 'connexion',
        description: 'Connecte ce terminal par le navigateur. Rend une adresse et un code : demander à la personne d\'ouvrir l\'adresse, de s\'y connecter et d\'y recopier le code, puis rappeler cet outil pour terminer. Ne jamais demander de mot de passe.',
        proprietes: {},
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        lancer: cx => cx.connecter(),
    },
    {
        nom: 'bots',
        description: 'Les bots du compte : identifiant, nom, en ligne ou non, modules ouverts par la formule, nombre de défauts à réparer.',
        proprietes: {},
        annotations: lecture,
        lancer: cx => actions.bots(cx),
    },
    {
        nom: 'serveurs',
        description: 'Les serveurs Discord où un bot est présent. Les réglages sont propres à chaque serveur.',
        proprietes: { bot: CIBLE.bot },
        annotations: lecture,
        lancer: cx => actions.serveurs(cx),
    },
    {
        nom: 'salons_et_roles',
        description: 'Les salons et les rôles d\'un serveur, avec leurs identifiants. Un réglage de type salon ou rôle se donne par l\'un de ces noms ou identifiants.',
        proprietes: { ...CIBLE },
        annotations: lecture,
        lancer: cx => actions.ressources(cx),
    },
    {
        nom: 'modules',
        description: 'La liste des modules et leur état sur le serveur : "activé", "coupé" ou "hors formule" (demande le premium), et s\'ils ont déjà des réglages.',
        proprietes: { ...CIBLE },
        annotations: lecture,
        lancer: cx => actions.modules(cx),
    },
    {
        nom: 'module',
        description: 'Le catalogue d\'un module : ce qu\'il fait, ce qu\'il lui faut pour agir ("requis"), et chacun de ses réglages avec sa clé, son type, ses valeurs permises, ses bornes et son aide. À lire avant "regler" : une clé ou une valeur qui n\'y figure pas sera refusée.',
        proprietes: { module: MODULE },
        requis: ['module'],
        annotations: lecture,
        lancer: (cx, a) => actions.module(cx, { module: a.module }),
    },
    {
        nom: 'reglages',
        description: 'Les réglages d\'un module en vigueur sur le serveur : chaque clé avec sa valeur ("regle": false quand c\'est la valeur par défaut), si le module est activé, et "manque" : ce qu\'il reste à régler pour qu\'il agisse.',
        proprietes: {
            module: MODULE,
            cles: { type: 'array', items: { type: 'string' }, description: 'Seulement ces réglages. Tous si omis.' },
            ...CIBLE,
        },
        requis: ['module'],
        annotations: lecture,
        lancer: (cx, a) => actions.reglages(cx, { module: a.module, cles: Array.isArray(a.cles) ? a.cles : [] }),
    },
    {
        nom: 'regler',
        description: 'Change des réglages nommés d\'un module sur le serveur. "valeurs" : { "clé": valeur }. Un salon ou un rôle se donne par son nom ("#accueil", "@Membre") ou son identifiant ; un choix par sa valeur ; une liste par un tableau d\'objets ; un encadré par un objet ; null rend la valeur par défaut ; "" vide le réglage. Chaque valeur est relue par Shardtown : un refus n\'enregistre rien et dit, réglage par réglage, ce qui est attendu. "essai": true relit sans enregistrer. Grouper les réglages d\'un même module en un seul appel (60 écritures par quart d\'heure). La réponse porte "journal", le numéro à donner à "annuler" pour revenir en arrière.',
        proprietes: {
            module: MODULE,
            valeurs: { type: 'object', description: 'Les réglages à changer : { "clé": valeur }. Les clés sont celles du catalogue ("module").', additionalProperties: true },
            essai: { type: 'boolean', description: 'true : relire sans rien enregistrer.' },
            ...CIBLE,
        },
        requis: ['module', 'valeurs'],
        annotations: ecriture,
        lancer: (cx, a) => actions.regler(cx, { module: a.module, valeurs: a.valeurs, essai: a.essai === true }),
    },
    {
        nom: 'activer_module',
        description: 'Active ("actif": true) ou coupe ("actif": false) un module sur le serveur. Un module coupé garde ses réglages.',
        proprietes: {
            module: MODULE,
            actif: { type: 'boolean', description: 'true pour activer, false pour couper.' },
            ...CIBLE,
        },
        requis: ['module', 'actif'],
        annotations: ecriture,
        lancer: (cx, a) => {
            if (typeof a.actif !== 'boolean') throw new actions.Refus('"actif" attend true ou false.', { code: 'usage' });
            return actions.basculer(cx, { module: a.module, actif: a.actif });
        },
    },
    {
        nom: 'controle',
        description: 'Ce qui ne fonctionne pas sur le bot : un salon ou un rôle réglé puis supprimé, une permission qui manque, ce que le bot n\'a pas réussi à faire. À appeler après avoir réglé.',
        proprietes: { bot: CIBLE.bot },
        annotations: lecture,
        lancer: cx => actions.controle(cx),
    },
    {
        nom: 'journal',
        description: 'Les derniers changements de réglages du bot : numéro, date, auteur, module, valeurs avant et après.',
        proprietes: { module: { ...MODULE, description: 'Seulement ce module. Tous si omis.' }, ...CIBLE },
        annotations: lecture,
        lancer: (cx, a) => actions.journal(cx, { module: a.module || null }),
    },
    {
        nom: 'annuler',
        description: 'Revient sur une ligne du journal : les réglages reprennent leur valeur d\'avant. Refusé si un autre changement est passé par-dessus.',
        proprietes: { id: { type: 'integer', description: 'Le numéro de la ligne, lu dans "journal" ou dans la réponse de "regler".' }, bot: CIBLE.bot },
        requis: ['id'],
        annotations: ecriture,
        lancer: (cx, a) => actions.annuler(cx, { id: a.id }),
    },
];

/** Les outils tels que le protocole les décrit. */
function outilsPublics() {
    return OUTILS.map(o => ({
        name: o.nom,
        description: o.description,
        inputSchema: {
            type: 'object',
            properties: o.proprietes,
            ...(o.requis ? { required: o.requis } : {}),
            additionalProperties: false,
        },
        annotations: o.annotations,
    }));
}

const INSTRUCTIONS = `Shardtown : régler les modules d'un bot Discord. Les outils ne règlent que des modules : ni suppression de bot, ni token, ni abonnement, ni compte.
Ordre conseillé : "etat" (puis "connexion" si besoin), "bots" et "serveurs", "modules", puis pour chaque module à régler "module" (le catalogue) et "reglages" (l'existant) avant "regler". N'invente ni clé ni valeur : elles viennent du catalogue. Demande à la personne plutôt que de deviner un salon, un rôle ou un texte.`;

/** Ce qu'un échec devient pour l'assistant : une phrase, et de quoi corriger. */
function echecDit(e) {
    if (e instanceof actions.Refus) {
        return { erreur: e.message, code: e.code, ...(e.refus ? { refus: e.refus } : {}), ...(e.choix ? { choix: e.choix } : {}) };
    }
    if (e instanceof ErreurApi) {
        return { erreur: e.message, code: e.code || (e.statut === 401 ? 'non_connecte' : `http_${e.statut}`) };
    }
    return { erreur: `Erreur inattendue : ${e?.message || e}`, code: 'interne' };
}

/**
 * `contexte(cible)` rend ce que les actions attendent, lu à chaque appel : une
 * connexion faite entre deux appels est vue aussitôt.
 */
function creerServeur({ contexte }) {
    async function repondre(message) {
        const { id, method: methode, params = {} } = message;
        const estDemande = id !== undefined && id !== null;
        const rendu = result => (estDemande ? { jsonrpc: '2.0', id, result } : null);
        const refus = (code, texte) => (estDemande ? { jsonrpc: '2.0', id, error: { code, message: texte } } : null);
        switch (methode) {
            case 'initialize':
                return rendu({
                    protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
                    capabilities: { tools: {} },
                    serverInfo: { name: 'shardtown', title: 'Shardtown', version },
                    instructions: INSTRUCTIONS,
                });
            case 'ping':
                return rendu({});
            case 'tools/list':
                return rendu({ tools: outilsPublics() });
            case 'tools/call': {
                const outil = OUTILS.find(o => o.nom === params.name);
                if (!outil) return refus(-32602, `Outil inconnu : ${params.name}`);
                const a = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
                const manque = (outil.requis || []).find(cle => a[cle] === undefined || a[cle] === null);
                let sortie;
                let rate = false;
                try {
                    if (manque) throw new actions.Refus(`Il manque "${manque}".`, { code: 'usage' });
                    sortie = await outil.lancer(contexte({ bot: a.bot, serveur: a.serveur }), a);
                } catch (e) {
                    sortie = echecDit(e);
                    rate = true;
                }
                return rendu({ content: [{ type: 'text', text: JSON.stringify(sortie, null, 1) }], ...(rate ? { isError: true } : {}) });
            }
            default:
                // Une notification (« initialized », « cancelled ») n'attend rien.
                return refus(-32601, `Méthode inconnue : ${methode}`);
        }
    }

    /** Sert jusqu'à la fermeture de l'entrée. Rien d'autre que le protocole ne sort sur `sortie`. */
    function servir({ entree = process.stdin, sortie = process.stdout } = {}) {
        const ecrire = m => sortie.write(`${JSON.stringify(m)}\n`);
        const lignes = readline.createInterface({ input: entree, crlfDelay: Infinity });
        let file = Promise.resolve();
        lignes.on('line', ligne => {
            if (!ligne.trim()) return;
            let message;
            try {
                message = JSON.parse(ligne);
            } catch {
                ecrire({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON illisible' } });
                return;
            }
            if (!message || typeof message !== 'object' || Array.isArray(message) || typeof message.method !== 'string') {
                // Une réponse du client à une demande que ce serveur n'envoie jamais.
                if (message && typeof message === 'object' && !Array.isArray(message) && ('result' in message || 'error' in message)) return;
                ecrire({ jsonrpc: '2.0', id: message?.id ?? null, error: { code: -32600, message: 'Demande invalide' } });
                return;
            }
            // L'une après l'autre : deux écritures du même module ne se croisent pas.
            file = file.then(() => repondre(message)).then(r => {
                if (r) ecrire(r);
            }).catch(e => {
                if (message.id !== undefined && message.id !== null) {
                    ecrire({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: String(e?.message || e) } });
                }
            });
        });
        return new Promise(fin => lignes.on('close', () => file.then(fin, fin)));
    }

    return { repondre, servir };
}

module.exports = { creerServeur, outilsPublics, echecDit, OUTILS, VERSIONS };
