// The model and its plots, shared by the app and the demo. Needs onnxruntime-web (global `ort`).

const STIXA_VERSION = "0.0.1";
const LABELS = ["log H2O", "log CH4", "log NH3", "T [K]", "Rp [RJup]", "log p_cloud [Pa]"];
const D = 6;

// bytes of the onnxruntime WASM, for the download progress: the CDN sends it compressed, so its Content-Length is no use.
// shortcut: the size for the ort version in the pages' script tag; update with it (a wrong size only skews the bar)
const ORT_WASM_BYTES = 11246032;

// a whole file, calling onBytes(n) as each piece arrives
async function fetchBytes(url, onBytes) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const reader = r.body.getReader(), parts = [];
  for (let p; !(p = await reader.read()).done;) { parts.push(p.value); onBytes(p.value.length); }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((o, p) => (out.set(p, o), o + p.length), 0);
  return out;
}

// models encrypted by encrypt.mjs: salt(16) | iv(12) | AES-256-GCM ciphertext, key from the passphrase by PBKDF2
async function decryptModel(bytes, pass) {
  const salt = bytes.subarray(0, 16), iv = bytes.subarray(16, 28);
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, k,
                                            { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, bytes.subarray(28)));
}

// the key, typed into a dialog's password field (hidden as typed, unlike prompt()); null if the dialog is dismissed
function askKey(wrong) {
  return new Promise(resolve => {
    const d = document.createElement("dialog");
    d.innerHTML = `<form method="dialog"><h3>Encryption key</h3>
      <input type="password" autocomplete="current-password" aria-label="Encryption key" style="width: 100%; box-sizing: border-box">
      ${wrong ? `<p style="margin: 8px 0 0">Wrong key, try again</p>` : ""}
      <div class="buttons"><button class="primary" value="ok">Unlock</button></div></form>`;
    const input = d.querySelector("input");
    // Enter submits here (the app's own Enter-in-a-dialog handler on the document would only blur the field)
    input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); d.close("ok"); } };
    d.onclose = () => { d.remove(); resolve(d.returnValue === "ok" ? input.value : null); };
    document.body.append(d);
    d.showModal();
  });
}

// asks for the key until it decrypts (GCM rejects a wrong one); this browser remembers a right one
async function decryptModels(files) {
  let wrong = false;
  for (;;) {
    const saved = localStorage.getItem("stixa-passphrase"), pass = saved ?? await askKey(wrong);
    if (pass === null) throw new Error("the models are encrypted: reload and enter the encryption key");
    try {
      const out = await Promise.all(files.map(f => decryptModel(f, pass)));
      localStorage.setItem("stixa-passphrase", pass);
      return out;
    } catch { localStorage.removeItem("stixa-passphrase"); if (saved === null) wrong = true; }
  }
}

