"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../ftcscout.js");

// Trimmed from real responses of
//   GET https://api.ftcscout.org/rest/v1/events/2026/AUBRQ1
//   GET https://api.ftcscout.org/rest/v1/events/2026/AUBRQ1/teams
// (fetched 2026-12-08). Unused stat fields removed.
const EVENT = {
  season: 2026, code: "AUBRQ1", name: "Brisbane South Qualifier", type: "Qualifier",
  start: "2026-11-07", end: "2026-11-08", createdAt: "2026-10-07T08:46:38.320Z",
  updatedAt: "2026-11-08T06:20:03.652Z", started: true, ongoing: false, finished: true
};
const TEAMS = [
  {
    season: 2026, eventCode: "AUBRQ1", teamNumber: 11506, isRemote: false,
    stats: {
      rank: 4, rp: 3, tb1: 55.166666666666664, tb2: 1.3333333333333333, wins: 4, losses: 2, ties: 0, dqs: 0,
      qualMatchesPlayed: 6, avg: { totalPointsNp: 55.166666666666664 }, opr: { totalPointsNp: 26.969150406801877 }
    },
    createdAt: "2026-11-03T09:16:53.006Z", updatedAt: "2026-11-08T01:27:43.338Z"
  },
  {
    season: 2026, eventCode: "AUBRQ1", teamNumber: 18187, isRemote: false, stats: null,
    createdAt: "2026-11-03T09:16:53.006Z", updatedAt: "2026-11-03T09:16:53.006Z"
  },
  {
    season: 2026, eventCode: "AUBRQ1", teamNumber: 9000, isRemote: false,
    stats: { rank: 1, rp: 5, tb1: 80, tb2: 2, wins: 6, losses: 0, ties: 0, qualMatchesPlayed: 6, opr: { totalPointsNp: 40 } },
    createdAt: "2026-11-03T09:16:53.006Z", updatedAt: "2026-11-08T01:27:43.338Z"
  }
];

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body))
  };
}

function fakeFetch(routes, calls) {
  return (url) => {
    if (calls) calls.push(url);
    const r = routes[url];
    if (!r) return Promise.reject(new TypeError("Failed to fetch"));
    return Promise.resolve(typeof r === "function" ? r() : r);
  };
}

const okRoutes = {
  [F.eventUrl(2026, "AUBRQ1")]: response(200, EVENT),
  [F.eventTeamsUrl(2026, "AUBRQ1")]: response(200, TEAMS)
};

test("URLs follow FTCScout's documented REST routes", () => {
  assert.equal(F.eventUrl(2026, "AUBRQ1"), "https://api.ftcscout.org/rest/v1/events/2026/AUBRQ1");
  assert.equal(F.eventTeamsUrl(2026, "AUBRQ1"), "https://api.ftcscout.org/rest/v1/events/2026/AUBRQ1/teams");
  assert.equal(F.eventPageUrl(2026, "AUBRQ1"), "https://ftcscout.org/events/2026/AUBRQ1");
});

test("input validation for season and event code", () => {
  assert.equal(F.normalizeSeason("2026"), 2026);
  assert.equal(F.normalizeSeason("26"), null);
  assert.equal(F.normalizeSeason(""), null);
  assert.equal(F.normalizeEventCode(" usaubrq1 "), "USAUBRQ1");
  assert.equal(F.normalizeEventCode("../x"), null);
  assert.equal(F.normalizeEventCode(""), null);
});

test("parseEventTeams ranks teams and keeps unranked teams last", () => {
  const out = F.parseEventTeams(TEAMS);
  assert.deepEqual(out.rows.map((r) => [r.team, r.rank]), [["9000", 1], ["11506", 4], ["18187", null]]);
  const t = out.rows[1];
  assert.equal(t.wins, 4);
  assert.equal(t.played, 6);
  assert.ok(Math.abs(t.npOpr - 26.97) < 0.01);
  assert.equal(out.rows[2].rp, null);
  assert.equal(out.teamsUpdatedAt, "2026-11-08T01:27:43.338Z");
  assert.throws(() => F.parseEventTeams({ nope: 1 }));
  assert.throws(() => F.parseEventTeams([{ teamNumber: "x" }]));
});

