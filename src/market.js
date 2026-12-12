// Prices and price history, from the Supabase Edge Function "market" (Yahoo Finance underneath).
//
// Live quotes refresh every 30 seconds while the app is on screen and a market is open (every 5 minutes otherwise).
// They live in memory and on this device; every 10 minutes they are also saved onto the holdings,
// so Daily Compass, your other devices and the daily history get them without a write every 30 seconds.

import { S, render, today } from "./state.js";
import { put, putMany } from "./store.js";
import { yahooSymbol, num, snapshotDoc, FX_SYMBOL, BENCHES } from "./calc.js";

let sb = null;
export const setClient = (c) => { sb = c; };
export const canFetch = () => !!sb;

async function call(body) {
  const { data, error } = await sb.functions.invoke("market", { body });
  if (error) throw error;
  return data || {};
}

/* ---------- live quotes ---------- */
const LIVE_MS = 30e3, IDLE_MS = 5 * 60e3, SAVE_MS = 10 * 60e3, LIVE_KEY = "pf-live";
let pxBusy = false, savedAt = 0;
try { const v = JSON.parse(localStorage.getItem(LIVE_KEY) || "{}"); S.live = v.live || {}; S.px.at = v.at || 0; } catch {}
const anyOpen = () => Object.values(S.live).some((q) => q.state === "open");

export async function refreshPrices(force) {
  if (!sb || !navigator.onLine || pxBusy || document.visibilityState === "hidden") return;
  const unpriced = S.holdings.some((h) => !S.live[yahooSymbol(h)] && !(S.px.missing || []).includes(h.ticker)); // e.g. just synced or just added
  if (!force && !unpriced && Date.now() - S.px.at < (anyOpen() ? LIVE_MS : IDLE_MS) - 2000) return;
  pxBusy = true;
  if (force || !S.px.at) { S.px.state = "loading"; liveRender(); }
  try {
    const syms = [...new Set([...S.holdings.map(yahooSymbol), FX_SYMBOL, ...BENCHES.map((b) => b[0])])];
    const { quotes = {} } = await call({ quotes: syms });
    const now = Date.now();
    for (const [sym, q] of Object.entries(quotes)) S.live[sym] = { ...q, at: q.time ? q.time * 1000 : now, fetched: now };
    S.px = { state: "ok", at: Date.now(), missing: S.holdings.filter((h) => !quotes[yahooSymbol(h)]).map((h) => h.ticker) };
    try { localStorage.setItem(LIVE_KEY, JSON.stringify({ live: S.live, at: S.px.at })); } catch {}
    persist(force);
    liveRender();
  } catch (e) {
    console.warn("Price update failed:", e);
    S.px.state = e && e.context && e.context.status === 404 ? "missing" : "error"; // 404: the function isn't deployed yet
    liveRender();
  } finally { pxBusy = false; }
}

// Save prices (with the previous close) onto the holdings, the USD→KWD rate, and today's total.
// Every 10 minutes; a holding or rate not yet saved this session is saved straight away.
const seen = new Set();
function persist(force) {
  if (!S.synced) return; // wait until this device has the latest holdings
  const due = force || Date.now() - savedAt >= SAVE_MS, fresh = (q) => q && q.price != null && Date.now() - (q.fetched || 0) < 15 * 60e3;
  const docs = [];
  S.holdings.forEach((h) => {
    const sym = yahooSymbol(h), q = S.live[sym];
    if (!fresh(q) || (!due && seen.has(h.id + sym))) return;
    seen.add(h.id + sym);
    if (num(h.price) === q.price && h.priceAt === q.at && h.day && h.day.prev === q.prev) return;
    const v = { ...h, price: q.price, priceAt: q.at };
    if (q.prev > 0) v.day = { prev: q.prev, at: q.at };
    delete v.id;
    docs.push({ coll: "holdings", id: h.id, data: v });
  });
  const fx = S.live[FX_SYMBOL];
  if (fresh(fx) && (due || !seen.has(FX_SYMBOL)) && fx.price > 0.2 && fx.price < 0.5) {
    seen.add(FX_SYMBOL);
    if (Math.abs(fx.price - (num(S.pf.fx && S.pf.fx.usdkwd) || 0)) >= 0.00005) docs.push({ coll: "pf", id: "fx", data: { usdkwd: +fx.price.toFixed(5), at: Date.now(), auto: true } });
  }
  if (due) savedAt = Date.now();
  putMany(docs);
  if (due || docs.length) snapshot();
}

