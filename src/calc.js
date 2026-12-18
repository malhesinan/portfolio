// Portfolio maths. Pure functions: no screen, no network, so they can be tested on their own.
// Data shapes are the ones Daily Compass already saves, so both apps read the same numbers.

import { key, parse } from "./state.js";

// The same account ids and names as Daily Compass. [colour] picks the allocation bar colour.
export const ACCTS = [
  { id: "us", name: "USA portfolio", short: "US stocks", ccy: "USD", col: 1, market: "us" },
  { id: "etf", name: "ETFs", short: "ETFs", ccy: "USD", col: 5, market: "us" },
  { id: "kw", name: "Kuwait portfolio", short: "Boursa Kuwait", ccy: "KWD", col: 2, market: "kw" },
];
// The four types, each with its own tab. Listed types hold accounts; the other two hold assets valued from statements.
export const TYPES = [
  { id: "usa", name: "USA", accts: ["us", "etf"], ccy: "USD", col: 1, market: "us" },
  { id: "kw", name: "Kuwait", accts: ["kw"], ccy: "KWD", col: 2, market: "kw" },
  { id: "portfolio", name: "Portfolio", kind: "portfolio", col: 3 },
  { id: "unlisted", name: "Unlisted", kind: "unlisted", col: 4 },
];
export const typeOf = (id) => TYPES.find((t) => t.id === id);
// Gatehouse and Arabi keep the ids Daily Compass uses; added ones are saved as "m-…" with a name and a kind.
const BUILTIN = [
  { id: "gatehouse", name: "Gatehouse Fund", kind: "portfolio", builtin: true },
  { id: "arabi", name: "Arabi Holding", kind: "unlisted", builtin: true },
];
export function assets(S, kind) {
  const extra = Object.entries(S.pf)
    .filter(([id, f]) => id.startsWith("m-") && f)
    .map(([id, f]) => ({ id, name: f.name || "Untitled", kind: f.kind === "portfolio" ? "portfolio" : "unlisted", builtin: false, createdAt: f.createdAt || 0 }))
    .sort((a, b) => a.createdAt - b.createdAt);
  const all = [...BUILTIN, ...extra];
  return kind ? all.filter((a) => a.kind === kind) : all;
}
export const BENCHES = [["^GSPC", "S&P 500"], ["SPUS", "SPUS (Sharia S&P 500)"]];
export const FX_SYMBOL = "KWD=X"; // Yahoo: KWD per 1 USD

export const acctOf = (id) => ACCTS.find((a) => a.id === id) || ACCTS[0];
export const num = (v) => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : null; };
export const yahooSymbol = (h) => String(h.ticker || "").toUpperCase() + (h.acct === "kw" ? ".KW" : "");

// USD→KWD: the live rate, else the saved one, else 0.307 (the same fallback as Daily Compass).
export function fxRate(S) {
  const q = S.live[FX_SYMBOL];
  return (q && q.price > 0.2 && q.price < 0.5 ? q.price : null) || num(S.pf.fx && S.pf.fx.usdkwd) || 0.307;
}
export const toKWD = (v, ccy, fx) => (v == null ? null : ccy === "USD" ? v * fx : v);

// Price for a holding: always live market data. A quote fetched in the last 15 minutes wins outright;
// an older one (kept on this device from an earlier visit) only if it is newer than the price saved on the holding.
// The saved previous close only counts when it was saved with that same price (Daily Compass updates price alone).
export const FRESH_MS = 15 * 60e3;
export function quoteOf(h, live, now = Date.now()) {
  const q = live[yahooSymbol(h)];
  if (q && q.price != null && (now - (q.fetched || 0) < FRESH_MS || q.at >= (h.priceAt || 0))) return { px: q.price, at: q.at, prev: q.prev ?? null };
  const d = h.day;
  return { px: num(h.price), at: h.priceAt || null, prev: d && h.priceAt && d.at === h.priceAt ? num(d.prev) : null };
}

