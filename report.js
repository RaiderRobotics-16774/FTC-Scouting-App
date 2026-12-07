/* Master list reports: per-team summary and CSV export. */
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./schema.js"));
  } else {
    root.ScoutReport = factory(root.ScoutSchema);
  }
})(typeof self !== "undefined" ? self : this, function (Schema) {
  "use strict";

  function text(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function has(entry, group, value) {
    return Array.isArray(entry[group]) && entry[group].indexOf(value) !== -1;
  }

  function teamSummary(entries) {
    var byTeam = {};
    entries.forEach(function (e) {
      var team = text(e.teamNumber) || "?";
      (byTeam[team] = byTeam[team] || []).push(e);
    });
    return Object.keys(byTeam).map(function (team) {
      var list = byTeam[team];
      var scores = list.map(function (e) { return Number(e.contribution); })
        .filter(function (n) { return n >= 1 && n <= 5; });
      var potential = {};
      Schema.POTENTIAL.forEach(function (p) { potential[p.value] = 0; });
      list.forEach(function (e) { if (e.potential in potential) potential[e.potential]++; });
      var rates = {};
      Schema.GROUPS.forEach(function (g) {
        g.options.forEach(function (o) {
          var hits = list.filter(function (e) { return has(e, g.name, o.value); }).length;
          rates[g.name + ":" + o.value] = hits / list.length;
        });
      });
      return {
        team: team,
        entries: list.length,
        avgContribution: scores.length ? scores.reduce(function (a, b) { return a + b; }, 0) / scores.length : null,
        potential: potential,
        rates: rates
      };
    }).sort(function (a, b) {
      return (Number(a.team) || Infinity) - (Number(b.team) || Infinity) || a.team.localeCompare(b.team);
    });
  }

  // Quotes a CSV cell, and stops spreadsheets treating notes like "=..." as formulas.
  function csvCell(value) {
    var s = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCSV(entries) {
    var header = ["Match", "Team", "Alliance", "Scouts", "Contribution (1-5)", "Partner potential", "Start X %", "Start Y %"];
    Schema.GROUPS.forEach(function (g) {
      g.options.forEach(function (o) { header.push(g.label + ": " + o.label); });
    });
    Schema.TEXT_FIELDS.forEach(function (f) { header.push(f.label); });
    header.push("Saved at", "Entry ID");

    var potentialLabel = {};
    Schema.POTENTIAL.forEach(function (p) { potentialLabel[p.value] = p.label; });

    var rows = entries.map(function (e) {
      var pos = e.startPosition && typeof e.startPosition === "object" ? e.startPosition : null;
      var row = [
        text(e.matchNumber), text(e.teamNumber), text(e.alliance), text(e.scouts),
        text(e.contribution), potentialLabel[e.potential] || "",
        pos ? pos.x : "", pos ? pos.y : ""
      ];
      Schema.GROUPS.forEach(function (g) {
        g.options.forEach(function (o) { row.push(has(e, g.name, o.value) ? 1 : 0); });
      });
      Schema.TEXT_FIELDS.forEach(function (f) { row.push(text(e[f.value])); });
      row.push(text(e.savedAt), text(e.id));
      return row;
    });

    return [header].concat(rows).map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  return { teamSummary: teamSummary, toCSV: toCSV, csvCell: csvCell };
});
