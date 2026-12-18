/*
 * L'état lu par le téléphone (contrat du lot 1, §7.2, §9.3 ; L1-12, L1-17).
 *
 * - `_index/app-state.json` est lu par le jeton B, en brut et sans cache, puis
 *   gardé en IndexedDB avec l'heure de lecture : sans réseau ou coffre fermé,
 *   le dernier état gardé est rendu, avec cette heure.
 * - Une note se télécharge à la demande ; les NOTES_GARDEES dernières ouvertes
 *   sont gardées. Son chemin vient toujours de l'état : un chemin absent de
 *   l'état courant est refusé.
 * - L'état et les notes gardés sont chiffrés par la clé de données du coffre
 *   (§9.5). Coffre fermé, ils sont illisibles : charger() rend `etat: null`
 *   avec l'heure de la dernière lecture, et l'état en mémoire est oublié dès
 *   que le coffre se verrouille.
 */

import { CHEMIN_ETAT, NOTES_GARDEES } from './config.js';
import * as stockage from './stockage.js';
import * as github from './github.js';
import * as file from './file.js';
import * as frontmatter from './frontmatter.js';
import * as coffre from './coffre.js';

let actuel = { etat: null, lu_le: null, source: null };
const abonnes = new Set();

coffre.surChangement((info) => {
  if (info && (info.raison === 'verrouille' || info.raison === 'oublie') && actuel.etat) {
    actuel = { etat: null, lu_le: null, source: null };
    prevenir();
  }
});

function prevenir() {
  const copie = courant();
  for (const fn of abonnes) {
    try { fn(copie); } catch (_) { /* un abonné fautif n'arrête pas les autres */ }
  }
}

/* Rend l'objet d'état, ou un motif de refus. */
function analyser(texte) {
  let objet;
  try { objet = JSON.parse(texte); } catch (_) { return { erreur: 'état illisible (JSON invalide)' }; }
  if (!objet || typeof objet !== 'object' || Array.isArray(objet)) return { erreur: 'état illisible' };
  if (objet.v !== 1) return { erreur: 'version d\'état inconnue' };
  return { etat: objet };
}

/* L'enregistrement chiffré de l'état ; son heure de lecture est en clair. */
async function ficheEtat() {
  const toutes = await stockage.tout('etat');
  return toutes.length ? toutes[0] : null;
}

async function depuisCache(erreur) {
  if (!coffre.estOuvert()) {
    const f = await ficheEtat();
    return { etat: null, lu_le: f ? f.lu_le || null : null, source: 'cache', erreur: erreur || 'coffre verrouillé' };
  }
  const json = await coffre.lireProtege('etat', 'app-state');
  if (typeof json === 'string') {
    const a = analyser(json);
    if (a.etat) {
      const f = await ficheEtat();
      actuel = { etat: a.etat, lu_le: f ? f.lu_le || null : null, source: 'cache' };
      prevenir();
      return { etat: a.etat, lu_le: actuel.lu_le, source: 'cache', erreur: erreur || null };
    }
  }
  return { etat: null, lu_le: null, source: 'cache', erreur: erreur || null };
}

/*
 * reseau : false pour ne lire que l'état gardé (démarrage verrouillé).
 * Rend {etat, lu_le, source: 'reseau'|'cache', erreur}.
 */
export async function charger({ reseau = true } = {}) {
  if (!reseau) return depuisCache(null);
  const r = await github.lireFichier(CHEMIN_ETAT);
  if (r.issue !== 'lu') return depuisCache(r.message);
  const a = analyser(r.texte);
  if (!a.etat) return depuisCache(a.erreur);
  const lu_le = new Date().toISOString();
  if (!coffre.estOuvert()) return depuisCache(null); // verrouillé pendant la lecture : rien n'est gardé
  await coffre.ecrireProtege('etat', 'app-state', r.texte, { lu_le: lu_le });
  actuel = { etat: a.etat, lu_le: lu_le, source: 'reseau' };
  await file.rapprocher(Array.isArray(a.etat.registre) ? a.etat.registre : []);
  prevenir();
  return { etat: a.etat, lu_le: lu_le, source: 'reseau', erreur: null };
}

export function courant() {
  return { etat: actuel.etat, lu_le: actuel.lu_le, source: actuel.source };
}

