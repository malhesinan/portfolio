// Screens. Each returns HTML; app.js puts it on the page and handles the taps.

import { S, esc, nf, signed, pct, cls, dpOf, key, parse, today, fmtDay, fmtTime, when, daysTo } from "./state.js";
import {
  ACCTS, TYPES, BENCHES, FX_SYMBOL, acctOf, typeOf, assets, typeListed, num, yahooSymbol, fxRate, position, acctStats, fundStats, totals,
  rangeStart, recordSeries, benchAlong, heldSeries, periodChange, daySeries,
} from "./calc.js";
import { history, canFetch } from "./market.js";
import { lineChart } from "./chart.js";
import { logo } from "./logo.js";

export const TABS = [
  ["overview", "Overview", '<path d="M3 20h18"/><rect x="5" y="11" width="3" height="6" rx="1"/><rect x="10.5" y="7" width="3" height="10" rx="1"/><rect x="16" y="4" width="3" height="13" rx="1"/>'],
  ["usa", "USA", '<circle cx="12" cy="12" r="9"/><path d="M15 9.2c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .9-3 2.2 0 3 6 1.6 6 4.4 0 1.3-1.3 2.2-3 2.2-1.4 0-2.6-.6-3.1-1.6M12 5.8v1.9M12 16.5v1.7"/>'],
  ["kw", "Kuwait", '<path d="M14 21V2.5M8.5 21v-9.5M5 21h14"/><circle cx="14" cy="11" r="3.2"/><circle cx="14" cy="5.6" r="1.6"/><circle cx="8.5" cy="14.5" r="2"/>'],
  ["portfolio", "Portfolio", '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12.5h18"/>'],
  ["unlisted", "Unlisted", '<path d="M4 21V6.5l8-3.5 8 3.5V21M2 21h20M9.5 21v-5h5v5M8 9.5h.01M12 9.5h.01M16 9.5h.01M8 13h.01M12 13h.01M16 13h.01"/>'],
  ["history", "History", '<path d="M3 20h18M5 16l4-5 3 3 6-8"/><path d="M15 6h3v3"/>'],
];

const money = (n, ccy) => nf(n, dpOf(ccy));
const ccyName = (c) => (c === "USD" ? "USD" : "KWD");
const benchName = (sym) => (BENCHES.find((b) => b[0] === sym) || [sym, sym])[1].replace(/ \(.*\)/, "");
const seg = (k, opts, v, label) => '<div class="seg" role="group" aria-label="' + label + '">' + opts.map(([val, l]) => '<button type="button" data-act="set" data-k="' + k + '" data-v="' + val + '" aria-pressed="' + (String(v) === String(val)) + '">' + l + "</button>").join("") + "</div>";
const dayMs = (d) => parse(d).getTime();
function fmtX(ms, span) {
  const d = new Date(ms);
  if (span < 2 * 864e5) return fmtTime(ms);
  if (span < 120 * 864e5) return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (span < 400 * 864e5) return d.toLocaleDateString("en-GB", { month: "short" });
  return d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}
// decimals an axis step needs: 5 -> 0, 0.25 -> 2, 0.005 -> 3
const decs = (step) => { const t = String(+step.toFixed(10)), i = t.indexOf("."); return i < 0 ? 0 : t.length - i - 1; };
const fmtPctAxis = (v, step) => (v > 1e-12 ? "+" : "") + nf(v * 100, Math.min(2, decs(step * 100))) + "%";
const fmtNumAxis = (dp) => (v, step) => nf(v, Math.min(dp + 1, decs(step)));

/* ---------- markets ---------- */
// The US market is read from the S&P 500 quote, Boursa Kuwait from one of your Kuwait holdings.
export function market(m) {
  let q = null, name = "US market";
  if (m === "us") q = S.live["^GSPC"];
  else {
    name = "Boursa Kuwait";
    const h = S.holdings.find((x) => x.acct === "kw" && S.live[yahooSymbol(x)]);
    q = h ? S.live[yahooSymbol(h)] : null;
  }
  if (!q) return null;
  const now = Date.now() / 1000, open = q.state === "open" && (!q.end || now < q.end);
  let text;
  if (open) text = "Open · closes " + fmtTime(q.end * 1000);
  else if (q.start && q.start > now) text = "Closed · opens " + when(q.start * 1000);
  else text = "Closed · last trade " + when(q.at);
  return { name, open, text, today: open || key(new Date(q.at)) === today(), day: new Date(q.at).toLocaleDateString("en-GB", { weekday: "short" }) };
}
const anyOpen = () => ["us", "kw"].some((m) => (market(m) || {}).open);
const mktChip = (m) => (m ? '<span class="mkt' + (m.open ? " on" : "") + '"><i></i><b>' + m.name + "</b> " + esc(m.text) + "</span>" : "");

export function priceStatus() {
  const st = S.px.state;
  const msg = st === "loading" ? "Updating prices…"
    : st === "missing" ? "Live prices aren't switched on yet: the “market” price function isn't in Supabase. Holdings are valued at their last saved price."
    : st === "error" ? "Couldn't update prices just now. Trying again shortly."
    : S.px.at ? "Prices as of " + fmtTime(S.px.at) + (anyOpen() ? " · refreshing every 30 seconds" : " · markets closed") : "Prices update automatically.";
  let h = '<div class="pxline"><p class="hint">' + msg + '</p><button class="btn ghost sm" data-act="px"' + (st === "loading" ? " disabled" : "") + ">Refresh</button></div>";
  if (S.px.missing && S.px.missing.length) h += '<p class="hint stale">No live price for ' + esc(S.px.missing.join(", ")) + ". Check the ticker: open it and tap Update holding. Until then it is valued at cost.</p>";
  return h;
}

/* ---------- shared bits ---------- */
const ARROW_UP = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10V2.2M2.6 5.4 6 2l3.4 3.4"/></svg>';
const ARROW_DN = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v7.8M2.6 6.6 6 10l3.4-3.4"/></svg>';
const REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/></svg>';
// "↑ +5.2% (1M)" in green, or red going down
export const chg = (r, dp = 1, note = "") => r == null || !isFinite(r) ? '<span class="chg muted">—</span>'
  : '<span class="chg ' + cls(r) + '">' + (cls(r) === "up" ? ARROW_UP : cls(r) === "down" ? ARROW_DN : "") + pct(r, dp) + (note ? " <small>" + note + "</small>" : "") + "</span>";
