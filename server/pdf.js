import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { contenance, COULEURS, decrireAge, decrireDegre, pluriel, resume } from '../public/shared/bouteille.js';
import { decrireGarde } from '../public/shared/garde.js';
import { aUnPrix, decrireValeur, formaterPrix, valeurCave } from '../public/shared/prix.js';
import { lettreColonne, nombreARanger, nomCase } from '../public/shared/rangement.js';
import { estVin, TYPES } from '../public/shared/types.js';

// Les polices intégrées au format PDF n'ont pas tous les caractères des noms de vins étrangers (č, ő, cyrillique).
const { resolve } = createRequire(import.meta.url);
const NORMAL = resolve('dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf');
const GRAS = resolve('dejavu-fonts-ttf/ttf/DejaVuSansCondensed-Bold.ttf');

const MARGE = 36;
const PIED = 24;
const TEXTE = '#17211d';
const DISCRET = '#56635d';
const TRAIT = '#b9c4be';
const FOND = '#eef2f0';
// Les mêmes repères que sur le site.
const TEINTES = {
  rouge: '#7a1730', blanc: '#dccb6a', rosé: '#ec9a94', effervescent: '#cdae45', moelleux: '#cf8a1c', fortifié: '#59301c',
  whisky: '#c07a2c', rhum: '#c07a2c', spiritueux: '#c07a2c',
};

// Au-delà, le nom d'une bouteille ne tient plus dans sa case sur une page A4 en paysage.
const COLONNES_PAR_PAGE = 9;
const LIGNES_PAR_PAGE = 10;
// Dix lignes tiennent sous les titres de la première page.
const HAUTEUR_CASE = 39;
const CASES_PAR_LIGNE = 60;
const CASES_DETAILLEES = 8;

const nomComplet = (b) => [b.domaine, b.cuvee].filter(Boolean).join(', ');
const enCave = (bouteilles) => bouteilles.filter((b) => b.quantite > 0);
const compter = (bouteilles) => pluriel(bouteilles.reduce((somme, b) => somme + b.quantite, 0), 'bouteille');

function intervalles(total, parPage) {
  const taille = Math.ceil(total / Math.ceil(total / parPage));
  return Array.from({ length: Math.ceil(total / taille) }, (_, i) => [i * taille + 1, Math.min(total, (i + 1) * taille)]);
}

/** Découpe le plan d'une zone en pages lisibles. Celles qui n'auraient aucune bouteille sont écartées. */
export function decouperZone(zone, bouteilles) {
  const occupants = bouteilles.flatMap((bouteille) =>
    bouteille.places.filter((p) => p.zone_id === zone.id).map(({ colonne, ligne }) => ({ colonne, ligne, bouteille })));
  const blocs = intervalles(zone.lignes, LIGNES_PAR_PAGE).flatMap((lignes) =>
    intervalles(zone.colonnes, COLONNES_PAR_PAGE).map((colonnes) => ({
      lignes,
      colonnes,
      occupants: occupants.filter((o) =>
        o.ligne >= lignes[0] && o.ligne <= lignes[1] && o.colonne >= colonnes[0] && o.colonne <= colonnes[1]),
    })));
  const occupes = blocs.filter((bloc) => bloc.occupants.length);
  return { blocs: occupes, decoupe: blocs.length > 1, ecartes: blocs.length - occupes.length };
}

const TITRES_COULEURS = {
  rouge: 'Vins rouges', blanc: 'Vins blancs', rosé: 'Vins rosés', effervescent: 'Vins effervescents',
  moelleux: 'Vins moelleux', fortifié: 'Vins fortifiés',
};

/** Bouteilles en cave, par couleur pour le vin puis par type pour le reste, sans groupe vide. */
export function grouperListe(bouteilles) {
  const groupes = [
    ...COULEURS.map((couleur) => [TITRES_COULEURS[couleur], (b) => estVin(b) && b.couleur === couleur]),
    ['Vins sans couleur indiquée', (b) => estVin(b) && !b.couleur],
    ...Object.entries(TYPES).filter(([type]) => type !== 'vin').map(([type, { tous }]) => [tous, (b) => b.type === type]),
  ];
  return groupes
    .map(([titre, garder]) => ({ titre, bouteilles: enCave(bouteilles).filter(garder) }))
    .filter((groupe) => groupe.bouteilles.length);
}

