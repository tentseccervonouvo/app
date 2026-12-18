/*
 * Service worker de la coquille (contrat du lot 1, §9.2, §9.5, §9.6 ; L1-17,
 * L1-18, L1-34). Repris de la page d'essais du lot 0, réduit à deux rôles :
 *
 * 1. garder en cache les fichiers de la coquille et répondre depuis ce cache
 *    aux requêtes GET de même origine ;
 * 2. recevoir le POST de la cible de partage, garder le texte reçu dans
 *    IndexedDB sur ce téléphone, et rediriger vers l'écran « Texte reçu ».
 *
 * Il ne fait aucun appel réseau sortant et n'importe aucun script. Une requête
 * d'une autre origine, dont l'API GitHub, n'est jamais interceptée ni mise en
 * cache : elle part de la page, sous sa CSP. La meta CSP de la page ne couvre
 * pas ce fichier : il se relit comme du code sensible.
 */
'use strict';

const VERSION = 'coquille-18';  // égale à VERSION de js/noyau/config.js
const CACHE = VERSION;
const PREFIXE_CACHE = 'coquille-';

// Liste fermée de §9.1, sans .nojekyll ni les anciennes icônes, plus la racine de la portée.
const FICHIERS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './sw.js',
  './2crvo.svg',
  './2crvo-192.png',
  './2crvo-512.png',
  './css/app.css',
  './js/app.js',
  './js/noyau/config.js',
  './js/noyau/dom.js',
  './js/noyau/stockage.js',
  './js/noyau/coffre.js',
  './js/noyau/github.js',
  './js/noyau/geste.js',
  './js/noyau/creneau.js',
  './js/noyau/file.js',
  './js/noyau/etat.js',
  './js/noyau/partages.js',
  './js/noyau/markdown.js',
  './js/noyau/frontmatter.js',
  './js/noyau/liens.js',
  './js/noyau/enveloppe.js',
  './js/noyau/envoi.js',
  './js/ecrans/commun.js',
  './js/ecrans/aujourdhui.js',
  './js/ecrans/inbox.js',
  './js/ecrans/entree.js',
  './js/ecrans/sortie.js',
  './js/ecrans/taches.js',
  './js/ecrans/agir.js',
  './js/ecrans/decisions.js',
  './js/ecrans/mediatheque.js',
  './js/ecrans/epinglees.js',
  './js/ecrans/calendrier.js',
  './js/ecrans/capture.js',
  './js/ecrans/texte-recu.js',
  './js/ecrans/etat.js',
  './js/ecrans/reglages.js',
];

// Base et magasins de js/noyau/config.js (§9.5), redéclarés : ce fichier n'importe rien.
const BASE_IDB = 'coquille';
const VERSION_IDB = 1;
const MAGASINS = {
  coffre: 'id',
  reglages: 'cle',
  file: 'id',
  etat: 'cle',
  notes: 'chemin',
  partages: 'id',
  brouillons: 'cle',
};

// Valeurs éprouvées par E7 et E12 (page d'essais, sw.js).
const TYPES_ACCEPTES = ['text/plain'];
const EXTENSIONS_ACCEPTEES = ['.txt'];
const TAILLE_MAX = 1048576;      // 1 Mio de texte au plus par fichier
const CHAMP_MAX = 100000;        // caractères gardés au plus pour title, text et url
const CORPS_MAX = 2 * 1048576;   // corps de partage refusé au-delà, sans lecture
const PARTAGES_MAX = 10;         // partages en attente au plus ; au-delà, refus dit à l'utilisateur
const ID_PLEIN = 'partage-refuse-plein'; // un seul avis de refus, réécrit, jamais accumulé
// Le partage Android ouvre l'app sans site d'origine. Un formulaire posté par une
// autre page porte `cross-site` ou `same-site` : il est refusé sans rien garder.
const SITES_REFUSES = ['cross-site', 'same-site'];

