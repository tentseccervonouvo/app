/*
 * Écran Capture (L1-24, E7, E12 ; contrat §9.4).
 *
 * Titre, détail, et un type choisi avant l'envoi : jamais présélectionné ni deviné.
 * Général laisse l'IA trier. Aucun micro ni pièce jointe. Le formulaire en cours est
 * gardé dans le magasin `brouillons` à chaque saisie et repris à l'ouverture, pour
 * survivre au rechargement que provoque un partage (E7). Il passe par l'interface
 * protégée du coffre (§9.5) : chiffré, lisible et modifiable coffre ouvert seulement.
 * App verrouillée, l'écran n'affiche que « verrouillée » ; le brouillon revient au
 * déverrouillage.
 */

import * as config from '../noyau/config.js';
import * as geste from '../noyau/geste.js';
import * as commun from './commun.js';

const { n } = commun;
const BROUILLON = 'capture';

/* ------------------------------ Fonctions pures ------------------------------ */

/* Ce qui empêche d'envoyer, ou null. types : `listes.types_capture`. */
export function obstacleCapture({ type, titre }, types, verrouille) {
  if (verrouille) return 'Déverrouille l\'app pour capturer.';
  if (!(types || []).some((p) => p[0] === type)) return 'Choisis un type : il n\'est jamais deviné. Général laisse l\'IA trier.';
  const t = String(titre || '').trim();
  if (!t) return 'Donne un titre.';
  if ([...t].length > config.LIMITES.titre) return 'Titre trop long : ' + config.LIMITES.titre + ' caractères au plus.';
  return null;
}

export function parametresCapture({ type, titre, corps }) {
  const p = { type: type, titre: String(titre || '').trim() };
  if (String(corps || '').trim()) p.corps = String(corps);
  return p;
}

/* Les textes d'aide de l'écran (L1-24, E12, T19). */
export const AIDES = Object.freeze([
  'Général laisse l\'IA trier. Une capture typée est rangée par script ; une réunion sans créneau attend sa date sur le Mac. Appliquée au prochain cycle du Mac.',
  'Note vocale : l\'Enregistreur vocal la transcrit sur le téléphone, puis Partager, Fichier texte, vers cette app. Le texte arrive dans « Texte reçu ».',
  'La dictée du clavier fonctionne dans les champs ci-dessus ; elle passe par le réseau. L\'Enregistreur, lui, transcrit sur le téléphone.',
  'Photos et vocaux entiers : partage Android vers ta boîte dédiée, le Mac les traite. Aucun micro ni pièce jointe ici.',
]);

/* ------------------------- Brouillon, par le coffre (§9.5) ------------------------- */

