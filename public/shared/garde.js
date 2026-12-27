// Conseils de garde : estime une fenêtre de dégustation et classe les bouteilles.
// Module utilisable dans le navigateur comme dans Node.

import { APPELLATIONS, REGIONS, GENERIQUE, EFFERVESCENT_SANS_ANNEE } from './garde-durees.js';
import { estSpiritueux, estVin } from './types.js';

// Dans l'ordre d'affichage conseillé, du plus urgent au moins urgent.
export const STATUTS = {
  prioritaire: 'À boire en priorité',
  a_boire: 'À boire maintenant',
  a_garder: 'À garder',
  depassee: 'Dépassée',
  sans_limite: 'Sans limite de garde',
  inconnu: 'À compléter',
};

// Part finale de la fenêtre pendant laquelle une bouteille devient prioritaire.
const PART_PRIORITAIRE = 0.25;

const SUCRES_OU_BULLES = ['moelleux', 'fortifié', 'effervescent'];

export function normaliser(texte) {
  return String(texte ?? '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(appellation|aoc|aop|igp|docg|doca|doc|controlee|protegee)\b/g, ' ')
    .replace(/\b(1er|1ere)\b/g, 'premier')
    .replace(/\bst\b/g, 'saint')
    .replace(/\bste\b/g, 'sainte')
    .replace(/\s+/g, ' ')
    .trim();
}

function indexer(regles) {
  return regles
    .flatMap((regle) => regle.noms.map((nom) => ({ nom, cle: normaliser(nom), regle })))
    .sort((a, b) => b.cle.length - a.cle.length);
}

const INDEX_APPELLATIONS = indexer(APPELLATIONS);
const INDEX_REGIONS = indexer(REGIONS);

function dureePour(durees, couleur) {
  const couleurs = Object.keys(durees);
  // « Sauternes blanc », « Champagne rosé », « Banyuls rouge » : l'appellation
  // ne produit qu'un type de vin, qui l'emporte sur la couleur saisie.
  if (couleurs.length === 1 && (!couleur || SUCRES_OU_BULLES.includes(couleurs[0]))) {
    return { couleur: couleurs[0], duree: durees[couleurs[0]] };
  }
  return couleur && durees[couleur] ? { couleur, duree: durees[couleur] } : null;
}

// Le nom le plus long qui commence le texte gagne : « Chablis premier cru
// Montmains » suit la règle du premier cru, et une appellation inconnue
// finissant par « Montrachet » n'est pas prise pour le grand cru.
function chercher(index, texte, couleur) {
  const cherche = normaliser(texte);
  if (!cherche) return null;
  const candidats = index.filter(({ cle }) => cherche === cle || cherche.startsWith(`${cle} `));
  if (candidats.length === 0) return null;
  for (const { nom, cle, regle } of candidats) {
    // Un nom plus court désignerait un autre vin, moins précis.
    if (cle !== candidats[0].cle) break;
    const trouve = dureePour(regle.durees, couleur);
    if (trouve) return { nom, sources: regle.sources, ...trouve };
  }
  return null;
}

// Durée théorique, sans tenir compte du millésime. `null` si rien ne convient.
export function dureeDeGarde({ appellation, region, couleur }) {
  const type = couleur ? String(couleur).normalize('NFC').toLowerCase() : null;
  const parAppellation = chercher(INDEX_APPELLATIONS, appellation, type);
  if (parAppellation) return { niveau: 'appellation', ...parAppellation };

  // L'appellation peut n'être qu'un nom de région, comme « Alsace ».
  const parRegion = chercher(INDEX_REGIONS, region, type) ?? chercher(INDEX_REGIONS, appellation, type);
  if (parRegion) return { niveau: 'region', ...parRegion };

  const generique = type && GENERIQUE.durees[type];
  if (generique) {
    return { niveau: 'couleur', nom: type, couleur: type, duree: generique, sources: GENERIQUE.sources };
  }
  return null;
}

function annee(valeur) {
  if (valeur === null || valeur === undefined || valeur === '') return null;
  const nombre = Number(valeur);
  return Number.isInteger(nombre) ? nombre : null;
}

function anneeAjout(creeLe) {
  const trouve = /^(\d{4})/.exec(String(creeLe ?? ''));
  return trouve ? Number(trouve[1]) : null;
}

// Fenêtre théorique en années civiles, avant toute correction manuelle.
export function estimerFenetre(bouteille) {
  // Les durées de référence ne valent que pour le vin.
  if (!estVin(bouteille)) return { fenetre: null, raison: "Pas d'estimation pour ce type de bouteille. Si elle porte une date limite, notez l'année sur la fiche." };
  const millesime = annee(bouteille.millesime);
  const garde = dureeDeGarde(bouteille);

  if (millesime !== null) {
    if (!garde) {
      const raison = bouteille.couleur
        ? 'Pas de durée de référence pour ce vin : saisissez vos propres dates.'
        : 'Précisez la couleur, ou saisissez vos propres dates.';
      return { fenetre: null, raison };
    }
    const [debut, fin, finGrandMillesime = null] = garde.duree;
    return {
      fenetre: {
        debut: millesime + debut,
        fin: millesime + fin,
        finGrandMillesime: finGrandMillesime === null ? null : millesime + finGrandMillesime,
        niveau: garde.niveau,
        reference: garde.nom,
        depuis: 'millesime',
        sources: garde.sources,
      },
    };
  }

  const ajout = anneeAjout(bouteille.cree_le);
  if (garde?.couleur === 'effervescent' && ajout !== null) {
    const [debut, fin] = EFFERVESCENT_SANS_ANNEE.durees.effervescent;
    return {
      fenetre: {
        debut: ajout + debut,
        fin: ajout + fin,
        finGrandMillesime: null,
        niveau: 'couleur',
        reference: 'effervescent sans année',
        depuis: 'ajout',
        sources: EFFERVESCENT_SANS_ANNEE.sources,
      },
    };
  }
  return { fenetre: null, raison: 'Renseignez le millésime, ou saisissez vos propres dates.' };
}

// Une date saisie l'emporte toujours. Si elle croise l'autre borne estimée,
// c'est l'estimation qui s'aligne sur la saisie. Deux saisies inversées sont
// écartées par `conseiller`.
function corriger(fenetre, debutSaisi, finSaisie) {
  if (debutSaisi === null && finSaisie === null) return fenetre;
  let debut = debutSaisi ?? fenetre?.debut ?? null;
  let fin = finSaisie ?? fenetre?.fin ?? null;
  if (debut !== null && fin !== null && debut > fin) {
    if (finSaisie === null) fin = debut;
    else debut = fin;
  }
  return {
    ...(fenetre ?? { niveau: 'manuel', reference: null, depuis: null, sources: [] }),
    debut,
    fin,
    finGrandMillesime: finSaisie === null ? fenetre?.finGrandMillesime ?? null : null,
  };
}

function classer({ debut, fin, finGrandMillesime }, anneeCourante) {
  if (debut !== null && anneeCourante < debut) return 'a_garder';
  if (fin === null) return 'a_boire';
  if (anneeCourante > fin) {
    // Hors de la fenêtre courante mais encore plausible pour un grand
    // millésime : mieux vaut ouvrir vite que déclarer la bouteille perdue.
    return finGrandMillesime !== null && anneeCourante <= finGrandMillesime ? 'prioritaire' : 'depassee';
  }
  const largeur = debut === null ? 0 : fin - debut;
  return anneeCourante >= fin - Math.floor(largeur * PART_PRIORITAIRE) ? 'prioritaire' : 'a_boire';
}

function expliquer(fenetre, statut, anneeCourante) {
  const { debut, fin, finGrandMillesime } = fenetre;
  if (statut === 'a_garder') return `À attendre jusqu'en ${debut}.`;
  if (statut === 'depassee') return `Fenêtre estimée terminée en ${fin}. À goûter sans trop attendre d'elle.`;
  if (fin === null) return 'Prête à boire, sans date limite saisie.';
  if (anneeCourante > fin) {
    return `Fenêtre habituelle terminée en ${fin}, mais un grand millésime peut tenir jusqu'en ${finGrandMillesime}.`;
  }
  if (statut === 'prioritaire') return `En fin de fenêtre : à ouvrir d'ici ${fin}.`;
  return `Prête à boire, jusqu'en ${fin}.`;
}

/**
 * Conseil complet pour une fiche bouteille.
 * `garde_debut` et `garde_fin` (années, facultatives) corrigent l'estimation.
 */
export function conseiller(bouteille, anneeCourante = new Date().getFullYear()) {
  const { fenetre: estimee, raison } = estimerFenetre(bouteille);
  const debutSaisi = annee(bouteille.garde_debut);
  const finSaisie = annee(bouteille.garde_fin);
  const base = { estimation: estimee, corrigee: debutSaisi !== null || finSaisie !== null };
  const inconnu = (explication) => ({ ...base, statut: 'inconnu', libelle: STATUTS.inconnu, fenetre: null, explication });

  if (debutSaisi !== null && finSaisie !== null && debutSaisi > finSaisie) {
    return inconnu('Les dates saisies sont inversées : le début doit précéder la fin.');
  }
  const fenetre = corriger(estimee, debutSaisi, finSaisie);
  if (!fenetre && estSpiritueux(bouteille)) {
    return {
      ...base, statut: 'sans_limite', libelle: STATUTS.sans_limite, fenetre: null,
      explication: 'Fermée, elle peut attendre des années : un spiritueux ne vieillit plus une fois en bouteille.',
    };
  }
  if (!fenetre) return inconnu(raison);
  const statut = classer(fenetre, anneeCourante);
  return { ...base, statut, libelle: STATUTS[statut], fenetre, explication: expliquer(fenetre, statut, anneeCourante) };
}

/** « À garder jusqu'en 2030 », ou null si le conseil n'apprendrait rien. */
export function decrireGarde(bouteille) {
  const anneeCourante = new Date().getFullYear();
  const { statut, libelle, fenetre } = conseiller(bouteille, anneeCourante);
  if (!estVin(bouteille) && !fenetre) return null;
  if (statut === 'a_garder') return `${libelle} jusqu'en ${fenetre.debut}`;
  if (statut === 'depassee') return `${libelle} depuis ${fenetre.fin}`;
  return fenetre?.fin >= anneeCourante ? `${libelle}, avant fin ${fenetre.fin}` : libelle;
}

/**
 * Range les bouteilles en stock par statut ; dans chaque groupe, celles dont
 * la fenêtre se ferme le plus tôt viennent d'abord.
 */
export function classerCave(bouteilles, anneeCourante = new Date().getFullYear()) {
  const groupes = Object.fromEntries(Object.keys(STATUTS).map((statut) => [statut, []]));
  for (const bouteille of bouteilles) {
    if (bouteille.quantite === 0) continue;
    const conseil = conseiller(bouteille, anneeCourante);
    groupes[conseil.statut].push({ bouteille, conseil });
  }
  const fin = ({ conseil }) => conseil.fenetre?.fin ?? Infinity;
  for (const groupe of Object.values(groupes)) {
    groupe.sort((a, b) => (fin(a) === fin(b) ? 0 : fin(a) - fin(b)));
  }
  return groupes;
}
