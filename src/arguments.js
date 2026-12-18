'use strict';

/**
 * Lire ce qui suit `shardtown` : une commande, ce qu'on lui donne, ses options.
 *
 * Rien d'une bibliothèque : le paquet n'a aucune dépendance, pour que ce qu'on
 * installe soit ce qu'on peut relire ici, et rien d'autre.
 */

class ErreurDUsage extends Error {}

/** Les options qui portent une valeur, et celles qui se suffisent. */
const A_VALEUR = new Set(['bot', 'serveur', 'site', 'module', 'fichier']);
const SANS_VALEUR = new Set([
    'json', 'essai', 'aide', 'version', 'sans-attendre', 'sans-navigateur', 'frais', 'oublier',
]);

/** Les mêmes, dites en anglais ou en court : un assistant les tape souvent ainsi. */
const AUTRES_NOMS = {
    server: 'serveur',
    guild: 'serveur',
    file: 'fichier',
    'dry-run': 'essai',
    help: 'aide',
    h: 'aide',
    v: 'version',
    'no-wait': 'sans-attendre',
    'no-browser': 'sans-navigateur',
    fresh: 'frais',
    forget: 'oublier',
};

/**
 * `{ commande, donnes, options }`. Ce qui suit `--` n'est plus lu comme une
 * option : c'est ainsi qu'on donne une valeur qui commence par un tiret.
 */
function lire(argv) {
    const donnes = [];
    const options = {};
    let fini = false;
    for (let i = 0; i < argv.length; i++) {
        const mot = String(argv[i]);
        if (fini || mot === '-' || !mot.startsWith('-')) {
            donnes.push(mot);
            continue;
        }
        if (mot === '--') {
            fini = true;
            continue;
        }
        const egal = mot.startsWith('--') ? mot.indexOf('=') : -1;
        const brut = mot.replace(/^--?/, '').slice(0, egal === -1 ? undefined : egal - 2);
        const nom = AUTRES_NOMS[brut] || brut;
        if (A_VALEUR.has(nom)) {
            const valeur = egal === -1 ? argv[++i] : mot.slice(egal + 1);
            if (valeur === undefined) throw new ErreurDUsage(`L'option --${nom} attend une valeur.`);
            options[nom] = String(valeur);
        } else if (SANS_VALEUR.has(nom)) {
            const dit = egal === -1 ? 'oui' : mot.slice(egal + 1).toLowerCase();
            options[nom] = !['non', 'false', '0', 'no'].includes(dit);
        } else {
            throw new ErreurDUsage(`Option inconnue : ${mot}. « shardtown aide » liste les commandes et leurs options.`);
        }
    }
    const [commande = null, ...reste] = donnes;
    return { commande, donnes: reste, options };
}

module.exports = { lire, ErreurDUsage, A_VALEUR, SANS_VALEUR, AUTRES_NOMS };
