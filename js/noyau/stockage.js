/*
 * IndexedDB de la coquille (contrat du lot 1, §9.3 et §9.5).
 *
 * Une base, `coquille`, sept magasins. sw.js déclare les mêmes, avec les mêmes
 * clés : le premier des deux qui ouvre la base la crée entière.
 * Aucun jeton ni aucun nom de dépôt n'est écrit ici en clair (§9.8).
 *
 * Quatre magasins ne reçoivent que du chiffré (`iv` et `chiffre`) : `etat`,
 * `notes` et `brouillons` passent par coffre.ecrireProtege, `file` par file.js.
 * Une écriture en clair dans l'un d'eux est refusée ici, pour qu'aucun
 * chemin ne l'écrive par mégarde.
 *
 * Une seconde base, `coquille-fichiers`, garde les fichiers en attente du Mac
 * (envoi.js) : trois magasins, tous chiffrés, de clé `id`.
 */

import { BASE_IDB, VERSION_IDB, MAGASINS, BASE_FICHIERS, VERSION_FICHIERS, MAGASINS_FICHIERS } from './config.js';

let ouverture = null;

// Magasin vers le nom de sa clé (alias de MAGASINS, pour le coffre).
export const CLE_DE = MAGASINS;
export const MAGASINS_CHIFFRES = Object.freeze(['etat', 'notes', 'brouillons', 'file']);

function creerMagasins(db) {
  for (const nom of Object.keys(MAGASINS)) {
    if (!db.objectStoreNames.contains(nom)) db.createObjectStore(nom, { keyPath: MAGASINS[nom] });
  }
}

export function ouvrir() {
  if (ouverture) return ouverture;
  ouverture = new Promise((ok, ko) => {
    const req = indexedDB.open(BASE_IDB, VERSION_IDB);
    req.onupgradeneeded = () => creerMagasins(req.result);
    req.onsuccess = () => {
      const db = req.result;
      // Une autre version de la coquille qui monte la base : on rend la main.
      db.onversionchange = () => { db.close(); ouverture = null; };
      ok(db);
    };
    req.onerror = () => { ouverture = null; ko(req.error); };
    req.onblocked = () => { ouverture = null; ko(new Error('base locale bloquée par un autre onglet')); };
  });
  return ouverture;
}

function verifierMagasin(magasin) {
  if (!Object.prototype.hasOwnProperty.call(MAGASINS, magasin)) throw new Error('magasin inconnu : ' + magasin);
}

async function transaction(magasin, mode, fn) {
  verifierMagasin(magasin);
  return menee(await ouvrir(), magasin, mode, fn);
}

/* Une requête dans sa transaction : résolue quand tout est écrit, pas avant. */
function menee(db, magasin, mode, fn) {
  return new Promise((ok, ko) => {
    const tx = db.transaction(magasin, mode);
    const req = fn(tx.objectStore(magasin));
    let resultat;
    if (req) req.onsuccess = () => { resultat = req.result; };
    tx.oncomplete = () => ok(resultat);
    tx.onerror = () => ko(tx.error);
    tx.onabort = () => ko(tx.error || new Error('transaction interrompue'));
  });
}

export function lire(magasin, cle) {
  return transaction(magasin, 'readonly', (st) => st.get(cle));
}

export async function tout(magasin) {
  const r = await transaction(magasin, 'readonly', (st) => st.getAll());
  return Array.isArray(r) ? r : [];
}

export async function ecrire(magasin, objet) {
  if (MAGASINS_CHIFFRES.includes(magasin) && !(objet && typeof objet.iv === 'string' && typeof objet.chiffre === 'string')) {
    throw new Error('magasin chiffré : écriture en clair refusée (' + magasin + ')');
  }
  await transaction(magasin, 'readwrite', (st) => st.put(objet));
}

export async function retirer(magasin, cle) {
  await transaction(magasin, 'readwrite', (st) => st.delete(cle));
}

export async function vider(magasin) {
  await transaction(magasin, 'readwrite', (st) => st.clear());
}

/* ------------------------- Les fichiers en attente du Mac ------------------------- */

let ouvertureFichiers = null;

function ouvrirFichiers() {
  if (ouvertureFichiers) return ouvertureFichiers;
  ouvertureFichiers = new Promise((ok, ko) => {
    const req = indexedDB.open(BASE_FICHIERS, VERSION_FICHIERS);
    req.onupgradeneeded = () => {
      for (const nom of MAGASINS_FICHIERS) {
        if (!req.result.objectStoreNames.contains(nom)) req.result.createObjectStore(nom, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); ouvertureFichiers = null; };
      ok(db);
    };
    req.onerror = () => { ouvertureFichiers = null; ko(req.error); };
    req.onblocked = () => { ouvertureFichiers = null; ko(new Error('base des fichiers bloquée par un autre onglet')); };
  });
  return ouvertureFichiers;
}

async function transactionFichiers(magasin, mode, fn) {
  if (!MAGASINS_FICHIERS.includes(magasin)) throw new Error('magasin inconnu : ' + magasin);
  return menee(await ouvrirFichiers(), magasin, mode, fn);
}

export function lireFichier(magasin, id) {
  return transactionFichiers(magasin, 'readonly', (st) => st.get(id));
}

export async function toutFichiers(magasin) {
  const r = await transactionFichiers(magasin, 'readonly', (st) => st.getAll());
  return Array.isArray(r) ? r : [];
}

/* Du chiffré seulement : `chiffre` est un texte, ou des octets dans le magasin `octets`. */
export async function ecrireFichier(magasin, objet) {
  const attendu = magasin === 'octets' ? objet && objet.chiffre instanceof Uint8Array : objet && typeof objet.chiffre === 'string';
  if (!attendu || typeof objet.iv !== 'string') throw new Error('magasin chiffré : écriture en clair refusée (' + magasin + ')');
  await transactionFichiers(magasin, 'readwrite', (st) => st.put(objet));
}

export async function retirerFichier(magasin, id) {
  await transactionFichiers(magasin, 'readwrite', (st) => st.delete(id));
}

export async function viderFichiers() {
  for (const nom of MAGASINS_FICHIERS) await transactionFichiers(nom, 'readwrite', (st) => st.clear());
}

/*
 * Demande le stockage persistant (L1-17, E8) et garde le résultat dans
 * `reglages`, pour la feuille État. Chrome décide seul, sans invite.
 */
export async function persister() {
  const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  const r = { accorde: false, deja: false, usage: 0, quota: 0 };
  if (s && typeof s.persisted === 'function') {
    r.deja = (await s.persisted()) === true;
    r.accorde = r.deja || (typeof s.persist === 'function' && (await s.persist()) === true);
    if (typeof s.estimate === 'function') {
      const est = await s.estimate();
      r.usage = Number(est.usage) || 0;
      r.quota = Number(est.quota) || 0;
    }
  }
  await ecrire('reglages', { cle: 'persist', accorde: r.accorde, verifie_le: new Date().toISOString() });
  return r;
}
