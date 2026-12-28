import assert from 'node:assert/strict';
import { test } from 'node:test';
import { creerAtelierPdf } from '../server/atelier-pdf.js';
import { decouperZone, grouperListe, pdfListe, pdfPlan, resumerPlaces } from '../server/pdf.js';
import { demarrer } from './outils.js';

const ZONE = { id: 1, nom: 'Cave du fond', colonnes: 26, lignes: 100, occupees: 1 };
const place = (colonne, ligne, zone = ZONE) => ({ id: colonne * 1000 + ligne, zone_id: zone.id, zone: zone.nom, colonne, ligne });
const bouteille = (champs) => ({ type: 'vin', domaine: 'Château Test', couleur: 'rouge', millesime: 2015, contenance_cl: 75, quantite: 1, places: [], ...champs });
const nombreDePages = (pdf) => pdf.toString('latin1').match(/\/Type \/Page\b/g).length;

test('le plan garde chaque bouteille rangée et saute les pages vides', () => {
  const { blocs, ecartes } = decouperZone(ZONE, [bouteille({ quantite: 3, places: [place(1, 1), place(9, 10), place(26, 100)] })]);
  assert.deepEqual(blocs.map((b) => b.occupants.length), [2, 1]);
  assert.deepEqual([blocs[1].colonnes, blocs[1].lignes], [[19, 26], [91, 100]]);
  assert.equal(ecartes, 28);
  const petite = decouperZone({ ...ZONE, colonnes: 6, lignes: 5 }, [bouteille({ places: [place(6, 5)] })]);
  assert.deepEqual([petite.blocs.length, petite.decoupe], [1, false]);
});

test('la liste range chaque bouteille en cave dans un seul groupe', () => {
  const groupes = grouperListe([
    bouteille({ type: 'rhum', couleur: null }), bouteille({ couleur: null }), bouteille({}), bouteille({ quantite: 0 }), bouteille({ couleur: 'blanc' }),
  ]);
  assert.deepEqual(groupes.map((g) => [g.titre, g.bouteilles.length]),
    [['Vins rouges', 1], ['Vins blancs', 1], ['Vins sans couleur indiquée', 1], ['Rhums', 1]]);
});

test('le rangement dit les cases, le reste à ranger et l’autre emplacement', () => {
  assert.equal(resumerPlaces(bouteille({ quantite: 3, places: [place(1, 2), place(2, 3)], emplacement: 'Garage' })), 'Cave du fond : A2, B3\n1 à ranger\nGarage');
  assert.equal(resumerPlaces(bouteille({ quantite: 9, places: Array.from({ length: 9 }, (_, i) => place(1, i + 1)) })), 'Cave du fond : 9 cases');
  assert.equal(resumerPlaces(bouteille({})), '');
});

test('les deux PDF se téléchargent avec un compte', async (t) => {
  const { appeler, connecter, visiteur } = await demarrer(t);
  assert.equal((await visiteur().appeler('GET', '/api/plan.pdf')).statut, 401);
  await connecter();
  for (const nom of ['plan', 'liste']) {
    const { statut, entetes, corps } = await appeler('GET', `/api/${nom}.pdf`);
    assert.deepEqual([statut, entetes.get('content-type'), corps.subarray(0, 5).toString()], [200, 'application/pdf', '%PDF-']);
    assert.match(entetes.get('content-disposition'), /^inline; filename="[a-z-]+-\d{4}-\d\d-\d\d-\d\dh\d\dm\d\d\.pdf"$/);
  }
});

test('des noms très longs et une zone pleine d’un même vin ne cassent pas la mise en page', async () => {
  const pleine = Array.from({ length: 2600 }, (_, i) => place((i % 26) + 1, Math.floor(i / 26) + 1));
  const longue = bouteille({ domaine: 'M'.repeat(200), cuvee: 'Cuvée très longue '.repeat(11), emplacement: 'x '.repeat(100), quantite: 2601, places: pleine });
  const plan = await pdfPlan([{ ...ZONE, occupees: 2600 }], [longue]);
  assert.ok(nombreDePages(plan) >= 30 && nombreDePages(plan) < 60, `${nombreDePages(plan)} pages`);
  assert.equal(nombreDePages(await pdfListe([longue])), 1);
});

test('un PDF en préparation ne bloque pas le site, et chacun n’en demande qu’un à la fois', async (t) => {
  const { appeler, connecter, membre } = await demarrer(t);
  await connecter();
  const bob = membre('bob@exemple.fr');
  let fini = false;
  const plan = appeler('GET', '/api/plan.pdf').then((r) => { fini = true; return r; });
  const [seconde, autre] = [appeler('GET', '/api/liste.pdf'), bob.appeler('GET', '/api/plan.pdf')];
  assert.equal((await seconde).statut, 429);
  assert.equal((await bob.appeler('GET', '/api/bouteilles')).statut, 200);
  assert.equal(fini, false);
  assert.deepEqual([(await plan).statut, (await autre).statut], [200, 200]);
  assert.equal((await appeler('GET', '/api/liste.pdf')).statut, 200);
});

test('un PDF trop long ou en échec est abandonné sans bloquer les suivants', async (t) => {
  t.mock.method(console, 'error', () => {});
  const vide = () => ({ zones: [], bouteilles: [] });
  await assert.rejects(creerAtelierPdf({ delai: 1 })(1, 'plan', vide), { statut: 503 });
  const fabriquer = creerAtelierPdf();
  await assert.rejects(fabriquer(1, 'plan', () => ({ zones: null, bouteilles: null })), { statut: 503 });
  assert.equal(Buffer.from(await fabriquer(1, 'plan', vide)).subarray(0, 5).toString(), '%PDF-');
});

test('des membres qui demandent leur plan en même temps reçoivent chacun le leur', async (t) => {
  const site = await demarrer(t);
  const membres = [];
  for (let n = 1; n <= 3; n++) {
    const client = site.membre(`m${n}@exemple.fr`);
    await client.appeler('POST', '/api/zones', { nom: 'Cave', lignes: 100, colonnes: 26 });
    const [{ id }] = (await client.appeler('GET', '/api/zones')).corps;
    // Une page par bloc occupé : le nombre de pages dit de quelle cave vient le PDF.
    const places = Array.from({ length: n }, (_, i) => ({ zone_id: id, colonne: 1, ligne: i * 10 + 1 }));
    await client.appeler('POST', '/api/bouteilles', { domaine: 'X', quantite: n, places });
    membres.push(client);
  }
  const seuls = [];
  for (const client of membres) seuls.push(nombreDePages((await client.appeler('GET', '/api/plan.pdf')).corps));
  assert.equal(new Set(seuls).size, 3);
  const ensemble = await Promise.all(membres.map((client) => client.appeler('GET', '/api/plan.pdf')));
  assert.deepEqual(ensemble.map((r) => nombreDePages(r.corps)), seuls);
});
