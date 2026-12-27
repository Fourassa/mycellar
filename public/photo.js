const COTE_MAX = 1800;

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
    const echelle = Math.min(1, COTE_MAX / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * echelle);
    canvas.height = Math.round(image.naturalHeight * echelle);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise((resoudre) => canvas.toBlob(resoudre, 'image/jpeg', 0.85));
    if (!photo) throw new Error('conversion impossible');
    return photo;
  } catch {
    throw new Error('Cette image est illisible sur cet appareil. Essayez une photo JPEG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