test("fetchEventRankings returns a timestamped snapshot", async () => {
  const calls = [];
  const snap = await F.fetchEventRankings({
    season: "2026", code: "aubrq1", fetch: fakeFetch(okRoutes, calls),
    now: () => new Date("2026-12-08T12:00:00Z")
  });
  assert.equal(calls.length, 2);
  assert.equal(snap.code, "AUBRQ1");
  assert.equal(snap.event.name, "Brisbane South Qualifier");
  assert.equal(snap.fetchedAt, "2026-12-08T12:00:00.000Z");
  assert.equal(snap.rows.length, 3);
  assert.equal(F.sourceUpdatedAt(snap), "2026-11-08T06:20:03.652Z");
  assert.equal(F.hasRankings(snap), true);
});

test("fetchEventRankings reports clear errors", async () => {
  await assert.rejects(F.fetchEventRankings({ season: 2026, code: "", fetch: fakeFetch({}) }), { kind: "input" });
  await assert.rejects(F.fetchEventRankings({ season: 2026, code: "AUBRQ1", online: false, fetch: fakeFetch(okRoutes) }), { kind: "offline" });
  await assert.rejects(F.fetchEventRankings({ season: 2026, code: "NOPE99", fetch: fakeFetch({
    [F.eventUrl(2026, "NOPE99")]: response(404, "No event")
  }) }), { kind: "not-found" });
  await assert.rejects(F.fetchEventRankings({ season: 2026, code: "AUBRQ1", fetch: fakeFetch({}) }), { kind: "network" });
  await assert.rejects(F.fetchEventRankings({ season: 2026, code: "AUBRQ1", fetch: fakeFetch({
    [F.eventUrl(2026, "AUBRQ1")]: response(500, {})
  }) }), { kind: "http" });
  await assert.rejects(F.fetchEventRankings({ season: 2026, code: "AUBRQ1", fetch: fakeFetch({
    [F.eventUrl(2026, "AUBRQ1")]: response(200, EVENT),
    [F.eventTeamsUrl(2026, "AUBRQ1")]: response(200, { error: "?" })
  }) }), { kind: "bad-data" });
  await assert.rejects(F.fetchEventRankings({ season: 2026, code: "AUBRQ1", timeoutMs: 20, fetch: () => new Promise(() => {}) }), { kind: "timeout" });
});

test("event with no matches yet has teams but no rankings", async () => {
  const snap = await F.fetchEventRankings({ season: 2026, code: "AUBRQ1", fetch: fakeFetch({
    [F.eventUrl(2026, "AUBRQ1")]: response(200, EVENT),
    [F.eventTeamsUrl(2026, "AUBRQ1")]: response(200, [TEAMS[1]])
  }) });
  assert.equal(snap.rows.length, 1);
  assert.equal(F.hasRankings(snap), false);
});

test("freshness marks old snapshots stale", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  assert.equal(F.freshness({ fetchedAt: "2026-12-08T11:50:00Z" }, now), "fresh");
  assert.equal(F.freshness({ fetchedAt: "2026-12-08T11:00:00Z" }, now), "stale");
  assert.equal(F.freshness(null, now), "stale");
});

test("cache round-trips and rejects corrupt data", async () => {
  const snap = await F.fetchEventRankings({ season: 2026, code: "AUBRQ1", fetch: fakeFetch(okRoutes) });
  const back = F.parseCache(F.serializeCache({ season: 2026, code: "AUBRQ1", snapshot: snap }));
  assert.deepEqual(back, { season: 2026, code: "AUBRQ1", snapshot: snap });
  assert.deepEqual(F.parseCache("{bad"), { season: F.DEFAULT_SEASON, code: "", snapshot: null });
  assert.equal(F.parseCache(JSON.stringify({ version: 1, season: 2026, code: "X1", snapshot: { rows: "no" } })).snapshot, null);
});

test("no credentials or secrets are sent", async () => {
  const seen = [];
  await F.fetchEventRankings({ season: 2026, code: "AUBRQ1", fetch: (url, init) => {
    seen.push(init);
    return fakeFetch(okRoutes)(url);
  } });
  for (const init of seen) {
    assert.deepEqual(Object.keys(init.headers), ["Accept"]);
    assert.equal(init.credentials, undefined);
  }
});
