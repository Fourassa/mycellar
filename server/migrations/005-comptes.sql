-- Une cave par compte. Le premier compte, administrateur, reçoit tout ce qui existe déjà.
-- Exécuté avec foreign_keys = OFF : effacer une table reconstruite ne touche pas aux autres.
CREATE TABLE comptes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL DEFAULT 'membre' CHECK (role IN ('membre', 'admin')),
  google_sub TEXT UNIQUE,
  courriel TEXT UNIQUE COLLATE NOCASE,
  cree_le TEXT NOT NULL,
  vu_le TEXT,
  CHECK (role = 'admin' OR courriel IS NOT NULL)
);
INSERT INTO comptes (id, role, cree_le) VALUES (1, 'admin', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- Le jeton lui-même n'est jamais gardé, seulement son empreinte.
CREATE TABLE sessions (
  empreinte TEXT PRIMARY KEY,
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  expire_le INTEGER NOT NULL
);
CREATE INDEX sessions_compte ON sessions (compte_id);

CREATE TABLE reglages (
  nom TEXT PRIMARY KEY,
  valeur TEXT NOT NULL
);

-- Sans clé étrangère : supprimer puis recréer un compte ne rend pas les lectures du jour.
CREATE TABLE lectures (
  jour TEXT NOT NULL,
  compte_id INTEGER NOT NULL,
  nombre INTEGER NOT NULL,
  PRIMARY KEY (jour, compte_id)
);

CREATE TABLE bouteilles_comptes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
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
  modifie_le TEXT NOT NULL,
  garde_debut INTEGER,
  garde_fin INTEGER CHECK (garde_fin >= garde_debut),
  prix_centimes INTEGER CHECK (prix_centimes > 0),
  prix_source TEXT,
  prix_date TEXT
);
INSERT INTO bouteilles_comptes
  SELECT id, 1, domaine, cuvee, appellation, region, pays, couleur, millesime, contenance_cl, emplacement, notes, photo,
    cree_le, modifie_le, garde_debut, garde_fin, prix_centimes, prix_source, prix_date
  FROM bouteilles;
-- Le numéro d'une fiche effacée ne doit pas resservir.
DELETE FROM sqlite_sequence WHERE name = 'bouteilles_comptes';
INSERT INTO sqlite_sequence SELECT 'bouteilles_comptes', seq FROM sqlite_sequence WHERE name = 'bouteilles';
DROP TABLE bouteilles;
ALTER TABLE bouteilles_comptes RENAME TO bouteilles;
CREATE INDEX bouteilles_compte ON bouteilles (compte_id);

-- Deux personnes peuvent donner le même nom à leur zone.
CREATE TABLE zones_comptes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  nom TEXT NOT NULL COLLATE NOCASE,
  lignes INTEGER NOT NULL CHECK (lignes > 0),
  colonnes INTEGER NOT NULL CHECK (colonnes > 0),
  cree_le TEXT NOT NULL,
  UNIQUE (compte_id, nom)
);
INSERT INTO zones_comptes SELECT id, 1, nom, lignes, colonnes, cree_le FROM zones;
DROP TABLE zones;
ALTER TABLE zones_comptes RENAME TO zones;
