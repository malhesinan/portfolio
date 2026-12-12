// Screens on the page, taps, and moving between screens.

import { S, setRenderer, render, esc, today } from "./state.js";
import { put, del, initStore, backupJSON, unsent, dropUnsent, retry } from "./store.js";
import { setClient, refreshPrices, snapshot, afterSync } from "./market.js";
import { num, acctOf, assets } from "./calc.js";
import { TABS, vOverview, vType, vHistory, vDetail, vOffline, footer } from "./views.js";
import { bindCharts } from "./chart.js";
import { logo } from "./logo.js";

let sb = null;
const TAB_IDS = TABS.map((t) => t[0]);
const PREFS = ["sort", "range", "basis", "bench", "dRange", "oRange", "mvDir"];

/* ---------- moving between screens ---------- */
// #overview, #usa, #kw, #portfolio, #unlisted, #history are the tabs; #h/<id> is one holding.
// Tabs replace the current history entry; a holding is pushed, so the phone's back gesture returns to the list.
const OLD = { holdings: "usa" }; // earlier address
function readRoute() {
  let hsh = decodeURIComponent(location.hash.slice(1));
  hsh = OLD[hsh] || hsh;
  if (hsh.startsWith("h/")) return { tab: "detail", id: hsh.slice(2) };
  if (TAB_IDS.includes(hsh)) return { tab: hsh, id: null };
  let last = null;
  try { last = localStorage.getItem("pf-tab"); } catch {}
  last = OLD[last] || last;
  return { tab: TAB_IDS.includes(last) ? last : "overview", id: null };
}
function onRoute() {
  const r = readRoute();
  if (r.tab !== "detail") { S.from = r.tab; try { localStorage.setItem("pf-tab", r.tab); } catch {} }
  if (r.tab !== S.route.tab || r.id !== S.route.id) { S.editing = false; S.confirmDel = null; S.hadd = null; S.mopen = null; S.madd = null; S.err = ""; }
  S.route = r; S.fresh = true; render(); window.scrollTo(0, 0);
}
window.addEventListener("hashchange", onRoute);

