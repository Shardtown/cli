'use strict';

/**
 * Un faux terminal pour les tests : il reçoit ce que la session écrit, codes
 * de déplacement compris, et rend ce qu'une personne verrait à l'écran.
 *
 * Il ne sait que ce dont la session et readline se servent : le texte, les
 * retours, les déplacements du curseur, l'effacement d'une ligne ou de la
 * suite de l'écran. Les couleurs sont lues et oubliées.
 */

const { PassThrough } = require('node:stream');

function creer({ colonnes = 80 } = {}) {
    let lignes = [[]];
    let x = 0;
    let y = 0;
    let brut = '';
    const flux = Object.assign(new PassThrough(), { isTTY: true, columns: colonnes });

    const rangee = () => (lignes[y] ??= []);
    const descendre = (n = 1) => {
        y += n;
        while (lignes.length <= y) lignes.push([]);
    };

    function poser(c) {
        // Le passage à la ligne attend le caractère suivant, comme dans un vrai terminal.
        if (x >= colonnes) {
            x = 0;
            descendre();
        }
        const l = rangee();
        while (l.length < x) l.push(' ');
        l[x++] = c;
    }

    function ordre(args, lettre) {
        const n = parseInt(args, 10) || 0;
        if (lettre === 'A') y = Math.max(0, y - (n || 1));
        else if (lettre === 'B') descendre(n || 1);
        else if (lettre === 'C') x = Math.min(colonnes - 1, x + (n || 1));
        else if (lettre === 'D') x = Math.max(0, x - (n || 1));
        else if (lettre === 'G') x = Math.max(0, (n || 1) - 1);
        else if (lettre === 'H') [x, y] = [0, 0];
        else if (lettre === 'K') {
            if (n === 2) lignes[y] = [];
            else rangee().length = Math.min(rangee().length, x);
        } else if (lettre === 'J') {
            if (n === 2 || n === 3) lignes = [[]];
            else {
                rangee().length = Math.min(rangee().length, x);
                lignes.length = y + 1;
            }
        }
        // « m » : une couleur. Rien à retenir.
    }

    function ecrire(texte) {
        brut += texte;
        for (let i = 0; i < texte.length; i++) {
            const c = texte[i];
            if (c === '\x1b' && texte[i + 1] === '[') {
                const fin = /[A-Za-z]/.exec(texte.slice(i + 2));
                if (!fin) break;
                ordre(texte.slice(i + 2, i + 2 + fin.index), fin[0]);
                i += 2 + fin.index;
            } else if (c === '\r') x = 0;
            else if (c === '\n') {
                // Un vrai terminal ramène aussi le curseur au bord : le système s'en charge.
                x = 0;
                descendre();
            } else if (c === '\b') x = Math.max(0, x - 1);
            else if (c >= ' ') poser(c);
        }
    }
    flux.on('data', morceau => ecrire(String(morceau)));

    return {
        flux,
        /** Ce qui est à l'écran, ligne à ligne, sans les blancs de fin. */
        ecran: () => lignes.map(l => l.join('').trimEnd()).join('\n').trimEnd(),
        /** La rangée où se trouve le curseur, et ce qui est écrit avant lui. */
        saisie: () => (lignes[y] || []).join('').slice(0, x),
        /** Tout ce qui a été écrit, codes compris. */
        brut: () => brut,
    };
}

module.exports = { creer };
