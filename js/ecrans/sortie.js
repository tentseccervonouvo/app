/*
 * Inbox, onglet Sortie (L3-06, L3-07, L3-08 ; contrat du lot 3, §2, §5 et §6.1).
 *
 * Une seule carte pour tout ce que l'IA rend : proposition, résultat à lire, proposition
 * d'un effet hors du vault. Chaque geste vise le chemin et l'empreinte que l'état porte, et
 * s'annule pendant 3 secondes. Ce qui sort du vault n'a aucun bouton ici : « À valider sur
 * le Mac ». Une nature ou un genre que ce téléphone ne connaît pas se traite pareil.
 * Un texte tronqué par le Mac ne se modifie pas : la validation enverrait un texte coupé.
 */

import { LIMITES } from '../noyau/config.js';
import * as geste from '../noyau/geste.js';
import * as markdown from '../noyau/markdown.js';
import * as commun from './commun.js';

const { n } = commun;

const LIBELLES_NATURE = Object.freeze({ text: 'Texte', note: 'Note', card: 'Action', classement: 'Classement', envoi: 'Envoi', 'mail-draft': 'Brouillon' });
// Les natures dont l'effet reste dans le vault (contrat du lot 3, §1.2).
const NATURES_TELEPHONE = Object.freeze(['text', 'note', 'card', 'classement']);
// Le plafond que le Mac pose sur le corps d'un résultat (§5) : à cette longueur, il a pu couper.
const PLAFOND_RESULTAT = 20000;
const CHAMPS_ACTION = Object.freeze(['categorie', 'echeance', 'taille', 'attend']);
// Le dossier de chaque famille : FAMILIES, scripts/assign_task.py.
const DOSSIER_FAMILLE = Object.freeze({ project: '30-projects', area: '40-areas', resource: '50-resources' });
// DEVENIR, scripts/sortie.py.
const DEVENIR = Object.freeze({ task: 'une action', note: 'une note', decision: 'une décision' });
export const CHANGEMENTS = 'Tes changements seront appliqués à la validation.';

/* ------------------------------ Fonctions pures ------------------------------ */

/* Vrai si la sortie ne se valide que sur le Mac, ou si ce téléphone ne la connaît pas. */
export function aValiderSurMac(x) {
  if (x.sur_mac === true) return true;
  if (x.genre === 'resultat') return false;
  return x.genre !== 'proposition' || !NATURES_TELEPHONE.includes(x.nature);
}

export function cibleDe(x) {
  return { nature: x.genre === 'resultat' ? 'resultat' : 'sortie', cle: x.cle, empreinte: x.empreinte };
}

/* Les verbes que ce téléphone peut proposer sur une sortie ; [] quand elle n'en admet aucun. */
export function verbesPour(x) {
  if (aValiderSurMac(x) || x.a_refaire === true || !x.empreinte) return [];
  return x.genre === 'resultat' ? ['ranger_resultat'] : ['ecarter_sortie', 'relancer_sortie', 'valider_sortie'];
}

/*
 * Le geste déjà fait sur cette version de la sortie, ou null : en route, ou appliqué alors
 * que l'état lu est plus ancien. Un geste refusé ne compte pas : les boutons reviennent.
 */
export function gesteFait(entrees, x) {
  for (const e of commun.gestesPour(entrees, cibleDe(x).nature, x.cle)) {
    if (e.etat === 'en_file' || e.etat === 'envoye') return e;
    if ((e.etat === 'applique' || e.etat === 'partiel') && e.geste.cible.empreinte === x.empreinte) return e;
  }
  return null;
}

export function tronque(x) {
  return x.corps_tronque === true || (x.genre === 'resultat' && [...String(x.corps || '')].length >= PLAFOND_RESULTAT);
}

/* Les types entre lesquels choisir sur cette carte ; [] quand elle n'en admet pas. */
export function typesPour(x) {
  if (x.nature === 'note') return geste.TYPES_NOTE;
  return x.nature === 'classement' ? geste.TYPES_RANGEE : [];
}

/* Les champs d'une sortie, une absence valant '' et « aucun » aussi (contrat du lot 3, §1.1). */
export function champsDe(x) {
  const c = x.champs && typeof x.champs === 'object' ? x.champs : {};
  const s = (nom) => String(c[nom] || '');
  const rattachement = s('rattachement') === 'aucun' ? '' : s('rattachement');
  return {
    rattachement, sous_dossier: s('sous_dossier'), categorie: s('categorie'),
    echeance: s('echeance'), taille: s('taille'), attend: s('attend'),
    // Le type à créer, ou celui de la capture classée. '' ailleurs, et tant que le Mac
    // n'écrit pas cette clé : aucun choix n'est montré.
    type: typesPour(x).includes(c.type) ? c.type : '',
  };
}

/* Les champs retenus par le Mac : `_fusionner`, scripts/sortie.py. */
function champsRetenus(c, p) {
  const r = Object.assign({}, c);
  for (const k of ['type', 'rattachement', 'sous_dossier'].concat(CHAMPS_ACTION)) if (p[k] !== undefined) r[k] = p[k];
  if (p.aucun) r.rattachement = '';
  // Ce qui n'est plus une action n'a ni colonne, ni taille, ni échéance.
  if (r.type !== c.type && r.type !== 'task') for (const k of CHAMPS_ACTION) r[k] = '';
  if (r.rattachement !== c.rattachement && p.sous_dossier === undefined) r.sous_dossier = '';
  return r;
}

