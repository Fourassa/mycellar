import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { creerApp } from '../server/app.js';
import { ouvrirBase } from '../server/base.js';
import { creerConnexion } from '../server/connexion.js';

export const MOT_DE_PASSE = 'motdepasse-de-test';
export const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

export const ecouter = (serveur) =>
  new Promise((resoudre) => {
    serveur.listen(0, '127.0.0.1', () => resoudre(`http://127.0.0.1:${serveur.address().port}`));
  });

/** Démarre un vrai serveur sur un dossier temporaire, effacé à la fin du test. */
export async function demarrer(t, { lireEtiquette = null, tunnel = false, google, courriel, site } = {}) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'mycellar-'));
  const base = ouvrirBase(dossier);
  const connexion = creerConnexion({ comptes: base.comptes, motDePasse: MOT_DE_PASSE, google, courriel });
  const app = creerApp({ base, connexion, lireEtiquette, site, tunnel });
  const url = await ecouter(app);
  t.after(() => {
    app.close();
    app.closeAllConnections();
    base.fermer();
    fs.rmSync(dossier, { recursive: true });
  });

  /** Un navigateur à part, avec ses propres cookies. */
  function visiteur() {
    const cookies = new Map();
    async function appeler(methode, chemin, contenu, entetes = {}) {
      const reponse = await fetch(url + chemin, {
        method: methode,
        redirect: 'manual',
        headers: {
          Cookie: [...cookies].map((c) => c.join('=')).join('; '),
          ...(contenu !== undefined && { 'Content-Type': Buffer.isBuffer(contenu) ? 'image/jpeg' : 'application/json' }),
          ...entetes,
        },
        body: contenu === undefined || Buffer.isBuffer(contenu) ? contenu : JSON.stringify(contenu),
      });
      for (const pose of reponse.headers.getSetCookie()) {
        const [, nom, valeur] = /^([^=]+)=([^;]*)/.exec(pose);
        if (valeur) cookies.set(nom, valeur);
        else cookies.delete(nom);
      }
      const type = reponse.headers.get('content-type') ?? '';
      return { statut: reponse.status, entetes: reponse.headers, corps: type.includes('json') ? await reponse.json() : Buffer.from(await reponse.arrayBuffer()) };
    }
    return { appeler, cookies, connecter: () => appeler('POST', '/api/session', { mot_de_passe: MOT_DE_PASSE }) };
  }

  const ouvrirInscriptions = () => base.comptes.regler({ inscriptions_ouvertes: true, informations: 'Texte de test' });
  /** Un membre déjà connecté, sans passer par Google ni par un e-mail. */
  function membre(adresse) {
    ouvrirInscriptions();
    const { id } = base.comptes.inscrire({ courriel: adresse });
    const client = visiteur();
    client.cookies.set('mycellar_session', base.comptes.ouvrirSession(id));
    return { ...client, id };
  }
  return { ...visiteur(), visiteur, membre, ouvrirInscriptions, base, dossier, url };
}

/** Imite l'API d'un service de lecture : le vrai code l'appelle, sans réseau ni clé. */
export async function fausseApi(t, repondre) {
  const recues = [];
  const serveur = http.createServer(async (req, res) => {
    const morceaux = [];
    for await (const m of req) morceaux.push(m);
    const requete = { chemin: req.url, entetes: req.headers, corps: JSON.parse(Buffer.concat(morceaux)) };
    recues.push(requete);
    const { statut = 200, corps } = await repondre(requete);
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
