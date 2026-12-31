import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { ZodError } from 'zod';
import { regrouper } from './acces.js';
import { creerAtelierPdf } from './atelier-pdf.js';
import { LIMITES } from './base.js';
import { DUREE_SESSION, LECTURES_PAR_JOUR } from './comptes.js';
import { DUREE_APPAREIL, DUREE_INSCRIPTION, DUREE_OAUTH } from './connexion.js';
import { ErreurApi } from './erreurs.js';
import { avecMemoire } from './etiquette.js';
import { Code, Courriel, Deplacements, Fiche, Fusion, Mouvement, NouvelleFiche, Place, Rangement, Reglages, Zone } from './fiche.js';
import { reconnaitre, TAILLE_MAX, typeDuFichier } from './image.js';
import { INFORMATIONS_PROPOSEES } from './informations.js';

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
export function creerApp({ base, connexion, lireEtiquette, fabriquerPdf = creerAtelierPdf(), site = null, tunnel = false }) {
  const lire = lireEtiquette && avecMemoire(lireEtiquette);
  const { comptes } = base;
  const { google, courriel } = connexion;
  const canal = tunnel ? 'internet' : 'local';
  const visiteur = (req) => regrouper((tunnel && req.headers['cf-connecting-ip']) || req.socket.remoteAddress);
  const enHttps = (req) => tunnel || req.headers['x-forwarded-proto'] === 'https';
  // Google ne renvoie que vers l'adresse publique : ailleurs, le retour perdrait le cookie.
  const surLeSite = (req) => Boolean(site) && req.headers.host === new URL(site).host;

  const poser = (req, res, nom, valeur, duree) => res.appendHeader('Set-Cookie', cookie(nom, valeur, duree, enHttps(req)));
  function admettre(req, res, { jeton, appareil, inscription }) {
    if (jeton) poser(req, res, 'session', jeton, DUREE_SESSION);
    if (appareil) poser(req, res, 'appareil', appareil, DUREE_APPAREIL);
    poser(req, res, 'inscription', inscription ?? '', inscription ? DUREE_INSCRIPTION : 0);
    return { a_inscrire: Boolean(inscription) };
  }
  function exigerGoogle(req) {
    if (!google || !surLeSite(req)) throw new ErreurApi(503, "La connexion avec Google n'est pas disponible à cette adresse");
  }
  function effacerCompte(id) {
    const compte = comptes.parId(id);
    if (!compte) throw new ErreurApi(404, "Ce compte n'existe pas");
    if (compte.role === 'admin') throw new ErreurApi(403, "Le compte de l'administrateur ne peut pas être supprimé");
    base.cave(compte).effacerPhotos();
    comptes.supprimer(id);
  }
  const decrireCompte = ({ google_sub, ...compte }) => ({ ...compte, google: Boolean(google_sub), ...base.cave(compte).occupation() });

  // Le nom de chaque adresse est aussi celui de la colonne.
  const routesPhotos = ['photo', 'photo_arriere'].flatMap((face) => {
    const motif = new RegExp(`^/api/bouteilles/(\\d+)/${face}$`);
    return [
      ['PUT', motif, async ({ req, cave, id }) => {
        const octets = await corps(req, TAILLE_MAX);
        return cave.enregistrerPhoto(id, face, octets, reconnaitre(octets).extension);
      }],
      ['GET', motif, ({ res, cave, id }) => envoyerPhoto(res, cave.lirePhoto(id, face))],
    ];
  });

  // Sans quatrième élément, une route exige un compte et ne reçoit que la cave de ce compte.
  // « titulaire » la réserve à la personne elle-même : l'administrateur en visite n'y a pas droit.
  const routes = [
    ['GET', /^\/api\/connexion$/, ({ req }) => ({
      google: Boolean(google) && surLeSite(req),
      courriel: Boolean(courriel),
      mot_de_passe: connexion.motDePasseAccepte(canal),
      inscriptions: comptes.reglages().inscriptions_ouvertes,
      site: google && !surLeSite(req) ? site : null,
    }), 'public'],
    ['GET', /^\/api\/informations$/, () => ({ texte: comptes.reglages().informations }), 'public'],
    ['POST', /^\/api\/session$/, async ({ req, res }) => {
      const { mot_de_passe } = await corpsJson(req);
      return admettre(req, res, connexion.parMotDePasse(mot_de_passe, visiteur(req), canal));
    }, 'public'],
    ['DELETE', /^\/api\/session$/, ({ req, res }) => {
      comptes.fermerSession(lireCookie(req, 'session'));
      poser(req, res, 'session', '', 0);
    }, 'public'],
    ['POST', /^\/api\/google$/, async ({ req, res }) => {
      await corpsJson(req);
      exigerGoogle(req);
      const { url, cookie: valeur } = connexion.partirVersGoogle();
      poser(req, res, 'oauth', valeur, DUREE_OAUTH);
      return { url };
    }, 'public'],
    ['GET', /^\/api\/google\/retour$/, async ({ req, res, recherche }) => {
      let suite;
      try {
        exigerGoogle(req);
        const { relie, ...acces } = await connexion.revenirDeGoogle(
          { code: recherche.get('code'), etat: recherche.get('state'), cookie: lireCookie(req, 'oauth') }, visiteur(req), canal);
        suite = relie ? '#/compte' : admettre(req, res, acces).a_inscrire ? '#/bienvenue' : '';
      } catch (erreur) {
        if (!(erreur instanceof ErreurApi)) throw erreur;
        suite = `#/connexion/${erreur.statut}`;
      }
      poser(req, res, 'oauth', '', 0);
      res.writeHead(303, { Location: `/${suite}` }).end();
    }, 'public'],
    ['POST', /^\/api\/courriel$/, async ({ req }) => {
      const { courriel: destinataire } = Courriel.parse(await corpsJson(req));
      if (!courriel) throw new ErreurApi(503, "L'envoi de codes n'est pas configuré");
      return connexion.demanderCode(destinataire, visiteur(req), canal, lireCookie(req, 'appareil'));
    }, 'public'],
    ['POST', /^\/api\/courriel\/code$/, async ({ req, res }) =>
      admettre(req, res, connexion.parCode(Code.parse(await corpsJson(req)), visiteur(req), canal)), 'public'],
    ['GET', /^\/api\/inscription$/, ({ req }) => {
      const { courriel: adresse } = connexion.lireInscription(lireCookie(req, 'inscription'));
      return { courriel: adresse, informations: comptes.reglages().informations };
    }, 'public'],
    ['POST', /^\/api\/inscription$/, async ({ req, res }) => {
      await corpsJson(req);
      return admettre(req, res, connexion.inscrire(lireCookie(req, 'inscription')));
    }, 'public'],

    ['GET', /^\/api\/compte$/, ({ req, compte }) => ({
      ...decrireCompte(compte),
      limites: compte.role === 'admin' ? null : { ...LIMITES, lectures: LECTURES_PAR_JOUR.compte },
      google_possible: Boolean(google) && surLeSite(req),
    })],
    ['POST', /^\/api\/compte\/google$/, async ({ req, res, compte }) => {
      await corpsJson(req);
      exigerGoogle(req);
      const { url, cookie: valeur } = connexion.partirVersGoogle(compte);
      poser(req, res, 'oauth', valeur, DUREE_OAUTH);
      return { url };
    }, 'titulaire'],
    ['DELETE', /^\/api\/compte\/sessions$/, ({ req, res, compte }) => {
      comptes.fermerSessions(compte.id);
      poser(req, res, 'session', '', 0);
    }, 'titulaire'],
    ['DELETE', /^\/api\/compte$/, ({ req, res, compte }) => {
      effacerCompte(compte.id);
      poser(req, res, 'session', '', 0);
      poser(req, res, 'appareil', '', 0);
    }, 'titulaire'],
    ['DELETE', /^\/api\/visite$/, ({ req }) => { comptes.finirVisite(lireCookie(req, 'session')); }],

    ['GET', /^\/api\/admin$/, () => ({
      reglages: comptes.reglages(),
      informations_proposees: INFORMATIONS_PROPOSEES,
      google: Boolean(google),
      courriel: Boolean(courriel),
      comptes: comptes.lister().map(decrireCompte),
    }), 'admin'],
    ['PUT', /^\/api\/admin\/reglages$/, async ({ req }) => {
      const reglages = Reglages.parse(await corpsJson(req));
      if (reglages.inscriptions_ouvertes && !google && !courriel) {
        throw new ErreurApi(409, "Configurez d'abord la connexion avec Google ou l'envoi d'e-mails");
      }
      return comptes.regler(reglages);
    }, 'admin'],
    ['DELETE', /^\/api\/admin\/comptes\/(\d+)$/, ({ id }) => effacerCompte(id), 'admin'],
    ['POST', /^\/api\/admin\/comptes\/(\d+)\/visite$/, async ({ req, id }) => {
      await corpsJson(req);
      comptes.visiter(lireCookie(req, 'session'), id);
    }, 'admin'],

    ['GET', /^\/api\/config$/, ({ compte }) => ({
      lecture_etiquette: Boolean(lireEtiquette),
      compte: compte.id,
      visite: compte.visite ? compte.courriel : null,
    })],
    ['POST', /^\/api\/etiquettes$/, async ({ req, compte, recherche }) => {
      exigerType(req, 'image/');
      if (!lireEtiquette) throw new ErreurApi(503, "La lecture des étiquettes n'est pas configurée sur le serveur");
      // Avec l'étiquette de derrière, les deux images se suivent et `devant` donne la taille de la première.
      const devant = recherche.has('devant') && Number(recherche.get('devant'));
      const octets = await corps(req, devant === false ? TAILLE_MAX : 2 * TAILLE_MAX);
      if (devant !== false && !(Number.isInteger(devant) && devant > 0 && devant < octets.length)) throw new ErreurApi(400, 'Envoi des deux photos incomplet');
      const morceaux = devant === false ? [octets] : [octets.subarray(0, devant), octets.subarray(devant)];
      const photos = morceaux.map((photo) => ({ octets: photo, type: reconnaitre(photo).type }));
      return lire(photos, () => comptes.compterLecture(compte));
    }],
    ['GET', /^\/api\/bouteilles$/, ({ cave }) => cave.lister()],
    ['POST', /^\/api\/bouteilles$/, async ({ req, cave }) => cave.creer(NouvelleFiche.parse(await corpsJson(req)))],
    ['GET', /^\/api\/bouteilles\/(\d+)$/, ({ cave, id }) => cave.lire(id)],
    ['PUT', /^\/api\/bouteilles\/(\d+)$/, async ({ req, cave, id }) => cave.modifier(id, Fiche.parse(await corpsJson(req)))],
    ['DELETE', /^\/api\/bouteilles\/(\d+)$/, ({ cave, id }) => cave.supprimer(id)],
    ['GET', /^\/api\/bouteilles\/(\d+)\/mouvements$/, ({ cave, id }) => cave.listerMouvements(id)],
    ['POST', /^\/api\/bouteilles\/(\d+)\/mouvements$/, async ({ req, cave, id }) =>
      cave.ajouterMouvement(id, Mouvement.parse(await corpsJson(req)))],
    ['POST', /^\/api\/bouteilles\/(\d+)\/fusion$/, async ({ req, cave, id }) => cave.fusionner(id, Fusion.parse(await corpsJson(req)))],
    ...routesPhotos,
    ['GET', /^\/api\/bouteilles\/(\d+)\/photos\/(\d+)$/, ({ res, cave, id, sousId }) => envoyerPhoto(res, cave.lirePhotoGardee(id, sousId))],
    ['POST', /^\/api\/bouteilles\/(\d+)\/places$/, async ({ req, cave, id }) => cave.ranger(id, Place.parse(await corpsJson(req)))],
    ['POST', /^\/api\/bouteilles\/(\d+)\/rangement$/, async ({ req, cave, id }) =>
      cave.entrerEtRanger(id, Rangement.parse(await corpsJson(req)))],
    ['DELETE', /^\/api\/bouteilles\/(\d+)\/places\/(\d+)$/, ({ cave, id, sousId }) => cave.retirerDeLaCase(id, sousId)],
    ['POST', /^\/api\/places\/deplacer$/, async ({ req, cave }) => cave.changerDeCase(Deplacements.parse(await corpsJson(req)).deplacements)],
    ['GET', /^\/api\/zones$/, ({ cave }) => cave.listerZones()],
    ['POST', /^\/api\/zones$/, async ({ req, cave }) => cave.creerZone(Zone.parse(await corpsJson(req)))],
    ['PUT', /^\/api\/zones\/(\d+)$/, async ({ req, cave, id }) => cave.modifierZone(id, Zone.parse(await corpsJson(req)))],
    ['DELETE', /^\/api\/zones\/(\d+)$/, ({ cave, id }) => cave.supprimerZone(id)],
    ['GET', /^\/api\/plan\.pdf$/, async ({ res, compte, cave }) =>
      envoyerPdf(res, 'plan-cave', await fabriquerPdf(compte.id, 'plan', () => ({ zones: cave.listerZones(), bouteilles: cave.lister() })))],
    ['GET', /^\/api\/liste\.pdf$/, async ({ res, compte, cave }) =>
      envoyerPdf(res, 'liste-bouteilles', await fabriquerPdf(compte.id, 'liste', () => ({ bouteilles: cave.lister() })))],
  ];

  async function traiterApi(req, res, { pathname, searchParams: recherche }) {
    const chemin = decodeURIComponent(pathname);
    res.setHeader('Cache-Control', 'no-store');
    const candidates = routes.filter(([, motif]) => motif.test(chemin));
    const route = candidates.find(([methode]) => methode === req.method);
    const [, motif, action, acces = 'compte'] = route ?? [];
    let compte;
    let cave;
    if (acces !== 'public') {
      compte = comptes.parSession(lireCookie(req, 'session'));
      cave = base.cave(compte);
      // Un onglet resté ouvert sur une autre cave ne doit pas lire ni écrire dans celle-ci.
      const attendu = req.headers['x-compte'];
      if (attendu && attendu !== String(compte.id)) throw new ErreurApi(412, 'Un autre compte a été ouvert dans ce navigateur. Rechargez la page.');
    }
    if (!route) throw new ErreurApi(candidates.length ? 405 : 404, 'Adresse inconnue');
    if (acces === 'admin' && compte.role !== 'admin') throw new ErreurApi(403, "Réservé à l'administrateur");
    if (acces === 'titulaire' && compte.visite) throw new ErreurApi(403, 'Seul ce membre peut le faire, depuis son propre accès');
    const [id, sousId] = motif.exec(chemin).slice(1).map(Number);
    const resultat = await action({ req, res, recherche, compte, cave, id, sousId });
    if (!res.writableEnded) json(res, 200, resultat ?? null);
  }

  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (tunnel) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    try {
      const url = new URL(req.url, 'http://local');
      if (url.pathname.startsWith('/api/')) await traiterApi(req, res, url);
      else await servirFichier(req, res, decodeURIComponent(url.pathname));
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

function envoyerPhoto(res, { nom, octets }) {
  res.setHeader('Content-Type', typeDuFichier(nom));
  res.end(octets);
}

/**
 * Affiché dans le navigateur, qui propose ensuite de l'imprimer ou de l'enregistrer sous ce nom.
 * L'heure évite de rouvrir un ancien fichier, ou celui d'un autre compte, téléchargé le même jour.
 */
function envoyerPdf(res, nom, octets) {
  const date = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).replace(' ', '-').replaceAll(':', 'h').replace(/h(?=\d\d$)/, 'm');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${nom}-${date}.pdf"`);
  res.end(octets);
}

/** Lax pour le retour de Google, qui part d'un autre site ; Strict partout ailleurs. */
function cookie(nom, valeur, duree, https) {
  const portee = nom === 'oauth' ? 'SameSite=Lax; Path=/api/google' : 'SameSite=Strict; Path=/';
  return `mycellar_${nom}=${valeur}; HttpOnly; ${portee}; Max-Age=${duree / 1000}${https ? '; Secure' : ''}`;
}

function lireCookie(req, nom) {
  const morceaux = (req.headers.cookie ?? '').split(';').map((m) => m.trim());
  const debut = `mycellar_${nom}=`;
  return morceaux.find((m) => m.startsWith(debut))?.slice(debut.length);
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
