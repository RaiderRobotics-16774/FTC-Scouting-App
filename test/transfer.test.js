"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../transfer.js");

function sampleEntries(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: "id" + i,
    savedAt: "2026-12-07T15:0" + (i % 10) + ":00.000Z",
    matchNumber: "Q" + (i + 1),
    teamNumber: String(10000 + i * 37),
    alliance: i % 2 ? "blue" : "red",
    auto: ["leave"],
    matchNotes: "Note " + i + " with unicode: café · ✓ and a | pipe"
  }));
}

async function roundTrip(parts) {
  const asm = T.createAssembler();
  let last;
  for (const p of parts) last = asm.add(p);
  assert.equal(last.status, "complete");
  return T.decodeEntries(last.flag, last.data);
}

test("entries round-trip through compressed QR parts", async () => {
  const entries = sampleEntries(5);
  const parts = await T.entriesToParts(entries, { session: "abc123" });
  assert.ok(parts.every((p) => p.startsWith("BZ1|abc123|")));
  assert.deepEqual(await roundTrip(parts), entries);
});

test("uncompressed fallback round-trips", async () => {
  const entries = sampleEntries(2);
  const parts = await T.entriesToParts(entries, { compress: false, session: "plain1" });
  assert.equal(T.parsePart(parts[0]).flag, "j");
  assert.deepEqual(await roundTrip(parts), entries);
});

test("large transfers split into parts that can arrive in any order", async () => {
  // Random notes do not compress, forcing several parts.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const entries = sampleEntries(6).map((e) => ({
    ...e,
    matchNotes: Array.from({ length: 300 }, () => "abcdefghijklmnopqrstuvwxyz"[Math.floor(rand() * 26)]).join("")
  }));
  const parts = await T.entriesToParts(entries, { session: "multi1", partSize: 200 });
  assert.ok(parts.length > 3, "expected several parts, got " + parts.length);
  assert.ok(parts.every((p) => p.length <= 200 + 30));

  const shuffled = parts.slice().reverse();
  const asm = T.createAssembler();
  const first = asm.add(shuffled[0]);
  assert.equal(first.status, "progress");
  assert.equal(first.have, 1);
  assert.equal(asm.add(shuffled[0]).status, "repeat");
  let last;
  for (const p of shuffled.slice(1)) last = asm.add(p);
  assert.equal(last.status, "complete");
  assert.deepEqual(await T.decodeEntries(last.flag, last.data), entries);
  assert.equal(asm.add(parts[0]).status, "done-already");
});

test("parsePart rejects codes that are not BIOBUZZ transfers", () => {
  assert.equal(T.parsePart("https://example.com"), null);
  assert.equal(T.parsePart("BZ1|abc|2|1|d|xyz"), null); // part > total
  assert.equal(T.parsePart("BZ1|abc|1|1|x|xyz"), null); // bad flag
  assert.equal(T.parsePart("BZ1|ABC|1|1|d|xyz"), null); // bad session
  assert.equal(T.parsePart("BZ1|abc|1|1|d|<script>"), null); // bad data
  assert.equal(T.parsePart(null), null);
  assert.deepEqual(T.parsePart("BZ1|abc|1|2|d|xyz"), { session: "abc", index: 1, total: 2, flag: "d", data: "xyz" });
});

test("assembler keeps separate phones' transfers apart", async () => {
  const a = await T.entriesToParts(sampleEntries(1), { session: "phonea" });
  const b = await T.entriesToParts(sampleEntries(2), { session: "phoneb" });
  const asm = T.createAssembler();
  const ra = asm.add(a[0]);
  const rb = asm.add(b[0]);
  assert.equal(ra.status, "complete");
  assert.equal(rb.status, "complete");
  assert.equal((await T.decodeEntries(rb.flag, rb.data)).length, 2);
});

test("decodeEntries rejects payloads without entries", async () => {
  const bogus = Buffer.from(JSON.stringify({ v: 1, nope: true })).toString("base64url");
  await assert.rejects(T.decodeEntries("j", bogus));
});
