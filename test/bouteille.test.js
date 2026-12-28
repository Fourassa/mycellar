import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as navigateur from '../public/shared/bouteille.js';
import { COULEURS } from '../server/fiche.js';

const VIN = { domaine: 'Château Pétillant', cuvee: null, appellation: 'Saint-Émilion', couleur: 'rouge', millesime: 2016, contenance_cl: 75 };

test('la recherche ignore accents, casse et ordre des mots', () => {
  assert.ok(navigateur.correspond(VIN, '2016 saint emilion'));
  assert.ok(navigateur.correspond(VIN, ''));
  assert.ok(!navigateur.correspond(VIN, 'saint emilion 2017'));
});

test('un doublon est reconnu, pas un autre millésime ni un magnum', () => {
  assert.equal(navigateur.trouverIdentique([VIN], { ...VIN, domaine: 'chateau petillant' }), VIN);
  assert.equal(navigateur.trouverIdentique([VIN], { ...VIN, millesime: 2017 }), null);
  assert.equal(navigateur.trouverIdentique([VIN], { ...VIN, contenance_cl: 150 }), null);
});

test('le navigateur et le serveur connaissent les mêmes couleurs', () => {
  assert.deepEqual(navigateur.COULEURS, COULEURS);
});

test("ce qui manque sur l'étiquette de devant dépend du type de bouteille", () => {
  assert.equal(navigateur.manqueSurEtiquette(VIN), null);
  assert.equal(navigateur.manqueSurEtiquette({ ...VIN, millesime: null }), 'le millésime');
  assert.equal(navigateur.manqueSurEtiquette({ type: 'vin' }), "le domaine, l'appellation et le millésime");
  assert.equal(navigateur.manqueSurEtiquette({ type: 'whisky', domaine: 'Distillerie', degre: null }), 'le degré');
});
