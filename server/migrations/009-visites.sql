-- Session de l'administrateur ouverte sur le compte d'un membre. Une table à part laisse `sessions`
-- lisible par la version précédente du site, en cas de retour arrière.
CREATE TABLE visites (
  empreinte TEXT PRIMARY KEY REFERENCES sessions(empreinte) ON DELETE CASCADE,
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE
);
CREATE INDEX visites_compte ON visites (compte_id);
