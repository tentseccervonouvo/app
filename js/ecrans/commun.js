/*
 * Éléments partagés entre les écrans (contrat du lot 1, §9.4) : badge d'état d'un geste,
 * texte du bandeau, sélecteurs construits sur les listes de l'état, feuille du bas.
 *
 * Tout texte venu du vault passe par textContent (dom.el, dom.texte) : aucune donnée ne
 * devient du balisage (L1-18). Les fonctions sans DOM sont exportées pour l'essai
 * autonome scripts/tests/test_coquille_ecrans.mjs.
 */

import * as dom from '../noyau/dom.js';
import { DELAI_ANNULATION_MS as DELAI_ANNULATION } from '../noyau/config.js';

/* --------------------------- Constantes reprises du code --------------------------- */

// Le type qu'une validation du téléphone ne pose jamais (L1-03) : une réunion se valide
// sur le Mac, où se donne le créneau.
export const TYPE_REUNION = 'meeting';

// La catégorie qui exige « En attente de » (`assign_task` refuse `waiting` sans
// `waiting_on`) et sa colonne au tableau (`kanban_add.BY_STATUS`).
export const CATEGORIE_ATTENTE = 'waiting';
export const COLONNE_ATTENTE = 'On Hold';

// La colonne close, qui n'entre jamais dans « Expected today » (`taches.CLOSE`).
export const COLONNE_FAITE = 'Done';

// La colonne des actions de moins de 5 minutes et son sous-titre (contrat du lot 2, §1 et
// §5). Elle se reconnaît à son slug, que le Mac écrit dans l'état.
export const SLUG_EXPRESS = 'express';
export const SOUS_TITRE_EXPRESS = 'moins de 5 min';

// Les deux choix de l'assigné. Le téléphone dit « Moi » : aucun nom dans les fichiers publiés.
export const CHOIX_MOI = 'Moi';
export const CHOIX_IA = '✦ IA';
export const PHRASE_AUCUNE_PASSE = 'Aucune passe ne lit encore ces cartes.';

// Libellés des tailles, repris de `scripts/board_app/views/inbox.py` (TAILLES). Les
// valeurs proposées viennent toujours de `listes.tailles` ; ce tableau ne fait que les
// nommer comme le Mac.
export const LIBELLES_TAILLE = Object.freeze({
  s: 's · ⅓ de bloc',
  m: 'm · un bloc',
  l: 'l · deux blocs',
  xl: 'xl · à décomposer',
});

// Libellés des verbes, pour la feuille État et les annonces.
export const LIBELLES_VERBE = Object.freeze({
  capturer: 'Capturer',
  valider_classement: 'Valider',
  ecarter: 'Écarter',
  deplacer_carte: 'Déplacer',
  creer_action: 'Ajouter une action',
  modifier_carte: 'Modifier',
  assigner: 'Assigner',
});

export const PHRASE_CYCLE = 'Appliqué au prochain cycle du Mac, et par lui seul.';

/* ------------------------------ Fonctions pures ------------------------------ */

function deux(n) {
  return String(n).padStart(2, '0');
}

/* La date du téléphone, en AAAA-MM-JJ (L1-20 : « le téléphone filtre sur sa propre date »). */
export function jourLocal(date = new Date()) {
  return date.getFullYear() + '-' + deux(date.getMonth() + 1) + '-' + deux(date.getDate());
}

/* « 14:32 » si l'état a été lu aujourd'hui, « 12.12 à 14:32 » sinon ; '' sans lecture. */
export function heureLue(luLe, maintenant = new Date()) {
  if (!luLe) return '';
  const d = new Date(luLe);
  if (Number.isNaN(d.getTime())) return '';
  const heure = deux(d.getHours()) + ':' + deux(d.getMinutes());
  if (jourLocal(d) === jourLocal(maintenant)) return heure;
  return deux(d.getDate()) + '.' + deux(d.getMonth() + 1) + ' à ' + heure;
}

/* L'heure d'un horodatage du vault (`2026-08-04T09:00`), sans conversion de fuseau. */
export function heureDe(valeur) {
  const m = /^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/.exec(String(valeur || ''));
  return m ? m[1] : '';
}

