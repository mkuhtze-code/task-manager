// Dokkit PWA Service Worker v15.
// Shell caching + web-push + FCM + ongoing active-task timer notification
// + task, meeting, incoming and morning-plan alerts with actions.
//
// The shell is served from device cache first and refreshed behind the open
// page, so a cold launch never waits on the network for code the device holds.
// Firebase messaging scripts load only when a push needs them, not on every
// service worker start.

var TIMER_TAG = 'dokkit-active-timer';

function safeText(v, fallback) {
  if (v == null) return fallback;
  var s = String(v);
  if (!s || s === 'undefined' || s === 'null') return fallback;
  return s;
}

function fmtElapsed(mins) {
  var totalSec = Math.max(0, Math.floor((Number(mins) || 0) * 60));
  var h = Math.floor(totalSec / 3600);
  var m = Math.floor((totalSec % 3600) / 60);
  var s = totalSec % 60;
  if (h > 0) return m > 0 ? h + 'h ' + m + 'm' : h + 'h';
  if (m > 0) return m + 'm ' + (s < 10 ? '0' : '') + s + 's';
  return s + 's';
}

function elapsedFromPayload(p) {
  var started = p.startedAt ? new Date(p.startedAt).getTime() : Date.now();
  var logged = Number(p.loggedMins) || 0;
  var session = (Date.now() - started) / 60000;
  return logged + Math.max(0, session);
}

function buildTimerNotification(p) {
  var elapsed = elapsedFromPayload(p);
  var estimate = Number(p.estimateMins) || 0;
  var body;
  if (estimate > 0) {
    if (elapsed > estimate) {
      body = fmtElapsed(elapsed) + ' elapsed · over by ' + fmtElapsed(elapsed - estimate);
    } else {
      body = fmtElapsed(elapsed) + ' elapsed · ' + fmtElapsed(estimate - elapsed) + ' left';
    }
  } else {
    body = fmtElapsed(elapsed) + ' elapsed';
  }
  return {
    title: safeText(p.text, 'Dokkit timer'),
    options: {
      body: body,
      icon: '/app/favicon-192.png',
      badge: '/app/favicon-192.png',
      tag: TIMER_TAG,
      requireInteraction: true,
      silent: true,
      data: {
        type: 'active_timer',
        taskId: p.taskId || null,
        startedAt: p.startedAt || null,
        estimateMins: estimate,
        loggedMins: Number(p.loggedMins) || 0,
        text: p.text || '',
        destination: '/app',
      },
      actions: [
        { action: 'stop', title: 'Stop' },
        { action: 'open', title: 'Open' },
      ],
    },
  };
}

function showTimerNotification(p) {
  var built = buildTimerNotification(p);
  if (p.body) {
    built.options.body = String(p.body);
  }
  // Replace by tag only — closing first makes the shade flicker / vanish.
  return self.registration.showNotification(built.title, built.options);
}

function clearTimerNotification() {
  return self.registration.getNotifications({ tag: TIMER_TAG }).then(function (list) {
    list.forEach(function (n) { n.close(); });
  });
}

function parseAlertActions(raw) {
  if (!raw) return [];
  var parsed = raw;
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw); } catch (e) { return []; }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(function (a) { return a && typeof a.action === 'string' && typeof a.title === 'string'; })
    .slice(0, 3)
    .map(function (a) { return { action: a.action, title: a.title }; });
}

function buildAlertOptions(d) {
  var actions = parseAlertActions(d.actions);
  var options = {
    body: safeText(d.body, 'You have a notification.'),
    icon: '/app/favicon-192.png',
    badge: '/app/favicon-192.png',
    silent: d.silent === true || d.silent === '1' || d.silent === 'true',
    data: {
      destination: d.destination || null,
      type: d.type || null,
      entityId: d.entityId || null,
      tag: d.tag || null,
      actionToken: d.actionToken || null,
    },
  };
  if (d.tag) options.tag = String(d.tag);
  if (actions.length > 0) options.actions = actions;
  return options;
}

function closeNotificationsByTag(tag) {
  if (!tag) return Promise.resolve();
  return self.registration.getNotifications({ tag: String(tag) }).then(function (list) {
    list.forEach(function (n) { n.close(); });
  });
}

