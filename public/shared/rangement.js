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

/** Repère d'une case, pour les comparer entre elles. */
export const cle = ({ colonne, ligne }) => `${colonne}-${ligne}`;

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

/** Places qui n'existeraient plus si la zone prenait cette taille. */
export const horsTaille = (places, { colonnes, lignes }) => places.filter((p) => p.colonne > colonnes || p.ligne > lignes);

const versCase = (place, zone, { colonne, ligne }) => ({ place: place.id, zone_id: zone.id, colonne, ligne });

/**
 * Déplace un groupe sans changer sa disposition : la première place choisie va sur `cible`.
 * `occupees` liste les places de la zone d'arrivée. Lève une Error si une case manque ou est prise.
 */
export function deplacerGroupe(choisies, zone, cible, occupees) {
  const [ancre] = choisies;
  const prises = new Set(occupees.filter((p) => !choisies.some((c) => c.id === p.id)).map(cle));
  const deplacements = choisies.map((p) =>
    versCase(p, zone, { colonne: cible.colonne + p.colonne - ancre.colonne, ligne: cible.ligne + p.ligne - ancre.ligne }));
  if (deplacements.some((d) => d.colonne < 1 || d.ligne < 1) || horsTaille(deplacements, zone).length) {
    throw new Error('Le groupe dépasserait de la zone.');
  }
  const conflit = deplacements.find((d) => prises.has(cle(d)));
  if (conflit) throw new Error(`La case ${nomCase(conflit)} est déjà occupée.`);
  // Deux bouteilles venues de zones différentes peuvent viser la même case.
  if (new Set(deplacements.map(cle)).size < deplacements.length) throw new Error('Deux bouteilles arriveraient dans la même case.');
  return deplacements;
}

/** Range un groupe dans les cases libres, ligne par ligne à partir de `cible`, puis depuis le début de la zone. */
export function repartirGroupe(choisies, zone, cible, occupees) {
  const prises = new Set(occupees.filter((p) => !choisies.some((c) => c.id === p.id)).map(cle));
  const total = zone.colonnes * zone.lignes;
  const depart = (cible.ligne - 1) * zone.colonnes + cible.colonne - 1;
  const libres = Array.from({ length: total }, (_, i) => (depart + i) % total)
    .map((n) => ({ colonne: (n % zone.colonnes) + 1, ligne: Math.floor(n / zone.colonnes) + 1 }))
    .filter((position) => !prises.has(cle(position)));
  if (libres.length < choisies.length) throw new Error('Il ne reste pas assez de cases libres dans cette zone.');
  return choisies.map((p, i) => versCase(p, zone, libres[i]));
}

export const echanger = ([a, b]) => [versCase(a, { id: b.zone_id }, b), versCase(b, { id: a.zone_id }, a)];
