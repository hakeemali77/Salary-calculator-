/* Offline cache for the salary calculator on GitHub Pages (/Salary-calculator-/).
   Paths are relative to this file so the scope stays on the project subpath.
   Bump CACHE when the precached files change. Navigation is network-first, so an
   online open still receives a new index.html even before that bump. */
var CACHE = 'salary-calc-v1';
var PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

function isFontHost(hostname) {
  return hostname === 'fonts.googleapis.com' || hostname === 'fonts.gstatic.com';
}

function isPageRequest(request, url) {
  if (request.mode === 'navigate') return true;
  if (url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')) return true;
  return false;
}

function cleaned(response) {
  return response.blob().then(function (body) {
    var headers = new Headers(response.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: headers
    });
  });
}

function store(cache, url, response) {
  if (!response || !(response.ok || response.type === 'opaque')) return Promise.resolve();
  var put = response.redirected ? cleaned(response) : Promise.resolve(response);
  return put.then(function (copy) {
    return cache.put(url, copy);
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(PRECACHE.map(function (url) {
        return fetch(new Request(url, { cache: 'reload' })).then(function (response) {
          if (!response || !(response.ok || response.type === 'opaque')) {
            throw new Error('precache failed: ' + url);
          }
          return store(cache, url, response);
        });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (key) {
          return key !== CACHE;
        }).map(function (key) {
          return caches.open(key).then(function (oldCache) {
            return oldCache.keys().then(function (reqs) {
              return Promise.all(reqs.map(function (req) {
                var host = '';
                try { host = new URL(req.url).hostname; } catch (e) {}
                if (!isFontHost(host)) return Promise.resolve();
                return oldCache.match(req).then(function (res) {
                  if (res) return cache.put(req, res);
                });
              }));
            });
          }).then(function () {
            return caches.delete(key);
          });
        }));
      });
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function staleWhileRevalidate(request, event) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      var network = fetch(request).then(function (response) {
        return store(cache, request, response.clone()).catch(function () {}).then(function () {
          return response;
        });
      }).catch(function () { return null; });
      if (cached) {
        event.waitUntil(network.then(function () {}));
        return cached;
      }
      return network.then(function (response) {
        return response || new Response('', { status: 504, statusText: 'offline' });
      });
    });
  });
}

function networkFirstPage(request) {
  return caches.open(CACHE).then(function (cache) {
    return fetch(request).then(function (response) {
      if (!(response && response.ok)) return response;
      return Promise.all([
        store(cache, './index.html', response.clone()),
        store(cache, './', response.clone())
      ]).catch(function () {}).then(function () {
        return response;
      });
    }).catch(function () {
      return cache.match('./index.html').then(function (page) {
        if (page) return page;
        return cache.match('./').then(function (root) {
          if (root) return root;
          return cache.match(request, { ignoreSearch: true });
        });
      }).then(function (page) {
        if (page) return page;
        return new Response('', { status: 504, statusText: 'offline' });
      });
    });
  });
}

function cacheFirst(request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        if (response && response.ok && response.type === 'basic') {
          cache.put(request, response.clone());
        }
        return response;
      });
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }

  if (isFontHost(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request, event));
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (isPageRequest(request, url)) {
    event.respondWith(networkFirstPage(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});
