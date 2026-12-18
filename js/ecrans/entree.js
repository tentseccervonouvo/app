/*
 * Écran Inbox, Entrée (L1-21, L1-03, L1-30 ; contrat §9.4).
 *
 * Un élément par entrée de l'état, avec le classement proposé. Valider, Corriger et
 * Écarter mettent un geste en file, ciblé par le chemin et l'empreinte que l'état porte.
 * Une réunion n'a jamais de bouton Valider : « À valider sur le Mac », où se donne son
 * créneau ; elle peut être écartée. Corriger ne propose que des valeurs lues dans l'état.
 */

import * as geste from '../noyau/geste.js';
import * as commun from './commun.js';

const { n } = commun;

/* ------------------------------ Fonctions pures ------------------------------ */

function routable(type, listes) {
  return commun.typesClassement(listes).some((p) => p[0] === type);
}

/*
 * Ce qui empêche de valider l'élément tel qu'il est proposé, ou null. Le cas « réunion »
 * n'est pas ici : l'élément porte alors « À valider sur le Mac » et aucun bouton Valider.
 */
export function obstacleValidation(item, listes) {
  if (!routable(item.type, listes)) return 'Type à choisir avant de valider : il n\'est jamais deviné.';
  if (item.type === 'media' && !item.genre) return 'Genre à choisir avant de valider : ouvre Corriger.';
  return null;
}

/* Paramètres d'une validation telle que proposée : le type seul, le reste n'est pas touché. */
export function parametresValidation(item) {
  return { type: item.type };
}

/*
 * Paramètres d'une correction. saisie : {type, titre, rattachement, sous_dossier,
 * categorie, echeance, taille, responsable, attend, motif}. Comme au board, une valeur vide veut dire
 * « n'y touche pas » ; seul un rattachement retiré s'envoie, par `aucun`.
 * Les champs d'action ne partent que pour une action (le board les désactive ailleurs).
 */
export function parametresCorrection(item, s) {
  const p = { type: s.type };
  const titre = String(s.titre || '').trim();
  if (titre && titre !== item.titre) p.titre = titre;
  const avant = item.rattachement || '';
  const apres = s.rattachement || '';
  if (apres !== avant) {
    if (apres) p.rattachement = apres;
    else p.aucun = true;
  }
  if (!p.aucun && s.sous_dossier && s.sous_dossier !== (item.sous_dossier || '')) p.sous_dossier = s.sous_dossier;
  if (s.type === 'task') {
    if (s.categorie && s.categorie !== item.categorie) p.categorie = s.categorie;
    if (s.echeance && s.echeance !== item.echeance) p.echeance = s.echeance;
    if (s.taille && s.taille !== item.taille) p.taille = s.taille;
    const attend = String(s.attend || '').trim();
    if (s.responsable) p.responsable = s.responsable;
    // Changer de responsable efface l'ancien nom : celui que le champ montre part avec lui.
    if (attend && (attend !== item.attend || s.responsable)) p.attend = attend;
  }
  if (s.type === 'media' && s.genre && s.genre !== (item.genre || '')) p.genre = s.genre;
  const motif = String(s.motif || '').trim();
  if (motif) p.motif = motif;
  return p;
}

/* Ce qui manque à une correction, ou null. */
export function erreurCorrection(item, s, listes) {
  if (!s.type || !routable(s.type, listes)) return 'Choisis un type : il n\'est jamais deviné.';
  if (!String(s.titre || '').trim()) return 'Le nom ne peut pas être vide.';
  if (s.type === 'media' && !s.genre && !item.genre) return 'Choisis le genre du Media.';
  return null;
}

/* Une réunion se valide sur le Mac, avec son créneau, même si l'état ne porte pas
   `sur_mac` (L1-03) : le téléphone ne propose alors qu'Écarter. */
export function aValiderSurMac(item) {
  return !!item && (!!item.sur_mac || item.type === commun.TYPE_REUNION);
}

