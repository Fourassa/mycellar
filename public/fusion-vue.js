import { api, urlPhoto } from './api.js';
import { annoncer, h, occuper } from './dom.js';
import { alerte, nomVin } from './plan-zone.js';
import { contenance, correspond, decrireAge, decrireDegre, pluriel, resume, trouverIdentique } from './shared/bouteille.js';
import { comparerFiches } from './shared/fusion.js';
import { decrireEstimation } from './shared/prix.js';
import { decrirePlaces, nombreARanger } from './shared/rangement.js';
import { trouverRessemblantes } from './shared/ressemblance.js';
import { estVin, TYPES } from './shared/types.js';

/** Photo, nom et stock : de quoi reconnaître une bouteille sans ouvrir sa fiche. */
function apercu(b) {
  return [
    b.photo ? h('img', { className: 'vignette', src: urlPhoto(b), alt: '', loading: 'lazy' }) : h('span', { className: `teinte ${b.couleur ?? b.type}` }),
    h('span', { className: 'texte' },
      h('strong', {}, b.domaine),
      b.cuvee && h('span', {}, b.cuvee),
      h('span', { className: 'discret' }, [resume(b), b.couleur, contenance(b.contenance_cl)].filter(Boolean).join(', ')),
      h('span', { className: 'discret' }, [`${b.quantite} en cave`, decrirePlaces(b)].filter(Boolean).join(' · '))),
  ];
}

/** Ajoute à une fiche ressemblante ce que la nouvelle lecture est seule à indiquer. */
export async function completerFiche(b, donnees) {
  if (!trouverIdentique([b], donnees)) await api.modifier(b.id, comparerFiches(b, donnees).fiche);
}

/**
 * Avant de créer une fiche, propose celles qui existent déjà. `actions(b)` rend les boutons d'une fiche,
 * chacun sous la forme [texte, action].
 */
export function proposerRegroupement(formulaire, { certain, candidates }, { actions, creer }) {
  const erreur = alerte();
  const bouton = (texte, classe, action) => {
    const b = h('button', { type: 'button', className: classe, onclick: () => occuper(b, erreur, action) }, texte);
    return b;
  };
  const seule = candidates.length === 1;
  const boutons = (b) => actions(b).map(([texte, action], i) => bouton(texte, seule && i === 0 ? 'principal' : '', action));
  const separee = bouton('Créer une fiche séparée', '', creer);
  formulaire.querySelector('.avis')?.remove();
  const aRanger = nombreARanger(candidates[0]);
  const avis = h('div', { className: 'avis' }, certain
    ? [
      h('p', {}, `Cette bouteille a déjà une fiche, avec ${pluriel(candidates[0].quantite, 'bouteille')} en cave${aRanger && candidates[0].places.length ? `, dont ${aRanger} à ranger` : ''}.`),
      h('div', { className: 'actions' }, boutons(candidates[0]), separee)]
    : [
      h('p', {}, `${seule ? 'Une fiche de votre cave ressemble' : 'Des fiches de votre cave ressemblent'} à cette bouteille. Est-ce la même ?`),
      ...candidates.map((b) => h('div', { className: 'candidate' }, h('div', { className: 'rappel' }, apercu(b)), h('div', { className: 'actions' }, boutons(b)))),
      h('p', { className: 'discret' }, 'La fiche choisie garde ses informations. Seules celles qui lui manquent sont ajoutées.'),
      h('div', { className: 'actions' }, separee)],
  erreur);
  // Une correction après coup rend la proposition caduque.
  formulaire.addEventListener('input', () => avis.remove(), { once: true });
  formulaire.append(avis);
  avis.scrollIntoView({ block: 'nearest' });
}

/** Réunit deux fiches de la même bouteille : choix de l'autre fiche, puis des informations à garder. */
export async function vueFusion(id, autreId) {
  const [b, bouteilles] = await Promise.all([api.lire(id), api.lister()]);
  const retour = (adresse, texte) => h('p', { className: 'retour' }, h('a', { href: adresse }, texte));
  if (!autreId) {
    return [retour(`#/bouteille/${b.id}`, 'Retour à la fiche'), h('h1', {}, 'Fusionner deux fiches'), choixFiche(b, bouteilles)];
  }
  const autre = await api.lire(autreId);
  return [retour(`#/bouteille/${b.id}/fusionner`, 'Choisir une autre fiche'), h('h1', {}, 'Fusionner ces deux fiches ?'), confirmation(b, autre)];
}

