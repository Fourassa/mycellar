import { api } from './api.js';
import { annoncer, h, occuper } from './dom.js';
import { lireFormulaire } from './formulaire.js';
import * as attente from './remplissage-file.js';
import { pluriel } from './shared/bouteille.js';

/** Recharge la page : rien de la cave précédente ne reste en mémoire. */
function entrer({ a_inscrire } = {}) {
  history.replaceState(null, '', a_inscrire ? '#/bienvenue' : '#/');
  location.reload();
}

const zoneErreur = (texte = '') => h('p', { className: 'erreur', role: 'alert' }, texte);
const megaoctets = (octets) => `${(octets / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
const jour = (date) => (date ? new Date(date).toLocaleDateString('fr-FR') : 'jamais');

function bouton(texte, classe, erreur, action) {
  const b = h('button', { type: 'button', className: classe, onclick: () => occuper(b, erreur, action) }, texte);
  return b;
}

/** Remplace le bouton par une demande de confirmation, comme pour une fiche. */
function boutonAConfirmer(texte, avertissement, confirmation, action) {
  const depart = h('button', { type: 'button', className: 'lien danger', onclick: () => depart.replaceWith(avis) }, texte);
  const erreur = zoneErreur();
  const avis = h('div', { className: 'avis' }, h('p', {}, avertissement),
    h('div', { className: 'actions' },
      bouton(confirmation, 'danger', erreur, action),
      h('button', { type: 'button', onclick: () => avis.replaceWith(depart) }, 'Annuler')),
    erreur);
  return depart;
}

const REFUS_GOOGLE = {
  400: "La connexion avec Google n'a pas abouti. Recommencez.",
  403: "Aucune cave ne correspond à ce compte Google, et le site n'accepte pas de nouveau compte pour le moment.",
  409: 'Cette adresse a déjà une cave, reliée autrement. Entrez comme la première fois.',
};

/** Rappel permanent pendant que l'administrateur est dans le compte d'un membre. */
export function bandeauVisite(courriel) {
  const erreur = zoneErreur();
  return [
    h('span', {}, 'Vous êtes dans le compte de ', h('strong', {}, courriel)),
    bouton('Revenir à mon compte', '', erreur, async () => { await api.finirVisite(); entrer(); }),
    erreur,
  ];
}

export async function vueConnexion(statut) {
  const options = await api.connexion();
  const blocs = [h('h1', {}, 'Ma cave'), zoneErreur(statut ? REFUS_GOOGLE[statut] ?? "Google n'a pas pu vous connecter. Réessayez dans quelques minutes." : '')];

  if (options.google) {
    const erreur = zoneErreur();
    blocs.push(h('div', { className: 'bloc' },
      bouton('Continuer avec Google', 'principal', erreur, async () => location.assign((await api.partirVersGoogle()).url)), erreur));
  }
  if (options.courriel) blocs.push(formulaireCourriel(!options.google));
  if (options.mot_de_passe) {
    const formulaire = formulaireMotDePasse();
    blocs.push(options.google || options.courriel
      ? h('details', {}, h('summary', {}, 'Accès administrateur'), formulaire)
      : formulaire);
  }
  if (options.site) blocs.push(h('p', { className: 'discret' }, 'La connexion avec Google se fait sur ', h('a', { href: options.site }, new URL(options.site).host), '.'));
  if (options.inscriptions) {
    blocs.push(h('p', { className: 'discret' }, 'Première visite ? Entrez de la même façon : votre cave est créée après votre accord. ',
      h('a', { href: '#/informations' }, 'Vos données sur ce site')));
  }
  return [h('div', { className: 'connexion bloc' }, blocs)];
}

function formulaireMotDePasse() {
  const erreur = zoneErreur();
  const valider = h('button', {}, 'Entrer');
  return h('form', {
    onsubmit: (evenement) => {
      evenement.preventDefault();
      const { mot_de_passe } = evenement.target.elements;
      occuper(valider, erreur, async () => entrer(await api.connecter(mot_de_passe.value)));
    },
  }, h('label', {}, "Mot de passe de l'administrateur",
    h('input', { type: 'password', name: 'mot_de_passe', autocomplete: 'current-password', required: true })), erreur, valider);
}

function formulaireCourriel(principal) {
  const classe = principal ? 'principal' : '';
  const erreur = zoneErreur();
  const envoyer = h('button', { className: classe }, 'Recevoir un code');
  const formulaire = h('form', {
    onsubmit: (evenement) => {
      evenement.preventDefault();
      const { courriel } = lireFormulaire(formulaire);
      occuper(envoyer, erreur, async () => demanderCode(courriel, await api.demanderCode(courriel)));
    },
  }, h('label', {}, 'Adresse e-mail', h('input', { type: 'email', name: 'courriel', autocomplete: 'email', required: true, maxLength: 254 })), erreur, envoyer);

  function demanderCode(courriel, { demande }) {
    const refus = zoneErreur();
    const valider = h('button', { className: classe }, 'Entrer');
    const saisie = h('input', { name: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', required: true, maxLength: 20 });
    const suite = h('form', {
      onsubmit: (evenement) => {
        evenement.preventDefault();
        occuper(valider, refus, async () => entrer(await api.envoyerCode(demande, saisie.value)));
      },
    },
    h('p', { role: 'status' }, `Si ${courriel} peut accéder au site, un code à 8 chiffres vient d'y être envoyé. Il est valable 10 minutes.`),
    h('label', {}, 'Code reçu', saisie), refus,
    h('div', { className: 'actions' }, valider,
      h('button', { type: 'button', className: 'lien', onclick: () => suite.replaceWith(formulaire) }, "Changer d'adresse")));
    formulaire.replaceWith(suite);
    saisie.focus();
  }
  return formulaire;
}

