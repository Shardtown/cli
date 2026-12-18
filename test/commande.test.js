'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { spawnSync } = require('node:child_process');

const { lancer, NOMS } = require('../src/principal');
const { creerServeur, outilsPublics, OUTILS, VERSIONS } = require('../src/mcp');
const { creerClient } = require('../src/api');
const { AIDE, GUIDE } = require('../src/guide');
const { AFFICHAGES, colonnes, valeurDite, contrainte } = require('../src/affichage');
const faux = require('./fauxSite');

/** Lance la commande contre un faux site, et rend ce qu'elle a dit. */
async function shardtown(argv, { site = faux.creer(), connecte = true, env = {}, entree } = {}) {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'shardtown-cli-'));
    const fichier = path.join(dossier, 'config.json');
    if (connecte) fs.writeFileSync(fichier, JSON.stringify({ sites: { [faux.SITE]: { jeton: 'jr_bon' } } }));
    const dit = { sortie: '', erreurs: '' };
    const flux = cle => ({ write: t => ((dit[cle] += t), true) });
    try {
        const code = await lancer(argv, {
            env: { SHARDTOWN_CONFIG: fichier, SHARDTOWN_SITE: faux.SITE, ...env },
            sortie: flux('sortie'), erreurs: flux('erreurs'), entree,
            recuperer: site.recuperer, ouvrirLaPage: () => false,
        });
        const range = fs.existsSync(fichier) ? JSON.parse(fs.readFileSync(fichier, 'utf8')).sites?.[faux.SITE] || {} : {};
        return { code, ...dit, site, range, json: () => JSON.parse(dit.sortie) };
    } finally {
        fs.rmSync(dossier, { recursive: true, force: true });
    }
}

test('sans rien, l\'aide ; et chaque commande de l\'aide existe', async () => {
    const r = await shardtown([], { connecte: false });
    assert.strictEqual(r.code, 0);
    assert.strictEqual(r.sortie.trim(), AIDE);
    const citees = [...AIDE.matchAll(/^ {2}shardtown (\S+)/gm)].map(m => m[1]);
    assert.ok(citees.length >= 18);
    for (const nom of citees) assert.ok(NOMS[nom], `l'aide cite « ${nom} », qui n'est pas une commande`);
});

test('le guide ne cite que des commandes et des options qui existent', () => {
    const { A_VALEUR, SANS_VALEUR } = require('../src/arguments');
    for (const m of GUIDE.matchAll(/shardtown (\p{L}+)/gu)) assert.ok(NOMS[m[1]], `le guide cite « ${m[1]} »`);
    for (const m of GUIDE.matchAll(/--([a-z-]+)/g)) assert.ok(A_VALEUR.has(m[1]) || SANS_VALEUR.has(m[1]), `le guide cite « --${m[1]} »`);
});

test('une commande inconnue, une option inconnue : code 2', async () => {
    const r = await shardtown(['supprimer', 'bot']);
    assert.strictEqual(r.code, 2);
    assert.match(r.erreurs, /Commande inconnue : supprimer/);
    assert.strictEqual((await shardtown(['bots', '--force'])).code, 2);
    const j = await shardtown(['bots', '--force', '--json']);
    assert.strictEqual(j.json().code, 'usage');
});

test('non connecté : chaque commande le dit, sans appeler le site', async () => {
    const r = await shardtown(['bots', '--json'], { connecte: false });
    assert.strictEqual(r.code, 1);
    assert.strictEqual(r.json().code, 'non_connecte');
    assert.strictEqual(r.site.appels.length, 0);
    const moi = await shardtown(['moi', '--json'], { connecte: false });
    assert.deepStrictEqual([moi.code, moi.json().connecte], [0, false]);
});

