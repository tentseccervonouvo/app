/*
 * Les fichiers d'une capture, envoyés au Mac par le réseau local (L4-16, partie 5).
 *
 * - Le geste `capturer` passe par GitHub et porte nom, taille et empreinte. Le fichier,
 *   lui, ne va qu'au Mac : il attend ici, chiffré par la clé du coffre, puis part chiffré
 *   par la clé du Mac, saisie dans Réglages.
 * - Les fichiers s'écrivent avant le geste. Un fichier ne part qu'une fois passé le délai
 *   d'annulation de son geste ; un geste annulé ou retiré emporte ses fichiers.
 * - Rien ne part coffre fermé ni app en arrière-plan. Un échec arrête la passe, et la
 *   suivante reprend : au retour au premier plan, au retour du réseau, chaque minute.
 * - La copie ne s'efface d'elle-même que sur une réponse du Mac chiffrée par la même clé,
 *   qui reprend l'IV de la demande et l'empreinte du fichier. En HTTP, toute autre réponse
 *   peut venir d'un tiers : elle ne change rien. Un fichier dont le geste a été refusé ou a
 *   disparu reste ici, montré dans la feuille État, jusqu'à ce que l'utilisateur le retire.
 */

import { API, EXTENSIONS_FICHIERS, LIMITES_FICHIERS } from './config.js';
import * as stockage from './stockage.js';
import * as coffre from './coffre.js';
import * as enveloppe from './enveloppe.js';

const EXTENSION_DU_TYPE = Object.freeze({
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic',
  'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav',
  'application/pdf': '.pdf', 'text/plain': '.txt',
});
// Contrôle, caractères invisibles et de direction : un nom s'affiche comme il s'écrit.
const INVISIBLES = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;
export const REPRISE_MS = 60000;

let passage = null;
let branche = false;
let bridee = ''; // l'adresse du Mac à laquelle la page s'est limitée
let dernier = null; // {quand, issue} du dernier essai, pour la feuille État
const abonnes = new Set();

function prevenir() {
  for (const fn of abonnes) {
    try { fn(); } catch (_) { /* un abonné fautif n'arrête pas les autres */ }
  }
}

export function surChangement(fn) {
  if (typeof fn === 'function') abonnes.add(fn);
}

/* ------------------------------ Fonctions pures ------------------------------ */

export function extension(nom) {
  const m = /\.[a-z0-9]+$/.exec(String(nom || '').toLowerCase());
  return m && EXTENSIONS_FICHIERS.includes(m[0]) ? m[0] : '';
}

/* Le nom annoncé au Mac : sans dossier ni caractère invisible, complété par le type. */
export function nomPropre(nom, type) {
  let n = String(nom || '').split(/[\\/]/).pop().replace(INVISIBLES, '').trim();
  if (!/\.[A-Za-z0-9]+$/.test(n)) n = (n || 'fichier') + (EXTENSION_DU_TYPE[String(type || '').split(';')[0].trim().toLowerCase()] || '');
  const points = [...n];
  if (points.length <= LIMITES_FICHIERS.nom) return n;
  const fin = extension(n);
  return points.slice(0, LIMITES_FICHIERS.nom - fin.length).join('') + fin;
}

/* Ce qui empêche de joindre `nouveau` ({nom, taille, sha256}) à `pieces`, ou ''. */
export function refusFichier(pieces, nouveau) {
  const nom = '« ' + nouveau.nom + ' » ';
  if (!extension(nouveau.nom)) return nom + ': format non accepté par le Mac.';
  if (!nouveau.taille) return nom + 'est vide.';
  if (nouveau.taille > LIMITES_FICHIERS.octets) return nom + 'dépasse ' + LIMITES_FICHIERS.octets / 1048576 + ' Mo.';
  if (pieces.length >= LIMITES_FICHIERS.nombre) return LIMITES_FICHIERS.nombre + ' fichiers au plus par capture.';
  if (pieces.reduce((s, p) => s + p.taille, nouveau.taille) > LIMITES_FICHIERS.total) return LIMITES_FICHIERS.total / 1048576 + ' Mo au plus par capture.';
  if (nouveau.sha256 && pieces.some((p) => p.sha256 === nouveau.sha256)) return nom + 'est déjà joint.';
  return '';
}

