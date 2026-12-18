'use strict';

/**
 * Parler au site de Shardtown : une requête, sa réponse, ou un refus qui dit
 * quoi faire.
 *
 * `ADRESSES` nomme tout ce que la ligne de commande appelle, et rien d'autre
 * n'est appelé. C'est aussi ce que le serveur lui ouvre : le jeton d'un
 * terminal n'atteint que ces adresses-là, et toute autre lui est refusée par
 * le serveur, quoi que ce paquet envoie.
 */

const { version } = require('../package.json');

const ADRESSES = {
    ouvrirConnexion: { methode: 'POST', chemin: () => '/api/cli/connexion' },
    suivreConnexion: { methode: 'POST', chemin: id => `/api/cli/connexion/${encodeURIComponent(id)}/jeton` },
    deconnexion: { methode: 'POST', chemin: () => '/api/account/logout' },
    moi: { methode: 'GET', chemin: () => '/api/cli/moi' },
    catalogue: { methode: 'GET', chemin: () => '/api/cli/catalogue' },
    bots: { methode: 'GET', chemin: () => '/api/client/bots' },
    serveurs: { methode: 'GET', chemin: () => '/api/client/bot/guildes' },
    ressources: { methode: 'GET', chemin: serveur => `/api/client/bot/guildes/${encodeURIComponent(serveur)}/ressources` },
    reglages: { methode: 'GET', chemin: () => '/api/client/bot/config' },
    regler: { methode: 'POST', chemin: () => '/api/client/bot/config' },
    basculer: { methode: 'POST', chemin: () => '/api/client/bot/modules/etat' },
    controle: { methode: 'GET', chemin: () => '/api/client/bot/controle' },
    journal: { methode: 'GET', chemin: () => '/api/client/bot/journal' },
    annuler: { methode: 'POST', chemin: () => '/api/client/bot/journal/annuler' },
};

class ErreurApi extends Error {
    constructor(message, { statut = 0, code = null, corps = null } = {}) {
        super(message);
        this.statut = statut;
        this.code = code;
        this.corps = corps;
    }
}

/** Ce qu'un refus veut dire pour qui tape la commande, quand le serveur ne le dit pas assez. */
function phraseDuRefus(statut, lu, reponse, site) {
    if (statut === 401) {
        return 'Ce terminal n\'est pas connecté, ou sa connexion a été révoquée. Lancez « shardtown connexion ».';
    }
    if (statut === 429) {
        const dans = Number(reponse.headers.get('retry-after'));
        return `Trop de demandes d'affilée.${dans > 0 ? ` Réessayez dans ${Math.ceil(dans / 60)} min.` : ' Réessayez dans quelques minutes.'}`;
    }
    // Un site qui ne connaît pas encore la ligne de commande : ses adresses n'y
    // existent pas, et la demande de connexion, anonyme, bute sur le garde des
    // formulaires. « csrf » tout seul ne dit rien à qui tape la commande.
    if (lu?.error === 'csrf' || (statut === 404 && lu === null)) {
        return `La ligne de commande n'est pas encore en service sur ${site}. Réessayez un peu plus tard.`;
    }
    if (lu?.code === 'cli_premium') {
        return `${lu.error} Les formules : ${site}/premium`;
    }
    if (typeof lu?.error === 'string' && lu.error) return lu.error;
    return `Le site a répondu ${statut}.`;
}

/**
 * `appeler(nom, { de, requete, corps, delai })` : `nom` est une clé d'`ADRESSES`,
 * `de` ce qui complète son chemin. Rend le corps lu, ou jette une `ErreurApi`.
 */
function creerClient({ site, jeton = null, recuperer = globalThis.fetch }) {
    async function appeler(nom, { de, requete = {}, corps, delai = 20_000 } = {}) {
        const adresse = ADRESSES[nom];
        if (!adresse) throw new Error(`Adresse inconnue : ${nom}`);
        const url = new URL(adresse.chemin(de), `${site}/`);
        for (const [cle, valeur] of Object.entries(requete)) {
            if (valeur !== undefined && valeur !== null && valeur !== '') url.searchParams.set(cle, String(valeur));
        }
        const entetes = { Accept: 'application/json', 'User-Agent': `shardtown-cli/${version}` };
        if (jeton) entetes.Authorization = `Bearer ${jeton}`;
        if (corps !== undefined) entetes['Content-Type'] = 'application/json';
        let reponse;
        try {
            reponse = await recuperer(url, {
                method: adresse.methode,
                headers: entetes,
                body: corps === undefined ? undefined : JSON.stringify(corps),
                // Jamais suivie : le jeton ne part pas vers l'adresse qu'une
                // redirection désignerait.
                redirect: 'manual',
                signal: AbortSignal.timeout(delai),
            });
        } catch (e) {
            const cause = e?.name === 'TimeoutError' ? 'pas de réponse à temps' : e?.cause?.code || e?.message || 'réseau';
            throw new ErreurApi(`Impossible de joindre ${site} (${cause}).`, { code: 'reseau' });
        }
        if (reponse.status >= 300 && reponse.status < 400) {
            throw new ErreurApi(
                `${site} renvoie vers ${reponse.headers.get('location') || 'une autre adresse'} : donnez l'adresse exacte du site avec --site.`,
                { statut: reponse.status, code: 'redirection' },
            );
        }
        const texte = await reponse.text();
        let lu = null;
        try {
            lu = texte ? JSON.parse(texte) : {};
        } catch { /* une page d'erreur qui n'est pas du JSON */ }
        if (!reponse.ok) {
            throw new ErreurApi(phraseDuRefus(reponse.status, lu, reponse, site), {
                statut: reponse.status, code: lu?.code || (lu?.error === 'csrf' || (reponse.status === 404 && lu === null) ? 'pas_en_service' : null), corps: lu,
            });
        }
        if (lu === null) throw new ErreurApi(`Réponse illisible de ${site}.`, { statut: reponse.status, code: 'illisible' });
        return lu;
    }

    return { site, connecte: !!jeton, appeler };
}

module.exports = { creerClient, ErreurApi, ADRESSES };
