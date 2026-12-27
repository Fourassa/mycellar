import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { correspond } from '../public/shared/bouteille.js';
import { casesALiberer, decrirePlaces, deplacerGroupe, horsTaille, lireCase, nomCase, repartirGroupe } from '../public/shared/rangement.js';
import { ouvrirBase } from '../server/base.js';
import { demarrer } from './outils.js';

const VIN = { domaine: 'Château Test', couleur: 'rouge', millesime: 2015, quantite: 3 };
const ZONE = { nom: 'Cave du fond', colonnes: 4, lignes: 5 };

async function preparer(t) {
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  const { corps: vin } = await appeler('POST', '/api/bouteilles', VIN);
  const { corps: zone } = await appeler('POST', '/api/zones', ZONE);
  const ranger = (colonne, ligne, id = vin.id) =>
    appeler('POST', `/api/bouteilles/${id}/places`, { zone_id: zone.id, colonne, ligne });
  const sortir = (nombre, places) => appeler('POST', `/api/bouteilles/${vin.id}/mouvements`, { type: 'sortie', nombre, places });
  return { appeler, vin, zone, ranger, sortir };
}

test('une case se note colonne en lettre puis ligne en nombre', () => {
  assert.equal(nomCase({ colonne: 2, ligne: 3 }), 'B3');
  assert.deepEqual(lireCase(ZONE, ' b ', '3'), { colonne: 2, ligne: 3 });
  for (const [colonne, ligne] of [['E', '1'], ['', '1'], ['AB', '1'], ['2', '1']]) assert.throws(() => lireCase(ZONE, colonne, ligne), /A à D/);
  for (const ligne of ['0', '6', '', '1.5', 'A']) assert.throws(() => lireCase(ZONE, 'A', ligne), /1 à 5/);
});

test('la recherche trouve une bouteille par sa zone et sa case', () => {
  const vin = { ...VIN, places: [{ zone: 'Cave du fond', colonne: 1, ligne: 2 }, { zone: 'Cave du fond', colonne: 2, ligne: 3 }, { zone: 'Garage', colonne: 3, ligne: 1 }] };
  assert.equal(decrirePlaces(vin), 'Cave du fond : A2, B3 · Garage : C1');
  assert.ok(correspond(vin, 'garage'));
  assert.ok(correspond(vin, 'b3 test'));
  assert.ok(!correspond(vin, 'd4'));
});

test('une sortie ne demande la case que s’il y a un choix', () => {
  const vin = (quantite, rangees) => ({ quantite, places: Array(rangees).fill({}) });
  assert.equal(casesALiberer(vin(3, 0), 1).aDemander, false);
  assert.equal(casesALiberer(vin(3, 3), 3).aDemander, false);
  assert.deepEqual(casesALiberer(vin(6, 4), 3), { min: 1, max: 3, aDemander: true });
  assert.deepEqual(casesALiberer(vin(6, 2), 3), { min: 0, max: 2, aDemander: true });
});

test('une zone se crée, se renomme, s’agrandit et refuse un nom déjà pris', async (t) => {
  const { appeler, zone } = await preparer(t);
  assert.deepEqual(zone, { id: zone.id, ...ZONE, occupees: 0 });
  assert.equal((await appeler('POST', '/api/zones', { ...ZONE, nom: ' cave du FOND ' })).statut, 409);
  const { corps } = await appeler('PUT', `/api/zones/${zone.id}`, { nom: 'Cellier', colonnes: 6, lignes: 8 });
  assert.deepEqual([corps.nom, corps.colonnes, corps.lignes], ['Cellier', 6, 8]);
  for (const [champ, valeur] of [['nom', ' '], ['colonnes', 27], ['colonnes', 0], ['lignes', 1.5], ['lignes', 101]]) {
    const refus = await appeler('POST', '/api/zones', { ...ZONE, nom: 'Autre', [champ]: valeur });
    assert.deepEqual([refus.statut, refus.corps.champ], [400, champ]);
  }
  assert.equal((await appeler('PUT', '/api/zones/999', ZONE)).statut, 404);
});

