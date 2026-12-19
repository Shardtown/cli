'use strict';

/**
 * Ce que la session dessine dans un terminal : son en-tête et son logo, le
 * cadre de l'invite, la ligne du pied, les couleurs.
 *
 * Tout ici rend du texte et rien d'autre : aucune écriture, aucune lecture.
 * C'est `session.js` qui pose ces textes à l'écran, et qui s'en passe
 * entièrement quand personne n'est devant (un tube, un script, un assistant).
 */

const { version } = require('../package.json');
const logo = require('./logo');

/** Le bleu de Shardtown, et le même en plus clair, qui se lit sur fond sombre. */
const BLEU = [43, 92, 255];
const BLEU_CLAIR = [122, 152, 255];

const EXEMPLE = 'Essayez « modules »';

/**
 * Les couleurs, ou rien du tout. `vraies` : le terminal sait les 16 millions
 * de couleurs ; sinon on prend les plus proches parmi ses 256.
 */
function teintes({ actives = true, vraies = false } = {}) {
    const de = code => texte => (actives ? `\x1b[${code}m${texte}\x1b[0m` : String(texte));
    const rvb = ([r, v, b], proche) => de(vraies ? `38;2;${r};${v};${b}` : `38;5;${proche}`);
    return {
        bleu: rvb(BLEU, 27),
        clair: rvb(BLEU_CLAIR, 111),
        gris: de('90'),
        gras: de('1'),
        rouge: de('31'),
    };
}

/** Les réglages de couleur que l'environnement demande. */
function teintesDe(env = {}, actives = true) {
    return teintes({
        // NO_COLOR : la convention de qui ne veut aucune couleur (no-color.org).
        actives: actives && !env.NO_COLOR && env.TERM !== 'dumb',
        vraies: /truecolor|24bit/i.test(env.COLORTERM || '') || !!env.WT_SESSION,
    });
}

/** Faux dans l'ancienne console de Windows, dont la police n'a ni « ❯ » ni les quarts de bloc. */
const policeComplete = (env = {}, plateforme = process.platform) => plateforme !== 'win32' || !!(env.WT_SESSION || env.TERM_PROGRAM);

/** Le signe de l'invite. */
const signe = (env, plateforme) => (policeComplete(env, plateforme) ? '❯' : '>');

/** Coupe un texte à `n` caractères, avec des points de suspension. */
function couper(texte, n) {
    const lettres = [...String(texte)];
    if (n <= 0) return '';
    return lettres.length <= n ? lettres.join('') : `${lettres.slice(0, Math.max(0, n - 1)).join('')}…`;
}

/** L'adresse du site, sans son « https:// ». */
const hote = site => String(site || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');

/**
 * L'en-tête : la marque de Shardtown (`logo.js`, tirée du vrai logo), et à sa
 * droite, à mi-hauteur, le nom, le compte, le site. `simple` : la marque en
 * demi-cases, pour l'ancienne console de Windows.
 */
function entete({ compte, formule, site, t = teintes({ actives: false }), simple = false }) {
    const droite = [
        `${t.gras('Shardtown CLI')} ${t.gris(`v${version}`)}`,
        t.gris([compte, formule].filter(Boolean).join(' · ')),
        t.gris(hote(site)),
    ];
    const marque = simple ? logo.DEMIS : logo.QUARTS;
    const avant = Math.floor((marque.length - droite.length) / 2);
    // Sans texte à sa droite, une rangée s'arrête à son dernier bloc : pas de blancs en fin de ligne.
    return marque.map((l, i) => (droite[i - avant] ? ` ${t.bleu(l)}   ${droite[i - avant]}` : ` ${t.bleu(l.trimEnd())}`)).join('\n');
}

/** Un filet sur la largeur du terminal, moins une colonne : la dernière fait passer certains à la ligne. */
const filet = (largeur, t = teintes({ actives: false })) => t.gris('─'.repeat(Math.max(1, largeur - 1)));

/** Le bot et le serveur que la session règle, en quelques mots. */
function cibleDite({ bot, serveur } = {}) {
    if (!bot) return 'aucun bot choisi';
    const nom = x => x.nom || String(x.id);
    return serveur ? `${nom(bot)} › ${nom(serveur)}` : `${nom(bot)} › aucun serveur choisi`;
}

/**
 * La ligne sous l'invite. Pendant qu'on tape, ce que Tab compléterait ;
 * sinon, le bot et le serveur visés, et les trois gestes à connaître.
 */
function pied({ cible, indices = [], largeur = 80, t = teintes({ actives: false }) }) {
    const place = Math.max(1, largeur - 3);
    if (indices.length) return `  ${t.gris(couper(indices.join('   '), place))}`;
    const qui = couper(cibleDite(cible), place);
    const gestes = ' · Tab complète · aide · quitter';
    const reste = place - [...qui].length;
    return `  ${t.clair(qui)}${reste >= gestes.length ? t.gris(gestes) : ''}`;
}

module.exports = { teintes, teintesDe, signe, policeComplete, couper, entete, filet, pied, cibleDite, hote, EXEMPLE };
