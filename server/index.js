import path from 'node:path';
import { creerApp } from './app.js';
import { creerAtelierPdf } from './atelier-pdf.js';
import { ouvrirBase } from './base.js';
import { creerConnexion } from './connexion.js';
import { creerCourriel } from './courriel.js';
import { choisirLecteur } from './etiquette.js';
import { creerGoogle } from './google.js';

const {
  MOT_DE_PASSE = '',
  DOSSIER_DONNEES,
  PORT,
  PORT_TUNNEL,
  ADRESSE_SITE,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  SMTP_HOTE,
  SMTP_PORT,
  SMTP_UTILISATEUR,
  SMTP_MOT_DE_PASSE,
} = process.env;

// Sur internet, le mot de passe ouvre la cave de l'administrateur tant que Google n'est pas relié.
const LONGUEUR_INTERNET = 12;

if (MOT_DE_PASSE.length < 8) {
  console.error('MOT_DE_PASSE est obligatoire (8 caractères minimum). Voir .env.example.');
  process.exit(1);
}

const dossier = path.resolve(DOSSIER_DONNEES || 'data');
const base = ouvrirBase(dossier);
const lireEtiquette = choisirLecteur(process.env);
const site = lireAdresse(ADRESSE_SITE);
const google = creerGoogle({ id: GOOGLE_CLIENT_ID, secret: GOOGLE_CLIENT_SECRET, site });
const courriel = creerCourriel({
  hote: SMTP_HOTE, port: Number(SMTP_PORT) || undefined, utilisateur: SMTP_UTILISATEUR, motDePasse: SMTP_MOT_DE_PASSE,
});
const connexion = creerConnexion({ comptes: base.comptes, motDePasse: MOT_DE_PASSE, google, courriel });
const services = { base, connexion, lireEtiquette, fabriquerPdf: creerAtelierPdf(), site };
const app = creerApp(services);
const serveurs = [app];

app.listen(Number(PORT) || 3000, () => {
  console.log(`mycellar écoute sur le port ${app.address().port}`);
  if (!lireEtiquette) console.log("Aucun service de lecture configuré : la lecture d'étiquette est désactivée.");
  console.log(`Connexion avec Google : ${google ? 'configurée' : 'non configurée'}`);
  if (!courriel) console.log('Connexion par e-mail : non configurée');
  courriel?.verifier().then(
    () => console.log('Connexion par e-mail : la messagerie répond'),
    (erreur) => console.error('Connexion par e-mail : la messagerie refuse,', erreur.code ?? erreur.message),
  );
});

if (PORT_TUNNEL && MOT_DE_PASSE.length < LONGUEUR_INTERNET) {
  console.error(`Accès par internet fermé : MOT_DE_PASSE doit avoir ${LONGUEUR_INTERNET} caractères minimum.`);
} else if (PORT_TUNNEL) {
  const appTunnel = creerApp({ ...services, tunnel: true });
  appTunnel.listen(Number(PORT_TUNNEL), () => console.log(`Port ${PORT_TUNNEL} ouvert pour Cloudflare Tunnel`));
  serveurs.push(appTunnel);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    const fermetures = serveurs.map((s) => new Promise((resoudre) => {
      s.close(resoudre);
      s.closeIdleConnections();
    }));
    Promise.all(fermetures).then(() => {
      base.fermer();
      process.exit(0);
    });
  });
}

/** Une adresse mal écrite désactive Google, sans empêcher le site de démarrer. */
function lireAdresse(texte) {
  if (!texte) return null;
  if (URL.canParse(texte) && /^https?:$/.test(new URL(texte).protocol)) return new URL(texte).origin;
  console.error('ADRESSE_SITE est invalide. Exemple : https://cave.exemple.fr');
  return null;
}