/* Le libellé d'un slug dans une liste de paires [slug, libellé] ; le slug à défaut. */
export function libelleDe(paires, slug) {
  for (const paire of paires || []) {
    if (Array.isArray(paire) && paire[0] === slug) return String(paire[1]);
  }
  return slug == null ? '' : String(slug);
}

export function libelleTaille(slug) {
  return LIBELLES_TAILLE[slug] || String(slug || '');
}

/* Le libellé d'un rattachement `famille:slug`, lu dans `listes.rattachements`. */
export function libelleRattachement(listes, valeur) {
  if (!valeur) return '';
  for (const r of (listes && listes.rattachements) || []) {
    if (r && r.valeur === valeur) return String(r.libelle || r.valeur);
  }
  return String(valeur);
}

/* Les sous-dossiers d'un rattachement, tels que l'état les porte ; [] sinon. */
export function sousDossiersDe(listes, valeur) {
  for (const r of (listes && listes.rattachements) || []) {
    if (r && r.valeur === valeur) return Array.isArray(r.sous_dossiers) ? r.sous_dossiers.slice() : [];
  }
  return [];
}

/* Les types qu'une validation du téléphone peut poser : ceux du board, sans la réunion. */
export function typesClassement(listes) {
  return ((listes && listes.types_classement) || []).filter((p) => Array.isArray(p) && p[0] !== TYPE_REUNION);
}

/* Le titre d'une carte du tableau d'après son identifiant ; '' si l'état ne la porte pas. */
export function titreCarte(etat, id) {
  const colonnes = (etat && etat.taches && etat.taches.colonnes) || [];
  for (const col of colonnes) {
    for (const carte of col.cartes || []) {
      if (carte.id === id) return String(carte.titre || '');
    }
  }
  return '';
}

/* Le titre d'un élément de l'inbox d'après son chemin ; '' si l'état ne le porte pas. */
export function titreEntree(etat, chemin) {
  for (const item of (etat && etat.entree) || []) {
    if (item.chemin === chemin) return String(item.titre || '');
  }
  return '';
}

function guillemets(texte) {
  return '« ' + texte + ' »';
}

/* Une phrase qui dit le geste, pour la feuille État. */
export function decrireGeste(geste, etat) {
  if (!geste) return '';
  const p = geste.parametres || {};
  const cle = geste.cible && geste.cible.cle ? String(geste.cible.cle) : '';
  const nomEntree = () => guillemets(titreEntree(etat, cle) || cle.split('/').pop());
  const nomCarte = () => guillemets(titreCarte(etat, cle) || cle);
  switch (geste.verbe) {
    case 'capturer':
      return 'Capturer ' + guillemets(p.titre || '') + (p.type ? ' (' + libelleDe(etat && etat.listes && etat.listes.types_capture, p.type) + ')' : '');
    case 'valider_classement':
      return 'Valider ' + nomEntree();
    case 'ecarter':
      return 'Écarter ' + nomEntree();
    case 'deplacer_carte':
      return 'Déplacer ' + nomCarte() + (p.colonne ? ' vers ' + p.colonne : '');
    case 'creer_action':
      return 'Ajouter l\'action ' + guillemets(p.titre || '');
    case 'modifier_carte':
      return 'Modifier ' + nomCarte();
    case 'assigner':
      return p.ia ? 'Confier ' + nomCarte() + ' à l\'IA' : 'Reprendre ' + nomCarte();
    default:
      return String(geste.verbe || 'geste');
  }
}

/*
 * Une phrase pour une entrée de la file. Coffre fermé, file.entrees() rend l'entrée sans
 * son contenu (`verrouille`) ; une entrée chiffrée par une autre clé est `illisible`.
 */
export function decrireEntree(entree, etat) {
  if (!entree) return '';
  if (entree.geste) return decrireGeste(entree.geste, etat);
  if (entree.illisible) return 'Geste illisible avec la clé de ce téléphone : il ne partira pas';
  if (entree.verrouille) return 'Geste chiffré, lisible après déverrouillage';
  return 'Geste';
}

/* Une ligne du registre (sans texte libre, §5) dite en une phrase. */
export function decrireLigneRegistre(ligne, etat) {
  if (!ligne) return '';
  const verbe = LIBELLES_VERBE[ligne.verbe] || String(ligne.verbe || 'geste');
  const cible = ligne.cible || null;
  if (!cible) return verbe;
  const cle = String(cible.cle || '');
  const nom = cible.nature === 'carte' ? (titreCarte(etat, cle) || cle) : (titreEntree(etat, cle) || cle.split('/').pop());
  return verbe + ' ' + guillemets(nom);
}

