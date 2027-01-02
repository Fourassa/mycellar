import { api, URL_PLAN } from './api.js';
import { avisAttente } from './attente-vue.js';
import { modeDeplacement } from './deplacement-vue.js';
import { annoncer, h, lienPdf, occuper } from './dom.js';
import { aujourdhui, lireFormulaire } from './formulaire.js';
import { alerte, marquerPerdues, nomVin, planZone, remplacer } from './plan-zone.js';
import { correspond, pluriel, resume } from './shared/bouteille.js';
import {
  casesALiberer, COLONNES_MAX, decrirePlaces, horsTaille, LIGNES_MAX, nombreARanger, nomCase,
} from './shared/rangement.js';

// La dernière zone utilisée est proposée d'office pour la bouteille suivante.
let derniereZone = null;

/** Ouvre une boîte de dialogue ; elle rend la valeur passée à `fermer`, ou null si on la quitte. */
export function dialoguer(titre, construire) {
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

export const boutonAnnuler = (fermer) => h('button', { type: 'button', onclick: () => fermer() }, 'Annuler');

/** Évite les sorties par erreur, surtout au doigt. Rend true si l'utilisateur confirme. */
function confirmerSortie(b, nombre, lieu) {
  const question = nombre === 1 ? 'Voulez-vous sortir cette bouteille\u00a0?' : `Voulez-vous sortir ces ${nombre} bouteilles\u00a0?`;
  return dialoguer(question, (fermer) => [
    h('p', {}, h('strong', {}, b.domaine), h('br'), [b.cuvee, resume(b)].filter(Boolean).join(', ')),
    lieu && h('p', { className: 'discret' }, lieu),
    h('div', { className: 'actions' },
      h('button', { type: 'button', className: 'principal', onclick: () => fermer(true) }, 'Sortir de la cave'),
      // Le focus sur « Annuler » : une touche Entrée de trop ne sort rien.
      h('button', { type: 'button', autofocus: true, onclick: () => fermer() }, 'Annuler')),
  ].filter(Boolean));
}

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

/** Enregistre une sortie, après confirmation ou choix des cases à libérer. Rend la fiche à jour, ou null si l'utilisateur renonce. */
export async function sortirDeLaCave(b, mouvement) {
  const { nombre } = mouvement;
  const places = await choisirCases(b, nombre);
  if (!places) return null;
  // Le choix des cases se valide déjà par un bouton : pas de seconde question.
  const choisies = casesALiberer(b, nombre).aDemander;
  if (!choisies && nombre <= b.quantite && !await confirmerSortie(b, nombre, decrirePlaces(b))) return null;
  return api.deplacer(b.id, { ...mouvement, type: 'sortie', places });
}

export function resumeRangement(b) {
  if (!b.quantite) return '';
  const reste = nombreARanger(b);
  const places = decrirePlaces(b);
  return places && reste ? `${places} · ${reste} à ranger` : places;
}

/** Zone montrée d'abord depuis une fiche : la dernière utilisée si la bouteille s'y trouve, sinon la sienne. */
function zoneDeDepart(b, zones) {
  const zoneDe = (id) => zones.find((z) => z.id === id);
  const place = b.places.find((p) => p.zone_id === derniereZone) ?? b.places[0];
  return zoneDe(place?.zone_id) ?? zoneDe(derniereZone) ?? zones[0];
}

function choixZone(zones, zone, surChoix) {
  const choix = h('select', { onchange: () => surChoix(zones.find((z) => z.id === Number(choix.value))) },
    zones.map((z) => h('option', { value: String(z.id) }, z.nom)));
  choix.value = String(zone.id);
  return h('label', { className: 'choix-zone' }, 'Zone', choix);
}

function ouvrirFiche(zone, position, bouteille) {
  derniereZone = zone.id;
  annoncer(`Case ${nomCase(position)} : ${nomVin(bouteille)}`);
  location.hash = `#/bouteille/${bouteille.id}`;
}

/** Bouton du haut de la fiche : le plan d'une zone, pour passer à la fiche d'une autre bouteille. */
export function boutonPlan(b, zones, bouteilles) {
  if (!zones.length) return null;
  return h('button', { onclick: () => dialoguer('Ouvrir une autre fiche', (fermer) => {
    const plan = h('div');
    const lien = h('a', { className: 'bouton' }, 'Voir la zone');
    function montrer(zone) {
      lien.href = `#/zone/${zone.id}`;
      plan.replaceChildren(planZone({
        zone, bouteilles, courante: b.id, libelle: 'Ouvrir la fiche',
        surCase: (position, occupant) => {
          if (!occupant) throw new Error(`La case ${nomCase(position)} est libre.`);
          if (occupant.bouteille.id === b.id) fermer();
          else ouvrirFiche(zone, position, occupant.bouteille);
        },
      }));
    }
    const depart = zoneDeDepart(b, zones);
    montrer(depart);
    return [
      h('p', { className: 'discret' }, 'Touchez une bouteille pour ouvrir sa fiche.'),
      zones.length > 1 && choixZone(zones, depart, montrer),
      plan,
      h('div', { className: 'actions' }, lien, h('button', { onclick: () => fermer() }, 'Fermer')),
    ].filter(Boolean);
  }) }, 'Plan de la zone');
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

  let zone = zoneDeDepart(b, zones);
  const etat = h('p', { className: 'ou' });
  const consigne = h('p', { className: 'discret' });
  const plan = h('div');

  async function surCase(position, occupant) {
    if (occupant && occupant.bouteille.id !== b.id) {
      ouvrirFiche(zone, position, occupant.bouteille);
      return;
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
    consigne.textContent += ' Touchez une autre bouteille pour ouvrir sa fiche.';
    remplacer(plan, planZone({
      zone, courante: b.id, libelle: 'Valider la case', surCase,
      bouteilles: bouteilles.map((autre) => (autre.id === b.id ? b : autre)),
    }));
  }
  remplir();
  section.append(titre, etat, consigne, choixZone(zones, zone, (choisie) => { zone = choisie; remplir(); }), plan);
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
    avisAttente(),
    zones.length > 0 && h('div', { className: 'actions' }, lienPdf(URL_PLAN, 'Plan en PDF')),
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
  const reglages = h('section', { className: 'bloc reglages', hidden: true });
  const consultation = h('div', { className: 'bloc' });
  const deplacement = h('div', { className: 'zone-deplacement' });
  const boutonDeplacer = h('button', { onclick: () => deplacer() }, 'Déplacer des bouteilles');
  const lienRemplir = h('a', { className: 'bouton principal', href: `#/zone/${id}/remplir` }, 'Remplir en photos');
  const boutonReglages = h('button', { 'aria-expanded': 'false', onclick: () => montrerReglages(reglages.hidden) }, 'Renommer ou redimensionner');
  let zone;
  let zones;
  let bouteilles;
  // Taille voulue, gardée pendant qu'on déplace les bouteilles qui en empêchent la réduction.
  let brouillon = null;

  function montrerReglages(visible) {
    if (!visible) brouillon = null;
    reglages.hidden = !visible;
    boutonReglages.setAttribute('aria-expanded', String(visible));
    remplirReglages();
  }

  function remplirReglages() {
    marquerPerdues(plan, null);
    if (reglages.hidden) return reglages.replaceChildren();
    const obstacle = h('div', { className: 'avis', role: 'status', hidden: true });
    const formulaire = formulaireZone({
      zone: { ...zone, ...brouillon }, libelle: 'Enregistrer',
      enregistrer: async (donnees) => {
        await api.modifierZone(zone.id, donnees);
        annoncer('Zone enregistrée');
        montrerReglages(false);
        await actualiser();
      },
    });
    function verifier() {
      const donnees = lireFormulaire(formulaire);
      const complete = donnees.colonnes >= 1 && donnees.lignes >= 1;
      const genantes = complete ? bouteilles.flatMap((b) =>
        horsTaille(b.places.filter((p) => p.zone_id === zone.id), donnees).map((place) => ({ place, b }))) : [];
      marquerPerdues(plan, complete ? donnees : null);
      formulaire.querySelector('.principal').disabled = genantes.length > 0;
      obstacle.hidden = !genantes.length;
      obstacle.replaceChildren(
        h('p', {}, `Réduction impossible pour l'instant : ${pluriel(genantes.length, 'bouteille')} à déplacer d'abord.`),
        h('ul', {}, genantes.map(({ place, b }) => h('li', {}, h('strong', {}, nomCase(place)), ` ${nomVin(b)}`))),
        h('div', { className: 'actions' }, h('button', {
          type: 'button',
          onclick: () => {
            brouillon = donnees;
            deplacer(genantes.map(({ place }) => place.id));
          },
        }, 'Déplacer ces bouteilles')));
    }
    formulaire.addEventListener('input', verifier);
    reglages.replaceChildren(
      h('h2', {}, 'Nom et taille de la zone'),
      h('p', { className: 'discret' }, 'Les cases sont ajoutées ou enlevées à droite et en bas. Aucune bouteille rangée ne change de place.'),
      formulaire, obstacle, boutonSuppression(zone));
    verifier();
  }

  function deplacer(choisies = []) {
    consultation.hidden = true;
    deplacement.replaceChildren(...modeDeplacement({
      zones, bouteilles, zone, choisies, taille: brouillon,
      terminer: async () => {
        await actualiser();
        deplacement.replaceChildren();
        consultation.hidden = false;
      },
    }));
    deplacement.scrollIntoView({ block: 'start' });
  }

  async function actualiser() {
    [zones, bouteilles] = await Promise.all([api.zones(), api.lister()]);
    zone = zones.find((z) => z.id === Number(id));
    if (!zone) throw new Error("Cette zone n'existe pas");
    derniereZone = zone.id;
    titre.textContent = zone.nom;
    compte.textContent = occupation(zone);
    boutonDeplacer.disabled = !zone.occupees;
    lienRemplir.hidden = zone.occupees === zone.lignes * zone.colonnes;
    remplacer(plan, planZone({
      zone, bouteilles, libelle: 'Ouvrir la case',
      surCase: async (position, occupant) => {
        const fait = occupant ? await dialogueOccupee(position, occupant) : await dialogueLibre(zone, position, bouteilles);
        if (!fait) return;
        annoncer(fait);
        await actualiser();
      },
    }));
    remplirReglages();
  }

  await actualiser();
  consultation.append(
    h('div', { className: 'actions' }, lienRemplir, boutonDeplacer, boutonReglages),
    reglages,
    h('p', { className: 'discret' }, 'Touchez une case libre pour y ranger une bouteille, ou une case occupée pour voir ce qu’elle contient.'),
    plan);
  return [
    h('p', { className: 'retour' }, h('a', { href: '#/zones' }, 'Toutes les zones')),
    h('div', {}, titre, compte),
    avisAttente(zone.id),
    consultation, deplacement,
  ].filter(Boolean);
}

function dialogueOccupee(position, { bouteille: b, place }) {
  return dialoguer(`Case ${nomCase(position)}`, (fermer) => {
    const erreur = alerte();
    const action = (texte, classe, agir) => {
      const bouton = h('button', { className: classe, onclick: () => occuper(bouton, erreur, async () => {
        const fait = await agir();
        if (fait) fermer(fait);
      }) }, texte);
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
          if (!await confirmerSortie(b, 1, `${place.zone}, case ${nomCase(place)}`)) return null;
          await api.deplacer(b.id, { type: 'sortie', nombre: 1, date: aujourdhui(), places: [place.id] });
          return `1 bouteille de ${b.domaine} sortie`;
        })),
      erreur,
      h('div', { className: 'actions' }, boutonAnnuler(fermer)),
    ];
  });
}

export function dialogueLibre(zone, position, bouteilles) {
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
      }, h('span', { className: `teinte ${b.couleur ?? b.type}` }),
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
