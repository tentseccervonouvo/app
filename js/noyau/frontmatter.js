/*
 * Lecture du frontmatter d'une note (contrat du lot 1, §9.3).
 *
 * Sous-ensemble YAML de scripts/frontmatter.py, même découpage : `clé: valeur`,
 * chaînes entre guillemets simples ou doubles, listes `[a, b]` et listes
 * `- élément`, booléens true et false, entiers. Tout le reste est rendu en
 * chaîne et signalé dans `anomalies`. Ne lève jamais d'exception et
 * n'interprète rien : le résultat est de la donnée, affichée en texte.
 */

const DELIMITEUR = '---';
const CLE = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/;
const ELEMENT = /^\s*-\s+(.*)$/;
const SCALAIRE_BLOC = /^[>|][+-]?$/;
const COMMENTAIRE_FIN = /\s{2,}#.*$/;
const ENTIER = /^-?\d+$/;
const CLES_INTERDITES = new Set(['__proto__', 'constructor', 'prototype']);

function retirerGuillemets(v) {
  if (v.length >= 2 && v[0] === v[v.length - 1] && (v[0] === '"' || v[0] === '\'')) {
    let dedans = v.slice(1, -1);
    if (v[0] === '"') dedans = dedans.replace(/\\([\\"n])/g, (_, c) => (c === 'n' ? '\n' : c));
    return { valeur: dedans, entreGuillemets: true };
  }
  return { valeur: v, entreGuillemets: false };
}

function decouperListe(brut) {
  const elements = [];
  let courant = '';
  let guillemet = null;
  let profondeur = 0;
  for (const c of brut) {
    if (guillemet) {
      if (c === guillemet) guillemet = null;
      courant += c;
      continue;
    }
    if (c === '"' || c === '\'') { guillemet = c; courant += c; }
    else if (c === '[') { profondeur += 1; courant += c; }
    else if (c === ']') { profondeur -= 1; courant += c; }
    else if (c === ',' && profondeur === 0) { elements.push(courant); courant = ''; }
    else courant += c;
  }
  elements.push(courant);
  return elements.map((x) => x.trim()).filter((x) => x).map((x) => retirerGuillemets(x).valeur);
}

function typer(brut) {
  const v = brut.trim();
  if (v.startsWith('[') && v.endsWith(']')) return decouperListe(v.slice(1, -1));
  const g = retirerGuillemets(v);
  if (g.entreGuillemets) return g.valeur;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (ENTIER.test(v)) {
    const n = Number(v);
    if (Number.isSafeInteger(n)) return n;
  }
  return v;
}

function ressembleAUnChamp(ligne) {
  const s = ligne.trim();
  if (!s) return false;
  if (s.startsWith('#')) return true;
  return CLE.test(ligne.trimEnd()) || ELEMENT.test(ligne.trimEnd());
}

export function lire(texte) {
  const champs = {};
  const anomalies = [];
  let t = typeof texte === 'string' ? texte : '';

  if (t.startsWith('\uFEFF')) {
    t = t.slice(1);
    anomalies.push('marque d\'ordre des octets (BOM) en tête de fichier');
  }
  const normalise = t.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (normalise !== t) anomalies.push('fins de ligne Windows converties à la lecture');
  const lignes = normalise.split('\n');

  let i = 0;
  while (i < lignes.length && !lignes[i].trim()) i += 1;
  if (i >= lignes.length || lignes[i].trim() !== DELIMITEUR) {
    anomalies.push('aucun frontmatter : le fichier ne commence pas par « --- »');
    return { champs: champs, corps: normalise, anomalies: anomalies };
  }
  i += 1;
  const debut = i;
  while (i < lignes.length && lignes[i].trim() !== DELIMITEUR) i += 1;

  let bloc;
  let corps;
  if (i >= lignes.length) {
    anomalies.push('délimiteur « --- » de fermeture absent');
    let fin = debut;
    while (fin < lignes.length && ressembleAUnChamp(lignes[fin])) fin += 1;
    bloc = lignes.slice(debut, fin);
    corps = lignes.slice(fin).join('\n').replace(/^\n+/, '');
  } else {
    bloc = lignes.slice(debut, i);
    corps = lignes.slice(i + 1).join('\n');
    if (corps.startsWith('\n')) corps = corps.slice(1);
  }

  let enAttente = null;
  let elements = [];
  const poser = (cle, valeur) => {
    if (Object.prototype.hasOwnProperty.call(champs, cle)) {
      anomalies.push('champ « ' + cle + ' » présent plusieurs fois : dernière valeur retenue');
    }
    champs[cle] = valeur;
  };
  const clore = () => {
    if (enAttente !== null) poser(enAttente, elements.length ? elements : '');
    enAttente = null;
    elements = [];
  };

  let p = 0;
  while (p < bloc.length) {
    const ligne = bloc[p].trimEnd();
    p += 1;
    if (!ligne.trim() || ligne.trim().startsWith('#')) continue;

    const el = ELEMENT.exec(ligne);
    if (el && enAttente !== null) {
      elements.push(retirerGuillemets(el[1].trim()).valeur);
      continue;
    }
    const m = CLE.exec(ligne);
    if (!m) {
      anomalies.push('ligne non reconnue dans le frontmatter : ' + ligne.trim().slice(0, 200));
      continue;
    }
    clore();
    const cle = m[1];
    let brut = m[2];
    if (CLES_INTERDITES.has(cle)) {
      anomalies.push('champ « ' + cle + ' » ignoré');
      continue;
    }
    if (!(brut.startsWith('"') || brut.startsWith('\''))) brut = brut.replace(COMMENTAIRE_FIN, '');

    if (!brut.trim()) {
      enAttente = cle; // liste en bloc possible sur les lignes suivantes
      continue;
    }
    if (SCALAIRE_BLOC.test(brut.trim())) {
      const replie = brut.trim().startsWith('>');
      const pris = [];
      while (p < bloc.length) {
        const suivante = bloc[p];
        if (suivante.trim() && !(suivante.startsWith(' ') || suivante.startsWith('\t'))) break;
        pris.push(suivante.trim());
        p += 1;
      }
      while (pris.length && !pris[pris.length - 1]) pris.pop();
      poser(cle, replie ? pris.filter((x) => x).join(' ') : pris.join('\n'));
      anomalies.push('champ « ' + cle + ' » : texte sur plusieurs lignes lu en chaîne');
      continue;
    }
    poser(cle, typer(brut));
  }
  clore();
  return { champs: champs, corps: corps, anomalies: anomalies };
}
