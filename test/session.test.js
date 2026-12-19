'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');

const { lancer, NOMS } = require('../src/principal');
const { decouper, depasse, plusRecente } = require('../src/session');
const { AIDE } = require('../src/guide');
const { version } = require('../package.json');
const faux = require('./fauxSite');
const fauxTerminal = require('./fauxTerminal');

const DEUX_BOTS = [
    { id: 7, nom: 'Lumen', en_ligne: 1, controle: 0, modules: ['bienvenue', 'tickets'], prix_mensuel: 499 },
    { id: 9, nom: 'Orbe', en_ligne: 1, controle: 0, modules: ['bienvenue'], prix_mensuel: 499 },
];

/**
 * Ouvre la session contre un faux site, y tape les lignes données, et rend ce
 * qui s'est dit. `terminal` fait passer l'entrée et la sortie pour un vrai
 * terminal : c'est ce qui décide si « shardtown » seule ouvre la session, et
 * si elle s'habille. `sortie` est alors ce qu'on verrait à l'écran, et `brut`
 * ce qui a été écrit, couleurs comprises.
 */
async function session(lignes, { argv = ['session'], site = faux.creer(), connecte = true, env = {}, terminal = false, range = {} } = {}) {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'shardtown-session-'));
    const fichier = path.join(dossier, 'config.json');
    if (connecte) fs.writeFileSync(fichier, JSON.stringify({ sites: { [faux.SITE]: { jeton: 'jr_bon', ...range } } }));
    const dit = { sortie: '', erreurs: '' };
    // Devant un terminal, la sortie et les erreurs vont au même écran.
    const term = terminal ? fauxTerminal.creer() : null;
    const flux = cle => (term ? term.flux : { write: t => ((dit[cle] += t), true) });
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
        if (term) {
            // Le temps que l'écran reçoive ce qui vient d'être écrit.
            await new Promise(fin => setImmediate(fin));
            return { code, sortie: term.ecran(), brut: term.brut(), erreurs: '', site, range: su };
        }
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
    // Du JSON nu derrière « := » : pris tel quel, espaces, guillemets et apostrophes compris.
    assert.deepStrictEqual(decouper('regler b embed:={"titre": "Salut {pseudo}", "champs": [{"nom": "a b"}]} --essai'),
        ['regler', 'b', 'embed:={"titre": "Salut {pseudo}", "champs": [{"nom": "a b"}]}', '--essai']);
    assert.deepStrictEqual(decouper('liste:=[{"a": "l\'un ] et \\"l\'autre\\" }"}] x=1'), ['liste:=[{"a": "l\'un ] et \\"l\'autre\\" }"}]', 'x=1']);
    assert.deepStrictEqual(decouper('liste:=[] embed:={}'), ['liste:=[]', 'embed:={}']);
    assert.deepStrictEqual(decouper('message={pseudo} arrive'), ['message={pseudo}', 'arrive'], 'sans « := », une accolade reste un caractère');
    assert.throws(() => decouper('embed:={"titre": "pas fermé"'), /embed.*ne se referme pas.*accolade/);
    assert.throws(() => decouper('liste:=[{"a": 1}'), /liste.*crochet/);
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
    assert.ok(devant.sortie.includes(`Shardtown CLI v${version}`), devant.sortie);
    assert.match(devant.sortie, /pixelune · premium/);
    assert.ok(devant.sortie.includes(new URL(faux.SITE).host));
    // La ligne validée reste, le cadre de l'invite s'en va avec la session.
    assert.match(devant.sortie, /❯ quitter$/);
    assert.doesNotMatch(devant.sortie, /Tab complète|─/);
    assert.strictEqual(devant.site.appels.some(a => a.methode !== 'GET'), false);
    // Même devant un terminal, --json et --aide gardent leur sens.
    assert.strictEqual((await session([], { argv: ['--json'], terminal: true })).brut.trim(), AIDE);
    assert.strictEqual((await session([], { argv: ['--aide'], terminal: true })).brut.trim(), AIDE);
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

/**
 * Une session ouverte devant un faux terminal, où l'on tape touche à touche.
 * `jusqua` attend que l'écran montre ce qu'on attend : la complétion lit le site.
 */
