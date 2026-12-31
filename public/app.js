import { api, completerPhotos, fixerCompte, URL_LISTE, URL_PLAN, urlPhoto, urlPhotoGardee } from './api.js';
import { avisAttente } from './attente-vue.js';
import { bandeauVisite, vueBienvenue, vueCompte, vueConnexion, vueInformations } from './compte-vue.js';
import { annoncer, h, lienPdf, occuper } from './dom.js';
import { aujourdhui, formulaireFiche, garderSaisie, lireFormulaire } from './formulaire.js';
import { completerFiche, proposerRegroupement, vueFusion } from './fusion-vue.js';
import { blocGarde, etiquetteGarde } from './garde-vue.js';
import { boutonsPhoto, preparerPhoto } from './photo.js';
import { blocRangement, boutonPlan, resumeRangement, sortirDeLaCave, vueZone, vueZones } from './rangement-vue.js';
import * as attente from './remplissage-file.js';
import { vueRemplir, vueVerifier } from './remplissage-vue.js';
import { contenance, correspond, COULEURS, decrireAge, decrireDegre, manqueSurEtiquette, pluriel, resume } from './shared/bouteille.js';
import { conseiller, STATUTS } from './shared/garde.js';
import { aUnPrix, decrireEstimation, decrireValeur, estAReviser, formaterPrix, valeurCave } from './shared/prix.js';
import { nombreARanger } from './shared/rangement.js';
import { rapprocher, trouverRessemblantes } from './shared/ressemblance.js';
import { estVin, TYPES } from './shared/types.js';

const page = document.getElementById('page');
const entete = document.getElementById('entete');
const visite = document.getElementById('visite');
const filtres = { recherche: '', type: '', couleur: '', stock: 'en-cave', garde: '', zone: '' };
let config;

// Chaque affichage prend un numéro : une réponse lente n'écrase pas la page suivante.
let affichage = 0;

