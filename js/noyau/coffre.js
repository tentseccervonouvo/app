/*
 * Le coffre : chiffrement des jetons A et B et des noms des dépôts
 * (contrat du lot 1, §9.3 et §9.8 ; L1-32 ; mécanisme éprouvé par E6).
 *
 * - Une clé de données AES-GCM 256 bits, tirée au hasard, chiffre le JSON
 *   {a, b, depots}, avec un IV de 12 octets.
 * - Cette clé est enveloppée par une clé dérivée de la phrase de passe, `pin` dans le code (PBKDF2, SHA-256,
 *   600 000 tours, sel de 16 octets).
 * - Si l'empreinte est disponible, elle est enveloppée une seconde fois par une
 *   clé dérivée de la sortie PRF d'une passkey (HKDF, SHA-256, sel de 16
 *   octets, info `coquille-jetons-v1`).
 *
 * Rien n'est gardé en clair : ni jeton, ni phrase de passe, ni clé, ni nom de dépôt. Les
 * jetons ne vivent qu'en mémoire, coffre ouvert, et ne sortent de ce module que
 * par jeton() et depots(). Aucun message d'erreur ne recopie une valeur saisie.
 *
 * La même clé de données chiffre aussi ce que le téléphone garde du vault et
 * de ce que l'utilisateur tape (§9.5 : rien d'identifiant en clair) : l'état, les notes
 * gardées, le brouillon de capture (lireProtege, ecrireProtege…) et le contenu
 * des gestes en file (chiffrer, dechiffrer, pour file.js). Un IV neuf par
 * écriture. La clé d'un enregistrement protégé est elle-même opaque (HMAC) :
 * le chemin d'une note n'apparaît pas en clair. Coffre fermé, tout cela est
 * illisible, et lecture comme écriture échouent avec CoffreFerme.
 */

import { refusPhrase } from './config.js';
import * as stockage from './stockage.js';

const TOURS_PBKDF2 = 600000;
const INFO_HKDF = 'coquille-jetons-v1';
const INFO_INDEX = 'coquille-index-v1';

// Magasins dont le contenu passe par la clé de données (§9.5). `file` est chiffré
// par file.js avec chiffrer() ; les trois autres par l'interface protégée ci-dessous.
export const MAGASINS_PROTEGES = Object.freeze(['etat', 'notes', 'brouillons']);
const CLAIRS_PERMIS = ['lu_le', 'maj_le']; // horodatages, seuls champs gardés en clair

// Entrée de `reglages` qui suspend l'envoi des gestes jusqu'à ce que l'utilisateur
// confirme le dépôt des gestes affiché (file.confirmerDestination).
export const CLE_SUSPENSION = 'file_suspendue';

export class CoffreFerme extends Error {
  constructor() {
    super('coffre verrouillé : déverrouille l\'app');
    this.name = 'CoffreFerme';
    this.code = 'coffre_ferme';
  }
}
const SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;

let ouvert = null; // {a, b, depots, cle} en mémoire, coffre ouvert seulement
const abonnes = new Set();

/* ----------------------------- outils ----------------------------- */

