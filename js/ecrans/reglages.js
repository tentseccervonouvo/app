/*
 * Installation, déverrouillage et réglages (L1-32, L1-17, L1-19, G3 ; contrat §9.4, §9.8).
 *
 * Installation : propriétaire et nom du vault et du dépôt des gestes, jetons A et B, phrase
 * de passe deux fois, dates d'expiration notées à la saisie, puis proposition de l'empreinte. Aucun
 * nom de dépôt n'est écrit dans le code : tout est saisi ici et chiffré par le coffre.
 * Déverrouillage : l'empreinte, demandée d'office, puis la phrase de passe. Les champs sont vidés dès qu'ils ont servi.
 * Coffre ouvert : « Ressaisir les jetons » passe par coffre.installer() sans rien vider
 * (état, brouillon, gestes en file et empreinte gardés) ; « Oublier les jetons » est la
 * remise à zéro de coffre.oublier(), proposée coffre ouvert seulement, après avoir dit
 * combien de gestes pas encore partis seront perdus.
 */

import * as config from '../noyau/config.js';
import { icone } from '../noyau/dom.js';
import * as stockage from '../noyau/stockage.js';
import * as envoi from '../noyau/envoi.js';
import * as commun from './commun.js';
import { fichiersDuMac } from './capture.js';

const { n } = commun;

const SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const PHRASE_PURGE = 'Si Chrome a effacé les données de l\'app, ressaisis les jetons ; seuls les gestes qui n\'étaient pas partis sont perdus.';

/* ------------------------------ Fonctions pures ------------------------------ */

function segmentValide(v) {
  return typeof v === 'string' && SEGMENT.test(v) && v !== '.' && v !== '..';
}

/*
 * Les erreurs d'une saisie d'installation, sans jamais recopier une valeur saisie.
 * s : {vaultProprietaire, vaultDepot, gestesProprietaire, gestesDepot, jetonA, jetonB,
 *      pin, pin2, expirationA, expirationB}.
 */
export function erreursInstallation(s) {
  const e = [];
  const noms = [
    ['vaultProprietaire', 'Propriétaire du vault'], ['vaultDepot', 'Nom du vault'],
    ['gestesProprietaire', 'Propriétaire du dépôt des gestes'], ['gestesDepot', 'Nom du dépôt des gestes'],
  ];
  for (const [cle, libelle] of noms) {
    if (!segmentValide(String(s[cle] || '').trim())) e.push(libelle + ' : lettres, chiffres, point, tiret ou souligné.');
  }
  const vault = String(s.vaultProprietaire || '').trim().toLowerCase() + '/' + String(s.vaultDepot || '').trim().toLowerCase();
  const gestes = String(s.gestesProprietaire || '').trim().toLowerCase() + '/' + String(s.gestesDepot || '').trim().toLowerCase();
  if (vault === gestes) e.push('Le vault et le dépôt des gestes sont deux dépôts distincts.');
  const a = String(s.jetonA || '').trim();
  const b = String(s.jetonB || '').trim();
  if (!a) e.push('Jeton A manquant.');
  if (!b) e.push('Jeton B manquant.');
  if ((a && /\s/.test(a)) || (b && /\s/.test(b))) e.push('Un jeton ne contient pas d\'espace.');
  if (a && b && a === b) e.push('Les jetons A et B sont différents : l\'un écrit les gestes, l\'autre lit le vault.');
  const pin = String(s.pin || '');
  const refus = config.refusPhrase(pin);
  if (refus) e.push(refus);
  if (pin !== String(s.pin2 || '')) e.push('Les deux phrases de passe ne sont pas identiques.');
  for (const [cle, libelle] of [['expirationA', 'Expiration du jeton A'], ['expirationB', 'Expiration du jeton B']]) {
    if (s[cle] && !DATE.test(s[cle])) e.push(libelle + ' : date invalide.');
  }
  return e;
}

