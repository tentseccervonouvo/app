/*
 * Point d'entrée de la coquille (contrat du lot 1, §9.2 à §9.4) : routeur, barre du bas,
 * bandeau, feuille État, annonces et démarrage.
 *
 * Aucun fetch ni IndexedDB ici : tout passe par le noyau (js/noyau/). Aucun HTML n'est
 * produit à partir d'une chaîne : les nœuds se fabriquent par dom.el et textContent.
 */

import * as config from './noyau/config.js';
import * as dom from './noyau/dom.js';
import * as stockage from './noyau/stockage.js';
import * as coffre from './noyau/coffre.js';
import * as file from './noyau/file.js';
import * as etat from './noyau/etat.js';
import * as envoi from './noyau/envoi.js';
import * as commun from './ecrans/commun.js';
import * as aujourdhui from './ecrans/aujourdhui.js';
import * as inbox from './ecrans/inbox.js';
import * as taches from './ecrans/taches.js';
import * as agir from './ecrans/agir.js';
import * as decisions from './ecrans/decisions.js';
import * as calendrier from './ecrans/calendrier.js';
import * as capture from './ecrans/capture.js';
import * as texteRecu from './ecrans/texte-recu.js';
import * as feuilleEtat from './ecrans/etat.js';
import * as reglages from './ecrans/reglages.js';

// Les écrans, par fragment d'adresse (§9.4 ; Agir : contrat du lot 3, §6.3). Agir, Décisions
// et Calendrier s'ouvrent par le menu ⋮.
const ECRANS = {
  aujourdhui: { module: aujourdhui, titre: 'Aujourd\'hui' },
  inbox: { module: inbox, titre: 'Inbox' },
  taches: { module: taches, titre: 'Actions' },
  agir: { module: agir, titre: 'Agir' },
  decisions: { module: decisions, titre: 'Décisions' },
  calendrier: { module: calendrier, titre: 'Calendrier' },
  capture: { module: capture, titre: 'Capturer' },
  'texte-recu': { module: texteRecu, titre: 'Texte reçu' },
  reglages: { module: reglages, titre: 'Réglages' },
};
const DEFAUT = 'aujourdhui';

const vie = {
  coffre: 'vide',
  enLigne: navigator.onLine,
  nom: null,
  params: null,
  entrees: [],
  arret: null,
  suspendue: null,
  arretsVus: new Set(),
  luLe: null,            // heure de la dernière lecture de l'état, gardée en clair (§9.5)
  retour: null,          // l'écran demandé avant d'aller déverrouiller
  nbPartages: 0,         // partages reçus pas encore repris
  derniereAction: Date.now(),
  empreinte: null,       // la demande d'empreinte en cours, une seule à la fois
  empreinteFinie: null,  // l'heure où la dernière s'est terminée
  branche: false,
  feuilleOuverte: false,
  erreur: null,
  seq: 0,
};

const $ = (id) => document.getElementById(id);

const ctx = {
  etat,
  file,
  coffre,
  naviguer,
  annoncer,
  // Extensions propres au lot d : l'état du coffre, lu au noyau à chaque appel, l'heure de
  // la dernière lecture (seule chose qu'un écran montre app verrouillée), et la feuille État.
  verrouille: () => !coffre.estOuvert(),
  etatCoffre: () => vie.coffre,
  luLe: () => vie.luLe,
  enLigne: () => vie.enLigne,
  nbPartages: () => vie.nbPartages,
  majPartages: () => majPartages(),
  apresDeverrouillage: () => apresDeverrouillage(),
  demanderEmpreinte: () => demanderEmpreinte(),
  params: () => vie.params,
  entete,
  ouvrirFeuille,
  fermerFeuille,
  relire: () => chargerEtat(true),
};

/* ------------------------------ Annonces (L1-16) ------------------------------ */

// Les annonces s'empilent dans #annonce (commun.annoncerDans) : une nouvelle annonce
// n'efface pas l'« Annuler » d'une précédente tant que son délai court.
function annoncer(texte, options = {}) {
  commun.annoncerDans($('annonce'), texte, options, annoncer);
}

/* Après un rechargement, chaque geste encore dans son délai retrouve son « Annuler » (L1-16). */
function reprendreAnnulables() {
  const c = (etat.courant && etat.courant()) || {};
  for (const e of commun.annoncesAReprendre(vie.entrees, Date.now())) {
    annoncer(commun.texteAnnonceReprise(e, c.etat), {
      annuler: () => commun.annulerGeste(ctx, e.id),
      jusqua: commun.instant(e.pas_avant),
    });
  }
}

