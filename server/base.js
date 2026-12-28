import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { nomCase } from '../public/shared/rangement.js';
import { creerComptes } from './comptes.js';
import { ErreurApi } from './erreurs.js';

const MIGRATIONS = path.join(import.meta.dirname, 'migrations');

/** Limites d'une cave, sauf celle de l'administrateur : tout est stocké sur le même disque. */
export const LIMITES = { fiches: 500, zones: 30, places: 3000, mouvements: 1000, photos: 200 * 1024 * 1024 };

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
  db.exec('PRAGMA journal_mode = WAL;');
  migrer(db, dossier);
  db.exec('PRAGMA foreign_keys = ON;');

  const maintenant = () => new Date().toISOString();
  const cheminPhoto = (nom) => path.join(dossierPhotos, path.basename(nom));

  /** Tout ce qu'un compte peut lire ou changer. Chaque requête est limitée à ce compte. */
  function cave(compte) {
    // Le nom de table vient toujours de ce fichier.
    const compter = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE compte_id = ?`).get(compte.id).n;

    function limiter(limite, nombre, quoi) {
      if (compte.role !== 'admin' && nombre >= LIMITES[limite]) {
        throw new ErreurApi(409, `Limite atteinte : ${LIMITES[limite]} ${quoi} au maximum`);
      }
    }

    const taillePhoto = (nom) => (nom && fs.statSync(cheminPhoto(nom), { throwIfNoEntry: false })?.size) || 0;
    const nomsPhotos = () => db.prepare('SELECT photo, photo_arriere FROM bouteilles WHERE compte_id = ?').all(compte.id)
      .flatMap((b) => [b.photo, b.photo_arriere]).filter(Boolean)
      .concat(db.prepare('SELECT g.nom FROM photos_gardees g JOIN bouteilles b ON b.id = g.bouteille_id WHERE b.compte_id = ?').all(compte.id).map((g) => g.nom));
    const photosGardees = (id) => db.prepare('SELECT id, nom FROM photos_gardees WHERE bouteille_id = ? ORDER BY id').all(id);
    const octetsPhotos = () => nomsPhotos().reduce((somme, nom) => somme + taillePhoto(nom), 0);

    function lire(id) {
      const ligne = db.prepare(`${SELECTION} WHERE b.id = ? AND b.compte_id = ?`).get(id, compte.id);
      if (!ligne) throw new ErreurApi(404, "Cette bouteille n'existe pas");
      const places = db.prepare(`${PLACES} WHERE p.bouteille_id = ? ${ORDRE_PLACES}`).all(id);
      return { ...sansCompte(ligne), places: places.map(sansBouteille), photos_gardees: photosGardees(id).map((g) => g.id) };
    }

    function lister() {
      const places = Map.groupBy(db.prepare(`${PLACES} WHERE z.compte_id = ? ${ORDRE_PLACES}`).all(compte.id), (p) => p.bouteille_id);
      return db.prepare(`${SELECTION} WHERE b.compte_id = ? ORDER BY b.domaine COLLATE NOCASE, b.millesime`).all(compte.id)
        .map((b) => ({ ...sansCompte(b), places: (places.get(b.id) ?? []).map(sansBouteille) }));
    }

    // Les colonnes viennent des clés validées par le schéma de la fiche, jamais du client.
    function creer({ quantite, date, places = [], ...fiche }) {
      return transaction(db, () => {
        limiter('fiches', compter('bouteilles'), 'fiches');
        const valeurs = { ...fiche, compte_id: compte.id, cree_le: maintenant(), modifie_le: maintenant() };
        const colonnes = Object.keys(valeurs);
        const { lastInsertRowid } = db
          .prepare(`INSERT INTO bouteilles (${colonnes}) VALUES (${colonnes.map((c) => `:${c}`)})`)
          .run(valeurs);
        ajouterMouvement(lastInsertRowid, { type: 'entree', nombre: quantite, date, motif: null });
        for (const place of places) ranger(lastInsertRowid, place);
        return lire(lastInsertRowid);
      });
    }

    function modifier(id, fiche) {
      lire(id);
      const valeurs = { ...fiche, modifie_le: maintenant() };
      const affectations = Object.keys(valeurs).map((c) => `${c} = :${c}`);
      db.prepare(`UPDATE bouteilles SET ${affectations} WHERE id = :id AND compte_id = :compte_id`).run({ ...valeurs, id, compte_id: compte.id });
      return lire(id);
    }

    function supprimer(id) {
      const { photo, photo_arriere } = lire(id);
      const noms = [photo, photo_arriere, ...photosGardees(id).map((g) => g.nom)].filter(Boolean);
      db.prepare('DELETE FROM bouteilles WHERE id = ? AND compte_id = ?').run(id, compte.id);
      for (const nom of noms) fs.rmSync(cheminPhoto(nom), { force: true });
    }

    /** Réunit deux fiches de la même bouteille : `autre` disparaît, mais rien de ce qu'elle contient. */
    function fusionner(id, { autre, fiche, photo_autre }) {
      if (autre === id) throw new ErreurApi(400, 'Choisissez deux fiches différentes');
      const [gardee, absorbee] = [lire(id), lire(autre)];
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM mouvements WHERE bouteille_id IN (?, ?)').get(id, autre);
      limiter('mouvements', n - 1, 'mouvements par fiche');
      for (const table of ['mouvements', 'places', 'photos_gardees']) {
        db.prepare(`UPDATE ${table} SET bouteille_id = ? WHERE bouteille_id = ?`).run(id, autre);
      }
      const [devant, second] = photo_autre ? [absorbee, gardee] : [gardee, absorbee];
      const retenues = { photo: devant.photo ?? second.photo, photo_arriere: devant.photo_arriere ?? second.photo_arriere };
      for (const nom of [gardee, absorbee].flatMap((b) => [b.photo, b.photo_arriere])) {
        if (nom && !Object.values(retenues).includes(nom)) db.prepare('INSERT INTO photos_gardees (bouteille_id, nom) VALUES (?, ?)').run(id, nom);
      }
      db.prepare('DELETE FROM bouteilles WHERE id = ? AND compte_id = ?').run(autre, compte.id);
      return modifier(id, { ...fiche, ...retenues });
    }

    function ajouterMouvement(id, { type, nombre, date, motif, places: liberees = [] }) {
      const { quantite, places } = lire(id);
      limiter('mouvements', db.prepare('SELECT COUNT(*) AS n FROM mouvements WHERE bouteille_id = ?').get(id).n, 'mouvements par fiche');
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
      const zone = db.prepare(`${ZONES} WHERE z.id = ? AND z.compte_id = ?`).get(id, compte.id);
      if (!zone) throw new ErreurApi(404, "Cette zone n'existe pas");
      return zone;
    }

    const listerZones = () => db.prepare(`${ZONES} WHERE z.compte_id = ? ORDER BY z.nom COLLATE NOCASE`).all(compte.id);

    function verifierNomLibre(nom, saufId) {
      const cle = (texte) => texte.toLocaleLowerCase('fr');
      if (listerZones().some((z) => z.id !== saufId && cle(z.nom) === cle(nom))) {
        throw new ErreurApi(409, `Une zone s'appelle déjà « ${nom} »`);
      }
    }

    function creerZone({ nom, lignes, colonnes }) {
      limiter('zones', compter('zones'), 'zones');
      verifierNomLibre(nom);
      const { lastInsertRowid } = db
        .prepare('INSERT INTO zones (compte_id, nom, lignes, colonnes, cree_le) VALUES (?, ?, ?, ?, ?)')
        .run(compte.id, nom, lignes, colonnes, maintenant());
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
      db.prepare('UPDATE zones SET nom = ?, lignes = ?, colonnes = ? WHERE id = ? AND compte_id = ?').run(nom, lignes, colonnes, id, compte.id);
      return lireZone(id);
    }

    function supprimerZone(id) {
      lireZone(id);
      db.prepare('DELETE FROM zones WHERE id = ? AND compte_id = ?').run(id, compte.id);
    }

    function verifierCaseLibre(zone_id, ligne, colonne) {
      const zone = lireZone(zone_id);
      const nom = nomCase({ ligne, colonne });
      if (ligne > zone.lignes || colonne > zone.colonnes) throw new ErreurApi(400, `La case ${nom} n'existe pas dans « ${zone.nom} »`);
      const occupant = db
        .prepare('SELECT b.domaine FROM places p JOIN bouteilles b ON b.id = p.bouteille_id WHERE p.zone_id = ? AND p.ligne = ? AND p.colonne = ?')
        .get(zone_id, ligne, colonne);
      if (occupant) throw new ErreurApi(409, `La case ${nom} est déjà occupée par ${occupant.domaine}`);
    }

    function ranger(id, { zone_id, ligne, colonne }) {
      const { quantite, places } = lire(id);
      verifierCaseLibre(zone_id, ligne, colonne);
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM places p JOIN zones z ON z.id = p.zone_id WHERE z.compte_id = ?').get(compte.id);
      limiter('places', n, 'bouteilles rangées');
      if (places.length >= quantite) throw new ErreurApi(409, 'Toutes les bouteilles de cette fiche sont déjà rangées');
      db.prepare('INSERT INTO places (zone_id, ligne, colonne, bouteille_id) VALUES (?, ?, ?, ?)').run(zone_id, ligne, colonne, id);
      return lire(id);
    }

    /** Tout ou rien : si une case est prise, l'entrée en cave n'est pas comptée non plus. */
    function entrerEtRanger(id, { entrees, date, places }) {
      if (entrees) ajouterMouvement(id, { type: 'entree', nombre: entrees, date, motif: null });
      for (const place of places) ranger(id, place);
      return lire(id);
    }

    function retirerDeLaCase(id, place) {
      lire(id);
      const { changes } = db.prepare('DELETE FROM places WHERE id = ? AND bouteille_id = ?').run(place, id);
      if (!changes) throw new ErreurApi(404, "Cette bouteille n'est plus dans cette case");
      return lire(id);
    }

    /**
     * Change plusieurs bouteilles de case d'un coup, ou aucune si une seule case pose problème.
     * Deux bouteilles qui prennent chacune la case de l'autre sont échangées.
     */
    function changerDeCase(deplacements) {
      const ids = new Set(deplacements.map((d) => d.place));
      if (ids.size < deplacements.length) throw new ErreurApi(400, 'La même bouteille est déplacée deux fois');
      const lignes = deplacements.map(({ place }) => {
        const trouvee = db
          .prepare('SELECT p.id, p.bouteille_id FROM places p JOIN zones z ON z.id = p.zone_id WHERE p.id = ? AND z.compte_id = ?')
          .get(place, compte.id);
        if (!trouvee) throw new ErreurApi(409, 'Le rangement a changé entre-temps. Rechargez la page.');
        return trouvee;
      });
      // Toutes les cases de départ sont libérées avant de remplir celles d'arrivée.
      for (const { id } of lignes) db.prepare('DELETE FROM places WHERE id = ?').run(id);
      deplacements.forEach(({ zone_id, ligne, colonne }, i) => {
        verifierCaseLibre(zone_id, ligne, colonne);
        db.prepare('INSERT INTO places (id, zone_id, ligne, colonne, bouteille_id) VALUES (?, ?, ?, ?, ?)')
          .run(lignes[i].id, zone_id, ligne, colonne, lignes[i].bouteille_id);
      });
    }

    /** `face` est la colonne à remplir : « photo » pour l'étiquette de devant, « photo_arriere » pour l'autre. */
    function enregistrerPhoto(id, face, octets, extension) {
      const { [face]: ancienne } = lire(id);
      if (compte.role !== 'admin' && octetsPhotos() - taillePhoto(ancienne) + octets.length > LIMITES.photos) {
        throw new ErreurApi(409, `Vos photos occupent déjà ${LIMITES.photos / 1024 / 1024} Mo, la limite par compte`);
      }
      // Un nom nouveau à chaque envoi évite qu'un navigateur garde l'ancienne photo.
      const nom = `${id}-${Date.now()}${face === 'photo' ? '' : '-arriere'}.${extension}`;
      fs.writeFileSync(cheminPhoto(nom), octets);
      db.prepare(`UPDATE bouteilles SET ${face} = ?, modifie_le = ? WHERE id = ? AND compte_id = ?`).run(nom, maintenant(), id, compte.id);
      if (ancienne && ancienne !== nom) fs.rmSync(cheminPhoto(ancienne), { force: true });
      return lire(id);
    }

    function lirePhoto(id, face) {
      return ouvrirPhoto(lire(id)[face]);
    }

    function lirePhotoGardee(id, photo) {
      lire(id);
      return ouvrirPhoto(photosGardees(id).find((g) => g.id === photo)?.nom);
    }

    function ouvrirPhoto(nom) {
      if (!nom || !fs.existsSync(cheminPhoto(nom))) throw new ErreurApi(404, 'Pas de photo');
      return { nom, octets: fs.readFileSync(cheminPhoto(nom)) };
    }

    return {
      lister,
      lire,
      creer,
      modifier,
      supprimer,
      fusionner: (id, fusion) => transaction(db, () => fusionner(id, fusion)),
      ajouterMouvement: (id, mouvement) => transaction(db, () => ajouterMouvement(id, mouvement)),
      listerZones,
      creerZone,
      modifierZone,
      supprimerZone,
      ranger,
      entrerEtRanger: (id, rangement) => transaction(db, () => entrerEtRanger(id, rangement)),
      retirerDeLaCase,
      changerDeCase: (deplacements) => transaction(db, () => changerDeCase(deplacements)),
      listerMouvements: (id) => {
        lire(id);
        return db
          .prepare('SELECT id, type, nombre, date, motif FROM mouvements WHERE bouteille_id = ? ORDER BY date DESC, id DESC')
          .all(id);
      },
      enregistrerPhoto,
      lirePhoto,
      lirePhotoGardee,
      occupation: () => ({ fiches: compter('bouteilles'), octets_photos: octetsPhotos() }),
      /** Avant la suppression du compte : ses fiches partent ensuite avec lui. */
      effacerPhotos: () => nomsPhotos().forEach((nom) => fs.rmSync(cheminPhoto(nom), { force: true })),
    };
  }

  return { cave, comptes: creerComptes(db), fermer: () => db.close() };
}

const sansCompte = ({ compte_id, ...ligne }) => ligne;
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
function migrer(db, dossier) {
  // Sans effet dans une transaction, d'où sa place ici. Les liens sont contrôlés après chaque fichier.
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('CREATE TABLE IF NOT EXISTS migrations (nom TEXT PRIMARY KEY, appliquee_le TEXT NOT NULL)');
  const faites = new Set(db.prepare('SELECT nom FROM migrations').all().map((l) => l.nom));
  if (faites.size && !faites.has('005-comptes.sql')) {
    // Copie de sécurité : cette migration reconstruit des tables déjà remplies.
    const copie = path.join(dossier, 'cave-avant-comptes.sqlite');
    fs.rmSync(copie, { force: true });
    db.prepare('VACUUM INTO ?').run(copie);
  }
  for (const nom of fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    if (faites.has(nom)) continue;
    transaction(db, () => {
      db.exec(fs.readFileSync(path.join(MIGRATIONS, nom), 'utf8'));
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error(`Migration ${nom} : liens rompus entre les tables`);
      db.prepare('INSERT INTO migrations VALUES (?, ?)').run(nom, new Date().toISOString());
    });
  }
}
