/*
 * Écran Inbox (L3-08 ; contrat du lot 3, §6.3) : trois onglets, Entrée (ce que tu captures,
 * et les dossiers que l'IA propose pour le ranger), Sortie (ce que l'IA rend d'autre) et
 * Poerava (ce que la boîte Poerava a produit, à part comme au board, 2026-12-18). Cet
 * écran ne tient que les onglets ; chacun garde son module. L'onglet Entrée monte aussi
 * celui de Sortie, réduit aux classements : la carte et ses gestes sont les mêmes.
 * Le dernier onglet ouvert revient tant que l'app reste ouverte.
 * Sous chaque onglet, des sous-onglets dès que deux groupes ont du contenu (2026-12-18) :
 * Captures et Dossiers sous Entrée (ici), À valider, À lire, Sur le Mac, À refaire sous
 * Sortie (sortie.js). Chaque sous-onglet n'affiche que son groupe : plus rien à faire défiler
 * d'un groupe à l'autre.
 */

import * as commun from './commun.js';
import * as entree from './entree.js';
import * as sortie from './sortie.js';

const { n } = commun;
const MODULES = { entree, sortie };
// Les onglets : Poerava monte le module de Sortie, réduit aux mails de la boîte Poerava.
const ONGLETS = ['entree', 'sortie', 'poerava'];

let hote = null;
let contexte = null;
let actif = 'entree';
let sousActif = 'captures'; // le sous-onglet d'Entrée ; il revient tant que l'app reste ouverte
let signature = '';    // les sous-onglets d'Entrée montés : un changement les remonte
let monte = false;     // vrai quand les onglets sont affichés

/* Le nombre d'éléments à valider, tel que l'état le porte. */
function choix(etat) {
  const nbEntree = commun.attenteEntree(etat);
  const nbSortie = commun.attenteSortie(etat);
  const nbPoerava = commun.attentePoerava(etat);
  return [
    { cle: 'entree', libelle: 'Entrée · ' + nbEntree },
    { cle: 'sortie', libelle: 'Sortie · ' + nbSortie },
    { cle: 'poerava', libelle: 'Poerava · ' + nbPoerava },
  ];
}

/* Les sous-onglets d'Entrée : tes captures, et les dossiers que l'IA propose. */
function choixEntree(etat) {
  const groupes = [
    { cle: 'captures', libelle: 'Captures', nombre: ((etat && etat.entree) || []).length },
    { cle: 'dossiers', libelle: 'Dossiers', nombre: commun.sortiesDe(etat).filter((x) => commun.estClassement(x) && !commun.estPoerava(x)).length },
  ];
  return commun.choixSousOnglet(groupes, sousActif);
}

function signatureDe(etat) {
  if (actif !== 'entree') return '';
  const c = choixEntree(etat);
  return c.actif ? c.visibles.map((g) => g.cle).join(',') + ':' + c.actif : '';
}

function rendreOnglets() {
  const barre = hote.firstChild;
  while (barre.firstChild) barre.removeChild(barre.firstChild);
  const etat = (contexte.etat.courant() || {}).etat;
  barre.appendChild(commun.onglets('Inbox', choix(etat), actif, (cle) => {
    if (cle !== actif) {
      actif = cle;
      return monterOnglet();
    }
    return undefined;
  }));
}

async function monterOnglet() {
  for (const m of Object.values(MODULES)) m.demonter();
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  hote.appendChild(n('div', ''));
  rendreOnglets();
  const corps = n('div', '');
  hote.appendChild(corps);
  monte = true;
  signature = signatureDe((contexte.etat.courant() || {}).etat);
  if (actif === 'sortie' || actif === 'poerava') {
    await sortie.monter(corps, contexte, { poerava: actif === 'poerava' });
    return;
  }
  const etat = (contexte.etat.courant() || {}).etat;
  const choix = choixEntree(etat);
  if (choix.actif) {
    sousActif = choix.actif;
    corps.appendChild(commun.sousOnglets('Entrée', choix.visibles, sousActif, (cle) => {
      if (cle === sousActif) return undefined;
      sousActif = cle;
      return monterOnglet();
    }));
  }
  const captures = n('div', '');
  const classements = n('div', '');
  if (!choix.actif || sousActif === 'captures') corps.appendChild(captures);
  if (!choix.actif || sousActif === 'dossiers') corps.appendChild(classements);
  const ctx = contexte;
  if (captures.parentNode) await entree.monter(captures, ctx);
  // L'onglet a pu changer, ou l'écran se fermer, pendant la lecture de la file.
  if (contexte !== ctx || corps.parentNode !== hote) return;
  if (classements.parentNode === corps) await sortie.monter(classements, ctx, { classements: true });
}

export async function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  monte = false;
  // App verrouillée : ni onglet ni compteur.
  if (ctx.verrouille()) {
    commun.vueVerrouillee(conteneur, ctx);
    return;
  }
  const p = ctx.params ? ctx.params() : null;
  if (p && ONGLETS.includes(p.onglet)) actif = p.onglet;
  await monterOnglet();
}

export function demonter() {
  for (const m of Object.values(MODULES)) m.demonter();
  hote = null;
  contexte = null;
}

function suivre(crochet) {
  if (!hote) return;
  if (contexte.verrouille()) {
    for (const m of Object.values(MODULES)) m.demonter();
    while (hote.firstChild) hote.removeChild(hote.firstChild);
    monte = false;
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  // L'app remonte l'écran au déverrouillage : ici, seul un onglet déjà monté se met à jour.
  if (!monte) return;
  // Un sous-onglet d'Entrée qui apparaît ou se vide remonte l'onglet, sauf sous une saisie.
  if (signatureDe((contexte.etat.courant() || {}).etat) !== signature && !entree.occupe() && !sortie.occupe()) {
    monterOnglet();
    return;
  }
  rendreOnglets();
  if (actif === 'entree') entree[crochet]();
  sortie[crochet]();
}

export function surEtat() {
  suivre('surEtat');
}

export function surFile() {
  suivre('surFile');
}

export function surCoffre() {
  suivre('surCoffre');
}
