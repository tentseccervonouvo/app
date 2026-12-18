/*
 * Écran Aujourd'hui (L1-20 ; contrat §9.4 ; docs/app-v2/lot4-conception.md, §11, d'après le
 * croquis du 2026-12-16). En tête, ce qui attend dans Entrée et Sortie ; puis les trois actions
 * les plus importantes, les réunions du jour, les points clés du brief.
 * Le brief est rendu par markdown.rendre du noyau, jamais comme du HTML.
 */

import * as markdown from '../noyau/markdown.js';
import * as calendrier from './calendrier.js';
import * as commun from './commun.js';
import { principales } from './taches.js';

const { n } = commun;
const POINTS = 3; // les points du brief montrés ici ; « See all » donne le reste

/* ------------------------------ Fonctions pures ------------------------------ */

/* Le brief de l'état s'il est celui du jour du téléphone ; null sinon. */
export function briefDuJour(etat, jour) {
  const b = etat && etat.brief;
  if (!b || String(b.period_key || '') !== jour) return null;
  return b;
}

/* Le nombre d'éléments à valider dans Entrée. */
export function attenteEntree(etat) {
  return commun.attenteEntree(etat);
}

/*
 * Les premiers points du brief, en markdown : les puces de sa première partie, sans leurs
 * appels de source. Sans puce, son premier paragraphe ; '' pour un brief vide.
 */
