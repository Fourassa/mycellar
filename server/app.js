import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { ZodError } from 'zod';
import { DUREE_SESSION } from './acces.js';
import { ErreurApi } from './erreurs.js';
import { Fiche, Mouvement, NouvelleFiche, Place, Zone } from './fiche.js';
import { reconnaitre, TAILLE_MAX, typeDuFichier } from './image.js';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

/**
 * `tunnel` sert un port réservé à Cloudflare Tunnel, jamais publié sur le réseau local.
 * Là seulement, l'adresse du visiteur annoncée par Cloudflare est crue et le HTTPS est certain.
 */
export function creerApp({ base, acces, lireEtiquette, tunnel = false }) {
  const adresseVisiteur = (req) => (tunnel && req.headers['cf-connecting-ip']) || req.socket.remoteAddress;
  const enHttps = (req) => tunnel || req.headers['x-forwarded-proto'] === 'https';

  const routes = [
    ['POST', /^\/api\/session$/, async ({ req, res }) => {
      const { mot_de_passe } = await corpsJson(req);
      const jeton = acces.ouvrir(mot_de_passe, adresseVisiteur(req), tunnel ? 'internet' : 'local');
      res.setHeader('Set-Cookie', cookie(jeton, DUREE_SESSION / 1000, enHttps(req)));
    }],
    ['DELETE', /^\/api\/session$/, ({ req, res }) => {
      res.setHeader('Set-Cookie', cookie('', 0, enHttps(req)));
    }],
    ['GET', /^\/api\/config$/, () => ({ lecture_etiquette: Boolean(lireEtiquette) })],
    ['POST', /^\/api\/etiquettes$/, async ({ req }) => {
      exigerType(req, 'image/');
      if (!lireEtiquette) throw new ErreurApi(503, "La lecture des étiquettes n'est pas configurée sur le serveur");
      const octets = await corps(req, TAILLE_MAX);
      return lireEtiquette(octets, reconnaitre(octets).type);
    }],
    ['GET', /^\/api\/bouteilles$/, () => base.lister()],
    ['POST', /^\/api\/bouteilles$/, async ({ req }) => base.creer(NouvelleFiche.parse(await corpsJson(req)))],
    ['GET', /^\/api\/bouteilles\/(\d+)$/, ({ id }) => base.lire(id)],
    ['PUT', /^\/api\/bouteilles\/(\d+)$/, async ({ req, id }) => base.modifier(id, Fiche.parse(await corpsJson(req)))],
    ['DELETE', /^\/api\/bouteilles\/(\d+)$/, ({ id }) => base.supprimer(id)],
    ['GET', /^\/api\/bouteilles\/(\d+)\/mouvements$/, ({ id }) => base.listerMouvements(id)],
    ['POST', /^\/api\/bouteilles\/(\d+)\/mouvements$/, async ({ req, id }) =>
      base.ajouterMouvement(id, Mouvement.parse(await corpsJson(req)))],
    ['PUT', /^\/api\/bouteilles\/(\d+)\/photo$/, async ({ req, id }) => {
      const octets = await corps(req, TAILLE_MAX);
      return base.enregistrerPhoto(id, octets, reconnaitre(octets).extension);
    }],
    ['GET', /^\/api\/bouteilles\/(\d+)\/photo$/, ({ res, id }) => {
      const { nom, octets } = base.lirePhoto(id);
      res.setHeader('Content-Type', typeDuFichier(nom));
      res.end(octets);
    }],
    ['POST', /^\/api\/bouteilles\/(\d+)\/places$/, async ({ req, id }) => base.ranger(id, Place.parse(await corpsJson(req)))],
    ['DELETE', /^\/api\/bouteilles\/(\d+)\/places\/(\d+)$/, ({ id, sousId }) => base.retirerDeLaCase(id, sousId)],
    ['GET', /^\/api\/zones$/, () => base.listerZones()],
    ['POST', /^\/api\/zones$/, async ({ req }) => base.creerZone(Zone.parse(await corpsJson(req)))],
    ['PUT', /^\/api\/zones\/(\d+)$/, async ({ req, id }) => base.modifierZone(id, Zone.parse(await corpsJson(req)))],
    ['DELETE', /^\/api\/zones\/(\d+)$/, ({ id }) => base.supprimerZone(id)],
  ];

  async function traiterApi(req, res, chemin) {
    res.setHeader('Cache-Control', 'no-store');
    if (chemin !== '/api/session') acces.verifier(lireCookie(req));

    const candidates = routes.filter(([, motif]) => motif.test(chemin));
    const route = candidates.find(([methode]) => methode === req.method);
    if (!route) throw new ErreurApi(candidates.length ? 405 : 404, 'Adresse inconnue');
    const [id, sousId] = route[1].exec(chemin).slice(1).map(Number);
    const resultat = await route[2]({ req, res, id, sousId });
    if (!res.writableEnded) json(res, 200, resultat ?? null);
  }

  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (tunnel) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    try {
      const chemin = decodeURIComponent(new URL(req.url, 'http://local').pathname);
      if (chemin.startsWith('/api/')) await traiterApi(req, res, chemin);
      else await servirFichier(req, res, chemin);
    } catch (erreur) {
      repondreErreur(res, erreur);
    }
  });
}

