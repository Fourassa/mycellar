CREATE TABLE bouteilles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  domaine TEXT NOT NULL,
  cuvee TEXT,
  appellation TEXT,
  region TEXT,
  pays TEXT,
  couleur TEXT,
  millesime INTEGER,
  contenance_cl REAL NOT NULL DEFAULT 75,
  emplacement TEXT,
  notes TEXT,
  photo TEXT,
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL
);

-- Le stock n'est jamais stocké : il se calcule à partir des mouvements.
CREATE TABLE mouvements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bouteille_id INTEGER NOT NULL REFERENCES bouteilles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('entree', 'sortie')),
  nombre INTEGER NOT NULL CHECK (nombre > 0),
  date TEXT NOT NULL,
  motif TEXT,
  cree_le TEXT NOT NULL
);

CREATE INDEX mouvements_bouteille ON mouvements (bouteille_id);
