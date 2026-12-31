import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { LIMITES, ouvrirBase } from '../server/base.js';
import { LECTURES_PAR_JOUR } from '../server/comptes.js';
import { INFORMATIONS_PROPOSEES } from '../server/informations.js';
import { demarrer, JPEG } from './outils.js';

const VIN = { domaine: 'Château Test', couleur: 'rouge', millesime: 2015, quantite: 3 };
const ZONE = { nom: 'Cave du fond', colonnes: 4, lignes: 5 };

/** Une fiche avec photo, rangée dans une zone. */
async function remplir({ appeler }) {
  const { corps: vin } = await appeler('POST', '/api/bouteilles', VIN);
  const { corps: zone } = await appeler('POST', '/api/zones', ZONE);
  await appeler('PUT', `/api/bouteilles/${vin.id}/photo`, JPEG);
  const { corps } = await appeler('POST', `/api/bouteilles/${vin.id}/places`, { zone_id: zone.id, colonne: 1, ligne: 1 });
  return { vin: corps, zone };
}
const photos = (dossier) => fs.readdirSync(path.join(dossier, 'photos')).length;

test('aucune route ne donne accès à la cave d’un autre, pas même à l’administrateur', async (t) => {
  const site = await demarrer(t);
  const alice = site.membre('alice@exemple.fr');
  const { vin, zone } = await remplir(alice);
  const bob = site.membre('bob@exemple.fr');
  await site.connecter();
  const etat = async () => JSON.stringify([
    (await alice.appeler('GET', '/api/bouteilles')).corps, (await alice.appeler('GET', '/api/zones')).corps,
    (await alice.appeler('GET', `/api/bouteilles/${vin.id}/mouvements`)).corps]);
  const avant = await etat();
  const fiche = `/api/bouteilles/${vin.id}`;

  for (const intrus of [bob, site]) {
    const { corps: sien } = await intrus.appeler('POST', '/api/bouteilles', { ...VIN, domaine: 'Autre' });
    const tentatives = [
      ['GET', fiche], ['PUT', fiche, { ...VIN, domaine: 'Volé' }], ['DELETE', fiche],
      ['GET', `${fiche}/mouvements`], ['POST', `${fiche}/mouvements`, { type: 'sortie', nombre: 1 }],
      ['GET', `${fiche}/photo`], ['PUT', `${fiche}/photo`, JPEG],
      ['GET', `${fiche}/photo_arriere`], ['PUT', `${fiche}/photo_arriere`, JPEG],
      ['POST', `${fiche}/places`, { zone_id: zone.id, colonne: 2, ligne: 2 }],
      ['DELETE', `${fiche}/places/${vin.places[0].id}`],
      ['DELETE', `/api/bouteilles/${sien.id}/places/${vin.places[0].id}`],
      ['POST', `/api/bouteilles/${sien.id}/places`, { zone_id: zone.id, colonne: 1, ligne: 1 }],
      ['PUT', `/api/zones/${zone.id}`, ZONE], ['DELETE', `/api/zones/${zone.id}`],
    ];
    for (const [methode, chemin, contenu] of tentatives) {
      const { statut, corps } = await intrus.appeler(methode, chemin, contenu);
      assert.equal(statut, 404, `${methode} ${chemin}`);
      assert.doesNotMatch(JSON.stringify(corps), /Château Test|Cave du fond/);
    }
    assert.deepEqual((await intrus.appeler('GET', '/api/bouteilles')).corps.map((b) => b.domaine), ['Autre']);
    assert.deepEqual((await intrus.appeler('GET', '/api/zones')).corps, []);
    // Le compte propriétaire ne se choisit pas dans l'envoi, et ne sort pas de l'API.
    const { corps: forcee } = await intrus.appeler('PUT', `/api/bouteilles/${sien.id}`, { ...VIN, compte_id: alice.id });
    assert.equal('compte_id' in forcee, false);
    // Un même nom de zone reste possible chez chacun.
    const { statut: creee, corps: saZone } = await intrus.appeler('POST', '/api/zones', ZONE);
    assert.equal(creee, 200);
    // Un déplacement ne prend pas la bouteille d'un autre et ne pose rien chez lui.
    const { corps: range } = await intrus.appeler('POST', `/api/bouteilles/${sien.id}/places`, { zone_id: saZone.id, colonne: 1, ligne: 1 });
    for (const [attendu, place, zone_id] of [[409, vin.places[0].id, saZone.id], [404, range.places[0].id, zone.id]]) {
      const { statut, corps } = await intrus.appeler('POST', '/api/places/deplacer', { deplacements: [{ place, zone_id, colonne: 2, ligne: 2 }] });
      assert.equal(statut, attendu);
      assert.doesNotMatch(JSON.stringify(corps), /Château Test|Cave du fond/);
    }
    assert.deepEqual((await intrus.appeler('GET', `/api/bouteilles/${sien.id}`)).corps.places, range.places);
  }
  assert.equal(await etat(), avant);
  assert.deepEqual((await alice.appeler('GET', `${fiche}/photo`)).corps, JPEG);
});

