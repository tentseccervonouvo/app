/*
 * La file locale des gestes (contrat du lot 1, §9.3, §9.5, §9.7 ; L1-15,
 * L1-16 ; E1, E8).
 *
 * - Un geste est écrit en IndexedDB dès qu'il est fait, avec une heure
 *   « pas avant » de 3 secondes : il ne part pas avant, et s'annule jusque-là,
 *   même après une mise en arrière-plan (l'échéance est écrite dans l'entrée).
 * - Les gestes partent un par un, du plus ancien au plus récent, et seulement
 *   app ouverte (Q22) : à l'ouverture, au retour au premier plan, au retour du
 *   réseau, et à l'échéance du délai d'annulation.
 * - 409, 429 et 5xx : renvoi après 2, 4 puis 8 secondes, puis la passe s'arrête
 *   et le geste reste en file. 422 dont le corps nomme `sha` : déjà déposé.
 *   400, autre 422, 401, 403, 404 : la file
 *   s'arrête, un seul message, jusqu'à une ressaisie des jetons, un « Envoyer
 *   maintenant » ou le retrait du geste qui l'a causé (retirer). Un échec
 *   arrête la passe : rien ne part hors d'ordre.
 * - Le contenu d'une entrée (le geste, son chemin, le message du Mac) est
 *   chiffré par la clé de données du coffre (§9.5) ; seuls l'identifiant,
 *   l'état, les horodatages, le nombre de tentatives et le code restent en
 *   clair. Coffre fermé : rien ne s'ajoute, rien ne part, et entrees() rend
 *   les entrées sans leur contenu (`verrouille: true`).
 * - Quand le dépôt des gestes change à une ressaisie alors que des gestes
 *   attendent, la file est suspendue jusqu'à confirmerDestination().
 * - Une annulation, un retrait et la prise d'un geste pour l'envoyer passent
 *   par le même verrou (exclusif) : un geste pris pour l'envoi (enVol) ne
 *   s'annule ni ne se retire, et un geste annulé ou retiré ne part pas.
 */

import { DELAI_ANNULATION_MS, ATTENTES_RENVOI_MS, FENETRE_LOCALE_JOURS } from './config.js';
import * as stockage from './stockage.js';
import * as coffre from './coffre.js';
import * as github from './github.js';
import { verifier, cheminDuGeste } from './geste.js';

const ETATS_FINAUX = { applique: 'applique', partiel: 'partiel', refuse: 'refuse', deja_traite: 'applique' };
const TERMINES = ['applique', 'partiel', 'refuse'];
const META = ['id', 'etat', 'pas_avant', 'ajoute_le', 'envoye_le', 'deja_depose', 'tentatives', 'code', 'termine_le'];

let passage = null;      // promesse du passage d'envoi en cours, posée avant tout await
let enVol = null;        // identifiant du geste pris pour l'envoi, posé sous le verrou
let chaine = Promise.resolve(); // verrou partagé par annuler, retirer et la prise pour envoi
let branche = false;
let minuterie = null;
const abonnes = new Set();

function maintenantMs() { return Date.now(); }
function iso(ms) { return new Date(ms).toISOString(); }

function prevenir(info) {
  for (const fn of abonnes) {
    try { fn(info || {}); } catch (_) { /* un abonné fautif n'arrête pas les autres */ }
  }
}

function attendre(ms) { return new Promise((ok) => setTimeout(ok, ms)); }

/* Exécute fn seul : les appels passent l'un après l'autre, dans l'ordre d'arrivée. */
function exclusif(fn) {
  const r = chaine.then(() => fn());
  chaine = r.catch(() => {});
  return r;
}

