import { h } from './dom.js';
import { lireCle } from './plan-zone.js';

const SEUIL_SOURIS = 6;
const SEUIL_DOIGT = 10;
const APPUI_LONG = 350;
const BORD = 32;

/**
 * Glisser-déposer des bouteilles d'un plan. Au doigt, il faut un appui long : un geste direct
 * continue de faire défiler le plan. `lacher(place, case)` reçoit la bouteille prise et la case visée.
 */
export function glisser(conteneur, { nombre, lacher }) {
  let geste = null;
  let ignorerClic = false;

  function finir() {
    clearTimeout(geste?.minuterie);
    geste?.ecoute.abort();
    geste?.fantome?.remove();
    geste?.arrivee?.classList.remove('arrivee');
    geste = null;
  }

  function prendre() {
    const id = Number(geste.origine.dataset.place);
    geste.fantome = h('div', { className: 'fantome' }, geste.origine.firstChild.cloneNode(true), nombre(id) > 1 && h('b', {}, String(nombre(id))));
    document.body.append(geste.fantome);
    suivre();
  }

  function suivre() {
    const { x, y, fantome } = geste;
    fantome.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    const survolee = document.elementFromPoint(x, y)?.closest('.case');
    const arrivee = survolee && conteneur.contains(survolee) ? survolee : null;
    if (arrivee !== geste.arrivee) {
      geste.arrivee?.classList.remove('arrivee');
      arrivee?.classList.add('arrivee');
      geste.arrivee = arrivee;
    }
    // Près d'un bord, le plan défile pour atteindre les cases cachées.
    const plan = conteneur.querySelector('.plan');
    const cadre = plan.getBoundingClientRect();
    const pas = (position, debut, fin) => (position < debut + BORD ? -12 : position > fin - BORD ? 12 : 0);
    plan.scrollBy(pas(x, cadre.left, cadre.right), pas(y, cadre.top, cadre.bottom));
  }

  conteneur.addEventListener('pointerdown', (e) => {
    ignorerClic = false;
    const origine = e.target.closest('[data-place]');
    if (geste) return finir();
    if (!origine || e.button !== 0) return;
    const ecoute = new AbortController();
    const doigt = e.pointerType !== 'mouse';
    geste = { origine, ecoute, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
    if (doigt) geste.minuterie = setTimeout(prendre, APPUI_LONG);
    const options = { signal: ecoute.signal };
    addEventListener('pointermove', (m) => {
      if (m.pointerId !== e.pointerId) return;
      Object.assign(geste, { x: m.clientX, y: m.clientY });
      if (geste.fantome) return suivre();
      const distance = Math.hypot(geste.x - geste.x0, geste.y - geste.y0);
      if (doigt && distance > SEUIL_DOIGT) finir();
      else if (!doigt && distance > SEUIL_SOURIS) prendre();
    }, options);
    addEventListener('pointerup', (m) => {
      if (m.pointerId !== e.pointerId) return;
      const { fantome, arrivee } = geste;
      finir();
      if (!fantome) return;
      ignorerClic = true;
      if (arrivee) lacher(Number(origine.dataset.place), lireCle(arrivee.dataset.case));
    }, options);
    addEventListener('pointercancel', finir, options);
    addEventListener('hashchange', finir, options);
  });
  // Une fois la bouteille prise au doigt, la page ne doit plus défiler.
  conteneur.addEventListener('touchmove', (e) => { if (geste?.fantome) e.preventDefault(); }, { passive: false });
  // L'appui long ouvrirait sinon le menu du téléphone.
  conteneur.addEventListener('contextmenu', (e) => { if (geste) e.preventDefault(); });
  // Le clic qui suit un dépôt ne doit pas aussi choisir la bouteille.
  conteneur.addEventListener('click', (e) => {
    if (!ignorerClic) return;
    ignorerClic = false;
    e.stopPropagation();
  }, { capture: true });
}
