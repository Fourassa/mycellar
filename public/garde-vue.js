import { h } from './dom.js';
import { conseiller } from './shared/garde.js';
import { estSpiritueux, estVin } from './shared/types.js';

const NIVEAUX = {
  appellation: (nom) => `Estimation d'après l'appellation ${nom}.`,
  region: (nom) => `Estimation d'après la région ${nom}, faute de durée connue pour l'appellation.`,
  couleur: (nom) => `Estimation très générale, d'après le type de vin seul (${nom}).`,
};

// Relevé le 27/12/2026 dans les sources citées.
const CONSERVATION = {
  conseils: [
    "Gardez-la debout : l'alcool abîme le bouchon à la longue. À l'abri de la lumière et des écarts de température.",
    "Une fois ouverte, elle perd peu à peu ses arômes, d'autant plus vite qu'elle se vide. Pour un whisky, le repère courant est de 6 à 12 mois.",
  ],
  sources: [
    { nom: 'Malts.com (en anglais)', url: 'https://www.malts.com/en/articles/an-experts-guide-to-proper-whisky-storage' },
    { nom: 'Whisky.com (en anglais)', url: 'https://www.whisky.com/index.php?id=564&L=1' },
    { nom: 'Rhum Attitude (en anglais)', url: 'https://www.rhumattitude.com/en/blog/comment-conserver-ses-bouteilles-de-spiritueux/' },
  ],
};
const CREMES = {
  conseil: 'Exception : une liqueur à la crème se garde au réfrigérateur et porte une date limite.',
  source: { nom: 'SAQ', url: 'https://www.saq.com/fr/contenu/inspiration/conservation/conservation-bouteilles-ouvertes' },
};

const listerSources = (sources) => h('p', { className: 'discret' }, 'Sources : ',
  sources.flatMap(({ nom, url }, i) => [
    i ? ', ' : '', h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, nom)]));

/** Statut affiché dans l'inventaire, ou null s'il n'apprendrait rien. */
export function etiquetteGarde(b) {
  const { statut, libelle, fenetre } = conseiller(b);
  if (!estVin(b) && !fenetre) return null;
  const fin = fenetre?.fin;
  let quand = '';
  if (statut === 'a_garder') quand = ` jusqu'en ${fenetre.debut}`;
  else if (statut === 'depassee') quand = ` depuis ${fin}`;
  else if (fin >= new Date().getFullYear()) quand = `, avant fin ${fin}`;
  return h('span', { className: `garde ${statut}` }, libelle + quand);
}

/** Conseil détaillé de la fiche, avec l'origine des durées. */
export function blocGarde(b) {
  if (!estVin(b)) return blocConservation(b);
  const { statut, libelle, explication, estimation, corrigee } = conseiller(b);
  const notes = [];
  if (corrigee) notes.push('Dates corrigées par vous.');
  if (estimation) {
    const { debut, fin, niveau, reference, depuis } = estimation;
    if (corrigee) notes.push(`Sans correction : de ${debut} à ${fin}.`);
    notes.push(NIVEAUX[niveau](reference));
    if (depuis === 'ajout') notes.push("Sans millésime, la durée part de l'année d'ajout à la cave.");
  }
  return h('section', { className: 'bloc' },
    h('h2', {}, 'Garde et dégustation'),
    h('p', {}, h('span', { className: `garde ${statut}` }, libelle), ' ', explication),
    h('p', { className: 'discret' }, notes.join(' ')),
    estimation && listerSources(estimation.sources),
    h('p', { className: 'discret' }, 'Pour changer ces dates, modifiez la fiche.'));
}

function blocConservation(b) {
  const { statut, libelle, explication } = conseiller(b);
  const cremes = b.type === 'spiritueux';
  return h('section', { className: 'bloc' },
    h('h2', {}, 'Conservation'),
    h('p', {}, statut !== 'inconnu' && [h('span', { className: `garde ${statut}` }, libelle), ' '], explication),
    estSpiritueux(b) && [
      [...CONSERVATION.conseils, cremes && CREMES.conseil].filter(Boolean).map((texte) => h('p', {}, texte)),
      listerSources([...CONSERVATION.sources, ...(cremes ? [CREMES.source] : [])]),
    ].flat());
}