/* Ce que le geste annonce. */
export function annonce(pieces) { return pieces.map((p) => ({ nom: p.nom, taille: p.taille, sha256: p.sha256 })); }

export const ISSUES = Object.freeze({
  recu: 'Le Mac a répondu.',
  configurer: 'Adresse et clé du Mac à saisir dans Réglages.',
  adresse: 'Adresse du Mac à ressaisir dans Réglages.',
  injoignable: 'Mac injoignable : récepteur éteint (il s\'allume sur le board), autre Wi-Fi, ou accès au réseau local refusé à l\'app.',
  cle: 'Le Mac refuse la clé : ressaisis-la dans Réglages.',
  occupe: 'Le Mac n\'a pas pu prendre le fichier : nouvel essai dans une minute.',
  inconnu: 'Réponse qui ne vient pas du Mac : rien n\'a été effacé.',
});

/*
 * Où en est un fichier, d'après sa fiche et son geste : 'recu', 'attente', 'refuse' (par le
 * récepteur), 'geste_refuse' (par l'applicateur) ou 'sans_geste'. Les trois derniers ne
 * partiront pas.
 */
export function situation(fiche, geste) {
  if (fiche.etat !== 'attente') return fiche.etat;
  if (!geste) return 'sans_geste';
  return geste.etat === 'refuse' ? 'geste_refuse' : 'attente';
}

/* ------------------------------ Adresse et clé ------------------------------ */

/* {adresse, cle} en clair, coffre ouvert, ou null. */
async function acces() {
  const f = await stockage.lireFichier('acces', 'mac');
  return (f && (await coffre.dechiffrer(f))) || null;
}

export async function adresse() {
  const a = await acces();
  return a ? a.adresse : '';
}

/* Garde l'adresse et la clé. Une clé vide garde l'ancienne. Rend un motif de refus, ou ''. */
export async function configurer(saisieAdresse, saisieCle) {
  const a = enveloppe.lireAdresse(saisieAdresse);
  if (!a) return 'Adresse refusée : recopie celle que le Mac affiche, port ' + enveloppe.PORT + ' compris.';
  const ancien = await acces();
  let cle = ancien && ancien.cle;
  if (String(saisieCle || '').trim()) {
    const lue = enveloppe.lireCle(saisieCle);
    if (!lue) return 'Clé refusée : 52 lettres et chiffres, telle que le Mac l\'affiche.';
    cle = enveloppe.hex(lue);
  }
  if (!cle) return 'Saisis la clé que le Mac affiche.';
  await stockage.ecrireFichier('acces', Object.assign({ id: 'mac' }, await coffre.chiffrer({ adresse: a.origine, cle: cle })));
  prevenir();
  return '';
}

/*
 * La règle publiée admet tout hôte sur le port du Mac, dont l'adresse ne se publie pas. Dès
 * qu'elle est connue, la page s'y limite : une seconde règle ne peut que restreindre, et
 * vaut jusqu'à la fermeture de l'app.
 */
export async function resserrer() {
  if (bridee || typeof document === 'undefined' || !document.head) return;
  const a = await adresse();
  if (!a || bridee) return;
  const m = document.createElement('meta');
  m.httpEquiv = 'Content-Security-Policy';
  m.content = 'connect-src ' + API + ' ' + a;
  document.head.appendChild(m);
  bridee = a;
}

/* Vrai si l'adresse a changé depuis : la nouvelle ne vaut qu'à la prochaine ouverture. */
export async function aRouvrir() { return !!bridee && bridee !== (await adresse()); }

/* ------------------------------ Fichiers en attente ------------------------------ */