const pill = (r, dp = 2) => '<span class="pill ' + (cls(r) || "flat") + '">' + pct(r, dp) + "</span>";
// A round badge with the ticker, always in the same of four tints
export function av(ticker, lg) {
  const t = String(ticker || "?").toUpperCase();
  let x = 7;
  for (const c of t) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  const txt = t.length > 4 ? t.slice(0, 3) : t;
  return '<span class="av t' + (x % 4) + (lg ? " lg" : "") + " n" + txt.length + '" aria-hidden="true">' + esc(txt) + "</span>";
}
const tabIcon = (id) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + TABS.find((x) => x[0] === id)[2] + "</svg>";
const COLOUR = { 1: "var(--blue)", 2: "var(--green)", 3: "var(--orange)", 4: "var(--navy)", 5: "var(--blue-2)" };

// Phones: logo, live/closed and refresh at the top of each tab (laptops have the sidebar)
export function brandBar() {
  const open = anyOpen(), busy = S.px.state === "loading";
  return '<div class="brand">' + logo() + "<b>Portfolio</b><span class=\"sp\"></span>" +
    (canFetch() && S.px.at ? '<span class="live' + (open ? " on" : "") + '"><i></i>' + (open ? "Live" : "Markets closed") + "</span>" : "") +
    (canFetch() ? '<button class="iconbtn' + (busy ? " spin" : "") + '" data-act="px" aria-label="Refresh prices"' + (busy ? " disabled" : "") + ">" + REFRESH + "</button>" : "") + "</div>";
}

/* ---------- overview (dashboard) ---------- */
const ORANGES = [["1M", "1M"], ["3M", "3M"], ["YTD", "YTD"], ["1Y", "1Y"], ["All", "All"]];

export function vOverview() {
  const t = totals(S), pl = t.tv - t.tc, hr = new Date().getHours();
  const greet = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
  let h = brandBar() + '<header class="greet"><h1>' + greet + ", Meshari</h1><p class=\"muted\">Here's your portfolio at a glance.</p></header>";
  if (!S.holdings.length && !t.tv) return h + '<div class="empty">Nothing here yet. Open <b>USA</b> or <b>Kuwait</b> to add a position, or <b>Portfolio</b> and <b>Unlisted</b> for statement-valued holdings.</div>' + priceStatus();
  const rec = recordSeries(S.snaps, rangeStart(S.oRange));
  const recNote = "(" + S.oRange + ")";
  h += '<div class="dash">';
  // the four headline cards (laptops and tablets; phones show the first inside the chart card)
  h += '<section class="card kcard k-value a-value"><div class="eyebrow">Portfolio value</div><div class="big2">' + nf(t.tv, 3) + '<span class="ccy">KWD</span></div>' + chg(rec.pts.length > 1 ? rec.ret : null, 2, recNote) + "</section>";
  // value now against what you paid for what you hold now (statement assets: against the amount invested)
  h += '<section class="card kcard a-ret"><div class="eyebrow">Total return</div><div class="big2 ' + cls(pl) + '">' + signed(pl, 3) + '<span class="ccy">KWD</span></div>' + chg(t.tc ? pl / t.tc : null, 1, "(since purchase)") +
    '<span class="hint">On ' + nf(t.tc, 3) + " KWD invested</span></section>";
  h += '<section class="card kcard a-today"><div class="eyebrow">Today\'s change</div><div class="big2 ' + cls(t.day) + '">' + (t.day == null ? "—" : signed(t.day, 3) + '<span class="ccy">KWD</span>') + "</div>" + (t.day == null ? '<span class="hint">Waiting for prices</span>' : chg(t.dayPct, 2)) + "</section>";
  const us = market("us"), kw = S.holdings.some((x) => x.acct === "kw") ? market("kw") : null;
  h += '<section class="card kcard k-mkts a-mkts"><div class="eyebrow">Markets</div>' +
    ([us, kw].filter(Boolean).map((m) => '<div class="mk"><span class="dot' + (m.open ? " on" : "") + '"></span><span><b>' + m.name + "</b><br>" + esc(m.text) + "</span></div>").join("") || '<span class="hint">Waiting for prices</span>') + "</section>";
  h += perfCard(t, rec) + typeTiles(t) + todayByMarket(us, kw) + allocation(t) + movers();
  return h + "</div>" + priceStatus();
}

function perfCard(t, rec) {
  let h = '<section class="card perf hero a-perf"><div class="perf-top"><div><h2 class="pt">Portfolio performance</h2>' +
    '<div class="pv"><div class="eyebrow">Portfolio value</div><div class="big">' + nf(t.tv, 3) + '<span class="ccy">KWD</span></div></div>' +
    (rec.pts.length > 1 ? chg(rec.ret, 2, "(" + S.oRange + ")") : "") + "</div>" + seg("oRange", ORANGES, S.oRange, "Period") + "</div>";
  if (rec.pts.length < 2) return h + '<p class="hint">' + (rec.first ? "Your record starts on " + fmtDay(rec.first) + ". " : "") + "Each day with live prices adds a point; two in this period draw the line.</p></section>";
  const pts = rec.pts.map((p) => ({ x: dayMs(p.d), y: p.v }));
  h += lineChart("ch-perf", {
    series: [{ name: "Value", cls: rec.ret < 0 ? "sneg" : "s1", pts }], area: true, h: 200, label: "Total value over time", fmtY: fmtNumAxis(3), fmtX,
    tip: (x, v) => esc(new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })) + "<b>" + nf(v[0], 3) + " KWD</b>",
  });
  return h + '<p class="hint">Return is time-weighted: money you add doesn\'t count as gain.</p></section>';
}

function typeTiles(t) {
  return '<div class="types a-types">' + t.types.map((x) => '<button class="tile" data-act="tab" data-tab="' + x.id + '">' + tabIcon(x.id) + "<span>" + x.name + "</span><small>" + (x.has ? nf(x.value / 1000, 1) + "k" : "—") + "</small></button>").join("") + "</div>";
}

function todayByMarket(us, kw) {
  let h = '<section class="card a-mkt"><div class="card-h"><h2>Today by market</h2></div><div>';
  [["usa", us], ["kw", kw]].forEach(([tid, m]) => {
    const ty = typeOf(tid), s = typeListed(tid, S);
    if (!s.rows.length) return;
    h += '<button class="mrow" data-act="tab" data-tab="' + tid + '"><span class="av ic">' + tabIcon(tid) + '</span><span class="nm"><b>' + ty.name + "</b><small>" + (m ? esc(m.text) + (m.open || m.today ? "" : " · " + m.day + " session") : "No prices yet") + "</small></span>" +
      '<span class="rt"><b class="' + cls(s.dayChg) + '">' + signed(s.dayChg, dpOf(ty.ccy)) + " " + ty.ccy + "</b>" + pill(s.dayPct) + "</span></button>";
  });
  const sp = S.live["^GSPC"];
  if (sp && sp.prev) h += '<div class="mrow"><span class="av t2">S&amp;P</span><span class="nm"><b>S&amp;P 500</b><small>Index, for comparison</small></span><span class="rt">' + pill(sp.price / sp.prev - 1) + "</span></div>";
  h += "</div>";
  if (assets(S).some((a) => fundStats(a.id, S).val != null)) h += '<p class="hint">Portfolio and Unlisted are valued from statements, so they don\'t move day to day.</p>';
  return h + "</section>";
}

