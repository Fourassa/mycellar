import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ErreurApi } from './erreurs.js';

const MIGRATIONS = path.join(import.meta.dirname, 'migrations');

const SELECTION = `
  SELECT b.*, COALESCE((
    SELECT SUM(CASE m.type WHEN 'entree' THEN m.nombre ELSE -m.nombre END)
    FROM mouvements m WHERE m.bouteille_id = b.id
  ), 0) AS quantite
  FROM bouteilles b`;

export function ouvrirBase(dossier) {
  const dossierPhotos = path.join(dossier, 'photos');
  fs.mkdirSync(dossierPhotos, { recursive: true });
  const db = new DatabaseSync(path.join(dossier, 'cave.sqlite'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrer(db);

  const maintenant = () => new Date().toISOString();
  const cheminPhoto = (nom) => path.join(dossierPhotos, path.basename(nom));

  function lire(id) {
    const ligne = db.prepare(`${SELECTION} WHERE b.id = ?`).get(id);
    if (!ligne) throw new ErreurApi(404, "Cette bouteille n'existe pas");
    return ligne;
  }

  // Les colonnes viennent des clés validées par le schéma de la fiche, jamais du client.
  function creer({ quantite, date, ...fiche }) {
    return transaction(db, () => {
      const valeurs = { ...fiche, cree_le: maintenant(), modifie_le: maintenant() };
      const colonnes = Object.keys(valeurs);
      const { lastInsertRowid } = db
        .prepare(`INSERT INTO bouteilles (${colonnes}) VALUES (${colonnes.map((c) => `:${c}`)})`)
        .run(valeurs);
      ajouterMouvement(lastInsertRowid, { type: 'entree', nombre: quantite, date, motif: null });
      return lire(lastInsertRowid);
    });
  }

  function modifier(id, fiche) {
    lire(id);
    const valeurs = { ...fiche, modifie_le: maintenant() };
    const affectations = Object.keys(valeurs).map((c) => `${c} = :${c}`);
    db.prepare(`UPDATE bouteilles SET ${affectations} WHERE id = :id`).run({ ...valeurs, id });
    return lire(id);
  }

  function supprimer(id) {
    const { photo } = lire(id);
    db.prepare('DELETE FROM bouteilles WHERE id = ?').run(id);
    if (photo) fs.rmSync(cheminPhoto(photo), { force: true });
  }

  function ajouterMouvement(id, { type, nombre, date, motif }) {
    const { quantite } = lire(id);
    if (type === 'sortie' && nombre > quantite) {
      throw new ErreurApi(409, `Il ne reste que ${quantite} bouteille${quantite > 1 ? 's' : ''} en cave`);
    }
    db.prepare(
      'INSERT INTO mouvements (bouteille_id, type, nombre, date, motif, cree_le) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, type, nombre, date ?? maintenant().slice(0, 10), motif, maintenant());
    return lire(id);
  }

  function enregistrerPhoto(id, octets, extension) {
    const { photo: ancienne } = lire(id);
    // Un nom nouveau à chaque envoi évite qu'un navigateur garde l'ancienne photo.
    const nom = `${id}-${Date.now()}.${extension}`;
    fs.writeFileSync(cheminPhoto(nom), octets);
    db.prepare('UPDATE bouteilles SET photo = ?, modifie_le = ? WHERE id = ?').run(nom, maintenant(), id);
    if (ancienne && ancienne !== nom) fs.rmSync(cheminPhoto(ancienne), { force: true });
    return lire(id);
  }

  function lirePhoto(id) {
    const { photo } = lire(id);
    if (!photo || !fs.existsSync(cheminPhoto(photo))) throw new ErreurApi(404, 'Pas de photo');
    return { nom: photo, octets: fs.readFileSync(cheminPhoto(photo)) };
  }

  return {
    lister: () => db.prepare(`${SELECTION} ORDER BY b.domaine COLLATE NOCASE, b.millesime`).all(),
    lire,
    creer,
    modifier,
    supprimer,
    ajouterMouvement,
    listerMouvements: (id) => {
      lire(id);
      return db
        .prepare('SELECT id, type, nombre, date, motif FROM mouvements WHERE bouteille_id = ? ORDER BY date DESC, id DESC')
        .all(id);
    },
    enregistrerPhoto,
    lirePhoto,
    fermer: () => db.close(),
  };
}

function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultat = action();
    db.exec('COMMIT');
    return resultat;
  } catch (erreur) {
    db.exec('ROLLBACK');
    throw erreur;
  }
}

/** Applique une seule fois chaque fichier de migrations/, dans l'ordre des noms. */
function migrer(db) {
  db.exec('CREATE TABLE IF NOT EXISTS migrations (nom TEXT PRIMARY KEY, appliquee_le TEXT NOT NULL)');
  const faites = new Set(db.prepare('SELECT nom FROM migrations').all().map((l) => l.nom));
  for (const nom of fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    if (faites.has(nom)) continue;
    transaction(db, () => {
      db.exec(fs.readFileSync(path.join(MIGRATIONS, nom), 'utf8'));
      db.prepare('INSERT INTO migrations VALUES (?, ?)').run(nom, new Date().toISOString());
    });
  }
}