/* Le brouillon gardé {titre, corps, type}, ou null : absent, ou coffre fermé (CoffreFerme). */
export async function lireBrouillon(coffre) {
  let v;
  try {
    v = await coffre.lireProtege('brouillons', BROUILLON);
  } catch (err) {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  return { titre: String(v.titre || ''), corps: String(v.corps || ''), type: String(v.type || '') };
}

/* Garde la saisie, ou retire le brouillon si elle est vide. false si rien n'a pu être écrit
   (coffre fermé) : le formulaire reste à l'écran, seule sa survie à un rechargement manque. */
export async function garderBrouillon(coffre, s) {
  try {
    if (!s.titre && !s.corps && !s.type) await coffre.retirerProtege('brouillons', BROUILLON);
    else await coffre.ecrireProtege('brouillons', BROUILLON, { titre: String(s.titre || ''), corps: String(s.corps || ''), type: String(s.type || '') }, { maj_le: new Date().toISOString() });
    return true;
  } catch (err) {
    return false;
  }
}

export async function oublierBrouillon(coffre) {
  try {
    await coffre.retirerProtege('brouillons', BROUILLON);
    return true;
  } catch (err) {
    return false;
  }
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let champs = null;
let ecritures = Promise.resolve(); // les écritures du brouillon, l'une après l'autre

function lireSaisie() {
  return { titre: champs.titre.value, corps: champs.corps.value, type: champs.type };
}

function garder() {
  if (!champs || !contexte) return ecritures;
  const s = lireSaisie();
  const coffre = contexte.coffre;
  ecritures = ecritures.then(() => garderBrouillon(coffre, s));
  return ecritures;
}

function majEnvoi() {
  if (!champs) return;
  const types = champs.types;
  const obstacle = obstacleCapture(lireSaisie(), types, contexte.verrouille());
  champs.envoi.disabled = !!obstacle;
  champs.raison.textContent = obstacle || '';
  champs.raison.hidden = !obstacle;
  for (const b of champs.boutonsType) b.classList.toggle('on', b.dataset.type === champs.type);
  for (const b of champs.boutonsType) b.setAttribute('aria-pressed', b.dataset.type === champs.type ? 'true' : 'false');
}

async function capturer() {
  const s = lireSaisie();
  if (obstacleCapture(s, champs.types, contexte.verrouille())) return;
  let g;
  try {
    g = geste.construire('capturer', parametresCapture(s), null);
  } catch (err) {
    contexte.annoncer('Capture refusée ici : ' + commun.messageErreur(err));
    return;
  }
  const libelle = commun.libelleDe(champs.types, s.type);
  const ctx = contexte;
  let enFile = false;
  try {
    // Si l'annulation retire le geste, le texte revient dans le brouillon : rien n'est perdu.
    enFile = await commun.envoyerGeste(ctx, g, libelle + ' « ' + g.parametres.titre + ' » en file · appliquée au prochain cycle du Mac',
      async () => {
        await garderBrouillon(ctx.coffre, s);
        ctx.naviguer('capture');
      });
  } catch (err) {
    ctx.annoncer('Capture non écrite : ' + commun.messageErreur(err));
    return;
  }
  // App verrouillée : rien n'est parti, la saisie reste à l'écran et dans le brouillon.
  if (!enFile) return;
  await ecritures;
  await oublierBrouillon(ctx.coffre);
  champs = null;
  ctx.naviguer('aujourdhui');
}

export async function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  champs = null;
  if (ctx.verrouille()) {
    commun.vueVerrouillee(conteneur, ctx);
    return;
  }
  const courant = ctx.etat.courant() || {};
  const types = (courant.etat && courant.etat.listes && courant.etat.listes.types_capture) || [];

  const brouillon = await lireBrouillon(ctx.coffre);
  if (hote !== conteneur) return;

  const titre = commun.saisie('text', brouillon ? brouillon.titre || '' : '', {
    placeholder: 'Quoi ?', maxlength: String(config.LIMITES.titre), autocomplete: 'off', 'aria-label': 'Titre',
  });
  titre.className = 'titre';
  const corps = document.createElement('textarea');
  corps.placeholder = 'Détail (facultatif)';
  corps.maxLength = config.LIMITES.corps;
  corps.setAttribute('aria-label', 'Détail');
  corps.value = brouillon ? brouillon.corps || '' : '';

  const typeGarde = brouillon && types.some((p) => p[0] === brouillon.type) ? brouillon.type : '';
  champs = { titre, corps, type: typeGarde, types, boutonsType: [], envoi: null, raison: null };

  conteneur.appendChild(titre);
  conteneur.appendChild(corps);

  const grille = n('div', 'types');
  grille.setAttribute('role', 'group');
  grille.setAttribute('aria-label', 'Type');
  for (const [slug, libelle] of types) {
    const b = commun.bouton(libelle, '', () => {
      champs.type = slug;
      majEnvoi();
      garder();
    });
    b.dataset.type = slug;
    champs.boutonsType.push(b);
    grille.appendChild(b);
  }
  conteneur.appendChild(grille);
  if (!types.length) conteneur.appendChild(n('p', 'aide', 'Types indisponibles : aucun état lu sur ce téléphone.'));

  const raison = n('p', 'aide');
  champs.raison = raison;
  const envoi = n('div', 'envoi');
  champs.envoi = commun.bouton('Capturer', 'primary', capturer);
  envoi.appendChild(commun.bouton('Fermer', 'discret', () => contexte.naviguer('aujourdhui')));
  envoi.appendChild(champs.envoi);
  conteneur.appendChild(envoi);
  conteneur.appendChild(raison);

  for (const a of AIDES) conteneur.appendChild(n('p', 'aide', a));
  if (brouillon && (brouillon.titre || brouillon.corps)) conteneur.appendChild(n('p', 'aide', 'Capture en cours reprise.'));

  titre.addEventListener('input', () => { majEnvoi(); garder(); });
  corps.addEventListener('input', () => { garder(); });
  majEnvoi();
  if (!titre.value) titre.focus();
}

export function demonter() {
  hote = null;
  contexte = null;
  champs = null;
}

export function surCoffre() {
  if (champs && contexte) majEnvoi();
}

export function surEtat() {
  /* les types viennent de l'état lu à l'ouverture ; un nouvel état ne touche pas la saisie */
}
