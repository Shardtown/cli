'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');

const { lancer, NOMS } = require('../src/principal');
const { decouper } = require('../src/session');
const { AIDE } = require('../src/guide');
const { version } = require('../package.json');
const faux = require('./fauxSite');

const DEUX_BOTS = [
    { id: 7, nom: 'Lumen', en_ligne: 1, controle: 0, modules: ['bienvenue', 'tickets'], prix_mensuel: 499 },
    { id: 9, nom: 'Orbe', en_ligne: 1, controle: 0, modules: ['bienvenue'], prix_mensuel: 499 },
];

/**
 * Ouvre la session contre un faux site, y tape les lignes données, et rend ce
 * qui s'est dit. `terminal` fait passer l'entrée et la sortie pour un vrai
 * terminal : c'est ce qui décide si « shardtown » seule ouvre la session.
 */
async function session(lignes, { argv = ['session'], site = faux.creer(), connecte = true, env = {}, terminal = false, range = {} } = {}) {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'shardtown-session-'));
    const fichier = path.join(dossier, 'config.json');
    if (connecte) fs.writeFileSync(fichier, JSON.stringify({ sites: { [faux.SITE]: { jeton: 'jr_bon', ...range } } }));
    const dit = { sortie: '', erreurs: '' };
    // Devant un terminal, la sortie doit être un vrai flux : l'invite s'y dessine.
    const flux = cle => {
        if (!terminal) return { write: t => ((dit[cle] += t), true) };
        const f = new PassThrough();
        Object.assign(f, { isTTY: true, columns: 80 });
        f.on('data', t => (dit[cle] += t));
        return f;
    };
    const entree = new PassThrough();
    entree.isTTY = terminal;
    entree.end(lignes.map(l => `${l}\n`).join(''));
    try {
        const code = await lancer(argv, {
            env: { SHARDTOWN_CONFIG: fichier, SHARDTOWN_SITE: faux.SITE, ...env },
            sortie: flux('sortie'), erreurs: flux('erreurs'), entree,
            recuperer: site.recuperer, ouvrirLaPage: () => false,
        });
        const su = fs.existsSync(fichier) ? JSON.parse(fs.readFileSync(fichier, 'utf8')).sites?.[faux.SITE] || {} : {};
        return { code, ...dit, site, range: su };
    } finally {
        fs.rmSync(dossier, { recursive: true, force: true });
    }
}