function versBase64url(buf) {
  const o = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < o.length; i++) s += String.fromCharCode(o[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function depuisBase64url(txt) {
  const b = String(txt).replace(/-/g, '+').replace(/_/g, '/');
  const s = atob(b + '==='.slice((b.length + 3) % 4));
  const o = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
  return o;
}

function alea(n) { return crypto.getRandomValues(new Uint8Array(n)); }

function prevenir(raison) {
  const info = { etat: ouvert ? 'ouvert' : null, raison: raison };
  for (const fn of abonnes) {
    try { fn(info); } catch (_) { /* un abonné fautif n'arrête pas les autres */ }
  }
}

async function cleDepuisPin(pin, sel) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sel, iterations: TOURS_PBKDF2, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

async function cleDepuisPrf(sortie, sel) {
  const base = await crypto.subtle.importKey('raw', sortie, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: sel, info: new TextEncoder().encode(INFO_HKDF) },
    base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

function verifierDepot(d, quoi) {
  if (!d || typeof d !== 'object') throw new Error('dépôt ' + quoi + ' manquant');
  for (const champ of ['proprietaire', 'depot']) {
    const v = d[champ];
    if (typeof v !== 'string' || !SEGMENT.test(v) || v === '.' || v === '..') {
      throw new Error('dépôt ' + quoi + ' : ' + (champ === 'depot' ? 'nom' : 'propriétaire') + ' invalide (lettres, chiffres, point, tiret, souligné)');
    }
  }
  return { proprietaire: d.proprietaire, depot: d.depot };
}

function verifierJeton(j, quoi) {
  if (typeof j !== 'string' || !j.trim()) throw new Error('jeton ' + quoi + ' manquant');
  if (/\s/.test(j.trim()) || j.trim().length > 512) throw new Error('jeton ' + quoi + ' mal formé');
  return j.trim();
}

/* Déchiffre le contenu avec une clé de données déballée, et ouvre le coffre. */
async function ouvrirAvec(fiche, kek, env, iv) {
  const cle = await crypto.subtle.unwrapKey('raw', depuisBase64url(env), kek, { name: 'AES-GCM', iv: depuisBase64url(iv) },
    { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: depuisBase64url(fiche.ivDonnees) }, cle, depuisBase64url(fiche.chiffre));
  const contenu = JSON.parse(new TextDecoder().decode(clair));
  ouvert = { a: contenu.a, b: contenu.b, depots: contenu.depots, cle: cle, index: null };
}

/* ------------------------------ API ------------------------------- */

export async function etat() {
  if (ouvert) return 'ouvert';
  const fiche = await stockage.lire('coffre', 'jetons');
  return fiche ? 'verrouille' : 'vide';
}

/* Vide ce que l'ancienne clé de données rendait lisible. */
async function viderProteges() {
  for (const m of MAGASINS_PROTEGES) await stockage.vider(m);
  await stockage.vider('file');
  await stockage.viderFichiers();
  await stockage.retirer('reglages', 'arret_file');
  await stockage.retirer('reglages', CLE_SUSPENSION);
}

function memeDepot(x, y) {
  return !!x && !!y && x.proprietaire === y.proprietaire && x.depot === y.depot;
}

/*
 * depots = {vault: {proprietaire, depot}, gestes: {proprietaire, depot}}.
 *
 * Coffre ouvert, c'est une ressaisie : la clé de données est gardée, donc
 * l'état, les notes, le brouillon, les gestes en file et l'empreinte restent
 * valables ; seuls les jetons, les dépôts et la phrase de passe changent. Si le dépôt des
 * gestes change alors que des gestes attendent, la file est suspendue jusqu'à
 * file.confirmerDestination().
 * Coffre fermé ou vide, c'est une installation neuve : nouvelle clé, et tout
 * ce que l'ancienne chiffrait est vidé (illisible de toute façon).
 */
export async function installer({ jetonA, jetonB, depots, pin } = {}) {
  const a = verifierJeton(jetonA, 'A');
  const b = verifierJeton(jetonB, 'B');
  if (a === b) throw new Error('les jetons A et B sont identiques : chacun a son rôle (écriture des gestes, lecture du vault)');
  if (!depots || typeof depots !== 'object') throw new Error('dépôts manquants');
  const propres = { vault: verifierDepot(depots.vault, 'du vault'), gestes: verifierDepot(depots.gestes, 'des gestes') };
  const refus = refusPhrase(pin);
  if (refus) throw new Error(refus);

  const ressaisie = !!ouvert;
  const avant = ressaisie ? ouvert : null;
  const cle = ressaisie ? avant.cle : await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const ivDonnees = alea(12);
  const clair = new TextEncoder().encode(JSON.stringify({ a: a, b: b, depots: propres }));
  const chiffre = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivDonnees }, cle, clair);
  const selPin = alea(16);
  const ivPin = alea(12);
  const envPin = await crypto.subtle.wrapKey('raw', cle, await cleDepuisPin(pin, selPin), { name: 'AES-GCM', iv: ivPin });
  const ancienne = ressaisie ? await stockage.lire('coffre', 'jetons') : null;
  const garderEmpreinte = !!(ancienne && ancienne.envPrf);

  if (!ressaisie) {
    await stockage.retirer('coffre', 'passkey');
    await viderProteges();
  }
  let suspendre = false;
  if (ressaisie && !memeDepot(avant.depots.gestes, propres.gestes)) {
    suspendre = (await stockage.tout('file')).some((e) => e.etat === 'en_file');
  }
  await stockage.ecrire('coffre', {
    id: 'jetons',
    chiffre: versBase64url(chiffre), ivDonnees: versBase64url(ivDonnees),
    envPin: versBase64url(envPin), selPin: versBase64url(selPin), ivPin: versBase64url(ivPin),
    envPrf: garderEmpreinte ? ancienne.envPrf : null,
    selHkdf: garderEmpreinte ? ancienne.selHkdf : null,
    ivPrf: garderEmpreinte ? ancienne.ivPrf : null,
    cree_le: new Date().toISOString(),
  });
  if (suspendre) {
    await stockage.ecrire('reglages', { cle: CLE_SUSPENSION, raison: 'destination', depuis: new Date().toISOString() });
  }
  ouvert = { a: a, b: b, depots: propres, cle: cle, index: ressaisie ? avant.index : null };
  prevenir('installe');
}

async function sortiePrf(credId, selPrf) {
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: alea(32),
      allowCredentials: [{ type: 'public-key', id: depuisBase64url(credId) }],
      userVerification: 'required',
      timeout: 120000,
      extensions: { prf: { evalByCredential: { [credId]: { first: depuisBase64url(selPrf) } } } },
    },
  });
  const ext = cred && cred.getClientExtensionResults ? cred.getClientExtensionResults() : null;
  return ext && ext.prf && ext.prf.results && ext.prf.results.first ? ext.prf.results.first : null;
}

