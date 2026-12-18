/*
 * Feuille État (L1-15, L1-17, L1-30, L1-32 ; contrat §9.4), réduite le 2026-12-17 : la dernière synchro et « Envoyer », la dernière passe et « Lancer une
 * passe », puis ce qui n'est encore que sur ce téléphone, gestes et fichiers. S'y ajoutent,
 * quand il y en a, les gestes envoyés que le Mac n'a pas appliqués : la pastille les compte.
 *
 * Le reste ne s'affiche que s'il demande un geste : file arrêtée, envoi
 * suspendu avec le dépôt à confirmer, geste refusé par le Mac, jeton qui expire bientôt.
 * App verrouillée, les gestes en file sont chiffrés : seuls leur nombre et leur état se
 * lisent, et l'état du vault n'est pas affiché.
 */

import * as stockage from '../noyau/stockage.js';
import * as envoi from '../noyau/envoi.js';
import * as liens from '../noyau/liens.js';
import * as commun from './commun.js';

const { n } = commun;

/* ------------------------------ Fonctions pures ------------------------------ */

function jourUTC(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/* Une date d'expiration notée à l'installation, dite par rapport au jour du téléphone. */
export function texteExpiration(date, jour) {
  const a = jourUTC(date);
  const b = jourUTC(jour);
  if (a === null || b === null) return 'expiration non notée';
  const ecart = Math.round((a - b) / 86400000);
  if (ecart > 1) return 'expire le ' + date + ', dans ' + ecart + ' jours';
  if (ecart === 1) return 'expire demain, le ' + date;
  if (ecart === 0) return 'expire aujourd\'hui';
  return 'expiré depuis ' + (-ecart) + (ecart === -1 ? ' jour' : ' jours') + ' : crée un nouveau jeton';
}

const JOURS_ALERTE_JETON = 7;

/* Les jetons à renouveler : expirés, ou à moins de huit jours de l'être. */
export function jetonsAlerte(exp, jour) {
  const b = jourUTC(jour);
  return [['Jeton A (gestes)', exp && exp.a], ['Jeton B (lecture du vault)', exp && exp.b]]
    .filter(([, date]) => jourUTC(date) !== null && (jourUTC(date) - b) / 86400000 <= JOURS_ALERTE_JETON)
    .map(([nom, date]) => nom + ' : ' + texteExpiration(date, jour));
}

/* Le dépôt des gestes, tel que coffre.depots() le rend, en « propriétaire/nom ». */
export function texteDepot(depots) {
  const g = depots && depots.gestes;
  if (!g || !g.proprietaire || !g.depot) return '';
  return String(g.proprietaire) + '/' + String(g.depot);
}

/* Le badge d'une entrée de la file dans la feuille ; une entrée illisible ne partira pas. */
function texteEntree(e) {
  if (e.illisible) return 'illisible avec la clé de ce téléphone';
  const b = commun.texteBadge(e);
  return b ? b.texte : '';
}

const SITUATIONS = Object.freeze({
  attente: 'en attente du Mac',
  refuse: 'refusé par le Mac',
  geste_refuse: 'le Mac a refusé sa capture : il ne partira pas',
  sans_geste: 'sa capture n\'est plus sur ce téléphone : il ne partira pas',
});

/* Une ligne par fichier pas encore reçu ; `reste` dit s'il peut encore partir. */
export function lignesFichiers(liste) {
  return (liste || []).filter((f) => f.situation !== 'recu').map((f) => ({
    id: f.id,
    reste: f.situation === 'attente',
    nom: f.nom || 'Fichier chiffré, lisible après déverrouillage',
    texte: (SITUATIONS[f.situation] || '') + (f.motif ? ' : ' + f.motif : ''),
  }));
}

/* ---------------------------------- Feuille ---------------------------------- */

let hote = null;

function liste(entrees, ecrire) {
  const ul = n('ul', 'liste-gestes');
  for (const e of entrees) {
    const li = n('li', '');
    ecrire(li, e);
    ul.appendChild(li);
  }
  return ul;
}

/*
 * Le retrait du geste qui a arrêté la file : un bouton, puis une confirmation qui décrit
 * le geste, puis file.retirer(id) et un nouvel envoi. Le noyau ne retire qu'une entrée ni
 * envoyée ni en cours d'envoi (`en_cours`, sans bouton), et lève l'arrêt si elle en
 * était la cause. Interface : file.retirer(id) -> Promise<boolean>, CoffreFerme coffre fermé.
 */
function retrait(e, etat, ctx) {
  const zone = n('div', 'retrait');
  zone.appendChild(n('div', 'petit', 'Ce geste a arrêté la file : les suivants attendent derrière lui.'));
  if (ctx.verrouille()) {
    zone.appendChild(n('div', 'petit muted', 'Déverrouille l\'app pour retirer ce geste de la file.'));
    return zone;
  }
  const confirmation = n('div', '');
  confirmation.hidden = true;
  confirmation.appendChild(n('p', 'erreur', 'Retirer de la file : ' + commun.decrireEntree(e, etat) + ' ? Ce geste ne partira jamais, et rien n\'est modifié dans le vault.'));
  const g2 = n('div', 'gestes');
  g2.appendChild(commun.bouton('Garder', 'discret', () => {
    confirmation.hidden = true;
    ouvrir.hidden = false;
  }));
  g2.appendChild(commun.bouton('Confirmer le retrait', 'danger', async () => {
    if (ctx.verrouille()) {
      ctx.annoncer('App verrouillée : déverrouille-la pour retirer ce geste.');
      return;
    }
    let ok = false;
    try {
      ok = await ctx.file.retirer(e.id);
    } catch (err) {
      ctx.annoncer(commun.estCoffreFerme(err)
        ? 'App verrouillée : déverrouille-la pour retirer ce geste.'
        : 'Retrait impossible : ' + commun.messageErreur(err));
      return;
    }
    if (!ok) {
      ctx.annoncer('Ce geste ne peut plus être retiré : il est déjà parti ou en cours d\'envoi.');
      return;
    }
    let bilan = null;
    try { bilan = await ctx.file.envoyer('retrait'); } catch (err) { bilan = null; }
    ctx.annoncer(('Geste retiré de la file. ' + (bilan ? commun.texteBilanEnvoi(bilan) : '')).trim());
  }));
  confirmation.appendChild(g2);
  const g = n('div', 'gestes');
  const ouvrir = commun.bouton('Retirer ce geste de la file', '', () => {
    ouvrir.hidden = true;
    confirmation.hidden = false;
  });
  g.appendChild(ouvrir);
  zone.appendChild(g);
  zone.appendChild(confirmation);
  return zone;
}

export async function monter(conteneur, ctx) {
  hote = conteneur;
  const tete = n('div', 'tete');
  conteneur.appendChild(n('div', 'poignee'));
  const h2 = n('h2', '', 'État');
  h2.id = 'feuille-titre';
  tete.appendChild(h2);
  const x = commun.bouton('✕', 'x discret', () => ctx.fermerFeuille());
  x.setAttribute('aria-label', 'Fermer');
  tete.appendChild(x);
  conteneur.appendChild(tete);
  x.focus();

  const corps = n('div', '');
  conteneur.appendChild(corps);

  const verrouille = ctx.verrouille();
  const courant = ctx.etat.courant() || {};
  // App verrouillée : aucun contenu du vault, seulement l'heure de la dernière lecture.
  const etat = verrouille ? null : courant.etat || null;
  const enLigne = typeof ctx.enLigne === 'function' ? ctx.enLigne() : navigator.onLine;
  const coffre = ctx.etatCoffre();
  const h = commun.heureLue(courant.lu_le || (ctx.luLe ? ctx.luLe() : null));

  // Synchro : ce qui attend part, les fichiers aussi, puis le vault se relit.
  const ligneLue = h ? 'Dernière synchro : ' + h + (enLigne ? '' : ' · hors ligne') : 'Dernière synchro : aucune';
  corps.appendChild(n('div', '', (verrouille && coffre !== 'vide' ? 'App verrouillée · ' : '') + ligneLue));
  const gSynchro = n('div', 'gestes');
  if (!verrouille) {
    gSynchro.appendChild(commun.bouton('Envoyer', 'primary', async () => {
      let dit;
      try {
        await ctx.file.leverArret();
        dit = commun.texteBilanEnvoi(await ctx.file.envoyer('manuel'));
        if (lignesFichiers(await envoi.liste()).some((f) => f.reste)) {
          const bilan = await envoi.envoyer();
          if (bilan.issue) dit += ' Fichiers : ' + envoi.ISSUES[bilan.issue];
        }
      } catch (err) {
        dit = 'Envoi impossible : ' + commun.messageErreur(err);
      }
      ctx.annoncer(dit);
      await ctx.relire();
    }));
  } else {
    gSynchro.appendChild(commun.bouton(coffre === 'vide' ? 'Réglages' : 'Déverrouiller', 'primary', () => {
      ctx.fermerFeuille();
      ctx.naviguer('reglages');
    }));
  }
  corps.appendChild(gSynchro);

  // La dernière passe et « Lancer une passe » (contrat du lot 3, §6.3)
  const passe = commun.textePasse(etat);
  if (passe !== null) {
    corps.appendChild(n('div', 'derniere-passe', 'Dernière passe : ' + passe));
    const g = n('div', 'gestes');
    g.appendChild(liens.lien(liens.adresseRoutines(), 'Lancer une passe'));
    corps.appendChild(g);
  }

  // Arrêt de la file (E8, L1-32)
  let arret = null;
  try { arret = await ctx.file.arret(); } catch (err) { arret = null; }
  if (hote !== conteneur) return;
  if (arret) {
    const a = n('div', 'arret-file');
    a.appendChild(n('div', '', 'File arrêtée : ' + String(arret.message || 'jeton ou dépôt incorrect')));
    a.appendChild(n('div', 'petit', 'À vérifier : le jeton, le nom du vault, le nom du dépôt des gestes. Les gestes non envoyés restent en file ; celui qui l\'a arrêtée est marqué plus bas, et peut en être retiré.'));
    const g = n('div', 'gestes');
    g.appendChild(commun.bouton('Ressaisir les jetons', '', () => {
      ctx.fermerFeuille();
      ctx.naviguer('reglages');
    }));
    a.appendChild(g);
    corps.appendChild(a);
  }

  // Suspension de l'envoi : le dépôt des gestes a changé à une ressaisie des jetons alors
  // que des gestes attendaient. Rien ne part avant la confirmation du dépôt affiché.
  let suspendue = null;
  try { suspendue = await ctx.file.fileSuspendue(); } catch (err) { suspendue = null; }
  if (hote !== conteneur) return;
  if (suspendue) {
    const a = n('div', 'arret-file');
    a.appendChild(n('div', '', 'Envoi suspendu : le dépôt des gestes a changé à la ressaisie des jetons, alors que des gestes attendaient en file.'));
    const depuis = commun.heureLue(suspendue.depuis);
    if (depuis) a.appendChild(n('div', 'petit', 'Depuis ' + depuis + '.'));
    const depot = verrouille ? '' : texteDepot(ctx.coffre.depots());
    if (depot) {
      a.appendChild(n('div', 'petit', 'Les gestes en file partiront vers : ' + depot));
      const g = n('div', 'gestes');
      g.appendChild(commun.bouton('Confirmer cette destination', 'primary', async () => {
        if (ctx.verrouille()) {
          ctx.annoncer('App verrouillée : déverrouille-la pour confirmer la destination.');
          return;
        }
        try {
          if (!(await ctx.file.confirmerDestination())) {
            ctx.annoncer('Destination non confirmée : l\'app est verrouillée.');
            return;
          }
          ctx.annoncer(commun.texteBilanEnvoi(await ctx.file.envoyer('destination')));
        } catch (err) {
          ctx.annoncer('Confirmation impossible : ' + commun.messageErreur(err));
        }
      }));
      g.appendChild(commun.bouton('Ressaisir les jetons', '', () => {
        ctx.fermerFeuille();
        ctx.naviguer('reglages');
      }));
      a.appendChild(g);
    } else {
      a.appendChild(n('div', 'petit', 'Déverrouille l\'app pour voir le dépôt et le confirmer.'));
    }
    corps.appendChild(a);
  }

  // Les gestes
  let entrees = [];
  try { entrees = (await ctx.file.entrees()) || []; } catch (err) { entrees = []; }
  if (hote !== conteneur) return;
  const s = commun.sectionsFile(entrees, etat ? etat.registre : []);
  const arretee = commun.entreeArretee(entrees, arret);

  let fichiers = [];
  try { fichiers = lignesFichiers(await envoi.liste()); } catch (err) { fichiers = []; }
  if (hote !== conteneur) return;

  // Ce qui n'est encore que sur ce téléphone : gestes en file, puis fichiers pour le Mac (L4-16).
  corps.appendChild(n('div', 'sec', 'Encore sur ce téléphone · ' + (s.enFile.length + fichiers.length)));
  if (!s.enFile.length && !fichiers.length) corps.appendChild(n('div', 'petit muted', 'Rien : tout est parti.'));
  if (s.enFile.length) corps.appendChild(liste(s.enFile, (li, e) => {
    li.appendChild(n('span', '', commun.decrireEntree(e, etat)));
    const t = texteEntree(e);
    if (t) li.appendChild(n('span', 'msg', t));
    if (arretee && e.id === arretee.id) li.appendChild(retrait(e, etat, ctx));
  }));
  if (fichiers.length) {
    corps.appendChild(liste(fichiers, (li, f) => {
      li.appendChild(n('span', '', f.nom));
      li.appendChild(n('span', 'msg', f.texte));
      // Seule une copie qui ne partira plus se retire ici : l'effacer est définitif.
      if (!f.reste && !verrouille) {
        const g = n('div', 'gestes');
        let sur = false;
        const b = commun.bouton('Effacer de ce téléphone', '', async () => {
          if (!sur) { sur = true; b.textContent = 'Confirmer : effacer ce fichier'; return; }
          await envoi.retirer(f.id);
          ctx.annoncer('Fichier effacé de ce téléphone.');
        });
        g.appendChild(b);
        li.appendChild(g);
      }
    }));
    const essai = envoi.dernierEssai();
    if (essai && essai.issue && essai.issue !== 'recu') corps.appendChild(n('div', 'petit muted', envoi.ISSUES[essai.issue]));
  }

  // Partis du téléphone, pas encore appliqués : la pastille les compte, la feuille les nomme.
  if (s.envoyes.length) {
    corps.appendChild(n('div', 'sec', 'En attente du Mac · ' + s.envoyes.length));
    corps.appendChild(liste(s.envoyes, (li, e) => {
      const quand = commun.heureLue(e.envoye_le);
      li.appendChild(n('span', '', commun.decrireEntree(e, etat)));
      li.appendChild(n('span', 'msg', 'envoyé' + (quand ? ' · ' + quand : '') + ', appliqué au prochain cycle du Mac'));
    }));
  }

  // Un refus est un geste qui n'a pas eu lieu : il se voit, et lui seul.
  if (s.refuses.length) {
    corps.appendChild(n('div', 'sec', 'Refusés par le Mac · ' + s.refuses.length));
    corps.appendChild(liste(s.refuses, (li, e) => {
      li.appendChild(n('span', '', commun.decrireEntree(e, etat)));
      li.appendChild(n('span', 'msg', 'refusé' + (e.message ? ' : ' + e.message : '') + '. Rien n\'a été modifié par ce geste.'));
    }));
  }

  let exp = null;
  try { exp = await stockage.lire('reglages', 'expiration'); } catch (err) { exp = null; }
  if (hote !== conteneur) return;
  if (coffre !== 'vide') {
    for (const t of jetonsAlerte(exp, commun.jourLocal())) corps.appendChild(n('div', 'arret-file', t));
  }
  // Seul chemin vers Réglages quand l'app est ouverte.
  if (!verrouille) {
    const g = n('div', 'gestes');
    g.appendChild(commun.bouton('Réglages', 'discret', () => {
      ctx.fermerFeuille();
      ctx.naviguer('reglages');
    }));
    corps.appendChild(g);
  }
}

export function demonter() {
  hote = null;
}
