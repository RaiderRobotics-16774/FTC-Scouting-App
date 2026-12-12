"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../secret.js");

test("5 quick taps show the hint, 10 open the menu", () => {
  const c = M.createTapCounter();
  const results = [];
  for (let i = 0; i < 10; i++) results.push(c.tap(1000 + i * 300));
  assert.deepEqual(results.slice(0, 4).map((r) => r.action), ["none", "none", "none", "none"]);
  assert.deepEqual(results.slice(4, 9).map((r) => [r.action, r.remaining]), [["hint", 5], ["hint", 4], ["hint", 3], ["hint", 2], ["hint", 1]]);
  assert.equal(results[9].action, "open");
  // Counting starts over after opening.
  assert.equal(c.tap(5000).count, 1);
});

test("a pause longer than 2 seconds starts the count over", () => {
  const c = M.createTapCounter();
  for (let i = 0; i < 6; i++) c.tap(i * 200);
  const r = c.tap(6 * 200 + M.RESET_MS + 1);
  assert.equal(r.count, 1);
  assert.equal(r.action, "none");
});

test("hint wording", () => {
  assert.equal(M.hintText(5), "Tap 5 more times to open Sean's secret menu");
  assert.equal(M.hintText(1), "Tap 1 more time to open Sean's secret menu");
});

function fakeStorage(init) {
  const m = new Map(Object.entries(init));
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => (m.has(k) ? m.get(k) : null) };
}

test("backup keeps the app's data but never the live-list sign-in", () => {
  const storage = fakeStorage({
    "biobuzz-master:v1": "{\"version\":1,\"entries\":[]}",
    "biobuzz-partner-profile:v1": "{}",
    "biobuzz-live:v1": "{\"auth\":{\"refreshToken\":\"secret\"}}",
    "other-site-key": "x"
  });
  const b = M.buildBackup(storage, new Date("2026-12-11T12:00:00Z"));
  assert.deepEqual(Object.keys(b.data).sort(), ["biobuzz-master:v1", "biobuzz-partner-profile:v1"]);
  assert.equal(b.createdAt, "2026-12-11T12:00:00.000Z");
  assert.deepEqual(M.readBackup(JSON.parse(JSON.stringify(b))), b.data);
});

test("restore refuses other files and drops unsafe keys", () => {
  assert.throws(() => M.readBackup({ hello: 1 }), /isn't a Raider Radar backup/);
  const pairs = M.readBackup({
    app: "Raider Radar backup", version: 1,
    data: { "biobuzz-master:v1": "{}", "biobuzz-live:v1": "{}", "evil": "x", "biobuzz-x": 5 }
  });
  assert.deepEqual(pairs, { "biobuzz-master:v1": "{}" });
});

test("fun stats count teams, scouts, and ticked boxes", () => {
  const Schema = require("../schema.js");
  const s = M.funStats([
    { teamNumber: "16774", scouts: "Ana, Ben", auto: ["leave", "hive-tip"], endgame: ["park"] },
    { teamNumber: "16774", scouts: "Ana", auto: ["leave"] },
    { teamNumber: "999", scouts: "", auto: [] }
  ], Schema.GROUPS);
  assert.equal(s.entries, 3);
  assert.equal(s.teams, 2);
  assert.equal(s.boxes, 4);
  assert.deepEqual(s.topTeam, { name: "16774", count: 2 });
  assert.deepEqual(s.topScout, { name: "Ana", count: 2 });
  assert.deepEqual(s.topBox, { name: "Auto LEAVE", count: 2 });
  assert.equal(M.funStats([]).topTeam, null);
});
