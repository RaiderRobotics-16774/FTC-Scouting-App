/* Master list: FTCScout event rankings panel. Loads one event's rankings
   from FTCScout (see ftcscout.js), shows when they were fetched and when
   FTCScout last changed them, and falls back to the copy saved on this
   device when offline or when FTCScout can't be reached. */
(function () {
  "use strict";

  var F = window.FTCScout;
  var $ = function (id) { return document.getElementById(id); };

  var form = $("ftcs-form");
  var seasonInput = $("ftcs-season");
  var codeInput = $("ftcs-code");
  var loadBtn = $("ftcs-load");
  var statusEl = $("ftcs-status");
  var metaEl = $("ftcs-meta");
  var tableWrap = $("ftcs-table-wrap");
  var body = document.querySelector("#ftcs-table tbody");

  var cache = { season: F.DEFAULT_SEASON, code: "", snapshot: null };
  var scoutedCounts = {};
  var loading = false;
  var storageOk = true;

  function readCache() {
    try {
      cache = F.parseCache(window.localStorage.getItem(F.CACHE_KEY));
    } catch (err) {
      storageOk = false;
    }
  }

  function writeCache() {
    try {
      window.localStorage.setItem(F.CACHE_KEY, F.serializeCache(cache));
      return true;
    } catch (err) {
      return false;
    }
  }

  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.className = "ftcs-status" + (kind ? " is-" + kind : "");
  }

  function when(iso) {
    if (!iso) return "unknown";
    var d = new Date(iso);
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function ago(iso) {
    var mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!Number.isFinite(mins)) return "";
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hrs = Math.round(mins / 60);
    if (hrs < 48) return hrs + (hrs === 1 ? " hour ago" : " hours ago");
    return Math.round(hrs / 24) + " days ago";
  }

  function fmt(n, digits) {
    return n === null || n === undefined ? "—" : digits ? n.toFixed(digits) : String(n);
  }

  function cell(tr, text, className) {
    var td = document.createElement("td");
    td.textContent = text;
    if (className) td.className = className;
    tr.appendChild(td);
    return td;
  }

  function line(parent, text, className) {
    var p = document.createElement("p");
    p.textContent = text;
    if (className) p.className = className;
    parent.appendChild(p);
    return p;
  }

  function renderSnapshot() {
    var snap = cache.snapshot;
    metaEl.textContent = "";
    body.textContent = "";
    if (!snap) {
      metaEl.hidden = true;
      tableWrap.hidden = true;
      return;
    }

    metaEl.hidden = false;
    var title = line(metaEl, "", "ftcs-meta__title");
    var link = document.createElement("a");
    link.href = F.eventPageUrl(snap.season, snap.code);
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = (snap.event && snap.event.name ? snap.event.name : snap.code) + " (" + snap.code + ", " + snap.season + ")";
    title.appendChild(link);

    var stale = F.freshness(snap) === "stale";
    line(metaEl, "Fetched from FTCScout: " + when(snap.fetchedAt) + " (" + ago(snap.fetchedAt) + ")" +
      (stale ? " · may be out of date, tap Load rankings to refresh" : ""), stale ? "is-stale" : "");
    var src = F.sourceUpdatedAt(snap);
    line(metaEl, "FTCScout last changed this event's data: " + when(src) +
      ". FTCScout copies results from FIRST and does not publish how often, so very recent matches may be missing.", "ftcs-meta__fine");

    if (!snap.rows.length) {
      tableWrap.hidden = true;
      line(metaEl, "FTCScout doesn't list any teams for this event yet.", "table-empty");
      return;
    }
    if (!F.hasRankings(snap)) {
      line(metaEl, "No rankings yet: no qualification matches have been reported for this event. Teams are listed by number.", "table-empty");
    }

    tableWrap.hidden = false;
    snap.rows.forEach(function (r) {
      var tr = document.createElement("tr");
      cell(tr, fmt(r.rank), "num");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = r.team;
      tr.appendChild(th);
      cell(tr, r.wins === null ? "—" : r.wins + "-" + fmt(r.losses) + "-" + fmt(r.ties), "num");
      cell(tr, fmt(r.rp, r.rp !== null && r.rp % 1 ? 2 : 0), "num");
      cell(tr, fmt(r.tb1, r.tb1 !== null && r.tb1 % 1 ? 1 : 0), "num");
      cell(tr, fmt(r.tb2, r.tb2 !== null && r.tb2 % 1 ? 1 : 0), "num");
      cell(tr, fmt(r.played), "num");
      cell(tr, fmt(r.npOpr, 1), "num");
      cell(tr, String(scoutedCounts[r.team] || 0), "num");
      body.appendChild(tr);
    });
  }

  function announce() {
    document.dispatchEvent(new CustomEvent("ftcscout-change", { detail: { snapshot: cache.snapshot } }));
  }

  function setLoading(on) {
    loading = on;
    loadBtn.disabled = on;
    loadBtn.textContent = on ? "Loading…" : "Load rankings";
    form.setAttribute("aria-busy", on ? "true" : "false");
  }

  function load() {
    if (loading) return;
    var season = F.normalizeSeason(seasonInput.value);
    var code = F.normalizeEventCode(codeInput.value);
    if (!season) { setStatus("Enter a season year, like 2026.", "error"); seasonInput.focus(); return; }
    if (!code) { setStatus("Enter an event code (letters and numbers only, like USCAFFFAQ).", "error"); codeInput.focus(); return; }
    codeInput.value = code;

    var hadSame = cache.snapshot && cache.snapshot.code === code && cache.snapshot.season === season;
    setLoading(true);
    setStatus("Loading " + code + " rankings from FTCScout…", "loading");

    F.fetchEventRankings({ season: season, code: code, online: navigator.onLine !== false })
      .then(function (snap) {
        cache = { season: season, code: code, snapshot: snap };
        var saved = storageOk && writeCache();
        setStatus("Loaded " + snap.rows.length + " teams from FTCScout." +
          (saved ? "" : " (Couldn't save a copy on this device for offline use.)"), saved ? "ok" : "error");
        renderSnapshot();
        announce();
      })
      .catch(function (err) {
        var msg = err && err.message ? err.message : "Couldn't load rankings.";
        if (err && (err.kind === "offline" || err.kind === "network" || err.kind === "timeout")) {
          msg += hadSame ? " Showing the copy saved on this device." : (cache.snapshot ? " Below is the last event you loaded (" + cache.snapshot.code + ")." : " No saved copy of this event on this device yet.");
        } else if (cache.snapshot) {
          msg += " Below is the last event you loaded (" + cache.snapshot.code + ").";
        }
        setStatus(msg, "error");
        renderSnapshot();
      })
      .then(function () { setLoading(false); });
  }

  form.addEventListener("submit", function (evt) {
    evt.preventDefault();
    load();
  });

  document.addEventListener("master-change", function (evt) {
    scoutedCounts = {};
    (evt.detail && evt.detail.entries || []).forEach(function (e) {
      var t = String(e.teamNumber || "").trim();
      if (t) scoutedCounts[t] = (scoutedCounts[t] || 0) + 1;
    });
    renderSnapshot();
  });

  // "End competition" on the master list: forget the event's rankings.
  document.addEventListener("competition-end", function () {
    cache = { season: cache.season, code: "", snapshot: null };
    writeCache();
    codeInput.value = "";
    setStatus("Enter an event code and tap Load rankings.", "");
    renderSnapshot();
    announce();
  });

  window.addEventListener("online", function () {
    if (cache.snapshot && F.freshness(cache.snapshot) === "stale") setStatus("Back online. Tap Load rankings to refresh.", "");
  });
  window.addEventListener("offline", function () {
    setStatus("Offline. Showing the rankings saved on this device" + (cache.snapshot ? "." : " (none saved yet)."), "error");
  });

  // ---------- Start ----------

  readCache();
  seasonInput.value = cache.season;
  codeInput.value = cache.code;
  if (!storageOk) {
    setStatus("Browser storage is unavailable, so rankings can't be kept for offline use.", "error");
  } else if (cache.snapshot) {
    setStatus(navigator.onLine === false ? "Offline. Showing the rankings saved on this device." : "Showing the rankings saved on this device. Tap Load rankings to refresh.", "");
  } else {
    setStatus("Enter an event code and tap Load rankings.", "");
  }
  renderSnapshot();
  announce();
})();
