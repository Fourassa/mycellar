import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { creerAcces } from './acces.js';
import { creerApp } from './app.js';
import { ouvrirBase } from './base.js';
import { choisirLecteur } from './etiquette.js';

const {
  MOT_DE_PASSE = '',
  DOSSIER_DONNEES,
  PORT,
  PORT_TUNNEL,
} = process.env;

// Sur internet, le mot de passe est la seule barrière.
const LONGUEUR_INTERNET = 12;

if (MOT_DE_PASSE.length < 8) {
  console.error('MOT_DE_PASSE est obligatoire (8 caractères minimum). Voir .env.example.');
  process.exit(1);
}

const dossier = path.resolve(DOSSIER_DONNEES || 'data');
const base = ouvrirBase(dossier);
const lireEtiquette = choisirLecteur(process.env);
const services = { base, acces: creerAcces(MOT_DE_PASSE, lireSel(dossier)), lireEtiquette };
const app = creerApp(services);
const serveurs = [app];

app.listen(Number(PORT) || 3000, () => {
  console.log(`mycellar écoute sur le port ${app.address().port}`);
  if (!lireEtiquette) console.log("Aucun service de lecture configuré : la lecture d'étiquette est désactivée.");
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

function lireSel(dossier) {
  const fichier = path.join(dossier, 'sel');
  if (!fs.existsSync(fichier)) fs.writeFileSync(fichier, crypto.randomBytes(32), { mode: 0o600 });
  return fs.readFileSync(fichier);
}
