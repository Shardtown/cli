'use strict';

/**
 * Lire « réglage=valeur » tel qu'on le tape, et en faire ce que le site attend.
 *
 * Trois façons de donner une valeur :
 *
 *   salonId=#accueil          un texte, lu par le site selon le type du réglage
 *   questions:='[{"…":"…"}]'  du JSON, tel quel (une liste, un encadré, null)
 *   --fichier valeurs.json    un objet JSON { "réglage": valeur }, d'un fichier
 *
 * `réglage=` vide le réglage ; `réglage:=null` le rend à sa valeur par défaut.
 *
 * Avec la forme simple, une liste ou un encadré s'écrit quand même en JSON :
 * le catalogue du module dit que c'en est un, et la valeur est lue ainsi. Dans
 * un message, « \n » tapé tel quel devient un retour à la ligne : c'est ce que
 * presque tous les shells laissent passer entre guillemets doubles.
 */

const { Refus } = require('./actions');

const estObjet = v => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * `{titre:Salut}` : du JSON arrivé sans ses guillemets. PowerShell les retire
 * en passant la ligne au programme, même entre apostrophes ; la personne a
 * bien écrit, et « JSON illisible » seul ne lui dit pas où chercher.
 */
const SANS_GUILLEMETS = /^\s*[{[]\s*(?:[{[]\s*)*(?!true|false|null)[^\s"{}[\]\d-]/;

function jsonLu(texte, cle, attendu) {
    try {
        return JSON.parse(texte);
    } catch {
        const piste = cle !== '--fichier' && SANS_GUILLEMETS.test(texte)
            ? ' Ses guillemets ne sont pas arrivés : certains terminaux, PowerShell en tête, les retirent. Mettez la valeur dans un fichier (--fichier valeurs.json), ou tapez « shardtown » seul : la session prend le JSON tel quel.'
            : '';
        throw new Refus(`${cle} : JSON illisible.${attendu ? ` Attendu : ${attendu}` : ''}${piste}`, { code: 'usage' });
    }
}

/** La forme attendue d'une liste ou d'un encadré, pour la phrase d'un refus. */
function formeAttendue(champ) {
    if (champ.type === 'liste') {
        return `un tableau de lignes, par exemple '[${JSON.stringify(Object.fromEntries((champ.colonnes || []).map(c => [c.cle, '…'])))}]'.`;
    }
    return 'un objet, par exemple \'{"titre":"…","description":"…","couleur":"#2b5cff"}\'.';
}

/**
 * `donnes` : les mots « réglage=valeur ». `fiche` : le module tel que le
 * catalogue le décrit. `duFichier` : le contenu de `--fichier`, s'il y en a un.
 */
function lire(donnes, { fiche = null, duFichier = null } = {}) {
    const valeurs = {};
    if (duFichier !== null) {
        const lu = jsonLu(duFichier, '--fichier', 'un objet { "réglage": valeur }.');
        if (!estObjet(lu)) throw new Refus('--fichier : un objet { "réglage": valeur } est attendu.', { code: 'usage' });
        Object.assign(valeurs, lu);
    }
    for (const mot of donnes) {
        const egal = mot.indexOf('=');
        if (egal <= 0) {
            throw new Refus(`« ${mot} » : chaque réglage s'écrit réglage=valeur, par exemple salonId=#accueil.`, { code: 'usage' });
        }
        const brut = egal > 1 && mot[egal - 1] === ':';
        const cle = mot.slice(0, brut ? egal - 1 : egal).trim();
        const texte = mot.slice(egal + 1);
        if (!cle) throw new Refus(`« ${mot} » : il manque le nom du réglage avant « = ».`, { code: 'usage' });
        if (Object.hasOwn(valeurs, cle)) throw new Refus(`${cle} est donné deux fois.`, { code: 'usage' });
        if (brut) {
            valeurs[cle] = jsonLu(texte, cle);
            continue;
        }
        const champ = fiche?.reglages?.find(r => r.cle === cle) || null;
        if (champ?.type === 'liste' || champ?.type === 'embed') {
            valeurs[cle] = texte.trim() === ''
                ? (champ.type === 'liste' ? [] : {})
                : jsonLu(texte, cle, formeAttendue(champ));
        } else if (champ?.type === 'message' || champ?.type === 'long') {
            valeurs[cle] = texte.replace(/\\n/g, '\n');
        } else {
            // Un réglage que le catalogue ne connaît pas part tel quel : le
            // site le refuse en nommant ceux qui s'en rapprochent.
            valeurs[cle] = texte;
        }
    }
    return valeurs;
}

module.exports = { lire, formeAttendue };
