// Saving and syncing. The same Supabase table Daily Compass uses ("docs"), limited to the three
// portfolio collections, so this app never reads or touches tasks, plans or check-ins.
//
// Every change shows at once and is kept on this device. It is also queued in an "outbox" that is
// sent to Supabase in order; offline, the queue waits. Changes from other devices (and from
// Daily Compass's Portfolio tab) arrive live.

import { S, render } from "./state.js";

export const COLLS = ["holdings", "pf", "snaps"];
const CACHE_KEY = "pf-data", OUTBOX_KEY = "pf-outbox";
let sb = null, userId = null, busy = false, again = false, outbox = [], afterSync = () => {};

function local() {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
    S.holdings = v.holdings || []; S.pf = v.pf || {}; S.snaps = v.snaps || {};
    return !!v.holdings;
  } catch { return false; }
}
function saveLocal() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ holdings: S.holdings, pf: S.pf, snaps: S.snaps })); } catch {}
}
function saveOutbox() { try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox)); } catch {} }

// data = null means delete
export function applyDoc(coll, id, data) {
  if (coll === "holdings") {
    const L = S.holdings, i = L.findIndex((x) => x.id === id);
    if (!data) { if (i >= 0) L.splice(i, 1); } else if (i < 0) L.push({ id, ...data }); else L[i] = { id, ...data };
  } else if (coll === "pf" || coll === "snaps") {
    if (data) S[coll][id] = data; else delete S[coll][id];
  }
}
function queue(op) { if (!sb) return; outbox.push(op); saveOutbox(); sync(); }
export function put(coll, id, data) { applyDoc(coll, id, data); saveLocal(); render(); queue({ set: [{ coll, id, data }] }); }
export function del(coll, id) { applyDoc(coll, id, null); saveLocal(); render(); queue({ del: { coll, id } }); }
export function putMany(docs) {
  if (!docs.length) return;
  docs.forEach((d) => applyDoc(d.coll, d.id, d.data)); saveLocal(); render();
  for (let i = 0; i < docs.length; i += 500) queue({ set: docs.slice(i, i + 500) });
}

function setSync(s) { if (S.sync !== s) { S.sync = s; render(); } }
async function sync() {
  if (!sb) return;
  if (busy) { again = true; return; }
  busy = true; setSync("syncing");
  try {
    // 1. send queued changes, oldest first
    while (outbox.length) {
      const op = outbox[0];
      const r = op.del
        ? await sb.from("docs").delete().match({ user_id: userId, collection: op.del.coll, id: op.del.id })
        : await sb.from("docs").upsert(op.set.map((d) => ({ user_id: userId, collection: d.coll, id: d.id, data: d.data, updated_at: new Date().toISOString() })));
      if (r.error) throw r.error;
      outbox.shift(); saveOutbox();
    }
    // 2. download the portfolio rows, 1000 at a time
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const r = await sb.from("docs").select("collection,id,data").in("collection", COLLS).order("collection").order("id").range(from, from + 999);
      if (r.error) throw r.error;
      rows.push(...r.data);
      if (r.data.length < 1000) break;
    }
    if (!outbox.length) {
      S.holdings = []; S.pf = {}; S.snaps = {};
      rows.forEach((r) => applyDoc(r.collection, r.id, r.data));
      saveLocal(); S.synced = true; render();
    }
    setSync("synced");
    afterSync();
  } catch (e) {
    console.warn("Sync failed:", e);
    setSync(navigator.onLine ? "error" : "offline");
  } finally {
    busy = false;
    if (!S.loaded) { S.loaded = true; render(); }
    if (again) { again = false; sync(); }
  }
}

export function initStore(client, uid, onSynced) {
  sb = client; userId = uid; afterSync = onSynced || afterSync;
  S.loaded = local();
  try { outbox = JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]"); } catch { outbox = []; }
  if (!sb) { S.mode = "local"; S.loaded = true; S.synced = true; render(); return; }
  S.mode = "db"; S.sync = navigator.onLine ? "syncing" : "offline"; render(); sync();
  window.addEventListener("online", sync);
  window.addEventListener("offline", () => setSync("offline"));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sync(); });
  setInterval(() => { if (outbox.length) sync(); }, 30000);
  const pending = (coll, id) => outbox.some((o) => (o.del ? o.del.coll === coll && o.del.id === id : o.set.some((d) => d.coll === coll && d.id === id)));
  sb.channel("pf-live").on("postgres_changes", { event: "*", schema: "public", table: "docs" }, (p) => {
    const r = p.eventType === "DELETE" ? p.old : p.new;
    if (!r || !COLLS.includes(r.collection) || pending(r.collection, r.id)) return;
    applyDoc(r.collection, r.id, p.eventType === "DELETE" ? null : r.data); saveLocal(); render();
  }).subscribe();
}

export function backupJSON() {
  const { holdings, pf, snaps } = S;
  return JSON.stringify({ app: "portfolio", exportedAt: new Date().toISOString(), holdings, pf, snaps }, null, 1);
}