function showAlertNotification(d) {
  var title = safeText(d.title, 'Dokkit');
  var options = buildAlertOptions(d);
  return self.registration.showNotification(title, options).then(function () {
    if (self.registration.setAppBadge) {
      self.registration.setAppBadge(1).catch(function () {});
    }
  }).catch(function () {});
}

var fcmReady = false;
function ensureFcm() {
  if (fcmReady) return true;
  if (typeof firebase === 'undefined') {
    try {
      self.importScripts(
        'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
        'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js'
      );
    } catch (e) {
      console.error('[dokkit:fcm] Firebase SDK failed to load', e);
      return false;
    }
  }
  if (typeof firebase === 'undefined') return false;
  try {
    self.importScripts('/app/api/firebase-config');
  } catch (e) {
    console.error('[dokkit:fcm] Config load failed', e);
    return false;
  }
  var cfg = self.DOKKIT_FIREBASE_CONFIG;
  if (!cfg) return false;
  try {
    firebase.initializeApp(cfg);
    firebase.messaging().onBackgroundMessage(function (payload) {
      var d = (payload && payload.data) || null;
      if (!d || d.dokkit_source !== 'fcm') return;

      if (d.type === 'active_timer') {
        showTimerNotification({
          taskId: d.entityId || d.taskId,
          text: safeText(d.title || d.text, 'Dokkit timer'),
          body: d.body || null,
          startedAt: d.startedAt,
          estimateMins: Number(d.estimateMins) || 0,
          loggedMins: Number(d.loggedMins) || 0,
        }).catch(function () {});
        return;
      }

      if (d.type === 'active_timer_clear') {
        clearTimerNotification().catch(function () {});
        return;
      }

      if (d.type === 'cancel') {
        closeNotificationsByTag(d.tag).catch(function () {});
        return;
      }

      showAlertNotification(d);
    });
    fcmReady = true;
    return true;
  } catch (e) {
    console.error('[dokkit:fcm] Initialization failed', e);
    return false;
  }
}

const CACHE_VERSION = 'dokkit-v15';
const APP_SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL_URLS = [
  '/app',
  '/app/offline.html',
  '/app/manifest.json',
  '/app/android-chrome-192.png',
  '/app/android-chrome-512.png',
  '/app/favicon-192.png',
];