// One total per day for the history (same record Daily Compass keeps, plus the split by account).
export function snapshot() {
  if (!S.synced) return;
  const v = snapshotDoc(S), old = S.snaps[today()];
  if (!v || (old && old.total === v.total && old.cost === v.cost && old.parts)) return;
  put("snaps", v.date, v);
}

// Redraw for a price tick, unless you're typing in a field.
export function liveRender() {
  const el = document.activeElement;
  if (!(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) render();
}

// After each sync: fetch prices if due, and save what is already here (the sync may have just made it possible).
export function afterSync() {
  refreshPrices();
  if (S.px.at) persist(false);
}

setInterval(() => refreshPrices(), LIVE_MS);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshPrices(); });

/* ---------- price history ---------- */
// "1y" (daily) and "5y" (weekly) are kept on this device for the day; "1d" (5-minute bars) for 2 minutes.
const HIST_KEY = (r) => "pf-hist-" + r;
const inflight = {};

function histStore(range) {
  let st = S.hist[range];
  if (!st) {
    st = { day: "", data: {}, miss: {}, at: {} };
    if (range !== "1d") try { Object.assign(st, JSON.parse(localStorage.getItem(HIST_KEY(range)) || "{}")); } catch {}
    S.hist[range] = st;
  }
  if (range !== "1d" && st.day !== today()) { st.day = today(); st.data = {}; st.miss = {}; }
  return st;
}

// Returns what is already there; fetches what is missing in the background and redraws when it arrives.
export function history(range, syms) {
  const st = histStore(range);
  if (sb && navigator.onLine && Date.now() - (st.failAt || 0) > 60e3) {
    const fresh = (s) => range !== "1d" || Date.now() - (st.at[s] || 0) < 2 * 60e3;
    const need = syms.filter((s) => !(st.data[s] && fresh(s)) && !st.miss[s] && !(inflight[range] || new Set()).has(s));
    if (need.length) load(range, need);
  }
  const out = {};
  syms.forEach((s) => { if (st.data[s]) out[s] = withLive(st.data[s], s, range); });
  return { data: out, loading: !!(inflight[range] && syms.some((s) => inflight[range].has(s))) };
}

async function load(range, syms) {
  const set = inflight[range] || (inflight[range] = new Set());
  syms.forEach((s) => set.add(s));
  try {
    for (let i = 0; i < syms.length; i += 60) {
      const part = syms.slice(i, i + 60);
      const { history: h = {} } = await call({ history: { symbols: part, range } });
      const st = histStore(range);
      part.forEach((s) => { if (h[s] && h[s].t.length) { st.data[s] = h[s]; st.at[s] = Date.now(); } else st.miss[s] = true; });
      if (range !== "1d") try { localStorage.setItem(HIST_KEY(range), JSON.stringify({ day: st.day, data: st.data, miss: st.miss })); } catch {}
    }
  } catch (e) {
    console.warn("History failed:", e);
    histStore(range).failAt = Date.now(); // try again in a minute, not on every redraw
  } finally {
    syms.forEach((s) => set.delete(s));
    liveRender();
  }
}

// End the history on the live price, so charts and today's numbers agree.
function withLive(h, sym, range) {
  const q = S.live[sym];
  if (!q || q.price == null || !h.t.length || range === "1d") return h;
  const at = Math.floor(q.at / 1000), lt = h.t[h.t.length - 1];
  if (at < lt) return h;
  const span = range === "5y" ? 7 * 86400 : 86400;
  const t = h.t.slice(), c = h.c.slice();
  if (at - lt < span) c[c.length - 1] = q.price; else { t.push(at); c.push(q.price); }
  return { ...h, t, c };
}