export async function vueBienvenue() {
  const { courriel, informations } = await api.lireInscription();
  const erreur = zoneErreur();
  return [
    h('h1', {}, 'Créer votre cave'),
    h('p', {}, `Votre cave sera liée à ${courriel}. Les autres membres ne verront pas vos bouteilles. L'administrateur du site peut ouvrir votre cave, par exemple pour vous aider.`),
    h('section', { className: 'bloc texte-long' }, h('h2', {}, 'Vos données sur ce site'), h('p', {}, informations)),
    erreur,
    h('div', { className: 'actions' },
      bouton("J'ai lu, créer ma cave", 'principal', erreur, async () => entrer(await api.inscrire())),
      h('a', { href: '#/connexion' }, 'Annuler')),
  ];
}

export async function vueInformations() {
  const { texte } = await api.informations();
  return [
    h('p', { className: 'retour' }, h('a', { href: '#/' }, 'Retour')),
    h('h1', {}, 'Vos données sur ce site'),
    h('p', { className: 'texte-long' }, texte ?? 'Ce texte n’est pas encore publié.'),
  ];
}

export async function vueCompte() {
  const compte = await api.compte();
  const admin = compte.role === 'admin' ? await api.admin() : null;
  const { limites } = compte;
  const erreur = zoneErreur();
  const sur = (valeur, limite) => (limite ? `${valeur} sur ${limite}` : valeur);
  const infos = [
    ['Adresse', compte.courriel ?? 'Aucune'],
    ['Google', compte.google ? 'Relié' : 'Non relié'],
    ['Fiches', sur(String(compte.fiches), limites?.fiches)],
    ['Photos', sur(megaoctets(compte.octets_photos), limites && megaoctets(limites.photos))],
    limites && ["Lectures d'étiquettes", `${limites.lectures} par jour au maximum`],
  ].filter(Boolean);

  return [
    h('h1', {}, 'Compte'),
    h('dl', {}, infos.flatMap(([nom, valeur]) => [h('dt', {}, nom), h('dd', {}, valeur)])),
    admin && !compte.google && compte.google_possible && h('p', { className: 'avis' },
      "Reliez votre compte Google : le mot de passe de l'administrateur ne fonctionnera alors plus que sur votre réseau local."),
    compte.visite && h('p', { className: 'discret' }, 'Seul ce membre peut relier Google, fermer ses sessions ou supprimer son compte ici.'),
    !compte.visite && h('div', { className: 'actions' },
      compte.google_possible && bouton(compte.google ? 'Changer de compte Google' : 'Relier mon compte Google', compte.google ? '' : 'principal', erreur,
        async () => location.assign((await api.relierGoogle()).url)),
      bouton('Se déconnecter', '', erreur, async () => { await api.deconnecter(); entrer(); }),
      bouton('Se déconnecter partout', 'lien', erreur, async () => { await api.deconnecterPartout(); entrer(); })),
    erreur,
    h('p', {}, h('a', { href: '#/informations' }, 'Vos données sur ce site')),
    admin && blocAdmin(admin),
    !admin && !compte.visite && boutonAConfirmer('Supprimer mon compte',
      'Votre compte, toutes vos fiches, vos zones et vos photos seront effacés. Cette action est définitive.',
      'Supprimer définitivement', async () => { await api.supprimerCompte(); await attente.oublier(); entrer(); }),
  ].filter(Boolean);
}

