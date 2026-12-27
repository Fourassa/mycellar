import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { creerAcces } from '../server/acces.js';
import { creerApp } from '../server/app.js';
import { ouvrirBase } from '../server/base.js';

export const MOT_DE_PASSE = 'motdepasse-de-test';
export const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

export const ecouter = (serveur) =>
  new Promise((resoudre) => {
    serveur.listen(0, '127.0.0.1', () => resoudre(`http://127.0.0.1:${serveur.address().port}`));
  });

/** Démarre un vrai serveur sur un dossier temporaire, effacé à la fin du test. */
export async function demarrer(t, { lireEtiquette = null, tunnel = false } = {}) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'mycellar-'));
  const base = ouvrirBase(dossier);
  const app = creerApp({ base, acces: creerAcces(MOT_DE_PASSE, 'sel'), lireEtiquette, tunnel });
  const url = await ecouter(app);
  t.after(() => {
    app.close();
    app.closeAllConnections();
    base.fermer();
    fs.rmSync(dossier, { recursive: true });
  });

  let cookie = '';
  async function appeler(methode, chemin, contenu, entetes = {}) {
    const reponse = await fetch(url + chemin, {
      method: methode,
      headers: {
        Cookie: cookie,
        ...(contenu !== undefined && { 'Content-Type': Buffer.isBuffer(contenu) ? 'image/jpeg' : 'application/json' }),
        ...entetes,
      },
      body: contenu === undefined || Buffer.isBuffer(contenu) ? contenu : JSON.stringify(contenu),
    });
    const type = reponse.headers.get('content-type') ?? '';
    return { statut: reponse.status, entetes: reponse.headers, corps: type.includes('json') ? await reponse.json() : Buffer.from(await reponse.arrayBuffer()) };
  }
  async function connecter() {
    const reponse = await appeler('POST', '/api/session', { mot_de_passe: MOT_DE_PASSE });
    cookie = reponse.entetes.get('set-cookie').split(';')[0];
    return reponse;
  }
  return { appeler, connecter, dossier, url };
}

/** Imite l'API d'un service de lecture : le vrai code l'appelle, sans réseau ni clé. */
export async function fausseApi(t, repondre) {
  const recues = [];
  const serveur = http.createServer(async (req, res) => {
    const morceaux = [];
    for await (const m of req) morceaux.push(m);
    const requete = { chemin: req.url, entetes: req.headers, corps: JSON.parse(Buffer.concat(morceaux)) };
    recues.push(requete);
    const { statut = 200, corps } = repondre(requete);
    res.writeHead(statut, { 'Content-Type': 'application/json' }).end(JSON.stringify(corps));
  });
  const url = await ecouter(serveur);
  t.after(() => {
    serveur.close();
    serveur.closeAllConnections();
  });
  return { url, recues };
}

export const messageClaude = (contenu, stop_reason = 'end_turn') => ({
  corps: {
    id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason, stop_sequence: null,
    content: contenu === null ? [] : [{ type: 'text', text: JSON.stringify(contenu) }],
    usage: { input_tokens: 1, output_tokens: 1 },
  },
});

export const messageCloudflare = (contenu, finish_reason = 'stop') => ({
  corps: { choices: [{ index: 0, message: { role: 'assistant', content: contenu }, finish_reason }] },
});
