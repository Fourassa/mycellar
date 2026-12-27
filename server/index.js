import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { creerAcces } from './acces.js';
import { creerApp } from './app.js';
import { ouvrirBase } from './base.js';
import { creerLecteur } from './etiquette.js';

const {
  MOT_DE_PASSE = '',
  ANTHROPIC_API_KEY,
  ANTHROPIC_BASE_URL,
  MODELE_ETIQUETTE,
  DOSSIER_DONNEES,
  PORT,
} = process.env;

if (MOT_DE_PASSE.length < 8) {
  console.error('MOT_DE_PASSE est obligatoire (8 caractères minimum). Voir .env.example.');
  process.exit(1);
}

const dossier = path.resolve(DOSSIER_DONNEES || 'data');
const base = ouvrirBase(dossier);
const app = creerApp({
  base,
  acces: creerAcces(MOT_DE_PASSE, lireSel(dossier)),
  lireEtiquette: creerLecteur({
    cle: ANTHROPIC_API_KEY,
    modele: MODELE_ETIQUETTE || 'claude-opus-5-6',
    baseURL: ANTHROPIC_BASE_URL || undefined,
  }),
});

app.listen(Number(PORT) || 3000, () => {
  console.log(`mycellar écoute sur le port ${app.address().port}`);
  if (!ANTHROPIC_API_KEY) console.log("ANTHROPIC_API_KEY absente : la lecture d'étiquette est désactivée.");
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    app.close(() => {
      base.fermer();
      process.exit(0);
    });
    app.closeIdleConnections();
  });
}

function lireSel(dossier) {
  const fichier = path.join(dossier, 'sel');
  if (!fs.existsSync(fichier)) fs.writeFileSync(fichier, crypto.randomBytes(32), { mode: 0o600 });
  return fs.readFileSync(fichier);
}
