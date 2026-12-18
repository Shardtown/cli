'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const args = require('../src/arguments');
const valeurs = require('../src/valeurs');
const rangement = require('../src/rangement');
const { Refus } = require('../src/actions');
const { CATALOGUE } = require('./fauxSite');

test('une commande, ce qu\'on lui donne, ses options', () => {
    assert.deepStrictEqual(
        args.lire(['regler', 'bienvenue', 'salonId=#accueil', '--essai', '--bot', 'Lumen', '--serveur=123']),
        { commande: 'regler', donnes: ['bienvenue', 'salonId=#accueil'], options: { essai: true, bot: 'Lumen', serveur: '123' } },
    );
});

test('les options se disent aussi en anglais', () => {
    const lu = args.lire(['set', 'x', '--dry-run', '--server', 'A', '--no-wait', '-h']);
    assert.deepStrictEqual(lu.options, { essai: true, serveur: 'A', 'sans-attendre': true, aide: true });
});

test('une option inconnue est refusée plutôt qu\'ignorée', () => {
    // « --force » avalé en silence laisserait croire qu'il a compté.
    assert.throws(() => args.lire(['regler', '--force']), args.ErreurDUsage);
    assert.throws(() => args.lire(['bots', '--bot']), /attend une valeur/);
});

test('après « -- », plus rien n\'est une option', () => {
    assert.deepStrictEqual(args.lire(['regler', 'm', '--', '--x=1']).donnes, ['m', '--x=1']);
});

test('une valeur simple part en texte, telle qu\'on l\'a tapée', () => {
    const fiche = CATALOGUE.bienvenue;
    assert.deepStrictEqual(
        valeurs.lire(['salonId=#accueil', 'forme=encadre', 'salonId2='], { fiche }),
        { salonId: '#accueil', forme: 'encadre', salonId2: '' },
    );
});

test('un signe égal dans la valeur reste dans la valeur', () => {
    assert.deepStrictEqual(valeurs.lire(['message=a=b'], { fiche: CATALOGUE.bienvenue }), { message: 'a=b' });
});

test('« \\n » tapé dans un message devient un retour à la ligne, et nulle part ailleurs', () => {
    const lu = valeurs.lire(['message=Bonjour\\nà toi', 'forme=a\\nb'], { fiche: CATALOGUE.bienvenue });
    assert.strictEqual(lu.message, 'Bonjour\nà toi');
    assert.strictEqual(lu.forme, 'a\\nb');
});

test('une liste et un encadré se lisent en JSON, d\'après le catalogue', () => {
    assert.deepStrictEqual(
        valeurs.lire(['motifs=[{"nom":"Aide"}]', 'roleId=@Membre'], { fiche: CATALOGUE.tickets }),
        { motifs: [{ nom: 'Aide' }], roleId: '@Membre' },
    );
    assert.deepStrictEqual(valeurs.lire(['embed={"titre":"Salut"}'], { fiche: CATALOGUE.bienvenue }), { embed: { titre: 'Salut' } });
    assert.deepStrictEqual(valeurs.lire(['motifs='], { fiche: CATALOGUE.tickets }), { motifs: [] });
});

test('une liste mal écrite est refusée avec la forme attendue', () => {
    assert.throws(
        () => valeurs.lire(['motifs=Aide, Achat'], { fiche: CATALOGUE.tickets }),
        e => e instanceof Refus && e.code === 'usage' && /\[\{"nom":"…"\}\]/.test(e.message),
    );
});

test('« := » envoie du JSON tel quel, null compris', () => {
    assert.deepStrictEqual(
        valeurs.lire(['forme:=null', 'message:="texte"', 'x:=3'], { fiche: CATALOGUE.bienvenue }),
        { forme: null, message: 'texte', x: 3 },
    );
});

test('un fichier donne un objet, que les mots complètent', () => {
    assert.deepStrictEqual(
        valeurs.lire(['forme=carte'], { fiche: CATALOGUE.bienvenue, duFichier: '{"message":"Salut"}' }),
        { message: 'Salut', forme: 'carte' },
    );
    assert.throws(() => valeurs.lire([], { duFichier: '[1]' }), Refus);
    assert.throws(() => valeurs.lire([], { duFichier: '{' }), Refus);
});

test('un mot sans « = », un nom vide, un réglage donné deux fois : refusés', () => {
    assert.throws(() => valeurs.lire(['salonId'], {}), Refus);
    assert.throws(() => valeurs.lire(['=x'], {}), Refus);
    assert.throws(() => valeurs.lire(['a=1', 'a=2'], {}), /deux fois/);
});

test('le site se donne en https, sauf sur sa propre machine', () => {
    assert.strictEqual(rangement.siteLu(undefined), 'https://shardtwn.fr');
    assert.strictEqual(rangement.siteLu('https://shardtwn.fr/cli/'), 'https://shardtwn.fr');
    assert.strictEqual(rangement.siteLu('http://localhost:3055'), 'http://localhost:3055');
    // En clair, le jeton se lirait sur le réseau.
    assert.throws(() => rangement.siteLu('http://shardtwn.fr'), /https/);
    assert.throws(() => rangement.siteLu('pas une adresse'), /illisible/);
});

test('la connexion se range sous son site, dans un fichier à soi seul', () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'shardtown-cli-'));
    try {
        const fichier = path.join(dossier, 'sous', 'config.json');
        const r = rangement.ouvrir({ env: { SHARDTOWN_CONFIG: fichier } });
        assert.deepStrictEqual(r.duSite('https://a.essai'), {});
        r.noter('https://a.essai', { jeton: 'jr_a', pseudo: 'pixelune' });
        r.noter('https://b.essai', { jeton: 'jr_b' });
        r.noter('https://a.essai', { pseudo: null, bot: { id: 7, nom: 'Lumen' } });
        assert.deepStrictEqual(r.duSite('https://a.essai'), { jeton: 'jr_a', bot: { id: 7, nom: 'Lumen' } });
        assert.deepStrictEqual(r.duSite('https://b.essai'), { jeton: 'jr_b' });
        if (process.platform !== 'win32') {
            assert.strictEqual(fs.statSync(fichier).mode & 0o777, 0o600, 'le fichier est lisible par d\'autres');
        }
        assert.deepStrictEqual(fs.readdirSync(path.dirname(fichier)), ['config.json'], 'un fichier provisoire est resté');
    } finally {
        fs.rmSync(dossier, { recursive: true, force: true });
    }
});

test('un fichier abîmé ne casse rien : on repart de zéro', () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'shardtown-cli-'));
    try {
        const fichier = path.join(dossier, 'config.json');
        fs.writeFileSync(fichier, '{ pas du json');
        const r = rangement.ouvrir({ env: { SHARDTOWN_CONFIG: fichier } });
        assert.deepStrictEqual(r.duSite('https://a.essai'), {});
        r.noter('https://a.essai', { jeton: 'x' });
        assert.strictEqual(r.duSite('https://a.essai').jeton, 'x');
    } finally {
        fs.rmSync(dossier, { recursive: true, force: true });
    }
});
