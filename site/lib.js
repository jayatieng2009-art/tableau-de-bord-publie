// Fonctions pures du tableau de bord : âge des données, libellés.
// Utilisable dans le navigateur et dans Node (tests/lib.test.mjs).

const SECONDE = 1000;
const MINUTE = 60 * SECONDE;
const HEURE = 60 * MINUTE;
const JOUR = 24 * HEURE;

// Durée écoulée depuis `iso`, en millisecondes ; null si la date est illisible.
function ecoule(iso, maintenant) {
  if (typeof iso !== "string") return null; // un nombre ou un objet n'est pas une date (Date.parse(12) donnerait 2001)
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : maintenant.getTime() - t;
}

export function ageLisible(iso, maintenant) {
  const ms = ecoule(iso, maintenant);
  if (ms === null) return "date inconnue";
  if (ms < MINUTE) return "à l'instant"; // inclut les dates futures (horloge du PC en avance)
  if (ms < HEURE) return `il y a ${Math.floor(ms / MINUTE)} min`;
  if (ms < JOUR) return `il y a ${Math.floor(ms / HEURE)} h`;
  return `il y a ${Math.floor(ms / JOUR)} j`;
}

export function estPerime(iso, maintenant, seuilHeures) {
  const ms = ecoule(iso, maintenant);
  if (ms === null) return true; // une date illisible ne prouve pas que la donnée est fraîche
  return ms > seuilHeures * HEURE;
}

const LIBELLES_STATUT = {
  ok: "Relevé réussi",
  introuvable: "Dossier introuvable",
  "pas-de-git": "Pas de dépôt git",
  "aucun-commit": "Aucun commit",
  erreur: "Erreur de relevé",
};

export function libelleStatut(statut) {
  return Object.hasOwn(LIBELLES_STATUT, statut) ? LIBELLES_STATUT[statut] : "Statut inconnu";
}

// ---------- Falling Pickaxe (étape B) ----------

const HEURES_STATISTIQUES_PERIMEES = 36;
const ID_VIDEO = /^[A-Za-z0-9_-]{11}$/;
const ID_CHAINE = /^UC[A-Za-z0-9_-]{22}$/;
const HOTES_YOUTUBE = new Set(["youtube.com", "www.youtube.com", "studio.youtube.com", "youtu.be"]);
const RUBRIQUES_STUDIO = { content: "videos/upload", live: "livestreaming" };

const estNombre = (valeur) => typeof valeur === "number" && Number.isFinite(valeur);

// 33309 -> « 33 309 » ; décimal à une décimale ; « ? » si ce n'est pas un nombre exploitable.
export function formaterNombre(n) {
  if (!estNombre(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) return "?";
  if (!Number.isInteger(n)) return n.toFixed(1).replace(".", ",");
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

// « 1 publié », « 0 publié », « 3 publiés » (le singulier jusqu'à 1, comme en français) ; « ? » si ce n'est pas un nombre.
export function nombreEtMot(n, singulier, plurielDuMot = `${singulier}s`) {
  const texte = formaterNombre(n);
  return texte === "?" ? "?" : `${texte} ${n > 1 ? plurielDuMot : singulier}`;
}

// « +1 autre », « +4 autres » : ce qui reste derrière un volet.
export const plusAutres = (n) => `+${nombreEtMot(n, "autre")}`;

// Écart entre deux nombres : « +1 », « −3 » (vrai signe moins), « 0 » ou « ? ».
export function variation(actuel, precedent) {
  if (!estNombre(actuel) || !estNombre(precedent)) return { texte: "?", sens: "inconnu" };
  const ecart = actuel - precedent;
  if (ecart > 0) return { texte: `+${ecart}`, sens: "hausse" };
  if (ecart < 0) return { texte: `−${-ecart}`, sens: "baisse" };
  return { texte: "0", sens: "stable" };
}

export function pourcentageQuota(unites, limite) {
  if (!estNombre(unites) || !estNombre(limite) || limite <= 0 || unites < 0) return 0;
  return Math.min(100, Math.round((unites / limite) * 100));
}

const GRAVITE = { erreur: 0, avertissement: 1, info: 2 };

// Ce que l'utilisateur doit savoir d'un coup d'œil, du plus grave au moins grave. Ne plante jamais.
export function alertesFalling(details, maintenant) {
  const d = details && typeof details === "object" ? details : {};
  const alertes = [];

  if (d.live && typeof d.live === "object" && d.live.en_cours === false) {
    alertes.push({ niveau: "info", texte: "Le direct est arrêté." });
  }

  const quota = d.quota && typeof d.quota === "object" ? d.quota : {};
  if (estNombre(quota.unites) && estNombre(quota.limite)) {
    const pct = pourcentageQuota(quota.unites, quota.limite);
    if (pct >= 95) alertes.push({ niveau: "erreur", texte: `Quota YouTube presque épuisé : ${pct} % utilisé.` });
    else if (pct >= 80) alertes.push({ niveau: "avertissement", texte: `Quota YouTube élevé : ${pct} % utilisé.` });
  }

  const maj = d.chaine && typeof d.chaine === "object" ? d.chaine.maj_chiffres : undefined;
  if (typeof maj !== "string" || Number.isNaN(Date.parse(maj))) {
    alertes.push({ niveau: "info", texte: "La date des statistiques de la chaîne est inconnue." });
  } else if (estPerime(maj, maintenant, HEURES_STATISTIQUES_PERIMEES)) {
    alertes.push({ niveau: "info", texte: `Les statistiques de la chaîne datent de plus de ${HEURES_STATISTIQUES_PERIMEES} h.` });
  }

  const videos = Array.isArray(d.videos) ? d.videos : [];
  const aVenir = videos.some((v) => v && v.programme === true && Date.parse(v.publie_pour) > maintenant.getTime());
  if (!aVenir) alertes.push({ niveau: "info", texte: "Aucune vidéo n'est programmée à venir." });

  if (Array.isArray(d.avertissements)) {
    for (const a of d.avertissements.slice(0, 10)) {
      if (typeof a === "string") alertes.push({ niveau: "avertissement", texte: `Lecture : ${a.slice(0, 200)}` });
    }
  }
  return alertes.sort((a, b) => GRAVITE[a.niveau] - GRAVITE[b.niveau]);
}

// Le bouton « Discussion Claude » d'une carte (28/12/2026). La page fait le lien elle-même, à partir d'un identifiant bien formé :
// sur l'ordinateur, l'appli Claude s'ouvre sur la discussion du projet ; sur le téléphone, Claude (claude.ai/code), où elle est dans la liste.
const ID_DISCUSSION_CLAUDE = /^local_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function lienDiscussionClaude(id, tactile) {
  if (typeof id !== "string" || !ID_DISCUSSION_CLAUDE.test(id)) return null;
  return tactile ? "https://claude.ai/code" : `claude://claude.ai/epitaxy/${id}`;
}

// Un lien venu des données n'est suivi que s'il mène à YouTube, en https, sans identifiants ni port.
export function lienSur(url) {
  if (typeof url !== "string" || /[\s\u0000-\u001f\u007f]/.test(url)) return null;
  try {
    const adresse = new URL(url);
    if (adresse.protocol !== "https:" || adresse.username || adresse.password || adresse.port) return null;
    return HOTES_YOUTUBE.has(adresse.hostname) ? adresse.href : null;
  } catch {
    return null;
  }
}

const idVideo = (id) => (typeof id === "string" && ID_VIDEO.test(id) ? id : null);
const idChaine = (id) => (typeof id === "string" && ID_CHAINE.test(id) ? id : null);

export const lienVideo = (id) => idVideo(id) && `https://www.youtube.com/watch?v=${id}`;
export const lienChaine = (chaineId) => idChaine(chaineId) && `https://www.youtube.com/channel/${chaineId}`;
// Le direct EN COURS : l'adresse stable de la chaîne mène toujours à la diffusion actuelle
// (l'identifiant du bilan du soir, lui, devient périmé à chaque rotation du direct).
export const lienDirect = (chaineId) => idChaine(chaineId) && `https://www.youtube.com/channel/${chaineId}/live`;
export const lienAnalytiquesVideo = (id) =>
  idVideo(id) && `https://studio.youtube.com/video/${id}/analytics/tab-overview/period-default`;
export const lienAnalytiquesChaine = (chaineId) =>
  idChaine(chaineId) && `https://studio.youtube.com/channel/${chaineId}/analytics/tab-overview/period-default`;
export const lienStudio = (chaineId, rubrique) =>
  idChaine(chaineId) && Object.hasOwn(RUBRIQUES_STUDIO, rubrique)
    ? `https://studio.youtube.com/channel/${chaineId}/${RUBRIQUES_STUDIO[rubrique]}`
    : null;

// Points d'un <polyline> (y vers le bas) ; valeurs non numériques ignorées ; « » s'il y a moins de deux points.
export function pointsCourbe(valeurs, largeur, hauteur) {
  if (!Array.isArray(valeurs) || !estNombre(largeur) || !estNombre(hauteur) || largeur <= 0 || hauteur <= 0) return "";
  const v = valeurs.filter(estNombre);
  if (v.length < 2) return "";
  const min = Math.min(...v);
  const max = Math.max(...v);
  const arrondi = (x) => String(Number(x.toFixed(1)));
  return v
    .map((valeur, i) => {
      const x = (i * largeur) / (v.length - 1);
      const y = max === min ? hauteur / 2 : hauteur - ((valeur - min) / (max - min)) * hauteur;
      return `${arrondi(x)},${arrondi(y)}`;
    })
    .join(" ");
}

// ---------- Commandes du live (étape C) ----------

const DELAIS_ATTENTE = { lancer: 6 * MINUTE, couper: 2 * MINUTE };

// « falling-pickaxe.couper » -> « couper » ; null si l'identifiant n'est pas un texte.
const suffixeAction = (id) => (typeof id === "string" ? id.split(".").pop() : null);

// L'action à proposer : « couper » quand le live tourne, « lancer » quand il est arrêté ; null si l'état est inconnu.
export function actionAffichee(enCours, actions) {
  if (typeof enCours !== "boolean" || !Array.isArray(actions)) return null;
  const voulu = enCours ? "couper" : "lancer";
  return actions.find((a) => a && typeof a === "object" && suffixeAction(a.id) === voulu) ?? null;
}

// Suivi d'une action : l'état réel du live dit si elle a réussi ; passé le délai, l'échec est dit en clair.
export function attenteTerminee(actionId, enCours, ecouleMs) {
  const suffixe = suffixeAction(actionId);
  if (!Object.hasOwn(DELAIS_ATTENTE, suffixe) || !estNombre(ecouleMs) || ecouleMs < 0) {
    return { fini: true, reussi: false, message: "Suivi impossible." };
  }
  const lancer = suffixe === "lancer";
  if (enCours === lancer) {
    return { fini: true, reussi: true, message: lancer ? "Le live est en route." : "Le live est arrêté." };
  }
  if (ecouleMs >= DELAIS_ATTENTE[suffixe]) {
    return {
      fini: true,
      reussi: false,
      message: lancer
        ? "Le live n'est pas parti : consultez le journal de Falling Pickaxe."
        : "Le live tourne toujours : le projet a peut-être refusé l'arrêt (impossible dans les 10 minutes qui suivent un démarrage).",
    };
  }
  return { fini: false, reussi: false, message: lancer ? "Démarrage en cours (1 à 3 minutes)…" : "Arrêt en cours…" };
}

export function messageApresConfirmation(statut) {
  if (statut === "simulee") return "Simulation : rien n'a été exécuté.";
  if (statut === "declenchee") return "Ordre envoyé à Windows : suivi de l'état…";
  return "Réponse inattendue du serveur.";
}

// ---------- Concours, produits, calendrier ----------

const HOTES_PLATEFORMES = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be",
  "tiktok.com", "www.tiktok.com", "vm.tiktok.com", "m.tiktok.com",
  "instagram.com", "www.instagram.com", "t.me", "github.com",
]);

// Un lien venu des données (annonce, canal, dépôt) n'est suivi que s'il mène à une plateforme connue, en https, sans identifiants ni port.
export function lienPlateforme(url) {
  if (typeof url !== "string" || /[\s\u0000-\u001f\u007f]/.test(url)) return null;
  try {
    const adresse = new URL(url);
    if (adresse.protocol !== "https:" || adresse.username || adresse.password || adresse.port) return null;
    return HOTES_PLATEFORMES.has(adresse.hostname) ? adresse.href : null;
  } catch {
    return null;
  }
}

// « dans 12 min », « dans 3 h », « dans 2 j » ; « maintenant » pour moins d'une minute ou une date passée.
export function delaiAvant(iso, maintenant) {
  if (typeof iso !== "string" || Number.isNaN(Date.parse(iso))) return "date inconnue";
  const ms = Date.parse(iso) - maintenant.getTime();
  if (ms < MINUTE) return "maintenant";
  if (ms < HEURE) return `dans ${Math.floor(ms / MINUTE)} min`;
  if (ms < JOUR) return `dans ${Math.floor(ms / HEURE)} h`;
  return `dans ${Math.floor(ms / JOUR)} j`;
}

const FORMAT_JOUR_PARIS = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });

// Le jour civil à Paris (« 2026-10-29 »), celui du planning.
export function jourParis(date) {
  return FORMAT_JOUR_PARIS.format(date);
}

// Le planning rangé pour l'œil : en retard, aujourd'hui, à venir, fait, réserve. Les entrées illisibles sont ignorées.
export function classerCalendrier(entrees, maintenant) {
  const sortie = { retard: [], aujourdhui: [], aVenir: [], faits: [], reserve: [] };
  if (!Array.isArray(entrees)) return sortie;
  const aujourdhui = jourParis(maintenant);
  const iso = maintenant.toISOString();
  const cle = (e) => (typeof e.quand === "string" ? e.quand : e.jour);
  for (const e of entrees) {
    if (!e || typeof e !== "object") continue;
    if (e.type === "reserve") {
      if (e.fait !== true) sortie.reserve.push(e);
      continue;
    }
    if (e.type !== "video" && e.type !== "prospection") continue;
    if (typeof e.jour !== "string" && typeof e.quand !== "string") continue;
    if (e.fait === true) sortie.faits.push(e);
    else if (typeof e.quand === "string" ? e.quand < iso : e.jour < aujourdhui) sortie.retard.push(e);
    else if (e.jour === aujourdhui) sortie.aujourdhui.push(e);
    else sortie.aVenir.push(e);
  }
  const croissant = (a, b) => (cle(a) < cle(b) ? -1 : cle(a) > cle(b) ? 1 : 0);
  for (const liste of [sortie.retard, sortie.aujourdhui, sortie.aVenir]) liste.sort(croissant);
  sortie.faits.sort((a, b) => croissant(b, a));
  return sortie;
}

export function libelleOrdre(ordre) {
  if (ordre === "ok") return "Publication demandée";
  if (ordre === "no") return "Refus demandé";
  return null;
}

// « YouTube · PS5 · France · fin 2026-11-05 · score 72 » : ce qui est lisible, dans cet ordre.
export function metaCarte(carte) {
  if (!carte || typeof carte !== "object") return "";
  const texte = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return [
    texte(carte.plateforme), texte(carte.lot), texte(carte.pays),
    texte(carte.fin) && `fin ${carte.fin}`,
    estNombre(carte.score) ? `score ${carte.score}` : null,
  ].filter(Boolean).join(" · ");
}

// « Fin dans 3 j » : ce qu'il reste avant la fin du concours, en jours civils à Paris (comme le planning).
// `fin` est une date « 2026-11-30 » ; `urgent` à moins de 4 jours ; `termine` une fois la date passée.
export function libelleFin(fin, maintenant) {
  const inconnu = { texte: "Fin non précisée", urgent: false, termine: false };
  const trouve = typeof fin === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(fin) : null;
  if (!trouve) return inconnu;
  const [annee, mois, jour] = [Number(trouve[1]), Number(trouve[2]), Number(trouve[3])];
  const date = new Date(Date.UTC(annee, mois - 1, jour));
  if (date.getUTCFullYear() !== annee || date.getUTCMonth() !== mois - 1 || date.getUTCDate() !== jour) return inconnu;
  const [a, m, j] = jourParis(maintenant).split("-").map(Number);
  const jours = Math.round((date.getTime() - Date.UTC(a, m - 1, j)) / JOUR);
  if (jours < 0) return { texte: "Terminé", urgent: false, termine: true };
  const texte = jours === 0 ? "Fin aujourd'hui" : jours === 1 ? "Fin demain" : jours < 60 ? `Fin dans ${jours} j` : `Fin dans ${Math.round(jours / 30)} mois`;
  return { texte, urgent: jours <= 3, termine: false };
}

const EMOJI = /\p{Extended_Pictographic}/u;
const EMOJIS = /\p{Extended_Pictographic}️?/gu;
const PREFIXE_TITRE = /^(?:à gagner|gagne[rz]?)\s*:?\s*/i;
const TITRE_CONCOURS_MAX = 60; // deux ou trois lignes en gros ; le texte entier est derrière « Voir »
const chaineNette = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

// Ce que la carte d'un concours montre en grand : l'emoji, le lot, « YouTube · France », le temps qu'il reste. Ne plante jamais.
export function presenterConcours(carte, maintenant) {
  const c = objetSur(carte);
  const titreBrut = chaineNette(c.titre);
  const emoji = titreBrut && EMOJI.test(titreBrut) ? titreBrut.match(EMOJI)[0] : "🎁";
  let titre = chaineNette(c.lot);
  if (!titre && titreBrut) titre = chaineNette(titreBrut.replace(EMOJIS, "").trim().replace(PREFIXE_TITRE, ""));
  if (titre) {
    const premier = titre.split(/\s+/)[0];
    if (premier === premier.toLowerCase()) titre = titre.charAt(0).toUpperCase() + titre.slice(1); // « switch 2 » -> « Switch 2 », mais « iPhone » reste « iPhone »
    const lettres = Array.from(titre);
    if (lettres.length > TITRE_CONCOURS_MAX) titre = `${lettres.slice(0, TITRE_CONCOURS_MAX - 1).join("")}…`;
  }
  const pays = chaineNette(c.pays);
  const ligne = [chaineNette(c.plateforme), pays && !/^non pr[ée]cis/i.test(pays) ? pays : null].filter(Boolean).join(" · ");
  return { emoji, titre: titre ?? "(sans titre)", ligne, fin: libelleFin(c.fin, maintenant) };
}

const nomPlateforme = (c) => (typeof c.plateforme === "string" && c.plateforme.trim() ? c.plateforme.trim() : "Autre");

