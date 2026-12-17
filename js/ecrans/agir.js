/*
 * Écran Agir (L3-20, L3-23 ; contrat du lot 3, §6.3) : une seule boîte, comme la page Chat du
 * board (2026-12-16).
 *
 * Les skills sont en pastilles au-dessus de la boîte. Une pastille choisie passe au vert, un
 * second toucher la lâche. Ce que la flèche fait dépend de ce choix :
 * - une skill de DEMANDES part en geste, avec le texte, et le Mac la sert ;
 * - une autre skill, ou aucune, ouvre Claude. Le lien ne porte que la commande nue, parce que
 *   l'adresse reste dans l'historique : le texte est copié, et se colle à la main.
 * Les liens s'ouvrent dans le toucher même ; le propriétaire et le dépôt viennent du coffre.
 */

import { LIMITES } from '../noyau/config.js';
import * as geste from '../noyau/geste.js';
import * as liens from '../noyau/liens.js';
import * as commun from './commun.js';

const { n } = commun;

// Les skills que le Mac sert sur demande (L4-16, partie 8), et ce que la boîte suggère.
const DEMANDES = Object.freeze({
  rediger: 'À qui, et ce que le texte doit dire ; colle le mail reçu dessous s\'il y en a un',
  preparer: 'Quelle réunion, avec qui', repas: 'Combien de repas, une envie (facultatif)', cadeaux: 'Une idée, pour qui ; ou ce qui a changé',
});

let hote = null;
let contexte = null;
let choisie = ''; // la skill choisie, vide pour un simple chat
let saisie = ''; // ce qui est tapé et pas encore envoyé ; vidé au verrouillage
let zoneTexte = null;

/* Le dépôt du vault, tel qu'il a été saisi dans Réglages ; null s'il manque. */
function depotVault() {
  let d = null;
  try { d = contexte.coffre.depots(); } catch (err) { d = null; }
  return d && d.vault && d.vault.proprietaire && d.vault.depot ? d.vault : null;
}

function envoyerAuMac(a) {
  const b = commun.bouton('↑', 'primary envoyer', async () => {
    const ctx = contexte;
    const dit = saisie.trim();
    if (!dit && a.texte_obligatoire === true) {
      ctx.annoncer('Écris ta demande.');
      return;
    }
    try {
      const geste_ = geste.construire('demander_action', dit ? { action: a.nom, texte: dit } : { action: a.nom }, null);
      const parti = await commun.envoyerGeste(ctx, geste_, 'Demande en file · servie au prochain cycle du Mac', () => {
        // Annulée : le texte revient, sauf si un autre est déjà tapé.
        if (!saisie) {
          saisie = dit;
          choisie = a.nom;
        }
        rendre();
      });
      if (!parti) return;
    } catch (err) {
      ctx.annoncer('Demande non écrite : ' + commun.messageErreur(err));
      return;
    }
    saisie = '';
    choisie = '';
    rendre();
  });
  b.setAttribute('aria-label', 'Envoyer');
  return b;
}

/* Un lien qui copie d'abord le texte tapé. Le toucher ouvre le lien de lui-même. */
function lienQuiCopie(adresse, texte, classe) {
  const l = liens.lien(adresse, texte, classe);
  l.addEventListener('click', () => {
    const dit = saisie.trim();
    return dit ? commun.copier(contexte, dit) : undefined;
  });
  return l;
}

function boite(etat) {
  const zone = n('div', 'composer');
  const liste = commun.actionsDe(etat);
  if (!liste) {
    zone.appendChild(n('p', 'aide', etat
      ? 'Le vault lu ne liste pas encore de skills : mets d\'abord le Mac à jour.'
      : 'Aucun état lu pour l\'instant.'));
  }
  const a = (liste || []).find((x) => String(x.nom) === choisie) || null;
  if (!a) choisie = '';
  const puces = n('div', 'chips');
  if (liste && liste.length) {
    for (const x of liste) {
      const nom = String(x.nom);
      const b = commun.bouton(String(x.libelle || nom), nom === choisie ? 'chip on' : 'chip', () => {
        choisie = nom === choisie ? '' : nom;
        rendre();
        if (choisie && zoneTexte) zoneTexte.focus();
      });
      b.setAttribute('aria-pressed', nom === choisie ? 'true' : 'false');
      puces.appendChild(b);
    }
  }

  const auMac = !!a && !!DEMANDES[a.nom] && commun.actionDemandable(etat, a.nom);
  const ligne = n('div', 'saisie');
  const texte = document.createElement('textarea');
  texte.maxLength = LIMITES.texte_action;
  texte.placeholder = a ? DEMANDES[a.nom] || 'Le contexte' : 'Pose une question au vault';
  texte.value = saisie;
  texte.setAttribute('rows', '1');
  texte.setAttribute('aria-label', 'Message');
  texte.addEventListener('input', () => { saisie = texte.value; });
  zoneTexte = texte;
  ligne.appendChild(texte);
  // L'aide d'abord, puis les skills, et la saisie tout en bas.
  const finir = () => {
    if (puces.firstChild) zone.appendChild(puces);
    zone.appendChild(ligne);
    return zone;
  };

  if (auMac) {
    ligne.appendChild(envoyerAuMac(a));
    zone.appendChild(n('p', 'aide', 'Le Mac la sert à son prochain cycle.'));
    return finir();
  }
  const depot = depotVault();
  const adresses = a ? liens.adressesSession(depot, String(a.commande || '')) : liens.adressesSession(depot);
  if (!adresses) {
    zone.appendChild(n('p', 'aide', depot
      ? 'Cette skill ne se lance pas d\'ici.'
      : 'Lien indisponible : vérifie le dépôt du vault dans Réglages.'));
    return finir();
  }
  const fleche = lienQuiCopie(adresses.app, '↑', 'primary envoyer');
  fleche.setAttribute('aria-label', 'Envoyer dans Claude');
  ligne.appendChild(fleche);
  zone.appendChild(n('p', 'aide', 'Claude s\'ouvre et ton texte est copié : colle-le dans la session.'));
  zone.appendChild(lienQuiCopie(adresses.web, 'Ouvrir sur le web', 'discret'));
  return finir();
}

function rendre() {
  if (!hote) return;
  while (hote.firstChild) hote.removeChild(hote.firstChild);
  zoneTexte = null;
  if (contexte.verrouille()) {
    saisie = '';
    choisie = '';
    commun.vueVerrouillee(hote, contexte);
    return;
  }
  const page = n('div', 'page-agir');
  page.appendChild(boite((contexte.etat.courant() || {}).etat || null));
  hote.appendChild(page);
}

export function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  rendre();
}

export function demonter() {
  hote = null;
  contexte = null;
  zoneTexte = null;
}

export function surEtat() {
  // Un état lu pendant la frappe ne referme pas le clavier ; le prochain rendu le montrera.
  if (zoneTexte && document.activeElement === zoneTexte && !contexte.verrouille()) return;
  rendre();
}

export function surCoffre() {
  rendre();
}