function extractAssetUrls(html) {
  var matches = html.match(/\/app\/_next\/static\/[^"'\s<>)]+/g) || [];
  var seen = {};
  var urls = [];
  matches.forEach(function (url) {
    var clean = url.replace(/&amp;/g, '&');
    if (!seen[clean]) {
      seen[clean] = true;
      urls.push(clean);
    }
  });
  return urls;
}

// A cached document is only safe to serve when every script, stylesheet and
// asset it names is already on the device. After a deploy the old files stay
// in the runtime cache, so the old shell keeps working until the background
// refresh swaps both the document and its new assets in.
function cachedShellIsComplete(html) {
  var urls = extractAssetUrls(html || '');
  return Promise.all(
    urls.map(function (url) {
      return caches.match(url).then(function (hit) { return Boolean(hit); });
    })
  ).then(function (flags) {
    return flags.every(Boolean);
  });
}

// The background refresh writes the newest document to the runtime cache, so
// that copy wins over the older install-time shell document.
function matchDocument(req) {
  return caches.open(RUNTIME_CACHE)
    .then(function (cache) { return cache.match(req, { ignoreSearch: true }); })
    .then(function (hit) { return hit || caches.match(req, { ignoreSearch: true }); });
}

// Fetches the current document and keeps it and its named assets cached for
// the next cold launch. Failures are silent: the open page still has its copy.
function refreshDocument(req) {
  return fetch(req).then(function (res) {
    if (!res || !res.ok) return;
    var copy = res.clone();
    return caches.open(RUNTIME_CACHE)
      .then(function (cache) {
        return cache.put(req, copy).then(function () { return res.text(); });
      })
      .then(function (html) {
        return Promise.all(
          extractAssetUrls(html).map(function (url) {
            return caches.match(url).then(function (hit) {
              if (hit) return;
              return fetch(url).then(function (assetRes) {
                if (!assetRes || !assetRes.ok) return;
                return caches.open(RUNTIME_CACHE).then(function (cache) {
                  return cache.put(url, assetRes);
                });
              }).catch(function () {});
            });
          })
        );
      });
  }).catch(function () {});
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE)
      .then(function (cache) {
        return Promise.all(
          APP_SHELL_URLS.filter(function (url) { return url !== '/app'; }).map(function (url) {
            return cache.add(url).catch(function (err) {
              console.warn('[dokkit:sw] cache skip', url, err);
            });
          })
        ).then(function () {
          return fetch('/app').then(function (response) {
            if (!response.ok) return;
            var copy = response.clone();
            return cache.put('/app', copy).then(function () {
              return response.text();
            }).then(function (html) {
              return Promise.all(
                extractAssetUrls(html).map(function (url) {
                  return cache.add(url).catch(function (err) {
                    console.warn('[dokkit:sw] asset skip', url, err);
                  });
                })
              );
            });
          }).catch(function (err) {
            console.warn('[dokkit:sw] shell skip', err);
          });
        });
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (key) {
            return key.indexOf('dokkit-') === 0 && key !== APP_SHELL_CACHE && key !== RUNTIME_CACHE;
          })
          .map(function (key) { return caches.delete(key); })
      );
    }).then(function () {
      try { ensureFcm(); } catch (e) {}
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') === 0) return;
  if (url.pathname.indexOf('/app/') !== 0 && url.pathname !== '/app') return;

  // Manifest is network-first so a changed orientation or icon policy is never
  // served from an old app-shell cache.
  if (req.destination === 'manifest') {
    event.respondWith(
      fetch(req)
        .then(function (res) {
          var copy = res.clone();
          caches.open(RUNTIME_CACHE).then(function (cache) { cache.put(req, copy); });
          return res;
        })
        .catch(function () {
          return caches.match(req);
        })
    );
    return;
  }

  if (req.mode === 'navigate') {
    // Start the network refresh at once, then answer from the cached document
    // when its assets are all on the device. The page paints without waiting
    // for any network read; the fresh copy is ready for the next launch.
    var networkRefresh = refreshDocument(req);
    event.waitUntil(networkRefresh);
    event.respondWith(
      matchDocument(req)
        .then(function (cached) {
          if (!cached) return networkRefresh.then(function () {
            return matchDocument(req);
          }).catch(function () {
            return null;
          });
          return cached.clone().text().then(function (html) {
            return cachedShellIsComplete(html).then(function (complete) {
              if (complete) return cached;
              return networkRefresh.then(function () {
                return matchDocument(req);
              }).then(function (fresh) {
                return fresh || cached;
              }).catch(function () { return cached; });
            });
          }).catch(function () { return cached; });
        })
        .then(function (res) {
          if (res) return res;
          return fetch(req).then(function (freshRes) {
            if (freshRes && freshRes.ok) {
              var copy = freshRes.clone();
              caches.open(RUNTIME_CACHE).then(function (cache) { cache.put(req, copy); });
            }
            return freshRes;
          }).catch(function () {
            return caches.match('/app/offline.html').then(function (offline) {
              return offline || Response.error();
            });
          });
        })
    );
    return;
  }

  if (['image', 'style', 'script', 'font'].indexOf(req.destination) !== -1) {
    event.respondWith(
      caches.match(req).then(function (cached) {
        var fetchPromise = fetch(req).then(function (res) {
          var copy = res.clone();
          caches.open(RUNTIME_CACHE).then(function (cache) { cache.put(req, copy); });
          return res;
        }).catch(function () { return cached; });
        return cached || fetchPromise;
      })
    );
  }
});

self.addEventListener('message', function (event) {
  var data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'TIMER_SHOW') {
    var p = showTimerNotification(data);
    if (event.waitUntil) event.waitUntil(p);
    else p.catch(function () {});
    return;
  }
  if (data.type === 'TIMER_CLEAR') {
    var c = clearTimerNotification();
    if (event.waitUntil) event.waitUntil(c);
    else c.catch(function () {});
  }
});

