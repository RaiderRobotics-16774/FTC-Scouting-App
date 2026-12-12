/* Raider Radar Master List: combines entries from every scout (QR scan or file
   import), shows a per-team summary, and exports CSV. All offline. */
(function () {
  "use strict";

  var S = window.ScoutState;
  var T = window.ScoutTransfer;
  var R = window.ScoutReport;
  var Schema = window.ScoutSchema;
  var $ = function (id) { return document.getElementById(id); };

  var statusEl = $("status");
  var teamBody = document.querySelector("#team-table tbody");
  var entryBody = document.querySelector("#entry-table tbody");
  var scanDialog = $("scan-dialog");
  var video = $("scan-video");
  var scanStatus = $("scan-status");
  var scanLog = $("scan-log");

  var master = [];
  var sort = { key: "team", dir: 1 };

  var POTENTIAL_LABEL = {};
  Schema.POTENTIAL.forEach(function (p) { POTENTIAL_LABEL[p.value] = p.label; });

  // ---------- Storage ----------

  function setStatus(text, warning) {
    statusEl.textContent = text;
    statusEl.classList.toggle("is-warning", Boolean(warning));
  }

  function load() {
    try {
      master = S.parseEntryList(window.localStorage.getItem(S.MASTER_KEY));
    } catch (err) {
      setStatus("Browser storage is unavailable; the master list will not survive a refresh.", true);
    }
  }

  function persist() {
    try {
      window.localStorage.setItem(S.MASTER_KEY, S.serializeEntryList(master));
      return true;
    } catch (err) {
      setStatus("Could not save the master list on this device. Export CSV to keep a copy.", true);
      return false;
    }
  }

  function addEntries(incoming, source) {
    var result = S.mergeEntries(master, incoming);
    master = result.entries;
    persist();
    render();
    var parts = [result.added + " new"];
    if (result.updated) parts.push(result.updated + " updated");
    if (result.unchanged) parts.push(result.unchanged + " already in list");
    if (result.rejected) parts.push(result.rejected + " unreadable");
    var message = source + ": " + parts.join(", ") + ".";
    setStatus(message);
    return { result: result, message: message };
  }

  // ---------- Rendering ----------

  function cell(row, text, className) {
    var td = document.createElement("td");
    td.textContent = text;
    if (className) td.className = className;
    row.appendChild(td);
    return td;
  }

  function pct(rate) {
    return Math.round(rate * 100) + "%";
  }

  function potentialText(p) {
    var bits = [];
    if (p.top) bits.push(p.top + " top");
    if (p.good) bits.push(p.good + " good");
    if (p.maybe) bits.push(p.maybe + " maybe");
    if (p.avoid) bits.push(p.avoid + " avoid");
    return bits.join(" · ") || "—";
  }

  function sortValue(row, key) {
    if (key === "team") return Number(row.team) || Infinity;
    if (key === "entries") return row.entries;
    if (key === "avg") return row.avgContribution === null ? -1 : row.avgContribution;
    if (key === "potential") {
      var p = row.potential;
      return (p.top * 3 + p.good * 2 + p.maybe - p.avoid * 2) / row.entries;
    }
    return row.rates[key] || 0;
  }

  function renderTeams() {
    var rows = R.teamSummary(master);
    rows.sort(function (a, b) {
      var va = sortValue(a, sort.key);
      var vb = sortValue(b, sort.key);
      if (va === vb) return (Number(a.team) || Infinity) - (Number(b.team) || Infinity);
      return va < vb ? -sort.dir : sort.dir;
    });
    teamBody.textContent = "";
    rows.forEach(function (r) {
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = r.team;
      tr.appendChild(th);
      cell(tr, String(r.entries), "num");
      cell(tr, r.avgContribution === null ? "—" : r.avgContribution.toFixed(1), "num");
      cell(tr, potentialText(r.potential));
      ["auto:hive-tip", "shooting:teleop-tips", "endgame:owned-flower", "endgame:park", "defense:played"].forEach(function (k) {
        cell(tr, pct(r.rates[k]), "num");
      });
      teamBody.appendChild(tr);
    });
    $("teams-empty").hidden = rows.length > 0;

    Array.prototype.forEach.call(document.querySelectorAll("#team-table th"), function (th) {
      var b = th.querySelector("button");
      var active = b && b.getAttribute("data-sort") === sort.key;
      if (active) th.setAttribute("aria-sort", sort.dir > 0 ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    });
    return rows.length;
  }

  function renderEntries() {
    entryBody.textContent = "";
    master.forEach(function (e) {
      var tr = document.createElement("tr");
      cell(tr, String(e.matchNumber || "—"));
      cell(tr, String(e.teamNumber || "—"));
      var a = cell(tr, e.alliance === "red" ? "Red" : e.alliance === "blue" ? "Blue" : "—");
      if (e.alliance === "red" || e.alliance === "blue") a.className = "alliance-tag alliance-tag--" + e.alliance;
      cell(tr, String(e.contribution || "—"), "num");
      cell(tr, POTENTIAL_LABEL[e.potential] || "—");
      cell(tr, String(e.scouts || "—"));
      var actions = cell(tr, "", "row-actions");
      actions.appendChild(button("View", function () { showDetail(e); }));
      actions.appendChild(button("Remove", function () { removeEntry(e); }, "btn--danger"));
      entryBody.appendChild(tr);
    });
  }

  function render() {
    var teams = renderTeams();
    renderEntries();
    $("totals").textContent = master.length + (master.length === 1 ? " entry" : " entries") + " · " +
      teams + (teams === 1 ? " team" : " teams");
    $("csv-btn").disabled = master.length === 0;
    $("share-btn").disabled = master.length === 0;
    $("end-btn").disabled = master.length === 0;
    renderReminder();
    // Partner compatibility and FTCScout rankings (partner.js, rankings.js) follow the list.
    document.dispatchEvent(new CustomEvent("master-change", { detail: { entries: master.slice() } }));
  }

  function button(label, onClick, extraClass) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn--small" + (extraClass ? " " + extraClass : "");
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }

  document.querySelector("#team-table thead").addEventListener("click", function (evt) {
    var b = evt.target.closest("button[data-sort]");
    if (!b) return;
    var key = b.getAttribute("data-sort");
    // Numbers read best biggest-first; team numbers smallest-first.
    sort = sort.key === key ? { key: key, dir: -sort.dir } : { key: key, dir: key === "team" ? 1 : -1 };
    renderTeams();
  });

  // ---------- Entry details / remove ----------

  function showDetail(e) {
    var dl = $("detail-body");
    dl.textContent = "";
    function row(label, value) {
      var dt = document.createElement("dt");
      dt.textContent = label;
      var dd = document.createElement("dd");
      dd.textContent = value || "—";
      dl.appendChild(dt);
      dl.appendChild(dd);
    }
    row("Match", e.matchNumber);
    row("Team", e.teamNumber);
    row("Alliance", e.alliance === "red" ? "Red" : e.alliance === "blue" ? "Blue" : "");
    row("Scouts", e.scouts);
    row("Start", S.describeMarker(e.startPosition).replace(/^Start position: /, ""));
    Schema.GROUPS.forEach(function (g) {
      var picked = Array.isArray(e[g.name]) ? e[g.name] : [];
      row(g.label, g.options.filter(function (o) { return picked.indexOf(o.value) !== -1; })
        .map(function (o) { return o.label; }).join(", "));
    });
    row("Contribution", e.contribution ? e.contribution + " · " + (Schema.CONTRIBUTION[e.contribution] || "") : "");
    row("Partner potential", POTENTIAL_LABEL[e.potential]);
    Schema.TEXT_FIELDS.forEach(function (f) { row(f.label, typeof e[f.value] === "string" ? e[f.value] : ""); });
    row("Saved", e.savedAt ? new Date(e.savedAt).toLocaleString() : "");
    $("detail-title").textContent = S.entryTitle(e);
    $("detail-dialog").showModal();
  }

  function removeEntry(e) {
    if (!window.confirm("Remove " + S.entryTitle(e) + " from the master list?")) return;
    master = S.removeEntry(master, e.id);
    persist();
    render();
    setStatus("Removed " + S.entryTitle(e) + ".");
  }

  // ---------- Import ----------

  $("file-input").addEventListener("change", function (evt) {
    var files = Array.prototype.slice.call(evt.target.files || []);
    evt.target.value = "";
    if (!files.length) return;
    var failed = [];
    Promise.all(files.map(function (f) {
      return f.text().then(function (text) {
        var list = S.entriesFromFile(JSON.parse(text));
        if (!list.length) failed.push(f.name);
        return list;
      }).catch(function () {
        failed.push(f.name);
        return [];
      });
    })).then(function (lists) {
      var all = [].concat.apply([], lists);
      var out = addEntries(all, files.length === 1 ? files[0].name : files.length + " files");
      if (failed.length) setStatus(out.message + " Couldn't read: " + failed.join(", ") + ".", true);
    });
  });

  $("add-device-btn").addEventListener("click", function () {
    var mine = [];
    try {
      mine = S.parseEntryList(window.localStorage.getItem(S.ENTRIES_KEY));
    } catch (err) { /* handled below */ }
    if (!mine.length) {
      setStatus("This phone has no saved entries on the scouting sheet.", true);
      return;
    }
    addEntries(mine, "This phone");
  });

  // ---------- Export / clear ----------

  $("csv-btn").addEventListener("click", function () {
    var csv = String.fromCharCode(0xFEFF) + R.toCSV(master); // byte-order mark so Excel reads UTF-8
    var stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
    var name = "biobuzz-master_" + stamp + ".csv";
    var url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    var link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setStatus("Exported " + name + " (" + master.length + " entries).");
  });

  // ---------- Share the master list to scouts ----------

  var Comp = window.ScoutCompetition;
  var shareDialog = $("share-dialog");
  var shareQr = { parts: [], index: 0, timer: null, token: 0 };
  var QR_INTERVAL_MS = 1200;

  function readJson(key, parse) {
    try { return parse(window.localStorage.getItem(key)); } catch (err) { return parse(null); }
  }

  function writeRaw(key, raw) {
    try { window.localStorage.setItem(key, raw); return true; } catch (err) { return false; }
  }

  // Same QR drawing as the scouting sheet: SVG built only from module
  // coordinates, never from entry text.
  function qrSvg(text) {
    var qr = window.qrcode(0, "L");
    qr.addData(text, "Byte");
    qr.make();
    var n = qr.getModuleCount();
    var quiet = 4;
    var path = "";
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) path += "M" + (c + quiet) + "," + (r + quiet) + "h1v1h-1z";
      }
    }
    var size = n + quiet * 2;
    return '<svg viewBox="0 0 ' + size + " " + size + '" shape-rendering="crispEdges" aria-hidden="true">' +
      '<rect width="' + size + '" height="' + size + '" fill="#fff"/><path d="' + path + '" fill="#000"/></svg>';
  }

  function renderSharePart() {
    var box = $("share-qr");
    if (!shareQr.parts.length) { box.textContent = ""; $("share-part").textContent = ""; return; }
    box.innerHTML = qrSvg(shareQr.parts[shareQr.index]);
    $("share-part").textContent = shareQr.parts.length > 1 ? "Part " + (shareQr.index + 1) + " of " + shareQr.parts.length : "";
  }

  function stopShareCycle() {
    clearInterval(shareQr.timer);
    shareQr.timer = null;
    $("share-pause").textContent = "Play";
  }

  function startShareCycle() {
    stopShareCycle();
    if (shareQr.parts.length < 2) return;
    shareQr.timer = setInterval(function () {
      shareQr.index = (shareQr.index + 1) % shareQr.parts.length;
      renderSharePart();
    }, QR_INTERVAL_MS);
    $("share-pause").textContent = "Pause";
  }

  function shareSelection() {
    var marks = readJson(Comp.SHARED_KEY, Comp.parseMarks);
    var fresh = Comp.newSince(master, marks.marks);
    var mode = document.querySelector('input[name="share-what"]:checked').value;
    return { mode: mode, fresh: fresh, sharedAt: marks.sharedAt, list: mode === "new" ? fresh : master };
  }

  // Marks everything currently in the list as shared, so the next
  // "New since last share" only sends what arrives after this.
  function markShared() {
    var marks = readJson(Comp.SHARED_KEY, Comp.parseMarks).marks;
    var now = Comp.sharedMarks(master);
    Object.keys(now).forEach(function (k) { marks[k] = now[k]; });
    writeRaw(Comp.SHARED_KEY, Comp.serializeMarks(marks));
  }

  function renderShare() {
    var sel = shareSelection();
    $("share-new-label").textContent = "New since last share (" + sel.fresh.length + ")" +
      (sel.sharedAt ? ", last shared " + new Date(sel.sharedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
    $("share-all-label").textContent = "Everything (" + master.length + ")";
    stopShareCycle();
    shareQr.parts = [];
    shareQr.index = 0;
    $("share-file-btn").disabled = sel.list.length === 0;
    if (!sel.list.length) {
      $("share-summary").textContent = "Nothing new since the last share. Choose Everything to send the whole list (for a scout who missed it).";
      $("share-controls").hidden = true;
      renderSharePart();
      return;
    }
    if (typeof window.qrcode !== "function") {
      $("share-summary").textContent = "The QR library failed to load. Use Share as file instead.";
      $("share-controls").hidden = true;
      renderSharePart();
      return;
    }
    var token = ++shareQr.token;
    T.entriesToParts(sel.list).then(function (parts) {
      if (token !== shareQr.token || !shareDialog.open) return; // a newer choice replaced this one
      shareQr.parts = parts;
      shareQr.index = 0;
      var label = sel.list.length + (sel.list.length === 1 ? " entry" : " entries");
      $("share-summary").textContent = "Sharing " + label + (parts.length > 1 ? " in " + parts.length + " codes that cycle automatically." : " in one code.") +
        (parts.length > 15 ? " That's a lot of codes; Share as file is quicker." : "");
      $("share-controls").hidden = parts.length < 2;
      renderSharePart();
      startShareCycle();
      markShared();
    }).catch(function (err) {
      $("share-summary").textContent = (err && err.message) || "Could not make a QR code. Use Share as file instead.";
      $("share-controls").hidden = true;
    });
  }

  $("share-btn").addEventListener("click", function () {
    // Start on "new" if there is anything new, otherwise everything.
    var fresh = Comp.newSince(master, readJson(Comp.SHARED_KEY, Comp.parseMarks).marks);
    document.querySelector('input[name="share-what"][value="' + (fresh.length ? "new" : "all") + '"]').checked = true;
    shareDialog.showModal();
    renderShare();
  });

  Array.prototype.forEach.call(document.querySelectorAll('input[name="share-what"]'), function (r) {
    r.addEventListener("change", renderShare);
  });
  $("share-prev").addEventListener("click", function () {
    if (!shareQr.parts.length) return;
    stopShareCycle();
    shareQr.index = (shareQr.index - 1 + shareQr.parts.length) % shareQr.parts.length;
    renderSharePart();
  });
  $("share-next").addEventListener("click", function () {
    if (!shareQr.parts.length) return;
    stopShareCycle();
    shareQr.index = (shareQr.index + 1) % shareQr.parts.length;
    renderSharePart();
  });
  $("share-pause").addEventListener("click", function () {
    if (shareQr.timer) stopShareCycle(); else startShareCycle();
  });
  shareDialog.addEventListener("close", stopShareCycle);
  window.BiobuzzQr = { svg: qrSvg }; // for the live list's join code (live.js)

  // ---------- Live list: changes from the lead phone (live.js) ----------

  document.addEventListener("live-remote", function (evt) {
    var d = evt.detail || {};
    var removes = d.removes || [];
    var before = master.length;
    var result = S.mergeEntries(master, d.upserts || []);
    var gone = {};
    removes.forEach(function (id) { gone[id] = true; });
    master = result.entries.filter(function (e) { return !gone[e.id]; });
    var removed = result.entries.length - master.length;
    if (!result.added && !result.updated && !removed) return;
    persist();
    render();
    var parts = [];
    if (result.added) parts.push(result.added + " new");
    if (result.updated) parts.push(result.updated + " updated");
    if (removed) parts.push(removed + " removed");
    setStatus("Live list: " + parts.join(", ") + " (" + master.length + " entries" + (before !== master.length ? ", was " + before : "") + ").");
  });

  function downloadText(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  $("share-file-btn").addEventListener("click", function () {
    var sel = shareSelection();
    if (!sel.list.length) return;
    var f = Comp.shareFile(sel.list);
    var file = typeof File === "function" ? new File([f.text], f.name, { type: "application/json" }) : null;
    var label = sel.list.length + (sel.list.length === 1 ? " entry" : " entries");
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: "Raider Radar master list" }).then(function () {
        markShared();
        setStatus("Shared " + label + " as a file. Scouts open Master list and tap Import files.");
      }).catch(function (err) {
        if (err && err.name === "AbortError") return;
        downloadText(f.name, f.text, "application/json");
        markShared();
        setStatus("Couldn't open the share menu, so " + f.name + " was downloaded instead.");
      });
    } else {
      downloadText(f.name, f.text, "application/json");
      markShared();
      setStatus("Downloaded " + f.name + " (" + label + "). Send it to scouts; they tap Import files on Master list.");
    }
  });

  // ---------- End competition / past competitions ----------

  var endDialog = $("end-dialog");

  function ownEntries() {
    try { return S.parseEntryList(window.localStorage.getItem(S.ENTRIES_KEY)); } catch (err) { return []; }
  }

  function rankingsEvent() {
    var F = window.FTCScout;
    if (!F) return null;
    var c = readJson(F.CACHE_KEY, F.parseCache);
    return c.snapshot ? { code: c.snapshot.code, name: c.snapshot.event && c.snapshot.event.name } : null;
  }

  function renderReminder() {
    var box = $("end-reminder");
    var kept = null;
    try { kept = window.localStorage.getItem(Comp.KEPT_KEY); } catch (err) { /* treat as not kept */ }
    if (!Comp.shouldPromptEnd(master, new Date(), kept)) { box.hidden = true; return; }
    var newest = Comp.newestDay(master);
    $("end-reminder-text").textContent = "This list's newest entry is from " + Comp.formatDay(newest) +
      ". Done with that competition? End it to hide or delete these teams.";
    box.hidden = false;
  }

  $("reminder-keep").addEventListener("click", function () {
    writeRaw(Comp.KEPT_KEY, Comp.newestDay(master) || "");
    renderReminder();
  });

  function openEnd() {
    if (!master.length) return;
    var ev = rankingsEvent();
    var first = Comp.oldestDay(master);
    var last = Comp.newestDay(master);
    $("end-summary").textContent = master.length + (master.length === 1 ? " entry" : " entries") + " from " +
      R.teamSummary(master).length + " teams" + (first ? ", saved " + Comp.formatDay(first) + (last !== first ? " to " + Comp.formatDay(last) : "") : "") + ".";
    $("end-name").value = Comp.defaultName(master, ev && ev.name);
    var own = ownEntries().length;
    $("end-own-count").textContent = String(own);
    $("end-own").checked = own > 0;
    $("end-own").disabled = own === 0;
    $("end-rankings").checked = Boolean(ev);
    $("end-rankings").disabled = !ev;
    document.querySelector('input[name="end-mode"][value="archive"]').checked = true;
    endDialog.showModal();
  }

  $("end-btn").addEventListener("click", openEnd);
  $("reminder-end").addEventListener("click", openEnd);

  $("end-form").addEventListener("submit", function (evt) {
    evt.preventDefault();
    var mode = document.querySelector('input[name="end-mode"]:checked').value;
    var count = master.length;
    if (mode === "delete" && !window.confirm("Delete all " + count + " entries from this phone for good?\n\nExport CSV first if you might need them.")) return;

    if (mode === "archive") {
      var ev = rankingsEvent();
      var archives = readJson(Comp.ARCHIVE_KEY, Comp.parseArchives);
      var next = Comp.addArchive(archives, Comp.makeArchive($("end-name").value, master, { eventCode: ev && ev.code }));
      if (!writeRaw(Comp.ARCHIVE_KEY, Comp.serializeArchives(next))) {
        setStatus("Couldn't archive: this phone's storage is full. Export CSV, then choose Delete instead.", true);
        return;
      }
    }

    var notes = [];
    if ($("end-own").checked && !$("end-own").disabled) {
      try {
        window.localStorage.removeItem(S.ENTRIES_KEY);
        notes.push("this phone's saved sheets deleted");
      } catch (err) { /* leave them */ }
    }
    if ($("end-rankings").checked && !$("end-rankings").disabled) {
      document.dispatchEvent(new CustomEvent("competition-end"));
      notes.push("rankings cleared");
    }
    try {
      window.localStorage.removeItem(Comp.SHARED_KEY);
      window.localStorage.removeItem(Comp.KEPT_KEY);
    } catch (err) { /* harmless */ }

    master = [];
    persist();
    endDialog.close();
    render();
    renderPast();
    setStatus((mode === "archive" ? "Competition archived (" + count + " entries hidden; restore it under Past competitions)" :
      "Competition deleted (" + count + " entries)") + (notes.length ? "; " + notes.join(", ") : "") + ".");
  });

  function renderPast() {
    var list = $("past-list");
    var archives = readJson(Comp.ARCHIVE_KEY, Comp.parseArchives);
    list.textContent = "";
    archives.forEach(function (a) {
      var li = document.createElement("li");
      li.className = "entry-list__item";
      var info = document.createElement("div");
      var strong = document.createElement("strong");
      strong.textContent = a.name;
      var meta = document.createElement("span");
      meta.className = "entry-list__meta";
      meta.textContent = a.entries.length + (a.entries.length === 1 ? " entry" : " entries") +
        (a.firstDay ? " · " + Comp.formatDay(a.firstDay) + (a.lastDay && a.lastDay !== a.firstDay ? " to " + Comp.formatDay(a.lastDay) : "") : "") +
        " · archived " + new Date(a.endedAt).toLocaleDateString();
      info.appendChild(strong);
      info.appendChild(meta);
      li.appendChild(info);
      var actions = document.createElement("div");
      actions.className = "entry-list__actions";
      actions.appendChild(button("Restore", function () { restoreArchive(a); }));
      actions.appendChild(button("CSV", function () {
        var name = "biobuzz-" + (a.name.replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "archive") + ".csv";
        downloadText(name, String.fromCharCode(0xFEFF) + R.toCSV(a.entries), "text/csv");
      }));
      actions.appendChild(button("Delete", function () { deleteArchive(a); }, "btn--danger"));
      li.appendChild(actions);
      list.appendChild(li);
    });
    $("past-empty").hidden = archives.length > 0;
  }

  function restoreArchive(a) {
    if (!window.confirm("Restore \"" + a.name + "\" (" + a.entries.length + " entries) into the master list?" +
      (master.length ? "\n\nThey'll be combined with the " + master.length + " entries already there." : ""))) return;
    var result = S.mergeEntries(master, a.entries);
    master = result.entries;
    if (!persist()) return;
    writeRaw(Comp.ARCHIVE_KEY, Comp.serializeArchives(Comp.removeArchive(readJson(Comp.ARCHIVE_KEY, Comp.parseArchives), a.id)));
    render();
    renderPast();
    setStatus("Restored \"" + a.name + "\": " + result.added + " entries back in the list.");
  }

  function deleteArchive(a) {
    if (!window.confirm("Delete the archived competition \"" + a.name + "\" (" + a.entries.length + " entries) for good?")) return;
    writeRaw(Comp.ARCHIVE_KEY, Comp.serializeArchives(Comp.removeArchive(readJson(Comp.ARCHIVE_KEY, Comp.parseArchives), a.id)));
    renderPast();
    setStatus("Deleted \"" + a.name + "\".");
  }

  // ---------- QR scanner ----------

  var assembler = T.createAssembler();
  var stream = null;
  var scanning = false;
  var detector = null;
  var canvas = document.createElement("canvas");
  var ctx = canvas.getContext("2d", { willReadFrequently: true });
  var lastInvalidAt = 0;

  function setScanStatus(text) {
    scanStatus.textContent = text;
  }

  function logTransfer(text, warning) {
    var li = document.createElement("li");
    li.textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + " · " + text;
    if (warning) li.className = "is-warning";
    scanLog.insertBefore(li, scanLog.firstChild);
  }

  function handleCode(text) {
    var res = assembler.add(text);
    // A live list join code from the lead phone (see live.js).
    if (res.status === "invalid" && window.LiveSync && /[#&?]join=/.test(String(text))) {
      var code = window.LiveSync.parseJoin(text);
      if (code) {
        scanDialog.close();
        document.dispatchEvent(new CustomEvent("live-join", { detail: { code: code } }));
        return;
      }
    }
    if (res.status === "invalid") {
      if (Date.now() - lastInvalidAt > 3000) setScanStatus("That QR code isn't from Raider Radar.");
      lastInvalidAt = Date.now();
      return;
    }
    if (res.status === "done-already") {
      setScanStatus("Already received that transfer. Ready for the next phone.");
      return;
    }
    if (res.status === "progress" || res.status === "repeat") {
      setScanStatus("Receiving: " + res.have + " of " + res.total + " codes. Keep pointing at the screen.");
      return;
    }
    // complete
    T.decodeEntries(res.flag, res.data).then(function (list) {
      var out = addEntries(S.entriesFromFile(list), "Scanned");
      var r = out.result;
      logTransfer(list.length + (list.length === 1 ? " entry" : " entries") + ": " + r.added + " new" +
        (r.updated ? ", " + r.updated + " updated" : "") + (r.unchanged ? ", " + r.unchanged + " already in list" : ""));
      setScanStatus("Got it! Ready for the next phone.");
      if (navigator.vibrate) navigator.vibrate(80);
    }).catch(function (err) {
      assembler.forget(res.session);
      logTransfer("A transfer couldn't be read: " + (err.message || "unknown error") + " Try again.", true);
      setScanStatus("That transfer couldn't be read. Scan it again.");
    });
  }

  function scanFrame() {
    if (!scanning) return;
    var next = function () { if (scanning) setTimeout(scanFrame, 120); };
    if (video.readyState < 2 || !video.videoWidth) { next(); return; }

    if (detector) {
      detector.detect(video).then(function (codes) {
        codes.forEach(function (c) { handleCode(c.rawValue); });
      }).catch(function () { detector = null; }).then(next);
      return;
    }

    var scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    var w = Math.round(video.videoWidth * scale);
    var h = Math.round(video.videoHeight * scale);
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    var code = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
    if (code && code.data) handleCode(code.data);
    next();
  }

  function setupDetector() {
    detector = null;
    if (!("BarcodeDetector" in window)) return Promise.resolve();
    return window.BarcodeDetector.getSupportedFormats().then(function (formats) {
      if (formats.indexOf("qr_code") !== -1) detector = new window.BarcodeDetector({ formats: ["qr_code"] });
    }).catch(function () { detector = null; });
  }

  function startScanner() {
    scanDialog.showModal();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScanStatus("The camera isn't available here. Open this page from the team's GitHub Pages site (https), not as a file.");
      return;
    }
    if (typeof window.jsQR !== "function" && !("BarcodeDetector" in window)) {
      setScanStatus("The QR reader failed to load. Use Import files instead.");
      return;
    }
    setScanStatus("Starting camera…");
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(function (s) {
        if (!scanDialog.open) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s;
        video.srcObject = s;
        return video.play().then(setupDetector).then(function () {
          scanning = true;
          setScanStatus("Point the camera at a scout's QR code.");
          scanFrame();
        });
      })
      .catch(function (err) {
        setScanStatus(err && err.name === "NotAllowedError"
          ? "Camera permission was blocked. Allow camera access for this site, then try again."
          : "Couldn't start the camera (" + (err && err.message ? err.message : "unknown error") + ").");
      });
  }

  function stopScanner() {
    scanning = false;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
    video.srcObject = null;
  }

  $("scan-btn").addEventListener("click", startScanner);
  scanDialog.addEventListener("close", stopScanner);

  Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (b) {
    b.addEventListener("click", function () { b.closest("dialog").close(); });
  });

  // ---------- Start ----------

  load();
  render();
  renderPast();
})();