// By type, as a ring, with USA split into stocks and ETFs; each line opens its tab.
const USA_SPLIT = [["us", "USA stocks", 1], ["etf", "USA ETFs", 5]];
function allocation(t) {
  if (!(t.tv > 0)) return "";
  const slices = t.types.flatMap((x) => x.id !== "usa" ? [{ ...x, tab: x.id }]
    : USA_SPLIT.map(([id, name, col]) => { const p = t.parts.find((q) => q.id === id) || {}; return { id, tab: "usa", name, col, value: p.value || 0, has: !!p.has }; }));
  const L = slices.filter((x) => x.has && x.value > 0), R = 62, C = 2 * Math.PI * R, gap = L.length > 1 ? 2.5 : 0;
  let at = 0;
  const arcs = L.map((p) => {
    const len = (p.value / t.tv) * C, a = '<circle cx="75" cy="75" r="' + R + '" fill="none" stroke="' + COLOUR[p.col] + '" stroke-width="16" stroke-dasharray="' + Math.max(0, len - gap).toFixed(2) + " " + (C - Math.max(0, len - gap)).toFixed(2) + '" stroke-dashoffset="' + (-at).toFixed(2) + '"/>';
    at += len; return a;
  }).join("");
  return '<section class="card a-alloc"><div class="card-h"><h2>Allocation</h2><span class="hint">by type · KWD</span></div><div class="donut-wrap">' +
    '<div class="donut" role="img" aria-label="Allocation by type"><svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="' + R + '" fill="none" stroke="var(--line-2)" stroke-width="16"/>' + arcs + '</svg><div class="c"><b>' + nf(t.tv, 0) + "</b><small>KWD total</small></div></div>" +
    '<div class="legend">' + L.map((p) => '<button class="lg" data-act="tab" data-tab="' + p.tab + '"><i class="sw c' + p.col + '"></i><span class="ln">' + esc(p.name) + "<small>" + nf(p.value, 0) + " KWD</small></span><b>" + ((p.value / t.tv) * 100).toFixed(1) + "%</b></button>").join("") + "</div></div>" +
    '<p class="hint">USD at ' + nf(t.fx, 5) + " KWD.</p></section>";
}

function movers() {
  const rows = S.holdings.map((x) => position(x, S)).filter((r) => r.dayPct != null && Math.abs(r.dayPct) > 1e-9);
  let h = '<section class="card a-movers"><div class="card-h"><h2>Top movers today</h2>' + seg("mvDir", [["up", "Gainers"], ["down", "Losers"]], S.mvDir, "Movers") + "</div>";
  if (!rows.length) return h + '<p class="hint">Movers show once prices arrive.</p></section>';
  const L = S.mvDir === "down" ? rows.filter((r) => r.dayPct < 0).sort((a, b) => a.dayPct - b.dayPct) : rows.filter((r) => r.dayPct > 0).sort((a, b) => b.dayPct - a.dayPct);
  if (!L.length) return h + '<p class="hint">' + (S.mvDir === "down" ? "Nothing is down today." : "Nothing is up today.") + "</p></section>";
  h += "<div>" + L.slice(0, 5).map((r) => {
    const q = S.live[yahooSymbol(r)], ccy = acctOf(r.acct).ccy;
    return '<button class="mrow" data-act="detail" data-id="' + esc(r.id) + '">' + av(r.ticker) + '<span class="nm"><b>' + esc(r.ticker) + "</b><small>" + esc(r.name || (q && q.name) || acctOf(r.acct).short) + "</small></span>" +
      '<span class="rt">' + pill(r.dayPct) + "<small>" + signed(r.dayChg, dpOf(ccy)) + " " + ccy + "</small></span></button>";
  }).join("") + "</div>";
  if (L.length > 5) h += '<p class="hint">' + (L.length - 5) + " more " + (S.mvDir === "down" ? "down" : "up") + " today.</p>";
  return h + "</section>";
}

/* ---------- holdings ---------- */
const SORTS = [["value", "Value"], ["day", "Today"], ["gain", "Gain"], ["ticker", "A–Z"]];
const nullsLast = (a, b) => (a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : b - a);
function sorted(rows) {
  const k = S.sort;
  return rows.slice().sort((x, y) => {
    if (k === "ticker") return String(x.ticker).localeCompare(String(y.ticker));
    if (k === "day") return nullsLast(x.dayPct, y.dayPct);
    if (k === "gain") return nullsLast(x.pl != null && x.cost ? x.pl / x.cost : null, y.pl != null && y.cost ? y.pl / y.cost : null);
    return y.value - x.value;
  });
}

export function vType(id) {
  const t = typeOf(id);
  return t.kind ? vAssets(t) : vListed(t);
}

// USA (US stocks + ETFs) and Kuwait
function vListed(ty) {
  const tot = totals(S), s = typeListed(ty.id, S), dp = dpOf(ty.ccy), spl = s.value - s.cost;
  const share = tot.tv ? (tot.types.find((x) => x.id === ty.id).value / tot.tv) : null;
  let h = brandBar() + '<header class="head"><div><h1>' + ty.name + '</h1><div class="eyebrow">' + s.rows.length + " positions · " + ty.ccy + (share != null ? " · " + (share * 100).toFixed(1) + "% of your total" : "") + "</div></div></header>";
  if (s.rows.length) {
    h += '<section class="card hero"><div class="acct-h"><div><div class="eyebrow">Value</div><div class="big">' + nf(s.value, dp) + '<span class="ccy">' + ty.ccy + "</span></div>" + (ty.ccy === "USD" ? '<small class="muted num">≈ ' + nf(s.value * tot.fx, 3) + " KWD</small>" : "") + "</div></div>" +
      '<div class="kpis3"><div class="kpi"><span class="eyebrow">Today</span><span class="v ' + cls(s.dayChg) + '">' + signed(s.dayChg, dp) + "</span>" + chg(s.dayPct, 2) + '</div><div class="kpi"><span class="eyebrow">Total gain</span><span class="v ' + cls(spl) + '">' + signed(spl, dp) + "</span>" + chg(s.cost ? spl / s.cost : null) + '</div><div class="kpi"><span class="eyebrow">Invested</span><span class="v">' + nf(s.cost, dp) + "</span></div></div>" +
      (market(ty.market) ? '<div class="mkts">' + mktChip(market(ty.market)) + "</div>" : "") + "</section>";
    h += '<div class="sortbar"><span class="hint">Sort</span>' + seg("sort", SORTS, S.sort, "Sort holdings") + "</div>";
  }
  ty.accts.forEach((a) => { h += acctCard(acctOf(a), tot, ty.accts.length === 1); });
  if (ty.ccy === "USD") h += fxCard(tot);
  return h + priceStatus();
}

