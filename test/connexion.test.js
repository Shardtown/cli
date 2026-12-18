'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { connecter, deconnecter, ouvrirLaPage } = require('../src/connexion');
const { Refus } = require('../src/actions');
const faux = require('./fauxSite');

const base = (site, rangement, plus = {}) => ({
    site: faux.SITE, rangement, recuperer: site.recuperer, ouvrir: () => true, patienter: async () => {}, ...plus,
});

test('la connexion : une demande, un code à recopier, puis l\'accès', async () => {
    const site = faux.creer();
    const rangement = faux.rangementEnMemoire();
    const annonces = [];
    // La personne autorise pendant que le terminal attend.
    let lectures = 0;
    const recuperer = async (...a) => {
        if (/\/jeton$/.test(String(a[0])) && ++lectures === 2) site.connexion.etat = 'approuve';
        return site.recuperer(...a);
    };
    const issue = await connecter({ ...base(site, rangement), recuperer, annoncer: (d, quoi) => annonces.push({ ...d, ...quoi }) });
    assert.deepStrictEqual(issue, { connecte: true, compte: { pseudo: 'pixelune' } });
    assert.strictEqual(annonces.length, 1);
    assert.strictEqual(annonces[0].code, 'BCDF-GHJK');
    assert.strictEqual(annonces[0].adresse, `${faux.SITE}/account/cli?d=demande1`);
    assert.strictEqual(annonces[0].ouverte, true);
    assert.deepStrictEqual(rangement.duSite(faux.SITE), { jeton: 'jr_neuf', pseudo: 'pixelune' });
    // Le secret part dans le corps de la lecture, jamais dans l'adresse.
    const suivi = site.appels.find(a => /\/jeton$/.test(a.chemin));
    assert.strictEqual(suivi.corps.secret, 'secret');
    assert.deepStrictEqual(suivi.requete, {});
    // Le nom de la machine, pour que la page dise d'où vient la demande.
    assert.strictEqual(typeof site.appels[0].corps.appareil, 'string');
});

test('sans attendre : la demande est rangée, et la relance la reprend', async () => {
    const site = faux.creer();
    const rangement = faux.rangementEnMemoire();
    const un = await connecter({ ...base(site, rangement), attendre: false });
    assert.strictEqual(un.connecte, false);
    assert.strictEqual(un.enAttente, true);
    assert.strictEqual(un.code, 'BCDF-GHJK');
    assert.ok(un.expireDans > 500);
    assert.strictEqual(rangement.duSite(faux.SITE).demande.id, 'demande1');

    // Relancée avant l'accord : la même demande, pas une seconde.
    const ouvertures = [];
    const deux = await connecter({ ...base(site, rangement), attendre: false, ouvrir: a => ouvertures.push(a) });
    assert.strictEqual(deux.enAttente, true);
    assert.strictEqual(site.connexion.ouvertures, 1);
    assert.deepStrictEqual(ouvertures, [], 'une reprise ne rouvre pas le navigateur');

    site.connexion.etat = 'approuve';
    const trois = await connecter({ ...base(site, rangement), attendre: false });
    assert.strictEqual(trois.connecte, true);
    assert.strictEqual(rangement.duSite(faux.SITE).demande, undefined);
});

test('déjà connecté : rien ne se rouvre', async () => {
    const site = faux.creer();
    const rangement = faux.rangementEnMemoire({ [faux.SITE]: { jeton: 'jr_bon' } });
    assert.deepStrictEqual(await connecter(base(site, rangement)), { connecte: true, deja: true, compte: { pseudo: 'pixelune' } });
    assert.strictEqual(site.connexion.ouvertures, 0);
});

test('un accès révoqué est oublié, et la connexion repart', async () => {
    const site = faux.creer();
    const rangement = faux.rangementEnMemoire({ [faux.SITE]: { jeton: 'jr_revoque', pseudo: 'pixelune' } });
    const issue = await connecter({ ...base(site, rangement), attendre: false });
    assert.strictEqual(issue.enAttente, true);
    assert.strictEqual(rangement.duSite(faux.SITE).jeton, undefined);
});

test('un site en panne ne fait pas oublier l\'accès', async () => {
    const rangement = faux.rangementEnMemoire({ [faux.SITE]: { jeton: 'jr_bon' } });
    const recuperer = async () => new Response('{"error":"Erreur serveur"}', { status: 500 });
    await assert.rejects(connecter({ site: faux.SITE, rangement, recuperer }), /Erreur serveur/);
    assert.strictEqual(rangement.duSite(faux.SITE).jeton, 'jr_bon');
});

