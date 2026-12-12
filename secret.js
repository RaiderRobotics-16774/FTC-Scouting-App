/* Sean's secret menu. Tap Raider Robby (the robot in the top-left corner)
   5 times for a hint at the bottom of the screen, 10 times to open it.
   Taps more than 2 seconds apart start the count over.

   Inside: app info, back up / restore everything on this phone, get the
   newest version, robot party, and erase everything. The live-list
   sign-in (a credential) is never put in a backup. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.SecretMenu = api;
    if (typeof document !== "undefined") api.mount(document);
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var GOAL = 10;
  var HINT_AT = 5;
  var RESET_MS = 2000;
  var PREFIX = "biobuzz-";
  var NEVER_BACK_UP = { "biobuzz-live:v1": true }; // holds a sign-in token

  // ---------- Pure helpers (tested in Node) ----------

  // tap(nowMs) -> { count, action: "none" | "hint" | "open", remaining }
  function createTapCounter(options) {
    var o = options || {};
    var goal = o.goal || GOAL;
    var hintAt = o.hintAt || HINT_AT;
    var resetMs = o.resetMs || RESET_MS;
    var count = 0;
    var last = -Infinity;
    return {
      tap: function (now) {
        count = now - last > resetMs ? 1 : count + 1;
        last = now;
        if (count >= goal) {
          count = 0;
          last = -Infinity;
          return { count: goal, action: "open", remaining: 0 };
        }
        return { count: count, action: count >= hintAt ? "hint" : "none", remaining: goal - count };
      },
      reset: function () { count = 0; last = -Infinity; }
    };
  }

  function hintText(remaining) {
    return "Tap " + remaining + " more " + (remaining === 1 ? "time" : "times") + " to open Sean's secret menu";
  }

  // Everything this app saved on the phone, except credentials.
  function buildBackup(storage, now) {
    var data = {};
    for (var i = 0; i < storage.length; i++) {
      var key = storage.key(i);
      if (key && key.indexOf(PREFIX) === 0 && !NEVER_BACK_UP[key]) data[key] = storage.getItem(key);
    }
    return { app: "Raider Radar backup", version: 1, createdAt: (now || new Date()).toISOString(), data: data };
  }

  // Returns the { key: value } pairs to restore, or throws if it isn't a backup.
  function readBackup(json) {
    if (!json || json.app !== "Raider Radar backup" || json.version !== 1 || !json.data || typeof json.data !== "object") {
      throw new Error("That file isn't a Raider Radar backup.");
    }
    var out = {};
    Object.keys(json.data).forEach(function (key) {
      if (key.indexOf(PREFIX) === 0 && !NEVER_BACK_UP[key] && typeof json.data[key] === "string") out[key] = json.data[key];
    });
    return out;
  }

  function countEntries(raw, field) {
    try {
      var d = JSON.parse(raw);
      return d && Array.isArray(d[field]) ? d[field].length : 0;
    } catch (err) {
      return 0;
    }
  }

  // ---------- Page ----------

  function mount(doc) {
    var win = doc.defaultView;
    var logos = doc.querySelectorAll(".app-bar__logo");
    if (!logos.length || !win) return;

    var counter = createTapCounter();
    var hideTimer = null;

    var toast = doc.createElement("div");
    toast.className = "secret-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    toast.hidden = true;
    doc.body.appendChild(toast);

    function showHint(remaining) {
      toast.textContent = "🤖 " + hintText(remaining);
      toast.hidden = false;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () { toast.hidden = true; }, RESET_MS);
    }

    var dialog = buildDialog(doc, win);

    Array.prototype.forEach.call(logos, function (logo) {
      logo.addEventListener("click", function () {
        var r = counter.tap(Date.now());
        if (r.action === "hint") showHint(r.remaining);
        if (r.action === "open") {
          clearTimeout(hideTimer);
          toast.hidden = true;
          dialog.open();
        }
      });
    });
  }

  function buildDialog(doc, win) {
    var storage = win.localStorage;
    var d = doc.createElement("dialog");
    d.className = "dialog secret-menu";
    d.setAttribute("aria-labelledby", "secret-title");
    d.innerHTML =
      '<div class="dialog__head">' +
        '<h2 id="secret-title" class="dialog__title">🤖 Sean\'s secret menu</h2>' +
        '<button type="button" class="btn btn--small" data-secret="close">Close</button>' +
      "</div>" +
      '<p class="dialog__hint">Shh. You found it. Nobody else knows this is here.</p>' +
      '<dl class="detail secret-info" id="secret-info"></dl>' +
      '<div class="secret-actions">' +
        '<button type="button" class="btn" data-secret="backup">Back up everything</button>' +
        '<label class="btn">Restore backup<input type="file" accept=".json,application/json" class="visually-hidden" data-secret="restore"></label>' +
        '<button type="button" class="btn" data-secret="update">Get newest version</button>' +
        '<button type="button" class="btn" data-secret="party">Robot party</button>' +
        '<button type="button" class="btn btn--danger" data-secret="erase">Erase everything on this phone</button>' +
      "</div>" +
      '<p class="secret-note" id="secret-note" role="status" aria-live="polite"></p>';
    doc.body.appendChild(d);

    var note = d.querySelector("#secret-note");
    function say(text) { note.textContent = text; }

    function info() {
      var dl = d.querySelector("#secret-info");
      dl.textContent = "";
      function row(label, value) {
        var dt = doc.createElement("dt");
        dt.textContent = label;
        var dd = doc.createElement("dd");
        dd.textContent = value;
        dl.appendChild(dt);
        dl.appendChild(dd);
        return dd;
      }
      var get = function (k) { try { return storage.getItem(k); } catch (e) { return null; } };
      var standalone = win.matchMedia && win.matchMedia("(display-mode: standalone)").matches;
      row("Connection", win.navigator.onLine === false ? "Offline" : "Online");
      row("Running as", standalone || win.navigator.standalone ? "Installed app" : "Browser tab");
      var version = row("App version", "checking…");
      if (win.caches && win.caches.keys) {
        win.caches.keys().then(function (keys) {
          version.textContent = keys.filter(function (k) { return k.indexOf("biobuzz-") === 0; }).join(", ") || "not cached yet";
        }, function () { version.textContent = "unknown"; });
      } else {
        version.textContent = "no offline cache here";
      }
      row("Saved sheets", String(countEntries(get("biobuzz-entries:v1"), "entries")));
      row("Master list", String(countEntries(get("biobuzz-master:v1"), "entries")) + " entries");
      row("Past competitions", String(countEntries(get("biobuzz-archive:v1"), "archives")));
      var live = null;
      try { live = JSON.parse(get("biobuzz-live:v1") || "null"); } catch (e) { live = null; }
      row("Live list", live && live.role ? (live.role === "lead" ? "Lead phone" : "Following") : "Off");
      var used = row("Storage used", "checking…");
      if (win.navigator.storage && win.navigator.storage.estimate) {
        win.navigator.storage.estimate().then(function (e) {
          used.textContent = Math.round((e.usage || 0) / 1024) + " KB of " + Math.round((e.quota || 0) / 1048576) + " MB";
        }, function () { used.textContent = "unknown"; });
      } else {
        used.textContent = "unknown";
      }
    }

    function download(name, text) {
      var url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      var a = doc.createElement("a");
      a.href = url;
      a.download = name;
      doc.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    function party() {
      if (win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        say("🤖🎉 Beep boop! (Party mode is calm because this phone asks for less motion.)");
        return;
      }
      doc.body.classList.add("robot-party");
      say("🤖🎉 Beep boop! Robot party!");
      setTimeout(function () { doc.body.classList.remove("robot-party"); }, 4000);
    }

    d.addEventListener("click", function (evt) {
      var t = evt.target.closest("[data-secret]");
      if (!t) return;
      var what = t.getAttribute("data-secret");
      if (what === "close") d.close();
      if (what === "backup") {
        var b = buildBackup(storage);
        var stamp = b.createdAt.slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
        download("raider-radar-backup_" + stamp + ".json", JSON.stringify(b));
        say("Backup downloaded (" + Object.keys(b.data).length + " saved items; the live-list sign-in is left out on purpose).");
      }
      if (what === "update") {
        say("Getting the newest version…");
        var jobs = [];
        if (win.navigator.serviceWorker && win.navigator.serviceWorker.getRegistrations) {
          jobs.push(win.navigator.serviceWorker.getRegistrations().then(function (regs) {
            return Promise.all(regs.map(function (r) { return r.unregister(); }));
          }));
        }
        if (win.caches && win.caches.keys) {
          jobs.push(win.caches.keys().then(function (keys) {
            return Promise.all(keys.map(function (k) { return win.caches.delete(k); }));
          }));
        }
        Promise.all(jobs).catch(function () {}).then(function () { win.location.reload(); });
      }
      if (what === "party") party();
      if (what === "erase") {
        if (!win.confirm("Erase EVERYTHING this app saved on this phone?\n\nSaved sheets, the master list, past competitions, partner profile, rankings, and live-list settings. This can't be undone.")) return;
        if (!win.confirm("Really? Last chance. Tap Back up everything first if you're not sure.")) return;
        var keys = [];
        for (var i = 0; i < storage.length; i++) {
          var k = storage.key(i);
          if (k && k.indexOf(PREFIX) === 0) keys.push(k);
        }
        keys.forEach(function (k2) { storage.removeItem(k2); });
        win.location.reload();
      }
    });

    d.addEventListener("change", function (evt) {
      if (evt.target.getAttribute("data-secret") !== "restore") return;
      var file = evt.target.files && evt.target.files[0];
      evt.target.value = "";
      if (!file) return;
      file.text().then(function (text) {
        var pairs = readBackup(JSON.parse(text));
        var n = Object.keys(pairs).length;
        if (!win.confirm("Restore " + n + " saved items from " + file.name + "?\n\nThis replaces what's on this phone now for those items.")) return;
        Object.keys(pairs).forEach(function (k) { storage.setItem(k, pairs[k]); });
        win.location.reload();
      }).catch(function (err) {
        say(err instanceof SyntaxError ? "That file isn't a Raider Radar backup." : (err.message || "Couldn't restore that file."));
      });
    });

    return {
      open: function () {
        say("");
        info();
        if (!d.open) d.showModal();
      }
    };
  }

  return {
    GOAL: GOAL,
    HINT_AT: HINT_AT,
    RESET_MS: RESET_MS,
    createTapCounter: createTapCounter,
    hintText: hintText,
    buildBackup: buildBackup,
    readBackup: readBackup,
    mount: mount
  };
});
