/* Page professeur — Physique-chimie de poche
 * 1. Ma classe : générer les clés élèves (avec un mot secret) et garder la correspondance clé → élève.
 * 2. Lire les envois : réponses du formulaire Google (feuille publiée en CSV) ou codes collés à la main.
 * Tout se passe dans ce navigateur : la liste de classe et le mot secret restent sur cet ordinateur. */
(function () {
  'use strict';
  function $(s) { return document.querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Même empreinte que dans app.js
  function hash(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) { var c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    return h1 >>> 0;
  }
  function controle(t) { return ('000' + (hash(t + '|pcdp-semaine') % 46656).toString(36).toUpperCase()).slice(-3); }
  function deB64url(t) {
    t = t.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '=';
    var bin = atob(t), o = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o;
  }
  function decoderSauvegarde(lettre, corps) {
    var o = deB64url(corps);
    var p = lettre === 'Z' ? new Response(new Blob([o]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer().then(function (b) { return new Uint8Array(b); }) : Promise.resolve(o);
    return p.then(function (x) { return nettoyerSauvegarde(JSON.parse(new TextDecoder().decode(x))); });
  }
  // Un code de sauvegarde vient d'un formulaire public : on ne garde que des valeurs du bon type
  // (nombres, dates AAAA-MM-JJ, textes courts) avant de l'afficher, pour qu'aucun code trafiqué
  // ne puisse injecter du HTML ou du script dans la page professeur.
  function nettoyerSauvegarde(d) {
    if (!d || typeof d !== 'object' || d.version !== 1 || !d.items || typeof d.items !== 'object') throw new Error('contenu');
    function nb(v) { v = +v; return isFinite(v) ? v : 0; }
    function jour(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; }
    function txt(v, n) { return typeof v === 'string' ? v.slice(0, n || 20) : ''; }
    var e = { version: 1, cle: txt(d.cle, 12), exporte: jour(d.exporte), items: {}, erreurs: {}, journal: {},
      serie: { jours: nb(d.serie && d.serie.jours) },
      derniereSession: d.derniereSession ? { date: jour(d.derniereSession.date) } : null };
    Object.keys(d.items).forEach(function (id) {
      var t = d.items[id] || {};
      e.items[String(id).slice(0, 60)] = { b: nb(t.b), n: nb(t.n), ok: nb(t.ok), err: nb(t.err), niv3ok: t.niv3ok === true, dernierOk: t.dernierOk === true ? true : t.dernierOk === false ? false : undefined };
    });
    Object.keys(d.erreurs || {}).forEach(function (k) { if (/^[A-Z][0-9]{1,2}$/.test(k)) e.erreurs[k] = nb(d.erreurs[k]); });
    Object.keys(d.journal || {}).forEach(function (j) {
      var x = d.journal[j] || {}; if (jour(j)) e.journal[j] = { s: nb(x.s), q: nb(x.q), ok: nb(x.ok), min: nb(x.min) };
    });
    return e;
  }
  function semaineIso(j) {
    var p = j.split('-'), t = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])), d = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - d); var an = t.getUTCFullYear();
    var sem = Math.ceil(((t - Date.UTC(an, 0, 1)) / 864e5 + 1) / 7);
    return an + '-S' + ('0' + sem).slice(-2);
  }
  function date(j) { return j ? j.split('-').reverse().join('/') : '—'; }
  var ST = { get: function (k) { try { return localStorage.getItem('pcdp-prof-' + k) || ''; } catch (e) { return ''; } },
             set: function (k, v) { try { localStorage.setItem('pcdp-prof-' + k, v); } catch (e) {} } };

  // ---------------------------------------------------------------- Clés élèves
  var ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans 0/O, 1/I/L
  function sceau(debut, secret) { var h = hash(debut + '|' + secret), s = ''; for (var i = 0; i < 3; i++) { s += ALPHA[h % ALPHA.length]; h = Math.floor(h / ALPHA.length); } return s; }
  function nouvelleCle(secret, deja) {
    var d; do { d = ''; for (var i = 0; i < 3; i++) d += ALPHA[Math.floor(Math.random() * ALPHA.length)]; } while (deja[d]);
    deja[d] = 1; return d + '-' + sceau(d, secret);
  }
  function cleAuthentique(cle, secret) { var m = /^([A-Z0-9]{3})-?([A-Z0-9]{3})$/.exec(cle || ''); return !!(m && secret && sceau(m[1], secret) === m[2]); }
  function classe() { // clé (sans tiret) -> nom
    var t = {}; ST.get('classe').split('\n').forEach(function (l) { var p = l.split(/[;\t,]/); if (p[0] && p[0].trim()) t[p[0].trim().toUpperCase().replace('-', '')] = (p[1] || '').trim(); }); return t;
  }
  function nomDe(cle) { return classe()[String(cle || '').replace('-', '')] || ''; }

  // ---------------------------------------------------------------- Chapitres du parcours
  var CHAPITRES = [], ITEMS = {}, SAVOIRS = {}, INFO = {};
  function charger() {
    return fetch('chapitres/parcours.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (l) {
      var pid = (l.parcours || l)[0].id;
      return fetch('chapitres/' + pid + '/index.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (idx) {
        INFO = Array.isArray(idx) ? {} : idx;
        return Promise.all((idx.chapitres || idx).filter(function (c) { return !c.a_venir; }).map(function (c) {
          return fetch('chapitres/' + pid + '/' + (c.fichier || c.id + '.json'), { cache: 'no-cache' }).then(function (r) { return r.json(); });
        }));
      });
    }).then(function (chaps) {
      CHAPITRES = chaps.sort(function (a, b) { return (a.ordre || 0) - (b.ordre || 0); });
      CHAPITRES.forEach(function (ch) {
        (ch.savoirs || []).forEach(function (s) { SAVOIRS[s.id] = { savoir: s, chap: ch }; });
        (ch.cartes || []).concat(ch.exercices || []).forEach(function (x) { ITEMS[x.id] = { item: x, chap: ch }; });
      });
    });
  }
  // Mêmes règles que l'appli
  function niveauSavoir(e, sid) {
    var ids = Object.keys(ITEMS).filter(function (id) { return ITEMS[id].item.savoir === sid; });
    var vus = ids.filter(function (id) { return e.items[id] && e.items[id].n > 0; });
    if (!vus.length) return 'nonvu';
    var fragile = 2 * vus.filter(function (id) { return e.items[id].dernierOk === false; }).length >= vus.length;
    var tous = vus.length === ids.length && Math.min.apply(null, vus.map(function (id) { return e.items[id].b; })) >= 4;
    if (tous && SAVOIRS[sid].savoir.nature === 'procedural') {
      var en = ids.filter(function (id) { return ITEMS[id].item.type === 'enchainement'; });
      if (en.length && !en.some(function (id) { return e.items[id].niv3ok; })) tous = false;
    }
    return tous ? 'acquis' : fragile ? 'fragile' : 'encours';
  }
  var NIV = { nonvu: 'non vu', fragile: 'fragile', encours: 'en cours', acquis: 'acquis' };
  function progression(e, ch) {
    var ids = (ch.cartes || []).concat(ch.exercices || []).map(function (x) { return x.id; }); if (!ids.length) return 0;
    var t = 0; ids.forEach(function (id) { var s = e.items[id]; if (s && s.b >= 0) t += (s.b + 1) / 6; });
    return Math.round(100 * t / ids.length);
  }

  // ---------------------------------------------------------------- Lecture des envois
  var LIGNES_CSV = [];
  function lire(texte) {
    var secret = ST.get('secret');
    var sauvegardes = [], m, re = /PCDP1([ZJ])\.([A-Za-z0-9_-]+)/g;
    while ((m = re.exec(texte))) sauvegardes.push(m);
    var semaines = [], vus = {}, rs = /\b(([A-Z0-9]{3}-?[A-Z0-9]{3,4}|SANS-CLE)-S(\d{2})(\d{2})-(\d+)-(\d+)-(\d+)-(\d+)-(\d+))-([0-9A-Z]{3})\b/g;
    while ((m = rs.exec(texte))) { if (!vus[m[0]]) { vus[m[0]] = 1; semaines.push(m); } }
    semaines.sort(function (a, b) { return (nomDe(a[2]) || a[2]).localeCompare(nomDe(b[2]) || b[2]) || (a[3] + a[4]).localeCompare(b[3] + b[4]); });
    return Promise.all(sauvegardes.map(function (x) { return decoderSauvegarde(x[1], x[2]).catch(function () { return null; }); })).then(function (eleves) {
      // une seule sauvegarde par clé : la plus récente
      var parCle = {}, illisibles = 0;
      eleves.forEach(function (e) { if (!e) { illisibles++; return; } var k = (e.cle || '?').replace('-', ''); if (!parCle[k] || (e.exporte || '') >= (parCle[k].exporte || '')) parCle[k] = e; });
      var lus = Object.keys(parCle).map(function (k) { return parCle[k]; }).sort(function (a, b) { return (nomDe(a.cle) || a.cle || '').localeCompare(nomDe(b.cle) || b.cle || ''); });
      function marque(cle) { return secret ? (cleAuthentique(cle, secret) ? '' : ' <span class="ko" title="Cette clé n\'a pas été générée avec ton mot secret">⚠ clé inconnue</span>') : ''; }
      var h = '';
      LIGNES_CSV = [['type', 'eleve', 'cle', 'semaine', 'sessions', 'questions', 'reussite_%', 'minutes', 'notions_acquises', 'code_valide', 'derniere_session']];
      if (semaines.length) {
        h += '<h2>Anciens codes de la semaine (' + semaines.length + ')</h2><div class="defile"><table class="tableau"><tr><th>Élève</th><th>Clé</th><th>Semaine</th><th>Sessions</th><th>Questions</th><th>Réussite</th><th>Minutes</th><th>Notions acquises</th><th>Code</th></tr>' +
          semaines.map(function (s) {
            var valide = controle(s[1]) === s[10], q = +s[6], ok = +s[7];
            LIGNES_CSV.push(['semaine', nomDe(s[2]), s[2], '20' + s[3] + '-S' + s[4], s[5], q, q ? Math.round(100 * ok / q) : '', s[8], s[9], valide ? 'oui' : 'non', '']);
            return '<tr><td>' + esc(nomDe(s[2]) || '—') + '</td><td>' + esc(s[2]) + marque(s[2]) + '</td><td>S' + (+s[4]) + ' (20' + s[3] + ')</td><td class="n">' + s[5] + '</td><td class="n">' + q + '</td><td class="n">' + (q ? Math.round(100 * ok / q) + ' %' : '—') +
              '</td><td class="n">' + s[8] + '</td><td class="n">' + s[9] + '</td><td>' + (valide ? '<span class="ok">✔</span>' : '<span class="ko">✖ modifié</span>') + '</td></tr>';
          }).join('') + '</table></div>';
      }
      // Travail par semaine, recalculé à partir du journal des sauvegardes
      var lignesSem = [];
      lus.forEach(function (e) {
        var parSem = {};
        Object.keys(e.journal || {}).forEach(function (j) {
          var w = semaineIso(j), x = e.journal[j], t = parSem[w] || (parSem[w] = { s: 0, q: 0, ok: 0, min: 0 });
          t.s += x.s; t.q += x.q; t.ok += x.ok; t.min += x.min;
        });
        Object.keys(parSem).sort().reverse().forEach(function (w) { lignesSem.push({ e: e, w: w, t: parSem[w] }); });
      });
      if (lignesSem.length) {
        h += '<h2>Travail par semaine</h2><div class="defile"><table class="tableau"><tr><th>Élève</th><th>Clé</th><th>Semaine</th><th>Sessions</th><th>Questions</th><th>Réussite</th><th>Minutes</th></tr>' +
          lignesSem.map(function (l) {
            var t = l.t, w = l.w.split('-S');
            LIGNES_CSV.push(['semaine', nomDe(l.e.cle), l.e.cle || '', l.w, t.s, t.q, t.q ? Math.round(100 * t.ok / t.q) : '', t.min, '', '', '']);
            return '<tr><td>' + esc(nomDe(l.e.cle) || '—') + '</td><td>' + esc(l.e.cle || '(sans clé)') + '</td><td>S' + (+w[1]) + ' (' + w[0] + ')</td><td class="n">' + t.s + '</td><td class="n">' + t.q +
              '</td><td class="n">' + (t.q ? Math.round(100 * t.ok / t.q) + ' %' : '—') + '</td><td class="n">' + t.min + '</td></tr>';
          }).join('') + '</table></div>';
      }
      if (lus.length || illisibles) {
        h += '<h2>Progression (dernière sauvegarde de chaque élève : ' + lus.length + (illisibles ? ', ' + illisibles + ' illisible' + (illisibles > 1 ? 's' : '') : '') + ')</h2><div class="defile"><table class="tableau"><tr><th>Élève</th><th>Clé</th><th>Envoyé le</th><th>Dernière session</th><th>Série</th><th>Questions</th><th>Réussite</th>' +
          CHAPITRES.map(function (ch) { return '<th>' + esc(ch.titre) + '</th>'; }).join('') + '<th>Notions acquises</th></tr>' +
          lus.map(function (e) {
            var q = 0, ok = 0, ns = 0, mn = 0; Object.keys(e.journal || {}).forEach(function (j) { var x = e.journal[j]; q += x.q; ok += x.ok; ns += x.s; mn += x.min; });
            var acq = Object.keys(SAVOIRS).filter(function (sid) { return niveauSavoir(e, sid) === 'acquis'; }).length;
            LIGNES_CSV.push(['progression', nomDe(e.cle), e.cle || '', '', ns, q, q ? Math.round(100 * ok / q) : '', mn, acq, '', e.derniereSession ? e.derniereSession.date : '']);
            return '<tr><td>' + esc(nomDe(e.cle) || '—') + '</td><td>' + esc(e.cle || '(sans clé)') + marque(e.cle) + '</td><td>' + date(e.exporte) + '</td><td>' + date(e.derniereSession && e.derniereSession.date) + '</td><td class="n">' + ((e.serie && e.serie.jours) || 0) + ' j</td><td class="n">' + q +
              '</td><td class="n">' + (q ? Math.round(100 * ok / q) + ' %' : '—') + '</td>' + CHAPITRES.map(function (ch) { return '<td class="n">' + progression(e, ch) + ' %</td>'; }).join('') +
              '<td class="n">' + acq + ' / ' + Object.keys(SAVOIRS).length + '</td></tr>';
          }).join('') + '</table></div>' +
          lus.map(function (e) {
            var errs = Object.keys(e.erreurs || {}).sort(function (a, b) { return e.erreurs[b] - e.erreurs[a]; }).slice(0, 5);
            return '<details><summary>' + esc(nomDe(e.cle) || e.cle || '(sans clé)') + ' : détail par notion</summary>' + CHAPITRES.map(function (ch) {
              return '<h3>' + esc(ch.titre) + '</h3><ul class="points">' + (ch.savoirs || []).map(function (s) {
                var n = niveauSavoir(e, s.id); return '<li><span>' + esc(s.titre) + '</span><span class="niveau n-' + n + '">' + NIV[n] + '</span></li>';
              }).join('') + '</ul>';
            }).join('') + '<p class="note">Erreurs les plus fréquentes : ' + (errs.length ? errs.map(function (c) { return esc(c) + ' (' + e.erreurs[c] + '×)'; }).join(', ') : 'aucune') + '</p></details>';
          }).join('');
      }
      if (!h) h = '<p class="rate">Aucun code reconnu.</p>';
      $('#resultats').innerHTML = h;
      $('#csv').hidden = LIGNES_CSV.length < 2;
    });
  }
  function telecharger(nom, lignes) {
    // une cellule qui commence par = + - @ serait lue comme une formule par le tableur : on la préfixe d'une apostrophe
    var csv = lignes.map(function (l) { return l.map(function (v) { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }).join(';'); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = nom; a.click();
  }

  // ---------------------------------------------------------------- Interface
  function brancher() {
    $('#secret').value = ST.get('secret');
    $('#classe').value = ST.get('classe');
    $('#secret').onchange = function () { ST.set('secret', this.value.trim()); };
    $('#classe').onchange = function () { ST.set('classe', this.value); };
    $('#generer').onclick = function () {
      var secret = $('#secret').value.trim(); if (secret.length < 6) { alert('Choisis d\'abord un mot secret d\'au moins 6 caractères (et garde-le).'); return; }
      ST.set('secret', secret);
      var noms = $('#noms').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      var deja = {}; Object.keys(classe()).forEach(function (k) { deja[k.slice(0, 3)] = 1; });
      var lignes = noms.map(function (n) { return nouvelleCle(secret, deja) + ' ; ' + n; });
      $('#classe').value = ($('#classe').value.trim() ? $('#classe').value.trim() + '\n' : '') + lignes.join('\n');
      ST.set('classe', $('#classe').value); $('#noms').value = '';
    };
    $('#exporter-classe').onclick = function () {
      telecharger('cles-eleves.csv', [['cle', 'eleve']].concat($('#classe').value.split('\n').filter(function (l) { return l.trim(); }).map(function (l) { var p = l.split(/[;\t,]/); return [p[0].trim(), (p[1] || '').trim()]; })));
    };
    var feuille = INFO.collecte && INFO.collecte.feuille_csv;
    $('#lire-formulaire').hidden = !feuille;
    $('#lire-formulaire').onclick = function () {
      $('#resultats').innerHTML = '<p class="note">Lecture des réponses…</p>';
      fetch(feuille + (feuille.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now()).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then(lire).catch(function () { $('#resultats').innerHTML = '<p class="rate">Impossible de lire la feuille de réponses. Vérifie qu\'elle est publiée sur le web au format CSV, ou colle les réponses à la main.</p>'; });
    };
    $('#lire').onclick = function () { lire($('#codes').value); };
    $('#csv').onclick = function () { telecharger('suivi-eleves.csv', LIGNES_CSV); };
  }
  charger().then(brancher).catch(function () {
    $('#resultats').innerHTML = '<p class="rate">Impossible de charger les chapitres : ouvre cette page depuis l\'adresse de l\'appli (GitHub Pages), pas depuis un fichier.</p>';
  });
})();
