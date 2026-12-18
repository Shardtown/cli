'use strict';

/**
 * Se connecter par le navigateur.
 *
 * Le terminal ouvre une demande et reçoit un code de huit caractères. La
 * personne ouvre la page du site, s'y connecte comme d'habitude, recopie le
 * code et autorise. Le terminal, qui attendait, reçoit alors son accès. Aucun
 * mot de passe ne passe par ici, et l'accès reçu ne règle que des modules.
 *
 * La demande en cours est rangée avant d'attendre : une commande interrompue,
 * ou lancée avec `--sans-attendre` par un assistant qui ne peut pas rester
 * bloqué dix minutes, se reprend en relançant « shardtown connexion ».
 */

const os = require('node:os');
const { spawn } = require('node:child_process');
const { creerClient, ErreurApi } = require('./api');
const { Refus } = require('./actions');

/** Ouvre la page dans le navigateur, si la machine en a un. Jamais bloquant. */
function ouvrirLaPage(adresse, { plateforme = process.platform, env = process.env, lancer = spawn } = {}) {
    // Une session distante ou un conteneur : pas d'écran où ouvrir quoi que ce soit.
    if (env.SSH_CONNECTION || env.SSH_TTY || env.CI) return false;
    if (plateforme === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) return false;
    const [commande, args] = plateforme === 'darwin' ? ['open', [adresse]]
        : plateforme === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', adresse]]
            : ['xdg-open', [adresse]];
    try {
        const enfant = lancer(commande, args, { stdio: 'ignore', detached: true });
        enfant.on('error', () => {});
        enfant.unref();
        return true;
    } catch {
        return false;
    }
}

/**
 * Rend l'une de :
 *   { connecte: true, deja: true, compte }      ce terminal l'était déjà
 *   { connecte: true, compte }                  la demande vient d'être autorisée
 *   { connecte: false, enAttente: true, adresse, code, expireDans }
 *
 * `annoncer(demande, { reprise, ouverte })` est appelé une fois, avant
 * d'attendre : c'est là que la commande affiche l'adresse et le code.
 */
async function connecter({
    site, rangement, recuperer, attendre = true, navigateur = true,
    annoncer = () => {}, maintenant = Date.now, ouvrir = ouvrirLaPage,
    patienter = ms => new Promise(fin => setTimeout(fin, ms)),
}) {
    const su = rangement.duSite(site);
    if (su.jeton) {
        try {
            const moi = await creerClient({ site, jeton: su.jeton, recuperer }).appeler('moi');
            return { connecte: true, deja: true, compte: moi.compte };
        } catch (e) {
            // Révoqué ou expiré : on l'oublie et on se reconnecte. Tout autre
            // échec (réseau, site en panne) ne dit rien de ce jeton.
            if (!(e instanceof ErreurApi) || e.statut !== 401) throw e;
            rangement.noter(site, { jeton: null, pseudo: null });
        }
    }

    const api = creerClient({ site, recuperer });
    let demande = su.demande && su.demande.expire > maintenant() + 5_000 ? su.demande : null;
    const reprise = !!demande;
    if (!demande) {
        const lu = await api.appeler('ouvrirConnexion', { corps: { appareil: os.hostname() } });
        demande = { id: lu.id, secret: lu.secret, code: lu.code, adresse: lu.adresse, expire: maintenant() + Number(lu.duree || 600_000) };
        rangement.noter(site, { demande });
    }
    const ouverte = !reprise && navigateur ? ouvrir(demande.adresse) : false;
    annoncer(demande, { reprise, ouverte });

    for (;;) {
        let suivi;
        const parti = maintenant();
        try {
            suivi = await api.appeler('suivreConnexion', {
                de: demande.id,
                corps: { secret: demande.secret, attendre },
                // Le site retient la réponse dix secondes au plus.
                delai: 30_000,
            });
        } catch (e) {
            if (e instanceof ErreurApi && e.statut === 410) {
                rangement.noter(site, { demande: null });
                throw new Refus('Cette demande de connexion a expiré. Relancez « shardtown connexion ».', { code: 'expiree' });
            }
            throw e;
        }
        if (suivi.etat === 'approuve' && suivi.jeton) {
            rangement.noter(site, { jeton: suivi.jeton, pseudo: suivi.compte?.pseudo || null, demande: null });
            return { connecte: true, compte: suivi.compte || null };
        }
        if (suivi.etat === 'refuse') {
            rangement.noter(site, { demande: null });
            throw new Refus('La connexion a été refusée dans le navigateur.', { code: 'refusee' });
        }
        const reste = demande.expire - maintenant();
        // Un site qui répond « pas encore » sans attendre n'est pas rappelé
        // aussitôt : une seconde au moins sépare deux lectures.
        if (attendre && reste > 0 && maintenant() - parti < 1_000) await patienter(1_000);
        if (!attendre || reste <= 0) {
            return {
                connecte: false,
                enAttente: true,
                adresse: demande.adresse,
                code: demande.code,
                expireDans: Math.max(0, Math.round(reste / 1000)),
            };
        }
    }
}

/** Révoque l'accès de ce terminal sur le site, puis l'oublie ici. */
async function deconnecter({ site, rangement, recuperer }) {
    const su = rangement.duSite(site);
    if (!su.jeton) {
        rangement.noter(site, { demande: null });
        return { deconnecte: true, deja: true };
    }
    let revoque = true;
    try {
        await creerClient({ site, jeton: su.jeton, recuperer }).appeler('deconnexion', { corps: {} });
    } catch (e) {
        // Déjà révoqué : c'est fait. Sinon le site n'a pas répondu, et l'accès
        // y vit encore : on l'oublie ici, et on dit où le fermer.
        revoque = e instanceof ErreurApi && e.statut === 401;
    }
    rangement.noter(site, { jeton: null, pseudo: null, demande: null });
    return { deconnecte: true, revoque };
}

module.exports = { connecter, deconnecter, ouvrirLaPage };
