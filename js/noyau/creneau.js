/*
 * Le créneau d'une capture « Calendar », lu dans son détail (story L4-16, partie 4).
 *
 * Jumeau de scripts/creneau_texte.py, dont l'en-tête dit ce qui se lit et ce qui se
 * refuse : mêmes motifs, mêmes noms, même table de cas (scripts/tests/cas_creneaux.json).
 * Un changement se fait des deux côtés ; test_creneau_texte.py compare les deux lecteurs.
 * `jourDit` reprend de scripts/due_date.py les seules formes que ce lecteur emploie.
 *
 * Toutes les heures sont celles de Zurich, quel que soit le fuseau du téléphone. Une date
 * se manipule ici en UTC : c'est une heure de calendrier, pas un instant.
 */

export const FUSEAU = 'Europe/Zurich';
const DUREE_DEFAUT_MIN = 60;
const EXTRAIT_MAX = 120;
const LIEU_MAX = 200;
const MIN = 60000;
const JOUR = 86400000;

const NOMS_JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const JOURS_EN = { monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6 };
const JOURS = Object.assign({ lundi: 0, mardi: 1, mercredi: 2, jeudi: 3, vendredi: 4, samedi: 5, dimanche: 6 }, JOURS_EN);
// Lues seulement juste devant une date entière : « mon » et « sam » sont aussi des mots.
const JOURS_ABREGES = {
  lun: 0, mar: 1, mer: 2, jeu: 3, ven: 4, sam: 5, dim: 6,
  mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6,
};
const MOIS_FR = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10,
  novembre: 11, decembre: 12, janv: 1, fevr: 2, fev: 2, avr: 4, juil: 7,
};
const MOIS_EN = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10,
  november: 11, december: 12, jan: 1, feb: 2, apr: 4, jun: 6, jul: 7, aug: 8, sept: 9, sep: 9, oct: 10, nov: 11, dec: 12,
};
const MOIS = Object.assign({}, MOIS_FR, MOIS_EN);
const NOMBRES = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, one: 1, two: 2, three: 3, four: 4, five: 5 };
// L'heure de début qu'un moment de la journée admet : [première, dernière].
const MOMENTS = {
  matin: [0, 12], matinee: [0, 12], morning: [0, 12], apresmidi: [12, 18], afternoon: [12, 18],
  soir: [17, 23], soiree: [17, 23], evening: [17, 23], night: [17, 23],
};

/* ------------------------------------ Motifs ------------------------------------ */

const R = String.raw;
const alt = (mots) => mots.slice().sort((a, b) => b.length - a.length || (a < b ? -1 : 1)).join('|');
const J = alt(Object.keys(JOURS));
const M = alt(Object.keys(MOIS));
const MEN = alt(Object.keys(MOIS_EN));
const ORD = '(?:er|st|nd|rd|th)?';
const MER = R`(am|pm|a\.m\.?|p\.m\.?)(?![a-z])`;
const MOM = alt(Object.keys(MOMENTS));

const ADRESSES = /(?:https?:\/\/|www\.)[^ |]+|[^ |]+@[^ |]+/g;
const REFUS = new RegExp(
  R`\b(?:tous les|toutes les|chaque|every|each) (?:\d+ )?`
  + R`(?:(?:${J})s?|jours?|days?|semaines?|weeks?|mois|months?|matins?|soirs?|mornings?|evenings?)\b`
  + R`|\b(?:hier|yesterday)\b|\ben (?:huit|quinze)\b|\b(?:semaine|week) \d{1,2}(?![\w:])`
  + R`|\b(?:mois prochain|next month)\b`
  + R`|\b(?:${J}) (?:derniere?|passee?|precedente?)\b|\blast (?:${J})\b`);