test('régler, en phrases : ce qui est enregistré, et comment y revenir', async () => {
    const r = await shardtown(['regler', 'bienvenue', 'salonId=#accueil', 'message=Bienvenue {membre} !']);
    assert.strictEqual(r.code, 0, r.erreurs);
    assert.match(r.sortie, /Enregistré sur Mon serveur \(111111111111111111\), module bienvenue/);
    assert.match(r.sortie, /salonId\s+=\s+#accueil \(333333333333333333\)/);
    assert.match(r.sortie, /shardtown annuler 900/);
    assert.deepStrictEqual(r.site.config[faux.SERVEUR].bienvenue, { forme: 'encadre', salonId: faux.ACCUEIL, message: 'Bienvenue {membre} !' });
});

test('régler, en JSON : un refus sort sur la sortie standard, avec ses raisons', async () => {
    const r = await shardtown(['set', 'bienvenue', 'forme=embed', '--json']);
    assert.strictEqual(r.code, 1);
    assert.strictEqual(r.erreurs, '');
    const j = r.json();
    assert.strictEqual(j.code, 'valeurs_refusees');
    assert.deepStrictEqual(j.refus.map(x => x.cle), ['forme']);
    assert.match(j.erreur, /valeur permise/);
});

test('--essai n\'enregistre rien et le dit', async () => {
    const r = await shardtown(['regler', 'bienvenue', 'forme=carte', '--essai']);
    assert.strictEqual(r.code, 0);
    assert.match(r.sortie, /rien n'a été enregistré/);
    assert.strictEqual(r.site.journal.length, 0);
});

test('--fichier lit un fichier, ou l\'entrée standard', async () => {
    const entree = new PassThrough();
    entree.end('{"forme":"carte","message":"Salut"}');
    const r = await shardtown(['regler', 'bienvenue', '--fichier', '-', '--json'], { entree });
    assert.strictEqual(r.code, 0, r.sortie);
    assert.deepStrictEqual(r.json().valeurs, { forme: 'carte', message: 'Salut' });
    // Tout venant du fichier, le catalogue n'a pas été relu pour rien.
    assert.ok(!r.site.appels.some(a => a.chemin === '/api/cli/catalogue'));
    const absent = await shardtown(['regler', 'bienvenue', '--fichier', '/nulle/part.json']);
    assert.strictEqual(absent.code, 1);
    assert.match(absent.erreurs, /Fichier introuvable/);
});

test('« utiliser » retient le bot et le serveur, et les commandes suivantes s\'en servent', async () => {
    const site = faux.creer({
        bots: [{ id: 7, nom: 'Lumen' }, { id: 8, nom: 'Orbit' }],
        guildes: [{ id: faux.SERVEUR, nom: 'Un', membres: 1 }, { id: faux.AUTRE_SERVEUR, nom: 'Deux', membres: 2 }],
    });
    const r = await shardtown(['utiliser', '--bot', 'orbit', '--serveur', 'Deux', '--json'], { site });
    assert.deepStrictEqual(r.json(), { bot: { id: 8, nom: 'Orbit' }, serveur: { id: faux.AUTRE_SERVEUR, nom: 'Deux' } });
    assert.deepStrictEqual(r.range.bot, { id: 8, nom: 'Orbit' });
});

test('le serveur retenu ne suit pas un autre bot', async () => {
    const site = faux.creer({
        bots: [{ id: 7, nom: 'Lumen' }, { id: 8, nom: 'Orbit' }],
        guildes: [{ id: faux.SERVEUR, nom: 'Un', membres: 1 }, { id: faux.AUTRE_SERVEUR, nom: 'Deux', membres: 2 }],
    });
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'shardtown-cli-'));
    const fichier = path.join(dossier, 'config.json');
    fs.writeFileSync(fichier, JSON.stringify({ sites: { [faux.SITE]: { jeton: 'jr_bon', bot: { id: 8, nom: 'Orbit' }, serveur: { id: faux.AUTRE_SERVEUR, nom: 'Deux' } } } }));
    const dit = { sortie: '' };
    const options = {
        env: { SHARDTOWN_CONFIG: fichier, SHARDTOWN_SITE: faux.SITE },
        sortie: { write: t => ((dit.sortie += t), true) }, erreurs: { write: () => true }, recuperer: site.recuperer,
    };
    try {
        assert.strictEqual(await lancer(['reglages', 'bienvenue', '--json'], options), 0);
        assert.strictEqual(JSON.parse(dit.sortie).serveur.id, faux.AUTRE_SERVEUR);
        dit.sortie = '';
        // Un autre bot, désigné pour cette commande : le serveur retenu avec le
        // premier n'est pas le sien, et la commande demande lequel.
        assert.strictEqual(await lancer(['reglages', 'bienvenue', '--bot', '7', '--json'], options), 1);
        assert.strictEqual(JSON.parse(dit.sortie).code, 'a_preciser');
    } finally {
        fs.rmSync(dossier, { recursive: true, force: true });
    }
});

