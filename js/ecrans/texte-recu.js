/*
 * Écran « Texte reçu » (L1-34, L1-19 ; contrat §9.4, §9.6).
 *
 * Reprend le dernier partage reçu par le service worker : un fichier texte accepté remplit
 * le détail ; un lien ou un texte arrive par `text` (E7), `url` n'est jamais lu seul.
 * Un fichier refusé affiche son motif, et rien de lui n'a été gardé. On choisit un type
 * puis « Capturer » : rien ne part sans ce geste. Le texte suit le chemin d'une capture.
 * Un partage que le service worker a refusé (trop de partages en attente, corps trop
 * gros, partage illisible) ne garde que son motif : il s'affiche comme un partage refusé.
 * App verrouillée, l'écran n'affiche que « verrouillée » ; le partage attend.
 * Après « Capturer », le partage n'est consommé qu'une fois le délai d'annulation passé
 * et le geste toujours en file : « Annuler » rend le texte reçu intact.
 */

import * as config from '../noyau/config.js';
import * as partages from '../noyau/partages.js';
import * as geste from '../noyau/geste.js';
import * as commun from './commun.js';
import { obstacleCapture, parametresCapture } from './capture.js';

const { n } = commun;

/* ------------------------------ Fonctions pures ------------------------------ */

function premiereLigne(texte) {
  for (const ligne of String(texte || '').split('\n')) {
    const t = ligne.trim();
    if (t) return t;
  }
  return '';
}

function couper(texte, max) {
  const car = [...String(texte || '')];
  return car.length > max ? car.slice(0, max).join('') : car.join('');
}

// Le motif du service worker pour un champ coupé à la réception (CHAMP_MAX de sw.js).
const NOMS_CHAMP = Object.freeze({ title: 'le titre', text: 'le texte', url: 'le lien' });

/*
 * Le préremplissage d'une capture depuis un partage :
 * {titre, corps, source, refuses: [{nom, motif}], tronques: [champ], tronque, coupe, refuse}.
 * Le corps réunit les fichiers acceptés puis `text` ; `url` ne s'y ajoute qu'à la suite
 * d'un texte, s'il n'y figure pas déjà : il n'est jamais lu seul (E7).
 * `tronques` : les champs que le service worker a coupés à la réception. `coupe` : le corps
 * dépassait LIMITES.corps et a été coupé ici, à la limite d'une capture. `refuse` : le
 * partage n'a rien gardé d'autre qu'un motif de refus.
 */
export function preremplir(p) {
  const fichiers = (p && p.fichiers) || [];
  const acceptes = fichiers.filter((f) => f && f.accepte && typeof f.contenu === 'string');
  const refuses = fichiers.filter((f) => f && !f.accepte).map((f) => ({ nom: String(f.nom || ''), motif: String(f.motif || 'refusé') }));
  const morceaux = acceptes.map((f) => f.contenu.trim()).filter(Boolean);
  const texte = String((p && p.text) || '').trim();
  if (texte) morceaux.push(texte);
  let corps = morceaux.join('\n\n');
  const url = String((p && p.url) || '').trim();
  if (url && corps && !corps.includes(url)) corps += '\n\n' + url;
  const nomFichier = acceptes.length ? String(acceptes[0].nom || '').replace(/\.txt$/i, '').trim() : '';
  const titre = couper(String((p && p.title) || '').trim() || nomFichier || premiereLigne(corps), config.LIMITES.titre);
  const tronques = (p && Array.isArray(p.tronques) ? p.tronques : []).filter((k) => typeof k === 'string');
  const coupe = [...corps].length > config.LIMITES.corps;
  const vide = !corps && !String((p && p.title) || '').trim();
  return {
    titre,
    corps: couper(corps, config.LIMITES.corps),
    source: acceptes.length ? 'Fichier texte partagé' : 'Lien ou texte partagé',
    refuses,
    tronques,
    tronque: tronques.length > 0,
    coupe,
    refuse: vide && refuses.length > 0,
  };
}

