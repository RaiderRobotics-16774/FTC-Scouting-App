/* Master list: the "Live list" panel (see sync.js).
   Lead phone: uploads the master list whenever it changes, and retries
   when the connection comes back.
   Scout phones: follow the lead's list over a live connection and merge
   every change into their own master list (event "live-remote", handled
   in master.js). Everything keeps working offline from the copy saved on
   the phone. */
(function () {
  "use strict";

  var L = window.LiveSync;
  var cfg = window.BIOBUZZ_SYNC_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };

  var statusEl = $("live-status");
  var dot = $("live-dot");
  var UPLOAD_DELAY_MS = 1500;
  var RETRY_MS = 30000;

  var state = L.emptyState();
  var storageOk = true;
  var entries = [];
  var client = null;
  var uploadTimer = null;
  var retryTimer = null;
  var uploading = false;
  var uploadAgain = false;
  var stream = null;
  var streamGen = 0;

  // ---------- State ----------

  function load() {
    try { state = L.parseState(window.localStorage.getItem(L.STATE_KEY)); } catch (err) { storageOk = false; }
  }

  function save() {
    try { window.localStorage.setItem(L.STATE_KEY, L.serializeState(state)); } catch (err) { storageOk = false; }
  }

  function getState() { return state; }
  function setState(s) { state = s; save(); }

  function time(iso) {
    return iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  }

  // kind: "ok" (green), "busy", "warn", "error", or "" (off)
  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.className = "live__status" + (kind ? " is-" + kind : "");
    dot.className = "live__dot" + (kind ? " is-" + kind : "");
  }

  function render() {
    var configured = L.isConfigured(cfg);
    $("live-off").hidden = !configured || Boolean(state.role);
    $("live-lead").hidden = state.role !== "lead";
    $("live-scout").hidden = state.role !== "scout";
    $("live-lead-code").textContent = L.formatRoomCode(state.room);
    $("live-scout-code").textContent = L.formatRoomCode(state.room);
    var note = $("end-live-note");
    if (note) note.hidden = state.role !== "lead";
    if (!configured) {
      setStatus("Live updates aren't set up for this app yet (the team's Firebase project goes in sync-config.js; see the README). QR codes and files work as usual.", "");
    } else if (!state.role) {
      setStatus("Off. Start a live list on the lead phone, or join one.", "");
    }
  }

  function online() { return navigator.onLine !== false; }

  function describe(err) {
    return (err && err.message) || "Something went wrong with the live list.";
  }

  // ---------- Lead phone: upload ----------

  function scheduleUpload(delay) {
    if (state.role !== "lead") return;
    clearTimeout(uploadTimer);
    uploadTimer = setTimeout(uploadNow, delay === undefined ? UPLOAD_DELAY_MS : delay);
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () {
      if (state.role === "lead") uploadNow();
      else if (state.role === "scout" && !stream) startStream();
    }, RETRY_MS);
  }

  function uploadNow() {
    if (state.role !== "lead") return;
    if (uploading) { uploadAgain = true; return; }
    var plan = L.planUpload(entries, state.uploaded);
    if (plan.kind === "none") {
      setStatus("Live: all " + entries.length + " entries are online" + (state.lastSyncAt ? " (last upload " + time(state.lastSyncAt) + ")" : "") + ".", "ok");
      return;
    }
    var waiting = plan.kind === "replace" ? "the updated list" : plan.count + (plan.count === 1 ? " change" : " changes");
    if (!online()) {
      setStatus("Offline: " + waiting + " will upload when this phone is back online.", "warn");
      return;
    }
    uploading = true;
    setStatus("Uploading " + waiting + "…", "busy");
    var room = state.room;
    client.upload(room, plan).then(function () {
      if (state.role !== "lead" || state.room !== room) return;
      state.uploaded = L.marksAfter(plan, state.uploaded);
      state.lastSyncAt = new Date().toISOString();
      save();
      setStatus("Live: all " + entries.length + " entries are online (uploaded " + time(state.lastSyncAt) + ").", "ok");
    }).catch(function (err) {
      if (err.kind === "denied") {
        setStatus("This phone isn't allowed to change live list " + L.formatRoomCode(room) + ". Stop it and start a new one.", "error");
        return;
      }
      setStatus(describe(err) + " Will try again in 30 seconds.", err.kind === "network" ? "warn" : "error");
      scheduleRetry();
    }).then(function () {
      uploading = false;
      if (uploadAgain) { uploadAgain = false; scheduleUpload(0); }
    });
  }

  function randomBytes(n) {
    var a = new Uint8Array(n);
    window.crypto.getRandomValues(a);
    return a;
  }

  function startLead() {
    if (!online()) { setStatus("Starting a live list needs internet.", "warn"); return; }
    if (!window.confirm("Make this phone the lead for a new live list?\n\nIt will upload the master list (" + entries.length + " entries now) and keep it updated online. Only this phone can change it.")) return;
    setStatus("Starting live list…", "busy");
    $("live-start").disabled = true;
    var code = L.makeRoomCode(randomBytes);
    client.createRoom(code).catch(function (err) {
      if (err.kind !== "denied") throw err;
      code = L.makeRoomCode(randomBytes); // that code was taken (very unlikely); try another
      return client.createRoom(code);
    }).then(function () {
      state.role = "lead";
      state.room = code;
      state.uploaded = {};
      state.remote = {};
      state.lastSyncAt = null;
      save();
      render();
      uploadNow();
      showJoin();
    }).catch(function (err) {
      setStatus("Couldn't start the live list: " + describe(err), "error");
    }).then(function () { $("live-start").disabled = false; });
  }

  function stopLead() {
    if (!window.confirm("Stop the live list on this phone?\n\nScouts keep the entries they already have, but won't get new ones.")) return;
    var room = state.room;
    var wipe = online() && window.confirm("Also delete the online copy of the list?\n\nOK = delete it now. Cancel = leave it online.");
    var done = function () {
      clearTimeout(uploadTimer);
      clearTimeout(retryTimer);
      state.role = null;
      state.room = null;
      state.uploaded = {};
      save();
      render();
    };
    if (!wipe) { done(); return; }
    setStatus("Deleting the online copy…", "busy");
    client.upload(room, { kind: "replace", data: {}, count: 0 }).then(done, function (err) {
      setStatus("Couldn't delete the online copy (" + describe(err) + "). The live list is still on.", "error");
    });
  }

  function showJoin() {
    var url = L.joinUrl(location.href, state.room);
    var box = $("live-join-qr");
    if (window.BiobuzzQr && typeof window.qrcode === "function") box.innerHTML = window.BiobuzzQr.svg(url);
    else box.textContent = url;
    $("live-join-code").textContent = L.formatRoomCode(state.room);
    $("live-join-dialog").showModal();
  }

  // ---------- Scout phone: follow ----------

  function stopStream() {
    streamGen++;
    if (stream) stream.close();
    stream = null;
  }

  function applyRemote(nextMap) {
    var ch = L.changes(state.remote, nextMap);
    state.remote = L.compact(nextMap);
    state.lastSyncAt = new Date().toISOString();
    save();
    if (ch.upserts.length || ch.removes.length) {
      document.dispatchEvent(new CustomEvent("live-remote", { detail: ch }));
    }
    setStatus("Live: up to date with the lead (" + Object.keys(state.remote).length + " entries, checked " + time(state.lastSyncAt) + ").", "ok");
  }

  function resync() {
    return client.fetchEntries(state.room).then(applyRemote);
  }

  function startStream() {
    if (state.role !== "scout") return;
    if (typeof window.EventSource !== "function") {
      setStatus("This browser can't keep a live connection. Use QR codes instead.", "error");
      return;
    }
    stopStream();
    if (!online()) {
      setStatus("Offline: showing the list saved on this phone" + (state.lastSyncAt ? " (last updated " + time(state.lastSyncAt) + ")" : "") + ". It will catch up when back online.", "warn");
      return;
    }
    var gen = streamGen;
    setStatus("Connecting to the live list…", "busy");
    client.token(false).then(function (auth) {
      if (gen !== streamGen) return;
      var es = new window.EventSource(client.streamUrl(state.room, auth.idToken));
      stream = es;
      function onData(type) {
        return function (evt) {
          if (gen !== streamGen) return;
          var msg;
          try { msg = JSON.parse(evt.data); } catch (e) { return; }
          if (!msg || typeof msg !== "object") return;
          var current = state.remote;
          // A full "put" at the top replaces everything; compare against what we had.
          var res = L.applyEvent(current, type, msg.path, msg.data);
          if (res.resync) resync().catch(function () { /* next event will retry */ });
          else applyRemote(res.map);
        };
      }
      es.addEventListener("put", onData("put"));
      es.addEventListener("patch", onData("patch"));
      es.addEventListener("auth_revoked", function () {
        // Sign-in tokens last about an hour; renew and reconnect.
        if (gen !== streamGen) return;
        stopStream();
        client.token(true).then(startStream, function (err) {
          setStatus(describe(err), "error");
          scheduleRetry();
        });
      });
      es.addEventListener("cancel", function () {
        if (gen !== streamGen) return;
        stopStream();
        setStatus("The live list stopped sending (it may have been deleted). Trying again in 30 seconds.", "error");
        scheduleRetry();
      });
      es.onerror = function () {
        if (gen !== streamGen) return;
        // EventSource reconnects by itself; just say so.
        setStatus(online() ? "Reconnecting to the live list…" : "Offline: showing the list saved on this phone. It will catch up when back online.", "warn");
      };
    }).catch(function (err) {
      if (gen !== streamGen) return;
      setStatus(describe(err) + " Trying again in 30 seconds.", err.kind === "network" ? "warn" : "error");
      scheduleRetry();
    });
  }

  function join(code) {
    if (!code) { setStatus("That isn't a live list code. It looks like abcd-efgh-jkmn.", "error"); return; }
    if (state.role === "lead") { setStatus("This phone runs a live list. Stop it before joining another.", "error"); return; }
    if (!online()) { setStatus("Joining a live list needs internet.", "warn"); return; }
    setStatus("Joining " + L.formatRoomCode(code) + "…", "busy");
    client.checkRoom(code).then(function () {
      stopStream();
      state.role = "scout";
      state.room = code;
      state.remote = {};
      state.lastSyncAt = null;
      save();
      render();
      startStream();
    }).catch(function (err) {
      setStatus("Couldn't join: " + describe(err), "error");
    });
  }

  function leave() {
    if (!window.confirm("Leave the live list?\n\nThe entries already on this phone stay in your master list.")) return;
    stopStream();
    clearTimeout(retryTimer);
    state.role = null;
    state.room = null;
    state.remote = {};
    save();
    render();
  }

  // ---------- Wiring ----------

  $("live-start").addEventListener("click", startLead);
  $("live-stop").addEventListener("click", stopLead);
  $("live-show-join").addEventListener("click", showJoin);
  $("live-leave").addEventListener("click", leave);
  $("live-join-form").addEventListener("submit", function (evt) {
    evt.preventDefault();
    join(L.normalizeRoomCode($("live-code").value));
  });

  document.addEventListener("master-change", function (evt) {
    entries = (evt.detail && evt.detail.entries) || [];
    if (state.role === "lead") scheduleUpload();
  });

  // A join code scanned with "Scan QR codes" (master.js).
  document.addEventListener("live-join", function (evt) {
    var code = evt.detail && evt.detail.code;
    if (state.role === "scout" && state.room === code) { setStatus("Already following this live list.", "ok"); return; }
    if (window.confirm("Join live list " + L.formatRoomCode(code) + "?")) join(code);
  });

  window.addEventListener("online", function () {
    if (state.role === "lead") scheduleUpload(0);
    if (state.role === "scout") startStream();
  });
  window.addEventListener("offline", function () {
    if (state.role === "lead") scheduleUpload(0);
    if (state.role === "scout") {
      stopStream();
      setStatus("Offline: showing the list saved on this phone. It will catch up when back online.", "warn");
    }
  });

  // ---------- Start ----------

  load();
  if (L.isConfigured(cfg)) {
    client = L.createClient({ config: cfg, fetch: function (url, init) { return window.fetch(url, init); }, getState: getState, setState: setState });
  } else {
    state.role = null; // can't run without a backend
  }
  render();
  if (!storageOk) setStatus("Browser storage is unavailable, so the live list can't be used on this phone.", "error");

  // master.html#join=<code> (from the join QR scanned with the phone's camera)
  var hashCode = /join=/.test(location.hash) ? L.parseJoin(location.hash) : null;
  if (hashCode) {
    history.replaceState(null, "", location.pathname + location.search);
    if (!client) setStatus("This link is for a live list, but live updates aren't set up in this copy of the app.", "error");
    else setTimeout(function () { document.dispatchEvent(new CustomEvent("live-join", { detail: { code: hashCode } })); }, 0);
  }

  if (client && state.role === "scout") startStream();
  // The lead phone's first upload runs on master.js's first "master-change".
})();