/* Un instant en millisecondes, qu'il soit donné en nombre ou en chaîne ISO ; NaN sinon. */
export function instant(valeur) {
  if (typeof valeur === 'number') return valeur;
  return Date.parse(String(valeur || ''));
}

/* Le badge d'un geste mis en file : {classe, texte, enCours}. null sans entrée. */
export function texteBadge(entree, maintenant = Date.now()) {
  if (!entree) return null;
  const message = entree.message ? ' : ' + entree.message : '';
  switch (entree.etat) {
    case 'en_file':
      if (entree.en_cours) return { classe: 'envoye', enCours: true, texte: 'envoi en cours' };
      return {
        classe: 'file', enCours: true,
        texte: maintenant < instant(entree.pas_avant)
          ? 'en file · annulable quelques secondes'
          : 'en file sur ce téléphone, partira app ouverte et en ligne',
      };
    case 'envoye':
      return { classe: 'envoye', enCours: true, texte: 'envoyé · appliqué au prochain cycle du Mac' };
    case 'applique':
      return { classe: 'ok', enCours: false, texte: entree.code === 'inchange' ? 'appliqué · inchangé' : 'appliqué' };
    case 'partiel':
      return { classe: 'partiel', enCours: false, texte: 'appliqué en partie' + message };
    case 'refuse':
      return { classe: 'refuse', enCours: false, texte: 'refusé' + message };
    default:
      return { classe: 'file', enCours: true, texte: String(entree.etat || '') };
  }
}

/* Tous les gestes de ce téléphone sur une cible, du plus ancien au plus récent. Plusieurs
   gestes de suite sur la même cible sont permis (décision du 13/12 sur T4) :
   chacun porte l'empreinte de l'état lu, et l'applicateur accepte la chaîne. */
export function gestesPour(entrees, nature, cle) {
  return (entrees || [])
    .filter((e) => {
      const c = e && e.geste && e.geste.cible;
      return !!c && c.nature === nature && c.cle === cle;
    })
    .sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
}

/* Le nom court d'un geste, pour distinguer deux badges sur la même cible. */
export function nomCourtGeste(geste) {
  if (!geste) return '';
  const p = geste.parametres || {};
  const verbe = LIBELLES_VERBE[geste.verbe] || String(geste.verbe || 'geste');
  if (geste.verbe === 'assigner') return p.ia ? 'Confier à l\'IA' : 'Reprendre';
  return geste.verbe === 'deplacer_carte' && p.colonne ? verbe + ' vers ' + p.colonne : verbe;
}

/*
 * L'assigné demandé en dernier pour une carte, tant que le Mac ne l'a pas appliqué :
 * true, false, ou null si aucun geste `assigner` n'attend. Le plus récent se lit sur
 * `cree_le`, l'ordre du Mac : deux identifiants de la même seconde ne disent pas lequel suit.
 */
export function assigneEnAttente(entrees, cle) {
  let dernier = null;
  for (const e of gestesPour(entrees, 'carte', cle)) {
    if (e.geste.verbe !== 'assigner' || (e.etat !== 'en_file' && e.etat !== 'envoye')) continue;
    if (!dernier || String(e.geste.cree_le || '') >= String(dernier.cree_le || '')) dernier = e.geste;
  }
  return dernier ? dernier.parametres.ia === true : null;
}

/* Le texte du badge d'un geste précédé de son nom court : « Déplacer vers Focus · envoyé … ». */
export function texteBadgeGeste(entree, maintenant = Date.now()) {
  const b = texteBadge(entree, maintenant);
  if (!b) return '';
  const nom = nomCourtGeste(entree.geste);
  return nom ? nom + ' · ' + b.texte : b.texte;
}

/* Les gestes de ce téléphone, répartis pour la feuille État, et les lignes du registre
   que le téléphone n'a plus en local. */
export function sectionsFile(entrees, registre) {
  const liste = (entrees || []).slice().sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  const recents = (xs) => xs.slice().reverse();
  const locaux = new Set(liste.map((e) => e.id));
  return {
    enFile: liste.filter((e) => e.etat === 'en_file'),
    envoyes: liste.filter((e) => e.etat === 'envoye'),
    appliques: recents(liste.filter((e) => e.etat === 'applique' || e.etat === 'partiel')),
    refuses: recents(liste.filter((e) => e.etat === 'refuse')),
    registreSeul: (registre || []).filter((l) => l && !locaux.has(l.id)),
  };
}