function choixFiche(b, bouteilles) {
  const ressemblantes = trouverRessemblantes(bouteilles, b);
  const autres = bouteilles.filter((autre) => autre.id !== b.id && !ressemblantes.includes(autre));
  const ligne = (autre) => h('li', {}, h('a', { className: 'bouton', href: `#/bouteille/${b.id}/fusionner/${autre.id}` }, apercu(autre)));
  const liste = h('ul', { className: 'choix-bouteille' });
  const aucune = h('p', { className: 'discret' }, 'Aucune fiche ne correspond.');
  const recherche = h('input', { type: 'search', placeholder: 'Nom, année, zone…', 'aria-label': 'Chercher une fiche', oninput: remplir });
  function remplir() {
    const trouvees = autres.filter((autre) => correspond(autre, recherche.value));
    liste.replaceChildren(...trouvees.map(ligne));
    aucune.hidden = trouvees.length > 0;
  }
  remplir();
  return h('div', { className: 'bloc' },
    h('p', {}, 'Quelle fiche est la même bouteille que ', h('strong', {}, nomVin(b)), ' ?'),
    ressemblantes.length > 0 && [h('h2', {}, 'Fiches ressemblantes'), h('ul', { className: 'choix-bouteille' }, ressemblantes.map(ligne))],
    autres.length > 0 && [ressemblantes.length > 0 && h('h2', {}, 'Autres fiches'), recherche, liste, aucune]);
}

/** Titre et valeur affichée de chaque désaccord, désigné par son premier champ. */
const CHAMPS = {
  type: ['Type', (v) => TYPES[v.type].nom],
  domaine: ['Domaine', (v) => v.domaine],
  cuvee: ['Cuvée', (v) => v.cuvee],
  appellation: ['Appellation', (v) => v.appellation],
  region: ['Région', (v) => v.region],
  pays: ['Pays', (v) => v.pays],
  couleur: ['Couleur', (v) => v.couleur],
  millesime: ['Millésime', (v) => v.millesime],
  age: ['Âge', (v) => decrireAge(v.age)],
  degre: ['Degré', (v) => decrireDegre(v.degre)],
  contenance_cl: ['Contenance', (v) => contenance(v.contenance_cl)],
  garde_debut: ['Années de garde', (v) => [v.garde_debut && `à partir de ${v.garde_debut}`, v.garde_fin && `jusqu'en ${v.garde_fin}`].filter(Boolean).join(' ')],
  prix_centimes: ['Prix estimé', decrireEstimation],
  emplacement: ['Autre emplacement', (v) => v.emplacement],
  notes: ['Notes', (v) => v.notes],
};
const TITRES_SPIRITUEUX = { domaine: 'Marque', cuvee: 'Nom' };

function confirmation(b, autre) {
  const { fiche, choix } = comparerFiches(b, autre);
  const erreur = alerte();
  const option = (nom, valeur, contenu) => h('label', { className: 'option' },
    h('input', { type: 'radio', name: nom, value: valeur, checked: valeur === 'a' }), contenu);
  const question = (titre, nom, a, vb) => h('fieldset', { className: 'desaccord' }, h('legend', {}, titre), option(nom, 'a', a), option(nom, 'b', vb));
  const photo = (source, alt) => h('img', { className: 'photo', src: urlPhoto(source), alt });

  const fusionner = h('button', { className: 'principal' }, 'Fusionner les deux fiches');
  const formulaire = h('form', {
    onsubmit: (evenement) => {
      evenement.preventDefault();
      occuper(fusionner, erreur, async () => {
        const reponses = new FormData(formulaire);
        const resultat = { ...fiche };
        for (const { champs, b: valeurs } of choix) if (reponses.get(champs[0]) === 'b') Object.assign(resultat, valeurs);
        await api.fusionner(b.id, { autre: autre.id, fiche: resultat, photo_autre: reponses.get('photo') === 'b' });
        annoncer('Les deux fiches sont réunies');
        // Le retour du navigateur ne doit pas mener à une fiche qui n'existe plus.
        location.replace(`#/bouteille/${b.id}`);
      });
    },
  },
  b.photo && autre.photo && h('div', { className: 'photos-desaccord' },
    question('Photo à mettre en avant', 'photo', photo(b, 'Photo de la première fiche'), photo(autre, 'Photo de la seconde fiche'))),
  choix.length > 0 && h('p', {}, 'Les deux fiches ne disent pas la même chose. Choisissez ce qui est juste.'),
  choix.map(({ champs, a, b: valeurs }) => {
    const [titre, decrire] = CHAMPS[champs[0]];
    return question((!estVin(b) && TITRES_SPIRITUEUX[champs[0]]) || titre, champs[0], h('span', {}, decrire(a)), h('span', {}, decrire(valeurs)));
  }),
  h('div', { className: 'avis' },
    h('p', {}, `Il restera une seule fiche, avec ${pluriel(b.quantite + autre.quantite, 'bouteille')} en cave. Les cases, les entrées et sorties et toutes les photos des deux fiches y sont gardées.`),
    h('p', {}, 'La séparation ne pourra pas se refaire automatiquement.')),
  erreur,
  h('div', { className: 'actions' }, fusionner, h('a', { className: 'bouton', href: `#/bouteille/${b.id}` }, 'Annuler')));

  return h('div', { className: 'bloc' },
    h('ul', { className: 'inventaire' }, [b, autre].map((f) => h('li', {}, h('a', { href: `#/bouteille/${f.id}` }, apercu(f))))),
    formulaire);
}