// Les concours à décider, dans l'ordre où on les montre un par un : meilleurs scores d'abord, les terminés en dernier,
// ceux qu'on a reportés tout au bout (dans l'ordre du report). Sont écartés : sans code, déjà acceptés, ordre déjà donné, `masques`.
export function pileDeConcours(cartes, options = {}) {
  if (!Array.isArray(cartes)) return [];
  const maintenant = options.maintenant instanceof Date ? options.maintenant : new Date();
  const masques = options.masques instanceof Set ? options.masques : new Set();
  const reportes = Array.isArray(options.reportes) ? options.reportes : [];
  const filtre = objetSur(options.filtre); // { plateforme: "YouTube" } et / ou { urgent: true } ; sans filtre, tout
  const termine = (c) => (libelleFin(c.fin, maintenant).termine ? 1 : 0);
  const score = (c) => (estNombre(c.score) ? c.score : -Infinity);
  const ordonnees = cartes
    .filter((c) => c && typeof c === "object" && typeof c.code === "string" && c.approuve !== true && c.ordre !== "ok" && c.ordre !== "no" && !masques.has(c.code))
    .filter((c) => !filtre.plateforme || nomPlateforme(c) === filtre.plateforme)
    .filter((c) => filtre.urgent !== true || libelleFin(c.fin, maintenant).urgent)
    .map((c, i) => ({ c, i }))
    .sort((x, y) => (termine(x.c) - termine(y.c)) || (score(y.c) - score(x.c)) || (x.i - y.i))
    .map((x) => x.c);
  const rang = new Map(reportes.map((code, i) => [code, i]));
  return [
    ...ordonnees.filter((c) => !rang.has(c.code)),
    ...ordonnees.filter((c) => rang.has(c.code)).sort((a, b) => rang.get(a.code) - rang.get(b.code)),
  ];
}

const RANG_ALERTE = { erreur: 0, avertissement: 1, action: 2, info: 3 };

// Alertes et tâches rangées de la plus grave à la moins grave ; niveau inconnu = info ; texte vide ou trop long nettoyé.
export function trierAlertes(alertes) {
  if (!Array.isArray(alertes)) return [];
  return alertes
    .filter((a) => a && typeof a === "object" && typeof a.texte === "string" && a.texte.trim())
    .map((a) => ({ niveau: Object.hasOwn(RANG_ALERTE, a.niveau) ? a.niveau : "info", texte: a.texte.trim().slice(0, 300) }))
    .sort((a, b) => RANG_ALERTE[a.niveau] - RANG_ALERTE[b.niveau]);
}

// ---------- Revenus, agenda, tâches de tout le tableau ----------

