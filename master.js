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
    $("clear-btn").disabled = master.length === 0;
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

  $("clear-btn").addEventListener("click", function () {
    if (!window.confirm("Clear all " + master.length + " entries from the master list on this device?\n\nScouts' phones keep their own copies. Export CSV first if you need one.")) return;
    master = [];
    persist();
    render();
    setStatus("Master list cleared.");
  });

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
})();