/** Rangement en peu de place : au-delà de quelques cases, seul leur nombre est donné. */
export function resumerPlaces(b) {
  const zones = [...Map.groupBy(b.places, (p) => p.zone)].map(([zone, places]) =>
    `${zone} : ${places.length > CASES_DETAILLEES ? `${places.length} cases` : places.map(nomCase).join(', ')}`);
  const reste = nombreARanger(b);
  return [...zones, zones.length > 0 && reste > 0 && `${reste} à ranger`, b.emplacement].filter(Boolean).join('\n');
}

/** Document A4 en paysage, avec une position courante `y` et un pied de page numéroté. */
function ouvrir(titre) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, bufferPages: true, font: NORMAL, lang: 'fr-FR', info: { Title: titre } });
  const date = new Date().toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Paris' });
  const largeur = doc.page.width - 2 * MARGE;
  const bas = doc.page.height - MARGE - PIED;
  let y = MARGE;

  const ecrire = (texte, x, haut, { gras = false, taille = 8, couleur = TEXTE, ...options } = {}) =>
    doc.font(gras ? GRAS : NORMAL, taille).fillColor(couleur).text(texte, x, haut, options);
  const mesurer = (texte, { gras = false, taille = 8, ...options }) =>
    doc.font(gras ? GRAS : NORMAL, taille).heightOfString(texte, options);

  function nouvellePage() {
    doc.addPage();
    y = MARGE;
  }
  function reserver(hauteur) {
    if (y + hauteur > bas) nouvellePage();
  }
  function ligne(texte, { avant = 0, apres = 4, ...options } = {}) {
    y += avant;
    const style = { width: largeur, ...options };
    const hauteur = mesurer(texte, style);
    reserver(hauteur);
    ecrire(texte, MARGE, y, style);
    y += hauteur + apres;
  }

  /** `colonnes` : { titre, largeur, align, gras, lire }. L'en-tête est répété sur chaque page. */
  function tableau(titreTableau, colonnes, elements) {
    const cellules = (valeurs, gras) => {
      let x = MARGE;
      return colonnes.map((colonne, i) => {
        const cellule = { texte: valeurs[i], x: x + 3, options: { width: colonne.largeur - 6, align: colonne.align, gras: gras || colonne.gras } };
        x += colonne.largeur;
        return cellule;
      });
    };
    const poser = (rangee, hauteur) => {
      for (const { texte, x, options } of rangee) ecrire(texte, x, y + 3, { ...options, height: hauteur - 5, ellipsis: true });
      y += hauteur;
    };
    const entete = () => {
      doc.rect(MARGE, y, largeur, 17).fill(FOND);
      poser(cellules(colonnes.map((c) => c.titre), true), 17);
    };
    const placeMax = bas - MARGE - 17;

    y += 10;
    // Un titre ne reste jamais seul en bas de page.
    reserver(70);
    ligne(titreTableau, { gras: true, taille: 11 });
    entete();
    for (const element of elements) {
      const rangee = cellules(colonnes.map((c) => c.lire(element) || ''));
      const hauteur = Math.min(placeMax, Math.max(...rangee.map((c) => mesurer(c.texte, c.options))) + 7);
      if (y + hauteur > bas) {
        nouvellePage();
        entete();
      }
      poser(rangee, hauteur);
      doc.moveTo(MARGE, y).lineTo(MARGE + largeur, y).lineWidth(0.5).stroke(TRAIT);
    }
  }

  async function terminer() {
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i);
      const style = { width: largeur, couleur: DISCRET, taille: 7.5, lineBreak: false };
      ecrire(`${titre} · ${date}`, MARGE, bas + 12, style);
      ecrire(`Page ${i + 1} sur ${count}`, MARGE, bas + 12, { ...style, align: 'right', lineBreak: true });
    }
    doc.end();
    return Buffer.concat(await doc.toArray());
  }

  ligne(titre, { gras: true, taille: 18, apres: 2 });
  return { doc, ecrire, mesurer, ligne, tableau, nouvellePage, reserver, terminer, largeur, avancer: (n) => { y += n; }, position: () => y };
}

