/*
 * Écran Capture (L1-24, E7, E12 ; contrat §9.4).
 *
 * Titre, détail, et un type choisi avant l'envoi : jamais présélectionné ni deviné.
 * Journal, quand le Mac l'accepte, dépose une demande d'action (contrat du lot 3, §6.3).
 * Général laisse l'IA trier. Aucun micro ; des pièces jointes seulement quand le Mac dit les
 * attendre (`listes.fichiers`, L4-16 partie 5) : elles restent en mémoire jusqu'à l'envoi,
 * puis envoi.js les garde, chiffrées, avant que le geste entre en file. Le formulaire en cours est
 * gardé dans le magasin `brouillons` à chaque saisie et repris à l'ouverture, pour
 * survivre au rechargement que provoque un partage (E7). Il passe par l'interface
 * protégée du coffre (§9.5) : chiffré, lisible et modifiable coffre ouvert seulement.
 * App verrouillée, l'écran n'affiche que « verrouillée » ; le brouillon revient au
 * déverrouillage.
 */

import * as config from '../noyau/config.js';
import * as geste from '../noyau/geste.js';
import * as creneau from '../noyau/creneau.js';
import * as envoi from '../noyau/envoi.js';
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

/* Vrai si le Mac attend des fichiers. Sans ce signal, l'écran n'en propose pas. */
export function fichiersDuMac(etat) {
  return !!(etat && etat.listes && etat.listes.fichiers === true);
}

/* « 340 Ko », « 2,4 Mo ». */
export function tailleLisible(octets) {
  const mo = octets / 1048576;
  return mo >= 1 ? mo.toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(octets / 1024)) + ' Ko';
}

export const AIDE_FICHIERS = 'Les fichiers vont droit au Mac par le Wi-Fi, chiffrés, quand il est allumé. En attendant, ils restent sur ce téléphone, chiffrés aussi.';
export const JOURNAL_SANS_FICHIER = 'Le journal ne prend pas de fichier : retire-les, ou choisis un autre type.';

/* Le mode Journal : un texte, pas un type de capture. Il part par `demander_action`. */
export const JOURNAL = 'journal';
export const AIDE_JOURNAL = 'Journal : le titre est facultatif. Le Mac transmet ton texte, qui devient l\'entrée de journal du jour à son prochain traitement.';

/* Le titre, s'il y en a un, puis le détail : le geste n'a qu'un champ. */
export function texteJournal({ titre, corps }) {
  return [String(titre || '').trim(), String(corps || '').trim()].filter(Boolean).join('\n\n');
}

export function parametresJournal(s) {
  return { action: JOURNAL, texte: texteJournal(s) };
}

/* Ce qui empêche d'envoyer un journal, ou null. */
export function obstacleJournal(s, verrouille) {
  if (verrouille) return 'Déverrouille l\'app pour capturer.';
  const texte = texteJournal(s);
  if (!texte) return 'Écris ton entrée de journal.';
  const nb = [...texte].length;
  if (nb > config.LIMITES.texte_action) return 'Journal trop long : ' + nb + ' caractères, ' + config.LIMITES.texte_action + ' au plus.';
  return null;
}

/*
 * Calendar (L4-16, partie 4) : le créneau se lit dans le détail, s'affiche en entier, et
 * part dans le geste tel qu'il est affiché. Réservé à ce qui se tape ici : l'écran
 * « Texte reçu » n'appelle rien de ce qui suit.
 */
export const CALENDAR = 'meeting';

/* {pose} si le Mac lit un créneau dans une capture, sinon null : une capture Calendar part
   alors sans date, comme avant. */
export function calendarDuMac(etat) {
  const c = etat && etat.listes && etat.listes.calendar;
  return c && typeof c === 'object' ? { pose: c.pose === true } : null;
}

/* Le créneau à montrer pour cette saisie : {debut, fin, phrase, motif, lieu, passe}.
   Une date tapée à la main (`debut`, `fin`) l'emporte sur le détail. */
export function creneauDeSaisie({ corps, debut, fin }, depuis = creneau.maintenant()) {
  let vu = { debut: debut || '', fin: fin || '' };
  if (debut === undefined && fin === undefined) vu = creneau.lire(corps, depuis) || vu;
  else if (!vu.fin) vu.fin = creneau.finParDefaut(vu.debut);
  return {
    debut: vu.debut,
    fin: vu.fin,
    phrase: creneau.dire(vu.debut, vu.fin),
    motif: creneau.controler(vu.debut, vu.fin),
    lieu: creneau.lieu(corps),
    passe: !!vu.debut && vu.debut < depuis,
  };
}

