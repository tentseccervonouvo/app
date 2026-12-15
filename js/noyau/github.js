/*
 * Le client GitHub du noyau (contrat du lot 1, §9.3 et §9.7).
 *
 * Seul module de la coquille qui appelle le réseau, et seulement vers
 * l'adresse API de config.js (la CSP de index.html le borne aussi).
 * - Jeton A : un PUT par geste dans le dépôt des gestes, jamais deux à la fois
 *   (c'est file.js qui ordonne et qui attend).
 * - Jeton B : lecture brute de l'état et des notes du vault, sans cache.
 * Aucun message rendu ne recopie un jeton, un nom de dépôt ou le corps d'une
 * réponse : seul le code HTTP est dit.
 */

import { API, VERSION_API_GITHUB, CHEMIN_ETAT } from './config.js';
import * as coffre from './coffre.js';
import { cheminDuGeste } from './geste.js';

const OPTIONS = { mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' };

function utf8VersBase64(texte) {
  const o = new TextEncoder().encode(texte);
  let s = '';
  for (let i = 0; i < o.length; i++) s += String.fromCharCode(o[i]);
  return btoa(s);
}

function segment(x) { return encodeURIComponent(x); }

/* Chemin relatif du vault, segment par segment ; refuse ce qui sortirait du dépôt. */
function cheminSur(chemin) {
  if (typeof chemin !== 'string' || !chemin || chemin.length > 1000) return null;
  if (chemin.startsWith('/') || chemin.includes('\\') || /[\u0000-\u001F\u007F]/.test(chemin)) return null;
  const parties = chemin.split('/');
  if (parties.some((p) => !p || p === '.' || p === '..')) return null;
  return parties.map(segment).join('/');
}

function urlContenu(depot, cheminEncode) {
  return API + '/repos/' + segment(depot.proprietaire) + '/' + segment(depot.depot) + '/contents/' + cheminEncode;
}

async function appel(url, options) {
  try {
    const r = await fetch(url, Object.assign({}, OPTIONS, options));
    const texte = await r.text();
    return { statut: r.status, texte: texte };
  } catch (_) {
    // Sans réponse lisible : réseau coupé, ou pré-requête refusée.
    return { statut: 0, texte: null };
  }
}

export function messagePourStatut(statut, jeton) {
  const J = jeton === 'b' ? 'B' : 'A';
  const verifier = jeton === 'b'
    ? 'vérifie le jeton B, le propriétaire et le nom du vault dans Réglages'
    : 'vérifie le jeton A, le propriétaire et le nom du dépôt des gestes dans Réglages';
  if (statut === 0) return 'hors ligne : rien n\'est parti, nouvel essai au retour du réseau';
  if (statut === 200 || statut === 201) return 'ok';
  if (statut === 400) return 'geste refusé par GitHub (400)';
  if (statut === 401) return 'jeton ' + J + ' expiré ou révoqué : crée un nouveau jeton et ressaisis-le dans Réglages';
  if (statut === 403) return 'jeton ou dépôt incorrect (403) : ' + verifier;
  if (statut === 404) return 'jeton ou dépôt incorrect (404) : ' + verifier;
  if (statut === 409) return 'écriture concurrente sur le dépôt (409) : nouvel essai après une attente';
  if (statut === 422) return jeton === 'b' ? 'lecture refusée par GitHub (422)' : 'geste refusé par GitHub (422)';
  if (statut === 429) return 'trop de requêtes (429) : nouvel essai après une attente';
  if (statut >= 500) return 'GitHub indisponible (' + statut + ') : nouvel essai après une attente';
  return 'réponse inattendue de GitHub (' + statut + ')';
}

/*
 * Un seul PUT, sans sha, sur gestes/AAAA-MM/<id>.json. Ne renvoie ni n'attend.
 * issue : envoye (201), deja_depose (422 dont le corps nomme `sha` : le
 * fichier existe déjà, un envoi précédent a abouti), reessayer (409, 429,
 * 5xx), arret (400, 401, 403, 404, un 422 d'une autre cause, tout autre code),
 * hors_ligne (pas de réponse, ou coffre fermé : rien ne part et le geste reste
 * en file). Le corps de la réponse n'est que lu, jamais recopié.
 */
export async function deposerGeste(geste) {
  const jetonA = coffre.jeton('a');
  const depots = coffre.depots();
  if (!jetonA || !depots) return { statut: 0, issue: 'hors_ligne', message: 'coffre verrouillé : rien n\'est parti' };
  const chemin = cheminDuGeste(geste && geste.id);
  const corps = JSON.stringify({ message: 'geste ' + geste.id, content: utf8VersBase64(JSON.stringify(geste, null, 2) + '\n') });
  const r = await appel(urlContenu(depots.gestes, cheminSur(chemin)), {
    method: 'PUT',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + jetonA,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': VERSION_API_GITHUB,
    },
    body: corps,
  });
  const s = r.statut;
  let issue;
  if (s === 0) issue = 'hors_ligne';
  else if (s === 201) issue = 'envoye';
  else if (s === 422 && /\bsha\b/.test(r.texte || '')) issue = 'deja_depose';
  else if (s === 409 || s === 429 || s >= 500) issue = 'reessayer';
  else issue = 'arret';
  return { statut: s, issue: issue, message: issue === 'deja_depose' ? 'déjà déposé (422)' : messagePourStatut(s, 'a') };
}

/*
 * GET brut d'un fichier du vault avec le jeton B, sans cache.
 * issue : lu (200), arret (401, 403 ; 404 sur l'état), hors_ligne (pas de
 * réponse), erreur (tout le reste, dont 404 sur une note).
 */
export async function lireFichier(chemin) {
  const jetonB = coffre.jeton('b');
  const depots = coffre.depots();
  if (!jetonB || !depots) return { statut: 0, texte: null, issue: 'erreur', message: 'coffre verrouillé' };
  const encode = cheminSur(chemin);
  if (!encode) return { statut: 0, texte: null, issue: 'erreur', message: 'chemin refusé' };
  const r = await appel(urlContenu(depots.vault, encode), {
    method: 'GET',
    headers: {
      'Accept': 'application/vnd.github.raw+json',
      'Authorization': 'Bearer ' + jetonB,
    },
  });
  const s = r.statut;
  if (s === 200) return { statut: s, texte: r.texte, issue: 'lu', message: 'ok' };
  if (s === 0) return { statut: s, texte: null, issue: 'hors_ligne', message: 'hors ligne' };
  if (s === 401 || s === 403) return { statut: s, texte: null, issue: 'arret', message: messagePourStatut(s, 'b') };
  if (s === 404) {
    if (chemin === CHEMIN_ETAT) return { statut: s, texte: null, issue: 'arret', message: messagePourStatut(s, 'b') };
    return { statut: s, texte: null, issue: 'erreur', message: 'note introuvable, l\'état a peut-être changé' };
  }
  return { statut: s, texte: null, issue: 'erreur', message: messagePourStatut(s, 'b') };
}
