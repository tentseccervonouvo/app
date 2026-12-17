/*
 * Le petit rendu markdown de la coquille (contrat du lot 1, §9.3 ; L1-18).
 *
 * Il ne crée que des éléments par document.createElement et du texte par
 * createTextNode ou textContent ; il ne pose aucun attribut sauf la classe
 * d'un tableau et le numéro de départ d'une liste numérotée. Aucun HTML brut
 * n'est interprété : une balise s'affiche telle quelle.
 *
 * Sous-ensemble : titres # à ######, paragraphes, listes à puces - et *,
 * listes numérotées, gras **…**, italique *…*, code en ligne, blocs de code
 * entre trois accents graves, citations >, règle ---. Un lien [texte](adresse)
 * et un [[lien]] s'affichent en texte, sans élément de lien ; une image aussi.
 * Un tableau s'affiche en texte préformaté.
 */

const PROFONDEUR_MAX = 8;          // citations et listes imbriquées, gras dans italique
const LONGUEUR_MAX_EN_LIGNE = 20000; // au-delà, le texte d'un bloc est rendu brut
const TAILLE_MAX_RENDU = 200000;     // au-delà, le texte est coupé et la coupe est dite

const CLOTURE = /^ {0,3}(`{3,})(.*)$/;
const TITRE = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const REGLE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const TABLEAU = /^\s*\|/;
const CITATION = /^ {0,3}>/;
const LISTE = /^( *)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const LIEN = /!?\[([^\]\n]*)\]\(([^()\s]*)(?:[ \t]+"[^"\n]*")?\)/y;
const ECHAPPABLE = /[\\`*_{}[\]()#+\-.!|>~<]/;

const MARQUE = /\[\^(\d{1,4})\]/y;

// Le rendu est synchrone : cette fonction ne vaut que le temps d'un appel à rendre.
let appelDeSource = null;

function noeud(tag) { return document.createElement(tag); }
function texte(t) { return document.createTextNode(t); }

/* ------------------------------ en ligne ------------------------------ */

function enLigne(s, parent, profondeur) {
  if (s.length > LONGUEUR_MAX_EN_LIGNE || profondeur > PROFONDEUR_MAX) {
    parent.appendChild(texte(s));
    return;
  }
  const absents = new Map(); // motif -> position depuis laquelle il est absent
  const chercher = (motif, depuis) => {
    const a = absents.get(motif);
    if (a !== undefined && depuis >= a) return -1;
    const r = s.indexOf(motif, depuis);
    if (r === -1) absents.set(motif, a === undefined ? depuis : Math.min(a, depuis));
    return r;
  };
  let tampon = '';
  const verser = () => { if (tampon) { parent.appendChild(texte(tampon)); tampon = ''; } };
  // Un lien n'est tenté que si le premier « ] » qui suit est suivi de « ( » :
  // sinon l'expression échouerait après avoir lu toute la fin de la ligne, à
  // chaque « [ », ce qui rendrait une ligne de « [ » quadratique. Un échec est
  // retenu pour ce « ] » : la même tentative échouerait aussi au « [ » suivant.
  const ouvreLien = s.indexOf('](') !== -1;
  let crochet = -2;      // position du premier « ] » après i (-1 : aucun)
  let lienEchoue = -2;   // « ] » pour lequel la tentative a déjà échoué
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length && ECHAPPABLE.test(s[i + 1])) {
      tampon += s[i + 1];
      i += 2;
      continue;
    }
    if (c === '`') {
      let n = 0;
      while (s[i + n] === '`') n += 1;
      const marque = '`'.repeat(n);
      const fin = chercher(marque, i + n);
      if (fin !== -1) {
        verser();
        const code = noeud('code');
        code.textContent = s.slice(i + n, fin);
        parent.appendChild(code);
        i = fin + n;
      } else {
        tampon += marque;
        i += n;
      }
      continue;
    }
    if (appelDeSource && c === '[' && s[i + 1] === '^') {
      MARQUE.lastIndex = i;
      const m = MARQUE.exec(s);
      const b = m && appelDeSource(parseInt(m[1], 10));
      if (b) {
        verser();
        parent.appendChild(b);
        i += m[0].length;
        continue;
      }
    }
    if (c === '[' && s[i + 1] === '[') {
      const fin = chercher(']]', i + 2);
      if (fin !== -1) {
        const dedans = s.slice(i + 2, fin);
        const barre = dedans.indexOf('|');
        tampon += barre === -1 ? dedans : dedans.slice(barre + 1);
        i = fin + 2;
        continue;
      }
    }
    if (ouvreLien && (c === '[' || (c === '!' && s[i + 1] === '['))) {
      if (crochet !== -1 && crochet <= i) crochet = s.indexOf(']', i + 1);
      const m = crochet !== -1 && s[crochet + 1] === '(' && crochet !== lienEchoue ? (LIEN.lastIndex = i, LIEN.exec(s)) : null;
      if (!m && crochet !== -1 && s[crochet + 1] === '(') lienEchoue = crochet;
      if (m) {
        const libelle = m[1];
        const adresse = m[2];
        tampon += libelle && adresse ? libelle + ' (' + adresse + ')' : libelle || adresse;
        i += m[0].length;
        continue;
      }
    }
    if (c === '*' && s[i + 1] === '*') {
      const fin = chercher('**', i + 2);
      if (fin > i + 2 && s[i + 2] !== ' ' && s[fin - 1] !== ' ') {
        verser();
        const fort = noeud('strong');
        enLigne(s.slice(i + 2, fin), fort, profondeur + 1);
        parent.appendChild(fort);
        i = fin + 2;
      } else {
        tampon += '**';
        i += 2;
      }
      continue;
    }
    if (c === '*') {
      const fin = s[i + 1] && s[i + 1] !== ' ' ? chercher('*', i + 1) : -1;
      if (fin > i + 1 && s[fin - 1] !== ' ') {
        verser();
        const em = noeud('em');
        enLigne(s.slice(i + 1, fin), em, profondeur + 1);
        parent.appendChild(em);
        i = fin + 1;
      } else {
        tampon += '*';
        i += 1;
      }
      continue;
    }
    tampon += c;
    i += 1;
  }
  verser();
}

