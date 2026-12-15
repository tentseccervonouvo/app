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
 */

import { BASE_IDB, VERSION_IDB, MAGASINS } from './config.js';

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
  const db = await ouvrir();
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
