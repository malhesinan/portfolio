// App state and small helpers shared by every module.

export const S = {
  // Shared with Daily Compass (Supabase table portfolio_records): holdings, fund values + USD→KWD rate, one total per day.
  holdings: [], pf: {}, snaps: {},
  live: {},  // latest quote per Yahoo symbol: { price, prev, currency, at, state, start, end, name, exchange, hi52, lo52 }
  hist: {},  // price history cache per range ("1d", "1y", "5y")
  route: { tab: "overview", id: null },
  sort: "value", range: "1Y", basis: "record", bench: "^GSPC", dRange: "1Y", oRange: "1M", mvDir: "up", perfAll: false,
  hadd: null, editing: false, confirmDel: null, mopen: null, madd: null,
  px: { state: null, at: 0, missing: [] },
  loaded: false, synced: false, mode: "loading", sync: null, err: "", started: false, fresh: false,
};

let renderFn = () => {};
export const setRenderer = (f) => { renderFn = f; };
export const render = () => renderFn();

/* ---------- dates (device time, which is Kuwait time for Meshari) ---------- */
export const pad = (n) => String(n).padStart(2, "0");
export const key = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
export const parse = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
export const today = () => key(new Date());
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const daysTo = (k) => Math.round((parse(k) - parse(today())) / 864e5);
export const fmtDay = (k) => parse(k).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
export const fmtTime = (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
// "14:02" today, "Thu 12:39" this week, "3 Dec" before that
export function when(ms) {
  const d = new Date(ms), k = key(d), n = daysTo(k);
  if (n === 0) return fmtTime(ms);
  if (n > -7 && n < 7) return d.toLocaleDateString("en-GB", { weekday: "short" }) + " " + fmtTime(ms);
  return fmtDay(k);
}

/* ---------- text and numbers ---------- */
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const uid = () => "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MINUS = "−";
export const nf = (n, dp) => n == null || !isFinite(n) ? "—" : (n < 0 ? MINUS : "") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const signed = (n, dp) => n == null || !isFinite(n) ? "—" : (n > 0 ? "+" : "") + nf(Math.abs(n) < 0.5 * 10 ** -dp ? 0 : n, dp);
export const pct = (n, dp = 1) => n == null || !isFinite(n) ? "—" : signed(n * 100, dp) + "%";
export const cls = (n) => n == null || !isFinite(n) || Math.abs(n) < 1e-9 ? "" : n > 0 ? "up" : "down";
export const dpOf = (ccy) => (ccy === "KWD" ? 3 : 2);
