import assert from 'node:assert/strict';
import { test } from 'node:test';
import { creerLecteur } from '../server/etiquette.js';
import { demarrer, fausseApiClaude, JPEG, messageClaude } from './outils.js';

const LUE = {
  etiquette_visible: true, domaine: 'Domaine Exemple', cuvee: null, appellation: 'Chablis', region: 'Bourgogne',
  pays: 'France', couleur: 'blanc', millesime: 2020, contenance_cl: null, a_verifier: ['region', 'cuvee'],
};
const CLE = 'cle-de-test';

async function preparer(t, repondre) {
  t.mock.method(console, 'error', () => {});
  const claude = await fausseApiClaude(t, repondre);
  const lireEtiquette = creerLecteur({ cle: CLE, modele: 'claude-opus-5-6', baseURL: claude.url });
  const serveur = await demarrer(t, { lireEtiquette });
  await serveur.connecter();
  return { ...serveur, recues: claude.recues };
}

test("une photo donne une fiche préremplie, avec les champs à vérifier", async (t) => {
  const { appeler, recues } = await preparer(t, () => messageClaude(LUE));
  const { statut, corps } = await appeler('POST', '/api/etiquettes', JPEG);
  assert.equal(statut, 200);
  const { etiquette_visible, a_verifier, ...fiche } = LUE;
  assert.deepEqual(corps, { fiche, a_verifier: ['region'] });

  const [{ corps: envoi, entetes }] = recues;
  assert.equal(entetes.authorization, `Bearer ${CLE}`);
  assert.deepEqual(envoi.messages[0].content[0].source, { type: 'base64', media_type: 'image/jpeg', data: JPEG.toString('base64') });
  assert.equal(envoi.output_config.format.type, 'json_schema');
});

test("les échecs de lecture donnent un message clair, sans fuite de détail", async (t) => {
  let reponse;
  const { appeler } = await preparer(t, () => reponse);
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

test('sans clé, la lecture est annoncée comme indisponible', async (t) => {
  assert.equal(creerLecteur({ cle: '' }), null);
  const { appeler, connecter } = await demarrer(t);
  await connecter();
  assert.deepEqual((await appeler('GET', '/api/config')).corps, { lecture_etiquette: false });
  assert.equal((await appeler('POST', '/api/etiquettes', JPEG)).statut, 503);
});
