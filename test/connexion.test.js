import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { creerCourriel } from '../server/courriel.js';
import { creerGoogle } from '../server/google.js';
import { demarrer, ecouter, MOT_DE_PASSE } from './outils.js';

const SITE = 'https://cave.exemple.fr';

/** Un faux Google : `identite` est ce qu'il atteste au prochain retour. */
async function preparerGoogle(t, options = {}) {
  t.mock.method(console, 'error', () => {});
  const faux = { identite: {}, recues: [] };
  const serveur = http.createServer(async (req, res) => {
    const morceaux = [];
    for await (const m of req) morceaux.push(m);
    faux.recues.push(Object.fromEntries(new URLSearchParams(Buffer.concat(morceaux).toString())));
    const infos = { iss: 'https://accounts.google.com', aud: 'id-test', exp: Date.now() / 1000 + 60, nonce: faux.nonce, email_verified: true, ...faux.identite };
    res.writeHead(faux.statut ?? 200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ id_token: `x.${Buffer.from(JSON.stringify(infos)).toString('base64url')}.x` }));
  });
  const urlJeton = await ecouter(serveur);
  t.after(() => { serveur.close(); serveur.closeAllConnections(); });

  const google = creerGoogle({ id: 'id-test', secret: 'secret-test', site: SITE, urlJeton });
  const appli = await demarrer(t, { google, tunnel: true, site: SITE, ...options });
  return { ...appli, faux };
}