export function position(h, S) {
  const sh = num(h.shares) || 0, avg = num(h.avg) || 0, q = quoteOf(h, S.live);
  const cost = sh * avg, value = q.px == null ? cost : sh * q.px;
  const hasDay = q.px != null && q.prev > 0;
  return {
    ...h, sh, avg, px: q.px, pxAt: q.at, prev: hasDay ? q.prev : null, cost, value,
    pl: q.px == null ? null : value - cost,
    dayChg: hasDay ? sh * (q.px - q.prev) : null,
    dayPct: hasDay ? q.px / q.prev - 1 : null,
  };
}

export function acctStats(a, S) {
  const rows = S.holdings.filter((h) => h.acct === a).map((h) => position(h, S));
  const sum = (f) => rows.reduce((s, r) => s + (f(r) || 0), 0);
  const day = rows.filter((r) => r.dayChg != null);
  const dayBase = day.reduce((s, r) => s + r.sh * r.prev, 0);
  const dayChg = day.reduce((s, r) => s + r.dayChg, 0);
  return {
    rows, cost: sum((r) => r.cost), value: sum((r) => r.value),
    dayChg: day.length ? dayChg : null, dayPct: dayBase ? dayChg / dayBase : null, dayBase,
    unpriced: rows.filter((r) => r.px == null).length,
  };
}

// A listed type (USA = US stocks + ETFs, Kuwait), in its own currency.
export function typeListed(tid, S) {
  const L = typeOf(tid).accts.map((a) => acctStats(a, S));
  const sum = (k) => L.reduce((s, x) => s + (x[k] || 0), 0);
  const withDay = L.filter((x) => x.dayChg != null), dayBase = sum("dayBase");
  return {
    rows: L.flatMap((x) => x.rows), cost: sum("cost"), value: sum("value"), unpriced: sum("unpriced"),
    dayChg: withDay.length ? withDay.reduce((s, x) => s + x.dayChg, 0) : null,
    dayPct: withDay.length && dayBase ? withDay.reduce((s, x) => s + x.dayChg, 0) / dayBase : null,
  };
}

export function fundStats(id, S) {
  const f = S.pf[id] || {};
  const inv = num(f.invested), val = num(f.value);
  return { f, inv, val, ccy: f.ccy || "KWD", pl: inv != null && val != null ? val - inv : null };
}

// Everything in KWD. day = today's move of the listed holdings; statement-valued assets don't move day to day.
// parts: one per account and per asset (what the daily history stores); types: the four tabs.
export function totals(S) {
  const fx = fxRate(S), parts = [];
  ACCTS.forEach((a) => {
    const s = acctStats(a.id, S);
    parts.push({ id: a.id, type: a.market === "kw" ? "kw" : "usa", name: a.name, cost: toKWD(s.cost, a.ccy, fx), value: toKWD(s.value, a.ccy, fx), day: toKWD(s.dayChg, a.ccy, fx), has: s.rows.length > 0 });
  });
  assets(S).forEach((as) => {
    const s = fundStats(as.id, S);
    parts.push({ id: as.id, type: as.kind, name: as.name, cost: toKWD(s.inv, s.ccy, fx), value: toKWD(s.val ?? s.inv, s.ccy, fx), day: null, has: s.inv != null || s.val != null });
  });
  const sum = (L, k) => L.reduce((s, p) => s + (p[k] || 0), 0);
  const tv = sum(parts, "value"), tc = sum(parts, "cost");
  const dayParts = parts.filter((p) => p.day != null);
  const day = dayParts.length ? sum(dayParts, "day") : null;
  const types = TYPES.map((t) => {
    const L = parts.filter((p) => p.type === t.id), dp = L.filter((p) => p.day != null);
    return { ...t, value: sum(L, "value"), cost: sum(L, "cost"), day: dp.length ? sum(dp, "day") : null, has: L.some((p) => p.has) };
  });
  return { parts, types, tv, tc, fx, day, dayPct: day != null && tv - day > 0 ? day / (tv - day) : null };
}

// Today's snapshot for the chart history. Same fields as Daily Compass writes, plus a per-account split.
export function snapshotDoc(S, now = Date.now()) {
  const t = totals(S);
  if (!(t.tv > 0)) return null;
  const parts = {};
  t.parts.forEach((p) => { if (p.has) parts[p.id] = [+(p.value || 0).toFixed(3), +(p.cost || 0).toFixed(3)]; });
  return { date: key(new Date(now)), total: +t.tv.toFixed(3), cost: +t.tc.toFixed(3), at: now, parts };
}