// solo: the only account in its tab (Kuwait), so the tab's summary already says it all
function acctCard(a, t, solo) {
  const s = acctStats(a.id, S), dp = dpOf(a.ccy), spl = s.value - s.cost;
  let h = '<section class="card">' + (solo && s.rows.length ? "" : '<div class="acct-h"><div><div class="eyebrow">' + s.rows.length + " positions</div><h2>" + a.short + '</h2></div><div class="r"><div class="mono">' + nf(s.value, dp) + " " + a.ccy + "</div></div></div>");
  if (s.rows.length) {
    if (!solo) h += '<div class="kv"><span>Today <b class="mono ' + cls(s.dayChg) + '">' + signed(s.dayChg, dp) + " · " + pct(s.dayPct, 2) + '</b></span><span>Total gain <b class="mono ' + cls(spl) + '">' + signed(spl, dp) + " · " + pct(s.cost ? spl / s.cost : null) + "</b></span></div>";
    h += '<div class="hlist"><div class="hrow hh" aria-hidden="true"><span>Holding · price</span><span>Today</span><span>Value · return</span></div>' + sorted(s.rows).map((r) => hrow(r, dp)).join("") + "</div>";
    if (s.unpriced) h += '<p class="hint">' + s.unpriced + " without a price are valued at cost.</p>";
  } else h += '<div class="empty">No holdings yet. Add each ticker with shares and average cost.</div>';
  if (S.hadd === a.id) h += '<div class="formbox">' + holdingForm(a.id, null) + '<div class="actions"><button class="btn ghost" data-act="hcancel">Cancel</button><button class="btn" data-act="hadd" data-acct="' + a.id + '">Save holding</button></div></div>';
  else h += '<div class="actions"><button class="btn ghost" data-act="hnew" data-acct="' + a.id + '">Add a holding</button></div>';
  return h + "</section>";
}

function hrow(r, dp) {
  const stale = r.pxAt && Date.now() - r.pxAt > 7 * 864e5;
  return '<button class="hrow" data-act="detail" data-id="' + esc(r.id) + '">' +
    '<span class="ca">' + av(r.ticker) + "<span><b>" + esc(r.ticker) + '</b><small class="' + (stale ? "stale" : "") + '">' + (r.px == null ? "no live price" : nf(r.px, dp)) + "</small></span></span>" +
    '<span class="cb ' + cls(r.dayPct) + '"><b>' + pct(r.dayPct, 2) + "</b><small>" + signed(r.dayChg, dp) + "</small></span>" +
    '<span class="cc"><b>' + nf(r.value, dp) + '</b><small class="' + cls(r.pl) + '">' + (r.pl == null ? "—" : pct(r.cost ? r.pl / r.cost : null)) + "</small></span></button>";
}

// Holdings are what your broker shows: ticker, shares and average cost. Prices always come from live data.
function holdingForm(a, h) {
  const p = h ? "he-" : "h-", ccy = acctOf(a).ccy;
  return '<div class="frow"><div class="field"><label for="' + p + 'ticker">Ticker</label><input type="text" id="' + p + 'ticker" autocapitalize="characters" autocomplete="off" value="' + esc(h ? h.ticker : "") + '" placeholder="' + (a === "kw" ? "e.g. NBK" : a === "etf" ? "e.g. SPUS" : "e.g. MSFT") + '"></div>' +
    '<div class="field"><label for="' + p + 'name">Company (optional)</label><input type="text" id="' + p + 'name" value="' + esc(h ? h.name : "") + '"></div></div>' +
    '<div class="frow"><div class="field"><label for="' + p + 'shares">Shares held</label><input type="number" inputmode="decimal" id="' + p + 'shares" value="' + esc(h ? h.shares : "") + '"></div>' +
    '<div class="field"><label for="' + p + 'avg">Average cost (' + ccy + ')</label><input type="number" inputmode="decimal" id="' + p + 'avg" value="' + esc(h ? h.avg : "") + '"></div></div>' +
    (h && ccy === "USD" ? '<div class="field"><label for="he-acct">Category</label><select id="he-acct">' + ACCTS.filter((x) => x.ccy === "USD").map((x) => '<option value="' + x.id + '"' + (x.id === a ? " selected" : "") + ">" + esc(x.name) + "</option>").join("") + "</select></div>" : "") +
    '<p class="hint">' + (a === "kw" ? "Average cost in KWD: 845 fils is 0.845. " : "") + "Enter the shares and average cost your broker shows" + (h ? "" : "; a ticker already on the list is updated to these numbers") + ". The price comes from live market data.</p>";
}

// Portfolio (managed portfolios such as Gatehouse) and Unlisted (Arabi Holding and others): valued from statements.
const KIND_TEXT = {
  portfolio: { add: "Add a portfolio", ph: "e.g. Gatehouse Income Fund", empty: "Managed portfolios and funds you hold, valued from their statements." },
  unlisted: { add: "Add an unlisted holding", ph: "e.g. Family company shares", empty: "Shares in companies that don't trade on an exchange, valued from statements or your own estimate." },
};

function vAssets(ty) {
  const tot = totals(S), tt = tot.types.find((x) => x.id === ty.id), L = assets(S, ty.kind), pl = tt.value - tt.cost;
  const priced = L.filter((a) => { const f = fundStats(a.id, S); return f.inv != null || f.val != null; });
  let h = brandBar() + '<header class="head"><div><h1>' + ty.name + '</h1><div class="eyebrow">' + L.length + (L.length === 1 ? " holding" : " holdings") + " · valued from statements" + (tot.tv && tt.value ? " · " + ((tt.value / tot.tv) * 100).toFixed(1) + "% of your total" : "") + "</div></div></header>";
  if (priced.length) {
    h += '<section class="card hero"><div><div class="eyebrow">Value</div><div class="big">' + nf(tt.value, 3) + '<span class="ccy">KWD</span></div></div>' +
      '<div class="kpis3"><div class="kpi"><span class="eyebrow">Invested</span><span class="v">' + nf(tt.cost, 3) + '</span></div><div class="kpi"><span class="eyebrow">Gain</span><span class="v ' + cls(pl) + '">' + signed(pl, 3) + "</span>" + chg(tt.cost ? pl / tt.cost : null) + "</div><div></div></div></section>";
  }
  L.forEach((a) => { h += assetCard(a); });
  if (S.madd === ty.kind) h += '<section class="card"><h2>' + KIND_TEXT[ty.kind].add + "</h2>" + assetForm(null, ty.kind) + '<div class="actions"><button class="btn ghost" data-act="mcancel">Cancel</button><button class="btn" data-act="madd" data-kind="' + ty.kind + '">Save</button></div></section>';
  else h += '<div class="actions"><button class="btn ghost" data-act="mnew" data-kind="' + ty.kind + '">' + KIND_TEXT[ty.kind].add + "</button></div>";
  h += '<p class="hint">' + KIND_TEXT[ty.kind].empty + " Daily Compass counts them too.</p>";
  return h;
}

