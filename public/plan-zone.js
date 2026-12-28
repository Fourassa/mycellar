import { h, occuper } from './dom.js';
import { cle, lettreColonne, lireCase, nomCase } from './shared/rangement.js';

export const alerte = () => h('p', { className: 'erreur', role: 'alert' });
export const nomVin = (b) => [b.domaine, b.cuvee, b.millesime].filter(Boolean).join(' ');
export const lireCle = (texte) => {
  const [colonne, ligne] = texte.split('-').map(Number);
  return { colonne, ligne };
};

/**
 * Plan d'une zone : une grille de cases cliquables et la saisie de la colonne et de la ligne.
 * `surCase({ colonne, ligne }, occupant)` reçoit la case choisie, quel que soit le moyen.
 * `marques` associe à une case libre `{ classe, texte }` pour la signaler.
 * Avec `choisies` (identifiants de places) et `surEntete`, le plan sert à choisir plusieurs bouteilles.
 */
export function planZone({ zone, bouteilles, courante = null, libelle, surCase, choisies = null, surEntete = null, marques = new Map() }) {
  const occupants = new Map();
  for (const bouteille of bouteilles) {
    for (const place of bouteille.places) if (place.zone_id === zone.id) occupants.set(cle(place), { bouteille, place });
  }
  const numeros = (n) => Array.from({ length: n }, (_, i) => i + 1);

  function dessinerCase(position) {
    const occupant = occupants.get(cle(position));
    const b = occupant?.bouteille;
    const choisie = Boolean(occupant && choisies?.includes(occupant.place.id));
    const marque = marques.get(cle(position));
    const texte = `${nomCase(position)}, ${marque?.texte ?? (b ? nomVin(b) : 'libre')}`;
    return h('td', {}, h('button', {
      type: 'button',
      className: `case${choisie || (b && b.id === courante) ? ' courante' : ''}${marque ? ` ${marque.classe}` : ''}`,
      title: texte, 'aria-label': texte, 'data-case': cle(position), 'data-place': occupant?.place.id,
      'aria-pressed': choisies && b ? String(choisie) : null,
      onclick: ({ currentTarget }) => {
        // Désactivé pendant l'action, le bouton perd le focus : remplacer() le rend à la même case.
        currentTarget.closest('.plan').dataset.focus = cle(position);
        occuper(currentTarget, erreur, () => surCase(position, occupant));
      },
    }, b && h('span', { className: `bouchon ${b.couleur ?? b.type}` }, b.millesime ? String(b.millesime) : '')));
  }

  const entete = (scope, position, texte) => h('th', { scope }, surEntete
    ? h('button', {
      type: 'button', 'aria-label': `Choisir ${scope === 'col' ? 'la colonne' : 'la ligne'} ${texte}`, onclick: () => surEntete(position),
    }, texte) : texte);

  const erreur = alerte();
  const colonne = h('input', { name: 'colonne', maxLength: 1, required: true, autocomplete: 'off', autocapitalize: 'characters', placeholder: 'B' });
  const ligne = h('input', { name: 'ligne', type: 'number', inputMode: 'numeric', min: 1, max: zone.lignes, required: true, placeholder: '3' });
  const bouton = h('button', {}, libelle);
  return h('div', { className: 'bloc' },
    h('div', { className: 'plan', tabIndex: -1 },
      h('table', {},
        h('caption', {}, `Plan de ${zone.nom}`),
        h('thead', {}, h('tr', {}, h('td'), numeros(zone.colonnes).map((c) => entete('col', { colonne: c }, lettreColonne(c))))),
        h('tbody', {}, numeros(zone.lignes).map((l) => h('tr', {},
          entete('row', { ligne: l }, String(l)),
          numeros(zone.colonnes).map((c) => dessinerCase({ colonne: c, ligne: l }))))))),
    h('form', {
      className: 'saisie-case', noValidate: true,
      onsubmit: (evenement) => {
        evenement.preventDefault();
        occuper(bouton, erreur, async () => {
          const position = lireCase(zone, colonne.value, ligne.value);
          await surCase(position, occupants.get(cle(position)));
        });
      },
    }, h('label', {}, 'Colonne (lettre)', colonne), h('label', {}, 'Ligne (nombre)', ligne), bouton),
    erreur);
}

/** Remplace un plan sans perdre le défilement ni la case sélectionnée au clavier. */
export function remplacer(conteneur, ...contenu) {
  const { scrollLeft = 0, scrollTop = 0, dataset } = conteneur.querySelector('.plan') ?? {};
  conteneur.replaceChildren(...contenu);
  conteneur.querySelector('.plan')?.scrollTo(scrollLeft, scrollTop);
  if (dataset?.focus) conteneur.querySelector(`[data-case="${dataset.focus}"]`)?.focus({ preventScroll: true });
}

/** Barre les cases qui disparaîtraient avec la taille donnée ; sans taille, enlève ces marques. */
export function marquerPerdues(conteneur, taille) {
  for (const bouton of conteneur.querySelectorAll('.case')) {
    const { colonne, ligne } = lireCle(bouton.dataset.case);
    bouton.classList.toggle('perdue', Boolean(taille) && (colonne > taille.colonnes || ligne > taille.lignes));
  }
}
