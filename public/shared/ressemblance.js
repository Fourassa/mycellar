// Rapproche deux lectures du même vin : d'une photo à l'autre, un mot change, manque ou passe
// du domaine à la cuvée. Le résultat est une proposition, jamais une décision.
import { normaliser, trouverIdentique } from './bouteille.js';

/** Présents sur trop d'étiquettes pour rapprocher deux bouteilles. */
const MOTS_VIDES = new Set(('a au aux d de des du en et l la le les the of chateau domaine maison clos cave caves vignoble vignobles '
  + 'grand grands vin vins cru crus classe premier 1er aoc aop igp appellation origine controlee protegee mis bouteille').split(' '));

function mots(...textes) {
  const tous = normaliser(textes.filter(Boolean).join(' ')).split(' ').filter(Boolean);
  const utiles = tous.filter((mot) => !MOTS_VIDES.has(mot));
  return utiles.length ? utiles : tous;
}

/** Nombre de lettres à changer, ajouter ou enlever pour passer d'un mot à l'autre. */
function ecart(a, b) {
  let ligne = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const suivante = [i];
    for (let j = 1; j <= b.length; j += 1) {
      suivante[j] = Math.min(ligne[j] + 1, suivante[j - 1] + 1, ligne[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    ligne = suivante;
  }
  return ligne[b.length];
}

function memeMot(a, b) {
  if (a === b) return true;
  const longueur = Math.min(a.length, b.length);
  // Un chiffre différent désigne une autre bouteille, pas une faute de lecture.
  if (longueur < 5 || /\d/.test(a + b)) return false;
  return ecart(a, b) <= (longueur < 8 ? 1 : 2);
}

/** Part des mots cherchés qui se trouvent parmi les autres, de 0 à 1. */
const part = (cherches, autres) =>
  (cherches.length ? cherches.filter((mot) => autres.some((autre) => memeMot(mot, autre))).length / cherches.length : 0);

const familleCouleur = (couleur) => (couleur === 'moelleux' ? 'blanc' : couleur);

/** De 0 (autre bouteille) à 1. Un millésime, un format ou une couleur qui se contredisent excluent. */
function ressemblance(a, b) {
  if ((a.type ?? 'vin') !== (b.type ?? 'vin') || (a.contenance_cl ?? 75) !== (b.contenance_cl ?? 75)) return 0;
  const seContredisent = (x, y) => Boolean(x && y && x !== y);
  if (['millesime', 'age', 'degre'].some((champ) => seContredisent(a[champ], b[champ]))) return 0;
  if (seContredisent(familleCouleur(a.couleur), familleCouleur(b.couleur))) return 0;

  const [tousA, tousB] = [a, b].map((f) => mots(f.domaine, f.cuvee, f.appellation));
  for (const champ of ['cuvee', 'appellation']) {
    if (a[champ] && b[champ] && Math.max(part(mots(a[champ]), tousB), part(mots(b[champ]), tousA)) <= 0.5) return 0;
  }
  const nom = Math.max(part(mots(a.domaine), tousB), part(mots(b.domaine), tousA));
  return nom > 0.5 ? (nom + part(tousA, tousB) + part(tousB, tousA)) / 3 : 0;
}

/** Les fiches qui pourraient être la même bouteille, la plus proche d'abord. */
export function trouverRessemblantes(bouteilles, fiche) {
  return bouteilles.filter((b) => b.id !== fiche.id || fiche.id === undefined)
    .map((b) => ({ b, note: ressemblance(b, fiche) }))
    .filter(({ note }) => note > 0)
    .sort((x, y) => y.note - x.note)
    .map(({ b }) => b);
}

/** Les fiches à proposer avant d'en créer une nouvelle. `certain` : la fiche est identique. */
export function rapprocher(bouteilles, fiche) {
  const identique = trouverIdentique(bouteilles, fiche);
  return identique
    ? { certain: true, candidates: [identique] }
    : { certain: false, candidates: trouverRessemblantes(bouteilles, fiche).slice(0, 3) };
}