function ordre(a, b) {
  if (a.ajoute_le !== b.ajoute_le) return a.ajoute_le < b.ajoute_le ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function meta(x) {
  const m = {};
  for (const k of META) if (x[k] !== undefined) m[k] = x[k];
  return m;
}

/* Entrée complète vers enregistrement : le contenu part dans `chiffre`. */
async function sceller(e) {
  const env = await coffre.chiffrer({ geste: e.geste, chemin: e.chemin, message: e.message === undefined ? null : e.message });
  return Object.assign(meta(e), { iv: env.iv, chiffre: env.chiffre });
}

/* Enregistrement vers entrée ; sans contenu si le coffre est fermé ou la clé autre. */
async function ouvrirFiche(f) {
  const e = meta(f);
  if (f.id === enVol) e.en_cours = true;
  if (!coffre.estOuvert()) return Object.assign(e, { geste: null, chemin: null, message: null, verrouille: true });
  const c = await coffre.dechiffrer(f);
  if (!c || typeof c !== 'object') return Object.assign(e, { geste: null, chemin: null, message: null, illisible: true });
  return Object.assign(e, { geste: c.geste, chemin: c.chemin, message: c.message });
}

async function garder(e) { await stockage.ecrire('file', await sceller(e)); }

/*
 * Écrit le geste en file tout de suite. Rejette CoffreFerme coffre fermé, et
 * GesteInvalide si le geste est mal formé.
 */
export async function ajouter(geste) {
  if (!coffre.estOuvert()) throw new coffre.CoffreFerme();
  verifier(geste);
  const deja = await stockage.lire('file', geste.id);
  if (deja) return ouvrirFiche(deja); // même identifiant déjà en file : rien n'est doublé
  const t = maintenantMs();
  const entree = {
    id: geste.id,
    geste: geste,
    chemin: cheminDuGeste(geste.id),
    etat: 'en_file',
    pas_avant: iso(t + DELAI_ANNULATION_MS),
    ajoute_le: iso(t),
    envoye_le: null,
    deja_depose: false,
    tentatives: 0,
    code: null,
    message: null,
  };
  await garder(entree);
  prevenir({ raison: 'ajout', id: entree.id });
  programmer();
  return entree;
}

/* Retire le geste s'il est encore en file et dans son délai d'annulation. */
export function annuler(id) {
  return exclusif(async () => {
    if (id === enVol) return false;
    const e = await stockage.lire('file', id);
    if (!e || e.etat !== 'en_file') return false;
    if (!(maintenantMs() < Date.parse(e.pas_avant))) return false;
    await stockage.retirer('file', id);
    prevenir({ raison: 'annule', id: id });
    return true;
  });
}

/*
 * Retire de la file un geste qui n'est pas parti : en pratique celui qu'un
 * refus (400, 422 sans sha) a arrêté, et qui sinon bloquerait toute la file.
 * Seule une entrée `en_file` qui n'est pas prise pour l'envoi se retire ; un
 * geste envoyé, appliqué, partiel ou refusé par le Mac est déjà dans le dépôt
 * et ne se retire jamais. Si l'entrée retirée a causé l'arrêt de la file,
 * l'arrêt est levé. Rend true ou false ; rejette CoffreFerme coffre fermé.
 */
export async function retirer(id) {
  if (!coffre.estOuvert()) throw new coffre.CoffreFerme();
  return exclusif(async () => {
    if (!coffre.estOuvert()) throw new coffre.CoffreFerme();
    if (typeof id !== 'string' || id === enVol) return false;
    const e = await stockage.lire('file', id);
    if (!e || e.etat !== 'en_file') return false;
    await stockage.retirer('file', id);
    const a = await arret();
    const leve = !!(a && a.id === id);
    if (leve) await stockage.retirer('reglages', 'arret_file');
    prevenir({ raison: 'retire', id: id });
    if (leve) prevenir({ raison: 'arret_leve' });
    return true;
  });
}

export async function entrees() {
  const r = [];
  for (const f of await stockage.tout('file')) r.push(await ouvrirFiche(f));
  return r.sort(ordre);
}

export async function arret() {
  const a = await stockage.lire('reglages', 'arret_file');
  return a || null;
}

export async function leverArret() {
  await stockage.retirer('reglages', 'arret_file');
  prevenir({ raison: 'arret_leve' });
}

/* {cle, raison: 'destination', depuis} si l'envoi attend la confirmation du dépôt des gestes, sinon null. */
export async function fileSuspendue() {
  const s = await stockage.lire('reglages', coffre.CLE_SUSPENSION);
  return s || null;
}

/*
 * L'utilisateur a vu le dépôt des gestes affiché (coffre.depots().gestes) et le
 * confirme : l'envoi reprend au prochain passage. false coffre fermé.
 */
export async function confirmerDestination() {
  if (!coffre.estOuvert()) return false;
  await stockage.retirer('reglages', coffre.CLE_SUSPENSION);
  prevenir({ raison: 'destination_confirmee' });
  return true;
}

async function compterEnFile() {
  return (await stockage.tout('file')).filter((e) => e.etat === 'en_file').length;
}

/*
 * Un seul passage à la fois : un appel pendant un passage rend la promesse de
 * ce passage. Rend {envoyes, reste, arret, suspendue}.
 */
export function envoyer(raison) {
  if (passage) return passage;
  passage = (async () => {
    try {
      return await passer(raison);
    } finally {
      passage = null;
      programmer();
    }
  })();
  return passage;
}

async function passer(raison) {
  const bilan = { envoyes: 0, reste: 0, arret: null, suspendue: false };
  const arretPose = await arret();
  if (arretPose) {
    bilan.arret = arretPose;
    bilan.reste = await compterEnFile();
    return bilan;
  }
  if (await fileSuspendue()) {
    bilan.suspendue = true;
    bilan.reste = await compterEnFile();
    return bilan;
  }
  if (!coffre.estOuvert() || !coffre.jeton('a')) { // rien ne part coffre fermé
    bilan.reste = await compterEnFile();
    return bilan;
  }
  const t = maintenantMs();
  const dues = (await stockage.tout('file'))
    .filter((e) => e.etat === 'en_file' && Date.parse(e.pas_avant) <= t)
    .sort(ordre);

  for (const candidate of dues) {
    if (!coffre.estOuvert()) { bilan.reste = await compterEnFile(); return bilan; }
    const e = await prendre(candidate.id);
    if (!e) continue;
    try {
      const fin = await deposer(e, bilan);
      if (fin) return fin;
    } finally {
      enVol = null;
    }
  }
  bilan.reste = await compterEnFile();
  if (raison) prevenir({ raison: 'passage', bilan: { envoyes: bilan.envoyes, reste: bilan.reste } });
  return bilan;
}

/*
 * Prend un geste pour l'envoi, sous le verrou d'annuler et de retirer : il doit
 * être encore en file, son délai d'annulation passé, et lisible. Rend l'entrée
 * ouverte, ou null. enVol reste posé jusqu'à la fin de son dépôt.
 */
function prendre(id) {
  return exclusif(async () => {
    const f = await stockage.lire('file', id);
    if (!f || f.etat !== 'en_file') return null;
    if (!(Date.parse(f.pas_avant) <= maintenantMs())) return null;
    const e = await ouvrirFiche(f);
    if (!e.geste) return null; // contenu illisible avec cette clé : il ne peut pas partir
    delete e.en_cours;
    enVol = id;
    return e;
  });
}

/* Dépose un geste pris ; rend le bilan si la passe doit s'arrêter, sinon null. */
async function deposer(e, bilan) {
  let renvois = 0;
  for (;;) {
    if (!coffre.jeton('a')) { bilan.reste = await compterEnFile(); return bilan; }
    const r = await github.deposerGeste(e.geste);
    e.tentatives = (e.tentatives || 0) + 1;
    e.code = r.statut;
    e.message = r.message;
    if (!coffre.estOuvert()) { bilan.reste = await compterEnFile(); return bilan; }
    if (r.issue === 'envoye' || r.issue === 'deja_depose') {
      e.etat = 'envoye';
      e.envoye_le = iso(maintenantMs());
      e.deja_depose = r.issue === 'deja_depose';
      await garder(e);
      bilan.envoyes += 1;
      prevenir({ raison: 'envoye', id: e.id });
      return null;
    }
    if (r.issue === 'reessayer' && renvois < ATTENTES_RENVOI_MS.length) {
      await garder(e);
      await attendre(ATTENTES_RENVOI_MS[renvois]);
      renvois += 1;
      continue;
    }
    await garder(e);
    if (r.issue === 'arret') {
      bilan.arret = { cle: 'arret_file', statut: r.statut, message: r.message, id: e.id, depuis: iso(maintenantMs()) };
      await stockage.ecrire('reglages', bilan.arret);
      prevenir({ raison: 'arret', arret: bilan.arret });
    } else {
      prevenir({ raison: r.issue, id: e.id });
    }
    bilan.reste = await compterEnFile();
    return bilan; // la suite ne part pas hors d'ordre
  }
}

/*
 * Pour chaque entrée « envoyé » retrouvée au registre de l'état (§5, §7.2,
 * clé `registre`), pose son issue : appliqué, partiel ou refusé, avec le code
 * et le message du Mac. Une ligne se retrouve par son `id`, ou, quand `id` est
 * nul (fichier que le Mac n'a pas pu lire), par son `fichier`, comparé au
 * chemin du geste dans le dépôt (cheminDuGeste). Sans effet coffre fermé.
 */
export async function rapprocher(registre) {
  if (!Array.isArray(registre) || !registre.length || !coffre.estOuvert()) return;
  const parId = new Map();
  const parFichier = new Map();
  for (const ligne of registre) {
    if (!ligne || typeof ligne !== 'object') continue;
    if (typeof ligne.id === 'string' && !parId.has(ligne.id)) parId.set(ligne.id, ligne);
    if (typeof ligne.fichier === 'string' && !parFichier.has(ligne.fichier)) parFichier.set(ligne.fichier, ligne);
  }
  let change = false;
  for (const f of await stockage.tout('file')) {
    if (f.etat !== 'envoye') continue;
    let ligne = parId.get(f.id);
    if (!ligne) {
      let chemin = null;
      try { chemin = cheminDuGeste(f.id); } catch (_) { /* identifiant hors format : pas de chemin */ }
      if (chemin) ligne = parFichier.get(chemin);
    }
    if (!ligne || !Object.prototype.hasOwnProperty.call(ETATS_FINAUX, ligne.statut)) continue;
    const e = await ouvrirFiche(f);
    if (!e.geste) continue;
    e.etat = ETATS_FINAUX[ligne.statut];
    e.code = typeof ligne.code === 'string' ? ligne.code : null;
    e.message = typeof ligne.message === 'string' ? ligne.message : null;
    e.termine_le = iso(maintenantMs());
    await garder(e);
    change = true;
  }
  if (change) prevenir({ raison: 'rapproche' });
}

/* Retire de ce téléphone les entrées terminées depuis plus de FENETRE_LOCALE_JOURS jours. */
export async function purger() {
  const limite = maintenantMs() - FENETRE_LOCALE_JOURS * 86400000;
  let n = 0;
  for (const e of await stockage.tout('file')) {
    if (!TERMINES.includes(e.etat)) continue;
    const quand = Date.parse(e.termine_le || e.envoye_le || e.ajoute_le);
    if (quand < limite) { await stockage.retirer('file', e.id); n += 1; }
  }
  if (n) prevenir({ raison: 'purge' });
}

/* Programme un envoi à la prochaine échéance « pas avant », app ouverte seulement. */
async function programmerAsync() {
  if (!branche) return;
  if (minuterie) { clearTimeout(minuterie); minuterie = null; }
  const t = maintenantMs();
  const futures = (await stockage.tout('file'))
    .filter((e) => e.etat === 'en_file')
    .map((e) => Date.parse(e.pas_avant));
  if (!futures.length) return;
  const prochaine = Math.min(...futures);
  const delai = Math.max(0, prochaine - t) + 100;
  if (prochaine <= t) return; // déjà dues : elles partent au prochain passage déclenché
  minuterie = setTimeout(() => { minuterie = null; envoyer('delai'); }, delai);
}

function programmer() { programmerAsync().catch(() => {}); }

/* Écoute le réseau, le premier plan et le coffre. Ne fait rien hors navigateur. */
export function brancher() {
  if (branche || typeof window === 'undefined' || typeof document === 'undefined') return;
  branche = true;
  window.addEventListener('online', () => { envoyer('reseau'); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') envoyer('premier_plan');
  });
  coffre.surChangement(async (info) => {
    if (info && info.raison === 'installe') { await leverArret(); envoyer('jetons'); }
    else if (info && info.raison === 'ouvert') envoyer('ouverture');
  });
  programmer();
}

export function surChangement(fn) {
  if (typeof fn === 'function') abonnes.add(fn);
}