/* Le texte du bandeau d'en-tête (L1-17, L1-20). App verrouillée : l'heure de la dernière
   lecture, et rien de ce que l'état porte. */
export function texteBandeau({ luLe, enLigne, coffre, nbEnFile, nbEnvoyes, erreur, maintenant } = {}) {
  if (coffre === 'vide') return 'Installation : saisis tes jetons dans Réglages.';
  const h = heureLue(luLe, maintenant || new Date());
  const lu = h ? 'état lu à ' + h : 'aucun état lu';
  const morceaux = [];
  if (coffre === 'verrouille') {
    morceaux.push('App verrouillée', lu);
    if (!enLigne) morceaux.push('hors ligne');
  } else if (!enLigne) {
    morceaux.push('Hors ligne', lu, 'tes gestes partiront au retour du réseau, app ouverte');
  } else {
    morceaux.push(h ? 'Vault lu à ' + h : 'Aucun état lu');
    if (nbEnFile) morceaux.push(nbEnFile + (nbEnFile > 1 ? ' gestes en file' : ' geste en file'));
    if (nbEnvoyes) morceaux.push(nbEnvoyes + (nbEnvoyes > 1 ? ' gestes envoyés, en attente du Mac' : ' geste envoyé, en attente du Mac'));
    if (erreur) morceaux.push(String(erreur));
  }
  return morceaux.join(' · ');
}

/* Le texte court de la pastille : l'heure, ou « Hors ligne », suivie du nombre de gestes
   pas encore appliqués. */
export function textePastille({ luLe, enLigne, coffre, nbAttente, maintenant } = {}) {
  let base;
  if (coffre === 'vide') base = 'Installation';
  else if (coffre === 'verrouille') base = 'Verrouillée';
  else if (!enLigne) base = 'Hors ligne';
  else base = heureLue(luLe, maintenant || new Date()) || 'État';
  return nbAttente ? base + ' · ' + nbAttente : base;
}

/* Les lignes affichées à la place d'un écran, app verrouillée : « verrouillée » et l'heure
   de la dernière lecture, jamais un contenu (§9.5). */
export function textesVerrouille({ coffre, luLe, maintenant } = {}) {
  if (coffre === 'vide') return ['Aucun jeton enregistré sur ce téléphone.', 'Installation : saisis tes jetons dans Réglages.'];
  const h = heureLue(luLe, maintenant || new Date());
  return ['App verrouillée.', h ? 'Dernier état lu à ' + h + '.' : 'Aucun état lu sur ce téléphone.'];
}

/* Vrai quand le coffre doit se refermer : aucune interaction depuis `delai` ms. */
export function inactif(derniere, maintenant, delai) {
  return typeof derniere === 'number' && maintenant - derniere >= delai;
}

/*
 * L'app demande l'empreinte d'elle-même à l'ouverture et au retour au premier plan, sauf
 * dans la minute qui suit une demande : la fenêtre d'Android masque l'app puis la rend, et
 * un refus la rouvrirait sans fin. Copier sa phrase dans une autre app tient dans ce délai.
 */
export const REPOS_EMPREINTE_MS = 60000;
export function empreinteAProposer(finDerniere, maintenant) {
  return typeof finDerniere !== 'number' || maintenant - finDerniere >= REPOS_EMPREINTE_MS;
}

/* Une erreur du noyau levée coffre fermé (coffre.CoffreFerme, code `coffre_ferme`). */
export function estCoffreFerme(err) {
  return !!err && (err.code === 'coffre_ferme' || err.name === 'CoffreFerme');
}

export const TEXTE_VERROUILLE = 'App verrouillée : le geste n\'est pas parti et rien n\'est en file. Déverrouille-la, puis refais-le.';
export const TEXTE_ANNULE = 'Annulé : le geste ne partira pas.';

/*
 * Ce que dit « Annuler » quand file.annuler n'a pas retiré le geste, d'après l'entrée
 * relue dans la file : en file, il n'est pas encore parti ; envoyé ou au-delà, il l'est.
 */
