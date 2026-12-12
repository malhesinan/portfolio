// Fonts ship with the app (no Google request): Inter for text, Sora for headings and big numbers
import "@fontsource-variable/inter/wght.css";
import "@fontsource/sora/latin-500.css";
import "@fontsource/sora/latin-600.css";
import "@fontsource/sora/latin-700.css";
import "./styles.css";
import { startApp, showOffline } from "./app.js";

// Sign-in goes through the shared meshari.app module (public/meshari-auth.js, loaded in index.html):
// a new device asks for email + password once, then opens straight away until that device is signed out.
// On *.meshari.app one sign-in per device covers every app. No passcode.

// Earlier test builds kept a copy of the data, prices and a passcode in the browser: clear them.
try {
  ["pf-data", "pf-outbox", "pf-live", "pf-hist-1y", "pf-hist-5y", "dc-passcode", "dc-passcode-tries"].forEach((k) => localStorage.removeItem(k));
} catch {}

async function boot() {
  let r;
  try {
    r = await window.MeshariAuth.start({ app: "Portfolio", accent: "#0066FF" });
  } catch (e) {
    console.error(e);
    return showOffline(); // e.g. offline at start; "Try again" reloads the page
  }
  startApp({ supabase: r.sb, userId: r.user.id });
}

boot();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js");
}