test('l’administrateur ouvre le compte d’un membre, y agit, puis revient au sien', async (t) => {
  const site = await demarrer(t);
  const [alice, bob] = [site.membre('alice@exemple.fr'), site.membre('bob@exemple.fr')];
  const { vin } = await remplir(alice);
  await site.connecter();
  await site.appeler('POST', '/api/bouteilles', { ...VIN, domaine: 'Admin' });
  const domaines = async (client) => (await client.appeler('GET', '/api/bouteilles')).corps.map((b) => b.domaine);
  const visiter = (client, id) => client.appeler('POST', `/api/admin/comptes/${id}/visite`, {});

  assert.equal((await visiter(bob, alice.id)).statut, 403);
  assert.equal((await visiter(site, 1)).statut, 409);
  assert.equal((await visiter(site, 999)).statut, 404);
  const vuAvant = site.base.comptes.parId(alice.id).vu_le;
  const autreAppareil = site.visiteur();
  await autreAppareil.connecter();

  assert.equal((await visiter(site, alice.id)).statut, 200);
  const { corps: config } = await site.appeler('GET', '/api/config');
  assert.deepEqual([config.compte, config.visite], [alice.id, 'alice@exemple.fr']);
  assert.deepEqual(await domaines(site), ['Château Test']);
  assert.deepEqual((await site.appeler('GET', `/api/bouteilles/${vin.id}/photo`)).corps, JPEG);
  await site.appeler('POST', '/api/bouteilles', { ...VIN, domaine: 'Ajout' });
  assert.deepEqual(await domaines(alice), ['Ajout', 'Château Test']);
  assert.deepEqual(await domaines(autreAppareil), ['Admin']);
  assert.equal((await alice.appeler('GET', '/api/config')).corps.visite, null);
  assert.equal(site.base.comptes.parId(alice.id).vu_le, vuAvant);

  // Ni administration, ni changement d'accès, ni passage direct à un autre membre.
  for (const [methode, chemin, contenu] of [['GET', '/api/admin'], ['POST', `/api/admin/comptes/${bob.id}/visite`, {}],
    ['DELETE', '/api/compte'], ['DELETE', '/api/compte/sessions'], ['POST', '/api/compte/google', {}]]) {
    assert.equal((await site.appeler(methode, chemin, contenu)).statut, 403, `${methode} ${chemin}`);
  }
  assert.equal((await alice.appeler('GET', '/api/compte')).statut, 200);

  // Un onglet resté sur la cave de l'administrateur n'écrit pas chez le membre.
  assert.equal((await site.appeler('POST', '/api/bouteilles', VIN, { 'X-Compte': '1' })).statut, 412);
  assert.equal((await domaines(alice)).length, 2);

  assert.equal((await site.appeler('DELETE', '/api/visite')).statut, 200);
  assert.deepEqual(await domaines(site), ['Admin']);
  assert.equal((await site.appeler('GET', '/api/admin')).statut, 200);
});