export function texteAnnulationRefusee(entree, enLigne) {
  if (!entree) return 'Annulation impossible : le geste n\'est plus dans la file de ce téléphone.';
  if (entree.etat === 'en_file' && entree.en_cours) return 'Trop tard : le geste est en cours d\'envoi.';
  if (entree.etat === 'en_file') {
    return enLigne
      ? 'Trop tard pour annuler : le geste est en file sur ce téléphone, il partira app ouverte et en ligne.'
      : 'Trop tard pour annuler : le geste est déjà mis en file, il partira au retour du réseau.';
  }
  return 'Trop tard : le geste est déjà parti.';
}

/*
 * Annule un geste encore dans son délai et rend la phrase à dire : « Annulé » si la file
 * l'a retiré (surAnnulation s'exécute alors), sinon où il en est, d'après la file relue.
 */
export async function annulerGeste(ctx, id, surAnnulation) {
  let ok = false;
  try {
    ok = await ctx.file.annuler(id);
  } catch (err) {
    return 'Annulation impossible : ' + messageErreur(err);
  }
  if (ok) {
    if (surAnnulation) {
      try { await surAnnulation(); } catch (err) { /* le geste est retiré ; seul le retour du texte manque */ }
    }
    return TEXTE_ANNULE;
  }
  let entree = null;
  try {
    entree = ((await ctx.file.entrees()) || []).find((e) => e && e.id === id) || null;
  } catch (err) {
    entree = null;
  }
  const enLigne = typeof ctx.enLigne === 'function' ? ctx.enLigne() : navigator.onLine;
  return texteAnnulationRefusee(entree, enLigne);
}

/* Les entrées encore annulables (en file, délai pas échu) : après un rechargement, leur
   annonce et leur « Annuler » reviennent (L1-16). */
export function annoncesAReprendre(entrees, maintenant = Date.now()) {
  return (entrees || []).filter((e) => e && e.etat === 'en_file' && !e.en_cours && instant(e.pas_avant) > maintenant);
}

/* L'annonce d'un geste repris après un rechargement. Coffre fermé, son contenu est chiffré. */
export function texteAnnonceReprise(entree, etat) {
  const nom = entree && entree.geste ? decrireGeste(entree.geste, etat) : 'Un geste';
  return nom + ' : en file, encore annulable quelques secondes.';
}

/*
 * L'écran à ouvrir après le déverrouillage : « Texte reçu » si des partages attendent,
 * sinon l'écran demandé avant le déverrouillage, sinon Aujourd'hui.
 */
export function ecranApresDeverrouillage(retour, nbPartages, ecrans) {
  if (Number(nbPartages) > 0) return 'texte-recu';
  if (retour && retour !== 'reglages' && (ecrans || []).includes(retour)) return retour;
  return 'aujourdhui';
}

/* Le signal des partages en attente, tant qu'il en reste ; '' sinon. */
export function texteSignalPartages(nb) {
  const n = Number(nb) || 0;
  if (!n) return '';
  return n > 1 ? n + ' textes reçus à reprendre' : '1 texte reçu à reprendre';
}

/* L'entrée de la file qui a arrêté l'envoi : celle que l'arrêt désigne (`file.arret().id`),
   si elle est encore en file et n'est pas prise pour l'envoi (`en_cours`) ; null sinon. */
export function entreeArretee(entrees, arret) {
  if (!arret || typeof arret.id !== 'string') return null;
  return (entrees || []).find((e) => e && e.id === arret.id && e.etat === 'en_file' && !e.en_cours) || null;
}

/* L'annonce qui suit « Envoyer maintenant » ou une confirmation de destination. */
export function texteBilanEnvoi(r) {
  if (!r) return 'Envoi impossible.';
  if (r.arret) return String(r.arret.message || 'File arrêtée.');
  if (r.suspendue) return 'Envoi suspendu : confirme d\'abord le dépôt des gestes dans la feuille État. ' + (r.reste || 0) + ' en file.';
  return (r.envoyes || 0) + ' envoyé(s), ' + (r.reste || 0) + ' en file.';
}

/* ------------------------------- Aides au DOM ------------------------------- */

export function n(tag, classe, texte) {
  return dom.el(tag, classe, texte);
}