export function pointsCles(brief) {
  const a = brief.affichage;
  const corps = String((a && a.corps) || brief.corps || '').replace(/\[\^\d+\]/g, '');
  const partie = corps.split(/^#{1,6} .*$/m).find((x) => x.trim()) || '';
  const puces = partie.split(/^(?=[-*] )/m).filter((x) => /^[-*] /.test(x));
  return puces.length ? puces.slice(0, POINTS).join('') : partie.trim().split(/\n\s*\n/)[0];
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let feuille = null; // un brief ouvert : un nouvel état s'affiche à sa fermeture

function surFermeture() {
  feuille = null;
  rendre();
}

function tuile(nb, mot, aide, classe, action) {
  const t = commun.bouton('', 'tuile ' + classe, action);
  t.appendChild(n('b', '', String(nb)));
  t.appendChild(n('span', '', mot));
  if (aide) t.setAttribute('aria-label', nb + ' ' + mot + aide);
  return t;
}

/* Le titre d'une partie, et le bouton qui ouvre l'écran entier. */
function titrePartie(nom, libelle, ecran) {
  const t = n('div', 'titre-partie');
  t.appendChild(n('h2', 'sec', nom));
  if (ecran) {
    const b = commun.bouton('', 'pilule', () => contexte.naviguer(ecran));
    b.appendChild(n('span', '', '▸ ' + libelle));
    t.appendChild(b);
  }
  return t;
}

function demanderBrief(nom) {
  return commun.bouton(nom, '', () => calendrier.demander(contexte, { action: 'brief' }, 'Brief en file · écrit au prochain cycle du Mac'));
}

function ouvrirBriefDuJour(brief, etat) {
  feuille = commun.feuilleBas(hote, 'AI Brief', surFermeture);
  const corps = n('div', 'brief md');
  corps.appendChild(markdown.rendreBrief(brief.affichage, String(brief.corps || ''), commun.ouvrirSource(contexte)));
  feuille.corps.appendChild(corps);
  if (commun.actionsDe(etat)) {
    const g = n('div', 'gestes');
    g.appendChild(demanderBrief('Régénérer le brief'));
    feuille.corps.appendChild(g);
  }
}

function ouvrirBriefReunion(ligne) {
  feuille = calendrier.feuilleBrief(contexte, hote, ligne, surFermeture);
}

function partieActions(etat, jour) {
  hote.appendChild(titrePartie('Top 3', 'Actions', 'taches'));
  const cartes = principales(etat, jour);
  if (!cartes.length) {
    hote.appendChild(n('p', 'vide', 'Aucune action ouverte à ton nom.'));
    return;
  }
  const zone = n('div', 'top3');
  for (const k of cartes) {
    const b = commun.bouton('', 'mini', () => contexte.naviguer('taches', { carte: k.id }));
    b.appendChild(n('span', 'coupe', k.titre || k.id));
    zone.appendChild(b);
  }
  hote.appendChild(zone);
}

function partieCalendrier(etat, jour) {
  hote.appendChild(titrePartie('Calendrier', 'Calendrier', 'calendrier'));
  const lignes = calendrier.journeeDuJour(etat, jour);
  if (!lignes.length) {
    hote.appendChild(n('p', 'vide', 'Le vault ne porte ni réunion ni créneau pour aujourd\'hui.'));
    return;
  }
  const zone = n('div', 'reunions');
  for (const l of lignes) {
    const c = n('div', 'reunion');
    const h = n('div', 'heures');
    const [debut, fin] = calendrier.heuresDe(l);
    h.appendChild(n('span', '', debut));
    const b = calendrier.boutonReunion(contexte, etat, l, ouvrirBriefReunion);
    if (b) h.appendChild(b);
    h.appendChild(n('span', 'fin', fin));
    c.appendChild(h);
    const boite = n('div', 'mini');
    boite.appendChild(n('span', 'coupe', l.titre));
    c.appendChild(boite);
    zone.appendChild(c);
  }
  hote.appendChild(zone);
}

function partieBrief(etat, jour) {
  const brief = briefDuJour(etat, jour);
  if (brief) {
    hote.appendChild(titrePartie('AI Brief'));
    const carte = n('div', 'carte');
    carte.appendChild(n('div', 'titre-carte', 'Key points'));
    const points = n('div', 'md');
    points.appendChild(markdown.rendre(pointsCles(brief)));
    carte.appendChild(points);
    const pied = n('div', 'pied');
    pied.appendChild(commun.bouton('See all', '', () => ouvrirBriefDuJour(brief, etat)));
    carte.appendChild(pied);
    hote.appendChild(carte);
    return;
  }
  // Sans brief : le demander au Mac, ou lancer une passe. Un Mac d'avant le lot 3 n'offre ni l'un ni l'autre.
  const passe = commun.briefAbsent(etat, jour) ? commun.blocPasse(etat, jour) : null;
  if (!passe && !commun.actionsDe(etat)) return;
  hote.appendChild(titrePartie('AI Brief'));
  if (passe) hote.appendChild(passe);
  if (commun.actionsDe(etat)) {
    const g = n('div', 'gestes');
    g.appendChild(demanderBrief('Demander le brief du jour'));
    hote.appendChild(g);
  }
}

function rendre() {
  if (!hote || feuille) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  // App verrouillée : « verrouillée » et l'heure de la dernière lecture, rien d'autre.
  if (contexte.verrouille()) {
    contexte.entete(null);
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  const etat = (contexte.etat.courant() || {}).etat;
  const jour = commun.jourLocal();
  if (!etat) {
    contexte.entete(null);
    hote.appendChild(n('p', 'aide', 'Aucun état lu pour l\'instant.'));
    return;
  }

  const tuiles = n('div', 'tuiles');
  const nb = attenteEntree(etat);
  tuiles.appendChild(tuile(nb, nb > 1 ? 'Entrées' : 'Entrée', ' à valider', 'entree', () => contexte.naviguer('inbox', { onglet: 'entree' })));
  if (commun.sortiePresente(etat)) {
    const nbSortie = commun.attenteSortie(etat);
    tuiles.appendChild(tuile(nbSortie, nbSortie > 1 ? 'Sorties' : 'Sortie', ' à valider', 'sortie', () => contexte.naviguer('inbox', { onglet: 'sortie' })));
    const nbPoerava = commun.attentePoerava(etat);
    if (nbPoerava) tuiles.appendChild(tuile(nbPoerava, nbPoerava > 1 ? 'Mails Poerava' : 'Mail Poerava', ' à trancher', 'sortie', () => contexte.naviguer('inbox', { onglet: 'poerava' })));
  }
  contexte.entete(tuiles);
  // Les textes reçus par le partage, tant qu'il en reste à reprendre.
  const nbPartages = typeof contexte.nbPartages === 'function' ? Number(contexte.nbPartages()) || 0 : 0;
  if (nbPartages) {
    hote.appendChild(tuile(nbPartages, nbPartages > 1 ? 'Textes reçus à reprendre' : 'Texte reçu à reprendre', '', '', () => contexte.naviguer('texte-recu')));
  }

  partieActions(etat, jour);
  partieCalendrier(etat, jour);
  partieBrief(etat, jour);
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

export function surEtat() {
  rendre();
}

export function surCoffre() {
  rendre();
}

export function surPartages() {
  rendre();
}
