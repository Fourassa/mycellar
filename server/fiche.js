import { z } from 'zod';
import { PRIX_MAX_CENTIMES } from '../public/shared/prix.js';
import { COLONNES_MAX, LIGNES_MAX } from '../public/shared/rangement.js';
import { garderChampsDuType, TYPES } from '../public/shared/types.js';

export const COULEURS = ['rouge', 'blanc', 'rosé', 'effervescent', 'moelleux', 'fortifié'];

const anneeMax = () => new Date().getFullYear() + 1;

const texte = (max) =>
  z.string().trim().max(max, `${max} caractères maximum`).nullish().transform((v) => v || null);

const date = z.iso.date('Date invalide');

const anneeGarde = z
  .int("L'année de garde doit être une année")
  .min(1800, 'Année de garde invalide')
  .max(2200, 'Année de garde invalide')
  .nullish()
  .transform((v) => v ?? null);

const Champs = z.object({
  type: z.enum(Object.keys(TYPES), 'Type de bouteille inconnu').default('vin'),
  domaine: z.string('Le nom est obligatoire').trim().min(1, 'Le nom est obligatoire').max(200),
  cuvee: texte(200),
  appellation: texte(200),
  region: texte(200),
  pays: texte(100),
  couleur: z.enum(COULEURS, 'Couleur inconnue').nullish().transform((v) => v ?? null),
  millesime: z
    .int('Le millésime doit être une année')
    .min(1800, 'Millésime trop ancien')
    .refine((v) => v <= anneeMax(), 'Millésime dans le futur')
    .nullish()
    .transform((v) => v ?? null),
  age: z.int("L'âge doit être un nombre entier").min(1, 'Âge invalide').max(150, 'Âge invalide').nullish().transform((v) => v ?? null),
  degre: z.number('Degré invalide').min(0, 'Degré invalide').max(100, 'Degré invalide').nullish().transform((v) => v ?? null),
  contenance_cl: z.number('Contenance invalide').positive('Contenance invalide').max(3000).default(75),
  emplacement: texte(200),
  notes: texte(5000),
  garde_debut: anneeGarde,
  garde_fin: anneeGarde,
  prix_centimes: z
    .int('Prix invalide')
    .positive('Le prix doit être supérieur à zéro')
    .max(PRIX_MAX_CENTIMES, 'Prix trop élevé')
    .nullish()
    .transform((v) => v ?? null),
  prix_source: texte(200),
  prix_date: date.nullish().transform((v) => v ?? null),
});

const ordonnerGarde = (schema) =>
  schema.refine((f) => f.garde_debut === null || f.garde_fin === null || f.garde_debut <= f.garde_fin, {
    path: ['garde_fin'],
    message: 'La fin de garde doit suivre le début',
  });

/** Un prix n'est jamais enregistré sans sa source et sa date, ni l'inverse. */
const sourcerPrix = (schema) =>
  schema.superRefine(({ prix_centimes, prix_source, prix_date }, ctx) => {
    const signaler = (champ, message) => ctx.addIssue({ code: 'custom', path: [champ], message });
    if (prix_centimes === null) {
      if (prix_source || prix_date) signaler('prix_centimes', 'Indiquez le prix, ou effacez sa source et sa date');
      return;
    }
    if (!prix_source) signaler('prix_source', 'Indiquez la source du prix');
    if (!prix_date) signaler('prix_date', "Indiquez la date de l'estimation");
  });

const verifier = (schema) => sourcerPrix(ordonnerGarde(schema)).transform(garderChampsDuType);

export const Fiche = verifier(Champs);

/** `fiche` est le résultat voulu ; `photo_autre` met en avant la photo de la fiche absorbée. */
export const Fusion = z.object({
  autre: z.int('Fiche inconnue').positive('Fiche inconnue'),
  fiche: Fiche,
  photo_autre: z.boolean().default(false),
});

const nombre = z.int('Le nombre doit être entier').min(1, 'Au moins 1 bouteille').max(10000);


export const Mouvement = z.object({
  type: z.enum(['entree', 'sortie'], 'Type de mouvement inconnu'),
  nombre,
  date: date.optional(),
  motif: texte(200),
  places: z.array(z.int().positive()).max(10000).optional(),
});

const dimension = (nom, max) => z.int(`${nom} : nombre entier attendu`).min(1, `${nom} : au moins 1`).max(max, `${nom} : ${max} au maximum`);

export const Zone = z.object({
  nom: z.string('Le nom est obligatoire').trim().min(1, 'Le nom est obligatoire').max(60, '60 caractères maximum'),
  colonnes: dimension('Colonnes', COLONNES_MAX),
  lignes: dimension('Lignes', LIGNES_MAX),
});

export const Place = z.object({
  zone_id: z.int('Zone inconnue').positive('Zone inconnue'),
  colonne: dimension('Colonne', COLONNES_MAX),
  ligne: dimension('Ligne', LIGNES_MAX),
});

const places = z.array(Place).max(1000, '1000 bouteilles à la fois au maximum');

/** `places` range tout de suite les bouteilles de cette première entrée. */
export const NouvelleFiche = verifier(Champs.extend({ quantite: nombre.default(1), date: date.optional(), places: places.default([]) }));

/** Range des bouteilles d'une fiche existante, dont `entrees` nouvelles. */
export const Rangement = z.object({
  entrees: z.int('Le nombre doit être entier').min(0).max(10000).default(0),
  date: date.optional(),
  places,
});

export const Deplacements = z.object({
  deplacements: z.array(Place.extend({ place: z.int().positive() })).min(1, 'Aucune bouteille à déplacer').max(1000, '1000 bouteilles à la fois au maximum'),
});

export const Courriel = z.object({
  courriel: z.string('Adresse e-mail invalide').trim().toLowerCase().max(254).pipe(z.email('Adresse e-mail invalide')),
});

export const Code = z.object({
  demande: z.string().max(100),
  code: z.string('Code obligatoire').max(20, 'Code invalide'),
});

export const Reglages = z.object({
  inscriptions_ouvertes: z.boolean(),
  comptes_max: z.int('Nombre entier attendu').min(1, 'Au moins 1').max(1000, '1000 au maximum'),
  informations: z.string().trim().max(10000, '10 000 caractères maximum'),
}).refine((r) => !r.inscriptions_ouvertes || (r.informations && !/[[\]]/.test(r.informations)), {
  path: ['informations'],
  message: "Avant d'ouvrir les inscriptions, relisez ce texte et remplacez les passages entre crochets",
});