function assetForm(a, kind) {
  const f = a ? S.pf[a.id] || {} : {}, ccy = f.ccy || "KWD";
  return (a && a.builtin ? "" : '<div class="field"><label for="f-name">Name</label><input type="text" id="f-name" value="' + esc(a ? a.name : "") + '" placeholder="' + esc(KIND_TEXT[kind].ph) + '"></div>') +
    '<div class="frow"><div class="field"><label for="f-inv">Amount invested</label><input type="number" inputmode="decimal" id="f-inv" value="' + esc(f.invested ?? "") + '"></div><div class="field"><label for="f-val">Current value</label><input type="number" inputmode="decimal" id="f-val" value="' + esc(f.value ?? "") + '"></div></div>' +
    '<div class="frow"><div class="field"><label for="f-units">Units or shares (optional)</label><input type="number" inputmode="decimal" id="f-units" value="' + esc(f.units ?? "") + '"></div><div class="field"><label for="f-asof">Value as of</label><input type="date" id="f-asof" value="' + esc(f.asOf || today()) + '"></div></div>' +
    '<div class="field"><label>Currency</label><div class="seg" role="group" aria-label="Currency">' + ["KWD", "USD"].map((c) => '<button type="button" data-act="seg" data-name="f-ccy" data-val="' + c + '" aria-pressed="' + (ccy === c) + '">' + c + "</button>").join("") + "</div></div>" +
    '<div class="field"><label for="f-note">Notes</label><input type="text" id="f-note" value="' + esc(f.note || "") + '"></div>';
}

function assetCard(a) {
  const s = fundStats(a.id, S), f = s.f, dp = dpOf(s.ccy), open = S.mopen === a.id;
  let h = '<section class="card"><div class="acct-h"><div><div class="eyebrow">' + s.ccy + (f.asOf ? " · as of " + fmtDay(f.asOf) : "") + "</div><h2>" + esc(a.name) + '</h2></div><button class="btn ghost sm" data-act="mopen" data-id="' + a.id + '">' + (open ? "Close" : "Update") + "</button></div>";
  if (open) {
    h += assetForm(a, a.kind) + '<div class="actions">' + (a.builtin ? "" : '<button class="btn danger" data-act="mdel" data-id="' + a.id + '">' + (S.confirmDel === a.id ? "Tap again to remove" : "Remove") + "</button>") + '<button class="btn" data-act="msave" data-id="' + a.id + '">Save</button></div>';
  } else if (s.inv == null && s.val == null) h += '<div class="empty">Tap Update to enter what you invested and the latest statement value.</div>';
  else {
    const u = num(f.units);
    h += '<div class="fund-grid"><div class="kpi"><span class="eyebrow">Invested</span><span class="v">' + nf(s.inv, dp) + '</span></div><div class="kpi"><span class="eyebrow">Value</span><span class="v">' + nf(s.val, dp) + '</span></div><div class="kpi"><span class="eyebrow">Gain</span><span class="v ' + cls(s.pl) + '">' + signed(s.pl, dp) + '</span></div><div class="kpi"><span class="eyebrow">Return</span><span class="v ' + cls(s.pl) + '">' + pct(s.inv && s.pl != null ? s.pl / s.inv : null) + "</span></div>" +
      (u ? '<div class="kpi"><span class="eyebrow">Units</span><span class="v">' + nf(u, u % 1 ? 3 : 0) + '</span></div><div class="kpi"><span class="eyebrow">Value per unit</span><span class="v">' + nf(s.val != null ? s.val / u : null, 4) + "</span></div>" : "") + "</div>";
    if (f.note) h += '<p class="hint">' + esc(f.note) + "</p>";
    if (f.asOf && daysTo(f.asOf) < -35) h += '<p class="hint stale">Value is over a month old. Update from your latest statement.</p>';
  }
  return h + "</section>";
}

function fxCard(t) {
  const q = S.live[FX_SYMBOL], saved = S.pf.fx, live = q && q.price > 0.2 && q.price < 0.5;
  return '<section class="card slim"><div><div class="eyebrow">Exchange rate</div><h2>1 USD = <span class="mono">' + nf(t.fx, 5) + "</span> KWD</h2></div>" +
    '<p class="hint">' + (live ? "Live USD/KWD rate (" + when(q.at) + "). Daily Compass uses the same rate."
      : saved ? "Waiting for the live rate; using the last one saved (" + (saved.at ? when(saved.at) : "earlier") + ")." : "Waiting for the live rate; using 0.307 until it arrives.") + "</p></section>";
}

/* ---------- history ---------- */
const RANGES = [["1D", "1D"], ["1M", "1M"], ["3M", "3M"], ["YTD", "YTD"], ["1Y", "1Y"], ["All", "All"]];

export function vHistory() {
  let h = brandBar() + '<header class="head"><div><h1>History</h1><div class="eyebrow">Performance against the market</div></div></header>';
  // 1D is always today's holdings through the day: the daily record has one total per day, so it has no line within a day
  const day = S.range === "1D";
  h += '<div class="ctrls">' + seg("range", RANGES, S.range, "Period") + (day ? "" : seg("basis", [["record", "Your record"], ["held", "Today's holdings"]], S.basis, "Basis")) + "</div>";
  if (day) return h + dayView();
  const from = rangeStart(S.range);
  h += S.basis === "record" ? recordView(from) : heldView(from);
  return h;
}