/* Lignes d'un paragraphe ou d'un élément, séparées par un saut de ligne visible. */
function lignesEnLigne(lignes, parent, profondeur) {
  lignes.forEach((l, k) => {
    if (k) parent.appendChild(noeud('br'));
    enLigne(l, parent, profondeur);
  });
}

/* ------------------------------- blocs -------------------------------- */

function debutDeBloc(l) {
  return CLOTURE.test(l) || TITRE.test(l) || REGLE.test(l) || TABLEAU.test(l) || CITATION.test(l) || LISTE.test(l);
}

function indentation(l) {
  const m = /^ */.exec(l);
  return m ? m[0].length : 0;
}

function liste(lignes, i, parent, profondeur) {
  const m0 = LISTE.exec(lignes[i]);
  const base = m0[1].length;
  const numerotee = /\d/.test(m0[2]);
  const ul = noeud(numerotee ? 'ol' : 'ul');
  if (numerotee) {
    const depart = parseInt(m0[2], 10);
    if (Number.isSafeInteger(depart) && depart !== 1) ul.start = depart;
  }
  let li = null;
  let lignesLi = [];
  const clore = () => { if (li && lignesLi.length) { lignesEnLigne(lignesLi, li, profondeur); lignesLi = []; } };

  while (i < lignes.length) {
    const l = lignes[i];
    if (!l.trim()) {
      let j = i + 1;
      while (j < lignes.length && !lignes[j].trim()) j += 1;
      if (j < lignes.length && indentation(lignes[j]) >= base && (LISTE.test(lignes[j]) || indentation(lignes[j]) > base)) {
        const mj = LISTE.exec(lignes[j]);
        if (mj && mj[1].length <= base + 1 && /\d/.test(mj[2]) !== numerotee) break;
        i = j;
        continue;
      }
      break;
    }
    const m = LISTE.exec(l);
    if (m && !REGLE.test(l)) {
      const ind = m[1].length;
      if (ind < base) break;
      if (ind <= base + 1) {
        if (/\d/.test(m[2]) !== numerotee) break;
        clore();
        li = noeud('li');
        ul.appendChild(li);
        lignesLi = [m[3]];
        i += 1;
        continue;
      }
      if (profondeur < PROFONDEUR_MAX) {
        clore();
        i = liste(lignes, i, li, profondeur + 1);
        continue;
      }
      lignesLi.push(l.trim());
      i += 1;
      continue;
    }
    if (indentation(l) > base && !debutDeBloc(l.trim() ? l.trimStart() : l)) {
      lignesLi.push(l.trim());
      i += 1;
      continue;
    }
    break;
  }
  clore();
  parent.appendChild(ul);
  return i;
}

