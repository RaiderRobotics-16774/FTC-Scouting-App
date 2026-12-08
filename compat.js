/* Alliance-partner compatibility: the user's partner profile (what they
   look for, and how much each thing matters) and a score for each team
   based on the master list's scouting entries.

   Criteria are the sheet's real fields (schema.js):
     - every checklist box, as "how often scouts saw it" (0-100%),
       either wanted (more is better) or avoided (less is better);
     - average contribution rating (1-5);
     - scouts' partner-potential votes (Top pick ... Avoid).

   Score = weighted average of the criteria that have data, 0-100.
   Criteria with no data for a team are left out and the score is marked
   incomplete. This is separate from FTCScout's rankings, which come from
   official match results. No DOM access, so it can be tested in Node. */
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./schema.js"));
  } else {
    root.ScoutCompat = factory(root.ScoutSchema);
  }
})(typeof self !== "undefined" ? self : this, function (Schema) {
  "use strict";

  var PROFILE_KEY = "biobuzz-partner-profile:v1";
  var PROFILE_VERSION = 1;
  var MAX_WEIGHT = 5;
  var LOW_SAMPLE = 3; // fewer entries than this: shown as "few entries"

  // Boxes that describe a problem, so by default seeing them less is better.
  var AVOID_BY_DEFAULT = {
    "auto:no-auto": true,
    "intake:drops": true,
    "shooting:slow-aim": true,
    "defense:fouls": true
  };

  // Starting weights; everything else starts at 0 (ignored) until the user
  // turns it up.
  var DEFAULT_WEIGHTS = {
    contribution: 3,
    potential: 2,
    "auto:leave": 1,
    "auto:hive-tip": 2,
    "shooting:launches-cell": 2,
    "shooting:accurate": 2,
    "endgame:owned-flower": 2,
    "endgame:park": 1,
    "defense:fouls": 2,
    "intake:drops": 1
  };

  var POTENTIAL_VALUE = { top: 1, good: 2 / 3, maybe: 1 / 3, avoid: 0 };

  function buildCriteria() {
    var list = [
      { id: "contribution", kind: "contribution", group: "Ratings", label: "Avg contribution (1-5)", canFlip: false },
      { id: "potential", kind: "potential", group: "Ratings", label: "Scouts' partner votes", canFlip: false }
    ];
    Schema.GROUPS.forEach(function (g) {
      g.options.forEach(function (o) {
        list.push({
          id: g.name + ":" + o.value,
          kind: "rate",
          groupName: g.name,
          value: o.value,
          group: g.label,
          label: o.label,
          canFlip: true
        });
      });
    });
    return list;
  }

  var CRITERIA = buildCriteria();
  var CRITERIA_BY_ID = {};
  CRITERIA.forEach(function (c) { CRITERIA_BY_ID[c.id] = c; });

  function clampWeight(value) {
    var n = Math.round(Number(value));
    if (!Number.isFinite(n)) return 0;
    return Math.min(MAX_WEIGHT, Math.max(0, n));
  }

  function defaultProfile() {
    var criteria = {};
    CRITERIA.forEach(function (c) {
      criteria[c.id] = {
        weight: DEFAULT_WEIGHTS[c.id] || 0,
        avoid: Boolean(AVOID_BY_DEFAULT[c.id])
      };
    });
    return { version: PROFILE_VERSION, criteria: criteria, updatedAt: null };
  }

  // Fills in anything missing or invalid from the defaults, so profiles
  // saved before a checklist change still work.
  function normalizeProfile(input) {
    var out = defaultProfile();
    var src = input && typeof input === "object" && input.criteria && typeof input.criteria === "object" ? input.criteria : {};
    CRITERIA.forEach(function (c) {
      var s = src[c.id];
      if (!s || typeof s !== "object") return;
      out.criteria[c.id].weight = clampWeight(s.weight);
      if (c.canFlip && typeof s.avoid === "boolean") out.criteria[c.id].avoid = s.avoid;
    });
    out.updatedAt = input && typeof input.updatedAt === "string" ? input.updatedAt : null;
    return out;
  }

  function serializeProfile(profile, now) {
    var p = normalizeProfile(profile);
    p.updatedAt = (now || new Date()).toISOString();
    return JSON.stringify(p);
  }

  function parseProfile(raw) {
    if (!raw) return defaultProfile();
    try {
      var data = JSON.parse(raw);
      if (!data || data.version !== PROFILE_VERSION) return defaultProfile();
      return normalizeProfile(data);
    } catch (err) {
      return defaultProfile();
    }
  }

  function activeCriteria(profile) {
    var p = normalizeProfile(profile);
    return CRITERIA.filter(function (c) { return p.criteria[c.id].weight > 0; }).map(function (c) {
      return { criterion: c, weight: p.criteria[c.id].weight, avoid: c.canFlip && p.criteria[c.id].avoid };
    });
  }

  function text(value) {
    return typeof value === "string" ? value.trim() : String(value === undefined || value === null ? "" : value).trim();
  }

  // Measures one criterion for one team's entries.
  // Returns { value: 0..1 or null, detail: "what the scouts saw", samples }.
  function measure(c, entries, avoid) {
    if (c.kind === "contribution") {
      var scores = entries.map(function (e) { return Number(e.contribution); })
        .filter(function (n) { return Number.isInteger(n) && n >= 1 && n <= 5; });
      if (!scores.length) return { value: null, detail: "No contribution ratings", samples: 0 };
      var avg = scores.reduce(function (a, b) { return a + b; }, 0) / scores.length;
      return { value: (avg - 1) / 4, detail: "Avg " + avg.toFixed(1) + " of 5 (" + scores.length + " rated)", samples: scores.length };
    }
    if (c.kind === "potential") {
      var votes = entries.map(function (e) { return e.potential; })
        .filter(function (v) { return Object.prototype.hasOwnProperty.call(POTENTIAL_VALUE, v); });
      if (!votes.length) return { value: null, detail: "No partner votes", samples: 0 };
      var counts = {};
      votes.forEach(function (v) { counts[v] = (counts[v] || 0) + 1; });
      var total = votes.reduce(function (a, v) { return a + POTENTIAL_VALUE[v]; }, 0) / votes.length;
      var bits = Schema.POTENTIAL.filter(function (p) { return counts[p.value]; })
        .map(function (p) { return counts[p.value] + " " + p.label.toLowerCase(); });
      return { value: total, detail: bits.join(", "), samples: votes.length };
    }
    // Checklist box: only entries that recorded this checklist count.
    var recorded = entries.filter(function (e) { return Array.isArray(e[c.groupName]); });
    if (!recorded.length) return { value: null, detail: "Not recorded", samples: 0 };
    var hits = recorded.filter(function (e) { return e[c.groupName].indexOf(c.value) !== -1; }).length;
    var rate = hits / recorded.length;
    return {
      value: avoid ? 1 - rate : rate,
      detail: "Seen in " + hits + " of " + recorded.length + " (" + Math.round(rate * 100) + "%)",
      samples: recorded.length
    };
  }

  // Scores one team. score is 0-100 (or null with no usable data);
  // coverage is the share of the profile's total weight that had data.
  function scoreTeam(team, entries, profile) {
    var active = activeCriteria(profile);
    var totalWeight = active.reduce(function (a, x) { return a + x.weight; }, 0);
    var usedWeight = 0;
    var sum = 0;
    var breakdown = active.map(function (x) {
      var m = measure(x.criterion, entries, x.avoid);
      if (m.value !== null) {
        usedWeight += x.weight;
        sum += x.weight * m.value;
      }
      return {
        id: x.criterion.id,
        group: x.criterion.group,
        label: x.criterion.label,
        weight: x.weight,
        avoid: x.avoid,
        value: m.value,
        detail: m.detail
      };
    });
    breakdown.forEach(function (b) {
      // Share of the final score this criterion contributed, in points.
      b.points = b.value === null || !usedWeight ? null : (b.weight * b.value / usedWeight) * 100;
    });
    var missing = breakdown.filter(function (b) { return b.value === null; });
    return {
      team: team,
      entries: entries.length,
      score: usedWeight ? (sum / usedWeight) * 100 : null,
      coverage: totalWeight ? usedWeight / totalWeight : 0,
      complete: totalWeight > 0 && missing.length === 0 && entries.length > 0,
      lowSample: entries.length > 0 && entries.length < LOW_SAMPLE,
      missing: missing.map(function (b) { return b.group + ": " + b.label; }),
      breakdown: breakdown
    };
  }

  // Ranks every team in the entries, plus any extra team numbers (for
  // example, teams at the loaded FTCScout event) that have no scouting yet.
  // Scored teams come first, best score first; ties go to more coverage.
  function rankTeams(entries, profile, extraTeams) {
    var byTeam = {};
    (entries || []).forEach(function (e) {
      var team = text(e.teamNumber);
      if (!team) return;
      (byTeam[team] = byTeam[team] || []).push(e);
    });
    (extraTeams || []).forEach(function (t) {
      var team = text(t);
      if (team && !byTeam[team]) byTeam[team] = [];
    });
    var rows = Object.keys(byTeam).map(function (team) { return scoreTeam(team, byTeam[team], profile); });
    rows.sort(function (a, b) {
      if ((a.score === null) !== (b.score === null)) return a.score === null ? 1 : -1;
      if (a.score !== null && Math.abs(a.score - b.score) > 1e-9) return b.score - a.score;
      if (a.coverage !== b.coverage) return b.coverage - a.coverage;
      return (Number(a.team) || Infinity) - (Number(b.team) || Infinity) || a.team.localeCompare(b.team);
    });
    var place = 0;
    rows.forEach(function (r) { r.place = r.score === null ? null : ++place; });
    return rows;
  }

  return {
    PROFILE_KEY: PROFILE_KEY,
    MAX_WEIGHT: MAX_WEIGHT,
    LOW_SAMPLE: LOW_SAMPLE,
    CRITERIA: CRITERIA,
    CRITERIA_BY_ID: CRITERIA_BY_ID,
    defaultProfile: defaultProfile,
    normalizeProfile: normalizeProfile,
    serializeProfile: serializeProfile,
    parseProfile: parseProfile,
    activeCriteria: activeCriteria,
    scoreTeam: scoreTeam,
    rankTeams: rankTeams
  };
});
