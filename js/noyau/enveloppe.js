/*
 * L'enveloppe des fichiers envoyés au Mac (L4-16, partie 5 ; scripts/recepteur.py).
 *
 * Fonctions pures, sans import ni stockage ni réseau : la page d'essai E13 reprend ce
 * fichier à l'identique (app/essais/enveloppe.js), pour éprouver ce que l'app fera.
 *
 * « 2CR1 », IV de 12 octets, puis AES-256-GCM (étiquette de 16 octets à la fin). Clair de
 * la demande : longueur de l'en-tête sur 4 octets, en-tête JSON, octets du fichier. Clair de
 * la réponse : JSON seul. Le sens de l'échange est lié par la donnée associée.
 */

export const PORT = 8766;
export const ROUTE = '/depot';
const REPONSE_MAX = 4096;
const MAGIE = new Uint8Array([0x32, 0x43, 0x52, 0x31]);
const AAD_DEMANDE = new TextEncoder().encode('2crvo-envoi-1');
const AAD_REPONSE = new TextEncoder().encode('2crvo-reponse-1');
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function hex(octets) { return Array.from(octets, (x) => x.toString(16).padStart(2, '0')).join(''); }

export async function empreinte(octets) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', octets))); }

/* La clé affichée par le Mac : 32 octets en base32, 52 caractères, espaces et tirets admis. */
export function lireCle(texte) {
  const t = String(texte || '').toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z2-7]{52}$/.test(t)) return null;
  const sortie = new Uint8Array(32);
  let tampon = 0;
  let bits = 0;
  let i = 0;
  for (const c of t) {
    tampon = ((tampon << 5) | ALPHABET.indexOf(c)) & 0xfff;
    bits += 5;
    if (bits >= 8) { bits -= 8; sortie[i] = (tampon >> bits) & 0xff; i += 1; }
  }
  return (tampon & 15) === 0 ? sortie : null; // les quatre bits de fin sont nuls
}

function ipPrivee(h) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/* {origine, espace} pour l'adresse du Mac, ou null. Réseau local seulement. */
export function lireAdresse(texte) {
  let u;
  try { u = new URL(String(texte || '').trim()); } catch (_) { return null; }
  if (u.protocol !== 'http:' || u.username || u.password || u.search || u.hash || u.pathname !== '/' || Number(u.port) !== PORT) return null;
  if (u.hostname === '127.0.0.1') return { origine: u.origin, espace: 'loopback' };
  if (ipPrivee(u.hostname) || /^[a-z0-9-]+\.local$/.test(u.hostname)) return { origine: u.origin, espace: 'local' };
  return null;
}

function cleAes(octets) { return crypto.subtle.importKey('raw', octets, 'AES-GCM', false, ['encrypt', 'decrypt']); }

/* {corps, iv} : l'enveloppe d'une demande. */
export async function sceller(cle, entete, octets) {
  const tete = new TextEncoder().encode(JSON.stringify(entete));
  const clair = new Uint8Array(4 + tete.length + octets.length);
  new DataView(clair.buffer).setUint32(0, tete.length);
  clair.set(tete, 4);
  clair.set(octets, 4 + tete.length);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: AAD_DEMANDE }, await cleAes(cle), clair));
  const corps = new Uint8Array(16 + c.length);
  corps.set(MAGIE, 0);
  corps.set(iv, 4);
  corps.set(c, 16);
  return { corps: corps, iv: iv };
}

/* La réponse du Mac, ou null si elle n'est pas de lui ou répond à une autre demande. */
export async function ouvrirReponse(cle, corps, iv) {
  const o = new Uint8Array(corps);
  if (o.length < 33 || o.length > REPONSE_MAX || MAGIE.some((x, i) => o[i] !== x)) return null;
  try {
    const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: o.slice(4, 16), additionalData: AAD_REPONSE }, await cleAes(cle), o.slice(16));
    const r = JSON.parse(new TextDecoder().decode(clair));
    return r && r.v === 1 && r.iv === hex(iv) ? r : null;
  } catch (_) {
    return null;
  }
}

/* Les options de la requête : jamais de cookie, de référent ni de redirection suivie. */
export function requete(corps, espace) {
  return {
    method: 'POST', body: corps, headers: { 'Content-Type': 'application/octet-stream' },
    mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    targetAddressSpace: espace, signal: AbortSignal.timeout(15000 + Math.ceil(corps.length / 100)),
  };
}

/*
 * Ce qui est revenu du Mac : {issue, reponse}. `reponse` n'existe que si la clé l'authentifie.
 * 403 : la clé ne convient pas. 503 : le Mac n'a pas pu prendre le fichier maintenant.
 */
export async function lireRetour(rep, cle, iv) {
  const r = await ouvrirReponse(cle, await rep.arrayBuffer(), iv);
  if (r) return { issue: 'reponse', reponse: r };
  return { issue: rep.status === 403 ? 'cle' : rep.status === 503 ? 'occupe' : 'inconnu' };
}