/* Chemins de notes que l'état courant désigne (§7.2). */
function cheminsConnus() {
  const s = new Set();
  const e = actuel.etat;
  if (!e) return s;
  const ajouter = (x) => { if (x && typeof x.chemin === 'string' && x.chemin) s.add(x.chemin); };
  if (Array.isArray(e.entree)) e.entree.forEach(ajouter);
  if (e.taches && Array.isArray(e.taches.colonnes)) {
    for (const col of e.taches.colonnes) if (col && Array.isArray(col.cartes)) col.cartes.forEach(ajouter);
  }
  if (Array.isArray(e.sortie)) {
    for (const x of e.sortie) {
      if (!x) continue;
      // La clé d'une proposition ou d'un résultat est le chemin de son fichier ; celle
      // d'une approbation est un identifiant (contrat du lot 3, §5).
      if (typeof x.cle === 'string' && /^(_outbox|_briefs)\//.test(x.cle)) s.add(x.cle);
      ajouter(x.source);
    }
  }
  if (Array.isArray(e.decisions)) e.decisions.forEach(ajouter);
  // Les notes épinglées au board (2026-12-18).
  if (Array.isArray(e.epinglees)) e.epinglees.forEach(ajouter);
  // Les sources qu'un brief cite s'ouvrent depuis sa liste (scripts/references.py).
  const citees = (x) => {
    const c = x && x.affichage && x.affichage.chemins;
    if (Array.isArray(c)) c.forEach((chemin) => ajouter({ chemin }));
  };
  if (Array.isArray(e.sortie)) e.sortie.forEach(citees);
  if (e.brief) { ajouter(e.brief); citees(e.brief); }
  if (e.journee) {
    if (Array.isArray(e.journee.reunions)) e.journee.reunions.forEach(ajouter);
    // Le brief et les comptes rendus d'une réunion ou d'un créneau, quand ils existent.
    for (const l of [e.journee.reunions, e.journee.creneaux]) {
      if (Array.isArray(l)) l.forEach((x) => [x && x.brief].concat((x && x.rendus) || []).forEach((chemin) => ajouter({ chemin })));
    }
  }
  return s;
}

async function garderNote(chemin, texte) {
  await coffre.ecrireProtege('notes', chemin, texte, { lu_le: new Date().toISOString() });
  // La clé de chaque enregistrement est opaque ; l'heure de lecture, en clair, suffit à trier.
  const toutes = (await stockage.tout('notes')).sort((a, b) => (a.lu_le < b.lu_le ? 1 : a.lu_le > b.lu_le ? -1 : 0));
  for (const n of toutes.slice(NOTES_GARDEES)) await stockage.retirer('notes', n.chemin);
}

/*
 * Rend {champs, corps, anomalies, source: 'reseau'|'cache'|null, lu_le, erreur}.
 * source null : ni réseau ni copie gardée, `erreur` dit pourquoi.
 */
export async function lireNote(chemin) {
  const vide = (erreur) => ({ champs: {}, corps: '', anomalies: [], source: null, lu_le: null, erreur: erreur });
  if (typeof chemin !== 'string' || !cheminsConnus().has(chemin)) return vide('note absente de l\'état');
  if (!coffre.estOuvert()) return vide('coffre verrouillé');
  const r = await github.lireFichier(chemin);
  if (r.issue === 'lu' && typeof r.texte === 'string') {
    try { await garderNote(chemin, r.texte); } catch (_) { /* verrouillé entre-temps : la note n'est pas gardée */ }
    const f = frontmatter.lire(r.texte);
    return { champs: f.champs, corps: f.corps, anomalies: f.anomalies, source: 'reseau', lu_le: new Date().toISOString(), erreur: null };
  }
  if (!coffre.estOuvert()) return vide('coffre verrouillé');
  const garde = await coffre.lireProtege('notes', chemin, { avecClair: true });
  if (garde && typeof garde.valeur === 'string') {
    const f = frontmatter.lire(garde.valeur);
    return { champs: f.champs, corps: f.corps, anomalies: f.anomalies, source: 'cache', lu_le: garde.lu_le, erreur: r.message };
  }
  return vide(r.message);
}

export function surChangement(fn) {
  if (typeof fn === 'function') abonnes.add(fn);
}