test('une case ne reçoit qu’une bouteille, et une fiche pas plus que son stock', async (t) => {
  const { appeler, zone, ranger } = await preparer(t);
  const { corps } = await ranger(2, 3);
  assert.deepEqual(corps.places.map(({ id, ...p }) => p), [{ zone_id: zone.id, zone: ZONE.nom, colonne: 2, ligne: 3 }]);
  const { corps: autre } = await appeler('POST', '/api/bouteilles', { ...VIN, domaine: 'Autre' });
  const refus = await ranger(2, 3, autre.id);
  assert.deepEqual([refus.statut, refus.corps.erreur], [409, 'La case B3 est déjà occupée par Château Test']);
  assert.equal((await ranger(5, 1)).statut, 400);
  await ranger(1, 1);
  await ranger(1, 2);
  assert.equal((await ranger(1, 3)).statut, 409);
  const liste = (await appeler('GET', '/api/bouteilles')).corps;
  assert.deepEqual(liste.map((b) => [b.domaine, b.places.map(nomCase)]), [['Autre', []], ['Château Test', ['A1', 'A2', 'B3']]]);
  assert.equal((await appeler('GET', '/api/zones')).corps[0].occupees, 3);
});

test('retirer une bouteille de sa case ne change pas le stock', async (t) => {
  const { appeler, vin, ranger } = await preparer(t);
  const { corps } = await ranger(1, 1);
  const chemin = `/api/bouteilles/${vin.id}/places/${corps.places[0].id}`;
  const { corps: apres } = await appeler('DELETE', chemin);
  assert.deepEqual([apres.quantite, apres.places], [3, []]);
  assert.equal((await appeler('DELETE', chemin)).statut, 404);
});

test('une sortie libère les cases choisies', async (t) => {
  const { appeler, vin, ranger, sortir } = await preparer(t);
  await ranger(1, 1);
  await ranger(1, 2);
  const { corps: { places } } = await ranger(1, 3);

  const sansChoix = await sortir(1);
  assert.equal(sansChoix.statut, 409);
  assert.match(sansChoix.corps.erreur, /quelles cases/);
  assert.equal((await appeler('GET', `/api/bouteilles/${vin.id}`)).corps.quantite, 3);
  assert.equal((await sortir(1, [places[0].id, places[1].id])).statut, 400);
  assert.equal((await sortir(1, [999])).statut, 409);

  const { corps } = await sortir(1, [places[1].id]);
  assert.deepEqual([corps.quantite, corps.places.map(nomCase)], [2, ['A1', 'A3']]);
  const { corps: vide } = await sortir(2);
  assert.deepEqual([vide.quantite, vide.places], [0, []]);
});

test('une bouteille non rangée peut sortir sans toucher aux cases', async (t) => {
  const { ranger, sortir } = await preparer(t);
  await ranger(1, 1);
  const { corps } = await sortir(2);
  assert.deepEqual([corps.quantite, corps.places.length], [1, 1]);
});

test('une zone ne rétrécit pas sur des bouteilles, et sa suppression les garde en cave', async (t) => {
  const { appeler, vin, zone, ranger } = await preparer(t);
  await ranger(4, 5);
  assert.equal((await appeler('PUT', `/api/zones/${zone.id}`, { ...ZONE, colonnes: 3 })).statut, 409);
  assert.equal((await appeler('PUT', `/api/zones/${zone.id}`, { ...ZONE, lignes: 4 })).statut, 409);
  assert.equal((await appeler('DELETE', `/api/zones/${zone.id}`)).statut, 200);
  const { corps } = await appeler('GET', `/api/bouteilles/${vin.id}`);
  assert.deepEqual([corps.quantite, corps.places], [3, []]);
});

test('supprimer une fiche libère ses cases', async (t) => {
  const { appeler, vin, ranger } = await preparer(t);
  await ranger(1, 1);
  await appeler('DELETE', `/api/bouteilles/${vin.id}`);
  assert.equal((await appeler('GET', '/api/zones')).corps[0].occupees, 0);
});

test('une base déjà remplie est migrée sans perte', (t) => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'mycellar-'));
  t.after(() => fs.rmSync(dossier, { recursive: true }));
  const db = new DatabaseSync(path.join(dossier, 'cave.sqlite'));
  db.exec('CREATE TABLE migrations (nom TEXT PRIMARY KEY, appliquee_le TEXT NOT NULL)');
  for (const nom of ['001-initial.sql', '002-garde.sql', '003-prix.sql']) {
    db.exec(fs.readFileSync(path.join(import.meta.dirname, '../server/migrations', nom), 'utf8'));
    db.prepare("INSERT INTO migrations VALUES (?, '2026-12-27')").run(nom);
  }
  db.exec(`INSERT INTO bouteilles (domaine, emplacement, notes, photo, cree_le, modifie_le) VALUES ('Ancien', 'Casier 4', 'note', '1-2.jpg', 'x', 'y');
    INSERT INTO mouvements (bouteille_id, type, nombre, date, cree_le) VALUES (1, 'entree', 5, '2026-12-01', 'x')`);
  db.close();

  const base = ouvrirBase(dossier);
  const [b] = base.cave({ id: 1, role: 'admin' }).lister();
  assert.deepEqual([b.domaine, b.emplacement, b.notes, b.photo, b.quantite, b.places], ['Ancien', 'Casier 4', 'note', '1-2.jpg', 5, []]);
  base.fermer();
});

