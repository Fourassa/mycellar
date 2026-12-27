import { h } from './dom.js';
import { conseiller } from './shared/garde.js';

const NIVEAUX = {
  appellation: (nom) => `Estimation d'après l'appellation ${nom}.`,
  region: (nom) => `Estimation d'après la région ${nom}, faute de durée connue pour l'appellation.`,
  couleur: (nom) => `Estimation très générale, d'après le type de vin seul (${nom}).`,
};

/** Statut affiché dans l'inventaire. */
export function etiquetteGarde(b) {
  const { statut, libelle, fenetre } = conseiller(b);
  const fin = fenetre?.fin;
  let quand = '';
  if (statut === 'a_garder') quand = ` jusqu'en ${fenetre.debut}`;
  else if (statut === 'depassee') quand = ` depuis ${fin}`;
  else if (fin >= new Date().getFullYear()) quand = `, avant fin ${fin}`;
  return h('span', { className: `garde ${statut}` }, libelle + quand);
}

/** Conseil détaillé de la fiche, avec l'origine des durées. */
export function blocGarde(b) {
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
    estimation && h('p', { className: 'discret' }, 'Sources : ',
      estimation.sources.flatMap(({ nom, url }, i) => [
        i ? ', ' : '', h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, nom)])),
    h('p', { className: 'discret' }, 'Pour changer ces dates, modifiez la fiche.'));
}
