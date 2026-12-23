/* Physique-chimie de poche — moteur V1
 * Site statique, hors ligne, sans compte. Tout est stocké sur l'appareil (localStorage).
 * Aucun framework : un seul fichier, lisible et modifiable.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- Réglages du moteur
  // Parcours : ?p=<id> dans l'adresse, sinon le premier listé dans chapitres/parcours.json
  var PARCOURS = (location.search.match(/[?&]p=([\w-]+)/) || [])[1] || '';
  var CLE_STOCKAGE = 'pcdp-v1';
  // Valeurs par défaut. Chaque chapitre peut les remplacer dans son champ « reglages »,
  // et chaque parcours (index.json) dans le sien : chapitre > parcours > moteur.
  var DEFAUTS = {
    boites: [1, 3, 7, 15, 30, 60],          // intervalles en jours (cahier des charges §6) — réglable par parcours seulement
    nb_questions: { 2: 6, 5: 12, 10: 20 },  // une session = un nombre de questions
    part_nouveau: 0.5,                      // au plus la moitié de nouveaux items par session
    succes_pour_monter: 2,                  // réussites pour passer au niveau suivant d'un enchaînement
    choix_flashcards: 2,                    // nombre de réponses proposées pour une flashcard
    choix_qcm: 4,                           // nombre maximal de propositions d'un QCM
    tolerance: 0.02                         // écart relatif accepté sur une réponse numérique
  };
  var PARCOURS_INFO = {};
  function conf(cle, chap) {
    var c = chap && chap.reglages, pr = PARCOURS_INFO.reglages;
    if (cle !== 'boites' && c && c[cle] != null) return c[cle];
    if (pr && pr[cle] != null) return pr[cle];
    return DEFAUTS[cle];
  }
  var BOITES = DEFAUTS.boites;
  var POINTS_BOITE = 10, BONUS_J30 = 50, BONUS_VERIF = 5;
  var JOKERS_MAX = 2, JOURS_PAR_JOKER = 7;

  var MESSAGES_ERREURS = {
    C1: "Quel volume as-tu utilisé : celui de l'eau ajoutée ou celui de la solution ?",
    C2: "Si tu verses la moitié du sirop dans un autre verre, est-il moins sucré ?",
    C3: "Qui dissout qui ? Repère le soluté, le solvant et la solution.",
    C4: "n se mesure en mol. As-tu utilisé la masse molaire ?",
    C5: "On te demande des mol/L : concentration massique ou molaire ?",
    K1: "Si M double, m doit-il doubler ou diminuer ? Vérifie comment tu as isolé la grandeur.",
    K2: "Quelle formule relie ces grandeurs ? Écris-la avant de calculer.",
    K3: "Peut-on prélever plus que ce qu'on veut obtenir ?",
    U1: "Ton calcul est bon, mais pas l'unité : as-tu converti (mL en L, mg en g…) ?",
    U2: "Bonne valeur ! Quelle est son unité ?",
    M1: "Avant de calculer : le résultat doit-il être plus grand ou plus petit que les données ?",
    M2: "Compare les décimaux chiffre par chiffre, en partant de la gauche.",
    M3: "Pour isoler une grandeur, fais la même opération des deux côtés du signe égal.",
    M4: "Attention aux fractions : on ne multiplie pas que les numérateurs.",
    M5: "Relis l'affichage : « E-04 » veut dire × 10⁻⁴.",
    M6: "×10 sur [H₃O⁺] donne −1 sur le pH.",
    M7: "Raisonne par l'unité : pour 1 L…, donc pour 0,25 L…"
  };
  var NIVEAUX = { nonvu: 'non vu', fragile: 'fragile', encours: 'en cours', acquis: 'acquis' };

  // ---------------------------------------------------------------- Outils
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function aujourdhui(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function ajouterJours(jour, n) {
    var p = jour.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2] + n);
    return aujourdhui(d);
  }
  function ecartJours(a, b) { // b - a en jours
    var pa = a.split('-'), pb = b.split('-');
    return Math.round((new Date(+pb[0], +pb[1] - 1, +pb[2]) - new Date(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
  }
  function melanger(t, rnd) {
    rnd = rnd || Math.random; t = t.slice();
    for (var i = t.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var x = t[i]; t[i] = t[j]; t[j] = x; }
    return t;
  }
  function hash(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    return h1 >>> 0;
  }
  function aleaGraine(graine) { // mulberry32
    var a = hash(graine);
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // Nombres à la française ------------------------------------------------
  var EXPOSANTS = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  function fmtNombre(x, cs) {
    if (typeof x !== 'number' || !isFinite(x)) return '?';
    if (x === 0) return '0';
    var ax = Math.abs(x), ordre = Math.floor(Math.log10(ax));
    if (!cs) { // valeur de variable : on garde au plus 6 chiffres significatifs, sans zéros inutiles
      var v = +x.toPrecision(6);
      if (ax >= 1e-3 && ax < 1e6) return String(v).replace('.', ',');
      cs = 6;
      var m0 = +(x / Math.pow(10, ordre)).toPrecision(cs);
      return String(m0).replace('.', ',') + ' × 10' + String(ordre).replace(/./g, function (c) { return EXPOSANTS[c]; });
    }
    if (ax >= 1e-3 && ax < 1e5) {
      var r = +x.toPrecision(cs); var dec = Math.max(0, cs - 1 - Math.floor(Math.log10(Math.abs(r))));
      return r.toFixed(dec).replace('.', ',');
    }
    var m = (x / Math.pow(10, ordre)).toFixed(Math.max(0, cs - 1));
    if (Math.abs(parseFloat(m)) >= 10) { ordre++; m = (x / Math.pow(10, ordre)).toFixed(Math.max(0, cs - 1)); }
    return m.replace('.', ',') + ' × 10' + String(ordre).replace(/./g, function (c) { return EXPOSANTS[c]; });
  }
  function lireNombre(s) {
    if (s == null) return NaN;
    s = String(s).trim().replace(/\s+/g, '').replace(/,/g, '.').replace(/−/g, '-')
      .replace(/⁻/g, '-').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, function (c) { return '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c); });
    var m = s.match(/^([-+]?(?:\d+\.?\d*|\.\d+))(?:[eE]([-+]?\d+)|(?:[x×*]|\.)10\^?([-+]?\d+))?$/);
    if (!m) return NaN;
    var v = parseFloat(m[1]); var e = m[2] || m[3];
    return e ? v * Math.pow(10, parseInt(e, 10)) : v;
  }
  function normUnite(u) {
    u = String(u || '').toLowerCase().replace(/⁻¹/g, '-1').replace(/µ/g, 'u').trim();
    u = u.replace(/^([a-z]+)\s*[·.*\s]\s*([a-z]+)\s*-1$/, '$1/$2');
    return u.replace(/\s+/g, '');
  }

  // Évaluateur d'expressions (sans eval) ------------------------------------
  var FONCTIONS = { log: Math.log10, ln: Math.log, sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, pow: Math.pow };
  function evaluer(src, vars) {
    var s = String(src).replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '.');
    var toks = s.match(/\d+\.?\d*(?:e[-+]?\d+)?|\.\d+|[A-Za-z_][A-Za-z_0-9]*|[-+*/^(),]/g) || [];
    var i = 0;
    function peek() { return toks[i]; }
    function next() { return toks[i++]; }
    function expr() {
      var v = terme();
      while (peek() === '+' || peek() === '-') { v = next() === '+' ? v + terme() : v - terme(); }
      return v;
    }
    function terme() {
      var v = facteur();
      while (peek() === '*' || peek() === '/') { v = next() === '*' ? v * facteur() : v / facteur(); }
      return v;
    }
    function facteur() {
      var b = unaire();
      if (peek() === '^') { next(); return Math.pow(b, facteur()); }
      return b;
    }
    function unaire() {
      if (peek() === '-') { next(); return -unaire(); }
      if (peek() === '+') { next(); return unaire(); }
      return primaire();
    }
    function primaire() {
      var t = next();
      if (t === '(') { var v = expr(); next(); return v; }
      if (/^[\d.]/.test(t)) return parseFloat(t);
      if (/^[A-Za-z_]/.test(t)) {
        if (peek() === '(' && FONCTIONS[t]) {
          next(); var args = [expr()];
          while (peek() === ',') { next(); args.push(expr()); }
          next(); return FONCTIONS[t].apply(null, args);
        }
        if (vars && Object.prototype.hasOwnProperty.call(vars, t)) return vars[t];
        throw new Error('Variable inconnue : ' + t);
      }
      throw new Error('Expression invalide : ' + src);
    }
    var r = expr();
    if (i < toks.length) throw new Error('Expression invalide : ' + src);
    return r;
  }
  function gabarit(txt, vars, cs) {
    return String(txt || '').replace(/\{(=?)([^{}]+)\}/g, function (tout, calc, contenu) {
      try {
        if (calc) return fmtNombre(evaluer(contenu, vars), cs || 3);
        if (contenu === 'reponse' && vars.__reponse != null) return fmtNombre(vars.__reponse, cs || 3);
        if (Object.prototype.hasOwnProperty.call(vars, contenu)) return fmtNombre(vars[contenu]);
      } catch (e) { console.warn(e); }
      return tout;
    });
  }

  // ---------------------------------------------------------------- Stockage local
  var etat;
  function etatVide() {
    return {
      version: 1, appareil: Math.random().toString(36).slice(2, 10), cle: '',
      reglages: { grandTexte: false, interligne: false, voix: false, qcmChoix: 4 },
      items: {}, erreurs: {}, score: 0,
      serie: { jours: 0, dernier: '', jokers: 0 },
      derniereSession: null, sessionEnCours: null, verifDuJour: '',
      journal: {}, dernierEnvoi: ''   // journal : 'AAAA-MM-JJ' -> {s: sessions, q: questions, ok: réussites, min: minutes}
    };
  }
  function charger() {
    try { etat = JSON.parse(localStorage.getItem(CLE_STOCKAGE)); } catch (e) { etat = null; }
    var vide = etatVide();
    if (!etat || etat.version !== 1) etat = vide;
    for (var k in vide) if (!(k in etat)) etat[k] = vide[k];
    for (var r in vide.reglages) if (!(r in etat.reglages)) etat.reglages[r] = vide.reglages[r];
  }
  function sauver() {
    try { localStorage.setItem(CLE_STOCKAGE, JSON.stringify(etat)); } catch (e) { console.warn('Stockage impossible', e); }
  }
  function suivi(id) {
    if (!etat.items[id]) etat.items[id] = { b: -1, due: '', n: 0, ok: 0, err: 0, last: '', niv: 1, serieNiv: 0 };
    return etat.items[id];
  }
  function appliquerReglages() {
    document.body.classList.toggle('grand-texte', !!etat.reglages.grandTexte);
    document.body.classList.toggle('interligne', !!etat.reglages.interligne);
  }

  // ---------------------------------------------------------------- Chapitres
  var CHAPITRES = [];      // triés par ordre
  var ITEMS = {};          // id -> {item, type:'carte'|'exercice', chap}
  var SAVOIRS = {};        // id -> {savoir, chap}
  var COURS = {};          // savoir id -> carte de cours

  function chargerChapitres() {
    if (window.CHAPITRES_INLINE) { PARCOURS_INFO = window.PARCOURS_INLINE || {}; return Promise.resolve(window.CHAPITRES_INLINE); }
    var choix = PARCOURS ? Promise.resolve(PARCOURS) : fetch('chapitres/parcours.json', { cache: 'no-cache' })
      .then(function (r) { return r.json(); }).then(function (l) { return (l.parcours || l)[0].id; });
    return choix.then(function (pid) {
      PARCOURS = pid;
      return fetch('chapitres/' + pid + '/index.json', { cache: 'no-cache' });
    }).then(function (r) { return r.json(); }).then(function (idx) {
      var base = 'chapitres/' + PARCOURS + '/';
      if (!Array.isArray(idx)) PARCOURS_INFO = idx;
      var liste = idx.chapitres || idx;
      return Promise.all(liste.map(function (c) {
        return fetch(base + (c.fichier || c.id + '.json'), { cache: 'no-cache' }).then(function (r) { return r.json(); })
          .catch(function () { console.warn('Chapitre introuvable', c.id); return null; });
      }));
    });
  }
  function indexer(chaps) {
    BOITES = conf('boites');
    // Champs de rangement donnés par index.json (groupe, sous_titre, ordre) : ils complètent ceux du fichier de chapitre
    var entrees = {};
    ((PARCOURS_INFO && PARCOURS_INFO.chapitres) || []).forEach(function (e) { if (e && e.id) entrees[e.id] = e; });
    chaps.filter(Boolean).forEach(function (ch) {
      var e = entrees[ch.id] || {};
      ['groupe', 'sous_titre', 'ordre'].forEach(function (k) { if (e[k] != null) ch[k] = e[k]; });
    });
    CHAPITRES = chaps.filter(Boolean).sort(function (a, b) { return (a.ordre || 0) - (b.ordre || 0); });
    indexerGroupes();
    CHAPITRES.forEach(function (ch) {
      (ch.savoirs || []).forEach(function (s, i) { SAVOIRS[s.id] = { savoir: s, chap: ch, rang: i }; });
      (ch.cartes_cours || []).forEach(function (c) { COURS[c.savoir] = c; c._chap = ch; });
      (ch.cartes || []).forEach(function (c) { ITEMS[c.id] = { item: c, type: 'carte', chap: ch }; });
      (ch.exercices || []).forEach(function (e) { ITEMS[e.id] = { item: e, type: 'exercice', chap: ch }; });
    });
  }
  function itemsDuChapitre(ch) {
    return (ch.cartes || []).concat(ch.exercices || []).map(function (x) { return x.id; });
  }
  function itemsDuSavoir(sid) {
    return Object.keys(ITEMS).filter(function (id) { return ITEMS[id].item.savoir === sid; });
  }

  // ---------------------------------------------------------------- Niveaux et progression
  function niveauSavoir(sid) {
    var ids = itemsDuSavoir(sid); if (!ids.length) return 'nonvu';
    var vus = ids.filter(function (id) { return etat.items[id] && etat.items[id].n > 0; });
    if (!vus.length) return 'nonvu';
    var s = SAVOIRS[sid] && SAVOIRS[sid].savoir;
    var boites = vus.map(function (id) { return etat.items[id].b; });
    // fragile : au moins la moitié des items vus ont été ratés à leur dernier passage
    var fragile = 2 * vus.filter(function (id) { return etat.items[id].dernierOk === false; }).length >= vus.length;
    var tousTenus = vus.length === ids.length && Math.min.apply(null, boites) >= 4; // réussi à J+15 → boîte J+30
    if (tousTenus && s && s.nature === 'procedural') {
      var enchs = ids.filter(function (id) { return ITEMS[id].item.type === 'enchainement'; });
      if (enchs.length && !enchs.some(function (id) { return etat.items[id].niv3ok; })) tousTenus = false;
    }
    if (tousTenus) return 'acquis';
    if (fragile) return 'fragile';
    return 'encours';
  }
  function progressionChapitre(ch) {
    var ids = itemsDuChapitre(ch); if (!ids.length) return 0;
    var total = 0;
    ids.forEach(function (id) { var t = etat.items[id]; if (t && t.b >= 0) total += (t.b + 1) / BOITES.length; });
    return Math.round(100 * total / ids.length);
  }
  // ---------------------------------------------------------------- Groupes de chapitres (moteur 1.2.0)
  // index.json : "groupes": [{"id": "theme-3", "titre": "Thème 3 · …", "ordre": 6}] ; chaque chapitre : "groupe": "theme-3"
  // (l'id ou le titre du groupe). Un chapitre sans groupe connu s'affiche seul, comme avant.
  var GROUPES = [];
  function indexerGroupes() {
    var defs = ((PARCOURS_INFO && PARCOURS_INFO.groupes) || []).slice().sort(function (a, b) { return (a.ordre || 0) - (b.ordre || 0); });
    GROUPES = defs.map(function (g) { return { id: g.id, titre: g.titre || g.id, ordre: g.ordre || 0, chapitres: [] }; });
    CHAPITRES.forEach(function (ch) {
      ch._groupe = null;
      if (!ch.groupe) return;
      var g = GROUPES.filter(function (x) { return x.id === ch.groupe || x.titre === ch.groupe; })[0];
      if (g) { g.chapitres.push(ch); ch._groupe = g; }
    });
  }
  function groupeParId(id) { return GROUPES.filter(function (g) { return g.id === id; })[0]; }
  function itemsDuGroupe(g) { return g.chapitres.reduce(function (t, ch) { return t.concat(itemsDuChapitre(ch)); }, []); }
  function progressionIds(ids) {
    if (!ids.length) return 0;
    var total = 0;
    ids.forEach(function (id) { var t = etat.items[id]; if (t && t.b >= 0) total += (t.b + 1) / BOITES.length; });
    return Math.round(100 * total / ids.length);
  }
  // Titre court d'un chapitre dans son groupe : sous_titre, sinon le titre sans « Groupe · »
  function titreCourt(ch) {
    if (ch.sous_titre) return ch.sous_titre;
    var t = ch.titre || '', k = t.indexOf(' · ');
    return ch._groupe && k > 0 ? t.slice(k + 3) : t;
  }
  var groupesOuverts = {};
  function dus(ids) {
    var j = aujourdhui();
    return ids.filter(function (id) { var t = etat.items[id]; return t && t.b >= 0 && t.due <= j; });
  }

  // ---------------------------------------------------------------- Composition d'une session
  function eligibles(ids, duree) {
    return ids.filter(function (id) {
      var x = ITEMS[id]; if (!x) return false;
      var it = x.item;
      var ses = it.sessions || (x.type === 'carte' ? [2, 5, 10] : [5, 10]);
      return ses.indexOf(duree) >= 0;
    });
  }
  function composerSession(duree, chapId) {
    var grp = chapId && chapId.indexOf('g:') === 0 ? groupeParId(chapId.slice(2)) : null;
    var pool = grp ? itemsDuGroupe(grp)
      : chapId ? itemsDuChapitre(CHAPITRES.filter(function (c) { return c.id === chapId; })[0])
      : Object.keys(ITEMS);
    pool = eligibles(pool, duree);
    var chapSession = chapId ? CHAPITRES.filter(function (c) { return c.id === chapId; })[0] : null;
    var n = conf('nb_questions', chapSession)[duree] || DEFAUTS.nb_questions[duree];
    var j = aujourdhui();
    // 1. ce qui est dû, le plus en retard d'abord, tous chapitres mélangés
    var aRevoir = melanger(dus(pool)).sort(function (a, b) { return etat.items[a].due < etat.items[b].due ? -1 : 1; });
    var file = aRevoir.slice(0, n);
    // 2. du nouveau, dans l'ordre du cours (savoir par savoir), en alternant les chapitres
    var nouveaux = pool.filter(function (id) { return !etat.items[id] || etat.items[id].b < 0; });
    nouveaux.sort(function (a, b) {
      var sa = SAVOIRS[ITEMS[a].item.savoir], sb = SAVOIRS[ITEMS[b].item.savoir];
      var ra = sa ? sa.rang : 99, rb = sb ? sb.rang : 99;
      if (ra !== rb) return ra - rb;
      var ta = ITEMS[a].type === 'carte' ? 0 : 1, tb = ITEMS[b].type === 'carte' ? 0 : 1; // flashcards avant exercices
      return ta - tb;
    });
    var maxNouveaux = file.length ? Math.ceil(n * conf('part_nouveau', chapSession)) : n;
    file = file.concat(nouveaux.slice(0, Math.min(maxNouveaux, n - file.length)));
    // 3. s'il reste de la place : les prochains à revoir (révision anticipée)
    if (file.length < n) {
      var reste = pool.filter(function (id) { return file.indexOf(id) < 0 && etat.items[id] && etat.items[id].b >= 0; })
        .sort(function (a, b) { return etat.items[a].due < etat.items[b].due ? -1 : 1; });
      file = file.concat(reste.slice(0, n - file.length));
    }
    // entrelacement : on mélange en gardant à peu près l'ordre du cours pour les nouveaux
    var anciens = file.filter(function (id) { return etat.items[id] && etat.items[id].b >= 0; });
    var neufs = file.filter(function (id) { return anciens.indexOf(id) < 0; });
    anciens = melanger(anciens);
    var mix = [];
    while (anciens.length || neufs.length) {
      if (anciens.length) mix.push(anciens.shift());
      if (neufs.length) mix.push(neufs.shift());
    }
    return { duree: duree, chap: chapId || null, file: mix, index: 0, bonnes: 0, faites: 0, date: j, reprises: {} };
  }

  // ---------------------------------------------------------------- Résultats
  function enregistrer(id, reussi, codeErreur, niveauEnch) {
    var t = suivi(id), j = aujourdhui(), avant = t.b;
    t.n++; t.last = j; t.dernierOk = !!reussi;
    if (reussi) {
      t.ok++;
      t.b = Math.min(t.b + 1, BOITES.length - 1);
      if (t.b > avant) etat.score += POINTS_BOITE;
      if (t.b === 4 && avant === 3) etat.score += BONUS_J30;
    } else {
      t.err++; t.b = 0;
      if (codeErreur && codeErreur !== 'faux') etat.erreurs[codeErreur] = (etat.erreurs[codeErreur] || 0) + 1;
    }
    t.due = ajouterJours(j, BOITES[t.b]);
    if (niveauEnch) {
      if (reussi) {
        if (niveauEnch === 3) t.niv3ok = true;
        t.serieNiv = (t.serieNiv || 0) + 1;
        if (t.serieNiv >= conf('succes_pour_monter', ITEMS[id] && ITEMS[id].chap) && t.niv < 3) { t.niv++; t.serieNiv = 0; }
      } else { t.serieNiv = 0; if (niveauEnch === 3) t.niv = 2; }
    }
    sauver();
  }
  function finirSerie() {
    var j = aujourdhui(), s = etat.serie;
    if (s.dernier === j) return;
    if (!s.dernier) s.jours = 1;
    else {
      var trou = ecartJours(s.dernier, j) - 1;
      if (trou <= 0) s.jours++;
      else if (s.jokers >= trou) { s.jokers -= trou; s.jours++; }
      else s.jours = 1;
    }
    if (s.jours % JOURS_PAR_JOKER === 0) s.jokers = Math.min(JOKERS_MAX, s.jokers + 1);
    s.dernier = j;
  }

  // ---------------------------------------------------------------- Valeurs variables
  function tirerValeurs(ex, essai) {
    var graine = (etat.cle || etat.appareil) + '|' + ex.id + '|' + essai;
    var rnd = aleaGraine(graine), vars = {};
    Object.keys(ex.variables || {}).forEach(function (k) {
      var d = ex.variables[k];
      if (Array.isArray(d) && d.length === 3 && typeof d[0] === 'number') {
        var pas = d[2] || 1, nb = Math.floor((d[1] - d[0]) / pas + 1e-9) + 1;
        vars[k] = +(d[0] + Math.floor(rnd() * nb) * pas).toPrecision(10);
      } else if (Array.isArray(d)) vars[k] = d[Math.floor(rnd() * d.length)];
      else vars[k] = d;
    });
    vars.__rnd = rnd;
    return vars;
  }
  function proche(a, b, tol) {
    if (!isFinite(a) || !isFinite(b)) return false;
    if (b === 0) return Math.abs(a) < 1e-12;
    return Math.abs(a - b) <= Math.abs(b) * tol + 1e-12;
  }
  function listeErreurs(def) {
    var out = [];
    Object.keys(def || {}).forEach(function (code) {
      [].concat(def[code]).forEach(function (expr) { out.push({ code: code, expr: expr }); });
    });
    return out;
  }
  // Diagnostique une réponse numérique : 'juste' | code d'erreur | 'faux'
  function diagnostiquer(val, attendu, erreursDef, vars, tol) {
    if (proche(val, attendu, tol)) return 'juste';
    var errs = listeErreurs(erreursDef);
    for (var i = 0; i < errs.length; i++) {
      try { if (proche(val, evaluer(errs[i].expr, vars), tol)) return errs[i].code; } catch (e) { console.warn(e); }
    }
    // détection automatique d'une conversion oubliée (facteur 10^3 ou 10^6)
    var f = [1e3, 1e-3, 1e6, 1e-6];
    for (var k = 0; k < f.length; k++) if (proche(val, attendu * f[k], tol)) return 'U1';
    var p = [10, 0.1, 100, 0.01];
    for (var q = 0; q < p.length; q++) if (proche(val, attendu * p[q], tol)) return 'M5';
    return 'faux';
  }
  // Message d'erreur : exercice > chapitre > parcours > moteur
  function messageErreur(code, ex, chap) {
    if (ex && ex.messages && ex.messages[code]) return ex.messages[code];
    if (chap && chap.messages_erreurs && chap.messages_erreurs[code]) return chap.messages_erreurs[code];
    if (PARCOURS_INFO.messages_erreurs && PARCOURS_INFO.messages_erreurs[code]) return PARCOURS_INFO.messages_erreurs[code];
    return MESSAGES_ERREURS[code] || 'Pas tout à fait. Relis l\'énoncé et vérifie ton calcul.';
  }

  // ---------------------------------------------------------------- Cartes de cours
  function rendreCarteCours(c, partiel) {
    function champ(t) {
      var h = esc(t || '');
      return h.replace(/\[\[(.+?)\]\]/g, function (m, x) {
        return partiel ? '<button class="masque" type="button" data-texte="' + x + '" aria-label="Afficher">?</button>' : '<strong>' + x + '</strong>';
      });
    }
    return '<article class="carte-cours">' +
      '<h3>' + esc(c.titre) + voixBouton(c.titre + '. ' + nettoyer(c.essentiel) + '. ' + nettoyer(c.unites) + '. Exemple : ' + nettoyer(c.exemple) + '. Piège : ' + c.piege) + '</h3>' +
      (c.essentiel ? '<p class="essentiel">' + champ(c.essentiel) + '</p>' : '') +
      (c.unites ? '<p class="unites">' + champ(c.unites) + '</p>' : '') +
      rendreSchema(c.schema, partiel) +
      (c.exemple ? '<p class="exemple"><span class="etiquette">Exemple</span> ' + champ(c.exemple) + '</p>' : '') +
      (c.piege ? '<p class="piege"><span class="etiquette">⚠️ Piège</span> ' + esc(c.piege) + '</p>' : '') +
      '</article>';
  }
  function nettoyer(t) { return String(t || '').replace(/\[\[|\]\]/g, ''); }
  // Schéma facultatif d'une carte de cours : {"svg": "<svg…>", "alt": "…", "legende": "…", "masquer_en_partiel": true}
  // Le SVG est affiché comme une image (aucun script possible). Masqué derrière un bouton en affichage « Partiel » si demandé.
  function rendreSchema(sc, partiel) {
    if (!sc || !sc.svg) return '';
    var fig = '<figure class="schema"><img src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sc.svg) + '" alt="' + esc(sc.alt || sc.legende || 'Schéma') + '">' +
      (sc.legende ? '<figcaption>' + esc(sc.legende) + '</figcaption>' : '') + '</figure>';
    if (partiel && sc.masquer_en_partiel) return '<button class="masque masque-schema" type="button" data-schema="' + esc(fig) + '">Afficher le schéma</button>';
    return fig;
  }
  function brancherMasques(racine) {
    $$('.masque', racine).forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.hasAttribute('data-schema')) { var d = document.createElement('div'); d.innerHTML = b.getAttribute('data-schema'); b.replaceWith(d.firstChild); return; }
        var s = document.createElement('strong'); s.className = 'devoile'; s.textContent = b.getAttribute('data-texte');
        b.replaceWith(s);
      });
    });
  }
  function ouvrirNotion(sid) {
    var ids = [sid].concat((SAVOIRS[sid] && SAVOIRS[sid].savoir.prerequis) || []);
    var html = ids.map(function (id, i) {
      var c = COURS[id];
      if (!c) return i ? '<p class="note">Prérequis « ' + esc(id) + ' » : chapitre pas encore disponible.</p>' : '';
      return (i ? '<p class="note">Prérequis (' + esc(c._chap.titre) + ')</p>' : '') + rendreCarteCours(c, false);
    }).join('');
    var m = $('#modale');
    m.innerHTML = '<div class="modale-boite" role="dialog" aria-modal="true" aria-label="Revoir la notion">' + html +
      '<button class="btn" id="fermer-modale">Fermer</button></div>';
    m.hidden = false; brancherVoix(m);
    $('#fermer-modale').focus();
    $('#fermer-modale').onclick = function () { m.hidden = true; m.innerHTML = ''; };
  }

  // ---------------------------------------------------------------- Lecture à voix haute
  function voixBouton(texte) {
    if (!etat.reglages.voix || !('speechSynthesis' in window)) return '';
    return ' <button type="button" class="voix" data-dire="' + esc(nettoyer(texte)) + '" aria-label="Lire à voix haute">🔊</button>';
  }
  function brancherVoix(r) {
    $$('.voix', r).forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(b.getAttribute('data-dire')); u.lang = 'fr-FR';
        speechSynthesis.speak(u);
      };
    });
  }

  // ---------------------------------------------------------------- Écran : accueil
  function ecranAccueil() {
    var s = etat.serie, d = etat.derniereSession;
    var dusTotal = dus(Object.keys(ITEMS)).length;
    var reprise = etat.sessionEnCours && etat.sessionEnCours.index < etat.sessionEnCours.file.length
      ? '<button class="btn large secondaire" data-action="reprendre">▶️ Reprendre la session en cours</button>' : '';
    var h = '<section class="stats">' +
      '<div><span class="gros">' + (s.jours || 0) + '</span><span>jour' + (s.jours > 1 ? 's' : '') + ' de suite' + (s.jokers ? ' · ' + s.jokers + ' joker' + (s.jokers > 1 ? 's' : '') : '') + '</span></div>' +
      '<div><span class="gros">' + etat.score + '</span><span>points de progrès</span></div>' +
      '<div><span class="gros">' + dusTotal + '</span><span>à revoir aujourd\'hui</span></div>' +
      '</section>' +
      (d ? '<p class="note">Dernière session : ' + dateLisible(d.date) + ', ' + d.duree + ' min, ' + d.bonnes + '/' + d.faites + ' réussies.</p>' : '<p class="note">Bienvenue ! Commence par une session de 2 ou 5 minutes.</p>') +
      reprise +
      '<h2>S\'entraîner (tous chapitres)</h2>' + boutonsSession(null) +
      '<h2>Chapitres</h2>' + listeChapitres();
    rendre(h);
    brancherBoutonsSession();
    $$('details.groupe').forEach(function (d) {
      d.addEventListener('toggle', function () { groupesOuverts[d.getAttribute('data-groupe')] = d.open; });
    });
    var r = $('[data-action=reprendre]');
    if (r) r.onclick = function () { location.hash = '#/session'; };
  }
  function ligneChapitre(ch, titre) {
    var p = progressionChapitre(ch), nd = dus(itemsDuChapitre(ch)).length;
    return '<li><a href="#/chapitre/' + esc(ch.id) + '"><span class="titre">' + esc(titre) + '</span>' +
      '<span class="barre-prog" aria-label="Progression ' + p + ' %"><span style="width:' + p + '%"></span></span>' +
      '<span class="sous">' + p + ' %' + (nd ? ' · ' + nd + ' à revoir' : '') + '</span></a></li>';
  }
  function blocGroupe(g) {
    var ids = itemsDuGroupe(g), p = progressionIds(ids), nd = dus(ids).length;
    return '<li><details class="groupe" data-groupe="' + esc(g.id) + '"' + (groupesOuverts[g.id] ? ' open' : '') + '>' +
      '<summary><span class="titre">' + esc(g.titre) + '</span>' +
      '<span class="barre-prog" aria-label="Progression ' + p + ' %"><span style="width:' + p + '%"></span></span>' +
      '<span class="sous">' + g.chapitres.length + ' chapitre' + (g.chapitres.length > 1 ? 's' : '') + ' · ' + p + ' %' + (nd ? ' · ' + nd + ' à revoir' : '') + '</span></summary>' +
      '<ul class="liste-chapitres sous-chapitres">' + g.chapitres.map(function (ch) { return ligneChapitre(ch, titreCourt(ch)); }).join('') + '</ul>' +
      (g.chapitres.length > 1 ? '<p class="note">S\'entraîner sur tout le groupe :</p>' + boutonsSession('g:' + g.id) : '') +
      '</details></li>';
  }
  // Liste de l'accueil : les groupes (dans leur ordre, sans les groupes vides), puis les chapitres sans groupe
  function listeChapitres() {
    var blocs = GROUPES.filter(function (g) { return g.chapitres.length; })
      .map(function (g) { return { ordre: g.ordre, html: blocGroupe(g) }; });
    if (!GROUPES.length) blocs = [];
    CHAPITRES.filter(function (ch) { return !ch._groupe; }).forEach(function (ch) {
      blocs.push({ ordre: GROUPES.length ? 1e6 + (ch.ordre || 0) : (ch.ordre || 0), html: ligneChapitre(ch, ch.titre) });
    });
    blocs.sort(function (a, b) { return a.ordre - b.ordre; });
    return '<ul class="liste-chapitres">' + blocs.map(function (b) { return b.html; }).join('') + '</ul>';
  }
  function dateLisible(j) {
    var e = ecartJours(j, aujourdhui());
    if (e === 0) return 'aujourd\'hui'; if (e === 1) return 'hier';
    var p = j.split('-'); return 'le ' + +p[2] + '/' + +p[1];
  }
  function boutonsSession(chapId) {
    var desc = { 2: 'Échauffement', 5: 'Séance du jour', 10: 'Approfondir' };
    return '<div class="sessions">' + [2, 5, 10].map(function (d) {
      return '<button class="btn session" data-duree="' + d + '"' + (chapId ? ' data-chap="' + esc(chapId) + '"' : '') + '>' +
        '<span class="gros">' + d + '</span> min<small>' + desc[d] + '</small></button>';
    }).join('') + '</div>';
  }
  function brancherBoutonsSession() {
    $$('[data-duree]').forEach(function (b) {
      b.onclick = function () {
        var s = composerSession(+b.getAttribute('data-duree'), b.getAttribute('data-chap'));
        if (!s.file.length) { alerteDouce('Rien à travailler dans ce format pour l\'instant. Essaie une autre durée !'); return; }
        etat.sessionEnCours = s; sauver();
        location.hash = '#/session';
        if (location.hash === '#/session') router();
      };
    });
  }
  function alerteDouce(t) {
    var p = document.createElement('p'); p.className = 'toast'; p.textContent = t;
    document.body.appendChild(p); setTimeout(function () { p.remove(); }, 3000);
  }

  // ---------------------------------------------------------------- Écran : chapitre
  var partielCours = false;
  function ecranChapitre(id, savoirCible) {
    var i = CHAPITRES.findIndex(function (c) { return c.id === id; });
    var ch = CHAPITRES[i]; if (!ch) return ecranAccueil();
    var prec = CHAPITRES[i - 1], suiv = CHAPITRES[i + 1];
    var cartes = ch.cartes_cours || [];
    var pos = 0;
    if (savoirCible) pos = Math.max(0, cartes.findIndex(function (c) { return c.savoir === savoirCible; }));
    var h = '<nav class="ariane"><a href="#/">← Chapitres</a><span>' +
      (prec ? '<a href="#/chapitre/' + esc(prec.id) + '">‹ Précédent</a>' : '') +
      (suiv ? '<a href="#/chapitre/' + esc(suiv.id) + '">Suivant ›</a>' : '') + '</span></nav>' +
      (ch._groupe ? '<p class="groupe-du-chapitre">' + esc(ch._groupe.titre) + '</p><h1>' + esc(titreCourt(ch)) + '</h1>' : '<h1>' + esc(ch.titre) + '</h1>') +
      (cartes.length ? '<section class="carrousel" aria-roledescription="carrousel">' +
        '<div class="carrousel-haut"><button class="btn petit" id="bascule-partiel" aria-pressed="' + partielCours + '">' + (partielCours ? 'Tout afficher' : 'Partiel') + '</button>' +
        '<span id="pos-carte"></span></div>' +
        '<div id="carte-actuelle"></div>' +
        '<div class="carrousel-nav"><button class="btn petit" id="carte-prec" aria-label="Carte précédente">◀</button>' +
        '<button class="btn petit" id="carte-suiv" aria-label="Carte suivante">▶</button></div></section>' : '') +
      '<h2>Points à voir</h2><ul class="points">' +
      (ch.savoirs || []).map(function (s) {
        var n = niveauSavoir(s.id);
        return '<li><button class="lien-point" data-savoir="' + esc(s.id) + '"><span>' + esc(s.titre) + '</span>' +
          '<span class="niveau n-' + n + '">' + NIVEAUX[n] + '</span></button></li>';
      }).join('') + '</ul>' +
      '<h2>S\'entraîner sur ce chapitre</h2>' + boutonsSession(ch.id);
    rendre(h);
    brancherBoutonsSession();
    function montrer() {
      if (!cartes.length) return;
      var zone = $('#carte-actuelle');
      zone.innerHTML = rendreCarteCours(cartes[pos], partielCours);
      brancherMasques(zone); brancherVoix(zone);
      $('#pos-carte').textContent = (pos + 1) + ' / ' + cartes.length;
    }
    function aller(d) { pos = (pos + d + cartes.length) % cartes.length; montrer(); }
    if (cartes.length) {
      montrer();
      $('#carte-prec').onclick = function () { aller(-1); };
      $('#carte-suiv').onclick = function () { aller(1); };
      $('#bascule-partiel').onclick = function () {
        partielCours = !partielCours; this.textContent = partielCours ? 'Tout afficher' : 'Partiel';
        this.setAttribute('aria-pressed', partielCours); montrer();
      };
      var x0 = null, zone = $('#carte-actuelle');
      zone.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
      zone.addEventListener('touchend', function (e) {
        if (x0 == null) return; var dx = e.changedTouches[0].clientX - x0; x0 = null;
        if (Math.abs(dx) > 50) aller(dx < 0 ? 1 : -1);
      });
    }
    $$('.lien-point').forEach(function (b) {
      b.onclick = function () {
        var k = cartes.findIndex(function (c) { return c.savoir === b.getAttribute('data-savoir'); });
        if (k >= 0) { pos = k; montrer(); $('.carrousel').scrollIntoView({ behavior: 'smooth' }); }
      };
    });
  }

  // ---------------------------------------------------------------- Écran : session
  function ecranSession() {
    var s = etat.sessionEnCours;
    if (!s) { location.hash = '#/'; return; }
    if (s.index >= s.file.length) return finSession();
    var id = s.file[s.index], x = ITEMS[id];
    if (!x) { s.index++; sauver(); return ecranSession(); }
    var entete = '<div class="session-haut"><button class="btn petit secondaire" id="quitter">✕ Pause</button>' +
      '<span class="prog-session" aria-label="Question ' + (s.index + 1) + ' sur ' + s.file.length + '">' +
      '<span style="width:' + Math.round(100 * s.index / s.file.length) + '%"></span></span>' +
      '<span>' + (s.index + 1) + '/' + s.file.length + '</span></div>' +
      '<p class="chap-question">' + esc(x.chap.titre) + '</p>';
    var suite = function (reussi) {
      s.faites++; if (reussi) s.bonnes++;
      // une erreur : la question revient une fois plus loin dans la session
      if (!reussi && !s.reprises[id] && s.file.length - s.index > 2) {
        s.reprises[id] = 1; s.file.splice(Math.min(s.file.length, s.index + 4), 0, id);
      }
      s.index++; sauver(); ecranSession(); window.scrollTo(0, 0);
    };
    if (x.type === 'carte') questionCarte(x, entete, suite, s);
    else questionExercice(x, entete, suite, s);
    $('#quitter').onclick = function () { sauver(); location.hash = '#/'; };
  }
  function boutonRevoir(sid) {
    return sid && COURS[sid] ? '<button class="btn secondaire" data-revoir="' + esc(sid) + '">📖 Revoir la notion</button>' : '';
  }
  function brancherRevoir() {
    $$('[data-revoir]').forEach(function (b) { b.onclick = function () { ouvrirNotion(b.getAttribute('data-revoir')); }; });
  }

  // Flashcard : la question, puis un choix entre la bonne réponse et une réponse fausse (champ « faux » de la carte).
  // Sans « faux », on prend le verso d'une autre carte du même savoir, à défaut du même chapitre.
  function leurresCarte(c, chap, rnd) {
    var propres = (c.faux || []).slice();
    if (propres.length) return melanger(propres, rnd);
    var autres = (chap.cartes || []).filter(function (k) { return k.id !== c.id && k.verso !== c.verso; });
    var meme = autres.filter(function (k) { return k.savoir === c.savoir; });
    return melanger(meme.length ? meme : autres, rnd).map(function (k) { return k.verso; });
  }
  function questionCarte(x, entete, suite) {
    var c = x.item, t = suivi(c.id);
    var rnd = aleaGraine((etat.cle || etat.appareil) + '|' + c.id + '|' + t.n);
    var options = melanger([{ texte: c.verso, juste: true }].concat(
      leurresCarte(c, x.chap, rnd).slice(0, conf('choix_flashcards', x.chap) - 1).map(function (f) { return { texte: f }; })), rnd);
    // la carte se retourne après la réponse : recto = question, verso = bonne réponse
    rendre(entete + '<section class="question flash"><div class="carte-flip-zone"><div class="carte-flip" id="carte-flip">' +
      '<div class="face face-recto"><p class="enonce">' + esc(c.recto) + voixBouton(c.recto) + '</p></div>' +
      '<div class="face face-verso" aria-hidden="true"><p class="rappel-recto">' + esc(c.recto) + '</p><p class="reponse-verso">' + esc(c.verso) + '</p></div>' +
      '</div></div>' +
      '<div class="choix">' + options.map(function (o, i) {
        return '<button class="btn choix-btn" data-i="' + i + '">' + esc(o.texte) + '</button>';
      }).join('') + '</div><div id="retour" aria-live="polite"></div></section>');
    brancherVoix($('#app'));
    $$('.choix-btn').forEach(function (b) {
      b.onclick = function () {
        var ok = !!options[+b.getAttribute('data-i')].juste;
        $$('.choix-btn').forEach(function (bb, i) { bb.disabled = true; if (options[i].juste) bb.classList.add('ok'); });
        if (!ok) b.classList.add('ko');
        enregistrer(c.id, ok);
        var carte = $('#carte-flip');
        carte.classList.add('retournee', ok ? 'juste' : 'fausse');
        $('.face-verso', carte).removeAttribute('aria-hidden'); $('.face-recto', carte).setAttribute('aria-hidden', 'true');
        $('#retour').innerHTML = (ok ? '<p class="bravo">✅ Juste !</p>' : '<p class="rate">La bonne réponse : ' + esc(c.verso) + '</p>' + boutonRevoir(c.savoir)) +
          '<button class="btn large" id="continuer">Continuer</button>';
        brancherRevoir(); $('#continuer').focus();
        $('#continuer').onclick = function () { suite(ok); };
      };
    });
  }

  // Exercices ---------------------------------------------------------------
  function questionExercice(x, entete, suite, s) {
    var ex = x.item, t = suivi(ex.id);
    var vars = tirerValeurs(ex, t.n);
    var cs = ex.chiffres_significatifs || 3;
    if (ex.type === 'enchainement') return questionEnchainement(x, entete, suite, s, vars);
    var attendu = null;
    if (ex.reponse != null && ex.type !== 'qcm' && ex.type !== 'isoler') {
      try { attendu = evaluer(ex.reponse, vars); } catch (e) { console.error(ex.id, e); }
      vars.__reponse = attendu;
    }
    var enonce = gabarit(ex.enonce, vars, cs);
    var html = entete + '<section class="question"><p class="enonce">' + esc(enonce) + voixBouton(enonce) + '</p>';
    var estQcm = ex.type === 'qcm' || ex.type === 'isoler' || (s.duree === 2 && attendu != null);
    var choix = estQcm ? construireChoix(ex, vars, attendu, cs, x.chap) : null;
    if (estQcm) {
      html += '<div class="choix">' + choix.map(function (c, i) {
        return '<button class="btn choix-btn" data-i="' + i + '">' + esc(c.texte) + '</button>';
      }).join('') + '</div>';
    } else html += zoneSaisie(ex, s.duree);
    html += '<div id="retour" aria-live="polite"></div></section>';
    rendre(html); brancherVoix($('#app'));
    var essai = 1, premierCode = null;

    function terminer(reussi) {
      enregistrer(ex.id, reussi && essai === 1, premierCode);
      var corr = ex.correction ? '<p class="correction">' + esc(gabarit(ex.correction, vars, cs)) + '</p>' : '';
      if (!corr && attendu != null) corr = '<p class="correction">Réponse : ' + fmtNombre(attendu, cs) + ' ' + esc(ex.unite || '') + '</p>';
      $('#retour').innerHTML = (reussi ? '<p class="bravo">✅ ' + (essai === 1 ? 'Juste !' : 'Juste, au deuxième essai.') + '</p>'
        : '<p class="rate">Voici la correction :</p>') + corr +
        (!reussi || essai > 1 ? boutonRevoir(ex.savoir) : '') +
        '<button class="btn large" id="continuer">Continuer</button>';
      $$('.choix-btn, #valider, .saisie input').forEach(function (b) { b.disabled = true; });
      brancherRevoir(); $('#continuer').focus();
      $('#continuer').onclick = function () { suite(reussi && essai === 1); };
    }
    function rate(code) {
      if (essai === 1) {
        premierCode = code;
        $('#retour').innerHTML = '<p class="indice">🤔 ' + esc(messageErreur(code, ex, x.chap)) + '</p><p class="note">Essaie encore.</p>';
        essai = 2; return;
      }
      terminer(false);
    }
    if (estQcm) {
      $$('.choix-btn').forEach(function (b) {
        b.onclick = function () {
          var c = choix[+b.getAttribute('data-i')];
          if (c.juste) { b.classList.add('ok'); terminer(true); }
          else { b.classList.add('ko'); b.disabled = true; rate(c.erreur || 'faux'); }
        };
      });
    } else {
      var champ = $('#valeur'); champ.focus();
      var valider = function () {
        var v = lireNombre(champ.value);
        if (isNaN(v)) { $('#retour').innerHTML = '<p class="note">Écris un nombre, par exemple 0,25 ou 2,5e-3.</p>'; return; }
        var diag = diagnostiquer(v, attendu, ex.erreurs, vars, ex.tolerance || conf('tolerance', x.chap));
        if (diag === 'juste') {
          var u = $('#unite');
          if (u && ex.unite && normUnite(u.value) !== normUnite(ex.unite)) { rate('U2'); return; }
          terminer(true);
        } else rate(diag);
      };
      $('#valider').onclick = valider;
      $$('.saisie input').forEach(function (inp) { inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') valider(); }); });
    }
  }
  function zoneSaisie(ex, duree) {
    var avecUnite = duree === 10 && ex.unite;
    return '<div class="saisie"><input id="valeur" inputmode="decimal" autocomplete="off" aria-label="Valeur" placeholder="valeur">' +
      (avecUnite ? '<input id="unite" autocomplete="off" autocapitalize="off" aria-label="Unité" placeholder="unité" class="unite">'
        : (ex.unite ? '<span class="unite-fixe">' + esc(ex.unite) + '</span>' : '')) +
      '<button class="btn" id="valider">Valider</button></div>';
  }
  function construireChoix(ex, vars, attendu, cs, chap) {
    var max = Math.min(etat.reglages.qcmChoix || 4, conf('choix_qcm', chap)), rnd = vars.__rnd, bons, mauvais;
    if (ex.choix) {
      bons = ex.choix.filter(function (c) { return c.juste; });
      mauvais = ex.choix.filter(function (c) { return !c.juste; });
      bons = bons.map(function (c) { return { texte: gabarit(c.texte, vars, cs), juste: true }; });
      mauvais = mauvais.map(function (c) { return { texte: gabarit(c.texte, vars, cs), erreur: c.erreur }; });
    } else { // numérique transformé en QCM (session 2 min) : un distracteur = une erreur typique
      var u = ex.unite ? ' ' + ex.unite : '', vus = [fmtNombre(attendu, cs)];
      bons = [{ texte: vus[0] + u, juste: true }]; mauvais = [];
      var cands = listeErreurs(ex.erreurs).map(function (e) {
        try { return { v: evaluer(e.expr, vars), code: e.code }; } catch (er) { return null; }
      }).filter(Boolean).concat([{ v: attendu * 1000, code: 'U1' }, { v: attendu / 1000, code: 'U1' }, { v: attendu * 10, code: 'M5' }]);
      cands.forEach(function (c) {
        var t = fmtNombre(c.v, cs);
        if (isFinite(c.v) && vus.indexOf(t) < 0) { vus.push(t); mauvais.push({ texte: t + u, erreur: c.code }); }
      });
    }
    return melanger(bons.slice(0, 1).concat(mauvais.slice(0, max - 1)), rnd);
  }

  // Enchaînements : niveau 1 guidé, 2 semi-guidé, 3 autonome ----------------
  function questionEnchainement(x, entete, suite, s, vars) {
    var ex = x.item, t = suivi(ex.id), cs = ex.chiffres_significatifs || 3;
    var niveau = Math.min(t.niv || 1, s.duree === 10 ? 3 : 2);
    var etapes = ex.etapes || [];
    // valeurs de chaque étape (une étape peut réutiliser le résultat des précédentes via son « nom »)
    var ctx = Object.assign({}, vars);
    etapes.forEach(function (e, i) {
      try { e._val = evaluer(e.reponse, ctx); } catch (er) { console.error(ex.id, er); e._val = NaN; }
      if (e.nom) ctx[e.nom] = e._val;
      ctx['etape' + (i + 1)] = e._val;
    });
    ctx.__reponse = etapes.length ? etapes[etapes.length - 1]._val : null;
    var enonce = gabarit(ex.enonce, vars, cs);
    var etiquettes = { 1: 'Guidé', 2: 'Semi-guidé', 3: 'Autonome' };
    rendre(entete + '<section class="question ench"><p class="niveau-ench">Enchaînement · niveau ' + niveau + ' (' + etiquettes[niveau] + ')</p>' +
      '<p class="enonce">' + esc(enonce) + voixBouton(enonce) + '</p><ol id="faites" class="etapes-faites"></ol>' +
      '<div id="zone"></div><div id="retour" aria-live="polite"></div></section>');
    brancherVoix($('#app'));
    var k = 0, fauteTotale = false, premierCode = null, modeGuide = niveau;

    function finir(reussi) {
      enregistrer(ex.id, reussi && !fauteTotale, premierCode, niveau);
      if (reussi && !fauteTotale) proposerVerification(ex, etapes, cs);
      $('#zone').innerHTML = '';
      $('#retour').innerHTML += (reussi && !fauteTotale ? '<p class="bravo">✅ Enchaînement réussi !</p>' : '') +
        (ex.correction ? '<p class="correction">' + esc(gabarit(ex.correction, ctx, cs)) + '</p>' : '') +
        (fauteTotale ? boutonRevoir(ex.savoir) : '') + '<button class="btn large" id="continuer">Continuer</button>';
      brancherRevoir();
      $('#continuer').onclick = function () { suite(reussi && !fauteTotale); };
    }
    function etapeFaite(e, ok) {
      var li = document.createElement('li');
      li.innerHTML = esc(e.titre) + ' : <strong>' + fmtNombre(e._val, cs) + ' ' + esc(e.unite || '') + '</strong>' + (ok ? ' ✅' : '');
      $('#faites').appendChild(li);
    }
    function demanderValeur(e, apres, finale) {
      var essai = 1;
      $('#zone').innerHTML = '<p class="consigne">' + esc(finale ? (ex.question_finale || 'Donne le résultat final.') : gabarit(e.question || e.titre, ctx, cs)) + '</p>' +
        zoneSaisie({ unite: e.unite }, s.duree);
      $('#retour').innerHTML = '';
      var champ = $('#valeur'); champ.focus();
      var valider = function () {
        var v = lireNombre(champ.value);
        if (isNaN(v)) { $('#retour').innerHTML = '<p class="note">Écris un nombre.</p>'; return; }
        var diag = diagnostiquer(v, e._val, e.erreurs, ctx, ex.tolerance || conf('tolerance', x.chap));
        var u = $('#unite');
        if (diag === 'juste' && u && e.unite && normUnite(u.value) !== normUnite(e.unite)) diag = 'U2';
        if (diag === 'juste') return apres(true);
        if (!premierCode) premierCode = diag === 'faux' ? null : diag;
        if (essai === 1) {
          essai = 2;
          $('#retour').innerHTML = '<p class="indice">🤔 ' + esc(messageErreur(diag, ex, x.chap)) + '</p><p class="note">Essaie encore.</p>';
          return;
        }
        apres(false);
      };
      $('#valider').onclick = valider;
      $$('.saisie input').forEach(function (inp) { inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') valider(); }); });
    }
    function etapeSuivante() {
      if (k >= etapes.length) return finir(true);
      var e = etapes[k];
      if (modeGuide === 2) {
        // l'élève choisit l'étape suivante parmi les étapes restantes et un éventuel leurre
        var options = etapes.slice(k).map(function (x2, j) { return { texte: x2.titre, juste: j === 0 }; })
          .concat((ex.leurres || []).map(function (l) { return { texte: l, juste: false }; }));
        options = melanger(options, vars.__rnd);
        $('#zone').innerHTML = '<p class="consigne">Quelle est l\'étape suivante ?</p><div class="choix">' +
          options.map(function (o, i) { return '<button class="btn choix-btn" data-i="' + i + '">' + esc(o.texte) + '</button>'; }).join('') + '</div>';
        $$('#zone .choix-btn').forEach(function (b) {
          b.onclick = function () {
            if (options[+b.getAttribute('data-i')].juste) demanderValeur(e, apresEtape);
            else { b.classList.add('ko'); b.disabled = true; $('#retour').innerHTML = '<p class="indice">🤔 Que te faut-il connaître avant de pouvoir faire cela ?</p>'; }
          };
        });
      } else demanderValeur(e, apresEtape);
    }
    function apresEtape(ok) {
      if (!ok) fauteTotale = true;
      etapeFaite(etapes[k], ok); k++; etapeSuivante();
    }
    if (niveau === 3) {
      demanderValeur(etapes[etapes.length - 1], function (ok) {
        if (ok) { k = etapes.length; etapeFaite(etapes[etapes.length - 1], true); finir(true); }
        else { // retour en mode guidé pour voir où ça coince
          fauteTotale = true; modeGuide = 1;
          $('#retour').innerHTML = '';
          $('#faites').insertAdjacentHTML('beforebegin', '<p class="indice">Reprenons étape par étape pour voir où ça coince.</p>');
          etapeSuivante();
        }
      }, true);
    } else etapeSuivante();
  }
  // Vérification du calcul écrit : au plus une par jour, en 10 min, après un enchaînement réussi en autonomie
  function proposerVerification(ex, etapes, cs) {
    var s = etat.sessionEnCours;
    if (!s || s.duree !== 10 || etat.verifDuJour === aujourdhui() || etapes.length < 2) return;
    if ((suivi(ex.id).niv || 1) < 3) return;
    etat.verifDuJour = aujourdhui(); sauver();
    var e = etapes[Math.floor(Math.random() * (etapes.length - 1))];
    setTimeout(function () {
      var m = $('#modale');
      m.innerHTML = '<div class="modale-boite"><h3>✍️ Vérification du calcul écrit</h3><p>Sur ta feuille, quelle valeur as-tu trouvée pour : ' +
        esc(e.titre) + ' ?</p><div class="saisie"><input id="verif" inputmode="decimal"><span class="unite-fixe">' + esc(e.unite || '') +
        '</span><button class="btn" id="verif-ok">Valider</button></div><p id="verif-retour"></p></div>';
      m.hidden = false; $('#verif').focus();
      $('#verif-ok').onclick = function () {
        var ok = proche(lireNombre($('#verif').value), e._val, 0.02);
        if (ok) { etat.score += BONUS_VERIF; }
        else { var t = suivi(ex.id); t.due = ajouterJours(aujourdhui(), 1); }
        sauver();
        $('#verif-retour').innerHTML = (ok ? '✅ Bravo, ton calcul écrit est solide (+' + BONUS_VERIF + ' points).'
          : 'Pas grave ! Cet exercice reviendra demain. Pense à poser le calcul par écrit, étape par étape.') +
          '<br><button class="btn" id="verif-fin">Continuer</button>';
        $('#verif-fin').onclick = function () { m.hidden = true; m.innerHTML = ''; };
      };
    }, 300);
  }

  function finSession() {
    var s = etat.sessionEnCours;
    finirSerie();
    etat.derniereSession = { date: aujourdhui(), duree: s.duree, bonnes: s.bonnes, faites: s.faites, chap: s.chap };
    var jr = etat.journal[aujourdhui()] || (etat.journal[aujourdhui()] = { s: 0, q: 0, ok: 0, min: 0 });
    jr.s += 1; jr.q += s.faites || 0; jr.ok += s.bonnes || 0; jr.min += s.duree || 0;
    etat.sessionEnCours = null; sauver();
    if (s.chap && s.chap.indexOf('g:') === 0) groupesOuverts[s.chap.slice(2)] = true;
    var reste = dus(Object.keys(ITEMS)).length;
    rendre('<section class="fin"><p class="gros-emoji">🎯</p><h1>Objectif du jour atteint</h1>' +
      '<p>' + s.bonnes + ' réussite' + (s.bonnes > 1 ? 's' : '') + ' sur ' + s.faites + ' questions.</p>' +
      '<p>Série : ' + etat.serie.jours + ' jour' + (etat.serie.jours > 1 ? 's' : '') + ' · ' + etat.score + ' points de progrès</p>' +
      (reste ? '<p class="note">Encore ' + reste + ' carte' + (reste > 1 ? 's' : '') + ' à revoir aujourd\'hui, si tu as le temps.</p>' : '<p class="note">Tout est à jour. À demain !</p>') +
      '<a class="btn large" href="' + (s.chap && s.chap.indexOf('g:') !== 0 ? '#/chapitre/' + esc(s.chap) : '#/') + '">Terminer</a></section>');
  }

  // ---------------------------------------------------------------- Écran : bilan (version simple V1)
  function ecranBilan() {
    var ids = Object.keys(ITEMS), vus = ids.filter(function (id) { return etat.items[id] && etat.items[id].b >= 0; });
    var tenus = vus.filter(function (id) { return etat.items[id].b >= 4; }).length;
    var parBoite = BOITES.map(function (b, i) { return vus.filter(function (id) { return etat.items[id].b === i; }).length; });
    var maxB = Math.max.apply(null, parBoite.concat([1]));
    var errs = Object.keys(etat.erreurs).sort(function (a, b) { return etat.erreurs[b] - etat.erreurs[a]; });
    var h = '<h1>Mon bilan</h1>' +
      '<h2>Savoirs</h2>' + CHAPITRES.map(function (ch) {
        var parties = {};
        (ch.savoirs || []).forEach(function (s) { (parties[s.partie || ''] = parties[s.partie || ''] || []).push(s); });
        return '<h3>' + esc(ch.titre) + '</h3>' + Object.keys(parties).map(function (p) {
          return (p ? '<p class="partie">' + esc(p) + '</p>' : '') + '<ul class="points">' + parties[p].map(function (s) {
            var n = niveauSavoir(s.id);
            var preq = (s.prerequis || []).filter(function (pid) { return SAVOIRS[pid] && niveauSavoir(pid) === 'fragile'; });
            return '<li><span>' + esc(s.titre) + (preq.length ? ' <small class="alerte">(prérequis fragile)</small>' : '') + '</span>' +
              '<span class="niveau n-' + n + '">' + NIVEAUX[n] + '</span></li>';
          }).join('') + '</ul>';
        }).join('');
      }).join('') +
      '<h2>Mémoire</h2><p>' + dus(ids).length + ' carte(s) à revoir aujourd\'hui · ' +
      (vus.length ? Math.round(100 * tenus / vus.length) : 0) + ' % des cartes vues tiennent à J+30.</p>' +
      '<div class="histo">' + BOITES.map(function (b, i) {
        return '<div><span class="barre-v" style="height:' + Math.round(80 * parBoite[i] / maxB) + 'px"></span><small>J+' + b + '</small><small>' + parBoite[i] + '</small></div>';
      }).join('') + '</div>' +
      '<h2>Erreurs les plus fréquentes</h2>' + (errs.length ? '<ul class="points">' + errs.slice(0, 5).map(function (c) {
        return '<li><span><strong>' + esc(c) + '</strong> · ' + esc(messageErreur(c, null, null)) + '</span><span>' + etat.erreurs[c] + '×</span></li>';
      }).join('') + '</ul>' : '<p class="note">Aucune pour l\'instant.</p>') +
      '<p><a class="btn" href="#/sauvegarde">💾 Envoyer mon travail à mon professeur</a></p>';
    rendre(h);
  }

  // ---------------------------------------------------------------- Écran : réglages
  function ecranReglages() {
    var r = etat.reglages;
    function bascule(cle, libelle, aide) {
      return '<label class="reglage"><input type="checkbox" data-reglage="' + cle + '"' + (r[cle] ? ' checked' : '') + '><span>' + libelle +
        (aide ? '<small>' + aide + '</small>' : '') + '</span></label>';
    }
    rendre('<h1>Affichage et confort</h1>' +
      '<p class="note">Chaque réglage s\'active séparément. Une réussite compte pareil avec ou sans réglage.</p>' +
      bascule('grandTexte', 'Texte agrandi') + bascule('interligne', 'Texte aéré, interligne large') +
      bascule('voix', 'Lecture à voix haute', 'Un bouton 🔊 apparaît à côté des questions et des cartes.') +
      '<label class="reglage"><span>Nombre de propositions dans les QCM</span><select id="qcm">' +
      [2, 3, 4].map(function (n) { return '<option' + (r.qcmChoix === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label>' +
      '<p class="note">Pas de chronomètre dans cette version : on prend le temps qu\'il faut.</p>' +
      '');
    $$('[data-reglage]').forEach(function (c) {
      c.onchange = function () { r[c.getAttribute('data-reglage')] = c.checked; sauver(); appliquerReglages(); };
    });
    $('#qcm').onchange = function () { r.qcmChoix = +this.value; sauver(); };
  }


  // ---------------------------------------------------------------- Sauvegarde et codes
  // Code de sauvegarde : « PCDP1Z. » + progression complète compressée (deflate) en base64url
  // (« PCDP1J. » si le navigateur ne sait pas compresser). Sert à restaurer et à informer le professeur.
  function b64url(octets) {
    var bin = ''; for (var i = 0; i < octets.length; i++) bin += String.fromCharCode(octets[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function deB64url(t) {
    t = t.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '=';
    var bin = atob(t), o = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o;
  }
  function fluxVersOctets(flux) { return new Response(flux).arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  function encoderSauvegarde(donnees) {
    var copie = JSON.parse(JSON.stringify(donnees)); copie.sessionEnCours = null; copie.exporte = aujourdhui();
    var octets = new TextEncoder().encode(JSON.stringify(copie));
    if (window.CompressionStream) {
      return fluxVersOctets(new Blob([octets]).stream().pipeThrough(new CompressionStream('deflate-raw')))
        .then(function (z) { return 'PCDP1Z.' + b64url(z); });
    }
    return Promise.resolve('PCDP1J.' + b64url(octets));
  }
  function decoderSauvegarde(code) {
    var m = String(code || '').replace(/\s+/g, '').match(/PCDP1([ZJ])\.([A-Za-z0-9_-]+)/);
    if (!m) return Promise.reject(new Error('format'));
    var octets = deB64url(m[2]);
    var p = m[1] === 'Z'
      ? (window.DecompressionStream ? fluxVersOctets(new Blob([octets]).stream().pipeThrough(new DecompressionStream('deflate-raw'))) : Promise.reject(new Error('navigateur')))
      : Promise.resolve(octets);
    return p.then(function (o) {
      var d = JSON.parse(new TextDecoder().decode(o));
      if (!d || d.version !== 1 || typeof d.items !== 'object') throw new Error('contenu');
      return d;
    });
  }
  // Code de la semaine : <clé élève>-S<année><semaine>-<sessions>-<questions>-<réussites>-<minutes>-<notions acquises>-<contrôle>
  function semaineIso(d) {
    var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); var j = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - j); var an = t.getUTCFullYear();
    return { an: an, sem: Math.ceil(((t - Date.UTC(an, 0, 1)) / 864e5 + 1) / 7) };
  }
  function controle(t) { return ('000' + (hash(t + '|pcdp-semaine') % 46656).toString(36).toUpperCase()).slice(-3); }
  function codeSemaine() {
    var ici = semaineIso(new Date()), tot = { s: 0, q: 0, ok: 0, min: 0 };
    Object.keys(etat.journal || {}).forEach(function (j) {
      var p = j.split('-'), w = semaineIso(new Date(+p[0], +p[1] - 1, +p[2]));
      if (w.an === ici.an && w.sem === ici.sem) { var e = etat.journal[j]; tot.s += e.s; tot.q += e.q; tot.ok += e.ok; tot.min += e.min; }
    });
    var acquis = Object.keys(SAVOIRS).filter(function (sid) { return niveauSavoir(sid) === 'acquis'; }).length;
    var corps = (etat.cle || 'SANS-CLE') + '-S' + String(ici.an).slice(-2) + ('0' + ici.sem).slice(-2) + '-' + [tot.s, tot.q, tot.ok, tot.min, acquis].join('-');
    return { code: corps + '-' + controle(corps), tot: tot, acquis: acquis, sem: ici.sem };
  }
  function copier(texte, quoi) {
    function secours() {
      var z = document.createElement('textarea'); z.value = texte; document.body.appendChild(z); z.select();
      try { document.execCommand('copy'); alerteDouce(quoi + ' copié.'); } catch (e) { alerteDouce('Sélectionne le texte et copie-le.'); }
      z.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texte).then(function () { alerteDouce(quoi + ' copié.'); }, secours);
    else secours();
  }
  function cleValide(v) { return /^[A-Z0-9]{3}-?[A-Z0-9]{3,4}$/.test(v); }
  // Collecte par formulaire Google : réglage « collecte » du parcours (index.json)
  // {"formulaire": "https://docs.google.com/forms/d/e/<id>/formResponse", "champs": {"cle": "entry.1", "semaine": "entry.2", "sauvegarde": "entry.3"}}
  function envoyerAuProfesseur() {
    var col = PARCOURS_INFO.collecte;
    if (!navigator.onLine) return Promise.reject(new Error('hors-ligne'));
    return encoderSauvegarde(etat).then(function (code) {
      var corps = new URLSearchParams();
      if (col.champs.cle) corps.append(col.champs.cle, etat.cle);
      if (col.champs.semaine) corps.append(col.champs.semaine, codeSemaine().code);
      corps.append(col.champs.sauvegarde, code);
      return fetch(col.formulaire, { method: 'POST', mode: 'no-cors', body: corps });
    }).then(function () { etat.dernierEnvoi = aujourdhui(); sauver(); });
  }
  function ecranSauvegarde() {
    var cs = codeSemaine(), t = cs.tot, col = PARCOURS_INFO.collecte && PARCOURS_INFO.collecte.formulaire ? PARCOURS_INFO.collecte : null;
    var aCle = cleValide(etat.cle || '');
    rendre('<h1>Sauvegarde et envoi</h1>' +
      '<h2>Ma clé élève</h2><p class="note">Donnée par ton professeur (par exemple K7M-4QX). Tous tes codes sont faits à partir d\'elle, et elle sert aussi à tirer les valeurs de tes exercices.</p>' +
      '<div class="saisie"><input id="cle-s" value="' + esc(etat.cle) + '" autocapitalize="characters" autocomplete="off" placeholder="XXX-XXX"><button class="btn" id="cle-s-ok">Enregistrer</button></div>' +
      (aCle ? (
        '<h2>Envoyer mon travail à mon professeur</h2><p class="note">Cette semaine : ' + t.s + ' session' + (t.s > 1 ? 's' : '') + ', ' + t.q + ' question' + (t.q > 1 ? 's' : '') +
        (t.q ? ' (' + Math.round(100 * t.ok / t.q) + ' % de réussite)' : '') + ', ' + t.min + ' min, ' + cs.acquis + ' notion' + (cs.acquis > 1 ? 's' : '') + ' acquise' + (cs.acquis > 1 ? 's' : '') + '.</p>' +
        (col ? '<button class="btn large" id="envoyer">📤 Envoyer à mon professeur</button><p class="note">Il faut être connecté. ' +
          (etat.dernierEnvoi ? 'Dernier envoi : ' + etat.dernierEnvoi.split('-').reverse().join('/') + '.' : 'Aucun envoi pour l\'instant.') + '</p>' +
          '<details class="secours"><summary>Mon code de sauvegarde (secours, changement de téléphone)</summary>' +
          '<p class="note">Il contient toute ta progression. Copie-le si ton professeur te le demande, ou pour tout retrouver sur un autre téléphone.</p>' +
          '<button class="btn secondaire" id="creer">Créer mon code de sauvegarde</button><div id="zone-code"></div></details>'
          : '<p class="note">Crée ton code de sauvegarde, copie-le et envoie-le à ton professeur (message École Directe). Il contient toute ta progression et sert aussi à la retrouver sur un autre téléphone.</p>' +
          '<button class="btn" id="creer">Créer mon code de sauvegarde</button><div id="zone-code"></div>')
      ) : '<div class="encadre-cle"><p><strong>Entre d\'abord ta clé élève</strong> (donnée par ton professeur), puis appuie sur « Enregistrer ».</p><p>Le bouton pour envoyer ton travail apparaîtra alors ici.</p></div>') +
      '<h2>Restaurer une sauvegarde</h2><p class="note">Colle ici un code de sauvegarde. Il remplace la progression de cet appareil.</p>' +
      '<textarea id="code-in" rows="3" placeholder="PCDP1Z.…"></textarea><button class="btn secondaire" id="restaurer">Restaurer</button>' +
      '<h2>Mes données</h2><p class="note">Tout reste sur cet appareil. Installe l\'appli sur l\'écran d\'accueil pour éviter que le navigateur n\'efface ta progression, et envoie régulièrement ton travail à ton professeur : c\'est aussi ta sauvegarde.</p>' +
      '<button class="btn rouge" id="effacer">Effacer ma progression</button><p class="note">Ta clé élève est gardée.</p>');
    $('#cle-s-ok').onclick = function () {
      var v = $('#cle-s').value.trim().toUpperCase();
      if (!cleValide(v)) { alerteDouce('Format attendu : 3 caractères, un tiret, 3 caractères.'); return; }
      etat.cle = v; sauver(); alerteDouce('Clé enregistrée.'); ecranSauvegarde();
    };
    if (aCle) {
      if (col) $('#envoyer').onclick = function () {
        var b = this; b.disabled = true; b.textContent = 'Envoi…';
        envoyerAuProfesseur().then(function () { alerteDouce('Envoyé à ton professeur ✅'); ecranSauvegarde(); }, function (e) {
          b.disabled = false; b.textContent = '📤 Envoyer à mon professeur';
          alerteDouce(e && e.message === 'hors-ligne' ? 'Pas de connexion : réessaie quand tu seras connecté.' : 'L\'envoi n\'a pas marché : réessaie plus tard.');
        });
      };
      $('#creer').onclick = function () {
        encoderSauvegarde(etat).then(function (code) {
          $('#zone-code').innerHTML = '<textarea id="code-out" rows="4" readonly></textarea><button class="btn" id="copier-code">Copier le code de sauvegarde</button>' +
            '<p class="note">' + code.length + ' caractères. Garde-le en entier.</p>';
          $('#code-out').value = code;
          $('#copier-code').onclick = function () { copier(code, 'Code de sauvegarde'); };
        });
      };
    }
    $('#effacer').onclick = function () {
      if (confirm('Effacer toute ta progression sur cet appareil ?')) {
        var garde = { cle: etat.cle, reglages: etat.reglages }; etat = etatVide(); etat.cle = garde.cle; etat.reglages = garde.reglages;
        sauver(); alerteDouce('Progression effacée.'); ecranSauvegarde();
      }
    };
    $('#restaurer').onclick = function () {
      decoderSauvegarde($('#code-in').value).then(function (d) {
        var date = d.exporte ? ' du ' + d.exporte.split('-').reverse().join('/') : '';
        if (!confirm('Remplacer la progression de cet appareil par la sauvegarde' + date + (d.cle ? ' (clé ' + d.cle + ')' : '') + ' ?')) return;
        var vide = etatVide(); for (var k in vide) if (!(k in d)) d[k] = vide[k];
        d.sessionEnCours = null; delete d.exporte; delete d.nom; etat = d; sauver(); appliquerReglages();
        alerteDouce('Progression restaurée.'); location.hash = '#/';
      }, function (e) {
        alerteDouce(e && e.message === 'navigateur' ? 'Ce navigateur ne sait pas lire ce code : essaie avec un autre navigateur.' : 'Code non reconnu : vérifie qu\'il est complet (il commence par PCDP1).');
      });
    };
  }

  // ---------------------------------------------------------------- Routeur
  function rendre(h) { var a = $('#app'); a.innerHTML = h; }
  function router() {
    var m = $('#modale'); m.hidden = true; m.innerHTML = '';
    if (window.speechSynthesis) speechSynthesis.cancel();
    var h = location.hash.replace(/^#\/?/, '').split('/');
    if (h[0] === 'chapitre') ecranChapitre(decodeURIComponent(h[1] || ''), h[2] && decodeURIComponent(h[2]));
    else if (h[0] === 'session') ecranSession();
    else if (h[0] === 'bilan') ecranBilan();
    else if (h[0] === 'reglages') ecranReglages();
    else if (h[0] === 'sauvegarde') ecranSauvegarde();
    else ecranAccueil();
    bandeauNoel(h[0]);
    $('#app').focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- Vacances de Noël (du 15/12 au 6/01)
  // Message « Bonnes vacances » montré une fois, décompte jusqu'à Noël, petit bandeau sur l'accueil.
  // Disparaît tout seul après le 6 janvier. ?noel=1 pour tester hors saison.
  var NOEL_ID = 'noel-2026';
  function periodeNoel() {
    if (/[?&]noel=1/.test(location.search)) return true;
    var d = new Date(), m = d.getMonth() + 1, j = d.getDate();
    return (m === 12 && j >= 15) || (m === 1 && j <= 6);
  }
  function decompteNoel() {
    var now = new Date(), an = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    var noel = new Date(an, 11, 25), ms = noel - now;
    if (ms <= 0) return now.getMonth() === 11 && now.getDate() === 25 ? '🎅 Joyeux Noël !' : '✨ Bonne année !';
    var j = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), mn = Math.floor(ms % 36e5 / 6e4);
    return '🎄 Noël dans ' + (j ? j + ' jour' + (j > 1 ? 's' : '') + ', ' : '') + h + ' h ' + ('0' + mn).slice(-2) + ' min';
  }
  var minuteurNoel = null;
  function animerDecompte() {
    clearInterval(minuteurNoel);
    function maj() {
      var el = document.querySelectorAll('.decompte-noel');
      for (var i = 0; i < el.length; i++) el[i].textContent = decompteNoel();
      if (!el.length) clearInterval(minuteurNoel);
    }
    maj(); minuteurNoel = setInterval(maj, 20000);
  }
  function bandeauNoel(ecran) {
    if (!periodeNoel() || (ecran && ecran !== 'accueil')) return;
    var b = document.createElement('button'); b.className = 'bandeau-noel'; b.type = 'button';
    b.innerHTML = '<span class="decompte-noel"></span>';
    b.onclick = function () { messageNoel(true); };
    $('#app').insertBefore(b, $('#app').firstChild); animerDecompte();
  }
  function messageNoel(forcer) {
    if (!periodeNoel() || (!forcer && etat.noelVu === NOEL_ID)) return;
    var m = $('#modale');
    m.innerHTML = '<div class="modale-boite message-noel" role="dialog" aria-modal="true" aria-labelledby="noel-titre">' +
      '<p class="guirlande" aria-hidden="true">🎄 ✨ 🎁 ❄️ ⭐ ❄️ 🎁 ✨ 🎄</p>' +
      '<h2 id="noel-titre">Bonnes vacances !</h2>' +
      '<p class="decompte-noel grand"></p>' +
      '<p>Profite bien de tes vacances et repose-toi. Si tu as cinq minutes, une petite série de temps en temps suffit pour garder tes cartes au chaud.</p>' +
      '<p>Ta progression est bien gardée sur ton téléphone.</p>' +
      '<p class="actions"><button class="btn large" id="noel-ok">Merci, à bientôt !</button></p></div>';
    m.hidden = false;
    $('#noel-ok').onclick = function () { etat.noelVu = NOEL_ID; sauver(); m.hidden = true; m.innerHTML = ''; };
    $('#noel-ok').focus(); animerDecompte();
  }

  // ---------------------------------------------------------------- Démarrage
  charger(); appliquerReglages();
  chargerChapitres().then(function (chaps) {
    indexer(chaps);
    window.addEventListener('hashchange', router);
    router();
    messageNoel();
  }).catch(function (e) {
    console.error(e);
    rendre('<p class="rate">Impossible de charger les chapitres. Vérifie ta connexion pour la première ouverture.</p>');
  });
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('Service worker', e); });
  }
  // Pour les tests et la page professeur à venir
  window.PCDP = { evaluer: evaluer, lireNombre: lireNombre, fmtNombre: fmtNombre, diagnostiquer: diagnostiquer, composerSession: composerSession, etat: function () { return etat; } };
})();