function dessinerBloc({ doc, ecrire, mesurer, largeur, position, avancer }, { lignes, colonnes, occupants }) {
  const marge = 22;
  const entete = 16;
  const haut = position();
  const nbColonnes = colonnes[1] - colonnes[0] + 1;
  const nbLignes = lignes[1] - lignes[0] + 1;
  const largeurCase = Math.min(150, (largeur - marge) / nbColonnes);
  const xCase = (colonne) => MARGE + marge + (colonne - colonnes[0]) * largeurCase;
  const yCase = (ligne) => haut + entete + (ligne - lignes[0]) * HAUTEUR_CASE;

  for (let c = colonnes[0]; c <= colonnes[1]; c++) ecrire(lettreColonne(c), xCase(c), haut + 2, { width: largeurCase, align: 'center', gras: true, taille: 9 });
  for (let l = lignes[0]; l <= lignes[1]; l++) {
    ecrire(String(l), MARGE, yCase(l) + HAUTEUR_CASE / 2 - 6, { width: marge - 4, align: 'right', gras: true, taille: 9 });
  }
  for (const { colonne, ligne, bouteille: b } of occupants) {
    const x = xCase(colonne);
    const y = yCase(ligne);
    doc.rect(x, y, largeurCase, HAUTEUR_CASE).fill(FOND);
    doc.rect(x, y, 4, HAUTEUR_CASE).fill(TEINTES[b.couleur ?? b.type] ?? TRAIT);
    const nom = { width: largeurCase - 11, taille: 7, gras: true, height: 18, ellipsis: true };
    const hauteurNom = Math.min(18, mesurer(b.domaine, { width: nom.width, taille: 7, gras: true }));
    ecrire(b.domaine, x + 8, y + 4, nom);
    const suite = [b.millesime ?? (b.age && decrireAge(b.age)), b.cuvee].filter(Boolean).join(' · ');
    ecrire(suite, x + 8, y + 5 + hauteurNom, { width: nom.width, taille: 7, height: 18, ellipsis: true });
  }
  const droite = xCase(colonnes[1] + 1);
  const bas = yCase(lignes[1] + 1);
  doc.lineWidth(0.6).strokeColor(TRAIT);
  for (let i = 0; i <= nbColonnes; i++) doc.moveTo(xCase(colonnes[0] + i), haut + entete).lineTo(xCase(colonnes[0] + i), bas);
  for (let i = 0; i <= nbLignes; i++) doc.moveTo(MARGE + marge, yCase(lignes[0] + i)).lineTo(droite, yCase(lignes[0] + i));
  doc.stroke();
  avancer(bas - haut);
}

const detail = (b) => [resume(b), b.couleur, contenance(b.contenance_cl)].filter(Boolean).join(', ');

