-- Estimation courante du prix d'une bouteille, en centimes d'euro.
-- Les trois champs sont renseignés ou effacés ensemble.
ALTER TABLE bouteilles ADD COLUMN prix_centimes INTEGER CHECK (prix_centimes > 0);
ALTER TABLE bouteilles ADD COLUMN prix_source TEXT;
ALTER TABLE bouteilles ADD COLUMN prix_date TEXT;
