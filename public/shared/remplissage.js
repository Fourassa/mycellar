// Remplissage d'une zone case après case. Partagé par le navigateur et par Node.
import { cle } from './rangement.js';

export const SENS = {
  lignes: 'Ligne par ligne (A1, B1, C1…)',
  colonnes: 'Colonne par colonne (A1, A2, A3…)',
};

export function ordreCases({ colonnes, lignes }, sens) {
  return Array.from({ length: colonnes * lignes }, (_, i) => (sens === 'colonnes'
    ? { colonne: Math.floor(i / lignes) + 1, ligne: (i % lignes) + 1 }
    : { colonne: (i % colonnes) + 1, ligne: Math.floor(i / colonnes) + 1 }));
}

/**
 * Case à demander après `depuis` (ou depuis le début), sans celles de `exclues` (un Set de repères).
 * Arrivé au bout, reprend au début. Rend null s'il ne reste rien.
 */
export function prochaineCase(zone, sens, exclues, depuis = null) {
  const cases = ordreCases(zone, sens);
  const debut = depuis ? cases.findIndex((c) => cle(c) === cle(depuis)) + 1 : 0;
  return [...cases.slice(debut), ...cases.slice(0, debut)].find((c) => !exclues.has(cle(c))) ?? null;
}

/** Parmi `nombre` bouteilles photographiées, celles déjà notées en cave et celles à y entrer. */
export function repartirEntrees(aRanger, nombre) {
  const dejaNotees = Math.min(aRanger, nombre);
  return { dejaNotees, entrees: nombre - dejaNotees };
}