/* La phrase du Mac pour ces champs, mot pour mot : `effet`, scripts/sortie.py. null hors d'elle. */
function phraseDuMac(x, c, listes) {
  const [famille, ...reste] = c.rattachement.split(':');
  if (c.rattachement && !DOSSIER_FAMILLE[famille]) return null;
  const dossier = c.rattachement
    ? DOSSIER_FAMILLE[famille] + '/' + reste.join(':') + (c.sous_dossier ? '/' + c.sous_dossier : '')
    : '20-notes';
  if (x.nature === 'note') return 'Une ' + (c.type === 'decision' ? 'décision' : 'note') + ' est créée et rangée dans ' + dossier + '.';
  const suite = (c.echeance ? ', échéance ' + c.echeance : '') + (c.taille ? ', taille ' + c.taille : '')
    + (c.attend ? ', en attente de ' + c.attend : '');
  const colonne = c.categorie ? commun.libelleDe(listes && listes.categories, c.categorie) : '';
  if (x.nature === 'card') return 'Une action est créée en « ' + (colonne || 'Inbox') + ' » et rangée dans ' + dossier + suite + '.';
  if (x.nature === 'classement') {
    return '« ' + String((x.source && x.source.titre) || '') + ' » '
      + (c.type !== champsDe(x).type ? 'devient ' + DEVENIR[c.type] + ' et ' : '')
      + (c.rattachement ? 'est rattaché à ' + dossier : 'reste sans nouveau rattachement')
      + (colonne ? ' et passe en « ' + colonne + ' »' : '') + suite + '.';
  }
  return null;
}

/*
 * La ligne « Si tu valides » pour une validation qui porterait `p`. Elle dit ce que le Mac
 * fera, ou ne l'annonce pas. Sans changement qu'elle mentionne, c'est la phrase du Mac telle
 * quelle. Sinon elle n'est recomposée que si cette app sait d'abord redire la phrase reçue
 * à l'identique ; à défaut, CHANGEMENTS.
 */
export function ligneEffet(x, p, listes) {
  const effet = String(x.effet || '');
  if (!effet) return '';
  if (!['type', 'rattachement', 'aucun', 'sous_dossier'].concat(CHAMPS_ACTION).some((k) => p[k] !== undefined)) return 'Si tu valides : ' + effet;
  const c = champsDe(x);
  const phrase = phraseDuMac(x, c, listes) === effet ? phraseDuMac(x, champsRetenus(c, p), listes) : null;
  return phrase ? 'Si tu valides : ' + phrase : CHANGEMENTS;
}

/*
 * Garder un texte (contrat du lot 4, §3). `x.garder` porte le dossier que le Mac propose,
 * celui de la carte ou de la source. Un état qui ne porte pas cette clé vient d'un Mac qui
 * refuserait le geste : rien n'est alors proposé.
 */
export function peutGarder(x) {
  return !!x.garder && typeof x.garder === 'object' && (x.genre === 'resultat' || x.nature === 'text') && verbesPour(x).length > 0;
}

/* Les paramètres de « Garder » : le dossier choisi, et le texte s'il a été corrigé. */
export function parametresGarder(x, s) {
  const p = { garder: true };
  if (s.rattachement === 'aucun') p.aucun = true;
  else if (s.rattachement) {
    p.rattachement = s.rattachement;
    if (s.sous_dossier) p.sous_dossier = s.sous_dossier;
  }
  const titre = String(s.titre || '').trim();
  if (titre && titre !== x.titre) p.titre = titre;
  if (s.corps !== undefined && s.corps !== String(x.corps || '')) p.corps = String(s.corps);
  return p;
}

/* Ce qui manque pour garder, ou null. */
export function obstacleGarder(x, s) {
  if (s.titre !== undefined && !String(s.titre).trim()) return 'Le titre ne peut pas être vide.';
  if (s.corps !== undefined && !String(s.corps).trim()) return 'Le texte ne peut pas être vide.';
  return s.rattachement ? null : 'Choisis un dossier pour garder ce texte.';
}

/* La ligne d'effet de « Garder », mot pour mot celle d'`effet_garder`, scripts/sortie.py. */
export function ligneGarder(p) {
  const [famille, ...reste] = String(p.rattachement || '').split(':');
  if (!p.aucun && !DOSSIER_FAMILLE[famille]) return 'Choisis un dossier pour garder ce texte.';
  const dossier = p.aucun ? '20-notes'
    : DOSSIER_FAMILLE[famille] + '/' + reste.join(':') + (p.sous_dossier ? '/' + p.sous_dossier : '');
  return 'Le texte est gardé en note dans ' + dossier + ', avec un lien vers sa source.';
}

/* Ce que le formulaire d'une sortie montre, d'après sa nature et le type choisi. */
export function champsModifiables(x, type) {
  const c = champsDe(x);
  const genre = type || c.type;
  const note = x.nature === 'note' || x.nature === 'card';
  return {
    type: c.type !== '',
    titre: note,
    corps: (note || x.nature === 'text') && !tronque(x),
    dossier: note || x.nature === 'classement',
    sous_dossier: x.nature === 'card' || x.nature === 'classement',
    // Une note classée n'a ni colonne ni taille. Un Mac pas à jour ne dit pas le type : les
    // champs d'action qu'il propose le disent alors.
    action: x.nature === 'card' || (x.nature === 'classement' && (genre ? genre === 'task' : CHAMPS_ACTION.some((k) => c[k]))),
  };
}

