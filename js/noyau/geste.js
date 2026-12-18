/*
 * Le geste, version 1 (contrat du lot 1, §2 et §9.3 ; verbe `assigner` et colonnes du
 * lot 2 : contrat du lot 2, §1, §3 et §6 ; verbes de sortie et `demander_action` :
 * contrat du lot 3, §2).
 *
 * Le téléphone contrôle pour aider l'utilisateur ; l'applicateur du Mac contrôle pour
 * de bon, contre la même liste fermée. PARAMETRES est la recopie de §2.5 pour
 * le canal `pwa` : les paramètres réservés au Mac (`corps` de modifier_carte,
 * `debut` et `fin` de valider_classement) n'y figurent pas, et la réunion
 * n'est pas un type de classement admis depuis le téléphone (L1-03).
 */

import { DOSSIER_GESTES, LIMITES, LIMITES_FICHIERS, EXTENSIONS_FICHIERS } from './config.js';

export const VERSION_GESTE = 1;
export const TAILLE_MAX_OCTETS = 1048576;
export const FORME_ID = /^\d{8}T\d{6}Z-[0-9a-f]{8}$/;

export const VERBES_ACTIFS = Object.freeze([
  'capturer', 'valider_classement', 'ecarter', 'deplacer_carte', 'creer_action', 'modifier_carte',
  'assigner', 'valider_sortie', 'relancer_sortie', 'ecarter_sortie', 'ranger_resultat', 'demander_action',
]);

// Valeurs reprises du code du Mac, citées par §2.5 :
// CAPTURE_TYPES et BUTTONS (scripts/board_app/__init__.py), arbitrage.CATEGORIES,
// arbitrage.TAILLES (scripts/arbitrage.py), kanban_add.COLUMNS (scripts/kanban_add.py).
const TYPES_CAPTURE = Object.freeze(['task', 'meeting', 'note', 'decision', 'media', 'capture']);
const TYPES_CLASSEMENT_PWA = Object.freeze(['task', 'note', 'decision', 'media']);
// Les genres d'un Media : GENRES_MEDIA de scripts/board_app/__init__.py.
export const GENRES_MEDIA = Object.freeze(['livre', 'video', 'podcast', 'article', 'film']);
// Ce que devient une proposition de nature `note` (`p_type`, contrat du lot 3, §1.1).
export const TYPES_NOTE = Object.freeze(['note', 'decision']);
// Les types qu'une capture déjà rangée peut prendre (scripts/sortie.py, TYPES_CLASSEMENT).
export const TYPES_RANGEE = Object.freeze(['task', 'note', 'decision']);
// Lot 4 (docs/app-v2/lot4-conception.md, §1) : une colonne ne dit que l'importance. La taille,
// l'attente et le responsable sont des champs de la carte.
export const CATEGORIES = Object.freeze(['backlog', 'idee', 'p1']);
// Confier à l'IA demande une action : c'est le verbe `assigner`, pas cette liste.
const RESPONSABLES = Object.freeze(['moi', 'delegue']);
const TAILLES = Object.freeze(['express', 's', 'm', 'l', 'xl']);
export const COLONNES = Object.freeze(['Inbox', 'Focus', 'Backlog', 'Ideas', 'Done']);

// Le contrat (§2.5) ne fixe ni liste ni limite pour `sous_dossier` : ses valeurs
// viennent de listes.rattachements de l'état. Borne proposée, contrôlée ici pour
// aider ; le Mac reste seul juge du chemin.
const LIMITE_SOUS_DOSSIER = 120;
// Le chemin d'une note donnée en source : borne proposée, pour la même raison.
const LIMITE_CHEMIN = 500;

// Contrat du lot 3, §2 : les actions qu'une demande peut nommer.
export const ACTIONS_DEMANDE = Object.freeze(['rediger', 'preparer', 'brief', 'repas', 'cadeaux']);
// Celles qui n'ont pas de sens sans texte : TEXTE_OBLIGATOIRE, scripts/skill_request.py.
export const DEMANDES_AVEC_TEXTE = Object.freeze(['rediger', 'preparer', 'cadeaux']);
// Contrat du lot 4, §2 : une carte se confie avec toute skill que le Mac liste. Ce téléphone
// contrôle la forme du nom (validate_frontmatter.NOM_ACTION), le Mac contrôle la liste.
export const NOM_ACTION = /^[a-z0-9][a-z0-9-]{0,63}$/;

