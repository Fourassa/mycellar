import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ouvrirBase } from '../server/base.js';
import { demarrer, JPEG } from './outils.js';

const VIN = { domaine: ' Château Test ', appellation: 'Margaux', couleur: 'rouge', millesime: 2015, quantite: 6, date: '2026-01-02' };

test("l'accès est refusé sans mot de passe", async (t) => {
  const { appeler, connecter } = await demarrer(t);
  assert.equal((await appeler('GET', '/api/bouteilles')).statut, 401);
  assert.equal((await appeler('GET', '/api/bouteilles', undefined, { Cookie: 'mycellar_session=9999999999999.faux' })).statut, 401);
  assert.equal((await appeler('POST', '/api/session', { mot_de_passe: 'non' })).statut, 401);
  const { entetes } = await connecter();
  assert.match(entetes.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await appeler('GET', '/api/bouteilles')).statut, 200);
});

test('les essais de mot de passe sont limités', async (t) => {
  const { appeler } = await demarrer(t);
  for (let i = 0; i < 10; i++) await appeler('POST', '/api/session', { mot_de_passe: 'non' });
  assert.equal((await appeler('POST', '/api/session', { mot_de_passe: 'non' })).statut, 429);
});

test('un formulaire venu d’un autre site est refusé', async (t) => {
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  assert.equal((await appeler('POST', '/api/bouteilles', VIN, { 'Content-Type': 'text/plain' })).statut, 415);
});

test('une fiche se crée, se corrige et se supprime', async (t) => {
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  const { corps: creee } = await appeler('POST', '/api/bouteilles', VIN);
  assert.equal(creee.domaine, 'Château Test');
  assert.equal(creee.quantite, 6);
  assert.equal(creee.contenance_cl, 75);
  assert.equal(creee.cuvee, null);

  const { corps: modifiee } = await appeler('PUT', `/api/bouteilles/${creee.id}`, { ...VIN, millesime: null, cuvee: 'Réserve' });
  assert.equal(modifiee.millesime, null);
  assert.equal(modifiee.cuvee, 'Réserve');
  assert.equal(modifiee.quantite, 6);

  assert.equal((await appeler('DELETE', `/api/bouteilles/${creee.id}`)).statut, 200);
  assert.deepEqual((await appeler('GET', '/api/bouteilles')).corps, []);
});

test('une fiche invalide est refusée avec le champ en cause', async (t) => {
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  for (const [champ, valeur] of [['domaine', ''], ['couleur', 'vert'], ['millesime', 3000], ['quantite', 0], ['date', '2026-02-31']]) {
    const { statut, corps } = await appeler('POST', '/api/bouteilles', { ...VIN, [champ]: valeur });
    assert.equal(statut, 400, champ);
    assert.equal(corps.champ, champ);
  }
});

test('les dates de garde se saisissent, s’effacent et doivent se suivre', async (t) => {
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  const { corps: creee } = await appeler('POST', '/api/bouteilles', { ...VIN, garde_debut: 2025 });
  assert.deepEqual([creee.garde_debut, creee.garde_fin], [2025, null]);

  const modifier = (fiche) => appeler('PUT', `/api/bouteilles/${creee.id}`, { ...VIN, ...fiche });
  assert.equal((await modifier({ garde_debut: 2025, garde_fin: 2035 })).corps.garde_fin, 2035);
  const inversees = await modifier({ garde_debut: 2035, garde_fin: 2025 });
  assert.deepEqual([inversees.statut, inversees.corps.champ], [400, 'garde_fin']);
  assert.equal((await modifier({})).corps.garde_debut, null);
});

test('les entrées et sorties tiennent le stock, qui ne devient jamais négatif', async (t) => {
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  const { id } = (await appeler('POST', '/api/bouteilles', VIN)).corps;
  const bouger = (type, nombre) => appeler('POST', `/api/bouteilles/${id}/mouvements`, { type, nombre, date: '2026-03-04' });

  assert.equal((await bouger('sortie', 4)).corps.quantite, 2);
  const refus = await bouger('sortie', 3);
  assert.equal(refus.statut, 409);
  assert.equal(refus.corps.erreur, 'Il ne reste que 2 bouteilles en cave');
  assert.equal((await bouger('entree', 12)).corps.quantite, 14);

  const { corps } = await appeler('GET', `/api/bouteilles/${id}/mouvements`);
  assert.deepEqual(corps.map((m) => [m.type, m.nombre]), [['entree', 12], ['sortie', 4], ['entree', 6]]);
});

test('la photo est gardée, remplacée puis effacée avec la fiche', async (t) => {
  const { appeler, connecter, dossier } = await demarrer(t);
  await connecter();
  const { id } = (await appeler('POST', '/api/bouteilles', VIN)).corps;
  const photos = () => fs.readdirSync(path.join(dossier, 'photos')).length;

  assert.equal((await appeler('PUT', `/api/bouteilles/${id}/photo`, Buffer.from('<svg onload=alert(1)>'))).statut, 415);
  assert.equal((await appeler('PUT', `/api/bouteilles/${id}/photo`, Buffer.alloc(4 * 1024 * 1024))).statut, 413);
  assert.equal((await appeler('PUT', `/api/bouteilles/${id}/photo`, JPEG)).statut, 200);
  const lue = await appeler('GET', `/api/bouteilles/${id}/photo`);
  assert.equal(lue.entetes.get('content-type'), 'image/jpeg');
  assert.deepEqual(lue.corps, JPEG);

  await appeler('PUT', `/api/bouteilles/${id}/photo`, JPEG);
  assert.equal(photos(), 1);

  const derriere = Buffer.concat([JPEG, JPEG]);
  assert.equal((await appeler('GET', `/api/bouteilles/${id}/photo_arriere`)).statut, 404);
  const { corps } = await appeler('PUT', `/api/bouteilles/${id}/photo_arriere`, derriere);
  assert.ok(corps.photo && corps.photo_arriere);
  assert.deepEqual((await appeler('GET', `/api/bouteilles/${id}/photo_arriere`)).corps, derriere);
  assert.deepEqual((await appeler('GET', `/api/bouteilles/${id}/photo`)).corps, JPEG);
  assert.equal(photos(), 2);
  await appeler('DELETE', `/api/bouteilles/${id}`);
  assert.equal(photos(), 0);
});

test('les données survivent à un redémarrage', async (t) => {
  const { appeler, connecter, dossier } = await demarrer(t);
  await connecter();
  await appeler('POST', '/api/bouteilles', VIN);
  const base = ouvrirBase(dossier);
  assert.equal(base.cave({ id: 1, role: 'admin' }).lister()[0].quantite, 6);
  base.fermer();
});

test('seul le dossier public est servi', async (t) => {
  const { appeler } = await demarrer(t);
  assert.equal((await appeler('GET', '/')).statut, 200);
  for (const chemin of ['/..%2fserver/index.js', '/%2e%2e%2fpackage.json', '/..%2f.env', '/absent.js']) {
    assert.equal((await appeler('GET', chemin)).statut, 404, chemin);
  }
});
