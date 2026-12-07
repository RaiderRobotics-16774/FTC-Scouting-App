/* What the scouting sheet records: checklist groups, rating options, and
   text fields. Used by the master list and CSV export. The checkboxes in
   index.html must use the same names and values (checked by a unit test). */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ScoutSchema = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function opts(pairs) {
    return pairs.map(function (p) { return { value: p[0], label: p[1] }; });
  }

  var GROUPS = [
    {
      name: "auto",
      label: "Auto",
      options: opts([
        ["leave", "LEAVE"],
        ["launched-preload", "Launched pre-load"],
        ["hive-tip", "HIVE TIP"],
        ["collected-pollen", "Collected more pollen"],
        ["park", "PARK"],
        ["crossed-midline", "Crossed to opponent side"],
        ["no-auto", "No auto"]
      ])
    },
    {
      name: "intake",
      label: "Intake",
      options: opts([
        ["floor-pollen", "Floor pollen"],
        ["flower-pollen", "Flower pollen"],
        ["loading-zone-nectar", "Loading zone nectar"],
        ["holds-four", "Holds 4"],
        ["drops", "Drops pieces"]
      ])
    },
    {
      name: "shooting",
      label: "Shooting",
      options: opts([
        ["launches-cell", "Launches into cell"],
        ["accurate", "Accurate"],
        ["long-range", "Long range"],
        ["teleop-tips", "Teleop HIVE TIPS"],
        ["slow-aim", "Slow to line up"]
      ])
    },
    {
      name: "endgame",
      label: "Endgame",
      options: opts([
        ["nectar-flower", "Nectar in flower"],
        ["owned-flower", "Owned a flower"],
        ["garden", "Garden"],
        ["park", "PARK"]
      ])
    },
    {
      name: "defense",
      label: "Defense",
      options: opts([
        ["played", "Played defense"],
        ["effective", "Effective defense"],
        ["handles-defense", "Handled defense"],
        ["fouls", "Drew fouls / card"]
      ])
    }
  ];

  var CONTRIBUTION = { "1": "Minimal", "2": "Some", "3": "Solid", "4": "Strong", "5": "Carried" };

  var POTENTIAL = opts([
    ["top", "Top pick"],
    ["good", "Good partner"],
    ["maybe", "Maybe"],
    ["avoid", "Avoid"]
  ]);

  var TEXT_FIELDS = opts([
    ["strengths", "Strengths"],
    ["weaknesses", "Weaknesses"],
    ["strategy", "Strategy notes"],
    ["matchNotes", "Match notes"],
    ["allianceNotes", "Alliance selection notes"]
  ]);

  return {
    GROUPS: GROUPS,
    CONTRIBUTION: CONTRIBUTION,
    POTENTIAL: POTENTIAL,
    TEXT_FIELDS: TEXT_FIELDS
  };
});
