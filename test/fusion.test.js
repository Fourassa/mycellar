import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { comparerFiches } from '../public/shared/fusion.js';
import { rapprocher, trouverRessemblantes } from '../public/shared/ressemblance.js';
import { LIMITES } from '../server/base.js';
import { demarrer, JPEG } from './outils.js';

const VIN = { type: 'vin', domaine: 'Château Montrose', cuvee: null, appellation: 'Saint-Estèphe', couleur: 'rouge', millesime: 2015, contenance_cl: 75 };
const ressemble = (a, b) => trouverRessemblantes([{ ...VIN, ...a }], { ...VIN, ...b }).length === 1;

test('une autre lecture de la même étiquette est rapprochée', () => {
  assert.ok(ressemble({}, { domaine: 'Ch. Montrosse' }));
  assert.ok(ressemble({}, { millesime: null, couleur: null, appellation: null }));
  assert.ok(ressemble({}, { appellation: 'Saint-Estèphe Grand Cru Classé' }));
  assert.ok(ressemble({ domaine: 'Guigal', cuvee: 'La Landonne' }, { domaine: 'La Landonne', cuvee: 'E. Guigal' }));
  assert.ok(ressemble({ couleur: 'blanc' }, { couleur: 'moelleux' }));
});

test('une bouteille différente n’est pas rapprochée', () => {
  for (const autre of [{ millesime: 2016 }, { contenance_cl: 150 }, { couleur: 'blanc' }, { type: 'autre' }, { domaine: 'Château Margaux' },
    { domaine: 'Château Latour' }, { appellation: 'Saint-Émilion' }]) {
    assert.ok(!ressemble({}, autre), JSON.stringify(autre));
  }
  assert.ok(!ressemble({ domaine: 'Guigal', appellation: 'Côtes du Rhône' }, { domaine: 'Guigal', appellation: 'Côte-Rôtie' }));
  assert.ok(!ressemble({ domaine: 'Penfolds', cuvee: 'Bin 389' }, { domaine: 'Penfolds', cuvee: 'Bin 407' }));
  assert.ok(!ressemble({ domaine: 'Château Beaumont' }, { domaine: 'Château Grand Cru' }));
});

test('une fiche identique passe avant les ressemblantes, et jamais la fiche elle-même', () => {
  const [a, b] = [{ ...VIN, id: 1, domaine: 'Montrosse' }, { ...VIN, id: 2 }];
  assert.deepEqual(rapprocher([a, b], VIN), { certain: true, candidates: [b] });
  assert.deepEqual(rapprocher([a], VIN), { certain: false, candidates: [a] });
  assert.deepEqual(trouverRessemblantes([a, b], b), [a]);
});

test('la comparaison complète les manques et liste les seuls vrais désaccords', () => {
  const a = { ...VIN, region: null, notes: 'Cadeau', emplacement: 'Étagère', prix_centimes: 5000, prix_source: 'Caviste', prix_date: '2026-01-01' };
  const b = { ...VIN, domaine: 'chateau montrose', region: 'Bordeaux', millesime: 2016, notes: 'Achat', prix_centimes: 6000, prix_source: 'Site', prix_date: '2026-02-02' };
  const { fiche, choix } = comparerFiches(a, b);
  assert.deepEqual([fiche.domaine, fiche.region, fiche.millesime, fiche.notes, fiche.emplacement], ['Château Montrose', 'Bordeaux', 2015, 'Cadeau\nAchat', 'Étagère']);
  assert.deepEqual(choix.map((c) => c.champs[0]), ['millesime', 'prix_centimes']);
  assert.deepEqual(choix[1].b, { prix_centimes: 6000, prix_source: 'Site', prix_date: '2026-02-02' });
  const longs = comparerFiches({ ...VIN, emplacement: 'x'.repeat(150) }, { ...VIN, emplacement: 'y'.repeat(150) });
  assert.deepEqual([longs.fiche.emplacement.length, longs.choix.map((c) => c.champs)], [150, [['emplacement']]]);
});

