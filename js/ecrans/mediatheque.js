/*
 * Écran Médiathèque (2026-12-18), ouvert depuis le menu ⋮ : ce qu'il y a à lire, à
 * regarder ou à écouter, comme la page Médiathèque du board.
 *
 * Bâti comme Actions : en tête, le choix du genre ; dessous, une
 * section repliable par statut (En cours et À découvrir ouvertes, Terminés et Abandonnés
 * repliés) ; une carte par œuvre, et sa fiche dans une feuille du bas quand on la touche.
 * Le meuble du board ne vient pas ici : un téléphone n'y tiendrait que trois livres par niveau.
 *
 * La liste vient de l'état (`mediatheque`, écrit par `app_state.py` depuis
 * `50-resources/books/lectures.md`), un rang par entrée avec sa section. Lecture seule :
 * aucun geste. Un genre que l'app ne connaît pas est montré tel quel. « À acheter » et
 * « En pause » sont lus dans la remarque, telle qu'elle est écrite.
 */

import * as commun from './commun.js';

const { n } = commun;

export const SECTIONS = Object.freeze([
  ['en-cours', 'En cours'], ['a-lire', 'À découvrir'], ['lu', 'Terminés'], ['abandonne', 'Abandonnés'],
]);
const OUVERTES = new Set(['en-cours', 'a-lire']); // les sections ouvertes par défaut
const DATES = { 'en-cours': 'Commencé', 'a-lire': 'Ajouté', lu: 'Lu', abandonne: 'Arrêté' };
export const GENRES = Object.freeze(['livre', 'video', 'podcast', 'article', 'film']);
const PLURIELS = { livre: 'Livres', video: 'Vidéos', podcast: 'Podcasts', article: 'Articles', film: 'Films' };
const LIBELLES = { livre: 'livre', video: 'vidéo', podcast: 'podcast', article: 'article', film: 'film' };

let hote = null;
let contexte = null;
let choisi = ''; // le genre filtré, vide pour tout
let feuille = null;
let enRetard = false;
const plis = new Map(); // ce qui a été ouvert ou replié, pour la durée de l'app

/* ------------------------------ Fonctions pures ------------------------------ */

/* Les rangs de l'état ; null si le Mac n'en dit rien (pas encore à jour, ou liste absente). */
export function rangsDe(etat) {
  return etat && Array.isArray(etat.mediatheque) ? etat.mediatheque.filter((r) => r && typeof r === 'object' && r.titre) : null;
}

/* Les genres à proposer : les connus dans leur ordre, puis ceux de la liste, avec leur compte. */
export function genres(rangs) {
  const comptes = {};
  for (const r of rangs) comptes[r.genre || 'livre'] = (comptes[r.genre || 'livre'] || 0) + 1;
  const autres = Object.keys(comptes).filter((g) => !GENRES.includes(g)).sort();
  return GENRES.concat(autres).map((g) => [g, PLURIELS[g] || g, comptes[g] || 0]);
}

/* « ★★★★☆ » pour un score de 0 à 5 ; '' sinon. */
export function etoiles(score) {
  const s = Number(score);
  if (score === null || score === undefined || !Number.isInteger(s) || s < 0 || s > 5) return '';
  return '★'.repeat(s) + '☆'.repeat(5 - s);
}

