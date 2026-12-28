import { api, completerPhotos } from './api.js';
import { nombreBouteilles } from './attente-vue.js';
import { cameraPossible, creerCamera } from './camera.js';
import { annoncer, h, occuper } from './dom.js';
import { aujourdhui, formulaireFiche, garderSaisie } from './formulaire.js';
import { boutonFichier, preparerPhoto } from './photo.js';
import { alerte, nomVin, planZone, remplacer } from './plan-zone.js';
import { boutonAnnuler, dialogueLibre, dialoguer } from './rangement-vue.js';
import * as attente from './remplissage-file.js';
import { contenance, decrireAge, decrireDegre, manqueSurEtiquette, pluriel, trouverIdentique } from './shared/bouteille.js';
import { cle, nomCase, nombreARanger } from './shared/rangement.js';
import { prochaineCase, repartirEntrees, SENS } from './shared/remplissage.js';
import { estVin, TYPES } from './shared/types.js';

const nomsCases = (cases) => cases.map(nomCase).join(', ');

/** Suit la file tant que la page est affichée. `fermer` est appelé quand on la quitte. */
function suivre(surChangement, fermer = () => {}) {
  attente.suivi.addEventListener('change', surChangement);
  addEventListener('hashchange', () => {
    attente.suivi.removeEventListener('change', surChangement);
    fermer();
  }, { once: true });
}

function decrireLecture(groupes) {
  const restantes = groupes.filter((g) => g.etat === 'a_lire').length;
  const echecs = groupes.filter((g) => g.etat === 'echec').length;
  return [
    restantes && `${pluriel(restantes, 'étiquette')} à lire`,
    echecs && `${pluriel(echecs, 'étiquette')} non reconnue${echecs > 1 ? 's' : ''}`,
  ].filter(Boolean).join(', ');
}

/** Dit pourquoi la lecture attend, avec de quoi la relancer. */
function avisPause(groupes) {
  const pause = groupes.some((g) => g.etat === 'a_lire') && attente.raisonPause();
  if (!pause) return [];
  return [h('div', { className: 'avis' },
    h('p', {}, pause.message),
    h('p', {}, `Vos photos sont gardées sur cet appareil.${pause.automatique ? ' La lecture reprendra toute seule.' : ''}`),
    h('div', { className: 'actions' }, h('button', { type: 'button', onclick: attente.reprendre }, 'Relancer la lecture')))];
}

