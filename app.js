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
    tolerance: 0.02,                        // écart relatif accepté sur une réponse numérique
    // Vacances scolaires (premier et dernier jour sans cours), zone C 2026-2027, calendrier officiel.
    // Pendant ces jours, Ato ne s'abîme pas : pas d'atchoum, pas d'électron qui file, jauge 🔥 gelée.
    // À remplacer chaque année (ou par parcours dans index.json : "reglages": {"vacances": [...]}).
    vacances: [['2026-10-17', '2026-11-01'], ['2026-12-19', '2027-01-03'], ['2027-02-06', '2027-02-21'],
               ['2027-04-03', '2027-04-18'], ['2027-07-03', '2027-08-31']]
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
  function enVacances(j) {
    var v = conf('vacances') || [];
    return v.some(function (p) { return p && j >= p[0] && j <= p[1]; });
  }
  function ecartActif(a, b) { // comme ecartJours, sans compter les jours de vacances (pour Ato)
    var n = 0, t = a, tours = 0;
    while (t < b && tours++ < 800) { t = ajouterJours(t, 1); if (!enVacances(t)) n++; }
    return n;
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
      reglages: { grandTexte: false, interligne: false, voix: false, qcmChoix: 4, compagnon: true },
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
        if (c.a_venir) return null;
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
    if (compagnonActif()) comp();
    var t = suivi(id), j = aujourdhui(), avant = t.b;
    t.n++; t.last = j; t.dernierOk = !!reussi;
    // Révision anticipée (item pas encore dû, ou repris dans la même session après une erreur) :
    // la réussite compte, mais la carte ne monte pas de boîte. Sinon 5 sessions le même soir
    // feraient passer une carte de J+1 à J+60 (et donneraient étoiles et points trop vite).
    var anticipe = avant >= 0 && t.due && t.due > j;
    if (reussi) {
      t.ok++;
      if (!anticipe) {
        t.b = Math.min(t.b + 1, BOITES.length - 1);
        if (t.b > avant) etat.score += POINTS_BOITE;
        if (t.b === 4 && avant === 3) etat.score += BONUS_J30;
      }
    } else {
      t.err++; t.b = 0;
      if (codeErreur && codeErreur !== 'faux') etat.erreurs[codeErreur] = (etat.erreurs[codeErreur] || 0) + 1;
    }
    if (!(reussi && anticipe)) t.due = ajouterJours(j, BOITES[t.b]);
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
    var h = carteCompagnon() + '<section class="stats">' +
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
    $$('details.groupe').forEach(function (d) {
      d.addEventListener('toggle', function () { groupesOuverts[d.getAttribute('data-groupe')] = d.open; });
    });
    var r = $('[data-action=reprendre]');
    if (r) r.onclick = function () { location.hash = '#/session'; };
  }
  function vueChapitres() {
    return etat.reglages.vueChapitres || conf('vue_chapitres') || 'liste';
  }
  // ---------------------------------------------------------------- Galaxie des chapitres
  // Couleur des astres selon la catégorie (la position vient des liens, voir placerAstres) ; ancien commentaire :
  // cours généraux, cours de rappel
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
  // Placement : cours généraux au centre (le plus relié au cœur), rappels, puis thématiques au bord ;
  // dans chaque orbite, les astres se rangent près de ceux auxquels ils sont reliés. Calcul instantané.
  var ANNEAUX = [];   // demi-axes [largeur, hauteur] de chaque orbite dessinée
  function rayonsAnneau(k) { return [80 * k + 10, 100 * k + 15]; }
  function placerAstres(liste) {
    var pos = {}, ids = {}, voisins = {};
    liste.forEach(function (a) { ids[a.id] = 1; voisins[a.id] = []; });
    LIENS.forEach(function (l) {
      if (ids[l.de] && ids[l.vers] && voisins[l.de].indexOf(l.vers) < 0) { voisins[l.de].push(l.vers); voisins[l.vers].push(l.de); }
    });
    var rang = {}; liste.forEach(function (a, i) { rang[a.id] = i; }); // ordre de l'année (ordre de index.json)
    // Orbites par catégorie : cours généraux au centre, rappels ensuite, thématiques au bord.
    // Au cœur : le cours général qui a le plus de liens (à égalité : celui qui sert de base au plus
    // de chapitres, puis le plus tôt dans l'année). Dans chaque orbite, l'ordre suit les liens.
    function base(id) { return LIENS.filter(function (l) { return l.de === id && l.type === 'prerequis' && ids[l.vers]; }).length; }
    function parLiens(u, v) { return voisins[v.id].length - voisins[u.id].length || base(v.id) - base(u.id) || rang[u.id] - rang[v.id]; }
    var generaux = liste.filter(function (a) { return categorie(a) === 'general'; }).sort(parLiens);
    var centre = (generaux.length ? generaux : liste.slice().sort(parLiens))[0];
    var dist = {}, k = 0, maxD = 0;
    if (centre) { dist[centre.id] = 0; pos[centre.id] = { x: 0, y: 0 }; }
    ['general', 'rappel', 'thematique'].forEach(function (cat) {
      var g = liste.filter(function (a) { return categorie(a) === cat && a !== centre; });
      if (!g.length) return;
      k++; g.forEach(function (a) { dist[a.id] = k; }); maxD = k;
    });
    maxD = Math.max(0, maxD - 1); // la boucle ci-dessous va jusqu'à maxD + 1
    function angleMoyen(a) { // direction moyenne des astres déjà placés auxquels il est relié
      var sx = 0, sy = 0;
      voisins[a.id].forEach(function (o) { if (pos[o] && (pos[o].x || pos[o].y)) { sx += pos[o].x; sy += pos[o].y; } });
      return sx || sy ? Math.atan2(sy, sx) : null;
    }
    ANNEAUX = [];
    for (var k = 1; k <= maxD + 1; k++) {
      var groupe = liste.filter(function (a) { return dist[a.id] === k; });
      var n = groupe.length; if (!n) continue;
      var o = rayonsAnneau(ANNEAUX.length + 1); ANNEAUX.push(o);
      var pas = 2 * Math.PI / n;
      // angle souhaité (près des astres liés déjà placés, sinon ordre de l'année), puis répartition régulière
      var voulu = groupe.map(function (a, i) {
        var m = angleMoyen(a); return { a: a, t: m == null ? -Math.PI / 2 + i * pas + k * 0.5 : m };
      }).sort(function (u, v) { return u.t - v.t; });
      var sx = 0, sy = 0;
      voulu.forEach(function (v, i) { sx += Math.cos(v.t - i * pas); sy += Math.sin(v.t - i * pas); });
      var depart = Math.atan2(sy, sx);
      voulu.forEach(function (v, i) {
        var t = depart + i * pas;
        pos[v.a.id] = { x: Math.cos(t) * o[0], y: Math.sin(t) * o[1] };
      });
    }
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
    return lignes.slice(0, 4);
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
    ANNEAUX.forEach(function (o) { // garder les orbites entières dans le cadre
      x0 = Math.min(x0, -o[0] - 6); x1 = Math.max(x1, o[0] + 6);
      y0 = Math.min(y0, -o[1] - 6); y1 = Math.max(y1, o[1] + 6);
    });
    var w = x1 - x0, hgt = y1 - y0;
    if (w < 320) { x0 -= (320 - w) / 2; w = 320; }
    if (hgt < 260) { y0 -= (260 - hgt) / 2; hgt = 260; }
    var fond = '';
    for (var e = 0; e < 30; e++) {
      fond += '<circle class="etoile" cx="' + (x0 + rnd() * w).toFixed(1) + '" cy="' + (y0 + rnd() * hgt).toFixed(1) + '" r="' + (0.5 + rnd() * 0.8).toFixed(2) + '" style="animation-delay:-' + (rnd() * 5).toFixed(2) + 's"/>';
    }
    ANNEAUX.forEach(function (o) { // orbites en fond
      fond += '<ellipse class="orbite" rx="' + o[0] + '" ry="' + o[1] + '"/>';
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
  function ligneChapitre(ch, titre) {
    var p = progressionChapitre(ch), nd = dus(itemsDuChapitre(ch)).length;
    return '<li><a href="#/chapitre/' + esc(ch.id) + '"><span class="titre">' + esc(titre) + '</span>' +
      '<span class="barre-prog" aria-label="Progression ' + p + ' %"><span style="width:' + p + '%"></span></span>' +
      '<span class="sous">' + p + ' % ' + etoilesTexte(etoilesChapitre(ch)) + (nd ? ' · ' + nd + ' à revoir' : '') + '</span></a></li>';
  }
  function chapitreVisible(ch) { return rappelsVisibles() || !astre(ch.id) || categorie(astre(ch.id)) !== 'rappel'; }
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
    CHAPITRES.filter(function (ch) { return !ch._groupe && chapitreVisible(ch); }).forEach(function (ch) {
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
      '<p class="note">' + progressionChapitre(ch) + ' % ' + etoilesTexte(etoilesChapitre(ch)) + '</p>' +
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
    rendre('<section class="fin">' + (compagnonActif() ? '' : '<p class="gros-emoji">🎯</p>') + '<h1>Objectif du jour atteint</h1>' +
      '<p>' + s.bonnes + ' réussite' + (s.bonnes > 1 ? 's' : '') + ' sur ' + s.faites + ' questions.</p>' +
      '<p>Série : ' + etat.serie.jours + ' jour' + (etat.serie.jours > 1 ? 's' : '') + ' · ' + etat.score + ' points de progrès</p>' +
      blocCompagnonFin() +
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

  // ---------------------------------------------------------------- Étoiles des chapitres
  // 3 étoiles par chapitre, en plus du % :
  //  ★ chaque question du chapitre réussie au moins une fois ;
  //  ★★ chaque question tenue à J+7 (réussie au rappel J+3) ;
  //  ★★★ chaque question tenue à J+30 (réussie au rappel J+15) : chapitre maîtrisé.
  function etoilesChapitre(ch) {
    var ids = itemsDuChapitre(ch); if (!ids.length) return 0;
    function tous(f) { return ids.every(function (id) { var t = etat.items[id]; return t && f(t); }); }
    if (!tous(function (t) { return t.ok > 0; })) return 0;
    if (!tous(function (t) { return t.b >= 2; })) return 1;
    if (!tous(function (t) { return t.b >= 4; })) return 2;
    return 3;
  }
  function etoilesTexte(n, total) {
    var s = ''; for (var i = 0; i < (total || 3); i++) s += i < n ? '★' : '☆';
    return '<span class="etoiles" aria-label="' + n + ' étoile' + (n > 1 ? 's' : '') + ' sur ' + (total || 3) + '">' + s + '</span>';
  }
  function totalEtoiles() { return CHAPITRES.reduce(function (s, ch) { return s + etoilesChapitre(ch); }, 0); }

  // ---------------------------------------------------------------- Compagnon : Ato, petit atome à équilibrer
  // - Chaque étoile apporte un NEUTRON (comme dans les vraies étoiles) : le noyau devient trop lourd ☢️.
  // - Les GEMMES (chaque session terminée, × le multiplicateur de la jauge 🔥) servent à :
  //   la jauge monte d'un cran par jour révisé (7 au plus) et descend d'un cran par jour manqué.
  //   transformer un neutron en PROTON (1 💎) : Z + 1, Ato passe à l'élément suivant du tableau périodique ;
  //   lui donner un ÉLECTRON (1 💎) : tant qu'il en manque, c'est un ion positif. Neutre, il est content.
  // - Neutron non transformé pendant 7 jours : « atchoum », le noyau le rejette. Il reviendra avec la prochaine étoile.
  // - Sans révision, à partir du 3e jour, un électron s'échappe par jour (3 au plus). Il ne disparaît jamais.
  // - Accessoires : un par chapitre terminé (1re étoile), plus des bonus.
  //   Un chapitre peut choisir le sien : "accessoire": "<id>" dans son entrée de index.json.
  // - Le parcours peut le désactiver : "reglages": {"compagnon": false}. L'élève peut le masquer dans ⚙️.
  var GEMMES_SESSION = 2, Z_MAX = 86, // jusqu'au radon : de quoi tenir environ 28 chapitres à 3 étoiles
    // jauge 🔥 : +1 par jour révisé (JAUGE_MAX au plus), −PERTE_JAUGE par jour manqué ; [crans minimum, multiplicateur]
    JAUGE_MAX = 7, PERTE_JAUGE = 1, MULTIPLICATEURS = [[0, 1], [2, 2], [4, 3], [7, 4]], JOURS_AVANT_ATCHOUM = 7;
  // nombre de masse de l'isotope le plus courant (noyau stable)
  var MASSE = [0, 1, 4, 7, 9, 11, 12, 14, 16, 19, 20, 23, 24, 27, 28, 31, 32, 35, 40, 39, 40, 45, 48, 51, 52, 55, 56, 59, 58, 63, 64, 69, 74, 75, 80, 79, 84,
    85, 88, 89, 90, 93, 98, 98, 102, 103, 106, 107, 114, 115, 120, 121, 130, 127, 132, 133, 138, 139, 140, 141, 142, 145, 152, 153, 158, 159, 164, 165, 166, 169, 174, 175,
    180, 181, 184, 187, 192, 193, 195, 197, 202, 205, 208, 209, 209, 210, 222];
  var FAMILLES = {
    nm: ['Non-métal', '#7fd08f'], gn: ['Gaz noble', '#b99cf0'], al: ['Métal alcalin', '#f59a7a'],
    at: ['Alcalino-terreux', '#f7c177'], mt: ['Métal de transition', '#9dc3e8'], mp: ['Métal pauvre', '#b9c4d0'],
    md: ['Métalloïde', '#d3c48a'], ha: ['Halogène', '#f2d24c'], la: ['Lanthanide (terre rare)', '#e8a6c8']
  };
  // [symbole, nom, famille, anecdote]
  var ELEMENTS = [null,
    ['H', 'Hydrogène', 'nm', 'L\'élément le plus abondant de l\'Univers : les étoiles en sont faites.'],
    ['He', 'Hélium', 'gn', 'Sa couche 1s est pleine (1s²) : il ne réagit avec personne. Plus léger que l\'air, il fait voler les ballons.'],
    ['Li', 'Lithium', 'al', 'Le métal des batteries de téléphone.'],
    ['Be', 'Béryllium', 'at', 'On le trouve dans l\'émeraude.'],
    ['B', 'Bore', 'md', 'Le verre « Pyrex » de la verrerie de labo en contient.'],
    ['C', 'Carbone', 'nm', 'Le squelette de toutes les molécules du vivant, comme les acides aminés.'],
    ['N', 'Azote', 'nm', '78 % de l\'air. On le retrouve dans le groupe amine des acides aminés.'],
    ['O', 'Oxygène', 'nm', '21 % de l\'air, indispensable à la respiration cellulaire.'],
    ['F', 'Fluor', 'ha', 'Les ions fluorure du dentifrice renforcent l\'émail des dents.'],
    ['Ne', 'Néon', 'gn', 'Couche L pleine : très stable. Il colore en rouge-orangé les enseignes lumineuses.'],
    ['Na', 'Sodium', 'al', 'Avec le chlore, il forme le sel de table. L\'ion Na⁺ fait fonctionner les nerfs.'],
    ['Mg', 'Magnésium', 'at', 'Au cœur de la chlorophylle des plantes.'],
    ['Al', 'Aluminium', 'mp', 'Le métal des canettes et du papier alu.'],
    ['Si', 'Silicium', 'md', 'Le sable en est fait, et les puces électroniques aussi.'],
    ['P', 'Phosphore', 'nm', 'Dans l\'ADN et dans l\'ATP, la molécule d\'énergie des cellules.'],
    ['S', 'Soufre', 'nm', 'Il crée des ponts disulfure entre les cystéines des protéines.'],
    ['Cl', 'Chlore', 'ha', 'Il désinfecte l\'eau des piscines. L\'ion Cl⁻ est dans le sel.'],
    ['Ar', 'Argon', 'gn', 'Le gaz noble le plus abondant de l\'air (près de 1 %).'],
    ['K', 'Potassium', 'al', 'La banane en contient beaucoup. L\'ion K⁺ aide le cœur à battre.'],
    ['Ca', 'Calcium', 'at', 'Il rend solides les os et les dents.'],
    ['Sc', 'Scandium', 'mt', 'Allié à l\'aluminium, il allège les cadres de vélo.'],
    ['Ti', 'Titane', 'mt', 'Léger et solide : on en fait des prothèses de hanche.'],
    ['V', 'Vanadium', 'mt', 'Il durcit l\'acier des outils.'],
    ['Cr', 'Chrome', 'mt', 'Il fait briller les robinets et donne sa couleur rouge au rubis.'],
    ['Mn', 'Manganèse', 'mt', 'Présent dans les piles alcalines.'],
    ['Fe', 'Fer', 'mt', 'Au centre de l\'hémoglobine, qui transporte le dioxygène dans le sang.'],
    ['Co', 'Cobalt', 'mt', 'Au cœur de la vitamine B12.'],
    ['Ni', 'Nickel', 'mt', 'Dans les pièces de 1 et 2 euros.'],
    ['Cu', 'Cuivre', 'mt', 'Très bon conducteur : on en fait les fils électriques.'],
    ['Zn', 'Zinc', 'mt', 'Il protège l\'acier de la rouille (acier galvanisé).'],
    ['Ga', 'Gallium', 'mp', 'Il fond dans la main : il devient liquide vers 30 °C.'],
    ['Ge', 'Germanium', 'md', 'Utilisé dans les fibres optiques.'],
    ['As', 'Arsenic', 'md', 'Le poison préféré des vieux romans policiers.'],
    ['Se', 'Sélénium', 'nm', 'Un oligo-élément indispensable, en toute petite quantité.'],
    ['Br', 'Brome', 'ha', 'L\'un des deux seuls éléments liquides à température ambiante.'],
    ['Kr', 'Krypton', 'gn', 'Gaz noble des flashs photo. Sa couche externe est pleine !'],
    ['Rb', 'Rubidium', 'al', 'Il s\'enflamme tout seul à l\'air. On en met dans certaines horloges atomiques.'],
    ['Sr', 'Strontium', 'at', 'C\'est lui qui donne le rouge des feux d\'artifice.'],
    ['Y', 'Yttrium', 'mt', 'Nommé d\'après Ytterby, un village suédois qui a donné son nom à 4 éléments !'],
    ['Zr', 'Zirconium', 'mt', 'Le zircon imite le diamant dans les bijoux bon marché.'],
    ['Nb', 'Niobium', 'mt', 'Les aimants supraconducteurs des IRM en contiennent.'],
    ['Mo', 'Molybdène', 'mt', 'Indispensable à certaines enzymes, en toute petite quantité.'],
    ['Tc', 'Technétium', 'mt', 'Le premier élément fabriqué par l\'humain. Il sert en imagerie médicale (scintigraphie).'],
    ['Ru', 'Ruthénium', 'mt', 'Rare et dur, on le trouve dans les disques durs.'],
    ['Rh', 'Rhodium', 'mt', 'L\'un des métaux les plus chers. Il dépollue les gaz d\'échappement (pot catalytique).'],
    ['Pd', 'Palladium', 'mt', 'Lui aussi dans les pots catalytiques. Il peut absorber énormément de dihydrogène.'],
    ['Ag', 'Argent', 'mt', 'Le meilleur conducteur électrique de tous les métaux. Ses ions sont antibactériens.'],
    ['Cd', 'Cadmium', 'mt', 'Toxique : on l\'a retiré des piles rechargeables.'],
    ['In', 'Indium', 'mp', 'Il rend les écrans tactiles conducteurs (oxyde d\'indium-étain).'],
    ['Sn', 'Étain', 'mp', 'Dans les soudures électroniques. Le bronze, c\'est du cuivre et de l\'étain.'],
    ['Sb', 'Antimoine', 'md', 'Il sert à empêcher les plastiques de prendre feu.'],
    ['Te', 'Tellure', 'md', 'On le trouve dans certains panneaux solaires.'],
    ['I', 'Iode', 'ha', 'La thyroïde en a besoin, et la Bétadine désinfecte grâce à lui.'],
    ['Xe', 'Xénon', 'gn', 'Dans les phares « xénon » des voitures. C\'est aussi un anesthésiant.'],
    ['Cs', 'Césium', 'al', 'Il définit la seconde : les horloges atomiques au césium.'],
    ['Ba', 'Baryum', 'at', 'Le sulfate de baryum rend l\'intestin visible à la radio.'],
    ['La', 'Lanthane', 'la', 'Il ouvre la famille des lanthanides, les « terres rares ».'],
    ['Ce', 'Cérium', 'la', 'La pierre des briquets fait des étincelles grâce à lui.'],
    ['Pr', 'Praséodyme', 'la', 'Il colore le verre en jaune-vert, et protège les yeux des souffleurs de verre.'],
    ['Nd', 'Néodyme', 'la', 'Les aimants les plus puissants : dans les écouteurs et les éoliennes.'],
    ['Pm', 'Prométhium', 'la', 'Aucun noyau stable : tous ses isotopes sont radioactifs. Ato n\'a qu\'à bien se tenir !'],
    ['Sm', 'Samarium', 'la', 'Ses aimants avec le cobalt résistent à la chaleur.'],
    ['Eu', 'Europium', 'la', 'Il fait briller en rouge les billets en euros sous lumière UV.'],
    ['Gd', 'Gadolinium', 'la', 'Le produit de contraste qu\'on injecte pour certaines IRM.'],
    ['Tb', 'Terbium', 'la', 'Il donne la lumière verte de certaines lampes et des vieux écrans.'],
    ['Dy', 'Dysprosium', 'la', 'Son nom veut dire « difficile à obtenir » en grec.'],
    ['Ho', 'Holmium', 'la', 'Très magnétique, il sert dans certains lasers médicaux.'],
    ['Er', 'Erbium', 'la', 'Il amplifie la lumière dans les fibres optiques d\'Internet.'],
    ['Tm', 'Thulium', 'la', 'L\'une des terres rares les plus rares.'],
    ['Yb', 'Ytterbium', 'la', 'Encore un élément nommé d\'après Ytterby !'],
    ['Lu', 'Lutécium', 'la', 'Nommé d\'après Lutèce, l\'ancien nom de Paris.'],
    ['Hf', 'Hafnium', 'mt', 'Il absorbe les neutrons : on en fait des barres de contrôle de réacteurs nucléaires.'],
    ['Ta', 'Tantale', 'mt', 'Dans les condensateurs des téléphones portables.'],
    ['W', 'Tungstène', 'mt', 'Record de température de fusion pour un métal (3 422 °C) : les filaments des ampoules.'],
    ['Re', 'Rhénium', 'mt', 'L\'un des derniers éléments stables découverts, en 1925.'],
    ['Os', 'Osmium', 'mt', 'L\'élément le plus dense : un litre pèserait plus de 22 kg !'],
    ['Ir', 'Iridium', 'mt', 'Une couche riche en iridium marque la météorite qui a fait disparaître les dinosaures.'],
    ['Pt', 'Platine', 'mt', 'Catalyseur précieux, et ingrédient d\'un médicament anticancéreux (cisplatine).'],
    ['Au', 'Or', 'mt', 'Il ne s\'oxyde pas : il garde son éclat pendant des millénaires.'],
    ['Hg', 'Mercure', 'mt', 'Le seul métal liquide à température ambiante.'],
    ['Tl', 'Thallium', 'mp', 'Très toxique, il a longtemps servi de mort-aux-rats.'],
    ['Pb', 'Plomb', 'mp', 'Le plus lourd des éléments à noyau stable. Toxique : retiré de l\'essence et des peintures.'],
    ['Bi', 'Bismuth', 'mp', 'Ses cristaux arc-en-ciel en escalier sont superbes.'],
    ['Po', 'Polonium', 'mp', 'Découvert par Marie et Pierre Curie, nommé d\'après la Pologne, le pays de Marie.'],
    ['At', 'Astate', 'ha', 'Si rare qu\'il y en aurait moins d\'un gramme sur toute la Terre.'],
    ['Rn', 'Radon', 'gn', 'Gaz noble radioactif qui sort de certains sols, en Bretagne par exemple. Couche externe pleine !']
  ];
  // Répartition des électrons de l'atome neutre par couche (n = 1 à 6, pour le dessin) :
  // remplissage des sous-couches dans l'ordre de Klechkowski, plus les exceptions connues.
  var ORDRE_SOUS_COUCHES = [[1, 2], [2, 2], [2, 6], [3, 2], [3, 6], [4, 2], [3, 10], [4, 6], [5, 2], [4, 10], [5, 6], [6, 2], [4, 14], [5, 10], [6, 6]];
  var EXCEPTIONS = { 24: [4, 3, 1], 29: [4, 3, 1], 41: [5, 4, 1], 42: [5, 4, 1], 44: [5, 4, 1], 45: [5, 4, 1], 46: [5, 4, 2], 47: [5, 4, 1],
    57: [4, 5, 1], 58: [4, 5, 1], 64: [4, 5, 1], 78: [6, 5, 1], 79: [6, 5, 1] }; // [couche qui perd, couche qui gagne, nombre]
  function couches(Z) {
    var c = [0, 0, 0, 0, 0, 0, 0], reste = Z;
    ORDRE_SOUS_COUCHES.forEach(function (sc) { var n = Math.min(reste, sc[1]); c[sc[0]] += n; reste -= n; });
    var x = EXCEPTIONS[Z]; if (x) { c[x[0]] -= x[2]; c[x[1]] += x[2]; }
    c = c.slice(1); while (c.length && !c[c.length - 1]) c.pop();
    return c;
  }
  // Configuration électronique en sous-couches (notation du programme : 1s² 2s² 2p⁶…).
  // Au-delà de 18 électrons, le cœur est abrégé par le gaz noble ([Ar] 4s¹), hors programme mais plus lisible.
  function configuration(ne) {
    var sc = [], reste = ne;
    ORDRE_SOUS_COUCHES.forEach(function (x) { var n = Math.min(reste, x[1]); sc.push([x[0], 'spdf'[[2, 6, 10, 14].indexOf(x[1])], n]); reste -= n; });
    var x = EXCEPTIONS[ne];
    if (x) {
      var perd = x[0] === 4 && x[1] === 5 ? '4f' : x[0] + 's', gagne = x[1] + 'd';
      sc.forEach(function (t) { if (t[0] + t[1] === perd) t[2] -= x[2]; if (t[0] + t[1] === gagne) t[2] += x[2]; });
    }
    var coeur = '', debut = 0;
    if (ne > 18) [[54, 'Xe', 11], [36, 'Kr', 8], [18, 'Ar', 5]].some(function (g) { if (ne > g[0]) { coeur = '[' + g[1] + '] '; debut = g[2]; return true; } });
    return coeur + sc.slice(debut).filter(function (t) { return t[2] > 0; }).map(function (t) {
      return t[0] + t[1] + String(t[2]).replace(/./g, function (c) { return '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]; });
    }).join(' ');
  }
  // Sous-couches rangées par couche, une ligne par couche : 1s² / 2s² 2p⁶ / 3s¹
  function configurationParCouche(ne) {
    var sc = [], reste = ne;
    ORDRE_SOUS_COUCHES.forEach(function (x) { var n = Math.min(reste, x[1]); sc.push([x[0], 'spdf'[[2, 6, 10, 14].indexOf(x[1])], n]); reste -= n; });
    var x = EXCEPTIONS[ne];
    if (x) {
      var perd = x[0] === 4 && x[1] === 5 ? '4f' : x[0] + 's', gagne = x[1] + 'd';
      sc.forEach(function (t) { if (t[0] + t[1] === perd) t[2] -= x[2]; if (t[0] + t[1] === gagne) t[2] += x[2]; });
    }
    var lignes = [];
    sc.filter(function (t) { return t[2] > 0; }).sort(function (a, b) { return a[0] - b[0] || 'spdf'.indexOf(a[1]) - 'spdf'.indexOf(b[1]); })
      .forEach(function (t) { (lignes[t[0] - 1] = lignes[t[0] - 1] || []).push(t[0] + t[1] + exposant(t[2])); });
    return '<span class="config-couches">' + lignes.map(function (l) { return '<span>' + l.join(' ') + '</span>'; }).join('') + '</span>';
  }
  function caseTableau(Z) { // [ligne, colonne] ; les lanthanides sont sur une ligne à part, sous le tableau
    if (Z === 1) return [1, 1]; if (Z === 2) return [1, 18];
    if (Z <= 18) { var p = Z <= 10 ? 2 : 3, k = Z - (p === 2 ? 2 : 10); return [p, k <= 2 ? k : k + 10]; }
    if (Z <= 36) return [4, Z - 18];
    if (Z <= 54) return [5, Z - 36];
    if (Z <= 56) return [6, Z - 54];
    if (Z <= 71) return [8, Z - 54]; // La à Lu : colonnes 3 à 17
    return [6, Z - 68];
  }
  var ACCESSOIRES = {
    lunettes: { nom: 'Lunettes de protection', place: 'yeux', emoji: '🥽' },
    chapeau: { nom: 'Chapeau haut-de-forme', place: 'tete', emoji: '🎩' },
    noeud: { nom: 'Nœud papillon', place: 'cou', emoji: '🎀' },
    beret: { nom: 'Béret', place: 'tete', emoji: '🧢' },
    antenne: { nom: 'Antenne étoilée', place: 'tete', emoji: '⭐' },
    couronne: { nom: 'Couronne', place: 'tete', emoji: '👑' },
    echarpe: { nom: 'Écharpe', place: 'cou', emoji: '🧣' },
    casque: { nom: 'Casque d\'astronaute', place: 'casque', emoji: '🧑‍🚀' }
  };
  var ACCESSOIRES_CHAPITRES = ['lunettes', 'chapeau', 'noeud', 'beret', 'antenne', 'couronne'];
  var BONUS = [
    { id: 'echarpe', texte: '7 jours de révision de suite', test: function () { return (etat.serie.jours || 0) >= 7; } },
    { id: 'casque', texte: 'Toutes les planètes de la galaxie à 3 étoiles', test: function () {
      return CHAPITRES.length > 0 && CHAPITRES.every(function (ch) { return etoilesChapitre(ch) === 3; });
    } }
  ];
  function compagnonActif() { return conf('compagnon') !== false && etat.reglages.compagnon !== false; }
  function comp() {
    if (!etat.compagnon || etat.compagnon.electrons == null) {
      var ancien = etat.compagnon || {};
      // Élève qui révisait déjà avant l'arrivée d'Ato (mise à jour de l'appli) : il démarre directement à l'élément
      // de ses étoiles déjà méritées, neutre et sans neutron en attente, avec sa jauge selon sa série en cours.
      var dejaS = totalEtoiles(), z0 = Math.min(Z_MAX, 1 + dejaS), serie = etat.serie || {};
      var serieVivante = serie.dernier && ecartJours(serie.dernier, aujourdhui()) <= 1;
      etat.compagnon = { nom: ancien.nom || 'Ato', z: z0, electrons: z0, gemmes: 0, neutrons: 0, recus: dejaS, perdus: 0, attente: '',
        accessoires: ancien.accessoires || {}, porte: ancien.porte || [], fuite: { ref: serie.dernier || '', n: 3 }, // pas de fuite rétroactive
        jauge: serieVivante ? Math.min(JAUGE_MAX, serie.jours || 0) : 0, jaugeJour: serieVivante ? serie.dernier : '' };
      sauver();
    }
    return etat.compagnon;
  }
  function numeroAtomique() { return comp().z; }
  // Neutrons en attente : un par étoile gagnée ; ceux rejetés par un « atchoum » reviennent avec l'étoile suivante.
  // Renvoie {arrives, atchoum} pour les annonces.
  function majNoyau() {
    var c = comp(), S = totalEtoiles(), r = { arrives: 0, atchoum: 0 };
    if (S > c.recus) {
      r.arrives = S - c.recus + c.perdus; c.neutrons += r.arrives; c.recus = S; c.perdus = 0;
      if (!c.attente) c.attente = aujourdhui();
    }
    if (c.z + c.neutrons > Z_MAX) c.neutrons = Math.max(0, Z_MAX - c.z);
    if (c.neutrons && c.attente && ecartActif(c.attente, aujourdhui()) >= JOURS_AVANT_ATCHOUM) {
      r.atchoum = c.neutrons; c.perdus += c.neutrons; c.neutrons = 0; c.attente = ''; c.atchoum = r.atchoum; // annoncé jusqu'à la visite de sa page
    }
    if (!c.neutrons) c.attente = '';
    if (r.arrives || r.atchoum) sauver();
    return r;
  }
  function transmuter() { // 1 💎 : un neutron devient proton (Z + 1)
    var c = comp();
    if (c.gemmes < 1 || c.neutrons < 1 || c.z >= Z_MAX) return false;
    c.gemmes--; c.neutrons--; c.z++; c.attente = c.neutrons ? aujourdhui() : '';
    sauver(); return true;
  }
  function charge() { return numeroAtomique() - comp().electrons; }
  function chapitreTermine(ch) { return etoilesChapitre(ch) >= 1; }
  function accessoireDuChapitre(ch) {
    var a = astre(ch.id), voulu = (a && a.entree && a.entree.accessoire) || ch.accessoire;
    if (voulu && ACCESSOIRES[voulu]) return voulu;
    return ACCESSOIRES_CHAPITRES[CHAPITRES.indexOf(ch) % ACCESSOIRES_CHAPITRES.length];
  }
  function dernierJourRevise() { return etat.serie.dernier || (etat.derniereSession && etat.derniereSession.date) || ''; }
  function joursSansReviser() {
    var d = dernierJourRevise();
    if (etat.sessionEnCours && etat.sessionEnCours.date === aujourdhui() && etat.sessionEnCours.faites > 0) return 0;
    return d ? ecartJours(d, aujourdhui()) : -1; // -1 : jamais révisé
  }
  // Électrons qui s'échappent sans révision : 1 par jour à partir du 3e jour, 3 au plus, il en garde toujours 1.
  function appliquerFuites() {
    var c = comp(), d = dernierJourRevise(); if (!d) return 0;
    if (c.fuite.ref !== d) c.fuite = { ref: d, n: 0 };
    var voulu = Math.min(3, Math.max(0, ecartActif(d, aujourdhui()) - 2)), perdus = 0;
    while (c.fuite.n < voulu && c.electrons > 1) { c.electrons--; c.fuite.n++; perdus++; }
    if (perdus) sauver();
    return perdus;
  }
  function humeur() {
    var j = joursSansReviser(), q = charge();
    if (enVacances(aujourdhui())) { // jamais triste ni endormi pendant les vacances
      if (j === 0 && !comp().neutrons && q <= 0) return 'bouquine';
      if (j >= 3) return comp().neutrons ? 'lourd' : 'vacances';
    }
    if (j >= 7) return 'endormi';
    if (j >= 3) return 'triste';
    if (j === -1 && !comp().neutrons) return 'nouveau';
    if (comp().neutrons) return 'lourd';
    if (q > 0) return 'affame';
    return j === 0 ? 'ravi' : 'content';
  }
  // Décor de Noël : du 15 décembre au 6 janvier (inclus), sans rien changer au fonctionnement.
  function periodeNoel() {
    var d = new Date(), m = d.getMonth() + 1, j = d.getDate();
    if (/[?&]noel=1/.test(location.search)) return true; // pour tester hors saison
    return (m === 12 && j >= 15) || (m === 1 && j <= 6);
  }
  function phraseHumeur(h) {
    if (periodeNoel() && (h === 'ravi' || h === 'content') && hash(aujourdhui() + 'noel') % 2 === 0) {
      return hasard(['Joyeux Noël ! Mon cadeau préféré ? Une série de révisions 🎁',
        'J\'ai mis mon bonnet : même les électrons ont froid en hiver ❄️',
        'Pendant les vacances, une petite série par jour et ta jauge 🔥 reste au chaud !']);
    }
    var c = comp(), n = esc(c.nom), q = charge(), el = ELEMENTS[numeroAtomique()];
    var manque = q + ' électron' + (q > 1 ? 's' : '');
    return {
      nouveau: 'Salut ! Je suis ' + n + ', le plus petit atome du monde. Un proton, un électron, et beaucoup d\'ambition.',
      ravi: hasard(['Équilibré comme un pro. Je suis un atome de ' + el[1].toLowerCase() + ' heureux !',
        'Autant de + que de − : je suis neutre, et de bonne humeur.', 'Tu révises, je grandis. On fait une bonne équipe !']),
      content: hasard(['Coucou ! On révise un peu aujourd\'hui ?', 'Mes électrons tournent en rond. Une petite session ?']),
      affame: hasard(['Il me manque ' + manque + '. Je me sens tout positif, et pas dans le bon sens !',
        'Ion ' + nomIon(numeroAtomique(), q) + ' à ton service… mais un électron ne serait pas de refus.']),
      lourd: hasard(['J\'ai avalé ' + (c.neutrons > 1 ? c.neutrons + ' neutrons' : 'un neutron') + ' venu' + (c.neutrons > 1 ? 's' : '') + ' des étoiles. Je me sens lourd ☢️… une gemme pour le transformer ?',
        'Mon noyau gargouille ☢️. Transforme vite ce neutron en proton, sinon… atchoum !']),
      triste: 'Tu me manques… ' + (c.fuite.n ? 'Mes électrons en ont profité pour filer. ' : '') + 'Une petite session ?',
      endormi: n + ' ronfle dans son nuage électronique. Une session suffit à le réveiller !',
      vacances: hasard(['En vacances 🏖️ ! Mes électrons bronzent. Rien ne s\'abîme pendant les vacances.',
        'Lunettes de soleil, orbite tranquille… Une petite série quand tu veux, sans pression.',
        'Pause vacances : pas d\'atchoum, pas de jauge qui baisse. Profite !']),
      bouquine: hasard(['Je bouquine mes révisions au soleil 📖. Merci pour la série !',
        'Un bon livre de chimie, une chaise longue : les vacances parfaites 📖',
        'Révision faite, je me détends avec mon livre 📖'])
    }[h];
  }
  function hasard(t) { // phrase du jour : change d'un jour à l'autre, pas à chaque affichage
    return t[hash(aujourdhui() + t[0]) % t.length];
  }
  function nomIon(Z, q) {
    var s = ELEMENTS[Z][0];
    return q > 0 ? s + (q > 1 ? String(q).replace(/./g, function (x) { return '⁰¹²³⁴⁵⁶⁷⁸⁹'[x]; }) : '') + '⁺' : s;
  }
  // Fin de session : gemmes de participation, récompenses. Renvoie les nouveautés à annoncer.
  function jauge() { // niveau de la jauge aujourd'hui, avant la session du jour
    var c = comp(); if (!c.jaugeJour) return 0;
    var manques = Math.max(0, ecartActif(c.jaugeJour, aujourdhui()) - (enVacances(aujourdhui()) ? 0 : 1));
    return Math.max(0, (c.jauge || 0) - manques * PERTE_JAUGE);
  }
  function monterJauge() { // une fois par jour, à la première session terminée ; renvoie la baisse rattrapée
    var c = comp(), j = aujourdhui();
    if (c.jaugeJour === j) return 0;
    var avant = c.jauge || 0, maintenant = jauge();
    c.jauge = Math.min(JAUGE_MAX, maintenant + 1); c.jaugeJour = j;
    return avant - maintenant;
  }
  function multiplicateur(niv) {
    niv = niv == null ? jauge() : niv;
    var m = 1; MULTIPLICATEURS.forEach(function (x) { if (niv >= x[0]) m = x[1]; }); return m;
  }
  function barreJauge() {
    var n = jauge(), h = '';
    for (var i = 1; i <= JAUGE_MAX; i++) h += '<span class="' + (i <= n ? 'plein' : '') + '"></span>';
    return '<div class="jauge" role="img" aria-label="Jauge ' + n + ' sur ' + JAUGE_MAX + ', gemmes ×' + multiplicateur(n) + '"><b>🔥</b>' + h + '<strong>×' + multiplicateur(n) + '</strong></div>';
  }
  function verifierRecompenses(finDeSession) {
    var c = comp(), nouv = [], j = aujourdhui(), gemmes = 0;
    if (finDeSession) {
      c.baisseJauge = monterJauge();
      gemmes = GEMMES_SESSION * multiplicateur();
      c.gemmes += gemmes;
    }
    function gagner(id, pour) {
      if (c.accessoires[id]) return;
      c.accessoires[id] = j; nouv.push({ id: id, pour: pour });
      var place = ACCESSOIRES[id].place;
      c.porte = c.porte.filter(function (p) { return ACCESSOIRES[p] && ACCESSOIRES[p].place !== place; }).concat([id]);
    }
    CHAPITRES.forEach(function (ch) { if (chapitreTermine(ch)) gagner(accessoireDuChapitre(ch), 'Chapitre terminé : ' + ch.titre); });
    BONUS.forEach(function (b) { if (b.test()) gagner(b.id, b.texte); });
    sauver();
    return { accessoires: nouv, gemmes: gemmes };
  }
  function nourrir() {
    var c = comp();
    if (c.gemmes < 1 || charge() <= 0) return false;
    c.gemmes--; c.electrons++; sauver(); return true;
  }

  // Dessin (modèle en couches) --------------------------------------------------------
  function dessinCompagnon(opt) {
    opt = opt || {};
    var c = comp(), Z = opt.z || numeroAtomique(), el = ELEMENTS[Z];
    var ne = opt.z ? Z : Math.min(Z, c.electrons);
    var R = Math.round(19 + 3 * Math.sqrt(Z)), h = opt.humeur || humeur(), porte = opt.porte || c.porte;
    var calme = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var vitesse = { nouveau: 1, ravi: 0.8, content: 1, affame: 1.2, lourd: 1.6, triste: 2.5, endormi: 0, vacances: 1.8, bouquine: 1.4 }[h] || 1;
    var couleur = FAMILLES[el[2]][1];
    if (h === 'triste' || h === 'endormi') couleur = griser(couleur);
    var conf_ = couches(Z), reste = ne, s = '', ecart = 11, rMax = R + 9 + conf_.length * ecart;
    // couches : cercles, électrons présents pleins, places vides en pointillés (ion)
    conf_.forEach(function (n, k) {
      var r = R + 9 + (k + 1) * ecart, pleins = Math.min(n, reste); reste -= pleins;
      var pts = '';
      for (var e = 0; e < n; e++) {
        var a = 2 * Math.PI * e / n - Math.PI / 2 + k * 0.4;
        pts += '<circle cx="' + (r * Math.cos(a)).toFixed(1) + '" cy="' + (r * Math.sin(a)).toFixed(1) + '" r="3.4" class="' + (e < pleins ? 'cp-electron' : 'cp-trou') + '"/>';
      }
      var tour = (6 + k * 3) * vitesse;
      s += '<circle r="' + r + '" class="cp-orbite"/><g>' + pts +
        (calme || !vitesse ? '' : '<animateTransform attributeName="transform" type="rotate" from="0" to="' + (k % 2 ? -360 : 360) + '" dur="' + tour.toFixed(1) + 's" repeatCount="indefinite"/>') + '</g>';
    });
    if (el[2] === 'gn' && ne === Z && !opt.z) s = '<circle r="' + (rMax + 6) + '" fill="url(#' + 'cph)" />' + s;
    var dessous = '', dessus = '';
    porte.forEach(function (id) { var d = dessinAccessoire(id, R); dessous += d[0]; dessus += d[1]; });
    // à Noël, bonnet rouge… sauf s'il porte déjà quelque chose sur la tête
    if (periodeNoel() && !porte.some(function (id) { return ACCESSOIRES[id] && (ACCESSOIRES[id].place === 'tete' || id === 'casque'); })) dessus += bonnetNoel(R);
    // en vacances : lunettes de soleil (sauf s'il a déjà quelque chose sur les yeux) ; livre s'il a révisé
    if ((h === 'vacances' || h === 'bouquine') && !porte.some(function (id) { return ACCESSOIRES[id] && ACCESSOIRES[id].place === 'yeux'; })) dessus += lunettesSoleil(R);
    if (h === 'bouquine') dessus += livre(R);
    s += dessous + '<circle r="' + R + '" fill="' + couleur + '" class="cp-corps"/>' +
      '<ellipse cx="' + (-R * 0.35) + '" cy="' + (-R * 0.45) + '" rx="' + (R * 0.28) + '" ry="' + (R * 0.16) + '" fill="#fff" opacity=".35" transform="rotate(-30 ' + (-R * 0.35) + ' ' + (-R * 0.45) + ')"/>' +
      visage(h, R) + dessus;
    var nn = opt.z ? 0 : Math.min(6, c.neutrons);
    for (var k = 0; k < nn; k++) { // neutrons en attente, collés sur le noyau
      var an = -2.4 + k * 0.55;
      s += '<g class="cp-neutron"><circle cx="' + (R * Math.cos(an)).toFixed(1) + '" cy="' + (R * Math.sin(an)).toFixed(1) + '" r="6"/>' +
        '<text x="' + (R * Math.cos(an)).toFixed(1) + '" y="' + (R * Math.sin(an) + 3).toFixed(1) + '">n</text></g>';
    }
    if (h === 'endormi') s += '<text x="' + (R * 0.7) + '" y="' + (-R * 0.9) + '" class="cp-z">z</text><text x="' + (R * 1.05) + '" y="' + (-R * 1.35) + '" class="cp-z petit">z</text>';
    var q = Z - ne;
    if (q > 0 && !opt.sansCharge) s += '<g class="cp-charge"><circle cx="' + (R * 0.85) + '" cy="' + (R * 0.85) + '" r="9"/><text x="' + (R * 0.85) + '" y="' + (R * 0.85 + 4) + '">' + (q > 1 ? q : '') + '+</text></g>';
    var vb = opt.cadre || Math.max(R * 1.5, rMax + 6);
    return '<svg class="compagnon" viewBox="' + (-vb) + ' ' + (-vb) + ' ' + (2 * vb) + ' ' + (2 * vb) + '" role="img" aria-label="' +
      esc(c.nom + ', ' + (q > 0 ? 'ion ' + nomIon(Z, q) : 'atome de ' + el[1].toLowerCase())) + '">' +
      '<defs><radialGradient id="cph"><stop offset="60%" stop-color="#f2b632" stop-opacity=".35"/><stop offset="100%" stop-color="#f2b632" stop-opacity="0"/></radialGradient></defs>' +
      '<g class="cp-tout' + (calme ? '' : ' cp-' + h) + '">' + s + '</g></svg>';
  }
  function griser(hex) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255, m = (r + g + b) / 3;
    function f(x) { return Math.round(x * 0.45 + m * 0.4 + 150 * 0.15); }
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }
  function visage(h, R) {
    if (h === 'vacances') h = 'ravi'; else if (h === 'bouquine') h = 'content'; // derrière les lunettes de soleil
    var ex = R * 0.36, ey = -R * 0.08, er = R * 0.13, my = R * 0.38, v = '';
    var joues = '<ellipse cx="' + (-R * 0.58) + '" cy="' + (R * 0.2) + '" rx="' + (R * 0.14) + '" ry="' + (R * 0.08) + '" fill="#ff7f9a" opacity=".55"/>' +
      '<ellipse cx="' + (R * 0.58) + '" cy="' + (R * 0.2) + '" rx="' + (R * 0.14) + '" ry="' + (R * 0.08) + '" fill="#ff7f9a" opacity=".55"/>';
    function oeil(x) {
      return '<g class="cp-oeil"><circle cx="' + x + '" cy="' + ey + '" r="' + er + '" fill="#1d2430"/>' +
        '<circle cx="' + (x + er * 0.35) + '" cy="' + (ey - er * 0.4) + '" r="' + (er * 0.38) + '" fill="#fff"/></g>';
    }
    function arc(x, haut) {
      var d = haut ? -1 : 1;
      return '<path d="M' + (x - er) + ',' + ey + ' Q' + x + ',' + (ey + d * er * 1.3) + ' ' + (x + er) + ',' + ey + '" class="cp-trait"/>';
    }
    if (h === 'ravi') v = arc(-ex, true) + arc(ex, true) + joues +
      '<path d="M' + (-R * 0.24) + ',' + (my - R * 0.06) + ' Q0,' + (my + R * 0.3) + ' ' + (R * 0.24) + ',' + (my - R * 0.06) + ' Z" fill="#7a2335"/>';
    else if (h === 'content' || h === 'nouveau') v = oeil(-ex) + oeil(ex) + joues +
      '<path d="M' + (-R * 0.18) + ',' + my + ' Q0,' + (my + R * 0.18) + ' ' + (R * 0.18) + ',' + my + '" class="cp-trait"/>';
    else if (h === 'lourd') v = // yeux en spirale et joues vertes : le noyau gargouille
      [-ex, ex].map(function (x) { return '<path d="M' + x + ',' + ey + ' m-' + (er * 0.2) + ',0 a' + (er * 0.2) + ',' + (er * 0.2) + ' 0 1,1 ' + (er * 0.4) + ',0 a' + (er * 0.5) + ',' + (er * 0.5) + ' 0 1,1 -' + (er * 0.9) + ',0 a' + (er * 0.8) + ',' + (er * 0.8) + ' 0 1,1 ' + (er * 1.5) + ',0" class="cp-trait fin"/>'; }).join('') +
      '<ellipse cx="' + (-R * 0.58) + '" cy="' + (R * 0.2) + '" rx="' + (R * 0.14) + '" ry="' + (R * 0.08) + '" fill="#7ad36a" opacity=".7"/>' +
      '<ellipse cx="' + (R * 0.58) + '" cy="' + (R * 0.2) + '" rx="' + (R * 0.14) + '" ry="' + (R * 0.08) + '" fill="#7ad36a" opacity=".7"/>' +
      '<path d="M' + (-R * 0.22) + ',' + (my + R * 0.05) + ' q' + (R * 0.11) + ',-' + (R * 0.1) + ' ' + (R * 0.22) + ',0 t' + (R * 0.22) + ',0" class="cp-trait"/>';
    else if (h === 'affame') v = oeil(-ex) + oeil(ex) + // bouche ouverte en « o »
      '<ellipse cx="0" cy="' + (my + R * 0.04) + '" rx="' + (R * 0.11) + '" ry="' + (R * 0.13) + '" fill="#7a2335"/>';
    else if (h === 'triste') v = oeil(-ex) + oeil(ex) +
      '<path d="M' + (-ex - er * 1.2) + ',' + (ey - er * 1.9) + ' L' + (-ex + er) + ',' + (ey - er * 2.5) + '" class="cp-trait fin"/>' +
      '<path d="M' + (ex + er * 1.2) + ',' + (ey - er * 1.9) + ' L' + (ex - er) + ',' + (ey - er * 2.5) + '" class="cp-trait fin"/>' +
      '<path d="M' + (-R * 0.18) + ',' + (my + R * 0.12) + ' Q0,' + (my - R * 0.08) + ' ' + (R * 0.18) + ',' + (my + R * 0.12) + '" class="cp-trait"/>' +
      '<path d="M' + (ex + er * 0.2) + ',' + (ey + er * 1.3) + ' q' + (er * 0.5) + ',' + (er * 1.2) + ' 0,' + (er * 1.6) + ' q' + (-er * 0.5) + ',' + (-er * 0.4) + ' 0,' + (-er * 1.6) + '" fill="#8fd3ff" class="cp-larme"/>';
    else v = arc(-ex, false) + arc(ex, false) +
      '<ellipse cx="0" cy="' + (my + R * 0.04) + '" rx="' + (R * 0.07) + '" ry="' + (R * 0.09) + '" fill="#7a2335"/>';
    return v;
  }
  function lunettesSoleil(R) {
    var y = -R * 0.12, l = R * 0.3;
    return '<g class="cp-acc"><rect x="' + (-R * 0.62) + '" y="' + (y - l * 0.55) + '" width="' + (l * 1.5) + '" height="' + l + '" rx="' + (l * 0.45) + '" fill="#1d2433"/>' +
      '<rect x="' + (R * 0.17) + '" y="' + (y - l * 0.55) + '" width="' + (l * 1.5) + '" height="' + l + '" rx="' + (l * 0.45) + '" fill="#1d2433"/>' +
      '<path d="M' + (-R * 0.17) + ',' + (y - l * 0.2) + ' Q0,' + (y - l * 0.5) + ' ' + (R * 0.17) + ',' + (y - l * 0.2) + '" stroke="#1d2433" stroke-width="' + (R * 0.07) + '" fill="none"/></g>';
  }
  function livre(R) { // petit livre ouvert tenu devant lui
    var y = R * 0.55, w = R * 0.55, h = R * 0.42;
    return '<g class="cp-acc"><path d="M0,' + (y + h * 0.1) + ' L' + (-w) + ',' + y + ' L' + (-w) + ',' + (y + h) + ' L0,' + (y + h * 1.1) + ' Z" fill="#3a7bd5"/>' +
      '<path d="M0,' + (y + h * 0.1) + ' L' + w + ',' + y + ' L' + w + ',' + (y + h) + ' L0,' + (y + h * 1.1) + ' Z" fill="#2f6bc0"/>' +
      '<path d="M' + (-w * 0.8) + ',' + (y + h * 0.3) + ' L' + (-w * 0.15) + ',' + (y + h * 0.4) + ' M' + (w * 0.15) + ',' + (y + h * 0.4) + ' L' + (w * 0.8) + ',' + (y + h * 0.3) + '" stroke="#fff" stroke-width="' + (R * 0.04) + '" opacity=".8"/></g>';
  }
  function bonnetNoel(R) {
    var t = -R;
    return '<g class="cp-acc"><path d="M' + (-R * 0.75) + ',' + (t + R * 0.32) + ' Q' + (-R * 0.1) + ',' + (t - R * 1.05) + ' ' + (R * 0.95) + ',' + (t - R * 0.35) + ' Q' + (R * 0.5) + ',' + (t - R * 0.1) + ' ' + (R * 0.7) + ',' + (t + R * 0.32) + ' Z" fill="#d6283b"/>' +
      '<rect x="' + (-R * 0.85) + '" y="' + (t + R * 0.18) + '" width="' + (R * 1.7) + '" height="' + (R * 0.3) + '" rx="' + (R * 0.15) + '" fill="#fff" stroke="#e4e8ee"/>' +
      '<circle cx="' + (R * 0.98) + '" cy="' + (t - R * 0.36) + '" r="' + (R * 0.17) + '" fill="#fff" stroke="#e4e8ee"/></g>';
  }
  function dessinAccessoire(id, R) { // [derrière le corps, devant le corps]
    var t = -R; // haut de la tête
    switch (id) {
      case 'lunettes':
        return ['', '<g class="cp-acc"><path d="M' + (-R * 0.98) + ',' + (-R * 0.1) + ' L' + (R * 0.98) + ',' + (-R * 0.1) + '" stroke="#3b4a5e" stroke-width="3"/>' +
          [-1, 1].map(function (k) { return '<rect x="' + (k * R * 0.36 - R * 0.26) + '" y="' + (-R * 0.3) + '" width="' + (R * 0.52) + '" height="' + (R * 0.4) + '" rx="' + (R * 0.14) + '" fill="#bfe6ff" fill-opacity=".45" stroke="#3b4a5e" stroke-width="3"/>'; }).join('') + '</g>'];
      case 'chapeau':
        return ['', '<g class="cp-acc" transform="rotate(-8 0 ' + t + ')"><rect x="' + (-R * 0.42) + '" y="' + (t - R * 0.85) + '" width="' + (R * 0.84) + '" height="' + (R * 0.9) + '" rx="3" fill="#2b2f3a"/>' +
          '<rect x="' + (-R * 0.42) + '" y="' + (t - R * 0.2) + '" width="' + (R * 0.84) + '" height="' + (R * 0.18) + '" fill="#c8435b"/>' +
          '<ellipse cx="0" cy="' + (t + R * 0.06) + '" rx="' + (R * 0.72) + '" ry="' + (R * 0.14) + '" fill="#2b2f3a"/></g>'];
      case 'beret':
        return ['', '<g class="cp-acc"><ellipse cx="' + (R * 0.08) + '" cy="' + (t + R * 0.08) + '" rx="' + (R * 0.78) + '" ry="' + (R * 0.3) + '" fill="#c8435b" transform="rotate(-12 0 ' + t + ')"/>' +
          '<rect x="' + (R * 0.02) + '" y="' + (t - R * 0.36) + '" width="4" height="' + (R * 0.2) + '" rx="2" fill="#c8435b"/></g>'];
      case 'antenne':
        return ['', '<g class="cp-acc"><path d="M0,' + (t + 2) + ' Q' + (R * 0.25) + ',' + (t - R * 0.4) + ' ' + (R * 0.05) + ',' + (t - R * 0.75) + '" stroke="#3b4a5e" stroke-width="2.5" fill="none"/>' +
          '<path class="cp-etoile" transform="translate(' + (R * 0.05) + ' ' + (t - R * 0.82) + ') scale(' + (R / 40) + ')" d="M0,-9 L2.6,-2.8 9,-2.8 3.8,1.2 5.8,8 0,4 -5.8,8 -3.8,1.2 -9,-2.8 -2.6,-2.8Z" fill="#f2b632" stroke="#b07c0c" stroke-width="1"/></g>'];
      case 'couronne':
        return ['', '<g class="cp-acc"><path d="M' + (-R * 0.5) + ',' + (t + R * 0.12) + ' L' + (-R * 0.55) + ',' + (t - R * 0.45) + ' L' + (-R * 0.22) + ',' + (t - R * 0.15) + ' L0,' + (t - R * 0.6) + ' L' + (R * 0.22) + ',' + (t - R * 0.15) + ' L' + (R * 0.55) + ',' + (t - R * 0.45) + ' L' + (R * 0.5) + ',' + (t + R * 0.12) + ' Z" fill="#f2c94c" stroke="#b07c0c" stroke-width="1.5"/>' +
          '<circle cx="0" cy="' + (t - R * 0.05) + '" r="' + (R * 0.08) + '" fill="#c8435b"/></g>'];
      case 'noeud':
        var y = R * 0.98;
        return ['', '<g class="cp-acc"><path d="M0,' + y + ' L' + (-R * 0.36) + ',' + (y - R * 0.2) + ' L' + (-R * 0.36) + ',' + (y + R * 0.2) + ' Z M0,' + y + ' L' + (R * 0.36) + ',' + (y - R * 0.2) + ' L' + (R * 0.36) + ',' + (y + R * 0.2) + ' Z" fill="#c8435b" stroke="#8e2c3e" stroke-width="1.2" stroke-linejoin="round"/>' +
          '<circle cy="' + y + '" r="' + (R * 0.09) + '" fill="#8e2c3e"/></g>'];
      case 'echarpe':
        return ['<path d="M' + (R * 0.35) + ',' + (R * 0.85) + ' l' + (R * 0.1) + ',' + (R * 0.6) + ' l' + (R * 0.3) + ',-' + (R * 0.05) + ' l-' + (R * 0.05) + ',-' + (R * 0.6) + ' Z" fill="#3f8fd0" stroke="#2a6a9e" stroke-width="1.2"/>',
          '<g class="cp-acc"><path d="M' + (-R * 0.8) + ',' + (R * 0.55) + ' Q0,' + (R * 1.1) + ' ' + (R * 0.8) + ',' + (R * 0.55) + ' L' + (R * 0.72) + ',' + (R * 0.78) + ' Q0,' + (R * 1.3) + ' ' + (-R * 0.72) + ',' + (R * 0.78) + ' Z" fill="#3f8fd0" stroke="#2a6a9e" stroke-width="1.2"/>' +
          '<path d="M' + (-R * 0.4) + ',' + (R * 0.82) + ' l0,' + (R * 0.2) + ' M0,' + (R * 0.9) + ' l0,' + (R * 0.2) + ' M' + (R * 0.4) + ',' + (R * 0.82) + ' l0,' + (R * 0.2) + '" stroke="#bfe0f7" stroke-width="2"/></g>'];
      case 'casque':
        return ['', '<g class="cp-acc"><circle r="' + (R * 1.32) + '" fill="#d8efff" fill-opacity=".22" stroke="#e8f2fb" stroke-width="3"/>' +
          '<path d="M' + (-R * 0.95) + ',' + (-R * 0.55) + ' A' + (R * 1.1) + ',' + (R * 1.1) + ' 0 0,1 ' + (-R * 0.3) + ',' + (-R * 1.05) + '" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>' +
          '<rect x="' + (-R * 0.9) + '" y="' + (R * 1.12) + '" width="' + (R * 1.8) + '" height="' + (R * 0.3) + '" rx="' + (R * 0.12) + '" fill="#9aa7b8"/></g>'];
    }
    return ['', ''];
  }


  // Carte de l'accueil -----------------------------------------------------------
  function carteCompagnon() {
    if (!compagnonActif()) return '';
    var c = comp(); appliquerFuites(); majNoyau();
    var Z = numeroAtomique(), q = charge(), h = humeur(), et = totalEtoiles();
    return '<a class="carte-compagnon h-' + h + '" href="#/compagnon">' + dessinCompagnon() +
      '<span class="cc-texte"><span class="bulle">' + (c.atchoum ? '🤧 Atchoum ! J\'ai éternué mes neutrons… Viens voir !' : phraseHumeur(h)) + '</span>' +
      '<span class="cc-nom">' + esc(c.nom) + ' · ' + ELEMENTS[Z][1] + ' ' + (c.neutrons ? '<span class="ion">☢️ trop lourd</span>' : q > 0 ? '<span class="ion">ion ' + nomIon(Z, q) + '</span>' : '<span class="neutre">neutre</span>') + '</span>' +
      '<span class="cc-compteurs"><span>★ ' + et + '</span><span>💎 ' + c.gemmes + '</span><span>Z = ' + Z + '</span></span></span></a>';
  }

  // Écran du compagnon : onglets « Ato » et « Croissance » ----------------------------
  function ecranCompagnon(onglet) {
    var c = comp(); appliquerFuites(); majNoyau(); verifierRecompenses(false);
    var noyau = { atchoum: c.atchoum || 0 }; if (c.atchoum) { c.atchoum = 0; sauver(); }
    onglet = onglet || 'ato';
    var Z = numeroAtomique(), q = charge(), h = humeur(), el = ELEMENTS[Z];
    var haut = '<nav class="ariane"><a href="#/">← Accueil</a></nav>' +
      '<div class="onglets" role="tablist">' +
      '<a role="tab" href="#/compagnon" aria-selected="' + (onglet === 'ato') + '">⚛️ ' + esc(c.nom) + '</a>' +
      '<a role="tab" href="#/compagnon/croissance" aria-selected="' + (onglet === 'croissance') + '">📈 Croissance</a>' +
      '<a role="tab" href="#/compagnon/jeux" aria-selected="' + (['jeux', 'ions', 'liaisons'].indexOf(onglet) >= 0) + '">🎮 Jeux</a></div>';
    if (onglet === 'croissance') return ecranCroissance(haut);
    if (onglet === 'jeux') return ecranJeux(haut);
    if (onglet === 'ions') return jeuIons(haut);
    if (onglet === 'liaisons') return jeuLiaisons(haut);
    var gagnes = Object.keys(c.accessoires);
    var listeAcc = CHAPITRES.map(function (ch) {
      return { id: accessoireDuChapitre(ch), pour: ch.titre, avance: etoilesChapitre(ch) ? '' : 'à la 1re étoile du chapitre' };
    }).concat(BONUS.map(function (b) { return { id: b.id, pour: b.texte, avance: '' }; }));
    var vus = {};
    listeAcc = listeAcc.filter(function (a) { if (vus[a.id]) return false; vus[a.id] = 1; return true; });
    rendre(haut +
      '<section class="page-compagnon h-' + h + '"><div id="cp-grand">' + dessinCompagnon() + '</div>' +
      '<p class="bulle grande" id="cp-bulle">' + phraseHumeur(h) + '</p>' +
      '<h1>' + esc(c.nom) + ' <small>' + el[1] + ' · Z = ' + Z + '</small></h1>' +
      '<div class="equilibre" id="cp-equilibre">' + blocEquilibre() + '</div>' +
      (noyau.atchoum ? '<p class="nouveaute">🤧 Atchoum ! ' + esc(c.nom) + ' a éternué ' + (noyau.atchoum > 1 ? noyau.atchoum + ' neutrons' : 'son neutron') + '. Pas de panique : ' + (noyau.atchoum > 1 ? 'ils reviendront' : 'il reviendra') + ' avec ta prochaine étoile.</p>' : '') +
      '<div class="actions-cp">' +
      '<button class="btn" id="transmuter"' + (c.gemmes < 1 || !c.neutrons ? ' disabled' : '') + '><span>n → p</span><small>' +
      (c.neutrons ? 'Transformer un neutron en proton · 1 💎' : 'Gagne une étoile pour recevoir un neutron') + '</small></button>' +
      '<button class="btn" id="nourrir"' + (c.gemmes < 1 || q <= 0 ? ' disabled' : '') + '><span>+ e⁻</span><small>' +
      (q <= 0 ? 'Neutre : il n\'a plus faim' : 'Donner un électron · 1 💎') + '</small></button></div>' +
      (c.neutrons && c.attente ? '<p class="note">☢️ Sans transformation, atchoum dans ' + Math.max(1, JOURS_AVANT_ATCHOUM - ecartActif(c.attente, aujourdhui())) + ' jour(s)' + (enVacances(aujourdhui()) ? ' de classe (pause pendant les vacances 🏖️)' : '') + '.</p>' : '') +
      '<p class="note">💎 ' + c.gemmes + ' gemme' + (c.gemmes > 1 ? 's' : '') + ' en réserve. Chaque série terminée en rapporte ' + GEMMES_SESSION + ', multipliées par ta jauge 🔥.</p>' + barreJauge() +
      '<p class="note">Elle monte d\'un cran chaque jour où tu termines une série, et redescend doucement d\'un cran par jour sans révision (sauf pendant les vacances 🏖️). Tes gemmes, elles, restent à toi. ' +
      MULTIPLICATEURS.filter(function (x) { return x[0] > 0; }).map(function (x) { return '×' + x[1] + ' dès ' + x[0] + ' crans'; }).join(', ') + '.</p>' +
      '<div class="saisie"><input id="nom-comp" maxlength="14" value="' + esc(c.nom) + '" aria-label="Nom de ton compagnon"><button class="btn secondaire" id="nom-ok">Renommer</button></div>' +
      '</section>' +
      '<h2>Accessoires</h2><p class="note">Chaque chapitre terminé (1re étoile) ouvre un cadeau surprise 🎁. Touche un accessoire gagné pour le mettre ou l\'enlever.</p>' +
      '<ul class="accessoires">' + listeAcc.map(function (a) {
        var A = ACCESSOIRES[a.id], ok = gagnes.indexOf(a.id) >= 0, mis = c.porte.indexOf(a.id) >= 0;
        return '<li><button class="acc' + (ok ? ' gagne' : '') + (mis ? ' porte' : '') + '" data-acc="' + a.id + '"' + (ok ? ' aria-pressed="' + mis + '"' : ' disabled') + '>' +
          '<span class="acc-emoji">' + (ok ? A.emoji : '🎁') + '</span><span><strong>' + (ok ? esc(A.nom) : 'Surprise !') + '</strong><small>' + esc(a.pour) +
          (ok ? (mis ? ' · porté' : ' · gagné') : a.avance ? ' · ' + esc(a.avance) : '') + '</small></span></button></li>';
      }).join('') + '</ul>' +
      '<p class="note">Tout reste sur ton appareil. Tu peux masquer ' + esc(c.nom) + ' dans ⚙️ Affichage et confort.</p>');
    $('#nourrir').onclick = function () {
      if (!nourrir()) return;
      var neutre = charge() === 0;
      ecranCompagnon(); rebond();
      alerteDouce(neutre ? '⚛️ Équilibré ! Autant de + que de −.' : hasard(['Miam, un électron !', 'Slurp ! Encore un ?', 'Un électron de plus sur l\'orbite !']));
    };
    $('#transmuter').onclick = function () {
      if (!transmuter()) return;
      ecranCompagnon(); rebond();
      alerteDouce('💥 Pouf ! Le neutron devient proton : ' + c.nom + ' est maintenant ' + ELEMENTS[c.z][1].toLowerCase() + ' !');
    };
    $('#nom-ok').onclick = function () {
      var v = $('#nom-comp').value.trim().slice(0, 14);
      if (v) { c.nom = v; sauver(); ecranCompagnon(); alerteDouce('Ton compagnon s\'appelle maintenant ' + v + '.'); }
    };
    $$('[data-acc]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-acc'), place = ACCESSOIRES[id].place;
        if (c.porte.indexOf(id) >= 0) c.porte = c.porte.filter(function (p) { return p !== id; });
        else c.porte = c.porte.filter(function (p) { return ACCESSOIRES[p].place !== place; }).concat([id]);
        sauver(); ecranCompagnon();
      };
    });
  }
  function rebond() { var g = $('#cp-grand'); if (g) { g.classList.remove('boing'); void g.offsetWidth; g.classList.add('boing'); } }
  function blocEquilibre() { // la balance protons / électrons
    var c = comp(), Z = numeroAtomique(), ne = Math.min(Z, c.electrons), q = Z - ne;
    return '<div class="balance"><span class="plateau p-plus"><strong>' + Z + '</strong> proton' + (Z > 1 ? 's' : '') + ' <b>+</b></span>' +
      '<span class="signe">' + (q > 0 ? '>' : '=') + '</span>' +
      '<span class="plateau p-moins"><strong>' + ne + '</strong> électron' + (ne > 1 ? 's' : '') + ' <b>−</b></span></div>' +
      '<p class="note">Noyau : ' + Z + ' p + ' + (MASSE[Z] - Z) + ' n' + (c.neutrons ? ' <strong>+ ' + c.neutrons + ' n en trop ☢️</strong>' : '') + ' · ' + (q > 0 ? 'Charge ' + q + '+ : c\'est l\'ion <strong>' + nomIon(Z, q) + '</strong>. Il lui faut ' + q + ' électron' + (q > 1 ? 's' : '') + ' de plus pour être neutre.'
        : 'Charge nulle : c\'est un <strong>atome neutre</strong>, il est équilibré.') + '</p>';
  }
  function ecranCroissance(haut) {
    var c = comp(), Z = numeroAtomique(), et = totalEtoiles(), max = CHAPITRES.length * 3;
    var cases = '';
    for (var z = 1; z <= Z_MAX; z++) {
      var p = caseTableau(z), e = ELEMENTS[z], etat_ = z < Z ? 'passe' : z === Z ? 'ici' : z === Z + 1 ? 'suivant' : 'futur';
      cases += '<button class="el el-' + etat_ + (z >= 57 && z <= 71 ? ' el-f' : '') + '" style="grid-row:' + p[0] + ';grid-column:' + p[1] + (z <= Z ? ';background:' + FAMILLES[e[2]][1] : '') + '" data-z="' + z + '" aria-label="' + e[1] + ', Z = ' + z + '">' +
        '<small>' + z + '</small>' + e[0] + '</button>';
    }
    rendre(haut + '<h1>Croissance de ' + esc(c.nom) + '</h1>' +
      '<p class="note">Chaque étoile gagnée dans un chapitre envoie un <strong>neutron</strong> à ' + esc(c.nom) +
      '. Avec une gemme 💎, il le transforme en <strong>proton</strong> : son numéro atomique Z augmente et il avance d\'une case dans le tableau périodique. Une autre gemme lui donne l\'électron qui le rend neutre.</p>' +
      '<p class="note">☢️ <strong>Pour de vrai ?</strong> Oui ! Dans certains noyaux instables, un neutron se transforme spontanément en proton en éjectant un électron : c\'est la <strong>radioactivité bêta moins (β⁻)</strong>. Le carbone 14, qui sert à dater les fossiles, devient ainsi de l\'azote 14. Pour ' + esc(c.nom) + ', c\'est ta gemme qui déclenche la transformation.</p>' +
      '<p class="cc-compteurs grand"><span>★ ' + et + (max ? ' / ' + max : '') + ' étoiles</span><span>Z = ' + Z + '</span></p>' +
      '<div class="tableau-perio" role="group" aria-label="Tableau périodique, 6 premières périodes">' + cases + '<span class="el-renvoi" style="grid-row:6;grid-column:3" aria-hidden="true">57-71</span></div>' +
      '<p class="legende-perio">' + Object.keys(FAMILLES).map(function (f) {
        return '<span><i style="background:' + FAMILLES[f][1] + '"></i>' + FAMILLES[f][0] + '</span>';
      }).join('') + '</p>' +
      '<div id="fiche-element" class="fiche-astre" aria-live="polite"></div>' +
      '<h2>Étoiles par chapitre</h2><ul class="points">' + CHAPITRES.map(function (ch) {
        return '<li><a class="lien-point" href="#/chapitre/' + esc(ch.id) + '"><span>' + esc(ch.titre) + '</span>' + etoilesTexte(etoilesChapitre(ch)) + '</a></li>';
      }).join('') + '</ul>' +
      '<p class="note">★ chaque question réussie au moins une fois · ★★ tout tient une semaine (J+7) · ★★★ tout tient un mois (J+30).</p>');
    function fiche(z) {
      var e = ELEMENTS[z], k = couches(z);
      $$('.el').forEach(function (b) { b.classList.toggle('choisi', +b.getAttribute('data-z') === z); });
      $('#fiche-element').innerHTML = z <= Z
        ? '<div class="fiche-el">' + dessinCompagnon({ z: z, porte: [], humeur: z === Z ? humeur() : 'content', sansCharge: true }) + '<div><h3>' + e[1] + ' (' + e[0] + ')</h3>' +
          '<p class="note">Z = ' + z + ' · ' + FAMILLES[e[2]][0] + ' · période ' + Math.min(6, caseTableau(z)[0]) + '</p>' +
          '<p class="note">Atome neutre : ' + z + ' proton' + (z > 1 ? 's' : '') + ' et ' + z + ' électron' + (z > 1 ? 's' : '') + '.</p><p class="note">Configuration électronique :</p>' + configurationParCouche(z) +
          '<p>' + esc(e[3]) + '</p></div></div>'
        : '<h3>' + e[1] + ' (' + e[0] + ') 🔒</h3><p class="note">Pour devenir ' + e[1].toLowerCase() + ', ' + esc(c.nom) + ' a besoin de ' + (z - Z) + ' proton' + (z - Z > 1 ? 's' : '') + ' de plus : ' + (z - Z) + ' étoile' + (z - Z > 1 ? 's' : '') + ' et autant de gemmes.</p>';
    }
    $$('.el').forEach(function (b) { b.onclick = function () { fiche(+b.getAttribute('data-z')); }; });
    fiche(Z);
  }

  // Fin de session : gemmes, croissance, accessoires
  function blocCompagnonFin() {
    if (!compagnonActif()) return '';
    var c = comp(), noyau = majNoyau(), r = verifierRecompenses(true), Z = numeroAtomique(), q = charge();
    var h = '<div class="fin-compagnon">' + dessinCompagnon({ humeur: c.neutrons ? 'lourd' : q > 0 ? 'affame' : 'ravi' }) +
      '<p class="nouveaute">💎 +' + r.gemmes + ' gemme' + (r.gemmes > 1 ? 's' : '') + ' pour ta série terminée' +
      '<br><small>' + (multiplicateur() > 1 ? GEMMES_SESSION + ' × ' + multiplicateur() + ' grâce à ta jauge 🔥' : 'Reviens demain : ta jauge 🔥 montera et tes gemmes doubleront !') + '</small></p>' + barreJauge() +
      (c.baisseJauge > 0 ? '<p class="note">🔥 Ta jauge avait un peu baissé pendant ta pause, et cette série vient de la relancer. Encore ' +
        (MULTIPLICATEURS.filter(function (x) { return x[0] > jauge(); }).map(function (x) { return (x[0] - jauge()) + ' jour' + (x[0] - jauge() > 1 ? 's' : '') + ' pour passer à ×' + x[1]; })[0] || 'un effort') + ' !</p>' : '');
    if (noyau.arrives) h += '<p class="nouveaute">★ Nouvelle étoile ! Elle envoie ' + (noyau.arrives > 1 ? noyau.arrives + ' neutrons' : 'un neutron') + ' à ' + esc(c.nom) + '. Transforme-' + (noyau.arrives > 1 ? 'les' : 'le') + ' en proton pour le faire grandir.</p>';
    r.accessoires.forEach(function (a) {
      h += '<p class="nouveaute">' + ACCESSOIRES[a.id].emoji + ' Nouvel accessoire : <strong>' + esc(ACCESSOIRES[a.id].nom) + '</strong><br><small>' + esc(a.pour) + '</small></p>';
    });
    h += '<p class="bulle">' + (c.neutrons ? 'Mon noyau gargouille ☢️ ! Tu as ' + c.gemmes + ' 💎.' : q > 0 ? 'Il me manque ' + q + ' électron' + (q > 1 ? 's' : '') + '. Tu as ' + c.gemmes + ' 💎 pour me nourrir !' : hasard(['Merci ! Je garde mes gemmes au chaud.', 'Session validée, atome satisfait.'])) + '</p>';
    return h + '<a class="btn large secondaire" href="#/compagnon">' + ((c.neutrons || q > 0) && c.gemmes ? 'S\'occuper de ' : 'Voir ') + esc(c.nom) + '</a></div>';
  }


  // ---------------------------------------------------------------- Mini-jeux d'Ato : ions et liaisons covalentes
  // Récompense : 1 💎 la première fois qu'un niveau est réussi (les gemmes viennent surtout des révisions).
  var NIVEAUX_IONS = [ // [Z, électrons visés (ion stable du lycée), indice]
    [11, 10, 'Une seule petite bille sur sa dernière couche… c\'est plus facile de la perdre que d\'en gagner 7 !'],
    [17, 18, 'Il lui manque si peu pour avoir 8 électrons sur sa couche externe…'],
    [12, 10, 'Deux électrons tout seuls en 3s : et s\'il s\'en débarrassait ?'],
    [8, 10, 'Six électrons de valence (2s² 2p⁴). Plus que deux pour faire un octet !'],
    [13, 10, 'Trois électrons sur la couche externe : les perdre, c\'est plus simple que d\'en gagner cinq.'],
    [9, 10, 'Sept sur huit : il n\'en manque qu\'un !'],
    [19, 18, 'Comme le sodium, mais une couche plus loin.'],
    [16, 18, 'Le soufre est sous l\'oxygène dans le tableau : il fait pareil !'],
    [3, 2, 'Pour le lithium, la règle c\'est le duet : 2 électrons, comme l\'hélium.'],
    [10, 10, 'Piège ! Regarde bien sa couche externe…']
  ];
  var VALENCE = { H: 1, C: 4, N: 3, O: 2, Cl: 1 };
  var EXTERNES = { H: 1, C: 4, N: 5, O: 6, Cl: 7 };
  var NIVEAUX_LIAISONS = [ // [formule, nom, atomes [symbole, x, y]]
    ['H₂', 'dihydrogène', [['H', -45, 0], ['H', 45, 0]]],
    ['HCl', 'chlorure d\'hydrogène', [['H', -50, 0], ['Cl', 50, 0]]],
    ['H₂O', 'eau', [['O', 0, -15], ['H', -65, 35], ['H', 65, 35]]],
    ['NH₃', 'ammoniac', [['N', 0, -20], ['H', -70, 30], ['H', 0, 60], ['H', 70, 30]]],
    ['CH₄', 'méthane', [['C', 0, 0], ['H', 0, -70], ['H', -75, 0], ['H', 75, 0], ['H', 0, 70]]],
    ['O₂', 'dioxygène', [['O', -45, 0], ['O', 45, 0]]],
    ['CO₂', 'dioxyde de carbone', [['O', -85, 0], ['C', 0, 0], ['O', 85, 0]]],
    ['N₂', 'diazote', [['N', -45, 0], ['N', 45, 0]]],
    ['HCN', 'cyanure d\'hydrogène', [['H', -90, 0], ['C', 0, 0], ['N', 90, 0]]],
    ['C₂H₄', 'éthylène', [['C', -40, 0], ['C', 40, 0], ['H', -95, -50], ['H', -95, 50], ['H', 95, -50], ['H', 95, 50]]]
  ];
  var jeuEnCours = null; // état du niveau affiché (non sauvegardé)
  function jeux() { var c = comp(); if (!c.jeux) c.jeux = { ions: {}, liaisons: {} }; return c.jeux; }
  function recompenseJeu(type, k) {
    var j = jeux();
    if (j[type][k]) return 0;
    j[type][k] = aujourdhui(); comp().gemmes += 1; sauver(); return 1;
  }
  function exposant(n) { return String(n).replace(/./g, function (x) { return '⁰¹²³⁴⁵⁶⁷⁸⁹'[x]; }); }
  function formuleIon(Z, ne) {
    var q = Z - ne, s = ELEMENTS[Z][0];
    if (!q) return s;
    return s + (Math.abs(q) > 1 ? exposant(Math.abs(q)) : '') + (q > 0 ? '⁺' : '⁻');
  }
  function couchesTexte(ne) {
    return configuration(ne);
  }
  function dessinIon(Z, ne, humeurJeu) { // atome du jeu : couches de l'ion, électrons en plus en bleu clair
    var R = Math.round(19 + 3 * Math.sqrt(Z)), k = couches(Math.max(1, ne)), s = '', ecart = 12, compte = 0;
    k.forEach(function (n, i) {
      var r = R + 10 + (i + 1) * ecart, pts = '';
      for (var e = 0; e < n; e++) {
        var a = 2 * Math.PI * e / n - Math.PI / 2 + i * 0.4; compte++;
        pts += '<circle cx="' + (r * Math.cos(a)).toFixed(1) + '" cy="' + (r * Math.sin(a)).toFixed(1) + '" r="3.8" class="' + (compte > Z ? 'cp-electron cp-gagne' : 'cp-electron') + '"/>';
      }
      s += '<circle r="' + r + '" class="cp-orbite"/>' + pts;
    });
    var q = Z - ne, vb = R + 10 + Math.max(1, k.length) * ecart + 12;
    s += '<circle r="' + R + '" fill="' + FAMILLES[ELEMENTS[Z][2]][1] + '" class="cp-corps"/>' + visage(humeurJeu, R) +
      '<text y="' + (R + 2 + 10 + Math.max(1, k.length) * ecart + 10) + '" class="cp-symbole">' + formuleIon(Z, ne) + '</text>';
    if (q) s += '<g class="cp-charge' + (q < 0 ? ' moins' : '') + '"><circle cx="' + (R * 0.85) + '" cy="' + (R * 0.85) + '" r="10"/><text x="' + (R * 0.85) + '" y="' + (R * 0.85 + 4) + '">' + (Math.abs(q) > 1 ? Math.abs(q) : '') + (q > 0 ? '+' : '−') + '</text></g>';
    return '<svg class="compagnon jeu-atome" viewBox="' + (-vb) + ' ' + (-vb) + ' ' + (2 * vb) + ' ' + (2 * vb + 14) + '" role="img" aria-label="' + ELEMENTS[Z][1] + ', ' + ne + ' électrons">' + s + '</svg>';
  }
  function ecranJeux(haut) {
    var j = jeux(), nI = Object.keys(j.ions).length, nL = Object.keys(j.liaisons).length;
    rendre(haut + '<h1>Les jeux d\'' + esc(comp().nom) + '</h1>' +
      '<p class="note">Chaque niveau réussi pour la première fois rapporte 1 💎.</p>' +
      '<a class="carte-jeu" href="#/compagnon/ions"><span class="cj-icone">⚡</span><span><strong>Ion ou pas ion ?</strong>' +
      '<small>Arrache ou donne des électrons pour rendre chaque atome stable, comme un gaz noble.</small><small>' + nI + ' / ' + NIVEAUX_IONS.length + ' niveaux réussis</small></span></a>' +
      '<a class="carte-jeu" href="#/compagnon/liaisons"><span class="cj-icone">🔗</span><span><strong>Les atomes se partagent</strong>' +
      '<small>Relie les atomes par des liaisons covalentes pour construire des molécules.</small><small>' + nL + ' / ' + NIVEAUX_LIAISONS.length + ' molécules construites</small></span></a>');
  }

  // Jeu des ions --------------------------------------------------------------------
  function jeuIons(haut, k) {
    var j = jeux();
    if (k == null) { k = 0; while (k < NIVEAUX_IONS.length - 1 && j.ions[NIVEAUX_IONS[k][0]]) k++; }
    var niv = NIVEAUX_IONS[k], Z = niv[0], el = ELEMENTS[Z];
    if (!jeuEnCours || jeuEnCours.type !== 'ions' || jeuEnCours.k !== k) jeuEnCours = { type: 'ions', k: k, ne: Z, essais: 0, fini: false };
    var g = jeuEnCours, q = Z - g.ne;
    var humeurJeu = g.fini ? 'ravi' : Math.abs(q) > 3 ? 'lourd' : q ? 'affame' : 'content';
    rendre(haut + '<nav class="ariane"><a href="#/compagnon/jeux">← Les jeux</a><span>Niveau ' + (k + 1) + ' / ' + NIVEAUX_IONS.length + '</span></nav>' +
      '<section class="jeu"><h1>⚡ Ion ou pas ion ?</h1>' +
      '<p>Aide l\'atome de <strong>' + el[1].toLowerCase() + '</strong> à devenir stable : sa couche externe doit être pleine, comme celle d\'un gaz noble.</p>' +
      '<div class="jeu-scene' + (g.fini ? ' gagne' : '') + '">' + dessinIon(Z, g.ne, humeurJeu) + '</div>' +
      '<p class="jeu-info">' + Z + ' protons · ' + g.ne + ' électron' + (g.ne > 1 ? 's' : '') + '</p>' + configurationParCouche(g.ne) + '<p class="jeu-info">' +
      (q ? 'Charge ' + (q > 0 ? '+' : '−') + Math.abs(q) + ' : c\'est l\'ion <strong>' + formuleIon(Z, g.ne) + '</strong>' : 'Charge nulle : c\'est l\'atome <strong>' + el[0] + '</strong>') + '</p>' +
      (g.fini ? '' : '<div class="actions-cp"><button class="btn" id="arracher"' + (g.ne <= 0 ? ' disabled' : '') + '><span>− e⁻</span><small>Arracher un électron</small></button>' +
        '<button class="btn" id="donner"' + (g.ne >= Z + 4 ? ' disabled' : '') + '><span>+ e⁻</span><small>Donner un électron</small></button></div>' +
        '<button class="btn large vert" id="valider-ion">C\'est stable !</button>') +
      '<div id="retour-jeu" aria-live="polite">' + (g.message || '') + '</div></section>');
    if (!g.fini) {
      $('#arracher').onclick = function () { g.ne--; g.message = ''; jeuIons(haut, k); };
      $('#donner').onclick = function () { g.ne++; g.message = ''; jeuIons(haut, k); };
      $('#valider-ion').onclick = function () {
        g.essais++;
        if (g.ne === niv[1]) {
          g.fini = true;
          var gain = recompenseJeu('ions', Z);
          g.message = '<p class="nouveaute">🎉 ' + (Z === 10 ? 'Exactement : le néon est un gaz noble, il est déjà stable et ne forme pas d\'ion !' :
            'Bravo ! <strong>' + formuleIon(Z, g.ne) + '</strong> a la même couche externe que ' + ELEMENTS[[2, 10, 18][[2, 10, 18].indexOf(g.ne)]][1].toLowerCase() + '.') +
            (gain ? '<br>+1 💎 pour ' + esc(comp().nom) : '') + '</p>' +
            (k < NIVEAUX_IONS.length - 1 ? '<button class="btn large" id="suivant">Niveau suivant</button>' : '<p>Tu as fini tous les niveaux ! ' + esc(comp().nom) + ' est fier de toi.</p>');
        } else {
          g.message = '<p class="indice">🤔 ' + (g.essais === 1 ? hasard(['Pas encore stable…', 'Hmm, ça gigote encore !', 'Presque… mais sa couche externe n\'est pas pleine.']) : esc(niv[2])) + '</p>';
        }
        jeuIons(haut, k);
        var b = $('#suivant'); if (b) b.onclick = function () { jeuEnCours = null; jeuIons(haut, k + 1); };
      };
    } else {
      var b = $('#suivant'); if (b) b.onclick = function () { jeuEnCours = null; jeuIons(haut, k + 1); };
    }
  }

  // Jeu des liaisons covalentes --------------------------------------------------------
  function jeuLiaisons(haut, k) {
    var j = jeux();
    if (k == null) { k = 0; while (k < NIVEAUX_LIAISONS.length - 1 && j.liaisons[NIVEAUX_LIAISONS[k][0]]) k++; }
    var niv = NIVEAUX_LIAISONS[k], at = niv[2];
    if (!jeuEnCours || jeuEnCours.type !== 'liaisons' || jeuEnCours.k !== k) jeuEnCours = { type: 'liaisons', k: k, liens: {}, choisi: -1, fini: false };
    var g = jeuEnCours;
    function nbLiaisons(i) { var n = 0; Object.keys(g.liens).forEach(function (cle) { var p = cle.split('-'); if (+p[0] === i || +p[1] === i) n += g.liens[cle]; }); return n; }
    function libres(i) { return VALENCE[at[i][0]] - nbLiaisons(i); }
    var svg = '';
    Object.keys(g.liens).forEach(function (cle) {
      var p = cle.split('-'), a = at[+p[0]], b = at[+p[1]], n = g.liens[cle];
      var dx = b[1] - a[1], dy = b[2] - a[2], L = Math.sqrt(dx * dx + dy * dy), nx = -dy / L, ny = dx / L;
      for (var t = 0; t < n; t++) {
        var d = (t - (n - 1) / 2) * 7;
        svg += '<line x1="' + (a[1] + nx * d) + '" y1="' + (a[2] + ny * d) + '" x2="' + (b[1] + nx * d) + '" y2="' + (b[2] + ny * d) + '" class="liaison" data-lien="' + cle + '"/>';
      }
      svg += '<line x1="' + a[1] + '" y1="' + a[2] + '" x2="' + b[1] + '" y2="' + b[2] + '" class="liaison-zone" data-lien="' + cle + '"/>';
    });
    at.forEach(function (a, i) {
      var r = a[0] === 'H' ? 17 : 23, f = libres(i), pts = '';
      for (var e = 0; e < f; e++) { var an = -Math.PI / 2 + e * 2 * Math.PI / Math.max(f, 1) + 0.6; pts += '<circle cx="' + ((r + 7) * Math.cos(an)).toFixed(1) + '" cy="' + ((r + 7) * Math.sin(an)).toFixed(1) + '" r="3.5" class="celibataire"/>'; }
      var Z = { H: 1, C: 6, N: 7, O: 8, Cl: 17 }[a[0]];
      svg += '<g class="atome-jeu' + (g.choisi === i ? ' choisi' : '') + (f === 0 ? ' plein' : '') + '" data-atome="' + i + '" transform="translate(' + a[1] + ' ' + a[2] + ')" tabindex="0" role="button" aria-label="' + ELEMENTS[Z][1] + ', ' + f + ' liaison' + (f > 1 ? 's' : '') + ' à faire">' +
        '<circle r="' + r + '" fill="' + FAMILLES[ELEMENTS[Z][2]][1] + '"/><text y="5">' + a[0] + '</text>' + pts + '</g>';
    });
    var total = at.reduce(function (s, a, i) { return s + Math.max(0, libres(i)); }, 0);
    rendre(haut + '<nav class="ariane"><a href="#/compagnon/jeux">← Les jeux</a><span>Molécule ' + (k + 1) + ' / ' + NIVEAUX_LIAISONS.length + '</span></nav>' +
      '<section class="jeu"><h1>🔗 Construis : ' + niv[0] + '</h1>' +
      '<p>Touche un atome, puis un autre, pour les relier par une <strong>liaison covalente</strong> (un doublet d\'électrons partagé). Touche deux fois les mêmes pour une liaison double. Touche une liaison pour l\'enlever.</p>' +
      '<p class="note">Les petits points : les électrons célibataires de chaque atome, qui attendent une liaison. H en fait 1, O 2, N 3, C 4, Cl 1.</p>' +
      '<div class="jeu-scene molecule' + (g.fini ? ' gagne' : '') + '"><svg viewBox="-130 -100 260 200" role="group" aria-label="Atomes à relier">' + svg + '</svg></div>' +
      (g.fini ? '' : '<p class="jeu-info">' + (total ? total + ' électron' + (total > 1 ? 's' : '') + ' célibataire' + (total > 1 ? 's' : '') + ' à associer' : 'Tous les électrons sont associés !') + '</p>' +
        '<div class="actions-cp"><button class="btn secondaire" id="effacer-mol">Tout recommencer</button><button class="btn vert" id="valider-mol">Molécule finie !</button></div>') +
      '<div id="retour-jeu" aria-live="polite">' + (g.message || '') + '</div></section>');
    function relancer() { jeuLiaisons(haut, k); }
    if (g.fini) { var bs = $('#suivant'); if (bs) bs.onclick = function () { jeuEnCours = null; jeuLiaisons(haut, k + 1); }; return; }
    $$('[data-atome]').forEach(function (el) {
      function toucher() {
        var i = +el.getAttribute('data-atome'); g.message = '';
        if (g.choisi < 0) { g.choisi = i; return relancer(); }
        if (g.choisi === i) { g.choisi = -1; return relancer(); }
        var a = Math.min(g.choisi, i), b = Math.max(g.choisi, i), cle = a + '-' + b;
        if (libres(a) < 1 || libres(b) < 1) {
          g.message = '<p class="indice">🙅 ' + (libres(a) < 1 ? at[a][0] : at[b][0]) + ' n\'a plus d\'électron célibataire à partager !</p>';
        } else if ((g.liens[cle] || 0) >= 3) {
          g.message = '<p class="indice">Une liaison triple, c\'est le maximum !</p>';
        } else g.liens[cle] = (g.liens[cle] || 0) + 1;
        g.choisi = -1; relancer();
      }
      el.addEventListener('click', toucher);
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toucher(); } });
    });
    $$('.liaison-zone').forEach(function (l) {
      l.addEventListener('click', function () {
        var cle = l.getAttribute('data-lien'); g.liens[cle]--; if (!g.liens[cle]) delete g.liens[cle]; g.choisi = -1; g.message = ''; relancer();
      });
    });
    $('#effacer-mol').onclick = function () { g.liens = {}; g.choisi = -1; g.message = ''; relancer(); };
    $('#valider-mol').onclick = function () {
      var reste = at.map(function (a, i) { return libres(i); });
      // tous reliés en une seule molécule ?
      var vu = { 0: 1 }, pile = [0];
      while (pile.length) {
        var x = pile.pop();
        Object.keys(g.liens).forEach(function (cle) { var p = cle.split('-').map(Number); var y = p[0] === x ? p[1] : p[1] === x ? p[0] : -1; if (y >= 0 && !vu[y]) { vu[y] = 1; pile.push(y); } });
      }
      if (reste.some(function (r) { return r > 0; })) {
        var i = reste.findIndex(function (r) { return r > 0; });
        g.message = '<p class="indice">🤔 ' + at[i][0] + ' a encore ' + reste[i] + ' électron' + (reste[i] > 1 ? 's' : '') + ' célibataire' + (reste[i] > 1 ? 's' : '') + '. ' +
          (at[i][0] === 'H' ? 'L\'hydrogène veut un duet : 1 liaison.' : 'Il lui faut ' + VALENCE[at[i][0]] + ' liaisons en tout pour son octet.') + '</p>';
      } else if (Object.keys(vu).length < at.length) {
        g.message = '<p class="indice">Tous les électrons sont associés… mais ça fait plusieurs molécules ! Il en faut une seule : ' + niv[0] + '.</p>';
      } else {
        g.fini = true;
        var gain = recompenseJeu('liaisons', niv[0]);
        var dnl = at.map(function (a) { return (EXTERNES[a[0]] - VALENCE[a[0]]) / 2; });
        var details = at.map(function (a, i) { return a[0]; }).filter(function (s, i, t) { return t.indexOf(s) === i; }).map(function (s) {
          var i = at.findIndex(function (a) { return a[0] === s; });
          return s + ' : ' + VALENCE[s] + ' liaison' + (VALENCE[s] > 1 ? 's' : '') + (dnl[i] ? ' + ' + dnl[i] + ' doublet' + (dnl[i] > 1 ? 's' : '') + ' non liant' + (dnl[i] > 1 ? 's' : '') : '') + (s === 'H' ? ' → duet' : ' → octet');
        }).join(' · ');
        g.message = '<p class="nouveaute">🎉 Bravo, voici la molécule de <strong>' + niv[1] + '</strong> (' + niv[0] + ') !<br><small>' + details + '</small>' +
          (gain ? '<br>+1 💎 pour ' + esc(comp().nom) : '') + '</p>' +
          (k < NIVEAUX_LIAISONS.length - 1 ? '<button class="btn large" id="suivant">Molécule suivante</button>' : '<p>Toutes les molécules sont construites. Chapeau, chimiste !</p>');
      }
      relancer();
    };
  }

  // ---------------------------------------------------------------- Quoi de neuf (montré une fois après une mise à jour)
  var NOUVEAUTES_ID = '1.3.0';
  function quoiDeNeuf(forcer) {
    if (!forcer && etat.nouveautesVues === NOUVEAUTES_ID) return;
    // nouvel élève : rien de « nouveau » pour lui, on ne montre pas la page
    if (!forcer && !Object.keys(etat.items || {}).length) { etat.nouveautesVues = NOUVEAUTES_ID; sauver(); return; }
    var m = $('#modale'), noel = periodeNoel(), ato = compagnonActif();
    m.innerHTML = '<div class="modale-boite quoi-de-neuf' + (noel ? ' noel' : '') + '" role="dialog" aria-modal="true" aria-labelledby="qdn-titre">' +
      (noel ? '<p class="guirlande" aria-hidden="true">🎄 ✨ 🎁 ❄️ 🎄 ✨ 🎁 ❄️ 🎄</p>' : '') +
      '<h2 id="qdn-titre">' + (noel ? 'Joyeux Noël ! Voici ta mise à jour 🎁' : 'Quoi de neuf ?') + '</h2>' +
      (ato ? '<div class="qdn-ato">' + dessinCompagnon({ humeur: 'ravi' }) + '<p class="bulle">Salut ! Je suis ' + esc(comp().nom) + ', ton nouveau compagnon de révision.</p></div>' : '') +
      '<ul class="qdn-liste">' +
      (ato ? '<li><strong>⚛️ Ato, ton atome de compagnie</strong> : il grandit dans le tableau périodique grâce à tes étoiles. Garde-le neutre en lui donnant des électrons !</li>' : '') +
      '<li><strong>★ Des étoiles</strong> : jusqu\'à 3 par chapitre, quand tes réponses tiennent dans le temps.</li>' +
      (ato ? '<li><strong>💎 Des gemmes et une jauge 🔥</strong> : chaque série terminée rapporte des gemmes, multipliées si tu révises plusieurs jours de suite.</li>' +
        '<li><strong>🎮 Deux mini-jeux</strong> : fabrique des ions et construis des molécules.</li>' : '') +
      (ASTRES.length > 1 ? '<li><strong>✦ La galaxie des chapitres</strong> : vois comment les chapitres sont reliés (bouton Galaxie sur l\'accueil).</li>' : '') +
      '<li><strong>Ta progression est gardée</strong> : rien n\'a été effacé.</li></ul>' +
      (noel ? '<p class="decompte-noel grand"></p>' : '') +
      (noel ? '<p class="note">Bonnes vacances ! Une petite série par jour suffit pour garder ta jauge au chaud. ❄️</p>' : '') +
      '<div class="actions-cp">' + (ato ? '<a class="btn" href="#/compagnon" id="qdn-ato">Découvrir ' + esc(comp().nom) + '</a>' : '') +
      '<button class="btn secondaire" id="qdn-ok">' + (ato ? 'Plus tard' : 'C\'est parti !') + '</button></div></div>';
    m.hidden = false;
    function fermer() { etat.nouveautesVues = NOUVEAUTES_ID; sauver(); m.hidden = true; m.innerHTML = ''; }
    $('#qdn-ok').onclick = fermer;
    if ($('#qdn-ato')) $('#qdn-ato').onclick = function () { fermer(); };
    $('#qdn-ok').focus({ preventScroll: true }); $('.quoi-de-neuf').scrollTop = 0; if (noel) animerDecompte();
  }
  // Flocons de neige (décor seulement, coupé si l'élève a demandé moins d'animations)
  function neige() {
    if (!periodeNoel() || $('.neige')) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var d = document.createElement('div'); d.className = 'neige'; d.setAttribute('aria-hidden', 'true');
    var h = ''; for (var i = 0; i < 18; i++) {
      h += '<span style="left:' + (hash('f' + i) % 100) + '%;animation-duration:' + (9 + hash('d' + i) % 9) + 's;animation-delay:-' + (hash('t' + i) % 12) + 's;font-size:' + (8 + hash('s' + i) % 9) + 'px">❄</span>';
    }
    d.innerHTML = h; document.body.appendChild(d);
    document.body.classList.add('noel');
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
      (conf('compagnon') !== false ? bascule('compagnon', 'Afficher mon compagnon', 'Le petit atome de l\'accueil, qui grandit avec tes réussites.') : '') +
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
    else if (h[0] === 'compagnon' && compagnonActif()) ecranCompagnon(h[1]);
    else if (h[0] === 'sauvegarde') ecranSauvegarde();
    else ecranAccueil();
    bandeauNoel(h[0]);
    $('#app').focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- Vacances de Noël (du 15/12 au 6/01)
  // Décompte jusqu'à Noël, petit bandeau sur l'accueil.
  // Disparaît tout seul après le 6 janvier. ?noel=1 pour tester hors saison.
  var NOEL_ID = 'noel-2026';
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
    b.onclick = function () { quoiDeNeuf(true); };
    $('#app').insertBefore(b, $('#app').firstChild); animerDecompte();
  }

  // ---------------------------------------------------------------- Démarrage
  charger(); appliquerReglages();
  chargerChapitres().then(function (chaps) {
    indexer(chaps);
    window.addEventListener('hashchange', router);
    router();
    neige();
    quoiDeNeuf();
  }).catch(function (e) {
    console.error(e);
    rendre('<p class="rate">Impossible de charger les chapitres. Vérifie ta connexion pour la première ouverture.</p>');
  });
  // Demande au navigateur de ne pas effacer la progression (Safari peut vider le stockage d'un site
  // non installé après 7 jours sans visite). Sans effet visible, sans question à l'élève.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('Service worker', e); });
  }
  // Pour les tests et la page professeur à venir
  window.PCDP = { evaluer: evaluer, lireNombre: lireNombre, fmtNombre: fmtNombre, diagnostiquer: diagnostiquer, composerSession: composerSession, etat: function () { return etat; } };
})();
