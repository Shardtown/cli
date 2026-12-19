'use strict';

const test = require('node:test');
const assert = require('node:assert');

const ecran = require('../src/ecran');
const logo = require('../src/logo');
const { version } = require('../package.json');

/** La largeur d'un texte à l'écran, couleurs retirées. */
const nu = texte => texte.replace(/\x1b\[[0-9;]*m/g, ''); // eslint-disable-line no-control-regex
const large = texte => [...nu(texte)].length;

test('les couleurs : celles du terminal, ou aucune', () => {
    const vraies = ecran.teintes({ vraies: true });
    assert.strictEqual(vraies.bleu('x'), '\x1b[38;2;43;92;255mx\x1b[0m');
    // Sans les 16 millions de couleurs, la plus proche parmi 256.
    assert.strictEqual(ecran.teintes().bleu('x'), '\x1b[38;5;27mx\x1b[0m');
    assert.strictEqual(ecran.teintes().rouge('x'), '\x1b[31mx\x1b[0m');
    const aucune = ecran.teintes({ actives: false });
    for (const nom of ['bleu', 'clair', 'gris', 'gras', 'rouge']) assert.strictEqual(aucune[nom]('x'), 'x');

    // Ce que l'environnement demande.
    assert.strictEqual(ecran.teintesDe({ NO_COLOR: '1' }).bleu('x'), 'x');
    assert.strictEqual(ecran.teintesDe({ TERM: 'dumb' }).bleu('x'), 'x');
    assert.strictEqual(ecran.teintesDe({}, false).bleu('x'), 'x');
    assert.match(ecran.teintesDe({ COLORTERM: 'truecolor' }).bleu('x'), /38;2;/);
    assert.match(ecran.teintesDe({ WT_SESSION: 'abc' }).bleu('x'), /38;2;/);
    assert.match(ecran.teintesDe({ TERM: 'xterm-256color' }).bleu('x'), /38;5;/);
});

test('l\'ancienne console de Windows reçoit un signe que sa police connaît', () => {
    assert.strictEqual(ecran.signe({}, 'linux'), '❯');
    assert.strictEqual(ecran.signe({}, 'darwin'), '❯');
    assert.strictEqual(ecran.signe({}, 'win32'), '>');
    assert.strictEqual(ecran.signe({ WT_SESSION: 'abc' }, 'win32'), '❯');
    assert.strictEqual(ecran.signe({ TERM_PROGRAM: 'vscode' }, 'win32'), '❯');
});

test('le logo : la marque seule, tirée du vrai logo', () => {
    // Les deux versions tiennent dans la même place : l'en-tête ne bouge pas de l'une à l'autre.
    for (const marque of [logo.QUARTS, logo.DEMIS]) {
        assert.strictEqual(marque.length, 7);
        assert.deepStrictEqual(marque.map(l => [...l].length), Array(7).fill(15));
    }
    // Les demi-cases n'emploient que les blocs que toute police sait dessiner.
    assert.match(logo.DEMIS.join(''), /^[ ▀▄█]+$/);
    assert.match(logo.QUARTS.join(''), /^[ ▀▄█▌▐▖▗▘▝▚▞▙▛▜▟]+$/);
    for (const marque of [logo.QUARTS, logo.DEMIS]) {
        // La marque touche ses quatre bords : elle n'est pas perdue dans du vide.
        assert.ok(marque[0].trim() && marque[6].trim());
        assert.ok(marque.some(l => l[0] !== ' ') && marque.some(l => l[14] !== ' '));
        // Sa lame du haut pointe au milieu, celle de gauche part du bord, celle du bas descend à droite.
        assert.ok(marque[0].indexOf(marque[0].trim()) >= 5 && marque[0].trimEnd().length <= 10, marque[0]);
        assert.ok(marque[6].trimEnd().length >= 14, marque[6]);
        // Et le jour au milieu : un vide entouré de plein, sur une rangée du milieu.
        assert.ok(marque.slice(2, 6).some(l => /[^ ] +[^ ]/.test(l.trim())), marque.join('\n'));
    }
});

test('l\'en-tête : le logo, et à sa droite le nom, le compte, le site', () => {
    const lignes = ecran.entete({ compte: 'pixelune', formule: 'premium', site: 'https://shardtwn.fr/' }).split('\n');
    // Sept rangées de logo, le texte au milieu de sa hauteur.
    assert.strictEqual(lignes.length, 7);
    assert.deepStrictEqual(lignes.map(l => l.slice(0, 16).trimEnd()), logo.QUARTS.map(l => ` ${l}`.trimEnd()));
    assert.deepStrictEqual(lignes.map(l => l.slice(16)), ['', '', `   Shardtown CLI v${version}`, '   pixelune · premium', '   shardtwn.fr', '', '']);
    const simple = ecran.entete({ compte: 'pixelune', formule: 'premium', site: 'http://localhost:3000', simple: true }).split('\n');
    assert.deepStrictEqual(simple.map(l => l.slice(0, 16).trimEnd()), logo.DEMIS.map(l => ` ${l}`.trimEnd()));
    assert.strictEqual(simple[4].slice(16), '   localhost:3000');
    // Un compte dont on ne sait rien ne laisse pas de séparateur orphelin.
    assert.strictEqual(ecran.entete({ formule: 'premium', site: 'https://shardtwn.fr' }).split('\n')[3].slice(16), '   premium');
    // En couleur : la marque en bleu, et la même largeur à l'écran.
    const colore = ecran.entete({ compte: 'pixelune', formule: 'premium', site: 'https://shardtwn.fr', t: ecran.teintes({ vraies: true }) }).split('\n');
    assert.ok(colore.every(l => l.startsWith(' \x1b[38;2;43;92;255m')));
    assert.deepStrictEqual(colore.map(nu), lignes);
});

test('couper : jamais plus large que la place', () => {
    assert.strictEqual(ecran.couper('bonjour', 10), 'bonjour');
    assert.strictEqual(ecran.couper('bonjour', 7), 'bonjour');
    assert.strictEqual(ecran.couper('bonjour', 4), 'bon…');
    assert.strictEqual(ecran.couper('bonjour', 1), '…');
    assert.strictEqual(ecran.couper('bonjour', 0), '');
    assert.strictEqual(ecran.couper('bonjour', -3), '');
    // Un émoji compte pour un caractère, et n'est jamais coupé en deux.
    assert.strictEqual(ecran.couper('🎉🎉🎉🎉', 3), '🎉🎉…');
});

test('le filet et le pied tiennent dans la largeur du terminal', () => {
    assert.strictEqual(ecran.filet(10), '─────────');
    assert.strictEqual(ecran.filet(0), '─');
    const cible = { bot: { id: 7, nom: 'Lumen' }, serveur: { id: '1', nom: 'Mon serveur' } };
    assert.strictEqual(ecran.pied({ cible, largeur: 80 }), '  Lumen › Mon serveur · Tab complète · aide · quitter');
    // Trop étroit pour les gestes : la cible seule ; plus étroit encore : coupée.
    assert.strictEqual(ecran.pied({ cible, largeur: 30 }), '  Lumen › Mon serveur');
    assert.strictEqual(ecran.pied({ cible, largeur: 15 }), '  Lumen › Mon…');
    // Pendant qu'on tape : ce que Tab compléterait, à la place de la cible.
    assert.strictEqual(ecran.pied({ cible, indices: ['reglages', 'regler'], largeur: 80 }), '  reglages   regler');
    assert.strictEqual(ecran.pied({ cible, indices: ['reglages', 'regler'], largeur: 16 }), '  reglages   r…');
    for (const largeur of [1, 2, 5, 12, 20, 40, 53, 54, 80, 200]) {
        for (const indices of [[], ['bienvenue', 'tickets', 'moderation', 'niveaux']]) {
            const pied = ecran.pied({ cible, indices, largeur, t: ecran.teintes() });
            assert.ok(large(pied) <= Math.max(3, largeur - 1), `${largeur} : « ${nu(pied)} »`);
            assert.ok(large(ecran.filet(largeur)) <= Math.max(1, largeur - 1));
        }
    }
});

test('la cible se dit en quelques mots, même incomplète', () => {
    assert.strictEqual(ecran.cibleDite({}), 'aucun bot choisi');
    assert.strictEqual(ecran.cibleDite(), 'aucun bot choisi');
    assert.strictEqual(ecran.cibleDite({ bot: { id: 7, nom: 'Lumen' } }), 'Lumen › aucun serveur choisi');
    // Désignés par leur identifiant seul (SHARDTOWN_BOT) : l'identifiant tient lieu de nom.
    assert.strictEqual(ecran.cibleDite({ bot: { id: 7 }, serveur: { id: '111' } }), '7 › 111');
    assert.strictEqual(ecran.hote('https://shardtwn.fr/'), 'shardtwn.fr');
    assert.strictEqual(ecran.hote(undefined), '');
});
