import crypto from 'node:crypto';
import net from 'node:net';
import { ErreurApi } from './erreurs.js';

export const DUREE_SESSION = 30 * 24 * 3600 * 1000;
const FENETRE = 15 * 60 * 1000;
const ESSAIS_MAX = 10;
// Plafond large, toutes adresses confondues, contre une attaque menée depuis beaucoup d'adresses.
const ESSAIS_MAX_CANAL = 200;

/** Un abonné IPv6 dispose de tout un réseau /64 : il compte comme une seule adresse. */
export function regrouper(adresse) {
  const ipv4 = adresse.replace(/^::ffff:(?=\d+\.)/i, '');
  if (!net.isIPv6(ipv4)) return ipv4;
  const [debut, fin] = ipv4.toLowerCase().split('::').map((p) => (p ? p.split(':') : []));
  const groupes = fin ? [...debut, ...Array(Math.max(0, 8 - debut.length - fin.length)).fill('0'), ...fin] : debut;
  return `${groupes.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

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
    /** `canal` sépare internet du réseau local : bloquer l'un ne bloque pas l'autre. */
    ouvrir(propose, adresse, canal = 'local') {
      const maintenant = Date.now();
      for (const [nom, e] of echecs) if (e.fin < maintenant) echecs.delete(nom);
      const compteurs = [[`${canal} ${regrouper(adresse)}`, ESSAIS_MAX], [canal, ESSAIS_MAX_CANAL]];
      if (compteurs.some(([nom, max]) => echecs.get(nom)?.nombre >= max)) {
        throw new ErreurApi(429, "Trop d'essais. Réessayez dans 15 minutes.");
      }
      if (typeof propose !== 'string' || !egal(propose, motDePasse)) {
        for (const [nom] of compteurs) {
          const suivi = echecs.get(nom) ?? { nombre: 0, fin: maintenant + FENETRE };
          suivi.nombre += 1;
          echecs.set(nom, suivi);
        }
        throw new ErreurApi(401, 'Mot de passe incorrect');
      }
      echecs.delete(compteurs[0][0]);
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
