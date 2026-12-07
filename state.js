/* Pure helpers for the scouting entry: storage format, export, and the
   robot start marker. No DOM access, so they can be tested in Node. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ScoutState = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var STORAGE_KEY = "biobuzz-scouting-sheet:v1"; // the sheet being filled in
  var ENTRIES_KEY = "biobuzz-entries:v1"; // entries saved on this device
  var MASTER_KEY = "biobuzz-master:v1"; // the lead scout's combined list
  var SCHEMA_VERSION = 1;

  // Bookkeeping fields that are not scouting data.
  var META_KEYS = { id: true, savedAt: true };

  // BIOBUZZ field in percentages (0-100 across from the red wall, 0-100 down
  // from the rear wall; audience at the bottom). Matches index.html.
  // Columns A-C (x < 50) are the red side, D-F the blue side.
  var LOADING_ZONES = {
    red: { x0: 0, x1: 7.5, y0: 17.5, y1: 33.3 },
    blue: { x0: 92.5, x1: 100, y0: 66.7, y1: 82.5 }
  };

  // Where the unplaced robot is drawn: against its own alliance wall,
  // outside the loading zone (a legal start per rule G304).
  var DEFAULT_START = {
    red: { x: 5, y: 45 },
    blue: { x: 95, y: 55 }
  };

  var ZONE_TEXT = {
    "red-loading-zone": "in the red loading zone",
    "blue-loading-zone": "in the blue loading zone",
    "red-side": "on the red side",
    "blue-side": "on the blue side"
  };

  function hasEnteredData(entry) {
    if (!entry || typeof entry !== "object") return false;
    return Object.keys(entry).some(function (key) {
      if (META_KEYS[key]) return false;
      var value = entry[key];
      if (value === null || value === undefined) return false;
      if (Array.isArray(value)) return value.length > 0;
      if (typeof value === "string") return value.trim() !== "";
      if (typeof value === "object") return true;
      return Boolean(value);
    });
  }

  function serializeForStorage(entry, now) {
    return JSON.stringify({
      version: SCHEMA_VERSION,
      savedAt: (now || new Date()).toISOString(),
      entry: entry
    });
  }

  // Returns the stored entry, or null if missing, corrupt, or from another schema.
  function parseStored(raw) {
    if (!raw) return null;
    try {
      var data = JSON.parse(raw);
      if (!data || typeof data !== "object" || data.version !== SCHEMA_VERSION) return null;
      if (!data.entry || typeof data.entry !== "object" || Array.isArray(data.entry)) return null;
      return data.entry;
    } catch (err) {
      return null;
    }
  }

  function buildExport(entry, now) {
    return {
      sheet: "BIOBUZZ Match Scouting Sheet",
      version: SCHEMA_VERSION,
      exportedAt: (now || new Date()).toISOString(),
      entry: entry
    };
  }

  function slug(value) {
    return String(value || "")
      .trim()
      .replace(/[^A-Za-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32);
  }

  function pad(n) { return n < 10 ? "0" + n : String(n); }

  function exportFileName(entry, now) {
    var parts = ["biobuzz"];
    var match = slug(entry && entry.matchNumber);
    var team = slug(entry && entry.teamNumber);
    if (match) parts.push("match-" + match);
    if (team) parts.push("team-" + team);
    if (parts.length === 1) {
      var d = now || new Date();
      parts.push(d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()));
    }
    return parts.join("_") + ".json";
  }

  function clampPercent(value) {
    var n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
  }

  function normalizeMarker(marker) {
    if (!marker || typeof marker !== "object") return null;
    if (marker.x === null || marker.y === null || marker.x === "" || marker.y === "") return null;
    var x = Number(marker.x);
    var y = Number(marker.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: clampPercent(x), y: clampPercent(y) };
  }

  function inBox(m, box) {
    return m.x >= box.x0 && m.x <= box.x1 && m.y >= box.y0 && m.y <= box.y1;
  }

  // "red-loading-zone", "blue-loading-zone", "red-side", "blue-side", or null.
  function zoneFor(marker) {
    var m = normalizeMarker(marker);
    if (!m) return null;
    if (inBox(m, LOADING_ZONES.red)) return "red-loading-zone";
    if (inBox(m, LOADING_ZONES.blue)) return "blue-loading-zone";
    return m.x < 50 ? "red-side" : "blue-side";
  }

  function defaultMarker(alliance) {
    var d = DEFAULT_START[alliance] || DEFAULT_START.red;
    return { x: d.x, y: d.y };
  }

  function describeMarker(marker) {
    var m = normalizeMarker(marker);
    if (!m) return "Start position: not marked.";
    return "Start position: " + ZONE_TEXT[zoneFor(m)] + " (" + Math.round(m.x) + "% from red wall, " +
      Math.round(m.y) + "% from rear wall).";
  }

  // ---------- Saved entries (a list on each device, and the master list) ----------

  function makeId(random) {
    var rand = random || Math.random;
    var id = Date.now().toString(36);
    for (var i = 0; i < 8; i++) id += Math.floor(rand() * 36).toString(36);
    return id;
  }

  function isEntry(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value) &&
      typeof value.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value.id);
  }

  function stripMeta(entry) {
    var out = {};
    Object.keys(entry || {}).forEach(function (key) {
      if (!META_KEYS[key]) out[key] = entry[key];
    });
    return out;
  }

  // JSON with sorted keys, so equal content always gives the same string.
  function stableStringify(value) {
    if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).sort().map(function (k) {
        return JSON.stringify(k) + ":" + stableStringify(value[k]);
      }).join(",") + "}";
    }
    return JSON.stringify(value === undefined ? null : value);
  }

  function sameContent(a, b) {
    return stableStringify(stripMeta(a)) === stableStringify(stripMeta(b));
  }

  // Short hash so an imported entry without an id gets a stable one.
  function contentId(entry) {
    var s = stableStringify(stripMeta(entry));
    var h1 = 0x811c9dc5;
    var h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 + c, 2246822519) >>> 0;
    }
    return "f" + h1.toString(36) + h2.toString(36);
  }

  // Splits "Q12" into ["Q", 12] so Q2 sorts before Q10.
  function matchParts(match) {
    var m = /^\s*([A-Za-z]*)\s*0*(\d+)?/.exec(String(match || ""));
    return [m && m[1] ? m[1].toUpperCase() : "", m && m[2] ? Number(m[2]) : Infinity];
  }

  function compareEntries(a, b) {
    var blankA = !String(a.matchNumber || "").trim();
    var blankB = !String(b.matchNumber || "").trim();
    if (blankA !== blankB) return blankA ? 1 : -1; // no match # sorts last
    var pa = matchParts(a.matchNumber);
    var pb = matchParts(b.matchNumber);
    if (pa[0] !== pb[0]) return pa[0] < pb[0] ? -1 : 1;
    if (pa[1] !== pb[1]) return pa[1] < pb[1] ? -1 : 1;
    var ta = Number(a.teamNumber) || Infinity;
    var tb = Number(b.teamNumber) || Infinity;
    if (ta !== tb) return ta < tb ? -1 : 1;
    return String(a.savedAt || "").localeCompare(String(b.savedAt || ""));
  }

  function sortEntries(list) {
    return list.slice().sort(compareEntries);
  }

  function upsertEntry(list, entry) {
    return sortEntries(list.filter(function (e) { return e.id !== entry.id; }).concat([entry]));
  }

  function removeEntry(list, id) {
    return list.filter(function (e) { return e.id !== id; });
  }

  function serializeEntryList(list) {
    return JSON.stringify({ version: SCHEMA_VERSION, entries: list });
  }

  function parseEntryList(raw) {
    if (!raw) return [];
    try {
      var data = JSON.parse(raw);
      if (!data || data.version !== SCHEMA_VERSION || !Array.isArray(data.entries)) return [];
      return sortEntries(data.entries.filter(isEntry));
    } catch (err) {
      return [];
    }
  }

  // Adds incoming entries to a list. Same id: the newer savedAt wins.
  function mergeEntries(existing, incoming) {
    var byId = {};
    existing.forEach(function (e) { byId[e.id] = e; });
    var result = { added: 0, updated: 0, unchanged: 0, rejected: 0 };
    (incoming || []).forEach(function (e) {
      if (!isEntry(e)) { result.rejected++; return; }
      var current = byId[e.id];
      if (!current) {
        byId[e.id] = e;
        result.added++;
      } else if (String(e.savedAt || "") > String(current.savedAt || "") && !sameContent(e, current)) {
        byId[e.id] = e;
        result.updated++;
      } else {
        result.unchanged++;
      }
    });
    result.entries = sortEntries(Object.keys(byId).map(function (k) { return byId[k]; }));
    return result;
  }

  // Reads entries out of an exported JSON file: a list export, a
  // single-sheet export, or a bare array.
  function entriesFromFile(data) {
    var list;
    if (Array.isArray(data)) list = data;
    else if (data && Array.isArray(data.entries)) list = data.entries;
    else if (data && data.entry && typeof data.entry === "object") list = [data.entry];
    else return [];
    return list.filter(function (e) { return e && typeof e === "object" && !Array.isArray(e); })
      .map(function (e) {
        if (isEntry(e)) return e;
        var copy = stripMeta(e);
        copy.id = contentId(copy);
        copy.savedAt = typeof e.savedAt === "string" ? e.savedAt : "";
        return copy;
      });
  }

  function entryTitle(entry) {
    var match = String(entry.matchNumber || "").trim();
    var team = String(entry.teamNumber || "").trim();
    return (match ? "Match " + match : "No match #") + " · " + (team ? "Team " + team : "No team #");
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    ENTRIES_KEY: ENTRIES_KEY,
    MASTER_KEY: MASTER_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    makeId: makeId,
    isEntry: isEntry,
    stripMeta: stripMeta,
    stableStringify: stableStringify,
    sameContent: sameContent,
    contentId: contentId,
    sortEntries: sortEntries,
    upsertEntry: upsertEntry,
    removeEntry: removeEntry,
    serializeEntryList: serializeEntryList,
    parseEntryList: parseEntryList,
    mergeEntries: mergeEntries,
    entriesFromFile: entriesFromFile,
    entryTitle: entryTitle,
    LOADING_ZONES: LOADING_ZONES,
    hasEnteredData: hasEnteredData,
    serializeForStorage: serializeForStorage,
    parseStored: parseStored,
    buildExport: buildExport,
    exportFileName: exportFileName,
    clampPercent: clampPercent,
    normalizeMarker: normalizeMarker,
    zoneFor: zoneFor,
    defaultMarker: defaultMarker,
    describeMarker: describeMarker
  };
});