// 790 -> « 7,90 € », 123456 -> « 1 234,56 € » ; « ? » si ce n'est pas un nombre entier de centimes raisonnable.
export function formaterMontant(centimes, symbole) {
  if (!Number.isInteger(centimes) || centimes < 0 || centimes > 10 ** 12) return "?";
  const euros = String(Math.floor(centimes / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${euros},${String(centimes % 100).padStart(2, "0")} ${symbole}`;
}

const HORIZON_AGENDA = 14 * JOUR;
const NB_AGENDA = 6;
const objetSur = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const listeSure = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

// Les prochains rendez-vous de tous les projets : vidéos à poster, prochain Short programmé, reprise du live, vidéo longue de Marble,
// prochain envoi de StayGlow, prochain passage du bot.
export function construireAgenda(projets, maintenant) {
  if (!Array.isArray(projets)) return [];
  const debut = maintenant.getTime();
  const evenements = [];
  const dansLHorizon = (quand) => {
    const t = typeof quand === "string" ? Date.parse(quand) : NaN;
    return !Number.isNaN(t) && t >= debut && t <= debut + HORIZON_AGENDA;
  };
  const ajouter = (quand, source, texte) => {
    if (dansLHorizon(quand)) evenements.push({ quand, source, texte });
  };
  for (const p of projets) {
    if (!p || typeof p !== "object") continue;
    const nom = typeof p.nom === "string" ? p.nom : "Projet";
    const d = objetSur(p.details);
    if (p.adaptateur === "produits-numeriques") {
      for (const e of listeSure(d.calendrier)) {
        // L'identifiant (« p013-v05 ») dit de quel produit et de quelle vidéo il s'agit : deux produits ont souvent le même format.
        const id = typeof e.id === "string" && e.id.trim() ? ` · ${abreger(e.id, 12)}` : "";
        if (e.type === "video" && e.fait !== true) ajouter(e.quand, nom, `Boutique : poster « ${typeof e.format === "string" ? e.format : "vidéo"} »${id}`);
      }
    } else if (p.adaptateur === "falling-pickaxe") {
      // Seulement le prochain Short : il en part quatre par jour, ils cacheraient tous les autres rendez-vous.
      const prochain = listeSure(d.videos)
        .filter((v) => v.programme === true && dansLHorizon(v.publie_pour))
        .sort((a, b) => Date.parse(a.publie_pour) - Date.parse(b.publie_pour))[0];
      if (prochain) ajouter(prochain.publie_pour, nom, `Short FP : ${abreger(typeof prochain.titre === "string" ? prochain.titre : "", 28) || "(sans titre)"}`);
      const finPause = objetSur(d.live_etat).pause_jusqu_au;
      const reprise = jourDuCalendrier(finPause) ? debutDuJourParis(new Date(jourDuCalendrier(finPause).getTime() + JOUR).toISOString().slice(0, 10)) : null;
      if (reprise) ajouter(reprise, nom, "FP : reprise du live"); // « FP » comme « Short FP » juste au-dessus et « YouTube FP » du bilan
    } else if (p.adaptateur === "marble-conquest") {
      const programme = objetSur(d.programme);
      const titre = abreger(typeof programme.titre_longue === "string" ? programme.titre_longue : "", 40) || "nouvel épisode";
      if (instantIso(programme.prochaine_longue) !== null) ajouter(programme.prochaine_longue, nom, `Marble : ${titre} (vidéo longue)`);
    } else if (p.adaptateur === "stayglow") {
      const envoi = objetSur(d.envoi);
      if (envoi.etat !== "pause" && envoi.etat !== "bloque" && instantIso(envoi.prochain_passage) !== null) ajouter(envoi.prochain_passage, nom, "StayGlow : envoi des mails");
    } else if (p.adaptateur === "bot-concours") {
      const passages = Array.isArray(d.passages) ? d.passages : [];
      ajouter(passages[0], nom, "Passage du bot");
    }
  }
  return evenements.sort((a, b) => Date.parse(a.quand) - Date.parse(b.quand)).slice(0, NB_AGENDA);
}

const TEXTES_GUMROAD = {
  "a-configurer": ["action", "jeton à créer."],
  "jeton-invalide": ["action", "jeton invalide."],
  refuse: ["avertissement", "jeton refusé."],
  erreur: ["avertissement", "ne répond pas."],
};

// Les projets qui ont un bloc TikTok et des liens Telegram ; un compte ou un groupe sans projet connu va dans le premier.
const PROJETS_DES_BLOCS = ["concours", "boutique"];

const NOM_COURT = {
  "bot-concours": "Concours", "produits-numeriques": "Produits", tiktok: "TikTok", gumroad: "Gumroad",
  "falling-pickaxe": "Falling Pickaxe", "marble-conquest": "Marble", stayglow: "StayGlow",
};

// Les projets (« concours », « boutique ») dont toutes les vidéos d'aujourd'hui partent toutes seules (vidIQ), d'après l'agenda.
export function projetsPublicationAuto(projets) {
  const auto = new Set();
  for (const p of Array.isArray(projets) ? projets : []) {
    if (!p || typeof p !== "object" || p.adaptateur !== "agenda-videos" || p.statut !== "ok") continue;
    const liste = objetSur(p.details).auto_aujourdhui;
    for (const nom of Array.isArray(liste) ? liste : []) if (typeof nom === "string" && Object.hasOwn(ORDRE_DES_PROJETS, nom)) auto.add(nom);
  }
  return auto;
}

// 1 h 30 après son départ, une vidéo de vidIQ devrait se voir sur le compte public TikTok.
const MARGE_DEPART_VIDIQ = 90 * 60 * 1000;

// Ce que le compte public TikTok dit des vidéos que vidIQ publie aujourd'hui (jour de Paris). Le relevé TikTok donne, par compte,
// publiees_jour (vidéos parues aujourd'hui) et lu_a (l'heure où le compte a été lu) : seuls les départs passés depuis 1 h 30 à
// cette heure-là comptent, si bien qu'un relevé ancien (PC éteint, lecture en panne) ne fait jamais crier au loup.
// { manques: {compte: nombre de vidéos pas vues}, aVerifier: ids des vidéos de ces comptes (on ne sait pas laquelle manque),
// confirmees: ids des vidéos d'un compte où tout est paru }. Une vidéo supprimée le même jour peut faire signaler « à vérifier ».
export function suiviVidiq(projets, maintenant) {
  const suivi = { manques: new Map(), aVerifier: new Set(), confirmees: new Set() };
  if (!Array.isArray(projets) || !(maintenant instanceof Date) || Number.isNaN(maintenant.getTime())) return suivi;
  const aujourdhui = jourParis(maintenant);
  const auto = videosDeLAgenda(projets)
    .map((v) => ({ v, t: v.auto === null ? null : instantIso(v.auto) }))
    .filter(({ v, t }) => t !== null && v.compte !== null && jourParis(new Date(t)) === aujourdhui);
  for (const p of projets) {
    if (!p || typeof p !== "object" || p.adaptateur !== "tiktok") continue;
    for (const c of listeSure(objetSur(p.details).comptes)) {
      const lu = typeof c.lu_a === "string" ? instantIso(c.lu_a) : null;
      if (lu === null || !Number.isInteger(c.publiees_jour) || c.publiees_jour < 0 || jourParis(new Date(lu)) !== aujourdhui) continue;
      const dues = auto.filter(({ v, t }) => v.compte === c.compte && t + MARGE_DEPART_VIDIQ <= lu).map(({ v }) => v.id);
      if (dues.length === 0) continue;
      if (c.publiees_jour < dues.length) {
        suivi.manques.set(c.compte, dues.length - c.publiees_jour);
        for (const id of dues) suivi.aVerifier.add(id);
      } else for (const id of dues) suivi.confirmees.add(id);
    }
  }
  return suivi;
}

export const departsManques = (projets, maintenant) => suiviVidiq(projets, maintenant).manques;
export const videosAVerifier = (projets, maintenant) => suiviVidiq(projets, maintenant).aVerifier;

// « @compte : N vidéo(s) vidIQ à vérifier. » (sans « @compte : » pour le bloc TikTok, qui dit déjà le compte).
const texteVidiqAVerifier = (n) => `${n} vidéo${n > 1 ? "s" : ""} vidIQ à vérifier`;

// Vrai pour le rappel TikTok « vidéos à publier aujourd'hui » d'un projet que vidIQ publie tout seul : il n'y a rien à publier à la
// main (s'il manque une vidéo, une ligne « vidIQ à vérifier » le dit à la place : le rappel brut compterait aussi celles à venir).
const rappelPublieParVidiq = (a, auto) => a.sujet === "videos_du_jour" && auto.has(a.projet);

const dateOuMaintenant = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d : new Date());

// Les tâches de tous les projets, avec le nom court du projet à part ; pas encore triées.
function tachesAvecSource(projets, maintenant) {
  if (!Array.isArray(projets)) return [];
  const taches = [];
  const auto = projetsPublicationAuto(projets);
  const manques = departsManques(projets, dateOuMaintenant(maintenant));
  for (const p of projets) {
    if (!p || typeof p !== "object") continue;
    const nom = Object.hasOwn(NOM_COURT, p.adaptateur) ? NOM_COURT[p.adaptateur] : typeof p.nom === "string" ? p.nom : "Projet";
    const d = objetSur(p.details);
    for (const a of listeSure(d.a_faire)) {
      if (rappelPublieParVidiq(a, auto)) continue;
      taches.push({ nom, niveau: a.niveau, texte: typeof a.texte === "string" ? a.texte : "", onglet: PROJETS_DES_BLOCS.includes(a.projet) ? a.projet : null });
    }
    // l'agenda n'a pas de carte : c'est ici que se dit un registre de vidIQ abîmé (sinon on republierait à la main en double)
    if (p.adaptateur === "agenda-videos" && noteRegistreVidiq(d)) {
      taches.push({ nom: "Vidéos", niveau: "avertissement", texte: "Registre vidIQ illisible : vérifie avant de publier.", onglet: "concours" });
    }
    if (p.adaptateur === "tiktok") {
      for (const c of listeSure(d.comptes)) {
        const n = manques.get(c.compte);
        if (n > 0) taches.push({ nom, niveau: "action", texte: `@${c.compte} : ${texteVidiqAVerifier(n)}.`, onglet: PROJETS_DES_BLOCS.includes(c.projet) ? c.projet : null });
      }
    }
    if (p.adaptateur === "gumroad" && Object.hasOwn(TEXTES_GUMROAD, d.etat)) {
      const [niveau, texte] = TEXTES_GUMROAD[d.etat];
      taches.push({ nom, niveau, texte });
    }
  }
  return taches;
}

// Tout ce qu'il reste à faire ou à surveiller, de tous les projets, du plus grave au moins grave.
export function tachesDuTableau(projets, maintenant) {
  return trierAlertes(tachesAvecSource(projets, maintenant).map((t) => ({ niveau: t.niveau, texte: `${t.nom} : ${t.texte}` })));
}

// Un texte trop long coupé à `max` caractères (emoji entiers) avec « … », sans espace devant ; chaîne vide si ce n'est pas du texte.
export function abreger(texte, max) {
  if (typeof texte !== "string") return "";
  const lettres = Array.from(texte.trim());
  return lettres.length > max ? `${lettres.slice(0, max - 1).join("").trimEnd()}…` : lettres.join("");
}

// « Routine en alerte : … » (texte du collecteur de Marble) -> « Routine : … » : le même mot sur l'accueil et sur la carte, en moins de place.
const raccourcirAlerte = (t) => t.replace(/^Routine en alerte : /, "Routine : ");

// « Je relis et j'oublie tout — Fiches de révision… » -> « Je relis et j'oublie tout » : le début du titre suffit à reconnaître un produit.
export function nomCourtProduit(nom) {
  const debut = typeof nom === "string" ? nom.split(/\s+[—–|·]\s+/)[0].trim() : "";
  const lettres = Array.from(debut || "(sans nom)");
  return lettres.length > 60 ? `${lettres.slice(0, 59).join("")}…` : lettres.join("");
}

// « Refusés 24 · Expirés 131 · File 20 · Ordres à appliquer 0 · Passage il y a 30 min · Mémoire il y a 2 h » (Concours > Détails).
export function ligneSuiviBot(details, maintenant) {
  const d = objetSur(details);
  const c = objetSur(d.compteurs);
  return [
    `Refusés ${formaterNombre(c.refus)}`, `Expirés ${formaterNombre(c.expires)}`, `File ${formaterNombre(c.file)}`,
    `Ordres à appliquer ${formaterNombre(d.ordres_en_attente)}`,
    typeof d.dernier_passage === "string" ? `Passage ${ageLisible(d.dernier_passage, maintenant)}` : null,
    typeof d.derniere_activite === "string" ? `Mémoire ${ageLisible(d.derniere_activite, maintenant)}` : null,
  ].filter(Boolean).join(" · ");
}

// « 30 concours attendent ta décision. » : vrai pour ce rappel du bot, que la tuile et la pile de concours montrent déjà.
export function estRappelDeDecision(texte) {
  return typeof texte === "string" && /attend(?:ent)? ta décision/i.test(texte);
}

const ONGLET_DE_TACHE = {
  Concours: "concours", Produits: "boutique", Gumroad: "boutique", TikTok: "concours", "Falling Pickaxe": "live", Marble: "live", StayGlow: "autres",
};
const NOM_DU_GROUPE = { concours: "Concours", boutique: "Boutique", live: "YouTube", autres: "Projets" };
// Ces groupes réunissent des projets différents (les deux chaînes, StayGlow et les autres) : le texte dit de quel projet il parle.
const GROUPES_A_PRECISER = new Set(["live", "autres"]);
// Deux lignes de téléphone (style.css coupe .faire-texte à deux lignes) : l'échéance, le chiffre ou l'action de la fin restent lisibles
// (« Fin de l'envoi automatique le 29/01 : la prolonger ? », « Aucun passage de la routine depuis 30 h (PC éteint ?) »).
const TACHE_COURTE_MAX = 80;

// Les tâches à faire ou à surveiller, une ligne par thème (nombre + la plus grave) : l'accueil n'affiche pas vingt phrases.
// `cible` est l'onglet qui détaille le thème (null pour un projet inconnu). Les simples rappels sont laissés aux onglets.
export function groupesDeTaches(projets, maintenant) {
  const triees = tachesAvecSource(projets, maintenant)
    .filter((t) => typeof t.texte === "string" && t.texte.trim() && !estRappelDeDecision(t.texte))
    .map((t) => ({ nom: t.nom, niveau: Object.hasOwn(RANG_ALERTE, t.niveau) ? t.niveau : "info", texte: t.texte.trim(), onglet: t.onglet }))
    .filter((t) => t.niveau !== "info")
    .sort((a, b) => RANG_ALERTE[a.niveau] - RANG_ALERTE[b.niveau]);
  const groupes = new Map();
  for (const t of triees) {
    const cible = t.onglet ?? (Object.hasOwn(ONGLET_DE_TACHE, t.nom) ? ONGLET_DE_TACHE[t.nom] : null); // une tâche TikTok suit le projet de son compte
    const cle = cible ?? t.nom;
    const existant = groupes.get(cle);
    if (existant) {
      existant.nb += 1;
      continue;
    }
    const court = raccourcirAlerte(t.texte);
    const texte = cible && GROUPES_A_PRECISER.has(cible) ? `${t.nom} · ${court}` : court;
    const lettres = Array.from(texte);
    groupes.set(cle, {
      nom: cible ? NOM_DU_GROUPE[cible] : t.nom, nb: 1, niveau: t.niveau, cible,
      texte: lettres.length > TACHE_COURTE_MAX ? `${lettres.slice(0, TACHE_COURTE_MAX - 1).join("").trimEnd()}…` : texte,
    });
  }
  return [...groupes.values()].map(({ nom, nb, niveau, texte, cible }) => ({ nom, nb, niveau, texte, cible }));
}

// Les gros chiffres de l'accueil : une tuile par projet, à son nom. Une tuile seulement si la donnée existe.
export function tuilesAccueil(projets) {
  const liste = Array.isArray(projets) ? projets.filter((p) => p && typeof p === "object") : [];
  const details = (adaptateur) => liste.filter((p) => p.adaptateur === adaptateur).map((p) => objetSur(p.details))[0];
  const positif = (n) => estNombre(n) && n >= 0;
  const tuiles = [];

  const c = objetSur(details("bot-concours")?.compteurs);
  if (estNombre(c.cartes) && estNombre(c.acceptees)) {
    tuiles.push({ id: "concours", ton: "accent", valeur: formaterNombre(Math.max(0, c.cartes - c.acceptees)), libelle: "Concours", detail: "à décider", cible: "concours" });
  }

  const fp = details("falling-pickaxe");
  if (fp) {
    const live = etatLiveFp(fp);
    const vues = objetSur(fp.shorts_jour).moyenne_7j;
    const ton = live.etat === "direct" ? "danger" : live.etat === "absent-youtube" ? "warning" : "neutre";
    if (positif(vues)) {
      tuiles.push({ id: "falling-pickaxe", ton, valeur: nombreCourt(vues), libelle: "Falling Pickaxe", detail: ["vues/j", live.court].filter(Boolean).join(" · "), cible: "live" });
    } else if (live.etat) {
      tuiles.push({ id: "falling-pickaxe", ton, valeur: live.court, libelle: "Falling Pickaxe", detail: "", cible: "live" });
    }
  }

  const marble = objetSur(details("marble-conquest")?.vues).par_jour_7j;
  if (positif(marble)) tuiles.push({ id: "marble", ton: "neutre", valeur: nombreCourt(marble), libelle: "Marble", detail: "vues/j", cible: "live" });

  const sg = details("stayglow");
  const mails = objetSur(sg?.mails).total;
  if (entierPositif(mails)) {
    const oui = objetSur(sg.reponses).oui;
    tuiles.push({
      id: "stayglow", ton: entierPositif(oui) && oui > 0 ? "success" : "neutre", valeur: formaterNombre(mails), libelle: "StayGlow",
      detail: entierPositif(oui) ? `mails · ${formaterNombre(oui)} oui` : "mails", cible: "autres",
    });
  }
  return tuiles;
}

// Liens venus de l'API Gumroad et des exports TikTok : seulement leurs propres domaines, en https, sans identifiants ni port.
function lienDuDomaine(url, accepte) {
  if (typeof url !== "string" || /[\s\u0000-\u001f\u007f]/.test(url)) return null;
  try {
    const adresse = new URL(url);
    if (adresse.protocol !== "https:" || adresse.username || adresse.password || adresse.port) return null;
    return accepte(adresse.hostname) ? adresse.href : null;
  } catch {
    return null;
  }
}

export const lienGumroad = (url) => lienDuDomaine(url, (h) => h === "gumroad.com" || h.endsWith(".gumroad.com"));
export const lienTiktok = (url) => lienDuDomaine(url, (h) => h === "tiktok.com" || h.endsWith(".tiktok.com"));

// ---------- Onglets : la page ne montre qu'un thème à la fois (moins de défilement sur téléphone) ----------

export const ONGLETS = [
  { id: "resume", titre: "Accueil" },
  { id: "concours", titre: "Concours" },
  { id: "live", titre: "YouTube" }, // les deux chaînes : Falling Pickaxe (live et Shorts) et Marble Conquest
  { id: "autres", titre: "Projets" },
];
const ONGLET_DE = {
  "bot-concours": "concours", tiktok: "concours", "falling-pickaxe": "live", "marble-conquest": "live", stayglow: "autres",
};
// La boutique est en pause (ses projets, son compte TikTok, ses rappels) et l'agenda des vidéos n'a pas de carte : vidIQ publie seul.
// Le PC continue de les relever ; pour les revoir, il suffit de revenir sur ce réglage.
const ADAPTATEURS_EN_PAUSE = new Set(["produits-numeriques", "gumroad"]);
const SANS_CARTE = new Set(["agenda-videos"]);

export function sansBoutique(projets) {
  const garde = (x) => x && typeof x === "object" && x.projet !== "boutique";
  return (Array.isArray(projets) ? projets : [])
    .filter((p) => p && typeof p === "object" && !ADAPTATEURS_EN_PAUSE.has(p.adaptateur))
    .map((p) => {
      const d = p.details;
      if (!d || typeof d !== "object") return p;
      const details = { ...d };
      for (const cle of ["comptes", "a_faire"]) if (Array.isArray(d[cle])) details[cle] = d[cle].filter(garde);
      return { ...p, details };
    });
}
// L'ordre des cartes dans un onglet : Falling Pickaxe avant Marble, StayGlow en tête des projets ; les autres gardent l'ordre du manifeste.
const RANG_DANS_ONGLET = { "falling-pickaxe": 0, "marble-conquest": 1, stayglow: 0 };
const rangDansOnglet = (p) => (Object.hasOwn(RANG_DANS_ONGLET, p.adaptateur) ? RANG_DANS_ONGLET[p.adaptateur] : 9);

// Les projets rangés par onglet, dans l'ordre fixe de ONGLETS ; un onglet sans projet n'existe pas, sauf « Accueil » et ceux
// demandés en plus (ex. « boutique » pour le carnet de revenus, qui n'est pas un projet).
export function rangerEnOnglets(projets, extras = []) {
  const par = new Map(ONGLETS.map((o) => [o.id, []]));
  for (const p of Array.isArray(projets) ? projets : []) {
    if (!p || typeof p !== "object" || SANS_CARTE.has(p.adaptateur) || ADAPTATEURS_EN_PAUSE.has(p.adaptateur)) continue;
    par.get(Object.hasOwn(ONGLET_DE, p.adaptateur) ? ONGLET_DE[p.adaptateur] : "autres").push(p);
  }
  const voulus = new Set(Array.isArray(extras) ? extras : []);
  return ONGLETS
    .filter((o) => o.id === "resume" || par.get(o.id).length > 0 || voulus.has(o.id))
    .map((o) => ({ ...o, projets: [...par.get(o.id)].sort((a, b) => rangDansOnglet(a) - rangDansOnglet(b)) }));
}

// Une petite pastille sur l'onglet quand quelque chose demande l'attention ; null sinon. Ne plante jamais.
export function pastilleOnglet(id, projets, maintenant) {
  const liste = Array.isArray(projets) ? projets.filter((p) => p && typeof p === "object") : [];
  const de = (adaptateur) => liste.filter((p) => p.adaptateur === adaptateur).map((p) => objetSur(p.details));
  if (id === "resume") {
    const n = tachesDuTableau(liste, maintenant).filter((t) => t.niveau !== "info").length;
    return n > 0 ? { texte: String(n), niveau: "attention" } : null;
  }
  if (id === "concours") {
    const n = de("bot-concours").reduce((somme, d) => {
      const c = objetSur(d.compteurs);
      return somme + (estNombre(c.cartes) && estNombre(c.acceptees) ? Math.max(0, c.cartes - c.acceptees) : 0);
    }, 0);
    return n > 0 ? { texte: String(n), niveau: "info" } : null;
  }
  if (id === "boutique") return de("gumroad").some((d) => d.etat !== "ok") ? { texte: "!", niveau: "attention" } : null; // plus de pastille pour les vidéos en retard
  if (id === "live") return de("falling-pickaxe").some(enDirectFp) ? { texte: "●", niveau: "ok" } : null;
  if (id === "autres") {
    const oui = de("stayglow").map((d) => objetSur(d.reponses).oui).filter((n) => Number.isInteger(n) && n > 0).reduce((a, b) => a + b, 0);
    return oui > 0 ? { texte: String(oui), niveau: "attention" } : null;
  }
  return null;
}

// ---------- Produits locaux et boutique Gumroad ----------

const normaliserTitre = (t) => (typeof t === "string" ? t.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() : "");
const LONGUEUR_MIN_TITRE = 20; // un titre plus court est trop vague pour désigner un produit

function memeProduit(a, b) {
  if (a.length < LONGUEUR_MIN_TITRE || b.length < LONGUEUR_MIN_TITRE) return false;
  return a === b || a.startsWith(b) || b.startsWith(a) || a.slice(0, 40) === b.slice(0, 40);
}

// Quel dossier local est en ligne sur la boutique Gumroad ? Rapprochement par titre (accents, casse et ponctuation ignorés).
// parLocal[id] = { produit (de la boutique ou null), prixIdentique (true, false, ou null si impossible à comparer) } ;
// sansDossier = produits de la boutique qui n'ont pas de dossier local.
export function rapprocherProduits(locaux, boutique) {
  const enBoutique = listeSure(objetSur(boutique).produits).filter((p) => typeof p.permalink === "string" && typeof p.nom === "string");
  const pris = new Set();
  const parLocal = {};
  for (const l of Array.isArray(locaux) ? locaux : []) {
    if (!l || typeof l !== "object" || typeof l.id !== "string") continue;
    const titre = normaliserTitre(l.titre);
    const produit = enBoutique.find((p) => !pris.has(p.permalink) && memeProduit(titre, normaliserTitre(p.nom))) ?? null;
    if (produit) pris.add(produit.permalink);
    const comparable = produit && estNombre(l.prix_eur) && produit.devise === "EUR" && Number.isInteger(produit.prix_cents);
    parLocal[l.id] = { produit, prixIdentique: comparable ? Math.round(l.prix_eur * 100) === produit.prix_cents : null };
  }
  return { parLocal, sansDossier: enBoutique.filter((p) => !pris.has(p.permalink)) };
}

// « https://victorscale.gumroad.com/l/cdpifs » -> « cdpifs » (le permalien d'un produit Gumroad) ; null sinon.
const permalienGumroad = (lien) => {
  const t = typeof lien === "string" ? /\/l\/([A-Za-z0-9_-]{1,40})\/?$/.exec(lien) : null;
  return t ? t[1] : null;
};

// La ligne d'un produit dans « Ventes par produit » : « 6,90 € · 2 ventes · 13,80 $ · 3 avis · 4,7 ★ · prix libre · pas de dossier local ».
// Les avis, le prix libre et le dossier local manquant viennent de la boutique publique (`catalogue`, rapprochée par l'adresse ou le
// permalien) et de `sansDossier` (rapprocherProduits) ; chacun n'est écrit que s'il existe. Ne plante jamais.
export function metaVenteGumroad(produit, catalogue, sansDossier) {
  const p = objetSur(produit);
  const permalien = permalienGumroad(p.lien);
  const enBoutique = listeSure(catalogue).find((c) => (typeof p.lien === "string" && c.lien === p.lien) || (permalien !== null && c.permalink === permalien)) ?? null;
  const symbole = p.devise === "EUR" ? "€" : typeof p.devise === "string" ? p.devise : "";
  const avis = enBoutique && Number.isInteger(enBoutique.nb_avis) && enBoutique.nb_avis > 0
    ? [`${formaterNombre(enBoutique.nb_avis)} avis`, estNombre(enBoutique.note) && enBoutique.note > 0 ? `${formaterNombre(enBoutique.note)} ★` : null]
    : [];
  const sansDossierLocal = enBoutique !== null && listeSure(sansDossier).some((s) => s.permalink === enBoutique.permalink);
  return [
    Number.isInteger(p.prix_cents) ? formaterMontant(p.prix_cents, symbole) : null,
    estNombre(p.ventes) ? `${formaterNombre(p.ventes)} ${p.ventes === 1 ? "vente" : "ventes"}` : "?",
    formaterMontant(p.revenu_usd_cents, "$"),
    p.publie === true ? null : "non publié",
    ...avis,
    enBoutique && enBoutique.prix_libre === true ? "prix libre" : null,
    sansDossierLocal ? "pas de dossier local" : null,
  ].filter(Boolean).join(" · ");
}

// Le prix d'un produit local, sans sa note entre parenthèses (coupée à 30 caractères par le collecteur) : « 6,90 € » ; une option
// « payez ce que vous voulez » devient « 6,90 € · prix libre » (sauf « prix fixe »). null si ce n'est pas du texte.
// « prix libre » seulement quand Gumroad le confirme (prixLibreGumroad === true) ; une note locale qui parle de « payez ce que »
// ne dit que « prix libre possible » (la fiche dit que l'option existe, pas qu'elle est activée en ligne).
export function prixCourt(prix, prixLibreGumroad) {
  if (typeof prix !== "string" || !prix.trim()) return null;
  const [base, ...note] = prix.trim().split(" (");
  const reste = note.join(" (");
  if (prixLibreGumroad === true) return `${base.trim()} · prix libre`;
  return /payez ce que|prix libre/i.test(reste) && !/prix fixe/i.test(reste) ? `${base.trim()} · prix libre possible` : base.trim();
}

// ---------- Boîte aux ordres GitHub (page en ligne) ----------

// « https://github.com/moi/depot » -> « moi/depot » ; null pour toute autre adresse.
export function depotDepuisLien(url) {
  if (typeof url !== "string") return null;
  const trouve = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100})\/?$/.exec(url);
  return trouve && trouve[2] !== "." && trouve[2] !== ".." ? `${trouve[1]}/${trouve[2]}` : null;
}

// Seule une clé « fine-grained » est acceptée : limitée à un dépôt et à une permission, elle ne peut rien faire d'autre que créer des tickets.
// Une clé classique (ghp_…) ouvre tous les dépôts du compte : on la refuse.
export function cleGithubValide(texte) {
  return typeof texte === "string" && /^github_pat_[A-Za-z0-9_]{20,250}$/.test(texte);
}

const MESSAGES_GITHUB = {
  401: "La clé GitHub est refusée ou expirée : recrée-en une et enregistre-la de nouveau.",
  403: "La clé n'a pas le droit de créer des tickets sur ce dépôt : vérifie la permission « Issues » (lecture et écriture).",
  404: "Dépôt introuvable pour cette clé : elle doit être limitée au dépôt du bot, avec la permission « Issues ».",
  410: "Les tickets sont désactivés sur le dépôt du bot : active-les dans les réglages du dépôt (Features, Issues).",
  422: "GitHub a refusé l'ordre (ticket invalide ou tickets désactivés).",
  429: "GitHub demande de ralentir : réessaie dans une minute.",
};

export function messageErreurGithub(statut) {
  return Object.hasOwn(MESSAGES_GITHUB, statut) ? MESSAGES_GITHUB[statut] : "GitHub n'a pas pris l'ordre en compte : réessaie dans un moment.";
}

// La clé GitHub des ordres : celle que le tableau fournit avec les données chiffrées (rien à recopier sur le téléphone), sinon celle
// enregistrée sur l'appareil. Une clé de mauvaise forme n'est jamais utilisée.
export function choisirCleGithub(charge, stockee) {
  const fournie = charge && typeof charge === "object" ? charge.cle_github : null;
  if (cleGithubValide(fournie)) return { cle: fournie, origine: "donnees" };
  if (cleGithubValide(stockee)) return { cle: stockee, origine: "appareil" };
  return null;
}

// ---------- Commandes du live depuis la page en ligne (l'ordre part à GitHub, le PC l'exécute dans la minute) ----------

const RAPPEL_PC_ALLUME = " Le PC doit être allumé : un ordre qu'il n'exécute pas dans les 10 minutes est ignoré.";
const COMMANDES_LIVE = {
  couper: {
    libelle: "Couper le live", danger: true,
    avertissement: "Arrête le live, OBS et le surveillant (préparation et publication des Shorts) jusqu'au prochain démarrage (14 h ou ouverture de session). "
      + `Refusé si le live a démarré il y a moins de 10 minutes.${RAPPEL_PC_ALLUME}`,
  },
  lancer: {
    libelle: "Lancer le live", danger: false,
    avertissement: `Démarre le serveur du jeu, OBS et le direct YouTube : comptez 1 à 3 minutes. Falling Pickaxe refuse de lancer en dehors de ses heures de direct (8 h à 22 h).${RAPPEL_PC_ALLUME}`,
  },
};

// La commande à proposer d'après l'état connu du direct : couper s'il tourne, lancer s'il est arrêté, rien si on ne sait pas.
// (Le PC revérifie l'état réel avant d'agir : un relevé un peu ancien ne peut pas faire de dégât.)
export function commandeLiveEnLigne(enCours) {
  if (typeof enCours !== "boolean") return null;
  const action = enCours ? "couper" : "lancer";
  return { action, ...COMMANDES_LIVE[action] };
}

// Le titre exact du ticket que le PC attend (voir ordres_live_github.py) ; null pour toute autre action.
// « verrou » désactive les commandes du live en ligne (l'interrupteur d'urgence) ; seul le PC peut les rouvrir.
export function titreOrdreLive(action) {
  return action === "couper" || action === "lancer" || action === "verrou" ? `live_${action}` : null;
}

// Les ordres du live déjà donnés et pas encore exécutés : « couper » et / ou « lancer », d'après les titres des tickets ouverts.
export function actionsLiveEnAttente(tickets) {
  if (!Array.isArray(tickets)) return [];
  const actions = [];
  for (const t of tickets) {
    const trouve = t && typeof t.title === "string" ? /^live_(couper|lancer|verrou)$/.exec(t.title) : null;
    if (trouve && !actions.includes(trouve[1])) actions.push(trouve[1]);
  }
  return actions;
}

// Ce que le PC a répondu dans le ticket : le dernier commentaire écrit par le propriétaire du dépôt (200 caractères au plus) ; null sinon.
export function reponseDuPc(commentaires, proprietaire) {
  if (!Array.isArray(commentaires) || typeof proprietaire !== "string") return null;
  const siens = commentaires.filter((c) => c && typeof c === "object" && c.user && typeof c.user.login === "string"
    && c.user.login.toLowerCase() === proprietaire.toLowerCase() && typeof c.body === "string" && c.body.trim());
  if (siens.length === 0) return null;
  return Array.from(siens[siens.length - 1].body.trim()).slice(0, 200).join("");
}

// ---------- Bandeau « PC éteint », tirer pour actualiser, historique des ordres ----------

// « 45 min », « 3 h », « 2 j » ; « ? » si ce n'est pas une durée exploitable.
export function dureeLisible(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "?";
  if (ms < HEURE) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < JOUR) return `${Math.floor(ms / HEURE)} h`;
  return `${Math.floor(ms / JOUR)} j`;
}

const SEUIL_PC_ETEINT = 90 * MINUTE;

const FORMAT_HEURE_PARIS = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });

// Une ligne courte quand la page en ligne n'a rien reçu du PC depuis plus de 90 minutes (le PC publie toutes les 30 minutes quand il est allumé) ; null sinon.
// `cloudA` : l'heure du dernier relevé du robot GitHub ; s'il est plus récent que la publication du PC, la ligne ajoute que Telegram est à jour.
export function messagePcEteint(publieA, maintenant, cloudA) {
  const ecoule = typeof publieA === "string" ? maintenant.getTime() - Date.parse(publieA) : NaN;
  if (!Number.isFinite(ecoule) || ecoule <= SEUIL_PC_ETEINT) return null;
  const relevé = typeof cloudA === "string" ? Date.parse(cloudA) : NaN;
  const suite = Number.isFinite(relevé) && relevé > Date.parse(publieA) ? ` · Telegram à jour (${FORMAT_HEURE_PARIS.format(new Date(relevé))})` : "";
  return `PC éteint depuis ${dureeLisible(ecoule)}${suite}`;
}

const heureDeParis = (iso) => (typeof iso === "string" && Number.isFinite(Date.parse(iso)) ? FORMAT_HEURE_PARIS.format(new Date(iso)).replace(":", " h ") : null);

// Les vidéos de demain, envoyées chaque soir par le bot dans le groupe Telegram : la ligne d'état quand tout va bien ou que l'on attend,
// { ton, texte } (ton « ok » ou « info ») ; null quand le suivi n'a pas commencé ou quand il y a un problème (les alertes de la carte le disent déjà).
export function ligneVideosDeDemain(videos) {
  const v = objetSur(videos);
  const d = objetSur(v.demain);
  if (v.actif !== true) return null;
  if (d.etat === "arrivees") {
    const nombres = estNombre(d.envoyees) && estNombre(d.attendues) ? `${d.envoyees}/${d.attendues}` : null;
    return { ton: "ok", texte: `Vidéos de demain : ${nombres ?? "arrivées"}` }; // le ✅ dit déjà qu'elles sont arrivées
  }
  if (d.etat === "attendues") {
    const heure = heureDeParis(d.attendu_a);
    return { ton: "info", texte: `Vidéos de demain : attendues${heure ? ` vers ${heure}` : ""}` };
  }
  if (d.etat === "rien" && d.raison !== "pas-pretes") return { ton: "info", texte: "Pas de vidéo demain" };
  return null;
}

const PUBLICATIONS_CLOUD_MAX = 10;

function publicationsDuCloud(liste) {
  return (Array.isArray(liste) ? liste : [])
    .filter((p) => p && typeof p === "object" && Number.isInteger(p.id))
    .slice(0, PUBLICATIONS_CLOUD_MAX)
    .map((p) => ({ id: p.id, vues: estNombre(p.vues) ? p.vues : null, quand: typeof p.quand === "string" ? p.quand : null, texte: typeof p.texte === "string" ? p.texte.slice(0, 150) : "" }));
}

// Quand le PC est éteint (rien publié depuis plus de 90 minutes) et que le robot GitHub (deployer.yml) a relevé les chiffres publics plus récemment :
// une COPIE de la charge où le nombre d'abonnés et les dernières publications du canal Telegram sont ceux du robot. La charge d'origine n'est jamais
// modifiée ; si rien ne s'applique (relevé absent, abîmé, plus ancien, autre canal), c'est la même charge qui revient.
export function fusionnerReleveCloud(charge, cloud, maintenant) {
  if (!charge || typeof charge !== "object" || Array.isArray(charge) || !(maintenant instanceof Date)) return charge;
  const publieA = Date.parse(charge.publie_a);
  const releveA = cloud && typeof cloud === "object" ? Date.parse(cloud.releve_a) : NaN;
  if (!Number.isFinite(publieA) || !Number.isFinite(releveA) || releveA <= publieA || maintenant.getTime() - publieA <= SEUIL_PC_ETEINT) return charge;
  const canaux = objetSur(cloud.canaux);
  const copie = JSON.parse(JSON.stringify(charge));
  let applique = false;
  for (const releve of Object.values(objetSur(objetSur(copie.paquet).releves))) {
    for (const projet of releve && Array.isArray(releve.projets) ? releve.projets : []) {
      if (!projet || projet.adaptateur !== "bot-concours") continue;
      const canal = objetSur(objetSur(projet.details).canal);
      if (typeof canal.nom !== "string") continue;
      const cle = Object.keys(canaux).find((nom) => nom.toLowerCase() === canal.nom.toLowerCase());
      const relevé = cle ? objetSur(canaux[cle]) : null;
      if (!relevé || !Number.isInteger(relevé.abonnes) || relevé.abonnes < 0) continue;
      canal.abonnes = relevé.abonnes;
      canal.publications = publicationsDuCloud(relevé.publications);
      applique = true;
    }
  }
  if (!applique) return charge;
  copie.cloud_a = cloud.releve_a;
  return copie;
}

export const SEUIL_TIRER = 70;
const TIRER_MAX = 120;

// De combien de pixels le doigt a tiré la page vers le bas : 0 si la page n'est pas tout en haut ou si le doigt remonte.
export function distanceTiree(departY, courantY, defilement) {
  if (![departY, courantY, defilement].every((n) => typeof n === "number" && Number.isFinite(n))) return 0;
  if (defilement > 0) return 0;
  const ecart = courantY - departY;
  return ecart > 0 ? Math.min(ecart, TIRER_MAX) : 0;
}

export function doitActualiser(distance) {
  return typeof distance === "number" && distance >= SEUIL_TIRER;
}

const LIBELLES_TICKETS = {
  live_couper: { genre: "live", icone: "🛑", texte: "Couper le live" },
  live_lancer: { genre: "live", icone: "▶️", texte: "Lancer le live" },
  live_verrou: { genre: "live", icone: "🔒", texte: "Verrouiller les commandes du live" },
};

// Ce que dit le titre d'un ticket d'ordre (concours ou live) ; null pour tout autre ticket.
export function libelleOrdreTicket(ticket) {
  const titre = ticket && typeof ticket === "object" ? ticket.title : null;
  if (typeof titre !== "string") return null;
  if (/^ok_[0-9a-f]{10}$/.test(titre)) return { genre: "concours", icone: "✅", texte: "Publication demandée" };
  if (/^no_[0-9a-f]{10}$/.test(titre)) return { genre: "concours", icone: "❌", texte: "Refus demandé" };
  return Object.hasOwn(LIBELLES_TICKETS, titre) ? { ...LIBELLES_TICKETS[titre] } : null;
}

// Les ordres déjà traités (tickets fermés), le plus récent d'abord : { numero, genre, icone, texte, quand }.
export function historiqueDesOrdres(tickets, max = 10) {
  if (!Array.isArray(tickets)) return [];
  const lignes = [];
  for (const t of tickets) {
    const libelle = libelleOrdreTicket(t);
    if (!libelle || !Number.isInteger(t.number)) continue;
    const quand = [t.closed_at, t.created_at].find((d) => typeof d === "string" && !Number.isNaN(Date.parse(d)));
    if (quand) lignes.push({ numero: t.number, ...libelle, quand });
  }
  return lignes.sort((a, b) => Date.parse(b.quand) - Date.parse(a.quand)).slice(0, max);
}

// ---------- Concours : combien par plateforme, lots de refus, statistiques ----------

// [{ nom, n }] : les plus nombreuses d'abord, à égalité l'ordre alphabétique.
function compterParPlateforme(cartes) {
  const nombres = new Map();
  for (const c of cartes) nombres.set(nomPlateforme(c), (nombres.get(nomPlateforme(c)) ?? 0) + 1);
  return [...nombres].map(([nom, n]) => ({ nom, n })).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom, "fr"));
}

// Les concours à décider, comptés par plateforme (pour les filtres).
export function plateformesDeLaPile(cartes, maintenant, masques = new Set()) {
  return compterParPlateforme(pileDeConcours(cartes, { maintenant, masques }));
}

const PLAFOND_LOT = 50; // le bot lit 50 ordres au plus par passage
const SCORE_BAS = 55;

// Les lots de refus proposés pour la pile : { id, libelle, codes } ; le libellé donne le nombre réel, le lot est plafonné à 50.
export function groupesDeRefus(pile, maintenant) {
  const cartes = Array.isArray(pile) ? pile.filter((c) => c && typeof c === "object" && typeof c.code === "string") : [];
  const lot = (id, libelle, choisies) => ({ id, libelle: `${libelle} (${choisies.length})`, codes: choisies.slice(0, PLAFOND_LOT).map((c) => c.code) });
  const groupes = [];
  const termines = cartes.filter((c) => libelleFin(c.fin, maintenant).termine);
  if (termines.length > 0) groupes.push(lot("termines", "Concours terminés", termines));
  for (const { nom, n } of compterParPlateforme(cartes)) {
    if (n >= 2) groupes.push(lot(`plateforme:${nom}`, `Tous ceux de ${nom}`, cartes.filter((c) => nomPlateforme(c) === nom)));
  }
  const faibles = cartes.filter((c) => estNombre(c.score) && c.score <= SCORE_BAS);
  if (faibles.length >= 2) groupes.push(lot("score-bas", `Score de ${SCORE_BAS} ou moins`, faibles));
  return groupes;
}

// Les chiffres de l'onglet Concours : à décider (dont terminés) et publiés récemment, par plateforme.
export function statsConcours(details, maintenant) {
  const d = objetSur(details);
  const pile = pileDeConcours(Array.isArray(d.cartes) ? d.cartes : [], { maintenant });
  const publies = listeSure(d.publies_recents);
  const compteurs = objetSur(d.compteurs);
  const nombre = (v) => (estNombre(v) ? v : null);
  return {
    aDecider: pile.length, termines: pile.filter((c) => libelleFin(c.fin, maintenant).termine).length,
    parPlateformeADecider: compterParPlateforme(pile),
    publiesRecents: publies.length, publiesParPlateforme: compterParPlateforme(publies),
    publies7j: nombre(compteurs.publies_7j), publiesTotal: nombre(compteurs.publies), refus: nombre(compteurs.refus),
  };
}

// ---------- Argent : ventes, revenu par période, courbe, objectif Telegram, bilan de la semaine ----------

const venteValide = (v) => v && typeof v === "object" && typeof v.quand === "string" && !Number.isNaN(Date.parse(v.quand))
  && Number.isInteger(v.montant_cents) && v.montant_cents >= 0;

// Les ventes lisibles, la plus récente d'abord (les remboursées restent, signalées par `rembourse`).
export function ventesRecentes(ventes, max = 5) {
  if (!Array.isArray(ventes)) return [];
  return ventes.filter(venteValide).sort((a, b) => Date.parse(b.quand) - Date.parse(a.quand)).slice(0, max).map((v) => ({ ...v }));
}

// Les n derniers jours civils à Paris, du plus ancien au plus récent (« 2026-11-01 »).
function derniersJours(maintenant, n) {
  return Array.from({ length: n }, (_, i) => jourParis(new Date(maintenant.getTime() - (n - 1 - i) * JOUR)));
}

// La monnaie dans laquelle on a vendu le plus de fois (ventes non remboursées) ; null s'il n'y en a aucune.
function monnaiePrincipale(ventes) {
  const nombres = new Map();
  for (const v of ventes) if (!v.rembourse) nombres.set(v.devise ?? null, (nombres.get(v.devise ?? null) ?? 0) + 1);
  const [premiere] = [...nombres].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  return premiere ? { devise: premiere[0], autres: nombres.size > 1 } : { devise: null, autres: false };
}

// Le revenu d'aujourd'hui, des 7 et des 30 derniers jours (jours de Paris), sans les ventes remboursées, dans la monnaie principale.
export function revenuParPeriode(ventes, maintenant) {
  const lisibles = Array.isArray(ventes) ? ventes.filter(venteValide) : [];
  const { devise, autres } = monnaiePrincipale(lisibles);
  const somme = (jours) => {
    const ensemble = new Set(jours);
    const retenues = lisibles.filter((v) => !v.rembourse && (v.devise ?? null) === devise && ensemble.has(jourParis(new Date(v.quand))));
    return { cents: retenues.reduce((total, v) => total + v.montant_cents, 0), nb: retenues.length };
  };
  const trente = derniersJours(maintenant, 30);
  return {
    devise: devise ?? null, aujourdhui: somme(trente.slice(-1)), sept: somme(trente.slice(-7)), trente: somme(trente), autresDevises: autres,
  };
}

// Un point par jour (« date », « valeur » en centimes), zéro les jours sans vente : pour la courbe du revenu.
export function courbeRevenu(ventes, maintenant, jours = 30) {
  const lisibles = Array.isArray(ventes) ? ventes.filter(venteValide) : [];
  const { devise } = monnaiePrincipale(lisibles);
  const parJour = new Map();
  for (const v of lisibles) {
    if (v.rembourse || (v.devise ?? null) !== devise) continue;
    const jour = jourParis(new Date(v.quand));
    parJour.set(jour, (parJour.get(jour) ?? 0) + v.montant_cents);
  }
  return derniersJours(maintenant, jours).map((date) => ({ date, valeur: parJour.get(date) ?? 0 }));
}

// « € » pour EUR, « $ » pour USD, sinon le code ; « € » par défaut (boutique en euros).
export function symboleDevise(devise) {
  if (typeof devise !== "string" || !devise) return "€";
  return devise === "EUR" ? "€" : devise === "USD" ? "$" : devise;
}

// Où en est la chaîne Telegram de son objectif d'abonnés : { abonnes, objectif, pct, restant } ; null si on ne sait pas.
export function progressionObjectifTelegram(projets) {
  const projet = Array.isArray(projets) ? projets.find((p) => p && typeof p === "object" && p.adaptateur === "bot-concours") : null;
  const canal = objetSur(objetSur(projet && projet.details).canal);
  if (!estNombre(canal.abonnes) || !estNombre(canal.objectif) || canal.objectif <= 0) return null;
  return { abonnes: canal.abonnes, objectif: canal.objectif, pct: pourcentageQuota(canal.abonnes, canal.objectif), restant: Math.max(0, canal.objectif - canal.abonnes) };
}

// Ce qui a changé sur `jours` jours d'après une courbe de points { date, valeur } : { gain, depuis } ; null s'il y a moins de deux points lisibles.
export function gainSurPeriode(courbe, maintenant, jours) {
  const points = Array.isArray(courbe)
    ? courbe.filter((p) => p && typeof p === "object" && typeof p.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.date) && estNombre(p.valeur))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    : [];
  if (points.length < 2) return null;
  const limite = jourParis(new Date(maintenant.getTime() - jours * JOUR));
  const fin = points[points.length - 1];
  const debut = [...points].reverse().find((p) => p.date <= limite && p !== fin) ?? points[0];
  return { gain: fin.valeur - debut.valeur, depuis: debut.date };
}

// Le bilan des 7 derniers jours : abonnés Telegram et TikTok gagnés, vues TikTok, concours publiés, ventes et revenu. null pour ce qu'on ne sait pas.
export function bilanSemaine(projets, maintenant) {
  const liste = Array.isArray(projets) ? projets.filter((p) => p && typeof p === "object") : [];
  const details = (adaptateur) => liste.filter((p) => p.adaptateur === adaptateur).map((p) => objetSur(p.details));
  const bot = details("bot-concours")[0];
  const sommeDesGains = (cle) => {
    const gains = details("tiktok").flatMap((d) => listeSure(d.comptes)).map((c) => gainSurPeriode(c[cle], maintenant, 7)).filter(Boolean);
    return gains.length > 0 ? gains.reduce((total, g) => total + g.gain, 0) : null;
  };
  const gumroad = details("gumroad")[0];
  let ventes7j = null;
  if (gumroad && Array.isArray(gumroad.ventes)) {
    const { devise, sept } = revenuParPeriode(gumroad.ventes, maintenant);
    ventes7j = { nb: sept.nb, cents: sept.cents, devise };
  }
  // Les deux chaînes YouTube et StayGlow : les moyennes sur 7 jours des adaptateurs, ramenées à la semaine.
  const fp = details("falling-pickaxe")[0];
  let youtube = null;
  if (fp) {
    const rythme = objetSur(fp.abonnes_rythme).par_jour_7j;
    const vuesJour = objetSur(fp.shorts_jour).moyenne_7j;
    const sur7j = { abonnes7j: estNombre(rythme) ? Math.round(rythme * 7) : null, vuesJour: estNombre(vuesJour) && vuesJour >= 0 ? vuesJour : null };
    if (sur7j.abonnes7j !== null || sur7j.vuesJour !== null) youtube = sur7j;
  }
  const vuesMarble = objetSur(objetSur(details("marble-conquest")[0]).vues).par_jour_7j;
  const mails = objetSur(objetSur(details("stayglow")[0]).mails);
  const oui = objetSur(objetSur(details("stayglow")[0]).reponses).oui;
  return {
    telegram: bot ? gainSurPeriode(objetSur(bot.canal).courbe, maintenant, 7) : null,
    tiktokAbonnes: sommeDesGains("courbe"), tiktokVues: sommeDesGains("courbe_vues"),
    publies7j: bot && estNombre(objetSur(bot.compteurs).publies_7j) ? bot.compteurs.publies_7j : null,
    ventes7j,
    youtube,
    marble: estNombre(vuesMarble) && vuesMarble >= 0 ? { vues7j: Math.round(vuesMarble * 7) } : null,
    stayglow: Number.isInteger(mails.total) && mails.total >= 0 ? { mails: mails.total, oui: Number.isInteger(oui) && oui >= 0 ? oui : null } : null,
  };
}

// ---------- Prospection : la liste écrite par la routine (dépôt livraisons-videos, branche prospection) ----------
// Chaque ligne : un e-mail (brouillon Gmail à envoyer), un message privé (à copier-coller) ou un profil à vérifier.
// Un bouton du tableau ouvre un ticket « mail_<id> » ou « fait_<id> » dans ce dépôt ; un workflow GitHub l'applique dans la minute.

const ID_PROSPECTION = /^[0-9a-f]{8}$/;
const JOUR_ISO = /^\d{4}-\d{2}-\d{2}$/;
const TYPES_PROSPECTION = ["email", "dm", "verifier"];
const STATUTS_FAITS = new Set(["envoyé", "vérifié"]);
export const NOM_DEPOT_PROSPECTION = "livraisons-videos";

// « propriétaire/livraisons-videos », du même propriétaire que le dépôt du bot ; null si on ne le connaît pas.
export function depotProspection(depotDuBot) {
  if (typeof depotDuBot !== "string" || !/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(depotDuBot)) return null;
  return `${depotDuBot.split("/")[0]}/${NOM_DEPOT_PROSPECTION}`;
}

const texteSur = (v, max) => (typeof v === "string" && v.trim() ? Array.from(v.trim()).slice(0, max).join("") : "");

// Le fichier de la routine, gardé seulement s'il est bien formé : { maj, actions } ; les lignes illisibles sont ignorées.
export function lireListeProspection(json) {
  const brut = objetSur(json);
  const actions = [];
  const vus = new Set();
  for (const a of listeSure(brut.actions)) {
    if (typeof a.id !== "string" || !ID_PROSPECTION.test(a.id) || vus.has(a.id)) continue;
    if (!TYPES_PROSPECTION.includes(a.type) || typeof a.jour !== "string" || !JOUR_ISO.test(a.jour)) continue;
    vus.add(a.id);
    actions.push({
      id: a.id, type: a.type, jour: a.jour,
      pseudo: texteSur(a.pseudo, 60) || "(sans nom)",
      plateforme: texteSur(a.plateforme, 30),
      lien: lienPlateforme(a.lien),
      a: a.type === "email" ? texteSur(a.a, 120) : "",
      objet: a.type === "email" ? texteSur(a.objet, 200) : "",
      message: texteSur(a.message, 3000),
      notes: texteSur(a.notes, 600),
      statut: texteSur(a.statut, 30) || "à envoyer",
      envoye_le: typeof a.envoye_le === "string" ? a.envoye_le : null,
      retour: texteSur(a.retour, 200),
    });
  }
  return { maj: typeof brut.maj === "string" ? brut.maj : null, actions };
}

const RANG_TYPE = { email: 0, dm: 1, verifier: 2 };

// Ce qui est à faire aujourd'hui (retards compris, les plus anciens d'abord), ce qui vient ensuite, ce qui est déjà fait.
export function classerProspection(actions, maintenant) {
  const aujourdhui = jourParis(maintenant);
  const sortie = { aFaire: [], aVenir: [], faits: [], compte: { email: 0, dm: 0, verifier: 0 } };
  for (const a of Array.isArray(actions) ? actions : []) {
    if (!a || typeof a !== "object") continue;
    if (STATUTS_FAITS.has(a.statut)) sortie.faits.push(a);
    else if (a.jour <= aujourdhui) {
      sortie.aFaire.push({ ...a, enRetard: a.jour < aujourdhui });
      sortie.compte[a.type] = (sortie.compte[a.type] ?? 0) + 1;
    } else sortie.aVenir.push(a);
  }
  const ordre = (x, y) => x.jour.localeCompare(y.jour) || RANG_TYPE[x.type] - RANG_TYPE[y.type];
  sortie.aFaire.sort(ordre);
  sortie.aVenir.sort(ordre);
  sortie.faits.sort((x, y) => String(y.envoye_le ?? "").localeCompare(String(x.envoye_le ?? "")));
  return sortie;
}

// « 2 e-mails, 3 messages privés et 1 profil à vérifier » ; "" s'il n'y a rien.
export function resumeProspection(compte) {
  const c = objetSur(compte);
  const morceaux = [
    estNombre(c.email) && c.email > 0 ? `${c.email} e-mail${c.email > 1 ? "s" : ""}` : null,
    estNombre(c.dm) && c.dm > 0 ? `${c.dm} message${c.dm > 1 ? "s" : ""} privé${c.dm > 1 ? "s" : ""}` : null,
    estNombre(c.verifier) && c.verifier > 0 ? `${c.verifier} profil${c.verifier > 1 ? "s" : ""} à vérifier` : null,
  ].filter(Boolean);
  if (morceaux.length === 0) return "";
  return morceaux.length === 1 ? morceaux[0] : `${morceaux.slice(0, -1).join(", ")} et ${morceaux[morceaux.length - 1]}`;
}

// La ligne « À faire en premier » de l'accueil ; null s'il n'y a rien à faire aujourd'hui.
export function tacheProspection(classement) {
  const c = objetSur(classement);
  const aFaire = listeSure(c.aFaire);
  if (aFaire.length === 0) return null;
  const retard = aFaire.some((a) => a.enRetard === true);
  return {
    nom: "Prospection", nb: aFaire.length, cible: "boutique", niveau: retard ? "erreur" : "avertissement",
    // « En retard » en tête : aucune coupe ne peut l'enlever (le point rouge le dit aussi). La ligne ouvre Boutique.
    texte: abreger(retard ? `En retard · ${resumeProspection(c.compte)}` : `${resumeProspection(c.compte)} à envoyer`, TACHE_COURTE_MAX),
  };
}

// Le titre du ticket d'un bouton : « mail_<id> » pour envoyer un e-mail, « fait_<id> » pour un message privé ou une vérification.
export function titreOrdreProspection(ligne) {
  if (!ligne || typeof ligne !== "object" || typeof ligne.id !== "string" || !ID_PROSPECTION.test(ligne.id)) return null;
  if (ligne.type === "email") return `mail_${ligne.id}`;
  if (ligne.type === "dm" || ligne.type === "verifier") return `fait_${ligne.id}`;
  return null;
}

// Les ordres déjà donnés et pas encore appliqués (tickets ouverts) : les identifiants des lignes concernées.
export function ordresProspectionEnAttente(tickets) {
  const ids = new Set();
  for (const t of listeSure(tickets)) {
    const m = typeof t.title === "string" ? /^(?:mail|fait|essai)_([0-9a-f]{8})$/.exec(t.title) : null;
    if (m) ids.add(m[1]);
  }
  return ids;
}

// La réponse du workflow dans un ticket (dernier commentaire du robot GitHub), 200 caractères au plus ; null s'il n'a pas répondu.
export function reponseDuWorkflow(commentaires) {
  const siens = listeSure(commentaires).filter((c) => c.user && c.user.login === "github-actions[bot]" && typeof c.body === "string" && c.body.trim());
  if (siens.length === 0) return null;
  return Array.from(siens[siens.length - 1].body.trim()).slice(0, 200).join("");
}

const MESSAGES_LISTE_PROSPECTION = {
  401: "La clé GitHub est refusée ou expirée : recrée-la, puis remets-la dans cle_github_ordres.txt sur le PC.",
  403: "La clé GitHub n'a pas le droit de lire le dépôt livraisons-videos : ajoute-lui la permission « Contents » en lecture.",
  404: "La clé GitHub n'ouvre pas encore le dépôt livraisons-videos : ajoute ce dépôt à la clé, avec « Contents » (lecture) et « Issues » (lecture et écriture).",
};

// Pourquoi la liste ne s'affiche pas, en une phrase.
export function messageListeProspection(statut) {
  return Object.hasOwn(MESSAGES_LISTE_PROSPECTION, statut) ? MESSAGES_LISTE_PROSPECTION[statut] : "La liste de prospection est illisible pour le moment : réessaie dans un moment.";
}

// ---------- Confort : rafraîchir sans faire sauter la page, glisser un concours, chiffres qui comptent, accueil, icônes ----------

export const DELAI_REDESSIN_MS = 10 * MINUTE;

// Le rafraîchissement automatique ne redessine la page que si les données ont changé (ou si l'affichage a vieilli : les « il y a 5 min »
// ne se mettent à jour qu'en redessinant) ; un rafraîchissement demandé à la main redessine toujours. Ne plante jamais.
export function doitRedessiner(empreinteAvant, empreinteApres, dernierRenduMs, maintenantMs, force = false) {
  if (force === true || typeof empreinteAvant !== "string" || typeof empreinteApres !== "string" || empreinteAvant !== empreinteApres) return true;
  if (!estNombre(dernierRenduMs) || !estNombre(maintenantMs)) return true;
  return maintenantMs - dernierRenduMs >= DELAI_REDESSIN_MS;
}

// Ce qui décide si la page doit changer : tout le relevé SAUF l'heure à laquelle il a été pris (elle change à chaque lecture, sans rien changer
// à ce que l'on voit). Null si la valeur est illisible : on redessine alors, comme avant.
export function empreinteDuRendu(valeur) {
  try {
    return JSON.stringify(valeur, (cle, v) => (cle === "genere_a" || cle === "releve_a" ? undefined : v));
  } catch {
    return null;
  }
}

export const GLISSE_SEUIL_PX = 96; // glissement lent : il faut aller au moins jusque-là
export const GLISSE_SEUIL_RAPIDE_PX = 48; // coup de doigt rapide : un geste plus court suffit
export const GLISSE_APERCU_PX = 48; // à partir de là, la carte se teinte pour annoncer la décision
const GLISSE_VITESSE_MIN = 0.6; // pixels par milliseconde

// Vers où va le doigt : « ok » (droite = publier), « no » (gauche = refuser), ou null (trop court ou plutôt vertical : on fait défiler la page).
export function directionGlisse(dx, dy, seuil) {
  if (!Number.isFinite(dx) || !Number.isFinite(seuil)) return null;
  const vertical = Number.isFinite(dy) ? Math.abs(dy) : 0;
  if (Math.abs(dx) < seuil || Math.abs(dx) <= 1.5 * vertical) return null;
  return dx > 0 ? "ok" : "no";
}

// La décision prise quand le doigt se relève : un long glissement, ou un coup de doigt rapide.
export function decisionDeGlisse(dx, dy, dureeMs) {
  const lent = directionGlisse(dx, dy, GLISSE_SEUIL_PX);
  if (lent) return lent;
  const duree = Number.isFinite(dureeMs) ? Math.max(dureeMs, 1) : Infinity;
  if (!Number.isFinite(dx) || Math.abs(dx) / duree < GLISSE_VITESSE_MIN) return null;
  return directionGlisse(dx, dy, GLISSE_SEUIL_RAPIDE_PX);
}

const ENTIER_AFFICHE = /^(?:\d{1,3}(?:[   ]\d{3})*|\d{1,7})$/;
const ENTIER_ANIMABLE_MAX = 9_999_999;

// « 1 234 » -> 1234 ; tout ce qui n'est pas un entier simple (« 3 / 5 », « 12 € », « +3 », « ? ») reste tel quel : null.
export function entierAnimable(texte) {
  if (typeof texte !== "string" || !ENTIER_AFFICHE.test(texte)) return null;
  const n = Number(texte.replace(/[   ]/g, ""));
  return n <= ENTIER_ANIMABLE_MAX ? n : null;
}

// La valeur affichée pendant que le chiffre « compte » : part de 0, ralentit, arrive exactement à `final`.
export function valeurAnimee(final, progression) {
  const t = Number.isFinite(progression) ? Math.min(1, Math.max(0, progression)) : 1;
  return Math.round(final * (1 - (1 - t) ** 3));
}

function lirePoints(points) {
  if (typeof points !== "string") return [];
  return points.trim().split(/\s+/).map((t) => t.split(",")).filter((p) => p.length === 2 && p.every((s) => s !== "" && Number.isFinite(Number(s))));
}

// Les points de la courbe + le bas de l'image : de quoi colorer la zone sous la courbe.
export function zoneSousCourbe(points, bas) {
  const liste = lirePoints(points);
  if (liste.length < 2 || !estNombre(bas)) return "";
  return `${liste.map((p) => p.join(",")).join(" ")} ${liste[liste.length - 1][0]},${bas} ${liste[0][0]},${bas}`;
}

// Le dernier point de la courbe (celui que l'on marque d'un rond), ou null.
export function dernierPoint(points) {
  const liste = lirePoints(points);
  if (liste.length === 0) return null;
  const [x, y] = liste[liste.length - 1];
  return { x: Number(x), y: Number(y) };
}

// Le bonjour de l'accueil, selon l'heure de Paris (0 à 23).
export function salutation(heure) {
  if (!Number.isInteger(heure) || heure < 0 || heure > 23) return "Bonjour";
  if (heure >= 18 || heure < 5) return "Bonsoir";
  return heure < 12 ? "Bonjour" : "Bon après-midi";
}

// La phrase du jour en haut de l'accueil et son ton : rouge s'il y a une panne, orange s'il y a des choses à faire, vert sinon.
// Une seule bonne nouvelle de la semaine, une vente d'abord ; une baisse ou un zéro se voit dans le bilan, pas ici.
export function phraseAccueil(groupes, bilan) {
  const liste = Array.isArray(groupes) ? groupes.filter((g) => g && typeof g === "object") : [];
  const b = objetSur(bilan);
  const etat = liste.some((g) => g.niveau === "erreur") ? "erreur" : liste.length > 0 ? "attention" : "ok";
  const parties = [liste.length > 0 ? `${liste.length} à faire` : "Rien à faire"];
  const nouvelles = [];
  const ventes = objetSur(b.ventes7j).nb;
  if (estNombre(ventes) && ventes > 0) nouvelles.push(`${formaterNombre(ventes)} vente${ventes > 1 ? "s" : ""}`);
  const gainTelegram = objetSur(b.telegram).gain;
  if (estNombre(gainTelegram) && gainTelegram > 0) nouvelles.push(`+${formaterNombre(gainTelegram)} abonnés Telegram`);
  if (estNombre(b.tiktokAbonnes) && b.tiktokAbonnes > 0) nouvelles.push(`+${formaterNombre(b.tiktokAbonnes)} abonnés TikTok`);
  return { etat, texte: [...parties, ...nouvelles.slice(0, 1)].join(" · ") };
}

// Les icônes de la barre du bas : des traits (chemins SVG dans un carré de 24), dessinés par la page. Rubrique inconnue : celle des projets.
const ICONES_SVG = {
  resume: ["M3.5 11.2 12 4l8.5 7.2", "M5.8 9.8V19.5h12.4V9.8", "M10 19.5v-5h4v5"],
  concours: ["M4 11h16v9H4z", "M3 7.5h18V11H3z", "M12 7.5V20", "M12 7.5C10.5 4 7 4.2 7.2 6.2c.2 1.4 2.6 1.3 4.8 1.3", "M12 7.5C13.5 4 17 4.2 16.8 6.2c-.2 1.4-2.6 1.3-4.8 1.3"],
  boutique: ["M5.5 8.5h13l-1 11.5h-11z", "M9 8.5V7a3 3 0 0 1 6 0v1.5"],
  tiktok: ["M9.5 17.5V5.8l9.5-2v11.7", "M3.5 17.5a3 3 0 1 0 6 0 3 3 0 1 0-6 0", "M13 15.5a3 3 0 1 0 6 0 3 3 0 1 0-6 0"],
  live: ["M3.5 7.5a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3z", "M10 9.2v5.6l4.8-2.8z"], // l'écran « lecture » de YouTube
  publier: ["M4.5 6.5h15v13h-15z", "M4.5 10.5h15", "M8.5 4.5v4", "M15.5 4.5v4", "M9 15l2 2 4-4"],
  autres: ["M4 4h6.5v6.5H4z", "M13.5 4H20v6.5h-6.5z", "M4 13.5h6.5V20H4z", "M13.5 13.5H20V20h-6.5z"], // quatre cases : les projets
};

export function traitsIcone(id) {
  return typeof id === "string" && Object.hasOwn(ICONES_SVG, id) ? ICONES_SVG[id] : ICONES_SVG.autres;
}

// ---------- Tri rapide des concours : on passe au suivant tout de suite, les décisions partent en fond, dans l'ordre ----------

export const DELAI_ANNULATION_MS = 2500; // le temps d'appuyer sur « Annuler » avant que la décision parte vraiment
const CODE_CARTE = /^[0-9a-f]{10}$/;
const TITRE_FILE_MAX = 120;
const FILE_ENVOI_MAX = 100;

const entreeDeFile = (code, action, titre, pret) => ({
  code, action, titre: typeof titre === "string" ? titre.slice(0, TITRE_FILE_MAX) : "", pret: estNombre(pret) ? pret : 0,
});
const decisionValide = (code, action) => typeof code === "string" && CODE_CARTE.test(code) && (action === "ok" || action === "no");

// La file gardée dans le téléphone, relue : seulement des entrées valides, une par concours (la plus récente), 100 au plus.
export function fileEnvoiValide(liste) {
  if (!Array.isArray(liste)) return [];
  let file = [];
  for (const e of liste) {
    if (!e || typeof e !== "object" || !decisionValide(e.code, e.action)) continue;
    file = file.filter((x) => x.code !== e.code);
    file.push(entreeDeFile(e.code, e.action, e.titre, e.pret));
  }
  return file.slice(-FILE_ENVOI_MAX);
}

// Ajoute une décision au bout de la file (elle part après le délai d'annulation) ; remplace celle du même concours si elle n'est pas partie.
export function ajouterDecision(file, code, action, titre, maintenantMs) {
  const base = Array.isArray(file) ? file : [];
  if (!decisionValide(code, action)) return base;
  const depart = (estNombre(maintenantMs) ? maintenantMs : 0) + DELAI_ANNULATION_MS;
  return [...base.filter((e) => e.code !== code), entreeDeFile(code, action, titre, depart)];
}

export function retirerDecision(file, code) {
  return Array.isArray(file) ? file.filter((e) => e.code !== code) : [];
}

// La décision à envoyer maintenant (la première de la file, si son délai d'annulation est passé), ou combien attendre.
export function prochainEnvoi(file, maintenantMs) {
  if (!Array.isArray(file) || file.length === 0) return { entree: null, attenteMs: null };
  const premiere = file[0];
  return premiere.pret <= maintenantMs ? { entree: premiere, attenteMs: 0 } : { entree: null, attenteMs: premiere.pret - maintenantMs };
}

const TOUCHES_DE_TRI = { ArrowRight: "ok", ArrowLeft: "no", ArrowDown: "passer" };

// Au clavier (ordinateur) : → publier, ← refuser, ↓ passer. Rien pendant que l'on écrit dans un champ ou avec Ctrl, Cmd, Alt.
export function toucheDeTri(touche) {
  const t = touche && typeof touche === "object" ? touche : {};
  if (t.dansUnChamp || t.ctrlKey || t.metaKey || t.altKey) return null;
  return typeof t.key === "string" && Object.hasOwn(TOUCHES_DE_TRI, t.key) ? TOUCHES_DE_TRI[t.key] : null;
}

// ---------- TikTok et Telegram rangés par projet : Concours Gratuits FR d'un côté, la boutique de l'autre ----------

// L'onglet d'un compte TikTok : celui que dit le relevé (« boutique »), sinon Concours.
export function projetDuCompte(compte) {
  return objetSur(compte).projet === "boutique" ? "boutique" : "concours";
}

// Les comptes TikTok à montrer dans un onglet (« concours » ou « boutique »), dans l'ordre du relevé. Rien pour un projet en erreur.
export function comptesTiktokDeLOnglet(projets, onglet) {
  if (!PROJETS_DES_BLOCS.includes(onglet) || !Array.isArray(projets)) return [];
  return projets
    .filter((p) => p && typeof p === "object" && p.adaptateur === "tiktok" && p.statut === "ok")
    .flatMap((p) => listeSure(objetSur(p.details).comptes))
    .filter((c) => projetDuCompte(c) === onglet);
}

const RAPPELS_UTILES = ["erreur", "avertissement", "action"]; // les infos ne sont pas montrées : ce serait du bruit

function rappelsTries(liste) {
  return trierAlertes(listeSure(liste).filter((a) => RAPPELS_UTILES.includes(a.niveau) && typeof a.texte === "string" && a.texte.trim() !== ""))
    .map(({ niveau, texte }) => ({ niveau, texte }));
}

const avecMajuscule = (texte) => (texte === "" ? texte : texte[0].toUpperCase() + texte.slice(1));

// Ce qu'il y a à faire pour un compte, sans répéter « @compte : » (le bloc dit déjà de quel compte il parle), le plus grave d'abord.
// « 2 vidéos à publier aujourd'hui. » (collecteurs/tiktok.py) devient « 2 vidéos aujourd'hui ».
// `projetsAuto` (projetsPublicationAuto) : ce rappel disparaît pour un projet dont vidIQ publie tout seul les vidéos du jour ;
// `manques` (departsManques) : s'il manque des vidéos de vidIQ sur le compte, une ligne « N vidéo(s) vidIQ à vérifier » en tête.
export function rappelsDuCompte(aFaire, compte, projetsAuto, manques) {
  const prefixe = `@${compte} : `;
  const court = (t) => t.replace(/^(\d+ vidéos?) à publier aujourd'hui\.?$/, "$1 aujourd'hui");
  const auto = projetsAuto instanceof Set ? projetsAuto : new Set();
  const n = manques instanceof Map ? manques.get(compte) : undefined;
  const vidiq = Number.isInteger(n) && n > 0 ? [{ niveau: "action", texte: texteVidiqAVerifier(n) }] : [];
  return [...vidiq, ...rappelsTries(listeSure(aFaire).filter((a) => a.compte === compte && !rappelPublieParVidiq(a, auto)))
    .map(({ niveau, texte }) => ({ niveau, texte: avecMajuscule(court(texte.startsWith(prefixe) ? texte.slice(prefixe.length) : texte)) }))];
}

// Les rappels TikTok qui ne parlent d'aucun compte en particulier (exporter les analyses…).
export function rappelsGenerauxTiktok(aFaire) {
  return rappelsTries(listeSure(aFaire).filter((a) => typeof a.compte !== "string"))
    .map(({ niveau, texte }) => ({ niveau, texte: avecMajuscule(texte.replace(/^TikTok : /, "")) })); // le bloc dit déjà « TikTok »
}

export function videosDuCompte(videos, compte) {
  return listeSure(videos).filter((v) => v.compte === compte);
}

// Les groupes Telegram à ouvrir depuis un onglet : chacun dans l'onglet de son projet (« projet » du relevé), sinon Concours.
export function groupesTelegramDe(projets, onglet) {
  if (!PROJETS_DES_BLOCS.includes(onglet) || !Array.isArray(projets)) return [];
  return projets
    .filter((p) => p && typeof p === "object" && p.adaptateur === "bot-concours" && p.statut === "ok")
    .flatMap((p) => listeSure(objetSur(p.details).groupes))
    .filter((g) => typeof g.nom === "string" && g.nom !== "" && typeof g.lien === "string" && g.lien !== "")
    .filter((g) => (g.projet === "boutique" ? "boutique" : "concours") === onglet);
}

// Le bouton d'un groupe Telegram de vidéos : « 📹 Vidéos » s'il est seul dans l'onglet (« 📹 Telegram » se confondait avec
// « Canal Telegram », le canal public) ; avec plusieurs groupes, chacun garde son nom.
export function libelleGroupeVideos(nom, nombreDeGroupes) {
  if (nombreDeGroupes === 1) return "📹 Vidéos";
  return `📹 ${typeof nom === "string" && nom.trim() ? nom : "(sans titre)"}`;
}

// ---------- Publier : l'agenda des vidéos TikTok (légende, mots-dièses, commentaire, vidéo à enregistrer) ----------

const IDENTIFIANT_VIDEO_AGENDA = /^[0-9a-f]{12}$/;
const JOUR_AGENDA = /^(\d{4})-(\d{2})-(\d{2})$/;
const HEURE_AGENDA = /^(\d{2})h(\d{2})$/;
const MOT_DIESE = /^#[^\s#]+$/u;
const LEGENDE_AGENDA_MAX = 3000; // TikTok accepte 2 200 caractères : au-delà, la légende n'est sûrement pas la bonne
const MOTS_DIESE_MAX = 30;
const FAITS_MAX = 500;
const NOMS_DES_JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const ORDRE_DES_PROJETS = { concours: 0, boutique: 1 };

// Le jour « AAAA-MM-JJ » s'il existe vraiment (sinon null), en date UTC.
function jourDuCalendrier(jour) {
  const t = typeof jour === "string" ? JOUR_AGENDA.exec(jour) : null;
  if (!t) return null;
  const [annee, mois, j] = [Number(t[1]), Number(t[2]), Number(t[3])];
  const d = new Date(Date.UTC(annee, mois - 1, j));
  return d.getUTCFullYear() === annee && d.getUTCMonth() === mois - 1 && d.getUTCDate() === j ? d : null;
}

const texteOuRien = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const BRANCHE_LIVRAISON = /^livraison-[A-Za-z0-9._-]{1,40}$/;
const CHEMIN_VIDEO_LIVRAISON = /^Videos\/[^/]+\/[^/]+\.(?:mp4|mov)$/i;

// Où est la vidéo sur GitHub (dépôt livraisons-videos) : { branche, chemin } seulement s'ils sont sûrs, sinon null.
function githubDeLaVideo(g) {
  const o = g && typeof g === "object" && !Array.isArray(g) ? g : null;
  if (!o || typeof o.branche !== "string" || typeof o.chemin !== "string") return null;
  if (!BRANCHE_LIVRAISON.test(o.branche) || o.branche.includes("..") || !CHEMIN_VIDEO_LIVRAISON.test(o.chemin) || o.chemin.split("/").includes("..")) return null;
  return { branche: o.branche, chemin: o.chemin };
}

// Une vidéo du relevé, vérifiée : un identifiant opaque, un projet connu, un vrai jour et une vraie heure ; le reste devient « rien » s'il est abîmé.
export function videoAgenda(v) {
  const o = v && typeof v === "object" && !Array.isArray(v) ? v : null;
  if (!o || typeof o.id !== "string" || !IDENTIFIANT_VIDEO_AGENDA.test(o.id) || !Object.hasOwn(ORDRE_DES_PROJETS, o.projet)) return null;
  const heure = typeof o.heure === "string" ? HEURE_AGENDA.exec(o.heure) : null;
  if (!jourDuCalendrier(o.jour) || !heure || Number(heure[1]) > 23 || Number(heure[2]) > 59) return null;
  const legende = texteOuRien(o.legende);
  const hashtags = [];
  for (const h of Array.isArray(o.hashtags) ? o.hashtags : []) {
    if (typeof h === "string" && MOT_DIESE.test(h) && !hashtags.includes(h) && hashtags.length < MOTS_DIESE_MAX) hashtags.push(h);
  }
  return {
    id: o.id, projet: o.projet, compte: typeof o.compte === "string" && o.compte ? o.compte : null, jour: o.jour, heure: o.heure,
    format: texteOuRien(o.format), titre: texteOuRien(o.titre), legende: legende && legende.length <= LEGENDE_AGENDA_MAX ? legende : null,
    hashtags, commentaire: texteOuRien(o.commentaire), divulgation: typeof o.divulgation === "boolean" ? o.divulgation : null, fichier: o.fichier === true,
    github: githubDeLaVideo(o.github), auto: departVidiq(o.auto),
  };
}

// L'heure où vidIQ publie la vidéo tout seul (« 2026-12-30T18:00:00Z », comme le relevé l'écrit) ; null sinon.
const DEPART_VIDIQ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
function departVidiq(v) {
  return typeof v === "string" && DEPART_VIDIQ.test(v) && instantIso(v) !== null ? v : null;
}

// Une vidéo que vidIQ publie toute seule : { etat: "programmee", texte: "🕒 Auto" } avant l'heure (avec le jour et l'heure de départ si
// c'est un rattrapage, hors de son créneau) ; après, selon `verdict` (suiviVidiq) : « ✅ Publiée » ("confirmee" : vue sur le compte),
// « ⚠️ Vérifier » ("a-verifier" : il en manque sur le compte), sinon « 📤 Envoyée » (pas encore vérifiée) ; null pour une vidéo à la main.
export function etatPublicationAuto(video, maintenant, verdict) {
  const v = objetSur(video);
  const depart = departVidiq(v.auto);
  const t = depart === null ? null : instantIso(depart);
  const n = maintenant instanceof Date ? maintenant.getTime() : NaN;
  if (t === null || Number.isNaN(n)) return null;
  if (t <= n) {
    if (verdict === "confirmee") return { etat: "publiee", texte: "✅ Publiée" };
    return verdict === "a-verifier" ? { etat: "a-verifier", texte: "⚠️ Vérifier" } : { etat: "envoyee", texte: "📤 Envoyée" };
  }
  const [h, min] = FORMAT_HEURE_PARIS.format(new Date(t)).split(":");
  const auCreneau = jourParis(new Date(t)) === v.jour && `${h}h${min}` === v.heure;
  return { etat: "programmee", texte: auCreneau ? "🕒 Auto" : `🕒 Auto · ${momentCourt(depart)}` };
}

// Le bouton « TikTok Studio » ne sert que s'il reste une vidéo à publier à la main (ou une vidéo de vidIQ à vérifier : `aVerifier`).
export function agendaAvecActions(videos, aVerifier) {
  const verifier = aVerifier instanceof Set ? aVerifier : new Set();
  return Array.isArray(videos) && videos.some((v) => v && typeof v === "object" && (!v.auto || verifier.has(v.id)));
}

// « ⚠️ Registre vidIQ illisible » : la page ne sait plus ce que vidIQ publie et repasse à la main ; null sinon.
export function noteRegistreVidiq(details) {
  return objetSur(details).registre_vidiq === "illisible" ? "⚠️ Registre vidIQ illisible" : null;
}

// « 🤖 Concours : publié tout seul par vidIQ » quand des vidéos de l'agenda partent toutes seules ; null sinon.
export function noteAutoAgenda(videos) {
  const noms = { concours: "Concours", boutique: "Boutique" };
  const projets = Object.keys(noms).filter((p) => Array.isArray(videos) && videos.some((v) => v && v.projet === p && v.auto));
  return projets.length > 0 ? `🤖 ${projets.map((p) => noms[p]).join(", ")} : publié tout seul par vidIQ` : null;
}

// La fin du titre d'un jour : « 2 à faire », « tout est fait ✓ », ou « auto ✓ » quand aucune vidéo du jour n'est à publier à la main.
export function resumeDuJourAgenda(aFaire, manuelles) {
  if (Number.isInteger(aFaire) && aFaire > 0) return `${aFaire} à faire`;
  return Number.isInteger(manuelles) && manuelles > 0 ? "tout est fait ✓" : "auto ✓";
}

// Toutes les vidéos de l'agenda (projets « agenda-videos » relevés sans erreur), vérifiées.
export function videosDeLAgenda(projets) {
  if (!Array.isArray(projets)) return [];
  return projets
    .filter((p) => p && typeof p === "object" && p.adaptateur === "agenda-videos" && p.statut === "ok")
    .flatMap((p) => listeSure(objetSur(p.details).videos))
    .map(videoAgenda)
    .filter(Boolean);
}

// L'agenda jour par jour, à partir d'aujourd'hui (« AAAA-MM-JJ », heure de Paris) : par heure, le Concours avant la Boutique.
export function groupesAgenda(videos, aujourdhui) {
  const debut = jourDuCalendrier(aujourdhui);
  if (!debut || !Array.isArray(videos)) return [];
  const demain = new Date(debut.getTime() + JOUR).toISOString().slice(0, 10);
  const triees = videos
    .filter((v) => v && typeof v === "object" && typeof v.id === "string" && typeof v.heure === "string" && jourDuCalendrier(v.jour) && v.jour >= aujourdhui)
    .slice()
    .sort((a, b) => a.jour.localeCompare(b.jour) || a.heure.localeCompare(b.heure)
      || (ORDRE_DES_PROJETS[a.projet] ?? 9) - (ORDRE_DES_PROJETS[b.projet] ?? 9) || a.id.localeCompare(b.id));
  const groupes = [];
  for (const v of triees) {
    if (groupes.length === 0 || groupes[groupes.length - 1].jour !== v.jour) {
      const nom = NOMS_DES_JOURS[jourDuCalendrier(v.jour).getUTCDay()];
      const date = `${v.jour.slice(8, 10)}/${v.jour.slice(5, 7)}`;
      const relatif = v.jour === aujourdhui ? "aujourdhui" : v.jour === demain ? "demain" : "plus-tard";
      const titre = relatif === "aujourdhui" ? `Aujourd'hui · ${nom} ${date}` : relatif === "demain" ? `Demain · ${nom} ${date}` : `${nom[0].toUpperCase()}${nom.slice(1)} ${date}`;
      groupes.push({ jour: v.jour, titre, relatif, videos: [] });
    }
    groupes[groupes.length - 1].videos.push(v);
  }
  return groupes;
}