/* ---------- drawing ---------- */
function draw() {
  if (!S.started) return; // still on the sign-in screen
  const app = document.getElementById("app");
  const keep = {};
  app.querySelectorAll("input[id],textarea[id],select[id]").forEach((el) => (keep[el.id] = el.value));
  const focus = document.activeElement && document.activeElement.id;
  if (S.mode === "offline") { app.innerHTML = vOffline(); app.dataset.view = "offline"; document.getElementById("tabs").innerHTML = ""; return; }
  let h = "";
  if (S.sync === "offline") h += '<div class="notice">Offline. Keep the app open: changes not sent yet go to Supabase when you\'re back online.</div>';
  if (S.sync === "error") h += '<button class="notice notice-btn" data-act="retry">Couldn\'t sync just now. Tap to try again.</button>';
  if (S.err) h += '<div class="notice" role="alert">' + esc(S.err) + "</div>";
  if (!S.loaded) h += '<p class="muted">Loading your portfolio…</p>';
  else h += (S.route.tab === "detail" ? vDetail(S.route.id) : S.route.tab === "overview" ? vOverview() : S.route.tab === "history" ? vHistory() : vType(S.route.tab)) + footer();
  app.innerHTML = h;
  app.dataset.view = S.route.tab;
  if (!S.fresh) for (const id in keep) { const el = document.getElementById(id); if (el) el.value = keep[id]; }
  S.fresh = false;
  if (focus) { const el = document.getElementById(focus); if (el) el.focus({ preventScroll: true }); }
  bindCharts();
  const cur = S.route.tab === "detail" ? S.from : S.route.tab;
  document.getElementById("tabs").innerHTML = '<div class="side-brand">' + logo() + "<b>Portfolio</b></div>" + TABS.map(([k, l, svg]) => '<button class="tab" data-act="tab" data-tab="' + k + '"' + (cur === k ? ' aria-current="page"' : "") + '><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + svg + "</svg>" + l + "</button>").join("");
}

const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ""; };
const clear = (...ids) => ids.forEach((id) => { const el = document.getElementById(id); if (el) el.value = ""; });
const segVal = (name) => { const b = document.querySelector('[data-name="' + name + '"][aria-pressed="true"]'); return b ? b.dataset.val : null; };
// Right away, inside the tap: iPhone only opens the keyboard for focus given during the tap itself.
const focusSoon = (id) => { const el = document.getElementById(id); if (el) el.focus(); };
const holding = (id) => S.holdings.find((x) => x.id === id);
const fail = (msg) => { S.err = msg; render(); window.scrollTo(0, 0); };
const newId = () => "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- taps ---------- */
function act(a, d) {
  S.err = "";
  switch (a) {
    case "tab": history.replaceState(null, "", "#" + d.tab); onRoute(); break;
    case "detail": S.pushed = true; location.hash = "#h/" + encodeURIComponent(d.id); break;
    case "back":
      if (S.pushed) { S.pushed = false; history.back(); }
      else { const h = holding(S.route.id); history.replaceState(null, "", "#" + (S.from || (h && h.acct === "kw" ? "kw" : "usa"))); onRoute(); }
      break;
    case "set":
      S[d.k] = d.v;
      try { localStorage.setItem("pf-prefs", JSON.stringify(Object.fromEntries(PREFS.map((k) => [k, S[k]])))); } catch {}
      render(); break;
    case "toggle":
      S[d.k] = !S[d.k];
      S.confirmDel = null; S.fresh = true; render();
      if (d.k === "editing" && S.editing) focusSoon("he-shares");
      break;
    case "seg": // a choice inside a form: no redraw, so typed values stay
      document.querySelectorAll('[data-name="' + d.name + '"]').forEach((b) => b.setAttribute("aria-pressed", b.dataset.val === d.val));
      break;
    case "px": refreshPrices(true); break;

    case "hnew": S.fresh = true; S.hadd = d.acct; render(); focusSoon("h-ticker"); break;
    case "hcancel": S.hadd = null; render(); break;
    // Holdings are updated to what the broker shows; there's no trading here. Prices come only from live data.
    case "hadd": {
      const acc = d.acct, t = val("h-ticker").toUpperCase().replace(/\.KW$/, ""), sh = num(val("h-shares")), av = num(val("h-avg")), nm = val("h-name");
      if (!t || !sh || sh <= 0 || av == null || av < 0) return fail("Enter the ticker, the shares you hold and your average cost.");
      const ex = S.holdings.find((x) => x.acct === acc && String(x.ticker).toUpperCase() === t);
      clear("h-ticker", "h-shares", "h-avg", "h-name"); S.hadd = null;
      if (ex) { const v = { ...ex, shares: sh, avg: av }; delete v.id; if (nm) v.name = nm; put("holdings", ex.id, v); }
      else put("holdings", newId(), { acct: acc, ticker: t, name: nm, shares: sh, avg: av, createdAt: Date.now() });
      refreshPrices(true); snapshot(); break;
    }
    case "hsave": {
      const h = holding(d.id); if (!h) return;
      const t = val("he-ticker").toUpperCase().replace(/\.KW$/, ""), sh = num(val("he-shares")), av = num(val("he-avg"));
      if (!t || sh == null || sh < 0 || av == null || av < 0) return fail("Enter the ticker, the shares you hold and your average cost.");
      const mv = val("he-acct"), acc = mv && acctOf(mv).ccy === acctOf(h.acct).ccy ? mv : h.acct; // move between the two USD categories
      if (S.holdings.some((x) => x.id !== h.id && x.acct === acc && String(x.ticker).toUpperCase() === t)) return fail(t + " is already on this list. Update that one instead.");
      const v = { ...h, ticker: t, shares: sh, avg: av, name: val("he-name"), acct: acc }; delete v.id;
      const moved = t !== String(h.ticker).toUpperCase();
      if (moved) { delete v.price; delete v.priceAt; delete v.day; } // the old ticker's price no longer applies
      S.editing = false; put("holdings", d.id, v); snapshot();
      if (moved) refreshPrices(true);
      break;
    }
    case "hdel":
      if (S.confirmDel !== d.id) { S.confirmDel = d.id; render(); return; }
      S.confirmDel = null; S.editing = false; del("holdings", d.id); snapshot(); act("back", {}); break;

    // Portfolio and Unlisted: statement values. Gatehouse and Arabi keep their Daily Compass ids;
    // added ones are "m-…" with a name and a kind. Saving keeps any field this form doesn't show.
    case "mopen": S.fresh = true; S.mopen = S.mopen === d.id ? null : d.id; S.madd = null; S.confirmDel = null; render(); break;
    case "mnew": S.fresh = true; S.madd = d.kind; S.mopen = null; render(); focusSoon("f-name"); break;
    case "mcancel": S.madd = null; render(); break;
    case "msave": case "madd": {
      const adding = a === "madd", id = adding ? "m-" + newId() : d.id;
      const known = assets(S).find((x) => x.id === id);
      const name = val("f-name");
      if (adding && !name) return fail("Give it a name, for example the company or fund.");
      const v = { ...(S.pf[id] || {}), invested: num(val("f-inv")), value: num(val("f-val")), units: num(val("f-units")), asOf: val("f-asof"), ccy: segVal("f-ccy") || "KWD", note: val("f-note"), at: Date.now() };
      if (adding) Object.assign(v, { name, kind: d.kind, createdAt: Date.now() });
      else if (known && !known.builtin && name) v.name = name;
      S.mopen = null; S.madd = null; put("pf", id, v); snapshot(); break;
    }
    case "mdel": {
      const x = assets(S).find((y) => y.id === d.id);
      if (!x || x.builtin) return;
      if (S.confirmDel !== d.id) { S.confirmDel = d.id; render(); return; }
      S.confirmDel = null; S.mopen = null; del("pf", d.id); snapshot(); break;
    }

    case "export": {
      const blob = new Blob([backupJSON()], { type: "application/json" }), link = document.createElement("a");
      link.href = URL.createObjectURL(blob); link.download = "portfolio-backup-" + today() + ".json"; link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000); break;
    }
    case "devices": window.MeshariAuth.openDevices(); break;
    case "reload": location.reload(); break;
    case "retry": retry(); break;
    case "signout": {
      const n = unsent();
      if (!confirm(n ? n + " change(s) haven't reached Supabase yet and will be lost. Sign out this device anyway?"
        : "Sign out this device? Your other meshari.app apps on this device sign out too, and you'll need your email and password here next time.")) return;
      dropUnsent();
      window.MeshariAuth.signOut();
      break;
    }
  }
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  e.preventDefault();
  act(b.dataset.act, b.dataset);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey) return;
  const id = e.target.id || "";
  if (id.startsWith("h-") && S.hadd) { e.preventDefault(); act("hadd", { acct: S.hadd }); }
  else if (id.startsWith("he-") && S.editing) { e.preventDefault(); act("hsave", { id: S.route.id }); }
});

// Supabase can't be reached at start: nothing is kept on this device, so there is nothing to show.
export function showOffline() {
  S.started = true; S.mode = "offline";
  setRenderer(draw); render();
}

export function startApp({ supabase, userId }) {
  sb = supabase;
  setClient(supabase);
  // View settings only (sort, chart periods, benchmark): the one thing besides the last tab kept in this browser.
  try { const p = JSON.parse(localStorage.getItem("pf-prefs") || "{}"); PREFS.forEach((k) => { if (typeof p[k] === "string") S[k] = p[k]; }); } catch {}
  S.route = readRoute();
  if (S.route.tab === "detail") { let t = null; try { t = localStorage.getItem("pf-tab"); } catch {} S.from = TAB_IDS.includes(t) ? t : null; }
  else S.from = S.route.tab;
  S.started = true;
  document.body.classList.add("signed-in");
  setRenderer(draw);
  render();
  initStore(supabase, userId, afterSync); // prices are fetched once the holdings have arrived (afterSync)
  // Roll the day over if the app stays open past midnight
  let day = today();
  setInterval(() => { if (today() !== day) { day = today(); render(); } }, 60000);
}