/* Un bouton ; une action asynchrone le désactive le temps de s'exécuter. */
export function bouton(texte, classe, action) {
  const b = n('button', classe, texte);
  b.type = 'button';
  if (action) {
    b.addEventListener('click', async () => {
      if (b.disabled) return;
      b.disabled = true;
      try {
        await action(b);
      } finally {
        if (b.isConnected) b.disabled = false;
      }
    });
  }
  return b;
}

/* Un champ étiqueté. */
export function champ(libelle, controle) {
  const l = n('label', 'champ');
  l.appendChild(n('span', '', libelle));
  l.appendChild(controle);
  return l;
}

export function saisie(type, valeur, attributs) {
  const i = document.createElement('input');
  i.type = type;
  if (valeur != null) i.value = String(valeur);
  for (const [k, v] of Object.entries(attributs || {})) i.setAttribute(k, v);
  return i;
}

/* Un sélecteur. options : [{valeur, libelle, groupe?, desactive?}] ; les options d'un même
   groupe sont rangées dans un optgroup. */
export function selecteur(options, valeur) {
  const s = document.createElement('select');
  const groupes = new Map();
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o.valeur;
    opt.textContent = o.libelle;
    if (o.desactive) opt.disabled = true;
    if (o.valeur === valeur && !o.desactive) opt.selected = true;
    if (o.groupe) {
      if (!groupes.has(o.groupe)) {
        const g = document.createElement('optgroup');
        g.label = o.groupe;
        groupes.set(o.groupe, g);
        s.appendChild(g);
      }
      groupes.get(o.groupe).appendChild(opt);
    } else {
      s.appendChild(opt);
    }
  }
  if (valeur === undefined || valeur === null) s.selectedIndex = 0;
  return s;
}

/* Le badge d'un geste, en nœud, précédé du nom court du geste. */
export function noeudBadge(entree) {
  const b = texteBadge(entree);
  if (!b) return null;
  const d = n('div', 'badge-geste ' + b.classe);
  if (b.classe === 'envoye' || b.classe === 'file') d.appendChild(n('span', 'spin'));
  d.appendChild(n('span', '', texteBadgeGeste(entree)));
  return d;
}

/* Un badge par geste de ce téléphone sur la cible (T28). */
export function noeudsBadges(entrees, nature, cle) {
  return gestesPour(entrees, nature, cle).map(noeudBadge).filter(Boolean);
}

export function etiquetteIA() {
  return n('span', 'ia-tag', CHOIX_IA);
}

/* La marque d'une carte confiée à l'IA, avec son nom accessible (contrat du lot 2, §5). */
export function marqueConfiee() {
  const m = etiquetteIA();
  m.setAttribute('role', 'img');
  m.setAttribute('aria-label', 'confiée à l\'IA');
  return m;
}

/*
 * Une feuille du bas, posée dans le conteneur de l'écran : elle disparaît avec lui.
 * Rend {corps, fermer}. Rien ne se ferme par un balayage : le bouton ✕, le voile, Échap.
 */
const feuillesOuvertes = new Set();

/* Ferme toutes les feuilles du bas ouvertes : au verrouillage, et quand l'écran change. */
export function fermerFeuillesBas() {
  for (const fermer of [...feuillesOuvertes]) fermer();
}

export function feuilleBas(conteneur, titre, surFermeture) {
  const voile = n('div', 'voile');
  const f = n('div', 'feuille');
  f.setAttribute('role', 'dialog');
  f.setAttribute('aria-modal', 'true');
  f.setAttribute('aria-label', titre);
  f.appendChild(n('div', 'poignee'));
  const tete = n('div', 'tete');
  tete.appendChild(n('h2', '', titre));
  const corps = n('div', '');
  let ouverte = true;
  const touche = (ev) => {
    if (ev.key === 'Escape') fermer();
  };
  function fermer() {
    if (!ouverte) return;
    ouverte = false;
    feuillesOuvertes.delete(fermer);
    document.removeEventListener('keydown', touche);
    voile.remove();
    f.remove();
    if (surFermeture) surFermeture();
  }
  const x = bouton('✕', 'x discret', fermer);
  x.setAttribute('aria-label', 'Fermer');
  tete.appendChild(x);
  f.appendChild(tete);
  f.appendChild(corps);
  voile.addEventListener('click', fermer);
  document.addEventListener('keydown', touche);
  feuillesOuvertes.add(fermer);
  conteneur.appendChild(voile);
  conteneur.appendChild(f);
  x.focus();
  return { corps, fermer, titre: tete.firstChild };
}

