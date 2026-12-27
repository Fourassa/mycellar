import { api } from './api.js';
import { annoncer, h, occuper } from './dom.js';
import { aujourdhui, lireFormulaire } from './formulaire.js';
import { correspond, pluriel, resume } from './shared/bouteille.js';
import {
  casesALiberer, COLONNES_MAX, decrirePlaces, lettreColonne, LIGNES_MAX, lireCase, nombreARanger, nomCase,
} from './shared/rangement.js';

// La dernière zone utilisée est proposée d'office pour la bouteille suivante.
let derniereZone = null;

const alerte = () => h('p', { className: 'erreur', role: 'alert' });
const nomVin = (b) => [b.domaine, b.cuvee, b.millesime].filter(Boolean).join(' ');
const cle = ({ colonne, ligne }) => `${colonne}-${ligne}`;

/**
 * Plan d'une zone : une grille de cases cliquables et la saisie de la colonne et de la ligne.
 * `surCase({ colonne, ligne }, occupant)` reçoit la case choisie, quel que soit le moyen.
 */
function planZone({ zone, bouteilles, courante = null, libelle, surCase }) {
  const occupants = new Map();
  for (const bouteille of bouteilles) {
    for (const place of bouteille.places) if (place.zone_id === zone.id) occupants.set(cle(place), { bouteille, place });
  }
  const numeros = (n) => Array.from({ length: n }, (_, i) => i + 1);

  function dessinerCase(position) {
    const occupant = occupants.get(cle(position));
    const b = occupant?.bouteille;
    const texte = `${nomCase(position)}, ${b ? nomVin(b) : 'libre'}`;
    return h('td', {}, h('button', {
      type: 'button',
      className: `case${b && b.id === courante ? ' courante' : ''}`,
      title: texte, 'aria-label': texte, 'data-case': cle(position),
      onclick: ({ currentTarget }) => {
        // Désactivé pendant l'action, le bouton perd le focus : remplacer() le rend à la même case.
        currentTarget.closest('.plan').dataset.focus = cle(position);
        occuper(currentTarget, erreur, () => surCase(position, occupant));
      },
    }, b && h('span', { className: `bouchon ${b.couleur ?? ''}` }, b.millesime ? String(b.millesime) : '')));
  }

  const erreur = alerte();
  const colonne = h('input', { name: 'colonne', maxLength: 1, required: true, autocomplete: 'off', autocapitalize: 'characters', placeholder: 'B' });
  const ligne = h('input', { name: 'ligne', type: 'number', inputMode: 'numeric', min: 1, max: zone.lignes, required: true, placeholder: '3' });
  const bouton = h('button', {}, libelle);
  return h('div', { className: 'bloc' },
    h('div', { className: 'plan', tabIndex: -1 },
      h('table', {},
        h('caption', {}, `Plan de ${zone.nom}`),
        h('thead', {}, h('tr', {}, h('td'), numeros(zone.colonnes).map((c) => h('th', { scope: 'col' }, lettreColonne(c))))),
        h('tbody', {}, numeros(zone.lignes).map((l) => h('tr', {},
          h('th', { scope: 'row' }, String(l)),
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
function remplacer(conteneur, ...contenu) {
  const { scrollLeft = 0, scrollTop = 0, dataset } = conteneur.querySelector('.plan') ?? {};
  conteneur.replaceChildren(...contenu);
  conteneur.querySelector('.plan')?.scrollTo(scrollLeft, scrollTop);
  if (dataset?.focus) conteneur.querySelector(`[data-case="${dataset.focus}"]`)?.focus({ preventScroll: true });
}

/** Ouvre une boîte de dialogue ; elle rend la valeur passée à `fermer`, ou null si on la quitte. */
function dialoguer(titre, construire) {
  return new Promise((resoudre) => {
    let resultat = null;
    const boite = h('dialog', { 'aria-label': titre, onclose: () => { boite.remove(); resoudre(resultat); } });
    const fermer = (valeur = null) => { resultat = valeur; boite.close(); };
    // Un lien suivi depuis la boîte change de page : elle ne doit pas rester ouverte par-dessus.
    addEventListener('hashchange', () => boite.close(), { once: true });
    boite.append(h('h2', {}, titre), ...construire(fermer));
    document.body.append(boite);
    boite.showModal();
  });
}

const boutonAnnuler = (fermer) => h('button', { type: 'button', onclick: () => fermer() }, 'Annuler');

/** Demande les cases à libérer si nécessaire. Rend leurs identifiants, ou null si l'utilisateur renonce. */
function choisirCases(b, nombre) {
  const { min, max, aDemander } = casesALiberer(b, nombre);
  if (!aDemander) return [];
  const seule = nombre === 1;
  const option = (valeur, texte) => h('label', { className: 'option' },
    h('input', { type: seule ? 'radio' : 'checkbox', name: 'place', value: valeur }), h('span', {}, texte));
  const erreur = alerte();
  const consigne = min === max ? `Cochez ${pluriel(min, 'case')}.`
    : `Cochez ${min ? `de ${min} à ${max}` : `jusqu'à ${max}`} cases. Les autres bouteilles seront prises parmi les non rangées.`;
  return dialoguer(seule ? 'Quelle bouteille sortez-vous ?' : 'Quelles bouteilles sortez-vous ?', (fermer) => [
    h('p', { className: 'discret' }, nomVin(b)),
    !seule && h('p', {}, consigne),
    h('form', {
      onsubmit: (evenement) => {
        evenement.preventDefault();
        const choix = [...evenement.currentTarget.querySelectorAll('input:checked')].map((i) => i.value);
        if (seule && !choix.length) erreur.textContent = 'Choisissez une bouteille.';
        else if (choix.length < min || choix.length > max) erreur.textContent = consigne;
        else fermer(choix.filter(Boolean).map(Number));
      },
    },
    h('div', { className: 'options' },
      b.places.map((p) => option(String(p.id), `${p.zone}, case ${nomCase(p)}`)),
      seule && min === 0 && option('', 'Une bouteille non rangée')),
    erreur,
    h('div', { className: 'actions' }, h('button', { className: 'principal' }, 'Sortir de la cave'), boutonAnnuler(fermer))),
  ].filter(Boolean));
}

/** Enregistre une sortie en libérant les bonnes cases. Rend la fiche à jour, ou null si l'utilisateur renonce. */
export async function sortirDeLaCave(b, mouvement) {
  const places = await choisirCases(b, mouvement.nombre);
  return places && api.deplacer(b.id, { ...mouvement, type: 'sortie', places });
}

export function resumeRangement(b) {
  if (!b.quantite) return '';
  const reste = nombreARanger(b);
  const places = decrirePlaces(b);
  return places && reste ? `${places} · ${reste} à ranger` : places;
}

/** Section de la fiche : où sont les bouteilles, et le plan pour les ranger. */
export function blocRangement(b, zones, bouteilles) {
  if (!b.quantite) return null;
  const section = h('section', { className: 'bloc' });
  const titre = h('h2', {}, 'Rangement');
  if (!zones.length) {
    section.append(titre, h('p', {}, 'Créez une zone pour ranger ces bouteilles par ligne et colonne.'),
      h('div', { className: 'actions' }, h('a', { className: 'bouton', href: '#/zones' }, 'Créer une zone')));
    return section;
  }

  const zoneDe = (id) => zones.find((z) => z.id === id);
  let zone = zoneDe(b.places[0]?.zone_id) ?? zoneDe(derniereZone) ?? zones[0];
  const choix = h('select', { onchange: () => { zone = zoneDe(Number(choix.value)); remplir(); } },
    zones.map((z) => h('option', { value: String(z.id) }, z.nom)));
  choix.value = String(zone.id);
  const etat = h('p', { className: 'ou' });
  const consigne = h('p', { className: 'discret' });
  const plan = h('div');

  async function surCase(position, occupant) {
    if (occupant && occupant.bouteille.id !== b.id) {
      throw new Error(`La case ${nomCase(position)} est occupée par ${nomVin(occupant.bouteille)}.`);
    }
    if (!occupant && !nombreARanger(b)) {
      throw new Error("Toutes ces bouteilles sont rangées. Pour en déplacer une, touchez d'abord sa case actuelle.");
    }
    const { places } = occupant
      ? await api.retirerDeLaCase(b.id, occupant.place.id)
      : await api.ranger(b.id, { zone_id: zone.id, ...position });
    b.places = places;
    derniereZone = zone.id;
    annoncer(occupant ? `Case ${nomCase(position)} libérée` : `Bouteille rangée en ${nomCase(position)}, ${zone.nom}`);
    remplir();
  }

  function remplir() {
    const reste = nombreARanger(b);
    etat.textContent = decrirePlaces(b) || 'Aucune bouteille rangée pour le moment.';
    consigne.textContent = reste
      ? `${pluriel(reste, 'bouteille')} à ranger : touchez une case libre, ou saisissez sa colonne et sa ligne.`
      : 'Tout est rangé. Pour déplacer une bouteille, touchez sa case, puis la nouvelle.';
    remplacer(plan, planZone({
      zone, courante: b.id, libelle: 'Valider la case', surCase,
      bouteilles: bouteilles.map((autre) => (autre.id === b.id ? b : autre)),
    }));
  }
  remplir();
  section.append(titre, etat, consigne, h('label', { className: 'choix-zone' }, 'Zone', choix), plan);
  return section;
}

function formulaireZone({ zone = {}, libelle, enregistrer }) {
  const erreur = alerte();
  const bouton = h('button', { className: 'principal' }, libelle);
  const nombre = (name, titre, max, value) => h('label', {}, titre,
    h('input', { name, type: 'number', inputMode: 'numeric', min: 1, max, required: true, value: zone[name] ?? value }));
  return h('form', {
    onsubmit: (evenement) => {
      evenement.preventDefault();
      const formulaire = evenement.currentTarget;
      occuper(bouton, erreur, () => enregistrer(lireFormulaire(formulaire)));
    },
  },
  h('div', { className: 'champs' },
    h('label', { className: 'large' }, 'Nom de la zone',
      h('input', { name: 'nom', required: true, maxLength: 60, autocomplete: 'off', placeholder: 'Cave du fond, armoire à vin', value: zone.nom ?? '' })),
    nombre('colonnes', `Colonnes (lettres, ${COLONNES_MAX} max.)`, COLONNES_MAX, 6),
    nombre('lignes', `Lignes (nombres, ${LIGNES_MAX} max.)`, LIGNES_MAX, 5)),
  erreur,
  h('div', { className: 'actions' }, bouton));
}

const occupation = (z) => `${pluriel(z.occupees, 'bouteille')} sur ${pluriel(z.lignes * z.colonnes, 'case')}`;

export async function vueZones() {
  const [zones, bouteilles] = await Promise.all([api.zones(), api.lister()]);
  const reste = bouteilles.reduce((somme, b) => somme + nombreARanger(b), 0);
  return [
    h('h1', {}, 'Zones de la cave'),
    zones.length > 0 && h('ul', { className: 'inventaire' }, zones.map((z) => h('li', {},
      h('a', { href: `#/zone/${z.id}` }, h('span', { className: 'texte' },
        h('strong', {}, z.nom), h('span', { className: 'discret' }, occupation(z))))))),
    zones.length > 0 && reste > 0 && h('p', {}, `${pluriel(reste, 'bouteille')} à ranger. Ouvrez une zone et touchez une case libre.`),
    h('section', { className: 'bloc' },
      h('h2', {}, zones.length ? 'Ajouter une zone' : 'Créer votre première zone'),
      !zones.length && h('p', { className: 'discret' }, 'Une zone est un casier, une étagère ou une pièce, avec une bouteille par case.'),
      formulaireZone({
        libelle: 'Créer la zone',
        enregistrer: async (donnees) => {
          const zone = await api.creerZone(donnees);
          annoncer(`Zone « ${zone.nom} » créée`);
          location.hash = `#/zone/${zone.id}`;
        },
      })),
  ].filter(Boolean);
}

export async function vueZone(id) {
  const titre = h('h1');
  const compte = h('p');
  const plan = h('div');
  const reglages = h('div', { className: 'bloc' });

  async function actualiser() {
    const [zones, bouteilles] = await Promise.all([api.zones(), api.lister()]);
    const zone = zones.find((z) => z.id === Number(id));
    if (!zone) throw new Error("Cette zone n'existe pas");
    derniereZone = zone.id;
    titre.textContent = zone.nom;
    compte.textContent = occupation(zone);
    remplacer(plan, planZone({
      zone, bouteilles, libelle: 'Ouvrir la case',
      surCase: async (position, occupant) => {
        const fait = occupant ? await dialogueOccupee(position, occupant) : await dialogueLibre(zone, position, bouteilles);
        if (!fait) return;
        annoncer(fait);
        await actualiser();
      },
    }));
    reglages.replaceChildren(
      formulaireZone({
        zone, libelle: 'Enregistrer',
        enregistrer: async (donnees) => {
          await api.modifierZone(zone.id, donnees);
          annoncer('Zone enregistrée');
          await actualiser();
        },
      }),
      boutonSuppression(zone));
  }

  await actualiser();
  return [
    h('p', {}, h('a', { href: '#/zones' }, 'Toutes les zones')),
    h('div', {}, titre, compte),
    h('p', { className: 'discret' }, 'Touchez une case libre pour y ranger une bouteille, ou une case occupée pour voir ce qu’elle contient.'),
    plan,
    h('details', {}, h('summary', {}, 'Modifier ou supprimer la zone'), reglages),
  ];
}

function dialogueOccupee(position, { bouteille: b, place }) {
  return dialoguer(`Case ${nomCase(position)}`, (fermer) => {
    const erreur = alerte();
    const action = (texte, classe, agir) => {
      const bouton = h('button', { className: classe, onclick: () => occuper(bouton, erreur, async () => fermer(await agir())) }, texte);
      return bouton;
    };
    return [
      h('p', {}, h('strong', {}, b.domaine), h('br'), [b.cuvee, resume(b)].filter(Boolean).join(', ')),
      h('div', { className: 'actions' },
        h('a', { className: 'bouton', href: `#/bouteille/${b.id}` }, 'Voir la fiche'),
        action('Retirer de la case', '', async () => {
          await api.retirerDeLaCase(b.id, place.id);
          return `Case ${nomCase(position)} libérée, la bouteille reste en cave`;
        }),
        action('Sortir de la cave', 'principal', async () => {
          await api.deplacer(b.id, { type: 'sortie', nombre: 1, date: aujourdhui(), places: [place.id] });
          return `1 bouteille de ${b.domaine} sortie`;
        })),
      erreur,
      h('div', { className: 'actions' }, boutonAnnuler(fermer)),
    ];
  });
}

function dialogueLibre(zone, position, bouteilles) {
  const aRanger = bouteilles.filter((b) => nombreARanger(b) > 0);
  return dialoguer(`Ranger en ${nomCase(position)}`, (fermer) => {
    if (!aRanger.length) {
      return [h('p', {}, 'Toutes vos bouteilles sont déjà rangées.'), h('div', { className: 'actions' }, boutonAnnuler(fermer))];
    }
    const erreur = alerte();
    const liste = h('ul', { className: 'choix-bouteille' });
    const ligne = (b) => {
      const bouton = h('button', {
        onclick: () => occuper(bouton, erreur, async () => {
          await api.ranger(b.id, { zone_id: zone.id, ...position });
          fermer(`${b.domaine} rangé en ${nomCase(position)}`);
        }),
      }, h('span', { className: `teinte ${b.couleur ?? ''}` }),
      h('span', { className: 'texte' }, h('strong', {}, b.domaine),
        h('span', { className: 'discret' }, [b.cuvee, resume(b), `${nombreARanger(b)} à ranger`].filter(Boolean).join(', '))));
      return h('li', {}, bouton);
    };
    const recherche = h('input', { type: 'search', placeholder: 'Domaine, appellation, année', 'aria-label': 'Rechercher une bouteille à ranger', oninput: remplir });
    function remplir() {
      const trouvees = aRanger.filter((b) => correspond(b, recherche.value));
      liste.replaceChildren(...(trouvees.length ? trouvees.map(ligne) : [h('li', { className: 'discret' }, 'Aucune bouteille à ranger ne correspond.')]));
    }
    remplir();
    return [recherche, erreur, liste, h('div', { className: 'actions' }, boutonAnnuler(fermer))];
  });
}

function boutonSuppression(zone) {
  const demande = h('button', { className: 'lien danger', onclick: () => demande.replaceWith(avis) }, 'Supprimer la zone');
  const erreur = alerte();
  const oui = h('button', {
    className: 'danger',
    onclick: () => occuper(oui, erreur, async () => {
      await api.supprimerZone(zone.id);
      annoncer('Zone supprimée');
      location.hash = '#/zones';
    }),
  }, 'Supprimer définitivement');
  const avis = h('div', { className: 'avis' },
    h('p', {}, zone.occupees
      ? `La zone et le rangement de ${pluriel(zone.occupees, 'bouteille')} seront effacés. Les bouteilles restent en cave, à ranger ailleurs.`
      : 'La zone sera effacée. Elle ne contient aucune bouteille.'),
    h('div', { className: 'actions' }, oui, h('button', { onclick: () => avis.replaceWith(demande) }, 'Annuler')),
    erreur);
  return h('div', {}, demande);
}