const fmtDate = (x) => new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// o: { tipX(x), axisX(x, span), dp (decimals of the %s), vlines: [x] }
function compareCard(id, pts, bench, ret, benchRet, note, o = {}) {
  const dp = o.dp ?? 1, tipX = o.tipX || fmtDate;
  const diff = ret != null && benchRet != null ? +((ret - benchRet) * 100).toFixed(dp) : null; // in points, coloured as shown
  let h = '<section class="card hero"><div class="kpis3"><div class="kpi"><span class="eyebrow">Portfolio</span><span class="v ' + cls(ret) + '">' + pct(ret, dp) + '</span></div>' +
    '<div class="kpi"><span class="eyebrow">' + esc(benchName(S.bench)) + '</span><span class="v ' + cls(benchRet) + '">' + pct(benchRet, dp) + "</span></div>" +
    '<div class="kpi"><span class="eyebrow">Difference</span><span class="v ' + cls(diff) + '">' + (diff == null ? "—" : signed(diff, dp) + " pts") + "</span></div></div>";
  const series = [{ name: "Portfolio", cls: ret != null && ret < 0 ? "sneg" : "s1", pts }];
  if (bench) series.push({ name: benchName(S.bench), cls: "s2", pts: bench });
  h += lineChart(id, {
    series, area: true, label: "Portfolio return against " + benchName(S.bench), fmtY: fmtPctAxis, fmtX: o.axisX || fmtX, refs: [{ y: 0, cls: "zero" }], vlines: o.vlines,
    tip: (x, v) => esc(tipX(x)) + '<b>Portfolio ' + pct(v[0], dp) + "</b>" + (v.length > 1 ? "<b class=\"t2\">" + esc(benchName(S.bench)) + " " + pct(v[1], dp) + "</b>" : ""),
  });
  h += '<div class="lgd"><span><i class="s1"></i>Portfolio</span><span><i class="s2"></i>' + seg("bench", BENCHES.map(([s, n]) => [s, n.replace(/ \(.*\)/, "")]), S.bench, "Compare with") + "</span></div>";
  if (note) h += '<p class="hint">' + note + "</p>";
  return h + "</section>";
}

function recordView(from) {
  const rec = recordSeries(S.snaps, from);
  if (rec.pts.length < 2) {
    return '<section class="card"><h2>Not enough record yet</h2><p class="hint">' +
      (rec.first ? "Your record starts on " + fmtDay(rec.first) + ". " : "") +
      "Each day the app or Daily Compass has prices, that day's total is saved. Two days in this period draw the line.</p>" +
      '<div class="actions"><button class="btn ghost" data-act="set" data-k="basis" data-v="held">See today\'s holdings instead</button></div></section>' + periodList(from);
  }
  const first = rec.pts[0].d, hr = first >= rangeStart("1Y") ? "1y" : "5y";
  const { data } = history(hr, [S.bench]);
  const days = rec.pts.map((p) => p.d), b = benchAlong(data[S.bench], days);
  const pts = rec.pts.map((p) => ({ x: dayMs(p.d), y: p.r }));
  const bench = b ? b.map((y, i) => ({ x: pts[i].x, y })) : null;
  const late = S.range !== "All" && rec.first > from;
  let note = "Time-weighted: money you add or take out is not counted as gain. Fund values move on the day you update them.";
  if (late) note = "Your record starts on " + fmtDay(rec.first) + ", so this covers " + (-daysTo(rec.first)) + " days. " + note;
  let h = compareCard("ch-rec", pts, bench, rec.ret, b ? b[b.length - 1] : null, note);

  // Value and money in
  const vpts = rec.pts.map((p) => ({ x: dayMs(p.d), y: p.v })), cpts = rec.pts.filter((p) => p.c != null).map((p) => ({ x: dayMs(p.d), y: p.c }));
  const gainChg = rec.flows != null ? rec.valueChg - rec.flows : null;
  h += '<section class="card"><div class="acct-h"><h2>Value and money in</h2><span class="hint">KWD</span></div>' +
    '<div class="kpis3"><div class="kpi"><span class="eyebrow">Change</span><span class="v ' + cls(rec.valueChg) + '">' + signed(rec.valueChg, 3) + '</span></div><div class="kpi"><span class="eyebrow">Money added</span><span class="v">' + signed(rec.flows, 3) + '</span></div><div class="kpi"><span class="eyebrow">Market gain</span><span class="v ' + cls(gainChg) + '">' + signed(gainChg, 3) + "</span></div></div>" +
    lineChart("ch-val", {
      series: [{ name: "Value", cls: "s1", pts: vpts }, { name: "Cost", cls: "s3", pts: cpts }], area: true, label: "Total value and cost over time", fmtY: fmtNumAxis(3), fmtX,
      tip: (x, v) => esc(new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })) + "<b>Value " + nf(v[0], 3) + "</b>" + (v.length > 1 ? '<b class="t3">Cost ' + nf(v[1], 3) + "</b>" : ""),
    }) + '<div class="lgd"><span><i class="s1"></i>Total value</span><span><i class="s3"></i>Cost (money in)</span></div></section>';
  return h + periodList(from);
}

function heldPositions() {
  return S.holdings.map((x) => position(x, S)).filter((r) => r.sh > 0)
    .map((r) => ({ id: r.id, ticker: r.ticker, sym: yahooSymbol(r), sh: r.sh, ccy: acctOf(r.acct).ccy, acct: r.acct, prev: r.prev, px: r.px, pxAt: r.pxAt }));
}
function heldData(range) {
  const pos = heldPositions(), hr = range === "All" ? "5y" : "1y";
  const res = history(hr, [...new Set([...pos.map((p) => p.sym), S.bench])]);
  return { pos, ...res };
}

function heldView(from) {
  const { pos, data, loading } = heldData(S.range);
  const hs = heldSeries(pos, data, fxRate(S), from);
  if (hs.pts.length < 2) return '<section class="card"><p class="hint">' + (loading ? "Loading price history…" : "No price history for your holdings yet.") + "</p></section>";
  const pts = hs.pts.map((p) => ({ x: dayMs(p.d), y: p.r }));
  const b = benchAlong(data[S.bench], hs.pts.map((p) => p.d));
  const bench = b ? b.map((y, i) => ({ x: pts[i].x, y })) : null;
  const left = pos.filter((p) => !data[p.sym]).map((p) => p.ticker);
  const note = "The shares you hold today, priced back over the period as if you held them throughout. Portfolio and Unlisted have no daily prices, so they're left out." + (left.length ? " No history for " + esc(left.join(", ")) + "." : "");
  return compareCard("ch-held", pts, bench, hs.ret, b ? b[b.length - 1] : null, note) + periodList(from, hs);
}