test('une ligne se découpe comme dans un terminal', () => {
    assert.deepStrictEqual(decouper('regler bienvenue salonId=#accueil'), ['regler', 'bienvenue', 'salonId=#accueil']);
    assert.deepStrictEqual(decouper('  regler   bienvenue  '), ['regler', 'bienvenue']);
    assert.deepStrictEqual(decouper('regler b message="Bienvenue {membre} !"'), ['regler', 'b', 'message=Bienvenue {membre} !']);
    assert.deepStrictEqual(decouper('message=\'un "mot" cité\''), ['message=un "mot" cité']);
    assert.deepStrictEqual(decouper('message="un \\"mot\\" et un \\\\"'), ['message=un "mot" et un \\']);
    // Du JSON entre guillemets simples passe tel quel, et un chemin Windows garde ses barres.
    assert.deepStrictEqual(decouper('liste:=\'[{"a": 1}]\''), ['liste:=[{"a": 1}]']);
    assert.deepStrictEqual(decouper('--fichier C:\\Users\\moi\\r.json'), ['--fichier', 'C:\\Users\\moi\\r.json']);
    // Une valeur vide reste un mot : « reglage="" » vide le réglage.
    assert.deepStrictEqual(decouper('message=""'), ['message=']);
    assert.deepStrictEqual(decouper('a "" b'), ['a', '', 'b']);
    assert.deepStrictEqual(decouper(''), []);
    assert.throws(() => decouper('message="pas fermé'), /guillemet "/);
});

test('« shardtown » seule : la session devant un terminal, l\'aide partout ailleurs', async () => {
    // Un assistant, un script, un tube : personne pour taper, donc l'aide, et aucun appel.
    const tube = await session(['bots'], { argv: [] });
    assert.strictEqual(tube.code, 0);
    assert.strictEqual(tube.sortie.trim(), AIDE);
    assert.strictEqual(tube.site.appels.length, 0);
    // Devant un terminal, la session s'ouvre.
    const devant = await session(['quitter'], { argv: [], terminal: true });
    assert.strictEqual(devant.code, 0);
    assert.match(devant.sortie, new RegExp(`Shardtown ${version.replaceAll('.', '\\.')}, la ligne de commande\\.`));
    assert.match(devant.sortie, /Connecté en tant que pixelune\./);
    assert.match(devant.sortie, /shardtown> /);
    // Même devant un terminal, --json et --aide gardent leur sens.
    assert.strictEqual((await session([], { argv: ['--json'], terminal: true })).sortie.trim(), AIDE);
    assert.strictEqual((await session([], { argv: ['--aide'], terminal: true })).sortie.trim(), AIDE);
});

test('la session : les commandes s\'enchaînent, avec ou sans « shardtown » devant', async () => {
    const r = await session([
        'modules',
        '',
        'shardtown regler bienvenue salonId=#accueil message="Bienvenue {membre} !"',
        'Réglages bienvenue',
        'quitter',
        'couper tickets',
    ]);
    assert.strictEqual(r.code, 0, r.erreurs);
    assert.match(r.sortie, /Bot : Lumen \(7\)\nServeur : Mon serveur \(111111111111111111\)/);
    assert.match(r.sortie, /Modules sur Mon serveur/);
    assert.match(r.sortie, /Enregistré sur Mon serveur \(111111111111111111\), module bienvenue/);
    assert.match(r.sortie, /message\s+Bienvenue \{membre\} !/);
    assert.deepStrictEqual(r.site.config[faux.SERVEUR].bienvenue, { forme: 'encadre', salonId: faux.ACCUEIL, message: 'Bienvenue {membre} !' });
    // Rien n'est lu après « quitter ».
    assert.deepStrictEqual(r.site.coupes, {});
    assert.strictEqual(r.erreurs, '');
});

test('la session : un refus se dit et l\'invite revient', async () => {
    const r = await session([
        'supprimer bot',
        'regler bienvenue message="pas fermé',
        'mcp',
        'session',
        'regler bienvenue --fichier -',
        'couper tickets --essai',
        '--bot Lumen',
        'bots',
    ]);
    assert.strictEqual(r.code, 0);
    assert.match(r.erreurs, /Commande inconnue : supprimer/);
    assert.match(r.erreurs, /Il manque un guillemet "/);
    assert.match(r.erreurs, /Le serveur MCP se lance hors de la session/);
    assert.match(r.erreurs, /La session est déjà ouverte/);
    assert.match(r.erreurs, /« --fichier - » n'a rien à lire/);
    assert.match(r.erreurs, /« --essai » ne vaut que pour « regler »/);
    // Une option sans commande n'ouvre pas une session dans la session : l'aide.
    assert.ok(r.sortie.includes(AIDE));
    assert.deepStrictEqual(r.site.coupes, {});
    // Et la dernière ligne a bien été lue, après tous ces refus.
    assert.match(r.sortie, /7\s+Lumen\s+en ligne/);
    // Aucune écriture n'est partie.
    assert.deepStrictEqual(r.site.appels.filter(a => a.methode !== 'GET'), []);
});

test('la session : pas connecté, elle commence par la connexion', async () => {
    const site = faux.creer();
    site.connexion.etat = 'approuve';
    const r = await session(['bots'], { site, connecte: false });
    assert.strictEqual(r.code, 0, r.erreurs);
    assert.match(r.sortie, /pas encore connecté : on commence par là/);
    assert.match(r.sortie, /recopiez ce code/);
    assert.match(r.sortie, /Connecté en tant que pixelune/);
    assert.match(r.sortie, /7\s+Lumen/);
    assert.ok(r.range.jeton, 'l\'accès reçu est rangé');
    // Un code jamais recopié : la session ne s'ouvre pas.
    const refuse = faux.creer();
    refuse.connexion.etat = 'refuse';
    const non = await session(['bots'], { site: refuse, connecte: false });
    assert.notStrictEqual(non.code, 0);
    assert.doesNotMatch(non.sortie, /Tapez une commande/);
    assert.ok(!refuse.appels.some(a => a.chemin === '/api/client/bots'));
});

test('la session : sans le premium, elle le dit et ne s\'ouvre pas', async () => {
    const r = await session(['bots'], { site: faux.creer({ premium: false }) });
    assert.strictEqual(r.code, 1);
    assert.match(r.erreurs, /vient avec le premium/);
    assert.match(r.erreurs, /\/premium/);
    assert.doesNotMatch(r.sortie, /Tapez une commande/);
    assert.ok(!r.site.appels.some(a => a.chemin === '/api/client/bots'));
});

test('la session : un site qui ne répond pas comme il faut le dit, et rend la main', async () => {
    const site = faux.creer();
    const r = await session(['bots'], {
        site: { ...site, recuperer: async () => new Response('<html>introuvable</html>', { status: 404, headers: { 'content-type': 'text/html' } }) },
    });
    assert.strictEqual(r.code, 1);
    assert.match(r.erreurs, /n'est pas encore en service/);
});

test('la session : plusieurs bots, on en choisit un par son numéro, une fois', async () => {
    const r = await session(['5', 'deux', '2', 'utiliser'], { site: faux.creer({ bots: DEUX_BOTS }) });
    assert.strictEqual(r.code, 0, r.erreurs);
    assert.match(r.sortie, /Plusieurs bots\. Lequel régler \?\n {2}1\. Lumen \(7\)\n {2}2\. Orbe \(9\)/);
    assert.strictEqual(r.sortie.match(/Tapez un numéro de 1 à 2\./g).length, 2);
    assert.match(r.sortie, /Bot : Orbe \(9\)/);
    assert.match(r.sortie, /Bot retenu : Orbe \(9\)\./);
    assert.deepStrictEqual(r.range.bot, { id: 9, nom: 'Orbe' });

    // Déjà retenu : rien n'est redemandé, la première ligne est une commande.
    const retenu = await session(['bots'], { site: faux.creer({ bots: DEUX_BOTS }), range: { bot: { id: 7, nom: 'Lumen' } } });
    assert.doesNotMatch(retenu.sortie, /Plusieurs bots/);
    assert.match(retenu.sortie, /Bot : Lumen \(7\)/);
    assert.match(retenu.sortie, /9\s+Orbe/);

    // Entrée seule : on ne choisit pas, et la session s'ouvre quand même.
    const passe = await session(['', 'moi'], { site: faux.creer({ bots: DEUX_BOTS }) });
    assert.strictEqual(passe.code, 0);
    assert.match(passe.sortie, /Bot : à choisir avec « utiliser »/);
    assert.match(passe.sortie, /Formule : /);
    assert.strictEqual(passe.range.bot, undefined);
});

test('la session : plusieurs serveurs, même choix ; et --bot donné en l\'ouvrant est retenu', async () => {
    const guildes = [{ id: faux.SERVEUR, nom: 'Mon serveur', membres: 42 }, { id: '222222222222222222', nom: 'Le second', membres: 3 }];
    const r = await session(['2', 'utiliser'], { site: faux.creer({ guildes }) });
    assert.strictEqual(r.code, 0, r.erreurs);
    assert.match(r.sortie, /Plusieurs serveurs\. Lequel régler \?/);
    assert.match(r.sortie, /Serveur : Le second \(222222222222222222\)/);
    assert.deepStrictEqual(r.range.serveur, { id: '222222222222222222', nom: 'Le second' });

    const dit = await session(['utiliser'], { argv: ['session', '--bot', 'orbe'], site: faux.creer({ bots: DEUX_BOTS }) });
    assert.doesNotMatch(dit.sortie, /Plusieurs bots/);
    assert.match(dit.sortie, /Bot : Orbe \(9\)/);
    assert.deepStrictEqual(dit.range.bot, { id: 9, nom: 'Orbe' });
});

test('la session ne sait rien faire de plus que la commande', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'session.js'), 'utf8');
    // Elle n'appelle jamais le site elle-même : tout passe par `lancer`, donc par
    // les mêmes adresses et les mêmes refus.
    assert.doesNotMatch(source, /require\('\.\/api'\)|require\('\.\/actions'\)|\.appeler\(/);
    assert.match(source, /await lancer\(mots, \{/);
    assert.ok(NOMS.session && NOMS.shell);
    assert.match(AIDE, /^ {2}shardtown session /m);
});

test('la session : Tab complète les commandes, les modules, les réglages et les salons', async () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'shardtown-session-'));
    const fichier = path.join(dossier, 'config.json');
    fs.writeFileSync(fichier, JSON.stringify({ sites: { [faux.SITE]: { jeton: 'jr_bon' } } }));
    const site = faux.creer();
    const entree = Object.assign(new PassThrough(), { isTTY: true });
    const sortie = Object.assign(new PassThrough(), { isTTY: true, columns: 200 });
    let ecrit = '';
    sortie.on('data', t => (ecrit += t));
    // Ce qui est à l'écran, sans les codes qui déplacent le curseur.
    const ecran = () => ecrit.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''); // eslint-disable-line no-control-regex
    const jusqua = async motif => {
        for (let i = 0; i < 400 && !motif.test(ecran()); i++) await new Promise(fin => setTimeout(fin, 5));
        assert.match(ecran(), motif);
    };
    /** Tape un morceau, puis Tab seul : collé au reste, Tab serait pris pour du texte collé. */
    const taper = async (morceau, attendu) => {
        entree.write(morceau);
        await new Promise(fin => setImmediate(fin));
        entree.write('\t');
        await jusqua(attendu);
    };
    try {
        const fini = lancer([], {
            env: { SHARDTOWN_CONFIG: fichier, SHARDTOWN_SITE: faux.SITE },
            sortie, erreurs: sortie, entree, recuperer: site.recuperer, ouvrirLaPage: () => false,
        });
        await jusqua(/quitter » sort\.\n\nshardtown> $/);
        await taper('regle', /shardtown> regler $/);
        await taper('bie', /shardtown> regler bienvenue $/);
        await taper('sal', /shardtown> regler bienvenue salonId=$/);
        await taper('#acc', /shardtown> regler bienvenue salonId=#accueil $/);
        await taper('--es', /shardtown> regler bienvenue salonId=#accueil --essai $/);
        entree.write('\n');
        await jusqua(/salonId\s+=\s+#accueil \(333333333333333333\)/);
        // « --essai » : relu, pas enregistré.
        assert.strictEqual(site.config[faux.SERVEUR].bienvenue, undefined);
        entree.write('quitter\n');
        assert.strictEqual(await fini, 0);
    } finally {
        fs.rmSync(dossier, { recursive: true, force: true });
    }
});