function blocs(lignes, parent, profondeur) {
  let i = 0;
  while (i < lignes.length) {
    const l = lignes[i];
    if (!l.trim()) { i += 1; continue; }

    let m = CLOTURE.exec(l);
    if (m) {
      const longueur = m[1].length;
      const fin = new RegExp('^ {0,3}`{' + longueur + ',}[ \\t]*$');
      const corps = [];
      i += 1;
      while (i < lignes.length && !fin.test(lignes[i])) { corps.push(lignes[i]); i += 1; }
      i += 1; // la clôture, ou la fin du texte
      const pre = noeud('pre');
      const code = noeud('code');
      code.textContent = corps.join('\n');
      pre.appendChild(code);
      parent.appendChild(pre);
      continue;
    }

    m = TITRE.exec(l);
    if (m) {
      const h = noeud('h' + m[1].length);
      enLigne(m[2].replace(/[ \t]+#+[ \t]*$/, '').trim(), h, 0);
      parent.appendChild(h);
      i += 1;
      continue;
    }

    if (REGLE.test(l)) {
      parent.appendChild(noeud('hr'));
      i += 1;
      continue;
    }

    if (TABLEAU.test(l)) {
      const corps = [];
      while (i < lignes.length && TABLEAU.test(lignes[i])) { corps.push(lignes[i]); i += 1; }
      const pre = noeud('pre');
      pre.className = 'tableau';
      pre.textContent = corps.join('\n');
      parent.appendChild(pre);
      continue;
    }

    if (CITATION.test(l)) {
      const dedans = [];
      while (i < lignes.length && CITATION.test(lignes[i])) {
        dedans.push(lignes[i].replace(/^ {0,3}> ?/, ''));
        i += 1;
      }
      const bq = noeud('blockquote');
      if (profondeur < PROFONDEUR_MAX) blocs(dedans, bq, profondeur + 1);
      else lignesEnLigne(dedans, bq, PROFONDEUR_MAX + 1);
      parent.appendChild(bq);
      continue;
    }

    if (LISTE.test(l)) {
      i = liste(lignes, i, parent, profondeur);
      continue;
    }

    const para = [];
    while (i < lignes.length && lignes[i].trim() && (para.length === 0 || !debutDeBloc(lignes[i]))) {
      para.push(lignes[i].trim());
      i += 1;
    }
    const p = noeud('p');
    lignesEnLigne(para, p, 0);
    parent.appendChild(p);
  }
}

/*
 * Un brief dont l'état porte l'affichage { corps, sources } (scripts/references.py) : les
 * marques [^1] deviennent des appels (1), et la liste des sources est repliée en bas.
 * Toucher un appel ouvre la liste. `ouvrir(chemin, libelle)` rend l'élément qui ouvre la
 * note d'une source ; sans lui, ou sans chemin, la source reste un texte. Sans affichage lisible, le texte passe par rendre.
 */
export function rendreBrief(affichage, repli, ouvrir) {
  const sources = affichage && Array.isArray(affichage.sources) ? affichage.sources : [];
  if (!sources.length || typeof affichage.corps !== 'string') return rendre(repli);
  const details = noeud('details');
  details.className = 'sources';
  const resume = noeud('summary');
  resume.textContent = 'Sources (' + sources.length + ')';
  details.appendChild(resume);
  const ol = noeud('ol');
  const chemins = Array.isArray(affichage.chemins) ? affichage.chemins : [];
  const lignes = sources.map((s, k) => {
    const li = noeud('li');
    if (ouvrir && typeof chemins[k] === 'string' && chemins[k]) li.appendChild(ouvrir(chemins[k], String(s)));
    else li.textContent = String(s);
    ol.appendChild(li);
    return li;
  });
  details.appendChild(ol);
  const appel = (num) => {
    const b = noeud('button');
    b.type = 'button';
    b.className = 'ref';
    b.textContent = '(' + num + ')';
    b.addEventListener('click', () => {
      details.open = true;
      lignes.forEach((li, k) => { li.className = k === num - 1 ? 'visee' : ''; });
      lignes[num - 1].scrollIntoView({ block: 'nearest' });
    });
    return b;
  };
  const fragment = rendre(affichage.corps, (num) => (num >= 1 && num <= sources.length ? appel(num) : null));
  fragment.appendChild(details);
  return fragment;
}

export function rendre(source, appel) {
  appelDeSource = typeof appel === 'function' ? appel : null;
  try {
    return rendreTexte(source);
  } finally {
    appelDeSource = null;
  }
}

function rendreTexte(source) {
  const fragment = document.createDocumentFragment();
  let t = typeof source === 'string' ? source : (source === undefined || source === null ? '' : String(source));
  const coupe = t.length > TAILLE_MAX_RENDU;
  if (coupe) t = t.slice(0, TAILLE_MAX_RENDU);
  blocs(t.replace(/\r\n?/g, '\n').split('\n'), fragment, 0);
  if (coupe) {
    const p = noeud('p');
    p.appendChild(texte('[tronqué : texte de plus de ' + TAILLE_MAX_RENDU + ' caractères, la suite n\'est pas affichée]'));
    fragment.appendChild(p);
  }
  return fragment;
}
