import { api } from './api.js';
import { annoncer, h } from './dom.js';
import { glisser } from './glisser.js';
import { alerte, marquerPerdues, nomVin, planZone, remplacer } from './plan-zone.js';
import { pluriel } from './shared/bouteille.js';
import { deplacerGroupe, echanger, horsTaille, nomCase, repartirGroupe } from './shared/rangement.js';

/**
 * Déplacement direct sur le plan : on choisit une ou plusieurs bouteilles, puis la case d'arrivée,
 * ou on les fait glisser. Chaque déplacement est enregistré aussitôt et peut être annulé.
 * `taille` est la taille voulue pour `zone` : les cases qui vont disparaître ne reçoivent rien.
 */
export function modeDeplacement({ zones, bouteilles, zone, choisies = [], taille = null, terminer }) {
  let choix = choisies;
  let affichee = zone;
  let annulation = null;
  let occupe = false;

  const consigne = h('p', { className: 'consigne', role: 'status' });
  const avis = h('div', { className: 'avis', hidden: true });
  const erreur = alerte();
  const plan = h('div');

  const bouton = (texte, classe, action) => h('button', { type: 'button', className: classe, onclick: () => agir(action) }, texte);
  const boutonEchanger = bouton('Échanger les deux', '', () => enregistrer(echanger(placesChoisies()), 'Bouteilles échangées'));
  const boutonVider = bouton('Tout lâcher', '', () => choisir([]));
  const boutonAnnuler = bouton('Annuler le dernier', '', () => enregistrer(annulation, 'Déplacement annulé', false));
  const boutonTerminer = bouton('Terminer', 'principal', terminer);
  const selecteur = h('select', {
    onchange: () => {
      affichee = zones.find((z) => z.id === Number(selecteur.value));
      remplir();
    },
  }, zones.map((z) => h('option', { value: String(z.id) }, z.nom)));
  selecteur.value = String(zone.id);

  const places = () => bouteilles.flatMap((b) => b.places);
  const placesChoisies = () => choix.map((id) => places().find((p) => p.id === id)).filter(Boolean);
  const placesAffichees = () => places().filter((p) => p.zone_id === affichee.id);
  /** La zone telle qu'on peut la remplir, donc sans les cases qui vont disparaître. */
  const utile = () => (taille && affichee.id === zone.id
    ? { ...affichee, colonnes: Math.min(affichee.colonnes, taille.colonnes), lignes: Math.min(affichee.lignes, taille.lignes) }
    : affichee);

  /** Une seule action à la fois : un second geste pendant l'enregistrement est ignoré. */
  async function agir(action) {
    if (occupe) return;
    occupe = true;
    erreur.textContent = '';
    avis.hidden = true;
    try {
      await action();
    } catch (e) {
      erreur.textContent = e.message;
    } finally {
      occupe = false;
      // Sur un téléphone, ces messages peuvent être au-dessus de l'écran.
      const message = [erreur, avis].find((e) => e.textContent && !e.hidden);
      message?.scrollIntoView({ block: 'nearest' });
    }
  }

  function choisir(ids) {
    choix = ids;
    remplir();
  }

  function basculer(ids) {
    choisir(ids.every((id) => choix.includes(id)) ? choix.filter((id) => !ids.includes(id)) : [...new Set([...choix, ...ids])]);
  }

  async function enregistrer(deplacements, message, annulable = true) {
    const avant = deplacements.map(({ place }) => {
      const { id, zone_id, colonne, ligne } = places().find((p) => p.id === place);
      return { place: id, zone_id, colonne, ligne };
    });
    try {
      await api.changerDeCase(deplacements);
      annulation = annulable ? avant : null;
      choix = [];
      annoncer(message);
    } finally {
      // Après un refus aussi : le rangement a pu changer sur un autre appareil.
      [zones, bouteilles] = await Promise.all([api.zones(), api.lister()]);
      const existantes = new Set(places().map((p) => p.id));
      choix = choix.filter((id) => existantes.has(id));
      affichee = zones.find((z) => z.id === affichee.id) ?? affichee;
      remplir();
    }
  }

  async function poser(groupe, cible) {
    const arrivee = `${nomCase(cible)}, ${affichee.nom}`;
    if (horsTaille([cible], utile()).length) throw new Error(`La case ${nomCase(cible)} va disparaître avec la nouvelle taille.`);
    const message = groupe.length > 1 ? `${groupe.length} bouteilles déplacées` : `Bouteille déplacée en ${arrivee}`;
    let deplacements;
    try {
      deplacements = deplacerGroupe(groupe, utile(), cible, placesAffichees());
    } catch (e) {
      if (groupe.length === 1) throw e;
      avis.replaceChildren(
        h('p', {}, `${e.message} Les ${groupe.length} bouteilles ne tiennent pas ici avec la même disposition.`),
        h('div', { className: 'actions' }, bouton(`Remplir les cases libres à partir de ${nomCase(cible)}`, '', () =>
          enregistrer(repartirGroupe(groupe, utile(), cible, placesAffichees()), message))));
      avis.hidden = false;
      return;
    }
    await enregistrer(deplacements, message);
  }

  function lacher(id, cible) {
    // Prendre une bouteille choisie entraîne tout le groupe ; c'est elle qui arrive sur la case visée.
    const ids = choix.includes(id) ? [id, ...choix.filter((autre) => autre !== id)] : [id];
    const groupe = ids.map((i) => places().find((p) => p.id === i));
    const [prise] = groupe;
    if (prise.colonne === cible.colonne && prise.ligne === cible.ligne && prise.zone_id === affichee.id) return;
    const occupant = placesAffichees().find((p) => p.colonne === cible.colonne && p.ligne === cible.ligne);
    agir(() => (occupant && groupe.length === 1 ? enregistrer(echanger([prise, occupant]), 'Bouteilles échangées') : poser(groupe, cible)));
  }

  function decrire() {
    const [premiere] = placesChoisies();
    if (!premiere) return 'Touchez les bouteilles à déplacer, ou une lettre ou un numéro pour prendre toute la colonne ou la ligne. Vous pouvez aussi faire glisser une bouteille.';
    const nom = nomVin(bouteilles.find((b) => b.places.includes(premiere)));
    if (choix.length === 1) return `${nom} (${nomCase(premiere)}) : touchez sa nouvelle case libre, ou une autre bouteille pour l'échanger ou la déplacer avec.`;
    return `${pluriel(choix.length, 'bouteille')} : touchez la case libre où poser celle de ${nomCase(premiere)}. Les autres suivent, avec la même disposition.`;
  }

  function remplir() {
    consigne.textContent = decrire();
    boutonEchanger.disabled = choix.length !== 2;
    boutonVider.disabled = !choix.length;
    boutonAnnuler.disabled = !annulation;
    remplacer(plan, planZone({
      zone: affichee, bouteilles, libelle: 'Valider la case', choisies: choix,
      surEntete: (rang) => {
        const ids = placesAffichees().filter((p) => p.colonne === rang.colonne || p.ligne === rang.ligne).map((p) => p.id);
        agir(() => {
          if (!ids.length) throw new Error('Aucune bouteille à cet endroit.');
          basculer(ids);
        });
      },
      surCase: (position, occupant) => agir(async () => {
        if (occupant) basculer([occupant.place.id]);
        else if (!choix.length) throw new Error("Choisissez d'abord une bouteille.");
        else await poser(placesChoisies(), position);
      }),
    }));
    marquerPerdues(plan, taille && affichee.id === zone.id ? taille : null);
  }

  glisser(plan, { nombre: (id) => (choix.includes(id) ? choix.length : 1), lacher });
  remplir();
  return [h('section', { className: 'bloc deplacement' },
    h('h2', {}, 'Déplacer des bouteilles'),
    consigne,
    h('div', { className: 'actions' }, boutonTerminer, boutonEchanger, boutonVider, boutonAnnuler),
    zones.length > 1 && h('label', { className: 'choix-zone' }, 'Zone affichée', selecteur),
    erreur, avis, plan)];
}
