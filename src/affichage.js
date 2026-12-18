'use strict';

/**
 * Mettre en phrases ce que rendent les actions, pour qui lit son terminal.
 * `--json` ne passe pas par ici : il rend les données telles quelles.
 */

const COURT = 96;

/** Des lignes en colonnes alignées, sans cadre. */
function colonnes(lignes, { marge = '  ' } = {}) {
    if (!lignes.length) return '';
    const dit = c => String(c ?? '');
    // La largeur se compte en caractères, pas en unités UTF-16 : un émoji dans
    // un nom de salon ne décale pas la colonne suivante.
    const large = t => [...t].length;
    const largeurs = [];
    for (const l of lignes) {
        l.forEach((c, i) => {
            largeurs[i] = Math.max(largeurs[i] || 0, large(dit(c)));
        });
    }
    return lignes
        .map(l => (marge + l.map((c, i) => dit(c) + ' '.repeat(largeurs[i] - large(dit(c)))).join('  ')).trimEnd())
        .join('\n');
}

const vers = x => (x?.nom ? `${x.nom} (${x.id})` : String(x?.id ?? ''));

/** Une valeur sur une ligne. `noms` : les salons et les rôles du serveur, par identifiant. */
function valeurDite(v, { noms = null, entier = false } = {}) {
    if (v === null || v === undefined || v === '') return '(vide)';
    if (Array.isArray(v) && !v.length) return '(liste vide)';
    let t;
    if (typeof v === 'string') {
        t = noms?.get(v) ? `${noms.get(v)} (${v})` : v.includes('\n') ? JSON.stringify(v) : v;
    } else {
        t = JSON.stringify(v);
    }
    return entier || [...t].length <= COURT ? t : `${[...t].slice(0, COURT - 1).join('')}…`;
}

/** Ce qu'un réglage accepte, en une ligne. */
function contrainte(r) {
    const defaut = r.defaut !== undefined && r.defaut !== '' ? ` · défaut ${r.defaut}` : '';
    switch (r.type) {
        case 'choix':
            return `${(r.options || []).map(o => (o.label && o.label !== o.valeur ? `${o.valeur} (${o.label})` : o.valeur)).join(', ')}${defaut}`;
        case 'nombre': {
            const bornes = r.min !== undefined && r.max !== undefined ? `de ${r.min} à ${r.max}`
                : r.min !== undefined ? `${r.min} au moins` : r.max !== undefined ? `${r.max} au plus` : 'un nombre';
            return `${bornes}${r.unite ? ` ${r.unite}` : ''}${defaut}`;
        }
        case 'duree':
            return `une durée : 90, 5m, 2h, 1j${defaut}`;
        case 'couleur':
            return `une couleur #rrggbb${defaut}`;
        case 'salon':
            return 'un salon textuel, par son nom ou son identifiant';
        case 'salonVocal':
            return 'un salon vocal, par son nom ou son identifiant';
        case 'categorie':
            return 'une catégorie, par son nom ou son identifiant';
        case 'role':
            return 'un rôle, par son nom ou son identifiant';
        case 'liste':
            return `une liste JSON de ${r.maxLignes} lignes au plus, colonnes : ${(r.colonnes || []).map(c => `${c.cle} (${c.type})`).join(', ')}`;
        case 'embed':
            return `un encadré JSON, clés : ${(r.cles || []).join(', ')}`;
        default:
            return `${r.longueurMax ? `${r.longueurMax} caractères au plus` : 'un texte'}${r.variables?.length ? ` · variables : ${r.variables.map(x => `{${x}}`).join(' ')}` : ''}${defaut}`;
    }
}

const quand = d => {
    const lu = new Date(d);
    return Number.isNaN(lu.getTime()) ? String(d ?? '') : lu.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
};

/** Les lignes du journal qui ne sont pas un changement de réglages. */
const SENS = { active: 'module activé', desactive: 'module coupé' };

