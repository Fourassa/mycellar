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
