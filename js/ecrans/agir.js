/*
 * Écran Agir (L3-20, L3-23 ; contrat du lot 3, §6.3) : deux onglets.
 *
 * Chat ouvre une session Claude Code sur le vault, sans texte prérempli. Skills liste les
 * actions du téléphone telles que l'état les porte, avec leur consigne ; leur lien ne porte
 * que la commande nue. Deux d'entre elles, Repas et Cadeaux, se demandent aussi d'ici par un
 * geste que le Mac sert ; pour les autres, ce que tu écris, tu l'écris dans Claude.
 * Les liens s'ouvrent dans le toucher même ; le propriétaire et le dépôt viennent du coffre.
 */

import { LIMITES } from '../noyau/config.js';
import * as geste from '../noyau/geste.js';
import * as liens from '../noyau/liens.js';
import * as commun from './commun.js';

const { n } = commun;

// Les actions qui se demandent ici, et ce que leur champ suggère (L4-16, partie 8).
const DEMANDES = Object.freeze({ repas: 'Combien de repas, une envie (facultatif)', cadeaux: 'Une idée, pour qui ; ou ce qui a changé' });
const saisies = {}; // ce qui est tapé et pas encore demandé ; vidé au verrouillage

let hote = null;
let contexte = null;
let actif = 'chat';

/* Le dépôt du vault, tel qu'il a été saisi dans Réglages ; null s'il manque. */
function depotVault() {
  let d = null;
  try { d = contexte.coffre.depots(); } catch (err) { d = null; }
  return d && d.vault && d.vault.proprietaire && d.vault.depot ? d.vault : null;
}

/* Le lien vers l'app, et le lien web en secours. */
function ouvrirDansClaude(zone, texte, commande) {
  const a = liens.adressesSession(depotVault(), commande);
  if (!a) {
    zone.appendChild(n('p', 'aide', 'Lien indisponible : vérifie le dépôt du vault dans Réglages.'));
    return;
  }
  const g = n('div', 'gestes');
  g.appendChild(liens.lien(a.app, texte, 'primary'));
  g.appendChild(liens.lien(a.web, 'Sur le web'));
  zone.appendChild(g);
}

function chat(zone) {
  const carte = n('div', 'carte');
  carte.appendChild(n('div', 'titre-carte', 'Parler à Claude, sur le vault'));
  carte.appendChild(n('p', 'petit muted', 'Une session Claude Code s\'ouvre sur ton vault. Les créneaux se posent sur le Mac.'));
  ouvrirDansClaude(carte, 'Ouvrir dans Claude');
  carte.appendChild(n('p', 'aide', 'Si l\'app Claude ne s\'ouvre pas, passe par le web.'));
  zone.appendChild(carte);
}

function actions(zone, etat) {
  const liste = commun.actionsDe(etat);
  if (!liste) {
    zone.appendChild(n('p', 'aide', etat
      ? 'Le vault lu ne liste pas encore d\'actions : mets d\'abord le Mac à jour.'
      : 'Aucun état lu pour l\'instant.'));
    return;
  }
  if (!liste.length) zone.appendChild(n('p', 'vide', 'Aucune action listée par le Mac.'));
  for (const a of liste) {
    const carte = n('div', 'carte');
    carte.appendChild(n('div', 'titre-carte', String(a.libelle || a.nom)));
    if (a.description) carte.appendChild(n('div', 'texte-libre petit', String(a.description)));
    if (a.commande) {
      carte.appendChild(n('div', 'petit muted', 'Consigne envoyée : ' + a.commande));
      ouvrirDansClaude(carte, 'Ouvrir dans Claude Code', String(a.commande));
    }
    if (a.nom === 'journal' && commun.actionDemandable(etat, 'journal')) {
      const g = n('div', 'gestes');
      g.appendChild(commun.bouton('Écrire dans Capturer', '', () => contexte.naviguer('capture', { mode: 'journal' })));
      carte.appendChild(g);
    }
    if (DEMANDES[a.nom] && commun.actionDemandable(etat, a.nom)) carte.appendChild(demande(a));
    zone.appendChild(carte);
  }
}

/* Une demande que le Mac sert à son prochain cycle : un texte, un geste `demander_action`. */
function demande(a) {
  const zone = n('div', '');
  const texte = document.createElement('textarea');
  texte.maxLength = LIMITES.consigne;
  texte.placeholder = DEMANDES[a.nom];
  texte.value = saisies[a.nom] || '';
  texte.addEventListener('input', () => { saisies[a.nom] = texte.value; });
  zone.appendChild(commun.champ('Demande', texte));
  const g = n('div', 'gestes');
  g.appendChild(commun.bouton('Demander au Mac', 'primary', async () => {
    const ctx = contexte;
    const dit = texte.value.trim();
    if (!dit && a.texte_obligatoire === true) {
      ctx.annoncer('Écris ta demande.');
      return;
    }
    try {
      const geste_ = geste.construire('demander_action', dit ? { action: a.nom, texte: dit } : { action: a.nom }, null);
      const parti = await commun.envoyerGeste(ctx, geste_, 'Demande en file · servie au prochain cycle du Mac', () => {
        saisies[a.nom] = dit;
        rendre();
      });
      if (!parti) return;
    } catch (err) {
      ctx.annoncer('Demande non écrite : ' + commun.messageErreur(err));
      return;
    }
    delete saisies[a.nom];
    rendre();
  }));
  zone.appendChild(g);
  return zone;
}

function rendre() {
  if (!hote) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  if (contexte.verrouille()) {
    for (const nom of Object.keys(saisies)) delete saisies[nom];
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  hote.appendChild(commun.onglets('Agir', [{ cle: 'chat', libelle: 'Chat' }, { cle: 'actions', libelle: 'Skills' }], actif, (cle) => {
    actif = cle;
    rendre();
  }));
  const zone = n('div', '');
  hote.appendChild(zone);
  if (actif === 'chat') chat(zone);
  else actions(zone, (contexte.etat.courant() || {}).etat || null);
  // Le journal des décisions (L4-16, partie 6), sous les deux onglets.
  hote.appendChild(commun.bouton('Journal des décisions', '', () => contexte.naviguer('decisions')));
}

export function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  rendre();
}

export function demonter() {
  hote = null;
  contexte = null;
}

export function surEtat() {
  rendre();
}

export function surCoffre() {
  rendre();
}