test('la connexion en JSON, sans attendre : de quoi la donner à la personne', async () => {
    const site = faux.creer();
    const r = await shardtown(['connexion', '--sans-attendre', '--json'], { site, connecte: false });
    assert.strictEqual(r.code, 0);
    const j = r.json();
    assert.deepStrictEqual([j.connecte, j.enAttente, j.code], [false, true, 'BCDF-GHJK']);
    assert.match(j.adresse, /\/account\/cli\?d=/);
    assert.strictEqual(r.range.demande.id, 'demande1');
});

test('la connexion, en phrases : l\'adresse et le code, jamais le secret', async () => {
    const site = faux.creer();
    site.connexion.etat = 'approuve';
    const r = await shardtown(['connexion'], { site, connecte: false });
    assert.strictEqual(r.code, 0, r.erreurs);
    assert.match(r.sortie, /BCDF-GHJK/);
    assert.match(r.sortie, /Connecté en tant que pixelune/);
    assert.doesNotMatch(r.sortie, /secret|jr_/);
    assert.strictEqual(r.range.jeton, 'jr_neuf');
});

test('la déconnexion oublie l\'accès', async () => {
    const r = await shardtown(['deconnexion']);
    assert.match(r.sortie, /révoqué/);
    assert.strictEqual(r.range.jeton, undefined);
    assert.ok(!r.site.jetons.has('jr_bon'));
});

test('chaque lecture a ses phrases et son JSON', async () => {
    for (const argv of [['moi'], ['bots'], ['serveurs'], ['salons'], ['roles'], ['modules'], ['module', 'bienvenue'],
        ['module', 'bienvenue', 'forme'], ['reglages', 'bienvenue'], ['controle'], ['journal'], ['activer', 'tickets'], ['couper', 'tickets']]) {
        const phrases = await shardtown(argv);
        assert.strictEqual(phrases.code, 0, `${argv.join(' ')} : ${phrases.erreurs}`);
        assert.ok(phrases.sortie.trim().length > 10, argv.join(' '));
        assert.doesNotMatch(phrases.sortie, /undefined|\[object Object\]|NaN/, argv.join(' '));
        const json = await shardtown([...argv, '--json']);
        assert.strictEqual(json.code, 0, argv.join(' '));
        assert.strictEqual(typeof json.json(), 'object');
    }
});

test('les colonnes s\'alignent, émoji compris', () => {
    assert.strictEqual(colonnes([['a', 'bb'], ['ccc', 'd']], { marge: '' }), 'a    bb\nccc  d');
    assert.strictEqual(colonnes([['🎉', 'x'], ['ab', 'y']], { marge: '' }), '🎉   x\nab  y');
    assert.strictEqual(colonnes([]), '');
});

test('une valeur se dit en une ligne', () => {
    assert.strictEqual(valeurDite(''), '(vide)');
    assert.strictEqual(valeurDite([]), '(liste vide)');
    assert.strictEqual(valeurDite('a\nb'), '"a\\nb"');
    assert.strictEqual(valeurDite('1', { noms: new Map([['1', '#accueil']]) }), '#accueil (1)');
    assert.ok([...valeurDite('x'.repeat(500))].length <= 96);
    assert.strictEqual(valeurDite('x'.repeat(500), { entier: true }).length, 500);
});

test('ce qu\'un réglage accepte se dit pour chaque type', () => {
    assert.match(contrainte({ type: 'choix', options: [{ valeur: 'oui', label: 'Oui' }], defaut: 'oui' }), /oui \(Oui\) · défaut oui/);
    assert.strictEqual(contrainte({ type: 'nombre', min: 1, max: 5 }), 'de 1 à 5');
    assert.match(contrainte({ type: 'liste', maxLignes: 3, colonnes: [{ cle: 'nom', type: 'texte' }] }), /3 lignes au plus, colonnes : nom \(texte\)/);
    assert.match(contrainte({ type: 'message', longueurMax: 2000, variables: ['membre'] }), /2000 caractères au plus · variables : \{membre\}/);
    for (const type of ['duree', 'couleur', 'salon', 'salonVocal', 'categorie', 'role', 'embed', 'texte']) {
        assert.ok(contrainte({ type, cles: [] }).length > 5, type);
    }
    assert.ok(Object.keys(AFFICHAGES).length >= 12);
});