test('une visite s’arrête si le membre supprime son compte ou si l’administrateur se déconnecte', async (t) => {
  const site = await demarrer(t);
  const [alice, bob] = [site.membre('alice@exemple.fr'), site.membre('bob@exemple.fr')];
  await site.connecter();
  await site.appeler('POST', `/api/admin/comptes/${alice.id}/visite`, {});
  await alice.appeler('DELETE', '/api/compte');
  assert.equal((await site.appeler('GET', '/api/bouteilles', undefined, { 'X-Compte': String(alice.id) })).statut, 412);
  assert.equal((await site.appeler('GET', '/api/compte')).corps.role, 'admin');

  await site.appeler('POST', `/api/admin/comptes/${bob.id}/visite`, {});
  await site.appeler('DELETE', '/api/session');
  assert.equal((await site.appeler('GET', '/api/bouteilles')).statut, 401);
  assert.equal((await bob.appeler('GET', '/api/bouteilles')).statut, 200);
  await site.connecter();
  assert.equal((await site.appeler('GET', '/api/compte')).corps.role, 'admin');
});

test('un membre n’atteint pas l’administration', async (t) => {
  const site = await demarrer(t);
  const alice = site.membre('alice@exemple.fr');
  const bob = site.membre('bob@exemple.fr');
  assert.equal((await alice.appeler('GET', '/api/admin')).statut, 403);
  assert.equal((await alice.appeler('PUT', '/api/admin/reglages', {})).statut, 403);
  assert.equal((await alice.appeler('DELETE', `/api/admin/comptes/${bob.id}`)).statut, 403);
  assert.equal((await bob.appeler('GET', '/api/compte')).statut, 200);
});

test('supprimer un compte efface ses données et ses photos, et rien d’autre', async (t) => {
  const site = await demarrer(t);
  const [alice, bob] = [site.membre('alice@exemple.fr'), site.membre('bob@exemple.fr')];
  await remplir(alice);
  await remplir(bob);
  await site.connecter();
  assert.equal(photos(site.dossier), 2);

  assert.equal((await alice.appeler('DELETE', '/api/compte')).statut, 200);
  assert.equal(photos(site.dossier), 1);
  assert.equal(site.base.comptes.parCourriel('alice@exemple.fr'), null);
  const db = new DatabaseSync(path.join(site.dossier, 'cave.sqlite'), { readOnly: true });
  for (const table of ['bouteilles', 'zones', 'places', 'mouvements']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 1, table);
  }
  db.close();

  assert.equal((await site.appeler('DELETE', `/api/admin/comptes/${bob.id}`)).statut, 200);
  assert.equal((await bob.appeler('GET', '/api/bouteilles')).statut, 401);
  assert.equal(photos(site.dossier), 0);
  assert.equal((await site.appeler('DELETE', '/api/compte')).statut, 403);
  assert.equal((await site.appeler('DELETE', '/api/admin/comptes/1')).statut, 403);
});

test('une session se ferme vraiment, sur un appareil ou sur tous', async (t) => {
  const site = await demarrer(t);
  await site.connecter();
  const vole = site.visiteur();
  vole.cookies.set('mycellar_session', site.cookies.get('mycellar_session'));
  await site.appeler('DELETE', '/api/session');
  assert.equal((await vole.appeler('GET', '/api/bouteilles')).statut, 401);

  const [un, deux] = [site.visiteur(), site.visiteur()];
  await un.connecter();
  await deux.connecter();
  await un.appeler('DELETE', '/api/compte/sessions');
  assert.equal((await deux.appeler('GET', '/api/bouteilles')).statut, 401);
});

