# Portfolio

Part of meshari.app. Your investments as their own Home Screen app: total value in KWD, today's move with market open/closed,
movers, every holding with its own price chart, and performance history against the S&P 500 or SPUS.
Mobile-first; installable on iPhone (Safari → Share → Add to Home Screen).

- Live: https://portfolio.meshari.app
- Stack: Vite + plain JavaScript, built and published to GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`
  (so the custom domain is set in Settings → Pages, not by a `CNAME` file).
- Data lives only in Supabase (shared project "Meshari Applications", ref `owrcahkigdriklkgvqha`, Mumbai), table `portfolio_records`:
  kind `holdings`, `pf` (fund values, `fx` = USD→KWD rate, added assets `m-…`) and `snaps` (one total per day, id = date).
  **Shared with Daily Compass's Portfolio tab**: both apps read and write the same rows, so they always show the same numbers.
  Row level security, owner only, plus "trusted device only" (a signed-out device loses access at once). No access for `anon`.
  Nothing is kept in the browser except the sign-in token and view settings (last tab, sort, chart periods, benchmark).
- Content-Security-Policy (25 Dec 2026): `index.html` carries one `<meta http-equiv="Content-Security-Policy">` line, right after the charset line. The browser runs scripts only from the app's own files, lets the app talk only to its Supabase project (the fonts ship with the app), and refuses everything else (injected scripts, `eval`, frames, pictures or requests to other servers). The code is in separate files, so there is no fingerprint to refresh; if a new outside address is ever needed, add it to the line (each app's policy is kept in `csp_tool.py` in the test pack) and bump the service-worker cache.
- Sign-in: `public/meshari-auth.js` (shared module, v1.2.2, unchanged copy), which loads the Supabase library from `public/vendor/supabase-js-2.120.0.js` beside it.
  No code comes from an outside server since 25 Dec 2026 (the library used to be loaded from jsDelivr); where the file came from and how it was checked: `public/vendor/README.md`. A new device asks for email and password, then a 6-digit authenticator code, once;
  after that it opens straight away. One sign-in per device covers every `*.meshari.app` app. **Devices** and **Sign out this device** are at the bottom of every page.
- If Supabase can't be reached at start, the app shows "Can't reach your data" with **Try again**. If the connection drops while it's open,
  changes wait in memory and are sent when you're back online (keep the app open until it says Synced).
- Live prices: Edge Function `market` (`supabase/functions/market/index.ts`) in the same project: quotes with previous close and market hours,
  plus price history. Yahoo Finance, free, unofficial (can stop working without notice); US near real time, Boursa Kuwait about 15 minutes delayed,
  converted from fils to KWD. Same access check as `quotes`: signed-in token on a trusted device. Daily Compass keeps using `quotes`.

**Design:** light mode only. Midnight navy text, electric blue (#0066FF) for actions, emerald (#00C896) for gains and red (#EF4444) for losses.
Headings and big numbers use Sora; everything else uses Inter. Both fonts ship with the app (no Google Fonts).
On phones there's a bottom tab bar; on a laptop the tabs become a sidebar and the Overview becomes a dashboard grid.

## What's in it

| Tab | What it shows |
|---|---|
| **Overview** | Total value · total return since purchase (value now against the amount invested) · today's move in KWD and %, for USA and Kuwait, next to the S&P 500 · US market and Boursa Kuwait open/closed · top movers · allocation by type, with USA split into USA stocks and USA ETFs |
| **USA** | US stocks and ETFs: value in USD and KWD, today's change, total gain · every position (sort by value, today, gain or A–Z) · add or update a holding |
| **Kuwait** | Boursa Kuwait positions, the same way |
| **Portfolio** | Managed portfolios valued from statements: Gatehouse Fund, plus any you add |
| **Unlisted** | Unlisted holdings valued from statements or your estimate: Arabi Holding, plus any you add |
| **History** | 1D / 1M / 3M / YTD / 1Y / All against the S&P 500 or SPUS · your record (time-weighted, so money you add isn't counted as gain) · today's holdings priced back · each holding's contribution in KWD · 1D: the latest session of each market in 5-minute prices on trading time (the hours between the Kuwait and US sessions are skipped), the same KWD as Today's change |
| **A holding** | Price chart 1D–5Y with your average cost marked · today's change · 52-week range · shares, cost, value, gain, weights · update or remove |

**Prices** refresh every 30 seconds while the app is on screen and a market is open (every 5 minutes when both are closed).
Every 10 minutes they are saved onto the holdings with the previous close, together with the live USD/KWD rate (`pf/fx`),
so Daily Compass, your other devices and the daily history get them.

**No trading here.** Keep each holding up to date with what your broker shows: ticker, shares and average cost.
Prices and the USD/KWD rate only come from live market data; a ticker with no live price is valued at its last saved price, else at cost.

## Files

| File | What it does |
|---|---|
| `src/calc.js` | All the maths: values, today's move, totals in KWD, time-weighted returns, priced-back history |
| `src/views.js` | The screens, footer and offline screen |
| `src/app.js` | Taps, forms and moving between screens |
| `src/store.js` | Sync with `portfolio_records`: in-memory outbox, live updates, trusted-device check |
| `src/market.js` | Live prices and price history from the `market` function (memory only) |
| `src/chart.js` · `src/logo.js` | Line charts · the Portfolio mark |
| `src/main.js` | Start-up: sign-in through `MeshariAuth.start()` |
| `public/meshari-auth.js` | Shared sign-in, Devices panel, sign out this device |
| `public/vendor/` | The Supabase library (supabase-js 2.120.0), the unchanged file of its npm package, with its licence and where it came from |
| `public/sw.js` | Service worker: caches the app's files (never data) |
| `supabase/functions/market/index.ts` | Edge Function: quotes, market hours, price history |

## Checks

- `npm test`: the portfolio maths.
- `deno test --no-check --allow-all tests/market_fn_test.ts`: the `market` function, including the trusted-device check.

Local development: `npm install`, then `npm run dev` (sign-in works on localhost; the session is kept in that site's storage).
If two devices edit the same holding while offline, the last one to sync wins.
