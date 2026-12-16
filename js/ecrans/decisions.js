/*
 * Écran Décisions (L4-16, partie 6 ; contrat du lot 4, §6), ouvert depuis Agir.
 *
 * Le journal des décisions tel que l'état le porte, la plus récente en tête. Lecture seule :
 * aucun geste. La note se lit à la demande, comme la source d'une proposition. Une revue
 * échue se calcule sur la date du téléphone ; ce qui manque dans une note est dit.
 */

import * as commun from './commun.js';

const { n } = commun;

let hote = null;
let contexte = null;

/* ------------------------------ Fonctions pures ------------------------------ */

/* Les décisions de l'état ; null si le Mac n'en dit rien (pas encore à jour). */
export function decisionsDe(etat) {
  return etat && Array.isArray(etat.decisions) ? etat.decisions.filter((d) => d && typeof d === 'object') : null;
}

/* « 02.10.2026 » ; '' si la valeur n'est pas une date. */
function jourLisible(valeur) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(valeur || ''));
  return m ? m[3] + '.' + m[2] + '.' + m[1] : '';
}

/* La même règle que `decisions.revue_echue` sur le Mac : date atteinte, revue pas faite. */
export function revueEchue(d, jour) {
  return d.reviewed !== true && !!jourLisible(d.review_on) && d.review_on <= jour;
}

export function texteDate(d) {
  const j = jourLisible(d.date);
  return j ? 'Décidé le ' + j : 'Date de décision absente ou illisible';
}

export function texteRevue(d, jour) {
  if (d.reviewed === true) return 'Revue faite';
  const j = jourLisible(d.review_on);
  if (!j) return 'Date de revue absente ou illisible';
  return (revueEchue(d, jour) ? 'Revue échue le ' : 'Revue le ') + j;
}

/* ---------------------------------- Écran ---------------------------------- */

function carte(d, etat, jour) {
  const c = n('div', 'carte');
  c.appendChild(n('div', 'titre-carte', String(d.titre || 'Sans titre')));
  c.appendChild(n('div', 'petit muted', texteDate(d) + ' · '
    + (commun.libelleRattachement(etat.listes, d.rattachement) || 'sans rattachement')));
  c.appendChild(n('span', revueEchue(d, jour) ? 'tag alerte' : 'petit muted', texteRevue(d, jour)));
  if (d.chemin) {
    const note = n('div', '');
    const g = n('div', 'gestes');
    g.appendChild(commun.boutonLireNote(contexte, String(d.chemin), 'Lire la note', note));
    c.appendChild(g);
    c.appendChild(note);
  }
  return c;
}

function rendre() {
  if (!hote) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  if (contexte.verrouille()) {
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  hote.appendChild(commun.bouton('‹ Agir', '', () => contexte.naviguer('agir')));
  const etat = (contexte.etat.courant() || {}).etat || null;
  const liste = decisionsDe(etat);
  if (!liste) {
    hote.appendChild(n('p', 'aide', etat
      ? 'Le vault lu ne liste pas encore les décisions : mets d\'abord le Mac à jour.'
      : 'Aucun état lu pour l\'instant.'));
    return;
  }
  if (!liste.length) {
    hote.appendChild(n('p', 'vide', 'Aucune décision rangée dans le vault.'));
    return;
  }
  if (etat.decisions_coupees === true) {
    hote.appendChild(n('p', 'aide', 'Liste écourtée : les revues échues et les plus récentes. Le reste est sur le Mac.'));
  }
  const jour = commun.jourLocal();
  for (const d of liste) hote.appendChild(carte(d, etat, jour));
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
