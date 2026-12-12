// Runs the "market" Edge Function against made-up Yahoo responses (same shape as Yahoo's chart API).
// Run: deno test --allow-all tests/market_fn_test.ts
import nodeAssert from "node:assert/strict";
const assertEquals = (a: unknown, b: unknown) => nodeAssert.deepStrictEqual(a, b);
const assert = (v: unknown) => nodeAssert.ok(v);

let handler: (req: Request) => Promise<Response>;
// @ts-ignore: capture the handler instead of starting a server
Deno.serve = (h: (req: Request) => Promise<Response>) => { handler = h; return {} as Deno.HttpServer; };

const now = Math.floor(Date.now() / 1000);
const calls: string[] = [];
function meta(sym: string, extra: Record<string, unknown>) {
  return {
    currency: "USD", symbol: sym, exchangeName: "NMS", fullExchangeName: "NasdaqGS", regularMarketTime: now - 60,
    regularMarketPrice: 457.6, chartPreviousClose: 450, shortName: sym + " Inc", fiftyTwoWeekHigh: 470, fiftyTwoWeekLow: 360,
    currentTradingPeriod: { regular: { start: now - 3600, end: now + 3600, timezone: "EST", gmtoffset: -18000 } },
    ...extra,
  };
}
const day = 86400;
// The trust check calls public.meshari_session_active() with the caller's token.
Deno.env.set("SUPABASE_URL", "https://proj.supabase.co");
const TRUSTED = "Bearer trusted-device", REVOKED = "Bearer revoked-device";
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url.endsWith("/rest/v1/rpc/meshari_session_active")) {
    const auth = new Headers(init?.headers).get("authorization");
    return new Response(JSON.stringify(auth === TRUSTED), { status: 200 });
  }
  calls.push(url);
  const sym = decodeURIComponent(url.split("/chart/")[1].split("?")[0]);
  const range = new URL(url).searchParams.get("range");
  if (sym === "BAD") return new Response("nope", { status: 404 });
  if (sym === "FLAKY" && url.includes("query1")) return new Response("busy", { status: 429 });
  let m: Record<string, unknown> = meta(sym, {});
  if (sym === "NBK.KW") m = meta(sym, { currency: "KWF", regularMarketPrice: 845, chartPreviousClose: 840, fiftyTwoWeekHigh: 900, fiftyTwoWeekLow: 700 });
  if (sym === "KWD=X") m = meta(sym, { currency: "KWD", regularMarketPrice: 0.30712, chartPreviousClose: 0.307 });
  if (sym === "HOLIDAY") m = meta(sym, { regularMarketTime: now - 5 * day, currentTradingPeriod: { regular: { start: now - 7200, end: now + 3600 } } });
  if (sym === "SHUT") m = meta(sym, { currentTradingPeriod: { regular: { start: now + 3600, end: now + 7200 } } });
  const ts = range === "1d" ? [now - day] : [now - 3 * day, now - 2 * day, now - day + 100];
  const closes = sym === "NBK.KW" ? [800, null, 830] : [440, null, 452];
  const body = { chart: { result: [{ meta: m, timestamp: ts, indicators: { quote: [{ close: range === "1d" ? [455] : closes }] } }], error: null } };
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;

await import("../supabase/functions/market/index.ts");
const req = (body: unknown, auth: string | null = TRUSTED, method = "POST") =>
  handler(new Request("http://x", { method, body: method === "POST" ? JSON.stringify(body) : undefined, headers: auth ? { authorization: auth, apikey: "pk" } : {} }));
const post = async (body: unknown) => (await req(body)).json();

Deno.test("refuses a missing token, a signed-out device and GET", async () => {
  const n = calls.length;
  assertEquals((await req({ quotes: ["MSFT"] }, null)).status, 401);
  assertEquals((await req({ quotes: ["MSFT"] }, REVOKED)).status, 401);
  assertEquals((await req(null, TRUSTED, "GET")).status, 405);
  assertEquals(calls.length, n); // Yahoo was never called
});

Deno.test("quotes: price, previous close, session state", async () => {
  const r = await post({ quotes: ["MSFT", "NBK.KW", "KWD=X", "BAD", "HOLIDAY", "SHUT", "not a symbol!"] });
  assertEquals(r.quotes.MSFT.price, 457.6);
  assertEquals(r.quotes.MSFT.prev, 450);
  assertEquals(r.quotes.MSFT.state, "open");
  assertEquals(r.quotes.MSFT.hi52, 470);
  // fils → KWD
  assertEquals(r.quotes["NBK.KW"].price, 0.845);
  assertEquals(r.quotes["NBK.KW"].prev, 0.84);
  assertEquals(r.quotes["NBK.KW"].currency, "KWD");
  assertEquals(r.quotes["KWD=X"].price, 0.30712);
  assertEquals(r.quotes.BAD, undefined);
  assertEquals(r.quotes.HOLIDAY.state, "closed"); // inside the hours, but nothing traded
  assertEquals(r.quotes.SHUT.state, "closed");
  assert(!calls.some((u) => u.includes("not%20a")));
});

Deno.test("falls back to the second Yahoo host", async () => {
  const r = await post({ quotes: ["FLAKY"] });
  assertEquals(r.quotes.FLAKY.price, 457.6);
});

Deno.test("history: gaps dropped, ends on the live price, fils converted", async () => {
  const r = await post({ history: { symbols: ["MSFT", "NBK.KW"], range: "1y" } });
  const h = r.history.MSFT;
  assertEquals(h.c.length, 2); // the null close is dropped; the live price replaces the last bar's close
  assertEquals(h.c[h.c.length - 1], 457.6);
  assertEquals(r.history["NBK.KW"].c[0], 0.8);
  assertEquals(r.history["NBK.KW"].currency, "KWD");
  assert(calls.some((u) => u.includes("range=1y&interval=1d")));
});

Deno.test("history ranges map to Yahoo bar sizes", async () => {
  await post({ history: { symbols: ["MSFT"], range: "5y" } });
  await post({ history: { symbols: ["MSFT"], range: "1d" } });
  await post({ history: { symbols: ["MSFT"], range: "bogus" } });
  assert(calls.some((u) => u.includes("range=5y&interval=1wk")));
  assert(calls.some((u) => u.includes("range=1d&interval=5m")));
});