// Les mots-dièses d'une vidéo, prêts à coller : « #concours #cadeau ».
export function texteHashtags(video) {
  const h = objetSur(video).hashtags;
  return Array.isArray(h) ? h.filter((x) => typeof x === "string").join(" ") : "";
}

// Les vidéos cochées « fait » sur cet appareil, relues (identifiants valides, sans doublon, les 500 plus récents).
export function idsFaitsValides(liste) {
  if (!Array.isArray(liste)) return [];
  const ids = [];
  for (const id of liste) if (typeof id === "string" && IDENTIFIANT_VIDEO_AGENDA.test(id) && !ids.includes(id)) ids.push(id);
  return ids.slice(-FAITS_MAX);
}

export function basculerFait(ids, id) {
  const liste = idsFaitsValides(ids);
  if (typeof id !== "string" || !IDENTIFIANT_VIDEO_AGENDA.test(id)) return liste;
  return liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id];
}

// La pastille de l'onglet « Publier » : les vidéos d'aujourd'hui pas encore faites. Celles que vidIQ publie tout seul ne comptent pas,
// sauf celles à vérifier (`aVerifier`, voir videosAVerifier).
export function pastillePublier(videos, aujourdhui, faits, aVerifier) {
  const fait = new Set(Array.isArray(faits) ? faits : []);
  const verifier = aVerifier instanceof Set ? aVerifier : new Set();
  const n = (Array.isArray(videos) ? videos : [])
    .filter((v) => v && v.jour === aujourdhui && !fait.has(v.id) && (!v.auto || verifier.has(v.id))).length;
  return n > 0 ? { texte: String(n), niveau: "attention" } : null;
}