/* ------------------------------ En-tête et menu ⋮ ------------------------------ */

/* Ce qu'un écran pose en tête à la place du titre ; null rend le titre. */
function entete(noeud) {
  const zone = $('entete');
  dom.vider(zone);
  if (noeud) zone.appendChild(noeud);
  zone.hidden = !noeud;
  $('lu').hidden = !!noeud;
  $('titre').classList.toggle('hors-ecran', !!noeud);
}

/* Le titre de l'écran ; Aujourd'hui porte la date du téléphone, relue à chaque lecture. */
function majTitre() {
  if (!vie.nom) return;
  dom.texte($('titre'), vie.nom === 'aujourdhui' ? commun.dateCourte(commun.jourLocal()) : ECRANS[vie.nom].titre);
}

function ouvrirMenu(ouvert) {
  $('menu').hidden = !ouvert;
  $('plus').setAttribute('aria-expanded', String(ouvert));
}

/* -------------------------------- Routeur -------------------------------- */

function nomCourant() {
  const nom = location.hash.replace(/^#/, '');
  return Object.prototype.hasOwnProperty.call(ECRANS, nom) ? nom : DEFAUT;
}

function naviguer(nom, params) {
  vie.params = params || null;
  const cible = Object.prototype.hasOwnProperty.call(ECRANS, nom) ? nom : DEFAUT;
  // Aller déverrouiller garde l'écran demandé, pour y revenir ensuite.
  if (cible === 'reglages' && vie.nom && vie.nom !== 'reglages' && !coffre.estOuvert()) vie.retour = vie.nom;
  if (location.hash === '#' + cible) afficher();
  else location.hash = '#' + cible;
  // « Déverrouiller », touché sur un autre écran, demande l'empreinte aussitôt.
  if (cible === 'reglages' && vie.nom !== 'reglages' && vie.coffre === 'verrouille') demanderEmpreinte();
}

async function afficher() {
  const nom = nomCourant();
  const seq = ++vie.seq;
  const ancien = vie.nom ? ECRANS[vie.nom].module : null;
  if (ancien && typeof ancien.demonter === 'function') {
    try { ancien.demonter(); } catch (err) { /* un écran qui se démonte mal n'empêche pas le suivant */ }
  }
  commun.fermerFeuillesBas();
  ouvrirMenu(false);
  entete(null);
  const def = ECRANS[nom];
  vie.nom = nom;
  const main = $('ecran');
  dom.vider(main);
  const hote = commun.n('div', 'hote');
  main.appendChild(hote);
  majTitre();
  document.title = def.titre;
  for (const b of $('barre').querySelectorAll('[data-aller]')) {
    if (b.dataset.aller === nom) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  // Un écran du menu marque ⋮ dans la barre.
  if (['agir', 'decisions', 'calendrier'].includes(nom)) $('plus').setAttribute('aria-current', 'true');
  else $('plus').removeAttribute('aria-current');
  window.scrollTo(0, 0);
  majPartages();
  try {
    await def.module.monter(hote, ctx);
  } catch (err) {
    if (seq === vie.seq) hote.appendChild(commun.n('p', 'erreur', 'Écran indisponible : ' + commun.messageErreur(err)));
  }
}

function prevenirEcran(crochet) {
  const def = vie.nom ? ECRANS[vie.nom] : null;
  if (def && typeof def.module[crochet] === 'function') {
    try { def.module[crochet](); } catch (err) { /* l'écran se remettra à jour à son prochain affichage */ }
  }
}

/* ------------------------------ Partages reçus ------------------------------ */

// Le nombre de partages qui attendent : un signal dans le bandeau tant qu'il en reste.
async function majPartages() {
  let n = 0;
  try { n = (await texteRecu.partagesEnAttente()).length; } catch (err) { n = 0; }
  const avant = vie.nbPartages;
  vie.nbPartages = n;
  majBandeau();
  if (avant !== n) prevenirEcran('surPartages');
}

/* Après la phrase de passe ou l'empreinte : les partages en attente d'abord, sinon l'écran demandé. */
async function apresDeverrouillage() {
  await majPartages();
  const nom = commun.ecranApresDeverrouillage(vie.retour, vie.nbPartages, Object.keys(ECRANS));
  vie.retour = null;
  vie.params = null;
  // L'écran prend la place du déverrouillage : le bouton retour n'y ramène pas.
  history.replaceState(null, '', location.pathname + '#' + nom);
  await afficher();
}

/* ------------------------------ Empreinte d'office ------------------------------ */

/* Rend true si l'empreinte a ouvert le coffre. Un second appel rejoint la demande en cours. */
function demanderEmpreinte() {
  if (!vie.empreinte) {
    vie.empreinte = (async () => {
      let ok = false;
      try { ok = await coffre.ouvrirParEmpreinte(); } catch (err) { ok = false; }
      vie.empreinteFinie = Date.now();
      vie.empreinte = null;
      if (ok) await apresDeverrouillage();
      else prevenirEcran('surEmpreinteRefusee');
      return ok;
    })();
  }
  return vie.empreinte;
}

/* Chrome refuse WebAuthn à une page qui n'a pas encore le focus, au lancement par exemple. */
function attendreFocus() {
  if (document.hasFocus()) return Promise.resolve();
  return new Promise((suite) => {
    const fin = () => {
      window.removeEventListener('focus', fin);
      clearTimeout(limite);
      suite();
    };
    const limite = setTimeout(fin, 1500);
    window.addEventListener('focus', fin);
  });
}

/* À l'ouverture de l'app et à son retour au premier plan, coffre verrouillé. */
async function proposerEmpreinte() {
  if (vie.coffre !== 'verrouille' || vie.empreinte) return;
  if (!commun.empreinteAProposer(vie.empreinteFinie, Date.now())) return;
  await attendreFocus();
  if (vie.coffre !== 'verrouille' || document.visibilityState === 'hidden') return;
  if (vie.nom === 'reglages') demanderEmpreinte();
  else naviguer('reglages');
}

/* ------------------------------ Feuille État ------------------------------ */

async function monterFeuille() {
  const f = $('feuille');
  try { feuilleEtat.demonter(); } catch (err) { /* rien à défaire */ }
  dom.vider(f);
  try {
    await feuilleEtat.monter(f, ctx);
  } catch (err) {
    f.appendChild(commun.n('p', 'erreur', 'État indisponible : ' + commun.messageErreur(err)));
  }
}

function ouvrirFeuille() {
  vie.feuilleOuverte = true;
  $('voile').hidden = false;
  $('feuille').hidden = false;
  monterFeuille();
}

function fermerFeuille() {
  if (!vie.feuilleOuverte) return;
  vie.feuilleOuverte = false;
  try { feuilleEtat.demonter(); } catch (err) { /* rien à défaire */ }
  dom.vider($('feuille'));
  $('feuille').hidden = true;
  $('voile').hidden = true;
  $('pastille').focus();
}

/* ------------------------------ Bandeau (L1-17) ------------------------------ */

function majBandeau() {
  const c = (etat.courant && etat.courant()) || {};
  if (c.lu_le) vie.luLe = c.lu_le;
  const nbEnFile = vie.entrees.filter((e) => e.etat === 'en_file').length;
  const nbEnvoyes = vie.entrees.filter((e) => e.etat === 'envoye').length;
  const zone = $('bandeau-texte');
  dom.vider(zone);
  const dit = commun.texteBandeau({
    luLe: vie.luLe, enLigne: vie.enLigne, coffre: vie.coffre, nbEnFile, nbEnvoyes, erreur: vie.erreur,
  });
  // L'heure de lecture seule tient à côté du titre ; le bandeau ne s'ouvre que pour dire plus.
  const routine = commun.bandeauRoutinier(dit);
  dom.texte($('lu'), routine ? dit : '');
  if (!routine) zone.appendChild(commun.n('span', '', dit));
  majTitre();
  if (vie.coffre === 'verrouille' && vie.nom !== 'reglages') {
    zone.appendChild(commun.bouton('Déverrouiller', 'primary', () => naviguer('reglages')));
  }
  const signal = commun.texteSignalPartages(vie.nbPartages);
  if (signal && vie.nom !== 'texte-recu') {
    zone.appendChild(commun.bouton(signal, 'primary', () => naviguer('texte-recu')));
  }
  if (vie.arret) {
    zone.appendChild(commun.bouton('File arrêtée : voir', 'danger', () => ouvrirFeuille()));
  } else if (vie.suspendue) {
    zone.appendChild(commun.bouton('Envoi suspendu : voir', 'danger', () => ouvrirFeuille()));
  }
  zone.hidden = !zone.firstChild;
  dom.texte($('pastille-texte'), commun.textePastille({
    luLe: vie.luLe, enLigne: vie.enLigne, coffre: vie.coffre, nbAttente: nbEnFile + nbEnvoyes,
  }));
  document.body.classList.toggle('hors-ligne', !vie.enLigne);
  document.body.classList.toggle('verrouille', vie.coffre === 'verrouille');
  document.body.classList.toggle('arret', !!vie.arret);

  // Entrée et Sortie ensemble ; Sortie compte 0 tant que le Mac ne l'écrit pas.
  const attente = (c.etat && c.etat.attente ? Number(c.etat.attente.entree) || 0 : 0) + commun.attenteSortie(c.etat);
  const badge = $('badge-inbox');
  dom.texte(badge, attente ? String(attente) : '');
  badge.hidden = !attente;
}

/* ------------------------------ État et file ------------------------------ */

async function chargerEtat(reseau) {
  try {
    const r = await etat.charger({ reseau: !!reseau && coffre.estOuvert() });
    // App verrouillée, charger rend `etat: null` et l'heure de la dernière lecture.
    if (r && r.lu_le) vie.luLe = r.lu_le;
    vie.erreur = r && r.erreur && coffre.estOuvert() ? r.erreur : null;
  } catch (err) {
    vie.erreur = commun.messageErreur(err);
  }
  // Les écrans suivent etat.surChangement ; seul le bandeau dit ici l'erreur de lecture.
  majBandeau();
}

function surEtat() {
  majBandeau();
  prevenirEcran('surEtat');
  if (vie.feuilleOuverte) monterFeuille();
}

async function rafraichirFile() {
  try {
    vie.entrees = (await file.entrees()) || [];
    vie.arret = (await file.arret()) || null;
    vie.suspendue = (await file.fileSuspendue()) || null;
  } catch (err) {
    vie.entrees = [];
  }
  // L'arrêt de la file n'est annoncé qu'une fois par arrêt (E8) ; la feuille État le garde.
  if (vie.arret) {
    const cle = String(vie.arret.depuis || '') + '|' + String(vie.arret.message || '');
    if (!vie.arretsVus.has(cle)) {
      vie.arretsVus.add(cle);
      annoncer(String(vie.arret.message || 'La file est arrêtée.'));
    }
  }
  majBandeau();
  prevenirEcran('surFile');
  if (vie.feuilleOuverte) monterFeuille();
}

function brancherFile() {
  if (vie.branche) return;
  vie.branche = true;
  file.brancher();
  envoi.brancher(file);
}

/* L'état du coffre après un changement, sans attendre : le noyau le dit à l'instant. */
function coffreApres(info) {
  if (coffre.estOuvert()) return 'ouvert';
  return info && info.raison === 'oublie' ? 'vide' : 'verrouille';
}

/*
 * Au verrouillage (ou à l'oubli) : les feuilles se ferment, l'écran se remonte et n'affiche
 * plus que « verrouillée » et l'heure de la dernière lecture. Au déverrouillage : l'état
 * gardé se relit, puis le vault ; l'écran se remonte, sauf Réglages qui mène lui-même la
 * suite (Continuer, empreinte).
 */
async function surCoffre(info) {
  const avant = vie.coffre;
  vie.coffre = coffreApres(info);
  if (avant === 'ouvert' && vie.coffre !== 'ouvert') {
    fermerFeuille();
    commun.fermerFeuillesBas();
    if (vie.coffre === 'vide') vie.luLe = null;
    vie.erreur = null;
    await rafraichirFile();
    await afficher();
    return;
  }
  if (avant !== 'ouvert' && vie.coffre === 'ouvert') {
    vie.derniereAction = Date.now();
    brancherFile();
    await chargerEtat(false);
    await rafraichirFile();
    if (vie.nom !== 'reglages') await afficher();
    await chargerEtat(true);
    file.envoyer('deverrouillage').catch(() => {});
    return;
  }
  majBandeau();
  prevenirEcran('surCoffre');
  if (vie.feuilleOuverte) monterFeuille();
}

/* Verrou d'inactivité (§9.4) : VERROU_INACTIVITE_MS sans interaction, que l'app soit au
   premier plan ou en arrière-plan. Rend true si le coffre vient d'être refermé. */
function verifierInactivite() {
  if (!coffre.estOuvert()) return false;
  if (!commun.inactif(vie.derniereAction, Date.now(), config.VERROU_INACTIVITE_MS)) return false;
  coffre.verrouiller();
  return true;
}

function marquerActivite() {
  vie.derniereAction = Date.now();
}

/* ------------------------------ Démarrage (§9.4) ------------------------------ */

function evenements() {
  window.addEventListener('hashchange', afficher);
  for (const b of $('barre').querySelectorAll('[data-aller]')) {
    b.addEventListener('click', () => {
      // Capturer, touché pendant une capture, garde la saisie en cours à l'écran.
      if (b.dataset.aller === 'capture' && vie.nom === 'capture') return;
      ouvrirMenu(false);
      naviguer(b.dataset.aller);
    });
  }
  $('plus').addEventListener('click', () => ouvrirMenu($('menu').hidden));
  // Un toucher ailleurs referme le menu ; le bouton ⋮ a déjà le sien.
  document.addEventListener('click', (ev) => {
    if (!$('menu').hidden && !$('menu').contains(ev.target) && !$('plus').contains(ev.target)) ouvrirMenu(false);
  });
  $('pastille').addEventListener('click', ouvrirFeuille);
  $('voile').addEventListener('click', fermerFeuille);
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (vie.feuilleOuverte) fermerFeuille();
    if (!$('menu').hidden) {
      ouvrirMenu(false);
      $('plus').focus();
    }
  });
  window.addEventListener('online', () => {
    vie.enLigne = true;
    majBandeau();
    if (coffre.estOuvert()) chargerEtat(true);
  });
  window.addEventListener('offline', () => {
    vie.enLigne = false;
    majBandeau();
  });
  // Verrou d'inactivité (§9.4, proposé) : compté depuis la dernière interaction, au
  // premier plan comme en arrière-plan. Au retour au premier plan, le délai se vérifie
  // avant tout, puis l'état se relit (L1-17). L'envoi de la file au retour au premier
  // plan est le travail de file.brancher().
  for (const type of ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart']) {
    document.addEventListener(type, marquerActivite, { capture: true, passive: true });
  }
  setInterval(verifierInactivite, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') return;
    verifierInactivite(); // s'il referme, coffre.surChangement remonte l'écran
    if (coffre.estOuvert()) chargerEtat(true);
    else proposerEmpreinte();
  });
}

