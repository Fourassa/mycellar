import { z } from 'zod';

export const COULEURS = ['rouge', 'blanc', 'rosé', 'effervescent', 'moelleux', 'fortifié'];

const anneeMax = () => new Date().getFullYear() + 1;

const texte = (max) =>
  z.string().trim().max(max, `${max} caractères maximum`).nullish().transform((v) => v || null);

const anneeGarde = z
  .int("L'année de garde doit être une année")
  .min(1800, 'Année de garde invalide')
  .max(2200, 'Année de garde invalide')
  .nullish()
  .transform((v) => v ?? null);

const Champs = z.object({
  domaine: z.string('Le domaine est obligatoire').trim().min(1, 'Le domaine est obligatoire').max(200),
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
  contenance_cl: z.number('Contenance invalide').positive('Contenance invalide').max(3000).default(75),
  emplacement: texte(200),
  notes: texte(5000),
  garde_debut: anneeGarde,
  garde_fin: anneeGarde,
});

const ordonnerGarde = (schema) =>
  schema.refine((f) => f.garde_debut === null || f.garde_fin === null || f.garde_debut <= f.garde_fin, {
    path: ['garde_fin'],
    message: 'La fin de garde doit suivre le début',
  });

export const Fiche = ordonnerGarde(Champs);

const nombre = z.int('Le nombre doit être entier').min(1, 'Au moins 1 bouteille').max(10000);

const date = z.iso.date('Date invalide');

export const NouvelleFiche = ordonnerGarde(Champs.extend({ quantite: nombre.default(1), date: date.optional() }));

export const Mouvement = z.object({
  type: z.enum(['entree', 'sortie'], 'Type de mouvement inconnu'),
  nombre,
  date: date.optional(),
  motif: texte(200),
});
