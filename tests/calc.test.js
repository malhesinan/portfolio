// Checks the portfolio maths against numbers worked out by hand. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { position, acctStats, totals, quoteOf, recordSeries, heldSeries, benchAlong, snapshotDoc, rangeStart, fxRate } from "../src/calc.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, a + " ≠ " + b);
const sec = (d) => Math.floor(new Date(d + "T12:00:00").getTime() / 1000);

const base = () => ({
  holdings: [
    { id: "a", acct: "us", ticker: "MSFT", shares: 10, avg: 300, price: 400, priceAt: 1000 },
    { id: "b", acct: "etf", ticker: "SPUS", shares: 100, avg: 40, price: 45, priceAt: 1000 },
    { id: "c", acct: "kw", ticker: "NBK", shares: 1000, avg: 0.9, price: 1.0, priceAt: 1000 },
  ],
  pf: { fx: { usdkwd: 0.3 }, gatehouse: { invested: 1000, value: 1100, ccy: "KWD" } },
  snaps: {},
  live: {},
});

test("values, gains and totals in KWD", () => {
  const S = base(), t = totals(S);
  // MSFT 4000 USD, SPUS 4500 USD → 8500 × 0.3 = 2550 KWD; NBK 1000 KWD; Gatehouse 1100 KWD
  near(t.tv, 2550 + 1000 + 1100);
  // cost: (3000 + 4000) × 0.3 = 2100; NBK 900; Gatehouse 1000
  near(t.tc, 2100 + 900 + 1000);
  assert.equal(t.day, null); // no previous closes yet
});

test("today's move from live quotes", () => {
  const S = base();
  S.live = {
    MSFT: { price: 410, prev: 400, at: 2000 },
    SPUS: { price: 44, prev: 45, at: 2000 },
    "NBK.KW": { price: 1.01, prev: 1.0, at: 2000 },
    "KWD=X": { price: 0.31, at: 2000 },
  };
  assert.equal(fxRate(S), 0.31); // live rate wins over the saved one
  const us = acctStats("us", S), kw = acctStats("kw", S);
  near(us.dayChg, 100); near(us.dayPct, 0.025);
  near(kw.dayChg, 10, 1e-9);
  const t = totals(S);
  // (100 − 100) USD × 0.31 + 10 KWD = 10 KWD
  near(t.day, 10, 1e-9);
  near(t.dayPct, 10 / (t.tv - 10));
});

test("a saved previous close only counts with the price it was saved with", () => {
  const h = { ticker: "X", acct: "us", price: 10, priceAt: 5, day: { prev: 9, at: 5 } };
  assert.equal(quoteOf(h, {}).prev, 9);
  // Daily Compass later updates only the price: the old previous close no longer applies
  assert.equal(quoteOf({ ...h, price: 11, priceAt: 6 }, {}).prev, null);
  // An older live quote doesn't replace a newer saved price
  assert.equal(quoteOf(h, { X: { price: 8, prev: 7, at: 4 } }).px, 10);
});

test("record: adding money is not counted as gain (time-weighted)", () => {
  const snaps = {
    "2026-11-01": { date: "2026-11-01", total: 1000, cost: 1000 },
    "2026-11-02": { date: "2026-11-02", total: 1100, cost: 1000 }, // +10% market
    "2026-11-03": { date: "2026-11-03", total: 1600, cost: 1500 }, // bought 500 more, no market move
    "2026-11-04": { date: "2026-11-04", total: 1440, cost: 1500 }, // −10% market
  };
  const r = recordSeries(snaps, "2026-11-01");
  near(r.pts[1].r, 0.1);
  near(r.pts[2].r, 0.1);
  near(r.ret, 1.1 * 0.9 - 1);
  near(r.valueChg, 440); near(r.flows, 500);
});

test("record: a range starts from the last total before it", () => {
  const snaps = {
    "2026-10-20": { date: "2026-10-20", total: 1000, cost: 1000 },
    "2026-11-05": { date: "2026-11-05", total: 1050, cost: 1000 },
  };
  const r = recordSeries(snaps, "2026-11-01");
  assert.equal(r.pts[0].d, "2026-11-01");
  near(r.ret, 0.05);
  assert.equal(recordSeries({}, "2026-11-01").pts.length, 0);
});

