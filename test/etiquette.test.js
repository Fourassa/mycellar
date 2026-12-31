import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choisirLecteur, creerLecteurClaude, creerLecteurCloudflare } from '../server/etiquette.js';
import { demarrer, fausseApi, JPEG, messageClaude, messageCloudflare } from './outils.js';

const LUE = {
  etiquette_visible: true, type: 'vin', domaine: 'Domaine Exemple', cuvee: null, appellation: 'Chablis', region: 'Bourgogne',
  pays: 'France', couleur: 'blanc', millesime: 2020, age: null, degre: null, contenance_cl: null, a_verifier: ['region', 'cuvee'],
};
const CLE = 'cle-de-test';

const parClaude = (baseURL) => creerLecteurClaude({ cle: CLE, baseURL });
const parCloudflare = (baseURL) => creerLecteurCloudflare({ compte: 'compte-de-test', jeton: CLE, baseURL, delais: [150, 150] });

async function preparer(t, creer, repondre) {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const api = await fausseApi(t, repondre);
  const lireEtiquette = creer(api.url);
  const serveur = await demarrer(t, { lireEtiquette });
  await serveur.connecter();
  return { ...serveur, recues: api.recues };
}

test("Claude : une photo donne une fiche préremplie, avec les champs à vérifier", async (t) => {
  const { appeler, recues } = await preparer(t, parClaude, () => messageClaude(LUE));
  const { statut, corps } = await appeler('POST', '/api/etiquettes', JPEG);
  assert.equal(statut, 200);
  const { etiquette_visible, a_verifier, ...fiche } = LUE;
  assert.deepEqual(corps, { fiche, a_verifier: ['region'] });

  const [{ corps: envoi, entetes }] = recues;
  assert.equal(entetes.authorization, `Bearer ${CLE}`);
  assert.deepEqual(envoi.messages[0].content[0].source, { type: 'base64', media_type: 'image/jpeg', data: JPEG.toString('base64') });
  assert.equal(envoi.output_config.format.type, 'json_schema');
});

test("Claude : les échecs de lecture donnent un message clair, sans fuite de détail", async (t) => {
  let reponse;
  const { appeler } = await preparer(t, parClaude, () => reponse);
  const erreurApi = (statut, type) => ({ statut, corps: { type: 'error', error: { type, message: 'detail-interne' } } });
  const cas = [
    [messageClaude({ ...LUE, etiquette_visible: false }), 422, /Aucune étiquette lisible/],
    [messageClaude(null, 'refusal'), 502, /à la main/],
    [messageClaude({ domaine: 3 }), 502, /à la main/],
    [erreurApi(401, 'authentication_error'), 502, /clé/],
    [erreurApi(429, 'rate_limit_error'), 503, /saturé/],
    [erreurApi(529, 'overloaded_error'), 503, /saturé/],
  ];
  for (const [simulee, statut, message] of cas) {
    reponse = simulee;
    const recue = await appeler('POST', '/api/etiquettes', JPEG);
    assert.equal(recue.statut, statut);
    assert.match(recue.corps.erreur, message);
    assert.doesNotMatch(JSON.stringify(recue.corps), /detail-interne|cle-de-test/);
  }
});

test("Cloudflare : une photo donne une fiche préremplie, avec les champs à vérifier", async (t) => {
  let contenu = JSON.stringify(LUE);
  const { appeler, recues } = await preparer(t, parCloudflare, () => messageCloudflare(contenu));
  const { etiquette_visible, a_verifier, ...fiche } = LUE;
  const { statut, corps } = await appeler('POST', '/api/etiquettes', JPEG);
  assert.equal(statut, 200);
  assert.deepEqual(corps, { fiche, a_verifier: ['region'] });

  const [{ chemin, corps: envoi, entetes }] = recues;
  assert.equal(chemin, '/accounts/compte-de-test/ai/v1/chat/completions');
  assert.equal(entetes.authorization, `Bearer ${CLE}`);
  assert.equal(envoi.messages[1].content[0].image_url.url, `data:image/jpeg;base64,${JPEG.toString('base64')}`);
  assert.equal(envoi.response_format.type, 'json_schema');

  contenu = `\`\`\`json\n${contenu}\n\`\`\``;
  assert.deepEqual((await appeler('POST', '/api/etiquettes', Buffer.concat([JPEG, JPEG]))).corps.fiche, fiche);
});

test("un whisky lu garde son âge et son degré, sans les champs du vin", async (t) => {
  const lue = {
    ...LUE, type: 'whisky', domaine: 'Distillerie Exemple', appellation: 'Islay', couleur: 'blanc', region: 'Islay', pays: 'Écosse',
    millesime: null, age: 16, degre: 43, a_verifier: ['appellation', 'pays'],
  };
  const { appeler } = await preparer(t, parCloudflare, () => messageCloudflare(JSON.stringify(lue)));
  const { corps } = await appeler('POST', '/api/etiquettes', JPEG);
  assert.deepEqual([corps.fiche.type, corps.fiche.age, corps.fiche.degre], ['whisky', 16, 43]);
  assert.deepEqual([corps.fiche.appellation, corps.fiche.couleur], [null, null]);
  assert.deepEqual(corps.a_verifier, ['pays']);
});