// Ce que dit l'agenda quand il n'y a rien à publier : une phrase courte.
export function messageAgendaVide(details) {
  const sources = objetSur(objetSur(details).sources);
  if (sources.concours === false && sources.boutique === false) return "Dossiers des vidéos introuvables";
  return "Rien à publier · vidéos dimanche soir";
}

// Comment « Enregistrer la vidéo » : sur téléphone, la feuille de partage (« Enregistrer la vidéo », TikTok…) ; ailleurs, un téléchargement.
export function modeEnregistrement(appareil) {
  const a = objetSur(appareil);
  return a.tactile === true && a.partageFichiers === true ? "partage" : "telechargement";
}

// Le fichier brut d'une vidéo de la Boutique sur GitHub (dépôt livraisons-videos, du même propriétaire que le bot), pour la page en ligne.
export function adresseVideoGithub(video, depotBot) {
  const g = objetSur(video).github;
  const depot = depotProspection(depotBot);
  if (!g || !depot) return null;
  return `https://api.github.com/repos/${depot}/contents/${g.chemin.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(g.branche)}`;
}

// D'où vient la vidéo : le PC (tableau privé) ; en ligne, la copie chiffrée envoyée par le PC (branche « videos » du dépôt de la page),
// sinon GitHub (vidéo de la Boutique, avec la clé), sinon le groupe Telegram.
export function sourceVideo(video, contexte) {
  const v = objetSur(video);
  if (v.fichier !== true) return null;
  const c = objetSur(contexte);
  if (c.enLigne !== true) return "pc";
  if (c.chiffree === true) return "chiffree";
  return v.github && c.cle === true ? "github" : "telegram";
}