/*
 * Paramètres d'une validation : seulement ce qui change, et seulement ce que la nature
 * admet. Un champ d'action vidé ne part pas (« inchangé »), un dossier retiré part par
 * `aucun`. Un `text` ne porte rien : sa version corrigée ne sert qu'à la copie.
 */
export function parametresValidation(x, s) {
  const p = {};
  if (!s || x.nature === 'text') return p;
  const m = champsModifiables(x, s.type);
  const c = champsDe(x);
  if (m.titre) {
    const titre = String(s.titre || '').trim();
    if (titre && titre !== x.titre) p.titre = titre;
  }
  if (m.corps && s.corps !== undefined && s.corps !== String(x.corps || '')) p.corps = String(s.corps);
  if (m.type && s.type && s.type !== c.type) p.type = s.type;
  if (m.dossier && s.rattachement !== undefined && s.rattachement !== c.rattachement) {
    if (s.rattachement) p.rattachement = s.rattachement;
    else p.aucun = true;
  }
  if (m.sous_dossier && !p.aucun && s.sous_dossier && (p.rattachement || s.sous_dossier !== c.sous_dossier)) p.sous_dossier = s.sous_dossier;
  if (m.action) {
    for (const k of CHAMPS_ACTION) {
      const v = String(s[k] || '').trim();
      if (v && v !== c[k]) p[k] = v;
    }
  }
  return p;
}

/* Le geste sur une sortie, ou une erreur : `type` n'est admis que sur une note qui en porte un. */
export function construireGeste(x, verbe, parametres) {
  if (parametres && parametres.type !== undefined && (!champsModifiables(x).type || !typesPour(x).includes(parametres.type))) {
    throw new geste.GesteInvalide('parametres', 'paramètre refusé : type', 'type');
  }
  return geste.construire(verbe, parametres, cibleDe(x));
}

/* Ce qui manque pour valider, ou null. `s` absent : la sortie telle que proposée. */
export function obstacleValidation(x, s) {
  const m = champsModifiables(x, s && s.type);
  const c = champsDe(x);
  const v = Object.assign({ titre: x.titre }, c, s || {});
  if (m.titre && !String(v.titre || '').trim()) return 'Le titre ne peut pas être vide.';
  if (s && m.action && c.echeance && !v.echeance) return 'Retirer l\'échéance proposée se fait sur le Mac.';
  if (s && m.action && c.attend && !String(v.attend || '').trim()) return 'Retirer l\'attente proposée se fait sur le Mac.';
  return null;
}

/* Les sorties réparties par section, dans l'ordre de l'état. */
export function grouper(liste) {
  const g = { propositions: [], resultats: [], surMac: [], aRefaire: [] };
  for (const x of liste) {
    if (x.a_refaire === true) g.aRefaire.push(x);
    else if (aValiderSurMac(x)) g.surMac.push(x);
    else if (x.genre === 'resultat') g.resultats.push(x);
    else g.propositions.push(x);
  }
  return g;
}

/* ---------------------------------- Écran ---------------------------------- */

let hote = null;
let contexte = null;
let classements = false;           // vrai dans l'onglet Entrée : les classements, et eux seuls
let poerava = false;               // vrai dans l'onglet Poerava : les mails de la boîte Poerava, et eux seuls
let ouvert = null;                 // {cle, mode} : le formulaire ouvert, 'modifier', 'relancer' ou 'garder'
let sectionActive = 'propositions'; // le sous-onglet de Sortie ; il revient tant que l'app reste ouverte
let entreesCourantes = [];
const deplies = new Set();         // résultats dépliés
const textesEntiers = new Map();   // cle -> {empreinte, corps} : les textes lus en entier
const typesChoisis = new Map();    // cle -> {empreinte, type} : Note ou Décision, choisi ici

/* Le type retenu pour une note : le choix fait ici sur cette version, sinon le type proposé. */
function typeRetenu(x) {
  const t = typesChoisis.get(x.cle);
  return t && t.empreinte === x.empreinte ? t.type : champsDe(x).type;
}

function retenirType(x, type) {
  if (type) typesChoisis.set(x.cle, { empreinte: x.empreinte, type });
}

async function mettreEnFile(x, verbe, parametres, texte) {
  const ctx = contexte;
  // Dernière garde : aucun bouton n'y mène, et le Mac refuserait de toute façon.
  if (!verbesPour(x).includes(verbe)) {
    ctx.annoncer(aValiderSurMac(x) ? commun.A_VALIDER_SUR_MAC + '.' : 'Aucun geste possible sur cette carte.');
    return false;
  }
  let g;
  try {
    g = construireGeste(x, verbe, parametres);
  } catch (err) {
    ctx.annoncer('Geste refusé ici : ' + commun.messageErreur(err));
    return false;
  }
  try {
    // Annulé depuis un autre écran, le choix du type revient avec la carte.
    return await commun.envoyerGeste(ctx, g, texte, () => retenirType(x, g.parametres.type));
  } catch (err) {
    ctx.annoncer('Geste non écrit : ' + commun.messageErreur(err));
    return false;
  }
}