/* Un fichier choisi, lu et résumé : {nom, taille, sha256, octets}. Lève Error avec le motif. */
export async function preparer(fichier, pieces) {
  const p = { nom: nomPropre(fichier.name, fichier.type), taille: fichier.size };
  let refus = refusFichier(pieces, p);
  if (refus) throw new Error(refus);
  p.octets = new Uint8Array(await fichier.arrayBuffer());
  p.taille = p.octets.length;
  p.sha256 = await enveloppe.empreinte(p.octets);
  refus = refusFichier(pieces, p);
  if (refus) throw new Error(refus);
  return p;
}

/* Garde les fichiers d'un geste, avant de mettre le geste en file. Tout ou rien. */
export async function garder(geste, pieces) {
  const total = pieces.reduce((s, p) => s + p.taille, 0);
  const s = typeof navigator !== 'undefined' ? navigator.storage : null;
  if (s && typeof s.estimate === 'function') {
    const e = await s.estimate();
    if (e.quota && e.quota - (e.usage || 0) < total * 1.2) throw new Error('place insuffisante sur ce téléphone');
  }
  try {
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      const id = geste + '-' + i;
      await stockage.ecrireFichier('octets', Object.assign({ id: id }, await coffre.chiffrerOctets(p.octets)));
      await garderFiche({ id: id, geste: geste, etat: 'attente', ajoute_le: new Date().toISOString() }, annonce([p])[0]);
    }
  } catch (err) {
    await effacer(geste);
    throw err && err.name === 'QuotaExceededError' ? new Error('place insuffisante sur ce téléphone') : err;
  }
  prevenir();
}

async function garderFiche(meta, contenu) {
  const env = await coffre.chiffrer(contenu);
  await stockage.ecrireFichier('fiches', { id: meta.id, geste: meta.geste, etat: meta.etat, ajoute_le: meta.ajoute_le, iv: env.iv, chiffre: env.chiffre });
}

/* Efface un fichier du téléphone : sa copie, puis sa fiche. */
export async function retirer(id) {
  await stockage.retirerFichier('octets', id);
  await stockage.retirerFichier('fiches', id);
  prevenir();
}

/* Efface du téléphone les fichiers d'un geste annulé ou retiré. */
export async function effacer(geste) {
  for (const f of await stockage.toutFichiers('fiches')) {
    if (f.geste === geste) await retirer(f.id);
  }
  // Une écriture coupée entre la copie et sa fiche laisse une copie sans fiche.
  for (let i = 0; i < LIMITES_FICHIERS.nombre; i++) await stockage.retirerFichier('octets', geste + '-' + i);
  prevenir();
}

async function gestesEnFile() { return new Map((await stockage.tout('file')).map((e) => [e.id, e])); }

/* [{id, geste, situation, ajoute_le, nom, taille, motif}] ; sans nom coffre fermé. */
export async function liste() {
  const gestes = await gestesEnFile();
  const r = [];
  for (const f of await stockage.toutFichiers('fiches')) {
    const c = coffre.estOuvert() ? await coffre.dechiffrer(f) : null;
    r.push(Object.assign({ id: f.id, geste: f.geste, situation: situation(f, gestes.get(f.geste)), ajoute_le: f.ajoute_le }, c || {}));
  }
  return r.sort((a, b) => (a.id < b.id ? -1 : 1));
}

export function dernierEssai() { return dernier; }

/* ------------------------------ Envoi ------------------------------ */

async function poster(a, entete, octets) {
  const cle = new Uint8Array(a.cle.match(/../g).map((x) => parseInt(x, 16)));
  const lu = enveloppe.lireAdresse(a.adresse);
  if (!lu) return { issue: 'adresse' };
  const { corps, iv } = await enveloppe.sceller(cle, entete, octets);
  try {
    return await enveloppe.lireRetour(await fetch(lu.origine + enveloppe.ROUTE, enveloppe.requete(corps, lu.espace)), cle, iv);
  } catch (_) {
    return { issue: 'injoignable' };
  }
}

/* « Tester », depuis un bouton : c'est là que Chrome demande l'accès au réseau local. */
export async function tester() {
  const a = await acces();
  if (!a) return 'configurer';
  const r = await poster(a, { v: 1, genre: 'bonjour' }, new Uint8Array(0));
  if (r.issue !== 'reponse') return r.issue;
  return r.reponse.statut === 'bonjour' ? 'recu' : 'inconnu';
}