test('refusée dans le navigateur, ou expirée : la demande est oubliée', async () => {
    for (const [etat, code] of [['refuse', 'refusee'], ['expire', 'expiree']]) {
        const site = faux.creer();
        const rangement = faux.rangementEnMemoire();
        await connecter({ ...base(site, rangement), attendre: false });
        site.connexion.etat = etat;
        await assert.rejects(connecter(base(site, rangement)), e => e instanceof Refus && e.code === code);
        assert.strictEqual(rangement.duSite(faux.SITE).demande, undefined);
    }
});

test('une demande rangée mais périmée n\'est pas reprise', async () => {
    const site = faux.creer();
    const rangement = faux.rangementEnMemoire({ [faux.SITE]: { demande: { id: 'vieille', secret: 'secret', code: 'XXXX-XXXX', adresse: 'x', expire: 1_000 } } });
    const issue = await connecter({ ...base(site, rangement), attendre: false, maintenant: () => 2_000 });
    assert.strictEqual(issue.code, 'BCDF-GHJK');
    assert.strictEqual(site.connexion.ouvertures, 1);
});

test('l\'attente s\'arrête quand la demande expire', async () => {
    const site = faux.creer();
    const rangement = faux.rangementEnMemoire();
    let heure = 0;
    const issue = await connecter({
        ...base(site, rangement),
        maintenant: () => heure,
        patienter: async ms => { heure += ms + 200_000; },
    });
    assert.strictEqual(issue.connecte, false);
    assert.strictEqual(issue.expireDans, 0);
});

test('la connexion ne part que vers son site', async () => {
    const site = faux.creer();
    const rangement = faux.rangementEnMemoire({ 'https://autre.essai': { jeton: 'jr_autre' } });
    await connecter({ ...base(site, rangement), attendre: false });
    assert.ok(site.appels.every(a => a.origine === faux.SITE && a.jeton === null));
});

test('la déconnexion révoque l\'accès sur le site, puis l\'oublie', async () => {
    const site = faux.creer();
    const rangement = faux.rangementEnMemoire({ [faux.SITE]: { jeton: 'jr_bon', pseudo: 'pixelune', bot: { id: 7 } } });
    assert.deepStrictEqual(await deconnecter({ site: faux.SITE, rangement, recuperer: site.recuperer }), { deconnecte: true, revoque: true });
    assert.ok(!site.jetons.has('jr_bon'));
    assert.deepStrictEqual(rangement.duSite(faux.SITE), { bot: { id: 7 } });
    assert.deepStrictEqual(await deconnecter({ site: faux.SITE, rangement, recuperer: site.recuperer }), { deconnecte: true, deja: true });
});

test('une déconnexion que le site n\'a pas reçue le dit', async () => {
    const rangement = faux.rangementEnMemoire({ [faux.SITE]: { jeton: 'jr_bon' } });
    const recuperer = async () => { throw new Error('fetch failed'); };
    assert.deepStrictEqual(await deconnecter({ site: faux.SITE, rangement, recuperer }), { deconnecte: true, revoque: false });
    assert.strictEqual(rangement.duSite(faux.SITE).jeton, undefined);
});

test('le navigateur ne s\'ouvre pas là où il n\'y a pas d\'écran', () => {
    const lances = [];
    const lancer = (commande, args) => {
        lances.push([commande, ...args]);
        return { on() {}, unref() {} };
    };
    assert.strictEqual(ouvrirLaPage('https://a/', { plateforme: 'linux', env: { SSH_CONNECTION: '1', DISPLAY: ':0' }, lancer }), false);
    assert.strictEqual(ouvrirLaPage('https://a/', { plateforme: 'linux', env: {}, lancer }), false);
    assert.strictEqual(ouvrirLaPage('https://a/', { plateforme: 'linux', env: { DISPLAY: ':0' }, lancer }), true);
    assert.strictEqual(ouvrirLaPage('https://a/', { plateforme: 'darwin', env: {}, lancer }), true);
    assert.strictEqual(ouvrirLaPage('https://a/?d=x&y', { plateforme: 'win32', env: {}, lancer }), true);
    assert.deepStrictEqual(lances, [
        ['xdg-open', 'https://a/'],
        ['open', 'https://a/'],
        // Pas par « cmd /c start » : une esperluette dans l'adresse y lancerait une commande.
        ['rundll32', 'url.dll,FileProtocolHandler', 'https://a/?d=x&y'],
    ]);
    assert.strictEqual(ouvrirLaPage('https://a/', { plateforme: 'darwin', env: {}, lancer: () => { throw new Error('absent'); } }), false);
});