test('le binaire répond, lancé comme un vrai programme', () => {
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'shardtown.js'), '--version'], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout.trim(), require('../package.json').version);
    const inconnue = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'shardtown.js'), 'nimporte'], { encoding: 'utf8' });
    assert.strictEqual(inconnue.status, 2);
});

/* ─── Le serveur MCP ─────────────────────────────────────────────────── */

function mcp(site = faux.creer(), { jeton = 'jr_bon' } = {}) {
    const vus = [];
    const serveur = creerServeur({
        contexte: choix => {
            vus.push(choix);
            return {
                api: creerClient({ site: faux.SITE, jeton, recuperer: site.recuperer }),
                choix,
                connecter: async () => ({ connecte: false, enAttente: true, adresse: `${faux.SITE}/account/cli?d=x`, code: 'BCDF-GHJK', expireDans: 600 }),
            };
        },
    });
    const appeler = async (name, args) => {
        const r = await serveur.repondre({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
        return { ...r.result, lu: r.result ? JSON.parse(r.result.content[0].text) : null, brut: r };
    };
    return { serveur, appeler, vus, site };
}

test('MCP : la poignée de main rend la version demandée, ou la plus récente connue', async () => {
    const { serveur } = mcp();
    const r = await serveur.repondre({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'essai', version: '1' } } });
    assert.strictEqual(r.result.protocolVersion, '2024-11-05');
    assert.deepStrictEqual(r.result.capabilities, { tools: {} });
    assert.strictEqual(r.result.serverInfo.name, 'shardtown');
    assert.match(r.result.instructions, /ni suppression de bot, ni token, ni abonnement/);
    const futur = await serveur.repondre({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } });
    assert.strictEqual(futur.result.protocolVersion, VERSIONS[0]);
});