/** Le site demande une case après l'autre ; on photographie, on répète la bouteille ou on passe. */
export async function vueRemplir(id) {
  const [zones, liste] = await Promise.all([api.zones(), api.lister()]);
  const zone = zones.find((z) => z.id === Number(id));
  if (!zone) throw new Error("Cette zone n'existe pas");
  let bouteilles = liste;
  const parcours = attente.lireParcours(zone.id);
  let courante = null;
  let occupe = false;

  const demande = h('p', { className: 'case-demandee', role: 'status' });
  const reste = h('p', { className: 'discret' });
  const erreur = alerte();
  const rappel = h('div', { className: 'rappel' });
  const etat = h('div', { className: 'bloc' });
  const plan = h('div');
  const camera = cameraPossible() ? creerCamera() : null;

  const bouton = (texte, classe, action) => h('button', { type: 'button', className: classe, onclick: () => agir(action) }, texte);
  const declencheur = bouton('Photographier', 'principal', () => noter(camera.prendre()));
  const surFichier = (fichier) => agir(() => noter(preparerPhoto(fichier)));
  const parTelephone = boutonFichier('Photographier', 'principal', surFichier, { capture: 'environment' });
  const cadre = h('div', { className: 'camera', hidden: true }, camera?.video);
  const boutonMeme = bouton('', '', () => repeter());
  const arriereDirect = bouton('', '', () => noterArriere(camera.prendre()));
  // Créé une seule fois : l'appareil photo du téléphone peut être ouvert pendant que la page se met à jour.
  const arriereTelephone = boutonFichier("Ajouter l'étiquette de derrière", '',
    (fichier) => agir(() => noterArriere(preparerPhoto(fichier))), { capture: 'environment' });
  const derniere = h('div', { className: 'bloc', hidden: true }, rappel, h('div', { className: 'actions' }, arriereTelephone));
  const boutonPasser = bouton('Passer', '', () => {
    parcours.passees.push(cle(courante));
    avancer();
  });
  const boutonFiche = bouton('Déjà dans ma cave', '', async () => {
    const fait = await dialogueLibre(zone, courante, bouteilles);
    if (!fait) return;
    annoncer(fait);
    bouteilles = await api.lister();
    avancer();
  });
  const autres = h('details', {}, h('summary', {}, 'Autre appareil photo ou image'),
    h('div', { className: 'actions' },
      boutonFichier('Appareil photo du téléphone', '', surFichier, { capture: 'environment' }),
      boutonFichier('Choisir une image', '', surFichier)));
  const commandes = h('div', { className: 'bloc' }, cadre,
    h('div', { className: 'commandes' }, declencheur, parTelephone, boutonPasser, boutonMeme, arriereDirect, boutonFiche, camera?.lampe),
    autres);
  const fin = h('div', { className: 'bloc', hidden: true });
  const sens = h('select', { onchange: () => { parcours.sens = sens.value; courante = null; avancer(); } },
    Object.entries(SENS).map(([valeur, texte]) => h('option', { value: valeur }, texte)));
  sens.value = parcours.sens;

  /** Un second appui pendant l'enregistrement ne doit pas remplir la case suivante. */
  async function agir(action) {
    if (occupe) return;
    occupe = true;
    erreur.textContent = '';
    try {
      await action();
    } catch (e) {
      erreur.textContent = e.message;
      erreur.scrollIntoView({ block: 'nearest' });
    } finally {
      occupe = false;
    }
  }

  const photographiees = () => attente.enAttente(zone.id);
  const prises = () => new Set([
    ...bouteilles.flatMap((b) => b.places).filter((p) => p.zone_id === zone.id).map(cle),
    ...photographiees().flatMap((g) => g.cases).map(cle),
  ]);
  const libre = (position) => position.colonne <= zone.colonnes && position.ligne <= zone.lignes && !prises().has(cle(position));

  /** Dernière photo encore en attente, avec sa case : c'est elle qu'on répète ou qu'on annule. */
  function dernierePrise() {
    while (parcours.historique.length) {
      const position = parcours.historique.at(-1);
      const groupe = attente.aLaCase(zone.id, position);
      if (groupe) return { position, groupe };
      parcours.historique.pop();
    }
    return null;
  }

  async function noter(prise) {
    // Retenue tout de suite : un appui sur le plan pendant la prise ne change pas la case de cette photo.
    const position = courante;
    await attente.ajouter(zone, position, await prise);
    parcours.historique.push(position);
    avancer();
  }

  /** Complète la dernière bouteille photographiée, sans changer de case. */
  async function noterArriere(prise) {
    const derniereBouteille = dernierePrise();
    if (!derniereBouteille) return;
    const { groupe, position } = derniereBouteille;
    await attente.changerArriere(groupe, await prise);
    annoncer(`Étiquette de derrière gardée pour ${nomCase(position)}`);
  }

  async function repeter() {
    const prise = dernierePrise();
    if (!prise) return;
    await attente.ajouterCase(prise.groupe, courante);
    parcours.historique.push(courante);
    avancer();
  }

  async function reprendreCase(position) {
    const groupe = attente.aLaCase(zone.id, position);
    if (groupe) await attente.retirerCase(groupe, position);
    allerA(position);
  }

  function avancer() {
    allerA(prochaineCase(zone, parcours.sens, new Set([...prises(), ...parcours.passees]), courante));
  }

  function allerA(position) {
    courante = position;
    parcours.courante = position;
    if (position) parcours.passees = parcours.passees.filter((c) => c !== cle(position));
    attente.garderParcours(zone.id, parcours);
    remplir();
  }

  async function surCase(position, occupant) {
    const nom = nomCase(position);
    if (occupant) throw new Error(`La case ${nom} est occupée par ${nomVin(occupant.bouteille)}.`);
    if (attente.aLaCase(zone.id, position)) {
      const refaire = await dialoguer(`Case ${nom}`, (fermer) => [
        h('p', {}, 'Cette case a déjà sa photo. La retirer pour recommencer ?'),
        h('div', { className: 'actions' },
          h('button', { className: 'principal', onclick: () => fermer(true) }, `Reprendre ${nom}`), boutonAnnuler(fermer)),
      ]);
      if (refaire) await reprendreCase(position);
      return;
    }
    allerA(position);
    scrollTo({ top: 0 });
  }

  function remplirPlan() {
    const marques = new Map(parcours.passees.map((c) => [c, { classe: 'passee', texte: 'case passée' }]));
    for (const g of photographiees()) {
      for (const c of g.cases) marques.set(cle(c), { classe: 'photographiee', texte: 'photographiée, à vérifier' });
    }
    if (courante) marques.set(cle(courante), { classe: 'courante', texte: 'case demandée' });
    remplacer(plan, planZone({ zone, bouteilles, marques, libelle: 'Aller à cette case', surCase }));
    // La case demandée reste visible dans le plan, sans faire défiler la page.
    const grille = plan.querySelector('.plan');
    const bouton = courante && grille.querySelector(`[data-case="${cle(courante)}"]`)?.parentElement;
    if (!bouton) return;
    if (bouton.offsetLeft < grille.scrollLeft + 40 || bouton.offsetLeft + 60 > grille.scrollLeft + grille.clientWidth) grille.scrollLeft = bouton.offsetLeft - 60;
    if (bouton.offsetTop < grille.scrollTop + 40 || bouton.offsetTop + 60 > grille.scrollTop + grille.clientHeight) grille.scrollTop = bouton.offsetTop - 60;
  }

  let vignette = null;
  function remplirDerniere() {
    const prise = dernierePrise();
    derniere.hidden = !prise;
    boutonMeme.hidden = !prise;
    const direct = !cadre.hidden && Boolean(courante);
    arriereDirect.hidden = !direct || !prise || Boolean(prise.groupe.bouteille);
    arriereTelephone.hidden = direct || !prise || Boolean(prise.groupe.bouteille);
    if (!prise) return;
    const { groupe, position } = prise;
    arriereDirect.textContent = `${groupe.arriere ? 'Refaire celle de derrière' : 'Étiquette de derrière'} (${nomCase(position)})`;
    arriereTelephone.firstChild.textContent = groupe.arriere ? "Refaire l'étiquette de derrière" : "Ajouter l'étiquette de derrière";
    boutonMeme.textContent = `Même bouteille qu'en ${nomCase(position)}`;
    if (vignette?.groupe !== groupe.id) {
      const image = h('img', { className: 'vignette', alt: '', onload: () => URL.revokeObjectURL(image.src) });
      vignette = { groupe: groupe.id, image };
      attente.photoDe(groupe).then((photo) => { image.src = URL.createObjectURL(photo); }, () => {});
    }
    rappel.replaceChildren(vignette.image,
      h('span', {}, `${nomsCases(groupe.cases)} : ${groupe.fiche.domaine ? nomVin(groupe.fiche) : groupe.arriere ? 'devant et derrière enregistrés' : 'photo enregistrée'}`),
      bouton(`Annuler ${nomCase(position)}`, '', async () => {
        await reprendreCase(position);
        annoncer(`Photo retirée, case ${nomCase(position)} à refaire`);
      }));
  }

  function remplirEtat() {
    const groupes = photographiees();
    const nombre = nombreBouteilles(groupes);
    etat.replaceChildren(...avisPause(groupes), ...(nombre ? [
      h('div', { className: 'actions' },
        h('a', { className: `bouton${courante ? '' : ' principal'}`, href: `#/zone/${zone.id}/verifier` }, `Vérifier et ranger (${nombre})`),
        h('span', { className: 'discret' }, decrireLecture(groupes)))] : []));
    remplirDerniere();
  }

  function remplir() {
    const libres = zone.lignes * zone.colonnes - prises().size;
    demande.textContent = courante ? `Case ${nomCase(courante)}` : 'Zone parcourue';
    reste.textContent = [pluriel(libres, 'case') + (libres > 1 ? ' libres' : ' libre'),
      parcours.passees.length && `${parcours.passees.length} passée${parcours.passees.length > 1 ? 's' : ''}`].filter(Boolean).join(', ');
    commandes.hidden = !courante;
    fin.hidden = Boolean(courante);
    fin.replaceChildren(
      h('p', {}, libres ? 'Il ne reste que des cases passées.' : 'Toutes les cases ont leur bouteille.'),
      ...(parcours.passees.length ? [h('div', { className: 'actions' }, bouton('Revoir les cases passées', '', () => {
        parcours.passees = [];
        avancer();
      }))] : []));
    boutonFiche.hidden = !bouteilles.some((b) => nombreARanger(b) > 0);
    remplirPlan();
    remplirEtat();
  }

  function choisirAppareil(direct) {
    cadre.hidden = !direct;
    declencheur.hidden = !direct;
    parTelephone.hidden = direct;
    if (camera && !direct) camera.lampe.hidden = true;
    remplirDerniere();
  }

  async function allumer() {
    choisirAppareil(true);
    try {
      await camera.demarrer();
    } catch (e) {
      choisirAppareil(false);
      if (e.name === 'NotAllowedError') {
        erreur.textContent = "La caméra n'est pas autorisée pour ce site. Le bouton ouvre l'appareil photo du téléphone à la place.";
      }
    }
  }

  const page = h('div', { className: 'bloc remplissage' },
    h('p', { className: 'retour' }, h('a', { href: `#/zone/${zone.id}` }, `Retour à ${zone.nom}`)),
    h('h1', {}, `Remplir ${zone.nom}`),
    h('div', { className: 'demande' }, demande, reste),
    erreur, commandes, fin, derniere, etat,
    h('label', { className: 'choix-zone' }, 'Ordre des cases', sens),
    h('p', { className: 'discret' }, 'Touchez une case du plan pour y aller directement.'),
    plan);

  // Rallume la caméra au retour d'une mise en veille ou d'une autre application.
  const auRetour = () => {
    if (document.visibilityState === 'visible' && !cadre.hidden && camera?.coupee()) allumer();
  };
  choisirAppareil(false);
  // La page peut avoir été quittée avant d'être affichée : la caméra ne s'allume qu'une fois à l'écran.
  setTimeout(() => {
    if (!page.isConnected) return;
    suivre(remplirEtat, () => {
      attente.liberer();
      camera?.fermer();
      document.removeEventListener('visibilitychange', auRetour);
    });
    remplirEtat();
    if (!camera) return;
    document.addEventListener('visibilitychange', auRetour);
    allumer();
  });

  if (parcours.courante && libre(parcours.courante)) allerA(parcours.courante);
  else avancer();
  return [page];
}