/*
 * Crée la passkey et enveloppe la clé de données par sa sortie PRF.
 * Rend false si le coffre est fermé, si WebAuthn ou PRF manque, ou si l'utilisateur
 * annule : la phrase de passe seule reste alors le moyen d'ouvrir.
 */
export async function proposerEmpreinte() {
  if (!ouvert) return false;
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) return false;
  try {
    const selPrf = alea(32);
    const cred = await navigator.credentials.create({
      publicKey: {
        rp: { name: '2Crvo' },
        user: { id: alea(16), name: '2Crvo', displayName: '2Crvo' },
        challenge: alea(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        timeout: 120000,
        extensions: { prf: { eval: { first: selPrf } } },
      },
    });
    if (!cred) return false;
    const credId = versBase64url(cred.rawId);
    const ext = cred.getClientExtensionResults ? cred.getClientExtensionResults() : null;
    let sortie = ext && ext.prf && ext.prf.results && ext.prf.results.first ? ext.prf.results.first : null;
    if (!sortie && ext && ext.prf && ext.prf.enabled === false) return false;
    if (!sortie) sortie = await sortiePrf(credId, versBase64url(selPrf));
    if (!sortie || !ouvert) return false;

    const selHkdf = alea(16);
    const ivPrf = alea(12);
    const envPrf = await crypto.subtle.wrapKey('raw', ouvert.cle, await cleDepuisPrf(sortie, selHkdf), { name: 'AES-GCM', iv: ivPrf });
    const fiche = await stockage.lire('coffre', 'jetons');
    if (!fiche) return false;
    fiche.envPrf = versBase64url(envPrf);
    fiche.selHkdf = versBase64url(selHkdf);
    fiche.ivPrf = versBase64url(ivPrf);
    await stockage.ecrire('coffre', { id: 'passkey', credId: credId, selPrf: versBase64url(selPrf) });
    await stockage.ecrire('coffre', fiche);
    prevenir('empreinte');
    return true;
  } catch (_) {
    return false;
  }
}

