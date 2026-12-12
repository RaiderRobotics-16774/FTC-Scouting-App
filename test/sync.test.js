"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const L = require("../sync.js");
const S = require("../state.js");

const cfg = { apiKey: "AIzaFakeKeyForTests123", databaseURL: "https://biobuzz-test-default-rtdb.firebaseio.com" };
const entry = (id, savedAt, extra) => ({ id, savedAt, matchNumber: "Q1", teamNumber: "16774", auto: [], intake: [], endgame: [], contribution: "", ...extra });

test("isConfigured accepts real database URLs and rejects blanks", () => {
  assert.equal(L.isConfigured(cfg), true);
  assert.equal(L.isConfigured({ ...cfg, databaseURL: "https://x-default-rtdb.europe-west1.firebasedatabase.app/" }), true);
  assert.equal(L.isConfigured({ apiKey: "", databaseURL: "" }), false);
  assert.equal(L.isConfigured({ ...cfg, databaseURL: "https://evil.example.com" }), false);
  assert.equal(L.isConfigured(undefined), false);
});

test("the committed config holds no secrets", () => {
  const text = fs.readFileSync(path.join(__dirname, "..", "sync-config.js"), "utf8");
  assert.doesNotMatch(text, /private_key|client_secret|BEGIN PRIVATE|"secret"/i);
});

test("room codes are 12 unambiguous characters and parse from links", () => {
  let n = 0;
  const code = L.makeRoomCode((len) => Uint8Array.from({ length: len }, () => n++ * 7));
  assert.equal(code.length, 12);
  assert.equal(L.normalizeRoomCode(code), code);
  assert.equal(L.normalizeRoomCode(L.formatRoomCode(code).toUpperCase()), code);
  assert.equal(L.normalizeRoomCode("abcd-efgh-ijk1"), null); // i and 1 are not used
  assert.equal(L.normalizeRoomCode("short"), null);
  const url = L.joinUrl("https://team.github.io/FTC-Scouting-App/master.html?x=1#old", code);
  assert.equal(url, "https://team.github.io/FTC-Scouting-App/master.html#join=" + code);
  assert.equal(L.parseJoin(url), code);
  assert.equal(L.parseJoin("#join=" + code), code);
  assert.equal(L.parseJoin("https://example.com"), null);
});

test("entries round-trip exactly, including empty lists", () => {
  const e = entry("abc", "2026-12-11T10:00:00Z", { matchNotes: "café | ✓" });
  const back = L.decodeEntry("abc", L.encodeEntry(e));
  assert.deepEqual(back, e);
  assert.equal(L.decodeEntry("other", L.encodeEntry(e)), null); // id must match its key
  assert.equal(L.decodeEntry("abc", { s: "x", j: "{bad" }), null);
  assert.equal(L.decodeEntry("abc", null), null);
});

test("planUpload sends only changes, and replaces everything after a removal", () => {
  const a = entry("a", "1");
  const b = entry("b", "1");
  let plan = L.planUpload([a, b], {});
  assert.equal(plan.kind, "patch");
  assert.equal(plan.count, 2);
  let marks = L.marksAfter(plan, {});
  assert.deepEqual(marks, { a: "1", b: "1" });
  assert.equal(L.planUpload([a, b], marks).kind, "none");

  plan = L.planUpload([{ ...a, savedAt: "2" }, b], marks);
  assert.deepEqual(Object.keys(plan.data), ["a"]);
  marks = L.marksAfter(plan, marks);

  plan = L.planUpload([b], marks); // a removed
  assert.equal(plan.kind, "replace");
  assert.deepEqual(Object.keys(plan.data), ["b"]);
  assert.deepEqual(L.marksAfter(plan, marks), { b: "1" });

  plan = L.planUpload([], { b: "1" }); // end competition
  assert.equal(plan.kind, "replace");
  assert.deepEqual(plan.data, {});
});

test("applyEvent follows put/patch events like Firebase sends them", () => {
  let m = L.applyEvent({}, "put", "/", { a: { s: "1", j: "{}" } }).map;
  assert.deepEqual(Object.keys(m), ["a"]);
  m = L.applyEvent(m, "patch", "/", { b: { s: "1", j: "{}" }, a: null }).map;
  assert.deepEqual(Object.keys(m), ["b"]);
  m = L.applyEvent(m, "put", "/c", { s: "1", j: "{}" }).map;
  m = L.applyEvent(m, "put", "/b", null).map;
  assert.deepEqual(Object.keys(m), ["c"]);
  assert.deepEqual(L.applyEvent(m, "put", "/", null).map, {});
  assert.equal(L.applyEvent(m, "put", "/c/s", "2").resync, true);
  assert.deepEqual(L.applyEvent(m, "keep-alive", "/", null).map, m);
});

