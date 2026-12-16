/*
 * Écran Actions (L1-23, L1-17 ; contrat §9.4 ; lot 2 : L2-04, L2-05 ; lot 3 : L3-29 ;
 * docs/app-v2/lot4-conception.md, §1).
 *
 * La bande Express en haut, hors classement, puis les autres cartes par urgence, importance
 * ou taille : une dimension seule, ou deux croisées. Le choix reste sur ce téléphone et
 * n'écrit rien dans le vault. L'urgence se calcule sur la date du téléphone, jamais stockée.
 * Sections repliables ; aucun balayage, chaque geste a son bouton dans la fiche de la carte.
 * Ni archivage ni objectif sur le téléphone.
 * Une carte garde sa place jusqu'au nouvel état et porte le badge de son geste (T28).
 */

import * as geste from '../noyau/geste.js';
import { LIMITES } from '../noyau/config.js';
import * as stockage from '../noyau/stockage.js';
import * as commun from './commun.js';

const { n } = commun;

/*
 * Les trois dimensions, libellés du Mac (`kanban_add.URGENCES`, `kanban_add.BY_STATUS`).
 * Une taille vide est une carte non dimensionnée. Une carte à classer (colonne Inbox) se range
 * avec Backlog, et son tag le dit. Les cartes Express sont dans leur bande.
 */
export const DIMENSIONS = Object.freeze([
  { cle: 'urgence', nom: 'Urgence', valeurs: [['today', 'Today'], ['semaine', 'This week'], ['plus_tard', 'Later']] },
  { cle: 'importance', nom: 'Importance', valeurs: [['p1', 'Focus'], ['backlog', 'Backlog'], ['idee', 'Ideas']] },
  { cle: 'taille', nom: 'Taille', valeurs: [['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL'], ['', '?']] },
]);
const A_CLASSER = ['inbox', 'À classer'];
const EN_RETARD = ['late', 'Late']; // le tag d'une échéance passée : la carte reste dans Today
export const VUE_PAR_DEFAUT = Object.freeze({ a: 'urgence', b: '' });
const CLE_VUE = 'vue_actions'; // dans le magasin `reglages` : deux noms de dimension, rien du vault

/* ------------------------------ Fonctions pures ------------------------------ */

function rangs(ordre) {
  const r = new Map();
  (ordre || []).forEach((nom, i) => r.set(nom, i));
  return r;
}

/*
 * L'urgence d'une carte à la date `jour` (AAAA-MM-JJ) : `kanban_add.urgence`, ici sur la date
 * du téléphone. Aujourd'hui ou passée, jusqu'à dimanche, puis le reste et les cartes sans date.
 */
export function urgence(echeance, jour) {
  const lire = (texte) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texte || ''));
    if (!m) return null;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toISOString().slice(0, 10) === m[0] ? d : null;
  };
  const due = lire(echeance);
  const ref = lire(jour);
  if (!due || !ref) return 'plus_tard';
  if (due <= ref) return 'today';
  const dimanche = ref.getTime() + ((7 - ref.getUTCDay()) % 7) * 86400000;
  return due.getTime() <= dimanche ? 'semaine' : 'plus_tard';
}

/* Le slug d'importance d'une colonne. Une colonne retirée vaut celle qui la remplace, une
   colonne inconnue est à classer. */
export function importanceDe(colonne) {
  const disparue = commun.COLONNES_DISPARUES[colonne.nom];
  if (disparue) return disparue;
  if (colonne.nom === commun.COLONNE_FAITE) return 'done';
  const connus = ['p1', 'backlog', 'idee', 'inbox'];
  return connus.includes(colonne.slug) ? colonne.slug : 'inbox';
}

/* Vrai pour une carte ouverte de moins de 5 minutes : elle est dans la bande du haut. */
function estExpress(carte) {
  return carte.importance !== 'done' && (carte.taille === commun.TAILLE_EXPRESS || carte.colonne === 'Express');
}

/* Qui s'en charge : 'moi', 'ia', 'delegue', ou '' si l'état ne le dit pas. */
export function responsableDe(carte) {
  if (carteConfiee(carte)) return 'ia';
  return ['moi', 'ia', 'delegue'].includes(carte.responsable) ? carte.responsable : '';
}

/* Les dimensions à proposer : la taille seulement si l'état la porte. */
export function dimensionsDe(etat) {
  const colonnes = (etat && etat.taches && etat.taches.colonnes) || [];
  const taille = colonnes.some((c) => (c.cartes || []).some((k) => typeof k.taille === 'string'));
  return DIMENSIONS.filter((d) => d.cle !== 'taille' || taille);
}

/* La vue à montrer : celle qui est demandée si l'état le permet, sinon la plus proche. */
export function vueAdmise(vue, dimensions) {
  const connue = (cle) => dimensions.some((d) => d.cle === cle);
  const a = vue && connue(vue.a) ? vue.a : VUE_PAR_DEFAUT.a;
  const b = vue && connue(vue.b) && vue.b !== a ? vue.b : '';
  return { a, b };
}

