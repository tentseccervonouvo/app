/*
 * Fabrication de nœuds (contrat du lot 1, §9.3 ; L1-18).
 *
 * Tout texte passe par textContent : une donnée du vault, d'un partage ou de
 * GitHub ne devient jamais du balisage.
 */

export function el(tag, classe, texte) {
  const n = document.createElement(tag);
  if (classe) n.className = classe;
  if (texte !== undefined && texte !== null) n.textContent = String(texte);
  return n;
}

/* Copie d'une icône écrite dans index.html, dans un `template` qui porte cet identifiant. */
export function icone(id) {
  return document.getElementById(id).content.cloneNode(true);
}

export function vider(noeud) {
  while (noeud.firstChild) noeud.removeChild(noeud.firstChild);
}

export function texte(noeud, valeur) {
  noeud.textContent = valeur === undefined || valeur === null ? '' : String(valeur);
}