// 1D: the latest session of each market (5-minute prices), the shares you hold now against each previous close.
// Same numbers as Today's change on the Overview; Kuwait trades in the morning and the US in the evening, Kuwait time.
function dayView() {
  const pos = heldPositions(), q = S.live[S.bench];
  const { data, loading } = history("1d", [...new Set([...pos.map((p) => p.sym), S.bench])]);
  const ds = daySeries(pos, data, fxRate(S), { sym: S.bench, prev: q && q.prev, px: q && q.price, pxAt: q && q.at });
  if (ds.pts.length < 2) return '<section class="card"><p class="hint">' + (loading ? "Loading today's prices…" : "No prices through the day for your holdings yet.") + "</p></section>";
  // Trading time: one step per 5-minute price, so the hours between sessions (Kuwait morning, US evening, weekends)
  // are skipped; a dashed line marks each jump.
  const ms = ds.pts.map((p) => p.t * 1000), real = (x) => ms[Math.max(0, Math.min(ms.length - 1, Math.round(x)))];
  const pts = ds.pts.map((p, i) => ({ x: i, y: p.r }));
  const bench = ds.benchRet != null ? ds.pts.map((p, i) => ({ x: i, y: p.b })) : null;
  const vlines = [];
  for (let i = 1; i < ms.length; i++) if (ms[i] - ms[i - 1] > 30 * 60e3) vlines.push(i - 0.5);
  // across two days (e.g. Boursa Kuwait on Thursday, the US on Friday) the axis shows the weekday too
  const twoDays = key(new Date(ms[0])) !== key(new Date(ms[ms.length - 1]));
  const axisX = (x) => (twoDays ? new Date(real(x)).toLocaleDateString("en-GB", { weekday: "short" }) + " " : "") + fmtTime(real(x));
  const tipX = (x) => new Date(real(x)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + ", " + fmtTime(real(x));
  const sess = [["kw", "Boursa Kuwait"], ["us", "US"]].map(([m, name]) => {
    const d = ds.rows.filter((r) => acctOf(r.acct).market === m).map((r) => r.from).sort().pop();
    return d ? [d, name + " " + parse(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })] : null;
  }).filter(Boolean).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[1]);
  const left = loading ? [] : pos.filter((p) => !data[p.sym]).map((p) => p.ticker);
  const note = "Latest session: " + sess.join(" · ") + " (Kuwait time; the hours between sessions are skipped). The shares you hold now against each one's previous close: the same KWD as Today's change on the Overview. The % is on listed holdings only, since Portfolio and Unlisted don't move day to day." +
    (left.length ? " No prices through the day for " + esc(left.join(", ")) + "." : "");
  return compareCard("ch-day", pts, bench, ds.ret, ds.benchRet, note, { tipX, axisX, dp: 2, vlines }) + periodList(null, ds, 2);
}

// Each holding over the period: price change and what it added, in KWD.
function periodList(from, hs, dp = 1) {
  if (!canFetch()) return "";
  if (!hs) {
    const { pos, data } = heldData(S.range);
    hs = heldSeries(pos, data, fxRate(S), from);
  }
  if (!hs.rows.length) return "";
  const rows = hs.rows.slice().sort((a, b) => b.kwd - a.kwd), total = rows.reduce((s, r) => s + r.kwd, 0);
  const show = S.perfAll ? rows : rows.length > 8 ? [...rows.slice(0, 5), null, ...rows.slice(-3)] : rows;
  let h = '<section class="card"><div class="acct-h"><h2>Holdings over this period</h2><span class="hint">by KWD added</span></div><div class="plist">';
  show.forEach((r) => {
    if (!r) { h += '<div class="pgap">…</div>'; return; }
    h += '<button class="prow" data-act="detail" data-id="' + esc(r.id) + '"><b>' + av(r.ticker) + esc(r.ticker) + (r.late ? ' <small class="muted">since ' + fmtDay(r.from) + "</small>" : "") + '</b><span class="mono ' + cls(r.ret) + '">' + pct(r.ret, dp) + '</span><span class="mono ' + cls(r.kwd) + '">' + signed(r.kwd, 3) + "</span></button>";
  });
  h += '</div><div class="ptot"><span>All listed holdings</span><span class="mono ' + cls(total) + '">' + signed(total, 3) + " KWD</span></div>";
  if (rows.length > 8) h += '<button class="linkbtn" data-act="toggle" data-k="perfAll">' + (S.perfAll ? "Show fewer" : "Show all " + rows.length) + "</button>";
  return h + "</section>";
}

/* ---------- one holding ---------- */
const DRANGES = [["1D", "1D"], ["1M", "1M"], ["3M", "3M"], ["YTD", "YTD"], ["1Y", "1Y"], ["5Y", "5Y"]];

export function vDetail(id) {
  const back = '<button class="back" data-act="back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>Back</button>';
  const h0 = S.holdings.find((x) => x.id === id);
  if (!h0) return back + '<div class="empty">' + (S.loaded ? "This holding isn't in your portfolio any more." : "Loading…") + "</div>";
  const a = acctOf(h0.acct), r = position(h0, S), dp = dpOf(a.ccy), t = totals(S), s = acctStats(a.id, S), sym = yahooSymbol(h0), q = S.live[sym];
  const m = market(a.market === "kw" ? "kw" : "us");
  let h = back + '<header class="dhead">' + av(h0.ticker, true) + "<div><h1>" + esc(h0.ticker) + '</h1><div class="eyebrow">' + esc(r.name || (q && q.name) || "") + (r.name || (q && q.name) ? " · " : "") + esc(a.short) + (q && q.exchange ? " · " + esc(q.exchange) : "") + "</div></div></header>";
  h += '<section class="card hero pricebox"><div class="big">' + (r.px == null ? "—" : nf(r.px, dp)) + '<span class="ccy">' + a.ccy + "</span></div>" +
    (r.dayPct != null ? '<div><span class="chg ' + cls(r.dayPct) + '">' + signed(r.px - r.prev, dp) + "</span> " + pill(r.dayPct) + ' <span class="hint">' + (m && !m.today ? m.day + " session" : "today") + "</span></div>" : "") +
    '<div class="hint">' + (r.pxAt ? "Live price as of " + when(r.pxAt) : "No live price yet") + (m ? " · " + esc(m.name) + " " + esc(m.text.charAt(0).toLowerCase() + m.text.slice(1)) : "") + "</div></section>";

  h += priceChart(h0, r, sym, a, dp);
  h += rangeBar(r, q, dp, sym);

  const w = s.value ? r.value / s.value : null, wt = t.tv ? (a.ccy === "USD" ? r.value * t.fx : r.value) / t.tv : null;
  h += '<section class="card"><h2>Your position</h2><dl class="hstats">' +
    stat("Shares", nf(r.sh, r.sh % 1 ? 4 : 0)) + stat("Average cost", nf(r.avg, dp)) + stat("Cost basis", nf(r.cost, dp)) +
    stat("Market value", nf(r.value, dp) + (a.ccy === "USD" ? "<small>≈ " + nf(r.value * t.fx, 3) + " KWD</small>" : "")) +
    stat("Total gain", '<span class="' + cls(r.pl) + '">' + signed(r.pl, dp) + "<small>" + pct(r.cost && r.pl != null ? r.pl / r.cost : null) + "</small></span>") +
    stat("Today", '<span class="' + cls(r.dayChg) + '">' + signed(r.dayChg, dp) + "<small>" + pct(r.dayPct, 2) + "</small></span>") +
    stat("Weight in " + a.short, w == null ? "—" : (w * 100).toFixed(1) + "%") + stat("Weight overall", wt == null ? "—" : (wt * 100).toFixed(1) + "%") +
    "</dl>";
  if (S.editing) {
    h += '<div class="formbox"><h4>Update holding</h4>' + holdingForm(a.id, h0) + '<div class="actions"><button class="btn danger" data-act="hdel" data-id="' + esc(id) + '">' + (S.confirmDel === id ? "Tap again to remove" : "Remove") + '</button><button class="btn ghost" data-act="toggle" data-k="editing">Cancel</button><button class="btn" data-act="hsave" data-id="' + esc(id) + '">Save</button></div>' +
      '<p class="hint">Sold everything? Remove it.</p></div>';
  } else {
    h += '<div class="actions"><button class="btn ghost" data-act="toggle" data-k="editing">Update holding</button></div>';
  }
  return h + "</section>";
}
const stat = (k, v) => "<div><dt>" + k + "</dt><dd>" + v + "</dd></div>";

