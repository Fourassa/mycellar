import { decrireAge } from './bouteille.js';
import { estSpiritueux, estVin } from './types.js';

// Prix estimatif par bouteille et valeur de la cave.
// Partagé par le navigateur et par Node : aucun appel réseau, aucune clé ici.
//
// Champs lus sur une fiche : prix_centimes, prix_source, prix_date (AAAA-MM-JJ).
// Le prix vaut pour une bouteille telle que détenue, dans sa contenance réelle.
// Les montants sont des centimes d'euro entiers, pour des totaux exacts.

/** Au-delà de ce nombre de mois, une estimation est signalée comme à revoir. */
export const MOIS_AVANT_REVISION = 12;

export const PRIX_MAX_CENTIMES = 100_000_000; // 1 000 000 €

const formatEuros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

export function formaterPrix(centimes) {
  return Number.isInteger(centimes) ? formatEuros.format(centimes / 100) : 'Prix inconnu';
}

/** Valeur d'un champ de saisie : 2490 donne « 24,90 ». */
export function centimesEnSaisie(centimes) {
  return Number.isInteger(centimes) ? (centimes / 100).toFixed(2).replace('.', ',') : '';
}

/** Lit une saisie telle que « 1 234,50 € » et rend des centimes. Lève une Error si elle est ambiguë ou invalide. */
export function lirePrix(saisie) {
  const texte = String(saisie ?? '').replace(/[\s€]/g, '');
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(texte);
  if (!m) throw new Error('Prix invalide : écrivez par exemple 24,90.');
  const centimes = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (centimes === 0) throw new Error('Le prix doit être supérieur à zéro.');
  if (centimes > PRIX_MAX_CENTIMES) throw new Error('Prix trop élevé : vérifiez la saisie.');
  return centimes;
}

/** Date du jour, heure locale, au format AAAA-MM-JJ. */
export function dateDuJour(maintenant = new Date()) {
  const deux = (n) => String(n).padStart(2, '0');
  return `${maintenant.getFullYear()}-${deux(maintenant.getMonth() + 1)}-${deux(maintenant.getDate())}`;
}

function dateValide(texte) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texte)) return false;
  const d = new Date(`${texte}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texte;
}

/**
 * Valide la saisie d'une estimation et rend les trois champs à enregistrer.
 * Un prix vide efface l'estimation. La source est obligatoire ; la date vaut aujourd'hui par défaut.
 */
export function preparerEstimation({ prix, source, date } = {}, aujourdhui = dateDuJour()) {
  if (prix === null || prix === undefined || String(prix).trim() === '') {
    return { prix_centimes: null, prix_source: null, prix_date: null };
  }
  const prix_centimes = lirePrix(prix);
  const prix_source = String(source ?? '').trim();
  if (!prix_source) throw new Error("Indiquez la source du prix, par exemple « prix d'achat ».");
  if (prix_source.length > 200) throw new Error('La source est limitée à 200 caractères.');
  const prix_date = date ? String(date) : aujourdhui;
  if (!dateValide(prix_date)) throw new Error('Date invalide.');
  if (prix_date > aujourdhui) throw new Error("La date de l'estimation est dans le futur.");
  return { prix_centimes, prix_source, prix_date };
}

export function aUnPrix(bouteille) {
  return Number.isInteger(bouteille?.prix_centimes) && bouteille.prix_centimes > 0;
}

/** Vrai si l'estimation date de plus de MOIS_AVANT_REVISION mois, ou n'est pas datée. */
export function estAReviser(bouteille, aujourdhui = dateDuJour()) {
  if (!aUnPrix(bouteille)) return false;
  if (!bouteille.prix_date) return true;
  const [a, m, j] = bouteille.prix_date.split('-').map(Number);
  // Le jour est borné au mois d'arrivée : le 29 février expire le 28.
  const mois = m - 1 + MOIS_AVANT_REVISION;
  const dernierJour = new Date(Date.UTC(a, mois + 1, 0)).getUTCDate();
  const limite = new Date(Date.UTC(a, mois, Math.min(j, dernierJour))).toISOString().slice(0, 10);
  return aujourdhui > limite;
}

/** « 24,90 € · prix d'achat · 27/12/2026 » */
export function decrireEstimation(bouteille) {
  if (!aUnPrix(bouteille)) return formaterPrix(null);
  const date = bouteille.prix_date ? bouteille.prix_date.split('-').reverse().join('/') : 'date inconnue';
  return [formaterPrix(bouteille.prix_centimes), bouteille.prix_source || 'source inconnue', date].join(' · ');
}

/**
 * Valeur des bouteilles présentes. Une bouteille sans prix n'est jamais comptée comme
 * valant zéro en silence : elle est dénombrée dans `sans_prix`, et `complet` passe à faux.
 */
export function valeurCave(bouteilles, aujourdhui = dateDuJour()) {
  const r = { total_centimes: 0, bouteilles: 0, estimees: 0, sans_prix: 0, a_reviser: 0, complet: true };
  for (const b of bouteilles) {
    const quantite = Number.isInteger(b.quantite) && b.quantite > 0 ? b.quantite : 0;
    r.bouteilles += quantite;
    if (aUnPrix(b)) {
      r.estimees += quantite;
      r.total_centimes += quantite * b.prix_centimes;
      if (estAReviser(b, aujourdhui)) r.a_reviser += quantite;
    } else {
      r.sans_prix += quantite;
    }
  }
  r.complet = r.sans_prix === 0;
  return r;
}

/** Phrase affichée au-dessus de l'inventaire ; vide s'il n'y a aucune bouteille. */
export function decrireValeur(v, selection = false) {
  if (!v.bouteilles) return '';
  const titre = selection ? 'Valeur estimée de la sélection' : 'Valeur estimée de la cave';
  if (!v.estimees) return `${titre} : aucune bouteille n'a de prix`;
  return [
    `${titre} : ${formaterPrix(v.total_centimes)}`,
    v.sans_prix && `${v.sans_prix} sans prix, non comptée${v.sans_prix > 1 ? 's' : ''}`,
    v.a_reviser && `${v.a_reviser} avec un prix à revoir`,
  ].filter(Boolean).join(' · ');
}

/** Liens que l'utilisateur ouvre lui-même pour relever un prix. Le site ne lit pas ces pages. */
export function liensRecherche({ type, domaine, cuvee, appellation, millesime, age } = {}) {
  const mots = [...new Set([domaine, cuvee, appellation].filter(Boolean))];
  if (mots.length === 0) return [];
  const q = encodeURIComponent([...mots, age && decrireAge(age), millesime].filter(Boolean).join(' '));
  if (estSpiritueux({ type })) {
    return [
      { nom: 'La Maison du Whisky', url: `https://www.whisky.fr/catalogsearch/result?q=${q}` },
      type === 'rhum' && { nom: 'Rhum Attitude', url: `https://www.rhumattitude.com/?s=${q}` },
    ].filter(Boolean);
  }
  if (!estVin({ type })) return [];
  return [
    { nom: 'iDealwine', url: `https://www.idealwine.com/fr/acheter-du-vin?q=${q}` },
    { nom: 'Vivino', url: `https://www.vivino.com/search/wines?q=${q}` },
  ];
}
