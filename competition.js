/* Competition lifecycle for the master list:
   - sharing the master list back out to scouts' phones ("new since the
     last share" or everything), and
   - ending a competition: archiving (hidden, can be restored) or deleting
     the list, with a reminder once the entries are from an earlier day.
   No DOM access, so it can be tested in Node. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ScoutCompetition = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ARCHIVE_KEY = "biobuzz-archive:v1"; // past competitions on this device
  var SHARED_KEY = "biobuzz-shared:v1"; // what the master list last shared
  var KEPT_KEY = "biobuzz-kept-day:v1"; // "keep using" answer to the end reminder
  var VERSION = 1;

  function pad(n) { return n < 10 ? "0" + n : String(n); }

  // Local calendar day, "YYYY-MM-DD".
  function dayOf(date) {
    var d = date instanceof Date ? date : new Date(date);
    if (!Number.isFinite(d.getTime())) return null;
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  // The newest local day any entry was saved on, or null.
  function newestDay(entries) {
    var best = null;
    (entries || []).forEach(function (e) {
      if (!e || typeof e.savedAt !== "string" || !e.savedAt) return;
      var day = dayOf(e.savedAt);
      if (day && (!best || day > best)) best = day;
    });
    return best;
  }

  function oldestDay(entries) {
    var best = null;
    (entries || []).forEach(function (e) {
      if (!e || typeof e.savedAt !== "string" || !e.savedAt) return;
      var day = dayOf(e.savedAt);
      if (day && (!best || day < best)) best = day;
    });
    return best;
  }

  // True when the list has entries, none of them saved today, and the user
  // hasn't already said "keep using" for this list's newest day.
  function shouldPromptEnd(entries, now, keptDay) {
    var newest = newestDay(entries);
    if (!newest) return false;
    if (newest >= dayOf(now || new Date())) return false;
    return keptDay !== newest;
  }

  function formatDay(day) {
    if (!day) return "";
    var parts = day.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2])
      .toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }

  function defaultName(entries, eventName) {
    if (eventName) return String(eventName).slice(0, 80);
    var a = oldestDay(entries);
    var b = newestDay(entries);
    if (!a) return "Competition";
    return "Competition " + (a === b ? a : a + " to " + b);
  }

  // ---------- Sharing the master list to scouts ----------

  // Remembers which entry versions were shared: { id: savedAt }.
  function sharedMarks(entries) {
    var marks = {};
    (entries || []).forEach(function (e) { if (e && e.id) marks[e.id] = String(e.savedAt || ""); });
    return marks;
  }

  // Entries that are new or changed since the marks were taken.
  function newSince(entries, marks) {
    var m = marks || {};
    return (entries || []).filter(function (e) {
      return !Object.prototype.hasOwnProperty.call(m, e.id) || m[e.id] !== String(e.savedAt || "");
    });
  }

  function serializeMarks(marks, now) {
    return JSON.stringify({ version: VERSION, sharedAt: (now || new Date()).toISOString(), marks: marks || {} });
  }

  // Returns { sharedAt, marks } or an empty record.
  function parseMarks(raw) {
    var empty = { sharedAt: null, marks: {} };
    if (!raw) return empty;
    try {
      var data = JSON.parse(raw);
      if (!data || data.version !== VERSION || !data.marks || typeof data.marks !== "object" || Array.isArray(data.marks)) return empty;
      var marks = {};
      Object.keys(data.marks).forEach(function (k) {
        if (typeof data.marks[k] === "string") marks[k] = data.marks[k];
      });
      return { sharedAt: typeof data.sharedAt === "string" ? data.sharedAt : null, marks: marks };
    } catch (err) {
      return empty;
    }
  }

  // The JSON file a scout imports with "Import files" (same shape as the
  // sheet's "Download all", so the existing importer reads it).
  function shareFile(entries, now) {
    var d = now || new Date();
    return {
      name: "biobuzz-master-share_" + dayOf(d).replace(/-/g, "") + "-" + pad(d.getHours()) + pad(d.getMinutes()) + ".json",
      text: JSON.stringify({ sheet: "BIOBUZZ Master List", version: 1, exportedAt: d.toISOString(), entries: entries })
    };
  }

  // ---------- Archive of past competitions ----------

  function makeArchive(name, entries, extra, now, random) {
    var rand = random || Math.random;
    var id = "c" + (now || new Date()).getTime().toString(36);
    for (var i = 0; i < 4; i++) id += Math.floor(rand() * 36).toString(36);
    var e = extra || {};
    return {
      id: id,
      name: String(name || "").trim().slice(0, 80) || defaultName(entries),
      endedAt: (now || new Date()).toISOString(),
      firstDay: oldestDay(entries),
      lastDay: newestDay(entries),
      eventCode: typeof e.eventCode === "string" ? e.eventCode : null,
      entries: (entries || []).slice()
    };
  }

  function isArchive(a) {
    return Boolean(a) && typeof a === "object" && typeof a.id === "string" &&
      typeof a.name === "string" && typeof a.endedAt === "string" && Array.isArray(a.entries);
  }

  function serializeArchives(list) {
    return JSON.stringify({ version: VERSION, archives: list || [] });
  }

  // Newest first.
  function parseArchives(raw) {
    if (!raw) return [];
    try {
      var data = JSON.parse(raw);
      if (!data || data.version !== VERSION || !Array.isArray(data.archives)) return [];
      return data.archives.filter(isArchive).sort(function (a, b) { return b.endedAt.localeCompare(a.endedAt); });
    } catch (err) {
      return [];
    }
  }

  function addArchive(list, archive) {
    return [archive].concat((list || []).filter(function (a) { return a.id !== archive.id; }));
  }

  function removeArchive(list, id) {
    return (list || []).filter(function (a) { return a.id !== id; });
  }

  return {
    ARCHIVE_KEY: ARCHIVE_KEY,
    SHARED_KEY: SHARED_KEY,
    KEPT_KEY: KEPT_KEY,
    dayOf: dayOf,
    newestDay: newestDay,
    oldestDay: oldestDay,
    shouldPromptEnd: shouldPromptEnd,
    formatDay: formatDay,
    defaultName: defaultName,
    sharedMarks: sharedMarks,
    newSince: newSince,
    serializeMarks: serializeMarks,
    parseMarks: parseMarks,
    shareFile: shareFile,
    makeArchive: makeArchive,
    serializeArchives: serializeArchives,
    parseArchives: parseArchives,
    addArchive: addArchive,
    removeArchive: removeArchive
  };
});