/** Ce qui a été lu, en quelques lignes : le formulaire complet ne s'ouvre que pour corriger. */
function resumeLecture({ fiche, a_verifier }) {
  const vin = estVin(fiche);
  const champs = [
    ['type', 'Type', !vin && TYPES[fiche.type].nom],
    ['domaine', vin ? 'Domaine' : 'Marque', fiche.domaine],
    ['cuvee', vin ? 'Cuvée' : 'Nom', fiche.cuvee],
    ['appellation', 'Appellation', fiche.appellation],
    ['millesime', 'Millésime', fiche.millesime ?? (vin && 'Non lu')],
    ['age', 'Âge', fiche.age && decrireAge(fiche.age)],
    ['degre', 'Degré', fiche.degre && decrireDegre(fiche.degre)],
    ['couleur', 'Couleur', fiche.couleur],
    ['region', 'Région', [fiche.region, fiche.pays].filter(Boolean).join(', ')],
    ['contenance_cl', 'Contenance', fiche.contenance_cl && contenance(fiche.contenance_cl)],
  ].filter(([, , valeur]) => valeur);
  const douteux = (nom) => a_verifier.includes(nom) || (nom === 'region' && a_verifier.includes('pays'))
    || (nom === 'millesime' && !fiche.millesime);
  return h('dl', { className: 'lecture' }, champs.flatMap(([nom, titre, valeur]) => [
    h('dt', {}, titre),
    h('dd', { className: douteux(nom) ? 'douteux' : '' }, String(valeur), douteux(nom) && h('small', {}, ' à vérifier'))]));
}