/* Les avertissements de coupe, chacun avec son motif. */
export function avertissementsCoupe(pre) {
  const r = [];
  if (pre.tronque) {
    const noms = pre.tronques.map((k) => NOMS_CHAMP[k] || k).join(', ');
    r.push('Coupé à la réception par l\'app : ' + noms + ' dépassai' + (pre.tronques.length > 1 ? 'ent' : 't') + ' la longueur gardée d\'un partage.');
  }
  if (pre.coupe) {
    r.push('Texte coupé à ' + String(config.LIMITES.corps).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' caractères, la longueur maximale d\'une capture : la suite n\'est pas reprise.');
  }
  return r;
}

/* ------------------------- Partages en sursis (L1-16) ------------------------- */

// Partages capturés dont le geste est encore annulable : ils ne sont plus proposés, mais
// restent dans le magasin jusqu'à la confirmation du geste. Partage vers geste.
const enSursis = new Map();

/* Les partages qui attendent d'être repris, du plus récent au plus ancien, sans ceux en sursis. */
export async function partagesEnAttente() {
  return ((await partages.enAttente()) || []).filter((p) => p && !enSursis.has(p.id));
}

/*
 * Consomme le partage une fois le délai d'annulation passé, si le geste est toujours dans
 * la file. Annulé entre-temps (ou file illisible), le partage reste proposé. Rend true si
 * le partage a été consommé.
 */
export async function consommerApresConfirmation(ctx, partageId, gesteId, delaiMs = config.DELAI_ANNULATION_MS + 300) {
  enSursis.set(partageId, gesteId);
  await new Promise((ok) => setTimeout(ok, delaiMs));
  let present = false;
  try {
    present = ((await ctx.file.entrees()) || []).some((e) => e && e.id === gesteId);
  } catch (err) {
    present = false;
  }
  let consomme = false;
  const toujours = enSursis.get(partageId) === gesteId;
  if (present && toujours) {
    try {
      await partages.consommer(partageId);
      consomme = true;
    } catch (err) { /* l'entrée locale sera reproposée */ }
  }
  if (toujours) enSursis.delete(partageId);
  if (typeof ctx.majPartages === 'function') ctx.majPartages();
  return consomme;
}

