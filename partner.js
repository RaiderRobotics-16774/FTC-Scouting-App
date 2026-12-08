/* Master list: alliance-partner profile editor and compatibility table.
   The profile is saved on this device (like the master list). Scores come
   from compat.js and use only the master list's scouting entries; the
   FTCScout rank column is shown alongside for reference, never mixed in. */
(function () {
  "use strict";

  var C = window.ScoutCompat;
  var F = window.FTCScout;
  var $ = function (id) { return document.getElementById(id); };

  var body = document.querySelector("#compat-table tbody");
  var emptyEl = $("compat-empty");
  var summaryEl = $("profile-summary");
  var dialog = $("profile-dialog");
  var groupsEl = $("profile-groups");

  var profile = C.defaultProfile();
  var entries = [];
  var snapshot = null;
  var storageOk = true;

  function loadProfile() {
    try {
      profile = C.parseProfile(window.localStorage.getItem(C.PROFILE_KEY));
    } catch (err) {
      storageOk = false;
    }
  }

  function saveProfile(next) {
    profile = C.normalizeProfile(next);
    try {
      var raw = C.serializeProfile(profile);
      window.localStorage.setItem(C.PROFILE_KEY, raw);
      profile = C.parseProfile(raw);
      return true;
    } catch (err) {
      storageOk = false;
      return false;
    }
  }

  function cell(tr, text, className) {
    var td = document.createElement("td");
    td.textContent = text;
    if (className) td.className = className;
    tr.appendChild(td);
    return td;
  }

  function ftcsRanks() {
    var ranks = {};
    if (snapshot) snapshot.rows.forEach(function (r) { ranks[r.team] = r.rank; });
    return ranks;
  }

  function dataLabel(r) {
    if (!r.entries) return "No scouting data";
    if (r.score === null) return "No data for profile";
    var bits = [r.complete ? "Complete" : "Partial " + Math.round(r.coverage * 100) + "%"];
    if (r.lowSample) bits.push("few entries");
    return bits.join(" · ");
  }

  function renderSummary() {
    var active = C.activeCriteria(profile);
    var saved = profile.updatedAt ? "saved " + new Date(profile.updatedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "default profile";
    summaryEl.textContent = active.length
      ? "Ranking by " + active.length + (active.length === 1 ? " criterion" : " criteria") + ": " +
        active.slice().sort(function (a, b) { return b.weight - a.weight; }).slice(0, 4)
          .map(function (x) { return (x.avoid ? "avoid " : "") + x.criterion.label + " ×" + x.weight; }).join(", ") +
        (active.length > 4 ? ", …" : "") + " (" + saved + (storageOk ? "" : "; storage unavailable, won't survive a refresh") + ")."
      : "Your profile has no criteria turned on. Edit the profile and give something a weight above 0.";
  }

  function render() {
    renderSummary();
    var extra = snapshot ? snapshot.rows.map(function (r) { return r.team; }) : [];
    var rows = C.rankTeams(entries, profile, extra);
    var ranks = ftcsRanks();
    var hasActive = C.activeCriteria(profile).length > 0;
    body.textContent = "";

    if (!hasActive) {
      emptyEl.textContent = "Turn on at least one criterion in your partner profile to see scores.";
      emptyEl.hidden = false;
      return;
    }
    if (!rows.length) {
      emptyEl.textContent = "No teams yet. Add scouting entries above (or load an FTCScout event below to list its teams).";
      emptyEl.hidden = false;
      return;
    }
    var scored = rows.filter(function (r) { return r.score !== null; }).length;
    emptyEl.textContent = scored ? "" : "No team has scouting data for the criteria in your profile yet.";
    emptyEl.hidden = Boolean(scored);

    rows.forEach(function (r) {
      var tr = document.createElement("tr");
      if (r.score === null) tr.className = "is-muted";
      cell(tr, r.place === null ? "—" : String(r.place), "num");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = r.team;
      tr.appendChild(th);
      var scoreCell = cell(tr, r.score === null ? "—" : String(Math.round(r.score)), "num compat-score");
      if (r.score !== null && !r.complete) scoreCell.textContent += "*";
      var d = cell(tr, dataLabel(r));
      if (!r.complete || r.lowSample) d.className = "compat-flag";
      cell(tr, String(r.entries), "num");
      var rank = ranks[r.team];
      cell(tr, rank === null || rank === undefined ? "—" : String(rank), "num");
      var actions = cell(tr, "", "row-actions");
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn--small";
      b.textContent = "Why?";
      b.setAttribute("aria-label", "Why team " + r.team + " got this score");
      b.addEventListener("click", function () { showWhy(r); });
      actions.appendChild(b);
      body.appendChild(tr);
    });
  }

  // ---------- Breakdown ----------

  function showWhy(r) {
    var box = $("why-body");
    box.textContent = "";
    $("why-title").textContent = "Team " + r.team + " · " + (r.score === null ? "no score" : Math.round(r.score) + " / 100");

    function p(text, className) {
      var el = document.createElement("p");
      el.className = "dialog__hint" + (className ? " " + className : "");
      el.textContent = text;
      box.appendChild(el);
    }

    if (!r.entries) {
      p("No scouting entries for this team in the master list, so there's nothing to compare with your profile. Scout one of their matches, or collect entries from scouts who did.");
      $("why-dialog").showModal();
      return;
    }
    p("Based on " + r.entries + (r.entries === 1 ? " scouting entry" : " scouting entries") + "." +
      (r.lowSample ? " That's only a few matches, so treat this score with care." : ""));
    if (!r.complete) {
      p("Incomplete: " + Math.round(r.coverage * 100) + "% of your profile's weight had data. Left out: " + r.missing.join("; ") + ".", "is-warning");
    }

    var table = document.createElement("table");
    table.className = "data-table why-table";
    var head = document.createElement("thead");
    head.innerHTML = "<tr><th scope=\"col\">Criterion</th><th scope=\"col\" class=\"num\">Weight</th><th scope=\"col\">What scouts saw</th><th scope=\"col\" class=\"num\">Match</th><th scope=\"col\" class=\"num\">Points</th></tr>";
    table.appendChild(head);
    var tb = document.createElement("tbody");
    r.breakdown.forEach(function (b) {
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = (b.group === "Ratings" ? "" : b.group + ": ") + b.label + (b.avoid ? " (avoid)" : "");
      tr.appendChild(th);
      cell(tr, String(b.weight), "num");
      cell(tr, b.detail);
      cell(tr, b.value === null ? "no data" : Math.round(b.value * 100) + "%", "num");
      cell(tr, b.points === null ? "—" : b.points.toFixed(1), "num");
      if (b.value === null) tr.className = "is-muted";
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    var wrap = document.createElement("div");
    wrap.className = "table-wrap";
    wrap.appendChild(table);
    box.appendChild(wrap);
    p("Match = how well the team fits that criterion (100% = always seen for Want, never seen for Avoid; contribution 5 = 100%, 1 = 0%; partner votes Top = 100%, Good = 67%, Maybe = 33%, Avoid = 0%). Points = its share of the score: weight × match ÷ total weight with data. Points add up to the score.");
    $("why-dialog").showModal();
  }

  // ---------- Profile editor ----------

  function buildEditor(p) {
    groupsEl.textContent = "";
    var byGroup = {};
    var order = [];
    C.CRITERIA.forEach(function (c) {
      if (!byGroup[c.group]) { byGroup[c.group] = []; order.push(c.group); }
      byGroup[c.group].push(c);
    });
    order.forEach(function (groupName) {
      var fs = document.createElement("fieldset");
      fs.className = "profile-group";
      var lg = document.createElement("legend");
      lg.textContent = groupName;
      fs.appendChild(lg);
      byGroup[groupName].forEach(function (c) {
        var setting = p.criteria[c.id];
        var row = document.createElement("div");
        row.className = "profile-row";
        var id = "w-" + c.id.replace(/[^a-z0-9]+/gi, "-");
        var label = document.createElement("label");
        label.htmlFor = id;
        label.textContent = c.label;
        row.appendChild(label);

        if (c.canFlip) {
          var dir = document.createElement("select");
          dir.setAttribute("data-dir", c.id);
          dir.setAttribute("aria-label", c.label + ": want or avoid");
          [["want", "Want"], ["avoid", "Avoid"]].forEach(function (o) {
            var opt = document.createElement("option");
            opt.value = o[0];
            opt.textContent = o[1];
            dir.appendChild(opt);
          });
          dir.value = setting.avoid ? "avoid" : "want";
          row.appendChild(dir);
        } else {
          row.appendChild(document.createElement("span"));
        }

        var w = document.createElement("select");
        w.id = id;
        w.setAttribute("data-weight", c.id);
        for (var i = 0; i <= C.MAX_WEIGHT; i++) {
          var opt = document.createElement("option");
          opt.value = String(i);
          opt.textContent = i === 0 ? "0 · ignore" : String(i);
          w.appendChild(opt);
        }
        w.value = String(setting.weight);
        row.appendChild(w);
        fs.appendChild(row);
      });
      groupsEl.appendChild(fs);
    });
  }

  function readEditor() {
    var next = { criteria: {} };
    C.CRITERIA.forEach(function (c) {
      var w = groupsEl.querySelector('[data-weight="' + c.id + '"]');
      var d = groupsEl.querySelector('[data-dir="' + c.id + '"]');
      next.criteria[c.id] = { weight: w ? Number(w.value) : 0, avoid: d ? d.value === "avoid" : false };
    });
    return next;
  }

  $("profile-btn").addEventListener("click", function () {
    buildEditor(profile);
    dialog.showModal();
  });

  $("profile-reset").addEventListener("click", function () {
    buildEditor(C.defaultProfile());
  });

  $("profile-form").addEventListener("submit", function (evt) {
    evt.preventDefault();
    var ok = saveProfile(readEditor());
    dialog.close();
    render();
    var status = $("status");
    status.textContent = ok ? "Partner profile saved on this device." : "Couldn't save the partner profile on this device; it will reset after a refresh.";
    status.classList.toggle("is-warning", !ok);
  });

  // ---------- Data from the master list and FTCScout ----------

  document.addEventListener("master-change", function (evt) {
    entries = evt.detail && evt.detail.entries || [];
    render();
  });

  document.addEventListener("ftcscout-change", function (evt) {
    snapshot = evt.detail && evt.detail.snapshot && F ? evt.detail.snapshot : null;
    render();
  });

  loadProfile();
  render();
})();
