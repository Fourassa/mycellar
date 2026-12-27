-- Espaces de la cave, choisis par l'utilisateur. Les colonnes s'affichent en lettres : 1 = A.
CREATE TABLE zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL UNIQUE COLLATE NOCASE,
  lignes INTEGER NOT NULL CHECK (lignes > 0),
  colonnes INTEGER NOT NULL CHECK (colonnes > 0),
  cree_le TEXT NOT NULL
);

-- Une ligne par bouteille rangée. Les bouteilles sans case restent « à ranger ».
-- L'ancien champ libre bouteilles.emplacement est conservé tel quel.
CREATE TABLE places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone_id INTEGER NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  ligne INTEGER NOT NULL CHECK (ligne > 0),
  colonne INTEGER NOT NULL CHECK (colonne > 0),
  bouteille_id INTEGER NOT NULL REFERENCES bouteilles(id) ON DELETE CASCADE,
  UNIQUE (zone_id, ligne, colonne)
);

CREATE INDEX places_bouteille ON places (bouteille_id);