function priceChart(h0, r, sym, a, dp) {
  let h = '<section class="card"><div class="card-h">' + seg("dRange", DRANGES, S.dRange, "Chart period");
  const hr = S.dRange === "1D" ? "1d" : S.dRange === "5Y" ? "5y" : "1y";
  const { data, loading } = history(hr, [sym]);
  const hist = data[sym];
  const from = S.dRange === "1D" ? "0000-00-00" : rangeStart(S.dRange);
  let pts = [];
  if (hist) hist.t.forEach((t, i) => { if (S.dRange === "1D" || key(new Date(t * 1000)) >= from) pts.push({ x: t * 1000, y: hist.c[i] }); });
  if (pts.length < 2) return h + '</div><p class="hint">' + (loading ? "Loading chart…" : "No price history for " + esc(sym) + ".") + "</p></section>";
  const chg = S.dRange === "1D" && hist.prev ? { chg: pts[pts.length - 1].y - hist.prev, pct: pts[pts.length - 1].y / hist.prev - 1 } : periodChange({ t: pts.map((p) => p.x / 1000), c: pts.map((p) => p.y) }, "0000-00-00");
  const chg0 = chg;
  h += '<div class="chg ' + cls(chg && chg.chg) + '">' + (chg ? signed(chg.chg, dp) + " · " + pct(chg.pct) : "") + "</div></div>";
  const refs = S.dRange === "1D"
    ? (hist.prev ? [{ y: hist.prev, label: "Prev close " + nf(hist.prev, dp), cls: "prev", fit: true }] : [])
    : (r.avg > 0 ? [{ y: r.avg, label: "Your avg cost " + nf(r.avg, dp), cls: "cost", fit: true }] : []);
  h += lineChart("ch-px", {
    series: [{ name: sym, cls: chg0 && chg0.chg < 0 ? "sneg" : "s1", pts }], area: true, refs, label: sym + " price", fmtY: fmtNumAxis(dp), fmtX,
    tip: (x, v) => esc(S.dRange === "1D" ? fmtTime(x) : new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })) + "<b>" + nf(v[0], dp) + " " + a.ccy + "</b>" + (r.avg > 0 && S.dRange !== "1D" ? '<span class="' + cls(v[0] - r.avg) + '">' + pct(v[0] / r.avg - 1) + " vs your cost</span>" : ""),
  });
  return h + "</section>";
}

// Where the price sits in its 52-week range, with your average cost marked.
function rangeBar(r, q, dp, sym) {
  let lo = q && q.lo52, hi = q && q.hi52;
  if (!(lo > 0 && hi > lo)) {
    const st = S.hist["1y"], hst = st && st.data[sym];
    if (hst && hst.c.length) { lo = Math.min(...hst.c); hi = Math.max(...hst.c); }
  }
  if (!(lo > 0 && hi > lo) || r.px == null) return "";
  const P = (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  const fromHi = r.px / hi - 1;
  return '<section class="card"><div class="acct-h"><h2>52-week range</h2><span class="mono ' + cls(fromHi) + '">' + (fromHi > -0.0005 ? "at the high" : pct(fromHi) + " from high") + "</span></div>" +
    '<div class="rbar"><i class="fill" style="width:' + P(r.px) + '%"></i><b class="px" style="left:' + P(r.px) + '%" title="Price"></b>' + (r.avg > 0 ? '<b class="cost" style="left:' + P(r.avg) + '%" title="Your average cost"></b>' : "") + "</div>" +
    '<div class="rlab mono"><span>' + nf(lo, dp) + "</span><span>" + nf(hi, dp) + "</span></div>" +
    '<div class="lgd"><span><i class="dotpx"></i>Price ' + nf(r.px, dp) + "</span>" + (r.avg > 0 ? '<span><i class="dotcost"></i>Your avg cost ' + nf(r.avg, dp) + (r.avg < lo || r.avg > hi ? " (outside the range)" : "") + "</span>" : "") + "</div></section>";
}

/* ---------- footer ---------- */
const SYNC_LABEL = { synced: "Synced", syncing: "Syncing…", offline: "Offline", error: "Sync error" };
export function footer() {
  const st = '<span class="sync-dot s-' + (S.sync || "syncing") + '"></span>' + SYNC_LABEL[S.sync || "syncing"];
  return '<footer class="foot"><span>' + st + '</span><button class="linkbtn" data-act="export">Export backup</button>' +
    '<button class="linkbtn" data-act="devices">Devices</button><button class="linkbtn" data-act="signout">Sign out this device</button></footer>';
}

// Supabase can't be reached at start: nothing is kept on this device, so there is nothing to show.
export function vOffline() {
  return '<header class="head"><div>' + logo("logo logo-lg") + '<h1 style="margin-top:14px">Can’t reach your data</h1></div></header>' +
    '<section class="card"><p class="muted" style="margin:0">Check your connection and try again. Nothing is kept on this device.</p>' +
    '<div class="actions"><button class="btn" data-act="reload">Try again</button></div></section>';
}