export async function ouvrirParPin(pin) {
  if (typeof pin !== 'string' || !pin) return false;
  const fiche = await stockage.lire('coffre', 'jetons');
  if (!fiche) return false;
  try {
    await ouvrirAvec(fiche, await cleDepuisPin(pin, depuisBase64url(fiche.selPin)), fiche.envPin, fiche.ivPin);
  } catch (_) {
    return false; // phrase fausse : le déballage AES-GCM échoue, sans rien dire de plus
  }
  prevenir('ouvert');
  return true;
}

/* Vrai si l'empreinte a été activée sur ce téléphone et peut être demandée. */
export async function empreinteActive() {
  const fiche = await stockage.lire('coffre', 'jetons');
  const passkey = await stockage.lire('coffre', 'passkey');
  return !!(fiche && passkey && fiche.envPrf
    && typeof window !== 'undefined' && window.PublicKeyCredential && navigator.credentials);
}

export async function ouvrirParEmpreinte() {
  if (!(await empreinteActive())) return false;
  const fiche = await stockage.lire('coffre', 'jetons');
  const passkey = await stockage.lire('coffre', 'passkey');
  try {
    const sortie = await sortiePrf(passkey.credId, passkey.selPrf);
    if (!sortie) return false;
    await ouvrirAvec(fiche, await cleDepuisPrf(sortie, depuisBase64url(fiche.selHkdf)), fiche.envPrf, fiche.ivPrf);
  } catch (_) {
    return false;
  }
  prevenir('ouvert');
  return true;
}

export function verrouiller() {
  const etaitOuvert = !!ouvert;
  ouvert = null;
  if (etaitOuvert) prevenir('verrouille');
}

export function jeton(quel) {
  if (!ouvert) return null;
  if (quel === 'a') return ouvert.a;
  if (quel === 'b') return ouvert.b;
  return null;
}

export function depots() {
  if (!ouvert) return null;
  return {
    vault: { proprietaire: ouvert.depots.vault.proprietaire, depot: ouvert.depots.vault.depot },
    gestes: { proprietaire: ouvert.depots.gestes.proprietaire, depot: ouvert.depots.gestes.depot },
  };
}

/*
 * Remise à zéro de ce téléphone : coffre, dates d'expiration, et tout ce que
 * la clé de données chiffrait (état, notes, brouillon, gestes en file), qui
 * devient illisible sans elle. Un geste qui n'était pas parti est perdu ; un
 * geste « envoyé » est déjà dans le dépôt et sera appliqué par le Mac.
 * Pour changer de jeton sans rien perdre : installer() coffre ouvert.
 */
export async function oublier() {
  ouvert = null;
  await stockage.vider('coffre');
  await stockage.retirer('reglages', 'expiration');
  await viderProteges();
  prevenir('oublie');
}

/* ---------------- Chiffrement de ce que le téléphone garde ---------------- */

export function estOuvert() { return !!ouvert; }

/* {iv, chiffre} : la valeur en JSON, chiffrée par la clé de données, IV neuf. */
export async function chiffrer(valeur) {
  if (!ouvert) throw new CoffreFerme();
  const iv = alea(12);
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, ouvert.cle, new TextEncoder().encode(JSON.stringify(valeur)));
  return { iv: versBase64url(iv), chiffre: versBase64url(c) };
}

/* La valeur, ou undefined si l'enveloppe ne se déchiffre pas avec cette clé. */
export async function dechiffrer(enveloppe) {
  if (!ouvert) throw new CoffreFerme();
  if (!enveloppe || typeof enveloppe.iv !== 'string' || typeof enveloppe.chiffre !== 'string') return undefined;
  try {
    const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: depuisBase64url(enveloppe.iv) }, ouvert.cle, depuisBase64url(enveloppe.chiffre));
    return JSON.parse(new TextDecoder().decode(clair));
  } catch (_) {
    return undefined;
  }
}

