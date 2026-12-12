"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../competition.js");
const S = require("../state.js");

// Local-time timestamps, so "day" checks don't depend on the test machine's time zone.
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const entry = (id, savedAt, team = "16774") => ({ id, savedAt, teamNumber: team, matchNumber: "Q" + id.length });

test("dayOf, newestDay, and oldestDay use local calendar days", () => {
  assert.equal(C.dayOf(new Date(2026, 11, 6, 23, 59)), "2026-12-06");
  assert.equal(C.dayOf("nonsense"), null);
  const list = [entry("a", at(2026, 12, 6)), entry("b", at(2026, 12, 5)), entry("c", ""), { id: "d" }];
  assert.equal(C.newestDay(list), "2026-12-06");
  assert.equal(C.oldestDay(list), "2026-12-05");
  assert.equal(C.newestDay([]), null);
});

test("end reminder shows only for lists from an earlier day, until kept", () => {
  const list = [entry("a", at(2026, 12, 6))];
  const sameDay = new Date(2026, 12 - 1, 6, 20);
  const nextDay = new Date(2026, 12 - 1, 7, 9);
  assert.equal(C.shouldPromptEnd(list, sameDay, null), false);
  assert.equal(C.shouldPromptEnd(list, nextDay, null), true);
  assert.equal(C.shouldPromptEnd(list, nextDay, "2026-12-06"), false); // "keep using it"
  // A new entry on a later day makes an old "keep" answer irrelevant.
  assert.equal(C.shouldPromptEnd(list.concat(entry("b", at(2026, 12, 7))), new Date(2026, 11, 8), "2026-12-06"), true);
  assert.equal(C.shouldPromptEnd([], nextDay, null), false);
});

test("newSince finds entries added or edited since the last share", () => {
  const list = [entry("a", "1"), entry("b", "1")];
  const marks = C.sharedMarks(list);
  assert.deepEqual(C.newSince(list, marks), []);
  const later = [entry("a", "2"), entry("b", "1"), entry("c", "1")];
  assert.deepEqual(C.newSince(later, marks).map((e) => e.id), ["a", "c"]);
  assert.equal(C.newSince(later, {}).length, 3);
});

test("share marks round-trip and reject bad data", () => {
  const raw = C.serializeMarks({ a: "1", b: "2" }, new Date("2026-12-08T10:00:00Z"));
  assert.deepEqual(C.parseMarks(raw), { sharedAt: "2026-12-08T10:00:00.000Z", marks: { a: "1", b: "2" } });
  assert.deepEqual(C.parseMarks("{bad"), { sharedAt: null, marks: {} });
  assert.deepEqual(C.parseMarks(JSON.stringify({ version: 1, marks: { a: 5 } })).marks, {});
});

test("share file is readable by the master list's Import files", () => {
  const list = [entry("abc12345", "2026-12-08T10:00:00Z")];
  const f = C.shareFile(list, new Date(2026, 11, 8, 9, 5));
  assert.equal(f.name, "biobuzz-master-share_20261208-0905.json");
  const back = S.entriesFromFile(JSON.parse(f.text));
  assert.deepEqual(back, list);
  // Importing it twice adds nothing new.
  assert.equal(S.mergeEntries(back, S.entriesFromFile(JSON.parse(f.text))).added, 0);
});

test("archives round-trip, sort newest first, and can be removed", () => {
  const list = [entry("a", at(2026, 12, 5)), entry("b", at(2026, 12, 6))];
  const a1 = C.makeArchive("  Brisbane Qualifier ", list, { eventCode: "AUBRQ1" }, new Date("2026-12-07T00:00:00Z"));
  const a2 = C.makeArchive("", [entry("c", at(2026, 12, 8))], {}, new Date("2026-12-09T00:00:00Z"));
  assert.equal(a1.name, "Brisbane Qualifier");
  assert.equal(a1.firstDay, "2026-12-05");
  assert.equal(a1.lastDay, "2026-12-06");
  assert.equal(a1.eventCode, "AUBRQ1");
  assert.equal(a2.name, "Competition 2026-12-08");
  let archives = C.addArchive(C.addArchive([], a1), a2);
  const back = C.parseArchives(C.serializeArchives(archives));
  assert.deepEqual(back.map((a) => a.id), [a2.id, a1.id]);
  assert.deepEqual(back[1].entries, list);
  archives = C.removeArchive(back, a2.id);
  assert.deepEqual(archives.map((a) => a.id), [a1.id]);
  assert.deepEqual(C.parseArchives("nope"), []);
  assert.deepEqual(C.parseArchives(JSON.stringify({ version: 1, archives: [{ id: 1 }] })), []);
});

test("defaultName prefers the FTCScout event name, else the dates", () => {
  const list = [entry("a", at(2026, 12, 5)), entry("b", at(2026, 12, 6))];
  assert.equal(C.defaultName(list, "Brisbane South Qualifier"), "Brisbane South Qualifier");
  assert.equal(C.defaultName(list), "Competition 2026-12-05 to 2026-12-06");
  assert.equal(C.defaultName([]), "Competition");
});