/*
 * Les cartes rangées selon une vue : {express, lignes, faites, dimA, dimB}. `lignes` a une entrée
 * par valeur de la première dimension : {valeur, nom, cartes, cellules}. `cellules` croise la
 * seconde, [] dans une vue simple. Chaque carte n'y est qu'une fois, et reçoit `colonne`,
 * `importance`, `urgence` et `tard`.
 * Tri : l'échéance, sans date à la fin, puis l'importance, puis l'ordre du fichier.
 */
export function classer(etat, jour, vue) {
  const colonnes = (etat && etat.taches && etat.taches.colonnes) || [];
  const importances = DIMENSIONS[1].valeurs.map((v) => v[0]).concat(A_CLASSER[0]);
  const cartes = [];
  for (const col of colonnes) {
    const importance = importanceDe(col);
    for (const k of col.cartes || []) {
      const e = String(k.echeance || '');
      cartes.push(Object.assign({}, k, {
        colonne: col.nom, importance, urgence: urgence(e, jour), tard: !!e && e < jour, rang: cartes.length,
      }));
    }
  }
  const cle = (k) => k.echeance || '9999-99-99';
  const triees = (liste) => liste.slice().sort((x, y) => {
    if (cle(x) !== cle(y)) return cle(x) < cle(y) ? -1 : 1;
    return (importances.indexOf(x.importance) - importances.indexOf(y.importance)) || (x.rang - y.rang);
  });
  const de = (nom) => DIMENSIONS.find((d) => d.cle === nom) || null;
  const valeur = (k, d) => {
    let v = d.cle === 'taille' ? String(k.taille || '') : k[d.cle];
    if (v === A_CLASSER[0]) v = 'backlog';
    return d.valeurs.some((x) => x[0] === v) ? v : d.valeurs[d.valeurs.length - 1][0];
  };
  const dimA = de(vue.a);
  const dimB = vue.b ? de(vue.b) : null;
  const ouvertes = triees(cartes.filter((k) => !estExpress(k) && k.importance !== 'done'));
  return {
    dimA,
    dimB,
    express: triees(cartes.filter(estExpress)),
    faites: cartes.filter((k) => k.importance === 'done'),
    lignes: dimA.valeurs.map(([v, nom]) => {
      const siennes = ouvertes.filter((k) => valeur(k, dimA) === v);
      return {
        valeur: v,
        nom,
        cartes: siennes,
        cellules: dimB ? dimB.valeurs.map(([w, nomB]) => ({ valeur: w, nom: nomB, cartes: siennes.filter((k) => valeur(k, dimB) === w) })) : [],
      };
    }),
  };
}

/* Les tags d'une carte ouverte : [[dimension, valeur, libellé]]. La bande Express dit
   déjà la taille de ses cartes ; une taille absente de l'état n'est pas dite. */
export function tagsDe(carte) {
  if (carte.importance === 'done') return [];
  const tags = [];
  for (const i of [1, 0, 2]) {
    const d = DIMENSIONS[i];
    if (d.cle === 'taille' && (estExpress(carte) || typeof carte.taille !== 'string')) continue;
    let v = d.valeurs.concat([A_CLASSER]).find((x) => x[0] === carte[d.cle]);
    if (d.cle === 'urgence' && carte.tard && carte.urgence === 'today') v = EN_RETARD;
    if (v) tags.push([d.cle, v[0], v[1]]);
  }
  return tags;
}

/* Ce que `attend` veut dire sur cette carte ; '' si elle ne le porte pas. */
export function texteAttente(carte) {
  const r = responsableDe(carte);
  if (r === 'delegue') return 'délégué à ' + (carte.attend || 'préciser');
  if (!carte.attend || carte.importance === 'done') return '';
  // Sans responsable lu, ce champ peut être une attente ou une personne : ne pas trancher.
  return (r ? 'en attente : ' : 'attend : ') + carte.attend;
}

/* Les colonnes vers lesquelles déplacer une carte : `listes.colonnes`, dans l'ordre
   affiché, sans la sienne, ni Inbox (« à classer » ne se choisit pas), ni une colonne que ce téléphone ne sait plus envoyer. */
export function colonnesCible(etat, carte) {
  const colonnes = (etat && etat.listes && etat.listes.colonnes) || [];
  const ordre = (etat && etat.taches && etat.taches.ordre) || [];
  const rang = rangs(ordre);
  const pos = (nom) => (rang.has(nom) ? rang.get(nom) : ordre.length);
  return colonnes
    .map((nom, i) => ({ nom, i }))
    .sort((a, b) => (pos(a.nom) - pos(b.nom)) || (a.i - b.i))
    .map((x) => x.nom)
    .filter((nom) => nom !== carte.colonne && nom !== 'Inbox' && geste.COLONNES.includes(nom));
}

