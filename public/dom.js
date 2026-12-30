/** Crée un élément. Les textes passent toujours par des nœuds texte, jamais par du HTML. */
export function h(balise, attributs = {}, ...enfants) {
  const element = document.createElement(balise);
  for (const [nom, valeur] of Object.entries(attributs)) {
    if (valeur === null || valeur === undefined || valeur === false) continue;
    if (nom.startsWith('on')) element.addEventListener(nom.slice(2), valeur);
    else if (nom in element && nom !== 'list') element[nom] = valeur;
    else element.setAttribute(nom, valeur);
  }
  element.append(...enfants.flat().filter((e) => e !== null && e !== undefined && e !== false));
  return element;
}

/** Un nouvel onglet : sur téléphone, un PDF ouvert à la place du site n'offre pas toujours de retour. */
export function lienPdf(adresse, texte) {
  // Une adresse nouvelle à chaque ouverture : un téléphone peut sinon rouvrir le PDF déjà téléchargé.
  const renouveler = ({ currentTarget }) => { currentTarget.href = `${adresse}?t=${Date.now()}`; };
  // `contextmenu` couvre l'appui long, qui ouvre le lien sans clic.
  return h('a', {
    className: 'bouton', href: adresse, target: '_blank', rel: 'noopener', onclick: renouveler, oncontextmenu: renouveler,
  }, texte);
}

let minuterie;
export function annoncer(texte) {
  const zone = document.getElementById('message');
  zone.textContent = texte;
  clearTimeout(minuterie);
  minuterie = setTimeout(() => { zone.textContent = ''; }, 5000);
}

/** Désactive le bouton pendant l'action, puis montre l'erreur éventuelle dans la zone donnée. */
export async function occuper(bouton, zoneErreur, action) {
  bouton.disabled = true;
  zoneErreur.textContent = '';
  try {
    await action();
  } catch (erreur) {
    zoneErreur.textContent = erreur.message;
  } finally {
    bouton.disabled = false;
  }
}
