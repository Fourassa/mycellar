import { h, occuper } from './dom.js';
import { COULEURS } from './shared/bouteille.js';
import { aLeChamp, contenanceHabituelle, estSpiritueux, TYPES } from './shared/types.js';
import { centimesEnSaisie, liensRecherche, preparerEstimation } from './shared/prix.js';

export const aujourdhui = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

/**
 * Formulaire de fiche, commun à l'ajout et à la modification.
 * `premiereEntree` ajoute les champs de la première entrée en cave.
 */
export function formulaireFiche({ fiche = {}, aVerifier = [], premiereEntree = false, libelle, enregistrer }) {
  const champ = (nom, titre, attributs = {}, large = false) => {
    const classes = [large && 'large', aVerifier.includes(nom) && 'a-verifier'].filter(Boolean).join(' ');
    return h('label', { className: classes }, h('span', {}, titre),
      h('input', { name: nom, value: fiche[nom] ?? '', autocomplete: 'off', ...attributs }),
      h('small', {}, 'À vérifier'));
  };
  const annee = { type: 'number', inputMode: 'numeric', min: 1800, max: 2200 };
  const couleur = h('select', { name: 'couleur' },
    h('option', { value: '' }, 'Non précisée'),
    COULEURS.map((c) => h('option', { value: c }, c[0].toUpperCase() + c.slice(1))));
  couleur.value = fiche.couleur ?? '';
  const type = h('select', { name: 'type', onchange: () => adapterAuType() },
    Object.entries(TYPES).map(([valeur, { nom }]) => h('option', { value: valeur }, nom)));
  type.value = fiche.type ?? 'vin';

  /** Montre les seuls champs utiles à ce type. Un champ masqué est désactivé, donc ignoré à l'enregistrement. */
  function adapterAuType() {
    for (const element of formulaire.elements) {
      if (!element.name) continue;
      element.disabled = !aLeChamp(type.value, element.name);
      element.closest('label').hidden = element.disabled;
    }
    const { domaine, cuvee, garde_fin, contenance_cl } = formulaire.elements;
    const titrer = (element, titre) => { element.closest('label').firstChild.textContent = titre; };
    const vin = type.value === 'vin';
    titrer(domaine, vin ? 'Domaine ou château' : estSpiritueux({ type: type.value }) ? 'Distillerie ou marque' : 'Producteur ou marque');
    titrer(cuvee, vin ? 'Cuvée' : 'Nom de la bouteille');
    titrer(garde_fin, vin ? "À boire jusqu'en" : 'Année limite');
    garde_fin.placeholder = vin ? 'Estimation' : 'Aucune';
    if (!fiche.contenance_cl && !contenanceSaisie) contenance_cl.value = contenanceHabituelle(type.value);
  }
  let contenanceSaisie = false;

  // Un nouveau prix est daté du jour ; un prix effacé emporte sa source et sa date.
  const suivrePrix = ({ target }) => {
    const { prix_source, prix_date } = formulaire.elements;
    prix_date.value = target.value.trim() ? aujourdhui() : '';
    if (!target.value.trim()) prix_source.value = '';
  };
  const liens = h('p', { className: 'discret large' });
  const majLiens = () => {
    const trouves = liensRecherche(lireFormulaire(formulaire));
    liens.hidden = !trouves.length;
    liens.replaceChildren('Chercher un prix : ', ...trouves.flatMap(({ nom, url }, i) => [
      i ? ' · ' : '', h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, nom)]));
  };

  const erreur = h('p', { className: 'erreur', role: 'alert' });
  const bouton = h('button', { className: 'principal' }, libelle);
  const formulaire = h('form', {
    onsubmit: (evenement) => {
      evenement.preventDefault();
      occuper(bouton, erreur, async () => {
        const { prix, prix_source: source, prix_date: date, ...donnees } = lireFormulaire(formulaire);
        await enregistrer({ ...donnees, ...preparerEstimation({ prix, source, date }) });
      });
    },
  },
  h('div', { className: 'champs' },
    h('label', { className: `large${aVerifier.includes('type') ? ' a-verifier' : ''}` }, 'Type de bouteille', type, h('small', {}, 'À vérifier')),
    champ('domaine', 'Domaine ou château', { required: true, maxLength: 200 }, true),
    champ('cuvee', 'Cuvée', { maxLength: 200 }),
    champ('appellation', 'Appellation', { maxLength: 200 }),
    champ('millesime', 'Millésime', {
      type: 'number', inputMode: 'numeric', min: 1800, max: new Date().getFullYear() + 1, placeholder: 'Aucun',
    }),
    h('label', { className: aVerifier.includes('couleur') ? 'a-verifier' : '' }, 'Couleur', couleur, h('small', {}, 'À vérifier')),
    champ('age', 'Âge (ans)', { type: 'number', inputMode: 'numeric', min: 1, max: 150, placeholder: 'Non précisé' }),
    champ('degre', 'Degré (% vol.)', { type: 'number', inputMode: 'decimal', min: 0, max: 100, step: 'any' }),
    champ('region', 'Région', { maxLength: 200 }),
    champ('pays', 'Pays', { maxLength: 100 }),
    champ('contenance_cl', 'Contenance (cl)', {
      type: 'number', inputMode: 'decimal', min: 1, max: 3000, step: 'any', required: true, oninput: () => { contenanceSaisie = true; },
    }),
    champ('garde_debut', 'À boire à partir de', { ...annee, placeholder: 'Estimation' }),
    champ('garde_fin', "À boire jusqu'en", { ...annee, placeholder: 'Estimation' }),
    champ('emplacement', 'Autre emplacement', { maxLength: 200, placeholder: 'Hors zones de la cave' }),
    premiereEntree && champ('quantite', 'Nombre de bouteilles', {
      type: 'number', inputMode: 'numeric', min: 1, max: 10000, required: true, value: 1,
    }),
    premiereEntree && champ('date', "Date d'entrée", { type: 'date', required: true, value: aujourdhui() }),
    champ('prix', 'Prix par bouteille (€)', {
      inputMode: 'decimal', maxLength: 20, placeholder: '24,90', value: centimesEnSaisie(fiche.prix_centimes), oninput: suivrePrix,
    }),
    champ('prix_source', 'Source du prix', { maxLength: 200, placeholder: "Prix d'achat, iDealwine, caviste" }),
    champ('prix_date', 'Date du prix', { type: 'date', max: aujourdhui() }),
    liens,
    h('label', { className: 'large' }, 'Notes', h('textarea', { name: 'notes', rows: 3, maxLength: 5000, value: fiche.notes ?? '' }))),
  erreur,
  h('div', { className: 'actions' }, bouton));
  formulaire.addEventListener('input', majLiens);
  adapterAuType();
  majLiens();
  return formulaire;
}

/**
 * Retient ce qui est tapé dans le formulaire et y remet d'abord `saisie`, reprise d'un formulaire précédent :
 * une nouvelle lecture ne doit pas effacer une correction faite à la main.
 */
export function garderSaisie(formulaire, saisie = {}) {
  const reprise = { ...saisie };
  const retenue = {};
  formulaire.addEventListener('input', ({ target }) => { if (target.name) retenue[target.name] = target.value; });
  for (const element of formulaire.elements) {
    if (!element.name || !(element.name in reprise)) continue;
    element.value = reprise[element.name];
    element.closest('label').classList.remove('a-verifier');
    for (const evenement of ['input', 'change']) element.dispatchEvent(new Event(evenement, { bubbles: true }));
  }
  return retenue;
}

/** Les champs vides valent null et les nombres sont convertis, comme l'attend l'API. */
export function lireFormulaire(formulaire) {
  const donnees = {};
  for (const element of formulaire.elements) {
    if (!element.name || element.disabled) continue;
    const valeur = element.value.trim();
    donnees[element.name] = valeur === '' ? null : element.type === 'number' ? Number(valeur) : valeur;
  }
  return donnees;
}
