// Types de bouteilles et champs propres à chacun, communs au navigateur et au serveur.

/** `tous` nomme le groupe dans le filtre de l'inventaire. */
export const TYPES = {
  vin: { nom: 'Vin', tous: 'Vins' },
  whisky: { nom: 'Whisky', tous: 'Whiskys' },
  rhum: { nom: 'Rhum', tous: 'Rhums' },
  spiritueux: { nom: 'Autre spiritueux', tous: 'Autres spiritueux' },
  autre: { nom: 'Autre', tous: 'Autres' },
};

/** Une fiche sans type est un vin. */
export const estVin = (bouteille) => (bouteille.type ?? 'vin') === 'vin';
export const estSpiritueux = ({ type }) => ['whisky', 'rhum', 'spiritueux'].includes(type);

const SANS_OBJET = {
  vin: ['age', 'degre'],
  whisky: ['appellation', 'couleur', 'garde_debut', 'garde_fin'],
  rhum: ['appellation', 'couleur', 'garde_debut', 'garde_fin'],
  // Une crème ou une bière porte une date limite, que l'on peut noter.
  spiritueux: ['appellation', 'couleur', 'garde_debut'],
  autre: ['appellation', 'couleur', 'garde_debut'],
};

export const aLeChamp = (type, champ) => !SANS_OBJET[type].includes(champ);

/** Vide les champs qui n'ont pas de sens pour ce type, par exemple la couleur d'un whisky. */
export const garderChampsDuType = (fiche) =>
  Object.fromEntries(Object.entries(fiche).map(([champ, valeur]) => [champ, aLeChamp(fiche.type, champ) ? valeur : null]));

/** En Europe, les spiritueux se vendent le plus souvent en 70 cl. */
export const contenanceHabituelle = (type) => (estSpiritueux({ type }) ? 70 : 75);