test('les limites s’appliquent aux membres, pas à l’administrateur', async (t) => {
  const site = await demarrer(t, { lireEtiquette: async () => ({ fiche: {}, a_verifier: [] }) });
  const alice = site.membre('alice@exemple.fr');
  const cave = site.base.cave({ id: alice.id, role: 'admin' });
  const fiche = { ...VIN, contenance_cl: 75 };
  for (let i = 0; i < LIMITES.fiches; i++) cave.creer({ ...fiche, date: undefined });
  const refus = await alice.appeler('POST', '/api/bouteilles', VIN);
  assert.deepEqual([refus.statut, refus.corps.erreur], [409, 'Limite atteinte : 500 fiches au maximum']);

  const stock = cave.lister()[0].id;
  cave.ajouterMouvement(stock, { type: 'entree', nombre: LIMITES.places, motif: null });
  const zones = ['A', 'B'].map((nom) => cave.creerZone({ nom, lignes: 100, colonnes: 26 }).id);
  const db0 = new DatabaseSync(path.join(site.dossier, 'cave.sqlite'));
  const poser = db0.prepare('INSERT INTO places (zone_id, ligne, colonne, bouteille_id) VALUES (?, ?, ?, ?)');
  for (let i = 0; i < LIMITES.places; i++) poser.run(zones[Math.floor(i / 2600)], Math.floor((i % 2600) / 26) + 1, (i % 26) + 1, stock);
  db0.close();
  const deTrop = await alice.appeler('POST', `/api/bouteilles/${stock}/places`, { zone_id: zones[1], ligne: 100, colonne: 26 });
  assert.deepEqual([deTrop.statut, deTrop.corps.erreur], [409, 'Limite atteinte : 3000 bouteilles rangées au maximum']);

  const [{ id }] = cave.lister();
  fs.writeFileSync(path.join(site.dossier, 'photos', 'grosse.jpg'), '');
  fs.truncateSync(path.join(site.dossier, 'photos', 'grosse.jpg'), LIMITES.photos);
  const db = new DatabaseSync(path.join(site.dossier, 'cave.sqlite'));
  db.prepare("UPDATE bouteilles SET photo = 'grosse.jpg' WHERE id = ?").run(id + 1);
  db.close();
  assert.equal((await alice.appeler('PUT', `/api/bouteilles/${id}/photo`, JPEG)).statut, 409);
  assert.equal((await alice.appeler('PUT', `/api/bouteilles/${id + 1}/photo`, JPEG)).statut, 200);
  assert.equal((await alice.appeler('PUT', `/api/bouteilles/${id}/photo`, JPEG)).statut, 200);

  await site.connecter();
  const photo = (n) => Buffer.concat([JPEG, Buffer.from([n])]);
  for (let i = 0; i < LECTURES_PAR_JOUR.compte; i++) assert.equal((await alice.appeler('POST', '/api/etiquettes', photo(i))).statut, 200);
  assert.equal((await alice.appeler('POST', '/api/etiquettes', photo(100))).statut, 429);
  assert.equal((await alice.appeler('POST', '/api/etiquettes', photo(0))).statut, 200);
  for (let i = 0; i <= LECTURES_PAR_JOUR.compte; i++) assert.equal((await site.appeler('POST', '/api/etiquettes', photo(100 + i))).statut, 200);
});

test('les membres se partagent un plafond de lectures, même après une suppression de compte', async (t) => {
  const { base, membre } = await demarrer(t);
  let faites = 0;
  for (let i = 0; faites < LECTURES_PAR_JOUR.membres; i++) {
    const { id } = membre(`m${i}@exemple.fr`);
    for (let n = 0; n < LECTURES_PAR_JOUR.compte && faites < LECTURES_PAR_JOUR.membres; n++, faites++) base.comptes.compterLecture({ id, role: 'membre' });
    base.comptes.supprimer(id);
  }
  assert.throws(() => base.comptes.compterLecture({ id: membre('dernier@exemple.fr').id, role: 'membre' }), /partagées/);
  base.comptes.compterLecture({ id: 1, role: 'admin' });
});

test('les inscriptions n’ouvrent qu’avec un texte relu et un moyen de se connecter', async (t) => {
  const regler = (site, valeurs) => site.appeler('PUT', '/api/admin/reglages', { inscriptions_ouvertes: true, comptes_max: 2, informations: 'Texte relu', ...valeurs });
  const sansMoyen = await demarrer(t);
  await sansMoyen.connecter();
  assert.equal((await regler(sansMoyen)).statut, 409);

  const site = await demarrer(t, { courriel: { envoyerCode: async () => {} } });
  await site.connecter();
  assert.equal((await site.appeler('GET', '/api/connexion')).corps.inscriptions, false);
  for (const informations of ['', INFORMATIONS_PROPOSEES]) assert.equal((await regler(site, { informations })).corps.champ, 'informations');
  assert.equal((await regler(site)).statut, 200);
  assert.deepEqual((await site.appeler('GET', '/api/informations')).corps, { texte: 'Texte relu' });
  site.base.comptes.inscrire({ courriel: 'a@exemple.fr' });
  assert.throws(() => site.base.comptes.inscrire({ courriel: 'b@exemple.fr' }), /plus de nouveaux comptes/);
});