/*
 * type : 'choix' (valeurs), 'texte', 'chemin' (relatif, sans « .. », sans « / » en
 * tête, sans « \\ »), 'date', 'rattachement', 'booleen', 'nom' (celui d'une skill).
 * limite : en caractères (points de code, comme len() en Python).
 * nonVide : une chaîne faite de blancs est refusée.
 * vide : la chaîne vide est admise et veut dire « retire » (modifier_carte).
 */
const P = (type, obligatoire, extra) => Object.freeze(Object.assign({ type: type, obligatoire: obligatoire, limite: null }, extra || {}));

export const PARAMETRES = Object.freeze({
  capturer: Object.freeze({
    type: P('choix', true, { valeurs: TYPES_CAPTURE }),
    titre: P('texte', true, { limite: LIMITES.titre, nonVide: true }),
    corps: P('texte', false, { limite: LIMITES.corps }),
    genre: P('choix', false, { valeurs: GENRES_MEDIA }),
    // Le créneau d'une capture « Calendar », affiché avant l'envoi (L4-16).
    debut: P('creneau', false),
    fin: P('creneau', false),
    // Ce que le Mac attend du récepteur, jamais les octets (L4-16, partie 5).
    fichiers: P('fichiers', false),
  }),
  valider_classement: Object.freeze({
    type: P('choix', true, { valeurs: TYPES_CLASSEMENT_PWA }),
    titre: P('texte', false, { limite: LIMITES.titre }),
    rattachement: P('rattachement', false),
    aucun: P('booleen', false),
    sous_dossier: P('chemin', false, { limite: LIMITE_SOUS_DOSSIER }),
    categorie: P('choix', false, { valeurs: CATEGORIES }),
    echeance: P('date', false),
    taille: P('choix', false, { valeurs: TAILLES }),
    attend: P('texte', false, { limite: LIMITES.attend }),
    responsable: P('choix', false, { valeurs: RESPONSABLES }),
    motif: P('texte', false, { limite: LIMITES.motif }),
    genre: P('choix', false, { valeurs: GENRES_MEDIA }),
  }),
  ecarter: Object.freeze({
    motif: P('texte', false, { limite: LIMITES.motif }),
  }),
  deplacer_carte: Object.freeze({
    colonne: P('choix', true, { valeurs: COLONNES }),
  }),
  creer_action: Object.freeze({
    titre: P('texte', true, { limite: LIMITES.titre, nonVide: true }),
    corps: P('texte', false, { limite: LIMITES.corps }),
    rattachement: P('rattachement', false),
    sous_dossier: P('chemin', false, { limite: LIMITE_SOUS_DOSSIER }),
    categorie: P('choix', false, { valeurs: CATEGORIES }),
    echeance: P('date', false),
    taille: P('choix', false, { valeurs: TAILLES }),
    attend: P('texte', false, { limite: LIMITES.attend }),
    responsable: P('choix', false, { valeurs: RESPONSABLES }),
  }),
  modifier_carte: Object.freeze({
    titre: P('texte', false, { limite: LIMITES.titre, nonVide: true }),
    echeance: P('date', false, { vide: true }),
    attend: P('texte', false, { limite: LIMITES.attend, vide: true }),
    taille: P('choix', false, { valeurs: TAILLES, vide: true }),
    responsable: P('choix', false, { valeurs: RESPONSABLES }),
  }),
  // Un booléen, obligatoire : `true` confie la carte à l'IA, `false` la reprend. Le geste
  // ne nomme personne, ce fichier non plus (contrat du lot 2, §3). Confier demande une
  // action, reprendre n'en admet pas (contrat du lot 3, §2 ; regleDuVerbe).
  assigner: Object.freeze({
    ia: P('booleen', true),
    action: P('nom', false),
    consigne: P('texte', false, { limite: LIMITES.consigne_carte }),
  }),
  // Les champs admis dépendent de la nature de la proposition : l'écran n'envoie que ceux
  // qu'elle porte, et le Mac reste seul juge (contrat du lot 3, §2).
  valider_sortie: Object.freeze({
    titre: P('texte', false, { limite: LIMITES.titre, nonVide: true }),
    corps: P('texte', false, { limite: LIMITES.corps }),
    type: P('choix', false, { valeurs: TYPES_RANGEE }),
    rattachement: P('rattachement', false),
    aucun: P('booleen', false),
    sous_dossier: P('chemin', false, { limite: LIMITE_SOUS_DOSSIER }),
    categorie: P('choix', false, { valeurs: CATEGORIES }),
    echeance: P('date', false),
    taille: P('choix', false, { valeurs: TAILLES }),
    attend: P('texte', false, { limite: LIMITES.attend }),
    // Lot 4, §3 : ranger un texte comme note, au dossier que le geste nomme.
    garder: P('booleen', false),
  }),
  relancer_sortie: Object.freeze({
    consigne: P('texte', true, { limite: LIMITES.consigne, nonVide: true }),
  }),
  ecarter_sortie: Object.freeze({
    motif: P('texte', false, { limite: LIMITES.motif }),
  }),
  // Sans paramètre, le résultat est archivé ; avec `garder`, il devient d'abord une note.
  ranger_resultat: Object.freeze({
    garder: P('booleen', false),
    rattachement: P('rattachement', false),
    aucun: P('booleen', false),
    sous_dossier: P('chemin', false, { limite: LIMITE_SOUS_DOSSIER }),
  }),
  demander_action: Object.freeze({
    action: P('choix', true, { valeurs: ACTIONS_DEMANDE }),
    texte: P('texte', false, { limite: LIMITES.texte_action }),
    source: P('chemin', false, { limite: LIMITE_CHEMIN }),
  }),
});