const AFFICHAGES = {
    moi(d) {
        if (!d.connecte) return `Ce terminal n'est pas connecté à ${d.site}.\nLancez « shardtown connexion ».`;
        return [
            `Connecté à ${d.site} en tant que ${d.compte?.pseudo ?? '?'}.`,
            `Formule : ${d.formule}.`,
            d.ouverte ? null : 'La ligne de commande vient avec le premium : ce compte ne peut pas encore régler ses bots d\'ici.',
            d.terminal ? `Ce terminal paraît dans « Appareils connectés » sous le nom « ${d.terminal} ».` : null,
        ].filter(Boolean).join('\n');
    },

    bots(d) {
        if (!d.bots.length) return 'Aucun bot sur ce compte.';
        return colonnes(d.bots.map(b => [
            b.id, b.nom, b.enLigne ? 'en ligne' : 'hors ligne',
            b.aReparer ? `${b.aReparer} à réparer` : '', b.verrouille ? 'verrouillé' : '',
        ]), { marge: '' });
    },

    serveurs(d) {
        if (!d.serveurs.length) return 'Ce bot n\'est encore sur aucun serveur.';
        return [
            colonnes(d.serveurs.map(s => [s.id, s.nom, s.membres !== null ? `${s.membres} membres` : '']), { marge: '' }),
            d.unSeulServeur ? '\nLa formule gratuite agit sur un seul serveur.' : null,
        ].filter(Boolean).join('\n');
    },

    salons(d) {
        return colonnes(d.salons.map(s => [s.id, `${s.genre === 'catégorie' ? '' : '#'}${s.nom}`, s.genre, s.categorie || '']), { marge: '' })
            || 'Aucun salon lisible sur ce serveur.';
    },

    roles(d) {
        return colonnes(d.roles.map(r => [r.id, `@${r.nom}`, r.gere ? 'géré par une intégration' : '']), { marge: '' })
            || 'Aucun rôle sur ce serveur.';
    },

    modules(d) {
        return [
            `Modules sur ${vers(d.serveur)} :`,
            colonnes(d.modules.map(m => [m.id, m.etat, m.regle ? 'réglé' : '', m.titre])),
            '\n« shardtown module <module> » détaille ses réglages.',
        ].join('\n');
    },

    module(d, { cle = null } = {}) {
        const m = d.module;
        if (cle) {
            const r = m.reglages.find(x => x.cle === cle);
            if (!r) return `Le module ${m.id} n'a pas de réglage « ${cle} ».`;
            return [
                `${m.id}.${r.cle} : ${r.label}`,
                `  Type : ${r.type}${r.premium ? ' · réservé au premium' : ''}${r.reglable === false ? ' · se règle dans l\'application' : ''}`,
                `  Attend : ${contrainte(r)}`,
                r.section ? `  Section : ${r.section}` : null,
                r.actifSi ? `  Sert quand ${r.actifSi.cle} vaut ${r.actifSi.valeur}.` : null,
                r.exemple ? `  Exemple : ${r.exemple}` : null,
                r.aide ? `  ${r.aide}` : null,
            ].filter(Boolean).join('\n');
        }
        const sorties = [`${m.titre} (${m.id}) · ${m.formule === 'gratuit' ? 'formule gratuite' : 'premium'}`, m.resume];
        if (m.note) sorties.push(m.note);
        if (m.requis?.length) {
            sorties.push(`\nPour agir, il lui faut : ${m.requis.map(q => `${q.manque} (${q.cles.join(' ou ')})`).join(' ; ')}.`);
        }
        let section = null;
        const lignes = [];
        const vider = () => {
            if (lignes.length) sorties.push(colonnes(lignes.splice(0)));
        };
        for (const r of m.reglages) {
            if ((r.section || 'Réglages') !== section) {
                vider();
                section = r.section || 'Réglages';
                sorties.push(`\n${section}`);
            }
            lignes.push([r.cle, r.type, `${r.label} : ${valeurDite(contrainte(r))}`]);
        }
        vider();
        sorties.push(`\n« shardtown module ${m.id} <réglage> » détaille un réglage.`);
        return sorties.filter(x => x !== null && x !== '').join('\n');
    },

    reglages(d, { noms = null } = {}) {
        return [
            `${d.module} sur ${vers(d.serveur)} : ${d.actif ? 'activé' : 'coupé'}.`,
            ...d.manque.map(q => `  Il manque : ${q.manque} (${q.cles.join(' ou ')}).`),
            colonnes(d.reglages.map(r => [r.cle, `${valeurDite(r.valeur, { noms, entier: d.reglages.length === 1 })}${r.regle ? '' : '  (par défaut)'}`])),
        ].join('\n');
    },

    regler(d, { noms = null } = {}) {
        const lignes = [
            ...Object.entries(d.valeurs).map(([cle, v]) => [cle, '=', valeurDite(v, { noms })]),
            ...d.retirees.map(cle => [cle, '=', '(valeur par défaut)']),
        ];
        return [
            d.essai ? `Essai sur ${vers(d.serveur)} : rien n'a été enregistré. Ces réglages passeraient :`
                : d.inchange ? `Rien à changer sur ${vers(d.serveur)} : ces réglages valaient déjà cela.`
                    : `Enregistré sur ${vers(d.serveur)}, module ${d.module} :`,
            colonnes(lignes),
            d.reservees?.length ? `Réservés au premium, donc gardés mais pas encore lus par le bot : ${d.reservees.join(', ')}.` : null,
            d.journal ? `Pour revenir en arrière : shardtown annuler ${d.journal}` : null,
        ].filter(Boolean).join('\n');
    },

    basculer(d) {
        return `Module ${d.module} ${d.actif ? 'activé' : 'coupé'} sur ${vers(d.serveur)}.`;
    },

    controle(d) {
        if (!d.constats.length && !d.echecs.length) return 'Rien à réparer : tout ce que le bot a vérifié fonctionne.';
        return [
            d.constats.length ? `À réparer :\n${colonnes(d.constats.map(c => [c.serveur || c.guildId, c.module, c.genre, c.cle || '', c.cible || '']))}` : null,
            d.echecs.length ? `Ce que le bot n'a pas réussi à faire :\n${colonnes(d.echecs.map(e => [e.serveur || e.guildId, e.module, e.quoi, e.raison, `${e.combien} fois`]))}` : null,
        ].filter(Boolean).join('\n\n');
    },

    journal(d) {
        if (!d.journal.length) return 'Le journal est vide.';
        return colonnes(d.journal.map(l => {
            const cles = [...new Set([...Object.keys(l.avant || {}), ...Object.keys(l.apres || {})])];
            return [l.id, quand(l.quand), l.par || '', l.module, SENS[l.sens] || cles.join(', ') || l.sens];
        }), { marge: '' });
    },

    annuler(d) {
        return `Ligne ${d.annule} annulée : les réglages sont revenus à ce qu'ils étaient avant.`;
    },
};

module.exports = { AFFICHAGES, colonnes, valeurDite, contrainte };
