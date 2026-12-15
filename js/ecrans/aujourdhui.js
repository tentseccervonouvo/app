/*
 * Écran Aujourd'hui (L1-20 ; contrat §9.4).
 *
 * Ce qui attend dans Entrée et dans Sortie, la journée telle que le vault la porte, le brief
 * du jour ou son absence, et la dernière passe (contrat du lot 3, §6.3 ; L3-24, L3-25).
 * Le brief est rendu par markdown.rendre du noyau, jamais comme du HTML.
 */

import * as markdown from '../noyau/markdown.js';
import * as commun from './commun.js';

const { n } = commun;

/* ------------------------------ Fonctions pures ------------------------------ */

/*
 * Les lignes de « La journée » pour la date du téléphone : réunions notées dans le vault
 * et créneaux posés par le dispositif, triées par heure. La date se lit dans la chaîne
 * (`2026-08-04T09:00`), sans conversion de fuseau.
 */
export function journeeDuJour(etat, jour) {
  const j = (etat && etat.journee) || {};
  const lignes = [];
  for (const r of j.reunions || []) {
    if (String(r.debut || '').slice(0, 10) !== jour) continue;
    lignes.push({ debut: String(r.debut), heure: commun.heureDe(r.debut), titre: String(r.titre || ''), allure: 'notée', classe: 'notee' });
  }
  for (const c of j.creneaux || []) {
    if (String(c.debut || '').slice(0, 10) !== jour) continue;
    lignes.push({ debut: String(c.debut), heure: commun.heureDe(c.debut), titre: String(c.titre || ''), allure: 'posé', classe: 'pose' });
  }
  lignes.sort((a, b) => (a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : 0));
  return lignes;
}

/* Le brief de l'état s'il est celui du jour du téléphone ; null sinon. */
export function briefDuJour(etat, jour) {
  const b = etat && etat.brief;
  if (!b || String(b.period_key || '') !== jour) return null;
  return b;
}

/* Le nombre d'éléments à valider dans Entrée. */
export function attenteEntree(etat) {
  return etat && etat.attente ? Number(etat.attente.entree) || 0 : 0;
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;

function rendre() {
  if (!hote) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  // App verrouillée : « verrouillée » et l'heure de la dernière lecture, rien d'autre.
  if (contexte.verrouille()) {
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  const courant = contexte.etat.courant() || {};
  const etat = courant.etat;
  const jour = commun.jourLocal();

  if (!etat) {
    hote.appendChild(n('p', 'aide', 'Aucun état lu pour l\'instant.'));
    return;
  }

  // Ce qui attend
  const tuiles = n('div', 'tuiles');
  const nb = attenteEntree(etat);
  const tuile = commun.bouton('', 'tuile', () => contexte.naviguer('inbox', { onglet: 'entree' }));
  tuile.appendChild(n('b', '', String(nb)));
  tuile.appendChild(n('span', '', 'Entrée à valider'));
  tuiles.appendChild(tuile);
  if (commun.sortiePresente(etat)) {
    const t = commun.bouton('', 'tuile', () => contexte.naviguer('inbox', { onglet: 'sortie' }));
    t.appendChild(n('b', '', String(commun.attenteSortie(etat))));
    t.appendChild(n('span', '', 'Sortie à valider'));
    tuiles.appendChild(t);
  }
  // Les textes reçus par le partage, tant qu'il en reste à reprendre.
  const nbPartages = typeof contexte.nbPartages === 'function' ? Number(contexte.nbPartages()) || 0 : 0;
  if (nbPartages) {
    const t = commun.bouton('', 'tuile', () => contexte.naviguer('texte-recu'));
    t.appendChild(n('b', '', String(nbPartages)));
    t.appendChild(n('span', '', nbPartages > 1 ? 'Textes reçus à reprendre' : 'Texte reçu à reprendre'));
    tuiles.appendChild(t);
  }
  hote.appendChild(tuiles);

  // La journée, depuis le vault (L1-20)
  const sec = n('div', 'sec', 'La journée ');
  sec.appendChild(n('span', 'sous', 'depuis le vault'));
  hote.appendChild(sec);
  const carte = n('div', 'carte journee');
  const lignes = journeeDuJour(etat, jour);
  if (!lignes.length) carte.appendChild(n('div', 'petit muted', 'Le vault ne porte ni réunion ni créneau pour aujourd\'hui.'));
  for (const l of lignes) {
    const ligne = n('div', 'ligne');
    ligne.appendChild(n('span', 'h', l.heure));
    ligne.appendChild(n('span', '', l.titre));
    ligne.appendChild(n('span', 'allure ' + l.classe, l.allure));
    carte.appendChild(ligne);
  }
  carte.appendChild(n('div', 'petit muted', 'Depuis le vault : réunions notées et créneaux posés par le dispositif. L\'agenda complet est dans Google Agenda.'));
  hote.appendChild(carte);

  // Le brief du jour, s'il existe
  const brief = briefDuJour(etat, jour);
  if (brief) {
    const titre = n('div', 'sec', 'Brief du jour');
    if (brief.agent_generated) titre.appendChild(commun.etiquetteIA());
    hote.appendChild(titre);
    const corps = n('div', 'carte brief md');
    corps.appendChild(markdown.rendre(String(brief.corps || '')));
    hote.appendChild(corps);
  }

  // La dernière passe, si le Mac la dit, et le lien pour en lancer une.
  const passe = commun.blocPasse(etat, jour);
  if (passe) {
    hote.appendChild(n('div', 'sec', 'Passes'));
    hote.appendChild(passe);
  }

  const h = commun.heureLue(courant.lu_le);
  hote.appendChild(n('p', 'petit muted', h ? 'État lu à ' + h + '.' : 'Aucun état lu.'));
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

export function surPartages() {
  rendre();
}
