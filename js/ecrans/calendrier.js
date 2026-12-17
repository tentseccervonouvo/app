/*
 * Écran Calendrier (docs/app-v2/lot4-conception.md, §11), ouvert depuis le menu ⋮ et depuis
 * Aujourd'hui : les réunions notées dans le vault et les créneaux posés par le dispositif, jour
 * par jour, d'aujourd'hui à la fin de ce que l'état porte. Lecture seule, sauf « Prep ».
 *
 * Aujourd'hui reprend d'ici les lignes d'un jour et leur bouton « Brief » ou « Prep ».
 */

import * as geste from '../noyau/geste.js';
import * as commun from './commun.js';

const { n } = commun;

/* ------------------------------ Fonctions pures ------------------------------ */

/* Le chemin de la note d'une réunion, ou '' : c'est d'elle que part une préparation. */
function noteDe(chemin) {
  const c = String(chemin || '');
  return c.endsWith('.md') ? c : '';
}

/* Ce que « Prep » demande au Mac : la note en source, et de quoi la reconnaître. */
export function demandePreparer(ligne) {
  const d = ligne.debut;
  return { action: 'preparer', source: ligne.note,
    texte: 'Prépare la réunion « ' + ligne.titre + ' » du ' + d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) + (ligne.heure ? ' à ' + ligne.heure : '') };
}

/* Réunions notées et créneaux posés, triés par heure. La date se lit dans la chaîne
   (`2026-08-04T09:00`), sans conversion de fuseau. */
function lignesDe(etat) {
  const j = (etat && etat.journee) || {};
  const ligne = (x, note, allure, classe) => ({
    debut: String(x.debut || ''), fin: String(x.fin || ''), heure: commun.heureDe(x.debut), titre: String(x.titre || ''),
    allure, classe, note: noteDe(note), brief: noteDe(x.brief),
  });
  return (j.reunions || []).map((r) => ligne(r, r.chemin, 'notée', 'notee'))
    .concat((j.creneaux || []).map((c) => ligne(c, c.source, 'posé', 'pose')))
    .sort((a, b) => (a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : 0));
}

/* Les lignes d'un jour. */
export function journeeDuJour(etat, jour) {
  return lignesDe(etat).filter((l) => l.debut.slice(0, 10) === jour);
}

/* Les jours qui portent quelque chose, à partir de `jour` : [[jour, lignes]]. */
export function joursDe(etat, jour) {
  const jours = new Map();
  for (const l of lignesDe(etat)) {
    const j = l.debut.slice(0, 10);
    if (j < jour) continue;
    if (!jours.has(j)) jours.set(j, []);
    jours.get(j).push(l);
  }
  return [...jours];
}

/* [début, fin] à afficher : des heures, « journée », ou la date d'une fin un autre jour. */
export function heuresDe(ligne) {
  const fin = commun.heureDe(ligne.fin);
  const autreJour = !!fin && ligne.fin.slice(0, 10) !== ligne.debut.slice(0, 10);
  const journee = ligne.heure === '00:00' && fin === '23:59';
  const dateFin = '→ ' + ligne.fin.slice(8, 10) + '.' + ligne.fin.slice(5, 7);
  if (journee) return ['journée', autreJour ? dateFin : ''];
  return [ligne.heure, autreJour ? dateFin : fin];
}

/* « mercredi 16 décembre ». */
function jourEnClair(jour) {
  const [a, m, j] = jour.split('-').map(Number);
  return new Date(a, m - 1, j).toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
}

/* ------------------------------ Partagé avec Aujourd'hui ------------------------------ */

/* Une demande que le Mac sert à son prochain cycle. */
export async function demander(ctx, parametres, annonce) {
  try {
    await commun.envoyerGeste(ctx, geste.construire('demander_action', parametres, null), annonce);
  } catch (err) {
    ctx.annoncer('Demande non écrite : ' + commun.messageErreur(err));
  }
}

/*
 * « Brief » si le Mac en a écrit un pour cette réunion, « Prep » pour en demander un, null si
 * ni l'un ni l'autre n'est possible. `ouvrirBrief(ligne)` montre le brief.
 */
export function boutonReunion(ctx, etat, ligne, ouvrirBrief) {
  const faire = (mot, quoi, action, classe = 'pilule') => {
    const b = commun.bouton('', classe, action);
    b.appendChild(n('span', '', mot));
    b.setAttribute('aria-label', quoi + ligne.titre);
    return b;
  };
  if (ligne.brief) return faire('Brief', 'Lire le brief de ', () => ouvrirBrief(ligne));
  if (!ligne.note || !commun.actionDemandable(etat, 'preparer')) return null;
  return faire('Prep', 'Préparer ', () => demander(ctx, demandePreparer(ligne), 'Préparation en file · écrite au prochain cycle du Mac'), 'pilule prep');
}

/* La feuille du brief d'une réunion, lu à la demande. */
export function feuilleBrief(ctx, conteneur, ligne, surFermeture) {
  const f = commun.feuilleBas(conteneur, ligne.titre, surFermeture);
  const zone = n('div', '');
  f.corps.appendChild(zone);
  commun.chargerNote(ctx, ligne.brief, zone);
  return f;
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let feuille = null; // le brief ouvert : un nouvel état s'affiche à sa fermeture

function ouvrirBrief(ligne) {
  feuille = feuilleBrief(contexte, hote, ligne, () => {
    feuille = null;
    rendre();
  });
}

function rendre() {
  if (!hote || feuille) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  if (contexte.verrouille()) {
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  const etat = (contexte.etat.courant() || {}).etat;
  if (!etat) {
    hote.appendChild(n('p', 'aide', 'Aucun état lu pour l\'instant.'));
    return;
  }
  const jours = joursDe(etat, commun.jourLocal());
  if (!jours.length) hote.appendChild(n('p', 'vide', 'Le vault ne porte ni réunion ni créneau à venir.'));
  for (const [jour, lignes] of jours) {
    hote.appendChild(n('h2', 'sec', jourEnClair(jour)));
    const carte = n('div', 'carte journee');
    for (const l of lignes) {
      const ligne = n('div', 'ligne');
      const [debut, fin] = heuresDe(l);
      const h = n('span', 'h', debut);
      if (fin) h.appendChild(n('span', 'fin', fin));
      ligne.appendChild(h);
      ligne.appendChild(n('span', 'quoi', l.titre));
      ligne.appendChild(n('span', 'allure ' + l.classe, l.allure));
      const b = boutonReunion(contexte, etat, l, ouvrirBrief);
      if (b) ligne.appendChild(b);
      carte.appendChild(ligne);
    }
    hote.appendChild(carte);
  }
  hote.appendChild(n('p', 'aide', 'Depuis le vault, sept jours au plus. L\'agenda complet est dans Google Agenda.'));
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
