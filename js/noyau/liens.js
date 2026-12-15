/*
 * Les liens vers Claude (contrat du lot 3, §6.3 ; L3-20, L3-23, L3-25).
 *
 * Un lien porte le dépôt du vault, lu dans le coffre, et au plus la commande nue d'une
 * action : jamais un titre, une note ni une saisie, parce que l'adresse reste dans
 * l'historique. Il s'ouvre dans le toucher même, par un élément `a` : aucun script ne
 * change de page. C'est le seul fichier qui fabrique un lien, et seulement vers les
 * adresses de config.js.
 */

import { CLAUDE_APP, CLAUDE_WEB, CLAUDE_ROUTINES } from './config.js';
import { el } from './dom.js';

// Une commande nue : une barre et un nom. Rien ne peut la suivre.
const COMMANDE = /^\/[a-z][a-z0-9-]{0,40}$/;

/* « ?repo=propriétaire/dépôt », puis la commande s'il y en a une ; null si l'un manque. */
function requete(depot, commande) {
  if (!depot || !depot.proprietaire || !depot.depot) return null;
  const q = '?repo=' + encodeURIComponent(depot.proprietaire) + '/' + encodeURIComponent(depot.depot);
  if (commande === undefined) return q;
  if (typeof commande !== 'string' || !COMMANDE.test(commande)) return null;
  return q + '&q=' + encodeURIComponent(commande);
}

/*
 * Les deux adresses d'une nouvelle session sur le vault : {app, web}. `commande` absente :
 * session vide. null sans dépôt, ou si la commande porte autre chose qu'un nom.
 */
export function adressesSession(depot, commande) {
  const q = requete(depot, commande);
  return q ? { app: CLAUDE_APP + q, web: CLAUDE_WEB + q } : null;
}

export function adresseRoutines() {
  return CLAUDE_ROUTINES;
}

function admise(adresse) {
  const a = String(adresse);
  return a === CLAUDE_ROUTINES || a.startsWith(CLAUDE_APP + '?repo=') || a.startsWith(CLAUDE_WEB + '?repo=');
}

/* Un lien en forme de bouton. Lève une erreur pour toute autre adresse. */
export function lien(adresse, texte, classe) {
  if (!admise(adresse)) throw new Error('adresse de lien non admise');
  const a = el('a', ('bouton ' + (classe || '')).trim(), texte);
  a.setAttribute('href', adresse);
  a.setAttribute('rel', 'noopener noreferrer');
  return a;
}