export function cibleDe(item) {
  return { nature: 'entree', cle: item.chemin, empreinte: item.empreinte };
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let formulaire = null; // chemin de l'élément dont la correction est ouverte
let enRetard = false;  // un nouvel état est arrivé pendant la correction

async function mettreEnFile(item, verbe, parametres, texte) {
  let g;
  try {
    g = geste.construire(verbe, parametres, cibleDe(item));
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

function resume(item, listes) {
  const r = n('div', 'resume');
  const tag = (texte) => { if (texte) r.appendChild(n('span', 'tag', texte)); };
  const ratt = commun.libelleRattachement(listes, item.rattachement);
  tag(ratt ? ratt + (item.sous_dossier ? ' / ' + item.sous_dossier : '') : '');
  if (item.categorie) tag(commun.libelleDe(listes.categories, item.categorie));
  if (item.taille) tag(commun.libelleTaille(item.taille));
  if (item.echeance) tag('échéance ' + item.echeance);
  if (item.attend) tag('attend : ' + item.attend);
  if (item.debut) tag('début ' + String(item.debut).slice(0, 16).replace('T', ' '));
  if (item.confiance && item.confiance !== '—') tag('confiance ' + item.confiance);
  if (item.canal && item.canal !== '—') tag(item.canal);
  return r;
}

function correction(item, listes, carte) {
  const zone = n('div', 'correction');
  const types = commun.typesClassement(listes);
  const routableDeja = types.some((p) => p[0] === item.type);
  const optType = [];
  if (!routableDeja) optType.push({ valeur: '', libelle: 'type à choisir…', desactive: true });
  for (const [v, l] of types) optType.push({ valeur: v, libelle: l });
  const selType = commun.selecteur(optType, routableDeja ? item.type : undefined);
  if (!routableDeja) selType.value = '';
  zone.appendChild(commun.champ('Type', selType));

  const nom = commun.saisie('text', item.titre, { maxlength: '300', autocomplete: 'off' });
  zone.appendChild(commun.champ('Nom', nom));

  const optRatt = [{ valeur: '', libelle: '— aucun (20-notes/)' }];
  for (const r of listes.rattachements || []) optRatt.push({ valeur: r.valeur, libelle: r.libelle });
  const selRatt = commun.selecteur(optRatt, item.rattachement || '');
  zone.appendChild(commun.champ('Dossier', selRatt));

  const champSous = n('div', '');
  let selSous = null;
  function majSous() {
    while (champSous.firstChild) champSous.removeChild(champSous.firstChild);
    const sous = commun.sousDossiersDe(listes, selRatt.value);
    const opts = [{ valeur: '', libelle: '— racine du dossier' }].concat(sous.map((s) => ({ valeur: s, libelle: s })));
    const courant = selRatt.value === (item.rattachement || '') ? item.sous_dossier || '' : '';
    // Un sous-dossier écrit dans la note mais absent de l'état est nommé pour ce qu'il est.
    if (courant && !sous.includes(courant)) opts.push({ valeur: courant, libelle: courant + ' (absent du vault lu)' });
    selSous = commun.selecteur(opts, courant);
    champSous.appendChild(commun.champ('Sous-dossier', selSous));
    champSous.hidden = !selRatt.value;
  }
  selRatt.addEventListener('change', majSous);
  majSous();
  zone.appendChild(champSous);

  // La rangée d'action : taille, échéance, importance, responsable, et ce qu'elle attend.
  const action = n('div', '');
  const selTaille = commun.selecteur([{ valeur: '', libelle: '— inchangée' }]
    .concat((listes.tailles || []).map((t) => ({ valeur: t, libelle: commun.libelleTaille(t) }))), item.taille || '');
  const ech = commun.saisie('date', item.echeance || '');
  const selCat = commun.selecteur([{ valeur: '', libelle: '— inchangée' }]
    .concat(commun.categoriesDe(listes).map(([v, l]) => ({ valeur: v, libelle: l }))), item.categorie || '');
  const attend = commun.saisie('text', item.attend || '', { maxlength: '200', placeholder: 'une tâche, ou du texte', autocomplete: 'off' });
  const selResp = commun.champsDuLot4(listes)
    ? commun.selecteur([{ valeur: '', libelle: '— inchangé' }].concat(commun.CHOIX_RESPONSABLE), '') : null;
  const lignes = n('div', 'ligne-champs');
  lignes.appendChild(commun.champ('Taille', selTaille));
  lignes.appendChild(commun.champ('Échéance', ech));
  action.appendChild(lignes);
  action.appendChild(commun.champ('Importance', selCat));
  if (selResp) action.appendChild(commun.champ('Responsable', selResp));
  action.appendChild(commun.champAttente(attend, selResp, commun.titresOuverts((contexte.etat.courant() || {}).etat)));
  zone.appendChild(action);
  function majAction() {
    action.hidden = selType.value !== 'task';
  }
  selType.addEventListener('change', majAction);
  majAction();

  // Le genre d'un Media : rien de présélectionné si la capture n'en porte pas.
  const genres = listes.genres_media || [];
  const selGenre = commun.selecteur([{ valeur: '', libelle: 'genre à choisir…', desactive: !!item.genre }]
    .concat(genres.map(([v, l]) => ({ valeur: v, libelle: l }))), item.genre || '');
  const champGenre = commun.champ('Genre', selGenre);
  zone.appendChild(champGenre);
  const majGenre = () => { champGenre.hidden = selType.value !== 'media'; };
  selType.addEventListener('change', majGenre);
  majGenre();

  const motif = commun.saisie('text', '', { maxlength: '2000', placeholder: 'ce qui n\'allait pas (facultatif)', autocomplete: 'off' });
  zone.appendChild(commun.champ('Motif, pour la revue', motif));

  const erreur = n('p', 'erreur');
  erreur.hidden = true;
  zone.appendChild(erreur);

  const saisieCourante = () => ({
    type: selType.value, titre: nom.value, rattachement: selRatt.value, sous_dossier: selSous ? selSous.value : '',
    categorie: selCat.value, echeance: ech.value, taille: selTaille.value,
    responsable: selResp ? selResp.value : '', attend: attend.value, motif: motif.value,
    genre: selGenre.value,
  });

  const gestes = n('div', 'gestes');
  gestes.appendChild(commun.bouton('Fermer', 'discret', () => fermer(carte)));
  gestes.appendChild(commun.bouton('Écarter', '', async () => {
    const m = motif.value.trim();
    if (await mettreEnFile(item, 'ecarter', m ? { motif: m } : {}, 'Écarté « ' + item.titre + ' »')) fermer(carte);
  }));
  gestes.appendChild(commun.bouton('Valider', 'primary valider', async () => {
    const s = saisieCourante();
    const e = erreurCorrection(item, s, listes);
    erreur.hidden = !e;
    erreur.textContent = e || '';
    if (e) return;
    if (await mettreEnFile(item, 'valider_classement', parametresCorrection(item, s), 'Validé « ' + (s.titre.trim() || item.titre) + ' »')) fermer(carte);
  }));
  zone.appendChild(gestes);
  return zone;
}

function fermer() {
  formulaire = null;
  enRetard = false;
  rendre();
}

/* Le type choisi sur la carte, par chemin : il vaut pour « Valider » comme pour « Corriger ». */
const typesChoisis = new Map();

function typeDe(item) {
  return typesChoisis.has(item.chemin) ? typesChoisis.get(item.chemin) : item.type;
}

/* Le type, à gauche du titre et sur la même ligne (2026-12-18). Toucher l'étiquette
   l'ouvre ; une réunion, qui se valide sur le Mac, garde une étiquette simple. */
function etiquetteType(item, listes, actif) {
  if (!actif) return n('span', 'type-tag', commun.libelleDe(listes.types_capture, item.type) || 'Capture');
  const types = commun.typesClassement(listes);
  const opts = [];
  const courant = typeDe(item);
  if (!routable(courant, listes)) opts.push({ valeur: '', libelle: 'type à choisir…', desactive: true });
  for (const [v, l] of types) opts.push({ valeur: v, libelle: l });
  const s = commun.selecteur(opts, routable(courant, listes) ? courant : undefined);
  if (!routable(courant, listes)) s.value = '';
  s.setAttribute('aria-label', 'Type');
  s.addEventListener('change', () => { typesChoisis.set(item.chemin, s.value); rendre(); });
  const etiquette = n('label', 'type-tag');
  etiquette.appendChild(s);
  return etiquette;
}

function element(itemLu, listes, entrees) {
  const carte = n('div', 'carte');
  const surMac = aValiderSurMac(itemLu);
  const item = surMac ? itemLu : Object.assign({}, itemLu, { type: typeDe(itemLu) });
  if (surMac) {
    const haut = n('div', 'resume');
    haut.appendChild(n('span', 'tag alerte', 'à valider sur le Mac'));
    carte.appendChild(haut);
  }
  const ligneTitre = n('div', 'ligne-titre');
  ligneTitre.appendChild(etiquetteType(item, listes, !surMac && !!item.empreinte && !contexte.verrouille()));
  ligneTitre.appendChild(n('div', 'titre-carte', item.titre));
  carte.appendChild(ligneTitre);
  if (item.but_absent) carte.appendChild(n('p', 'but-absent', 'Le but du meeting n\'est pas indiqué.'));
  carte.appendChild(resume(item, listes));
  if (item.extrait) carte.appendChild(n('div', 'extrait', item.extrait));
  if (item.motif) {
    const pli = n('details', 'pli');
    pli.appendChild(n('summary', '', 'Pourquoi ce classement'));
    pli.appendChild(n('div', 'texte-libre petit', item.motif));
    carte.appendChild(pli);
  }

  for (const badge of commun.noeudsBadges(entrees, 'entree', item.chemin)) carte.appendChild(badge);

  if (surMac) {
    carte.appendChild(n('div', 'consequence externe', '→ Sur le Mac, tu donnes son créneau et tu valides.'));
  }

  if (!item.empreinte) {
    carte.appendChild(n('p', 'aide', 'Empreinte absente de l\'état lu : aucun geste possible sur cet élément.'));
    return carte;
  }

  const verrouille = contexte.verrouille();
  if (formulaire === item.chemin && !verrouille && !surMac) {
    carte.appendChild(correction(item, listes, carte));
    return carte;
  }

  const gestes = n('div', 'gestes');
  gestes.appendChild(commun.bouton('Écarter', 'discret', () => mettreEnFile(item, 'ecarter', {}, 'Écarté « ' + item.titre + ' »')));
  if (!surMac) {
    gestes.appendChild(commun.bouton('Corriger', '', () => {
      formulaire = item.chemin;
      rendre();
    }));
    const obstacle = obstacleValidation(item, listes);
    gestes.appendChild(commun.bouton('Valider', 'primary valider', () => {
      if (obstacle) {
        formulaire = item.chemin;
        rendre();
        contexte.annoncer(obstacle);
        return undefined;
      }
      return mettreEnFile(item, 'valider_classement', parametresValidation(item), 'Validé « ' + item.titre + ' »');
    }));
  }
  if (verrouille) for (const b of gestes.querySelectorAll('button')) b.disabled = true;
  carte.appendChild(gestes);
  if (surMac) carte.appendChild(n('div', 'mac', '⌂ À valider sur le Mac'));
  if (verrouille) carte.appendChild(n('p', 'aide', 'Déverrouille l\'app pour agir.'));
  return carte;
}

let entreesCourantes = [];

async function rendre() {
  if (!hote) return;
  const cible = hote;
  try {
    entreesCourantes = (await contexte.file.entrees()) || [];
  } catch (err) {
    entreesCourantes = [];
  }
  if (cible !== hote) return;
  while (cible.firstChild) cible.removeChild(cible.firstChild);
  if (contexte.verrouille()) {
    formulaire = null;
    commun.vueVerrouillee(cible, contexte);
    return;
  }
  const courant = contexte.etat.courant() || {};
  const etat = courant.etat;
  if (!etat) {
    cible.appendChild(n('p', 'aide', 'Aucun état lu pour l\'instant.'));
    return;
  }
  const listes = etat.listes || {};
  const items = etat.entree || [];
  if (items.length || !commun.sortiesDe(etat).some(commun.estClassement)) cible.appendChild(n('div', 'sec', 'Entrée · à valider · ' + items.length));
  // Les dossiers proposés suivent, dans la même page (inbox.js) : « rien » serait faux.
  if (!items.length && !commun.sortiesDe(etat).some(commun.estClassement)) cible.appendChild(n('p', 'vide', 'Rien à valider dans Entrée.'));
  for (const item of items) cible.appendChild(element(item, listes, entreesCourantes));
  cible.appendChild(n('p', 'aide', 'Tes gestes partent du téléphone et sont appliqués au prochain cycle du Mac, et par lui seul. Une réunion se valide sur le Mac, avec son créneau.'));
}

export function monter(conteneur, ctx) {
  hote = conteneur;
  contexte = ctx;
  formulaire = null;
  return rendre();
}

export function demonter() {
  hote = null;
  contexte = null;
  formulaire = null;
}

// Un nouvel état n'efface pas une correction en cours : il s'affiche à sa fermeture.
export function surEtat() {
  if (formulaire) {
    enRetard = true;
    return;
  }
  rendre();
}

export function surFile() {
  if (formulaire) return;
  rendre();
}

export function surCoffre() {
  rendre();
}

/* Vrai quand une correction est ouverte : Inbox ne remonte alors rien sous elle. */
export function occupe() {
  return !!formulaire;
}
