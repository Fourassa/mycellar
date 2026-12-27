import crypto from 'node:crypto';
import { ErreurApi } from './erreurs.js';

// https://developers.google.com/identity/openid-connect/openid-connect
const AUTORISATION = 'https://accounts.google.com/o/oauth2/v2/auth';
const JETON = 'https://oauth2.googleapis.com/token';
const EMETTEURS = ['https://accounts.google.com', 'accounts.google.com'];

const hasard = () => crypto.randomBytes(32).toString('base64url');

/** Connexion Google par code d'autorisation. Renvoie null si elle n'est pas configurée. */
export function creerGoogle({ id, secret, site, urlJeton = JETON }) {
  if (!id || !secret || !site) return null;
  const retour = `${site}/api/google/retour`;

  return {
    /** `secrets` reste dans le navigateur qui a demandé la connexion, jusqu'au retour de Google. */
    preparer() {
      const secrets = { etat: hasard(), nonce: hasard(), verificateur: hasard() };
      const url = new URL(AUTORISATION);
      url.search = new URLSearchParams({
        client_id: id,
        redirect_uri: retour,
        response_type: 'code',
        scope: 'openid email',
        state: secrets.etat,
        nonce: secrets.nonce,
        code_challenge: crypto.createHash('sha256').update(secrets.verificateur).digest('base64url'),
        code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      return { url: url.href, secrets };
    },

    async identifier(code, { nonce, verificateur }) {
      let reponse;
      let corps;
      try {
        reponse = await fetch(urlJeton, {
          method: 'POST',
          body: new URLSearchParams({
            code, client_id: id, client_secret: secret, redirect_uri: retour, grant_type: 'authorization_code', code_verifier: verificateur,
          }),
          signal: AbortSignal.timeout(15_000),
        });
        corps = await reponse.json();
      } catch (erreur) {
        console.error('Connexion Google impossible :', erreur.message);
        throw new ErreurApi(503, 'Google est injoignable');
      }
      if (!reponse.ok) {
        console.error('Connexion Google refusée :', reponse.status, String(corps?.error).slice(0, 100));
        throw new ErreurApi(502, 'Google a refusé la connexion');
      }
      return verifier(corps.id_token, { id, nonce });
    },
  };
}

/** Le jeton vient directement de Google en HTTPS : sa signature n'a pas à être revérifiée. */
function verifier(jeton, { id, nonce }) {
  let infos;
  try {
    infos = JSON.parse(Buffer.from(jeton.split('.')[1], 'base64url'));
  } catch {
    infos = {};
  }
  const valide = EMETTEURS.includes(infos.iss) && infos.aud === id && infos.exp * 1000 > Date.now() && infos.nonce === nonce
    && typeof infos.sub === 'string' && infos.sub;
  if (!valide) throw new ErreurApi(502, 'Réponse de Google invalide');
  if (infos.email_verified !== true || !infos.email) throw new ErreurApi(403, "L'adresse de ce compte Google n'est pas vérifiée");
  const courriel = infos.email.toLowerCase();
  // Pour les autres adresses, Google ne garantit pas qu'elles appartiennent encore à la même personne.
  // https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
  const garantie = courriel.endsWith('@gmail.com') || Boolean(infos.hd);
  return { sub: infos.sub, courriel, garantie };
}