/*
 * Met un geste en file et l'annonce avec « Annuler » pendant le délai d'annulation (L1-16).
 * Rend true si le geste est en file. App verrouillée, file.ajouter rejette CoffreFerme :
 * rien n'est annoncé comme parti, l'annonce dit de déverrouiller, et le retour est false.
 * Toute autre erreur est relancée. surAnnulation s'exécute si l'annulation a retiré le
 * geste ; sinon l'annonce dit où il en est, d'après la file relue.
 */
export async function envoyerGeste(ctx, geste, texte, surAnnulation) {
  if (ctx.verrouille()) {
    ctx.annoncer(TEXTE_VERROUILLE);
    return false;
  }
  try {
    await ctx.file.ajouter(geste);
  } catch (err) {
    if (estCoffreFerme(err)) {
      ctx.annoncer(TEXTE_VERROUILLE);
      return false;
    }
    throw err;
  }
  ctx.annoncer(texte, { annuler: () => annulerGeste(ctx, geste.id, surAnnulation) });
  return true;
}

/*
 * Les annonces (L1-16), empilées dans `zone`. Une annonce sans « Annuler » remplace les
 * autres annonces sans « Annuler » ; celles qui portent « Annuler » restent tant que leur
 * délai court (options.jusqua en ms, sinon DELAI_ANNULATION_MS). `rappel` dit la phrase
 * qui suit une annulation (l'annonceur de l'app). Rend le nœud de l'annonce.
 */
export const MAX_ANNONCES = 4;
const minuteursAnnonce = new Map();

export function retirerAnnonce(zone, item) {
  clearTimeout(minuteursAnnonce.get(item));
  minuteursAnnonce.delete(item);
  item.remove();
  if (!zone.firstChild) zone.classList.remove('on');
}

export function annoncerDans(zone, texte, options, rappel) {
  for (const ancienne of [...zone.children]) {
    if (!ancienne.dataset.annulable) retirerAnnonce(zone, ancienne);
  }
  const item = n('div', 'ligne-annonce');
  item.appendChild(n('span', '', texte));
  const annuler = options && typeof options.annuler === 'function' ? options.annuler : null;
  let duree = 4000;
  if (annuler) {
    item.dataset.annulable = '1';
    const fin = typeof options.jusqua === 'number' ? options.jusqua : Date.now() + DELAI_ANNULATION;
    duree = Math.max(0, fin - Date.now());
    item.appendChild(bouton('Annuler', '', async () => {
      retirerAnnonce(zone, item);
      // L'action d'annulation rend la phrase à dire, établie d'après la file (annulerGeste).
      let r;
      try {
        r = await annuler();
      } catch (err) {
        r = 'Annulation impossible : ' + messageErreur(err);
      }
      const phrase = typeof r === 'string' ? r : r ? TEXTE_ANNULE : 'Annulation impossible.';
      if (typeof rappel === 'function') rappel(phrase);
    }));
  }
  zone.appendChild(item);
  while (zone.children.length > MAX_ANNONCES) retirerAnnonce(zone, zone.children[0]);
  zone.classList.add('on');
  minuteursAnnonce.set(item, setTimeout(() => retirerAnnonce(zone, item), duree));
  return item;
}

/* Ce qu'affiche un écran app verrouillée, à la place de son contenu. */
export function vueVerrouillee(conteneur, ctx) {
  const lignes = textesVerrouille({ coffre: ctx.etatCoffre(), luLe: ctx.luLe ? ctx.luLe() : null });
  const carte = n('div', 'carte verrou');
  carte.appendChild(n('div', 'titre-carte', lignes[0]));
  for (const l of lignes.slice(1)) carte.appendChild(n('p', 'petit muted', l));
  const g = n('div', 'gestes');
  g.appendChild(bouton(ctx.etatCoffre() === 'vide' ? 'Réglages' : 'Déverrouiller', 'primary', () => ctx.naviguer('reglages')));
  carte.appendChild(g);
  conteneur.appendChild(carte);
}

/* Message d'une erreur levée par geste.construire ou par le noyau. */
export function messageErreur(err) {
  if (!err) return 'erreur inconnue';
  return String(err.message || err);
}