test('MCP : une notification n\'attend rien, une méthode inconnue est refusée', async () => {
    const { serveur } = mcp();
    assert.strictEqual(await serveur.repondre({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
    assert.deepStrictEqual(await serveur.repondre({ jsonrpc: '2.0', id: 3, method: 'ping' }), { jsonrpc: '2.0', id: 3, result: {} });
    const r = await serveur.repondre({ jsonrpc: '2.0', id: 4, method: 'resources/list' });
    assert.strictEqual(r.error.code, -32601);
});

test('MCP : chaque outil se décrit, et aucun ne touche au bot lui-même', async () => {
    const { serveur } = mcp();
    const { result } = await serveur.repondre({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.deepStrictEqual(result.tools, outilsPublics());
    assert.deepStrictEqual(result.tools.map(o => o.name), [
        'etat', 'connexion', 'bots', 'serveurs', 'salons_et_roles', 'modules', 'module', 'reglages',
        'regler', 'activer_module', 'controle', 'journal', 'annuler',
    ]);
    for (const o of result.tools) {
        assert.match(o.name, /^[a-z_]{1,64}$/);
        assert.ok(o.description.length > 40, o.name);
        assert.strictEqual(o.inputSchema.type, 'object');
        assert.strictEqual(o.inputSchema.additionalProperties, false);
        for (const requis of o.inputSchema.required || []) assert.ok(o.inputSchema.properties[requis], `${o.name}.${requis}`);
        assert.strictEqual(typeof o.annotations.readOnlyHint, 'boolean');
    }
    // Les outils qui écrivent, et eux seuls, ne se disent pas « lecture seule ».
    assert.deepStrictEqual(result.tools.filter(o => !o.annotations.readOnlyHint).map(o => o.name), ['connexion', 'regler', 'activer_module', 'annuler']);
    assert.ok(result.tools.every(o => o.annotations.destructiveHint !== true));
    assert.strictEqual(OUTILS.length, result.tools.length);
});

test('MCP : régler passe par la même action que la commande', async () => {
    const m = mcp();
    const r = await m.appeler('regler', { module: 'bienvenue', valeurs: { salonId: '#accueil' }, serveur: faux.SERVEUR });
    assert.ok(!r.isError, JSON.stringify(r.lu));
    assert.strictEqual(r.lu.enregistre, true);
    assert.deepStrictEqual(r.lu.valeurs, { salonId: faux.ACCUEIL });
    assert.deepStrictEqual(m.vus.at(-1), { bot: undefined, serveur: faux.SERVEUR });
    assert.strictEqual(m.site.config[faux.SERVEUR].bienvenue.salonId, faux.ACCUEIL);

    const essai = await m.appeler('regler', { module: 'bienvenue', valeurs: { forme: 'carte' }, essai: true });
    assert.strictEqual(essai.lu.essai, true);
});

test('MCP : un refus est une réponse d\'outil marquée en erreur, avec de quoi corriger', async () => {
    const m = mcp();
    const r = await m.appeler('regler', { module: 'bienvenue', valeurs: { forme: 'embed' } });
    assert.strictEqual(r.isError, true);
    assert.strictEqual(r.lu.code, 'valeurs_refusees');
    assert.strictEqual(r.lu.refus[0].cle, 'forme');

    const manque = await m.appeler('regler', { module: 'bienvenue' });
    assert.deepStrictEqual([manque.isError, manque.lu.code], [true, 'usage']);
    const mauvais = await m.appeler('activer_module', { module: 'tickets', actif: 'oui' });
    assert.deepStrictEqual([mauvais.isError, mauvais.lu.code], [true, 'usage']);
    const inconnu = await m.appeler('supprimer_bot', {});
    assert.strictEqual(inconnu.brut.error.code, -32602);
});

test('MCP : non connecté, l\'état le dit et « connexion » rend l\'adresse et le code', async () => {
    const m = mcp(faux.creer(), { jeton: null });
    assert.deepStrictEqual((await m.appeler('etat', {})).lu, { connecte: false, site: faux.SITE });
    const c = await m.appeler('connexion', {});
    assert.deepStrictEqual([c.lu.enAttente, c.lu.code], [true, 'BCDF-GHJK']);
    const bots = await m.appeler('bots', {});
    assert.deepStrictEqual([bots.isError, bots.lu.code], [true, 'non_connecte']);
});

test('MCP : tous les outils de lecture répondent', async () => {
    const m = mcp();
    for (const [nom, args] of [['etat', {}], ['bots', {}], ['serveurs', {}], ['salons_et_roles', {}], ['modules', {}],
        ['module', { module: 'tickets' }], ['reglages', { module: 'bienvenue', cles: ['forme'] }], ['controle', {}], ['journal', {}],
        ['activer_module', { module: 'tickets', actif: false }]]) {
        const r = await m.appeler(nom, args);
        assert.ok(!r.isError, `${nom} : ${JSON.stringify(r.lu)}`);
    }
});

test('MCP : sur l\'entrée standard, un message par ligne, et rien d\'autre ne sort', async () => {
    const { serveur } = mcp();
    const entree = new PassThrough();
    const sortie = new PassThrough();
    let recu = '';
    sortie.on('data', m => { recu += m; });
    const fini = serveur.servir({ entree, sortie });
    entree.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: VERSIONS[0] } })}\n`);
    entree.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    entree.write('pas du json\n\n');
    entree.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'bots', arguments: {} } })}\n`);
    entree.write(`${JSON.stringify({ jsonrpc: '2.0', id: 9, result: {} })}\n`);
    entree.write(`${JSON.stringify([1, 2])}\n`);
    entree.end();
    await fini;
    const messages = recu.trim().split('\n').map(l => JSON.parse(l));
    assert.deepStrictEqual(messages.map(m => [m.id, m.error?.code ?? 'ok']), [[null, -32700], [null, -32600], [1, 'ok'], [2, 'ok']]);
    assert.strictEqual(JSON.parse(messages[3].result.content[0].text).bots[0].nom, 'Lumen');
});

test('« shardtown mcp » sert le protocole', async () => {
    const entree = new PassThrough();
    entree.end(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'etat', arguments: {} } })}\n`);
    const r = await shardtown(['mcp'], { entree });
    assert.strictEqual(r.code, 0);
    assert.strictEqual(JSON.parse(JSON.parse(r.sortie).result.content[0].text).compte.pseudo, 'pixelune');
});
