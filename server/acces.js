import crypto from 'node:crypto';
import { ErreurApi } from './erreurs.js';

export const DUREE_SESSION = 30 * 24 * 3600 * 1000;
const FENETRE = 15 * 60 * 1000;
const ESSAIS_MAX = 10;

const egal = (a, b) => {
  const [ha, hb] = [a, b].map((v) => crypto.createHash('sha256').update(String(v)).digest());
  return crypto.timingSafeEqual(ha, hb);
};

/**
 * Jetons signés, sans état. La clé de signature est tirée au premier démarrage et
 * combinée au mot de passe : changer celui-ci ferme toutes les sessions.
 */
export function creerAcces(motDePasse, sel) {
  const cle = crypto.scryptSync(motDePasse, sel, 32);
  const signer = (expiration) => crypto.createHmac('sha256', cle).update(expiration).digest('base64url');
  const echecs = new Map();

  return {
    ouvrir(propose, adresse) {
      const maintenant = Date.now();
      for (const [cle, e] of echecs) if (e.fin < maintenant) echecs.delete(cle);
      const suivi = echecs.get(adresse) ?? { nombre: 0, fin: maintenant + FENETRE };
      if (suivi.nombre >= ESSAIS_MAX) throw new ErreurApi(429, "Trop d'essais. Réessayez dans 15 minutes.");
      if (typeof propose !== 'string' || !egal(propose, motDePasse)) {
        suivi.nombre += 1;
        echecs.set(adresse, suivi);
        throw new ErreurApi(401, 'Mot de passe incorrect');
      }
      echecs.delete(adresse);
      const expiration = String(maintenant + DUREE_SESSION);
      return `${expiration}.${signer(expiration)}`;
    },
    verifier(jeton) {
      const [expiration, signature] = (jeton ?? '').split('.');
      if (!signature || !egal(signature, signer(expiration)) || Number(expiration) < Date.now()) {
        throw new ErreurApi(401, 'Session expirée');
      }
    },
  };
}