/* Les mêmes, pour les octets d'un fichier : {iv, chiffre: Uint8Array}, sans passer par du texte. */
export async function chiffrerOctets(octets) {
  if (!ouvert) throw new CoffreFerme();
  const iv = alea(12);
  return { iv: versBase64url(iv), chiffre: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, ouvert.cle, octets)) };
}

export async function dechiffrerOctets(enveloppe) {
  if (!ouvert) throw new CoffreFerme();
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: depuisBase64url(enveloppe.iv) }, ouvert.cle, enveloppe.chiffre));
  } catch (_) {
    return undefined;
  }
}

async function cleOpaque(magasin, cle) {
  if (!ouvert) throw new CoffreFerme();
  if (!ouvert.index) {
    const brute = await crypto.subtle.exportKey('raw', ouvert.cle);
    const base = await crypto.subtle.importKey('raw', brute, 'HKDF', false, ['deriveKey']);
    ouvert.index = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(16), info: new TextEncoder().encode(INFO_INDEX) },
      base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  }
  const sig = await crypto.subtle.sign('HMAC', ouvert.index, new TextEncoder().encode(magasin + '\n' + String(cle)));
  return Array.from(new Uint8Array(sig).slice(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
}

function verifierProtege(magasin) {
  if (!MAGASINS_PROTEGES.includes(magasin)) throw new Error('magasin non protégé : ' + magasin);
}

/*
 * Valeur gardée sous `cle`, ou undefined. Rejette CoffreFerme coffre fermé.
 * Avec {avecClair: true}, rend {valeur, lu_le, maj_le} (horodatages en clair).
 */
export async function lireProtege(magasin, cle, { avecClair = false } = {}) {
  verifierProtege(magasin);
  const fiche = await stockage.lire(magasin, await cleOpaque(magasin, cle));
  if (!fiche) return undefined;
  const contenu = await dechiffrer(fiche);
  if (!contenu || contenu.cle !== cle) return undefined;
  if (!avecClair) return contenu.valeur;
  const r = { valeur: contenu.valeur };
  for (const k of CLAIRS_PERMIS) r[k] = fiche[k] === undefined ? null : fiche[k];
  return r;
}

/* Garde `valeur` (tout ce que JSON sait écrire) sous `cle`. clair : {lu_le} ou {maj_le}. */
export async function ecrireProtege(magasin, cle, valeur, clair = {}) {
  verifierProtege(magasin);
  for (const k of Object.keys(clair || {})) {
    if (!CLAIRS_PERMIS.includes(k)) throw new Error('champ en clair refusé : ' + k);
  }
  const opaque = await cleOpaque(magasin, cle);
  const env = await chiffrer({ cle: cle, valeur: valeur });
  const fiche = Object.assign({}, clair || {}, { iv: env.iv, chiffre: env.chiffre });
  fiche[stockage.CLE_DE[magasin]] = opaque;
  await stockage.ecrire(magasin, fiche);
}

export async function retirerProtege(magasin, cle) {
  verifierProtege(magasin);
  await stockage.retirer(magasin, await cleOpaque(magasin, cle));
}

/* [{cle, valeur, lu_le?, maj_le?}] des enregistrements lisibles avec cette clé. */
export async function toutProtege(magasin) {
  verifierProtege(magasin);
  if (!ouvert) throw new CoffreFerme();
  const r = [];
  for (const fiche of await stockage.tout(magasin)) {
    const contenu = await dechiffrer(fiche);
    if (!contenu || typeof contenu !== 'object' || !('cle' in contenu)) continue;
    const e = { cle: contenu.cle, valeur: contenu.valeur };
    for (const k of CLAIRS_PERMIS) if (k in fiche) e[k] = fiche[k];
    e.cle_stockee = fiche[stockage.CLE_DE[magasin]];
    r.push(e);
  }
  return r;
}

export function surChangement(fn) {
  if (typeof fn === 'function') abonnes.add(fn);
}
