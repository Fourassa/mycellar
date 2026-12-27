-- Années de dégustation saisies à la main ; NULL laisse l'estimation s'appliquer.
ALTER TABLE bouteilles ADD COLUMN garde_debut INTEGER;
ALTER TABLE bouteilles ADD COLUMN garde_fin INTEGER CHECK (garde_fin >= garde_debut);