async function demarrer() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  }
  evenements();

  try {
    await stockage.ouvrir();
  } catch (err) {
    dom.texte($('bandeau-texte'), 'Stockage du téléphone indisponible : ' + commun.messageErreur(err));
    return;
  }

  // Un partage recharge l'app sur ./?partage=recu#texte-recu (§9.6) : l'adresse est
  // nettoyée, le texte reçu attend dans le magasin des partages.
  const recu = new URLSearchParams(location.search).get('partage') === 'recu';
  if (recu) history.replaceState(null, '', location.pathname + '#texte-recu');

  try { vie.coffre = await coffre.etat(); } catch (err) { vie.coffre = 'vide'; }
  coffre.surChangement((info) => { surCoffre(info); });
  etat.surChangement(() => { surEtat(); });
  file.surChangement(() => { rafraichirFile(); });
  envoi.surChangement(() => { if (vie.feuilleOuverte) monterFeuille(); });

  if (vie.coffre === 'vide' && !recu) {
    history.replaceState(null, '', location.pathname + '#reglages');
  } else if (vie.coffre === 'verrouille') {
    // Le déverrouillage d'abord ; l'écran demandé, ou le texte reçu, vient ensuite.
    vie.retour = nomCourant();
    history.replaceState(null, '', location.pathname + '#reglages');
  } else if (!location.hash) {
    history.replaceState(null, '', location.pathname + '#' + DEFAUT);
  }

  await chargerEtat(vie.coffre === 'ouvert');
  await rafraichirFile();
  if (typeof file.purger === 'function') file.purger().catch(() => {});
  await afficher();
  reprendreAnnulables();

  if (vie.coffre === 'ouvert') {
    brancherFile();
    file.envoyer('ouverture').catch(() => {});
  } else {
    await proposerEmpreinte();
  }
}

demarrer();
