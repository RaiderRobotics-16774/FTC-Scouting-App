/* Live list: keeps scouts' master lists up to date automatically while
   online. The lead scout's phone uploads its master list; every scout's
   phone that joined the same live list receives changes within seconds.
   QR codes and file import still work with no internet.

   Backend: the team's own Firebase Realtime Database (free plan), used
   through Firebase's documented REST APIs, so no SDK is loaded:
     - Anonymous sign-in: POST identitytoolkit.googleapis.com/v1/accounts:signUp
       and token refresh: POST securetoken.googleapis.com/v1/token
       (https://firebase.google.com/docs/reference/rest/auth)
     - Database: GET/PUT/PATCH/DELETE <databaseURL>/rooms/<code>/...json?auth=<token>
       and live updates via EventSource (text/event-stream: put / patch /
       keep-alive / cancel / auth_revoked events)
       (https://firebase.google.com/docs/reference/rest/database)

   The database URL and web API key go in sync-config.js. A Firebase web
   API key only identifies the project; it is not a secret. Access is
   controlled by the database rules in firebase-rules.json: only the phone
   that created a live list can change it, and reading needs its
   unguessable 12-character code.

   Each entry is stored as { s: savedAt, j: "<entry JSON>" } so it round-
   trips exactly (the database drops empty arrays and nulls otherwise). */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.LiveSync = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var STATE_KEY = "biobuzz-live:v1";
  var VERSION = 1;
  var CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/i/l
  var CODE_LENGTH = 12;
  var ENTRY_ID = /^[A-Za-z0-9_-]{1,40}$/;

  // ---------- Config ----------

  function isConfigured(cfg) {
    return Boolean(cfg) && typeof cfg.apiKey === "string" && cfg.apiKey.trim().length > 10 &&
      typeof cfg.databaseURL === "string" &&
      /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(firebaseio\.com|firebasedatabase\.app)\/?$/.test(cfg.databaseURL.trim());
  }

  function dbBase(cfg) {
    return cfg.databaseURL.trim().replace(/\/+$/, "");
  }

  // ---------- Live list codes and join links ----------

  function makeRoomCode(randomBytes) {
    var bytes = randomBytes(CODE_LENGTH);
    var code = "";
    for (var i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    return code;
  }

  // Accepts "abcd-efgh-jkmn", spaces, or capitals. Returns the code or null.
  function normalizeRoomCode(text) {
    var code = String(text || "").toLowerCase().replace(/[\s-]+/g, "");
    if (code.length !== CODE_LENGTH) return null;
    for (var i = 0; i < code.length; i++) if (CODE_ALPHABET.indexOf(code[i]) === -1) return null;
    return code;
  }

  function formatRoomCode(code) {
    return code ? code.slice(0, 4) + "-" + code.slice(4, 8) + "-" + code.slice(8) : "";
  }

  // Link that opens the master list and offers to join, e.g. for a QR code.
  function joinUrl(pageUrl, code) {
    return String(pageUrl).replace(/[#?].*$/, "").replace(/[^/]*$/, "") + "master.html#join=" + code;
  }

  // Reads a code from a join link, "#join=..." hash, or a bare code.
  function parseJoin(text) {
    var s = String(text || "").trim();
    var m = /[#&?]join=([A-Za-z0-9-]+)/.exec(s);
    return normalizeRoomCode(m ? m[1] : s);
  }

  // ---------- Entry encoding ----------

  function encodeEntry(entry) {
    return { s: String(entry.savedAt || ""), j: JSON.stringify(entry) };
  }

  function decodeEntry(id, value) {
    if (!value || typeof value !== "object" || typeof value.j !== "string") return null;
    try {
      var e = JSON.parse(value.j);
      if (!e || typeof e !== "object" || Array.isArray(e) || e.id !== id || !ENTRY_ID.test(id)) return null;
      return e;
    } catch (err) {
      return null;
    }
  }

  // What the lead phone must upload so the online copy matches `entries`.
  // uploaded = { id: savedAt } last confirmed online. Removals are rare
  // (remove entry, end competition), so any removal replaces the whole set.
  function planUpload(entries, uploaded) {
    var up = uploaded || {};
    var current = {};
    var changed = {};
    var changedCount = 0;
    (entries || []).forEach(function (e) {
      if (!e || !ENTRY_ID.test(e.id)) return;
      var enc = encodeEntry(e);
      current[e.id] = enc;
      if (up[e.id] !== enc.s) { changed[e.id] = enc; changedCount++; }
    });
    var removed = Object.keys(up).filter(function (id) { return !current[id]; });
    if (removed.length) return { kind: "replace", data: current, count: Object.keys(current).length, removed: removed.length };
    if (changedCount) return { kind: "patch", data: changed, count: changedCount, removed: 0 };
    return { kind: "none", data: null, count: 0, removed: 0 };
  }

  function marksAfter(plan, uploaded) {
    var next = {};
    if (plan.kind === "replace") {
      Object.keys(plan.data).forEach(function (id) { next[id] = plan.data[id].s; });
      return next;
    }
    Object.keys(uploaded || {}).forEach(function (id) { next[id] = uploaded[id]; });
    if (plan.kind === "patch") Object.keys(plan.data).forEach(function (id) { next[id] = plan.data[id].s; });
    return next;
  }

  // Applies one streamed event to the local copy of rooms/<code>/entries.
  // Returns { map, resync } - resync means "fetch everything again".
  function applyEvent(map, type, path, data) {
    var next = {};
    Object.keys(map || {}).forEach(function (k) { next[k] = map[k]; });
    var parts = String(path || "/").split("/").filter(Boolean);
    if (type !== "put" && type !== "patch") return { map: next, resync: false };
    if (parts.length === 0) {
      if (type === "put") {
        next = {};
        if (data && typeof data === "object") Object.keys(data).forEach(function (k) { next[k] = data[k]; });
      } else if (data && typeof data === "object") {
        Object.keys(data).forEach(function (k) {
          if (data[k] === null) delete next[k]; else next[k] = data[k];
        });
      }
      return { map: next, resync: false };
    }
    if (parts.length === 1 && type === "put") {
      if (data === null) delete next[parts[0]]; else next[parts[0]] = data;
      return { map: next, resync: false };
    }
    return { map: next, resync: true }; // a partial change deeper down
  }

  // Compares two copies: entries to add/update locally, and ids removed online.
  // `before` may be compact ({ id: { s } }), as kept on the phone.
  function changes(before, after) {
    var b = before || {};
    var a = after || {};
    var upserts = [];
    Object.keys(a).forEach(function (id) {
      if (b[id] && a[id] && b[id].s === a[id].s && (b[id].j === undefined || b[id].j === a[id].j)) return;
      var e = decodeEntry(id, a[id]);
      if (e) upserts.push(e);
    });
    var removes = Object.keys(b).filter(function (id) { return !Object.prototype.hasOwnProperty.call(a, id); });
    return { upserts: upserts, removes: removes };
  }

  // Keeps only each entry's version stamp, to store on the phone.
  function compact(map) {
    var out = {};
    Object.keys(map || {}).forEach(function (id) {
      if (map[id] && typeof map[id] === "object") out[id] = { s: String(map[id].s || "") };
    });
    return out;
  }

  // ---------- Saved state on this phone ----------

  function emptyState() {
    return { role: null, room: null, auth: null, uploaded: {}, remote: {}, lastSyncAt: null };
  }

  function parseState(raw) {
    if (!raw) return emptyState();
    try {
      var d = JSON.parse(raw);
      if (!d || d.version !== VERSION) return emptyState();
      var s = emptyState();
      if ((d.role === "lead" || d.role === "scout") && normalizeRoomCode(d.room)) {
        s.role = d.role;
        s.room = d.room;
      }
      if (d.auth && typeof d.auth.refreshToken === "string" && typeof d.auth.uid === "string") {
        s.auth = {
          uid: d.auth.uid,
          refreshToken: d.auth.refreshToken,
          idToken: typeof d.auth.idToken === "string" ? d.auth.idToken : null,
          expiresAt: Number(d.auth.expiresAt) || 0
        };
      }
      if (d.uploaded && typeof d.uploaded === "object") s.uploaded = d.uploaded;
      if (d.remote && typeof d.remote === "object") s.remote = d.remote;
      s.lastSyncAt = typeof d.lastSyncAt === "string" ? d.lastSyncAt : null;
      return s;
    } catch (err) {
      return emptyState();
    }
  }

  function serializeState(s) {
    return JSON.stringify({
      version: VERSION, role: s.role, room: s.room, auth: s.auth,
      uploaded: s.uploaded || {}, remote: s.remote || {}, lastSyncAt: s.lastSyncAt || null
    });
  }

  // ---------- Network client ----------

  function SyncError(kind, message, status) {
    var err = new Error(message);
    err.kind = kind; // "config" | "network" | "auth" | "denied" | "not-found" | "http"
    err.status = status || 0;
    return err;
  }

  // deps: { config, fetch, now() -> ms, getState(), setState(s) }
  function createClient(deps) {
    var cfg = deps.config;
    var fetchFn = deps.fetch;
    var now = deps.now || function () { return Date.now(); };

    function call(url, init) {
      return Promise.resolve().then(function () { return fetchFn(url, init); }).catch(function () {
        throw SyncError("network", "Couldn't reach the live list. Check the internet connection.");
      }).then(function (res) {
        return res.text().then(function (text) {
          var body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
          if (res.ok) return body;
          if (res.status === 401 || res.status === 403) {
            throw SyncError("denied", "Permission denied by the live list's database rules.", res.status);
          }
          throw SyncError("http", "The live list server returned an error (HTTP " + res.status + ").", res.status);
        });
      });
    }

    function saveAuth(auth) {
      var s = deps.getState();
      s.auth = auth;
      deps.setState(s);
      return auth;
    }

    function signIn() {
      return call("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + encodeURIComponent(cfg.apiKey), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnSecureToken: true })
      }).then(function (r) {
        if (!r || !r.idToken || !r.refreshToken || !r.localId) throw SyncError("auth", "Sign-in failed. Is Anonymous sign-in turned on in Firebase?");
        return saveAuth({ uid: r.localId, idToken: r.idToken, refreshToken: r.refreshToken, expiresAt: now() + Number(r.expiresIn || 3600) * 1000 });
      }, function (err) {
        if (err.kind === "network") throw err;
        throw SyncError("auth", "Sign-in failed. Is Anonymous sign-in turned on in Firebase, and is the API key right?");
      });
    }

    function refresh(auth) {
      return call("https://securetoken.googleapis.com/v1/token?key=" + encodeURIComponent(cfg.apiKey), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(auth.refreshToken)
      }).then(function (r) {
        if (!r || !r.id_token) throw SyncError("auth", "Couldn't renew sign-in.");
        return saveAuth({
          uid: r.user_id || auth.uid, idToken: r.id_token,
          refreshToken: r.refresh_token || auth.refreshToken,
          expiresAt: now() + Number(r.expires_in || 3600) * 1000
        });
      });
    }

    // A valid ID token, signing in or renewing as needed. The same
    // anonymous account is kept, because the lead phone's account owns its list.
    function token(force) {
      var auth = deps.getState().auth;
      if (!force && auth && auth.idToken && auth.expiresAt - 60000 > now()) return Promise.resolve(auth);
      if (auth && auth.refreshToken) {
        return refresh(auth).catch(function (err) {
          // Only a rejected refresh token means "join again"; outages are retried.
          if (err.kind === "network" || (err.kind === "http" && err.status >= 500)) throw err;
          throw SyncError("auth", "This phone's live-list sign-in expired. Leave the live list and join again.");
        });
      }
      return signIn();
    }

    function roomUrl(room, sub) {
      return dbBase(cfg) + "/rooms/" + room + (sub ? "/" + sub : "") + ".json";
    }

    // Runs a request with a token; on "denied" renews the token once and retries.
    function authed(url, init, retried) {
      return token(false).then(function (auth) {
        return call(url + "?auth=" + encodeURIComponent(auth.idToken), init);
      }).catch(function (err) {
        if (err.kind === "denied" && !retried) {
          return token(true).then(function (auth) {
            return call(url + "?auth=" + encodeURIComponent(auth.idToken), init);
          });
        }
        throw err;
      });
    }

    return {
      token: token,
      roomUrl: roomUrl,
      streamUrl: function (room, idToken) { return roomUrl(room, "entries") + "?auth=" + encodeURIComponent(idToken); },
      // Claims a new list for this phone. Rejects if the code is taken.
      createRoom: function (room) {
        return token(false).then(function (auth) {
          return authed(roomUrl(room, "owner"), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(auth.uid) });
        });
      },
      // Resolves to the owner uid, or rejects "not-found".
      checkRoom: function (room) {
        return authed(roomUrl(room, "owner"), { method: "GET" }).then(function (owner) {
          if (typeof owner !== "string") throw SyncError("not-found", "No live list with that code. Check the code with the lead scout.");
          return owner;
        });
      },
      upload: function (room, plan) {
        if (plan.kind === "none") return Promise.resolve();
        var method = plan.kind === "replace" ? "PUT" : "PATCH";
        return authed(roomUrl(room, "entries"), {
          method: method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(plan.data)
        }).then(function () {
          return authed(roomUrl(room, "updatedAt"), {
            method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ".sv": "timestamp" })
          });
        });
      },
      fetchEntries: function (room) {
        return authed(roomUrl(room, "entries"), { method: "GET" }).then(function (d) { return d && typeof d === "object" ? d : {}; });
      }
    };
  }

  return {
    STATE_KEY: STATE_KEY,
    CODE_LENGTH: CODE_LENGTH,
    isConfigured: isConfigured,
    makeRoomCode: makeRoomCode,
    normalizeRoomCode: normalizeRoomCode,
    formatRoomCode: formatRoomCode,
    joinUrl: joinUrl,
    parseJoin: parseJoin,
    encodeEntry: encodeEntry,
    decodeEntry: decodeEntry,
    planUpload: planUpload,
    marksAfter: marksAfter,
    applyEvent: applyEvent,
    changes: changes,
    compact: compact,
    emptyState: emptyState,
    parseState: parseState,
    serializeState: serializeState,
    createClient: createClient
  };
});
