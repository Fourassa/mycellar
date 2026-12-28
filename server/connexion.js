import crypto from 'node:crypto';
import { creerLimiteur, creerScelleur, egal } from './acces.js';
import { ErreurApi } from './erreurs.js';

const MINUTE = 60 * 1000;
export const DUREE_OAUTH = 10 * MINUTE;
export const DUREE_INSCRIPTION = 30 * MINUTE;
export const DUREE_APPAREIL = 180 * 24 * 60 * MINUTE;
const DUREE_CODE = 10 * MINUTE;
const ESSAIS_PAR_CODE = 5;

/**
 * Les trois façons d'entrer : Google, un code reçu par e-mail, et le mot de passe du serveur
 * qui ouvre la cave de l'administrateur. Un visiteur inconnu n'a de compte qu'après l'avoir confirmé.
 */
export function creerConnexion({ comptes, motDePasse, google = null, courriel = null }) {
  const scelleur = creerScelleur();
  const appareils = creerScelleur(comptes.cleAppareils());
  const essais = creerLimiteur({ max: 10, maxCanal: 200 });
  // Sans plafond commun, qu'un inconnu pourrait remplir pour bloquer tout le monde :
  // chaque code a déjà ses propres essais, et Google vérifie lui-même qui se présente.
  const saisies = creerLimiteur({ max: 10 });
  const retours = creerLimiteur({ max: 30 });
  const envois = creerLimiteur({ fenetre: 60 * MINUTE, max: 10, maxCanal: 60 });
  const envoisParAdresse = creerLimiteur({ fenetre: 60 * MINUTE, max: 5 });
  const envoisParAppareil = creerLimiteur({ fenetre: 60 * MINUTE, max: 5 });
  const codes = new Map();

  /** Une fois l'administrateur relié à Google, le mot de passe ne sert plus que chez lui. */
  const motDePasseAccepte = (canal) => canal === 'local' || !comptes.administrateur().google_sub;

  const admettre = (compte) => ({
    jeton: comptes.ouvrirSession(compte.id),
    appareil: appareils.sceller('appareil', { compte: compte.id }, DUREE_APPAREIL),
  });
  function preinscrire(identite) {
    comptes.verifierPlace();
    return { inscription: scelleur.sceller('inscription', identite, DUREE_INSCRIPTION) };
  }

  return {
    google,
    courriel,
    motDePasseAccepte,

    parMotDePasse(propose, adresse, canal) {
      if (!motDePasseAccepte(canal)) throw new ErreurApi(403, 'Le mot de passe ne fonctionne que sur le réseau local');
      essais.prendre(canal, adresse);
      if (typeof propose !== 'string' || !egal(propose, motDePasse)) throw new ErreurApi(401, 'Mot de passe incorrect');
      essais.rendre(canal, adresse);
      return admettre(comptes.administrateur());
    },

    /** `compte` est donné pour relier Google à un compte déjà ouvert. */
    partirVersGoogle(compte) {
      const { url, secrets } = google.preparer();
      return { url, cookie: scelleur.sceller('oauth', { ...secrets, relier: compte?.id }, DUREE_OAUTH) };
    },
    async revenirDeGoogle({ code, etat, cookie }, adresse, canal) {
      const secrets = scelleur.ouvrir('oauth', cookie);
      if (!secrets || !code || !egal(etat, secrets.etat)) throw new ErreurApi(400, 'Demande de connexion expirée');
      retours.prendre(canal, adresse);
      const identite = await google.identifier(code, secrets);

      if (secrets.relier) {
        const compte = comptes.parId(secrets.relier);
        if (!compte) throw new ErreurApi(401, 'Session expirée');
        comptes.relierGoogle(compte, identite);
        return { relie: true };
      }
      const connu = comptes.parGoogle(identite.sub);
      if (connu) return admettre(connu);
      const homonyme = comptes.parCourriel(identite.courriel);
      if (homonyme) {
        if (!identite.garantie || homonyme.google_sub) throw new ErreurApi(409, 'Cette adresse a déjà un compte');
        comptes.relierGoogle(homonyme, identite);
        return admettre(homonyme);
      }
      return preinscrire({ sub: identite.sub, courriel: identite.courriel });
    },

    /**
     * La réponse est la même que l'adresse soit connue ou non. `appareil` est le cookie laissé par une
     * connexion réussie : il donne ses propres envois à ce compte, hors de portée des inconnus.
     */
    demanderCode(destinataire, adresse, canal, appareil) {
      const connu = appareils.ouvrir('appareil', appareil)?.compte;
      if (connu && comptes.parCourriel(destinataire)?.id === connu) {
        envoisParAppareil.prendre('appareil', connu);
      } else {
        envois.prendre(canal, adresse);
        envoisParAdresse.prendre('courriel', destinataire);
      }
      for (const [cle, c] of codes) if (c.fin < Date.now()) codes.delete(cle);
      const demande = crypto.randomUUID();
      if (comptes.parCourriel(destinataire) || comptes.reglages().inscriptions_ouvertes) {
        const code = String(crypto.randomInt(1e8)).padStart(8, '0');
        codes.set(demande, { destinataire, code, essais: 0, fin: Date.now() + DUREE_CODE });
        courriel.envoyerCode(destinataire, `${code.slice(0, 4)} ${code.slice(4)}`)
          .catch((erreur) => console.error("Échec de l'envoi d'un code :", erreur.code ?? erreur.message));
      }
      return { demande };
    },
    parCode({ demande, code }, adresse, canal) {
      saisies.prendre(canal, adresse);
      const attendu = codes.get(demande);
      if (attendu) attendu.essais += 1;
      if (!attendu || attendu.fin < Date.now() || attendu.essais > ESSAIS_PAR_CODE || !egal(code.replace(/\s/g, ''), attendu.code)) {
        throw new ErreurApi(400, 'Code incorrect ou expiré');
      }
      codes.delete(demande);
      saisies.rendre(canal, adresse);
      const compte = comptes.parCourriel(attendu.destinataire);
      return compte ? admettre(compte) : preinscrire({ courriel: attendu.destinataire });
    },

    lireInscription(cookie) {
      const identite = scelleur.ouvrir('inscription', cookie);
      if (!identite) throw new ErreurApi(400, 'Inscription expirée. Recommencez la connexion.');
      return identite;
    },
    inscrire(cookie) {
      const { sub, courriel: adresse } = this.lireInscription(cookie);
      // Un double clic, ou deux onglets : le compte vient d'être créé avec la même identité.
      const existant = sub ? comptes.parGoogle(sub) : comptes.parCourriel(adresse);
      if (!existant && comptes.parCourriel(adresse)) throw new ErreurApi(409, 'Cette adresse a déjà un compte');
      return admettre(existant ?? comptes.inscrire({ sub, courriel: adresse }));
    },
  };
}