function blocAdmin({ reglages, informations_proposees, google, courriel, comptes }) {
  const erreur = zoneErreur();
  const enregistrer = h('button', { className: 'principal' }, 'Enregistrer les réglages');
  const ouvertes = h('input', { type: 'checkbox', checked: reglages.inscriptions_ouvertes });
  const max = h('input', { type: 'number', min: 1, max: 1000, required: true, value: reglages.comptes_max });
  const texte = h('textarea', { rows: 14, maxLength: 10000, value: reglages.informations ?? informations_proposees });
  const membres = comptes.filter((c) => c.role !== 'admin');

  return h('section', { className: 'bloc' },
    h('h2', {}, 'Administration du site'),
    h('p', { className: 'discret' }, `Connexion avec Google : ${google ? 'configurée' : 'à configurer'}. Codes par e-mail : ${courriel ? 'configurés' : 'non configurés (facultatif)'}.`),
    h('form', {
      onsubmit: (evenement) => {
        evenement.preventDefault();
        occuper(enregistrer, erreur, async () => {
          await api.regler({ inscriptions_ouvertes: ouvertes.checked, comptes_max: Number(max.value), informations: texte.value });
          annoncer(ouvertes.checked ? 'Réglages enregistrés, inscriptions ouvertes' : 'Réglages enregistrés, inscriptions fermées');
        });
      },
    },
    h('label', { className: 'option' }, ouvertes, 'Inscriptions ouvertes à tous'),
    h('label', { className: 'choix-zone' }, 'Nombre maximum de comptes, le vôtre compris', max),
    h('label', {}, 'Texte sur les données personnelles, montré avant chaque inscription', texte),
    erreur, h('div', { className: 'actions' }, enregistrer)),
    h('h2', {}, `${pluriel(membres.length, 'compte')} en plus du vôtre`),
    membres.length > 0 && h('ul', { className: 'journal' }, membres.map((c) => {
      const refus = zoneErreur();
      const element = h('li', { className: 'membre' },
        h('span', {}, h('strong', {}, c.courriel), h('br'),
          h('span', { className: 'discret' }, `${pluriel(c.fiches, 'fiche')}, ${megaoctets(c.octets_photos)} de photos, vu le ${jour(c.vu_le)}`)),
        bouton('Ouvrir ce compte', '', refus, async () => { await api.visiter(c.id); entrer(); }),
        boutonAConfirmer('Supprimer', `Effacer le compte ${c.courriel}, ses fiches et ses photos ?`, 'Supprimer définitivement', async () => {
          await api.supprimerMembre(c.id);
          annoncer('Compte supprimé');
          element.remove();
        }),
        refus);
      return element;
    })));
}
