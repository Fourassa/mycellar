import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { correspond, resume, trouverIdentique } from '../public/shared/bouteille.js';
import { conseiller } from '../public/shared/garde.js';
import { liensRecherche } from '../public/shared/prix.js';
import { TYPES } from '../public/shared/types.js';
import { ouvrirBase } from '../server/base.js';
import { demarrer } from './outils.js';

const WHISKY = { type: 'whisky', domaine: 'Distillerie Exemple', cuvee: 'Fût de sherry', region: 'Islay', age: 16, degre: 43.5, contenance_cl: 70 };

test('une fiche sans type est un vin, un type inconnu est refusé', async (t) => {
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  assert.equal((await appeler('POST', '/api/bouteilles', { domaine: 'Château Test' })).corps.type, 'vin');
  for (const type of Object.keys(TYPES)) {
    assert.equal((await appeler('POST', '/api/bouteilles', { type, domaine: 'Test' })).corps.type, type);
  }
  for (const [champ, valeur] of [['type', 'soda'], ['age', 0], ['age', 12.5], ['degre', 101]]) {
    const { statut, corps } = await appeler('POST', '/api/bouteilles', { ...WHISKY, [champ]: valeur });
    assert.deepEqual([statut, corps.champ], [400, champ]);
  }
});

test('les champs étrangers au type ne sont pas gardés', async (t) => {
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  const vin = { domaine: 'Test', appellation: 'Margaux', couleur: 'rouge', garde_debut: 2027, garde_fin: 2035 };
  const { corps: creee } = await appeler('POST', '/api/bouteilles', { ...vin, age: 12, degre: 13 });
  assert.deepEqual([creee.couleur, creee.age, creee.degre], ['rouge', null, null]);

  const changer = async (type) => (await appeler('PUT', `/api/bouteilles/${creee.id}`, { ...vin, type, age: 12, degre: 40 })).corps;
  const whisky = await changer('whisky');
  assert.deepEqual([whisky.appellation, whisky.couleur, whisky.garde_debut, whisky.garde_fin], [null, null, null, null]);
  assert.deepEqual([whisky.age, whisky.degre, whisky.quantite], [12, 40, 1]);
  assert.equal((await changer('autre')).garde_fin, 2035);
});

test("les spiritueux d'un membre restent dans sa cave", async (t) => {
  const { membre, connecter, appeler } = await demarrer(t);
  await connecter();
  const alice = membre('alice@exemple.fr');
  const { id } = (await alice.appeler('POST', '/api/bouteilles', WHISKY)).corps;
  assert.deepEqual((await appeler('GET', '/api/bouteilles')).corps, []);
  assert.equal((await appeler('PUT', `/api/bouteilles/${id}`, { ...WHISKY, type: 'rhum' })).statut, 404);
  assert.equal((await alice.appeler('GET', `/api/bouteilles/${id}`)).corps.type, 'whisky');
});

test('un spiritueux se cherche et se résume par son type, son âge et son degré', () => {
  assert.equal(resume(WHISKY), 'Whisky, 16 ans, 43,5 % vol.');
  assert.ok(correspond(WHISKY, 'whisky 16 ans islay'));
  assert.ok(!correspond(WHISKY, 'rhum'));
  assert.equal(trouverIdentique([WHISKY], { ...WHISKY }), WHISKY);
  assert.equal(trouverIdentique([WHISKY], { ...WHISKY, age: 12 }), null);
  assert.equal(trouverIdentique([WHISKY], { ...WHISKY, type: 'rhum' }), null);
});

test('les durées de garde du vin ne s’appliquent pas aux autres bouteilles', () => {
  // Même avec un nom de région viticole et une année.
  for (const type of ['whisky', 'rhum', 'spiritueux']) {
    const conseil = conseiller({ type, region: 'Bordeaux', couleur: 'rouge', millesime: 2000 }, 2026);
    assert.deepEqual([conseil.statut, conseil.estimation], ['sans_limite', null]);
  }
  assert.equal(conseiller({ type: 'autre', millesime: 2000 }, 2026).statut, 'inconnu');
  assert.equal(conseiller({ type: 'spiritueux', garde_fin: 2025 }, 2026).statut, 'depassee');
});

test('les liens de prix mènent à un marchand du type de bouteille', () => {
  const noms = (type) => liensRecherche({ ...WHISKY, type }).map((l) => l.nom);
  assert.deepEqual(noms('whisky'), ['La Maison du Whisky']);
  assert.deepEqual(noms('rhum'), ['La Maison du Whisky', 'Rhum Attitude']);
  assert.deepEqual(noms('vin'), ['iDealwine', 'Vivino']);
  assert.deepEqual(noms('autre'), []);
  assert.equal(new URL(liensRecherche(WHISKY)[0].url).searchParams.get('q'), 'Distillerie Exemple Fût de sherry 16 ans');
});

test('les fiches existantes deviennent des vins, sans perte', (t) => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'mycellar-'));
  t.after(() => fs.rmSync(dossier, { recursive: true }));
  const db = new DatabaseSync(path.join(dossier, 'cave.sqlite'));
  const migrations = path.join(import.meta.dirname, '../server/migrations');
  db.exec('CREATE TABLE migrations (nom TEXT PRIMARY KEY, appliquee_le TEXT NOT NULL)');
  for (const nom of fs.readdirSync(migrations).sort().filter((n) => n < '006')) {
    db.exec(fs.readFileSync(path.join(migrations, nom), 'utf8'));
    db.prepare("INSERT INTO migrations VALUES (?, 'x')").run(nom);
  }
  db.exec(`INSERT INTO bouteilles (id, compte_id, domaine, couleur, garde_fin, cree_le, modifie_le) VALUES (7, 1, 'Ancien', 'rouge', 2030, 'x', 'x');
    INSERT INTO mouvements (bouteille_id, type, nombre, date, cree_le) VALUES (7, 'entree', 3, '2026-01-01', 'x')`);
  db.close();
  const base = ouvrirBase(dossier);
  const [fiche] = base.cave({ id: 1, role: 'admin' }).lister();
  base.fermer();
  assert.deepEqual([fiche.id, fiche.type, fiche.couleur, fiche.garde_fin, fiche.quantite], [7, 'vin', 'rouge', 2030, 3]);
});