function repondreErreur(res, erreur) {
  if (res.headersSent) return res.destroy();
  if (erreur instanceof ErreurApi) return json(res, erreur.statut, { erreur: erreur.message });
  if (erreur instanceof ZodError) {
    const [{ path: champ, message }] = erreur.issues;
    return json(res, 400, { erreur: message, champ: champ[0] ?? null });
  }
  if (erreur instanceof URIError || erreur.code === 'ERR_INVALID_URL') return json(res, 400, { erreur: 'Adresse invalide' });
  console.error(erreur);
  return json(res, 500, { erreur: 'Erreur du serveur' });
}

function json(res, statut, donnees) {
  res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(donnees));
}

const NOM_COOKIE = 'mycellar_session';

function cookie(valeur, duree, https) {
  return `${NOM_COOKIE}=${valeur}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${duree}${https ? '; Secure' : ''}`;
}

function lireCookie(req) {
  const morceaux = (req.headers.cookie ?? '').split(';').map((m) => m.trim());
  return morceaux.find((m) => m.startsWith(`${NOM_COOKIE}=`))?.slice(NOM_COOKIE.length + 1);
}

/**
 * Un formulaire posé sur un autre site ne peut pas envoyer ces types sans l'accord du
 * serveur (CORS), que mycellar ne donne jamais. SameSite ne suffit pas : les autres
 * applications du NAS partagent souvent le même nom d'hôte, sur un autre port.
 */
function exigerType(req, prefixe) {
  if (!(req.headers['content-type'] ?? '').startsWith(prefixe)) throw new ErreurApi(415, 'Type de contenu inattendu');
}

async function corps(req, tailleMax) {
  const morceaux = [];
  let taille = 0;
  for await (const morceau of req) {
    taille += morceau.length;
    // Le reste est lu sans être gardé, pour que le navigateur reçoive bien la réponse.
    if (taille <= tailleMax) morceaux.push(morceau);
    else if (taille > 10 * tailleMax) req.destroy();
  }
  if (taille > tailleMax) throw new ErreurApi(413, 'Envoi trop volumineux');
  return Buffer.concat(morceaux);
}

async function corpsJson(req) {
  exigerType(req, 'application/json');
  const texte = (await corps(req, 100_000)).toString('utf8');
  try {
    const donnees = JSON.parse(texte);
    if (donnees && typeof donnees === 'object') return donnees;
  } catch {
    // Traité juste après, comme tout autre contenu inattendu.
  }
  throw new ErreurApi(400, 'Contenu JSON invalide');
}

async function servirFichier(req, res, chemin) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new ErreurApi(405, 'Méthode non autorisée');
  const fichier = path.join(PUBLIC, chemin === '/' ? 'index.html' : chemin);
  const type = TYPES[path.extname(fichier)];
  if (!fichier.startsWith(PUBLIC + path.sep) || !type) throw new ErreurApi(404, 'Page introuvable');
  let contenu;
  try {
    contenu = await fs.readFile(fichier);
  } catch {
    throw new ErreurApi(404, 'Page introuvable');
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
  });
  res.end(contenu);
}