self.addEventListener('install', (ev) => {
  // cache.addAll ne lit que des fichiers de la même origine, ceux de la liste.
  ev.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  // Retire les caches des autres versions de la coquille (cache du navigateur, pas un fichier).
  ev.waitUntil(caches.keys()
    .then((noms) => Promise.all(noms.filter((n) => n.startsWith(PREFIXE_CACHE) && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (url.origin !== self.location.origin) return; // jamais une autre origine

  const portee = new URL(self.registration.scope);
  if (ev.request.method === 'POST' && url.pathname === portee.pathname + 'partage') {
    ev.respondWith(recevoirPartage(ev.request));
    return;
  }
  if (ev.request.method !== 'GET') return;

  // Cache seulement : un fichier absent rend la page d'accueil pour une
  // navigation, et une erreur pour tout autre fichier.
  ev.respondWith(caches.open(CACHE).then((c) => c.match(ev.request, { ignoreSearch: true }).then((r) => {
    if (r) return r;
    if (ev.request.mode === 'navigate') {
      return c.match('./index.html').then((idx) => idx || Response.error());
    }
    return Response.error();
  })));
});

/* ------------------------------ Partage ------------------------------ */

function hex(octets) {
  return Array.from(octets, (x) => x.toString(16).padStart(2, '0')).join('');
}

function nouvelIdPartage() {
  return 'partage-' + new Date().toISOString() + '-' + hex(crypto.getRandomValues(new Uint8Array(4)));
}

function motifDeRefus(fichier) {
  const nom = (fichier.name || '').toLowerCase();
  const type = (fichier.type || '').split(';')[0].trim().toLowerCase();
  if (fichier.size > TAILLE_MAX) return 'plus de 1 Mio';
  if (TYPES_ACCEPTES.includes(type)) return '';
  if (EXTENSIONS_ACCEPTEES.some((e) => nom.endsWith(e))) return '';
  return 'type hors de la liste (text/plain, .txt)';
}

/* image, audio ou autre : tout ce qu'on garde du type d'un fichier refusé. */
function typeGeneral(type) {
  const t = String(type || '').toLowerCase();
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('audio/')) return 'audio';
  return 'autre';
}

function retour() {
  return Response.redirect(new URL('./?partage=recu#texte-recu', self.registration.scope).href, 303);
}

function partageRefuse(motif, taille, type) {
  return {
    id: nouvelIdPartage(), recu_le: new Date().toISOString(), title: '', text: '', url: '',
    fichiers: [{ nom: '(corps entier)', type: type || '', taille: taille, accepte: false, motif: motif }],
    tronques: [],
  };
}

/* Lit le corps sans dépasser `max` octets ; rend null au-delà, sans rien garder. */
async function lireBorne(requete, max) {
  if (!requete.body) return new Uint8Array(0);
  const lecteur = requete.body.getReader();
  const morceaux = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await lecteur.cancel();
      return null;
    }
    morceaux.push(value);
  }
  const tout = new Uint8Array(total);
  let pos = 0;
  for (const m of morceaux) { tout.set(m, pos); pos += m.byteLength; }
  return tout;
}

async function compterPartages() {
  const db = await ouvrirBase();
  try {
    return await new Promise((ok, ko) => {
      const tx = db.transaction('partages', 'readonly');
      const req = tx.objectStore('partages').getAllKeys();
      tx.oncomplete = () => ok((req.result || []).filter((k) => k !== ID_PLEIN).length);
      tx.onerror = () => ko(tx.error);
      tx.onabort = () => ko(tx.error);
    });
  } finally {
    db.close();
  }
}

async function recevoirPartage(requete) {
  const site = (requete.headers.get('sec-fetch-site') || '').toLowerCase();
  if (SITES_REFUSES.includes(site)) {
    return new Response('Partage refusé : la requête vient d\'une autre page, pas du partage du téléphone.',
      { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  const type = requete.headers.get('content-type') || '';
  const annonce = Number(requete.headers.get('content-length') || '0');
  try {
    if ((await compterPartages()) >= PARTAGES_MAX) {
      // Rien du contenu n'est lu ni gardé ; un seul avis, toujours le même, le dit.
      const avis = partageRefuse(PARTAGES_MAX + ' partages attendent déjà : reprends-les ou abandonne-les avant d\'en recevoir un autre', annonce, type);
      avis.id = ID_PLEIN;
      await ecrirePartage(avis);
      return retour();
    }
    if (annonce > CORPS_MAX) {
      await ecrirePartage(partageRefuse('corps de ' + annonce + ' octets, au-delà de ' + CORPS_MAX + ', refusé sans lecture', annonce, type));
      return retour();
    }
    const octets = await lireBorne(requete, CORPS_MAX);
    if (octets === null) {
      await ecrirePartage(partageRefuse('corps au-delà de ' + CORPS_MAX + ' octets, refusé', CORPS_MAX, type));
      return retour();
    }
    const donnees = await new Response(octets, { headers: { 'Content-Type': type } }).formData();
    const fichiers = [];
    for (const f of donnees.getAll('fichier')) {
      if (typeof f === 'string') continue;
      const motif = motifDeRefus(f);
      if (motif) {
        // Un fichier refusé n'est ni lu ni gardé, pas même son nom ni sa taille :
        // seuls le motif et le type général restent, pour le dire.
        fichiers.push({ type: typeGeneral(f.type), accepte: false, motif: motif });
        continue;
      }
      fichiers.push({ nom: f.name || '(sans nom)', type: f.type || '', taille: f.size, accepte: true, motif: '', contenu: await f.text() });
    }
    const champ = (k) => { const v = donnees.get(k); return typeof v === 'string' ? v.slice(0, CHAMP_MAX) : ''; };
    const tronques = ['title', 'text', 'url'].filter((k) => typeof donnees.get(k) === 'string' && donnees.get(k).length > CHAMP_MAX);
    await ecrirePartage({
      id: nouvelIdPartage(),
      recu_le: new Date().toISOString(),
      title: champ('title'),
      text: champ('text'),
      url: champ('url'),
      fichiers: fichiers,
      tronques: tronques,
    });
  } catch (_) {
    try { await ecrirePartage(partageRefuse('partage illisible, rien n\'est gardé', annonce, type)); } catch (__) { /* rien à garder */ }
  }
  return retour();
}

/* -------------------- IndexedDB, même schéma que la page -------------------- */

function ouvrirBase() {
  return new Promise((ok, ko) => {
    const req = indexedDB.open(BASE_IDB, VERSION_IDB);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const nom of Object.keys(MAGASINS)) {
        if (!db.objectStoreNames.contains(nom)) db.createObjectStore(nom, { keyPath: MAGASINS[nom] });
      }
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => ko(req.error);
  });
}

async function ecrirePartage(partage) {
  const db = await ouvrirBase();
  try {
    await new Promise((ok, ko) => {
      const tx = db.transaction('partages', 'readwrite');
      tx.objectStore('partages').put(partage);
      tx.oncomplete = ok;
      tx.onerror = () => ko(tx.error);
      tx.onabort = () => ko(tx.error);
    });
  } finally {
    db.close();
  }
}
