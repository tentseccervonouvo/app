/*
 * Écran Tâches (L1-23, L1-17 ; contrat §9.4 ; lot 2 : L2-02, L2-04, L2-05 ; lot 3 : L3-29).
 *
 * Les colonnes dans l'ordre du Mac (`taches.ordre`), précédées de « Expected today » en
 * miroir, calculé sur la date du téléphone comme `taches._du_jour` : échéance aujourd'hui
 * ou passée, hors Done. Sections repliables ; aucun balayage, chaque geste a son bouton
 * dans la fiche de la carte. Ni archivage ni objectif sur le téléphone.
 * Une carte garde sa place jusqu'au nouvel état et porte le badge de son geste (T28).
 */

import * as geste from '../noyau/geste.js';
import { LIMITES } from '../noyau/config.js';
import * as commun from './commun.js';

const { n } = commun;

const NOM_DU_JOUR = 'Expected today'; // `taches.AUJOURDHUI`, si l'état ne le porte pas

/* ------------------------------ Fonctions pures ------------------------------ */

function rangs(ordre) {
  const r = new Map();
  (ordre || []).forEach((nom, i) => r.set(nom, i));
  return r;
}

/*
 * Les sections de l'écran : [{nom, miroir, sous, cartes}]. La première est la colonne du jour,
 * les suivantes les colonnes de l'état triées par `taches.ordre` (une colonne absente de
 * l'ordre vient après, dans l'ordre du fichier). Chaque carte reçoit `colonne`, et dans le
 * miroir `tard` (échéance passée). `sous` est le sous-titre de la section, '' sans.
 */
export function grouper(etat, jour) {
  const t = etat && etat.taches;
  if (!t) return [];
  const colonnes = t.colonnes || [];
  const ordre = t.ordre || [];
  const rang = rangs(ordre);
  const pos = (nom) => (rang.has(nom) ? rang.get(nom) : ordre.length);

  const miroir = [];
  for (const col of colonnes) {
    if (col.nom === commun.COLONNE_FAITE) continue;
    for (const carte of col.cartes || []) {
      const e = String(carte.echeance || '');
      if (!e || e > jour) continue;
      miroir.push(Object.assign({}, carte, { colonne: col.nom, tard: e < jour }));
    }
  }
  miroir.sort((a, b) => {
    if (a.echeance !== b.echeance) return a.echeance < b.echeance ? -1 : 1;
    if (a.colonne !== b.colonne) return a.colonne < b.colonne ? -1 : 1;
    return 0;
  });

  const triees = colonnes.map((c, i) => ({ c, i })).sort((a, b) => (pos(a.c.nom) - pos(b.c.nom)) || (a.i - b.i));
  const sections = [{ nom: t.colonne_du_jour || NOM_DU_JOUR, miroir: true, sous: 'miroir', cartes: miroir }];
  for (const { c } of triees) {
    sections.push({
      nom: c.nom, miroir: false, sous: c.slug === commun.SLUG_EXPRESS ? commun.SOUS_TITRE_EXPRESS : '',
      cartes: (c.cartes || []).map((k) => Object.assign({}, k, { colonne: c.nom })),
    });
  }
  return sections;
}

/* Les colonnes vers lesquelles déplacer une carte : `listes.colonnes`, dans l'ordre
   affiché, sans la sienne. */