/* Une passe à la fois. Rend {recus, reste, issue}, `issue` vide si rien n'était à envoyer. */
export function envoyer() {
  if (!passage) passage = passer().finally(() => { passage = null; });
  return passage;
}

async function passer() {
  const bilan = { recus: 0, reste: 0, issue: '' };
  if (!coffre.estOuvert()) return bilan;
  const gestes = await gestesEnFile();
  const t = Date.now();
  const dues = (await stockage.toutFichiers('fiches'))
    .filter((f) => situation(f, gestes.get(f.geste)) === 'attente' && Date.parse(gestes.get(f.geste).pas_avant) <= t)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  bilan.reste = dues.length;
  if (!dues.length) return bilan;
  const a = await acces();
  if (!a) bilan.issue = 'configurer';
  else for (const f of dues) if (!(await envoyerUn(a, f, bilan))) break;
  dernier = { quand: new Date().toISOString(), issue: bilan.issue };
  prevenir();
  return bilan;
}

/* Envoie un fichier. Rend faux si la passe doit s'arrêter. */
async function envoyerUn(a, f, bilan) {
  if (!coffre.estOuvert()) return false;
  const c = await coffre.dechiffrer(f);
  const copie = await stockage.lireFichier('octets', f.id);
  const octets = c && copie && (await coffre.dechiffrerOctets(copie));
  if (!octets) return true; // retiré, ou illisible avec cette clé : il ne peut pas partir
  const r = await poster(a, { v: 1, genre: 'fichier', geste: f.geste, nom: c.nom, taille: c.taille, sha256: c.sha256 }, octets);
  bilan.issue = r.issue;
  if (r.issue !== 'reponse') return false;
  const recu = r.reponse.statut === 'recu' && r.reponse.sha256 === c.sha256;
  const refuse = r.reponse.statut === 'refuse';
  bilan.issue = recu || refuse ? 'recu' : 'inconnu';
  if (!recu && !refuse) return false;
  if (!coffre.estOuvert()) return false; // refermé pendant l'envoi : le Mac saura dire « reçu » de nouveau
  if (!(await stockage.lireFichier('fiches', f.id))) return true; // retiré pendant l'envoi
  if (refuse) {
    await garderFiche(Object.assign(f, { etat: 'refuse' }), Object.assign(c, { motif: String(r.reponse.motif || '').slice(0, 200) }));
    return true;
  }
  // L'état d'abord, la copie ensuite : une coupure entre les deux ne fait rien perdre.
  await garderFiche(Object.assign(f, { etat: 'recu' }), c);
  await stockage.retirerFichier('octets', f.id);
  bilan.recus += 1;
  bilan.reste -= 1;
  prevenir();
  return true;
}

/* Au lancement : la copie d'un fichier reçu, si une coupure l'a laissée, puis la fiche
   elle-même une fois son geste sorti de la file locale. */
async function balayer() {
  const gestes = await gestesEnFile();
  for (const f of await stockage.toutFichiers('fiches')) {
    if (f.etat !== 'recu') continue;
    await stockage.retirerFichier('octets', f.id);
    if (!gestes.has(f.geste)) await stockage.retirerFichier('fiches', f.id);
  }
}

/* Branche l'envoi sur l'app ouverte. `file` : js/noyau/file.js. */
export function brancher(file) {
  if (branche || typeof document === 'undefined') return;
  branche = true;
  const essayer = () => { if (document.visibilityState === 'visible') envoyer().catch(() => {}); };
  window.addEventListener('online', essayer);
  document.addEventListener('visibilitychange', essayer);
  setInterval(essayer, REPRISE_MS);
  coffre.surChangement((info) => { if (info && info.raison === 'ouvert') resserrer().catch(() => {}).then(essayer); });
  file.surChangement((info) => {
    if (info && (info.raison === 'annule' || info.raison === 'retire')) effacer(info.id).catch(() => {});
    else if (info && info.raison === 'envoye') essayer();
  });
  balayer().then(resserrer).catch(() => {}).then(essayer);
}
