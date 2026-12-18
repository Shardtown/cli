'use strict';

const test = require('node:test');
const assert = require('node:assert');

const actions = require('../src/actions');
const { creerClient, ErreurApi, ADRESSES } = require('../src/api');
const faux = require('./fauxSite');

const cx = (site, choix = {}, jeton = 'jr_bon') => ({
    api: creerClient({ site: faux.SITE, jeton, recuperer: site.recuperer }),
    choix,
});

test('un seul bot, un seul serveur : rien à préciser', async () => {
    const site = faux.creer();
    const d = await actions.reglages(cx(site), { module: 'bienvenue' });
    assert.strictEqual(d.bot.id, 7);
    assert.strictEqual(d.serveur.id, faux.SERVEUR);
});

test('plusieurs bots : le refus les nomme, pour qu\'on choisisse', async () => {
    const site = faux.creer({ bots: [{ id: 7, nom: 'Lumen' }, { id: 8, nom: 'Orbit' }] });
    await assert.rejects(actions.serveurs(cx(site)), e => {
        assert.ok(e instanceof actions.Refus);
        assert.strictEqual(e.code, 'a_preciser');
        assert.deepStrictEqual(e.choix, [{ id: 7, nom: 'Lumen' }, { id: 8, nom: 'Orbit' }]);
        return true;
    });
    assert.strictEqual((await actions.serveurs(cx(site, { bot: 'orbit' }))).bot.id, 8);
});

test('un bot ou un serveur se désigne par son nom, sans accent ni casse', async () => {
    const site = faux.creer({
        guildes: [{ id: faux.SERVEUR, nom: 'Café des Étoiles', membres: 1 }, { id: faux.AUTRE_SERVEUR, nom: 'Autre', membres: 2 }],
    });
    const d = await actions.ressources(cx(site, { bot: 'LUMEN', serveur: 'cafe des etoiles' }));
    assert.strictEqual(d.serveur.id, faux.SERVEUR);
    await assert.rejects(actions.ressources(cx(site, { serveur: 'Inconnu' })), /Aucun serveur « Inconnu »/);
    await assert.rejects(actions.ressources(cx(site)), e => e.code === 'a_preciser' && e.choix.length === 2);
});

test('un identifiant donné épargne la lecture de la liste', async () => {
    const site = faux.creer();
    await actions.controle(cx(site, { bot: '7' }));
    assert.deepStrictEqual(site.appels.map(a => a.chemin), ['/api/client/bot/controle']);
});

test('les salons portent leur genre et leur catégorie, pas un numéro de type', async () => {
    const d = await actions.ressources(cx(faux.creer()));
    assert.deepStrictEqual(d.salons, [
        { id: '555555555555555555', nom: 'Général', genre: 'catégorie' },
        { id: faux.ACCUEIL, nom: 'accueil', genre: 'texte', categorie: 'Général' },
    ]);
    assert.deepStrictEqual(d.roles, [{ id: faux.MEMBRE, nom: 'Membre' }]);
});

test('les bots ne ressortent pas avec leur prix', async () => {
    // La liste du site sert aussi l'écran de l'abonnement : rien de l'argent
    // n'a à passer dans la conversation d'un assistant.
    const d = await actions.bots(cx(faux.creer()));
    assert.deepStrictEqual(d.bots, [{ id: 7, nom: 'Lumen', enLigne: true, modules: ['bienvenue', 'tickets'], aReparer: 0 }]);
});

test('l\'état d\'un module : activé, coupé, hors formule', async () => {
    const site = faux.creer({ bots: [{ id: 7, nom: 'Lumen', en_ligne: 1, modules: ['bienvenue'] }] });
    site.coupes[faux.SERVEUR] = ['bienvenue'];
    const d = await actions.modules(cx(site));
    assert.deepStrictEqual(d.modules.map(m => [m.id, m.etat, m.regle]), [
        // Réglé par les réglages communs au bot, que ce serveur applique.
        ['bienvenue', 'coupé', true],
        ['tickets', 'hors formule', false],
    ]);
});