// {meta, enc, smp} for seed k + 1 (encoder{k}.onnx, sampler{k}.onnx) from the folder holding meta.json;
// onProgress(0..1) follows the download. The runtime's WASM is fetched by the first call only.
async function loadModel(base = "", onProgress = () => {}, k = 0) {
  const res = await fetch(base + "meta.json");
  if (!res.ok) throw new Error(`meta.json: HTTP ${res.status}`);
  const meta = await res.json();
  ort.env.wasm.numThreads = 1;  // no cross-origin isolation on a static host, so no threaded WASM
  ort.env.wasm.proxy = true;     // inference in a worker, so the page stays usable while retrievals run
  const wasmUrl = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/ort-wasm-simd-threaded.wasm`;
  const files = [...(ort.env.wasm.wasmBinary ? [] : [[wasmUrl, ORT_WASM_BYTES]]),
                 ...[`encoder${k}.onnx`, `sampler${k}.onnx`].map(p => [base + p + (meta.encrypted ? ".enc" : ""), meta.bytes?.[p] ?? 3e6])];  // meta.bytes: written by export.py
  const total = files.reduce((n, f) => n + f[1], 0);
  let got = 0;
  const all = await Promise.all(files.map(([url]) => fetchBytes(url, n => onProgress(Math.min(0.99, (got += n) / total)))));
  if (!ort.env.wasm.wasmBinary) ort.env.wasm.wasmBinary = all.shift();  // fetched above, so the runtime does not download it again
  const models = meta.encrypted ? await decryptModels(all) : all;
  const [enc, smp] = await Promise.all(models.map(b => ort.InferenceSession.create(b)));
  onProgress(1);
  return { meta, enc, smp };
}

// posterior samples [ns * D] in physical units, for the bins of one or more spectra taken as one observation
async function retrieve(model, spectra, rs, mp, ns) {
  const { meta, enc, smp } = model, st = meta.stats;
  const bins = spectra.flatMap(s => s.wl.map((w, i) => [w, s.width[i], s.depth[i], s.sigma[i]]));
  const nb = bins.length, tok = Float32Array.from(bins.flat());
  const sys = [Math.log10(rs), Math.log10(mp)].map((v, i) => (v - st.system_mean[i]) / st.system_std[i]);
  const ctx = (await enc.run({ tokens: new ort.Tensor("float32", tok, [1, nb, 4]), mask: new ort.Tensor("float32", new Float32Array(nb).fill(1), [1, nb]),
                               system: new ort.Tensor("float32", Float32Array.from(sys), [1, 2]) })).context.data;
  const C = ctx.length + 2, c = new Float32Array(ns * C), u = new Float32Array(ns * D);
  for (let i = 0; i < ns; i++) { c.set(ctx, i * C); c.set(sys, i * C + ctx.length); }
  for (let i = 0; i < u.length; i++) u[i] = 2 * Math.random() - 1;
  const z = (await smp.run({ c: new ort.Tensor("float32", c, [ns, C]), u: new ort.Tensor("float32", u, [ns, D]) })).x.data;
  const x = new Float32Array(ns * D);
  for (let i = 0; i < ns * D; i++) x[i] = z[i] * st.y_std[i % D] + st.y_mean[i % D];
  return x;
}

const quantile = (v, q) => { const i = (v.length - 1) * q, a = Math.floor(i); return v[a] + (v[Math.min(a + 1, v.length - 1)] - v[a]) * (i - a); };
const fmt = x => Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : Math.abs(x) >= 0.1 || x === 0 ? x.toFixed(2) : x.toPrecision(2);

// separable Gaussian blur of an nb x nb histogram (sigma in bins), zero outside
function smooth(h, nb, sig) {
  const r = Math.ceil(3 * sig), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sig) ** 2));
  const pass = (src, dx, dy) => {
    const out = new Float64Array(nb * nb);
    for (let a = 0; a < nb; a++) for (let b = 0; b < nb; b++) {
      let v = 0;
      for (let t = -r; t <= r; t++) { const aa = a + t * dy, bb = b + t * dx; if (aa >= 0 && aa < nb && bb >= 0 && bb < nb) v += k[t + r] * src[aa * nb + bb]; }
      out[a * nb + b] = v;
    }
    return out;
  };
  return pass(pass(h, 1, 0), 0, 1);
}

// contour lines enclosing each probability mass in `levels`, by marching squares on bin centres;
// the panel is P wide and PH high (square unless PH is given)
function contours(g, h, nb, X0, Y0, P, levels, PH = P) {
  const desc = Float64Array.from(h).sort().reverse(), total = desc.reduce((a, b) => a + b, 0);
  const thresholds = levels.map(p => { let c = 0; for (const v of desc) { c += v; if (c >= p * total) return v; } return desc.at(-1); });
  const N = nb + 2, z = new Float64Array(N * N);  // zero border so contours close at the panel edge
  for (let a = 0; a < nb; a++) for (let b = 0; b < nb; b++) z[(a + 1) * N + b + 1] = h[a * nb + b];
  const px = b => X0 + (b - 0.5) * P / nb, py = a => Y0 + PH - (a - 0.5) * PH / nb;  // grid node -> canvas
  g.save(); g.beginPath(); g.rect(X0, Y0, P, PH); g.clip();
  for (const t of thresholds) {
    g.beginPath();
    for (let a = 0; a < N - 1; a++) for (let b = 0; b < N - 1; b++) {
      const v = [z[a * N + b], z[a * N + b + 1], z[(a + 1) * N + b + 1], z[(a + 1) * N + b]];  // corners, counter-clockwise
      const c = [[a, b], [a, b + 1], [a + 1, b + 1], [a + 1, b]], pts = [];
      for (let e = 0; e < 4; e++) {  // where the level crosses each edge
        const v0 = v[e], v1 = v[(e + 1) % 4];
        if ((v0 >= t) !== (v1 >= t)) {
          const f = (t - v0) / (v1 - v0), [a0, b0] = c[e], [a1, b1] = c[(e + 1) % 4];
          pts.push([px(b0 + f * (b1 - b0)), py(a0 + f * (a1 - a0))]);
        }
      }
      for (let q = 0; q + 1 < pts.length; q += 2) { g.moveTo(...pts[q]); g.lineTo(...pts[q + 1]); }  // saddles: pair edges in order
    }
    g.stroke();
  }
  g.restore();
}

// PNG data URL of the corner plot of samples x [n, D] (physical units): histograms with their 16/50/84 % lines, 68/95 % contours
// W x H: the box to fit with square panels (default 140 px panels); dims: the parameters to show, in order
function plotCorner(meta, x, n, W, H, dims = LABELS.map((_, d) => d)) {
  const N = dims.length, G = 6, L = 60, B = 55, T = 30, R = 10;
  const PX = Math.max(20, Math.min(W ? (W - L - R - (N - 1) * G) / N : 140, H ? (H - T - B - (N - 1) * G) / N : 140)), PY = PX;
  const [c, g] = canvas(L + N * PX + (N - 1) * G + R, T + N * PY + (N - 1) * G + B), NB = 40, st = meta.stats;
  const ox = col => L + col * (PX + G), oy = row => T + row * (PY + G);
  const cols = Array.from({ length: D }, (_, d) => { const v = new Float64Array(n); for (let k = 0; k < n; k++) v[k] = x[k * D + d]; return v; });
  const sorted = cols.map(v => Float64Array.from(v).sort()), q = sorted.map(s => [0.16, 0.5, 0.84].map(p => quantile(s, p)));
  // axes: 0.2-99.8 % of the samples, padded 5 %, inside the allowed range
  const lo = [], hi = [];
  for (let d = 0; d < D; d++) {
    const a = quantile(sorted[d], 0.002), b = quantile(sorted[d], 0.998), pad = 0.05 * (b - a || st.y_std[d] * 0.01);
    lo[d] = Math.max(st.y_mean[d] - st.y_std[d], a - pad); hi[d] = Math.min(st.y_mean[d] + st.y_std[d], b + pad);
  }
  const bin = (v, d) => Math.min(NB - 1, Math.max(0, Math.floor((v - lo[d]) / (hi[d] - lo[d]) * NB)));
  const inr = (v, d) => v >= lo[d] && v <= hi[d];
  for (let row = 0; row < N; row++) for (let col = 0; col <= row; col++) {
    const i = dims[row], j = dims[col], X0 = ox(col), Y0 = oy(row);
    g.strokeStyle = "#000"; g.strokeRect(X0, Y0, PX, PY);
    if (i === j) {
      const h = new Array(NB).fill(0); cols[i].forEach(v => { if (inr(v, i)) h[bin(v, i)]++; });
      const m = Math.max(...h), y = k => Y0 + PY - k / m * (PY - 6);
      g.fillStyle = "#555"; h.forEach((k, b) => g.fillRect(X0 + b * PX / NB, y(k), PX / NB - 0.5, Y0 + PY - y(k)));
      g.strokeStyle = "#c00"; g.setLineDash([3, 3]);
      q[i].forEach(v => { const px = X0 + (v - lo[i]) / (hi[i] - lo[i]) * PX; g.beginPath(); g.moveTo(px, Y0); g.lineTo(px, Y0 + PY); g.stroke(); });
      g.setLineDash([]); g.fillStyle = "#000"; g.textAlign = "center"; g.font = "11px sans-serif";
      if (PX >= 90) g.fillText(`${fmt(q[i][1])} +${fmt(q[i][2] - q[i][1])} -${fmt(q[i][1] - q[i][0])}`, X0 + PX / 2, Y0 - 6);  // (no room in small panels)
    } else {
      const h = new Float64Array(NB * NB), a = cols[i], b = cols[j];
      for (let k = 0; k < n; k++) if (inr(a[k], i) && inr(b[k], j)) h[bin(a[k], i) * NB + bin(b[k], j)]++;
      g.strokeStyle = "#000"; g.lineWidth = 1.4;
      contours(g, smooth(h, NB, 1.2), NB, X0, Y0, PX, [0.68, 0.95], PY);
      g.lineWidth = 1;
    }
    g.fillStyle = "#000"; g.font = "10px sans-serif";
    const nt = PX >= 160 ? 4 : 1;  // tick intervals a side: the two ends, or 5 ticks in big panels
    if (row === N - 1) {  // x ticks and label
      if (PX >= 60) for (let k = 0; k <= nt; k++) {
        const x = X0 + PX * k / nt;
        if (nt > 1) { g.beginPath(); g.moveTo(x, Y0 + PY); g.lineTo(x, Y0 + PY - 4); g.stroke(); }
        g.textAlign = k === 0 ? "left" : k === nt ? "right" : "center"; g.fillText(fmt(lo[j] + (hi[j] - lo[j]) * k / nt), x, Y0 + PY + 12);
      }
      g.textAlign = "center"; g.font = "12px sans-serif"; g.fillText(LABELS[j], X0 + PX / 2, Y0 + PY + 32);
    }
    if (col === 0 && row > 0) {  // y ticks and label
      g.textAlign = "right";
      if (PY >= 40) for (let k = 0; k <= nt; k++) {
        const y = Y0 + PY - PY * k / nt;
        if (nt > 1) { g.beginPath(); g.moveTo(X0, y); g.lineTo(X0 + 4, y); g.stroke(); }
        g.fillText(fmt(lo[i] + (hi[i] - lo[i]) * k / nt), X0 - 3, k === 0 ? Y0 + PY : k === nt ? Y0 + 9 : y + 4);  // ends inward
      }
      g.save(); g.translate(X0 - 38, Y0 + PY / 2); g.rotate(-Math.PI / 2); g.textAlign = "center"; g.font = "12px sans-serif"; g.fillText(LABELS[i], 0, 0); g.restore();
    }
  }
  return c.toDataURL("image/png");
}

// [D][16 %, 50 %, 84 %] of samples x [n, D]
function summarise(x, n) {
  return Array.from({ length: D }, (_, d) => {
    const v = new Float64Array(n); for (let k = 0; k < n; k++) v[k] = x[k * D + d]; v.sort();
    return [0.16, 0.5, 0.84].map(p => quantile(v, p));
  });
}
