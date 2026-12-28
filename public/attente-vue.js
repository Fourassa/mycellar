import { h } from './dom.js';
import { parZone } from './remplissage-file.js';
import { pluriel } from './shared/bouteille.js';

export const nombreBouteilles = (groupes) => groupes.reduce((somme, g) => somme + g.cases.length, 0);

/** Rappelle les bouteilles photographiées qui ne sont pas encore dans la cave, ou rend null. */
export function avisAttente(zoneId) {
  const zones = parZone().filter(([g]) => zoneId === undefined || g.zone_id === zoneId);
  if (!zones.length) return null;
  return h('div', { className: 'avis' }, zones.map((groupes) => h('div', { className: 'actions' },
    h('span', {}, `${groupes[0].zone} : ${pluriel(nombreBouteilles(groupes), 'bouteille')} en photo, à vérifier avant d'entrer en cave.`),
    h('a', { className: 'bouton', href: `#/zone/${groupes[0].zone_id}/verifier` }, 'Vérifier'))));
}