/* Les arguments de coffre.installer pour une saisie valide. */
export function argumentsInstallation(s) {
  return {
    jetonA: String(s.jetonA).trim(),
    jetonB: String(s.jetonB).trim(),
    depots: {
      vault: { proprietaire: String(s.vaultProprietaire).trim(), depot: String(s.vaultDepot).trim() },
      gestes: { proprietaire: String(s.gestesProprietaire).trim(), depot: String(s.gestesDepot).trim() },
    },
    pin: String(s.pin),
  };
}

/* La mise en garde avant « Oublier les jetons », d'après le nombre de gestes en file. */
export function texteOubli(nbEnFile, nbFichiers = 0) {
  const nb = Number(nbEnFile) || 0;
  const perte = !nb
    ? 'Aucun geste n\'attend de partir.'
    : nb + (nb > 1 ? ' gestes ne sont pas encore partis : ils seront perdus.' : ' geste n\'est pas encore parti : il sera perdu.');
  const fichiers = !nbFichiers ? '' : nbFichiers === 1 ? ' Un fichier n\'est pas arrivé au Mac : sa copie sera perdue.' : ' ' + nbFichiers + ' fichiers ne sont pas arrivés au Mac : leurs copies seront perdues.';
  return perte + fichiers + ' Confirme pour tout effacer sur ce téléphone.';
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let champPhrase = null; // le champ de l'écran de déverrouillage affiché

function secret(placeholder) {
  return commun.saisie('password', '', {
    placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
  });
}

function texteLibre(placeholder) {
  return commun.saisie('text', '', { placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
}

function erreurs(zone, liste) {
  while (zone.firstChild) zone.removeChild(zone.firstChild);
  for (const m of liste) zone.appendChild(n('p', 'erreur', m));
}

async function proposerEmpreinte(zone, ctx) {
  zone.appendChild(n('p', 'aide', 'L\'empreinte peut déverrouiller l\'app à la place de la phrase de passe, si le téléphone le permet. La phrase reste valable : garde-la.'));
  const g = n('div', 'gestes');
  g.appendChild(commun.bouton('Activer l\'empreinte', 'primary', async () => {
    let ok = false;
    try { ok = await ctx.coffre.proposerEmpreinte(); } catch (err) { ok = false; }
    ctx.annoncer(ok ? 'Empreinte activée.' : 'Empreinte indisponible sur ce téléphone : la phrase de passe seule déverrouille.');
  }));
  zone.appendChild(g);
}

/*
 * Le formulaire des jetons. Sans `ressaisie`, c'est l'installation (coffre vide ou
 * fermé). Avec `ressaisie` ({depots, exp}), coffre ouvert : coffre.installer() garde la
 * clé de données, donc l'état, le brouillon, les gestes en file et l'empreinte.
 */
function installation(conteneur, ctx, ressaisie) {
  if (ressaisie) {
    conteneur.appendChild(n('p', 'aide', 'Ressaisie, coffre ouvert : nouveaux jetons, dépôt renommé ou nouvelle phrase de passe. L\'état gardé, la capture en cours et les gestes en file sont conservés. Les deux jetons et la phrase de passe se saisissent à nouveau.'));
  } else {
    conteneur.appendChild(n('p', 'aide', 'Installation. Les noms et les jetons sont chiffrés par ta phrase de passe et ne quittent pas ce téléphone en clair. Aucun nom de dépôt n\'est écrit dans l\'app.'));
  }
  const depots = (ressaisie && ressaisie.depots) || null;
  const exp = (ressaisie && ressaisie.exp) || null;

  conteneur.appendChild(n('div', 'sec', 'Vault (lecture seule)'));
  const vp = texteLibre('propriétaire');
  const vd = texteLibre('nom du dépôt');
  if (depots) {
    vp.value = depots.vault.proprietaire;
    vd.value = depots.vault.depot;
  }
  conteneur.appendChild(commun.champ('Propriétaire du vault', vp));
  conteneur.appendChild(commun.champ('Nom du vault', vd));

  conteneur.appendChild(n('div', 'sec', 'Dépôt des gestes'));
  const gp = texteLibre('propriétaire');
  const gd = texteLibre('nom du dépôt');
  if (depots) {
    gp.value = depots.gestes.proprietaire;
    gd.value = depots.gestes.depot;
  }
  conteneur.appendChild(commun.champ('Propriétaire du dépôt des gestes', gp));
  conteneur.appendChild(commun.champ('Nom du dépôt des gestes', gd));

  conteneur.appendChild(n('div', 'sec', 'Jetons'));
  const ja = secret('écriture, dépôt des gestes seul');
  const jb = secret('lecture, vault seul');
  conteneur.appendChild(commun.champ('Jeton A', ja));
  conteneur.appendChild(commun.champ('Jeton B', jb));
  const lignes = n('div', 'ligne-champs');
  const ea = commun.saisie('date', (exp && exp.a) || '');
  const eb = commun.saisie('date', (exp && exp.b) || '');
  lignes.appendChild(commun.champ('Jeton A expire le', ea));
  lignes.appendChild(commun.champ('Jeton B expire le', eb));
  conteneur.appendChild(lignes);
  conteneur.appendChild(n('p', 'aide', 'Les dates d\'expiration sont celles que tu as choisies sur GitHub ; elles servent seulement à te prévenir.'));

  conteneur.appendChild(n('div', 'sec', 'Phrase de passe'));
  const p1 = secret('ta phrase de passe');
  const p2 = secret('la même, une seconde fois');
  conteneur.appendChild(commun.champ('Phrase de passe', p1));
  conteneur.appendChild(commun.champ('Phrase de passe, une seconde fois', p2));
  // Sous les champs et non dans le champ : l'indication y serait coupée sur un petit téléphone.
  conteneur.appendChild(n('p', 'aide', config.PHRASE_MIN + ' caractères au moins, pas que des chiffres.'));

  const zoneErreurs = n('div', '');
  conteneur.appendChild(zoneErreurs);
  const suite = n('div', '');

  const g = n('div', 'gestes');
  const enregistrer = commun.bouton('Chiffrer et enregistrer', 'primary', async () => {
    const s = {
      vaultProprietaire: vp.value, vaultDepot: vd.value, gestesProprietaire: gp.value, gestesDepot: gd.value,
      jetonA: ja.value, jetonB: jb.value, pin: p1.value, pin2: p2.value, expirationA: ea.value, expirationB: eb.value,
    };
    const liste = erreursInstallation(s);
    erreurs(zoneErreurs, liste);
    if (liste.length) return;
    // Une ressaisie se fait coffre ouvert : refermé entre-temps, installer() ferait une
    // installation neuve et viderait la file. Rien n'est écrit, il faut déverrouiller.
    if (ressaisie && ctx.verrouille()) {
      erreurs(zoneErreurs, ['App verrouillée : déverrouille-la, puis ressaisis.']);
      return;
    }
    try {
      await ctx.coffre.installer(argumentsInstallation(s));
    } catch (err) {
      erreurs(zoneErreurs, ['Installation refusée : ' + commun.messageErreur(err)]);
      return;
    } finally {
      // Les secrets ne restent pas dans les champs, réussite ou non.
      ja.value = '';
      jb.value = '';
      p1.value = '';
      p2.value = '';
    }
    try {
      await stockage.ecrire('reglages', { cle: 'expiration', a: s.expirationA || '', b: s.expirationB || '' });
    } catch (err) { /* les dates ne sont qu'un rappel */ }
    try { await stockage.persister(); } catch (err) { /* résultat lisible dans la feuille État */ }
    try { await ctx.file.leverArret(); } catch (err) { /* aucune file arrêtée */ }
    for (const champ of [vp, vd, gp, gd, ea, eb]) champ.value = '';
    enregistrer.disabled = true;
    if (ressaisie) {
      let suspendue = null;
      try { suspendue = await ctx.file.fileSuspendue(); } catch (err) { suspendue = null; }
      ctx.annoncer(suspendue
        ? 'Jetons ressaisis. Le dépôt des gestes a changé : l\'envoi est suspendu jusqu\'à ta confirmation dans la feuille État.'
        : 'Jetons ressaisis : état, capture en cours et gestes en file sont gardés.');
      ctx.naviguer('reglages');
      return;
    }
    ctx.annoncer('Jetons chiffrés et enregistrés.');
    while (suite.firstChild) suite.removeChild(suite.firstChild);
    await proposerEmpreinte(suite, ctx);
    const fin = n('div', 'gestes');
    fin.appendChild(commun.bouton('Continuer', '', () => ctx.naviguer('aujourdhui')));
    suite.appendChild(fin);
  });
  g.appendChild(enregistrer);
  conteneur.appendChild(g);
  conteneur.appendChild(suite);
  if (!ressaisie) conteneur.appendChild(n('p', 'aide', PHRASE_PURGE));
}

/* Après le déverrouillage : l'app choisit l'écran (textes reçus d'abord, sinon l'écran
   demandé avant de venir ici). */
async function suite(ctx) {
  if (typeof ctx.apresDeverrouillage === 'function') await ctx.apresDeverrouillage();
  else ctx.naviguer('aujourdhui');
}

/*
 * L'app demande l'empreinte elle-même en arrivant ici (app.js, demanderEmpreinte). Refusée,
 * il reste cet écran : la phrase de passe et, à côté, un bouton pour relancer l'empreinte,
 * présent seulement si elle a été activée sur ce téléphone.
 */
function deverrouillage(conteneur, ctx, empreinte) {
  conteneur.appendChild(n('p', 'aide', 'L\'app est verrouillée : rien du vault ne s\'affiche et rien ne part.'));
  const zone = n('div', '');
  const pin = secret('phrase de passe');
  champPhrase = pin;
  const ligne = n('div', 'ligne-phrase');
  ligne.appendChild(commun.champ('Phrase de passe', pin));
  if (empreinte) {
    const b = commun.bouton('', 'bouton-empreinte', async () => {
      erreurs(zone, []);
      if (!(await ctx.demanderEmpreinte())) erreurs(zone, ['Empreinte refusée ou annulée : utilise la phrase de passe.']);
    });
    b.setAttribute('aria-label', 'Déverrouiller par l\'empreinte');
    b.appendChild(icone('icone-empreinte'));
    ligne.appendChild(b);
  }
  conteneur.appendChild(ligne);
  const g2 = n('div', 'gestes');
  const ouvrir = commun.bouton('Déverrouiller', 'primary', async () => {
    const valeur = pin.value;
    pin.value = '';
    let ok = false;
    try { ok = await ctx.coffre.ouvrirParPin(valeur); } catch (err) { ok = false; }
    if (ok) await suite(ctx);
    else erreurs(zone, ['Phrase de passe refusée.']);
  });
  pin.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ouvrir.click(); });
  g2.appendChild(ouvrir);
  conteneur.appendChild(g2);
  conteneur.appendChild(zone);
  conteneur.appendChild(n('p', 'aide', 'Ressaisir ou oublier les jetons se fait app déverrouillée. Phrase de passe oubliée et sans empreinte : effacer les données de l\'app dans Chrome remet ce téléphone à zéro.'));
  conteneur.appendChild(n('p', 'aide', PHRASE_PURGE));
}

/*
 * « Oublier les jetons » : la remise à zéro de coffre.oublier(). Proposée coffre ouvert
 * seulement (déverrouiller d'abord) ; le premier bouton relit la file et dit combien de
 * gestes pas encore partis seront perdus, le second efface.
 */
function oubli(conteneur, ctx) {
  conteneur.appendChild(n('div', 'sec', 'Remise à zéro'));
  conteneur.appendChild(n('p', 'aide', 'Oublier les jetons remet ce téléphone à zéro : coffre, état gardé, notes, capture en cours et gestes pas encore partis sont effacés. Les gestes déjà envoyés sont dans le dépôt et seront appliqués par le Mac. Pour changer de jeton sans rien perdre : « Ressaisir les jetons ».'));
  const avis = n('p', 'erreur');
  avis.hidden = true;
  const g = n('div', 'gestes');
  const confirmer = commun.bouton('Confirmer : tout effacer sur ce téléphone', 'danger', async () => {
    if (ctx.verrouille()) {
      ctx.annoncer('App verrouillée : déverrouille-la avant de remettre ce téléphone à zéro.');
      return;
    }
    try {
      await ctx.coffre.oublier();
    } catch (err) {
      ctx.annoncer('Remise à zéro impossible : ' + commun.messageErreur(err));
      return;
    }
    ctx.annoncer('Téléphone remis à zéro : saisis les jetons.');
  });
  confirmer.hidden = true;
  g.appendChild(commun.bouton('Oublier les jetons', '', async () => {
    if (ctx.verrouille()) {
      ctx.annoncer('App verrouillée : déverrouille-la avant de remettre ce téléphone à zéro.');
      return;
    }
    let entrees = [];
    try { entrees = (await ctx.file.entrees()) || []; } catch (err) { entrees = []; }
    let fichiers = [];
    try { fichiers = await envoi.liste(); } catch (err) { fichiers = []; }
    avis.textContent = texteOubli(entrees.filter((e) => e && e.etat === 'en_file').length, fichiers.filter((f) => f.situation !== 'recu').length);
    avis.hidden = false;
    confirmer.hidden = false;
  }));
  g.appendChild(confirmer);
  conteneur.appendChild(avis);
  conteneur.appendChild(g);
}

/* L'adresse et la clé du Mac (L4-16, partie 5). « Tester » se touche : c'est là que Chrome
   demande l'accès au réseau local. */
async function envoiAuMac(conteneur, ctx) {
  let connue = '';
  try { connue = await envoi.adresse(); } catch (err) { connue = ''; }
  if (hote !== conteneur) return;
  conteneur.appendChild(n('div', 'sec', 'Fichiers vers le Mac'));
  conteneur.appendChild(n('p', 'aide', 'L\'adresse et la clé que le Mac affiche. La clé est chiffrée par le coffre et ne se relit pas ici.'));
  const adresse = texteLibre('adresse affichée par le Mac');
  adresse.value = connue;
  const cle = secret(connue ? 'laisser vide pour garder la clé' : '52 lettres et chiffres');
  conteneur.appendChild(commun.champ('Adresse du Mac', adresse));
  conteneur.appendChild(commun.champ('Clé du Mac', cle));
  const dit = n('p', 'petit', '');
  dit.setAttribute('role', 'status');
  const g = n('div', 'gestes');
  g.appendChild(commun.bouton('Enregistrer', '', async () => {
    const saisie = cle.value;
    cle.value = '';
    try {
      dit.textContent = (await envoi.configurer(adresse.value, saisie))
        || ((await envoi.aRouvrir()) ? 'Enregistré. Ferme l\'app, rouvre-la, puis touche « Tester ».' : 'Adresse et clé enregistrées. Touche « Tester ».');
    } catch (err) {
      dit.textContent = 'Non enregistré : ' + commun.messageErreur(err);
    }
  }));
  g.appendChild(commun.bouton('Tester', '', async () => {
    dit.textContent = 'Essai en cours…';
    try {
      dit.textContent = envoi.ISSUES[await envoi.tester()];
    } catch (err) {
      dit.textContent = 'Essai impossible : ' + commun.messageErreur(err);
    }
  }));
  conteneur.appendChild(g);
  conteneur.appendChild(dit);
}

async function reglages(conteneur, ctx) {
  conteneur.appendChild(n('p', 'aide', 'Jetons chiffrés, coffre ouvert. Il se referme après ' + Math.round(config.VERROU_INACTIVITE_MS / 60000) + ' minutes sans interaction, au premier plan comme en arrière-plan.'));
  const g = n('div', 'gestes');
  // L'app remonte l'écran au verrouillage (coffre.surChangement) : rien d'autre à faire ici.
  g.appendChild(commun.bouton('Verrouiller maintenant', '', () => { ctx.coffre.verrouiller(); }));
  conteneur.appendChild(g);

  conteneur.appendChild(n('div', 'sec', 'Empreinte'));
  await proposerEmpreinte(conteneur, ctx);

  const courant = ctx.etat && ctx.etat.courant ? ctx.etat.courant() : null;
  if (courant && fichiersDuMac(courant.etat)) await envoiAuMac(conteneur, ctx);
  if (hote !== conteneur) return;

  conteneur.appendChild(n('div', 'sec', 'Expiration des jetons'));
  let exp = null;
  try { exp = await stockage.lire('reglages', 'expiration'); } catch (err) { exp = null; }
  if (hote !== conteneur) return;
  const lignes = n('div', 'ligne-champs');
  const ea = commun.saisie('date', (exp && exp.a) || '');
  const eb = commun.saisie('date', (exp && exp.b) || '');
  lignes.appendChild(commun.champ('Jeton A expire le', ea));
  lignes.appendChild(commun.champ('Jeton B expire le', eb));
  conteneur.appendChild(lignes);
  const g2 = n('div', 'gestes');
  g2.appendChild(commun.bouton('Enregistrer les dates', '', async () => {
    if ((ea.value && !DATE.test(ea.value)) || (eb.value && !DATE.test(eb.value))) {
      ctx.annoncer('Date invalide.');
      return;
    }
    try {
      await stockage.ecrire('reglages', { cle: 'expiration', a: ea.value || '', b: eb.value || '' });
      ctx.annoncer('Dates enregistrées.');
    } catch (err) {
      ctx.annoncer('Dates non enregistrées : ' + commun.messageErreur(err));
    }
  }));
  conteneur.appendChild(g2);

  conteneur.appendChild(n('div', 'sec', 'Stockage'));
  const r = n('p', 'petit', '');
  const g3 = n('div', 'gestes');
  g3.appendChild(commun.bouton('Demander le stockage persistant', '', async () => {
    try {
      const res = await stockage.persister();
      r.textContent = res.accorde ? 'Stockage persistant : accordé.' : 'Stockage persistant : refusé par Chrome, les données peuvent être purgées.';
    } catch (err) {
      r.textContent = 'Stockage persistant : non vérifié.';
    }
  }));
  conteneur.appendChild(g3);
  conteneur.appendChild(r);

  conteneur.appendChild(n('div', 'sec', 'Ressaisir les jetons'));
  const zoneRessaisie = n('div', '');
  const g4 = n('div', 'gestes');
  const ouvrirRessaisie = commun.bouton('Ressaisir les jetons', '', async () => {
    let dates = null;
    try { dates = await stockage.lire('reglages', 'expiration'); } catch (err) { dates = null; }
    const depots = ctx.coffre.depots();
    if (!depots) return; // refermé entre-temps : l'écran se remonte en déverrouillage
    ouvrirRessaisie.hidden = true;
    installation(zoneRessaisie, ctx, { depots, exp: dates });
  });
  g4.appendChild(ouvrirRessaisie);
  conteneur.appendChild(g4);
  conteneur.appendChild(zoneRessaisie);

  oubli(conteneur, ctx);
  conteneur.appendChild(n('p', 'aide', PHRASE_PURGE));
}

export async function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  let etat = 'vide';
  try { etat = await ctx.coffre.etat(); } catch (err) { etat = 'vide'; }
  let empreinte = false;
  if (etat === 'verrouille') {
    try { empreinte = await ctx.coffre.empreinteActive(); } catch (err) { empreinte = false; }
  }
  if (hote !== conteneur) return;
  if (etat === 'vide') installation(conteneur, ctx);
  else if (etat === 'verrouille') deverrouillage(conteneur, ctx, empreinte);
  else await reglages(conteneur, ctx);
}

export function demonter() {
  hote = null;
  contexte = null;
  champPhrase = null;
}

/* L'empreinte demandée par l'app n'a pas ouvert : la phrase de passe prend la main. */
export function surEmpreinteRefusee() {
  if (champPhrase) champPhrase.focus();
}

// L'écran suit lui-même le coffre qu'il modifie : un changement venu d'ailleurs (verrou
// après inactivité) le remonte, sauf pendant l'installation, dont la suite (l'empreinte)
// s'affiche dans l'écran même.
export async function surCoffre() {
  if (!hote || !contexte) return;
  let etat = 'vide';
  try { etat = await contexte.coffre.etat(); } catch (err) { etat = 'vide'; }
  if (etat === 'verrouille' && hote) contexte.naviguer('reglages');
}
