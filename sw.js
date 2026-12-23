/* Service worker : appli disponible hors ligne.
 * - Coquille de l'appli : cache d'abord (changer VERSION à chaque mise à jour du moteur).
 * - Chapitres : réseau d'abord, puis cache, pour que les nouveaux chapitres arrivent à la prochaine ouverture avec réseau.
 */
var VERSION = 'pcdp-moteur-1.3.0';
// cache: 'reload' : on prend les fichiers sur le serveur, jamais la copie du cache HTTP du navigateur
// (sinon une mise à jour publiée il y a moins de 10 min pourrait garder l'ancien app.js).
var COQUILLE = ['./', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

// Met en cache tous les chapitres de tous les parcours du dépôt (lus dans chapitres/parcours.json)
function cacherChapitres(cache) {
  return fetch('chapitres/parcours.json').then(function (r) { return r.json(); }).then(function (l) {
    return Promise.all((l.parcours || l).map(function (pa) {
      var base = 'chapitres/' + pa.id + '/';
      return fetch(base + 'index.json').then(function (r) { return r.json(); }).then(function (idx) {
        // fichier par fichier : un chapitre manquant n'empêche pas les autres d'être gardés hors ligne
        return Promise.all(['chapitres/parcours.json', base + 'index.json'].concat((idx.chapitres || idx).filter(function (c) { return !c.a_venir; }).map(function (c) { return base + (c.fichier || c.id + '.json'); })).map(function (u) { return cache.add(new Request(u, { cache: 'reload' })).catch(function () {}); }));
      });
    }));
  }).catch(function (e) { console.warn('Chapitres non mis en cache', e); });
}

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(COQUILLE.map(function (u) { return new Request(u, { cache: 'reload' }); })).then(function () { return cacherChapitres(c); }); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (cles) {
    return Promise.all(cles.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.url.indexOf('/chapitres/') >= 0) {
    e.respondWith(fetch(req).then(function (r) {
      if (r.ok) { var copie = r.clone(); caches.open(VERSION).then(function (c) { c.put(req, copie); }); } return r;
    }).catch(function () { return caches.match(req, { ignoreSearch: true }); }));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (r) {
    return r || fetch(req).then(function (rep) {
      if (rep.ok) { var copie = rep.clone(); caches.open(VERSION).then(function (c) { c.put(req, copie); }); } return rep;
    });
  }));
});
