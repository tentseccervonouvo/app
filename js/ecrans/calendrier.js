/*
 * Écran Calendrier (docs/app-v2/lot4-conception.md, §11), ouvert depuis le menu ⋮ et depuis
 * Aujourd'hui : les réunions notées dans le vault et les créneaux posés par le dispositif, un
 * seul jour à la fois. Il s'ouvre sur aujourd'hui ; l'icône en tête en choisit un autre, dans
 * les jours que l'état porte. Lecture seule, sauf « Prep ».
 *
 * Aujourd'hui reprend d'ici les lignes d'un jour et leur bouton « CR », « Brief » ou « Prep ».
 */

import { icone } from '../noyau/dom.js';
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
    rendus: (x.rendus || []).map(noteDe).filter(Boolean),
  });
  return (j.reunions || []).map((r) => ligne(r, r.chemin, 'notée', 'notee'))
    .concat((j.creneaux || []).map((c) => ligne(c, c.source, 'posé', 'pose')))
    .sort((a, b) => (a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : 0));
}

/* Les lignes d'un jour, avec ce qui a commencé avant et court encore ce jour-là. */
export function journeeDuJour(etat, jour) {
  return lignesDe(etat).filter((l) => l.debut.slice(0, 10) === jour
    || (l.debut.slice(0, 10) < jour && l.fin > jour + 'T00:00'));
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

/* « mer. 16 décembre ». */
function jourEnClair(jour) {
  const [a, m, j] = jour.split('-').map(Number);
  return new Date(a, m - 1, j).toLocaleDateString('fr-CH', { weekday: 'short', day: 'numeric', month: 'long' });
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
 * « CR » dès que le compte rendu existe, comme au board ; sinon « Brief » si le Mac en a écrit
 * un, « Prep » pour en demander un, null si rien n'est possible. `ouvrirBrief(ligne)` ouvre
 * la feuille de la réunion.
 */
export function boutonReunion(ctx, etat, ligne, ouvrirBrief) {
  const faire = (mot, quoi, action, classe = 'pilule') => {
    const b = commun.bouton('', classe, action);
    b.appendChild(n('span', '', mot));
    b.setAttribute('aria-label', quoi + ligne.titre);
    return b;
  };
  if (ligne.rendus.length) return faire('CR', 'Lire le compte rendu de ', () => ouvrirBrief(ligne));
  if (ligne.brief) return faire('Brief', 'Lire le brief de ', () => ouvrirBrief(ligne));
  if (!ligne.note || !commun.actionDemandable(etat, 'preparer')) return null;
  return faire('Prep', 'Préparer ', () => demander(ctx, demandePreparer(ligne), 'Préparation en file · écrite au prochain cycle du Mac'), 'pilule prep');
}

/* La feuille d'une réunion : son compte rendu s'il existe, sinon son brief, lus à la demande.
   Avec les deux, un choix en tête passe de l'un à l'autre. */
export function feuilleBrief(ctx, conteneur, ligne, surFermeture) {
  const f = commun.feuilleBas(conteneur, ligne.titre, surFermeture);
  const zone = n('div', '');
  const montrer = (chemins) => {
    while (zone.firstChild) zone.removeChild(zone.firstChild);
    for (const chemin of chemins) {
      const note = n('div', '');
      zone.appendChild(note);
      commun.chargerNote(ctx, chemin, note);
    }
  };
  if (ligne.rendus.length && ligne.brief) {
    const seg = n('div', 'seg onglets');
    const choix = [['Compte rendu', ligne.rendus], ['Brief', [ligne.brief]]].map(([nom, chemins]) => {
      const b = commun.bouton(nom, '', () => choisir(b, chemins));
      seg.appendChild(b);
      return b;
    });
    const choisir = (actif, chemins) => {
      for (const b of choix) {
        b.classList.toggle('on', b === actif);
        b.setAttribute('aria-pressed', String(b === actif));
      }
      montrer(chemins);
    };
    f.corps.appendChild(seg);
    choisir(choix[0], ligne.rendus);
  } else {
    montrer(ligne.rendus.length ? ligne.rendus : [ligne.brief]);
  }
  f.corps.appendChild(zone);
  return f;
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let choisi = ''; // le jour choisi ; vide, c'est aujourd'hui
let feuille = null; // la réunion ouverte : un nouvel état s'affiche à sa fermeture

function ouvrirBrief(ligne) {
  feuille = feuilleBrief(contexte, hote, ligne, () => {
    feuille = null;
    rendre();
  });
}

/* En tête : le jour affiché, et l'icône qui ouvre le calendrier du téléphone. */
function tete(etat, jour) {
  const t = n('div', 'tete-jour');
  t.appendChild(n('span', 'jour', jourEnClair(jour)));
  const boite = n('label', 'choix-jour');
  boite.appendChild(icone('icone-calendrier'));
  const champ = n('input', '');
  champ.type = 'date';
  champ.value = jour;
  champ.setAttribute('aria-label', 'Choisir un autre jour');
  const j = etat.journee || {};
  if (j.du) champ.min = j.du;
  if (j.au) champ.max = j.au;
  champ.addEventListener('change', () => {
    choisi = champ.value === commun.jourLocal() ? '' : champ.value;
    rendre();
  });
  boite.appendChild(champ);
  t.appendChild(boite);
  return t;
}

function rendre() {
  if (!hote || feuille) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  if (contexte.verrouille()) {
    contexte.entete(null);
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  const etat = (contexte.etat.courant() || {}).etat;
  if (!etat) {
    contexte.entete(null);
    hote.appendChild(n('p', 'aide', 'Aucun état lu pour l\'instant.'));
    return;
  }
  const jour = choisi || commun.jourLocal();
  contexte.entete(tete(etat, jour));
  const lignes = journeeDuJour(etat, jour);
  if (!lignes.length) {
    hote.appendChild(n('p', 'vide', 'Le vault ne porte ni réunion ni créneau ce jour-là.'));
  } else {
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
  hote.appendChild(n('p', 'aide', 'L\'agenda complet est dans Google Agenda.'));
}

export function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  choisi = '';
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