const vues = [
  [/^#\/ajouter$/, vueAjout],
  [/^#\/bouteille\/(\d+)$/, vueFiche],
  [/^#\/bouteille\/(\d+)\/modifier$/, vueModification],
  [/^#\/bouteille\/(\d+)\/fusionner(?:\/(\d+))?$/, vueFusion],
  [/^#\/zones$/, vueZones],
  [/^#\/zone\/(\d+)$/, vueZone],
  [/^#\/zone\/(\d+)\/remplir$/, vueRemplir],
  [/^#\/zone\/(\d+)\/verifier$/, vueVerifier],
  [/^#\/compte$/, vueCompte],
];
/** Les seules pages visibles sans compte. */
const vuesPubliques = [
  [/^#\/connexion(?:\/(\d+))?$/, vueConnexion],
  [/^#\/bienvenue$/, vueBienvenue],
  [/^#\/informations$/, vueInformations],
];

async function afficher() {
  const numero = ++affichage;
  const adresse = location.hash;
  const chercher = (liste) => liste.find(([motif]) => motif.test(adresse));
  const publique = chercher(vuesPubliques);
  const trouvee = publique ?? chercher(vues);
  const [vue, ...parametres] = trouvee ? [trouvee[1], ...trouvee[0].exec(adresse).slice(1)] : [vueCave];
  try {
    if (publique) {
      // Un autre compte peut se connecter ensuite, avec sa propre file de photos.
      config = null;
      fixerCompte(null);
      attente.arreter();
    } else {
      if (!config) {
        fixerCompte(null);
        config = await api.config();
        fixerCompte(config.compte);
      }
      await attente.ouvrir(config);
    }
    const contenu = await vue(...parametres);
    if (numero !== affichage) return;
    entete.hidden = Boolean(publique);
    visite.hidden = !config?.visite;
    visite.replaceChildren(...(config?.visite ? bandeauVisite(config.visite) : []));
    situer(adresse);
    page.replaceChildren(...contenu);
    scrollTo(0, 0);
  } catch (erreur) {
    if (numero !== affichage || erreur.statut === 401) return;
    page.replaceChildren(
      h('p', { className: 'erreur', role: 'alert' }, erreur.message),
      h('div', { className: 'actions' }, h('button', { onclick: afficher }, 'Réessayer'), h('a', { href: '#/' }, 'Retour à la cave')),
    );
  }
}

/** Signale dans le menu la rubrique de la page affichée. */
function situer(adresse) {
  const rubrique = /^#\/zone/.test(adresse) ? '#/zones' : ['#/ajouter', '#/compte'].find((a) => a === adresse) ?? '#/';
  for (const lien of entete.querySelectorAll('a')) {
    if (lien.getAttribute('href') === rubrique) lien.setAttribute('aria-current', 'page');
    else lien.removeAttribute('aria-current');
  }
}

function aller(adresse) {
  if (location.hash === adresse) afficher();
  else location.hash = adresse;
}

async function vueCave() {
  const [bouteilles, zones] = await Promise.all([api.lister(), api.zones()]);
  if (!bouteilles.length) {
    return [avisAttente(), h('div', { className: 'vide' },
      h('h1', {}, 'Votre cave est vide'),
      h('p', { className: 'discret' }, "Photographiez une étiquette pour ajouter votre première bouteille."),
      h('a', { className: 'bouton principal', href: '#/ajouter' }, 'Ajouter une bouteille'))].filter(Boolean);
  }

  // Une zone supprimée entre-temps ne doit pas laisser un filtre invisible.
  if (filtres.zone !== 'a-ranger' && !zones.some((z) => String(z.id) === filtres.zone)) filtres.zone = '';
  if (!zones.length) filtres.zone = '';
  const dansLaZone = (b) => !filtres.zone
    || (filtres.zone === 'a-ranger' ? nombreARanger(b) > 0 : b.places.some((p) => String(p.zone_id) === filtres.zone));

  // Le filtre par type n'apparaît qu'avec une première bouteille autre que du vin.
  const typesPresents = Object.keys(TYPES).filter((type) => bouteilles.some((b) => b.type === type));
  const plusieursTypes = typesPresents.some((type) => type !== 'vin');
  if (!plusieursTypes || !typesPresents.includes(filtres.type)) filtres.type = '';
  if (!plusieursTypes && filtres.garde === 'sans_limite') filtres.garde = '';

  const liste = h('ul', { className: 'inventaire' });
  const total = h('h1');
  const valeur = h('p');
  const aucun = h('p', { className: 'discret' }, 'Aucune bouteille ne correspond à ces critères.');
  const erreur = h('p', { className: 'erreur', role: 'alert' });

  function remplir() {
    // La couleur ne concerne que le vin : masquée, elle ne filtre plus.
    choixCouleur.hidden = Boolean(filtres.type) && filtres.type !== 'vin';
    if (choixCouleur.hidden) choixCouleur.value = filtres.couleur = '';
    const visibles = bouteilles.filter((b) =>
      (filtres.stock === 'toutes' || (filtres.stock === 'en-cave') === b.quantite > 0)
      && (!filtres.type || b.type === filtres.type)
      && (!filtres.couleur || b.couleur === filtres.couleur)
      && (!filtres.garde || (b.quantite > 0 && conseiller(b).statut === filtres.garde))
      && dansLaZone(b)
      && correspond(b, filtres.recherche));
    // Un conseil choisi trie par urgence : ce qui se referme le plus tôt d'abord.
    const fin = (b) => conseiller(b).fenetre?.fin ?? 9999;
    if (filtres.garde) visibles.sort((a, b) => fin(a) - fin(b));
    total.textContent = pluriel(visibles.reduce((somme, b) => somme + b.quantite, 0), 'bouteille');
    valeur.textContent = decrireValeur(valeurCave(visibles), Boolean(filtres.type || filtres.couleur || filtres.garde || filtres.zone || filtres.recherche.trim()));
    valeur.hidden = !valeur.textContent;
    liste.replaceChildren(...visibles.map(ligne));
    liste.hidden = !visibles.length;
    const actifs = [filtres.type, filtres.couleur, filtres.garde, filtres.zone, filtres.stock !== 'en-cave'].filter(Boolean).length;
    boutonFiltres.textContent = actifs ? `Filtres (${actifs})` : 'Filtres';
    aucun.hidden = visibles.length > 0;
  }

  function ligne(b) {
    const sortir = h('button', {
      'aria-label': `Sortir une bouteille de ${b.domaine}`,
      onclick: () => occuper(sortir, erreur, async () => {
        const apres = await sortirDeLaCave(b, { nombre: 1, date: aujourdhui() });
        if (!apres) return;
        Object.assign(b, apres);
        annoncer(`1 bouteille de ${b.domaine} sortie, reste ${b.quantite}`);
        remplir();
      }),
    }, 'Sortir');
    return h('li', { className: b.quantite ? '' : 'epuise' },
      h('a', { href: `#/bouteille/${b.id}` },
        h('span', { className: `teinte ${b.couleur ?? b.type}` }),
        b.photo && h('img', { className: 'vignette', src: urlPhoto(b), alt: '', loading: 'lazy' }),
        h('span', { className: 'texte' },
          h('strong', {}, b.domaine),
          b.cuvee && h('span', {}, b.cuvee),
          h('span', { className: 'discret' }, resume(b)),
          resumeRangement(b) && h('span', { className: 'ou' }, resumeRangement(b)),
          b.emplacement && h('span', { className: 'discret' }, b.emplacement),
          aUnPrix(b) && h('span', { className: 'discret' }, formaterPrix(b.prix_centimes)),
          b.quantite > 0 && etiquetteGarde(b))),
      h('span', { className: 'quantite', title: 'En cave' }, String(b.quantite)),
      b.quantite > 0 && sortir);
  }

  const choix = (nom, titre, options) => {
    const liste = h('select', { 'aria-label': titre, onchange: () => { filtres[nom] = liste.value; remplir(); } },
      options.map(([valeur, texte]) => h('option', { value: valeur }, texte)));
    liste.value = filtres[nom];
    return liste;
  };
  const recherche = h('input', {
    type: 'search', placeholder: 'Nom, année, zone…', 'aria-label': 'Rechercher par nom, appellation, année ou zone', value: filtres.recherche,
    oninput: () => { filtres.recherche = recherche.value; remplir(); },
  });

  const choixCouleur = choix('couleur', 'Couleur', [['', 'Toutes couleurs'], ...COULEURS.map((c) => [c, c[0].toUpperCase() + c.slice(1)])]);

  // Sur téléphone, les filtres sont repliés pour laisser la place aux bouteilles.
  const boutonFiltres = h('button', {
    className: 'replier', 'aria-expanded': 'false',
    onclick: () => boutonFiltres.setAttribute('aria-expanded', String(barre.classList.toggle('ouverts'))),
  });
  const barre = h('div', { className: 'filtres' }, recherche, boutonFiltres,
    plusieursTypes && choix('type', 'Type de bouteille', [['', 'Tous types'], ...typesPresents.map((type) => [type, TYPES[type].tous])]),
    choixCouleur,
    choix('garde', 'Conseil de garde', [['', 'Tous conseils'], ...Object.entries(STATUTS).filter(([statut]) => plusieursTypes || statut !== 'sans_limite')]),
    zones.length > 0 && choix('zone', 'Zone', [['', 'Toutes zones'], ...zones.map((z) => [String(z.id), z.nom]), ['a-ranger', 'À ranger']]),
    choix('stock', 'Stock', [['en-cave', 'En cave'], ['epuisees', 'Épuisées'], ['toutes', 'Toutes']]));

  remplir();
  return [
    avisAttente(),
    h('div', {}, total, valeur),
    h('div', { className: 'actions impressions' },
      lienPdf(URL_LISTE, 'Liste en PDF'), zones.length > 0 && lienPdf(URL_PLAN, 'Plan des zones en PDF')),
    barre,
    erreur, liste, aucun,
  ].filter(Boolean);
}

async function vueAjout() {
  const photos = { devant: null, arriere: null };
  let lecture = 0;
  let saisie = {};
  const apercus = {
    devant: h('img', { className: 'photo', alt: "Photo de l'étiquette", hidden: true }),
    arriere: h('img', { className: 'photo', alt: "Photo de l'étiquette de derrière", hidden: true }),
  };
  const etat = h('p', { role: 'status', className: 'discret' });
  const erreur = h('p', { className: 'erreur', role: 'alert' });
  const zoneFiche = h('div');
  const boutons = boutonsPhoto(surPhoto);
  const ajouterArriere = boutonsPhoto(surArriere, "Ajouter l'étiquette de derrière", '');
  const retirerArriere = h('button', { type: 'button', className: 'lien', onclick: () => changerArriere(null) }, 'Retirer celle de derrière');
  const colonnePhotos = h('div', { className: 'bloc', hidden: true }, apercus.devant, apercus.arriere, ajouterArriere, h('div', {}, retirerArriere));
  const manuel = h('button', { className: 'lien', onclick: () => montrerFiche() }, 'Remplir la fiche à la main');
  const relancer = h('button', { hidden: true, onclick: () => lirePhoto(++lecture, saisie) }, 'Relancer la lecture');

  if (!config.lecture_etiquette) {
    etat.textContent = "La lecture automatique n'est pas configurée sur le serveur. La photo sera gardée et la fiche se remplit à la main.";
  }

  function montrerFiche(fiche, aVerifier, reprise) {
    manuel.hidden = true;
    const formulaire = formulaireFiche({
      fiche, aVerifier, premiereEntree: true, libelle: 'Enregistrer dans la cave', enregistrer,
    });
    saisie = garderSaisie(formulaire, reprise);
    zoneFiche.replaceChildren(formulaire);
  }

  function garderPhoto(face, photo) {
    photos[face] = photo;
    const apercu = apercus[face];
    if (apercu.src) URL.revokeObjectURL(apercu.src);
    if (photo) apercu.src = URL.createObjectURL(photo);
    else apercu.removeAttribute('src');
    apercu.hidden = !photo;
    colonnePhotos.hidden = !photos.devant;
    retirerArriere.hidden = !photos.arriere;
    ajouterArriere.firstChild.firstChild.textContent = photos.arriere ? "Refaire l'étiquette de derrière" : "Ajouter l'étiquette de derrière";
  }

  async function surArriere(fichier) {
    erreur.textContent = '';
    try {
      await changerArriere(await preparerPhoto(fichier));
    } catch (e) {
      erreur.textContent = e.message;
    }
  }

  /** Les deux étiquettes sont relues ensemble, sans perdre ce qui a déjà été tapé. */
  async function changerArriere(photo) {
    garderPhoto('arriere', photo);
    if (config.lecture_etiquette) await lirePhoto(++lecture, saisie);
  }

  async function surPhoto(fichier) {
    const numero = ++lecture;
    erreur.textContent = '';
    relancer.hidden = true;
    etat.textContent = 'Préparation de la photo…';
    try {
      const prete = await preparerPhoto(fichier);
      if (numero !== lecture) return;
      garderPhoto('devant', prete);
      etat.textContent = '';
    } catch (e) {
      if (numero !== lecture) return;
      etat.textContent = '';
      erreur.textContent = e.message;
      return;
    }
    if (config.lecture_etiquette) await lirePhoto(numero);
    else if (!zoneFiche.firstChild) montrerFiche();
  }

  async function lirePhoto(numero, reprise) {
    erreur.textContent = '';
    relancer.hidden = true;
    try {
      etat.textContent = photos.arriere ? 'Lecture des deux étiquettes…' : "Lecture de l'étiquette…";
      const { fiche, a_verifier } = await api.lireEtiquette(photos.devant, photos.arriere);
      if (numero !== lecture) return;
      etat.textContent = a_verifier.length
        ? 'Fiche préremplie. Vérifiez en priorité les champs en jaune.'
        : 'Fiche préremplie. Relisez-la avant de l’enregistrer.';
      const manque = !photos.arriere && manqueSurEtiquette(fiche);
      if (manque) etat.textContent += ` Il manque ${manque} : l'étiquette de derrière peut aider.`;
      montrerFiche(fiche, a_verifier, reprise);
    } catch (e) {
      if (numero !== lecture) return;
      etat.textContent = '';
      erreur.textContent = e.message;
      // Une saisie déjà commencée n'est pas effacée par une lecture ratée.
      if (!zoneFiche.firstChild) montrerFiche();
      relancer.hidden = ![0, 502, 503].includes(e.statut);
    }
  }

  async function enregistrer(donnees) {
    const rapprochement = rapprocher(await api.lister(), donnees);
    if (!rapprochement.candidates.length) return creer(donnees);
    const { quantite: nombre, date } = donnees;
    proposerRegroupement(zoneFiche.querySelector('form'), rapprochement, {
      actions: (b) => [[`Ajouter ${nombre} à cette fiche`, async () => {
        await completerFiche(b, donnees);
        await terminer(await api.deplacer(b.id, { type: 'entree', nombre, date }), 'Stock mis à jour');
      }]],
      creer: () => creer(donnees),
    });
  }

  async function creer(donnees) {
    const creee = await api.creer(donnees);
    await terminer(creee, `${creee.domaine} ajouté à la cave`);
  }

  async function terminer(bouteille, message) {
    // La fiche est déjà enregistrée : un échec de la photo ne doit pas inviter à la recréer.
    let suite = message;
    try {
      await completerPhotos(bouteille, photos);
    } catch {
      suite = `${message}, mais ${photos.arriere ? "les photos n'ont pas toutes" : "la photo n'a pas"} pu être envoyée${photos.arriere ? 's' : ''}`;
    }
    annoncer(suite);
    aller(`#/bouteille/${bouteille.id}`);
  }

  return [
    h('h1', {}, 'Ajouter une bouteille'),
    h('div', { className: 'bloc' }, boutons, etat, erreur, h('div', {}, relancer), h('div', {}, manuel)),
    h('div', { className: 'avec-photo' }, colonnePhotos, zoneFiche),
  ];
}

async function vueFiche(id) {
  const [b, mouvements, zones, bouteilles] = await Promise.all([
    api.lire(id), api.mouvements(id), api.zones(), api.lister()]);
  const erreurPhoto = h('p', { className: 'erreur', role: 'alert' });
  const vin = estVin(b);
  const infos = [
    ['Type', !vin && TYPES[b.type].nom], [vin ? 'Cuvée' : 'Nom', b.cuvee], ['Appellation', b.appellation],
    ['Âge', b.age && decrireAge(b.age)], ['Millésime', b.millesime ?? (vin && 'Non millésimé')], ['Degré', b.degre && decrireDegre(b.degre)],
    ['Couleur', b.couleur], ['Région', b.region], ['Pays', b.pays], ['Contenance', contenance(b.contenance_cl)],
    ['Autre emplacement', b.emplacement],
    ['Prix estimé', aUnPrix(b) ? `${decrireEstimation(b)}${estAReviser(b) ? ' (à revoir, plus de 12 mois)' : ''}` : 'À renseigner'],
    ['Valeur en cave', aUnPrix(b) && b.quantite > 1 && formaterPrix(b.quantite * b.prix_centimes)],
    ['Notes', b.notes],
  ].filter(([, valeur]) => valeur);

  const envoyer = (face) => async (fichier) => {
    erreurPhoto.textContent = '';
    try {
      await api.envoyerPhoto(b.id, await preparerPhoto(fichier), face);
      afficher();
    } catch (erreur) {
      erreurPhoto.textContent = erreur.message;
    }
  };
  const changerPhoto = boutonsPhoto(envoyer('photo'));
  const changerArriere = boutonsPhoto(envoyer('photo_arriere'), "Photographier l'étiquette de derrière", '');
  const suppression = h('button', { className: 'lien danger', onclick: confirmer }, 'Supprimer la fiche');
  function confirmer() {
    const erreur = h('p', { className: 'erreur', role: 'alert' });
    const oui = h('button', {
      className: 'danger',
      onclick: () => occuper(oui, erreur, async () => {
        await api.supprimer(b.id);
        annoncer('Fiche supprimée');
        aller('#/');
      }),
    }, 'Supprimer définitivement');
    const avis = h('div', { className: 'avis' },
      h('p', {}, 'La fiche, sa photo et son historique seront effacés. Pour une bouteille bue, enregistrez plutôt une sortie.'),
      h('div', { className: 'actions' }, oui, h('button', { onclick: () => avis.replaceWith(suppression) }, 'Annuler')),
      erreur);
    suppression.replaceWith(avis);
  }

  return [
    h('div', { className: 'retour' }, h('a', { href: '#/' }, 'Retour à la cave'), boutonPlan(b, zones, bouteilles)),
    h('div', { className: 'titre-fiche' },
      h('span', { className: `teinte ${b.couleur ?? b.type}` }),
      h('div', {}, h('h1', {}, b.domaine), h('p', {}, `${pluriel(b.quantite, 'bouteille')} en cave`))),
    h('div', { className: 'avec-photo' },
      h('div', { className: 'bloc' },
        b.photo && h('img', { className: 'photo', src: urlPhoto(b), alt: `Étiquette de ${b.domaine}` }),
        b.photo_arriere && h('img', { className: 'photo', src: urlPhoto(b, 'photo_arriere'), alt: `Étiquette de derrière de ${b.domaine}` }),
        b.photo ? h('details', {}, h('summary', {}, 'Changer la photo'), changerPhoto) : changerPhoto,
        (b.photo || b.photo_arriere) && h('details', {},
          h('summary', {}, b.photo_arriere ? 'Changer celle de derrière' : "Ajouter l'étiquette de derrière"), changerArriere),
        erreurPhoto,
        b.photos_gardees.length > 0 && h('details', {}, h('summary', {}, `Autres photos (${b.photos_gardees.length})`),
          h('div', { className: 'bloc' }, b.photos_gardees.map((photo) =>
            h('img', { className: 'photo', src: urlPhotoGardee(b, photo), alt: `Autre photo de ${b.domaine}`, loading: 'lazy' }))))),
      h('div', { className: 'bloc' },
        h('dl', {}, infos.flatMap(([nom, valeur]) => [h('dt', {}, nom), h('dd', {}, String(valeur))])),
        h('div', { className: 'actions' }, h('a', { className: 'bouton', href: `#/bouteille/${b.id}/modifier` }, 'Modifier la fiche')))),
    blocRangement(b, zones, bouteilles),
    blocGarde(b),
    h('section', { className: 'bloc' },
      h('h2', {}, 'Entrées et sorties'),
      formulaireMouvement(b),
      h('ul', { className: 'journal' }, mouvements.map((m) => h('li', {},
        h('span', {}, new Date(`${m.date}T12:00`).toLocaleDateString('fr-FR')),
        h('b', {}, `${m.type === 'entree' ? '+' : '−'}${m.nombre}`),
        h('span', {}, m.motif ?? (m.type === 'entree' ? 'Entrée' : 'Sortie')))))),
    bouteilles.length > 1 && blocFusion(b, trouverRessemblantes(bouteilles, b).length),
    suppression,
  ].filter(Boolean);
}

function blocFusion(b, ressemblantes) {
  return h('section', { className: 'bloc' },
    h('h2', {}, 'Fiche en double'),
    h('p', {}, ressemblantes
      ? `${pluriel(ressemblantes, 'fiche')} de votre cave ressemble${ressemblantes > 1 ? 'nt' : ''} à celle-ci.`
      : 'La même bouteille a une autre fiche ? Réunissez-les.'),
    h('div', { className: 'actions' }, h('a', { className: 'bouton', href: `#/bouteille/${b.id}/fusionner` }, 'Fusionner avec une autre fiche')));
}

function formulaireMouvement(b) {
  const erreur = h('p', { className: 'erreur large', role: 'alert' });
  const envoyer = (type) => (evenement) => {
    evenement.preventDefault();
    if (!formulaire.reportValidity()) return;
    occuper(evenement.currentTarget, erreur, async () => {
      const mouvement = lireFormulaire(formulaire);
      const apres = type === 'sortie' ? await sortirDeLaCave(b, mouvement) : await api.deplacer(b.id, { type, ...mouvement });
      if (!apres) return;
      annoncer(type === 'entree' ? 'Entrée enregistrée' : 'Sortie enregistrée');
      await afficher();
    });
  };
  const formulaire = h('form', { className: 'mouvement', onsubmit: (e) => e.preventDefault() },
    h('label', {}, 'Nombre', h('input', { type: 'number', name: 'nombre', min: 1, max: 10000, value: 1, required: true, inputMode: 'numeric' })),
    h('label', {}, 'Date', h('input', { type: 'date', name: 'date', value: aujourdhui(), required: true })),
    h('label', { className: 'large' }, 'Motif (facultatif)', h('input', { name: 'motif', maxLength: 200, placeholder: 'Bue, offerte, achat au domaine' })),
    erreur,
    h('div', { className: 'actions large' },
      h('button', { type: 'button', className: 'principal', disabled: b.quantite === 0, onclick: envoyer('sortie') }, 'Sortir de la cave'),
      h('button', { type: 'button', onclick: envoyer('entree') }, 'Entrer en cave')));
  return formulaire;
}

async function vueModification(id) {
  const fiche = await api.lire(id);
  return [
    h('p', { className: 'retour' }, h('a', { href: `#/bouteille/${id}` }, 'Annuler')),
    h('h1', {}, 'Modifier la fiche'),
    formulaireFiche({
      fiche,
      libelle: 'Enregistrer',
      enregistrer: async (donnees) => {
        await api.modifier(id, donnees);
        annoncer('Fiche enregistrée');
        aller(`#/bouteille/${id}`);
      },
    }),
  ];
}

addEventListener('hashchange', afficher);
// La page suivante, ou « Réessayer », repart du compte réellement ouvert.
addEventListener('compte-change', () => { config = null; });
addEventListener('session-expiree', () => location.replace('#/connexion'));
afficher();
