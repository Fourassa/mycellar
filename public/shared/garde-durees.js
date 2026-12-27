// Durées théoriques de garde, en années après le millésime.
//
// Chaque durée est [début, fin] ou [début, fin, fin d'un grand millésime].
// Ce sont des ordres de grandeur relevés le 27/12/2026 dans les sources citées,
// pas des certitudes : producteur, millésime et cave comptent autant.
//
// Conventions quand la source est imprécise (choix de ce module) :
// - « à boire jeune » devient [0, 2], « dans l'année » devient [0, 1] ;
// - quand la source ne donne qu'une fin, le début est estimé ici ;
// - « et plus » n'est chiffré que si une autre source citée donne un nombre.

export const SOURCES = {
  hachette: {
    nom: 'Guide Hachette des Vins',
    url: 'https://www.hachette-vins.com/tout-sur-le-vin/appellations-vins/',
  },
  vinatis: {
    nom: 'Vinatis, « Qu’est-ce qu’un vin de garde ? »',
    url: 'https://www.vinatis.com/blog-qu-est-ce-qu-un-vin-de-garde',
  },
  lhotellerie: {
    nom: 'L’Hôtellerie Restauration, « Millésime d’un vin »',
    url: 'https://www.lhotellerie-restauration.fr/sos-experts/530-millesimes',
  },
  fredswan: {
    nom: 'Fred Swan, « Aging Wine by Region and Varietal » (en anglais)',
    url: 'https://www.fredswan.wine/2016/10/17/aging-wine-by-region-varietal/',
  },
};

const JEUNE = [0, 2];

function source(cle) {
  return SOURCES[cle];
}

// Fiche d'appellation du Guide Hachette : le lien mène à la page exacte.
function h(id, slug, noms, durees, autres = []) {
  return {
    noms,
    durees,
    sources: [
      { nom: SOURCES.hachette.nom, url: `${SOURCES.hachette.url}${id}/${slug}` },
      ...autres.map(source),
    ],
  };
}

function regle(noms, durees, ...cles) {
  return { noms, durees, sources: cles.map(source) };
}

