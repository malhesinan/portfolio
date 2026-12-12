# Portfolio

Your investments as their own Home Screen app: total value in KWD, today's move with market open/closed,
movers, every holding with its own price chart, and performance history against the S&P 500 or SPUS.

It uses the **same Supabase project, the same sign-in and the same data as Daily Compass**
(the `docs` table: `holdings`, `pf`, `snaps`). Nothing is copied or moved, so Daily Compass's Portfolio tab
and this app always show the same numbers, and a change in either shows up in the other.
This app never reads or changes tasks, plans or check-ins.

**Design:** light mode only. Midnight navy text, electric blue (#0066FF) for actions, emerald (#00C896) for gains and red (#EF4444) for losses.
Headings and big numbers use Sora; everything else uses Inter. Both fonts ship with the app, so it never needs Google Fonts and works offline.
On phones there's a bottom tab bar; on a laptop the tabs become a sidebar and the Overview becomes a dashboard grid.

**Stack:** Vite + plain JavaScript (static site on GitHub Pages) · Supabase (Postgres, Auth, Row Level Security,
Realtime, one Edge Function). Prices come from Yahoo Finance.

---

## Setup (one time, about 10 minutes)

The Supabase project, table and user already exist from Daily Compass. Only these steps are new.

1. **Pages:** in this repository, **Settings → Pages → Build and deployment → Source:** choose **GitHub Actions**.
2. **Keys:** **Settings → Secrets and variables → Actions → Variables tab → New repository variable**, add the same two
   values Daily Compass uses (copy them from the daily-compass repository's Variables, or Supabase → Project Settings → API Keys):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. **Publish:** **Actions → Deploy to GitHub Pages → Run workflow**. After about a minute the app is at
   `https://<your-github-username>.github.io/portfolio/`.
4. **Live prices:** Supabase → **Edge Functions → Deploy a new function → Via Editor**. Name it exactly `market`,
   replace the example code with everything in [`supabase/functions/market/index.ts`](supabase/functions/market/index.ts),
   and click **Deploy**. Leave **Verify JWT** on, so only you (signed in) can use it.
   Daily Compass keeps its own `quotes` function; nothing about it changes.
5. **iPhone:** open the address in **Safari → Share → Add to Home Screen**.

While both apps are on the same `github.io` address they share the sign-in and the 4-digit passcode:
if you're signed in to Daily Compass on a device, this app only asks for the passcode.

## What's in it

| Tab | What it shows |
|---|---|
| **Overview** | Total value and gain in KWD · today's move in KWD and %, for USA and Kuwait, next to the S&P 500 · US market and Boursa Kuwait open/closed with closing or opening time · top movers · allocation by type (tap a type to open it) |
| **USA** | US stocks and ETFs: value in USD and KWD, today's change, total gain, market status · every position with last price, today's %, value and gain (sort by value, today, gain or A–Z) · add or update a holding · the USD/KWD rate (automatic) |
| **Kuwait** | Boursa Kuwait positions, the same way |
| **Portfolio** | Managed portfolios valued from statements: Gatehouse Fund, plus any you add |
| **Unlisted** | Unlisted holdings valued from statements or your estimate: Arabi Holding, plus any you add |
| **History** | 1M / 3M / YTD / 1Y / All against the S&P 500 or SPUS · **Your record:** the daily totals both apps save, time-weighted, so money you add isn't counted as gain, plus value against money in · **Today's holdings:** your current shares priced back over the period · each holding's contribution in KWD |
| **A holding** (tap any ticker) | Price chart for 1D to 5Y with your average cost marked · today's change · 52-week range · shares, cost, value, gain, weights · update shares and average cost, or remove |

Portfolios and unlisted holdings you add are saved next to Gatehouse and Arabi (as `pf` rows named `m-…`, with a name and a kind),
and Daily Compass counts them in its totals too.

**Prices** refresh every 30 seconds while the app is on screen and a market is open (every 5 minutes when both are closed).
Every 10 minutes they are saved onto the holdings, together with the previous close, so Daily Compass,
your other devices and the daily history get them. The USD/KWD rate is taken live and saved the same way.
US prices are near real time; Boursa Kuwait prices are about 15 minutes delayed.

**No trading here.** You keep each holding up to date with what your broker shows: ticker, shares and average cost
(tap a ticker → **Update holding**; sold everything → **Remove**). There's no price field anywhere: prices and the
USD/KWD rate only ever come from live market data. If a ticker has no live price, it's valued at cost until the ticker is fixed.

## Run it on your computer

```bash
npm install
cp .env.example .env.local   # same two values as above
npm run dev
```

Without `.env.local` it runs in demo mode (no sign-in, saved only in that browser, no live prices).

`npm test` checks the portfolio maths. The market function has its own checks:
`deno test --no-check --allow-all tests/market_fn_test.ts`.

## Files

| File | What it does |
|---|---|
| `src/calc.js` | All the maths: values, today's move, totals in KWD, time-weighted returns, priced-back history |
| `src/views.js` | The screens |
| `src/app.js` | Taps, forms and moving between screens |
| `src/store.js` | Sync with Supabase (only the three portfolio collections), offline queue, live updates |
| `src/market.js` | Live prices and price history from the `market` function |
| `src/chart.js` | The line charts |
| `src/logo.js` | The Portfolio mark (also drawn as the app icon by `scripts/make_icons.py`) |
| `src/main.js` | Sign-in and passcode (same as Daily Compass) |
| `supabase/functions/market/index.ts` | Edge Function: quotes with previous close and market hours, price history |
| `.github/workflows/deploy.yml` | Builds and publishes to GitHub Pages on every push to `main` |

If two devices edit the same holding while offline, the last one to sync wins.