test('un groupe se déplace en gardant sa disposition, sinon il remplit les cases libres', () => {
  const zone = { id: 1, colonnes: 4, lignes: 3 };
  const place = (id, colonne, ligne) => ({ id, zone_id: 1, colonne, ligne });
  const [a, b, c] = [place(1, 1, 1), place(2, 2, 1), place(3, 4, 2)];
  const cases = (deplacements) => deplacements.map((d) => [d.place, nomCase(d)]);

  assert.deepEqual(cases(deplacerGroupe([a, b], zone, { colonne: 1, ligne: 3 }, [a, b, c])), [[1, 'A3'], [2, 'B3']]);
  // Un groupe peut glisser d'une case sur lui-même.
  assert.deepEqual(cases(deplacerGroupe([a, b], zone, { colonne: 2, ligne: 1 }, [a, b, c])), [[1, 'B1'], [2, 'C1']]);
  assert.throws(() => deplacerGroupe([a, b], zone, { colonne: 3, ligne: 2 }, [a, b, c]), /D2 est déjà occupée/);
  assert.throws(() => deplacerGroupe([a, b], zone, { colonne: 4, ligne: 3 }, [a, b, c]), /dépasserait/);
  assert.throws(() => deplacerGroupe([b, a], zone, { colonne: 1, ligne: 2 }, [a, b, c]), /dépasserait/);
  assert.throws(() => deplacerGroupe([a, { ...a, id: 9, zone_id: 2 }], zone, { colonne: 1, ligne: 2 }, [a]), /même case/);

  assert.deepEqual(cases(repartirGroupe([a, b], zone, { colonne: 3, ligne: 2 }, [a, b, c])), [[1, 'C2'], [2, 'A3']]);
  assert.deepEqual(cases(repartirGroupe([a, b], zone, { colonne: 4, ligne: 3 }, [a, b, c])), [[1, 'D3'], [2, 'A1']]);
  assert.throws(() => repartirGroupe([a, b], { id: 2, colonnes: 1, lignes: 1 }, { colonne: 1, ligne: 1 }, []), /pas assez/);
  assert.deepEqual(horsTaille([a, b, c], { colonnes: 3, lignes: 3 }), [c]);
});

test('plusieurs bouteilles changent de case d’un coup, avec échange et changement de zone', async (t) => {
  const { appeler, vin, zone, ranger } = await preparer(t);
  await ranger(1, 1);
  await ranger(2, 1);
  const { corps: { places: [a, b, c] } } = await ranger(3, 1);
  const { corps: garage } = await appeler('POST', '/api/zones', { nom: 'Garage', colonnes: 2, lignes: 2 });
  const deplacer = (...liste) => appeler('POST', '/api/places/deplacer', {
    deplacements: liste.map(([place, zone_id, colonne, ligne]) => ({ place, zone_id, colonne, ligne })),
  });
  const rangement = async () => {
    const { quantite, places } = (await appeler('GET', `/api/bouteilles/${vin.id}`)).corps;
    assert.equal(quantite, 3);
    return Object.fromEntries(places.map((p) => [p.id, `${p.zone} ${nomCase(p)}`]));
  };
  const depart = await rangement();

  // Un seul déplacement impossible annule tout le lot.
  for (const [statut, ...lot] of [
    [409, [a.id, zone.id, 4, 4], [b.id, zone.id, 3, 1]],
    [409, [a.id, zone.id, 4, 4], [b.id, zone.id, 4, 4]],
    [400, [a.id, zone.id, 4, 4], [b.id, zone.id, 5, 1]],
    [400, [a.id, zone.id, 4, 4], [a.id, zone.id, 4, 5]],
    [404, [a.id, zone.id, 4, 4], [b.id, 999, 1, 1]],
    [409, [a.id, zone.id, 4, 4], [999, zone.id, 1, 2]],
    [400],
  ]) {
    assert.equal((await deplacer(...lot)).statut, statut);
    assert.deepEqual(await rangement(), depart);
  }

  assert.equal((await deplacer([a.id, zone.id, 2, 1], [b.id, zone.id, 1, 1], [c.id, garage.id, 2, 2])).statut, 200);
  assert.deepEqual(await rangement(), { [a.id]: 'Cave du fond B1', [b.id]: 'Cave du fond A1', [c.id]: 'Garage B2' });
});
