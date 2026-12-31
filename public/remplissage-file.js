// Bouteilles photographiées en attente de vérification. Elles sont gardées sur l'appareil :
// une coupure de réseau, un appel ou une page fermée ne fait pas perdre les photos.
import { api } from './api.js';
import { cle } from './shared/rangement.js';

const PAUSES = [5_000, 20_000, 60_000];
/** Le temps de tourner la bouteille : les deux étiquettes sont alors lues en un seul appel. */
const ATTENTE_ARRIERE = 10_000;

/** Émet « change » à chaque photo ajoutée, lue ou retirée. */
export const suivi = new EventTarget();
const signaler = () => suivi.dispatchEvent(new Event('change'));

let compte = null;
let chargement = null;
let lecturePossible = false;
let groupes = [];
let enLecture = null;
let essais = 0;
let pause = null;
let minuterie;
let retenue = null;

let ouverture;
function ouvrirBase() {
  ouverture ??= new Promise((resoudre, rejeter) => {
    const demande = indexedDB.open('mycellar', 1);
    demande.onupgradeneeded = () => {
      demande.result.createObjectStore('groupes', { keyPath: 'id', autoIncrement: true });
      demande.result.createObjectStore('photos');
    };
    demande.onsuccess = () => resoudre(demande.result);
    demande.onerror = () => rejeter(demande.error);
  }).catch((erreur) => {
    ouverture = null;
    throw erreur;
  });
  return ouverture;
}

/** Exécute `agir(groupes, photos)` dans une transaction et rend le résultat de la requête renvoyée. */
async function stocker(mode, agir) {
  const base = await ouvrirBase();
  return new Promise((resoudre, rejeter) => {
    const transaction = base.transaction(['groupes', 'photos'], mode);
    const requete = agir(transaction.objectStore('groupes'), transaction.objectStore('photos'));
    transaction.oncomplete = () => resoudre(requete?.result);
    transaction.onabort = () => rejeter(new Error(transaction.error?.name === 'QuotaExceededError'
      ? "Il n'y a plus de place sur cet appareil. Vérifiez les fiches en attente avant de continuer."
      : "Cet appareil n'a pas pu garder la photo."));
  });
}

/** Charge la file du compte connecté et reprend les lectures interrompues. */
export function ouvrir(config) {
  if (chargement?.compte !== config.compte) {
    arreter();
    chargement = { compte: config.compte, fini: charger(config) };
  }
  return chargement.fini;
}

async function charger(config) {
  let trouves = [];
  try {
    trouves = await stocker('readonly', (g) => g.getAll());
  } catch {
    // Sans stockage, le reste du site fonctionne ; l'ajout d'une photo dira ce qui manque.
  }
  compte = config.compte;
  lecturePossible = config.lecture_etiquette;
  groupes = trouves.filter((g) => g.compte === compte);
  lireSuivante();
}

export function arreter() {
  chargement = null;
  compte = null;
  groupes = [];
  enLecture = null;
  clearTimeout(retenue?.minuterie);
  retenue = null;
  reprendre();
}

/** À la suppression du compte : plus rien de lui ne reste sur cet appareil. */
export async function oublier() {
  for (const groupe of [...groupes]) await supprimer(groupe).catch(() => {});
}

export const enAttente = (zoneId) => groupes.filter((g) => zoneId === undefined || g.zone_id === Number(zoneId));
export const parZone = () => [...Map.groupBy(groupes, (g) => g.zone_id).values()];
export const aLaCase = (zoneId, position) => enAttente(zoneId).find((g) => g.cases.some((c) => cle(c) === cle(position)));
export const raisonPause = () => pause;

export async function ajouter(zone, position, photo) {
  const groupe = {
    compte, zone_id: zone.id, zone: zone.nom, cases: [position],
    etat: lecturePossible ? 'a_lire' : 'lue', fiche: {}, a_verifier: [],
  };
  // Safari a longtemps mal gardé les Blob : les octets passent partout.
  const octets = await photo.arrayBuffer();
  groupe.id = await stocker('readwrite', (g, photos) => {
    const requete = g.add(groupe);
    requete.onsuccess = () => photos.put(octets, requete.result);
    return requete;
  });
  groupes.push(groupe);
  clearTimeout(retenue?.minuterie);
  retenue = { groupe, minuterie: setTimeout(liberer, ATTENTE_ARRIERE) };
  signaler();
  lireSuivante();
  return groupe;
}

/** Lit la dernière photo sans attendre davantage celle de derrière. */
export function liberer() {
  clearTimeout(retenue?.minuterie);
  retenue = null;
  lireSuivante();
}

/** La mémoire change d'abord : une lecture qui se termine au même moment n'écrase pas une case ajoutée. */
export async function modifier(groupe, changements) {
  const avant = Object.fromEntries(Object.keys(changements).map((nom) => [nom, groupe[nom]]));
  Object.assign(groupe, changements);
  try {
    await stocker('readwrite', (g) => g.put(groupe));
  } catch (erreur) {
    Object.assign(groupe, avant);
    throw erreur;
  }
  signaler();
}

