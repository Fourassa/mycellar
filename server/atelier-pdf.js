import { Worker } from 'node:worker_threads';
import { ErreurApi } from './erreurs.js';

const OUVRIER = new URL('./pdf-ouvrier.js', import.meta.url);

/**
 * Crée les PDF hors du fil principal, pour que le site réponde pendant ce temps.
 * Un seul à la fois, et un seul en attente par compte : personne n'occupe la file à lui seul.
 */
export function creerAtelierPdf({ delai = 60_000 } = {}) {
  const demandeurs = new Set();
  let file = Promise.resolve();

  /** `lire` n'est appelé qu'au tour de la demande : une cave en attente n'occupe pas la mémoire. */
  return async function fabriquer(compte, genre, lire) {
    if (demandeurs.has(compte)) throw new ErreurApi(429, 'Votre PDF précédent est encore en préparation. Réessayez dans un instant.');
    demandeurs.add(compte);
    const tour = file.then(() => executer({ genre, ...lire() }, delai));
    file = tour.catch(() => {});
    try {
      return await tour;
    } finally {
      demandeurs.delete(compte);
    }
  };
}

function executer(donnees, delai) {
  return new Promise((resoudre, rejeter) => {
    const ouvrier = new Worker(OUVRIER, { workerData: donnees, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    const echouer = (raison) => {
      console.error('Échec de la création du PDF :', raison);
      rejeter(new ErreurApi(503, "Le PDF n'a pas pu être créé. Réessayez plus tard."));
    };
    const minuterie = setTimeout(() => {
      echouer('trop long');
      ouvrier.terminate();
    }, delai);
    ouvrier.once('message', resoudre);
    ouvrier.once('error', (erreur) => echouer(erreur.message));
    ouvrier.once('exit', (code) => {
      clearTimeout(minuterie);
      // Sans effet si le PDF ou une erreur est déjà arrivé.
      rejeter(new ErreurApi(503, "Le PDF n'a pas pu être créé. Réessayez plus tard."));
      if (code) console.error(`Création du PDF arrêtée, code ${code}`);
    });
  });
}