function ouvrir(x, mode) {
  ouvert = { cle: x.cle, mode };
  return rendre();
}

function fermer() {
  ouvert = null;
  return rendre();
}

/* Le texte entier lu dans le vault pour cette version ; null sinon. */
function texteEntier(x) {
  const t = textesEntiers.get(x.cle);
  return t && t.empreinte === x.empreinte ? t.corps : null;
}

/* Le texte à copier : jamais un texte coupé. null tant que l'entier n'est pas lu. */
function texteACopier(x) {
  return tronque(x) ? texteEntier(x) : String(x.corps || '');
}

function boutonLireEntier(x) {
  return commun.bouton('Lire en entier', '', async () => {
    const ctx = contexte;
    let note = null;
    let motif = '';
    try {
      note = await ctx.etat.lireNote(x.cle);
    } catch (err) {
      motif = commun.messageErreur(err);
    }
    if (contexte !== ctx) return;
    if (!note || !note.source) {
      motif = motif || (note && note.erreur) || '';
      ctx.annoncer('Texte indisponible' + (motif ? ' : ' + motif : '.'));
      return;
    }
    textesEntiers.set(x.cle, { empreinte: x.empreinte, corps: String(note.corps || '') });
    deplies.add(x.cle);
    await rendre();
  });
}

/* Le corps d'une sortie : un texte à copier tel quel, tout le reste en markdown. */
function corpsDe(x) {
  const entier = texteEntier(x);
  const texte = entier === null ? String(x.corps || '') : entier;
  const zone = n('div', '');
  if (texte.trim()) {
    if (x.genre !== 'resultat' && (x.nature === 'text' || x.nature === 'classement')) {
      zone.appendChild(n('div', 'extrait texte-libre', texte));
    } else {
      const md = n('div', 'md');
      // Le texte entier relu dans le vault n'a pas d'affichage préparé ; l'extrait de l'état, si.
      md.appendChild(markdown.rendreBrief(entier === null ? x.affichage : null, texte, commun.ouvrirSource(contexte)));
      zone.appendChild(md);
    }
  }
  if (tronque(x) && entier === null) {
    zone.appendChild(n('p', 'aide', x.genre === 'resultat'
      ? 'Texte peut-être coupé ici.'
      : 'Texte coupé : lis-le en entier avant de valider. Il se modifie sur le Mac.'));
    const g = n('div', 'gestes');
    g.appendChild(boutonLireEntier(x));
    zone.appendChild(g);
  }
  return zone;
}

function resume(x, listes) {
  const c = champsDe(x);
  const r = n('div', 'resume');
  const tag = (texte) => { if (texte) r.appendChild(n('span', 'tag', texte)); };
  const ratt = commun.libelleRattachement(listes, c.rattachement);
  tag(ratt ? ratt + (c.sous_dossier ? ' / ' + c.sous_dossier : '') : '');
  tag(c.categorie ? commun.libelleDe(listes.categories, c.categorie) : '');
  tag(c.taille ? commun.libelleTaille(c.taille) : '');
  tag(c.echeance ? 'échéance ' + c.echeance : '');
  tag(c.attend ? 'attend : ' + c.attend : '');
  return r;
}

/* La source : son titre, et un bouton pour la lire quand c'est une note. */
function source(x) {
  const s = x.source && typeof x.source === 'object' ? x.source : null;
  const chemin = s ? String(s.chemin || '') : '';
  const zone = n('div', '');
  if (!s || (!chemin && !s.titre)) return zone;
  zone.appendChild(n('div', 'petit muted', 'Source : ' + String(s.titre || chemin)));
  if (/\.md$/.test(chemin)) {
    const lue = n('div', 'note-lue');
    const g = n('div', 'gestes');
    g.appendChild(commun.boutonLireNote(contexte, chemin, 'Lire la source', lue));
    zone.appendChild(g);
    zone.appendChild(lue);
  }
  return zone;
}

const annonceValidee = (x) => (x.nature === 'text' ? 'Terminé' : 'Validé') + ' « ' + x.titre + ' »';

function formulaireRelance(x) {
  const zone = n('div', 'correction');
  const consigne = document.createElement('textarea');
  consigne.maxLength = LIMITES.consigne;
  consigne.placeholder = 'ce qu\'il faut changer';
  zone.appendChild(commun.champ('Consigne', consigne));
  const erreur = n('p', 'erreur');
  erreur.hidden = true;
  zone.appendChild(erreur);
  const g = n('div', 'gestes');
  g.appendChild(commun.bouton('Fermer', 'discret', fermer));
  g.appendChild(commun.bouton('Relancer', 'primary', async () => {
    erreur.hidden = !!consigne.value.trim();
    erreur.textContent = erreur.hidden ? '' : 'Dis ce qu\'il faut changer.';
    if (!erreur.hidden) return;
    if (await mettreEnFile(x, 'relancer_sortie', { consigne: consigne.value.trim() }, 'Relancé « ' + x.titre + ' »')) await fermer();
  }));
  zone.appendChild(g);
  zone.appendChild(n('p', 'aide', 'Une passe refait le texte avec ta consigne ; la nouvelle version revient ici.'));
  return zone;
}

