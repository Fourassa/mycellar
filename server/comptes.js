import crypto from 'node:crypto';
import { ErreurApi } from './erreurs.js';

export const DUREE_SESSION = 30 * 24 * 3600 * 1000;
const SESSIONS_MAX = 20;
/** Quota gratuit commun à tout le site : la part des membres est plafonnée pour qu'il en reste. */
export const LECTURES_PAR_JOUR = { compte: 100, membres: 400 };
const NOUVEAUX_PAR_JOUR = 20;
const COMPTES_MAX = 50;

const empreinte = (jeton) => crypto.createHash('sha256').update(jeton).digest('hex');

/** Comptes, sessions, réglages du site et lectures d'étiquettes du jour. */
export function creerComptes(db) {
  const maintenant = () => new Date().toISOString();
  const COLONNES = 'id, role, google_sub, courriel, cree_le, vu_le';
  const trouver = (condition, valeur) => db.prepare(`SELECT ${COLONNES} FROM comptes WHERE ${condition}`).get(valeur) ?? null;
  const parId = (id) => trouver('id = ?', id);
  const parCourriel = (courriel) => trouver('courriel = ?', courriel);
  const nombre = () => db.prepare('SELECT COUNT(*) AS n FROM comptes').get().n;

  const reglage = (nom) => db.prepare('SELECT valeur FROM reglages WHERE nom = ?').get(nom)?.valeur;
  const reglages = () => ({
    inscriptions_ouvertes: reglage('inscriptions_ouvertes') === '1',
    comptes_max: Number(reglage('comptes_max') ?? COMPTES_MAX),
    informations: reglage('informations') ?? null,
  });

  function verifierPlace() {
    const { inscriptions_ouvertes, comptes_max } = reglages();
    if (!inscriptions_ouvertes) throw new ErreurApi(403, 'Les inscriptions sont fermées');
    const recents = db.prepare('SELECT COUNT(*) AS n FROM comptes WHERE cree_le > ?').get(new Date(Date.now() - 24 * 3600 * 1000).toISOString()).n;
    if (nombre() >= comptes_max || recents >= NOUVEAUX_PAR_JOUR) {
      throw new ErreurApi(403, "Le site n'accepte plus de nouveaux comptes pour le moment");
    }
  }

  return {
    parId,
    parCourriel,
    parGoogle: (sub) => trouver('google_sub = ?', sub),
    administrateur: () => trouver('role = ?', 'admin'),
    lister: () => db.prepare(`SELECT ${COLONNES} FROM comptes ORDER BY id`).all(),
    verifierPlace,

    inscrire({ sub = null, courriel }) {
      verifierPlace();
      const { lastInsertRowid } = db.prepare('INSERT INTO comptes (google_sub, courriel, cree_le) VALUES (?, ?, ?)').run(sub, courriel, maintenant());
      return parId(lastInsertRowid);
    },

    /** L'administrateur n'a pas d'adresse au départ : il prend celle du compte Google relié. */
    relierGoogle(compte, { sub, courriel }) {
      const adresse = compte.role === 'admin' ? courriel : compte.courriel;
      const occupant = trouver('google_sub = ?', sub) ?? parCourriel(adresse);
      if (occupant && occupant.id !== compte.id) throw new ErreurApi(409, 'Ce compte Google est déjà utilisé par une autre cave');
      db.prepare('UPDATE comptes SET google_sub = ?, courriel = ? WHERE id = ?').run(sub, adresse, compte.id);
    },

    supprimer(id) {
      db.prepare('DELETE FROM comptes WHERE id = ?').run(id);
    },

    ouvrirSession(id) {
      const jeton = crypto.randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM sessions WHERE expire_le < ?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(empreinte(jeton), id, Date.now() + DUREE_SESSION);
      db.prepare(`DELETE FROM sessions WHERE compte_id = ? AND empreinte NOT IN (
        SELECT empreinte FROM sessions WHERE compte_id = ? ORDER BY expire_le DESC, rowid DESC LIMIT ?)`).run(id, id, SESSIONS_MAX);
      db.prepare('UPDATE comptes SET vu_le = ? WHERE id = ?').run(maintenant(), id);
      return jeton;
    },
    /** Le compte ouvert : celui de la session ou, avec `visite`, celui du membre que l'administrateur a ouvert. */
    parSession(jeton) {
      const session = db.prepare(`SELECT s.compte_id, v.compte_id AS visite FROM sessions s
        LEFT JOIN visites v ON v.empreinte = s.empreinte WHERE s.empreinte = ? AND s.expire_le > ?`).get(empreinte(jeton ?? ''), Date.now());
      if (!session) throw new ErreurApi(401, 'Session expirée');
      return session.visite ? { ...parId(session.visite), visite: true } : parId(session.compte_id);
    },
    /** Le membre garde son rôle et ses limites : l'administration reste fermée pendant la visite. */
    visiter(jeton, id) {
      const compte = parId(id);
      if (!compte) throw new ErreurApi(404, "Ce compte n'existe pas");
      if (compte.role === 'admin') throw new ErreurApi(409, 'Ce compte est déjà le vôtre');
      db.prepare('INSERT INTO visites VALUES (?, ?)').run(empreinte(jeton), id);
    },
    finirVisite: (jeton) => db.prepare('DELETE FROM visites WHERE empreinte = ?').run(empreinte(jeton)),
    fermerSession: (jeton) => db.prepare('DELETE FROM sessions WHERE empreinte = ?').run(empreinte(jeton ?? '')),
    fermerSessions: (id) => db.prepare('DELETE FROM sessions WHERE compte_id = ?').run(id),

    /** Signe les cookies d'appareil : gardée en base, sinon chaque redémarrage les annulerait. */
    cleAppareils() {
      db.prepare("INSERT OR IGNORE INTO reglages VALUES ('cle_appareils', ?)").run(crypto.randomBytes(32).toString('base64url'));
      return Buffer.from(reglage('cle_appareils'), 'base64url');
    },

    reglages,
    regler(valeurs) {
      const ecrire = db.prepare('INSERT INTO reglages VALUES (?, ?) ON CONFLICT (nom) DO UPDATE SET valeur = excluded.valeur');
      for (const [nom, valeur] of Object.entries(valeurs)) ecrire.run(nom, typeof valeur === 'boolean' ? String(Number(valeur)) : String(valeur));
      return reglages();
    },

    /** Compte la lecture avant l'appel au service : même ratée, elle use le quota. */
    compterLecture({ id, role }) {
      // Le quota de Cloudflare repart à minuit, heure universelle.
      const jour = maintenant().slice(0, 10);
      db.prepare('DELETE FROM lectures WHERE jour < ?').run(jour);
      if (role !== 'admin') {
        const { compte, membres } = db.prepare(`SELECT
          COALESCE(SUM(CASE WHEN compte_id = ? THEN nombre END), 0) AS compte,
          COALESCE(SUM(CASE WHEN compte_id NOT IN (SELECT id FROM comptes WHERE role = 'admin') THEN nombre END), 0) AS membres
          FROM lectures WHERE jour = ?`).get(id, jour);
        if (compte >= LECTURES_PAR_JOUR.compte) {
          throw new ErreurApi(429, `Limite de ${LECTURES_PAR_JOUR.compte} lectures par jour atteinte. Remplissez la fiche à la main.`);
        }
        if (membres >= LECTURES_PAR_JOUR.membres) {
          throw new ErreurApi(429, "Les lectures partagées du jour sont épuisées. Remplissez la fiche à la main.");
        }
      }
      db.prepare('INSERT INTO lectures VALUES (?, ?, 1) ON CONFLICT (jour, compte_id) DO UPDATE SET nombre = nombre + 1').run(jour, id);
    },
  };
}
