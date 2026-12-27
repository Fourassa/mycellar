import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  decrireEstimation, estAReviser, formaterPrix, liensRecherche, lirePrix, preparerEstimation, valeurCave,
} from '../public/shared/prix.js';

const JOUR = '2026-12-27';
const normal = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

test('lit les prix saisis à la française ou avec un point', () => {
  for (const [saisie, attendu] of [
    ['24,90', 2490], ['24.9', 2490], ['24', 2400], ['1 234,50 €', 123450],
    ['1\u202f234,50\u00a0€', 123450], [19.99, 1999], ['0,01', 1], ['1000000', 100_000_000],
  ]) assert.equal(lirePrix(saisie), attendu, String(saisie));
});

test('refuse les prix invalides ou ambigus', () => {
  for (const s of ['', 'abc', '-5', '0', '1.234,50', '1,234', '12,', '1e3', '1000000,01', null]) {
    assert.throws(() => lirePrix(s), Error, String(s));
  }
});

test('prépare une estimation avec source et date', () => {
  assert.deepEqual(preparerEstimation({ prix: '30', source: ' iDealwine ', date: '2026-11-02' }, JOUR),
    { prix_centimes: 3000, prix_source: 'iDealwine', prix_date: '2026-11-02' });
  assert.equal(preparerEstimation({ prix: '30', source: 'caviste' }, JOUR).prix_date, JOUR);
});

test('un prix vide efface toute l’estimation', () => {
  const vide = { prix_centimes: null, prix_source: null, prix_date: null };
  assert.deepEqual(preparerEstimation({ prix: ' ', source: 'caviste', date: JOUR }, JOUR), vide);
  assert.deepEqual(preparerEstimation(undefined, JOUR), vide);
});

test('refuse une source absente et une date fausse ou future', () => {
  assert.throws(() => preparerEstimation({ prix: '30' }, JOUR), /source/);
  for (const date of ['2026-02-30', '27/12/2026', '2026-12-28']) {
    assert.throws(() => preparerEstimation({ prix: '30', source: 'x', date }, JOUR), /[Dd]ate/, date);
  }
});

test('signale une estimation de plus de douze mois', () => {
  const b = (prix_date) => ({ prix_centimes: 1000, prix_date });
  assert.equal(estAReviser(b('2025-12-27'), JOUR), false);
  assert.equal(estAReviser(b('2025-12-26'), JOUR), true);
  assert.equal(estAReviser(b(null), JOUR), true);
  assert.equal(estAReviser({ prix_centimes: null }, JOUR), false);
  assert.equal(estAReviser(b('2024-02-29'), '2025-02-28'), false);
  assert.equal(estAReviser(b('2024-02-29'), '2025-03-01'), true);
});

test('calcule la valeur de la cave en dénombrant les prix manquants', () => {
  assert.deepEqual(valeurCave([
    { quantite: 3, prix_centimes: 1010, prix_date: JOUR },
    { quantite: 2, prix_centimes: 2000, prix_date: '2024-01-01' },
    { quantite: 4, prix_centimes: null },
    { quantite: 0, prix_centimes: 99999, prix_date: JOUR },
  ], JOUR), { total_centimes: 7030, bouteilles: 9, estimees: 5, sans_prix: 4, a_reviser: 2, complet: false });
});

test('une cave vide vaut zéro et est complète', () => {
  const v = valeurCave([], JOUR);
  assert.equal(v.total_centimes, 0);
  assert.equal(v.complet, true);
});

test('affiche prix, source et date', () => {
  assert.equal(normal(formaterPrix(123450)), '1 234,50 €');
  assert.equal(normal(decrireEstimation({ prix_centimes: 2490, prix_source: "prix d'achat", prix_date: JOUR })),
    "24,90 € · prix d'achat · 27/12/2026");
  assert.equal(decrireEstimation({ prix_centimes: null }), 'Prix inconnu');
});

test('construit des liens de recherche encodés', () => {
  const liens = liensRecherche({ domaine: 'Clos & Fils', cuvee: null, appellation: 'Saint-Émilion', millesime: 2015 });
  assert.equal(liens.length, 2);
  for (const { url } of liens) {
    assert.equal([...new URL(url).searchParams.values()][0], 'Clos & Fils Saint-Émilion 2015');
  }
  assert.deepEqual(liensRecherche({ millesime: 2015 }), []);
});

test('la migration ajoute les champs et refuse un prix nul ou négatif', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE bouteilles (id INTEGER PRIMARY KEY)');
  db.exec('INSERT INTO bouteilles (id) VALUES (1)');
  db.exec(readFileSync(new URL('../server/migrations/003-prix.sql', import.meta.url), 'utf8'));
  assert.equal(db.prepare('SELECT prix_centimes FROM bouteilles').get().prix_centimes, null);
  db.exec("UPDATE bouteilles SET prix_centimes = 2490, prix_source = 'caviste', prix_date = '2026-12-27'");
  assert.throws(() => db.exec('UPDATE bouteilles SET prix_centimes = 0'), /CHECK/);
});