// Les vidéos chiffrées que le PC a mises en ligne (charge.videos) : { base, fichiers: { id de vidéo: nom du fichier } }, ou null.
// L'adresse ne peut être que la branche « videos » d'un dépôt sur raw.githubusercontent.com (ou « videos/ » à côté de la page, en essai).
const BASE_VIDEOS_CHIFFREES = /^(?:https:\/\/raw\.githubusercontent\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}\/videos\/|videos\/)$/;
const NOM_VIDEO_CHIFFREE = /^[0-9a-f]{24}\.bin$/;

export function videosChiffrees(charge) {
  const v = objetSur(objetSur(charge).videos);
  if (typeof v.base !== "string" || !BASE_VIDEOS_CHIFFREES.test(v.base)) return null; // « .. » ne peut pas former un morceau du chemin
  const brut = objetSur(v.fichiers);
  const fichiers = {};
  for (const [id, nom] of Object.entries(brut)) {
    if (IDENTIFIANT_VIDEO_AGENDA.test(id) && typeof nom === "string" && NOM_VIDEO_CHIFFREE.test(nom)) fichiers[id] = nom;
  }
  return Object.keys(fichiers).length > 0 ? { base: v.base, fichiers } : null;
}

export function adresseVideoChiffree(video, videos) {
  const id = objetSur(video).id;
  const v = objetSur(videos);
  if (typeof id !== "string" || !IDENTIFIANT_VIDEO_AGENDA.test(id) || typeof v.base !== "string") return null;
  const nom = Object.hasOwn(objetSur(v.fichiers), id) ? v.fichiers[id] : null;
  return typeof nom === "string" && NOM_VIDEO_CHIFFREE.test(nom) ? v.base + nom : null;
}

// « video-2026-11-23-12h30.mp4 » : le nom du fichier enregistré sur le téléphone.
export function nomDeVideo(video) {
  const v = objetSur(video);
  return typeof v.jour === "string" && typeof v.heure === "string" ? `video-${v.jour}-${v.heure}.mp4` : "video.mp4";
}

// Carte d'un projet qui tient lui-même son état (adaptateur « etat-projet ») : les lignes [nom, valeur] à afficher, dans l'ordre.
// Étape + titre (+ statut), suite, chiffres clés, puis gestes à faire. Une donnée inattendue ne donne aucune ligne, jamais une erreur.
export function lignesEtatProjet(details) {
  const d = details && typeof details === "object" && !Array.isArray(details) ? details : {};
  const texte = (v) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
  const lignes = [];
  const etape = [texte(d.etape), texte(d.titre)].filter(Boolean).join(" · ");
  if (etape) lignes.push(["Étape", texte(d.statut_etape) ? `${etape} (${texte(d.statut_etape)})` : etape]);
  if (texte(d.prochaine)) lignes.push(["Ensuite", texte(d.prochaine)]);
  for (const c of Array.isArray(d.chiffres) ? d.chiffres : []) {
    if (Array.isArray(c) && texte(c[0]) && texte(c[1])) lignes.push([texte(c[0]), texte(c[1])]);
  }
  const gestes = (Array.isArray(d.gestes) ? d.gestes : []).map(texte).filter(Boolean);
  if (gestes.length > 0) lignes.push(["À faire", gestes.join(" · ")]);
  return lignes;
}

// ---------- Onglet YouTube (Falling Pickaxe, Marble Conquest) et onglet Projets (StayGlow) : des phrases courtes, de gros chiffres ----------
// Ces fonctions ne plantent jamais : une donnée absente ou d'un type inattendu ne donne rien (null, [] ou « ? »), jamais une erreur.

const INSTANT_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const JOURS_COURTS = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
const entierPositif = (n) => Number.isInteger(n) && n >= 0;
const texteCourt = (v, max) => (typeof v === "string" && v.trim() ? abreger(v, max) : "");
const pluriel = (n, mot) => `${formaterNombre(n)} ${mot}${n > 1 ? "s" : ""}`;
const majuscule = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

