"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../state.js");
const R = require("../report.js");
const Schema = require("../schema.js");

const base = {
  matchNumber: "Q1", teamNumber: "16774", scouts: "Ana", alliance: "red",
  auto: ["leave"], intake: [], shooting: [], endgame: [], defense: [],
  contribution: "4", potential: "good", strengths: "", weaknesses: "",
  strategy: "", matchNotes: "", allianceNotes: "", startPosition: null
};

test("makeId gives distinct ids in the allowed character set", () => {
  const ids = new Set(Array.from({ length: 200 }, () => S.makeId()));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.ok(S.isEntry({ id }));
});

test("hasEnteredData ignores id and savedAt", () => {
  assert.equal(S.hasEnteredData({ id: "abc", savedAt: "2026-12-07T00:00:00Z" }), false);
});

test("sameContent ignores metadata and key order", () => {
  const a = { ...base, id: "a", savedAt: "x" };
  const b = Object.fromEntries(Object.entries(base).reverse());
  assert.equal(S.sameContent(a, b), true);
  assert.equal(S.sameContent(a, { ...b, contribution: "5" }), false);
});

test("entries sort by match (naturally), then team", () => {
  const list = [
    { id: "a", matchNumber: "Q10", teamNumber: "5" },
    { id: "b", matchNumber: "Q2", teamNumber: "20" },
    { id: "c", matchNumber: "Q2", teamNumber: "3" },
    { id: "d", matchNumber: "", teamNumber: "1" }
  ];
  assert.deepEqual(S.sortEntries(list).map((e) => e.id), ["c", "b", "a", "d"]);
});

test("upsert, remove, and list storage round-trip", () => {
  let list = S.upsertEntry([], { ...base, id: "a", savedAt: "1" });
  list = S.upsertEntry(list, { ...base, id: "a", savedAt: "2", contribution: "5" });
  assert.equal(list.length, 1);
  assert.equal(list[0].contribution, "5");
  list = S.upsertEntry(list, { ...base, id: "b", matchNumber: "Q2" });
  assert.deepEqual(S.parseEntryList(S.serializeEntryList(list)), list);
  assert.deepEqual(S.removeEntry(list, "a").map((e) => e.id), ["b"]);
  assert.deepEqual(S.parseEntryList("garbage"), []);
});

test("mergeEntries adds new, updates newer, and skips duplicates", () => {
  const existing = [{ ...base, id: "a", savedAt: "2026-12-07T10:00:00Z" }];
  const incoming = [
    { ...base, id: "a", savedAt: "2026-12-07T10:00:00Z" }, // same
    { ...base, id: "a", savedAt: "2026-12-07T09:00:00Z", contribution: "1" }, // older: ignored
    { ...base, id: "b", matchNumber: "Q2", savedAt: "2026-12-07T11:00:00Z" }, // new
    { nope: true } // invalid
  ];
  const r = S.mergeEntries(existing, incoming);
  assert.deepEqual([r.added, r.updated, r.unchanged, r.rejected], [1, 0, 2, 1]);
  assert.equal(r.entries.find((e) => e.id === "a").contribution, "4");

  const newer = S.mergeEntries(r.entries, [{ ...base, id: "a", savedAt: "2026-12-07T12:00:00Z", contribution: "2" }]);
  assert.equal(newer.updated, 1);
  assert.equal(newer.entries.find((e) => e.id === "a").contribution, "2");
});

test("entriesFromFile reads list exports, single-sheet exports, and arrays", () => {
  assert.equal(S.entriesFromFile({ entries: [{ ...base, id: "a" }] }).length, 1);
  const single = S.entriesFromFile({ sheet: "BIOBUZZ Match Scouting Sheet", version: 1, entry: { ...base } });
  assert.equal(single.length, 1);
  assert.ok(S.isEntry(single[0]));
  // Same content imported twice gets the same id, so it won't duplicate.
  assert.equal(single[0].id, S.entriesFromFile({ entry: { ...base } })[0].id);
  assert.equal(S.entriesFromFile([{ ...base, id: "x" }, 5, null]).length, 1);
  assert.deepEqual(S.entriesFromFile({ hello: 1 }), []);
});

test("teamSummary averages contribution and checkbox rates per team", () => {
  const rows = R.teamSummary([
    { ...base, id: "1", contribution: "4", auto: ["hive-tip"], potential: "top" },
    { ...base, id: "2", contribution: "2", auto: [], potential: "good" },
    { ...base, id: "3", teamNumber: "999", contribution: "", potential: "" }
  ]);
  assert.deepEqual(rows.map((r) => r.team), ["999", "16774"]);
  const t = rows[1];
  assert.equal(t.entries, 2);
  assert.equal(t.avgContribution, 3);
  assert.equal(t.rates["auto:hive-tip"], 0.5);
  assert.deepEqual(t.potential, { top: 1, good: 1, maybe: 0, avoid: 0 });
  assert.equal(rows[0].avgContribution, null);
});

test("toCSV has one column per checkbox and escapes risky cells", () => {
  const csv = R.toCSV([{ ...base, id: "a", matchNotes: '=SUM(A1) said "hi", ok', auto: ["leave", "park"] }]);
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 2);
  const header = lines[0].split(",");
  const optionCount = Schema.GROUPS.reduce((n, g) => n + g.options.length, 0);
  assert.equal(header.length, 8 + optionCount + Schema.TEXT_FIELDS.length + 2);
  assert.ok(lines[1].includes(`"'=SUM(A1) said ""hi"", ok"`));
  assert.equal(R.csvCell("-1"), "'-1");
  assert.equal(R.csvCell(null), "");
});

test("index.html checkboxes match schema.js", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const found = {};
  for (const m of html.matchAll(/type="checkbox" name="([a-z]+)" value="([a-z0-9-]+)"/g)) {
    (found[m[1]] = found[m[1]] || []).push(m[2]);
  }
  const expected = {};
  for (const g of Schema.GROUPS) expected[g.name] = g.options.map((o) => o.value);
  assert.deepEqual(found, expected);

  const potentials = [...html.matchAll(/name="potential" value="([a-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(potentials, Schema.POTENTIAL.map((p) => p.value).sort());
  for (const f of Schema.TEXT_FIELDS) assert.ok(html.includes(`name="${f.value}"`), f.value);
});
