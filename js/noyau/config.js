/*
 * Constantes du noyau de la coquille (contrat du lot 1, §9.3).
 *
 * Aucun nom de dépôt, aucun propriétaire, aucun secret ici : ils sont saisis à
 * l'installation et rangés chiffrés dans le coffre (§9.8).
 */

// Égale au nom du cache de sw.js : les deux se changent ensemble à chaque publication.
export const VERSION = 'coquille-17';

export const API = 'https://api.github.com';
export const VERSION_API_GITHUB = '2022-11-28';

// Claude (contrat du lot 3, §6.3) : l'app d'abord, la page web en secours, et la page des
// routines pour « Run now ». Ces adresses ne s'ouvrent que par un lien touché (liens.js) :
// l'app n'y envoie aucune requête, et sa CSP ne les connaît pas.
export const CLAUDE_APP = 'claude://code/new';
export const CLAUDE_WEB = 'https://claude.ai/code/new';
export const CLAUDE_ROUTINES = 'https://claude.ai/code/routines';

export const BASE_IDB = 'coquille';
export const VERSION_IDB = 1;

// Magasin IndexedDB vers le nom de sa clé (§9.5). sw.js redéclare la même table.
export const MAGASINS = Object.freeze({
  coffre: 'id',
  reglages: 'cle',
  file: 'id',
  etat: 'cle',
  notes: 'chemin',
  partages: 'id',
  brouillons: 'cle',
});

// Les fichiers d'une capture, en route vers le Mac (L4-16, partie 5). Une base à part : le
// service worker n'en a pas l'usage, et celle de l'app ne change pas de version.
export const BASE_FICHIERS = 'coquille-fichiers';
export const VERSION_FICHIERS = 1;
export const MAGASINS_FICHIERS = Object.freeze(['acces', 'fiches', 'octets']);
// Les bornes de scripts/upload.py, et les formats que le Mac reçoit et sait traiter.
export const LIMITES_FICHIERS = Object.freeze({ nombre: 8, octets: 50 * 1048576, total: 120 * 1048576, nom: 200 });
export const EXTENSIONS_FICHIERS = Object.freeze(['.m4a', '.mp3', '.wav', '.opus', '.jpg', '.jpeg', '.png', '.heic', '.webp',
  '.pdf', '.txt', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx']);

export const CHEMIN_ETAT = '_index/app-state.json';
export const DOSSIER_GESTES = 'gestes';

export const DELAI_ANNULATION_MS = 3000;  // 5000 jusqu'au 2026-12-18 : 3 secondes, comme le board
export const ATTENTES_RENVOI_MS = Object.freeze([2000, 4000, 8000]);
export const LIMITES = Object.freeze({
  titre: 300, corps: 200000, motif: 2000, attend: 200,
  // Contrat du lot 3, §2 : relance d'une sortie, texte d'une action demandée, consigne
  // d'une carte confiée.
  consigne: 2000, texte_action: 20000, consigne_carte: 500,
});
export const FENETRE_LOCALE_JOURS = 14;
export const NOTES_GARDEES = 50;
export const VERROU_INACTIVITE_MS = 900000;

// La phrase de passe du coffre (§9.8) : sa longueur est ce qui résiste à des essais faits
// hors ligne sur une copie du stockage. Une lettre au moins : jamais que des chiffres.
export const PHRASE_MIN = 12;

/* Le motif de refus d'une phrase de passe, ou '' si elle convient. Ne la recopie jamais. */
export function refusPhrase(v) {
  if (typeof v !== 'string' || [...v.trim()].length < PHRASE_MIN) return 'Phrase de passe de ' + PHRASE_MIN + ' caractères au moins.';
  if (!/\p{L}/u.test(v)) return 'La phrase de passe contient au moins une lettre.';
  return '';
}