export const APPELLATIONS = [
  // Beaujolais
  h(100, 'beaujolais', ['Beaujolais'], { rouge: [1, 2], blanc: [1, 2], rosé: [1, 2] }),
  h(101, 'beaujolais-villages', ['Beaujolais-Villages'], { rouge: [2, 4], blanc: [1, 2], rosé: [1, 2] }),
  h(102, 'brouilly', ['Brouilly'], { rouge: [2, 3] }),
  h(105, 'chiroubles', ['Chiroubles'], { rouge: [2, 5] }),
  h(106, 'fleurie', ['Fleurie'], { rouge: [2, 5] }),
  h(107, 'julienas', ['Juliénas'], { rouge: [3, 7] }),
  h(108, 'morgon', ['Morgon'], { rouge: [3, 10] }),
  h(109, 'moulin-a-vent', ['Moulin-à-Vent'], { rouge: [3, 10] }),
  regle(['Beaujolais nouveau', 'Beaujolais primeur', 'Beaujolais-Villages nouveau', 'Beaujolais-Villages primeur'],
    { rouge: [0, 1], rosé: [0, 1] }, 'lhotellerie'),
  regle(['Chénas', 'Régnié', 'Côte de Brouilly', 'Saint-Amour'], { rouge: [3, 8] }, 'lhotellerie'),

  // Bordeaux
  h(113, 'bordeaux', ['Bordeaux'], { rouge: [1, 2] }),
  h(115, 'bordeaux-blanc', ['Bordeaux', 'Bordeaux blanc'], { blanc: [2, 5] }),
  h(117, 'bordeaux-superieur', ['Bordeaux supérieur'], { rouge: [3, 5], moelleux: [3, 7] }),
  h(118, 'castillon-cotes-de-bordeaux', ['Castillon Côtes de Bordeaux', 'Côtes de Castillon'], { rouge: [4, 9] }),
  h(122, 'blaye-cotes-de-bordeaux', ['Blaye Côtes de Bordeaux', 'Premières Côtes de Blaye'], { rouge: [3, 7], blanc: [1, 3] }),
  h(124, 'cotes-de-bourg', ['Côtes de Bourg'], { rouge: [3, 8], blanc: [2, 3] }),
  h(126, 'fronsac', ['Fronsac', 'Canon-Fronsac'], { rouge: [5, 10] }),
  h(127, 'pomerol', ['Pomerol'], { rouge: [7, 20] }),
  h(128, 'lalande-de-pomerol', ['Lalande-de-Pomerol'], { rouge: [5, 10] }),
  h(129, 'saint-emilion', ['Saint-Émilion'], { rouge: [2, 6] }),
  h(50, 'saint-emilion-grand-cru', ['Saint-Émilion grand cru', 'Saint-Émilion premier grand cru'], { rouge: [5, 20, 30] }, ['vinatis']),
  h(131, 'lussac-saint-emilion', ['Lussac-Saint-Émilion'], { rouge: [5, 10] }),
  h(142, 'pessac-leognan', ['Pessac-Léognan'], { rouge: [7, 20, 30], blanc: [2, 5, 15] }, ['vinatis']),
  h(145, 'medoc', ['Médoc'], { rouge: [5, 15] }),
  h(146, 'haut-medoc', ['Haut-Médoc'], { rouge: [5, 15] }),
  h(149, 'moulis-en-medoc', ['Moulis', 'Moulis-en-Médoc'], { rouge: [5, 15] }),
  h(12, 'pauillac', ['Pauillac'], { rouge: [10, 20, 30] }, ['vinatis']),
  h(55, 'margaux', ['Margaux'], { rouge: [10, 20, 30] }, ['vinatis']),
  h(19, 'saint-estephe', ['Saint-Estèphe'], { rouge: [10, 20, 30] }, ['vinatis']),
  h(30, 'saint-julien', ['Saint-Julien'], { rouge: [10, 20, 30] }, ['vinatis']),
  h(18, 'sauternes', ['Sauternes'], { moelleux: [5, 25, 50] }, ['lhotellerie', 'fredswan']),
  h(17, 'barsac', ['Barsac'], { moelleux: [5, 25, 50] }, ['lhotellerie', 'fredswan']),
  regle(['Entre-deux-Mers'], { blanc: [1, 3] }, 'lhotellerie'),

  // Bourgogne
  h(22, 'bourgogne', ['Bourgogne'], { rouge: [2, 5], blanc: [2, 5], rosé: JEUNE }),
  h(161, 'bourgogne-aligote', ['Bourgogne aligoté'], { blanc: [1, 3] }),
  h(165, 'bourgogne-hautes-cotes-de-nuits', ['Bourgogne Hautes-Côtes de Nuits', 'Hautes-Côtes de Nuits'], { rouge: [3, 10], blanc: [2, 8], rosé: JEUNE }),
  h(166, 'bourgogne-hautes-cotes-de-beaune', ['Bourgogne Hautes-Côtes de Beaune', 'Hautes-Côtes de Beaune'], { rouge: [3, 5, 10], blanc: [3, 5], rosé: JEUNE }),
  h(168, 'petit-chablis', ['Petit Chablis'], { blanc: [1, 2] }),
  h(169, 'chablis', ['Chablis'], { blanc: [3, 5] }),
  h(170, 'chablis-premier-cru', ['Chablis premier cru'], { blanc: [5, 10] }),
  h(171, 'chablis-grand-cru', ['Chablis grand cru'], { blanc: [10, 15] }),
  h(173, 'marsannay', ['Marsannay'], { rouge: [5, 10, 15], blanc: [2, 3, 10], rosé: [0, 2] }),
  h(175, 'gevrey-chambertin', ['Gevrey-Chambertin'], { rouge: [3, 15] }),
  h(177, 'chambertin-clos-de-beze', ['Chambertin-Clos de Bèze'], { rouge: [10, 20, 50] }),
  regle(['Chambertin', 'Chapelle-Chambertin', 'Charmes-Chambertin', 'Griotte-Chambertin', 'Latricières-Chambertin',
    'Mazis-Chambertin', 'Mazoyères-Chambertin', 'Ruchottes-Chambertin', 'Clos de la Roche', 'Clos Saint-Denis',
    'Clos de Tart', 'Clos des Lambrays', 'Bonnes-Mares', 'Musigny', 'Clos de Vougeot', 'Clos Vougeot', 'Grands-Échezeaux',
    'Richebourg', 'La Romanée', 'Romanée-Conti', 'Romanée-Saint-Vivant', 'La Tâche', 'La Grande Rue'],
  { rouge: [10, 20, 25] }, 'vinatis', 'lhotellerie'),
  h(199, 'echezeaux', ['Échezeaux'], { rouge: [10, 15, 20] }),
  h(187, 'morey-saint-denis', ['Morey-Saint-Denis'], { rouge: [3, 15], blanc: [2, 4] }),
  h(193, 'chambolle-musigny', ['Chambolle-Musigny'], { rouge: [3, 15] }),
  h(201, 'vosne-romanee', ['Vosne-Romanée'], { rouge: [5, 15] }),
  h(208, 'nuits-saint-georges', ['Nuits-Saint-Georges'], { rouge: [5, 15], blanc: [2, 5] }),
  h(213, 'corton', ['Corton'], { rouge: [8, 15], blanc: [4, 12] }),
  h(214, 'corton-charlemagne', ['Corton-Charlemagne'], { blanc: [10, 30] }),
  h(215, 'savigny-les-beaune', ['Savigny-lès-Beaune'], { rouge: [5, 15], blanc: [4, 12] }),
  h(217, 'beaune', ['Beaune'], { rouge: [5, 10, 20], blanc: [3, 5] }),
  h(219, 'pommard', ['Pommard'], { rouge: [5, 10] }),
  h(220, 'volnay', ['Volnay'], { rouge: [3, 8] }),
  h(224, 'meursault', ['Meursault'], { blanc: [8, 15], rouge: [5, 10] }),
  h(226, 'puligny-montrachet', ['Puligny-Montrachet'], { blanc: [5, 15], rouge: [4, 12] }),
  h(228, 'montrachet', ['Montrachet'], { blanc: [10, 15, 30] }),
  h(233, 'chassagne-montrachet', ['Chassagne-Montrachet'], { blanc: [3, 12], rouge: [5, 15] }),
  h(234, 'saint-aubin', ['Saint-Aubin'], { blanc: [6, 10, 15], rouge: [4, 6, 15] }),
  h(235, 'santenay', ['Santenay'], { rouge: [5, 10, 25], blanc: [5, 10, 25] }),
  h(240, 'rully', ['Rully'], { blanc: [1, 3], rouge: [4, 5] }),
  h(241, 'mercurey', ['Mercurey'], { rouge: [3, 6], blanc: [3, 6] }),
  h(242, 'givry', ['Givry'], { rouge: [5, 8], blanc: [3, 6] }),
  h(245, 'macon-et-macon-villages', ['Mâcon', 'Mâcon-Villages'], { rouge: [3, 5], blanc: [2, 4], rosé: [0, 1] }),
  h(248, 'pouilly-fuisse', ['Pouilly-Fuissé'], { blanc: [5, 10] }),
  h(252, 'saint-veran', ['Saint-Véran'], { blanc: [5, 7] }),

  // Effervescents
  h(253, 'champagne', ['Champagne'], { effervescent: [5, 10, 20] }, ['lhotellerie', 'vinatis']),
  h(167, 'cremant-de-bourgogne', ['Crémant de Bourgogne'], { effervescent: JEUNE }),
  h(457, 'cremant-d-alsace', ['Crémant d’Alsace'], { effervescent: JEUNE }),
  regle(['Crémant'], { effervescent: [0, 3] }, 'lhotellerie'),

  // Jura et Savoie
  h(256, 'arbois', ['Arbois'], { rouge: [3, 5], blanc: [1, 3], rosé: JEUNE, moelleux: [2, 10] }),
  h(258, 'cotes-du-jura', ['Côtes du Jura'], { rouge: [3, 5], blanc: [1, 3], rosé: JEUNE, moelleux: [2, 10] }),
  h(256, 'arbois', ['Arbois vin jaune', 'Vin jaune'], { blanc: [7, 50] }),
  h(258, 'cotes-du-jura', ['Côtes du Jura vin jaune'], { blanc: [7, 50] }),
  h(257, 'chateau-chalon', ['Château-Chalon'], { blanc: [7, 50, 100] }),
  h(261, 'savoie-vin-de', ['Savoie', 'Vin de Savoie'], { rouge: [2, 6], blanc: [1, 2], rosé: JEUNE }),

  // Rhône
  h(323, 'cotes-du-rhone', ['Côtes du Rhône'], { rouge: [2, 4], blanc: [1, 3], rosé: JEUNE }),
  h(324, 'cotes-du-rhone-villages', ['Côtes du Rhône Villages'], { rouge: [2, 8], blanc: [1, 4], rosé: JEUNE }),
  h(325, 'cote-rotie', ['Côte-Rôtie'], { rouge: [5, 20] }),
  h(326, 'condrieu', ['Condrieu'], { blanc: [1, 5] }),
  h(328, 'saint-joseph', ['Saint-Joseph'], { rouge: [3, 10], blanc: [3, 10] }),
  h(329, 'crozes-hermitage', ['Crozes-Hermitage'], { rouge: [2, 5], blanc: [2, 5] }),
  h(330, 'hermitage', ['Hermitage', 'Ermitage'], { rouge: [5, 20, 30], blanc: [3, 5] }),
  h(331, 'cornas', ['Cornas'], { rouge: [5, 20] }),
  h(333, 'gigondas', ['Gigondas'], { rouge: [8, 10], rosé: [1, 3] }),
  h(28, 'vacqueyras', ['Vacqueyras'], { rouge: [3, 10], blanc: [1, 2], rosé: [1, 2] }),
  h(334, 'chateauneuf-du-pape', ['Châteauneuf-du-Pape'], { rouge: [5, 20], blanc: [1, 10] }),
  h(335, 'lirac', ['Lirac'], { rouge: [2, 8], blanc: [1, 3], rosé: [1, 2] }),
  h(336, 'tavel', ['Tavel'], { rosé: [2, 3] }),
  h(340, 'ventoux', ['Ventoux', 'Côtes du Ventoux'], { rouge: [3, 5], blanc: [1, 2], rosé: [1, 2] }),
  h(341, 'luberon', ['Luberon', 'Côtes du Luberon'], { rouge: [2, 5], blanc: [1, 3], rosé: [0, 2] }),
  h(9001, 'rasteau-sec', ['Rasteau'], { rouge: [3, 6, 10] }),

  // Provence, Corse, Languedoc et Roussillon
  h(281, 'cotes-de-provence', ['Côtes de Provence'], { rouge: [5, 8], blanc: JEUNE, rosé: JEUNE }),
  h(284, 'bandol', ['Bandol'], { rouge: [10, 15, 25], blanc: [1, 3], rosé: [1, 3] }, ['lhotellerie']),
  h(290, 'patrimonio', ['Patrimonio'], { rouge: [2, 5], blanc: [2, 3], rosé: JEUNE }),
  h(268, 'corbieres', ['Corbières'], { rouge: [2, 5, 10], blanc: [1, 3], rosé: JEUNE }),
  h(270, 'languedoc', ['Languedoc', 'Coteaux du Languedoc'], { rouge: [2, 4, 10], blanc: [1, 3], rosé: [1, 3] }),
  h(271, 'faugeres', ['Faugères'], { rouge: [4, 5], blanc: JEUNE, rosé: JEUNE }),
  h(272, 'fitou', ['Fitou'], { rouge: [3, 10] }),
  h(273, 'minervois', ['Minervois'], { rouge: [2, 4, 10], blanc: JEUNE, rosé: JEUNE }),
  h(274, 'saint-chinian', ['Saint-Chinian'], { rouge: [4, 5], blanc: JEUNE, rosé: JEUNE }),
  h(558, 'pic-saint-loup', ['Pic Saint-Loup'], { rouge: [4, 8], rosé: [0, 1] }),
  h(279, 'cotes-du-roussillon-villages', ['Côtes du Roussillon Villages'], { rouge: [3, 8] }),
  h(345, 'banyuls', ['Banyuls'], { fortifié: [2, 30] }, ['vinatis']),
  h(348, 'maury', ['Maury'], { fortifié: [2, 30] }),
  h(347, 'rivesaltes', ['Rivesaltes'], { fortifié: [2, 30] }),
  h(349, 'muscat-de-rivesaltes', ['Muscat de Rivesaltes'], { fortifié: [2, 10] }),

  // Sud-Ouest
  h(291, 'cahors', ['Cahors'], { rouge: [4, 8, 10] }),
  h(292, 'gaillac', ['Gaillac'], { rouge: [4, 5], blanc: JEUNE, rosé: JEUNE }),
  h(303, 'irouleguy', ['Irouléguy'], { rouge: [3, 6], blanc: [1, 3], rosé: JEUNE }),
  h(304, 'jurancon', ['Jurançon'], { moelleux: [3, 20], blanc: [1, 5] }),
  h(304, 'jurancon', ['Jurançon sec'], { blanc: [1, 5] }),
  h(307, 'madiran', ['Madiran'], { rouge: [5, 10, 25] }, ['lhotellerie']),
  h(311, 'bergerac', ['Bergerac'], { rouge: [2, 5], blanc: [1, 3], rosé: [0, 2] }),
  h(315, 'monbazillac', ['Monbazillac'], { moelleux: [3, 10] }),
  h(319, 'pecharmant', ['Pécharmant'], { rouge: [6, 7, 15] }),

  // Alsace
  h(406, 'alsace-grand-cru', ['Alsace grand cru'], { blanc: [2, 10] }),
  h(93, 'alsace-riesling', ['Alsace riesling', 'Riesling d’Alsace'], { blanc: [2, 10] }),
  h(95, 'alsace-gewurztraminer', ['Alsace gewurztraminer', 'Gewurztraminer d’Alsace'], { blanc: [2, 10] }),
  h(96, 'alsace-pinot-gris', ['Alsace pinot gris', 'Pinot gris d’Alsace'], { blanc: [3, 10] }),
  h(90, 'alsace-sylvaner', ['Alsace sylvaner', 'Sylvaner d’Alsace'], { blanc: [1, 3] }),
  h(97, 'alsace-pinot-noir', ['Alsace pinot noir', 'Pinot noir d’Alsace'], { rouge: [2, 10], rosé: JEUNE }),

  // Loire
  h(462, 'muscadet-sevre-et-maine', ['Muscadet', 'Muscadet Sèvre et Maine'], { blanc: [2, 5] }),
  h(466, 'anjou', ['Anjou'], { rouge: [0, 3], blanc: [0, 3], rosé: [0, 3] }),
  h(473, 'savennieres', ['Savennières'], { blanc: [10, 20] }),
  h(477, 'coteaux-du-layon', ['Coteaux du Layon'], { moelleux: [5, 25, 40] }, ['lhotellerie', 'fredswan']),
  h(479, 'quarts-de-chaume', ['Quarts de Chaume'], { moelleux: [5, 20] }),
  h(480, 'saumur', ['Saumur'], { rouge: [3, 5, 10], blanc: [0, 2], effervescent: [0, 2] }),
  h(483, 'saumur-champigny', ['Saumur-Champigny'], { rouge: [3, 10] }),
  h(486, 'touraine', ['Touraine'], { rouge: [2, 4], blanc: [1, 3], rosé: JEUNE, effervescent: JEUNE }),
  h(490, 'bourgueil', ['Bourgueil'], { rouge: [5, 10], rosé: JEUNE }),
  h(491, 'chinon', ['Chinon'], { rouge: [5, 10], blanc: [1, 5], rosé: JEUNE }),
  h(494, 'saint-nicolas-de-bourgueil', ['Saint-Nicolas-de-Bourgueil'], { rouge: [5, 10], rosé: JEUNE }),
  h(495, 'montlouis-sur-loire', ['Montlouis', 'Montlouis-sur-Loire'], { blanc: [1, 5], moelleux: [3, 10, 25], effervescent: JEUNE }, ['lhotellerie']),
  h(496, 'vouvray', ['Vouvray'], { blanc: [1, 5], moelleux: [3, 10, 25], effervescent: JEUNE }, ['lhotellerie']),
  h(507, 'menetou-salon', ['Menetou-Salon'], { blanc: [1, 3], rouge: [1, 5], rosé: JEUNE }),
  h(509, 'pouilly-fume', ['Pouilly-Fumé'], { blanc: [1, 5] }),
  h(513, 'sancerre', ['Sancerre'], { blanc: [1, 5], rouge: [1, 5], rosé: [1, 5] }),

  // Autres pays
  regle(['Barolo'], { rouge: [5, 25] }, 'fredswan'),
  regle(['Barbaresco'], { rouge: [5, 20] }, 'fredswan'),
  regle(['Brunello di Montalcino'], { rouge: [5, 20, 25] }, 'fredswan', 'lhotellerie'),
  regle(['Chianti Classico'], { rouge: [4, 15] }, 'fredswan'),
  regle(['Rioja'], { rouge: [2, 10], blanc: [2, 6] }, 'fredswan'),
  regle(['Rioja Crianza', 'Rioja Joven'], { rouge: [0, 2] }, 'fredswan'),
  regle(['Rioja Gran Reserva'], { rouge: [5, 25] }, 'fredswan'),
  regle(['Ribera del Duero'], { rouge: [10, 25] }, 'lhotellerie'),
  regle(['Priorat'], { rouge: [2, 10] }, 'fredswan'),
  regle(['Porto vintage', 'Port vintage', 'Vintage Port'], { fortifié: [10, 50] }, 'fredswan'),
];

