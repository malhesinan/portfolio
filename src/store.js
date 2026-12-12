// Saving and syncing: Supabase only (project "Meshari Applications").
//   portfolio_records  kind holdings | pf | snaps   (shared with Daily Compass's Portfolio tab)
// Nothing is kept in this browser. Every change shows at once and is sent to Supabase in order.
// If the connection drops, unsent changes wait in memory (keep the app open) and go out when you're back.
// Changes made on your other devices, and in Daily Compass, arrive live.

import { S, render } from "./state.js";

const TABLE = "portfolio_records";
export const KINDS = ["holdings", "pf", "snaps"];
let sb = null, userId = null, busy = false, again = false, outbox = [], afterSync = () => {};

// data = null means delete
export function applyDoc(kind, id, data) {
  if (kind === "holdings") {
    const L = S.holdings, i = L.findIndex((x) => x.id === id);
    if (!data) { if (i >= 0) L.splice(i, 1); } else if (i < 0) L.push({ id, ...data }); else L[i] = { id, ...data };
  } else if (kind === "pf" || kind === "snaps") {
    if (data) S[kind][id] = data; else delete S[kind][id];
  }
}
function queue(op) { if (!sb) return; outbox.push(op); sync(); }
export function put(kind, id, data) { applyDoc(kind, id, data); render(); queue({ set: [{ kind, id, data }] }); }
export function del(kind, id) { applyDoc(kind, id, null); render(); queue({ del: { kind, id } }); }
export function putMany(docs) {
  if (!docs.length) return;
  docs.forEach((d) => applyDoc(d.kind, d.id, d.data)); render();
  for (let i = 0; i < docs.length; i += 500) queue({ set: docs.slice(i, i + 500) });
}
export const unsent = () => outbox.length;
export function dropUnsent() { outbox = []; }

function setSync(s) { if (S.sync !== s) { S.sync = s; render(); } }

async function send(op) {
  if (op.del) {
    const r = await sb.from(TABLE).delete().match({ user_id: userId, kind: op.del.kind, id: op.del.id });
    if (r.error) throw r.error;
    return;
  }
  const now = new Date().toISOString();
  const r = await sb.from(TABLE).upsert(op.set.map((d) => ({ user_id: userId, kind: d.kind, id: String(d.id), data: d.data, updated_at: now })));
  if (r.error) throw r.error;
}
async function download() {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const r = await sb.from(TABLE).select("kind,id,data").in("kind", KINDS).order("kind").order("id").range(from, from + 999);
    if (r.error) throw r.error;
    rows.push(...r.data);
    if (r.data.length < 1000) break;
  }
  return rows;
}
// A device signed out from the Devices panel reads 0 rows and can't write: send it back to the sign-in screen.
async function stillTrusted() {
  try { const r = await sb.rpc("meshari_session_active"); return r.error ? null : r.data === true; } catch { return null; }
}

async function sync() {
  if (!sb) return;
  if (busy) { again = true; return; }
  busy = true; setSync("syncing");
  try {
    // 1. send queued changes, oldest first
    while (outbox.length) { await send(outbox[0]); outbox.shift(); }
    // 2. download the portfolio rows, 1000 at a time
    const rows = await download();
    if (!rows.length && S.holdings.length && (await stillTrusted()) === false) { location.reload(); return; }
    if (!outbox.length) {
      S.holdings = []; S.pf = {}; S.snaps = {};
      rows.forEach((r) => applyDoc(r.kind, r.id, r.data));
      S.synced = true;
    }
    S.loaded = true; S.mode = "db";
    setSync("synced"); render();
    afterSync();
  } catch (e) {
    console.warn("Sync failed:", e);
    if (navigator.onLine && (await stillTrusted()) === false) { location.reload(); return; }
    if (!S.loaded) { S.mode = "offline"; render(); return; } // nothing is kept on this device, so nothing to show
    setSync(navigator.onLine ? "error" : "offline");
  } finally {
    busy = false;
    if (again && S.loaded) { again = false; sync(); }
  }
}
export const retry = () => sync();

export async function initStore(client, uid, onSynced) {
  sb = client; userId = uid; afterSync = onSynced || afterSync;
  S.mode = "loading"; S.sync = "syncing"; render();
  await sync();
  if (!S.loaded) return; // offline screen
  window.addEventListener("online", sync);
  window.addEventListener("offline", () => setSync("offline"));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sync(); });
  setInterval(() => { if (outbox.length) sync(); }, 30000);
  window.addEventListener("beforeunload", (e) => { if (outbox.length) { e.preventDefault(); e.returnValue = ""; } });
  const pending = (kind, id) => outbox.some((o) => (o.del ? o.del.kind === kind && o.del.id === id : o.set.some((d) => d.kind === kind && d.id === id)));
  sb.channel("portfolio-live").on("postgres_changes", { event: "*", schema: "public", table: TABLE, filter: "user_id=eq." + userId }, (p) => {
    const r = p.eventType === "DELETE" ? p.old : p.new;
    if (!r || !KINDS.includes(r.kind) || pending(r.kind, r.id)) return;
    applyDoc(r.kind, r.id, p.eventType === "DELETE" ? null : r.data); render();
  }).subscribe();
}

export function backupJSON() {
  const { holdings, pf, snaps } = S;
  return JSON.stringify({ app: "portfolio", exportedAt: new Date().toISOString(), holdings, pf, snaps }, null, 1);
}
