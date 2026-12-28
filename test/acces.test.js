import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { creerLimiteur, regrouper } from '../server/acces.js';
import { demarrer, JPEG, MOT_DE_PASSE } from './outils.js';

/** Relevées dans le code : une route ajoutée est contrôlée sans qu'on y pense. */
const ROUTES = fs.readFileSync(new URL('../server/app.js', import.meta.url), 'utf8')
  .split(/\n    \[(?=')/).slice(1)
  .map((bloc) => {
    const [, methode, motif] = /^'([A-Z]+)', \/\^(.+?)\$\//.exec(bloc);
    return { methode, chemin: motif.replaceAll('\\/', '/').replaceAll('(\\d+)', '1'), publique: /'public'\],\s*$/.test(bloc) };
  });

const essayer = (appeler, ip, mot_de_passe = 'non') =>
  appeler('POST', '/api/session', { mot_de_passe }, ip ? { 'CF-Connecting-IP': ip } : {});

test('par le tunnel, un inconnu bloqué ne bloque pas les autres visiteurs', async (t) => {
  const { appeler } = await demarrer(t, { tunnel: true });
  for (let i = 0; i < 10; i++) assert.equal((await essayer(appeler, '203.0.113.7')).statut, 401);
  assert.equal((await essayer(appeler, '203.0.113.7', MOT_DE_PASSE)).statut, 429);
  assert.equal((await essayer(appeler, '198.51.100.4', MOT_DE_PASSE)).statut, 200);
});

test("sur le réseau local, une adresse inventée dans l'en-tête est ignorée", async (t) => {
  const { appeler } = await demarrer(t);
  for (let i = 0; i < 10; i++) await essayer(appeler, `203.0.113.${i}`);
  assert.equal((await essayer(appeler, '203.0.113.99')).statut, 429);
});

test('un plafond global arrête une attaque répartie, sans fermer le réseau local', () => {
  const essais = creerLimiteur({ max: 10, maxCanal: 200 });
  for (let i = 0; i < 200; i++) essais.prendre('internet', `203.0.113.${i}`);
  assert.throws(() => essais.prendre('internet', '198.51.100.1'), /Trop d'essais/);
  essais.prendre('local', '192.0.2.1');
});

test('une limite atteinte se libère à la fin du délai', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const essais = creerLimiteur({ max: 1, fenetre: 90_000 });
  essais.prendre('internet', 'a');
  t.mock.timers.tick(61_000);
  essais.prendre('internet', 'b');
  assert.throws(() => essais.prendre('internet', 'a'), /Trop d'essais/);
  t.mock.timers.tick(30_000);
  essais.prendre('internet', 'a');
});

test('réussir une fois ne remet pas les essais à zéro', async (t) => {
  const { appeler } = await demarrer(t);
  for (let i = 0; i < 9; i++) await essayer(appeler);
  assert.equal((await essayer(appeler, null, MOT_DE_PASSE)).statut, 200);
  assert.equal((await essayer(appeler)).statut, 401);
  assert.equal((await essayer(appeler)).statut, 429);
});

test('des essais simultanés ne dépassent pas la limite', async (t) => {
  const { appeler } = await demarrer(t);
  const statuts = (await Promise.all(Array.from({ length: 30 }, () => essayer(appeler)))).map((r) => r.statut);
  assert.equal(statuts.filter((s) => s === 401).length, 10);
});

test('les adresses IPv6 d’un même abonné comptent ensemble', () => {
  assert.equal(regrouper('2001:db8:0:1::5'), regrouper('2001:0DB8:0000:0001:ffff:1:2:3'));
  assert.notEqual(regrouper('2001:db8:0:1::5'), regrouper('2001:db8:0:2::5'));
  assert.equal(regrouper('::ffff:192.0.2.1'), '192.0.2.1');
  assert.equal(regrouper('::1'), '0:0:0:0::/64');
});

test('le cookie est réservé au HTTPS par le tunnel, et utilisable en HTTP en local', async (t) => {
  const internet = (await (await demarrer(t, { tunnel: true })).connecter()).entetes;
  assert.match(internet.get('set-cookie'), /HttpOnly; SameSite=Strict; .*; Secure$/);
  assert.match(internet.get('strict-transport-security'), /max-age/);
  const local = (await (await demarrer(t)).connecter()).entetes;
  assert.doesNotMatch(local.get('set-cookie'), /Secure/);
  assert.equal(local.get('strict-transport-security'), null);
});

test("aucune adresse de l'API ne répond sans connexion", async (t) => {
  const { appeler } = await demarrer(t, { tunnel: true });
  const prives = ROUTES.filter((r) => !r.publique);
  assert.ok(prives.length >= 24);
  for (const { methode, chemin } of prives) {
    const contenu = methode === 'GET' ? undefined : chemin.includes('photo') ? JPEG : {};
    assert.equal((await appeler(methode, chemin, contenu)).statut, 401, `${methode} ${chemin}`);
  }
  assert.deepEqual(ROUTES.filter((r) => r.publique).map((r) => `${r.methode} ${r.chemin}`), [
    'GET /api/connexion', 'GET /api/informations', 'POST /api/session', 'DELETE /api/session', 'POST /api/google', 'GET /api/google/retour',
    'POST /api/courriel', 'POST /api/courriel/code', 'GET /api/inscription', 'POST /api/inscription',
  ]);
});

test('un mot de passe trop court laisse le port du tunnel fermé', async (t) => {
  const demarrage = async (motDePasse) => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'mycellar-'));
    const enfant = spawn(process.execPath, ['server/index.js'], {
      cwd: path.join(import.meta.dirname, '..'),
      env: { PATH: process.env.PATH, MOT_DE_PASSE: motDePasse, DOSSIER_DONNEES: dossier, PORT: '38211', PORT_TUNNEL: '38212' },
    });
    t.after(() => fs.rmSync(dossier, { recursive: true, force: true }));
    let journal = '';
    await new Promise((resoudre) => {
      const lire = (texte) => {
        journal += texte;
        if (/écoute/.test(journal) && /fermé|ouvert/.test(journal)) resoudre();
      };
      enfant.stdout.on('data', lire);
      enfant.stderr.on('data', lire);
    });
    const joignable = await fetch('http://127.0.0.1:38212/').then((r) => r.ok, () => false);
    const fin = new Promise((resoudre) => enfant.on('exit', resoudre));
    enfant.kill();
    assert.equal(await fin, 0);
    return joignable;
  };
  assert.equal(await demarrage('onzecaracte'), false);
  assert.equal(await demarrage('douzecaracte'), true);
});