// Repli quand l'appellation n'est pas connue : durée courante de la région.
export const REGIONS = [
  h(93, 'alsace-riesling', ['Alsace'], { blanc: [2, 10], moelleux: [5, 25], effervescent: [0, 3] }, ['lhotellerie']),
  h(100, 'beaujolais', ['Beaujolais'], { rouge: [1, 2], blanc: [1, 2], rosé: [1, 2] }),
  h(113, 'bordeaux', ['Bordeaux', 'Bordelais'], { rouge: [1, 3], blanc: [2, 5], moelleux: [5, 25] }, ['vinatis', 'lhotellerie']),
  h(22, 'bourgogne', ['Bourgogne'], { rouge: [2, 5], blanc: [2, 5], rosé: JEUNE, effervescent: [0, 3] }),
  h(253, 'champagne', ['Champagne'], { effervescent: [5, 10, 20] }, ['lhotellerie', 'vinatis']),
  h(258, 'cotes-du-jura', ['Jura'], { rouge: [3, 5], blanc: [1, 3], rosé: JEUNE, moelleux: [2, 10] }),
  h(261, 'savoie-vin-de', ['Savoie'], { rouge: [2, 6], blanc: [1, 2], rosé: JEUNE }),
  h(270, 'languedoc', ['Languedoc', 'Languedoc-Roussillon', 'Roussillon'], { rouge: [2, 4, 10], blanc: [1, 3], rosé: [1, 3] }),
  h(486, 'touraine', ['Loire', 'Vallée de la Loire', 'Val de Loire', 'Touraine'], { rouge: [2, 4], blanc: [1, 3], rosé: JEUNE, effervescent: JEUNE, moelleux: [5, 25] }, ['lhotellerie']),
  h(281, 'cotes-de-provence', ['Provence'], { rouge: [5, 8], blanc: JEUNE, rosé: JEUNE }),
  h(290, 'patrimonio', ['Corse'], { rouge: [2, 5], blanc: [2, 3], rosé: JEUNE }),
  h(323, 'cotes-du-rhone', ['Rhône', 'Vallée du Rhône', 'Côtes du Rhône'], { rouge: [2, 4], blanc: [1, 3], rosé: JEUNE }),
  h(311, 'bergerac', ['Sud-Ouest'], { rouge: [2, 5], blanc: [1, 3], rosé: [0, 2], moelleux: [3, 10] }),
];

// Dernier repli : la couleur seule. Les fortifiés varient trop (du porto ruby
// à boire vite au madère centenaire) pour qu'un chiffre commun ait un sens.
export const GENERIQUE = regle([], {
  rouge: [2, 5],
  blanc: [1, 3],
  rosé: [0, 1],
  effervescent: [0, 3],
  moelleux: [5, 15],
}, 'vinatis', 'lhotellerie');

// Champagnes et crémants sans millésime : années après l'achat.
export const EFFERVESCENT_SANS_ANNEE = regle([], { effervescent: [0, 3] }, 'lhotellerie');