async function devantUnTerminal({ site = faux.creer(), env = {}, colonnes = 100, recuperer = site.recuperer } = {}) {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'shardtown-session-'));
    const fichier = path.join(dossier, 'config.json');
    fs.writeFileSync(fichier, JSON.stringify({ sites: { [faux.SITE]: { jeton: 'jr_bon' } } }));
    const entree = Object.assign(new PassThrough(), { isTTY: true });
    const term = fauxTerminal.creer({ colonnes });
    const fini = lancer([], {
        env: { SHARDTOWN_CONFIG: fichier, SHARDTOWN_SITE: faux.SITE, ...env },
        sortie: term.flux, erreurs: term.flux, entree, recuperer, ouvrirLaPage: () => false,
    });
    const vu = (quoi, lu) => (quoi instanceof RegExp ? quoi.test(lu()) : lu().includes(quoi));
    const jusqua = async (quoi, lu = term.ecran) => {
        for (let i = 0; i < 400 && !vu(quoi, lu); i++) await new Promise(fin => setTimeout(fin, 5));
        assert.ok(vu(quoi, lu), `attendu ${quoi}, à l'écran :\n${term.ecran()}`);
    };
    return {
        site, term, entree, jusqua,
        /** Tape un morceau, puis une touche seule : collée au reste, Tab serait prise pour du texte collé. */
        taper: async (morceau, touche = '') => {
            entree.write(morceau);
            await new Promise(fin => setImmediate(fin));
            if (touche) entree.write(touche);
        },
        /** Ce qui est tapé dans l'invite, jusqu'au curseur. */
        saisi: quoi => jusqua(quoi, term.saisie),
        quitter: async () => {
            entree.write('quitter\n');
            try {
                return await fini;
            } finally {
                fs.rmSync(dossier, { recursive: true, force: true });
            }
        },
    };
}

const PIED = 'Lumen › Mon serveur · Tab complète · aide · quitter';

