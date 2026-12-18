/* Offline cache for the salary calculator on GitHub Pages (/Salary-calculator-/).
   Paths are relative to this file so the scope stays on the project subpath.
   Bump CACHE when the precached files change. Navigation is network-first, so an
   online open still receives a new index.html even before that bump. */
var CACHE = 'salary-calc-v3';
/* Same URL as the stylesheet in index.html. The page requests it before this
   worker controls the document, so install fetches it explicitly. A modern
   browser User-Agent makes Google return woff2; if the header is dropped, the
   worker's own browser UA is already a woff2 client. */
/* Fonts ship with the app under ./fonts, so offline use does not depend on Google. */
var FONT_CSS = '';
var FONT_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
var PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './fonts/ibm-arabic-400.woff2',
  './fonts/ibm-arabic-500.woff2',
  './fonts/ibm-arabic-600.woff2',
  './fonts/ibm-arabic-700.woff2',
  './fonts/ibm-latin-400.woff2',
  './fonts/ibm-latin-500.woff2',
  './fonts/ibm-latin-600.woff2',
  './fonts/ibm-latin-700.woff2',
  './fonts/jakarta-latin-400.woff2',
  './fonts/jakarta-latin-500.woff2',
  './fonts/jakarta-latin-600.woff2',
  './fonts/jakarta-latin-700.woff2',
  './fonts/jakarta-latin-800.woff2'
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

/* Drop Vary so a stylesheet request matches the copy we stored from install.
   Google sends Vary: Sec-Fetch-*, which would hide that copy from the page. */
function storeStripped(cache, url, response) {
  if (!response || !(response.ok || response.type === 'opaque')) return Promise.resolve();
  if (response.type === 'opaque') return cache.put(url, response);
  return response.blob().then(function (body) {
    var headers = new Headers(response.headers);
    headers.delete('vary');
    headers.delete('content-encoding');
    headers.delete('content-length');
    return cache.put(url, new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: headers
    }));
  });
}

function fontFileUrls(css) {
  var urls = [];
  var re = /url\(\s*(['"]?)(https:\/\/fonts\.gstatic\.com\/[^)'"]+)\1\s*\)/g;
  var match;
  while ((match = re.exec(css))) {
    if (urls.indexOf(match[2]) === -1) urls.push(match[2]);
  }
  return urls;
}

function fontCssRequest() {
  var init = { mode: 'cors', cache: 'reload' };
  try {
    return new Request(FONT_CSS, {
      mode: 'cors',
      cache: 'reload',
      headers: { 'User-Agent': FONT_UA }
    });
  } catch (e) {
    return new Request(FONT_CSS, init);
  }
}

function warmFonts(cache) {
  if (!FONT_CSS) return Promise.resolve();
  return cache.match(FONT_CSS, { ignoreVary: true }).then(function (cachedCss) {
    return cache.keys().then(function (keys) {
      var hasFile = keys.some(function (req) { return req.url.indexOf('fonts.gstatic.com') !== -1; });
      if (cachedCss && hasFile) return;
      return fetch(fontCssRequest()).then(function (response) {
        if (!response || !response.ok) return;
        return response.text().then(function (css) {
          var headers = new Headers({ 'Content-Type': 'text/css; charset=utf-8' });
          return cache.put(FONT_CSS, new Response(css, { status: 200, headers: headers })).then(function () {
            return Promise.all(fontFileUrls(css).map(function (fontUrl) {
              return fetch(new Request(fontUrl, { mode: 'cors', cache: 'reload' })).then(function (fontRes) {
                return storeStripped(cache, fontUrl, fontRes);
              }).catch(function () {});
            }));
          });
        });
      });
    });
  }).catch(function () {});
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
      })).then(function () {
        return warmFonts(cache);
      });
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
    return cache.match(request, { ignoreVary: true }).then(function (cached) {
      var network = fetch(request).then(function (response) {
        return storeStripped(cache, request.url, response.clone()).catch(function () {}).then(function () {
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

self.addEventListener('message', function (event) {
  if (!event.data || event.data.type !== 'warm-fonts') return;
  event.waitUntil(caches.open(CACHE).then(warmFonts));
});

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
