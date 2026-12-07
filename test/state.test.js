"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../state.js");

const emptyEntry = {
  matchNumber: "",
  scouts: "  ",
  teamNumber: "",
  alliance: "",
  auto: [],
  intake: [],
  shooting: [],
  defense: [],
  contribution: "",
  potential: "",
  strengths: "",
  weaknesses: "",
  strategy: "",
  matchNotes: "",
  allianceNotes: "",
  startPosition: null
};

test("hasEnteredData is false for a blank sheet", () => {
  assert.equal(S.hasEnteredData(emptyEntry), false);
  assert.equal(S.hasEnteredData(null), false);
});

test("hasEnteredData detects text, checkboxes, selections, and marker", () => {
  assert.equal(S.hasEnteredData({ ...emptyEntry, teamNumber: "16774" }), true);
  assert.equal(S.hasEnteredData({ ...emptyEntry, intake: ["ground"] }), true);
  assert.equal(S.hasEnteredData({ ...emptyEntry, alliance: "blue" }), true);
  assert.equal(S.hasEnteredData({ ...emptyEntry, startPosition: { x: 10, y: 80 } }), true);
});

test("storage round-trips and rejects bad data", () => {
  const entry = { ...emptyEntry, matchNumber: "12", auto: ["parked"] };
  assert.deepEqual(S.parseStored(S.serializeForStorage(entry)), entry);
  assert.equal(S.parseStored(null), null);
  assert.equal(S.parseStored("{not json"), null);
  assert.equal(S.parseStored(JSON.stringify({ version: 999, entry })), null);
  assert.equal(S.parseStored(JSON.stringify({ version: S.SCHEMA_VERSION, entry: [] })), null);
});

test("exportFileName uses match and team, sanitized", () => {
  assert.equal(S.exportFileName({ matchNumber: "Q 12", teamNumber: "16774" }), "biobuzz_match-Q-12_team-16774.json");
  assert.equal(S.exportFileName({ matchNumber: "../x", teamNumber: "" }), "biobuzz_match-x.json");
  assert.equal(
    S.exportFileName({}, new Date(2026, 11, 7, 9, 5)),
    "biobuzz_20261207-0905.json"
  );
});

test("buildExport wraps the entry with metadata", () => {
  const now = new Date("2026-12-07T15:00:00Z");
  const out = S.buildExport({ teamNumber: "1" }, now);
  assert.equal(out.sheet, "BIOBUZZ Match Scouting Sheet");
  assert.equal(out.version, S.SCHEMA_VERSION);
  assert.equal(out.exportedAt, "2026-12-07T15:00:00.000Z");
  assert.deepEqual(out.entry, { teamNumber: "1" });
});

test("normalizeMarker clamps and rejects invalid positions", () => {
  assert.deepEqual(S.normalizeMarker({ x: -5, y: 140 }), { x: 0, y: 100 });
  assert.deepEqual(S.normalizeMarker({ x: 12.345, y: "50" }), { x: 12.3, y: 50 });
  assert.equal(S.normalizeMarker({ x: "a", y: 1 }), null);
  assert.equal(S.normalizeMarker({ x: null, y: 1 }), null);
  assert.equal(S.normalizeMarker(null), null);
});

test("zoneFor and describeMarker follow the BIOBUZZ field", () => {
  assert.equal(S.zoneFor({ x: 4, y: 25 }), "red-loading-zone");
  assert.equal(S.zoneFor({ x: 96, y: 75 }), "blue-loading-zone");
  assert.equal(S.zoneFor({ x: 20, y: 80 }), "red-side");
  assert.equal(S.zoneFor({ x: 50, y: 50 }), "blue-side");
  assert.equal(S.zoneFor(null), null);
  assert.equal(S.describeMarker(null), "Start position: not marked.");
  assert.equal(
    S.describeMarker({ x: 90, y: 10 }),
    "Start position: on the blue side (90% from red wall, 10% from rear wall)."
  );
});

test("defaultMarker is a legal start on the alliance's own side", () => {
  assert.equal(S.zoneFor(S.defaultMarker("red")), "red-side");
  assert.equal(S.zoneFor(S.defaultMarker("blue")), "blue-side");
  assert.equal(S.zoneFor(S.defaultMarker("")), "red-side");
});
