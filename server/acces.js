import crypto from 'node:crypto';
import net from 'node:net';
import { ErreurApi } from './erreurs.js';

/** Un abonné IPv6 dispose de tout un réseau /64 : il compte comme une seule adresse. */
export function regrouper(adresse) {
  const ipv4 = adresse.replace(/^::ffff:(?=\d+\.)/i, '');
  if (!net.isIPv6(ipv4)) return ipv4;
  const [debut, fin] = ipv4.toLowerCase().split('::').map((p) => (p ? p.split(':') : []));
  const groupes = fin ? [...debut, ...Array(Math.max(0, 8 - debut.length - fin.length)).fill('0'), ...fin] : debut;
  return `${groupes.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/**
 * Compte des essais par adresse, avec un plafond par canal contre une attaque répartie.
 * `canal` sépare internet du réseau local : bloquer l'un ne bloque pas l'autre.
 */
export function creerLimiteur({ fenetre = 15 * 60 * 1000, max, maxCanal = Infinity }) {
  const essais = new Map();
  let menage = 0;
  const compteurs = (canal, cle) => [[`${canal} ${cle}`, max], [canal, maxCanal]];

  return {
    /** À appeler avant l'essai, pour que des envois simultanés ne passent pas sous la limite. */
    prendre(canal, cle) {
      const maintenant = Date.now();
      const encours = (nom) => (essais.get(nom)?.fin >= maintenant ? essais.get(nom) : null);
      // Une fois par minute suffit : la liste peut être longue pendant une attaque répartie.
      if (maintenant > menage) {
        for (const [nom, e] of essais) if (e.fin < maintenant) essais.delete(nom);
        menage = maintenant + 60 * 1000;
      }
      if (compteurs(canal, cle).some(([nom, limite]) => encours(nom)?.nombre >= limite)) {
        throw new ErreurApi(429, "Trop d'essais. Réessayez plus tard.");
      }
      for (const [nom] of compteurs(canal, cle)) {
        const suivi = encours(nom) ?? { nombre: 0, fin: maintenant + fenetre };
        suivi.nombre += 1;
        essais.set(nom, suivi);
      }
    },
    /** Annule un seul essai : réussir une fois n'efface pas les échecs précédents. */
    rendre(canal, cle) {
      for (const [nom] of compteurs(canal, cle)) if (essais.has(nom)) essais.get(nom).nombre -= 1;
    },
  };
}

export const egal = (a, b) => {
  const [ha, hb] = [a, b].map((v) => crypto.createHash('sha256').update(String(v)).digest());
  return crypto.timingSafeEqual(ha, hb);
};

/** Petites données confiées au navigateur, qui ne peut pas les modifier. */
export function creerScelleur(cle = crypto.randomBytes(32)) {
  const signer = (usage, contenu) => crypto.createHmac('sha256', cle).update(`${usage} ${contenu}`).digest('base64url');
  return {
    sceller(usage, donnees, duree) {
      const contenu = Buffer.from(JSON.stringify({ ...donnees, fin: Date.now() + duree })).toString('base64url');
      return `${contenu}.${signer(usage, contenu)}`;
    },
    ouvrir(usage, texte) {
      const [contenu, signature] = (texte ?? '').split('.');
      if (!signature || !egal(signature, signer(usage, contenu))) return null;
      const donnees = JSON.parse(Buffer.from(contenu, 'base64url'));
      return donnees.fin > Date.now() ? donnees : null;
    },
  };
}