test("lead to scout: uploads applied to a scout's list match the lead's list", () => {
  // Fake database node rooms/<code>/entries, and a scout's saved state.
  let db = {};
  const upload = (plan) => {
    if (plan.kind === "replace") db = { ...plan.data };
    if (plan.kind === "patch") db = { ...db, ...plan.data };
    return plan.kind === "replace" ? ["put", "/", plan.data] : ["patch", "/", plan.data];
  };
  let scoutRemote = {};
  let scoutList = [entry("mine", "1", { teamNumber: "5" })]; // scout's own QR-scanned entry
  const receive = ([type, p, data]) => {
    const next = L.applyEvent(scoutRemote, type, p, data).map;
    const ch = L.changes(scoutRemote, next);
    scoutRemote = L.compact(next);
    const gone = new Set(ch.removes);
    scoutList = S.mergeEntries(scoutList, ch.upserts).entries.filter((e) => !gone.has(e.id));
    return ch;
  };

  let lead = [entry("a", "1"), entry("b", "1")];
  let marks = {};
  const step = () => {
    const plan = L.planUpload(lead, marks);
    marks = L.marksAfter(plan, marks);
    return plan.kind === "none" ? null : receive(upload(plan));
  };

  receive(["put", "/", db]); // first connection: empty list
  step();
  assert.deepEqual(scoutList.map((e) => e.id).sort(), ["a", "b", "mine"]);

  lead = [{ ...lead[0], savedAt: "2", contribution: "5" }, lead[1], entry("c", "1")];
  const ch = step();
  assert.deepEqual(ch.upserts.map((e) => e.id).sort(), ["a", "c"]);
  assert.equal(scoutList.find((e) => e.id === "a").contribution, "5");

  lead = lead.filter((e) => e.id !== "b");
  step();
  assert.deepEqual(scoutList.map((e) => e.id).sort(), ["a", "c", "mine"]);

  // Reconnecting sends the whole list again: nothing changes, nothing duplicates.
  assert.deepEqual(receive(["put", "/", db]), { upserts: [], removes: [] });

  // End competition on the lead clears the lead's entries, but not the scout's own.
  lead = [];
  step();
  assert.deepEqual(scoutList.map((e) => e.id), ["mine"]);
});

test("state storage round-trips and drops bad data", () => {
  const s = L.emptyState();
  s.role = "scout";
  s.room = "abcdefghjkmn";
  s.auth = { uid: "u1", refreshToken: "r", idToken: "t", expiresAt: 5 };
  s.remote = { a: { s: "1" } };
  assert.deepEqual(L.parseState(L.serializeState(s)), { ...s, uploaded: {}, lastSyncAt: null });
  assert.deepEqual(L.parseState("{bad"), L.emptyState());
  assert.equal(L.parseState(JSON.stringify({ version: 1, role: "boss", room: "abcdefghjkmn" })).role, null);
});

// ---------- Network client with a fake fetch ----------

function fakeServer(handler) {
  const calls = [];
  const fetch = (url, init) => {
    calls.push({ url, init });
    const [status, body] = handler(url, init || {}, calls.length);
    return Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(JSON.stringify(body)) });
  };
  return { fetch, calls };
}

function makeClient(server, initial) {
  let state = { ...L.emptyState(), ...(initial || {}) };
  let t = 1000000;
  const client = L.createClient({
    config: cfg, fetch: server.fetch, now: () => t,
    getState: () => state, setState: (s) => { state = s; }
  });
  return { client, state: () => state, advance: (ms) => { t += ms; } };
}

