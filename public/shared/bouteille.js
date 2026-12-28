import { decrirePlaces } from './rangement.js';
import { estVin, TYPES } from './types.js';

export const COULEURS = ['rouge', 'blanc', 'rosé', 'effervescent', 'moelleux', 'fortifié'];

export const normaliser = (texte) =>
  String(texte ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Vrai si tous les mots cherchés se trouvent dans la fiche, sans tenir compte des accents. */
export function correspond(bouteille, recherche) {
  const { domaine, cuvee, appellation, region, pays, couleur, millesime, emplacement } = bouteille;
  const nature = estVin(bouteille) ? 'vin' : decrireNature(bouteille);
  const rangement = decrirePlaces({ places: bouteille.places ?? [] });
  const contenu = normaliser([nature, domaine, cuvee, appellation, region, pays, couleur, millesime, emplacement, rangement].join(' '));
  return normaliser(recherche).split(' ').every((mot) => contenu.includes(mot));
}

/** Retrouve une fiche identique, pour ajouter au stock au lieu de créer un doublon. */
export function trouverIdentique(bouteilles, fiche) {
  const cle = (b) =>
    [b.type ?? 'vin', b.domaine, b.cuvee, b.appellation, b.couleur, b.millesime, b.age, b.degre, b.contenance_cl].map(normaliser).join('|');
  return bouteilles.find((b) => cle(b) === cle(fiche)) ?? null;
}

/** Ce que l'étiquette de devant n'a pas donné et que celle de derrière porte souvent, ou null. */
export function manqueSurEtiquette(fiche) {
  const manquants = (estVin(fiche)
    ? [['domaine', 'le domaine'], ['appellation', "l'appellation"], ['millesime', 'le millésime']]
    : [['domaine', 'la marque'], ['degre', 'le degré']])
    .filter(([champ]) => !fiche[champ]).map(([, nom]) => nom);
  return manquants.length ? manquants.join(', ').replace(/, ([^,]*)$/, ' et $1') : null;
}

export const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

export const decrireAge = (age) => `${age} an${age > 1 ? 's' : ''}`;
export const decrireDegre = (degre) => `${degre.toLocaleString('fr-FR')} % vol.`;

const decrireNature = (b) => [
  TYPES[b.type].nom, b.age && decrireAge(b.age), b.millesime, b.degre && decrireDegre(b.degre),
].filter(Boolean).join(', ');

export const resume = (b) => (estVin(b)
  ? [b.appellation, b.millesime ?? 'non millésimé'].filter(Boolean).join(', ')
  : decrireNature(b));

export const contenance = (cl) =>
  cl >= 100 ? `${(cl / 100).toLocaleString('fr-FR')} L` : `${cl.toLocaleString('fr-FR')} cl`;
