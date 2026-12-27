import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { creerAcces, regrouper } from '../server/acces.js';
import { demarrer, JPEG, MOT_DE_PASSE } from './outils.js';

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
  const acces = creerAcces(MOT_DE_PASSE, 'sel');
  const refus = (ip, canal) => {
    try {
      return acces.ouvrir('non', ip, canal);
    } catch (erreur) {
      return erreur.statut;
    }
  };
  for (let i = 0; i < 200; i++) assert.equal(refus(`203.0.113.${i}`, 'internet'), 401);
  assert.equal(refus('198.51.100.1', 'internet'), 429);
  assert.ok(acces.ouvrir(MOT_DE_PASSE, '192.0.2.1', 'local'));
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
  const source = fs.readFileSync(new URL('../server/app.js', import.meta.url), 'utf8');
  const routes = [...source.matchAll(/\['([A-Z]+)', \/\^(.+?)\$\//g)]
    .map(([, methode, motif]) => [methode, motif.replaceAll('\\/', '/').replaceAll('(\\d+)', '1')])
    .filter(([, chemin]) => chemin !== '/api/session');
  assert.ok(routes.length >= 15);
  for (const [methode, chemin] of routes) {
    const contenu = methode === 'GET' ? undefined : chemin.includes('photo') ? JPEG : {};
    assert.equal((await appeler(methode, chemin, contenu)).statut, 401, `${methode} ${chemin}`);
  }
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
