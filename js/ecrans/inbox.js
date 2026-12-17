/*
 * Écran Inbox (L3-08 ; contrat du lot 3, §6.3) : deux onglets, Entrée (ce que tu captures,
 * et les dossiers que l'IA propose pour le ranger) et Sortie (ce que l'IA rend d'autre). Cet
 * écran ne tient que les onglets ; chacun garde son module. L'onglet Entrée monte aussi
 * celui de Sortie, réduit aux classements : la carte et ses gestes sont les mêmes.
 * Le dernier onglet ouvert revient tant que l'app reste ouverte.
 */

import * as commun from './commun.js';
import * as entree from './entree.js';
import * as sortie from './sortie.js';

const { n } = commun;
const MODULES = { entree, sortie };

let hote = null;
let contexte = null;
let actif = 'entree';
let monte = false;     // vrai quand les onglets sont affichés

/* Le nombre d'éléments à valider, tel que l'état le porte. */
function choix(etat) {
  const nbEntree = commun.attenteEntree(etat);
  const nbSortie = commun.attenteSortie(etat);
  return [
    { cle: 'entree', libelle: 'Entrée · ' + nbEntree },
    { cle: 'sortie', libelle: 'Sortie · ' + nbSortie },
  ];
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
  if (actif === 'sortie') {
    await sortie.monter(corps, contexte);
    return;
  }
  const captures = n('div', '');
  const classements = n('div', '');
  corps.appendChild(captures);
  corps.appendChild(classements);
  const ctx = contexte;
  await entree.monter(captures, ctx);
  // L'onglet a pu changer, ou l'écran se fermer, pendant la lecture de la file.
  if (contexte !== ctx || classements.parentNode !== corps || corps.parentNode !== hote) return;
  await sortie.monter(classements, ctx, { classements: true });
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
  if (p && Object.prototype.hasOwnProperty.call(MODULES, p.onglet)) actif = p.onglet;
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
  rendreOnglets();
  MODULES[actif][crochet]();
  if (actif === 'entree') sortie[crochet]();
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
