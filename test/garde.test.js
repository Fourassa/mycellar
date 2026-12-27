import test from 'node:test';
import assert from 'node:assert/strict';
import { classerCave, conseiller, dureeDeGarde, normaliser, STATUTS } from '../public/shared/garde.js';
import { APPELLATIONS, GENERIQUE, REGIONS } from '../public/shared/garde-durees.js';

const ANNEE = 2026;
const statut = (bouteille) => conseiller(bouteille, ANNEE).statut;
const pauillac = (millesime, reste = {}) => ({ appellation: 'Pauillac', couleur: 'rouge', millesime, ...reste });

test('chaque durée est cohérente et sourcée', () => {
  for (const { noms, durees, sources } of [...APPELLATIONS, ...REGIONS, GENERIQUE]) {
    assert.ok(sources.length > 0 && sources.every(({ url }) => url.startsWith('https://')), noms.join());
    for (const [debut, fin, grand = fin] of Object.values(durees)) {
      assert.ok(debut >= 0 && debut <= fin && fin <= grand, noms.join());
    }
  }
});

test('aucune appellation ne figure deux fois pour la même couleur', () => {
  const vues = new Set();
  for (const { noms, durees } of APPELLATIONS) {
    for (const nom of noms) {
      for (const couleur of Object.keys(durees)) {
        const cle = `${normaliser(nom)}|${couleur}`;
        assert.ok(!vues.has(cle), cle);
        vues.add(cle);
      }
    }
  }
});

test('les quatre statuts, aux années charnières (Pauillac : 10 à 20 ans)', () => {
  assert.equal(statut(pauillac(2017)), 'a_garder');
  assert.equal(statut(pauillac(2016)), 'a_boire');
  assert.equal(statut(pauillac(2009)), 'a_boire');
  assert.equal(statut(pauillac(2008)), 'prioritaire');
  assert.equal(statut(pauillac(2006)), 'prioritaire');
  assert.equal(statut(pauillac(1995)), 'depassee');
});

test('un grand millésime possible reste prioritaire au lieu d’être dépassé', () => {
  const conseil = conseiller(pauillac(2000), ANNEE);
  assert.equal(conseil.statut, 'prioritaire');
  assert.match(conseil.explication, /2020.*2030/);
  assert.equal(statut(pauillac(1996)), 'prioritaire');
});

test('une fenêtre courte devient prioritaire sa dernière année', () => {
  const beaujolais = (millesime) => statut({ appellation: 'Beaujolais', couleur: 'rouge', millesime });
  assert.deepEqual([2026, 2025, 2024, 2023].map(beaujolais), ['a_garder', 'a_boire', 'prioritaire', 'depassee']);
});

test('l’appellation est reconnue malgré accents, sigles et noms de climat', () => {
  const nom = (appellation, couleur) => {
    const trouve = dureeDeGarde({ appellation, couleur });
    return [trouve.niveau, trouve.nom];
  };
  assert.deepEqual(nom('Appellation Saint-Estèphe Contrôlée', 'rouge'), ['appellation', 'Saint-Estèphe']);
  assert.deepEqual(nom('ST EMILION GRAND CRU CLASSÉ', 'rouge'), ['appellation', 'Saint-Émilion grand cru']);
  assert.deepEqual(nom('Chablis 1er Cru Montmains', 'blanc'), ['appellation', 'Chablis premier cru']);
  assert.deepEqual(nom('Haut-Médoc AOC', 'rouge'), ['appellation', 'Haut-Médoc']);
  assert.deepEqual(nom('Crémant de Loire', 'effervescent'), ['appellation', 'Crémant']);
  assert.deepEqual(nom('Barolo DOCG', 'rouge'), ['appellation', 'Barolo']);
});

test('un nom proche n’emprunte pas la durée d’un grand cru', () => {
  assert.equal(dureeDeGarde({ appellation: 'Bidon-Montrachet', region: 'Bourgogne', couleur: 'blanc' }).niveau, 'region');
  assert.equal(dureeDeGarde({ appellation: 'Gevrey-Chambertin', couleur: 'rouge' }).duree[1], 15);
});

