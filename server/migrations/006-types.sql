-- Le vin reste le cas courant : toutes les fiches existantes sont des vins.
ALTER TABLE bouteilles ADD COLUMN type TEXT NOT NULL DEFAULT 'vin';
-- Âge en années et degré en % vol., pour les bouteilles autres que le vin.
ALTER TABLE bouteilles ADD COLUMN age INTEGER;
ALTER TABLE bouteilles ADD COLUMN degre REAL;
