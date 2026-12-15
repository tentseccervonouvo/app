/*
 * Les partages reçus par le service worker (contrat du lot 1, §9.3, §9.6 ;
 * L1-34, L1-19 ; E7, E12).
 *
 * Le service worker garde chaque partage dans le magasin `partages` avant de
 * rediriger : il survit au rechargement que provoque le partage. Rien ne part
 * d'ici ; une capture n'existe qu'après le geste « Capturer » de l'utilisateur.
 * Les champs sont du texte reçu : ils s'affichent par textContent, et un lien
 * se cherche dans `text`, jamais dans `url` seul (E7).
 */

import * as stockage from './stockage.js';

function recents(a, b) {
  return a.recu_le < b.recu_le ? 1 : a.recu_le > b.recu_le ? -1 : 0;
}

/* Partages pas encore consommés, du plus récent au plus ancien. */
export async function enAttente() {
  return (await stockage.tout('partages')).sort(recents);
}

/* Le partage désigné, ou le plus récent si `id` est omis ; null s'il n'y en a pas. */
export async function reprendre(id) {
  if (id === undefined || id === null) {
    const tous = await enAttente();
    return tous.length ? tous[0] : null;
  }
  const p = await stockage.lire('partages', id);
  return p || null;
}

/* Retire l'entrée locale, une fois la capture faite ou abandonnée. */
export async function consommer(id) {
  await stockage.retirer('partages', id);
}
