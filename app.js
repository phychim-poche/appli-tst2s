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
      derniereSession: null, sessionEnCours: null, verifDuJour: ''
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
        if (c.a_venir) return null;
        return fetch(base + (c.fichier || c.id + '.json'), { cache: 'no-cache' }).then(function (r) { return r.json(); })
          .catch(function () { console.warn('Chapitre introuvable', c.id); return null; });
      }));
    });
  }
  function indexer(chaps) {
    BOITES = conf('boites');
    CHAPITRES = chaps.filter(Boolean).sort(function (a, b) { return (a.ordre || 0) - (b.ordre || 0); });
    CHAPITRES.forEach(function (ch) {
      (ch.savoirs || []).forEach(function (s, i) { SAVOIRS[s.id] = { savoir: s, chap: ch, rang: i }; });
      (ch.cartes_cours || []).forEach(function (c) { COURS[c.savoir] = c; c._chap = ch; });
      (ch.cartes || []).forEach(function (c) { ITEMS[c.id] = { item: c, type: 'carte', chap: ch }; });
      (ch.exercices || []).forEach(function (e) { ITEMS[e.id] = { item: e, type: 'exercice', chap: ch }; });
    });
    construireLiens();
  }
  // ---------------------------------------------------------------- Liens entre chapitres (galaxie)
  // Sources des liens :
  //  - automatique : un savoir d'un chapitre a pour prérequis un savoir d'un autre chapitre ;
  //  - déclarés dans index.json (ou dans le fichier du chapitre) : "liens": [{"chapitre": "id", "type": "prerequis"|"commun", "texte": "…"}]
  //    « prerequis » = le chapitre nommé est à voir AVANT celui-ci ; « commun » = notions partagées.
  // Les entrées de index.json marquées "a_venir": true apparaissent en astres pâles (pas de fichier à charger).
  var ASTRES = [];   // [{id, titre, chap (ou null si à venir), entree}]
  var LIENS = [];    // [{de, vers, type, textes:[]}] ; pour un prérequis : de = chapitre à voir avant
  function construireLiens() {
    var entrees = (PARCOURS_INFO.chapitres || []).slice();
    var parId = {};
    ASTRES = [];
    entrees.sort(function (a, b) { return (a.ordre || 0) - (b.ordre || 0); }).forEach(function (e) {
      var ch = CHAPITRES.filter(function (c) { return c.id === e.id; })[0] || null;
      if (!ch && !e.a_venir) return;
      parId[e.id] = { id: e.id, titre: (ch && ch.titre) || e.titre || e.id, chap: ch, entree: e };
      ASTRES.push(parId[e.id]);
    });
    CHAPITRES.forEach(function (ch) { // chapitres chargés sans entrée (mode ancien)
      if (!parId[ch.id]) { parId[ch.id] = { id: ch.id, titre: ch.titre, chap: ch, entree: {} }; ASTRES.push(parId[ch.id]); }
    });
    var cles = {};
    LIENS = [];
    function ajouter(de, vers, type, texte) {
      if (!parId[de] || !parId[vers] || de === vers) return;
      if (type === 'commun' && de > vers) { var t = de; de = vers; vers = t; }
      var k = type + '|' + de + '|' + vers;
      if (type === 'commun' && cles['prerequis|' + de + '|' + vers] || cles['prerequis|' + vers + '|' + de]) {
        if (type === 'commun') return;
      }
      if (!cles[k]) { cles[k] = { de: de, vers: vers, type: type, textes: [] }; LIENS.push(cles[k]); }
      if (texte && cles[k].textes.indexOf(texte) < 0) cles[k].textes.push(texte);
    }
    CHAPITRES.forEach(function (ch) {
      (ch.savoirs || []).forEach(function (s) {
        (s.prerequis || []).forEach(function (pid) {
          var src = SAVOIRS[pid];
          if (src && src.chap.id !== ch.id) ajouter(src.chap.id, ch.id, 'prerequis', src.savoir.titre);
        });
      });
    });
    ASTRES.forEach(function (a) {
      [].concat(a.entree.liens || [], (a.chap && a.chap.liens) || []).forEach(function (l) {
        var type = l.type === 'commun' ? 'commun' : 'prerequis';
        ajouter(l.chapitre, a.id, type, l.texte);
      });
    });
    // un lien « commun » doublé par un prérequis n'apporte rien
    LIENS = LIENS.filter(function (l) {
      return l.type !== 'commun' || !(cles['prerequis|' + l.de + '|' + l.vers] || cles['prerequis|' + l.vers + '|' + l.de]);
    });
  }
  function liensDe(id) {
    var r = { avant: [], apres: [], communs: [] };
    LIENS.forEach(function (l) {
      if (l.type === 'prerequis' && l.vers === id) r.avant.push({ id: l.de, textes: l.textes });
      else if (l.type === 'prerequis' && l.de === id) r.apres.push({ id: l.vers, textes: l.textes });
      else if (l.type === 'commun' && (l.de === id || l.vers === id)) r.communs.push({ id: l.de === id ? l.vers : l.de, textes: l.textes });
    });
    return r;
  }
  function astre(id) { return ASTRES.filter(function (a) { return a.id === id; })[0]; }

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
    var pool = chapId ? itemsDuChapitre(CHAPITRES.filter(function (c) { return c.id === chapId; })[0])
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
      (c.exemple ? '<p class="exemple"><span class="etiquette">Exemple</span> ' + champ(c.exemple) + '</p>' : '') +
      (c.piege ? '<p class="piege"><span class="etiquette">⚠️ Piège</span> ' + esc(c.piege) + '</p>' : '') +
      '</article>';
  }
  function nettoyer(t) { return String(t || '').replace(/\[\[|\]\]/g, ''); }
  function brancherMasques(racine) {
    $$('.masque', racine).forEach(function (b) {
      b.addEventListener('click', function () {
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
      '<div class="titre-vue"><h2>Chapitres</h2>' + (ASTRES.length > 1 ?
        '<div class="bascule-vue" role="group" aria-label="Affichage des chapitres">' +
        '<button class="btn petit" data-vue="liste" aria-pressed="' + (vueChapitres() === 'liste') + '">☰ Liste</button>' +
        '<button class="btn petit" data-vue="galaxie" aria-pressed="' + (vueChapitres() === 'galaxie') + '">✦ Galaxie</button></div>' : '') + '</div>' +
      (aDesRappels() ? '<label class="option-rappels"><input type="checkbox" id="voir-rappels"' + (rappelsVisibles() ? ' checked' : '') + '> Afficher les cours de rappel</label>' : '') +
      (vueChapitres() === 'galaxie' && ASTRES.length > 1 ? '<div id="galaxie"></div>' : listeChapitres());
    rendre(h);
    brancherBoutonsSession();
    $$('[data-vue]').forEach(function (b) {
      b.onclick = function () { etat.reglages.vueChapitres = b.getAttribute('data-vue'); sauver(); ecranAccueil(); };
    });
    if ($('#voir-rappels')) $('#voir-rappels').onchange = function () { etat.reglages.rappels = this.checked; sauver(); ecranAccueil(); };
    if ($('#galaxie')) dessinerGalaxie($('#galaxie'));
    var r = $('[data-action=reprendre]');
    if (r) r.onclick = function () { location.hash = '#/session'; };
  }
  function vueChapitres() {
    return etat.reglages.vueChapitres || conf('vue_chapitres') || 'liste';
  }
  function listeChapitres() {
    return '<ul class="liste-chapitres">' +
      CHAPITRES.filter(function (ch) { return rappelsVisibles() || !astre(ch.id) || categorie(astre(ch.id)) !== 'rappel'; }).map(function (ch) {
        var p = progressionChapitre(ch), nd = dus(itemsDuChapitre(ch)).length;
        return '<li><a href="#/chapitre/' + esc(ch.id) + '"><span class="titre">' + esc(ch.titre) + '</span>' +
          '<span class="barre-prog" aria-label="Progression ' + p + ' %"><span style="width:' + p + '%"></span></span>' +
          '<span class="sous">' + p + ' %' + (nd ? ' · ' + nd + ' à revoir' : '') + '</span></a></li>';
      }).join('') + '</ul>';
  }

  // ---------------------------------------------------------------- Galaxie des chapitres
  // Disposition simple en orbites : cours généraux au centre, cours de rappel sur l'orbite du milieu
  // (affichables ou non), cours thématiques au bord. Catégorie : champ "categorie" de l'entrée
  // de index.json (ou du fichier du chapitre) : "general", "thematique" ou "rappel".
  // Sans catégorie : général si le chapitre sert de base à d'autres sans en demander lui-même, sinon thématique.
  var COULEURS_CAT = { general: '#f2b632', rappel: '#9fb4d9', thematique: '#5fb3e6' };
  function categorie(a) {
    var c = (a.entree && a.entree.categorie) || (a.chap && a.chap.categorie);
    if (c) { c = String(c).toLowerCase().replace('é', 'e'); if (COULEURS_CAT[c]) return c; }
    var L = liensDe(a.id);
    return L.apres.length && !L.avant.length ? 'general' : 'thematique';
  }
  function rappelsVisibles() {
    var r = etat.reglages.rappels;
    return r == null ? conf('afficher_rappels') !== false : !!r;
  }
  function astresVisibles() {
    return ASTRES.filter(function (a) { return rappelsVisibles() || categorie(a) !== 'rappel'; });
  }
  function aDesRappels() { return ASTRES.some(function (a) { return categorie(a) === 'rappel'; }); }
  var ORBITES_BASE = { general: [48, 62], rappel: [92, 125], thematique: [140, 215] }; // demi-axes (largeur, hauteur)
  var ORBITES = ORBITES_BASE;
  function placerAstres(liste) {
    var pos = {};
    // sans cours général, les rappels prennent le centre
    var sansGeneral = !liste.some(function (a) { return categorie(a) === 'general'; });
    ORBITES = { general: ORBITES_BASE.general, rappel: sansGeneral ? ORBITES_BASE.general : ORBITES_BASE.rappel, thematique: ORBITES_BASE.thematique };
    function angleMoyen(a) { // direction moyenne des astres déjà placés auxquels il est relié
      var sx = 0, sy = 0;
      LIENS.forEach(function (l) {
        var autre = l.de === a.id ? l.vers : l.vers === a.id ? l.de : null;
        if (autre && pos[autre] && (pos[autre].x || pos[autre].y)) { sx += pos[autre].x; sy += pos[autre].y; }
      });
      return sx || sy ? Math.atan2(sy, sx) : null;
    }
    ['general', 'rappel', 'thematique'].forEach(function (cat, c) {
      var groupe = liste.filter(function (a) { return categorie(a) === cat; });
      var n = groupe.length; if (!n) return;
      var o = ORBITES[cat];
      if (n === 1 && (cat === 'general' || ORBITES[cat] === ORBITES_BASE.general)) { pos[groupe[0].id] = { x: 0, y: 0 }; return; }
      var pas = 2 * Math.PI / n;
      // angle souhaité (près des astres liés), puis répartition régulière dans cet ordre
      var voulu = groupe.map(function (a, i) {
        var m = angleMoyen(a); return { a: a, t: m == null ? -Math.PI / 2 + i * pas + c * 0.5 : m };
      }).sort(function (u, v) { return u.t - v.t; });
      var sx = 0, sy = 0;
      voulu.forEach(function (v, i) { sx += Math.cos(v.t - i * pas); sy += Math.sin(v.t - i * pas); });
      var depart = Math.atan2(sy, sx);
      voulu.forEach(function (v, i) {
        var t = depart + i * pas;
        pos[v.a.id] = { x: Math.cos(t) * o[0], y: Math.sin(t) * o[1] };
      });
    });
    // écarter les astres dont les boîtes (astre + nom) se chevauchent
    var boite = {};
    liste.forEach(function (a) {
      var r = rayonAstre(a), l = couper(a.titre, 18), lw = Math.max.apply(null, l.map(function (t) { return t.length; })) * 6.2;
      boite[a.id] = { dx: Math.max(r + 8, lw / 2 + 3), haut: r + 8, bas: r + 20 + l.length * 12 + (a.chap ? 0 : 12) };
    });
    for (var k = 0; k < 200; k++) {
      var bouge = false;
      liste.forEach(function (a, i) {
        liste.slice(i + 1).forEach(function (b) {
          var A = pos[a.id], B = pos[b.id], ba = boite[a.id], bb = boite[b.id];
          var ox = ba.dx + bb.dx - Math.abs(A.x - B.x);
          var oy = A.y < B.y ? (A.y + ba.bas) - (B.y - bb.haut) : (B.y + bb.bas) - (A.y - ba.haut);
          if (ox <= 0 || oy <= 0) return;
          bouge = true;
          if (ox * 1.4 < oy) { var sx = A.x < B.x ? -1 : 1; A.x += sx * (ox / 2 + 1); B.x -= sx * (ox / 2 + 1); }
          else { var sy = A.y < B.y ? -1 : 1; A.y += sy * (oy / 2 + 1); B.y -= sy * (oy / 2 + 1); }
        });
      });
      if (!bouge) break;
    }
    return pos;
  }
  // Mouvement décoratif : les astres flottent, des comètes suivent les flèches principales.
  // Rien ne bouge si l'appareil demande de réduire les animations.
  function animerGalaxie(zone, pos, info, bord) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var svg = $('svg', zone); if (!svg || !window.requestAnimationFrame) return;
    var base = {}, phase = {};
    Object.keys(pos).forEach(function (id, i) { base[id] = { x: pos[id].x, y: pos[id].y }; phase[id] = hash(id) % 628 / 100; });
    var groupes = $$('.astre', zone), chemins = $$('.lien', zone), cometes = [];
    chemins.forEach(function (c, i) {
      if (c.classList.contains('secondaire') || !c.classList.contains('lien-prerequis')) return;
      var k = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      k.setAttribute('r', '2.2'); k.setAttribute('class', 'comete');
      c.parentNode.insertBefore(k, groupes[0]);
      cometes.push({ el: k, chemin: c, decal: (i * 0.37) % 1 });
    });
    var t0 = null;
    function image(t) {
      if (!document.body.contains(svg)) return; // écran quitté : on arrête
      if (t0 == null) t0 = t;
      var s = (t - t0) / 1000;
      Object.keys(base).forEach(function (id) {
        var f = phase[id];
        pos[id].x = base[id].x + Math.sin(s * 0.55 + f) * 3.2;
        pos[id].y = base[id].y + Math.cos(s * 0.43 + f * 1.3) * 3.2;
      });
      groupes.forEach(function (g) {
        var P = pos[g.getAttribute('data-astre')];
        g.setAttribute('transform', 'translate(' + P.x.toFixed(2) + ' ' + P.y.toFixed(2) + ')');
      });
      chemins.forEach(function (c) {
        var de = c.getAttribute('data-de'), vers = c.getAttribute('data-vers'), pre = c.classList.contains('lien-prerequis');
        var a = bord(de, vers, 4), b = bord(vers, de, pre ? 8 : 4);
        c.setAttribute('d', 'M' + a.x.toFixed(2) + ' ' + a.y.toFixed(2) + ' L' + b.x.toFixed(2) + ' ' + b.y.toFixed(2));
      });
      cometes.forEach(function (k) {
        var u = (s / 3.5 + k.decal) % 1, L = k.chemin.getTotalLength(), P = k.chemin.getPointAtLength(u * L);
        k.el.setAttribute('cx', P.x.toFixed(2)); k.el.setAttribute('cy', P.y.toFixed(2));
        k.el.style.opacity = (Math.sin(u * Math.PI) * (k.chemin.classList.contains('eteint') ? 0.15 : 0.9)).toFixed(2);
      });
      requestAnimationFrame(image);
    }
    requestAnimationFrame(image);
  }
  function rayonAstre(a) {
    var base = categorie(a) === 'rappel' ? 9 : categorie(a) === 'general' ? 15 : 12;
    return base + 2.5 * Math.sqrt(a.chap ? (a.chap.savoirs || []).length : 2);
  }
  function couper(t, n) { // découpe un titre en lignes courtes
    var mots = String(t).split(' '), lignes = [''];
    mots.forEach(function (m) {
      var l = lignes[lignes.length - 1];
      if (l && (l + ' ' + m).length > n) lignes.push(m); else lignes[lignes.length - 1] = l ? l + ' ' + m : m;
    });
    return lignes.slice(0, 3);
  }
  function dessinerGalaxie(zone) {
    var liste = astresVisibles(), visibles = {};
    liste.forEach(function (a) { visibles[a.id] = 1; });
    var pos = placerAstres(liste), rnd = aleaGraine(hash(PARCOURS || 'galaxie'));
    var info = {};
    liste.forEach(function (a) {
      info[a.id] = {
        r: rayonAstre(a), coul: COULEURS_CAT[categorie(a)],
        p: a.chap ? progressionChapitre(a.chap) : 0, nd: a.chap ? dus(itemsDuChapitre(a.chap)).length : 0
      };
    });
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    liste.forEach(function (a) {
      var P = pos[a.id], r = info[a.id].r;
      x0 = Math.min(x0, P.x - r - 40); x1 = Math.max(x1, P.x + r + 40);
      y0 = Math.min(y0, P.y - r - 12); y1 = Math.max(y1, P.y + r + 50);
    });
    ['rappel', 'thematique'].forEach(function (cat) { // garder les orbites entières dans le cadre
      if (!liste.some(function (a) { return categorie(a) === cat; }) || ORBITES[cat] === ORBITES_BASE.general) return;
      x0 = Math.min(x0, -ORBITES[cat][0] - 6); x1 = Math.max(x1, ORBITES[cat][0] + 6);
      y0 = Math.min(y0, -ORBITES[cat][1] - 6); y1 = Math.max(y1, ORBITES[cat][1] + 6);
    });
    var w = x1 - x0, hgt = y1 - y0;
    if (w < 320) { x0 -= (320 - w) / 2; w = 320; }
    if (hgt < 260) { y0 -= (260 - hgt) / 2; hgt = 260; }
    var fond = '';
    for (var e = 0; e < 30; e++) {
      fond += '<circle class="etoile" cx="' + (x0 + rnd() * w).toFixed(1) + '" cy="' + (y0 + rnd() * hgt).toFixed(1) + '" r="' + (0.5 + rnd() * 0.8).toFixed(2) + '" style="animation-delay:-' + (rnd() * 5).toFixed(2) + 's"/>';
    }
    ['rappel', 'thematique'].forEach(function (cat) { // orbites en fond
      if (liste.some(function (a) { return categorie(a) === cat; }) && ORBITES[cat] !== ORBITES_BASE.general)
        fond += '<ellipse class="orbite" rx="' + ORBITES[cat][0] + '" ry="' + ORBITES[cat][1] + '"/>';
    });
    function bord(a, b, marge) { // point sur le bord de l'astre a, en direction de b
      var A = pos[a], B = pos[b], dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy) || 1, r = info[a].r + marge;
      return { x: A.x + dx / d * r, y: A.y + dy / d * r };
    }
    var traits = LIENS.filter(function (l) { return visibles[l.de] && visibles[l.vers]; }).map(function (l) {
      var a = bord(l.de, l.vers, 4), b = bord(l.vers, l.de, l.type === 'prerequis' ? 8 : 4);
      var principal = l.type === 'prerequis' && categorie(astre(l.de)) !== 'thematique';
      return '<path class="lien lien-' + l.type + (principal ? '' : ' secondaire') + '" data-de="' + esc(l.de) + '" data-vers="' + esc(l.vers) + '" d="M' + a.x.toFixed(1) + ' ' + a.y.toFixed(1) +
        ' L' + b.x.toFixed(1) + ' ' + b.y.toFixed(1) + '"' + (l.type === 'prerequis' ? ' marker-end="url(#fleche)"' : '') + '><title>' +
        esc(astre(l.de).titre + (l.type === 'prerequis' ? ' → ' : ' ↔ ') + astre(l.vers).titre + (l.textes.length ? ' : ' + l.textes.join(', ') : '')) + '</title></path>';
    }).join('');
    var astres = liste.map(function (a) {
      var P = pos[a.id], I = info[a.id], circ = 2 * Math.PI * (I.r + 3.5), cat = categorie(a);
      var lignes = couper(a.titre, 18);
      return '<g class="astre cat-' + cat + (a.chap ? '' : ' a-venir') + '" data-astre="' + esc(a.id) + '" tabindex="0" role="button" aria-label="' +
        esc(a.titre + (a.chap ? ', progression ' + I.p + ' %' + (I.nd ? ', ' + I.nd + ' à revoir' : '') : ', bientôt')) + '" transform="translate(' + P.x.toFixed(1) + ' ' + P.y.toFixed(1) + ')">' +
        (a.chap && I.p ? '<circle class="anneau-prog" r="' + (I.r + 3.5).toFixed(1) + '" stroke-dasharray="' + (circ * I.p / 100).toFixed(1) + ' ' + circ.toFixed(1) + '" transform="rotate(-90)"/>' : '') +
        '<circle class="corps" r="' + I.r.toFixed(1) + '" fill="' + (a.chap ? I.coul : 'none') + '" stroke="' + I.coul + '"/>' +
        '<text class="nom" y="' + (I.r + 16).toFixed(1) + '">' + lignes.map(function (t, k) {
          return '<tspan x="0" dy="' + (k ? 12 : 0) + '">' + esc(t) + '</tspan>';
        }).join('') + (a.chap ? '' : '<tspan x="0" dy="12" class="bientot">bientôt</tspan>') + '</text></g>';
    }).join('');
    var cats = {}; liste.forEach(function (a) { cats[categorie(a)] = 1; });
    var noms = { general: 'cours généraux', rappel: 'rappels', thematique: 'cours thématiques' };
    zone.innerHTML = '<div class="galaxie">' +
      '<svg viewBox="' + [x0, y0, w, hgt].map(function (v) { return v.toFixed(1); }).join(' ') + '" role="group" aria-label="Galaxie des chapitres : cours généraux au centre, cours thématiques au bord. Touche un astre pour voir ses liens.">' +
      '<defs><marker id="fleche" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
      '<path d="M0 0 L10 5 L0 10 z" class="pointe"/></marker></defs>' +
      fond + traits + astres + '</svg>' +
      '<p class="legende">' + ['general', 'rappel', 'thematique'].filter(function (c) { return cats[c]; }).map(function (c) {
        return '<span class="pastille-cat" style="background:' + COULEURS_CAT[c] + '"></span> ' + noms[c];
      }).join(' · ') + '<br><span class="l-prerequis"></span> à voir avant · <span class="l-commun"></span> notions communes<br><small>Touche un astre pour voir tous ses liens.</small></p></div>' +
      '<div id="fiche-astre" class="fiche-astre" aria-live="polite"><p class="note">Touche un astre pour voir ses liens avec les autres chapitres.</p></div>';
    animerGalaxie(zone, pos, info, bord);
    function choisir(id) {
      var a = astre(id), L = liensDe(id), voisins = {};
      ['avant', 'apres', 'communs'].forEach(function (k) { L[k] = L[k].filter(function (v) { return visibles[v.id]; }); });
      voisins[id] = 1;
      L.avant.concat(L.apres, L.communs).forEach(function (v) { voisins[v.id] = 1; });
      $$('.astre', zone).forEach(function (g) {
        var k = g.getAttribute('data-astre');
        g.classList.toggle('choisi', k === id); g.classList.toggle('eteint', !voisins[k]);
      });
      $$('.lien', zone).forEach(function (p) {
        var actif = p.getAttribute('data-de') === id || p.getAttribute('data-vers') === id;
        p.classList.toggle('actif', actif); p.classList.toggle('eteint', !actif);
      });
      function ligne(titre, liste) {
        if (!liste.length) return '';
        return '<p class="partie">' + titre + '</p><ul class="points">' + liste.map(function (v) {
          var b = astre(v.id);
          return '<li><button class="lien-point" data-aller="' + esc(v.id) + '"><span>' + esc(b.titre) +
            (v.textes.length ? '<small class="note"> · ' + esc(v.textes.join(', ')) + '</small>' : '') + '</span>' +
            '<span aria-hidden="true">✦</span></button></li>';
        }).join('') + '</ul>';
      }
      var I = info[id];
      $('#fiche-astre').innerHTML = '<h3>' + esc(a.titre) + '</h3>' +
        (a.chap ? '<span class="barre-prog"><span style="width:' + I.p + '%"></span></span><p class="note">' + I.p + ' %' + (I.nd ? ' · ' + I.nd + ' à revoir' : '') + '</p>'
          : '<p class="note">Ce chapitre arrive bientôt.</p>') +
        ligne('À voir avant', L.avant) + ligne('Ouvre la voie à', L.apres) + ligne('Notions communes avec', L.communs) +
        (L.avant.length + L.apres.length + L.communs.length ? '' : '<p class="note">Aucun lien déclaré pour ce chapitre.</p>') +
        (a.chap ? '<a class="btn large" href="#/chapitre/' + esc(id) + '">Ouvrir le chapitre</a>' : '');
      $$('[data-aller]', $('#fiche-astre')).forEach(function (b) { b.onclick = function () { choisir(b.getAttribute('data-aller')); }; });
    }
    $$('.astre', zone).forEach(function (g) {
      g.addEventListener('click', function () { choisir(g.getAttribute('data-astre')); });
      g.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choisir(g.getAttribute('data-astre')); }
      });
    });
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
      '<h1>' + esc(ch.titre) + '</h1>' +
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
      '<h2>S\'entraîner sur ce chapitre</h2>' + boutonsSession(ch.id) + chapitresLies(ch.id);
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

  function chapitresLies(id) {
    var L = liensDe(id);
    function bloc(titre, liste) {
      return liste.map(function (v) {
        var b = astre(v.id);
        return '<li>' + (b.chap ? '<a class="lien-point" href="#/chapitre/' + esc(v.id) + '">' : '<span class="lien-point">') +
          '<span><small class="etiquette">' + titre + '</small> ' + esc(b.titre) + (v.textes.length ? '<small class="note"> · ' + esc(v.textes.join(', ')) + '</small>' : '') +
          '</span>' + (b.chap ? '</a>' : '<small class="note">bientôt</small></span>') + '</li>';
      }).join('');
    }
    var h = bloc('Avant', L.avant) + bloc('Ensuite', L.apres) + bloc('En commun', L.communs);
    return h ? '<h2>Chapitres liés</h2><ul class="points">' + h + '</ul>' : '';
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
    rendre(entete + '<section class="question flash"><p class="enonce">' + esc(c.recto) + voixBouton(c.recto) + '</p>' +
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
    etat.sessionEnCours = null; sauver();
    var reste = dus(Object.keys(ITEMS)).length;
    rendre('<section class="fin"><p class="gros-emoji">🎯</p><h1>Objectif du jour atteint</h1>' +
      '<p>' + s.bonnes + ' réussite' + (s.bonnes > 1 ? 's' : '') + ' sur ' + s.faites + ' questions.</p>' +
      '<p>Série : ' + etat.serie.jours + ' jour' + (etat.serie.jours > 1 ? 's' : '') + ' · ' + etat.score + ' points de progrès</p>' +
      (reste ? '<p class="note">Encore ' + reste + ' carte' + (reste > 1 ? 's' : '') + ' à revoir aujourd\'hui, si tu as le temps.</p>' : '<p class="note">Tout est à jour. À demain !</p>') +
      '<a class="btn large" href="' + (s.chap ? '#/chapitre/' + esc(s.chap) : '#/') + '">Terminer</a></section>');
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
      '<p class="note">Le bilan détaillé (compétences, code de la semaine) arrive dans une prochaine version.</p>';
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
      '<h2>Ma clé élève</h2><p class="note">Donnée par ton professeur (par exemple K7M-4QX). Elle sert à tirer tes valeurs d\'exercices. Facultative pour l\'instant.</p>' +
      '<div class="saisie"><input id="cle" value="' + esc(etat.cle) + '" autocapitalize="characters" autocomplete="off" placeholder="XXX-XXX"><button class="btn" id="cle-ok">Enregistrer</button></div>' +
      '<h2>Données</h2><p class="note">Tout reste sur cet appareil. Installe l\'appli sur l\'écran d\'accueil pour éviter que le navigateur n\'efface ta progression.</p>' +
      '<button class="btn rouge" id="effacer">Effacer ma progression</button>');
    $$('[data-reglage]').forEach(function (c) {
      c.onchange = function () { r[c.getAttribute('data-reglage')] = c.checked; sauver(); appliquerReglages(); };
    });
    $('#qcm').onchange = function () { r.qcmChoix = +this.value; sauver(); };
    $('#cle-ok').onclick = function () {
      var v = $('#cle').value.trim().toUpperCase();
      if (v && !/^[A-Z0-9]{3}-?[A-Z0-9]{3,4}$/.test(v)) { alerteDouce('Format attendu : 3 caractères, un tiret, 3 caractères.'); return; }
      etat.cle = v; sauver(); alerteDouce('Clé enregistrée.');
    };
    $('#effacer').onclick = function () {
      if (confirm('Effacer toute ta progression sur cet appareil ?')) {
        var garde = { cle: etat.cle, reglages: etat.reglages }; etat = etatVide(); etat.cle = garde.cle; etat.reglages = garde.reglages;
        sauver(); alerteDouce('Progression effacée.');
      }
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
    else ecranAccueil();
    $('#app').focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- Démarrage
  charger(); appliquerReglages();
  chargerChapitres().then(function (chaps) {
    indexer(chaps);
    window.addEventListener('hashchange', router);
    router();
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