// L'instant en millisecondes d'une date ISO avec heure (« 2027-01-03T16:00:00Z ») ; null pour un simple jour ou une valeur illisible.
function instantIso(v) {
  if (typeof v !== "string" || !INSTANT_ISO.test(v)) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

// Minuit à Paris le jour « AAAA-MM-JJ », en ISO UTC (« 2026-12-30T23:00:00Z ») ; null si le jour n'existe pas.
function debutDuJourParis(jour) {
  const d = jourDuCalendrier(jour);
  if (!d) return null;
  for (const decalage of [1, 2]) { // Paris est à UTC+1 l'hiver, UTC+2 l'été
    const t = new Date(d.getTime() - decalage * HEURE);
    if (jourParis(t) === jour && FORMAT_HEURE_PARIS.format(t) === "00:00") return t.toISOString().replace(".000Z", "Z");
  }
  return null;
}

// 57021 -> « 57 k », 2002658 -> « 2,0 M », 3000000 -> « 3 M » ; en entier sous 10 000 (« 1 970 ») ; « ? » si ce n'est pas un nombre.
export function nombreCourt(n) {
  if (!estNombre(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) return "?";
  const signe = n < 0 ? "−" : "";
  const a = Math.abs(n);
  const entier = Math.round(a);
  if (entier === 0) return "0";
  if (entier < 10000) return `${signe}${formaterNombre(entier)}`;
  const milliers = Math.round(a / 1000);
  if (milliers < 1000) return `${signe}${milliers} k`;
  const millions = a / 1e6;
  if (millions >= 100) return `${signe}${Math.round(millions)} M`;
  return `${signe}${Number.isInteger(millions) ? millions : millions.toFixed(1).replace(".", ",")} M`;
}

const SIGNE_MAX = 1e6; // au-delà, une évolution ou un gain par jour est abîmé (« +1e+308 % ») : rien n'est affiché
const POURCENT_MAX = 100; // un taux ou une rétention
const VALEUR_MAX = 1e12; // comme les adaptateurs : au-delà, une valeur lue est abîmée
// Vrai pour un nombre fini entre 0 et `max` ; faux pour NaN, Infinity, 1e308 ou un négatif (la ligne est alors omise).
const entre0Et = (x, max) => estNombre(x) && x >= 0 && x <= max;

const avecSigne = (n, suite) => {
  if (!estNombre(n) || Math.abs(n) > SIGNE_MAX) return "";
  const r = Math.round(n);
  return r > 0 ? `+${r}${suite}` : r < 0 ? `−${-r}${suite}` : `0${suite}`;
};

// « +15 % », « −72 % », « 0 % » ; chaîne vide si ce n'est pas un nombre.
export const pourcentageSigne = (p) => avecSigne(p, " %");

// « +20/j » ; chaîne vide si ce n'est pas un nombre.
export const parJourSigne = (p) => avecSigne(p, "/j");

// Un gain court avec son signe : « +14 k », « +142 », « −3 », « 0 » ; « ? » si ce n'est pas un nombre.
export function ecartCourt(n) {
  if (!estNombre(n)) return "?";
  const r = Math.round(n);
  return r > 0 ? `+${nombreCourt(r)}` : r < 0 ? `−${nombreCourt(-r)}` : "0";
}

// Le jour de Paris « AAAA-MM-JJ » d'un instant, seulement s'il tient en années à 4 chiffres (« 9999-12-31T23:59:59Z » est déjà
// en l'an 10000 à Paris, « 0001-01-01 » s'écrirait « 1-01-01 ») ; null sinon.
function jourParisSur(t) {
  const jour = jourParis(new Date(t));
  return jourDuCalendrier(jour) ? jour : null;
}

// « 03/01 » pour un jour « AAAA-MM-JJ » ou une date ISO (le jour de Paris) ; null sinon.
export function dateCourte(v) {
  const t = instantIso(v);
  const jour = t !== null ? jourParisSur(t) : jourDuCalendrier(v) ? v : null;
  return jour ? `${jour.slice(8, 10)}/${jour.slice(5, 7)}` : null;
}

// « dim 03/01 17 h », « lun 28/12 9 h 05 » à l'heure de Paris ; null si ce n'est pas une date avec heure (ou hors calendrier).
export function momentCourt(iso) {
  const t = instantIso(iso);
  const jour = t !== null ? jourParisSur(t) : null;
  if (jour === null) return null;
  const [h, min] = FORMAT_HEURE_PARIS.format(new Date(t)).split(":");
  return `${JOURS_COURTS[jourDuCalendrier(jour).getUTCDay()]} ${dateCourte(jour)} ${Number(h)} h${min === "00" ? "" : ` ${min}`}`;
}

// « rien le 01/01, 02/01 +1 » pour les jours sans vidéo ; null s'il n'y en a pas.
function texteJoursVides(jours) {
  const lisibles = (Array.isArray(jours) ? jours : []).map(dateCourte).filter(Boolean);
  if (lisibles.length === 0) return null;
  return `rien le ${lisibles.slice(0, 2).join(", ")}${lisibles.length > 2 ? ` +${lisibles.length - 2}` : ""}`;
}

const unDecimal = (x) => String(Math.round(x * 10) / 10).replace(".", ",");

// ----- Falling Pickaxe -----

const ETATS_LIVE = new Set(["direct", "pause", "arrete", "absent-youtube"]);
const RESERVE_MIN = 4; // moins de 4 Shorts programmés : moins d'un jour de publication

// L'état du live en un mot (badge), son ton, une précision courte et le mot de l'accueil (court). L'ancien champ live.en_cours suffit
// si l'adaptateur ne donne pas encore live_etat. `maintenant` sert à dire depuis quand le live tourne (rien sans lui).
export function etatLiveFp(details, maintenant) {
  const d = objetSur(details);
  const le = objetSur(d.live_etat);
  const ancien = objetSur(d.live);
  const etat = ETATS_LIVE.has(le.etat) ? le.etat : typeof ancien.en_cours === "boolean" ? (ancien.en_cours ? "direct" : "arrete") : null;
  if (etat === "direct") {
    const debut = instantIso(typeof le.depuis === "string" ? le.depuis : ancien.depuis);
    const ecart = debut !== null && maintenant instanceof Date ? maintenant.getTime() - debut : NaN;
    const parties = [
      Number.isFinite(ecart) && ecart >= 0 ? `depuis ${dureeLisible(ecart)}` : null,
      entierPositif(le.spectateurs) ? `${formaterNombre(le.spectateurs)} spectateur${le.spectateurs > 1 ? "s" : ""}` : null,
    ].filter(Boolean);
    return { etat, badge: "● En direct", ton: "ok", detail: parties.join(" · "), court: "● En direct" };
  }
  if (etat === "pause") {
    const fin = dateCourte(le.pause_jusqu_au);
    return { etat, badge: "Pause", ton: "info", detail: fin ? `→ ${fin}` : "", court: fin ? `Pause → ${fin}` : "Pause" };
  }
  if (etat === "arrete") return { etat, badge: "Live arrêté", ton: "neutre", detail: "", court: "Live arrêté" };
  if (etat === "absent-youtube") return { etat, badge: "Absent de YouTube", ton: "erreur", detail: "le PC diffuse, YouTube ne voit rien", court: "Live absent de YouTube" };
  return { etat: null, badge: "État inconnu", ton: "neutre", detail: "", court: "" };
}

// Vrai seulement quand le live est vraiment visible sur YouTube (pastille « ● », tuile rouge de l'accueil).
export function enDirectFp(details) {
  return etatLiveFp(details).etat === "direct";
}

// Les deux gros chiffres de la carte : abonnés (gain par jour sur 7 jours) et vues des Shorts par jour (moyenne 7 jours, évolution).
export function tuilesFallingPickaxe(details) {
  const d = objetSur(details);
  const abonnes = objetSur(d.chaine).abonnes;
  const shorts = objetSur(d.shorts_jour);
  return [
    { ton: "success", valeur: formaterNombre(abonnes), libelle: "abonnés", detail: parJourSigne(objetSur(d.abonnes_rythme).par_jour_7j) },
    { ton: "accent", valeur: nombreCourt(shorts.moyenne_7j), libelle: "vues Shorts/j", detail: pourcentageSigne(shorts.variation_pct) },
  ];
}

const conditionLisible = (c) => typeof c.nom === "string" && estNombre(c.valeur) && estNombre(c.objectif) && c.objectif > 0;
const uniteCondition = (nom) => (/abonn/i.test(nom) ? " abonnés" : /vue/i.test(nom) ? " vues" : /heure/i.test(nom) ? " h" : "");

// « ≈ 10/01 » (estimée), « > 1 an (estim.) » (hors de portée), « atteint ✓ » ou « sans date ».
function dateDuPalier(palier) {
  if (palier.atteint === true) return "atteint ✓";
  const date = dateCourte(palier.date_estimee);
  if (date) return `≈ ${date}`;
  return palier.date_estimee === null && listeSure(palier.conditions).some(conditionLisible) ? "> 1 an (estim.)" : "sans date";
}

// La ligne Monétisation : le premier palier pas encore atteint, la condition qui manque (les abonnés d'abord, sinon la plus avancée
// des deux voies : vues des Shorts ou heures), sa barre (pct) et la date estimée. null sans palier lisible.
export function ligneMonetisation(monetisation) {
  const paliers = listeSure(objetSur(monetisation).paliers);
  if (paliers.length === 0) return null;
  const palier = paliers.find((p) => p.atteint !== true);
  if (!palier) return { texte: "Tous les paliers atteints ✓", pct: 100, atteint: true };
  const manquent = listeSure(palier.conditions).filter((c) => c.atteint !== true && conditionLisible(c));
  const choix = manquent.find((c) => /abonn/i.test(c.nom))
    ?? [...manquent].sort((a, b) => b.valeur / b.objectif - a.valeur / a.objectif)[0];
  const nom = typeof palier.nom === "string" && palier.nom.trim() ? palier.nom.split(" (")[0].trim().toLowerCase() : "palier";
  const condition = choix ? `${nombreCourt(choix.valeur)} / ${nombreCourt(choix.objectif)}${uniteCondition(choix.nom)}` : null;
  return {
    texte: [condition, `${abreger(nom, 30)} ${dateDuPalier(palier)}`].filter(Boolean).join(" · "),
    pct: choix ? pourcentageQuota(choix.valeur, choix.objectif) : 0,
    atteint: false,
  };
}

// La ligne Réserve : « 21 Shorts → 03/01 · rien le 01/01 » ; avertissement sous 4 Shorts. null sans nombre lisible.
export function ligneReserve(reserve) {
  const r = objetSur(reserve);
  if (!entierPositif(r.nombre)) return null;
  if (r.nombre === 0) return { texte: "Aucun Short programmé", ton: "avertissement" };
  const jusqu = dateCourte(r.jusqu_au);
  const parties = [
    `${pluriel(r.nombre, "Short")}${jusqu ? ` → ${jusqu}` : ""}`,
    texteJoursVides(r.jours_vides),
  ].filter(Boolean);
  return { texte: parties.join(" · "), ton: r.nombre < RESERVE_MIN ? "avertissement" : "ok" };
}

// Le quota YouTube du jour : le total des deux projets (quota_total) d'abord, sinon celui de Falling Pickaxe seul. null s'il est illisible.
export function quotaDuJour(details) {
  const d = objetSur(details);
  const total = objetSur(d.quota_total);
  const seul = objetSur(d.quota);
  const [utilise, plafond] = estNombre(total.utilise) || estNombre(total.plafond) ? [total.utilise, total.plafond] : [seul.unites, seul.limite];
  if (!estNombre(utilise) || utilise < 0 || !estNombre(plafond) || plafond <= 0) return null;
  const pct = pourcentageQuota(utilise, plafond);
  return { utilise, plafond, pct, texte: `${formaterNombre(utilise)} / ${formaterNombre(plafond)} (${pct} %)` };
}

// Les rubriques repliées de la carte Falling Pickaxe, en lignes [nom, valeur] : monétisation détaillée, puis « Chiffres » (Shorts bloqués,
// formats, santé du live, quota du jour ; ouverte d'elle-même quand le quota passe 80 %). Une rubrique sans aucune donnée lisible n'existe pas.
export function sectionsFp(details) {
  const d = objetSur(details);
  const sections = [];
  const mo = objetSur(d.monetisation);
  const monetisation = [];
  for (const p of listeSure(mo.paliers)) {
    if (typeof p.nom !== "string" || !p.nom.trim()) continue;
    monetisation.push([abreger(p.nom, 40), dateDuPalier(p)]);
    for (const c of listeSure(p.conditions).filter(conditionLisible)) {
      monetisation.push([`· ${abreger(c.nom, 40)}`, `${nombreCourt(c.valeur)} / ${nombreCourt(c.objectif)}${c.atteint === true ? " ✓" : ""}`]);
    }
  }
  const revenu = objetSur(mo.revenu_si_monetise_mois);
  if (entre0Et(revenu.bas, VALEUR_MAX) && entre0Et(revenu.haut, VALEUR_MAX) && revenu.haut >= revenu.bas) {
    monetisation.push(["Revenu si monétisée", `≈ ${formaterNombre(Math.round(revenu.bas))} à ${formaterNombre(Math.round(revenu.haut))} €/mois`]);
  }
  if (monetisation.length > 0 && dateCourte(d.analytics_jour)) monetisation.push(["Analytics au", dateCourte(d.analytics_jour)]);
  if (monetisation.length > 0) sections.push({ titre: "Monétisation", lignes: monetisation });

  const chiffres = [];
  const bloques = objetSur(d.shorts_bloques).nombre;
  if (entierPositif(bloques)) chiffres.push(["Shorts sous 100 vues à 24 h", formaterNombre(bloques)]);
  for (const f of listeSure(d.formats)) {
    if (typeof f.format !== "string" || !f.format.trim() || !estNombre(f.mediane) || f.mediane < 0) continue;
    const nombre = entierPositif(f.nombre) ? ` · ${pluriel(f.nombre, "Short")}` : "";
    chiffres.push([abreger(f.format, 30), `médiane ${nombreCourt(f.mediane)} vues${nombre}`]);
  }

  const sl = objetSur(d.sante_live);
  if (entre0Et(sl.spectateurs_moyens_7j, VALEUR_MAX)) chiffres.push(["Spectateurs moyens (7 j)", unDecimal(sl.spectateurs_moyens_7j)]);
  if (entierPositif(sl.jours_sans_live_7j)) chiffres.push(["Jours sans live (7 j)", formaterNombre(sl.jours_sans_live_7j)]);
  const quota = quotaDuJour(d);
  if (quota) chiffres.push(["Quota YouTube", quota.texte]);
  if (chiffres.length > 0) sections.push({ titre: "Chiffres", lignes: chiffres, ouverte: quota !== null && quota.pct >= 80 });
  return sections;
}

// Sous les courbes de Falling Pickaxe : « 469 vidéos · bilan du 28/12 ». Le total de vues de la chaîne est la fin de la courbe Vues ;
// si elle n'a pas deux points lisibles (« Pas assez de points. »), il est écrit ici : « 2 416 150 vues · 469 vidéos ». null sans rien.
export function ligneTotauxFp(chaine, courbe) {
  const c = objetSur(chaine);
  const points = listeSure(courbe);
  const courbeLisible = points.length >= 2 && estNombre(points[points.length - 1].vues);
  const bilan = dateCourte(c.jour);
  const parties = [
    !courbeLisible && entierPositif(c.vues) ? pluriel(c.vues, "vue") : null,
    entierPositif(c.videos) ? pluriel(c.videos, "vidéo") : null,
    bilan ? `bilan du ${bilan}` : null,
  ].filter(Boolean);
  return parties.length > 0 ? parties.join(" · ") : null;
}

// La seule alerte montrée sur une carte : une vraie panne (niveau erreur), réduite à sa première phrase ; le reste attend dans « À faire »
// de l'accueil (et, pour Marble, le texte entier dans le volet « Étape »).
export function alerteDeCarte(details) {
  const a = listeSure(objetSur(details).a_faire).find((t) => t.niveau === "erreur" && typeof t.texte === "string" && t.texte.trim());
  if (!a) return null;
  const court = raccourcirAlerte(a.texte.trim());
  const phrase = court.split(/, | ; /)[0].trim();
  // Une première phrase vide (« , … ») ou réduite à un titre (« Routine : ») ne dit rien : le texte entier, coupé.
  return { niveau: "erreur", texte: abreger(phrase === "" || phrase.endsWith(":") ? court : phrase, 60) };
}

// ----- Marble Conquest -----

// Les deux gros chiffres : vues par jour (moyenne 7 jours, évolution) et vues au total (abonnés gagnés).
export function tuilesMarble(details) {
  const d = objetSur(details);
  const v = objetSur(d.vues);
  return [
    { ton: "accent", valeur: nombreCourt(v.par_jour_7j), libelle: "vues/j", detail: pourcentageSigne(v.variation_pct) },
    { ton: "success", valeur: nombreCourt(v.total), libelle: "vues au total", detail: entierPositif(d.abonnes_gagnes) ? `+${pluriel(d.abonnes_gagnes, "abonné")}` : "" },
  ];
}

// « 28 Shorts → 04/01 · rien le 02/01 », « aucun Short programmé » ; null sans nombre de Shorts lisible.
function ligneShortsMarble(programme) {
  const p = objetSur(programme);
  if (!entierPositif(p.shorts_a_venir)) return null;
  const jusqu = dateCourte(p.jusqu_au);
  const shorts = p.shorts_a_venir === 0 ? "aucun Short programmé" : `${pluriel(p.shorts_a_venir, "Short")}${jusqu ? ` → ${jusqu}` : ""}`;
  return [shorts, texteJoursVides(p.jours_vides)].filter(Boolean).join(" · ");
}

// « Épisode 7 : dim 03/01 17 h » (la prochaine vidéo longue) ; « Vidéo longue : … » sans titre ; sans longue programmée, les Shorts
// (« 28 Shorts → 04/01 · rien le 02/01 »). Avec une longue, les Shorts sont dans le volet « Chiffres » (sectionsMarble) : les deux
// ensemble faisaient 62 caractères, trop pour une ligne de téléphone. null sans rien de lisible.
export function ligneProchainMarble(programme) {
  const p = objetSur(programme);
  const moment = momentCourt(p.prochaine_longue);
  if (!moment) return ligneShortsMarble(p);
  // Plus aucun Short programmé : l'avertissement reste sur la carte (le volet « Chiffres » est fermé par défaut).
  return `${texteCourt(p.titre_longue, 40) || "Vidéo longue"} : ${moment}${p.shorts_a_venir === 0 ? " · 0 Short" : ""}`;
}

const VERDICT_POSITIF = /étendre|garder|meilleur|mieux|gagn/i;
const ESSAIS_MAX = 4;

// « Moments ×0,7 ✖ · Début rapide ×2,8 ✅ » : un mot par essai, son effet, son verdict en icône (⏳ en cours ou sans verdict).
export function ligneEssais(essais) {
  const lisibles = listeSure(essais).filter((e) => typeof e.nom === "string" && e.nom.trim()).slice(0, ESSAIS_MAX);
  if (lisibles.length === 0) return null;
  return lisibles.map((e) => {
    const verdict = texteCourt(e.verdict, 80);
    const icone = e.etat === "en-cours" || !verdict ? "⏳" : VERDICT_POSITIF.test(verdict) ? "✅" : "✖";
    return [abreger(e.nom, 20), texteCourt(e.effet, 10), icone].filter(Boolean).join(" ");
  }).join(" · ");
}

// « il y a 29 min · prochain dim 27/12 21 h » (la ligne s'appelle déjà « Routine ») ; null sans date lisible.
export function ligneRoutineMarble(routine, maintenant) {
  const r = objetSur(routine);
  const parties = [];
  if (instantIso(r.dernier_passage) !== null && maintenant instanceof Date) parties.push(ageLisible(r.dernier_passage, maintenant));
  const prochain = momentCourt(r.prochain);
  if (prochain) parties.push(`prochain ${prochain}`);
  return parties.length > 0 ? parties.join(" · ") : null;
}

const HEURE_COURTE = /^\d{1,2} h$/;

// Les rubriques repliées de la carte Marble : chiffres (les essais en tête), monétisation (paliers de YouTube), étape du projet.
// « ROUTINE : L'épisode 8 ne passe pas… » est la copie de l'alerte « L'épisode 8 ne passe pas… » : mêmes 40 premiers caractères
// (ou toute la phrase si elle est plus courte).
function copieDeLAlerte(geste, texteAlerte) {
  if (typeof geste !== "string" || !geste.startsWith("ROUTINE :") || typeof texteAlerte !== "string") return false;
  const a = geste.slice("ROUTINE :".length).trim();
  const b = texteAlerte.trim();
  const n = Math.min(40, a.length, b.length);
  return n > 0 && a.slice(0, n) === b.slice(0, n);
}

export function sectionsMarble(details, maintenant) {
  const d = objetSur(details);
  const v = objetSur(d.vues);
  const sections = [];
  const chiffres = [];
  // Les Shorts programmés (« Réserve », comme sur la carte Falling Pickaxe) : ici quand la carte montre la prochaine longue, sinon sur la carte.
  const shorts = ligneShortsMarble(d.programme);
  if (shorts && momentCourt(objetSur(d.programme).prochaine_longue) && objetSur(d.programme).shorts_a_venir > 0) chiffres.push(["Réserve", shorts]);
  const essais = ligneEssais(d.essais);
  if (essais) chiffres.push(["Essais", essais]);
  const vues = (n) => `${formaterNombre(Math.round(n))} vue${Math.round(n) > 1 ? "s" : ""}`;
  if (entre0Et(d.retention_pct, POURCENT_MAX)) chiffres.push(["Rétention moy.", `${Math.round(d.retention_pct)} %`]);
  if (entre0Et(v.mediane_short, VALEUR_MAX)) chiffres.push(["Short médian", vues(v.mediane_short)]);
  if (entre0Et(v.mediane_longue, VALEUR_MAX)) chiffres.push(["Longue médiane", vues(v.mediane_longue)]);
  if (entre0Et(v.record, VALEUR_MAX)) chiffres.push(["Record", vues(v.record)]);
  if (pourcentageSigne(d.tendance_pct)) chiffres.push(["Tendance Shorts", pourcentageSigne(d.tendance_pct)]);
  if (entierPositif(d.j_aime)) chiffres.push(["J'aime", formaterNombre(d.j_aime)]);
  if (entierPositif(d.commentaires)) chiffres.push(["Commentaires", formaterNombre(d.commentaires)]);
  const heures = (Array.isArray(d.meilleures_heures) ? d.meilleures_heures : []).filter((h) => typeof h === "string" && HEURE_COURTE.test(h)).slice(0, 3);
  if (heures.length > 0) chiffres.push(["Meilleures heures", heures.join(", ")]);
  if (chiffres.length > 0) sections.push({ titre: "Chiffres", lignes: chiffres });

  const mo = objetSur(d.monetisation);
  const monetisation = [];
  if (entierPositif(mo.abonnes_gagnes)) monetisation.push(["Abonnés gagnés", `${formaterNombre(mo.abonnes_gagnes)} / 500`]);
  if (entre0Et(mo.vues_shorts_90j, VALEUR_MAX)) monetisation.push(["Vues Shorts (90 j)", `${nombreCourt(mo.vues_shorts_90j)} / 3 M`]);
  if (entre0Et(mo.heures_longues, VALEUR_MAX)) monetisation.push(["Heures (longues)", `${unDecimal(mo.heures_longues)} / 3 000 h`]);
  if (monetisation.length > 0) sections.push({ titre: "Monétisation", lignes: monetisation });

  // Routine en alerte : son texte entier ici (la carte n'en montre que la première phrase), et il n'est pas répété dans l'étape ni les gestes.
  const r = objetSur(d.routine);
  const enAlerte = r.alerte === true;
  const e = objetSur(d.etat);
  const etat = {
    ...e,
    titre: typeof e.titre === "string" ? e.titre.replace(/\s*\([^)]*\)/g, "").trim() : e.titre, // « Fabrique d'épisodes (réalisateur, …) » -> « Fabrique d'épisodes »
    // Préfixes exacts, casse comprise : « ALERTE de la routine : » (statut) et « ROUTINE : » (geste) ; « Routine du dimanche : … » reste.
    statut_etape: enAlerte && typeof e.statut_etape === "string" && /^ALERTE de la routine/.test(e.statut_etape) ? null : e.statut_etape,
    // Seule la copie de l'alerte part (même début de phrase, le collecteur la coupe) : les autres notes « ROUTINE : … » restent.
    gestes: enAlerte && Array.isArray(e.gestes) ? e.gestes.filter((g) => !copieDeLAlerte(g, r.texte)) : e.gestes,
  };
  const routine = ligneRoutineMarble(d.routine, maintenant);
  const alerte = enAlerte ? texteCourt(r.texte, 140) : "";
  const etape = [...(routine ? [["Routine", routine]] : []), ...(alerte ? [["Alerte", alerte]] : []), ...lignesEtatProjet(etat)];
  if (etape.length > 0) sections.push({ titre: "Étape", lignes: etape });
  return sections;
}

// « Pick ONE Item to Survive 5 Minutes in LAVA #minecraft #shorts » -> « Pick ONE Item to Survive 5 Minutes in LAVA » : sans les mots-dièse
// de la fin (le titre seul s'il n'y a que ça), 45 caractères au plus, coupé entre deux caractères visibles (un drapeau n'est jamais coupé en deux).
const SEGMENTEUR = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter("fr", { granularity: "grapheme" }) : null;
const graphemes = (t) => (SEGMENTEUR ? Array.from(SEGMENTEUR.segment(t), (s) => s.segment) : Array.from(t));
export function titreVideoCourt(titre, max = 45) {
  if (typeof titre !== "string") return "";
  const net = titre.trim();
  const sansDieses = net.replace(/(?:\s+#[\p{L}\p{N}_]+)+\s*$/u, "").trim() || net;
  const morceaux = graphemes(sansDieses);
  return morceaux.length > max ? `${morceaux.slice(0, max - 1).join("").trimEnd()}…` : sansDieses;
}

// Les trois meilleurs Shorts de la semaine : { titre, meta, id } ; un identifiant de vidéo douteux écarte la ligne (le lien serait faux).
export function topShorts(liste) {
  return listeSure(liste)
    .filter((s) => typeof s.id === "string" && ID_VIDEO.test(s.id))
    .slice(0, 3)
    .map((s) => ({ titre: titreVideoCourt(s.titre) || "(sans titre)", meta: entierPositif(s.vues) ? pluriel(s.vues, "vue") : "", id: s.id }));
}

// ----- StayGlow (seulement des nombres : jamais un nom de société, une adresse ou un texte de mail) -----

// Les deux gros chiffres : mails envoyés (et le prochain palier : 100 = premier signal, 300 = bilan) et réponses.
export function tuilesStayGlow(details) {
  const d = objetSur(details);
  const m = objetSur(d.mails);
  const r = objetSur(d.reponses);
  let palier = "";
  if (entierPositif(m.total)) {
    if (Number.isInteger(m.premier_signal) && m.premier_signal > 0 && m.total < m.premier_signal) palier = `→ ${formaterNombre(m.premier_signal)}`;
    else if (Number.isInteger(m.bilan) && m.bilan > 0) palier = m.total < m.bilan ? `→ ${formaterNombre(m.bilan)}` : "bilan atteint ✓";
  }
  const detail = [
    entierPositif(r.non) ? `${formaterNombre(r.non)} non` : null,
    entierPositif(r.autres) && r.autres > 0 ? pluriel(r.autres, "question") : null,
    entierPositif(r.stop) ? `${formaterNombre(r.stop)} STOP` : null,
  ].filter(Boolean).join(" · ");
  return [
    { ton: "accent", valeur: formaterNombre(entierPositif(m.total) ? m.total : NaN), libelle: entierPositif(m.total) && m.total <= 1 ? "mail" : "mails", detail: palier },
    {
      ton: entierPositif(r.oui) && r.oui > 0 ? "success" : "neutre", valeur: entierPositif(r.oui) ? `${formaterNombre(r.oui)} oui` : "?",
      libelle: "réponses", detail: entierPositif(r.oui) ? detail : "",
    },
  ];
}

// La ligne Envoi : { ton, texte } selon l'état de la tâche d'envoi (en marche, pause, bloqué, férié, week-end, pas tourné).
export function etatEnvoiStayGlow(envoi) {
  const e = objetSur(envoi);
  const prochain = momentCourt(e.prochain_passage);
  const fin = dateCourte(e.fin);
  const raison = texteCourt(e.raison, 80);
  const finTexte = fin ? `fin ${fin}` : null;
  const reprise = (mot) => [mot, prochain ? `reprise ${prochain}` : null, finTexte].filter(Boolean).join(" · ");
  if (e.etat === "en-marche") return { ton: "ok", texte: ["En marche", prochain ? `→ ${prochain}` : null, finTexte].filter(Boolean).join(" · ") };
  if (e.etat === "pause") return { ton: "erreur", texte: raison ? `En pause : ${raison}` : "En pause" };
  if (e.etat === "bloque") return { ton: "erreur", texte: raison ? `Bloqué : ${raison}` : "Bloqué" };
  if (e.etat === "ferie") return { ton: "neutre", texte: reprise("Férié") };
  if (e.etat === "week-end") return { ton: "neutre", texte: reprise("Week-end") };
  if (e.etat === "pas-tourne") return { ton: "avertissement", texte: raison ? majuscule(raison) : "Pas d'envoi aujourd'hui (PC éteint ?)" };
  return { ton: "neutre", texte: "État inconnu" };
}

const TON_SANTE = { vert: "ok", orange: "avertissement", rouge: "erreur" };

// La ligne Santé : les deux taux (rebonds + STOP) ; la couleur de la règle de pause est dite par le point (ton), le mot seulement
// si aucun taux n'est lisible. Sans couleur : aucune société contactée.
export function ligneSanteStayGlow(details) {
  const d = objetSur(details);
  if (!Object.hasOwn(TON_SANTE, d.sante)) return { ton: "neutre", couleur: null, texte: "Aucune société contactée" };
  const t = objetSur(d.taux);
  const taux = [
    entre0Et(t.rebonds_pct, POURCENT_MAX) ? `rebonds ${unDecimal(t.rebonds_pct)} %` : null,
    entre0Et(t.stop_pct, POURCENT_MAX) ? `STOP ${unDecimal(t.stop_pct)} %` : null,
  ].filter(Boolean);
  return { ton: TON_SANTE[d.sante], couleur: d.sante, texte: taux.length > 0 ? taux.join(" · ") : majuscule(d.sante) };
}

const STOCK_MIN_STAYGLOW = 60; // la recherche de sociétés se relance sous ce stock (stayglow/auto.py)

// La ligne Stock : « 72 prêtes · 80 à approuver · 217 en réserve » ; avertissement sous 60. null sans stock lisible.
export function ligneStockStayGlow(societes) {
  const s = objetSur(societes);
  if (!entierPositif(s.stock)) return null;
  const parties = [
    `${formaterNombre(s.stock)} prête${s.stock > 1 ? "s" : ""}`,
    entierPositif(s.a_approuver) && s.a_approuver > 0 ? `${formaterNombre(s.a_approuver)} à approuver` : null,
    entierPositif(s.reserve) && s.reserve > 0 ? `${formaterNombre(s.reserve)} en réserve` : null,
  ].filter(Boolean);
  return { ton: s.stock < STOCK_MIN_STAYGLOW ? "avertissement" : "ok", texte: parties.join(" · ") };
}

const PAR_JOUR_MAX = 14;

// Les rubriques repliées de la carte StayGlow : entonnoir, mails par jour, estimation, argent, photos et contacts. Que des nombres.
export function sectionsStayGlow(details) {
  const d = objetSur(details);
  const sections = [];
  const ajouter = (titre, lignes) => { if (lignes.length > 0) sections.push({ titre, lignes }); };
  const nombre = (n) => (entierPositif(n) ? formaterNombre(n) : null);

  const so = objetSur(d.societes);
  const r = objetSur(d.reponses);
  const taux = objetSur(d.taux);
  const entonnoir = [];
  if (nombre(so.base)) entonnoir.push(["En base", `${nombre(so.base)} sociétés`]);
  if (nombre(so.contactees)) entonnoir.push(["Contactées", nombre(so.contactees)]);
  // Le stock (la carte ne le montre que sous 60 prêtes) ; oui, non et STOP sont sur la tuile « réponses ».
  if (nombre(so.stock)) entonnoir.push(["Prêtes", nombre(so.stock)]);
  if (nombre(so.a_approuver)) entonnoir.push(["À approuver", nombre(so.a_approuver)]);
  if (nombre(so.reserve)) entonnoir.push(["En réserve", nombre(so.reserve)]);
  if (entierPositif(r.oui) && entierPositif(r.non) && entierPositif(r.autres)) {
    const pct = entre0Et(taux.reponse_pct, POURCENT_MAX) ? ` (${unDecimal(taux.reponse_pct)} %)` : "";
    entonnoir.push(["Réponses", `${formaterNombre(r.oui + r.non + r.autres)}${pct}`]);
  }
  if (nombre(r.rebonds)) entonnoir.push(["Rebonds", nombre(r.rebonds)]);
  if (nombre(so.exclues)) entonnoir.push(["Exclues", nombre(so.exclues)]);
  ajouter("Entonnoir", entonnoir);

  const m = objetSur(d.mails);
  const parJour = [];
  if (nombre(m.premiers)) parJour.push(["Premiers mails", nombre(m.premiers)]);
  if (nombre(m.relances)) parJour.push(["Relances", nombre(m.relances)]);
  for (const j of listeSure(m.par_jour).filter((j) => jourDuCalendrier(j.jour) && entierPositif(j.n)).slice(-PAR_JOUR_MAX)) {
    parJour.push([dateCourte(j.jour), formaterNombre(j.n)]);
  }
  ajouter("Mails par jour", parJour);

  const e = objetSur(d.estimation);
  const estimation = [];
  // Une seule marque « ≈ » par estimation, comme sur la carte Falling Pickaxe.
  if (Number.isInteger(e.mails_par_client) && e.mails_par_client > 0) estimation.push(["Mails par client", `≈ ${formaterNombre(e.mails_par_client)}`]);
  if (entre0Et(e.clients_attendus, VALEUR_MAX)) {
    estimation.push(["Clients attendus", `≈ ${String(Math.round(e.clients_attendus * 100) / 100).replace(".", ",")}`]);
  }
  if (dateCourte(m.date_bilan_estimee)) {
    estimation.push([Number.isInteger(m.bilan) && m.bilan > 0 ? `Bilan ${pluriel(m.bilan, "mail")}` : "Bilan", `≈ ${dateCourte(m.date_bilan_estimee)}`]);
  }
  const plafond = objetSur(d.envoi).plafond_jour;
  // (le plafond vient du manifeste : un réglage recopié de la config de StayGlow, pas une mesure)
  if (estimation.length > 0 && Number.isInteger(plafond) && plafond > 0) estimation.push(["Plafond", `${pluriel(plafond, "mail")}/j`]);
  ajouter("Estimation", estimation);

  const c = objetSur(d.clients);
  const euros = (x) => (estNombre(x) && x >= 0 && x < 1e10 ? formaterMontant(Math.round(x * 100), "€") : null);
  const argent = [];
  if (nombre(c.nombre)) argent.push(["Clients", nombre(c.nombre)]);
  if (euros(c.ca_eur)) argent.push(["Chiffre d'affaires", euros(c.ca_eur)]);
  if (euros(d.couts_eur)) argent.push(["Coûts", euros(d.couts_eur)]);
  ajouter("Argent", argent);

  const p = objetSur(d.photos_chronometrees);
  const photos = [];
  if (entierPositif(p.fait) && Number.isInteger(p.objectif) && p.objectif > 0) photos.push(["Photos chronométrées", `${formaterNombre(p.fait)} / ${formaterNombre(p.objectif)}`]);
  if (nombre(d.contacts_manuels)) photos.push(["Contacts manuels", nombre(d.contacts_manuels)]);
  ajouter("Photos et contacts", photos);
  return sections;
}

// ----- Onglet Projets et bilan de l'accueil -----

// L'onglet Projets : StayGlow en tête, les autres projets (dossiers, git, état de projet) repliés dessous. Sans carte dédiée, rien n'est replié.
export function repartirProjetsAutres(projets) {
  const liste = Array.isArray(projets) ? projets.filter((p) => p && typeof p === "object") : [];
  const enTete = liste.filter((p) => p.adaptateur === "stayglow");
  return enTete.length === 0 ? { enTete: liste, replies: [] } : { enTete, replies: liste.filter((p) => p.adaptateur !== "stayglow") };
}

// Les lignes du bilan de la semaine pour les deux chaînes et StayGlow : [nom, texte] ; rien pour ce qu'on ne sait pas.
export function lignesBilanProjets(bilan) {
  const b = objetSur(bilan);
  const lignes = [];
  const yt = objetSur(b.youtube);
  const youtube = [
    Number.isInteger(yt.abonnes7j) ? `${ecartCourt(yt.abonnes7j)} abonnés` : null,
    estNombre(yt.vuesJour) && yt.vuesJour >= 0 ? `${nombreCourt(yt.vuesJour)} vues/j` : null,
  ].filter(Boolean);
  if (youtube.length > 0) lignes.push(["YouTube FP", youtube.join(" · ")]);
  const vues7j = objetSur(b.marble).vues7j;
  if (estNombre(vues7j)) lignes.push(["Marble", `${ecartCourt(vues7j)} vues`]);
  const sg = objetSur(b.stayglow);
  if (entierPositif(sg.mails)) lignes.push(["StayGlow", [`${formaterNombre(sg.mails)} mails`, entierPositif(sg.oui) ? `${formaterNombre(sg.oui)} oui` : null].filter(Boolean).join(" · ")]);
  return lignes;
}