test("today's holdings priced back: value-weighted, missing days carried", () => {
  const hist = {
    A: { t: [sec("2026-11-02"), sec("2026-11-03"), sec("2026-11-04")], c: [10, 11, 12] },
    B: { t: [sec("2026-11-02"), sec("2026-11-04")], c: [100, 90] }, // no bar on the 3rd
  };
  const pos = [{ id: "a", ticker: "A", sym: "A", sh: 10, ccy: "KWD" }, { id: "b", ticker: "B", sym: "B", sh: 1, ccy: "KWD" }];
  const s = heldSeries(pos, hist, 0.3, "2026-11-02");
  // day 2: A 100→110, B 100→100 (carried): +10/200 = +5%
  near(s.pts[1].r, 0.05);
  // day 3: A 110→120, B 100→90: (10 − 10)/210 = 0
  near(s.pts[2].r, 0.05);
  // the same as the change in total value: 200 → 210
  near(s.ret, 210 / 200 - 1);
  const a = s.rows.find((r) => r.sym === "A");
  near(a.ret, 0.2); near(a.kwd, 20);
});

test("today's holdings: USD positions weighted at the exchange rate", () => {
  const hist = {
    U: { t: [sec("2026-11-02"), sec("2026-11-03")], c: [100, 110] },
    K: { t: [sec("2026-11-02"), sec("2026-11-03")], c: [1, 1] },
  };
  const pos = [{ sym: "U", sh: 10, ccy: "USD" }, { sym: "K", sh: 300, ccy: "KWD" }];
  // U is 1000 USD = 300 KWD, K is 300 KWD: half each, U +10% → +5%
  near(heldSeries(pos, hist, 0.3, "2026-11-02").ret, 0.05);
});

test("benchmark along the same days", () => {
  const h = { t: [sec("2026-11-02"), sec("2026-11-03"), sec("2026-11-05")], c: [100, 102, 99] };
  const b = benchAlong(h, ["2026-11-02", "2026-11-04", "2026-11-05"]);
  near(b[0], 0); near(b[1], 0.02); near(b[2], -0.01);
});

test("snapshot keeps Daily Compass's fields", () => {
  const S = base(), v = snapshotDoc(S, new Date("2026-12-10T10:00:00").getTime());
  assert.equal(v.date, "2026-12-10");
  for (const k of ["date", "total", "cost", "at"]) assert.ok(k in v);
  near(v.total, 4650, 1e-6);
  assert.deepEqual(Object.keys(v.parts).sort(), ["etf", "gatehouse", "kw", "us"]);
});

test("range starts", () => {
  const now = new Date("2026-12-10T10:00:00");
  assert.equal(rangeStart("1M", now), "2026-11-10");
  assert.equal(rangeStart("YTD", now), "2026-01-01");
  assert.equal(rangeStart("1Y", now), "2025-12-10");
  assert.equal(rangeStart("All", now), "0000-00-00");
});

test("a position without a price is valued at cost", () => {
  const p = position({ acct: "us", ticker: "Z", shares: 2, avg: 50 }, { live: {} });
  assert.equal(p.value, 100); assert.equal(p.pl, null); assert.equal(p.dayChg, null);
});

test("added portfolios and unlisted holdings count in their type and the total", async () => {
  const { assets } = await import("../src/calc.js");
  const S = base();
  S.pf.arabi = { invested: 500, value: 450, ccy: "KWD" };
  S.pf["m-x1"] = { name: "Family co.", kind: "unlisted", invested: 100, value: 300, ccy: "USD", createdAt: 2 };
  S.pf["m-x2"] = { name: "Second fund", kind: "portfolio", invested: 50, value: 60, ccy: "KWD", createdAt: 1 };
  assert.deepEqual(assets(S, "unlisted").map((a) => a.id), ["arabi", "m-x1"]);
  assert.deepEqual(assets(S, "portfolio").map((a) => a.id), ["gatehouse", "m-x2"]);
  const t = totals(S), ty = Object.fromEntries(t.types.map((x) => [x.id, x]));
  near(ty.unlisted.value, 450 + 300 * 0.3); near(ty.unlisted.cost, 500 + 100 * 0.3);
  near(ty.portfolio.value, 1100 + 60);
  near(ty.usa.value, 8500 * 0.3); near(ty.kw.value, 1000);
  near(t.tv, ty.usa.value + ty.kw.value + ty.portfolio.value + ty.unlisted.value);
  assert.ok("m-x1" in snapshotDoc(S).parts);
});