test('les réglages lus : ceux du serveur, sinon les communs, sinon le défaut', async () => {
    const site = faux.creer();
    let d = await actions.reglages(cx(site), { module: 'bienvenue' });
    const de = cle => d.reglages.find(r => r.cle === cle);
    assert.deepStrictEqual([de('forme').valeur, de('forme').regle], ['encadre', true]);
    assert.deepStrictEqual([de('salonId').valeur, de('salonId').regle], [null, false]);
    assert.deepStrictEqual(d.manque, [{ manque: 'Salon d\'accueil à choisir', cles: ['salonId'] }]);

    site.config[faux.SERVEUR].bienvenue = { salonId: faux.ACCUEIL };
    d = await actions.reglages(cx(site), { module: 'bienvenue', cles: ['salonId', 'forme'] });
    assert.deepStrictEqual(d.reglages.map(r => [r.cle, r.valeur, r.regle]), [['salonId', faux.ACCUEIL, true], ['forme', 'carte', false]]);
    assert.deepStrictEqual(d.manque, []);

    await assert.rejects(actions.reglages(cx(site), { module: 'bienvenue', cles: ['inconnu'] }), e => e.code === 'cle_inconnue');
});

test('« posé » : ni vide, ni non, ni liste vide', () => {
    for (const v of [undefined, null, '', 'non', false, [], {}, { a: '' }]) assert.strictEqual(actions.pose(v), false, JSON.stringify(v));
    for (const v of ['oui', '0', 0, ['a'], { a: 'b' }]) assert.strictEqual(actions.pose(v), true, JSON.stringify(v));
});

test('une ligne « requis » sous condition ne compte que si la condition tient', () => {
    const fiche = {
        reglages: [{ cle: 'forme', defaut: 'carte' }],
        requis: [{ cles: ['message', 'embed'], manque: 'Message à écrire', actifSi: { cle: 'forme', valeur: 'encadre' } }],
    };
    assert.deepStrictEqual(actions.manques(fiche, {}), []);
    assert.strictEqual(actions.manques(fiche, { forme: 'encadre' }).length, 1);
    assert.deepStrictEqual(actions.manques(fiche, { forme: 'encadre', embed: { titre: 'x' } }), []);
});

test('régler envoie des valeurs nommées, jamais le module entier', async () => {
    const site = faux.creer();
    const d = await actions.regler(cx(site), { module: 'bienvenue', valeurs: { salonId: '#accueil', forme: null } });
    const envoi = site.appels.find(a => a.methode === 'POST');
    assert.deepStrictEqual(envoi.corps, { botId: 7, guildId: faux.SERVEUR, module: 'bienvenue', valeurs: { salonId: '#accueil', forme: null } });
    assert.ok(!('reglages' in envoi.corps));
    assert.strictEqual(d.enregistre, true);
    assert.deepStrictEqual(d.valeurs, { salonId: faux.ACCUEIL });
    assert.deepStrictEqual(d.retirees, ['forme']);
    assert.strictEqual(d.journal, 900);
});

test('un essai ne dit pas « enregistré »', async () => {
    const site = faux.creer();
    const d = await actions.regler(cx(site), { module: 'bienvenue', valeurs: { forme: 'carte' }, essai: true });
    assert.strictEqual(d.enregistre, false);
    assert.strictEqual(d.essai, true);
    assert.strictEqual(site.journal.length, 0);
    assert.strictEqual(site.appels.find(a => a.methode === 'POST').corps.essai, true);
});

test('un refus du site garde ses raisons, réglage par réglage', async () => {
    const site = faux.creer();
    await assert.rejects(actions.regler(cx(site), { module: 'bienvenue', valeurs: { forme: 'embed', truc: '1' } }), e => {
        assert.ok(e instanceof actions.Refus);
        assert.strictEqual(e.code, 'valeurs_refusees');
        assert.deepStrictEqual(e.refus.map(r => r.cle), ['truc', 'forme']);
        return true;
    });
    assert.strictEqual(site.journal.length, 0);
});

test('régler sans rien à régler ne part pas', async () => {
    const site = faux.creer();
    await assert.rejects(actions.regler(cx(site), { module: 'bienvenue', valeurs: {} }), e => e.code === 'usage');
    await assert.rejects(actions.regler(cx(site), { module: '', valeurs: { a: 1 } }), e => e.code === 'usage');
    assert.strictEqual(site.appels.length, 0);
});

