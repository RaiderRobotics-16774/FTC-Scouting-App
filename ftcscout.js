/* FTCScout event rankings: fetches a FIRST Tech Challenge event's team list
   and ranking stats from FTCScout's public REST API, and keeps the last good
   copy on this device for offline use.

   Source: https://ftcscout.org/api/rest (base https://api.ftcscout.org/rest/v1).
   The API is public, needs no key or extra headers, and allows browser
   (CORS) requests. Endpoints used:
     GET /events/:season/:code         event details (404 if no such event)
     GET /events/:season/:code/teams   one row per team with a `stats` object
                                       (rank, rp, tb1, tb2, wins, losses, ties,
                                       qualMatchesPlayed, opr, avg, ...), or
                                       stats: null before the team has played.

   FTCScout copies results from FIRST; it does not document how often it
   syncs, so these rankings are "latest available from FTCScout", not live.
   Its responses are cached for up to 60 s (Cache-Control: max-age=60).

   Pure helpers have no DOM access so they can be tested in Node. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.FTCScout = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var API_BASE = "https://api.ftcscout.org/rest/v1";
  var SITE_BASE = "https://ftcscout.org";
  var CACHE_KEY = "biobuzz-ftcscout:v1";
  var CACHE_VERSION = 1;
  var DEFAULT_SEASON = 2026; // BIOBUZZ presented by RTX
  var TIMEOUT_MS = 12000;
  // A saved copy older than this is labelled as possibly out of date.
  var STALE_AFTER_MS = 15 * 60 * 1000;

  function normalizeSeason(value) {
    var n = Number(String(value === undefined || value === null ? "" : value).trim());
    return Number.isInteger(n) && n >= 2019 && n <= 2100 ? n : null;
  }

  // FTC event codes are letters and digits, e.g. USCANFLQ1.
  function normalizeEventCode(value) {
    var code = String(value || "").trim().toUpperCase();
    return /^[A-Z0-9]{2,20}$/.test(code) ? code : null;
  }

  function eventUrl(season, code) {
    return API_BASE + "/events/" + season + "/" + encodeURIComponent(code);
  }

  function eventTeamsUrl(season, code) {
    return eventUrl(season, code) + "/teams";
  }

  function eventPageUrl(season, code) {
    return SITE_BASE + "/events/" + season + "/" + encodeURIComponent(code);
  }

  function num(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  function laterIso(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    return Date.parse(b) > Date.parse(a) ? b : a;
  }

  function isoOrNull(value) {
    return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
  }

  // Turns the /events/:season/:code/teams response into ranking rows,
  // ranked teams first (by rank), then unranked teams by number.
  // Throws if the response is not the documented shape.
  function parseEventTeams(json) {
    if (!Array.isArray(json)) throw new Error("FTCScout returned an unexpected response.");
    var newest = null;
    var rows = json.map(function (t) {
      if (!t || typeof t !== "object" || !Number.isInteger(t.teamNumber)) {
        throw new Error("FTCScout returned a team without a team number.");
      }
      var s = t.stats && typeof t.stats === "object" ? t.stats : null;
      newest = laterIso(newest, isoOrNull(t.updatedAt));
      return {
        team: String(t.teamNumber),
        rank: s ? num(s.rank) : null,
        rp: s ? num(s.rp) : null,
        tb1: s ? num(s.tb1) : null,
        tb2: s ? num(s.tb2) : null,
        wins: s ? num(s.wins) : null,
        losses: s ? num(s.losses) : null,
        ties: s ? num(s.ties) : null,
        played: s ? num(s.qualMatchesPlayed) : null,
        npOpr: s && s.opr && typeof s.opr === "object" ? num(s.opr.totalPointsNp) : null,
        npAvg: s && s.avg && typeof s.avg === "object" ? num(s.avg.totalPointsNp) : null
      };
    });
    rows.sort(function (a, b) {
      if ((a.rank === null) !== (b.rank === null)) return a.rank === null ? 1 : -1;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return Number(a.team) - Number(b.team);
    });
    return { rows: rows, teamsUpdatedAt: newest };
  }

  function parseEvent(json) {
    if (!json || typeof json !== "object" || typeof json.code !== "string") {
      throw new Error("FTCScout returned an unexpected event response.");
    }
    return {
      code: json.code,
      season: num(json.season),
      name: typeof json.name === "string" ? json.name : json.code,
      start: typeof json.start === "string" ? json.start : null,
      end: typeof json.end === "string" ? json.end : null,
      ongoing: json.ongoing === true,
      finished: json.finished === true,
      updatedAt: isoOrNull(json.updatedAt)
    };
  }

  function FetchError(kind, message) {
    var err = new Error(message);
    err.kind = kind; // "offline" | "timeout" | "not-found" | "http" | "network" | "bad-data" | "input"
    return err;
  }

  function getJson(fetchFn, url, timeoutMs, notFoundMessage) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = null;
    var timeout = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        if (controller) controller.abort();
        reject(FetchError("timeout", "FTCScout took too long to respond."));
      }, timeoutMs);
    });
    var request = Promise.resolve().then(function () {
      return fetchFn(url, { headers: { Accept: "application/json" }, signal: controller ? controller.signal : undefined });
    }).then(function (res) {
      if (res.status === 404) throw FetchError("not-found", notFoundMessage);
      if (!res.ok) throw FetchError("http", "FTCScout returned an error (HTTP " + res.status + ").");
      return res.json().catch(function () {
        throw FetchError("bad-data", "FTCScout returned data that could not be read.");
      });
    }, function (err) {
      if (err && err.kind) throw err;
      throw FetchError("network", "Couldn't reach FTCScout. Check the internet connection.");
    });
    return Promise.race([request, timeout]).then(function (v) {
      clearTimeout(timer);
      return v;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  // Resolves to a snapshot { season, code, event, rows, teamsUpdatedAt, fetchedAt }.
  // Rejects with an Error whose .kind says what went wrong.
  function fetchEventRankings(options) {
    var opts = options || {};
    var season = normalizeSeason(opts.season);
    var code = normalizeEventCode(opts.code);
    if (!season) return Promise.reject(FetchError("input", "Enter a season year, like 2026."));
    if (!code) return Promise.reject(FetchError("input", "Enter an event code (letters and numbers, like USCAFFFAQ)."));
    if (opts.online === false) {
      return Promise.reject(FetchError("offline", "This device is offline."));
    }
    var fetchFn = opts.fetch || (typeof fetch === "function" ? fetch.bind(null) : null);
    if (!fetchFn) return Promise.reject(FetchError("network", "This browser can't make network requests."));
    var timeoutMs = opts.timeoutMs || TIMEOUT_MS;
    var notFound = "FTCScout has no event " + code + " in season " + season + ". Check the event code and season.";
    var now = opts.now || function () { return new Date(); };

    // The event request confirms the code is real (the teams route
    // returns [] instead of 404 for unknown events).
    return getJson(fetchFn, eventUrl(season, code), timeoutMs, notFound).then(function (eventJson) {
      var event;
      try { event = parseEvent(eventJson); } catch (e) { throw FetchError("bad-data", e.message); }
      return getJson(fetchFn, eventTeamsUrl(season, code), timeoutMs, notFound).then(function (teamsJson) {
        var parsed;
        try { parsed = parseEventTeams(teamsJson); } catch (e) { throw FetchError("bad-data", e.message); }
        return {
          season: season,
          code: code,
          event: event,
          rows: parsed.rows,
          teamsUpdatedAt: parsed.teamsUpdatedAt,
          fetchedAt: now().toISOString()
        };
      });
    });
  }

  // The latest time FTCScout says it changed this event or its team stats.
  function sourceUpdatedAt(snapshot) {
    if (!snapshot) return null;
    return laterIso(snapshot.event && snapshot.event.updatedAt, snapshot.teamsUpdatedAt);
  }

  // "fresh" | "stale" for a snapshot, given the current time.
  function freshness(snapshot, now) {
    if (!snapshot || !snapshot.fetchedAt) return "stale";
    var age = (now || new Date()).getTime() - Date.parse(snapshot.fetchedAt);
    return Number.isFinite(age) && age <= STALE_AFTER_MS ? "fresh" : "stale";
  }

  function hasRankings(snapshot) {
    return Boolean(snapshot && snapshot.rows && snapshot.rows.some(function (r) { return r.rank !== null; }));
  }

  // ---------- Saved copy on this device ----------

  function serializeCache(cache) {
    return JSON.stringify({
      version: CACHE_VERSION,
      season: cache.season || null,
      code: cache.code || "",
      snapshot: cache.snapshot || null
    });
  }

  function isSnapshot(s) {
    return Boolean(s) && typeof s === "object" && Array.isArray(s.rows) &&
      typeof s.fetchedAt === "string" && typeof s.code === "string" &&
      s.rows.every(function (r) { return r && typeof r.team === "string"; });
  }

  // Returns { season, code, snapshot } with safe defaults for missing/corrupt data.
  function parseCache(raw) {
    var empty = { season: DEFAULT_SEASON, code: "", snapshot: null };
    if (!raw) return empty;
    try {
      var data = JSON.parse(raw);
      if (!data || data.version !== CACHE_VERSION) return empty;
      return {
        season: normalizeSeason(data.season) || DEFAULT_SEASON,
        code: normalizeEventCode(data.code) || "",
        snapshot: isSnapshot(data.snapshot) ? data.snapshot : null
      };
    } catch (err) {
      return empty;
    }
  }

  return {
    API_BASE: API_BASE,
    CACHE_KEY: CACHE_KEY,
    DEFAULT_SEASON: DEFAULT_SEASON,
    STALE_AFTER_MS: STALE_AFTER_MS,
    normalizeSeason: normalizeSeason,
    normalizeEventCode: normalizeEventCode,
    eventUrl: eventUrl,
    eventTeamsUrl: eventTeamsUrl,
    eventPageUrl: eventPageUrl,
    parseEventTeams: parseEventTeams,
    parseEvent: parseEvent,
    fetchEventRankings: fetchEventRankings,
    sourceUpdatedAt: sourceUpdatedAt,
    freshness: freshness,
    hasRankings: hasRankings,
    serializeCache: serializeCache,
    parseCache: parseCache
  };
});