self.addEventListener('push', function (event) {
  try { ensureFcm(); } catch (e) {}
  var data = { title: 'Dokkit', body: 'You have a notification.', silent: false };
  var parsed = null;
  if (event.data) {
    try {
      parsed = event.data.json();
    } catch (e) {
      parsed = null;
    }
    if (!parsed) {
      data.body = event.data.text();
    } else {
      data = parsed;
    }
  }

  if (data && data.type === 'cancel') {
    event.waitUntil(closeNotificationsByTag(data.tag));
    return;
  }

  if (data && data.dokkit_source === 'fcm') {
    var fcmTitle = safeText(data.title, 'Dokkit');
    var fcmBody = safeText(data.body, 'You have a notification.');
    if (data.type === 'active_timer') {
      event.waitUntil(
        showTimerNotification({
          taskId: data.taskId || data.entityId,
          text: fcmTitle,
          body: fcmBody,
          startedAt: data.startedAt,
          estimateMins: data.estimateMins,
          loggedMins: data.loggedMins,
        })
      );
      return;
    }
    event.waitUntil(showAlertNotification(data));
    return;
  }

  if (data && data.type === 'active_timer') {
    event.waitUntil(
      showTimerNotification({
        taskId: data.taskId || data.entityId,
        text: data.title || data.text,
        body: data.body || null,
        startedAt: data.startedAt,
        estimateMins: data.estimateMins,
        loggedMins: data.loggedMins,
      })
    );
    return;
  }

  event.waitUntil(
    Promise.all([
      showAlertNotification(data),
      self.registration.setAppBadge ? self.registration.setAppBadge(1).catch(function () {}) : Promise.resolve(),
    ])
  );
});

function resolveClickUrl(destination) {
  var appUrl = self.location.origin + '/app';
  if (!destination) return appUrl;
  var d = String(destination);
  if (d.indexOf('/app') === 0) return self.location.origin + d;
  if (d.indexOf('/') === 0) return self.location.origin + '/app' + d;
  return self.location.origin + '/app/' + d;
}

self.addEventListener('notificationclick', function (event) {
  var n = event.notification;
  var data = n.data || {};
  var action = event.action || '';
  var isTimer = data.type === 'active_timer' || n.tag === TIMER_TAG;
  n.close();

  if (self.registration.clearAppBadge) {
    self.registration.clearAppBadge().catch(function () {});
  }

  var url;
  if (isTimer) {
    if (action === 'stop') {
      var id = data.taskId ? encodeURIComponent(data.taskId) : '';
      url = self.location.origin + '/app?stopActive=1' + (id ? '&taskId=' + id : '');
    } else {
      url = self.location.origin + '/app';
    }
  } else {
    url = resolveClickUrl(data.destination);
  }

  // Done and Snooze buttons post to the action endpoint with the signed token
  // from the notification. If that fails (offline or expired), fall through
  // and open the app where the item can be handled.
  var actionRequest = null;
  if (
    !isTimer &&
    data.actionToken &&
    (action === 'done' || action === 'snooze-short' || action === 'snooze-later')
  ) {
    actionRequest = fetch(self.location.origin + '/app/api/notifications/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: data.actionToken, action: action }),
    }).then(function (res) { return res.ok; }).catch(function () { return false; });
  }

  event.waitUntil(
    Promise.resolve(actionRequest).then(function (handled) {
      if (handled) return;
      return clients.matchAll({ type: 'window' }).then(function (clientList) {
        var best = null;
        for (var i = 0; i < clientList.length; i++) {
          var client = clientList[i];
          if (client.url.indexOf(self.location.origin + '/app') !== 0) continue;
          if (!best) best = client;
        }
        if (best) {
          var focus = 'focus' in best ? best.focus() : Promise.resolve(best);
          return Promise.resolve(focus).then(function () {
            if (action === 'stop' && best.postMessage) {
              best.postMessage({ type: 'STOP_ACTIVE_TIMER', taskId: data.taskId });
            } else if (!isTimer && typeof best.navigate === 'function') {
              return best.navigate(url).catch(function () {});
            }
          });
        }
        if (clients.openWindow) return clients.openWindow(url);
      });
    })
  );
});