/** Relecture des photos d'une zone, une fiche après l'autre. */
export async function vueVerifier(id) {
  const zoneId = Number(id);
  let [zones, bouteilles] = await Promise.all([api.zones(), api.lister()]);
  const zone = zones.find((z) => z.id === zoneId);
  const nom = zone?.nom ?? attente.enAttente(zoneId)[0]?.zone ?? 'la zone';
  let reportees = new Set();
  let affiche = null;
  // La bouteille qu'on vient de reprendre en photo reste affichée pendant sa lecture.
  let enMain = null;
  let touche = false;
  let urlsPhotos = [];
  const libererPhotos = () => {
    urlsPhotos.forEach((url) => URL.revokeObjectURL(url));
    urlsPhotos = [];
  };

  const titre = h('h1');
  const etat = h('div', { className: 'bloc' });
  const contenu = h('div', { className: 'bloc' });

  /** Les cases encore libres : le rangement a pu changer depuis la photo. */
  function trierCases(cases) {
    const occupants = new Map(bouteilles.flatMap((b) => b.places.filter((p) => p.zone_id === zoneId).map((p) => [cle(p), b])));
    const existe = (c) => zone && c.colonne <= zone.colonnes && c.ligne <= zone.lignes;
    return {
      occupants,
      libres: cases.filter((c) => existe(c) && !occupants.has(cle(c))),
      perdues: cases.filter((c) => !existe(c) || occupants.has(cle(c))),
    };
  }

  function choisir() {
    const restants = attente.enAttente(zoneId).filter((g) => !reportees.has(g.id));
    return restants.find((g) => g === enMain) ?? restants.find((g) => g.etat !== 'a_lire') ?? restants[0] ?? null;
  }

  function montrer() {
    const groupe = choisir();
    affiche = groupe && { groupe, etat: groupe.etat };
    touche = false;
    libererPhotos();
    contenu.replaceChildren(...(groupe ? carte(groupe) : conclusion()));
    remplirEtat();
  }

  function suivante(message) {
    if (message) annoncer(message);
    enMain = null;
    montrer();
    scrollTo(0, 0);
  }

  function remplirEtat() {
    const groupes = attente.enAttente(zoneId);
    titre.textContent = groupes.length ? `À vérifier : ${pluriel(nombreBouteilles(groupes), 'bouteille')}` : 'Vérification terminée';
    const lecture = decrireLecture(groupes);
    etat.replaceChildren(...(lecture ? [h('p', { className: 'discret', role: 'status' }, lecture)] : []), ...avisPause(groupes));
  }

  function conclusion() {
    const restent = attente.enAttente(zoneId).length;
    return [
      h('p', {}, restent
        ? `${pluriel(restent, 'fiche')} remise${restent > 1 ? 's' : ''} à plus tard. Les photos restent sur cet appareil.`
        : 'Toutes les photos de cette zone sont rangées dans la cave.'),
      h('div', { className: 'actions' },
        restent > 0 && h('button', { className: 'principal', onclick: () => { reportees = new Set(); suivante(); } }, 'Les reprendre'),
        zone && h('a', { className: 'bouton', href: `#/zone/${zoneId}` }, `Voir ${nom}`),
        zone && h('a', { className: 'bouton', href: `#/zone/${zoneId}/remplir` }, 'Continuer à remplir')),
    ];
  }

  function carte(groupe) {
    const nombre = groupe.cases.length;
    const image = h('img', { className: 'photo', alt: "Photo de l'étiquette" });
    const imageArriere = groupe.arriere && h('img', { className: 'photo', alt: "Photo de l'étiquette de derrière" });
    const affichage = affiche;
    attente.photosDe(groupe).then(({ devant, arriere }) => {
      if (affiche !== affichage) return;
      const montrerPhoto = (balise, photo) => {
        balise.src = URL.createObjectURL(photo);
        urlsPhotos.push(balise.src);
      };
      montrerPhoto(image, devant);
      if (arriere && imageArriere) montrerPhoto(imageArriere, arriere);
    }, () => {});
    const erreur = alerte();
    const plusTard = () => h('button', { type: 'button', onclick: () => { reportees.add(groupe.id); suivante(); } }, 'Plus tard');
    const entete = h('h2', {}, `${nom} : ${nomsCases(groupe.cases)}`);

    if (groupe.bouteille) {
      const renvoyer = h('button', {
        className: 'principal',
        onclick: () => occuper(renvoyer, erreur, async () => {
          await completerPhotos(await api.lire(groupe.bouteille), await attente.photosDe(groupe));
          await attente.supprimer(groupe);
          suivante('Photo envoyée');
        }),
      }, 'Renvoyer la photo');
      return [entete, h('div', { className: 'avec-photo' }, h('div', { className: 'bloc' }, image, imageArriere), h('div', { className: 'bloc' },
        h('p', {}, "La bouteille est rangée dans la cave, mais sa photo n'a pas pu être envoyée."),
        erreur, h('div', { className: 'actions' }, renvoyer, plusTard()), abandon(groupe, 'La photo sera effacée. La fiche reste en cave.')))];
    }

    const { libres, perdues, occupants } = trierCases(groupe.cases);
    const lu = groupe.etat === 'lue' && Boolean(groupe.fiche.domaine);
    const formulaire = formulaireFiche({
      fiche: groupe.fiche,
      aVerifier: groupe.a_verifier,
      libelle: libres.length ? `Ranger en ${nomsCases(libres)}` : `Ajouter ${pluriel(nombre, 'bouteille')} sans case`,
      enregistrer: (donnees) => enregistrer(groupe, formulaire, donnees),
    });
    const actions = formulaire.querySelector('.actions');
    const resume = lu && resumeLecture(groupe);
    const ouvrir = () => {
      resume?.remove?.();
      corriger.remove();
      formulaire.classList.remove('compact');
    };
    const corriger = h('button', { type: 'button', onclick: () => { ouvrir(); formulaire.elements.domaine.focus(); } }, 'Corriger');
    actions.append(...(lu ? [corriger] : []), plusTard());
    formulaire.classList.toggle('compact', lu);
    // Une valeur refusée dans un champ masqué doit se voir.
    formulaire.addEventListener('invalid', ouvrir, true);
    const saisie = garderSaisie(formulaire, groupe.saisie);
    if (lu && Object.keys(saisie).length) ouvrir();
    formulaire.addEventListener('input', () => { touche = true; });

    const consigne = {
      a_lire: "L'étiquette n'est pas encore lue. Attendez un instant, ou remplissez la fiche à la main.",
      echec: groupe.erreur,
      lue: lu ? null : 'Remplissez la fiche à la main.',
    }[groupe.etat];
    return [entete,
      perdues.length > 0 && h('p', { className: 'avis' }, `${perdues.map((c) => {
        const b = occupants.get(cle(c));
        return b ? `${nomCase(c)} est maintenant occupée par ${nomVin(b)}.` : `${nomCase(c)} n'existe plus.`;
      }).join(' ')} ${pluriel(perdues.length, 'bouteille')} entrer${perdues.length > 1 ? 'ont' : 'a'} en cave « à ranger ».`),
      h('div', { className: 'avec-photo' },
        h('div', { className: 'bloc' }, image, imageArriere, arriere(groupe, saisie, erreur), retouches(groupe, saisie, erreur), erreur),
        h('div', { className: 'bloc' }, consigne && h('p', {}, consigne), resume, formulaire,
          abandon(groupe, `La photo sera effacée et ${nomsCases(groupe.cases)} ${nombre > 1 ? 'redeviendront libres' : 'redeviendra libre'}.`))),
    ].filter(Boolean);
  }

  /** Exécute un changement de photo, puis garde cette bouteille à l'écran. */
  function retoucher(groupe, erreur, action) {
    erreur.textContent = '';
    enMain = groupe;
    action().then(montrer).catch((e) => { erreur.textContent = e.message; });
  }

  function arriere(groupe, saisie, erreur) {
    const changer = (action) => retoucher(groupe, erreur, async () => attente.changerArriere(groupe, await action(), saisie));
    const surFichier = (fichier) => changer(() => preparerPhoto(fichier));
    const boutons = (texte) => [
      boutonFichier(texte, '', surFichier, { capture: 'environment' }), boutonFichier('Choisir une image', '', surFichier)];
    if (groupe.arriere) {
      return h('details', {}, h('summary', {}, "Changer l'étiquette de derrière"), h('div', { className: 'actions' }, boutons('Photographier'),
        h('button', { type: 'button', onclick: () => changer(() => null) }, 'Retirer')));
    }
    const manque = groupe.etat === 'lue' && groupe.fiche.type && manqueSurEtiquette(groupe.fiche);
    return h('div', { className: 'bloc' },
      manque && h('p', { className: 'discret' }, `Il manque ${manque} : l'étiquette de derrière peut aider.`),
      h('div', { className: 'actions' }, boutons("Ajouter l'étiquette de derrière")));
  }

  function retouches(groupe, saisie, erreur) {
    const refaire = (fichier) => retoucher(groupe, erreur, async () => attente.remplacerPhoto(groupe, await preparerPhoto(fichier)));
    const relire = h('button', { type: 'button', onclick: () => occuper(relire, erreur, async () => { await attente.relire(groupe, saisie); montrer(); }) }, 'Relancer la lecture');
    return h('details', { open: groupe.etat === 'echec' }, h('summary', {}, 'Refaire la photo'),
      h('div', { className: 'actions' },
        boutonFichier('Photographier', '', refaire, { capture: 'environment' }),
        boutonFichier('Choisir une image', '', refaire),
        groupe.etat === 'echec' && relire));
  }

  function abandon(groupe, consequence) {
    const erreur = alerte();
    const demande = h('button', { type: 'button', className: 'lien danger', onclick: () => demande.replaceWith(avis) }, 'Abandonner cette photo');
    const oui = h('button', {
      type: 'button', className: 'danger',
      onclick: () => occuper(oui, erreur, async () => { await attente.supprimer(groupe); suivante('Photo abandonnée'); }),
    }, 'Abandonner');
    const avis = h('div', { className: 'avis' }, h('p', {}, consequence),
      h('div', { className: 'actions' }, oui, h('button', { type: 'button', onclick: () => avis.replaceWith(demande) }, 'Annuler')), erreur);
    return h('div', {}, demande);
  }

  async function enregistrer(groupe, formulaire, donnees) {
    bouteilles = await api.lister();
    const nombre = groupe.cases.length;
    const places = trierCases(groupe.cases).libres.map((c) => ({ zone_id: zoneId, ...c }));
    const date = aujourdhui();
    const creer = () => api.creer({ ...donnees, quantite: nombre, date, places });
    const identique = trouverIdentique(bouteilles, donnees);
    if (!identique) return conclure(groupe, donnees, creer);

    const erreur = alerte();
    const bouton = (texte, classe, action) => {
      const b = h('button', { type: 'button', className: classe, onclick: () => occuper(b, erreur, () => conclure(groupe, donnees, action)) }, texte);
      return b;
    };
    const { dejaNotees, entrees } = repartirEntrees(nombreARanger(identique), places.length);
    const ajouter = () => api.entrerEtRanger(identique.id, { entrees: nombre, date, places });
    const ranger = () => api.entrerEtRanger(identique.id, { entrees: entrees + nombre - places.length, date, places });
    formulaire.querySelector('.avis')?.remove();
    const avis = h('div', { className: 'avis' },
      h('p', {}, `Cette bouteille a déjà une fiche, avec ${pluriel(identique.quantite, 'bouteille')} en cave${dejaNotees ? `, dont ${nombreARanger(identique)} à ranger` : ''}.`),
      h('div', { className: 'actions' },
        dejaNotees > 0 && bouton(entrees ? `En ranger ${dejaNotees}, en ajouter ${entrees}` : `Ranger ${dejaNotees > 1 ? `ces ${dejaNotees} bouteilles` : 'cette bouteille'} déjà en cave`, 'principal', ranger),
        bouton(`Ajouter ${pluriel(nombre, 'bouteille')} à cette fiche`, dejaNotees ? '' : 'principal', ajouter),
        bouton('Créer une fiche séparée', '', creer)),
      erreur);
    formulaire.addEventListener('input', () => avis.remove(), { once: true });
    formulaire.append(avis);
    avis.scrollIntoView({ block: 'nearest' });
  }

  async function conclure(groupe, donnees, action) {
    let b;
    try {
      b = await action();
    } catch (e) {
      b = await dejaEnregistree(groupe, donnees, e);
      if (!b) throw e;
    }
    bouteilles = [...bouteilles.filter((autre) => autre.id !== b.id), b];
    const fait = `${b.domaine} ${trierCases(groupe.cases).occupants.get(cle(groupe.cases[0]))?.id === b.id ? 'rangé' : 'en cave, à ranger'}`;
    // La bouteille est en cave : un échec de la photo ne doit pas inviter à la recréer.
    await attente.modifier(groupe, { bouteille: b.id });
    try {
      Object.assign(b, await completerPhotos(b, await attente.photosDe(groupe)));
    } catch {
      return suivante(`${fait}, mais ${groupe.arriere ? 'ses photos ne sont pas toutes parties' : "sa photo n'est pas partie"}`);
    }
    await attente.supprimer(groupe);
    suivante(fait);
  }

  /** La réponse du serveur a pu se perdre : si les cases contiennent déjà cette bouteille, c'est fait. */
  async function dejaEnregistree(groupe, donnees, { statut }) {
    if (![0, 409].includes(statut)) return null;
    try {
      bouteilles = await api.lister();
    } catch {
      return null;
    }
    const { libres, occupants } = trierCases(groupe.cases);
    const ids = new Set([...groupe.cases].map((c) => occupants.get(cle(c))?.id));
    const [seul] = ids;
    const b = !libres.length && ids.size === 1 && bouteilles.find((autre) => autre.id === seul);
    return b && trouverIdentique([b], donnees);
  }

  function surChangement() {
    remplirEtat();
    if (!affiche || touche || !attente.enAttente(zoneId).includes(affiche.groupe)) return;
    // Une étiquette vient d'être lue : la fiche affichée se remplit, ou laisse sa place à une fiche prête.
    if (affiche.groupe.etat !== affiche.etat || (affiche.etat === 'a_lire' && choisir() !== affiche.groupe)) montrer();
  }

  const page = h('div', { className: 'bloc' },
    h('p', { className: 'retour' }, h('a', { href: zone ? `#/zone/${zoneId}/remplir` : '#/zones' }, zone ? 'Retour aux photos' : 'Toutes les zones')),
    titre, etat, contenu);
  setTimeout(() => {
    if (!page.isConnected) return;
    suivre(surChangement, libererPhotos);
    surChangement();
  });
  montrer();
  return [page];
}
