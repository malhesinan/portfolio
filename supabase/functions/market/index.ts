// Supabase Edge Function "market" (project "Meshari Applications"), used by the Portfolio app.
// Prices come from Yahoo Finance (free, no key, unofficial; US quotes are near real time, Boursa Kuwait about 15 minutes delayed).
// Daily Compass keeps using the "quotes" function; this one does not change it.
//
// Request (POST, both parts optional):
//   { "quotes":  ["MSFT", "NBK.KW", "KWD=X", "^GSPC"],
//     "history": { "symbols": ["MSFT", "^GSPC"], "range": "1y" } }
//
// Response:
//   { "quotes":  { "MSFT": { price, prev, currency, time, state, start, end, name, exchange, hi52, lo52 } },
//     "history": { "MSFT": { currency, prev, t: [unix seconds], c: [closes] } } }
//
// prev     = previous session's close, so today's move is price - prev
// state    = "open" or "closed" (regular session only)
// start/end = the current or next regular session, unix seconds
// Kuwait prices arrive from Yahoo in fils (currency "KWF"); they are converted to KWD here.
// Access: verify_jwt is on (a signed-in user's token is required), and the device must still be trusted
// (public.meshari_session_active()), so a signed-out device loses access at once. Same check as "quotes".

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// range asked for -> Yahoo range and bar size
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function publishableKey(req: Request): string {
  const sent = req.headers.get("apikey");
  if (sent) return sent;
  try {
    return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default ?? "";
  } catch {
    return "";
  }
}

// true only for a signed-in user on a device that hasn't been signed out
async function trustedDevice(req: Request): Promise<boolean> {
  const auth = req.headers.get("authorization");
  if (!auth) return false;
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/meshari_session_active`, {
    method: "POST",
    headers: { apikey: publishableKey(req), authorization: auth, "content-type": "application/json" },
    body: "{}",
  });
  return res.ok && (await res.json()) === true;
}

const RANGES: Record<string, [string, string]> = {
  "1d": ["1d", "5m"],
  "1mo": ["1mo", "1d"],
  "3mo": ["3mo", "1d"],
  "ytd": ["ytd", "1d"],
  "1y": ["1y", "1d"],
  "5y": ["5y", "1wk"],
};

const SYMBOL = /^[A-Za-z0-9.=^&-]{1,20}$/;

async function chart(symbol: string, range: string, interval: string) {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false`;
  for (const host of ["query1", "query2"]) {
    try {
      const res = await fetch(`https://${host}.finance.yahoo.com${path}`, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!res.ok) continue;
      const r = (await res.json())?.chart?.result?.[0];
      if (r?.meta) return r;
    } catch {
      // try the other host
    }
  }
  return null;
}

// fils -> KWD
function unit(currency: string | undefined) {
  return currency === "KWF" ? { div: 1000, currency: "KWD" } : { div: 1, currency: currency ?? "" };
}
const scaled = (v: unknown, div: number) => (typeof v === "number" && isFinite(v) ? +(v / div).toFixed(6) : null);

async function quote(symbol: string) {
  const r = await chart(symbol, "1d", "1d");
  const m = r?.meta;
  if (!m || typeof m.regularMarketPrice !== "number") return null;
  const { div, currency } = unit(m.currency);
  const reg = m.currentTradingPeriod?.regular;
  const now = Date.now() / 1000;
  let state = "closed";
  if (reg && now >= reg.start && now < reg.end) {
    // A market holiday still shows its usual hours but has no trades.
    state = m.regularMarketTime >= reg.start || now - reg.start < 1800 ? "open" : "closed";
  }
  return {
    price: scaled(m.regularMarketPrice, div),
    prev: scaled(m.previousClose ?? m.chartPreviousClose, div),
    currency,
    time: m.regularMarketTime ?? null,
    state,
    start: reg?.start ?? null,
    end: reg?.end ?? null,
    name: m.shortName ?? m.longName ?? null,
    exchange: m.fullExchangeName ?? m.exchangeName ?? null,
    hi52: scaled(m.fiftyTwoWeekHigh, div),
    lo52: scaled(m.fiftyTwoWeekLow, div),
  };
}

async function history(symbol: string, range: string) {
  const [yr, iv] = RANGES[range] ?? RANGES["1y"];
  const r = await chart(symbol, yr, iv);
  if (!r) return null;
  const { div, currency } = unit(r.meta.currency);
  const ts: number[] = r.timestamp ?? [];
  const closes: (number | null)[] = r.indicators?.quote?.[0]?.close ?? [];
  const t: number[] = [], c: number[] = [];
  ts.forEach((x, i) => {
    const v = closes[i];
    if (typeof v === "number" && isFinite(v)) { t.push(x); c.push(+(v / div).toFixed(6)); }
  });
  // The latest bar can lag the live price: within the same bar use the live price, after it add a point.
  const live = scaled(r.meta.regularMarketPrice, div), at = r.meta.regularMarketTime;
  const span = iv === "5m" ? 300 : iv === "1d" ? 86400 : 7 * 86400;
  if (live != null && at && (!t.length || at >= t[t.length - 1])) {
    if (t.length && at - t[t.length - 1] < span) c[c.length - 1] = live;
    else { t.push(at); c.push(live); }
  }
  return { currency, prev: scaled(r.meta.chartPreviousClose, div), t, c };
}

// Run fn over items a few at a time, to stay polite to Yahoo.
async function each<T>(items: string[], n: number, fn: (s: string) => Promise<T | null>) {
  const out: Record<string, T> = {};
  for (let i = 0; i < items.length; i += n) {
    await Promise.all(items.slice(i, i + n).map(async (s) => {
      try {
        const v = await fn(s);
        if (v) out[s] = v;
      } catch {
        // skip this symbol; the app keeps its last known price
      }
    }));
  }
  return out;
}

const clean = (list: unknown, max: number) =>
  [...new Set<string>((Array.isArray(list) ? list : []).map(String))].filter((s) => SYMBOL.test(s)).slice(0, max);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!(await trustedDevice(req).catch(() => false))) return json({ error: "Not signed in on a trusted device" }, 401);
  const body = await req.json().catch(() => ({}));
  const out: Record<string, unknown> = {};

  const q = clean(body.quotes, 100);
  if (q.length) out.quotes = await each(q, 6, quote);

  const h = body.history;
  if (h && typeof h === "object") {
    const range = RANGES[h.range] ? h.range : "1y";
    out.history = await each(clean(h.symbols, 60), 6, (s) => history(s, range));
  }
  return json(out);
});
