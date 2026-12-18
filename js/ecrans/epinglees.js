/*
 * Écran Épinglées (2026-12-18), ouvert depuis le menu ⋮ : les notes épinglées au board du
 * Mac.
 *
 * La liste vient de l'état (`epinglees`, écrit par `app_state.py` depuis
 * `scripts/board_app/views/epinglees.py`) : un identifiant, un libellé et le chemin d'une
 * note du vault. Une pastille par note ; la note choisie est lue par `chargerNote`, comme
 * une source, et rendue par le markdown du noyau. Lecture seule : aucun geste. Les pages
 * HTML épinglées au Mac (Cadeaux) restent au Mac, hors de git.
 */

import * as commun from './commun.js';

const { n } = commun;

let hote = null;
let contexte = null;
let choisie = ''; // l'identifiant de la note montrée, vide pour la première

/* Les notes épinglées de l'état ; null si le Mac n'en dit rien (pas encore à jour). */
export function notesDe(etat) {
  return etat && Array.isArray(etat.epinglees)
    ? etat.epinglees.filter((x) => x && typeof x.id === 'string' && typeof x.chemin === 'string' && x.chemin)
    : null;
}

/*
 * Chaque partie titrée `##` (un h2 du rendu) devient un <details> ouvert, avec le titre en
 * résumé, jusqu'au titre suivant (2026-12-18). Rend le nombre de parties.
 */
export function replier(md) {
  if (!md) return 0;
  const titres = Array.from(md.children).filter((x) => x.tagName === 'H2');
  for (const t of titres) {
    const d = document.createElement('details');
    d.className = 'partie';
    d.open = true;
    const r = document.createElement('summary');
    md.insertBefore(d, t);
    r.appendChild(t);
    d.appendChild(r);
    while (d.nextSibling && d.nextSibling.tagName !== 'H2') d.appendChild(d.nextSibling);
  }
  return titres.length;
}

/* La note à montrer : celle choisie si elle est encore épinglée, sinon la première. */
export function noteChoisie(notes, id) {
  return notes.find((x) => x.id === id) || notes[0] || null;
}

function rendre() {
  if (!hote) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  if (contexte.verrouille()) {
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  const etat = (contexte.etat.courant() || {}).etat || null;
  const notes = notesDe(etat);
  if (!notes) {
    hote.appendChild(n('p', 'aide', etat
      ? 'Le vault lu ne porte pas encore les pages épinglées : mets d\'abord le Mac à jour.'
      : 'Aucun état lu pour l\'instant.'));
    return;
  }
  if (!notes.length) {
    hote.appendChild(n('p', 'vide', 'Aucune page épinglée.'));
    return;
  }
  const note = noteChoisie(notes, choisie);
  if (notes.length > 1) {
    const puces = n('div', 'chips');
    for (const x of notes) {
      const b = commun.bouton(String(x.titre || x.id), x.id === note.id ? 'chip on' : 'chip', () => {
        choisie = x.id;
        rendre();
      });
      b.setAttribute('aria-pressed', x.id === note.id ? 'true' : 'false');
      puces.appendChild(b);
    }
    hote.appendChild(puces);
  }
  hote.appendChild(n('h2', 'sec', String(note.titre || note.id)));
  const zone = n('div', '');
  hote.appendChild(zone);
  commun.chargerNote(contexte, note.chemin, zone).then((ok) => {
    if (ok) replier(zone.querySelector('.md'));
  });
}

export function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  rendre();
}

export function demonter() {
  hote = null;
  contexte = null;
}

export function surEtat() {
  rendre();
}

export function surCoffre() {
  rendre();
}
