import { z } from 'zod';
import { PRIX_MAX_CENTIMES } from '../public/shared/prix.js';

export const COULEURS = ['rouge', 'blanc', 'rosé', 'effervescent', 'moelleux', 'fortifié'];

const anneeMax = () => new Date().getFullYear() + 1;

const texte = (max) =>
  z.string().trim().max(max, `${max} caractères maximum`).nullish().transform((v) => v || null);

const date = z.iso.date('Date invalide');

export const Fiche = z.object({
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
  prix_centimes: z
    .int('Prix invalide')
    .positive('Le prix doit être supérieur à zéro')
    .max(PRIX_MAX_CENTIMES, 'Prix trop élevé')
    .nullish()
    .transform((v) => v ?? null),
  prix_source: texte(200),
  prix_date: date.nullish().transform((v) => v ?? null),
}).superRefine(({ prix_centimes, prix_source, prix_date }, ctx) => {
  // Un prix n'est jamais enregistré sans sa source et sa date, ni l'inverse.
  const signaler = (champ, message) => ctx.addIssue({ code: 'custom', path: [champ], message });
  if (prix_centimes === null) {
    if (prix_source || prix_date) signaler('prix_centimes', 'Indiquez le prix, ou effacez sa source et sa date');
    return;
  }
  if (!prix_source) signaler('prix_source', 'Indiquez la source du prix');
  if (!prix_date) signaler('prix_date', "Indiquez la date de l'estimation");
});

const nombre = z.int('Le nombre doit être entier').min(1, 'Au moins 1 bouteille').max(10000);

export const NouvelleFiche = Fiche.extend({ quantite: nombre.default(1), date: date.optional() });

export const Mouvement = z.object({
  type: z.enum(['entree', 'sortie'], 'Type de mouvement inconnu'),
  nombre,
  date: date.optional(),
  motif: texte(200),
});