export function colonnesCible(etat, carte) {
  const colonnes = (etat && etat.listes && etat.listes.colonnes) || [];
  const ordre = (etat && etat.taches && etat.taches.ordre) || [];
  const rang = rangs(ordre);
  const pos = (nom) => (rang.has(nom) ? rang.get(nom) : ordre.length);
  return colonnes
    .map((nom, i) => ({ nom, i }))
    .sort((a, b) => (pos(a.nom) - pos(b.nom)) || (a.i - b.i))
    .map((x) => x.nom)
    .filter((nom) => nom !== carte.colonne);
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
 * Paramètres d'une modification : seulement ce qui change. Échéance et attente vides
 * veulent dire « retire » (§2.5) ; l'attente ne se modifie que sous « On Hold ».
 * L'échéance ne part que si le champ a été touché (`echeanceModifiee`) : Chrome vide
 * un champ date dont la valeur lue n'est pas AAAA-MM-JJ, et ce vide n'est pas un retrait.
 */
export function parametresModification(carte, s) {
  const p = {};
  const titre = String(s.titre || '').trim();
  if (titre && titre !== carte.titre) p.titre = titre;
  const ech = String(s.echeance || '');
  if (s.echeanceModifiee === true && ech !== String(carte.echeance || '')) p.echeance = ech;
  if (carte.colonne === commun.COLONNE_ATTENTE && s.attend !== undefined) {
    const attend = String(s.attend || '').trim();
    if (attend !== String(carte.attend || '')) p.attend = attend;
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
  if (attend && s.categorie === commun.CATEGORIE_ATTENTE) p.attend = attend;
  return p;
}

export function erreurAction(s) {
  if (!String(s.titre || '').trim()) return 'Dis quoi : le titre est obligatoire.';
  if (s.categorie === commun.CATEGORIE_ATTENTE && !String(s.attend || '').trim()) {
    return commun.COLONNE_ATTENTE + ' demande « En attente de ».';
  }
  return null;
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let ouvertes = null;     // sections dépliées, gardées le temps de la session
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

function meta(carte, miroir, jour) {
  const m = n('span', 'm');
  if (miroir) m.appendChild(n('span', '', carte.colonne));
  if (carte.echeance) {
    const tard = carte.echeance < jour;
    m.appendChild(n('span', tard ? 'ech' : '', (tard ? 'échue · ' : 'échéance ') + carte.echeance));
  }
  if (carte.attend) m.appendChild(n('span', '', 'attend : ' + carte.attend));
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
  if (!attendu && (p.ia ? carteConfiee(carte) && carte.ia_action === p.action && !p.consigne : !carteConfiee(carte))) {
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
  zone.appendChild(n('p', 'aide', 'Une passe s\'en occupe, puis le résultat arrive dans Sortie.'));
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
  const actions = commun.actionsCarte(etat);
  const zone = n('div', '');
  const moi = commun.bouton(commun.CHOIX_MOI, confiee ? '' : 'on', () => assigner(carte, { ia: false }));
  moi.setAttribute('aria-pressed', String(!confiee));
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

function ouvrirFiche(carte, etat) {
  fermerFeuille();
  feuille = commun.feuilleBas(hote, carte.titre || carte.id, surFermeture);
  const corps = feuille.corps;
  const listes = etat.listes || {};
  ligneInfo(corps, 'Colonne', carte.colonne);
  ligneInfo(corps, 'Échéance', carte.echeance);
  ligneInfo(corps, 'En attente de', carte.attend);
  ligneInfo(corps, 'Dossier', commun.libelleRattachement(listes, carte.rattachement));

  const badges = commun.noeudsBadges(entreesCourantes, 'carte', carte.id);
  for (const badge of badges) corps.appendChild(badge);
  if (badges.length) corps.appendChild(n('p', 'aide', 'La carte garde sa place jusqu\'au prochain état lu. Un autre geste reste possible ; le Mac les applique dans l\'ordre.'));

  const verrouille = contexte.verrouille();
  if (verrouille) {
    corps.appendChild(n('p', 'aide', 'Déverrouille l\'app pour agir sur cette carte.'));
  } else {
    reglageAssigne(corps, carte, etat);

    // Déplacer vers
    corps.appendChild(n('div', 'sec', 'Déplacer vers'));
    const chips = n('div', 'chips');
    for (const nom of colonnesCible(etat, carte)) {
      chips.appendChild(commun.bouton(nom, 'chip', async () => {
        const texte = 'Déplacé « ' + carte.titre + ' » vers ' + nom;
        if (await mettreEnFile('deplacer_carte', { colonne: nom }, cibleDe(carte), texte)) fermerFeuille();
      }));
    }
    corps.appendChild(chips);
    if (!carte.attend) corps.appendChild(n('p', 'aide', commun.COLONNE_ATTENTE + ' demande « En attente de » : sans lui, le Mac déplace la carte et te le signale.'));

    // Modifier : titre, échéance, attente sous « On Hold »
    corps.appendChild(n('div', 'sec', 'Modifier'));
    const titre = commun.saisie('text', carte.titre, { maxlength: '300', autocomplete: 'off' });
    corps.appendChild(commun.champ('Titre', titre));
    const ech = commun.saisie('date', carte.echeance || '');
    let echeanceModifiee = false;
    const toucher = () => { echeanceModifiee = true; };
    ech.addEventListener('input', toucher);
    ech.addEventListener('change', toucher);
    corps.appendChild(commun.champ('Échéance', ech));
    let attend = null;
    if (carte.colonne === commun.COLONNE_ATTENTE) {
      attend = commun.saisie('text', carte.attend || '', { maxlength: '200', placeholder: 'qui (slug)', autocomplete: 'off' });
      corps.appendChild(commun.champ('En attente de', attend));
    }
    const gestes = n('div', 'gestes');
    gestes.appendChild(commun.bouton('Enregistrer', 'primary', async () => {
      const p = parametresModification(carte, { titre: titre.value, echeance: ech.value, echeanceModifiee, attend: attend ? attend.value : undefined });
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
    .concat((listes.categories || []).map(([v, l]) => ({ valeur: v, libelle: l }))), '');
  corps.appendChild(commun.champ('Colonne', selCat));
  const lignes = n('div', 'ligne-champs');
  const selTaille = commun.selecteur([{ valeur: '', libelle: '— non dimensionnée' }]
    .concat((listes.tailles || []).map((t) => ({ valeur: t, libelle: commun.libelleTaille(t) }))), '');
  lignes.appendChild(commun.champ('Taille', selTaille));
  const ech = commun.saisie('date', '');
  lignes.appendChild(commun.champ('Échéance', ech));
  corps.appendChild(lignes);
  const attend = commun.saisie('text', '', { maxlength: '200', placeholder: 'qui (slug)', autocomplete: 'off' });
  const champAttend = commun.champ('En attente de', attend);
  corps.appendChild(champAttend);
  const majAttend = () => { champAttend.hidden = selCat.value !== commun.CATEGORIE_ATTENTE; };
  selCat.addEventListener('change', majAttend);
  majAttend();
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

async function rendre() {
  if (!hote) return;
  const cible = hote;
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
  const jour = commun.jourLocal();
  const sections = grouper(etat, jour);
  if (!ouvertes) ouvertes = new Set([sections.length ? sections[0].nom : NOM_DU_JOUR]);

  const barre = n('div', 'barre-taches');
  barre.appendChild(commun.bouton('+ Action', '', () => ouvrirAjout(etat)));
  cible.appendChild(barre);

  const saut = n('div', 'saut');
  const details = new Map();
  for (const s of sections) {
    saut.appendChild(commun.bouton(s.nom + ' ' + s.cartes.length, '', () => {
      const d = details.get(s.nom);
      if (!d) return;
      d.open = true;
      d.scrollIntoView({ block: 'start' });
    }));
  }
  cible.appendChild(saut);

  for (const s of sections) {
    const d = n('details', 'col');
    if (ouvertes.has(s.nom)) d.open = true;
    d.addEventListener('toggle', () => {
      if (d.open) ouvertes.add(s.nom);
      else ouvertes.delete(s.nom);
    });
    const sommaire = n('summary', '', s.nom + ' · ' + s.cartes.length);
    if (s.sous) sommaire.appendChild(n('span', 'sous', s.sous));
    d.appendChild(sommaire);
    if (!s.cartes.length) d.appendChild(n('p', 'vide', 'Aucune carte.'));
    for (const carte of s.cartes) {
      let k;
      if (cartePilotable(carte)) {
        k = commun.bouton('', 'k', () => ouvrirFiche(carte, etat));
      } else {
        k = n('div', 'k fixe');
      }
      k.appendChild(n('span', '', carte.titre || carte.id || ''));
      k.appendChild(meta(carte, s.miroir, jour));
      if (!cartePilotable(carte)) k.appendChild(n('span', 'm', 'carte sans note : sur le Mac'));
      d.appendChild(k);
      details.set(s.nom, d);
    }
    details.set(s.nom, d);
    cible.appendChild(d);
  }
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