test("client signs in anonymously once and reuses the token", async () => {
  const server = fakeServer((url) => {
    if (url.includes("accounts:signUp")) return [200, { idToken: "id1", refreshToken: "ref1", localId: "uid1", expiresIn: "3600" }];
    return [200, null];
  });
  const c = makeClient(server);
  await c.client.createRoom("abcdefghjkmn");
  await c.client.checkRoom("abcdefghjkmn").catch(() => {});
  const signUps = server.calls.filter((x) => x.url.includes("accounts:signUp"));
  assert.equal(signUps.length, 1);
  assert.equal(signUps[0].url, "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + cfg.apiKey);
  const claim = server.calls[1];
  assert.equal(claim.url, cfg.databaseURL + "/rooms/abcdefghjkmn/owner.json?auth=id1");
  assert.equal(claim.init.method, "PUT");
  assert.equal(claim.init.body, JSON.stringify("uid1"));
  assert.equal(c.state().auth.uid, "uid1");
});

test("client renews an expired token with the refresh token, keeping the same account", async () => {
  const server = fakeServer((url, init) => {
    if (url.includes("securetoken")) {
      assert.equal(init.body, "grant_type=refresh_token&refresh_token=ref1");
      return [200, { id_token: "id2", refresh_token: "ref2", user_id: "uid1", expires_in: "3600" }];
    }
    return [200, {}];
  });
  const c = makeClient(server, { auth: { uid: "uid1", idToken: "old", refreshToken: "ref1", expiresAt: 0 } });
  await c.client.fetchEntries("abcdefghjkmn");
  assert.ok(server.calls[1].url.endsWith("entries.json?auth=id2"));
  assert.equal(c.state().auth.refreshToken, "ref2");
  assert.equal(c.state().auth.uid, "uid1");
});

test("client uploads with PATCH or PUT and stamps the time", async () => {
  const server = fakeServer(() => [200, null]);
  const c = makeClient(server, { auth: { uid: "u", idToken: "tok", refreshToken: "r", expiresAt: 9e15 } });
  await c.client.upload("abcdefghjkmn", L.planUpload([entry("a", "1")], {}));
  await c.client.upload("abcdefghjkmn", L.planUpload([], { a: "1" }));
  const m = server.calls.map((x) => x.init.method + " " + x.url.replace(cfg.databaseURL, "").replace(/\?.*/, ""));
  assert.deepEqual(m, [
    "PATCH /rooms/abcdefghjkmn/entries.json", "PUT /rooms/abcdefghjkmn/updatedAt.json",
    "PUT /rooms/abcdefghjkmn/entries.json", "PUT /rooms/abcdefghjkmn/updatedAt.json"
  ]);
  assert.equal(server.calls[1].init.body, JSON.stringify({ ".sv": "timestamp" }));
  assert.equal(server.calls[2].init.body, "{}");
});

test("client reports missing lists, denied writes, and network failures", async () => {
  const notFound = makeClient(fakeServer(() => [200, null]), { auth: { uid: "u", idToken: "t", refreshToken: "r", expiresAt: 9e15 } });
  await assert.rejects(notFound.client.checkRoom("abcdefghjkmn"), { kind: "not-found" });

  // Denied: renews the token once, retries, then gives up.
  const denied = fakeServer((url) => url.includes("securetoken")
    ? [200, { id_token: "t2", refresh_token: "r", user_id: "u", expires_in: "3600" }]
    : [401, { error: "Permission denied" }]);
  const d = makeClient(denied, { auth: { uid: "u", idToken: "t", refreshToken: "r", expiresAt: 9e15 } });
  await assert.rejects(d.client.upload("abcdefghjkmn", L.planUpload([entry("a", "1")], {})), { kind: "denied" });
  assert.equal(denied.calls.filter((x) => x.url.includes("entries.json")).length, 2);

  const offline = L.createClient({
    config: cfg, fetch: () => Promise.reject(new TypeError("Failed to fetch")),
    getState: () => ({ auth: { uid: "u", idToken: "t", refreshToken: "r", expiresAt: 9e15 } }), setState() {}
  });
  await assert.rejects(offline.fetchEntries("abcdefghjkmn"), { kind: "network" });

  const noAnon = makeClient(fakeServer(() => [400, { error: { message: "ADMIN_ONLY_OPERATION" } }]));
  await assert.rejects(noAnon.client.token(false), { kind: "auth", message: /Anonymous sign-in/ });
});

test("database rules only let the owner write, and need sign-in to read", () => {
  const rules = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "firebase-rules.json"), "utf8")).rules;
  const room = rules.rooms.$room;
  assert.equal(rules.rooms[".read"], undefined, "the list of all rooms must not be readable");
  assert.equal(room[".read"], "auth != null");
  assert.match(room.owner[".write"], /!data\.exists\(\)/);
  assert.match(room.entries[".write"], /owner'\)\.val\(\) === auth\.uid/);
  assert.match(room.updatedAt[".write"], /owner'\)\.val\(\) === auth\.uid/);
});
