// Reading and plotting spectra, shared by the app and the demo.

// columns: wavelength [um], depth, error, (optional) bin width [um]; commas (or semicolons) or whitespace.
// A line with a comma splits on commas only, so an empty cell stays empty (refused) instead of shifting the columns.
function parseSpectrum(text) {
  const rows = [];
  let short = 0;  // numeric rows with too few columns
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim(), p = /[,;]/.test(l) ? l.split(/\s*[,;]\s*/) : l.split(/\s+/);
    while (p.length && p.at(-1) === "") p.pop();  // a trailing comma, or a blank line
    const t = p.map(v => v === "" ? NaN : Number(v));
    if (!t.length || !isFinite(t[0])) continue;  // headers, comments
    if (t.length < 3) { short++; continue; }
    if (t.slice(0, 4).some(v => !isFinite(v))) throw new Error(`a field is empty or not a number: "${l.slice(0, 60)}"`);
    rows.push(t);
  }
  const enough = rows.length >= 2 || rows[0]?.length >= 4;  // one bin is enough when it gives its width (else widths come from neighbours)
  if (!enough && short) throw new Error("missing columns: need wavelength, depth, error[, width]");
  if (!enough) throw new Error("need at least 2 rows of: wavelength, depth, error (or 1 row with a width)");
  rows.sort((a, b) => a[0] - b[0]);
  const wl = rows.map(r => r[0]);
  const width = rows.map((r, i) => r.length >= 4 ? r[3]  // else gap to the neighbours
    : (i === 0 ? wl[1] - wl[0] : i === wl.length - 1 ? wl[i] - wl[i - 1] : (wl[i + 1] - wl[i - 1]) / 2));
  const s = { wl, width, depth: rows.map(r => r[1]), sigma: rows.map(r => r[2]) };
  s.wl.forEach((w, i) => {
    if (!(w > 0 && s.width[i] > 0 && s.sigma[i] > 0)) throw new Error(`row ${i + 1}: wavelength, width and error must be > 0`);
  });
  return s;
}

function canvas(w, h) {
  const c = document.createElement("canvas"); c.width = 2 * w; c.height = 2 * h;
  const g = c.getContext("2d"); g.scale(2, 2); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
  g.font = "12px sans-serif"; return [c, g];
}

// one colour per spectrum, spread round the colour wheel; black when there is only one
const spectrumColour = (k, n) => n === 1 ? "#000" : `hsl(${(k * 137.5) % 360} 70% 40%)`;

// PNG data URL of one or more spectra on shared axes (log wavelength)
function plotSpectra(list, W = 800, H = 320) {
  const L = 70, R = 15, T = 15, B = 45, [c, g] = canvas(W, H), n = list.length;
  const all = (f) => list.flatMap(s => s.wl.map((_, i) => f(s, i)));
  const lo = Math.min(...all((s, i) => s.depth[i] - s.sigma[i])), hi = Math.max(...all((s, i) => s.depth[i] + s.sigma[i]));
  const a = Math.log(Math.min(...all((s, i) => s.wl[i] - s.width[i] / 2))), b = Math.log(Math.max(...all((s, i) => s.wl[i] + s.width[i] / 2)));
  const pad = 0.08 * (hi - lo || hi), x0 = a - 0.04 * (b - a), x1 = b + 0.04 * (b - a);
  const X = v => L + (Math.log(v) - x0) / (x1 - x0) * (W - L - R), Y = v => T + (hi + pad - v) / (hi - lo + 2 * pad) * (H - T - B);
  g.strokeStyle = "#000"; g.fillStyle = "#000"; g.strokeRect(L, T, W - L - R, H - T - B);
  g.textAlign = "center";
  for (const v of [0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.2, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30])
    if (Math.log(v) > x0 && Math.log(v) < x1) { g.fillText(v, X(v), H - B + 16); g.beginPath(); g.moveTo(X(v), H - B); g.lineTo(X(v), H - B - 5); g.stroke(); }
  g.fillText("wavelength [um]", L + (W - L - R) / 2, H - 8);
  g.textAlign = "right";
  for (let k = 0; k <= 4; k++) { const v = lo - pad + (hi - lo + 2 * pad) * k / 4; g.fillText((100 * v).toFixed(3), L - 6, Y(v) + 4); }
  g.save(); g.translate(14, T + (H - T - B) / 2); g.rotate(-Math.PI / 2); g.textAlign = "center"; g.fillText("depth [%]", 0, 0); g.restore();
  list.forEach((s, k) => {
    g.strokeStyle = g.fillStyle = spectrumColour(k, n);
    s.wl.forEach((w, i) => {
      g.beginPath(); g.moveTo(X(w), Y(s.depth[i] - s.sigma[i])); g.lineTo(X(w), Y(s.depth[i] + s.sigma[i]));
      g.moveTo(X(w - s.width[i] / 2), Y(s.depth[i])); g.lineTo(X(w + s.width[i] / 2), Y(s.depth[i])); g.stroke();
      g.beginPath(); g.arc(X(w), Y(s.depth[i]), n === 1 ? 2.5 : 1.8, 0, 2 * Math.PI); g.fill();
    });
  });
  return c.toDataURL("image/png");
}

// System parameters written in a file: `# star_radius_rsun = 0.48` style lines (in a spectrum's header comments
// or a file of their own), `key,value` rows, or a header row of names over a row of values.
// Returns {rs, mp, planet}, each undefined when absent.
const SYSTEM_KEYS = {
  rs: ["rs", "rstar", "r*", "starradius", "starradiusrsun", "radiusstar"],
  mp: ["mp", "mplanet", "planetmass", "planetmassmjup", "massplanet"],
  planet: ["planet", "planetname", "name", "target"],
};
const systemKey = k => Object.keys(SYSTEM_KEYS).find(f => SYSTEM_KEYS[f].includes(k.toLowerCase().replace(/[^a-z*]/g, "")));

function parseSystem(text) {
  const out = {}, put = (k, v) => {
    const f = systemKey(k); if (!f || out[f] !== undefined) return;
    if (f === "planet") out.planet = v.trim(); else if (+v > 0) out[f] = +v;
  };
  const lines = text.split(/\r?\n/).map(l => l.replace(/^\s*#/, "").trim()).filter(Boolean);
  lines.forEach((line, i) => {
    const kv = line.match(/^([A-Za-z][\w* ]*?)\s*[:=,\t]\s*([^,\t#]+?)\s*$/);
    if (kv && !systemKey(kv[2]) && (systemKey(kv[1]) === "planet" || isFinite(+kv[2]))) return put(kv[1], kv[2]);
    const names = line.split(/[\s,;]+/), vals = (lines[i + 1] ?? "").split(/[\s,;]+/);  // header row over values
    if (names.some(systemKey) && names.length === vals.length) names.forEach((n, j) => put(n, vals[j]));
  });
  return out;
}