test("Cloudflare : les échecs de lecture donnent un message clair, sans fuite de détail", async (t) => {
  let reponse;
  const { appeler } = await preparer(t, parCloudflare, () => reponse);
  const erreurApi = (statut, code) => ({ statut, corps: { success: false, errors: [{ code, message: 'detail-interne' }] } });
  const cas = [
    [messageCloudflare(JSON.stringify({ ...LUE, etiquette_visible: false })), 422, /Aucune étiquette lisible/],
    [messageCloudflare(JSON.stringify(LUE), 'length'), 502, /à la main/],
    [messageCloudflare('Voici un vin'), 502, /à la main/],
    [messageCloudflare(null), 502, /à la main/],
    [messageCloudflare('{"domaine":3}'), 502, /à la main/],
    [erreurApi(401, 10000), 502, /jeton Cloudflare/],
    [erreurApi(429, 3036), 503, /quota gratuit/],
    [erreurApi(429, 4006), 503, /quota gratuit/],
    [erreurApi(429, 3040), 503, /saturé/],
    [erreurApi(400, 5007), 502, /à la main/],
  ];
  for (const [simulee, statut, message] of cas) {
    reponse = simulee;
    const recue = await appeler('POST', '/api/etiquettes', JPEG);
    assert.equal(recue.statut, statut);
    assert.match(recue.corps.erreur, message);
    assert.doesNotMatch(JSON.stringify(recue.corps), /detail-interne|cle-de-test/);
  }
});

test("une photo déjà lue, même envoyée deux fois à la fois, ne refait pas d'appel", async (t) => {
  const { appeler, recues } = await preparer(t, parCloudflare, () => messageCloudflare(JSON.stringify(LUE)));
  const lire = () => appeler('POST', '/api/etiquettes', JPEG);
  const [a, b] = await Promise.all([lire(), lire()]);
  assert.deepEqual([a.statut, b.statut, (await lire()).statut], [200, 200, 200]);
  assert.equal(recues.length, 1);
});

test("les deux étiquettes d'une bouteille sont lues ensemble, en un seul appel", async (t) => {
  const derriere = Buffer.concat([JPEG, Buffer.from([1])]);
  const ensemble = Buffer.concat([JPEG, derriere]);
  const adresse = `/api/etiquettes?devant=${JPEG.length}`;
  const base64 = [JPEG, derriere].map((o) => o.toString('base64'));

  const cloudflare = await preparer(t, parCloudflare, () => messageCloudflare(JSON.stringify(LUE)));
  assert.equal((await cloudflare.appeler('POST', adresse, ensemble)).statut, 200);
  assert.equal((await cloudflare.appeler('POST', adresse, ensemble)).statut, 200);
  assert.equal(cloudflare.recues.length, 1);
  assert.deepEqual(cloudflare.recues[0].corps.messages[1].content.map((c) => c.image_url?.url),
    [...base64.map((o) => `data:image/jpeg;base64,${o}`), undefined]);
  // L'étiquette de devant seule reste une autre lecture.
  await cloudflare.appeler('POST', '/api/etiquettes', JPEG);
  assert.equal(cloudflare.recues.length, 2);

  for (const devant of [ensemble.length, 1.5, -1, 'x1']) {
    const { statut } = await cloudflare.appeler('POST', `/api/etiquettes?devant=${devant}`, ensemble);
    assert.equal(statut, 400, String(devant));
  }
  assert.equal((await cloudflare.appeler('POST', '/api/etiquettes?devant=5', ensemble)).statut, 415);
  assert.equal(cloudflare.recues.length, 2);

  const claude = await preparer(t, parClaude, () => messageClaude(LUE));
  assert.equal((await claude.appeler('POST', adresse, ensemble)).statut, 200);
  assert.deepEqual(claude.recues[0].corps.messages[0].content.map((c) => c.source?.data), [...base64, undefined]);
});

test("un échec n'est pas gardé, et le modèle de secours ne remplace pas un quota épuisé", async (t) => {
  const refus = (code) => ({ statut: 429, corps: { errors: [{ code }] } });
  const suite = [refus(3040), messageCloudflare(JSON.stringify(LUE)), refus(3036)];
  const { appeler, recues } = await preparer(t, parCloudflare, () => suite.shift());
  assert.equal((await appeler('POST', '/api/etiquettes', JPEG)).statut, 200);
  assert.deepEqual(recues.map(({ corps }) => [corps.model, corps.options.rejectIfBusy]),
    [['@cf/google/gemma-4-26b-a4b-it', true], ['@cf/qwen/qwen3.8-27b', false]]);
  const autre = Buffer.concat([JPEG, JPEG]);
  assert.equal((await appeler('POST', '/api/etiquettes', autre)).statut, 503);
  assert.equal(recues.length, 3);
  suite.push(messageCloudflare(JSON.stringify(LUE)));
  assert.equal((await appeler('POST', '/api/etiquettes', autre)).statut, 200);
});

test('un modèle qui ne répond pas à temps laisse la place au secours', async (t) => {
  let muets = 1;
  const { appeler, recues } = await preparer(t, parCloudflare, () =>
    (muets-- > 0 ? new Promise(() => {}) : messageCloudflare(JSON.stringify(LUE))));
  assert.equal((await appeler('POST', '/api/etiquettes', JPEG)).statut, 200);
  assert.equal(recues.length, 2);
  muets = 2;
  const { statut, corps } = await appeler('POST', '/api/etiquettes', Buffer.concat([JPEG, JPEG]));
  assert.equal(statut, 503);
  assert.match(corps.erreur, /pas répondu à temps/);
});

test('sans clé, la lecture est annoncée comme indisponible', async (t) => {
  assert.equal(choisirLecteur({ CLOUDFLARE_ACCOUNT_ID: 'compte', CLOUDFLARE_API_TOKEN: '', ANTHROPIC_API_KEY: '' }), null);
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  assert.deepEqual((await appeler('GET', '/api/config')).corps, { lecture_etiquette: false, compte: 1, visite: null });
  assert.equal((await appeler('POST', '/api/etiquettes', JPEG)).statut, 503);
});