/* Le dossier, le sous-dossier et les champs d'action, sur les seules valeurs de l'état. */
function champsClassement(x, m, listes, zone) {
  const c = champsDe(x);
  const lire = {};
  if (m.dossier) {
    const opts = [{ valeur: '', libelle: 'Aucun dossier' }]
      .concat((listes.rattachements || []).map((r) => ({ valeur: r.valeur, libelle: r.libelle })));
    if (c.rattachement && !opts.some((o) => o.valeur === c.rattachement)) {
      opts.push({ valeur: c.rattachement, libelle: c.rattachement + ' (absent du vault lu)' });
    }
    const dossier = commun.selecteur(opts, c.rattachement);
    zone.appendChild(commun.champ('Dossier', dossier));
    lire.rattachement = () => dossier.value;
    if (m.sous_dossier) {
      const place = n('div', '');
      let sous = null;
      const maj = () => {
        while (place.firstChild) place.removeChild(place.firstChild);
        const connus = commun.sousDossiersDe(listes, dossier.value);
        const courant = dossier.value === c.rattachement ? c.sous_dossier : '';
        // Vide vaut « inchangé » : retirer un sous-dossier proposé demande de changer de dossier.
        const choix = [{ valeur: '', libelle: courant ? 'Inchangé' : 'Racine du dossier' }].concat(connus.map((v) => ({ valeur: v, libelle: v })));
        if (courant && !connus.includes(courant)) choix.push({ valeur: courant, libelle: courant + ' (absent du vault lu)' });
        sous = commun.selecteur(choix, courant);
        place.appendChild(commun.champ('Sous-dossier', sous));
        place.hidden = !dossier.value;
      };
      dossier.addEventListener('change', maj);
      maj();
      zone.appendChild(place);
      lire.sous_dossier = () => (dossier.value ? sous.value : '');
    }
  }
  // Un classement peut devenir une action : ses champs attendent, cachés, que le type le dise.
  if (m.action || (x.nature === 'classement' && m.type)) {
    const place = n('div', '');
    zone.appendChild(place);
    lire.accorder = () => { place.hidden = !champsModifiables(x, typeRetenu(x)).action; };
    lire.accorder();
    const taille = commun.selecteur([{ valeur: '', libelle: c.taille ? 'Inchangée' : 'À dimensionner' }]
      .concat((listes.tailles || []).map((t) => ({ valeur: t, libelle: commun.libelleTaille(t) }))), c.taille);
    const echeance = commun.saisie('date', c.echeance);
    const categorie = commun.selecteur([{ valeur: '', libelle: c.categorie ? 'Inchangée' : 'À choisir' }]
      .concat(commun.categoriesDe(listes).map(([v, l]) => ({ valeur: v, libelle: l }))), c.categorie);
    const attend = commun.saisie('text', c.attend, { maxlength: String(LIMITES.attend), placeholder: 'une tâche, ou du texte', autocomplete: 'off' });
    const rangee = n('div', 'ligne-champs');
    rangee.appendChild(commun.champ('Taille', taille));
    rangee.appendChild(commun.champ('Échéance', echeance));
    place.appendChild(rangee);
    place.appendChild(commun.champ('Importance', categorie));
    place.appendChild(commun.champAttente(attend, null, commun.titresOuverts((contexte.etat.courant() || {}).etat)));
    lire.taille = () => taille.value;
    lire.echeance = () => echeance.value;
    lire.categorie = () => categorie.value;
    lire.attend = () => attend.value;
  }
  return lire;
}

/*
 * Le formulaire de « Garder » : le titre et le texte d'une proposition, le dossier, et ce
 * qui se passera. Un résultat ne se corrige pas, un texte coupé non plus : le Mac range
 * alors le texte entier du fichier.
 */
function formulaireGarder(x, listes) {
  const zone = n('div', 'correction');
  const lire = {};
  if (x.genre !== 'resultat') {
    const titre = commun.saisie('text', x.titre, { maxlength: String(LIMITES.titre), autocomplete: 'off' });
    zone.appendChild(commun.champ('Titre', titre));
    lire.titre = () => titre.value;
    if (!tronque(x)) {
      const corps = document.createElement('textarea');
      corps.className = 'long';
      corps.maxLength = LIMITES.corps;
      corps.value = String(x.corps || '');
      const depart = corps.value;
      zone.appendChild(commun.champ('Texte', corps));
      lire.corps = () => (corps.value === depart ? String(x.corps || '') : corps.value);
    }
  }
  const propose = String(x.garder.rattachement || '');
  const opts = [{ valeur: '', libelle: 'À choisir' }, { valeur: 'aucun', libelle: 'Aucun dossier ne convient' }]
    .concat((listes.rattachements || []).map((r) => ({ valeur: r.valeur, libelle: r.libelle })));
  // Un dossier archivé depuis n'est plus proposable : le Mac le refuserait.
  const dossier = commun.selecteur(opts, opts.some((o) => o.valeur === propose) ? propose : '');
  zone.appendChild(commun.champ('Dossier', dossier));
  lire.rattachement = () => dossier.value;
  const place = n('div', '');
  let sous = null;
  const maj = () => {
    while (place.firstChild) place.removeChild(place.firstChild);
    const connus = commun.sousDossiersDe(listes, dossier.value);
    const voulu = dossier.value === propose && connus.includes(x.garder.sous_dossier) ? x.garder.sous_dossier : '';
    sous = commun.selecteur([{ valeur: '', libelle: 'Racine du dossier' }].concat(connus.map((v) => ({ valeur: v, libelle: v }))), voulu);
    place.appendChild(commun.champ('Sous-dossier', sous));
    place.hidden = !connus.length;
  };
  dossier.addEventListener('change', maj);
  maj();
  zone.appendChild(place);
  lire.sous_dossier = () => sous.value;
  const saisie = () => {
    const s = {};
    for (const [nom, f] of Object.entries(lire)) s[nom] = f();
    return s;
  };
  const ligne = n('div', 'consequence');
  const dire = () => { ligne.textContent = ligneGarder(parametresGarder(x, saisie())); };
  for (const evenement of ['input', 'change']) zone.addEventListener(evenement, dire);
  dire();
  zone.appendChild(ligne);
  const erreur = n('p', 'erreur');
  erreur.hidden = true;
  zone.appendChild(erreur);
  const g = n('div', 'gestes');
  g.appendChild(commun.bouton('Fermer', 'discret', fermer));
  g.appendChild(commun.bouton('Garder', 'primary', async () => {
    const s = saisie();
    const obstacle = obstacleGarder(x, s);
    erreur.hidden = !obstacle;
    erreur.textContent = obstacle || '';
    if (obstacle) return;
    const verbe = x.genre === 'resultat' ? 'ranger_resultat' : 'valider_sortie';
    if (await mettreEnFile(x, verbe, parametresGarder(x, s), 'Gardé « ' + x.titre + ' »')) await fermer();
  }));
  zone.appendChild(g);
  return zone;
}

