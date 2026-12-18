// Small SVG line charts on a time axis, with a touch/mouse crosshair and tooltip.
// lineChart() returns the markup; bindCharts() wires up the tooltips after each render.

const REG = {};

export function niceTicks(lo, hi, n) {
  if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
  if (hi === lo) { const p = Math.max(Math.abs(hi) * 0.02, 0.01); lo -= p; hi += p; }
  const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const st = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const a = Math.floor(lo / st) * st, b = Math.ceil(hi / st) * st, t = [];
  for (let v = a; v <= b + st / 2; v += st) t.push(+v.toFixed(10));
  return t;
}

// o.series: [{ name, cls: "s1"|"s2"|"s3", pts: [{ x: ms, y }] }]   (the first series leads the tooltip)
// o.fmtY(v, step), o.fmtX(ms, spanMs), o.tip(ms, [y per series]) -> html
// o.refs: [{ y, label, cls, fit }]  dashed level lines (fit: stretch the axis to include it)
// o.vlines: [x]  dashed vertical dividers
export function lineChart(id, o) {
  const ser = o.series.filter((s) => s.pts.length > 1);
  if (!ser.length) return "";
  // wider drawing on bigger screens, so labels stay the same size instead of growing with the chart
  const wide = typeof window !== "undefined" && window.innerWidth >= 700;
  const W = wide ? 900 : 600, H = Math.round((o.h || 220) * (wide ? 1.2 : 1)), L = 58, R = 12, T = 14, B = 26, iw = W - L - R, ih = H - T - B;
  let x0 = Infinity, x1 = -Infinity, lo = Infinity, hi = -Infinity;
  ser.forEach((s) => s.pts.forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }));
  (o.refs || []).forEach((r) => { if (r.fit) { lo = Math.min(lo, r.y); hi = Math.max(hi, r.y); } });
  const ticks = niceTicks(lo, hi, 4), y0 = ticks[0], y1 = ticks[ticks.length - 1], step = ticks[1] - ticks[0];
  const X = (x) => L + (x1 === x0 ? iw / 2 : ((x - x0) / (x1 - x0)) * iw);
  const Y = (v) => T + ih - ((v - y0) / (y1 - y0)) * ih;

  let g = ticks.map((t) => '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '"/>' +
    '<text class="ax" x="' + (L - 8) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end">' + o.fmtY(t, step) + "</text>").join("");
  const span = x1 - x0;
  [0, 1, 2, 3].forEach((k) => {
    const x = x0 + (span * k) / 3;
    g += '<text class="ax" x="' + X(x).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (k === 0 ? "start" : k === 3 ? "end" : "middle") + '">' + o.fmtX(x, span) + "</text>";
  });
  (o.refs || []).forEach((r) => {
    if (r.y < y0 || r.y > y1) return;
    const y = Y(r.y).toFixed(1);
    g += '<line class="ref ' + (r.cls || "") + '" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/>' +
      (r.label ? '<text class="ref-l ' + (r.cls || "") + '" x="' + (W - R - 4) + '" y="' + (+y - 5) + '" text-anchor="end">' + r.label + "</text>" : "");
  });
  // dashed vertical dividers, e.g. where a chart on trading time skips the hours between sessions
  (o.vlines || []).forEach((x) => { if (x > x0 && x < x1) g += '<line class="vsep" x1="' + X(x).toFixed(1) + '" x2="' + X(x).toFixed(1) + '" y1="' + T + '" y2="' + (T + ih) + '"/>'; });
  const path = (pts) => pts.map((p, i) => (i ? "L" : "M") + X(p.x).toFixed(1) + " " + Y(p.y).toFixed(1)).join(" ");
  const lead = ser[0], lp = lead.pts[lead.pts.length - 1];
  // soft fill under the lead line, fading down (green, red or blue to match it)
  if (o.area) {
    const col = { s1: "var(--green)", sneg: "var(--red)", s2: "var(--blue)" }[lead.cls] || "var(--green)";
    g = '<defs><linearGradient id="g-' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:' + col + ';stop-opacity:.22"/><stop offset="1" style="stop-color:' + col + ';stop-opacity:0"/></linearGradient></defs>' + g;
    g += '<path d="' + path(lead.pts) + " L" + X(lp.x).toFixed(1) + " " + (T + ih) + " L" + X(lead.pts[0].x).toFixed(1) + " " + (T + ih) + 'Z" fill="url(#g-' + id + ')"/>';
  }
  ser.slice().reverse().forEach((s) => { g += '<path class="ln ' + s.cls + '" d="' + path(s.pts) + '"/>'; });
  g += '<circle class="halo ' + lead.cls + '" cx="' + X(lp.x).toFixed(1) + '" cy="' + Y(lp.y).toFixed(1) + '" r="10"/><circle class="end ' + lead.cls + '" cx="' + X(lp.x).toFixed(1) + '" cy="' + Y(lp.y).toFixed(1) + '" r="5"/>';
  g += '<line class="xh" y1="' + T + '" y2="' + (T + ih) + '" x1="-10" x2="-10"/>';
  g += ser.map((s, i) => '<circle class="hv ' + s.cls + '" data-i="' + i + '" r="4" cx="-10" cy="-10"/>').join("");
  g += '<rect x="' + L + '" y="0" width="' + iw + '" height="' + H + '" fill="transparent"/>';

  REG[id] = { ser, X, Y, W, L, iw, x0, x1, tip: o.tip };
  return '<div class="chart" id="' + id + '"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + (o.label || "Chart") + '">' + g + '</svg><div class="tip" hidden></div></div>';
}

// Index of the last point at or before x (or the nearest, for the lead series).
function at(pts, x, nearest) {
  let lo = 0, hi = pts.length - 1;
  if (x <= pts[0].x) return 0;
  if (x >= pts[hi].x) return hi;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].x <= x) lo = m; else hi = m; }
  return nearest && pts[hi].x - x < x - pts[lo].x ? hi : lo;
}

export function bindCharts() {
  Object.keys(REG).forEach((id) => {
    const wrap = document.getElementById(id), c = REG[id];
    if (!wrap) { delete REG[id]; return; }
    const svg = wrap.querySelector("svg"), tip = wrap.querySelector(".tip"), xh = wrap.querySelector(".xh"), dots = wrap.querySelectorAll(".hv");
    const move = (e) => {
      const r = svg.getBoundingClientRect(), sx = ((e.clientX - r.left) / r.width) * c.W;
      const xv = c.x0 + Math.max(0, Math.min(1, (sx - c.L) / c.iw)) * (c.x1 - c.x0);
      const lead = c.ser[0].pts[at(c.ser[0].pts, xv, true)], x = c.X(lead.x);
      xh.setAttribute("x1", x); xh.setAttribute("x2", x);
      const vals = c.ser.map((s, i) => {
        const p = s.pts[at(s.pts, lead.x, i === 0)];
        if (dots[i]) { dots[i].setAttribute("cx", c.X(lead.x)); dots[i].setAttribute("cy", c.Y(p.y)); }
        return p.y;
      });
      tip.innerHTML = c.tip(lead.x, vals);
      tip.hidden = false;
      wrap.classList.add("hover");
      const px = (x / c.W) * r.width, w = tip.offsetWidth;
      tip.style.left = Math.max(w / 2, Math.min(r.width - w / 2, px)) + "px";
    };
    const out = () => { tip.hidden = true; wrap.classList.remove("hover"); };
    svg.addEventListener("pointermove", move);
    svg.addEventListener("pointerdown", move);
    svg.addEventListener("pointerleave", out);
  });
}
