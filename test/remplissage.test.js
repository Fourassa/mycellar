import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nomCase } from '../public/shared/rangement.js';
import { ordreCases, prochaineCase, repartirEntrees } from '../public/shared/remplissage.js';
import { demarrer } from './outils.js';

const ZONE = { nom: 'Casier', colonnes: 3, lignes: 2 };
const VIN = { domaine: 'Château Test', couleur: 'rouge', millesime: 2015 };

test('les cases sont demandées ligne par ligne, ou colonne par colonne', () => {
  assert.deepEqual(ordreCases(ZONE, 'lignes').map(nomCase), ['A1', 'B1', 'C1', 'A2', 'B2', 'C2']);
  assert.deepEqual(ordreCases(ZONE, 'colonnes').map(nomCase), ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
});

test('la case suivante saute les cases prises et reprend au début', () => {
  const suivante = (exclues, depuis) => {
    const c = prochaineCase(ZONE, 'lignes', new Set(exclues), depuis);
    return c && nomCase(c);
  };
  assert.equal(suivante([]), 'A1');
  assert.equal(suivante(['1-1', '2-1']), 'C1');
  assert.equal(suivante(['1-1', '3-1'], { colonne: 2, ligne: 1 }), 'A2');
  assert.equal(suivante(['3-2'], { colonne: 3, ligne: 2 }), 'A1');
  assert.equal(suivante(['1-1', '2-1', '3-1', '1-2', '2-2', '3-2']), null);
});

test('les bouteilles déjà notées en cave ne sont pas comptées deux fois', () => {
  assert.deepEqual(repartirEntrees(0, 2), { dejaNotees: 0, entrees: 2 });
  assert.deepEqual(repartirEntrees(1, 3), { dejaNotees: 1, entrees: 2 });
  assert.deepEqual(repartirEntrees(6, 2), { dejaNotees: 2, entrees: 0 });
});

async function preparer(t) {
  const serveur = await demarrer(t);
  await serveur.connecter();
  const { corps: zone } = await serveur.appeler('POST', '/api/zones', ZONE);
  return { ...serveur, zone, place: (colonne, ligne) => ({ zone_id: zone.id, colonne, ligne }) };
}

test('une fiche se crée déjà rangée, ou pas du tout si une case est prise', async (t) => {
  const { appeler, place } = await preparer(t);
  const { statut, corps } = await appeler('POST', '/api/bouteilles', { ...VIN, quantite: 2, places: [place(1, 1), place(2, 1)] });
  assert.equal(statut, 200);
  assert.deepEqual([corps.quantite, corps.places.map(nomCase)], [2, ['A1', 'B1']]);

  // Renvoyer la même demande après une réponse perdue ne crée pas de doublon.
  assert.equal((await appeler('POST', '/api/bouteilles', { ...VIN, quantite: 2, places: [place(3, 1), place(1, 1)] })).statut, 409);
  assert.equal((await appeler('POST', '/api/bouteilles', { ...VIN, places: [place(3, 1), place(1, 2)] })).statut, 409);
  assert.equal((await appeler('GET', '/api/bouteilles')).corps.length, 1);
});

test('une fiche existante reçoit des bouteilles rangées, tout ou rien', async (t) => {
  const { appeler, membre, place } = await preparer(t);
  const { corps: vin } = await appeler('POST', '/api/bouteilles', { ...VIN, quantite: 1 });
  const ranger = (contenu, par = appeler) => par('POST', `/api/bouteilles/${vin.id}/rangement`, contenu);

  const { corps: sansEntree } = await ranger({ places: [place(1, 1)] });
  assert.deepEqual([sansEntree.quantite, sansEntree.places.length], [1, 1]);
  const { corps: apres } = await ranger({ entrees: 2, places: [place(2, 1), place(3, 1)] });
  assert.deepEqual([apres.quantite, apres.places.map(nomCase)], [3, ['A1', 'B1', 'C1']]);

  assert.equal((await ranger({ entrees: 2, places: [place(1, 2), place(1, 1)] })).statut, 409);
  assert.equal((await ranger({ entrees: 0, places: [place(1, 2)] })).statut, 409);
  assert.equal((await ranger({ entrees: 1, places: [place(1, 3)] })).statut, 400);
  const { corps: intacte } = await appeler('GET', `/api/bouteilles/${vin.id}`);
  assert.deepEqual([intacte.quantite, intacte.places.length], [3, 3]);

  assert.equal((await ranger({ entrees: 1, places: [] }, membre('autre@exemple.fr').appeler)).statut, 404);
});