export async function supprimer(groupe) {
  const avant = groupes;
  groupes = groupes.filter((g) => g !== groupe);
  try {
    await stocker('readwrite', (g, photos) => {
      g.delete(groupe.id);
      photos.delete(groupe.id);
      photos.delete(cleArriere(groupe));
    });
  } catch (erreur) {
    groupes = avant;
    throw erreur;
  }
  signaler();
}

export const ajouterCase = (groupe, position) => modifier(groupe, { cases: [...groupe.cases, position] });

/** Sans aucune case, la photo n'a plus de raison d'être. */
export function retirerCase(groupe, position) {
  const cases = groupe.cases.filter((c) => cle(c) !== cle(position));
  return cases.length ? modifier(groupe, { cases }) : supprimer(groupe);
}

const cleArriere = (groupe) => `arriere-${groupe.id}`;

async function lirePhoto(cle) {
  const octets = await stocker('readonly', (_, photos) => photos.get(cle));
  return new Blob([octets], { type: 'image/jpeg' });
}

export const photoDe = (groupe) => lirePhoto(groupe.id);

/** `arriere` vaut null si l'étiquette de derrière n'a pas été prise. */
export const photosDe = async (groupe) => ({
  devant: await photoDe(groupe),
  arriere: groupe.arriere ? await lirePhoto(cleArriere(groupe)) : null,
});

export async function remplacerPhoto(groupe, photo) {
  const octets = await photo.arrayBuffer();
  await stocker('readwrite', (_, photos) => photos.put(octets, groupe.id));
  await relire(groupe);
}

/** `photo` nulle retire l'étiquette de derrière. `saisie` est ce que l'utilisateur a déjà corrigé dans la fiche. */
export async function changerArriere(groupe, photo, saisie = {}) {
  const octets = await photo?.arrayBuffer();
  await stocker('readwrite', (_, photos) => (photo ? photos.put(octets, cleArriere(groupe)) : photos.delete(cleArriere(groupe))));
  await remettreALire(groupe, { arriere: Boolean(photo), saisie });
  // Une pause en cours est respectée : la file relira les deux photos à la reprise.
  if (retenue?.groupe === groupe) liberer();
  else lireSuivante();
}

export async function relire(groupe, saisie = {}) {
  await remettreALire(groupe, { saisie });
  reprendre();
}

function remettreALire(groupe, changements) {
  // Le résultat d'une lecture en cours concernerait l'ancienne photo.
  if (enLecture?.groupe === groupe) enLecture = null;
  return modifier(groupe, { etat: lecturePossible ? 'a_lire' : 'lue', fiche: {}, a_verifier: [], erreur: null, ...changements });
}

/** Relance la file après une pause. */
export function reprendre() {
  clearTimeout(minuterie);
  essais = 0;
  pause = null;
  signaler();
  lireSuivante();
}

/** Une bouteille à la fois, pour ménager le service gratuit. */
async function lireSuivante() {
  if (enLecture || pause || !lecturePossible) return;
  const groupe = groupes.find((g) => g.etat === 'a_lire' && g !== retenue?.groupe);
  if (!groupe) return;
  const lecture = { groupe };
  enLecture = lecture;
  let resultat;
  try {
    const { devant, arriere } = await photosDe(groupe);
    const { fiche, a_verifier } = await api.lireEtiquette(devant, arriere);
    resultat = { etat: 'lue', fiche, a_verifier };
    essais = 0;
  } catch (erreur) {
    // Réseau absent, autre compte ouvert, service saturé ou quota épuisé : la photo n'y est pour rien et sera relue.
    if ([0, 412, 429, 503].includes(erreur.statut)) attendre(erreur, lecture);
    else resultat = { etat: 'echec', erreur: erreur.message };
  }
  // La file a pu être fermée, ou la photo retirée ou refaite, pendant la lecture.
  if (enLecture !== lecture) return;
  enLecture = null;
  if (resultat && groupes.includes(groupe) && groupe.etat === 'a_lire') await modifier(groupe, resultat).catch(() => {});
  lireSuivante();
}

function attendre(erreur, lecture) {
  if (enLecture !== lecture) return;
  const delai = PAUSES[essais] ?? (erreur.statut === 0 ? PAUSES.at(-1) : null);
  essais++;
  pause = { message: erreur.message, automatique: delai !== null && erreur.statut !== 429, statut: erreur.statut };
  signaler();
  if (pause.automatique) {
    minuterie = setTimeout(() => {
      pause = null;
      lireSuivante();
    }, delai);
  }
}

addEventListener('online', () => pause?.statut === 0 && reprendre());

// Ordre et cases passées : un simple confort, propre à cet appareil.
const cleParcours = (zoneId) => `mycellar-remplissage-${compte}-${zoneId}`;
export function lireParcours(zoneId) {
  const vide = { sens: 'lignes', passees: [], historique: [], courante: null };
  try {
    return { ...vide, ...JSON.parse(localStorage.getItem(cleParcours(zoneId))) };
  } catch {
    return vide;
  }
}
export function garderParcours(zoneId, parcours) {
  try {
    localStorage.setItem(cleParcours(zoneId), JSON.stringify(parcours));
  } catch {
    // Stockage refusé : le parcours repartira de la première case libre.
  }
}