async function deuxFiches(client) {
  const { appeler } = client;
  const { corps: zone } = await appeler('POST', '/api/zones', { nom: 'Cave', colonnes: 3, lignes: 3 });
  const creer = async (donnees, ligne) => (await appeler('POST', '/api/bouteilles', {
    ...VIN, ...donnees, quantite: 2, date: '2026-01-01', places: [{ zone_id: zone.id, colonne: 1, ligne }],
  })).corps;
  return [await creer({}, 1), await creer({ domaine: 'Montrosse', region: 'Bordeaux' }, 2)];
}

test('la fusion garde le stock, les cases, l’historique et toutes les photos', async (t) => {
  const { appeler, connecter, dossier } = await demarrer(t);
  await connecter();
  const [a, b] = await deuxFiches({ appeler });
  const photo = (octet) => Buffer.concat([JPEG, Buffer.from([octet])]);
  await appeler('PUT', `/api/bouteilles/${a.id}/photo`, photo(1));
  await appeler('PUT', `/api/bouteilles/${b.id}/photo`, photo(2));
  await appeler('PUT', `/api/bouteilles/${b.id}/photo_arriere`, photo(3));
  await appeler('POST', `/api/bouteilles/${b.id}/mouvements`, { type: 'sortie', nombre: 1, date: '2026-02-01', motif: 'Bue', places: [] });

  const { statut, corps } = await appeler('POST', `/api/bouteilles/${a.id}/fusion`, { autre: b.id, fiche: comparerFiches(a, b).fiche, photo_autre: true });
  assert.equal(statut, 200);
  assert.deepEqual([corps.id, corps.quantite, corps.domaine, corps.region], [a.id, 3, 'Château Montrose', 'Bordeaux']);
  assert.deepEqual(corps.places.map((p) => p.ligne), [1, 2]);
  assert.equal((await appeler('GET', `/api/bouteilles/${a.id}/mouvements`)).corps.length, 3);
  assert.deepEqual((await appeler('GET', `/api/bouteilles/${a.id}/photo`)).corps, photo(2));
  assert.deepEqual((await appeler('GET', `/api/bouteilles/${a.id}/photo_arriere`)).corps, photo(3));
  const [gardee] = corps.photos_gardees;
  assert.deepEqual((await appeler('GET', `/api/bouteilles/${a.id}/photos/${gardee}`)).corps, photo(1));
  assert.equal((await appeler('GET', `/api/bouteilles/${b.id}`)).statut, 404);
  assert.equal((await appeler('GET', '/api/bouteilles')).corps.length, 1);

  await appeler('DELETE', `/api/bouteilles/${a.id}`);
  assert.deepEqual(fs.readdirSync(path.join(dossier, 'photos')), []);
});

test('une fusion refusée ne change rien', async (t) => {
  const { membre, base } = await demarrer(t);
  const [moi, voisin] = [membre('moi@exemple.fr'), membre('voisin@exemple.fr')];
  const [a, b] = await deuxFiches(moi);
  const [ailleurs] = await deuxFiches(voisin);
  const fusionner = (autre, fiche = VIN) => moi.appeler('POST', `/api/bouteilles/${a.id}/fusion`, { autre, fiche });
  assert.equal((await fusionner(a.id)).statut, 400);
  assert.equal((await fusionner(ailleurs.id)).statut, 404);
  assert.equal((await fusionner(b.id, { ...VIN, domaine: '' })).statut, 400);
  assert.equal((await voisin.appeler('POST', `/api/bouteilles/${ailleurs.id}/fusion`, { autre: b.id, fiche: VIN })).statut, 404);
  const cave = base.cave({ id: moi.id, role: 'membre' });
  for (let i = 1; i < LIMITES.mouvements; i += 1) cave.ajouterMouvement(b.id, { type: 'entree', nombre: 1, motif: null });
  assert.equal((await fusionner(b.id)).statut, 409);
  assert.deepEqual((await moi.appeler('GET', '/api/bouteilles')).corps.map((f) => f.places.length), [1, 1]);
});