/* Une carte porte un geste si elle a un identifiant de note et une empreinte (§2.4). */
export function cartePilotable(carte) {
  return !!(carte && carte.id && carte.empreinte);
}

/* Une carte confiée à l'IA ; un état sans le champ `ia` vaut « non » (contrat du lot 2, §4). */
export function carteConfiee(carte) {
  return !!carte && carte.ia === true;
}

/* Où en est la carte confiée, d'après le Mac (contrat du lot 3, §4.2) ; '' s'il n'en dit rien. */
export function etatConfiee(carte) {
  return carteConfiee(carte) ? commun.ETATS_CARTE_IA[carte.ia_etat] || '' : '';
}

/* Paramètres d'une carte confiée : l'action choisie, et la consigne si elle porte un texte. */
export function parametresConfier(s) {
  const p = { ia: true, action: s.action };
  const consigne = String(s.consigne || '').trim();
  if (consigne) p.consigne = consigne;
  return p;
}

/*
 * Paramètres d'une modification : seulement ce qui change. Échéance, attente et taille vides
 * veulent dire « retire » (§2.5). La taille et le responsable ne partent que si l'état les
 * porte : sans valeur lue, rien ne dit ce qui change.
 * L'échéance ne part que si le champ a été touché (`echeanceModifiee`) : Chrome vide
 * un champ date dont la valeur lue n'est pas AAAA-MM-JJ, et ce vide n'est pas un retrait.
 */
export function parametresModification(carte, s) {
  const p = {};
  const titre = String(s.titre || '').trim();
  if (titre && titre !== carte.titre) p.titre = titre;
  const ech = String(s.echeance || '');
  if (s.echeanceModifiee === true && ech !== String(carte.echeance || '')) p.echeance = ech;
  if (typeof carte.taille === 'string' && s.taille !== undefined && s.taille !== carte.taille) p.taille = s.taille;
  const responsable = responsableDe(carte);
  if (responsable && responsable !== 'ia' && s.responsable && s.responsable !== responsable) p.responsable = s.responsable;
  if (s.attend !== undefined) {
    const attend = String(s.attend || '').trim();
    // Changer de responsable efface l'ancien nom sur le Mac : celui que le champ montre part avec.
    if (attend !== String(carte.attend || '') || (p.responsable && attend)) p.attend = attend;
  }
  return p;
}

/* Paramètres de « + Action » : les champs vides ne partent pas. */
export function parametresAction(s) {
  const p = { titre: String(s.titre || '').trim() };
  if (String(s.corps || '').trim()) p.corps = String(s.corps);
  if (s.rattachement) {
    p.rattachement = s.rattachement;
    if (s.sous_dossier) p.sous_dossier = s.sous_dossier;
  }
  if (s.categorie) p.categorie = s.categorie;
  if (s.echeance) p.echeance = s.echeance;
  if (s.taille) p.taille = s.taille;
  const attend = String(s.attend || '').trim();
  if (attend) p.attend = attend;
  if (s.responsable === 'delegue') p.responsable = s.responsable;
  return p;
}