/* Rend {zone, saisie} : le formulaire, et ce qu'il porte au moment de l'appel. */
function formulaireModification(x, listes) {
  const m = champsModifiables(x);
  const zone = n('div', 'correction');
  const lire = {};
  const saisie = () => {
    const s = { type: typeRetenu(x) };
    for (const [nom, f] of Object.entries(lire)) s[nom] = f();
    return s;
  };
  if (m.titre) {
    const titre = commun.saisie('text', x.titre, { maxlength: String(LIMITES.titre), autocomplete: 'off' });
    zone.appendChild(commun.champ('Titre', titre));
    lire.titre = () => titre.value;
  }
  if (m.corps) {
    const corps = document.createElement('textarea');
    corps.className = 'long';
    corps.maxLength = LIMITES.corps;
    // Un champ de saisie ramène les fins de ligne à « \n » : le texte lu s'y compare ainsi.
    corps.value = String(x.corps || '');
    const depart = corps.value;
    zone.appendChild(commun.champ('Texte', corps));
    lire.corps = () => (corps.value === depart ? String(x.corps || '') : corps.value);
  }
  const { accorder, ...classement } = champsClassement(x, m, listes, zone);
  Object.assign(lire, classement);
  const erreur = n('p', 'erreur');
  erreur.hidden = true;
  zone.appendChild(erreur);
  const g = n('div', 'gestes');
  g.appendChild(commun.bouton('Fermer', 'discret', fermer));
  if (x.nature === 'text') {
    g.appendChild(commun.bouton('Copier', 'primary', () => commun.copier(contexte, lire.corps())));
    zone.appendChild(g);
    zone.appendChild(n('p', 'aide', 'Ta version sert à la copie : elle n\'est pas gardée dans le vault.'
      + (peutGarder(x) ? ' Pour la ranger, passe par « Garder… ».' : '')));
    return { zone, saisie };
  }
  g.appendChild(commun.bouton('Valider', 'primary valider', async () => {
    const s = saisie();
    const obstacle = obstacleValidation(x, s);
    erreur.hidden = !obstacle;
    erreur.textContent = obstacle || '';
    if (obstacle) return;
    if (await mettreEnFile(x, 'valider_sortie', parametresValidation(x, s), annonceValidee(x))) await fermer();
  }));
  zone.appendChild(g);
  return { zone, saisie, accorder };
}

function boutons(x) {
  const g = n('div', 'gestes');
  if (peutGarder(x)) g.appendChild(commun.bouton('Garder…', '', () => ouvrir(x, 'garder')));
  if (x.genre === 'resultat') {
    g.appendChild(commun.bouton('Ranger', 'primary', () => mettreEnFile(x, 'ranger_resultat', {}, 'Rangé « ' + x.titre + ' »')));
    return g;
  }
  const m = champsModifiables(x);
  g.appendChild(commun.bouton('Écarter', 'discret', () => mettreEnFile(x, 'ecarter_sortie', {}, 'Écarté « ' + x.titre + ' »')));
  g.appendChild(commun.bouton('Relancer…', '', () => ouvrir(x, 'relancer')));
  if (m.titre || m.corps || m.dossier) g.appendChild(commun.bouton('Modifier', '', () => ouvrir(x, 'modifier')));
  if (x.nature === 'text' && texteACopier(x) !== null) {
    g.appendChild(commun.bouton('Copier', '', () => commun.copier(contexte, texteACopier(x))));
  }
  g.appendChild(commun.bouton(x.nature === 'text' ? 'Terminé' : 'Valider', 'primary valider', () => {
    const obstacle = obstacleValidation(x);
    if (obstacle) {
      contexte.annoncer(obstacle);
      return ouvrir(x, 'modifier');
    }
    return mettreEnFile(x, 'valider_sortie', parametresValidation(x, { type: typeRetenu(x) }), annonceValidee(x));
  }));
  return g;
}