test('activer, couper, annuler', async () => {
    const site = faux.creer();
    assert.deepStrictEqual((await actions.basculer(cx(site), { module: 'tickets', actif: false })).coupes, ['tickets']);
    assert.deepStrictEqual((await actions.basculer(cx(site), { module: 'tickets', actif: true })).coupes, []);
    const { journal } = await actions.regler(cx(site), { module: 'bienvenue', valeurs: { forme: 'carte' } });
    assert.deepStrictEqual(await actions.annuler(cx(site), { id: String(journal) }), { bot: { id: 7, nom: 'Lumen' }, annule: journal });
    await assert.rejects(actions.annuler(cx(site), { id: 'abc' }), e => e.code === 'usage');
    await assert.rejects(actions.annuler(cx(site), { id: 5 }), ErreurApi);
});

test('sans premium, le refus du site dit où regarder', async () => {
    const site = faux.creer({ premium: false });
    const moi = await actions.moi(cx(site));
    assert.strictEqual(moi.ouverte, false);
    await assert.rejects(actions.bots(cx(site)), e => e.code === 'cli_premium' && /premium/.test(e.message) && e.message.includes(`${faux.SITE}/premium`));
});

test('sans connexion, « moi » le dit sans appeler le site', async () => {
    const site = faux.creer();
    assert.deepStrictEqual(await actions.moi(cx(site, {}, null)), { connecte: false, site: faux.SITE });
    assert.strictEqual(site.appels.length, 0);
});

test('une connexion révoquée renvoie vers « shardtown connexion »', async () => {
    const site = faux.creer();
    await assert.rejects(actions.bots(cx(site, {}, 'jr_revoque')), e => e.statut === 401 && /shardtown connexion/.test(e.message));
});

test('le client ne suit aucune redirection et n\'appelle que ses adresses', async () => {
    const site = faux.creer();
    const api = creerClient({ site: faux.SITE, jeton: 'jr_bon', recuperer: site.recuperer });
    await api.appeler('moi');
    assert.strictEqual(site.appels[0].redirect, 'manual');
    await assert.rejects(api.appeler('supprimerLeBot'), /Adresse inconnue/);

    const ailleurs = creerClient({
        site: faux.SITE, jeton: 'jr_bon',
        recuperer: async () => new Response('', { status: 302, headers: { location: 'https://ailleurs.essai/' } }),
    });
    await assert.rejects(ailleurs.appeler('moi'), e => e.code === 'redirection' && /ailleurs\.essai/.test(e.message));
});

test('un site injoignable, une réponse qui n\'est pas du JSON, trop de demandes', async () => {
    const injoignable = creerClient({ site: faux.SITE, recuperer: async () => { throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } });
    await assert.rejects(injoignable.appeler('moi'), e => e.code === 'reseau' && /ENOTFOUND/.test(e.message));
    const page = creerClient({ site: faux.SITE, recuperer: async () => new Response('<html>', { status: 200 }) });
    await assert.rejects(page.appeler('moi'), e => e.code === 'illisible');
    const limite = creerClient({ site: faux.SITE, recuperer: async () => new Response('Too many', { status: 429, headers: { 'retry-after': '120' } }) });
    await assert.rejects(limite.appeler('moi'), /Réessayez dans 2 min/);
});

test('aucune adresse appelée ne touche au bot lui-même, au compte ou à l\'argent', () => {
    // Le serveur le refuserait ; ce paquet ne le demande même pas.
    const interdits = /supprimer|token|paiement|facture|abonnement|stripe|redemarrer|alimentation|identite|password|email|equipe/i;
    for (const [nom, a] of Object.entries(ADRESSES)) {
        assert.doesNotMatch(a.chemin('x'), interdits, nom);
    }
    const ecritures = Object.entries(ADRESSES).filter(([, a]) => a.methode !== 'GET').map(([nom]) => nom).sort();
    assert.deepStrictEqual(ecritures, ['annuler', 'basculer', 'deconnexion', 'ouvrirConnexion', 'regler', 'suivreConnexion']);
});