/* Ce que la remarque dit de l'état de l'œuvre : « À acheter », « En pause », ou ''. */
export function etatDe(remarque) {
  const r = String(remarque || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (r.includes('a acheter')) return 'À acheter';
  if (r.startsWith('en pause')) return 'En pause';
  return '';
}

/* Les sections dans leur ordre, chacune avec ses rangs du genre choisi. */
export function classer(rangs, genre) {
  return SECTIONS.map(([cle, nom]) => ({
    cle, nom, rangs: rangs.filter((r) => r.statut === cle && (!genre || (r.genre || 'livre') === genre)),
  }));
}

/* ---------------------------------- Écran ---------------------------------- */

function fermerFeuille() {
  if (feuille) feuille.fermer();
}

function surFermeture() {
  feuille = null;
  if (enRetard) {
    enRetard = false;
    rendre();
  }
}

function ligneInfo(corps, libelle, valeur) {
  if (!valeur) return;
  const p = n('div', 'petit');
  p.appendChild(n('span', 'muted', libelle + ' : '));
  p.appendChild(n('span', '', valeur));
  corps.appendChild(p);
}

function ouvrirFiche(r) {
  fermerFeuille();
  feuille = commun.feuilleBas(hote, String(r.titre), surFermeture);
  const corps = feuille.corps;
  const genre = String(r.genre || 'livre');
  const statut = SECTIONS.find(([cle]) => cle === r.statut);
  ligneInfo(corps, 'Genre', LIBELLES[genre] || genre);
  ligneInfo(corps, 'Statut', statut ? statut[1] : '');
  ligneInfo(corps, 'Auteur', r.auteur ? String(r.auteur) : '');
  ligneInfo(corps, 'Conseillé par', r.conseille_par ? String(r.conseille_par) : '');
  ligneInfo(corps, DATES[r.statut] || 'Date', r.mois ? String(r.mois) : '');
  ligneInfo(corps, 'Note', etoiles(r.score));
  ligneInfo(corps, 'Remarque', r.remarque ? String(r.remarque) : '');
  corps.appendChild(n('p', 'aide', 'La liste se tient sur le Mac.'));
}

function carte(r) {
  const genre = String(r.genre || 'livre');
  const k = commun.bouton('', 'k media-' + (GENRES.includes(genre) ? genre : 'autre'), () => ouvrirFiche(r));
  k.appendChild(n('span', '', String(r.titre)));
  const m = n('span', 'm');
  m.appendChild(n('span', 't', LIBELLES[genre] || genre));
  if (r.auteur) m.appendChild(n('span', '', String(r.auteur)));
  const e = etoiles(r.score);
  if (e) m.appendChild(n('span', 'etoiles', e));
  else if (etatDe(r.remarque)) m.appendChild(n('span', '', etatDe(r.remarque)));
  k.appendChild(m);
  return k;
}

function section(s) {
  const d = n('details', 'col');
  const parDefaut = OUVERTES.has(s.cle);
  d.open = plis.has(s.cle) ? plis.get(s.cle) : parDefaut;
  // Seul un toucher se retient : poser `open` ici déclenche aussi `toggle`.
  d.addEventListener('toggle', () => { if (d.open !== (plis.has(s.cle) ? plis.get(s.cle) : parDefaut)) plis.set(s.cle, d.open); });
  d.appendChild(n('summary', '', s.nom + ' · ' + s.rangs.length));
  if (!s.rangs.length) d.appendChild(n('p', 'vide', 'Rien ici.'));
  for (const r of s.rangs) d.appendChild(carte(r));
  return d;
}

/* L'en-tête, à la place du titre : le choix du genre, parmi ceux que la liste porte. */
function tete(rangs) {
  const barre = n('div', 'tete-actions');
  const seg = n('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Genre');
  const choix = [['', 'Tout', rangs.length]].concat(genres(rangs).filter((g) => g[2] > 0 || g[0] === choisi));
  for (const [g, libelle] of choix) {
    const b = commun.bouton(libelle, g === choisi ? 'on' : '', () => {
      if (g === choisi) return;
      choisi = g;
      rendre();
    });
    b.setAttribute('aria-pressed', String(g === choisi));
    seg.appendChild(b);
  }
  barre.appendChild(seg);
  return barre;
}

function rendre() {
  if (!hote || feuille) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  if (contexte.verrouille()) {
    contexte.entete(null);
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  const etat = (contexte.etat.courant() || {}).etat || null;
  const rangs = rangsDe(etat);
  if (!rangs) {
    contexte.entete(null);
    hote.appendChild(n('p', 'aide', etat
      ? 'Le vault lu ne porte pas encore la liste : mets d\'abord le Mac à jour.'
      : 'Aucun état lu pour l\'instant.'));
    return;
  }
  contexte.entete(tete(rangs));
  for (const s of classer(rangs, choisi)) {
    // Les abandonnés ne se montrent que s'il y en a.
    if (s.cle === 'abandonne' && !s.rangs.length) continue;
    hote.appendChild(section(s));
  }
}

export function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  feuille = null;
  rendre();
}

export function demonter() {
  hote = null;
  contexte = null;
  feuille = null;
}

// Un nouvel état ne ferme pas une fiche ouverte : il s'affiche à sa fermeture.
export function surEtat() {
  if (feuille) {
    enRetard = true;
    return;
  }
  rendre();
}

export function surCoffre() {
  if (!feuille) rendre();
}