/* Un brouillon de mail se copie ici et se crée sur le Mac (L4-16, partie 8). */
function brouillonMail(x) {
  const c = x.champs && typeof x.champs === 'object' ? x.champs : {};
  const zone = n('div', '');
  zone.appendChild(n('div', 'petit', 'À : ' + String(c.destinataire || 'à compléter')));
  zone.appendChild(n('div', 'petit', 'Objet : ' + String(c.objet || '')));
  const texte = texteACopier(x);
  if (texte !== null) {
    const g = n('div', 'gestes');
    g.appendChild(commun.bouton('Copier', '', () => commun.copier(contexte, texte)));
    zone.appendChild(g);
  }
  return zone;
}

/* Le type, sur la carte elle-même : le choix vaut pour « Valider » et pour le formulaire. */
function choixType(x, surChoix) {
  const s = commun.selecteur(typesPour(x).map((t) => ({ valeur: t, libelle: commun.LIBELLES_TYPE_NOTE[t] })), typeRetenu(x));
  s.addEventListener('change', () => {
    retenirType(x, s.value);
    surChoix();
  });
  if (x.nature !== 'classement') return commun.champ('Type', s);
  // Au-dessus du titre, l'étiquette est le choix : la toucher l'ouvre.
  const etiquette = n('label', 'type-tag');
  s.setAttribute('aria-label', 'Type');
  etiquette.appendChild(s);
  return etiquette;
}

