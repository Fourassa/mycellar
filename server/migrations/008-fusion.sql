-- Photos en trop après la fusion de deux fiches : gardées avec la fiche restante.
CREATE TABLE photos_gardees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bouteille_id INTEGER NOT NULL REFERENCES bouteilles(id) ON DELETE CASCADE,
  nom TEXT NOT NULL
);
CREATE INDEX photos_gardees_bouteille ON photos_gardees (bouteille_id);