/* ---------- performance ---------- */

// First day of a range, as "YYYY-MM-DD". "All" starts at the beginning.
export function rangeStart(range, now = new Date()) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  if (range === "1M") d.setMonth(d.getMonth() - 1);
  else if (range === "3M") d.setMonth(d.getMonth() - 3);
  else if (range === "YTD") d.setMonth(0, 1);
  else if (range === "1Y") d.setFullYear(d.getFullYear() - 1);
  else if (range === "5Y") d.setFullYear(d.getFullYear() - 5);
  else return "0000-00-00";
  return key(d);
}
const dayOf = (sec) => key(new Date(sec * 1000));

// Your record: the daily totals both apps save. Money you add or take out (the change in cost basis)
// is taken out of each day's change, so buying more doesn't count as performance (a time-weighted return).
export function recordSeries(snaps, from) {
  const all = Object.values(snaps || {}).filter((s) => s && s.date && s.total > 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (!all.length) return { pts: [], first: null };
  let i0 = -1;
  all.forEach((s, i) => { if (s.date <= from) i0 = i; });
  const list = i0 >= 0 ? all.slice(i0) : all.filter((s) => s.date >= from);
  if (list.length < 2) return { pts: [], first: all[0].date };
  let cum = 1;
  const pts = [{ d: list[0].date < from ? from : list[0].date, r: 0, v: list[0].total, c: list[0].cost ?? null }];
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i];
    const flow = a.cost != null && b.cost != null ? b.cost - a.cost : 0;
    cum *= 1 + (b.total - a.total - flow) / a.total;
    pts.push({ d: b.date, r: cum - 1, v: b.total, c: b.cost ?? null });
  }
  const s = pts[0], e = pts[pts.length - 1];
  return { pts, first: all[0].date, ret: e.r, valueChg: e.v - s.v, flows: s.c != null && e.c != null ? e.c - s.c : null };
}

// Last close on or before a date. hist = { t: [unix seconds], c: [closes] }
export function closeOn(hist, d) {
  if (!hist || !hist.t.length) return null;
  let v = null;
  for (let i = 0; i < hist.t.length; i++) { if (dayOf(hist.t[i]) <= d) v = hist.c[i]; else break; }
  return v;
}

// A benchmark's return over the same dates as a series, starting at 0.
export function benchAlong(hist, days) {
  if (!hist || !days.length) return null;
  let base = closeOn(hist, days[0]);
  if (base == null) base = hist.c.find((x, i) => dayOf(hist.t[i]) >= days[0]) ?? null;
  if (!base) return null;
  return days.map((d) => { const v = closeOn(hist, d); return v == null ? 0 : v / base - 1; });
}

// Today's holdings priced back: how the shares you hold now did over the period, as if held throughout.
// Each day's return is the value-weighted average of the holdings' returns that day (missing days carry the last price).
export function heldSeries(positions, hist, fx, from) {
  const series = [];
  positions.forEach((p) => {
    const h = hist[p.sym];
    if (!h || !h.t.length || !(p.sh > 0)) return;
    const m = new Map();
    h.t.forEach((t, i) => { const d = dayOf(t); if (d >= from) m.set(d, h.c[i]); });
    // carry in the last price before the range, so the first day has a base
    const before = closeOn(h, addDay(from, -1));
    if (m.size) series.push({ p, m, before, w: p.ccy === "USD" ? fx : 1 });
  });
  const days = [...new Set(series.flatMap((s) => [...s.m.keys()]))].sort();
  if (days.length < 2) return { pts: [], rows: [] };
  const last = new Map(series.map((s) => [s, s.before]));
  const startPx = new Map();
  let cum = 1;
  const pts = [];
  days.forEach((d, k) => {
    let base = 0, gain = 0;
    const cur = new Map();
    series.forEach((s) => {
      const b = s.m.has(d) ? s.m.get(d) : last.get(s);
      if (b == null) return;
      cur.set(s, b);
      if (!startPx.has(s)) startPx.set(s, { px: b, d });
      const a = last.get(s);
      if (k > 0 && a != null && a > 0) { const wv = s.p.sh * a * s.w; base += wv; gain += wv * (b / a - 1); }
    });
    if (k > 0 && base > 0) cum *= 1 + gain / base;
    cur.forEach((v, s) => last.set(s, v));
    pts.push({ d, r: cum - 1 });
  });
  // Per holding over the period: price change and what it added in KWD
  // (the same start as the chart: the first day of the range, or the day a newer listing began)
  const rows = series.map((s) => {
    const st = startPx.get(s), end = last.get(s);
    return { ...s.p, start: st.px, end, ret: st.px ? end / st.px - 1 : null, kwd: s.p.sh * (end - st.px) * s.w, from: st.d, late: st.d > days[0] };
  });
  return { pts, rows, ret: cum - 1 };
}
function addDay(k, n) { const d = parse(k); d.setDate(d.getDate() + n); return key(d); }