async function preparer(t) {
  // fetch interdit de choisir l'en-tête Host : le relais le remplace, comme le ferait le tunnel.
  const appli = await preparerGoogle(t);
  const cible = new URL(appli.url);
  const relais = http.createServer((req, res) => {
    const suite = http.request({ host: cible.hostname, port: cible.port, method: req.method, path: req.url, headers: { ...req.headers, host: 'cave.exemple.fr' } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    req.pipe(suite);
  });
  const url = await ecouter(relais);
  t.after(() => { relais.close(); relais.closeAllConnections(); });

  const { faux } = appli;
  function client() {
    const c = appli.visiteur();
    const appeler = async (methode, chemin, contenu) => {
      const reponse = await fetch(url + chemin, {
        method: methode, redirect: 'manual', body: contenu && JSON.stringify(contenu),
        headers: { Cookie: [...c.cookies].map((x) => x.join('=')).join('; '), ...(contenu && { 'Content-Type': 'application/json' }) },
      });
      for (const pose of reponse.headers.getSetCookie()) {
        const [, nom, valeur] = /^([^=]+)=([^;]*)/.exec(pose);
        if (valeur) c.cookies.set(nom, valeur); else c.cookies.delete(nom);
      }
      const texte = await reponse.text();
      return { statut: reponse.status, entetes: reponse.headers, corps: texte && JSON.parse(texte) };
    };
    /** Aller chez Google puis revenir. Renvoie l'adresse où le navigateur arrive. */
    async function google(identite, { depart = '/api/google', etat } = {}) {
      const { corps } = await appeler('POST', depart, {});
      const demande = new URL(corps.url).searchParams;
      faux.nonce = demande.get('nonce');
      faux.identite = identite;
      const retour = await appeler('GET', `/api/google/retour?code=code-test&state=${etat ?? demande.get('state')}`);
      assert.equal(retour.statut, 303);
      return retour.entetes.get('location');
    }
    return { appeler, google, cookies: c.cookies };
  }
  return { ...appli, client };
}

const ALICE = { sub: 'sub-alice', email: 'Alice@gmail.com' };

test('Google : un inconnu crée sa cave après accord, puis la retrouve', async (t) => {
  const { client, faux, ouvrirInscriptions, base } = await preparer(t);
  ouvrirInscriptions();
  const alice = client();
  assert.equal(await alice.google(ALICE), '/#/bienvenue');
  assert.equal(base.comptes.lister().length, 1);
  assert.equal((await alice.appeler('GET', '/api/bouteilles')).statut, 401);
  assert.deepEqual((await alice.appeler('GET', '/api/inscription')).corps, { courriel: 'alice@gmail.com', informations: 'Texte de test' });
  assert.equal((await alice.appeler('POST', '/api/inscription', {})).statut, 200);
  const { corps } = await alice.appeler('GET', '/api/compte');
  assert.deepEqual([corps.courriel, corps.role, corps.google], ['alice@gmail.com', 'membre', true]);

  const [envoi] = faux.recues;
  assert.equal(envoi.redirect_uri, `${SITE}/api/google/retour`);
  assert.equal(envoi.client_secret, 'secret-test');
  assert.ok(envoi.code_verifier);

  // L'identifiant Google fait foi, même si l'adresse a changé.
  const ailleurs = client();
  assert.equal(await ailleurs.google({ ...ALICE, email: 'nouvelle@gmail.com' }), '/');
  assert.equal((await ailleurs.appeler('GET', '/api/compte')).corps.id, corps.id);
});

test('Google : inscriptions fermées, personne n’entre', async (t) => {
  const { client, base } = await preparer(t);
  assert.equal(await client().google(ALICE), '/#/connexion/403');
  assert.equal(base.comptes.lister().length, 1);
});

test('Google : une réponse falsifiée ou une demande étrangère est refusée', async (t) => {
  const { client, faux, ouvrirInscriptions } = await preparer(t);
  ouvrirInscriptions();
  for (const [defaut, statut] of [
    [{ aud: 'autre-site' }, 502], [{ iss: 'https://pirate.exemple' }, 502], [{ nonce: 'autre' }, 502], [{ exp: 1 }, 502], [{ sub: undefined }, 502],
    [{ email_verified: false }, 403],
  ]) assert.equal(await client().google({ ...ALICE, ...defaut }), `/#/connexion/${statut}`, JSON.stringify(defaut));
  const recues = faux.recues.length;
  assert.equal(await client().google(ALICE, { etat: 'autre' }), '/#/connexion/400');
  const sansCookie = await client().appeler('GET', '/api/google/retour?code=x&state=y');
  assert.equal(sansCookie.entetes.get('location'), '/#/connexion/400');
  assert.equal(faux.recues.length, recues);
  const faussaire = client();
  faussaire.cookies.set('mycellar_inscription', `${Buffer.from(JSON.stringify({ courriel: 'x@exemple.fr', fin: 9e15 })).toString('base64url')}.faux`);
  assert.equal((await faussaire.appeler('POST', '/api/inscription', {})).statut, 400);
});

test("l'administrateur relie Google, et son mot de passe ne sert plus sur internet", async (t) => {
  const { client, base, membre } = await preparer(t);
  const mickael = client();
  await mickael.appeler('POST', '/api/session', { mot_de_passe: MOT_DE_PASSE });
  assert.equal(await mickael.google({ sub: 'sub-admin', email: 'admin@gmail.com' }, { depart: '/api/compte/google' }), '/#/compte');

  const ailleurs = client();
  assert.equal((await ailleurs.appeler('GET', '/api/connexion')).corps.mot_de_passe, false);
  assert.equal((await ailleurs.appeler('POST', '/api/session', { mot_de_passe: MOT_DE_PASSE })).statut, 403);
  assert.equal(await ailleurs.google({ sub: 'sub-admin', email: 'admin@gmail.com' }), '/');
  assert.equal((await ailleurs.appeler('GET', '/api/compte')).corps.role, 'admin');

  // Un compte Google déjà pris ne peut pas être relié ailleurs.
  const bob = membre('bob@exemple.fr');
  const chezBob = client();
  chezBob.cookies.set('mycellar_session', bob.cookies.get('mycellar_session'));
  assert.equal(await chezBob.google({ sub: 'sub-admin', email: 'admin@gmail.com' }, { depart: '/api/compte/google' }), '/#/connexion/409');
  assert.equal(base.comptes.administrateur().google_sub, 'sub-admin');
});

test('Google rejoint un compte par e-mail seulement s’il garantit l’adresse', async (t) => {
  const { client, membre } = await preparer(t);
  const { id } = membre('alice@gmail.com');
  membre('bob@exemple.fr');
  assert.equal(await client().google({ sub: 'pirate', email: 'bob@exemple.fr' }), '/#/connexion/409');
  const alice = client();
  assert.equal(await alice.google(ALICE), '/');
  assert.equal((await alice.appeler('GET', '/api/compte')).corps.id, id);
  assert.equal(await client().google({ ...ALICE, sub: 'autre' }), '/#/connexion/409');
});

test("Google n'est pas proposé hors de l'adresse du site", async (t) => {
  const { appeler, connecter } = await preparerGoogle(t, { tunnel: false });
  const { corps } = await appeler('GET', '/api/connexion');
  assert.deepEqual([corps.google, corps.site, corps.mot_de_passe], [false, SITE, true]);
  assert.equal((await appeler('POST', '/api/google', {})).statut, 503);
  assert.equal((await connecter()).statut, 200);
});

async function preparerCourriel(t) {
  const envoyes = [];
  const site = await demarrer(t, { courriel: { envoyerCode: async (adresse, code) => { envoyes.push({ adresse, code }); } }, tunnel: true });
  const demander = (client, courriel, ip = '203.0.113.1') => client.appeler('POST', '/api/courriel', { courriel }, { 'CF-Connecting-IP': ip });
  const entrer = (client, demande, code, ip = '203.0.113.1') => client.appeler('POST', '/api/courriel/code', { demande, code }, { 'CF-Connecting-IP': ip });
  return { ...site, envoyes, demander, entrer };
}

test('e-mail : le code reçu ouvre une cave, une seule fois', async (t) => {
  const { visiteur, ouvrirInscriptions, envoyes, demander, entrer } = await preparerCourriel(t);
  ouvrirInscriptions();
  const alice = visiteur();
  const { corps: { demande } } = await demander(alice, ' Alice@Exemple.fr ');
  assert.equal(envoyes[0].adresse, 'alice@exemple.fr');
  assert.deepEqual((await entrer(alice, demande, envoyes[0].code)).corps, { a_inscrire: true });
  assert.equal((await entrer(visiteur(), demande, envoyes[0].code)).statut, 400);
  await alice.appeler('POST', '/api/inscription', {});
  assert.equal((await alice.appeler('GET', '/api/compte')).corps.courriel, 'alice@exemple.fr');

  const { corps } = await demander(alice, 'alice@exemple.fr');
  assert.deepEqual((await entrer(alice, corps.demande, envoyes[1].code)).corps, { a_inscrire: false });
  assert.equal((await demander(alice, 'a@b.fr\r\nBcc: c@d.fr')).statut, 400);
});

test('e-mail : cinq erreurs annulent le code, et les envois sont limités', async (t) => {
  const { visiteur, ouvrirInscriptions, envoyes, demander, entrer } = await preparerCourriel(t);
  ouvrirInscriptions();
  const v = visiteur();
  const { corps: { demande } } = await demander(v, 'alice@exemple.fr');
  const faux = envoyes[0].code === '0000 0000' ? '1111 1111' : '0000 0000';
  for (let i = 0; i < 5; i++) assert.equal((await entrer(v, demande, faux)).statut, 400);
  assert.equal((await entrer(v, demande, envoyes[0].code)).statut, 400);

  for (let i = 0; i < 4; i++) assert.equal((await demander(v, 'alice@exemple.fr', `198.51.100.${i}`)).statut, 200);
  assert.equal((await demander(v, 'alice@exemple.fr', '198.51.100.9')).statut, 429);
  assert.equal(envoyes.length, 5);
});

test('e-mail : des inconnus ne privent pas de code un appareil déjà connecté', async (t) => {
  const { visiteur, membre, envoyes, demander, entrer } = await preparerCourriel(t);
  membre('alice@exemple.fr');
  membre('bob@exemple.fr');
  const alice = visiteur();
  const { corps: { demande } } = await demander(alice, 'alice@exemple.fr');
  await entrer(alice, demande, envoyes[0].code);
  await alice.appeler('DELETE', '/api/session');

  const inconnu = visiteur();
  for (let i = 0; i < 4; i++) await demander(inconnu, 'alice@exemple.fr', `198.51.100.${i}`);
  assert.equal((await demander(inconnu, 'alice@exemple.fr', '198.51.100.9')).statut, 429);
  for (let i = 0; i < 80; i++) await demander(inconnu, `x${i}@exemple.fr`, `203.0.113.${100 + (i % 10)}`);
  assert.equal((await demander(inconnu, 'y@exemple.fr', '192.0.2.9')).statut, 429);

  const { statut, corps } = await demander(alice, 'alice@exemple.fr', '192.0.2.1');
  assert.equal(statut, 200);
  assert.deepEqual((await entrer(alice, corps.demande, envoyes.at(-1).code, '192.0.2.1')).corps, { a_inscrire: false });
  // Le cookie ne sert que pour son propre compte, et reste limité.
  assert.equal((await demander(alice, 'bob@exemple.fr', '192.0.2.1')).statut, 429);
  for (let i = 0; i < 4; i++) assert.equal((await demander(alice, 'alice@exemple.fr', '192.0.2.1')).statut, 200);
  assert.equal((await demander(alice, 'alice@exemple.fr', '192.0.2.1')).statut, 429);
  inconnu.cookies.set('mycellar_appareil', `${Buffer.from(JSON.stringify({ compte: 2, fin: 9e15 })).toString('base64url')}.faux`);
  assert.equal((await demander(inconnu, 'alice@exemple.fr', '192.0.2.2')).statut, 429);
});

test('e-mail : des codes faux envoyés de partout ne bloquent pas les autres visiteurs', async (t) => {
  const { visiteur, membre, envoyes, demander, entrer } = await preparerCourriel(t);
  membre('alice@exemple.fr');
  const inconnu = visiteur();
  for (let i = 0; i < 250; i++) await entrer(inconnu, 'x', '0', `198.51.100.${i}`);
  for (let i = 0; i < 10; i++) await entrer(inconnu, 'x', '0', '203.0.113.7');
  assert.equal((await entrer(inconnu, 'x', '0', '203.0.113.7')).statut, 429);
  const alice = visiteur();
  const { corps: { demande } } = await demander(alice, 'alice@exemple.fr');
  assert.equal((await entrer(alice, demande, envoyes[0].code)).statut, 200);
});

test('e-mail : inscriptions fermées, la réponse ne dit pas si une adresse est connue', async (t) => {
  const { visiteur, membre, base, envoyes, demander } = await preparerCourriel(t);
  membre('alice@exemple.fr');
  base.comptes.regler({ inscriptions_ouvertes: false });
  const [connue, inconnue] = [await demander(visiteur(), 'alice@exemple.fr'), await demander(visiteur(), 'bob@exemple.fr')];
  assert.deepEqual([connue.statut, Object.keys(connue.corps)], [inconnue.statut, Object.keys(inconnue.corps)]);
  assert.deepEqual(envoyes.map((e) => e.adresse), ['alice@exemple.fr']);
});

test('e-mail : le message part de la messagerie configurée, avec le code', async () => {
  assert.equal(creerCourriel({ hote: 'smtp.exemple.fr' }), null);
  const courriel = creerCourriel({ hote: 'x', utilisateur: 'cave@exemple.fr', motDePasse: 'x', streamTransport: true, buffer: true });
  const { envelope, message } = await courriel.envoyerCode('alice@exemple.fr', '1234 5678');
  assert.deepEqual(envelope, { from: 'cave@exemple.fr', to: ['alice@exemple.fr'] });
  assert.match(message.toString(), /1234 5678/);
});