test('repli sur la région, puis sur la couleur', () => {
  assert.equal(dureeDeGarde({ appellation: 'Inconnue', region: 'Vallée du Rhône', couleur: 'rouge' }).niveau, 'region');
  assert.equal(dureeDeGarde({ appellation: 'Alsace', couleur: 'blanc' }).niveau, 'region');
  assert.equal(dureeDeGarde({ appellation: 'Inconnue', region: 'Ailleurs', couleur: 'rouge' }).niveau, 'couleur');
  assert.equal(dureeDeGarde({ appellation: null, region: null, couleur: null }), null);
});

test('la couleur est déduite quand l’appellation n’en a qu’une', () => {
  assert.equal(dureeDeGarde({ appellation: 'Pauillac' }).couleur, 'rouge');
  assert.equal(dureeDeGarde({ appellation: 'Sauternes', couleur: 'blanc' }).couleur, 'moelleux');
  assert.equal(dureeDeGarde({ appellation: 'Champagne', couleur: 'rosé' }).couleur, 'effervescent');
  assert.match(conseiller({ appellation: 'Chinon', millesime: 2020 }, ANNEE).explication, /couleur/);
  assert.match(conseiller({ appellation: 'Porto', couleur: 'fortifié', millesime: 2000 }, ANNEE).explication, /Pas de durée/);
});

test('la couleur accepte un accent décomposé', () => {
  assert.equal(dureeDeGarde({ appellation: 'Tavel', couleur: 'rose\u0301' }).niveau, 'appellation');
});

test('sans millésime : l’année d’ajout sert pour les bulles, sinon on demande', () => {
  const champagne = { appellation: 'Champagne', couleur: 'effervescent', millesime: null, cree_le: '2024-05-02T10:00:00Z' };
  const conseil = conseiller(champagne, ANNEE);
  assert.deepEqual([conseil.fenetre.debut, conseil.fenetre.fin, conseil.fenetre.depuis], [2024, 2027, 'ajout']);
  assert.equal(statut(pauillac(null, { cree_le: '2024-05-02' })), 'inconnu');
});

test('les dates saisies l’emportent, ensemble ou séparément', () => {
  const conseil = conseiller(pauillac(2018, { garde_debut: 2024, garde_fin: 2040 }), ANNEE);
  assert.equal(conseil.statut, 'a_boire');
  assert.equal(conseil.corrigee, true);
  assert.equal(conseil.estimation.debut, 2028);

  assert.equal(statut(pauillac(2018, { garde_debut: 2025 })), 'a_boire');
  assert.equal(statut(pauillac(2000, { garde_fin: 2025 })), 'depassee');
  assert.equal(statut({ millesime: null, garde_fin: 2030 }), 'a_boire');
  assert.equal(statut({ millesime: null, garde_debut: 2030 }), 'a_garder');
});

test('une saisie qui croise l’estimation la repousse ; deux saisies inversées sont signalées', () => {
  const { fenetre } = conseiller(pauillac(2018, { garde_fin: 2025 }), ANNEE);
  assert.deepEqual([fenetre.debut, fenetre.fin], [2025, 2025]);
  const inverse = conseiller(pauillac(2018, { garde_debut: 2030, garde_fin: 2025 }), ANNEE);
  assert.equal(inverse.statut, 'inconnu');
  assert.match(inverse.explication, /inversées/);
});

test('classerCave ignore les bouteilles épuisées et trie par urgence', () => {
  const groupes = classerCave([
    pauillac(2016, { id: 1, quantite: 2 }),
    pauillac(2010, { id: 2, quantite: 1 }),
    pauillac(2012, { id: 3, quantite: 0 }),
    pauillac(2022, { id: 4, quantite: 6 }),
  ], ANNEE);
  assert.deepEqual(Object.keys(groupes), Object.keys(STATUTS));
  assert.deepEqual(groupes.a_boire.map(({ bouteille }) => bouteille.id), [2, 1]);
  assert.deepEqual(groupes.a_garder.map(({ bouteille }) => bouteille.id), [4]);
});
