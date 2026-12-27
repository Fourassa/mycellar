// Zones de la cave et cases, notées colonne puis ligne : B3 = colonne B, ligne 3.
// Partagé par le navigateur et par Node.

export const COLONNES_MAX = 26;
export const LIGNES_MAX = 100;

export const lettreColonne = (colonne) => String.fromCharCode(64 + colonne);

/** « b » donne 2. Rend null si ce n'est pas une seule lettre. */
export function lireColonne(saisie) {
  const lettre = String(saisie ?? '').trim().toUpperCase();
  return /^[A-Z]$/.test(lettre) ? lettre.charCodeAt(0) - 64 : null;
}

export const nomCase = ({ colonne, ligne }) => `${lettreColonne(colonne)}${ligne}`;

/** Lit une colonne et une ligne saisies à la main. Lève une Error si la case n'existe pas dans la zone. */
export function lireCase(zone, saisieColonne, saisieLigne) {
  const colonne = lireColonne(saisieColonne);
  if (!colonne || colonne > zone.colonnes) {
    throw new Error(zone.colonnes === 1 ? 'La seule colonne est A.' : `La colonne va de A à ${lettreColonne(zone.colonnes)}.`);
  }
  const ligne = /^\d+$/.test(String(saisieLigne ?? '').trim()) ? Number(saisieLigne) : 0;
  if (ligne < 1 || ligne > zone.lignes) {
    throw new Error(zone.lignes === 1 ? 'La seule ligne est 1.' : `La ligne va de 1 à ${zone.lignes}.`);
  }
  return { colonne, ligne };
}

export const nombreARanger = (bouteille) => bouteille.quantite - bouteille.places.length;

/** « Cave du fond : A1, B3 · Garage : C2 », ou une chaîne vide si rien n'est rangé. */
export function decrirePlaces({ places }) {
  const parZone = new Map();
  for (const place of places) parZone.set(place.zone, [...(parZone.get(place.zone) ?? []), nomCase(place)]);
  return [...parZone].map(([zone, cases]) => `${zone} : ${cases.join(', ')}`).join(' · ');
}

/**
 * Cases à libérer pour une sortie : `min` et `max` bornent le choix de l'utilisateur.
 * `aDemander` est faux quand il n'y a rien à choisir.
 */
export function casesALiberer(bouteille, nombre) {
  const rangees = bouteille.places.length;
  return {
    min: Math.min(rangees, Math.max(0, nombre - nombreARanger(bouteille))),
    max: Math.min(rangees, nombre),
    aDemander: rangees > 0 && nombre < bouteille.quantite,
  };
}
