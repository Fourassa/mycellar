export class ErreurApi extends Error {
  constructor(statut, message, champ) {
    super(message);
    this.statut = statut;
    this.champ = champ;
  }
}

let compte = null;
/** Le compte affiché, joint à chaque appel : le serveur refuse si un autre onglet en a ouvert un autre. */
export const fixerCompte = (id) => { compte = id; };

async function appeler(methode, chemin, contenu) {
  const binaire = contenu instanceof Blob;
  let reponse;
  try {
    reponse = await fetch(`api/${chemin}`, {
      method: methode,
      headers: {
        ...(compte !== null && { 'X-Compte': compte }),
        ...(contenu !== undefined && { 'Content-Type': binaire ? contenu.type : 'application/json' }),
      },
      body: contenu === undefined || binaire ? contenu : JSON.stringify(contenu),
    });
  } catch {
    throw new ErreurApi(0, 'Serveur injoignable. Vérifiez la connexion.');
  }
  const donnees = await reponse.json().catch(() => null);
  if (!reponse.ok) {
    if (reponse.status === 401 && chemin !== 'session') dispatchEvent(new Event('session-expiree'));
    if (reponse.status === 412) dispatchEvent(new Event('compte-change'));
    throw new ErreurApi(reponse.status, donnees?.erreur ?? 'Erreur du serveur', donnees?.champ);
  }
  return donnees;
}

export const api = {
  connecter: (mot_de_passe) => appeler('POST', 'session', { mot_de_passe }),
  deconnecter: () => appeler('DELETE', 'session'),
  connexion: () => appeler('GET', 'connexion'),
  informations: () => appeler('GET', 'informations'),
  partirVersGoogle: () => appeler('POST', 'google', {}),
  demanderCode: (courriel) => appeler('POST', 'courriel', { courriel }),
  envoyerCode: (demande, code) => appeler('POST', 'courriel/code', { demande, code }),
  lireInscription: () => appeler('GET', 'inscription'),
  inscrire: () => appeler('POST', 'inscription', {}),
  compte: () => appeler('GET', 'compte'),
  relierGoogle: () => appeler('POST', 'compte/google', {}),
  deconnecterPartout: () => appeler('DELETE', 'compte/sessions'),
  supprimerCompte: () => appeler('DELETE', 'compte'),
  admin: () => appeler('GET', 'admin'),
  regler: (reglages) => appeler('PUT', 'admin/reglages', reglages),
  supprimerMembre: (id) => appeler('DELETE', `admin/comptes/${id}`),
  visiter: (id) => appeler('POST', `admin/comptes/${id}/visite`, {}),
  finirVisite: () => appeler('DELETE', 'visite'),
  config: () => appeler('GET', 'config'),
  /** `arriere` est facultative : les deux images partent alors ensemble, pour une seule lecture. */
  lireEtiquette: (devant, arriere) => (arriere
    ? appeler('POST', `etiquettes?devant=${devant.size}`, new Blob([devant, arriere], { type: devant.type }))
    : appeler('POST', 'etiquettes', devant)),
  lister: () => appeler('GET', 'bouteilles'),
  lire: (id) => appeler('GET', `bouteilles/${id}`),
  creer: (fiche) => appeler('POST', 'bouteilles', fiche),
  modifier: (id, fiche) => appeler('PUT', `bouteilles/${id}`, fiche),
  supprimer: (id) => appeler('DELETE', `bouteilles/${id}`),
  /** `autre` est absorbée par `id` : stock, cases, historique et photos la rejoignent. */
  fusionner: (id, fusion) => appeler('POST', `bouteilles/${id}/fusion`, fusion),
  mouvements: (id) => appeler('GET', `bouteilles/${id}/mouvements`),
  deplacer: (id, mouvement) => appeler('POST', `bouteilles/${id}/mouvements`, mouvement),
  zones: () => appeler('GET', 'zones'),
  creerZone: (zone) => appeler('POST', 'zones', zone),
  modifierZone: (id, zone) => appeler('PUT', `zones/${id}`, zone),
  supprimerZone: (id) => appeler('DELETE', `zones/${id}`),
  ranger: (id, place) => appeler('POST', `bouteilles/${id}/places`, place),
  entrerEtRanger: (id, rangement) => appeler('POST', `bouteilles/${id}/rangement`, rangement),
  retirerDeLaCase: (id, place) => appeler('DELETE', `bouteilles/${id}/places/${place}`),
  changerDeCase: (deplacements) => appeler('POST', 'places/deplacer', { deplacements }),
  envoyerPhoto: (id, photo, face = 'photo') => appeler('PUT', `bouteilles/${id}/${face}`, photo),
};

export const URL_PLAN = 'api/plan.pdf';
export const URL_LISTE = 'api/liste.pdf';

/** Envoie les photos qui manquent encore à la fiche, sans remplacer celles qu'elle a déjà. */
export async function completerPhotos(bouteille, { devant, arriere }) {
  let b = bouteille;
  if (devant && !b.photo) b = await api.envoyerPhoto(b.id, devant);
  if (arriere && !b.photo_arriere) b = await api.envoyerPhoto(b.id, arriere, 'photo_arriere');
  return b;
}

export const urlPhotoGardee = (b, photo) => `api/bouteilles/${b.id}/photos/${photo}`;
// Le nom de la photo change à chaque envoi : il sert à ne pas réafficher une ancienne image.
export const urlPhoto = (b, face = 'photo') => `api/bouteilles/${b.id}/${face}?v=${encodeURIComponent(b[face])}`;
