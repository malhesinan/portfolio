// The Portfolio mark: two rising bars with a pulse line that turns into an upward arrow (blue to emerald).
// Each copy gets its own gradient ids: a copy hidden on one screen size would otherwise blank the visible one.
let n = 0;
export function logo(cls = "logo") {
  const b = "pfb" + ++n, l = "pfl" + n;
  return '<svg class="' + cls + '" viewBox="0 0 32 32" aria-hidden="true">' +
    '<defs><linearGradient id="' + b + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3D8BFF"/><stop offset="1" stop-color="#0047CC"/></linearGradient>' +
    '<linearGradient id="' + l + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0066FF"/><stop offset=".55" stop-color="#00A8C8"/><stop offset="1" stop-color="#00C896"/></linearGradient></defs>' +
    '<rect x="12.5" y="13" width="5" height="13" rx="1.6" fill="url(#' + b + ')" opacity=".9"/>' +
    '<rect x="19.5" y="8.5" width="5" height="17.5" rx="1.6" fill="url(#' + b + ')"/>' +
    '<path d="M2 19.5h5.5l2.6 4.3 3.9-12.3 3.4 9.4 3.3-5.6L28.5 5.5" fill="none" stroke="url(#' + l + ')" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M22.8 5.2h6v6" fill="none" stroke="#00C896" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    "</svg>";
}