test("1D: Kuwait morning and US evening sessions on one axis, against each previous close", async () => {
  const { daySeries } = await import("../src/calc.js");
  const T = (hm) => Math.floor(new Date("2026-12-17T" + hm + ":00").getTime() / 1000);
  const hist = {
    "NBK.KW": { prev: 1.0, t: [T("09:00"), T("09:05")], c: [1.01, 1.02] },
    MSFT: { prev: 400, t: [T("17:30"), T("17:35")], c: [404, 408] },
    "^GSPC": { prev: 5000, t: [T("17:30"), T("17:35")], c: [5050, 5025] },
  };
  const pos = [
    { id: "c", ticker: "NBK", sym: "NBK.KW", sh: 1000, ccy: "KWD", prev: 1.0 },   // 1000 KWD at the previous close
    { id: "a", ticker: "MSFT", sym: "MSFT", sh: 10, ccy: "USD", prev: 400 },      // 4000 USD × 0.25 = 1000 KWD
  ];
  const d = daySeries(pos, hist, 0.25, { sym: "^GSPC", prev: 5000 });
  assert.deepEqual(d.pts.map((p) => p.t), [T("09:00"), T("09:05"), T("17:30"), T("17:35")]);
  near(d.pts[0].r, 10 / 2000);            // NBK +10 KWD, MSFT still at its previous close
  near(d.pts[1].r, 20 / 2000);
  near(d.pts[3].r, (20 + 80 * 0.25) / 2000); // + MSFT +80 USD = 20 KWD
  near(d.ret, 0.02);
  assert.equal(d.pts[1].b, 0);            // the index hasn't opened yet
  near(d.pts[2].b, 0.01); near(d.benchRet, 0.005);
  near(d.rows.reduce((s, r) => s + r.kwd, 0), 40); // the same KWD as Today's change
  near(d.rows.find((r) => r.id === "a").ret, 0.02);
});

test("1D: the live price ends the bars", async () => {
  const { daySeries } = await import("../src/calc.js");
  const hist = { X: { prev: 10, t: [1000, 1300], c: [10.5, 11] } };
  // within the last 5-minute bar: replaces its close
  near(daySeries([{ sym: "X", sh: 1, ccy: "KWD", prev: 10, px: 12, pxAt: 1400e3 }], hist, 0.3).ret, 0.2);
  // later than that: adds a point
  const d = daySeries([{ sym: "X", sh: 1, ccy: "KWD", prev: 10, px: 9, pxAt: 2000e3 }], hist, 0.3);
  assert.equal(d.pts.length, 3); near(d.ret, -0.1);
  // an older saved price is ignored
  near(daySeries([{ sym: "X", sh: 1, ccy: "KWD", prev: 10, px: 50, pxAt: 500e3 }], hist, 0.3).ret, 0.1);
});

test("a freshly fetched live price wins, even over a price typed in Daily Compass later", () => {
  const now = 10_000_000;
  const h = { ticker: "X", acct: "us", price: 99, priceAt: now - 1000 }; // typed by hand a second ago
  const live = { X: { price: 50, prev: 49, at: now - 3600e3, fetched: now - 60e3 } }; // market closed an hour ago, fetched a minute ago
  assert.equal(quoteOf(h, live, now).px, 50);
  // a live quote kept from yesterday's visit doesn't override a newer saved price
  assert.equal(quoteOf(h, { X: { ...live.X, fetched: now - 864e5 } }, now).px, 99);
});