export function erreurAction(s) {
  if (!String(s.titre || '').trim()) return 'Dis quoi : le titre est obligatoire.';
  return null;
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let plis = new Map();    // sections dépliées ou repliées à la main, le temps de la session
let vue = null;          // la vue choisie, lue une fois dans `reglages`
let feuille = null;      // feuille du bas ouverte (fiche ou + Action)
let enRetard = false;
let entreesCourantes = [];

function cibleDe(carte) {
  return { nature: 'carte', cle: carte.id, empreinte: carte.empreinte };
}

async function mettreEnFile(verbe, parametres, cible, texte) {
  let g;
  try {
    g = geste.construire(verbe, parametres, cible);
  } catch (err) {
    contexte.annoncer('Geste refusé ici : ' + commun.messageErreur(err));
    return false;
  }
  try {
    return await commun.envoyerGeste(contexte, g, texte);
  } catch (err) {
    contexte.annoncer('Geste non écrit : ' + commun.messageErreur(err));
    return false;
  }
}

function fermerFeuille() {
  if (feuille) feuille.fermer();
}

function surFermeture() {
  feuille = null;
  if (enRetard) {
    enRetard = false;
  }
  rendre();
}

function meta(carte) {
  const m = n('span', 'm');
  for (const [dim, valeur, libelle] of tagsDe(carte)) {
    const t = n('span', 't t-' + dim + '-' + (valeur || 'vide'), libelle);
    t.setAttribute('title', DIMENSIONS.find((d) => d.cle === dim).nom);
    m.appendChild(t);
  }
  // Une colonne retirée, dans un état pas encore migré : son nom reste lisible.
  if (commun.COLONNES_DISPARUES[carte.colonne]) m.appendChild(n('span', '', carte.colonne));
  if (carte.echeance) {
    m.appendChild(n('span', carte.tard ? 'ech' : '', (carte.tard ? 'échue · ' : 'échéance ') + carte.echeance));
  }
  if (texteAttente(carte)) m.appendChild(n('span', '', texteAttente(carte)));
  // La marque dit l'état lu ; ce qui est demandé et pas encore appliqué se lit au badge.
  if (carteConfiee(carte)) {
    m.appendChild(commun.marqueConfiee());
    if (etatConfiee(carte)) m.appendChild(n('span', '', etatConfiee(carte)));
  }
  for (const e of commun.gestesPour(entreesCourantes, 'carte', carte.id)) m.appendChild(n('span', '', commun.texteBadgeGeste(e)));
  return m;
}

function ligneInfo(corps, libelle, valeur) {
  if (!valeur) return;
  const p = n('div', 'petit');
  p.appendChild(n('span', 'muted', libelle + ' : '));
  p.appendChild(n('span', '', valeur));
  corps.appendChild(p);
}

/*
 * Confie la carte à l'IA (`p.ia` vrai) ou la reprend. La file est relue au moment du geste :
 * une demande annulée pendant que la fiche est ouverte ne compte plus. Redemander ce qui
 * est déjà lu, ou déjà en attente du Mac, n'ajoute pas de geste.
 */
async function assigner(carte, p) {
  const ctx = contexte;
  let entrees = [];
  try {
    entrees = (await ctx.file.entrees()) || [];
  } catch (err) {
    entrees = entreesCourantes;
  }
  if (contexte !== ctx) return;
  const attendu = commun.assignerEnAttente(entrees, carte.id);
  const memes = (a) => a.ia === p.ia && (a.action || '') === (p.action || '') && (a.consigne || '') === (p.consigne || '');
  if (attendu && memes(attendu)) {
    ctx.annoncer('Déjà demandé : en attente du Mac.');
    return;
  }
  const aMoi = !carteConfiee(carte) && responsableDe(carte) !== 'delegue';
  if (!attendu && (p.ia ? carteConfiee(carte) && carte.ia_action === p.action && !p.consigne : aMoi)) {
    ctx.annoncer(p.ia ? 'Carte déjà confiée à l\'IA.' : 'Carte déjà à toi.');
    return;
  }
  const texte = p.ia ? 'Confié « ' + carte.titre + ' » à l\'IA' : 'Repris « ' + carte.titre + ' »';
  if (await mettreEnFile('assigner', p, cibleDe(carte), texte)) fermerFeuille();
}

/*
 * Le choix de l'action, qui s'ouvre sous « ✦ IA » : les actions que le Mac liste, aucune
 * présélectionnée, et une consigne facultative (L3-29).
 */
function choixAction(carte, actions) {
  const zone = n('div', 'confier');
  zone.appendChild(n('p', 'aide', 'Choisis l\'action à confier.'));
  const chips = n('div', 'chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Action');
  let choisie = '';
  const boutons = [];
  const consigne = document.createElement('textarea');
  consigne.maxLength = LIMITES.consigne_carte;
  const envoi = commun.bouton('Confier à l\'IA', 'primary', () => (choisie
    ? assigner(carte, parametresConfier({ action: choisie, consigne: consigne.value }))
    : undefined));
  const maj = () => {
    for (const b of boutons) {
      b.classList.toggle('on', b.dataset.action === choisie);
      b.setAttribute('aria-pressed', String(b.dataset.action === choisie));
    }
    envoi.disabled = !choisie;
  };
  for (const [slug, libelle] of actions) {
    const b = commun.bouton(String(libelle), 'chip', () => { choisie = slug; maj(); });
    b.dataset.action = slug;
    boutons.push(b);
    chips.appendChild(b);
  }
  zone.appendChild(chips);
  zone.appendChild(commun.champ('Consigne (facultatif)', consigne));
  const g = n('div', 'gestes');
  g.appendChild(envoi);
  zone.appendChild(g);
  zone.appendChild(n('p', 'aide', 'Une passe ou le Mac s\'en occupe, puis le résultat arrive dans Sortie.'));
  maj();
  return zone;
}

/* Le réglage de l'assigné : « Moi » ou « ✦ IA ». Le choix marqué est celui de l'état lu. */
function reglageAssigne(corps, carte, etat) {
  corps.appendChild(n('div', 'sec', 'Assigné'));
  const seg = n('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Assigné');
  const confiee = carteConfiee(carte);
  const aMoi = !confiee && responsableDe(carte) !== 'delegue';
  const actions = commun.actionsCarte(etat);
  const zone = n('div', '');
  const moi = commun.bouton(commun.CHOIX_MOI, aMoi ? 'on' : '', () => assigner(carte, { ia: false }));
  moi.setAttribute('aria-pressed', String(aMoi));
  const ia = commun.bouton(commun.CHOIX_IA, confiee ? 'on ia-on' : '', () => {
    const ouvrir = !zone.firstChild;
    while (zone.firstChild) zone.removeChild(zone.firstChild);
    if (ouvrir) zone.appendChild(choixAction(carte, actions));
    ia.setAttribute('aria-expanded', String(ouvrir));
  });
  ia.setAttribute('aria-pressed', String(confiee));
  seg.appendChild(moi);
  seg.appendChild(ia);
  corps.appendChild(seg);
  if (confiee) {
    ligneInfo(corps, 'Action', carte.ia_action ? commun.libelleDe(actions, carte.ia_action) : '');
    ligneInfo(corps, 'Où elle en est', etatConfiee(carte));
  }
  if (carte.colonne === commun.COLONNE_FAITE) {
    // Le Mac refuse de confier une carte faite (contrat du lot 2, §3) ; la reprendre reste permis.
    ia.disabled = true;
    corps.appendChild(n('p', 'aide', 'Une carte de ' + commun.COLONNE_FAITE + ' ne se confie pas à l\'IA.'));
  } else if (!actions.length) {
    // Le Mac ne liste aucune action : il refuserait une carte confiée sans elle.
    ia.disabled = true;
    corps.appendChild(n('p', 'aide', 'Le vault lu ne liste aucune action à confier : mets d\'abord le Mac à jour.'));
  } else {
    ia.setAttribute('aria-expanded', 'false');
    corps.appendChild(zone);
  }
}

const LISTE_TACHES = 'taches-ouvertes';

/* Les titres des autres cartes ouvertes, que propose « En attente de ». Le Mac fait d'un titre
   choisi un lien vers la tâche ; tout autre texte reste du texte. */
function listeTaches(etat, carte) {
  const liste = n('datalist', '');
  liste.id = LISTE_TACHES;
  for (const col of etat.taches.colonnes) {
    if (col.nom === commun.COLONNE_FAITE) continue;
    for (const k of col.cartes || []) {
      if (!k.id || k.id === carte.id) continue;
      const option = n('option', '');
      option.value = String(k.titre || '');
      liste.appendChild(option);
    }
  }
  return liste;
}

function ouvrirFiche(carte, etat) {
  fermerFeuille();
  feuille = commun.feuilleBas(hote, carte.titre || carte.id, surFermeture);
  const corps = feuille.corps;
  const listes = etat.listes || {};
  const resp = responsableDe(carte);
  ligneInfo(corps, carte.colonne === commun.COLONNE_FAITE ? 'Statut' : 'Importance',
    carte.importance === A_CLASSER[0] ? A_CLASSER[1] : carte.colonne);
  ligneInfo(corps, 'Échéance', carte.echeance);
  if (typeof carte.taille === 'string') ligneInfo(corps, 'Taille', carte.taille ? commun.libelleTaille(carte.taille) : 'non dimensionnée');
  ligneInfo(corps, commun.libelleAttente(resp), carte.attend || (resp === 'delegue' ? 'à préciser' : ''));
  ligneInfo(corps, 'Dossier', commun.libelleRattachement(listes, carte.rattachement));

  const badges = commun.noeudsBadges(entreesCourantes, 'carte', carte.id);
  for (const badge of badges) corps.appendChild(badge);
  if (badges.length) corps.appendChild(n('p', 'aide', 'La carte garde sa place jusqu\'au prochain état lu. Un autre geste reste possible ; le Mac les applique dans l\'ordre.'));

  const verrouille = contexte.verrouille();
  if (verrouille) {
    corps.appendChild(n('p', 'aide', 'Déverrouille l\'app pour agir sur cette carte.'));
  } else {
    reglageAssigne(corps, carte, etat);

    // L'importance : la colonne du tableau, donc un déplacement.
    corps.appendChild(n('div', 'sec', carte.colonne === commun.COLONNE_FAITE ? 'Rouvrir en' : 'Importance'));
    const chips = n('div', 'chips');
    const deplacer = (nom, classe) => commun.bouton(nom, classe, async () => {
      const texte = 'Déplacé « ' + carte.titre + ' » vers ' + nom;
      if (await mettreEnFile('deplacer_carte', { colonne: nom }, cibleDe(carte), texte)) fermerFeuille();
    });
    const cibles = colonnesCible(etat, carte);
    for (const nom of cibles) {
      if (nom !== commun.COLONNE_FAITE) chips.appendChild(deplacer(nom, 'chip'));
    }
    corps.appendChild(chips);
    // « Done » est un statut, pas une importance : son bouton est à part.
    if (cibles.includes(commun.COLONNE_FAITE)) {
      corps.appendChild(n('div', 'sec', 'Statut'));
      const statut = n('div', 'chips');
      statut.appendChild(deplacer(commun.COLONNE_FAITE, 'chip'));
      corps.appendChild(statut);
    }

    // Modifier : titre, échéance, taille, responsable, attente
    corps.appendChild(n('div', 'sec', 'Modifier'));
    const titre = commun.saisie('text', carte.titre, { maxlength: '300', autocomplete: 'off' });
    corps.appendChild(commun.champ('Titre', titre));
    const ech = commun.saisie('date', carte.echeance || '');
    let echeanceModifiee = false;
    const toucher = () => { echeanceModifiee = true; };
    ech.addEventListener('input', toucher);
    ech.addEventListener('change', toucher);
    corps.appendChild(commun.champ('Échéance', ech));
    let taille = null;
    if (typeof carte.taille === 'string') {
      taille = commun.selecteur([{ valeur: '', libelle: '? non dimensionnée' }]
        .concat((listes.tailles || []).map((t) => ({ valeur: t, libelle: commun.libelleTaille(t) }))), carte.taille);
      corps.appendChild(commun.champ('Taille', taille));
    }
    // Une carte confiée à l'IA se reprend par « Assigné », juste au-dessus.
    let selResp = null;
    if (resp && resp !== 'ia') {
      selResp = commun.selecteur(commun.CHOIX_RESPONSABLE, resp);
      corps.appendChild(commun.champ('Responsable', selResp));
    }
    const attend = commun.saisie('text', carte.attend || '', { maxlength: '200', placeholder: 'une tâche, ou du texte', autocomplete: 'off' });
    corps.appendChild(listeTaches(etat, carte));
    attend.setAttribute('list', LISTE_TACHES);
    corps.appendChild(commun.champAttente(attend, selResp));
    const gestes = n('div', 'gestes');
    gestes.appendChild(commun.bouton('Enregistrer', 'primary', async () => {
      const p = parametresModification(carte, {
        titre: titre.value, echeance: ech.value, echeanceModifiee, attend: attend.value,
        taille: taille ? taille.value : undefined, responsable: selResp ? selResp.value : '',
      });
      if (!Object.keys(p).length) {
        contexte.annoncer('Rien à modifier.');
        return;
      }
      if (await mettreEnFile('modifier_carte', p, cibleDe(carte), 'Modifié « ' + carte.titre + ' »')) fermerFeuille();
    }));
    corps.appendChild(gestes);
  }

  // Lire la note : téléchargée à la demande par le jeton B, chemin lu dans l'état.
  if (carte.chemin) {
    const zone = n('div', 'note-lue');
    corps.appendChild(commun.boutonLireNote(contexte, carte.chemin, 'Lire la note', zone));
    corps.appendChild(zone);
  }
  corps.appendChild(n('p', 'aide', 'Archiver une carte : sur le Mac.'));
}

function ouvrirAjout(etat) {
  fermerFeuille();
  feuille = commun.feuilleBas(hote, '+ Action', surFermeture);
  const corps = feuille.corps;
  const listes = etat.listes || {};
  const titre = commun.saisie('text', '', { maxlength: '300', placeholder: 'l\'action, en une ligne', autocomplete: 'off' });
  corps.appendChild(commun.champ('Quoi ?', titre));

  const selRatt = commun.selecteur([{ valeur: '', libelle: '— aucun (20-notes/)' }]
    .concat((listes.rattachements || []).map((r) => ({ valeur: r.valeur, libelle: r.libelle }))), '');
  corps.appendChild(commun.champ('Dossier', selRatt));
  const champSous = n('div', '');
  let selSous = null;
  function majSous() {
    while (champSous.firstChild) champSous.removeChild(champSous.firstChild);
    const sous = commun.sousDossiersDe(listes, selRatt.value);
    selSous = commun.selecteur([{ valeur: '', libelle: '— racine du dossier' }].concat(sous.map((s) => ({ valeur: s, libelle: s }))), '');
    champSous.appendChild(commun.champ('Sous-dossier', selSous));
    champSous.hidden = !selRatt.value || !sous.length;
  }
  selRatt.addEventListener('change', majSous);
  majSous();
  corps.appendChild(champSous);

  const selCat = commun.selecteur([{ valeur: '', libelle: 'Inbox — à trancher plus tard' }]
    .concat(commun.categoriesDe(listes).map(([v, l]) => ({ valeur: v, libelle: l }))), '');
  corps.appendChild(commun.champ('Importance', selCat));
  const lignes = n('div', 'ligne-champs');
  const selTaille = commun.selecteur([{ valeur: '', libelle: '— non dimensionnée' }]
    .concat((listes.tailles || []).map((t) => ({ valeur: t, libelle: commun.libelleTaille(t) }))), '');
  lignes.appendChild(commun.champ('Taille', selTaille));
  const ech = commun.saisie('date', '');
  lignes.appendChild(commun.champ('Échéance', ech));
  corps.appendChild(lignes);
  const attend = commun.saisie('text', '', { maxlength: '200', placeholder: 'qui ou quoi', autocomplete: 'off' });
  const selResp = commun.champsDuLot4(listes) ? commun.selecteur(commun.CHOIX_RESPONSABLE, 'moi') : null;
  if (selResp) corps.appendChild(commun.champ('Responsable', selResp));
  corps.appendChild(commun.champAttente(attend, selResp));
  const texte = document.createElement('textarea');
  texte.maxLength = 200000;
  texte.placeholder = 'contexte, ce qu\'il faut savoir pour la faire (facultatif)';
  corps.appendChild(commun.champ('Corps', texte));

  const erreur = n('p', 'erreur');
  erreur.hidden = true;
  corps.appendChild(erreur);
  const gestes = n('div', 'gestes');
  const ajouter = commun.bouton('Ajouter au tableau', 'primary', async () => {
    const s = {
      titre: titre.value, corps: texte.value, rattachement: selRatt.value, sous_dossier: selSous ? selSous.value : '',
      categorie: selCat.value, echeance: ech.value, taille: selTaille.value, attend: attend.value,
      responsable: selResp ? selResp.value : '',
    };
    const e = erreurAction(s);
    erreur.textContent = e || '';
    erreur.hidden = !e;
    if (e) return;
    const p = parametresAction(s);
    if (await mettreEnFile('creer_action', p, null, 'Action « ' + p.titre + ' » en file')) fermerFeuille();
  });
  if (contexte.verrouille()) ajouter.disabled = true;
  gestes.appendChild(ajouter);
  corps.appendChild(gestes);
  corps.appendChild(n('p', 'aide', contexte.verrouille()
    ? 'Déverrouille l\'app pour ajouter une action.'
    : 'La note naît dans l\'inbox, puis elle est rangée dans son dossier, comme une capture typée. Appliqué au prochain cycle du Mac.'));
  titre.focus();
}

/* La vue gardée sur ce téléphone. Elle ne porte aucune donnée du vault. */
async function lireVue() {
  if (vue) return;
  let lue = null;
  try {
    lue = await stockage.lire('reglages', CLE_VUE);
  } catch (err) {
    lue = null;
  }
  if (!vue) vue = lue ? { a: lue.a, b: lue.b } : Object.assign({}, VUE_PAR_DEFAUT);
}

async function changerVue(neuve, rendreLeFocus) {
  vue = neuve;
  try {
    await stockage.ecrire('reglages', { cle: CLE_VUE, a: vue.a, b: vue.b });
  } catch (err) {
    contexte.annoncer('Vue non gardée pour la prochaine fois : ' + commun.messageErreur(err));
  }
  await rendre();
  rendreLeFocus();
}

let selecteurs = {};

/* Les deux sélecteurs de la vue. */
function choixVue(dimensions, admise) {
  const zone = n('div', 'ligne-champs vues');
  const options = (liste) => liste.map((d) => ({ valeur: d.cle, libelle: d.nom }));
  const a = commun.selecteur(options(dimensions), admise.a);
  const b = commun.selecteur([{ valeur: '', libelle: 'rien' }]
    .concat(options(dimensions.filter((d) => d.cle !== admise.a))), admise.b);
  a.addEventListener('change', () => changerVue(vueAdmise({ a: a.value, b: b.value }, dimensions), () => selecteurs.a.focus()));
  b.addEventListener('change', () => changerVue(vueAdmise({ a: a.value, b: b.value }, dimensions), () => selecteurs.b.focus()));
  selecteurs = { a, b };
  zone.appendChild(commun.champ('Vue', a));
  zone.appendChild(commun.champ('Croisée avec', b));
  return zone;
}

function carteAffichee(carte, etat) {
  const pilotable = cartePilotable(carte);
  const k = pilotable ? commun.bouton('', 'k', () => ouvrirFiche(carte, etat)) : n('div', 'k fixe');
  k.appendChild(n('span', '', carte.titre || carte.id || ''));
  k.appendChild(meta(carte));
  if (!pilotable) k.appendChild(n('span', 'm', 'carte sans note : sur le Mac'));
  return k;
}

function section(cle, nom, cartes, parDefaut, sous) {
  const d = n('details', 'col');
  d.open = plis.has(cle) ? plis.get(cle) : parDefaut;
  // Seul un toucher se retient : poser `open` ici déclenche aussi `toggle`.
  d.addEventListener('toggle', () => { if (d.open !== (plis.has(cle) ? plis.get(cle) : parDefaut)) plis.set(cle, d.open); });
  const sommaire = n('summary', '', nom + ' · ' + cartes.length);
  if (sous) sommaire.appendChild(n('span', 'sous', sous));
  d.appendChild(sommaire);
  return d;
}

function allerA(d, cible) {
  d.open = true;
  cible.scrollIntoView({ block: 'start' });
}

/*
 * Le croisement tient sur un écran étroit en deux temps : ce tableau des nombres, entier à
 * l'écran, puis les cartes en sections empilées. Toucher un nombre amène à ses cartes.
 */
function tableauNombres(rangees, cellules) {
  const t = n('table', 'croisement');
  const tete = n('tr', '');
  tete.appendChild(n('td', ''));
  for (const c of rangees[0].cellules) {
    const th = n('th', '', c.nom);
    th.setAttribute('scope', 'col');
    tete.appendChild(th);
  }
  t.appendChild(tete);
  for (const l of rangees) {
    const tr = n('tr', '');
    const th = n('th', '', l.nom);
    th.setAttribute('scope', 'row');
    tr.appendChild(th);
    for (const c of l.cellules) {
      const td = n('td', '');
      if (c.cartes.length) {
        const b = commun.bouton(String(c.cartes.length), '', () => { const x = cellules.get(l.valeur + ':' + c.valeur); allerA(x.d, x.zone); });
        b.setAttribute('aria-label', l.nom + ', ' + c.nom + ' : ' + c.cartes.length + (c.cartes.length > 1 ? ' cartes' : ' carte'));
        td.appendChild(b);
      } else {
        td.appendChild(n('span', 'muted', '0'));
      }
      tr.appendChild(td);
    }
    t.appendChild(tr);
  }
  return t;
}

async function rendre() {
  if (!hote) return;
  const cible = hote;
  await lireVue();
  if (cible !== hote) return;
  try {
    entreesCourantes = (await contexte.file.entrees()) || [];
  } catch (err) {
    entreesCourantes = [];
  }
  if (cible !== hote || feuille) return;
  while (cible.firstChild) cible.removeChild(cible.firstChild);
  if (contexte.verrouille()) {
    commun.vueVerrouillee(cible, contexte);
    return;
  }
  const courant = contexte.etat.courant() || {};
  const etat = courant.etat;
  if (!etat || !etat.taches) {
    cible.appendChild(n('p', 'aide', 'Aucun tableau lu pour l\'instant.'));
    return;
  }
  const dimensions = dimensionsDe(etat);
  const admise = vueAdmise(vue, dimensions);
  const r = classer(etat, commun.jourLocal(), admise);

  const barre = n('div', 'barre-taches');
  barre.appendChild(commun.bouton('+ Action', '', () => ouvrirAjout(etat)));
  cible.appendChild(barre);

  const remplir = (zone, cartes) => {
    if (!cartes.length) zone.appendChild(n('p', 'vide', 'Aucune carte.'));
    for (const carte of cartes) zone.appendChild(carteAffichee(carte, etat));
  };
  const bande = section('express', 'Express', r.express, true, commun.SOUS_TITRE_EXPRESS);
  bande.classList.add('bande');
  remplir(bande, r.express);
  cible.appendChild(bande);

  cible.appendChild(choixVue(dimensions, admise));
  const apres = [];
  const cellules = new Map();
  const saut = n('div', 'saut');
  r.lignes.forEach((l, i) => {
    const d = section(admise.a + ':' + l.valeur, l.nom, l.cartes, i === 0);
    if (r.dimB) {
      const rangee = n('div', 'cellules');
      for (const c of l.cellules) {
        const zone = n('div', 'cellule' + (c.cartes.length ? '' : ' nulle'));
        zone.appendChild(n('div', 'sec', c.nom + ' · ' + c.cartes.length));
        for (const carte of c.cartes) zone.appendChild(carteAffichee(carte, etat));
        rangee.appendChild(zone);
        cellules.set(l.valeur + ':' + c.valeur, { d, zone });
      }
      d.appendChild(rangee);
    } else {
      remplir(d, l.cartes);
      saut.appendChild(commun.bouton(l.nom + ' ' + l.cartes.length, '', () => allerA(d, d)));
    }
    apres.push(d);
  });
  cible.appendChild(r.dimB ? tableauNombres(r.lignes, cellules) : saut);
  for (const d of apres) cible.appendChild(d);

  const faites = section('done', commun.COLONNE_FAITE, r.faites, false);
  remplir(faites, r.faites);
  cible.appendChild(faites);
  cible.appendChild(n('p', 'aide', 'Pas de balayage : chaque geste a son bouton dans la fiche de la carte. Appliqué au prochain cycle du Mac, et par lui seul.'));
}

export function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  feuille = null;
  return rendre();
}

export function demonter() {
  hote = null;
  contexte = null;
  feuille = null;
  vue = null;
}

// Un nouvel état ne ferme pas une fiche ouverte : il s'affiche à sa fermeture.
export function surEtat() {
  if (feuille) {
    enRetard = true;
    return;
  }
  rendre();
}

export function surFile() {
  if (!feuille) rendre();
}

export function surCoffre() {
  if (!feuille) rendre();
}