// End intraday bars on the latest price (same rule as the market function: within the same 5-minute bar it replaces the close).
function withLast(h, px, atMs) {
  if (px == null || !atMs || !h.t.length) return h;
  const at = Math.floor(atMs / 1000), lt = h.t[h.t.length - 1];
  if (at < lt) return h;
  const t = h.t.slice(), c = h.c.slice();
  if (at - lt < 300) c[c.length - 1] = px; else { t.push(at); c.push(px); }
  return { ...h, t, c };
}

// 1D: the shares you hold, priced through the latest session of each market against its previous close
// (the same move as Today's change). Before a market's first bar its holdings sit at the previous close.
// positions: [{ id, ticker, sym, sh, ccy, prev, px, pxAt }]; hist: { sym: { prev, t: [unix s], c } } (5-minute bars)
// bench: { sym, prev, px, pxAt } or null. Returns points { t, r, b } on one shared time axis.
export function daySeries(positions, hist, fx, bench) {
  const series = [];
  positions.forEach((p) => {
    const h = hist[p.sym];
    if (!h || !h.t.length || !(p.sh > 0)) return;
    const prev = p.prev > 0 ? p.prev : h.prev > 0 ? h.prev : null;
    if (!prev) return;
    const hh = withLast(h, p.px, p.pxAt);
    series.push({ p, t: hh.t, c: hh.c, prev, w: p.ccy === "USD" ? fx : 1 });
  });
  if (!series.length) return { pts: [], rows: [], ret: null, benchRet: null };
  let bh = bench && hist[bench.sym], bprev = null;
  if (bh && bh.t.length) { bprev = bench.prev > 0 ? bench.prev : bh.prev > 0 ? bh.prev : null; bh = withLast(bh, bench.px, bench.pxAt); }
  if (!bprev) bh = null;
  const base = series.reduce((s, x) => s + x.p.sh * x.prev * x.w, 0);
  const times = [...new Set([...series.flatMap((s) => s.t), ...(bh ? bh.t : [])])].sort((a, b) => a - b);
  const last = series.map(() => null), k = series.map(() => 0);
  let bk = 0, blast = null;
  const pts = times.map((T) => {
    let gain = 0;
    series.forEach((s, i) => {
      while (k[i] < s.t.length && s.t[k[i]] <= T) last[i] = s.c[k[i]++];
      if (last[i] != null) gain += s.p.sh * (last[i] - s.prev) * s.w;
    });
    if (bh) while (bk < bh.t.length && bh.t[bk] <= T) blast = bh.c[bk++];
    return { t: T, r: gain / base, b: bh ? (blast == null ? 0 : blast / bprev - 1) : null };
  });
  const rows = series.map((s) => {
    const end = s.c[s.c.length - 1];
    return { ...s.p, prev: s.prev, end, ret: end / s.prev - 1, kwd: s.p.sh * (end - s.prev) * s.w, from: dayOf(s.t[0]), late: false };
  });
  return { pts, rows, ret: pts[pts.length - 1].r, benchRet: bh ? bh.c[bh.c.length - 1] / bprev - 1 : null };
}

// Change of one price series from its first point in the range to its last (what the chart shows).
export function periodChange(hist, from) {
  if (!hist || !hist.t.length) return null;
  const i = hist.t.findIndex((t) => dayOf(t) >= from);
  if (i < 0) return null;
  const base = hist.c[i], end = hist.c[hist.c.length - 1];
  return { base, end, chg: end - base, pct: base ? end / base - 1 : null };
}