/* Ce qui empêche d'envoyer ce créneau, ou null. */
export function obstacleCalendar(vu, sansDate) {
  if (sansDate || (vu && vu.phrase)) return null;
  if (!vu || !vu.debut) return 'Aucun créneau sûr dans le détail : donne la date et l\'heure, ou choisis « Sans date ».';
  return 'Créneau à corriger : ' + vu.motif + '.';
}

export function parametresCalendar(s, vu, sansDate) {
  const p = parametresCapture(s);
  if (!sansDate) Object.assign(p, { debut: vu.debut, fin: vu.fin });
  return p;
}

/* Les lignes sous le créneau : le lieu repris, l'heure passée, ce que fera le Mac. */
export function suiteCalendar(vu, pose) {
  const l = [];
  if (vu.lieu) l.push('Lieu : ' + vu.lieu + '.');
  if (vu.phrase && vu.passe) l.push('Attention, ce créneau est déjà passé.');
  l.push('Aucun invité.');
  l.push(pose ? 'Le Mac le pose dans l\'agenda à son prochain cycle.' : 'À valider sur le Mac avant d\'entrer dans l\'agenda.');
  return l.join(' ');
}

/* Les textes d'aide de l'écran (L1-24, E12, T19). */
export const AIDES = Object.freeze([
  'Général laisse l\'IA trier. Une capture typée est rangée par script ; une capture Calendar sans créneau attend sa date sur le Mac. Appliquée au prochain cycle du Mac.',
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
  return Object.assign({ titre: String(v.titre || ''), corps: String(v.corps || ''), type: String(v.type || '') }, creneauGarde(v));
}

/* La date tapée à la main, seulement s'il y en a une. */
function creneauGarde(s) {
  const r = {};
  for (const nom of ['debut', 'fin']) if (s[nom]) r[nom] = String(s[nom]);
  return r;
}

/* Garde la saisie, ou retire le brouillon si elle est vide. false si rien n'a pu être écrit
   (coffre fermé) : le formulaire reste à l'écran, seule sa survie à un rechargement manque. */
export async function garderBrouillon(coffre, s) {
  try {
    if (!s.titre && !s.corps && !s.type) await coffre.retirerProtege('brouillons', BROUILLON);
    else await coffre.ecrireProtege('brouillons', BROUILLON, Object.assign({ titre: String(s.titre || ''), corps: String(s.corps || ''), type: String(s.type || '') }, creneauGarde(s)), { maj_le: new Date().toISOString() });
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
let pieces = [];                   // fichiers joints, en mémoire seulement
let ecritures = Promise.resolve(); // les écritures du brouillon, l'une après l'autre

function lireSaisie() {
  const s = { titre: champs.titre.value, corps: champs.corps.value, type: champs.type };
  return champs.calendar && champs.type === CALENDAR ? Object.assign(s, champs.calendar.main) : s;
}

/* Le bloc du créneau, sous les types. null si le Mac ne lit pas encore de créneau. */
function monterCalendar(conteneur, etat, brouillon) {
  const mac = calendarDuMac(etat);
  if (!mac) return null;
  // main : {debut, fin} une fois les champs touchés, sinon null et le détail décide.
  const repris = brouillon && (brouillon.debut || brouillon.fin);
  const c = { pose: mac.pose, main: repris ? { debut: brouillon.debut || '', fin: brouillon.fin || '' } : null, sansDate: false, vu: null };
  c.bloc = n('div', 'carte creneau');
  c.dit = n('p', 'creneau-dit');
  c.dit.setAttribute('role', 'status');
  c.debut = commun.saisie('datetime-local', '', { 'aria-label': 'Début' });
  c.fin = commun.saisie('datetime-local', '', { 'aria-label': 'Fin' });
  c.suite = n('p', 'aide');
  // Une fin que personne n'a tapée suit le début.
  const corriger = (finTapee) => {
    c.main = { debut: c.debut.value, fin: finTapee ? c.fin.value : '' };
    c.sansDate = false;
    majEnvoi();
    garder();
  };
  c.debut.addEventListener('input', () => corriger(!!(c.main && c.main.fin)));
  c.fin.addEventListener('input', () => corriger(true));
  c.sans = commun.bouton('Sans date', 'discret', () => {
    c.sansDate = !c.sansDate;
    majEnvoi();
  });
  c.bloc.appendChild(c.dit);
  c.bloc.appendChild(commun.champ('Début', c.debut));
  c.bloc.appendChild(commun.champ('Fin', c.fin));
  c.bloc.appendChild(c.suite);
  c.bloc.appendChild(c.sans);
  conteneur.appendChild(c.bloc);
  return c;
}

/* Relit le créneau et l'affiche : `vu` est ce qui est à l'écran, et rien d'autre ne part. */
function majCalendar() {
  const c = champs.calendar;
  if (!c) return;
  c.bloc.hidden = champs.type !== CALENDAR;
  if (c.bloc.hidden) return;
  c.vu = creneauDeSaisie(Object.assign({ corps: champs.corps.value }, c.main));
  if (c.debut.value !== c.vu.debut) c.debut.value = c.vu.debut;
  if (c.fin.value !== c.vu.fin) c.fin.value = c.vu.fin;
  const phrase = c.vu.phrase;
  c.dit.textContent = c.sansDate ? 'Sans date : elle attendra sur la page Inbox du Mac.'
    : phrase ? phrase[0].toUpperCase() + phrase.slice(1) + ' (heure de Zurich)' : obstacleCalendar(c.vu, false);
  c.suite.textContent = c.sansDate ? '' : suiteCalendar(c.vu, c.pose);
  c.sans.textContent = c.sansDate ? 'Remettre le créneau' : 'Sans date';
}

function garder() {
  if (!champs || !contexte) return ecritures;
  const s = lireSaisie();
  const coffre = contexte.coffre;
  ecritures = ecritures.then(() => garderBrouillon(coffre, s));
  return ecritures;
}

function obstacle() {
  const s = lireSaisie();
  if (s.type === JOURNAL) return pieces.length ? JOURNAL_SANS_FICHIER : obstacleJournal(s, contexte.verrouille());
  const c = s.type === CALENDAR ? champs.calendar : null;
  return obstacleCapture(s, champs.types, contexte.verrouille()) || (c ? obstacleCalendar(c.vu, c.sansDate) : null);
}

function majEnvoi() {
  if (!champs) return;
  majCalendar();
  const raison = obstacle();
  champs.envoi.disabled = !!raison;
  champs.raison.textContent = raison || '';
  champs.raison.hidden = !raison;
  champs.titre.placeholder = champs.type === JOURNAL ? 'Titre (facultatif)' : 'Quoi ?';
  champs.corps.placeholder = champs.type === JOURNAL ? 'Ton entrée de journal'
    : champs.calendar && champs.type === CALENDAR ? 'Quand ? Par exemple : jeudi 14h' : 'Détail (facultatif)';
  for (const b of champs.boutonsType) b.classList.toggle('on', b.dataset.type === champs.type);
  for (const b of champs.boutonsType) b.setAttribute('aria-pressed', b.dataset.type === champs.type ? 'true' : 'false');
}

/* Le bloc des fichiers, sous le détail. Absent tant que le Mac n'en attend pas. */
function monterFichiers(conteneur, ctx) {
  const choix = commun.saisie('file', '', { accept: 'image/*,audio/*,' + config.EXTENSIONS_FICHIERS.join(','), 'aria-label': 'Joindre des fichiers' });
  choix.multiple = true;
  const lignes = n('ul', 'liste-gestes');
  const dessiner = () => {
    while (lignes.firstChild) lignes.removeChild(lignes.firstChild);
    for (const p of pieces) {
      const li = n('li', 'ligne-fichier');
      li.appendChild(n('span', '', p.nom + ' · ' + tailleLisible(p.taille)));
      const x = commun.bouton('Retirer', 'discret', () => {
        pieces = pieces.filter((q) => q !== p);
        dessiner();
        majEnvoi();
      });
      x.setAttribute('aria-label', 'Retirer ' + p.nom);
      li.appendChild(x);
      lignes.appendChild(li);
    }
  };
  choix.addEventListener('change', async () => {
    for (const f of Array.from(choix.files || [])) {
      try {
        const p = await envoi.preparer(f, pieces);
        if (hote !== conteneur) return; // écran quitté pendant la lecture
        pieces = pieces.concat(p);
      } catch (err) {
        ctx.annoncer('Fichier non joint : ' + commun.messageErreur(err));
      }
    }
    choix.value = '';
    dessiner();
    majEnvoi();
  });
  conteneur.appendChild(commun.champ('Fichiers', choix));
  conteneur.appendChild(lignes);
  dessiner();
}

async function capturer() {
  const s = lireSaisie();
  if (obstacle()) return;
  const jointes = pieces;
  const journal = s.type === JOURNAL;
  const cal = s.type === CALENDAR ? champs.calendar : null;
  const date = cal && !cal.sansDate ? cal.vu : null;
  let g;
  try {
    const p = journal ? parametresJournal(s) : cal ? parametresCalendar(s, cal.vu, cal.sansDate) : parametresCapture(s);
    if (jointes.length) p.fichiers = envoi.annonce(jointes);
    g = geste.construire(journal ? 'demander_action' : 'capturer', p, null);
  } catch (err) {
    contexte.annoncer('Capture refusée ici : ' + commun.messageErreur(err));
    return;
  }
  const suiteFichiers = !jointes.length ? '' : jointes.length === 1 ? ' · 1 fichier partira au Mac par le Wi-Fi' : ' · ' + jointes.length + ' fichiers partiront au Mac par le Wi-Fi';
  const annonce = journal
    ? 'Journal en file · transmis au prochain cycle du Mac'
    : commun.libelleDe(champs.types, s.type) + ' « ' + g.parametres.titre + ' » en file · ' + (date ? date.phrase + ' · ' + (cal.pose ? 'posé au prochain cycle du Mac' : 'à valider sur le Mac') : 'appliquée au prochain cycle du Mac') + suiteFichiers;
  const ctx = contexte;
  let enFile = false;
  champs.envoi.disabled = true; // chiffrer une longue vidéo prend du temps : un seul envoi
  try {
    if (jointes.length) await envoi.garder(g.id, jointes);
    // Si l'annulation retire le geste, la saisie et les fichiers reviennent : rien n'est perdu.
    enFile = await commun.envoyerGeste(ctx, g, annonce,
      async () => {
        await garderBrouillon(ctx.coffre, s);
        pieces = jointes;
        ctx.naviguer('capture');
      });
  } catch (err) {
    ctx.annoncer('Capture non écrite : ' + commun.messageErreur(err));
  }
  // App verrouillée ou écriture refusée : rien n'est parti, la saisie reste à l'écran et
  // dans le brouillon, et les fichiers gardés pour ce geste n'ont plus lieu d'être.
  if (!enFile) {
    if (jointes.length) await envoi.effacer(g.id).catch(() => {});
    majEnvoi();
    return;
  }
  pieces = [];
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
    pieces = [];
    commun.vueVerrouillee(conteneur, ctx);
    return;
  }
  const courant = ctx.etat.courant() || {};
  const types = (courant.etat && courant.etat.listes && courant.etat.listes.types_capture) || [];
  const journal = commun.actionDemandable(courant.etat, JOURNAL);
  const params = typeof ctx.params === 'function' ? ctx.params() : null;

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

  // Les boutons proposés : les types, puis Journal si le Mac accepte la demande.
  const choix = types.map(([slug, libelle]) => [slug, libelle]).concat(journal ? [[JOURNAL, 'Journal']] : []);
  let typeGarde = brouillon && choix.some((p) => p[0] === brouillon.type) ? brouillon.type : '';
  if (journal && params && params.mode === JOURNAL) typeGarde = JOURNAL;
  champs = { titre, corps, type: typeGarde, types, boutonsType: [], envoi: null, raison: null, calendar: null };

  conteneur.appendChild(titre);
  conteneur.appendChild(corps);

  const grille = n('div', 'types');
  grille.setAttribute('role', 'group');
  grille.setAttribute('aria-label', 'Type');
  for (const [slug, libelle] of choix) {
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

  champs.calendar = monterCalendar(conteneur, courant.etat, brouillon);
  const fichiers = fichiersDuMac(courant.etat);
  if (fichiers) monterFichiers(conteneur, ctx);
  else pieces = [];

  const raison = n('p', 'aide');
  champs.raison = raison;
  const envoi = n('div', 'envoi');
  champs.envoi = commun.bouton('Capturer', 'primary', capturer);
  envoi.appendChild(commun.bouton('Fermer', 'discret', () => contexte.naviguer('aujourdhui')));
  envoi.appendChild(champs.envoi);
  conteneur.appendChild(envoi);
  conteneur.appendChild(raison);

  if (journal) conteneur.appendChild(n('p', 'aide', AIDE_JOURNAL));
  // La dernière aide dit qu'aucun fichier ne se joint ici : vraie tant que le Mac n'en attend pas.
  for (const a of fichiers ? AIDES.slice(0, -1).concat(AIDE_FICHIERS) : AIDES) conteneur.appendChild(n('p', 'aide', a));
  if (brouillon && (brouillon.titre || brouillon.corps)) conteneur.appendChild(n('p', 'aide', 'Capture en cours reprise.'));

  titre.addEventListener('input', () => { majEnvoi(); garder(); });
  corps.addEventListener('input', () => {
    const c = champs.calendar;
    if (c && c.main && !c.main.debut && !c.main.fin) c.main = null; // champs vidés : le détail décide à nouveau
    majEnvoi();
    garder();
  });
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