test('la cave existante passe entière au compte administrateur', async (t) => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'mycellar-'));
  t.after(() => fs.rmSync(dossier, { recursive: true }));
  const db = new DatabaseSync(path.join(dossier, 'cave.sqlite'));
  db.exec('CREATE TABLE migrations (nom TEXT PRIMARY KEY, appliquee_le TEXT NOT NULL)');
  for (const nom of ['001-initial.sql', '002-garde.sql', '003-prix.sql', '004-zones.sql']) {
    db.exec(fs.readFileSync(path.join(import.meta.dirname, '../server/migrations', nom), 'utf8'));
    db.prepare("INSERT INTO migrations VALUES (?, 'x')").run(nom);
  }
  db.exec(`
    INSERT INTO bouteilles VALUES (3, 'Un', 'c', 'a', 'r', 'p', 'rouge', 2010, 150, 'Casier', 'note', '3-1.jpg', 'x', 'y', 2020, 2030, 2490, 'Caviste', '2026-01-02');
    INSERT INTO bouteilles (id, domaine, cree_le, modifie_le) VALUES (7, 'Deux', 'x', 'y'), (9, 'Effacée', 'x', 'y');
    DELETE FROM bouteilles WHERE id = 9;
    INSERT INTO mouvements (bouteille_id, type, nombre, date, cree_le) VALUES (3, 'entree', 6, 'd', 'x'), (3, 'sortie', 1, 'd', 'x'), (7, 'entree', 2, 'd', 'x');
    INSERT INTO zones VALUES (2, 'Fond', 5, 4, 'x');
    INSERT INTO places VALUES (1, 2, 3, 2, 3);`);
  const contenu = (base, table) => base.prepare(`SELECT * FROM ${table} ORDER BY id`).all().map(({ compte_id, ...l }) => ({ ...l }));
  const avant = ['bouteilles', 'mouvements', 'zones', 'places'].map((table) => [table, contenu(db, table)]);
  db.close();

  const base = ouvrirBase(dossier);
  const cave = base.cave(base.comptes.administrateur());
  assert.deepEqual(cave.lister().map((b) => [b.id, b.domaine, b.quantite, b.places.length]), [[7, 'Deux', 2, 0], [3, 'Un', 5, 1]]);
  assert.equal(cave.creer({ ...VIN, contenance_cl: 75 }).id, 10);
  cave.supprimer(10);
  cave.supprimer(7);
  assert.equal(cave.lister().length, 1);
  base.fermer();

  const copie = new DatabaseSync(path.join(dossier, 'cave-avant-comptes.sqlite'), { readOnly: true });
  for (const [table, lignes] of avant) assert.deepEqual(contenu(copie, table), lignes, table);
  copie.close();
  // Ajoutés par 006-types.sql, où une ancienne fiche est un vin, et par 007-photo-arriere.sql.
  const NOUVEAUX_CHAMPS = { type: 'vin', age: null, degre: null, photo_arriere: null };
  const apres = new DatabaseSync(path.join(dossier, 'cave.sqlite'), { readOnly: true });
  for (const [table, lignes] of avant) {
    const gardees = lignes.filter((l) => l.id !== 7 && l.bouteille_id !== 7);
    assert.deepEqual(contenu(apres, table).filter((l) => table !== 'bouteilles' || l.id !== 7), table === 'bouteilles' ? gardees.map((l) => ({ ...l, ...NOUVEAUX_CHAMPS })) : gardees, table);
  }
  apres.close();
  ouvrirBase(dossier).fermer();
});
