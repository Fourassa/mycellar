import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { nomCase } from '../public/shared/rangement.js';
import { ErreurApi } from './erreurs.js';

const MIGRATIONS = path.join(import.meta.dirname, 'migrations');

const SELECTION = `
  SELECT b.*, COALESCE((
    SELECT SUM(CASE m.type WHEN 'entree' THEN m.nombre ELSE -m.nombre END)
    FROM mouvements m WHERE m.bouteille_id = b.id
  ), 0) AS quantite
  FROM bouteilles b`;

const PLACES = `
  SELECT p.id, p.bouteille_id, p.zone_id, z.nom AS zone, p.ligne, p.colonne
  FROM places p JOIN zones z ON z.id = p.zone_id`;
const ORDRE_PLACES = 'ORDER BY z.nom COLLATE NOCASE, p.ligne, p.colonne';

const ZONES = `
  SELECT z.id, z.nom, z.lignes, z.colonnes, (SELECT COUNT(*) FROM places p WHERE p.zone_id = z.id) AS occupees
  FROM zones z`;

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
    const places = db.prepare(`${PLACES} WHERE p.bouteille_id = ? ${ORDRE_PLACES}`).all(id);
    return { ...ligne, places: places.map(sansBouteille) };
  }

  function lister() {
    const places = Map.groupBy(db.prepare(`${PLACES} ${ORDRE_PLACES}`).all(), (p) => p.bouteille_id);
    return db.prepare(`${SELECTION} ORDER BY b.domaine COLLATE NOCASE, b.millesime`).all()
      .map((b) => ({ ...b, places: (places.get(b.id) ?? []).map(sansBouteille) }));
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

  function ajouterMouvement(id, { type, nombre, date, motif, places: liberees = [] }) {
    const { quantite, places } = lire(id);
    if (type === 'sortie' && nombre > quantite) {
      throw new ErreurApi(409, `Il ne reste que ${quantite} bouteille${quantite > 1 ? 's' : ''} en cave`);
    }
    if (type === 'sortie') libererPlaces(places, liberees, nombre, quantite - nombre);
    db.prepare(
      'INSERT INTO mouvements (bouteille_id, type, nombre, date, motif, cree_le) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, type, nombre, date ?? maintenant().slice(0, 10), motif, maintenant());
    return lire(id);
  }

  /** Une sortie ne laisse jamais plus de bouteilles rangées que de bouteilles en cave. */
  function libererPlaces(places, choisies, nombre, reste) {
    const ids = reste === 0 ? places.map((p) => p.id) : [...new Set(choisies)];
    if (ids.some((place) => !places.some((p) => p.id === place))) {
      throw new ErreurApi(409, 'Le rangement a changé entre-temps. Rechargez la page.');
    }
    if (ids.length > nombre) throw new ErreurApi(400, 'Plus de cases choisies que de bouteilles sorties');
    if (places.length - ids.length > reste) throw new ErreurApi(409, 'Indiquez de quelles cases viennent les bouteilles sorties');
    for (const place of ids) db.prepare('DELETE FROM places WHERE id = ?').run(place);
  }

  function lireZone(id) {
    const zone = db.prepare(`${ZONES} WHERE z.id = ?`).get(id);
    if (!zone) throw new ErreurApi(404, "Cette zone n'existe pas");
    return zone;
  }

  const listerZones = () => db.prepare(`${ZONES} ORDER BY z.nom COLLATE NOCASE`).all();

  function verifierNomLibre(nom, saufId) {
    const cle = (texte) => texte.toLocaleLowerCase('fr');
    if (listerZones().some((z) => z.id !== saufId && cle(z.nom) === cle(nom))) {
      throw new ErreurApi(409, `Une zone s'appelle déjà « ${nom} »`);
    }
  }

  function creerZone({ nom, lignes, colonnes }) {
    verifierNomLibre(nom);
    const { lastInsertRowid } = db
      .prepare('INSERT INTO zones (nom, lignes, colonnes, cree_le) VALUES (?, ?, ?, ?)')
      .run(nom, lignes, colonnes, maintenant());
    return lireZone(lastInsertRowid);
  }

  function modifierZone(id, { nom, lignes, colonnes }) {
    lireZone(id);
    verifierNomLibre(nom, id);
    const { hors } = db
      .prepare('SELECT COUNT(*) AS hors FROM places WHERE zone_id = ? AND (ligne > ? OR colonne > ?)')
      .get(id, lignes, colonnes);
    if (hors) {
      throw new ErreurApi(409, `Cette taille supprimerait ${hors} case${hors > 1 ? 's' : ''} où une bouteille est rangée. Videz-les d'abord.`);
    }
    db.prepare('UPDATE zones SET nom = ?, lignes = ?, colonnes = ? WHERE id = ?').run(nom, lignes, colonnes, id);
    return lireZone(id);
  }

  function supprimerZone(id) {
    lireZone(id);
    db.prepare('DELETE FROM zones WHERE id = ?').run(id);
  }

  function ranger(id, { zone_id, ligne, colonne }) {
    const { quantite, places } = lire(id);
    const zone = lireZone(zone_id);
    const nom = nomCase({ ligne, colonne });
    if (ligne > zone.lignes || colonne > zone.colonnes) throw new ErreurApi(400, `La case ${nom} n'existe pas dans « ${zone.nom} »`);
    const occupant = db
      .prepare('SELECT b.domaine FROM places p JOIN bouteilles b ON b.id = p.bouteille_id WHERE p.zone_id = ? AND p.ligne = ? AND p.colonne = ?')
      .get(zone_id, ligne, colonne);
    if (occupant) throw new ErreurApi(409, `La case ${nom} est déjà occupée par ${occupant.domaine}`);
    if (places.length >= quantite) throw new ErreurApi(409, 'Toutes les bouteilles de cette fiche sont déjà rangées');
    db.prepare('INSERT INTO places (zone_id, ligne, colonne, bouteille_id) VALUES (?, ?, ?, ?)').run(zone_id, ligne, colonne, id);
    return lire(id);
  }

  function retirerDeLaCase(id, place) {
    lire(id);
    const { changes } = db.prepare('DELETE FROM places WHERE id = ? AND bouteille_id = ?').run(place, id);
    if (!changes) throw new ErreurApi(404, "Cette bouteille n'est plus dans cette case");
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
    lister,
    lire,
    creer,
    modifier,
    supprimer,
    ajouterMouvement: (id, mouvement) => transaction(db, () => ajouterMouvement(id, mouvement)),
    listerZones,
    creerZone,
    modifierZone,
    supprimerZone,
    ranger,
    retirerDeLaCase,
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

const sansBouteille = ({ bouteille_id, ...place }) => place;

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
