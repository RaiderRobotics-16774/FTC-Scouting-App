"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../compat.js");
const Schema = require("../schema.js");

const base = {
  matchNumber: "Q1", teamNumber: "16774", alliance: "red",
  auto: [], intake: [], shooting: [], endgame: [], defense: [],
  contribution: "", potential: ""
};

// A profile with only the given weights turned on.
function only(weights, avoid) {
  const p = C.defaultProfile();
  for (const id of Object.keys(p.criteria)) p.criteria[id].weight = 0;
  for (const [id, w] of Object.entries(weights)) p.criteria[id].weight = w;
  for (const id of avoid || []) p.criteria[id].avoid = true;
  return p;
}

test("criteria are the sheet's real fields", () => {
  const optionCount = Schema.GROUPS.reduce((n, g) => n + g.options.length, 0);
  assert.equal(C.CRITERIA.length, optionCount + 2);
  for (const g of Schema.GROUPS) for (const o of g.options) assert.ok(C.CRITERIA_BY_ID[g.name + ":" + o.value]);
  assert.ok(C.CRITERIA_BY_ID.contribution && C.CRITERIA_BY_ID.potential);
});

test("default profile turns some criteria on and avoids problem boxes", () => {
  const p = C.defaultProfile();
  assert.ok(C.activeCriteria(p).length > 0);
  assert.equal(p.criteria["defense:fouls"].avoid, true);
  assert.equal(p.criteria["auto:hive-tip"].avoid, false);
});

test("profile storage round-trips, clamps, and fills in defaults", () => {
  const p = only({ "auto:leave": 4, contribution: 9 }, ["auto:leave"]);
  const back = C.parseProfile(C.serializeProfile(p, new Date("2026-12-08T00:00:00Z")));
  assert.equal(back.criteria["auto:leave"].weight, 4);
  assert.equal(back.criteria["auto:leave"].avoid, true);
  assert.equal(back.criteria.contribution.weight, C.MAX_WEIGHT);
  assert.equal(back.updatedAt, "2026-12-08T00:00:00.000Z");

  // Old profile missing criteria: unknown keys dropped, missing ones defaulted.
  const partial = C.parseProfile(JSON.stringify({ version: 1, criteria: { bogus: { weight: 3 }, "auto:leave": { weight: -2 } } }));
  assert.equal(partial.criteria["auto:leave"].weight, 0);
  assert.equal(partial.criteria.bogus, undefined);
  assert.equal(partial.criteria.contribution.weight, C.defaultProfile().criteria.contribution.weight);
  assert.deepEqual(C.parseProfile("nope"), C.defaultProfile());
  // Ratings can't be flipped to "avoid".
  assert.equal(C.normalizeProfile({ criteria: { contribution: { weight: 2, avoid: true } } }).criteria.contribution.avoid, false);
});

test("scoreTeam is a weighted average of want/avoid rates", () => {
  const entries = [
    { ...base, auto: ["hive-tip"], defense: ["fouls"] },
    { ...base, auto: [], defense: [] }
  ];
  const p = only({ "auto:hive-tip": 3, "defense:fouls": 1 }, ["defense:fouls"]);
  const r = C.scoreTeam("16774", entries, p);
  // hive-tip 50% (w3), fouls avoided 50% -> 50% (w1)  => 50
  assert.equal(r.score, 50);
  assert.equal(r.complete, true);
  assert.equal(r.coverage, 1);
  assert.equal(r.lowSample, true);
  const points = r.breakdown.reduce((a, b) => a + b.points, 0);
  assert.ok(Math.abs(points - r.score) < 1e-9, "points add up to the score");
});

test("contribution and partner votes map to 0-1", () => {
  const entries = [
    { ...base, contribution: "5", potential: "top" },
    { ...base, contribution: "3", potential: "maybe" }
  ];
  const r = C.scoreTeam("1", entries, only({ contribution: 1, potential: 1 }));
  // contribution avg 4 -> 0.75; votes (1 + 1/3)/2 = 0.667 => 70.8
  assert.ok(Math.abs(r.score - (0.75 + 2 / 3) / 2 * 100) < 1e-9);
  assert.match(r.breakdown.find((b) => b.id === "potential").detail, /1 top pick, 1 maybe/);
});

test("missing data leaves criteria out and marks the score incomplete", () => {
  const entries = [{ ...base, auto: ["leave"], contribution: "" }];
  delete entries[0].endgame; // an entry that never recorded the endgame checklist
  const p = only({ "auto:leave": 1, contribution: 3, "endgame:park": 1 });
  const r = C.scoreTeam("1", entries, p);
  assert.equal(r.score, 100); // only auto:leave had data
  assert.equal(r.complete, false);
  assert.equal(r.coverage, 1 / 5);
  assert.deepEqual(r.missing, ["Ratings: Avg contribution (1-5)", "Endgame: PARK"]);
  assert.equal(r.breakdown.find((b) => b.id === "contribution").points, null);
});

test("rankTeams orders by score and lists unscouted teams last", () => {
  const entries = [
    { ...base, teamNumber: "100", contribution: "2" },
    { ...base, teamNumber: "200", contribution: "5" },
    { ...base, teamNumber: "200", contribution: "4" },
    { ...base, teamNumber: "", contribution: "5" } // no team: ignored
  ];
  const rows = C.rankTeams(entries, only({ contribution: 1 }), ["300", "100"]);
  assert.deepEqual(rows.map((r) => [r.team, r.place]), [["200", 1], ["100", 2], ["300", null]]);
  assert.equal(rows[2].score, null);
  assert.equal(rows[2].entries, 0);
  assert.equal(rows[2].complete, false);
});

test("a profile with nothing turned on scores no one", () => {
  const rows = C.rankTeams([{ ...base, contribution: "5" }], only({}));
  assert.equal(rows[0].score, null);
  assert.equal(rows[0].complete, false);
});
