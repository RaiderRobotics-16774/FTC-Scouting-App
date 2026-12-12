/* Raider Radar (BIOBUZZ match scouting): form state, draft autosave, saved entries,
   field diagram interaction, QR transfer, print, and JSON download. */
(function () {
  "use strict";

  var S = window.ScoutState;
  var T = window.ScoutTransfer;
  var $ = function (id) { return document.getElementById(id); };

  var form = $("scout-form");
  var statusEl = $("save-status");
  var svg = $("field-svg");
  var hitArea = $("field-hit");
  var robot = $("robot-marker");
  var markerStatus = $("marker-status");
  var clearMarkerBtn = $("clear-marker");

  var savedDialog = $("saved-dialog");
  var savedList = $("saved-list");
  var savedEmpty = $("saved-empty");
  var savedCount = $("saved-count");
  var qrDialog = $("qr-dialog");
  var qrBox = $("qr-box");
  var qrPart = $("qr-part");
  var qrSummary = $("qr-summary");
  var qrControls = $("qr-controls");
  var qrPauseBtn = $("qr-pause");

  // Field rectangle in SVG units; must match index.html.
  var FIELD = { x: 114, y: 36, w: 252, h: 252 };
  var DRAFT_DELAY_MS = 300;
  var QR_INTERVAL_MS = 1200;

  var marker = null; // { x, y } in field percent, or null when not marked
  var currentId = null; // id of the saved entry this sheet came from, if any
  var entries = []; // entries saved on this device
  var draftTimer = null;
  var storageOk = true;

  // ---------- Form <-> entry ----------

  function collect() {
    var entry = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      if (el.type === "checkbox") {
        if (!entry[el.name]) entry[el.name] = [];
        if (el.checked) entry[el.name].push(el.value);
      } else if (el.type === "radio") {
        if (!(el.name in entry)) entry[el.name] = "";
        if (el.checked) entry[el.name] = el.value;
      } else {
        entry[el.name] = el.value;
      }
    });
    entry.startPosition = marker;
    return entry;
  }

  function apply(entry) {
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      var value = entry[el.name];
      if (el.type === "checkbox") {
        el.checked = Array.isArray(value) && value.indexOf(el.value) !== -1;
      } else if (el.type === "radio") {
        el.checked = value === el.value;
      } else {
        el.value = typeof value === "string" ? value : "";
      }
    });
    marker = S.normalizeMarker(entry.startPosition);
  }

  function savedVersion() {
    if (!currentId) return null;
    for (var i = 0; i < entries.length; i++) if (entries[i].id === currentId) return entries[i];
    return null;
  }

  // True when the sheet has data that is not in the saved list yet.
  function hasUnsavedChanges() {
    var current = collect();
    if (!S.hasEnteredData(current)) return false;
    var saved = savedVersion();
    return !saved || !S.sameContent(current, saved);
  }

  // ---------- View updates ----------

  function currentAlliance() {
    var checked = form.querySelector('input[name="alliance"]:checked');
    return checked ? checked.value : "";
  }

  function renderAlliance() {
    form.setAttribute("data-alliance", currentAlliance() || "none");
  }

  function renderMarker() {
    var pos = marker || S.defaultMarker(currentAlliance());
    var cx = FIELD.x + (pos.x / 100) * FIELD.w;
    var cy = FIELD.y + (pos.y / 100) * FIELD.h;
    robot.setAttribute("transform", "translate(" + cx.toFixed(1) + "," + cy.toFixed(1) + ")");
    robot.classList.toggle("is-unset", !marker);
    markerStatus.textContent = S.describeMarker(marker);
    clearMarkerBtn.disabled = !marker;
  }

  function syncPrintMirrors() {
    Array.prototype.forEach.call(form.querySelectorAll("textarea"), function (ta) {
      var mirror = ta.nextElementSibling;
      if (mirror && mirror.classList.contains("print-mirror")) mirror.textContent = ta.value;
    });
  }

  function renderSavedCount() {
    savedCount.textContent = "(" + entries.length + ")";
  }

  function renderAll() {
    renderAlliance();
    renderMarker();
    syncPrintMirrors();
    renderSavedCount();
  }

  // ---------- Status and storage ----------

  function setStatus(text, warning) {
    statusEl.textContent = text;
    statusEl.classList.toggle("is-warning", Boolean(warning));
  }

  function timeLabel(d) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function storageFailed() {
    storageOk = false;
    setStatus("Could not save to this browser. Download or print before closing the page.", true);
  }

  function persistEntries() {
    try {
      window.localStorage.setItem(S.ENTRIES_KEY, S.serializeEntryList(entries));
      return true;
    } catch (err) {
      storageFailed();
      return false;
    }
  }

  function draftStatus() {
    if (!storageOk) return;
    var saved = savedVersion();
    if (hasUnsavedChanges()) {
      setStatus("Draft kept on this device at " + timeLabel(new Date()) + ". Tap Save entry when the match is done.");
    } else if (saved) {
      setStatus("Saved: " + S.entryTitle(saved) + ". Offline • on this device.");
    } else {
      setStatus("Offline • entries save on this device.");
    }
  }

  function saveDraftNow() {
    clearTimeout(draftTimer);
    draftTimer = null;
    try {
      var entry = collect();
      if (currentId) entry.id = currentId;
      if (S.hasEnteredData(entry)) {
        window.localStorage.setItem(S.STORAGE_KEY, S.serializeForStorage(entry));
      } else {
        window.localStorage.removeItem(S.STORAGE_KEY);
      }
      draftStatus();
    } catch (err) {
      storageFailed();
    }
  }

  function scheduleDraftSave() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftNow, DRAFT_DELAY_MS);
  }

  function restore() {
    try {
      entries = S.parseEntryList(window.localStorage.getItem(S.ENTRIES_KEY));
      var draft = S.parseStored(window.localStorage.getItem(S.STORAGE_KEY));
      if (draft) {
        apply(draft);
        currentId = typeof draft.id === "string" ? draft.id : null;
        if (!savedVersion()) currentId = null;
        setStatus(hasUnsavedChanges() ? "Restored your unsaved sheet from this device." : "Restored " + S.entryTitle(draft) + ".");
      } else {
        draftStatus();
      }
    } catch (err) {
      storageOk = false;
      setStatus("Browser storage is unavailable; entries will not survive a refresh.", true);
    }
  }

  // ---------- Field diagram ----------

  function eventToPercent(evt) {
    var ctm = svg.getScreenCTM();
    if (!ctm) return null;
    var pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    var p = pt.matrixTransform(ctm.inverse());
    return {
      x: ((p.x - FIELD.x) / FIELD.w) * 100,
      y: ((p.y - FIELD.y) / FIELD.h) * 100
    };
  }

  function setMarker(next) {
    marker = S.normalizeMarker(next);
    renderMarker();
    scheduleDraftSave();
  }

  hitArea.addEventListener("click", function (evt) {
    var pos = eventToPercent(evt);
    if (pos) setMarker(pos);
  });

  svg.addEventListener("keydown", function (evt) {
    var step = evt.shiftKey ? 10 : 2;
    var base = marker || S.defaultMarker(currentAlliance());
    var dx = 0;
    var dy = 0;

    switch (evt.key) {
      case "ArrowLeft": dx = -step; break;
      case "ArrowRight": dx = step; break;
      case "ArrowUp": dy = -step; break;
      case "ArrowDown": dy = step; break;
      case "Enter":
      case " ":
        evt.preventDefault();
        if (!marker) setMarker(base);
        return;
      case "Delete":
      case "Backspace":
        evt.preventDefault();
        setMarker(null);
        return;
      default:
        return;
    }
    evt.preventDefault();
    // First arrow press places the marker where it is drawn; later presses move it.
    setMarker(marker ? { x: base.x + dx, y: base.y + dy } : base);
  });

  clearMarkerBtn.addEventListener("click", function () {
    setMarker(null);
    svg.focus();
  });

  // ---------- Form events ----------

  function onFormChange(evt) {
    if (evt.target.tagName === "TEXTAREA") syncPrintMirrors();
    if (evt.target.name === "alliance") {
      renderAlliance();
      renderMarker();
    }
    scheduleDraftSave();
  }

  form.addEventListener("input", onFormChange);
  form.addEventListener("change", onFormChange);

  // Enter in a single-line field should not submit/reload the page.
  form.addEventListener("submit", function (evt) { evt.preventDefault(); });

  // ---------- Save entry / New entry ----------

  $("save-entry-btn").addEventListener("click", function () {
    var entry = collect();
    if (!S.hasEnteredData(entry)) {
      setStatus("Nothing to save yet. Fill in the sheet first.", true);
      return;
    }
    var missing = !entry.matchNumber.trim() ? "matchNumber" : !entry.teamNumber.trim() ? "teamNumber" : null;
    if (missing) {
      setStatus("Add a " + (missing === "matchNumber" ? "match #" : "team #") + " before saving, so the master list can sort it.", true);
      $(missing).focus();
      return;
    }
    if (!hasUnsavedChanges()) {
      setStatus("Already saved: " + S.entryTitle(entry) + ".");
      return;
    }
    entry.id = currentId || S.makeId();
    entry.savedAt = new Date().toISOString();
    var previous = entries;
    entries = S.upsertEntry(entries, entry);
    if (!persistEntries()) {
      entries = previous;
      return;
    }
    currentId = entry.id;
    saveDraftNow();
    renderSavedCount();
    setStatus("Saved " + S.entryTitle(entry) + " (" + entries.length + " on this device).");
  });

  function confirmDiscard(action) {
    if (!hasUnsavedChanges()) return true;
    return window.confirm(action + "?\n\nThis sheet has changes that aren't saved as an entry. They will be lost.");
  }

  function startNewEntry() {
    var scouts = $("scouts").value; // scouts usually stay the same between matches
    clearTimeout(draftTimer);
    form.reset();
    $("scouts").value = scouts;
    marker = null;
    currentId = null;
    renderAll();
    saveDraftNow();
    window.scrollTo(0, 0);
    $("matchNumber").focus();
  }

  $("new-entry-btn").addEventListener("click", function () {
    if (!confirmDiscard("Start a new entry")) return;
    startNewEntry();
    setStatus("New entry started.");
  });

  // ---------- Saved entries dialog ----------

  function button(label, onClick, extraClass) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn--small" + (extraClass ? " " + extraClass : "");
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }

  function renderSavedList() {
    savedList.textContent = "";
    entries.forEach(function (entry) {
      var li = document.createElement("li");
      li.className = "entry-list__item" + (entry.id === currentId ? " is-current" : "");

      var info = document.createElement("div");
      var title = document.createElement("strong");
      title.textContent = S.entryTitle(entry);
      var meta = document.createElement("span");
      meta.className = "entry-list__meta";
      var bits = [];
      if (entry.alliance) bits.push(entry.alliance === "red" ? "Red" : "Blue");
      if (entry.savedAt) bits.push("saved " + new Date(entry.savedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }));
      if (entry.id === currentId) bits.push("open now");
      meta.textContent = bits.join(" · ");
      info.appendChild(title);
      info.appendChild(meta);

      var actions = document.createElement("div");
      actions.className = "entry-list__actions";
      actions.appendChild(button("Open", function () { openEntry(entry); }));
      actions.appendChild(button("QR", function () { showQr([entry], S.entryTitle(entry)); }));
      actions.appendChild(button("Delete", function () { deleteEntry(entry); }, "btn--danger"));

      li.appendChild(info);
      li.appendChild(actions);
      savedList.appendChild(li);
    });
    savedEmpty.hidden = entries.length > 0;
    $("qr-all-btn").disabled = entries.length === 0;
    $("delete-all-btn").disabled = entries.length === 0;
    $("download-all-btn").disabled = entries.length === 0;
    $("saved-title").textContent = "Saved on this device (" + entries.length + ")";
  }

  function openEntry(entry) {
    if (entry.id !== currentId && !confirmDiscard("Open " + S.entryTitle(entry))) return;
    clearTimeout(draftTimer);
    form.reset();
    apply(entry);
    currentId = entry.id;
    renderAll();
    saveDraftNow();
    savedDialog.close();
    window.scrollTo(0, 0);
    setStatus("Opened " + S.entryTitle(entry) + ". Tap Save entry after making changes.");
  }

  function deleteEntry(entry) {
    if (!window.confirm("Delete " + S.entryTitle(entry) + " from this device?\n\nIf the lead scout already scanned it, their master list keeps its copy.")) return;
    var previous = entries;
    entries = S.removeEntry(entries, entry.id);
    if (!persistEntries()) {
      entries = previous;
      return;
    }
    if (entry.id === currentId) currentId = null;
    saveDraftNow();
    renderSavedCount();
    renderSavedList();
  }

  // After a competition: clear every saved sheet on this phone at once.
  $("delete-all-btn").addEventListener("click", function () {
    if (!entries.length) return;
    if (!window.confirm("Delete all " + entries.length + " saved entries from this phone?\n\nOnly do this after the lead scout has scanned them (their master list keeps its copy).")) return;
    var previous = entries;
    entries = [];
    if (!persistEntries()) {
      entries = previous;
      return;
    }
    currentId = null;
    saveDraftNow();
    renderSavedCount();
    renderSavedList();
    setStatus("Deleted all saved entries from this phone.");
  });

  $("saved-btn").addEventListener("click", function () {
    renderSavedList();
    savedDialog.showModal();
  });

  $("qr-all-btn").addEventListener("click", function () {
    showQr(entries, entries.length === 1 ? "1 entry" : entries.length + " entries");
  });

  function download(filename, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  $("download-all-btn").addEventListener("click", function () {
    var now = new Date();
    var data = {
      sheet: "BIOBUZZ Match Scouting Sheet",
      version: S.SCHEMA_VERSION,
      exportedAt: now.toISOString(),
      entries: entries
    };
    var stamp = now.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
    var scouts = String($("scouts").value || "").trim().replace(/[^A-Za-z0-9-]+/g, "-").slice(0, 24);
    var name = "biobuzz-entries_" + (scouts ? scouts + "_" : "") + stamp + ".json";
    download(name, JSON.stringify(data, null, 2), "application/json");
    setStatus("Downloaded " + name + ".");
  });

  // ---------- QR transfer ----------

  var qrParts = [];
  var qrIndex = 0;
  var qrTimer = null;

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

  function renderQrPart() {
    // The SVG markup is built only from QR module coordinates, never from entry text.
    qrBox.innerHTML = qrSvg(qrParts[qrIndex]);
    qrPart.textContent = qrParts.length > 1 ? "Part " + (qrIndex + 1) + " of " + qrParts.length : "";
  }

  function stopQrCycle() {
    clearInterval(qrTimer);
    qrTimer = null;
    qrPauseBtn.textContent = "Play";
  }

  function startQrCycle() {
    stopQrCycle();
    if (qrParts.length < 2) return;
    qrTimer = setInterval(function () {
      qrIndex = (qrIndex + 1) % qrParts.length;
      renderQrPart();
    }, QR_INTERVAL_MS);
    qrPauseBtn.textContent = "Pause";
  }

  function showQr(list, label) {
    if (!list.length) return;
    if (typeof window.qrcode !== "function") {
      setStatus("QR library failed to load. Use Download all instead.", true);
      return;
    }
    T.entriesToParts(list).then(function (parts) {
      qrParts = parts;
      qrIndex = 0;
      qrSummary.textContent = "Sending " + label + (parts.length > 1 ? " in " + parts.length + " codes that cycle automatically." : " in one code.");
      qrControls.hidden = parts.length < 2;
      renderQrPart();
      if (savedDialog.open) savedDialog.close();
      qrDialog.showModal();
      startQrCycle();
    }).catch(function (err) {
      setStatus(err.message || "Could not make a QR code.", true);
    });
  }

  $("qr-prev").addEventListener("click", function () {
    stopQrCycle();
    qrIndex = (qrIndex - 1 + qrParts.length) % qrParts.length;
    renderQrPart();
  });
  $("qr-next").addEventListener("click", function () {
    stopQrCycle();
    qrIndex = (qrIndex + 1) % qrParts.length;
    renderQrPart();
  });
  qrPauseBtn.addEventListener("click", function () {
    if (qrTimer) stopQrCycle(); else startQrCycle();
  });
  qrDialog.addEventListener("close", stopQrCycle);

  Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (b) {
    b.addEventListener("click", function () { b.closest("dialog").close(); });
  });

  // ---------- Print ----------

  $("print-btn").addEventListener("click", function () {
    syncPrintMirrors();
    window.print();
  });
  window.addEventListener("beforeprint", syncPrintMirrors);

  // Flush a pending draft save if the page is being hidden or closed.
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && draftTimer) saveDraftNow();
  });
  window.addEventListener("pagehide", function () {
    if (draftTimer) saveDraftNow();
  });

  // ---------- Start ----------

  restore();
  renderAll();
})();
