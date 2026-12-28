// Réunion de deux fiches de la même bouteille. Partagé par le navigateur et par Node.
import { normaliser } from './bouteille.js';

/** Champs repris ensemble : un prix ne va pas sans sa source ni sa date. */
const GROUPES = [
  ['type'], ['domaine'], ['cuvee'], ['appellation'], ['region'], ['pays'], ['couleur'], ['millesime'], ['age'], ['degre'],
  ['contenance_cl'], ['garde_debut', 'garde_fin'], ['prix_centimes', 'prix_source', 'prix_date'],
];
/** Textes libres : les deux sont gardés, l'un à la suite de l'autre, tant qu'ils tiennent. */
const TEXTES = { emplacement: { separateur: ', ', max: 200 }, notes: { separateur: '\n', max: 5000 } };

const extraire = (fiche, champs) => Object.fromEntries(champs.map((champ) => [champ, fiche[champ] ?? null]));
const estVide = (valeurs) => Object.values(valeurs).every((v) => v === null || v === '');

function reunirTextes(a, b, { separateur, max }) {
  if (!a || !b) return a || b || null;
  if (a.includes(b)) return a;
  const ensemble = b.includes(a) ? b : a + separateur + b;
  return ensemble.length <= max ? ensemble : null;
}

/**
 * Compare la fiche gardée `a` à la fiche `b`. `fiche` complète `a` avec ce que seule `b` indique ;
 * `choix` liste les désaccords, où `a` l'emporte tant que l'utilisateur ne dit rien.
 */
export function comparerFiches(a, b) {
  const fiche = {};
  const choix = [];
  const comparer = (champs) => {
    const [va, vb] = [extraire(a, champs), extraire(b, champs)];
    Object.assign(fiche, estVide(va) ? vb : va);
    if (estVide(va) || estVide(vb)) return;
    if (champs.some((champ) => normaliser(va[champ]) !== normaliser(vb[champ]))) choix.push({ champs, a: va, b: vb });
  };
  GROUPES.forEach(comparer);
  for (const [champ, regle] of Object.entries(TEXTES)) {
    const ensemble = reunirTextes(a[champ], b[champ], regle);
    if (ensemble === null && a[champ]) comparer([champ]);
    else fiche[champ] = ensemble;
  }
  return { fiche, choix };
}
