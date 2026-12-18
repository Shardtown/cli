'use strict';

/**
 * Ce que la ligne de commande garde d'une fois sur l'autre : la connexion, et
 * le bot et le serveur qu'on a choisis par défaut.
 *
 * Un seul fichier, lisible par son seul propriétaire. La connexion est rangée
 * sous l'adresse du site qui l'a donnée : un jeton ne part jamais vers une
 * autre adresse que la sienne, même si `--site` en nomme une.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SITE = 'https://shardtwn.fr';

/** L'adresse du site, sans chemin ni barre finale. En clair seulement sur sa propre machine. */
function siteLu(brut) {
    let lue;
    try {
        lue = new URL(String(brut || SITE).trim());
    } catch {
        throw new Error(`Adresse du site illisible : ${brut}. Exemple : ${SITE}`);
    }
    const locale = ['localhost', '127.0.0.1', '[::1]'].includes(lue.hostname);
    if (lue.protocol !== 'https:' && !(lue.protocol === 'http:' && locale)) {
        throw new Error(`L'adresse du site doit être en https:// : ${brut}`);
    }
    return lue.origin;
}

/** Où vit le fichier : `SHARDTOWN_CONFIG`, sinon le dossier de configuration du système. */
function chemin(env = process.env) {
    if (env.SHARDTOWN_CONFIG) return path.resolve(env.SHARDTOWN_CONFIG);
    const dossier = process.platform === 'win32' && env.APPDATA
        ? env.APPDATA
        : env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    return path.join(dossier, 'shardtown', 'config.json');
}

function ouvrir({ env = process.env } = {}) {
    const fichier = chemin(env);

    function lire() {
        try {
            const lu = JSON.parse(fs.readFileSync(fichier, 'utf8'));
            return lu && typeof lu === 'object' && !Array.isArray(lu) ? lu : {};
        } catch {
            return {};
        }
    }

    function ecrire(contenu) {
        fs.mkdirSync(path.dirname(fichier), { recursive: true, mode: 0o700 });
        // Écrit à côté puis renommé : un terminal fermé au mauvais moment ne
        // laisse pas un fichier à moitié écrit, donc une connexion perdue.
        const provisoire = `${fichier}.${process.pid}.tmp`;
        fs.writeFileSync(provisoire, `${JSON.stringify(contenu, null, 2)}\n`, { mode: 0o600 });
        fs.renameSync(provisoire, fichier);
        try {
            fs.chmodSync(fichier, 0o600);
        } catch { /* Windows n'a pas ces droits-là */ }
    }

    /** Ce qu'on sait d'un site : `{ jeton, pseudo, bot, serveur, demande }`. */
    function duSite(site) {
        const s = lire().sites?.[site];
        return s && typeof s === 'object' ? s : {};
    }

    /** Change ce qu'on sait d'un site. Une valeur `undefined` ou `null` retire la clé. */
    function noter(site, changements) {
        const tout = lire();
        const sites = tout.sites && typeof tout.sites === 'object' ? tout.sites : {};
        const suite = { ...(sites[site] || {}) };
        for (const [cle, valeur] of Object.entries(changements)) {
            if (valeur === undefined || valeur === null) delete suite[cle];
            else suite[cle] = valeur;
        }
        ecrire({ ...tout, sites: { ...sites, [site]: suite } });
    }

    return { fichier, duSite, noter };
}

module.exports = { ouvrir, chemin, siteLu, SITE };