// Nature de la cible par verbe (§2.4) ; null pour un verbe qui crée.
export const NATURE_CIBLE = Object.freeze({
  capturer: null,
  valider_classement: 'entree',
  ecarter: 'entree',
  deplacer_carte: 'carte',
  creer_action: null,
  modifier_carte: 'carte',
  assigner: 'carte',
  valider_sortie: 'sortie',
  relancer_sortie: 'sortie',
  ecarter_sortie: 'sortie',
  ranger_resultat: 'resultat',
  demander_action: null,
});

// Une cible désignée par un chemin vit dans un seul dossier (§2.4 ; contrat du lot 3, §2).
const DOSSIER_CIBLE = Object.freeze({ entree: '00-inbox/', sortie: '_outbox/', resultat: '_briefs/' });

// Caractères de contrôle (hors saut de ligne et tabulation), et caractères de
// direction U+202A à U+202E et U+2066 à U+2069, que l'applicateur refuse aussi :
// un texte qui en porte s'affiche autrement qu'il ne s'écrit.
const CONTROLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const RATTACHEMENT = /^(project|area|resource):[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const EMPREINTE = /^[0-9a-f]{16}$/;

export class GesteInvalide extends Error {
  constructor(code, message, parametre) {
    super(message);
    this.name = 'GesteInvalide';
    this.code = code;
    this.parametre = parametre || null;
  }
}

function longueur(s) { return [...s].length; }

function dateValide(s) {
  const m = DATE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function refus(nom) { return new GesteInvalide('parametres', 'paramètre refusé : ' + nom, nom); }

/* La forme du contrat du lot 4, §5 : de 1 à 8 objets {nom, taille, sha256}, sans doublon. */
function fichiersValides(v) {
  if (!Array.isArray(v) || !v.length || v.length > LIMITES_FICHIERS.nombre) return false;
  const vus = new Set();
  let total = 0;
  for (const f of v) {
    if (!f || typeof f !== 'object' || Object.keys(f).sort().join(',') !== 'nom,sha256,taille') return false;
    if (typeof f.nom !== 'string' || !f.nom || longueur(f.nom) > LIMITES_FICHIERS.nom || /[\n\t]/.test(f.nom) || CONTROLE.test(f.nom)) return false;
    if (!EXTENSIONS_FICHIERS.some((e) => f.nom.toLowerCase().endsWith(e))) return false;
    if (!Number.isInteger(f.taille) || f.taille < 1 || f.taille > LIMITES_FICHIERS.octets) return false;
    if (!/^[0-9a-f]{64}$/.test(f.sha256) || vus.has(f.sha256)) return false;
    vus.add(f.sha256);
    total += f.taille;
  }
  return total <= LIMITES_FICHIERS.total;
}

function verifierValeur(nom, regle, v) {
  if (regle.type === 'fichiers') {
    if (!fichiersValides(v)) throw refus(nom);
    return;
  }
  if (regle.type === 'booleen') {
    if (typeof v !== 'boolean') throw refus(nom);
    return;
  }
  if (typeof v !== 'string') throw refus(nom);
  if (CONTROLE.test(v)) throw refus(nom);
  if (v === '' && regle.vide) return;
  switch (regle.type) {
    case 'choix':
      if (!regle.valeurs.includes(v)) throw refus(nom);
      return;
    case 'nom':
      if (!NOM_ACTION.test(v)) throw refus(nom);
      return;
    case 'date':
      if (!dateValide(v)) throw refus(nom);
      return;
    case 'creneau':
      if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(v) || !dateValide(v.slice(0, 10))) throw refus(nom);
      return;
    case 'rattachement':
      if (!RATTACHEMENT.test(v)) throw refus(nom);
      return;
    case 'chemin':
      if (v.includes('..') || v.startsWith('/') || v.includes('\\')) throw refus(nom);
      if (regle.limite !== null && longueur(v) > regle.limite) throw refus(nom);
      return;
    case 'texte':
      if (regle.nonVide && !v.trim()) throw refus(nom);
      if (regle.limite !== null && longueur(v) > regle.limite) throw refus(nom);
      return;
    default:
      throw refus(nom);
  }
}

/*
 * Paramètres contrôlés, dans l'ordre de PARAMETRES. undefined et null valent
 * « absent », y compris pour un nom hors de la liste du verbe : il n'est pas émis.
 */
function parametresPropres(verbe, parametres) {
  const regles = PARAMETRES[verbe];
  const source = parametres || {};
  if (typeof source !== 'object' || Array.isArray(source)) throw new GesteInvalide('forme', 'paramètres mal formés');
  for (const nom of Object.keys(source)) {
    const absent = source[nom] === undefined || source[nom] === null;
    if (!absent && !Object.prototype.hasOwnProperty.call(regles, nom)) throw refus(nom);
  }
  const propres = {};
  for (const nom of Object.keys(regles)) {
    const v = Object.prototype.hasOwnProperty.call(source, nom) ? source[nom] : undefined;
    if (v === undefined || v === null) {
      if (regles[nom].obligatoire) throw refus(nom);
      continue;
    }
    verifierValeur(nom, regles[nom], v);
    propres[nom] = v;
  }
  if (verbe === 'modifier_carte' && !Object.keys(propres).length) {
    throw new GesteInvalide('parametres', 'aucune modification demandée');
  }
  regleDuVerbe(verbe, propres);
  return propres;
}

/* Les règles qui lient deux paramètres d'un même verbe (contrat du lot 3, §2). */
function regleDuVerbe(verbe, p) {
  // Un Media porte son genre, et seul un Media en porte un.
  if (verbe === 'capturer' && (p.type === 'media') !== (p.genre !== undefined)) throw refus('genre');
  if (verbe === 'valider_classement' && p.genre !== undefined && p.type !== 'media') throw refus('genre');
  if (verbe === 'capturer' && (p.debut !== undefined || p.fin !== undefined)) {
    if (p.type !== 'meeting' || p.debut === undefined) throw refus('debut');
    if (p.fin === undefined || p.fin <= p.debut) throw refus('fin');
  }
  if (verbe === 'assigner') {
    if (p.ia && p.action === undefined) throw new GesteInvalide('parametres', 'choisir une action', 'action');
    if (!p.ia && p.action !== undefined) throw refus('action');
    if (!p.ia && p.consigne !== undefined) throw refus('consigne');
  }
  if (verbe === 'demander_action' && DEMANDES_AVEC_TEXTE.includes(p.action) && !String(p.texte || '').trim()) throw refus('texte');
  if (verbe === 'valider_sortie' || verbe === 'ranger_resultat') {
    if (p.aucun === true && p.rattachement !== undefined) throw refus('rattachement');
    if (p.garder === true && p.aucun !== true && p.rattachement === undefined) throw refus('garder');
  }
  if (verbe === 'ranger_resultat' && p.garder !== true && Object.keys(p).length) throw refus('garder');
  // `type` vaut pour une note proposée et pour un classement. La cible ne dit pas la nature :
  // ici, seul se voit un champ d'action sur ce qui n'en est pas une ; l'écran fait le reste.
  if (verbe === 'valider_sortie' && p.type !== undefined && p.type !== 'task'
    && ['categorie', 'echeance', 'taille', 'attend'].some((nom) => p[nom] !== undefined)) throw refus('type');
}

function ciblePropre(verbe, cible) {
  const nature = NATURE_CIBLE[verbe];
  if (nature === null) {
    if (cible !== null && cible !== undefined) throw new GesteInvalide('forme', 'ce verbe ne prend pas de cible');
    return null;
  }
  if (!cible || typeof cible !== 'object') throw new GesteInvalide('forme', 'cible manquante');
  const cles = Object.keys(cible).sort().join(',');
  if (cles !== 'cle,empreinte,nature') throw new GesteInvalide('forme', 'cible mal formée');
  if (cible.nature !== nature) throw new GesteInvalide('forme', 'cible de nature inattendue');
  if (typeof cible.cle !== 'string' || !cible.cle || CONTROLE.test(cible.cle)) {
    throw new GesteInvalide('forme', 'cible mal formée');
  }
  // Un chemin relatif sous le dossier de sa nature (le Mac le revérifie).
  const dossier = DOSSIER_CIBLE[nature];
  if (dossier && (!cible.cle.startsWith(dossier) || cible.cle.includes('..') || cible.cle.includes('\\'))) {
    throw new GesteInvalide('forme', 'cible hors de ' + dossier.slice(0, -1));
  }
  if (typeof cible.empreinte !== 'string' || !EMPREINTE.test(cible.empreinte)) {
    throw new GesteInvalide('forme', 'empreinte absente : recharger l\'état');
  }
  return { nature: cible.nature, cle: cible.cle, empreinte: cible.empreinte };
}

function verbeActif(verbe) {
  if (typeof verbe !== 'string' || !VERBES_ACTIFS.includes(verbe)) {
    throw new GesteInvalide('verbe_hors_liste', 'verbe hors de la liste fermée');
  }
}

function hex(octets) {
  return Array.from(octets, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function nouvelId(date = new Date()) {
  const compact = date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return compact + '-' + hex(crypto.getRandomValues(new Uint8Array(4)));
}

export function cheminDuGeste(id) {
  if (typeof id !== 'string' || !FORME_ID.test(id)) throw new GesteInvalide('forme', 'identifiant de geste mal formé');
  return DOSSIER_GESTES + '/' + id.slice(0, 4) + '-' + id.slice(4, 6) + '/' + id + '.json';
}

/*
 * Rend le geste prêt à mettre en file, champs dans l'ordre de §2.1.
 * Lève GesteInvalide (code, message, parametre) au premier écart.
 */
export function construire(verbe, parametres, cible) {
  verbeActif(verbe);
  const propres = parametresPropres(verbe, parametres);
  const c = ciblePropre(verbe, cible);
  const maintenant = new Date();
  const geste = {
    v: VERSION_GESTE,
    id: nouvelId(maintenant),
    cree_le: maintenant.toISOString(),
    channel: 'pwa',
    verbe: verbe,
    cible: c,
    parametres: propres,
  };
  verifier(geste);
  return geste;
}

/* Contrôle un geste déjà construit (avant la mise en file, et dans les essais). */
export function verifier(geste) {
  if (!geste || typeof geste !== 'object' || Array.isArray(geste)) throw new GesteInvalide('forme', 'geste mal formé');
  const attendus = ['v', 'id', 'cree_le', 'channel', 'verbe', 'cible', 'parametres'];
  if (Object.keys(geste).join(',') !== attendus.join(',')) throw new GesteInvalide('forme', 'champs du geste inattendus');
  if (geste.v !== VERSION_GESTE) throw new GesteInvalide('version', 'version de geste inconnue');
  if (geste.channel !== 'pwa') throw new GesteInvalide('channel', 'canal non admis');
  cheminDuGeste(geste.id);
  if (typeof geste.cree_le !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(geste.cree_le)) {
    throw new GesteInvalide('forme', 'horodatage mal formé');
  }
  if (geste.cree_le.slice(0, 19).replace(/[-:]/g, '') + 'Z' !== geste.id.slice(0, 16)) {
    throw new GesteInvalide('forme', 'identifiant et horodatage en désaccord');
  }
  verbeActif(geste.verbe);
  const propres = parametresPropres(geste.verbe, geste.parametres);
  if (Object.keys(propres).length !== Object.keys(geste.parametres).length) throw new GesteInvalide('parametres', 'paramètre vide');
  ciblePropre(geste.verbe, geste.cible);
  if (new TextEncoder().encode(JSON.stringify(geste)).length > TAILLE_MAX_OCTETS) {
    throw new GesteInvalide('forme', 'geste de plus de 1 Mio');
  }
  return true;
}