const MOTS_DUREE = [
  ['une heure et demie|an hour and a half|one hour and a half', 90],
  ['deux heures et demie', 150],
  ['trois quarts d\'heure', 45],
  ['un quart d\'heure', 15],
  ['(?:une )?demi heure|half an hour', 30],
  ['une heure|an hour|one hour', 60],
  ['deux heures|two hours', 120],
  ['trois heures|three hours', 180],
];
const MOT_DUREE = MOTS_DUREE.map((x) => x[0]).join('|');
const H_UNITE = R`(?:[.,](5|25|75))? ?(?:heures?|hours?|hrs?|h)(?: ?(\d{2}))?`;
const M_DUREE = R`(\d{1,3}) ?(?:minutes?|mins?|mn)`;
const DUREE_DITE = new RegExp(R`\b(?:pendant|durant|duree(?: de| d')?|dure|for|during|lasting) ?:? ?`
  + R`(?:(\d{1,2})${H_UNITE}|${M_DUREE}|(${MOT_DUREE}))(?![a-z0-9])`, 'g');
const DUREE_ENTRE = new RegExp(R`\( ?(?:([1-4])${H_UNITE}|${M_DUREE}|(${MOT_DUREE})) ?\)`, 'g');
const DUREE_NUE = new RegExp(R`(?<![\w/.:,])(?:${M_DUREE}|(${MOT_DUREE}))(?![a-z0-9])`, 'g');
// « 10 min avant » ne dit pas la durée ; « 5 min de démo » ne dit pas laquelle.
const DUREE_AUTRE = /^ (?:avant|apres|plus tot|before|after|early|de (?:route|trajet|marche|train|voiture))\b/;
const DUREE_FLOUE = /^ (?:de |d'|pour |of |a )/;

const HEURE_SRC = R`(?<![\w/.:,])(?:`
  + R`(\d{1,2}) ?h(\d{2})(?![\d:])`
  + R`|(\d{1,2}) (?:heures?|h) (\d{2})(?![\w/.:]| (?:${M})\b)`
  + R`|(\d{1,2}) ?(?:heures?|h)(?![a-z0-9])`
  + R`|(\d{1,2}):(\d{2})(?![\d:])(?: ?${MER})?`
  + R`|(\d{1,2}) ?${MER}`
  + R`|(midi|noon|minuit|midnight)(?![a-z])`
  + ')';
const HEURE = new RegExp(HEURE_SRC, 'g');
const HEURE_MOMENT = /^ ?(?:du (matin|soir)|de l'(apresmidi)|in the (morning|afternoon|evening))(?![a-z])/;
const LIEN = /^ ?(?:-+>?|a|jusqu'a|to|until|till) ?$/;
/* « entre 17h et 22h » dit le début et la fin, comme « de 17h à 22h » (2026-12-18). */
const LIEN_ET = /^ (?:et|and) $/;
const ENTRE = /\b(?:entre|between) $/;
const AUTRE_LIGNE = /^[ -]*(?:ou|or|sinon|otherwise)\b/;
const DEBUT_NU = /(?:(?<![\w/.:,#-])(\d{1,2})-|\b(?:de|from) (\d{1,2}) (?:a|to) |(?<![\w/.:,#-])(\d{1,2}) to )$/;
const FIN_NUE = new RegExp(R`^-(\d{1,2})(?![\w/.:]| (?:${M})\b)`);
const FIN_NUE_DE = new RegExp(R`^ (?:a|to) (\d{1,2})(?![\w/.:]| (?:${M})\b)`);
const AVANT_DE = /\b(?:de|from) $/;
const RESTE = new RegExp(R`^ ?(?:-+>?|a|jusqu'a|to|until|till) ?\d|^ \d{2}(?![\w/.:]| (?:${M})\b)`
  + R`|^ et (?:demie?|quart)\b|^ moins\b|^ past\b`);
const BORNE = new RegExp(R`\b(?:avant|apres|vers|environ|autour de|jusqu'a|jusqu'au|entre|depuis|dans|sous`
  + R`|sauf|pas|ou|sinon|before|after|around|about|until|till|by|between|since|not|or|within)(?: (?:les|le|at|de))? ?$`);
const APPROCHE = /^ ?(?:\?|environ\b|au plus tard\b|max\b|ou\b|or\b)/;
const AUTRE_FUSEAU = /^ ?\(?(?:(?:utc|gmt|bst|pst|pdt|edt|cst|cdt)\b|heure (?:de |d')(?!zurich|suisse|geneve|paris)|(?:london|new york|uk|us|eastern|pacific) time\b)/;
const EST = /^ est\b/;
const ANGLAIS = new RegExp(R`\b(?:${alt(Object.keys(JOURS_EN))}|tomorrow|today|tonight`
  + R`|${alt(Object.keys(MOIS_EN).filter((m) => !(m in MOIS_FR)))})\b`);

const ISO = /(?<![\w/.:-])(20\d\d)-(\d{2})-(\d{2})(?![\w/-])/g;
const BARRE = /(?<![\w/.:-])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\w/])/g;
const POINT = /(?<![\w/.:-])(\d{1,2})\.(\d{2})(?:\.(20\d\d|\d{2})?)?(?![\w/])/g;
const JOUR_MOIS = new RegExp(R`(?<![\w/.:-])(\d{1,2})${ORD} (?:of )?(${M})\.?(?: (20\d\d))?(?![a-z0-9])`, 'g');
const MOIS_JOUR = new RegExp(R`(?<![a-z])(${MEN})\.? (\d{1,2})${ORD}(?:,? (20\d\d))?(?![\w/.:])`, 'g');
const QUANTIEME = new RegExp(R`\b(?:(${J}) (?:le |the )?|le |the )(\d{1,2})${ORD}(?![\w/.:])`, 'g');
const RELATIF = new RegExp(
  R`\b(apres demain|demain|aujourd'hui|the day after tomorrow|day after tomorrow|tomorrow|today|tonight)(?![a-z])`
  + R`|\b(?:ce|cet|cette|this) (${MOM})(?![a-z])`
  + R`|\b(?:dans|in) (\d{1,2}|${alt(Object.keys(NOMBRES))}) (jours?|semaines?|days?|weeks?)(?![a-z])`, 'g');
const NU = new RegExp(R`(?:\b(ce|this) )?(?<![a-z])(${J})(?![a-z])`, 'g');
const ABREGE = new RegExp(R`(?<![a-z])(${alt(Object.keys(JOURS_ABREGES))})\.?,? (?:le |the )?$`);
const MOMENT = new RegExp(R`^ (?:en )?(${MOM})(?![a-z])`);
const PLUSIEURS_AVANT = new RegExp(R`\d${ORD} ?(?:-|/|a|au|et|ou|to|and|or|&|,) ?(?:le |the )?(?:(?:${J}) )?$`);
const PLUSIEURS_APRES = new RegExp(R`^ ?(?:-|a|au|to|until|jusqu'au) ?(?:le |the |(?:${J}) )*\d`);
const EXCLUE = new RegExp(R`\b(?:avant|apres|depuis|jusqu'au|jusqu'a|before|after|until|since|by|sauf|pas`
  + R`|not|ou|or|sinon|veille d[ue]|lendemain d[ue])(?: (?:le|la|the|on|${J}))* $`);
const SEMAINE = /\b(?:(semaine (?:prochaine|suivante|qui vient)|next week|following week)|(cette semaine|this week))\b/g;
const SEMAINE_APRES = new RegExp(R`^[ ,#]*(?:(?:${MOM})[ ,#]*)?(?:de )?(?:la )?$`);
const SEMAINE_AVANT = /^[ ,:#]*(?:on |le )?$/;
const LIGNE_LIEU = /^ ?(?:lieu|adresse|location|place|where) ?: ?/;

/* ------------------------------- L'heure de Zurich ------------------------------- */

const FORMAT_ZURICH = new Intl.DateTimeFormat('en-GB', {
  timeZone: FUSEAU, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/* L'heure affichée à Zurich à cet instant, en heure de calendrier. */
function aZurich(instant) {
  const p = {};
  for (const x of FORMAT_ZURICH.formatToParts(new Date(instant))) p[x.type] = Number(x.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/* L'instant d'une heure de Zurich, ou null si elle n'existe pas ou existe deux fois. */
function instantDe(quand) {
  const trouves = new Set();
  for (const autour of [quand - JOUR, quand + JOUR]) {
    const instant = quand - (aZurich(autour) - autour);
    if (aZurich(instant) === quand) trouves.add(instant);
  }
  return trouves.size === 1 ? [...trouves][0] : null;
}

/* L'heure de Zurich `minutes` après `debut`, changement d'heure compris, ou null. */
function apresMinutes(debut, minutes) {
  const instant = instantDe(debut);
  if (instant === null) return null;
  const fin = aZurich(instant + minutes * MIN);
  return instantDe(fin) === null ? null : fin;
}

function ecrire(quand) {
  return new Date(quand).toISOString().slice(0, 16);
}

function horodatage(valeur) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(valeur || ''));
  if (!m) return null;
  const quand = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(quand) || ecrire(quand) !== valeur ? null : quand;
}

/* L'heure de Zurich, à la minute : `AAAA-MM-JJTHH:MM`. */
export function maintenant(instant = Date.now()) {
  return ecrire(aZurich(instant));
}

/* Une heure après `debut`, ou '' si l'heure ne se calcule pas. */
export function finParDefaut(debut) {
  const quand = horodatage(debut);
  const fin = quand === null ? null : apresMinutes(quand, DUREE_DEFAUT_MIN);
  return fin === null ? '' : ecrire(fin);
}

/* Le motif pour lequel ce créneau ne se pose pas, ou ''. Il a pu être tapé à la main. */
export function controler(debut, fin) {
  const d = horodatage(debut);
  const f = horodatage(fin);
  if (d === null || f === null) return 'donne la date et l\'heure de début et de fin';
  if (f <= d) return 'la fin doit suivre le début';
  if (instantDe(d) === null || instantDe(f) === null) return 'cette heure n\'existe pas, ou existe deux fois, au changement d\'heure';
  return '';
}

function jourSemaine(quand) {
  return (new Date(quand).getUTCDay() + 6) % 7;
}

/* « jeudi 17 décembre 2026, de 14:00 à 15:00 » ; '' si le créneau est refusé. */
export function dire(debut, fin) {
  if (controler(debut, fin)) return '';
  const jour = (v) => {
    const q = horodatage(v);
    const d = new Date(q);
    return NOMS_JOURS[jourSemaine(q)] + ' ' + d.getUTCDate() + ' ' + NOMS_MOIS[d.getUTCMonth()] + ' ' + v.slice(0, 4);
  };
  const suite = debut.slice(0, 10) === fin.slice(0, 10) ? '' : jour(fin) + ', ';
  return jour(debut) + ', de ' + debut.slice(11) + ' à ' + suite + fin.slice(11);
}

/* ----------------------------------- La lecture ----------------------------------- */

/*
 * {plat, positions, lettres} : minuscules sans accents, espaces réduits. Un retour à la
 * ligne devient « | » : rien ne se lit à cheval sur deux lignes. `positions[i]` rend la
 * place du i-ème caractère plat dans le texte d'origine.
 */
function aplatir(texte) {
  const lettres = [...String(texte || '').normalize('NFC')];
  const plat = [];
  const positions = [];
  lettres.forEach((lettre, rang) => {
    let c;
    if (lettre === '\n') c = '|';
    else if (' \t\r\v\f\u00a0\u2007\u2009\u202f'.includes(lettre)) c = ' ';
    else if ('\u2019\u2018'.includes(lettre)) c = '\'';
    else if ('\u2010\u2011\u2012\u2013\u2014'.includes(lettre)) c = '-';
    else {
      c = [...[...lettre.normalize('NFD')][0].toLowerCase()][0];
      if (c >= '\u0300' && c <= '\u036f') return;
      if (c.length > 1) c = '#';
    }
    if (c === ' ' && (!plat.length || plat[plat.length - 1] === ' ')) return;
    plat.push(c);
    positions.push(rang);
  });
  const chaine = plat.join('')
    .replace(ADRESSES, (m) => '#'.repeat(m.length))
    .replace(/(?<=[a-z])-(?=[a-z])/g, ' ')
    .replaceAll('apres midi', 'apresmidi ');
  return { plat: chaine, positions, lettres };
}

function masquer(plat, debut, fin) {
  return plat.slice(0, debut) + '#'.repeat(fin - debut) + plat.slice(fin);
}

/* Le texte ne dit pas un créneau sûr. */
class Refus extends Error {}

function refuserSi(condition) {
  if (condition) throw new Refus();
}

function minutesDe(heures, fraction, minutes, seules, mot) {
  if (mot !== undefined) return MOTS_DUREE.find((x) => new RegExp('^(?:' + x[0] + ')$').test(mot))[1];
  if (seules !== undefined) return Number(seules);
  refuserSi(fraction !== undefined && minutes !== undefined);
  const part = fraction === undefined ? 0 : { 5: 30, 25: 15, 75: 45 }[fraction];
  return Number(heures) * 60 + Number(minutes || 0) + part;
}

/* {duree: minutes ou null, plat, empans}. */
function lireDuree(plat) {
  const trouvees = new Set();
  const empans = [];
  for (const motif of [DUREE_DITE, DUREE_ENTRE]) {
    for (const m of [...plat.matchAll(motif)]) {
      const b = m.index + m[0].length;
      trouvees.add(minutesDe(...m.slice(1, 6)));
      empans.push([m.index, b]);
      plat = masquer(plat, m.index, b);
    }
  }
  for (const m of [...plat.matchAll(DUREE_NUE)]) {
    const b = m.index + m[0].length;
    const suite = plat.slice(b);
    plat = masquer(plat, m.index, b);
    if (DUREE_AUTRE.test(suite)) continue;
    refuserSi(DUREE_FLOUE.test(suite));
    trouvees.add(minutesDe(undefined, undefined, undefined, m[1], m[2]));
    empans.push([m.index, b]);
  }
  refuserSi(trouvees.size > 1);
  const duree = trouvees.size ? [...trouvees][0] : null;
  refuserSi(duree !== null && !(duree >= 5 && duree <= 720));
  return { duree, plat, empans };
}

/* Les heures du texte, dans l'ordre : {a, b, h, m, mer, genre, zero}. */
function jetonsDe(plat) {
  const jetons = [];
  for (const x of plat.matchAll(HEURE)) {
    const g = x.slice(1);
    const j = { a: x.index, b: x.index + x[0].length, h: 0, m: 0, mer: '', genre: 'h', zero: false };
    if (g[0] !== undefined) { j.h = Number(g[0]); j.m = Number(g[1]); }
    else if (g[2] !== undefined) { j.h = Number(g[2]); j.m = Number(g[3]); }
    else if (g[4] !== undefined) j.h = Number(g[4]);
    else if (g[5] !== undefined) {
      j.h = Number(g[5]); j.m = Number(g[6]);
      j.genre = ':'; j.mer = (g[7] || '').slice(0, 1); j.zero = g[5][0] === '0';
    } else if (g[8] !== undefined) { j.h = Number(g[8]); j.mer = g[9][0]; j.genre = 'm'; }
    else { j.h = g[10] === 'midi' || g[10] === 'noon' ? 12 : 24; j.genre = 'mot'; }
    const suite = HEURE_MOMENT.exec(plat.slice(j.b));
    if (suite && !j.mer) {
      j.b += suite[0].length;
      const mot = suite[1] || suite[2] || suite[3];
      if (mot === 'matin' || mot === 'morning') {
        refuserSi(j.h > 12);
        j.mer = 'a';
      } else if (j.h < 12) {
        refuserSi((mot === 'soir' || mot === 'evening') && j.h < 5);
        j.mer = 'p';
      }
    }
    jetons.push(j);
  }
  return jetons;
}

/* Les minutes depuis minuit. */
function enMinutes(h, m, mer) {
  refuserSi(m > 59 || h > 24 || (h === 24 && m));
  if (!mer) return h * 60 + m;
  refuserSi(!(h >= 1 && h <= 12));
  return ((h % 12) + (mer === 'p' ? 12 : 0)) * 60 + m;
}

/* {debut, fin ou null, plat, empan}, en minutes depuis minuit. */
function lireHoraire(plat, anglais) {
  const jetons = jetonsDe(plat);
  const groupes = [];
  for (let rang = 0; rang < jetons.length; rang += 1) {
    const un = jetons[rang];
    let { a, b } = un;
    let deux = null;
    let nuAvant = null;
    let nuApres = null;
    const entre = rang + 1 < jetons.length ? ENTRE.exec(plat.slice(0, a)) : null;
    if (entre && LIEN_ET.test(plat.slice(b, jetons[rang + 1].a))) {
      rang += 1;
      deux = jetons[rang];
      a = entre.index;
      b = deux.b;
    } else if (rang + 1 < jetons.length && LIEN.test(plat.slice(b, jetons[rang + 1].a))) {
      rang += 1;
      deux = jetons[rang];
      b = deux.b;
    } else {
      const avant = DEBUT_NU.exec(plat.slice(0, a));
      if (avant) {
        nuAvant = Number(avant[1] || avant[2] || avant[3]);
        a = avant.index;
      } else {
        const apres = FIN_NUE.exec(plat.slice(b)) || (AVANT_DE.test(plat.slice(0, a)) ? FIN_NUE_DE.exec(plat.slice(b)) : null);
        if (apres) {
          nuApres = Number(apres[1]);
          b += apres[0].length;
        }
      }
    }
    const suite = plat.slice(b);
    refuserSi(RESTE.test(suite) || BORNE.test(plat.slice(0, a)) || APPROCHE.test(suite) || AUTRE_FUSEAU.test(suite));
    refuserSi((deux || un).mer && EST.test(suite));
    const portes = deux ? [un, deux] : [un];
    const mer = un.mer || (deux ? deux.mer : '');
    // « 2:30 » sans « am » ni « pm », dans une phrase anglaise : matin ou après-midi ?
    refuserSi(anglais && !mer && portes.some((j) => j.genre === ':' && j.h >= 1 && j.h <= 12 && !j.zero));
    const minutes = (h, m, propre, genre) => enMinutes(h, m, !propre && genre !== 'mot' && h >= 1 && h <= 12 ? mer : propre);

    let debut;
    let fin = null;
    if (nuAvant !== null) {
      debut = minutes(nuAvant, 0, '', 'nu');
      fin = minutes(un.h, un.m, un.mer, un.genre);
    } else {
      debut = minutes(un.h, un.m, un.mer, un.genre);
      if (deux) fin = minutes(deux.h, deux.m, deux.mer, deux.genre);
      else if (nuApres !== null) fin = minutes(nuApres, 0, '', 'nu');
    }
    refuserSi(debut >= 1440); // « jeudi minuit » : la nuit d'avant, ou celle d'après ?
    if (fin !== null && fin <= debut) {
      // La fin passe minuit, et seulement pour une soirée : « 14h-13h » est une faute.
      fin += 1440;
      refuserSi(debut < 17 * 60 || fin - debut > 720);
    }
    groupes.push({ debut, fin, a, b });
  }
  refuserSi(!groupes.length || groupes.some((g) => g.debut !== groupes[0].debut || g.fin !== groupes[0].fin));
  for (const g of groupes) plat = masquer(plat, g.a, g.b);
  return { debut: groupes[0].debut, fin: groupes[0].fin, plat, empan: [groupes[0].a, groupes[0].b] };
}

/* Un jour de calendrier ; un refus s'il n'existe pas. */
function dateDe(annee, mois, jour) {
  const quand = Date.UTC(annee, mois - 1, jour);
  const d = new Date(quand);
  refuserSi(d.getUTCFullYear() !== annee || d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== jour);
  return quand;
}

/* Le jour et le mois dits, dans l'année dite, sinon à leur prochaine date (due_date.py). */
function jourDit(jour, mois, annee, aujourdhui) {
  if (annee) return dateDe(annee.length === 2 ? 2000 + Number(annee) : Number(annee), mois, jour);
  const cette = new Date(aujourdhui).getUTCFullYear();
  const quand = dateDe(cette, mois, jour);
  return quand < aujourdhui ? dateDe(cette + 1, mois, jour) : quand;
}

/* {quand, moments, empans}. */
function lireJour(plat, aujourdhui) {
  const fortes = [];
  const moments = [];
  const empans = [];
  const contraintes = [];

  const garder = (m, quand) => {
    const b = m.index + m[0].length;
    const avant = plat.slice(0, m.index);
    const apres = plat.slice(b);
    refuserSi(PLUSIEURS_AVANT.test(avant) || PLUSIEURS_APRES.test(apres) || EXCLUE.test(avant) || quand < aujourdhui);
    const abrege = ABREGE.exec(avant);
    if (abrege) contraintes.push(JOURS_ABREGES[abrege[1]]);
    const suite = MOMENT.exec(apres);
    if (suite) moments.push(suite[1]);
    fortes.push(quand);
    empans.push([m.index, b]);
    plat = masquer(plat, m.index, b);
  };

  for (const m of [...plat.matchAll(ISO)]) garder(m, dateDe(Number(m[1]), Number(m[2]), Number(m[3])));
  for (const motif of [BARRE, POINT]) {
    for (const m of [...plat.matchAll(motif)]) garder(m, jourDit(Number(m[1]), Number(m[2]), m[3], aujourdhui));
  }
  for (const m of [...plat.matchAll(JOUR_MOIS)]) garder(m, jourDit(Number(m[1]), MOIS[m[2]], m[3], aujourdhui));
  for (const m of [...plat.matchAll(MOIS_JOUR)]) garder(m, jourDit(Number(m[2]), MOIS[m[1]], m[3], aujourdhui));
  for (const m of [...plat.matchAll(QUANTIEME)]) {
    let quand = null;
    for (let i = 0; i < 62 && quand === null; i += 1) {
      if (new Date(aujourdhui + i * JOUR).getUTCDate() === Number(m[2])) quand = aujourdhui + i * JOUR;
    }
    refuserSi(quand === null);
    if (m[1]) contraintes.push(JOURS[m[1]]);
    garder(m, quand);
  }
  for (const m of [...plat.matchAll(RELATIF)]) {
    const [, mot, moment, nombre, unite] = m;
    let ecart;
    if (nombre !== undefined) {
      ecart = (NOMBRES[nombre] || Number(nombre)) * ('sw'.includes(unite[0]) ? 7 : 1);
    } else if (moment !== undefined || ['aujourd\'hui', 'today', 'tonight'].includes(mot)) {
      ecart = 0;
      if (moment || mot === 'tonight') moments.push(moment || 'soir');
    } else {
      ecart = mot === 'demain' || mot === 'tomorrow' ? 1 : 2;
    }
    garder(m, aujourdhui + ecart * JOUR);
  }

  const cejour = jourSemaine(aujourdhui);
  const nus = [];
  for (const m of [...plat.matchAll(NU)]) {
    const jour = JOURS[m[2]];
    const b = m.index + m[0].length;
    contraintes.push(jour);
    if (fortes.length) continue;
    refuserSi(EXCLUE.test(plat.slice(0, m.index)));
    refuserSi(m[1] && jour === cejour); // « ce jeudi », dit un jeudi
    const suite = MOMENT.exec(plat.slice(b));
    if (suite) moments.push(suite[1]);
    empans.push([m.index, b]);
    nus.push(m);
  }

  const semaines = [...plat.matchAll(SEMAINE)];
  const lundi = aujourdhui - cejour * JOUR;
  if (fortes.length) {
    const quand = fortes[0];
    refuserSi(fortes.some((f) => f !== quand) || contraintes.some((c) => c !== jourSemaine(quand)));
    for (const s of semaines) {
      const debut = lundi + (s[1] ? 7 : 0) * JOUR;
      refuserSi(!(quand >= debut && quand < debut + 7 * JOUR));
    }
    return { quand, moments, empans };
  }
  refuserSi(!nus.length || new Set(contraintes).size > 1 || semaines.length > 1);
  const jour = contraintes[0];
  if (!semaines.length) return { quand: aujourdhui + (((jour - cejour + 7) % 7) || 7) * JOUR, moments, empans };
  const s = semaines[0];
  const [debutNu, finNu] = [nus[0].index, nus[0].index + nus[0][0].length];
  const finSemaine = s.index + s[0].length;
  refuserSi(!(s.index >= finNu ? SEMAINE_APRES.test(plat.slice(finNu, s.index)) : SEMAINE_AVANT.test(plat.slice(finSemaine, debutNu))));
  empans.push([s.index, finSemaine]);
  const quand = lundi + (jour + (s[1] ? 7 : 0)) * JOUR;
  refuserSi(quand < aujourdhui);
  return { quand, moments, empans };
}

/*
 * Le créneau du texte entier ; à défaut, celui de la seule ligne qui en dit un. Une date
 * du contexte (« le mail du 18/12 ») ne fait plus échouer la lecture ; deux lignes qui
 * disent chacune un créneau restent un refus (2026-12-18).
 */
export function lire(texte, depuis = maintenant()) {
  const lu = lireTout(texte, depuis);
  if (lu !== null) return lu;
  const lignes = String(texte ?? '').split(/\r?\n/).filter((l) => l.trim());
  if (lignes.length < 2) return null;
  const lus = lignes.map((l) => [l, lireTout(l, depuis)]).filter((x) => x[1] !== null);
  if (lus.length !== 1) return null;
  const ambigue = lignes.some((l) => {
    if (l === lus[0][0]) return false;
    const plat = aplatir(l).plat;
    return new RegExp(HEURE_SRC).test(plat) || AUTRE_LIGNE.test(plat);  /* une autre heure, ou une alternative */
  });
  return ambigue ? null : lus[0][1];
}

/*
 * {debut, fin, extrait}, ou null si le texte ne dit pas un créneau sûr. `depuis` est
 * l'heure de Zurich à laquelle on écrit. Sans durée dite, le créneau dure une heure.
 */
function lireTout(texte, depuis = maintenant()) {
  const reference = horodatage(String(depuis).slice(0, 16));
  if (reference === null) throw new TypeError('référence illisible');
  const { plat, positions, lettres } = aplatir(texte);
  if (REFUS.test(plat)) return null;
  const anglais = ANGLAIS.test(plat);
  let d;
  let h;
  let j;
  try {
    d = lireDuree(plat);
    h = lireHoraire(d.plat, anglais);
    j = lireJour(h.plat, reference - (reference % JOUR));
  } catch (err) {
    if (err instanceof Refus) return null;
    throw err;
  }
  const empans = [...d.empans, h.empan, ...j.empans];
  const heure = Math.floor(h.debut / 60);
  if (j.moments.some((mot) => heure < MOMENTS[mot][0] || heure > MOMENTS[mot][1])) return null;
  const debut = j.quand + h.debut * MIN;
  if (instantDe(debut) === null) return null;
  let fin;
  if (h.fin !== null) {
    if (d.duree !== null && d.duree !== h.fin - h.debut) return null;
    fin = j.quand + h.fin * MIN;
  } else {
    fin = apresMinutes(debut, d.duree || DUREE_DEFAUT_MIN);
  }
  if (fin === null || instantDe(fin) === null || fin <= debut) return null;
  const a = positions[Math.min(...empans.map((e) => e[0]))];
  const b = positions[Math.max(...empans.map((e) => e[1])) - 1];
  const extrait = [...lettres.slice(a, b + 1).join('').split(/\s+/).filter(Boolean).join(' ')].slice(0, EXTRAIT_MAX).join('');
  return { debut: ecrire(debut), fin: ecrire(fin), extrait };
}

/* Le lieu écrit sur sa propre ligne (« Lieu : Gland »), ou '' au moindre doute. */
export function lieu(texte) {
  const trouves = [];
  for (const ligne of String(texte || '').split('\n')) {
    const { plat, positions, lettres } = aplatir(ligne);
    const m = LIGNE_LIEU.exec(plat);
    if (!m) continue;
    const reste = plat.slice(m[0].length);
    if ([HEURE, NU, RELATIF, JOUR_MOIS].some((motif) => reste.search(motif) >= 0)) return '';
    trouves.push(reste ? lettres.slice(positions[m[0].length]).join('').trim() : '');
  }
  return trouves.length === 1 && [...trouves[0]].length <= LIEU_MAX ? trouves[0] : '';
}
