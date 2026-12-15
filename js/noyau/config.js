/*
 * Constantes du noyau de la coquille (contrat du lot 1, §9.3).
 *
 * Aucun nom de dépôt, aucun propriétaire, aucun secret ici : ils sont saisis à
 * l'installation et rangés chiffrés dans le coffre (§9.8).
 */

// Égale au nom du cache de sw.js : les deux se changent ensemble à chaque publication.
export const VERSION = 'coquille-2';

export const API = 'https://api.github.com';
export const VERSION_API_GITHUB = '2022-11-28';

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

export const CHEMIN_ETAT = '_index/app-state.json';
export const DOSSIER_GESTES = 'gestes';

export const DELAI_ANNULATION_MS = 5000;
export const ATTENTES_RENVOI_MS = Object.freeze([2000, 4000, 8000]);
export const LIMITES = Object.freeze({ titre: 300, corps: 200000, motif: 2000, attend: 200 });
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