/** Plan de chaque zone, suivi de la liste alphabétique de ses bouteilles avec leurs cases. */
export function pdfPlan(zones, toutes) {
  const bouteilles = enCave(toutes);
  const page = ouvrir('Plan de la cave');
  const { ligne, tableau, nouvellePage } = page;
  const aRanger = bouteilles.filter((b) => nombreARanger(b) > 0);
  const reste = aRanger.reduce((somme, b) => somme + nombreARanger(b), 0);
  ligne([compter(bouteilles), pluriel(zones.length, 'zone'), reste > 0 && `${reste} à ranger`].filter(Boolean).join(' · '), { taille: 10, couleur: DISCRET });

  zones.forEach((zone, rang) => {
    const { blocs, decoupe, ecartes } = decouperZone(zone, bouteilles);
    const occupation = `${pluriel(zone.occupees, 'bouteille')} sur ${pluriel(zone.lignes * zone.colonnes, 'case')}`;
    // Une zone vide ne prend que deux lignes, à la suite de la précédente.
    if (rang && blocs.length) nouvellePage();
    ligne(zone.nom, { gras: true, taille: 14, avant: blocs.length ? 6 : 14, apres: 1 });
    ligne(occupation + (blocs.length && ecartes ? ' · Les parties sans bouteille ne sont pas imprimées.' : ''), { taille: 9, couleur: DISCRET });
    if (!blocs.length) return;

    for (const bloc of blocs) {
      const { colonnes: [c1, c2], lignes: [l1, l2] } = bloc;
      page.reserver((l2 - l1 + 1) * HAUTEUR_CASE + 16 + (decoupe ? 14 : 0));
      if (decoupe) ligne(`${zone.nom}, colonnes ${lettreColonne(c1)} à ${lettreColonne(c2)}, lignes ${l1} à ${l2}`, { taille: 9, apres: 2 });
      dessinerBloc(page, bloc);
      page.avancer(12);
    }

    const rangees = bouteilles.flatMap((b) => {
      const cases = b.places.filter((p) => p.zone_id === zone.id).map(nomCase);
      return Array.from({ length: Math.ceil(cases.length / CASES_PAR_LIGNE) }, (_, i) =>
        ({ b, cases: cases.slice(i * CASES_PAR_LIGNE, (i + 1) * CASES_PAR_LIGNE).join(', ') }));
    });
    tableau(`Où trouver chaque bouteille : ${zone.nom}`, [
      { titre: 'Bouteille', largeur: 270, gras: true, lire: ({ b }) => nomComplet(b) },
      { titre: 'Détail', largeur: 250, lire: ({ b }) => detail(b) },
      { titre: 'Cases', largeur: page.largeur - 520, gras: true, lire: ({ cases }) => cases },
    ], rangees);
  });

  if (aRanger.length) {
    if (zones.length) nouvellePage();
    tableau('Bouteilles sans case', [
      { titre: 'Bouteille', largeur: 270, gras: true, lire: nomComplet },
      { titre: 'Détail', largeur: 250, lire: detail },
      { titre: 'À ranger', largeur: 60, align: 'center', lire: (b) => String(nombreARanger(b)) },
      { titre: 'Autre emplacement', largeur: page.largeur - 580, lire: (b) => b.emplacement },
    ], aRanger);
  }
  return page.terminer();
}

/** Liste de toutes les bouteilles en cave, avec quantité, garde, rangement et prix. */
export function pdfListe(toutes) {
  const bouteilles = enCave(toutes);
  const page = ouvrir('Liste des bouteilles');
  page.ligne(compter(bouteilles), { taille: 10, apres: 1 });
  const valeur = decrireValeur(valeurCave(bouteilles));
  if (valeur) page.ligne(valeur, { taille: 10, couleur: DISCRET });

  const colonnes = [
    { titre: 'Bouteille', largeur: 178, gras: true, lire: nomComplet },
    {
      titre: 'Origine', largeur: 122,
      lire: (b) => [b.age && decrireAge(b.age), b.degre && decrireDegre(b.degre), b.appellation, b.region, !b.appellation && !b.region && b.pays]
        .filter(Boolean).join(', '),
    },
    { titre: 'Année', largeur: 40, lire: (b) => b.millesime && String(b.millesime) },
    { titre: 'Format', largeur: 42, lire: (b) => contenance(b.contenance_cl) },
    { titre: 'Qté', largeur: 32, align: 'center', gras: true, lire: (b) => String(b.quantite) },
    { titre: 'Garde', largeur: 104, lire: decrireGarde },
    { titre: 'Rangement', largeur: 122, lire: resumerPlaces },
    { titre: 'Prix estimé', largeur: 62, align: 'right', lire: (b) => aUnPrix(b) && formaterPrix(b.prix_centimes) },
  ];
  colonnes.push({
    titre: 'Total', largeur: page.largeur - colonnes.reduce((somme, c) => somme + c.largeur, 0), align: 'right',
    lire: (b) => aUnPrix(b) && formaterPrix(b.quantite * b.prix_centimes),
  });
  for (const { titre, bouteilles: groupe } of grouperListe(bouteilles)) page.tableau(`${titre} (${compter(groupe)})`, colonnes, groupe);
  return page.terminer();
}
