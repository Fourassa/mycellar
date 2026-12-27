import { ErreurApi } from './erreurs.js';

export const TAILLE_MAX = 3.5 * 1024 * 1024;

const FORMATS = [
  { extension: 'jpg', type: 'image/jpeg', test: (o) => o.subarray(0, 3).toString('hex') === 'ffd8ff' },
  { extension: 'png', type: 'image/png', test: (o) => o.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' },
  {
    extension: 'webp',
    type: 'image/webp',
    test: (o) => o.toString('latin1', 0, 4) === 'RIFF' && o.toString('latin1', 8, 12) === 'WEBP',
  },
];

/** Le format est lu dans le contenu, pas dans l'en-tête envoyé par le navigateur. */
export function reconnaitre(octets) {
  const format = FORMATS.find((f) => f.test(octets));
  if (!format) throw new ErreurApi(415, 'Format de photo non pris en charge (JPEG, PNG ou WebP)');
  return format;
}

export const typeDuFichier = (nom) => FORMATS.find((f) => nom.endsWith(`.${f.extension}`)).type;
