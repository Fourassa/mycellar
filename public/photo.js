import { h } from './dom.js';

const COTE_MAX = 1800;

/** Image ou vidéo vers un JPEG de taille raisonnable. */
export async function versJpeg(source, largeur, hauteur) {
  const echelle = Math.min(1, COTE_MAX / Math.max(largeur, hauteur));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(largeur * echelle);
  canvas.height = Math.round(hauteur * echelle);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  const photo = await new Promise((resoudre) => canvas.toBlob(resoudre, 'image/jpeg', 0.85));
  if (!photo) throw new Error('La photo a échoué. Réessayez.');
  return photo;
}

/** Un bouton qui ouvre l'appareil photo du téléphone (`capture`) ou le choix d'une image. */
export function boutonFichier(texte, classe, surPhoto, attributs = {}) {
  return h('label', { className: `bouton ${classe}` }, texte,
    h('input', {
      type: 'file', accept: 'image/*', ...attributs,
      onchange: ({ target }) => {
        const [fichier] = target.files;
        target.value = '';
        if (fichier) surPhoto(fichier);
      },
    }));
}

/** Deux boutons distincts : certains téléphones Android ne proposent pas l'appareil photo sinon. */
export const boutonsPhoto = (surPhoto, texte = "Photographier l'étiquette", classe = 'principal') => h('div', { className: 'actions' },
  boutonFichier(texte, classe, surPhoto, { capture: 'environment' }),
  boutonFichier('Choisir une image', '', surPhoto));

/**
 * Réduit la photo avant l'envoi. Le passage par un canvas applique la rotation, convertit
 * les formats que le navigateur sait lire (HEIC sur iPhone) et retire la position GPS.
 */
export async function preparerPhoto(fichier) {
  const url = URL.createObjectURL(fichier);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return await versJpeg(image, image.naturalWidth, image.naturalHeight);
  } catch {
    throw new Error('Cette image est illisible sur cet appareil. Essayez une photo JPEG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