/* L'annulation a retiré le geste : le partage redevient à reprendre. */
export function leverSursis(partageId) {
  enSursis.delete(partageId);
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let majBouton = null;

export async function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  majBouton = null;
  if (ctx.verrouille()) {
    commun.vueVerrouillee(conteneur, ctx);
    return;
  }
  let liste = [];
  try { liste = await partagesEnAttente(); } catch (err) { liste = []; }
  if (hote !== conteneur) return;
  liste.sort((a, b) => (String(a.recu_le) < String(b.recu_le) ? 1 : String(a.recu_le) > String(b.recu_le) ? -1 : 0));
  if (!liste.length) {
    conteneur.appendChild(n('p', 'aide', 'Aucun texte reçu en attente.'));
    conteneur.appendChild(commun.bouton('Retour', '', () => ctx.naviguer('aujourdhui')));
    return;
  }
  let partage = null;
  try { partage = await partages.reprendre(liste[0].id); } catch (err) { partage = null; }
  if (hote !== conteneur) return;
  if (!partage) {
    conteneur.appendChild(n('p', 'erreur', 'Ce partage n\'est plus lisible.'));
    return;
  }

  const pre = preremplir(partage);
  const autres = liste.length > 1 ? ' · ' + (liste.length - 1) + ' autre(s) en attente' : '';

  // Un partage refusé par le service worker : son motif, et rien d'autre à capturer.
  if (pre.refuse) {
    conteneur.appendChild(n('div', 'sec', 'Partage refusé' + autres));
    for (const r of pre.refuses) conteneur.appendChild(n('p', 'erreur', r.motif + '. Rien du partage n\'a été gardé.'));
    const g = n('div', 'gestes');
    g.appendChild(commun.bouton('Compris', 'primary', async () => {
      try { await partages.consommer(partage.id); } catch (err) { /* l'avis sera reproposé */ }
      ctx.naviguer(liste.length > 1 ? 'texte-recu' : 'aujourdhui');
    }));
    conteneur.appendChild(g);
    return;
  }

  conteneur.appendChild(n('p', 'aide', pre.source + autres));
  for (const r of pre.refuses) {
    conteneur.appendChild(n('p', 'erreur', 'Fichier refusé' + (r.nom ? ' « ' + r.nom + ' »' : '') + ' : ' + r.motif + '. Rien de lui n\'a été gardé.'));
  }
  for (const a of avertissementsCoupe(pre)) conteneur.appendChild(n('p', 'aide', a));

  const courant = ctx.etat.courant() || {};
  const types = (courant.etat && courant.etat.listes && courant.etat.listes.types_capture) || [];

  const titre = commun.saisie('text', pre.titre, { maxlength: String(config.LIMITES.titre), autocomplete: 'off', 'aria-label': 'Titre', placeholder: 'Quoi ?' });
  titre.className = 'titre';
  const corps = document.createElement('textarea');
  corps.className = 'long';
  corps.maxLength = config.LIMITES.corps;
  corps.setAttribute('aria-label', 'Texte');
  corps.value = pre.corps;
  conteneur.appendChild(titre);
  conteneur.appendChild(corps);
  conteneur.appendChild(n('p', 'aide', 'L\'audio reste sur le téléphone : seul ce texte part, après ton geste. Il passe le contrôle de la règle 3 sur le Mac.'));

  let choisi = '';
  const boutons = [];
  const grille = n('div', 'types');
  grille.setAttribute('role', 'group');
  grille.setAttribute('aria-label', 'Type');
  const raison = n('p', 'aide');
  let envoi = null;
  const maj = () => {
    for (const b of boutons) {
      b.classList.toggle('on', b.dataset.type === choisi);
      b.setAttribute('aria-pressed', b.dataset.type === choisi ? 'true' : 'false');
    }
    const obstacle = obstacleCapture({ type: choisi, titre: titre.value }, types, ctx.verrouille());
    envoi.disabled = !!obstacle;
    raison.textContent = obstacle || '';
    raison.hidden = !obstacle;
  };
  for (const [slug, libelle] of types) {
    const b = commun.bouton(libelle, '', () => { choisi = slug; maj(); });
    b.dataset.type = slug;
    boutons.push(b);
    grille.appendChild(b);
  }
  conteneur.appendChild(grille);
  if (!types.length) conteneur.appendChild(n('p', 'aide', 'Types indisponibles : aucun état lu sur ce téléphone.'));

  const ligne = n('div', 'envoi');
  ligne.appendChild(commun.bouton('Abandonner', 'discret', async () => {
    try { await partages.consommer(partage.id); } catch (err) { /* l'entrée locale restera proposée */ }
    ctx.annoncer('Texte reçu abandonné : rien n\'est parti.');
    ctx.naviguer('aujourdhui');
  }));
  envoi = commun.bouton('Capturer', 'primary', async () => {
    const s = { type: choisi, titre: titre.value, corps: corps.value };
    if (obstacleCapture(s, types, ctx.verrouille())) return;
    let g;
    try {
      g = geste.construire('capturer', parametresCapture(s), null);
    } catch (err) {
      ctx.annoncer('Capture refusée ici : ' + commun.messageErreur(err));
      return;
    }
    let enFile = false;
    try {
      enFile = await commun.envoyerGeste(ctx, g, commun.libelleDe(types, choisi) + ' « ' + g.parametres.titre + ' » en file · appliquée au prochain cycle du Mac',
        async () => {
          // Annulé : le texte reçu n'a pas été consommé, il revient à l'écran.
          leverSursis(partage.id);
          if (typeof ctx.majPartages === 'function') ctx.majPartages();
          ctx.naviguer('texte-recu');
        });
    } catch (err) {
      ctx.annoncer('Capture non écrite : ' + commun.messageErreur(err));
      return;
    }
    if (!enFile) return; // app verrouillée : le partage attend, rien n'est parti
    consommerApresConfirmation(ctx, partage.id, g.id).catch(() => {});
    if (typeof ctx.majPartages === 'function') ctx.majPartages();
    ctx.naviguer(liste.length > 1 ? 'texte-recu' : 'aujourdhui');
  });
  ligne.appendChild(envoi);
  conteneur.appendChild(ligne);
  conteneur.appendChild(raison);
  titre.addEventListener('input', maj);
  majBouton = maj;
  maj();
}

export function demonter() {
  hote = null;
  contexte = null;
  majBouton = null;
}

export function surCoffre() {
  if (majBouton) majBouton();
}