/* La carte de sortie, la même pour toutes les natures (L3-07). */
function carteDe(x, etat) {
  const listes = etat.listes || {};
  const carte = n('div', 'carte sortie');
  const haut = n('div', 'resume');
  // Une capture à ranger : son type, son titre, son contenu. Ni la skill, ni la date.
  const capture = x.nature === 'classement' && x.genre === 'proposition';
  if (!capture) haut.appendChild(commun.etiquetteIA());
  if (!capture) haut.appendChild(n('span', '', x.genre === 'resultat' ? 'Résultat' : LIBELLES_NATURE[x.nature] || 'Autre'));
  if (x.action && !capture) haut.appendChild(n('span', 'tag', commun.libelleAction(etat, x.action)));
  const date = commun.dateVault(x.cree_le);
  if (date && !capture) haut.appendChild(n('span', 'petit muted', date));
  // Une capture : le type à gauche du titre, sur la même ligne (2026-12-18). Le titre y
  // entre après le type, plus bas, une fois le choix construit.
  const ligneTitre = n('div', 'ligne-titre');
  const titre = n('div', 'titre-carte', String(x.titre || ''));
  if (capture) carte.appendChild(ligneTitre);
  else {
    carte.appendChild(haut);
    carte.appendChild(titre);
  }

  const enForme = ouvert && ouvert.cle === x.cle ? ouvert.mode : '';
  if (x.genre === 'resultat') {
    const pli = n('details', 'pli');
    pli.open = deplies.has(x.cle);
    pli.addEventListener('toggle', () => { if (pli.open) deplies.add(x.cle); else deplies.delete(x.cle); });
    pli.appendChild(n('summary', '', 'Lire'));
    pli.appendChild(corpsDe(x));
    carte.appendChild(pli);
  } else {
    if (enForme !== 'modifier') carte.appendChild(resume(x, listes));
    if ((enForme !== 'modifier' && enForme !== 'garder') || !champsModifiables(x).corps) {
      // Dans l'onglet Poerava, le mail se replie : trois cartes tiennent sur un écran.
      if (poerava) {
        const pli = n('details', 'pli');
        pli.open = deplies.has(x.cle);
        pli.addEventListener('toggle', () => { if (pli.open) deplies.add(x.cle); else deplies.delete(x.cle); });
        pli.appendChild(n('summary', '', 'Lire le mail'));
        pli.appendChild(corpsDe(x));
        carte.appendChild(pli);
      } else carte.appendChild(corpsDe(x));
    }
  }
  // La source d'un mail Poerava est toujours la fiche du projet : rien à y lire.
  if (!enForme && !poerava) carte.appendChild(source(x));
  // Un geste en route dit lui-même ce qu'il porte, même après un redémarrage hors réseau.
  const fait = gesteFait(entreesCourantes, x);
  const envoye = (fait && fait.geste.verbe === 'valider_sortie' && fait.geste.parametres) || {};
  retenirType(x, envoye.type);
  const modifiable = !fait && verbesPour(x).includes('valider_sortie');
  const forme = modifiable && enForme === 'modifier' ? formulaireModification(x, listes) : null;
  const ligne = n('div', aValiderSurMac(x) ? 'consequence externe' : 'consequence');
  // La ligne dit ce que « Valider » enverrait maintenant ; rien tant que la saisie ne se valide pas.
  const dire = () => {
    if (forme && forme.accorder) forme.accorder();
    const s = forme ? forme.saisie() : { type: typeRetenu(x) };
    const bloquee = !fait && obstacleValidation(x, s) !== null;
    if (envoye.garder) ligne.textContent = 'Si tu gardes : ' + ligneGarder(envoye);
    else ligne.textContent = bloquee || enForme === 'garder' ? '' : ligneEffet(x, fait ? envoye : parametresValidation(x, s), listes);
    ligne.hidden = !ligne.textContent;
  };
  dire();
  if (forme) for (const evenement of ['input', 'change']) forme.zone.addEventListener(evenement, dire);
  if (capture) {
    if (modifiable && champsModifiables(x).type) ligneTitre.appendChild(choixType(x, dire));
    else if (champsDe(x).type) ligneTitre.appendChild(n('span', 'type-tag', commun.LIBELLES_TYPE_NOTE[typeRetenu(x)]));
    ligneTitre.appendChild(titre);
  } else if (modifiable && champsModifiables(x).type && enForme !== 'relancer') carte.appendChild(choixType(x, dire));
  if (x.effet && x.genre !== 'resultat') carte.appendChild(ligne);
  for (const badge of commun.noeudsBadges(entreesCourantes, cibleDe(x).nature, x.cle)) carte.appendChild(badge);

  if (aValiderSurMac(x)) {
    if (x.nature === 'mail-draft' && x.a_refaire !== true) carte.appendChild(brouillonMail(x));
    carte.appendChild(n('div', 'mac', '⌂ ' + commun.A_VALIDER_SUR_MAC));
  } else if (x.a_refaire === true) {
    carte.appendChild(n('p', 'aide', 'En préparation : une passe la refait avec ta consigne.'));
  } else if (!x.empreinte) {
    carte.appendChild(n('p', 'aide', 'Empreinte absente de l\'état lu : aucun geste possible sur cette carte.'));
  } else if (!fait) {
    if (forme) carte.appendChild(forme.zone);
    else if (enForme === 'relancer') carte.appendChild(formulaireRelance(x));
    else if (enForme === 'garder' && peutGarder(x)) carte.appendChild(formulaireGarder(x, listes));
    else carte.appendChild(boutons(x));
  }
  return carte;
}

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
    oublier();
    commun.vueVerrouillee(cible, contexte);
    return;
  }
  const etat = (contexte.etat.courant() || {}).etat;
  if (classements && !commun.sortiePresente(etat)) return;
  if (!etat) {
    cible.appendChild(n('p', 'aide', 'Aucun état lu pour l\'instant.'));
    return;
  }
  if (!commun.sortiePresente(etat)) {
    cible.appendChild(n('p', 'aide', 'Le vault lu ne porte pas encore de sorties : mets d\'abord le Mac à jour.'));
    return;
  }
  const g = grouper(commun.sortiesDe(etat).filter((x) => (poerava ? commun.estPoerava(x)
    : !commun.estPoerava(x) && commun.estClassement(x) === classements)));
  // Dans l'onglet Sortie, une section par sous-onglet dès que deux sections ont du contenu.
  const sections = [
    { cle: 'propositions', libelle: 'À valider', titre: classements ? 'Dossiers proposés' : 'À valider' },
    { cle: 'resultats', libelle: 'À lire', titre: 'Résultats à lire' },
    { cle: 'surMac', libelle: 'Sur le Mac', titre: 'Sur le Mac' },
    { cle: 'aRefaire', libelle: 'À refaire', titre: 'À refaire' },
  ].map((s) => Object.assign(s, { nombre: g[s.cle].length }));
  const choix = classements ? { actif: null, visibles: [] } : commun.choixSousOnglet(sections, sectionActive);
  if (choix.actif) {
    sectionActive = choix.actif;
    cible.appendChild(commun.sousOnglets('Sortie', choix.visibles, sectionActive, (cle) => {
      if (cle === sectionActive) return undefined;
      sectionActive = cle;
      ouvert = null;
      return rendre();
    }));
  }
  const section = (s) => {
    if (!s.nombre || (choix.actif && s.cle !== choix.actif)) return;
    if (!choix.actif) cible.appendChild(n('div', 'sec', s.titre + ' · ' + s.nombre));
    for (const x of g[s.cle]) cible.appendChild(carteDe(x, etat));
  };
  for (const s of sections) section(s);
  if (classements) return; // Entrée dit déjà le reste
  if (!cible.firstChild) cible.appendChild(n('p', 'vide', poerava ? 'Aucun mail Poerava à trancher.' : 'Rien dans Sortie.'));
  cible.appendChild(n('p', 'aide', commun.PHRASE_CYCLE + ' Ce qui sort du vault se valide sur le Mac.'));
}

function oublier() {
  ouvert = null;
  deplies.clear();
  textesEntiers.clear();
  typesChoisis.clear();
}

export function monter(conteneur, ctx, options) {
  classements = !!(options && options.classements);
  poerava = !classements && !!(options && options.poerava);
  hote = conteneur;
  contexte = ctx;
  ouvert = null;
  return rendre();
}

export function demonter() {
  // Inbox démonte aussi un onglet qui n'est pas affiché : un type rendu par une annulation
  // faite depuis un autre écran doit y survivre.
  if (hote && classements) {
    ouvert = null;
    deplies.clear();
    textesEntiers.clear();
  } else if (hote) oublier();
  hote = null;
  contexte = null;
}

// Un nouvel état ou un geste parti n'efface pas un formulaire ouvert : il s'affiche à sa fermeture.
export function surEtat() {
  if (!ouvert) rendre();
}

export function surFile() {
  if (!ouvert) rendre();
}

export function surCoffre() {
  rendre();
}

/* Vrai quand un formulaire est ouvert : Inbox ne remonte alors rien sous lui. */
export function occupe() {
  return !!ouvert;
}