test('la session habillée : l\'en-tête, l\'invite dans son cadre, le pied', async () => {
    const s = await devantUnTerminal({ colonnes: 60 });
    await s.jusqua(PIED);
    const lignes = s.term.ecran().split('\n');
    // Le logo sur sept rangées, et à sa droite, à mi-hauteur, le nom, le compte, le site.
    const droite = ['', '', `   Shardtown CLI v${version}`, '   pixelune · premium', `   ${new URL(faux.SITE).host}`, '', ''];
    lignes.slice(1, 8).forEach((l, i) => {
        assert.match(l.slice(0, 16), /^ [ ▀▄█▌▐▖▗▘▝▚▞▙▛▜▟]{1,15}$/, l);
        assert.strictEqual(l.slice(16), droite[i]);
    });
    assert.strictEqual(lignes[8], '');
    // Le cadre : un filet, l'invite et son exemple, un filet, le pied. Rien dessous.
    const filet = '─'.repeat(59);
    assert.deepStrictEqual(lignes.slice(-4), [filet, '❯ Essayez « modules »', filet, `  ${PIED}`]);
    // Le curseur attend juste après le signe : l'exemple n'est pas de la saisie.
    assert.strictEqual(s.term.saisie(), '❯ ');

    // Dès qu'on tape, l'exemple s'efface et le pied dit ce que Tab compléterait.
    await s.taper('reg');
    await s.jusqua(/\n {2}reglages {3}regler$/);
    assert.ok(s.term.ecran().includes('\n❯ reg\n'));
    assert.doesNotMatch(s.term.ecran(), /Essayez/);

    // Ctrl+C vide la ligne, sans quitter : l'exemple et le pied reviennent.
    await s.taper('\x03');
    await s.jusqua(new RegExp(`❯ Essayez « modules »\\n─+\\n {2}${PIED}$`));

    // Entrée : la commande reste à l'écran, sa réponse dessous, puis un cadre neuf.
    await s.taper('bots\n');
    await s.jusqua(new RegExp(`\\n❯ bots\\n[^]*7\\s+Lumen\\s+en ligne[^]*\\n\\n─+\\n❯ Essayez « modules »\\n─+\\n {2}${PIED}$`));
    // Un seul cadre à l'écran : l'ancien a été retiré, pas recouvert.
    assert.strictEqual(s.term.ecran().match(/Tab complète/g).length, 1);

    // Un refus se lit en rouge, et l'invite revient.
    await s.taper('supprimer bot\n');
    await s.jusqua(/Commande inconnue : supprimer[^]*Tab complète/);
    assert.match(s.term.brut(), /\x1b\[31mCommande inconnue : supprimer/); // eslint-disable-line no-control-regex

    // « effacer » vide l'écran et repose l'en-tête.
    await s.taper('effacer\n');
    await s.jusqua(new RegExp(`^\\n +[▗▄█]+\\n[^]*Shardtown CLI v[^]*${PIED}$`));
    assert.doesNotMatch(s.term.ecran(), /Commande inconnue|❯ bots/);

    assert.strictEqual(await s.quitter(), 0);
    assert.doesNotMatch(s.term.ecran(), /Tab complète/);
    // Rien n'a été écrit sur le site de tout cela.
    assert.deepStrictEqual(s.site.appels.filter(a => a.methode !== 'GET'), []);
});

test('la session habillée : une saisie plus longue que l\'écran garde son cadre', async () => {
    const s = await devantUnTerminal({ colonnes: 40 });
    await s.jusqua('Lumen › Mon serveur');
    const longue = 'regler bienvenue message="Bienvenue parmi nous, {membre}, sur ce serveur"';
    await s.taper(longue);
    await s.jusqua(/sur ce serveur"\n─+\n {2}Lumen › Mon serveur$/);
    // Collée d'un bloc, la saisie tient sur deux rangées : le filet et le pied restent sous elle.
    const lignes = s.term.ecran().split('\n');
    assert.strictEqual(lignes.at(-4) + lignes.at(-3), `❯ ${longue}`);
    assert.strictEqual(lignes.at(-2), '─'.repeat(39));
    await s.taper(' --essai\n');
    await s.jusqua(/message\s+=\s+Bienvenue parmi nous[^]*Essayez « modules »\n─+\n {2}Lumen › Mon serveur$/);
    // Après la réponse, il ne reste qu'un cadre : celui de la saisie longue est parti en entier.
    assert.strictEqual(s.term.ecran().match(/^─+$/gm).length, 2);
    assert.strictEqual(s.site.config[faux.SERVEUR].bienvenue, undefined);
    assert.strictEqual(await s.quitter(), 0);
});

test('la session habillée : un encadré collé nu derrière « := » est pris tel quel', async () => {
    const s = await devantUnTerminal({ colonnes: 120 });
    await s.jusqua('Lumen › Mon serveur');
    await s.taper('regler bienvenue embed:={"titre": "Salut {pseudo}", "couleur": "#2b5cff"}');
    await s.taper('\n');
    await s.jusqua(/Enregistré[^]*embed\s+=\s+\{"titre":"Salut \{pseudo\}","couleur":"#2b5cff"\}[^]*Essayez « modules »/);
    assert.deepStrictEqual(s.site.config[faux.SERVEUR].bienvenue.embed, { titre: 'Salut {pseudo}', couleur: '#2b5cff' });
    // Un JSON resté ouvert : dit par son nom, en rouge, un blanc dessous, et rien n'est envoyé.
    const appels = s.site.appels.length;
    await s.taper('regler bienvenue embed:={"titre": "pas fermé"\n');
    await s.jusqua(/\nLe JSON de « embed » ne se referme pas : il manque une accolade \}\.\n\n─+\n❯ Essayez/);
    assert.match(s.term.brut(), /\x1b\[31mLe JSON de « embed »/); // eslint-disable-line no-control-regex
    assert.strictEqual(s.site.appels.length, appels);
    assert.strictEqual(await s.quitter(), 0);
});

test('la session habillée : sans couleur quand on n\'en veut pas, et avec un signe que toute police connaît', async () => {
    const couleur = /\x1b\[[0-9;]*m/; // eslint-disable-line no-control-regex
    const avec = await session(['quitter'], { argv: [], terminal: true });
    assert.match(avec.brut, couleur);
    for (const env of [{ NO_COLOR: '1' }, { TERM: 'dumb' }]) {
        const sans = await session(['supprimer bot', 'quitter'], { argv: [], terminal: true, env });
        assert.doesNotMatch(sans.brut, couleur);
        assert.match(sans.sortie, /Commande inconnue : supprimer/);
        // Le logo reste, dans la couleur du texte.
        assert.match(sans.sortie, new RegExp(`█+.* {3}Shardtown CLI v${version.replaceAll('.', '\\.')}\\n.* {3}pixelune · premium\\n`));
    }
});

test('la session : Tab complète les commandes, les modules, les réglages et les salons', async () => {
    const s = await devantUnTerminal();
    await s.jusqua(PIED);
    await s.taper('regle', '\t');
    await s.saisi(/^❯ regler $/);
    // Au pied, les modules qu'on peut régler.
    await s.jusqua(/\n {2}bienvenue {3}tickets$/);
    await s.taper('bie', '\t');
    await s.saisi(/^❯ regler bienvenue $/);
    await s.jusqua(/\n {2}salonId= {3}forme= {3}message= {3}embed=$/);
    await s.taper('sal', '\t');
    await s.saisi(/^❯ regler bienvenue salonId=$/);
    // Après « = », le pied dit ce que le réglage accepte.
    await s.jusqua(/\n {2}salonId : un salon/);
    await s.taper('#acc', '\t');
    await s.saisi(/^❯ regler bienvenue salonId=#accueil $/);
    // Un choix : ses valeurs se lisent au pied et se complètent.
    await s.taper('forme=');
    await s.jusqua(/\n {2}carte {3}encadre$/);
    await s.taper('c', '\t');
    await s.saisi(/^❯ regler bienvenue salonId=#accueil forme=carte $/);
    await s.taper('--es', '\t');
    await s.saisi(/^❯ regler bienvenue salonId=#accueil forme=carte --essai $/);
    // Plusieurs propositions : Tab avance jusqu'à ce qu'elles ont en commun, sans rien imprimer par-dessus.
    await s.taper('\x15');
    await s.saisi(/^❯ $/);
    await s.taper('re', '\t');
    await s.saisi(/^❯ regl$/);
    await s.taper('\x15regler bienvenue salonId=#accueil forme=carte --essai\n');
    await s.jusqua(/salonId\s+=\s+#accueil \(333333333333333333\)/);
    // « --essai » : relu, pas enregistré.
    assert.strictEqual(s.site.config[faux.SERVEUR].bienvenue, undefined);
    assert.strictEqual(await s.quitter(), 0);
});

test('une version plus récente : la session le dit, sans jamais en dépendre', async () => {
    assert.strictEqual(depasse('0.3.0', '0.2.9'), true);
    assert.strictEqual(depasse('0.10.0', '0.9.9'), true);
    assert.strictEqual(depasse('1.0.0', '0.99.99'), true);
    assert.strictEqual(depasse('0.2.1', '0.2.1'), false);
    assert.strictEqual(depasse('0.2.0', '0.2.1'), false);

    const npm = (reponse, vus = []) => async (adresse, init) => {
        vus.push({ adresse, init });
        return typeof reponse === 'function' ? reponse(init) : reponse;
    };
    const dit = v => new Response(JSON.stringify({ version: v }), { status: 200, headers: { 'content-type': 'application/json' } });
    const vus = [];
    assert.strictEqual(await plusRecente({ recuperer: npm(dit('99.0.0'), vus) }), '99.0.0');
    // Une seule adresse, celle du paquet sur npm, et rien du compte n'y part.
    assert.strictEqual(vus.length, 1);
    assert.strictEqual(vus[0].adresse, 'https://registry.npmjs.org/@shardtown%2fcli/latest');
    assert.deepStrictEqual(Object.keys(vus[0].init.headers), ['Accept']);
    // La même, une plus ancienne, une réponse de travers, une panne, une lenteur : rien à dire.
    assert.strictEqual(await plusRecente({ recuperer: npm(dit(version)) }), null);
    assert.strictEqual(await plusRecente({ recuperer: npm(dit('0.0.1')) }), null);
    assert.strictEqual(await plusRecente({ recuperer: npm(dit('99.0.0\x1b[2J')) }), null);
    assert.strictEqual(await plusRecente({ recuperer: npm(new Response('non', { status: 500 })) }), null);
    assert.strictEqual(await plusRecente({ recuperer: npm(() => { throw new Error('pas de réseau'); }) }), null);
    const lente = init => new Promise((_, rejet) => init.signal.addEventListener('abort', () => rejet(init.signal.reason)));
    // Le délai ne retient pas le programme à lui seul : ici, c'est cette garde qui attend.
    const garde = setTimeout(() => {}, 5000);
    const debut = Date.now();
    assert.strictEqual(await plusRecente({ recuperer: npm(lente), delai: 30 }), null);
    assert.ok(Date.now() - debut < 1000);
    clearTimeout(garde);

    // Dans la session : une ligne sous l'en-tête, et la commande pour l'avoir.
    const site = faux.creer();
    const avecNpm = reponse => (adresse, init) => (String(adresse).startsWith('https://registry.npmjs.org/') ? npm(reponse)(adresse, init) : site.recuperer(adresse, init));
    const s = await devantUnTerminal({ site, recuperer: avecNpm(dit('99.0.0')) });
    await s.jusqua(PIED);
    assert.match(s.term.ecran(), /La version 99\.0\.0 est sortie\. Pour l'avoir : npm install -g @shardtown\/cli@latest/);
    assert.strictEqual(await s.quitter(), 0);

    // npm en panne : la session s'ouvre pareil, sans la ligne.
    const panne = await devantUnTerminal({ recuperer: avecNpm(() => { throw new Error('pas de réseau'); }) });
    await panne.jusqua(PIED);
    assert.doesNotMatch(panne.term.ecran(), /est sortie/);
    assert.strictEqual(await panne.quitter(), 0);

    // Qui ne veut pas de cette demande la coupe ; et lue par un programme, la session ne la fait jamais.
    const versNpm = r => r.site.appels.filter(a => a.origine !== faux.SITE);
    assert.strictEqual(versNpm(await session(['quitter'], { argv: [], terminal: true })).length, 1);
    assert.strictEqual(versNpm(await session(['quitter'], { argv: [], terminal: true })).every(a => a.jeton === null), true);
    assert.strictEqual(versNpm(await session(['quitter'], { argv: [], terminal: true, env: { SHARDTOWN_SANS_NOUVELLES: '1' } })).length, 0);
    assert.strictEqual(versNpm(await session(['bots'])).length, 0);
});
