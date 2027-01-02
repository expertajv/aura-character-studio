// clothes.js — her two garments, a skin-fit T-shirt and straight jeans, as real surfaces standing off her body.
// Each is cut from her own smooth body mesh (the shirt hugs her, the legs of the jeans run straight down from the knee),
// pulled taut over hollows, creased, and carried by her bones. Seams,
// pockets, ribbing and weave are drawn per pixel. No three.js here: main.js draws them.
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

// the cut: every length is in metres for a pelvis unit of 1, measured from her joints
// neck: 'tee' crew, 'vneck' or 'scoop'
export function cutOf(SK, neck = 'tee', tuck = false) {
  const u = SK.pelvis.u ?? 1, tilt = neck === 'scoop' ? -1 : -0.62, nk = SK.neck.t, pv = SK.pelvis.t, arm = {};
  for (const sd of ['L', 'R']) {
    const s = SK['upperArm_' + sd].t, e = SK['forearm_' + sd].t, d = [e[0] - s[0], e[1] - s[1], e[2] - s[2]], l = Math.hypot(...d);
    arm[sd] = {s, d: d.map(x => x / l), l};
  }
  const ankle = SK.foot_L.t[1];
  return {u, nk, pv, arm, sleeve: arm.L.l * 0.5, vee: neck === 'vneck' ? 0.064 * u : 0, hem: pv[1] - 0.03 * u, waist: pv[1] + 0.088 * u, tuck, cuff: tuck ? bootTop(SK) - 0.005 * u : ankle - 0.012 * u,
    hip: SK.thigh_L.t, knee: SK.shin_L.t, ankle: SK.foot_L.t,
    // the neckline: a plane tipped forward through the base of her neck (y = a + b * z), and how far out it reaches
    neck: [nk[1] - 0.008 * u - nk[2] * tilt, tilt, nk[2] + 0.008 * u, (neck === 'scoop' ? 0.1 : 0.088) * u]};
}
export const neckDist = (c, x, y, z) => Math.max((c.neck[0] + c.neck[1] * z - y) * 0.85, Math.hypot(x, z - c.neck[2]) - c.neck[3]);

function sub(src, keep) { // the part of the mesh whose points are all kept, renumbered: only its biggest piece (no scraps)
  const up = new Int32Array(src.n).map((_, i) => i), find = v => { while (up[v] !== v) v = up[v] = up[up[v]]; return v; }, size = new Map();
  for (let t = 0; t < src.idx.length; t += 3) { const a = src.idx[t], b = src.idx[t + 1], c = src.idx[t + 2]; if (keep[a] && keep[b] && keep[c]) { up[find(a)] = find(b); up[find(b)] = find(c); } }
  let big = -1, most = 0; for (let v = 0; v < src.n; v++) if (keep[v]) { const f = find(v), k = (size.get(f) ?? 0) + 1; size.set(f, k); if (k > most) { most = k; big = f; } }
  for (let v = 0; v < src.n; v++) if (keep[v] && find(v) !== big) keep[v] = 0;
  const map = new Int32Array(src.n).fill(-1), from = [], idx = [];
  for (let t = 0; t < src.idx.length; t += 3) {
    const a = src.idx[t], b = src.idx[t + 1], c = src.idx[t + 2]; if (!keep[a] || !keep[b] || !keep[c]) continue;
    for (const v of [a, b, c]) { if (map[v] < 0) { map[v] = from.length; from.push(v); } idx.push(map[v]); }
  }
  return {from: Int32Array.from(from), idx: Uint32Array.from(idx)};
}
function neighbours(n, idx) {
  const s = Array.from({length: n}, () => new Set()), cnt = new Map(), key = (a, b) => a < b ? a * 1e6 + b : b * 1e6 + a;
  for (let t = 0; t < idx.length; t += 3) for (let j = 0; j < 3; j++) { const k = key(idx[t + j], idx[t + (j + 1) % 3]); cnt.set(k, (cnt.get(k) ?? 0) + 1); }
  for (let t = 0; t < idx.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { s[idx[t + a]].add(idx[t + b]); s[idx[t + b]].add(idx[t + a]); }
  // an open edge only smooths along itself, so a hem keeps its width instead of curling in
  const rim = new Map(); for (const [k, c] of cnt) if (c === 1) { const a = Math.floor(k / 1e6), b = k % 1e6; for (const [x, y] of [[a, b], [b, a]]) { if (!rim.has(x)) rim.set(x, new Set()); rim.get(x).add(y); } }
  for (const [v, w] of rim) s[v] = w;
  const st = new Int32Array(n + 1), li = []; for (let v = 0; v < n; v++) { for (const w of s[v]) li.push(w); st[v + 1] = li.length; }
  return {st, li: Int32Array.from(li)};
}
// cloth pulls straight across hollows: each point moves toward the middle of its neighbours, but never into her skin
function taut(P, B, N, nb, pad, times, amt) {
  const n = P.length / 3, Q = new Float32Array(P.length);
  for (let it = 0; it < times; it++) {
    for (let v = 0; v < n; v++) {
      const a = nb.st[v], b = nb.st[v + 1], k = 3 * v; let x = 0, y = 0, z = 0;
      for (let i = a; i < b; i++) { const w = 3 * nb.li[i]; x += P[w]; y += P[w + 1]; z += P[w + 2]; }
      const m = b - a || 1, s = b > a ? amt : 0;
      x = P[k] + (x / m - P[k]) * s; y = P[k + 1] + (y / m - P[k + 1]) * s; z = P[k + 2] + (z / m - P[k + 2]) * s;
      const d = (x - B[k]) * N[k] + (y - B[k + 1]) * N[k + 1] + (z - B[k + 2]) * N[k + 2], h = (pad.length ? pad[v] : pad) - d;
      if (h > 0) { x += N[k] * h; y += N[k + 1] * h; z += N[k + 2] * h; }
      Q[k] = x; Q[k + 1] = y; Q[k + 2] = z;
    }
    P.set(Q);
  }
}
function normals(P, idx) {
  const N = new Float32Array(P.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = 3 * idx[t], b = 3 * idx[t + 1], c = 3 * idx[t + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const k of [a, b, c]) { N[k] += x; N[k + 1] += y; N[k + 2] += z; }
  }
  for (let k = 0; k < N.length; k += 3) { const l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1; N[k] /= l; N[k + 1] /= l; N[k + 2] /= l; }
  return N;
}
// how far out the body reaches round a vertical axis, by height and angle; hang > 0 lets cloth fall from the widest
// place above (it comes back in by at most hang per metre)
const BINS = 72;
function reach(P, use, cx, cz, y1, y0, step, pad, hang, blur, wide = 2) {
  const H = Math.ceil((y1 - y0) / step) + 1, G = new Float32Array(H * BINS);
  for (let v = 0; v < P.length / 3; v++) {
    if (!use(v)) continue; const y = P[3 * v + 1], i = Math.round((y1 - y) / step); if (i < 0 || i >= H) continue;
    const dx = P[3 * v] - cx, dz = P[3 * v + 2] - cz, j = (Math.round(Math.atan2(dz, dx) / TAU * BINS) + BINS) % BINS, r = Math.hypot(dx, dz);
    if (r > G[i * BINS + j]) G[i * BINS + j] = r;
  }
  for (let i = 0; i < H; i++) {
    const row = G.subarray(i * BINS, (i + 1) * BINS);
    for (let it = 0; it < 12; it++) { const c = row.slice(); for (let j = 0; j < BINS; j++) if (!c[j]) row[j] = Math.max(c[(j + 1) % BINS], c[(j + BINS - 1) % BINS]); }
    for (let j = 0; j < BINS; j++) row[j] = Math.max(row[j] + pad, i && hang >= 0 ? G[(i - 1) * BINS + j] - hang * step : 0);
    for (let it = 0; it < blur; it++) { const c = row.slice(); for (let j = 0; j < BINS; j++) row[j] = Math.max(c[j], (c[(j + 1) % BINS] + c[(j + BINS - 1) % BINS] + c[(j + 2) % BINS] + c[(j + BINS - 2) % BINS]) / 4); }
  }
  const S = new Float32Array(G.length); // softened up and down and round, so no row or column shows
  for (let i = 0; i < H; i++) for (let j = 0; j < BINS; j++) { let a = 0, w = 0; for (let di = -wide; di <= wide; di++) for (let dj = -2; dj <= 2; dj++) { const ii = Math.min(H - 1, Math.max(0, i + di)), k = wide + 1 - Math.max(Math.abs(di), Math.abs(dj)); a += G[ii * BINS + (j + dj + BINS) % BINS] * k; w += k; } S[i * BINS + j] = a / w; }
  return (x, y, z) => {
    const f = Math.min(H - 1.001, Math.max(0, (y1 - y) / step)), i = Math.floor(f), t = f - i; let g = Math.atan2(z - cz, x - cx) / TAU * BINS; g = (g + BINS) % BINS;
    const j = Math.floor(g) % BINS, j1 = (j + 1) % BINS, s = g - Math.floor(g), at = ii => mix(S[ii * BINS + j], S[ii * BINS + j1], s);
    return mix(at(i), at(i + 1), t);
  };
}
function pack(src, cut, P, B, loose, remap) {
  const n = cut.from.length, N = normals(P, cut.idx), si = new Uint16Array(4 * n), sw = new Float32Array(4 * n), jig = new Float32Array(2 * n);
  for (let v = 0; v < n; v++) {
    const o = cut.from[v], m = new Map();
    for (let k = 0; k < 4; k++) { const w = src.sw[4 * o + k]; if (w > 0) { const b = src.si[4 * o + k], [to, q] = remap[b] ?? [b, 1]; m.set(to, (m.get(to) ?? 0) + w * q); if (q < 1) m.set(b, (m.get(b) ?? 0) + w * (1 - q)); } } // remap: bone -> [other bone, share moved to it]
    const top = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4), tot = top.reduce((a, b) => a + b[1], 0) || 1; top.forEach(([b, w], k) => { si[4 * v + k] = b; sw[4 * v + k] = w / tot; });
    jig[2 * v] = src.jig[2 * o]; jig[2 * v + 1] = src.jig[2 * o + 1];
  }
  return {pos: P, nor: N, idx: cut.idx, si, sw, jig, loose};
}
function gather(src, from) {
  const n = from.length, B = new Float32Array(3 * n), N = new Float32Array(3 * n);
  for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) { B[3 * v + k] = src.pos[3 * from[v] + k]; N[3 * v + k] = src.nor[3 * from[v] + k]; }
  return {B, N};
}

// a skin-fit T-shirt: her own surface a few millimetres out, pulled smooth over the hollows, and moving exactly as she does
export function buildTop(src, SK, c, remap) {
  const {u, hem, arm, sleeve} = c, keep = new Uint8Array(src.n), P0 = src.pos;
  const along = (x, y, z) => { const a = arm[x * arm.L.s[0] >= 0 ? 'L' : 'R']; return (x - a.s[0]) * a.d[0] + (y - a.s[1]) * a.d[1] + (z - a.s[2]) * a.d[2]; };
  const headW = v => { let w = 0; for (let k = 4 * v; k < 4 * v + 4; k++) if (src.si[k] === src.head) w += src.sw[k]; return w; };
  c.chin = 1e9; for (let v = 0; v < src.n; v++) if (P0[3 * v + 2] > c.neck[2] + 0.03 * u && headW(v) > 0.2) c.chin = Math.min(c.chin, P0[3 * v + 1]);
  for (let v = 0; v < src.n; v++) {
    const x = P0[3 * v], y = P0[3 * v + 1], z = P0[3 * v + 2], aw = Math.max(0, src.zone[v]);
    if (y > c.nk[1] + 0.06 * u || headW(v) > 0.2) continue; // not her head, nor the underside of her chin
    keep[v] = aw > 0.4 ? along(x, y, z) < sleeve + 0.05 * u : y > hem - 0.05 * u && neckDist(c, x, y, z) > -0.03 * u;
  }
  const cut = sub(src, keep), {B, N} = gather(src, cut.from), n = cut.from.length, P = new Float32Array(3 * n), loose = new Float32Array(n), nb = neighbours(n, cut.idx);
  const aw = Float32Array.from(cut.from, v => Math.max(0, src.zone[v])), y1 = SK.chest.t[1] + 0.18 * u, cz = SK.pelvis.t[2];
  // low: over the hips, where it lies on the jeans. mid: the chest and midriff, where the cloth spans the hollows
  const low = v => (1 - sst(c.pv[1], c.pv[1] + 0.17 * u, B[3 * v + 1])) * (1 - sst(0.05, 0.3, aw[v]));
  const mid = Float32Array.from(aw, (a, v) => { const y = B[3 * v + 1]; return sst(c.pv[1] + 0.05 * u, c.pv[1] + 0.13 * u, y) * (1 - sst(y1 - 0.1 * u, y1 - 0.02 * u, y)) * (1 - sst(0.05, 0.3, a)); });
  const G = reach(B, v => aw[v] < 0.2, 0, cz, c.waist + 0.12 * u, hem - 0.06 * u, 0.0125 * u, 0.0115 * u, -1, 5);
  // round the chest and midriff the cloth is a smooth tube on an even grid: it bridges the hollows, comes back in under the
  // bust at a limited slope, and prints no detail (her skin is not drawn there). Drawing it tight like a drumskin first
  // keeps the part under the bust from being folded over itself.
  const T = reach(B, v => aw[v] < 0.2, 0, cz, y1, hem - 0.06 * u, 0.0125 * u, 0.005 * u, 0.8, 5, 4), D = B.slice(), on = []; for (let v = 0; v < n; v++) if (mid[v] > 0.01) on.push(v);
  for (let it = 0; it < 120; it++) for (const v of on) {
    const a = nb.st[v], b = nb.st[v + 1], w = 0.95 * Math.min(1, mid[v] * 2); if (b === a) continue;
    for (let j = 0; j < 3; j++) { let s = 0; for (let i = a; i < b; i++) s += D[3 * nb.li[i] + j]; D[3 * v + j] += (s / (b - a) - D[3 * v + j]) * w; }
  }
  for (let v = 0; v < n; v++) {
    const k = 3 * v, l = low(v), pd = mix(0.0045, 0.0115, l) * (1 - mid[v]) * u; let x = D[k] + N[k] * pd, y = D[k + 1] + N[k + 1] * pd, z = D[k + 2] + N[k + 2] * pd;
    const t = Math.max(l, mid[v]), r = Math.hypot(x, z - cz) || 1e-6, R = mix(T(x, y, z), Math.max(r, G(x, y, z)), l), g = mix(r, R, t) / r;
    P[k] = x * g; P[k + 1] = y; P[k + 2] = cz + (z - cz) * g;
  }
  taut(P, B, N, nb, Float32Array.from(aw, (a, v) => (mix(0.004, 0.0105, low(v)) - 0.12 * mid[v] ** 1.5) * u), 10, 0.6);
  // and over the hips it stays outside the jeans, which span the same hollows
  for (let v = 0; v < n; v++) { const l = low(v), k = 3 * v; if (l <= 0) continue; const x = P[k], z = P[k + 2] - cz, r = Math.hypot(x, z) || 1e-6, g = mix(r, Math.max(r, G(x, P[k + 1], P[k + 2])), Math.min(1, l * 1.5)) / r; P[k] = x * g; P[k + 2] = cz + z * g; }
  // a few shallow pulls: across the waist, and from the armpit
  const F = normals(P, cut.idx), pit = [Math.abs(arm.L.s[0]), arm.L.s[1] - 0.07 * u];
  for (let v = 0; v < n; v++) {
    const k = 3 * v, x = Math.abs(P[k]), y = P[k + 1], z = P[k + 2], w = Math.exp(-(((y - c.waist - 0.04 * u) / (0.06 * u)) ** 2)) * mid[v], q = Math.exp(-((x - pit[0]) ** 2 + (y - pit[1]) ** 2) / (0.06 * u) ** 2);
    const h = (Math.sin(y / u * 120 + Math.sin(Math.atan2(z - cz, P[k]) * 3) * 1.8) * 0.0011 * w + Math.sin((y - pit[1]) / u * 130 + (x - pit[0]) / u * 90) * 0.001 * q) * u;
    for (let j = 0; j < 3; j++) P[k + j] += F[k + j] * h;
  }
  const g = pack(src, cut, P, B, loose, remap); g.arm = aw;
  // her mesh is crowded where her body creases; the cloth is shaded evenly across those places
  const M = g.nor;
  for (let it = 0; it < 16; it++) { const Q = M.slice(); for (let v = 0; v < n; v++) { const w = mid[v], a = nb.st[v], b = nb.st[v + 1]; if (!w || a === b) continue;
    for (let j = 0; j < 3; j++) { let s = 0; for (let i = a; i < b; i++) s += Q[3 * nb.li[i] + j]; M[3 * v + j] += (s / (b - a) - Q[3 * v + j]) * 0.9 * w; } } }
  for (let k = 0; k < M.length; k += 3) { const l = Math.hypot(M[k], M[k + 1], M[k + 2]) || 1; M[k] /= l; M[k + 1] /= l; M[k + 2] /= l; }
  return g;
}

export function buildJeans(src, SK, c, remap) {
  const {u, waist, cuff, hip, knee, ankle} = c, keep = new Uint8Array(src.n), P0 = src.pos;
  for (let v = 0; v < src.n; v++) { const y = P0[3 * v + 1]; keep[v] = src.zone[v] < 0.2 && y < waist + 0.035 * u && y > cuff - 0.03 * u; }
  const cut = sub(src, keep), {B, N} = gather(src, cut.from), n = cut.from.length, P = new Float32Array(3 * n), loose = new Float32Array(n), pad = 0.0055 * u;
  let crotch = 1e9; for (let v = 0; v < n; v++) if (Math.abs(B[3 * v]) < 0.01 * u && B[3 * v + 1] > knee[1] + 0.1 * u) crotch = Math.min(crotch, B[3 * v + 1]);
  c.crotch = crotch;
  const sg = Math.sign(hip[0]) || 1, axis = y => { const [a, b] = y > knee[1] ? [hip, knee] : [knee, ankle], t = Math.min(1.15, Math.max(0, (a[1] - y) / (a[1] - b[1]))); return [Math.abs(mix(a[0], b[0], t)), mix(a[2], b[2], t)]; };
  let kr = 0; for (let v = 0; v < n; v++) { const k = 3 * v, y = B[k + 1]; if (Math.abs(y - knee[1]) > 0.025 * u) continue; const [ax, az] = axis(y); kr = Math.max(kr, Math.hypot(Math.abs(B[k]) - ax, B[k + 2] - az)); }
  const Rk = kr + 0.014 * u, Rh = Math.max(Rk - 0.002 * u, 0.076 * u), cz = SK.pelvis.t[2];
  const G = reach(B, v => B[3 * v + 1] > crotch, 0, cz, waist + 0.04 * u, crotch, 0.0125 * u, pad, -1, 5);
  for (let v = 0; v < n; v++) {
    const k = 3 * v, side = B[k] >= 0 ? 1 : -1; let x = B[k] + N[k] * pad, y = B[k + 1] + N[k + 1] * pad, z = B[k + 2] + N[k + 2] * pad;
    const t = sst(crotch + 0.02 * u, crotch + 0.07 * u, y); // over the seat the denim spans the hollow between the cheeks
    if (t > 0) { const r = Math.hypot(x, z - cz) || 1e-6, g = mix(r, Math.max(r, G(x, y, z)), t) / r; x *= g; z = cz + (z - cz) * g; }
    const q = 1 - sst(crotch - 0.12 * u, crotch + 0.01 * u, y);
    if (q > 0) {
      const [ax, az] = axis(y), dx = Math.abs(B[k]) - ax, dz = B[k + 2] - az, r = Math.hypot(dx, dz) || 1e-6, kn = 1 - sst(knee[1] - 0.03 * u, knee[1] + 0.16 * u, y);
      const R = Math.max(r + pad, mix(r + 0.011 * u, mix(Rh, Rk, sst(cuff, knee[1], y)), kn));
      const X = Math.max(0.005 * u, ax + dx / r * R) * side, Z = az + dz / r * R; x = mix(x, X, q); z = mix(z, Z, q);
      if (c.tuck) { const k2 = 1 - sst(knee[1] - 0.06 * u, knee[1] + 0.12 * u, y); x = mix(x, B[k] + N[k] * 0.004 * u, k2); z = mix(z, B[k + 2] + N[k + 2] * 0.004 * u, k2); } // tucked into long boots
    }
    P[k] = x; P[k + 1] = y; P[k + 2] = z;
  }
  const nb = neighbours(n, cut.idx); taut(P, B, N, nb, pad * (c.tuck ? 0.6 : 0.9), 16, 0.6);
  // creases: stacked over the shoe, behind and across the knee, and fanning out from the crotch
  const F = normals(P, cut.idx);
  for (let v = 0; v < n; v++) {
    const k = 3 * v, x = P[k], y = P[k + 1], z = P[k + 2], [ax, az] = axis(y), th = Math.atan2(z - az, Math.abs(x) - ax), s = x > 0 ? 1.3 : 0;
    loose[v] = Math.max(0, (x - B[k]) * N[k] + (y - B[k + 1]) * N[k + 1] + (z - B[k + 2]) * N[k + 2] - pad);
    const an = 1 - sst(cuff + 0.02 * u, cuff + 0.17 * u, y), kn = Math.exp(-(((y - knee[1]) / (0.075 * u)) ** 2)), up = Math.exp(-(((y - crotch + 0.03 * u) / (0.05 * u)) ** 2)) * sst(0.5, 1, Math.abs(Math.sin(th)));
    const h = (Math.sin(y / u * 150 + Math.sin(th * 2 + s) * 2.1 + s) * 0.0032 * an + Math.sin(y / u * 105 + Math.cos(th + s) * 2.4) * 0.0022 * kn * mix(0.45, 1, sst(0.2, -0.6, Math.sin(th))) + Math.sin(y / u * 110 - Math.abs(x) / u * 55) * 0.0013 * up) * u;
    P[k] += F[k] * h; P[k + 1] += F[k + 1] * h; P[k + 2] += F[k + 2] * h;
  }
  taut(P, B, N, nb, pad * 0.8, 1, 0.3);
  let w = 0; for (let v = 0; v < n; v++) if (Math.abs(P[3 * v + 1] - c.pv[1] - 0.05 * u) < 0.015 * u) w = Math.max(w, Math.abs(P[3 * v]));
  c.halfW = w / u;
  const g = pack(src, cut, P, B, loose, remap); g.arm = new Float32Array(n); return g;
}

// the top as rows and columns round her (in the chest's frame: loc maps a point into it), for the braid to lie on
export function tubeOf(g, loc, hem, top) {
  const W = 48, H = 20, q = [0, 0, 0]; let cx = 0, cz = 0, y0 = 1e9, y1 = -1e9, m = 0; const pts = [];
  for (let k = 0; k < g.pos.length; k += 3) { if (g.pos[k + 1] < hem || g.pos[k + 1] > top || g.arm[k / 3] > 0.25) continue; loc(g.pos[k], g.pos[k + 1], g.pos[k + 2], q); pts.push(q[0], q[1], q[2]); cx += q[0]; cz += q[2]; m++; y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  if (!m) return null; cx /= m; cz /= m; const R = new Float32Array(W * H);
  for (let i = 0; i < pts.length; i += 3) { const r = Math.round((y1 - pts[i + 1]) / (y1 - y0) * (H - 1)), j = (Math.round(Math.atan2(pts[i + 2] - cz, pts[i] - cx) / TAU * W) + W) % W; R[r * W + j] = Math.max(R[r * W + j], Math.hypot(pts[i] - cx, pts[i + 2] - cz)); }
  const L = new Float32Array(W * H * 3);
  for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) { const a = j / W * TAU, k = 3 * (i * W + j); L[k] = cx + Math.cos(a) * R[i * W + j]; L[k + 1] = y1 - (y1 - y0) * i / (H - 1); L[k + 2] = cz + Math.sin(a) * R[i * W + j]; }
  return {W, H, layL: L, layC: [cx, cz]};
}

// ---- fabrics: how each shines (rough, sheen, sheen roughness) and its weave (kind: 0 jersey, 1 linen, 2 rib knit, 3 satin,
// 4 fleece; 5 denim, 6 washed denim, 7 corduroy, 8 leather)
export const TOP_FAB = {cotton: {n: 'Cotton', k: 0, r: 0.88, s: 0.25, sr: 0.8}, linen: {n: 'Linen', k: 1, r: 0.92, s: 0.15, sr: 0.9}, knit: {n: 'Rib knit', k: 2, r: 0.95, s: 0.45, sr: 0.9},
  satin: {n: 'Satin', k: 3, r: 0.34, s: 0.6, sr: 0.3}, fleece: {n: 'Fleece', k: 4, r: 1, s: 0.8, sr: 0.95}};
export const JEAN_FAB = {denim: {n: 'Denim', k: 5, r: 0.9, s: 0.1, sr: 0.9}, washed: {n: 'Washed denim', k: 6, r: 0.94, s: 0.12, sr: 0.9}, corduroy: {n: 'Corduroy', k: 7, r: 0.95, s: 0.6, sr: 0.7}, leather: {n: 'Leather', k: 8, r: 0.38, s: 0, sr: 0.5}};

export const GLSL_COMMON = `
varying vec3 vP; varying vec3 vPN; varying float vLoose; varying float vArmG;
uniform vec4 uGp; uniform vec4 uGn; uniform vec4 uGe; uniform vec3 uGs; uniform vec3 uGd; uniform vec3 uGh; uniform vec3 uGk; uniform vec3 uGa; uniform float uGf; uniform float uGc; uniform float uGo; uniform float uGv;
uniform vec4 uTh; // the opening for her tail: where (rest pose) and how wide
float gH = 0.0, gR = 0.0;
float tailHole(vec3 p){ return uTh.w > 0.0 && p.z < uTh.z + 0.07 ? length((p - uTh.xyz) * vec3(1.0, 0.92, 0.35)) - uTh.w : 1.0; }
float ch31(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float cvn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(ch31(i), ch31(i+vec3(1,0,0)), f.x), mix(ch31(i+vec3(0,1,0)), ch31(i+vec3(1,1,0)), f.x), f.y), mix(mix(ch31(i+vec3(0,0,1)), ch31(i+vec3(1,0,1)), f.x), mix(ch31(i+vec3(0,1,1)), ch31(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fine(float w, float px){ return 1.0 - smoothstep(0.25, 0.6, px / w); } // a pattern of width w fades before it shimmers
float ln(float d, float w, float e){ return 1.0 - smoothstep(w - e, w + e, abs(d)); }
// a row of stitches: a line cut into dashes along s
float stitch(float d, float s, float e){ return ln(d, 0.0007, e) * mix(0.62, smoothstep(0.15, 0.3, abs(fract(s / 0.0036) - 0.5) * 2.0 * 0.8 + 0.1), fine(0.0036, e)); }
// seen from very near: jersey stitches (a little v each), and denim twill, where a pale thread shows under every third blue one
float jersey(vec2 q, float px){ float x = abs(fract(q.x / 0.0008) - 0.5) * 2.0, y = abs(fract(q.y / 0.0007 + x * 0.5) - 0.5) * 2.0; return mix(1.0, 0.8 + 0.16 * (1.0 - x * x) + 0.12 * y, fine(0.0007, px)); }
vec2 twill(vec2 q){ vec2 g = q / 0.00055, c = floor(g), f = fract(g) - 0.5; float up = step(0.5, mod(c.x + c.y, 3.0)); return vec2(up, 1.0 - 2.6 * (up > 0.5 ? f.x * f.x : f.y * f.y)); }
float seamH(float d, float w){ return exp(-d*d/(w*w)); }
// a bound edge round it: a raised band, a row of stitches, and the cloth dipping in at the rim
void tailRing(vec3 p, float e, inout float h, inout float shade){
  float d = tailHole(p); if (d > 0.03) return; if (d < 0.0) discard;
  float band = 1.0 - smoothstep(0.0075 - e, 0.0075 + e, d); h += 0.0016 * band; shade *= mix(1.0, 0.86, band) * (1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.0015 + e, d)));
  float a = atan(p.x - uTh.x, p.y - uTh.y) * (uTh.w + 0.006); shade *= 1.0 - 0.3 * max(stitch(d - 0.0055, a, e), ln(d - 0.0078, 0.0006, e));
}
`;
// the neck, sleeve and hem edges are cut per pixel, so they stay clean lines whatever the mesh
export const GLSL_TOP = `
void garment(inout vec3 col){
  vec3 p = vP; float u = uGp.w, px = max(length(fwidth(p)), 1e-5), e = px * 0.8 + 0.0001;
  vec3 ap = vec3(abs(p.x), p.yz) - vec3(abs(uGs.x), uGs.yz); vec3 ad = vec3(abs(uGd.x), uGd.yz); float s = dot(ap, ad), rr = length(ap - ad * s);
  vec3 pe = ap - ad * s; float ra = atan(pe.z, pe.y); bool arm = vArmG > 0.5; float join = smoothstep(0.03, 0.15, abs(vArmG - 0.5));
  float eN = max((uGn.x + uGn.y * p.z - p.y) * 0.85, length(vec2(p.x, p.z - uGn.z)) - uGn.w);
  if (uGv > 0.0) eN = min(eN, max(max((uGn.x + uGn.y * p.z - uGv + 0.8 * abs(p.x) - p.y) * 0.78, abs(p.x) - 0.075 * u), uGn.z - p.z));
  float eH = p.y - uGe.x, eS = uGe.y - s;
  float edge = min(eN, arm ? eS : eH); if (edge < 0.0) discard;
  vec3 n = abs(vPN); float across = arm ? ra * 0.07 : (n.z > n.x ? p.x : p.z), down = arm ? s : p.y;
  float h = 0.0, shade = 1.0;
  if (uGf < 0.5) { float w = 0.0011; h += 0.00005 * sin(across / w * 6.283) * sin(down / w * 4.0) * fine(w, px) * 0.3; shade *= jersey(vec2(across, down), px); }
  else if (uGf < 1.5) { float w = 0.0016; float a1 = cvn(vec3(across / 0.0011, down / 0.03, 1.0)), a2 = cvn(vec3(across / 0.03, down / 0.0011, 5.0)); shade *= 1.0 - 0.13 * (a1 * a2) * fine(0.0011, px) + 0.05 * (cvn(vec3(across / 0.006, down / 0.06, 2.0)) - 0.5); h += 0.00009 * (a1 + a2) * fine(w, px); }
  else if (uGf < 2.5) { float w = 0.0046, r = 0.5 + 0.5 * cos(across / w * 6.283); h += 0.0006 * r * fine(w, px); shade *= mix(1.0, 0.8 + 0.2 * r, fine(w, px)); }
  else if (uGf > 3.5) { h += 0.00035 * cvn(p * 900.0) * fine(0.0011, px) + 0.0006 * cvn(p * 220.0) * fine(0.0045, px); shade *= 0.95 + 0.08 * cvn(p * 300.0); }
  h *= join;
  // the ribbed collar, standing a little proud, and its seam
  float cw = 0.021 * u, c = 1.0 - smoothstep(cw - e, cw + e, eN), an = atan(p.x, p.z - uGn.z) * 0.09;
  float rib = 0.5 + 0.5 * cos(an / 0.0032 * 6.283); h = mix(h, 0.0012 + 0.0004 * rib * fine(0.0032, px), c); shade *= mix(1.0, 0.9 + 0.1 * mix(0.6, rib, fine(0.0032, px)), c);
  shade *= 1.0 - 0.28 * ln(eN - cw, 0.0009, e); shade *= 1.0 - 0.12 * stitch(eN - cw - 0.004, an, e);
  // turned and twin-stitched hems
  float he = arm ? eS : eH, hw = (arm ? 0.02 : 0.024) * u, al = arm ? ra * 0.075 : across;
  h += 0.0006 * (1.0 - smoothstep(hw - 0.001, hw + 0.001, he)); shade *= 1.0 - 0.16 * max(stitch(he - hw + 0.002, al, e), stitch(he - hw + 0.0062, al, e));
  shade *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.0016 + e, edge));
  // small soft creases over the folds the mesh already has
  float sl = smoothstep(0.004, 0.03, vLoose); vec3 cp = arm ? vec3(across * 30.0, down * 20.0, 3.0) : vec3(p.x * 26.0, p.y * 7.0, p.z * 26.0);
  h += (0.0025 * cvn(cp) + 0.001 * cvn(cp * 2.3 + 7.0)) * (0.35 + 0.65 * sl) * (1.0 - c) * join;
  tailRing(p, e, h, shade);
  gH = h; col *= shade; if (!gl_FrontFacing) col *= 0.5;
}
`;
export const GLSL_JEANS = `
void garment(inout vec3 col){
  vec3 p = vP; float u = uGp.w, px = max(length(fwidth(p)), 1e-5), e = px * 0.8 + 0.0001, sx = p.x < 0.0 ? -1.0 : 1.0;
  vec3 r = (p - uGp.xyz) / u; float ax = abs(r.x), eW = uGe.z - p.y, eC = p.y - uGe.w;
  if (min(eW, eC) < 0.0) discard;
  if (uGo > 0.5 && p.y > uGe.x + 0.014 * u) discard; // under the top
  // round each leg: its own centre line, hip to knee to ankle
  vec3 a = p.y > uGk.y ? uGh : uGk, b = p.y > uGk.y ? uGk : uGa; float t = clamp((a.y - p.y) / (a.y - b.y), 0.0, 1.15);
  vec2 cc = mix(vec2(abs(a.x), a.z), vec2(abs(b.x), b.z), t), lg = vec2(abs(p.x), p.z) - cc; float th = atan(lg.y, lg.x), rad = length(lg); // 0 at the outer side, pi inside
  vec3 n = abs(vPN); float across = n.z > n.x ? p.x : p.z, h = 0.0; vec3 thr = uGf > 6.5 ? col * 0.72 : mix(vec3(0.62, 0.36, 0.13), col, 0.25); float st = 0.0, dk = 0.0;
  float leather = step(7.5, uGf), cord = step(6.5, uGf) * (1.0 - leather), den = 1.0 - max(leather, cord), wash = step(5.5, uGf) * den;
  if (den > 0.5) {
    col = mix(col, vec3(dot(col, vec3(0.3, 0.55, 0.15))), 0.28) * 0.85;
    // twill: fine diagonal ribs, uneven yarns running down, and the colour worn pale where cloth rubs
    float w = 0.0012, tw = 0.5 + 0.5 * sin((across * 1.0 + p.y * 0.8) / w * 6.283); float f = fine(w, px);
    float yarn = cvn(vec3(across / 0.0009, p.y / 0.035, 2.0)), y2 = cvn(vec3(across / 0.004, p.y / 0.09, 4.0));
    { vec2 tt = twill(vec2(across, p.y)); col *= mix(1.0, 0.45 + 0.6 * tt.y, fine(0.00055, px)); col = mix(col, col * 0.5 + vec3(0.3, 0.32, 0.34) * tt.y, (1.0 - tt.x) * 0.6 * fine(0.00055, px)); f *= 1.0 - 0.7 * fine(0.00055, px); }
    h += 0.00006 * tw * f; col *= 1.0 + 0.16 * (tw - 0.5) * f + 0.2 * (yarn - 0.5) * fine(0.0009, px) + 0.12 * (y2 - 0.5);
    float fr = smoothstep(0.25, 0.95, sin(th)) * smoothstep(uGk.y - 0.13*u, uGk.y + 0.04*u, p.y) * (1.0 - smoothstep(-0.14, -0.02, r.y)), bk = smoothstep(0.2, 0.9, -r.z * 9.0) * smoothstep(-0.16, -0.08, r.y) * (1.0 - smoothstep(-0.03, 0.03, r.y)) * 0.7;
    float wr = clamp(max(fr, bk) * (0.75 + 0.5 * cvn(p * 22.0)), 0.0, 1.0);
    col = mix(col, mix(col, vec3(0.66, 0.71, 0.77), 0.45), wr * mix(0.3, 0.8, wash)); col = mix(col, mix(col, vec3(0.7, 0.76, 0.82), 0.3), wash * 0.8);
    col *= 1.0 - 0.1 * wash * cvn(p * 9.0);
  } else if (cord > 0.5) { float w = 0.0042, c = 0.5 + 0.5 * cos((p.y > uGp.y - 0.11*u ? across : th * rad) / w * 6.283), f = fine(w, px) * smoothstep(0.0, 0.02, abs(p.y - uGp.y + 0.11*u)); h += 0.0009 * sqrt(c) * f; col *= mix(0.92, 0.72 + 0.34 * c, f); }
  else { h += 0.00025 * cvn(p * 520.0) * fine(0.002, px) + 0.00018 * cvn(p * 160.0) * fine(0.006, px); }
  #define ROW(d, s) st = max(st, stitch(d, s, e))
  float legs = 1.0 - smoothstep(-0.13, -0.11, r.y), wb = uGe.z - 0.036 * u, inW = step(wb, p.y);
  // side seam, and the felled inner seam with its two rows
  { float d = lg.y * step(0.0, lg.x) + (1.0 - step(0.0, lg.x)) ; d = p.y > wb ? 1.0 : d; dk = max(dk, ln(d, 0.0008, e)); h += 0.0011 * seamH(d - 0.004, 0.0035); }
  { float d = lg.x < 0.0 ? lg.y : 1.0; d = mix(1.0, d, step(0.5, legs)); dk = max(dk, 0.8 * ln(d, 0.0008, e)); h += 0.0011 * seamH(d, 0.0045); ROW(d - 0.003, p.y); ROW(d + 0.0035, p.y); }
  if (inW > 0.5) { // waistband
    h += 0.0014 * smoothstep(0.0, 0.002, p.y - wb); ROW(eW - 0.0035, across); ROW(p.y - wb - 0.003, across);
    if (r.z > 0.0) { dk = max(dk, ln(p.x - 0.006, 0.0008, e)); }
  } else {
    dk = max(dk, ln(wb - p.y, 0.0012, e));
    if (r.z > 0.0) {
      // the fly with its curved stitching, and the scooped front pockets
      dk = max(dk, ln(p.x, 0.0008, e) * step(-0.115, r.y)); h += 0.0008 * smoothstep(-0.001, 0.001, p.x) * smoothstep(0.03 * u + 0.001, 0.03 * u - 0.001, p.x) * smoothstep(-0.075, -0.06, r.y);
      float fy = -0.035, fx = r.y > fy ? p.x - 0.032 * u : (length(vec2(r.x, r.y - fy) / vec2(1.0, 1.25)) - 0.032) * u; if (r.x > 0.0 && r.y > -0.08) { ROW(fx, p.y); ROW(fx + 0.0055, p.y); }
      vec2 pc = (vec2(ax, r.y) - vec2(uGc, 0.05)) / vec2(0.066, 0.075); float d = (length(pc) - 1.0) * 0.066 * u; if (ax < uGc + 0.02) { dk = max(dk, ln(d, 0.0011, e)); h += 0.0013 * smoothstep(-0.001, 0.001, d) * (1.0 - smoothstep(0.0, 0.02, d)); ROW(d - 0.0035, p.y + p.x); ROW(d - 0.009, p.y + p.x); }
      vec2 rv = abs(vec2(ax - uGc + 0.066, r.y - 0.045)) * u; if (length(rv) < 0.0035) { col = vec3(0.62, 0.36, 0.2); h += 0.0016; gR = 1.0; }
    } else {
      // the yoke, the seat seam and two patch pockets
      float yk = r.y - 0.022 + 0.16 * (0.09 - ax) * 0.55; dk = max(dk, ln(yk * u, 0.0009, e)); h += 0.0008 * seamH(yk * u - 0.004, 0.0035); ROW(yk * u - 0.0035, across); ROW(yk * u - 0.009, across);
      dk = max(dk, ln(p.x, 0.0009, e)); ROW(p.x - 0.0035, p.y); ROW(p.x - 0.009, p.y);
      vec2 q = vec2(ax - 0.076, r.y + 0.052); q.x += q.y * 0.08; float half_ = 0.052 + 0.10 * (q.y), bot = -0.062 + 0.28 * abs(q.x); // wider at the top, a shallow point below
      float d = min(min(half_ - abs(q.x), 0.052 - q.y), q.y - bot) * u; float ins = smoothstep(-0.0008, 0.0008, d); h += 0.0016 * ins; dk = max(dk, 0.9 * ln(d, 0.0012, e)); ROW(d - 0.003, p.y + p.x); ROW(d - 0.008, p.y + p.x); ROW((0.052 - q.y) * u - 0.016 + (d > 0.0 ? 0.0 : 1.0), across);
    }
  }
  // belt loops and the button
  { float x = r.z > 0.0 ? ax - 0.07 : min(ax, abs(ax - 0.085)); float d = 0.005 - abs(x); if (d * u > -e && p.y > wb - 0.006 && eW > 0.0015) { float k = smoothstep(-e, e, d * u); h += 0.0022 * k; dk = max(dk, 0.7 * ln(d * u, 0.0008, e)); ROW(d * u - 0.0016, p.y); } }
  if (r.z > 0.0) { float d = length(vec2(p.x - 0.018 * u, p.y - wb - 0.018 * u)); if (d < 0.0085) { col = vec3(0.66, 0.42, 0.24) * (0.75 + 0.25 * step(0.0035, d)); h += 0.003 * sqrt(1.0 - d * d / 0.0000723); gR = 1.0; st = 0.0; dk = 0.0; } }
  // the turned cuff
  { float hw = 0.014 * u; h += 0.0012 * (1.0 - smoothstep(hw - 0.001, hw + 0.001, eC)); ROW(eC - hw + 0.0015, th * rad); }
  col *= 1.0 - 0.5 * dk; col = mix(col, thr, st * 0.85); h += 0.0004 * st;
  float soft = seamH(p.y - uGk.y, 0.1*u) + (1.0 - smoothstep(uGe.w, uGe.w + 0.2*u, p.y)) + 0.35; h += 0.0016 * soft * cvn(vec3(p.x * 20.0, p.y * 55.0, p.z * 20.0)) * (1.0 - inW);
  col *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.0016 + e, min(eW, eC)));
  { float ts = 1.0; tailRing(p, e, h, ts); col *= ts; }
  gH = h; if (!gl_FrontFacing) col = mix(col, vec3(dot(col, vec3(0.33))) * 1.5, 0.5) * 0.55;
}
`;

// ---- footwear: 1 sneakers, 2 high heels, 3 long boots. One surface lofted from her toes, round the ankle and up the leg
// out of sections cut through her own foot, in the foot's own frame (lx across, ly up, lz toward the toes, from the
// ankle). It is built flat on the ground; the toes are then bent up by the heel's pitch, so once the foot is tilted
// (main.js does that, and lifts her) the front of the shoe lies flat on the floor.
export const SHOES = {none: null, sneakers: {n: 'Sneakers', k: 1, heel: 0, sole: 0.017, pad: 0.007, rough: 0.75}, heels: {n: 'High heels', k: 2, heel: 0.085, sole: 0.0025, pad: 0.005, rough: 0.22}, boots: {n: 'Long boots', k: 3, heel: 0.045, sole: 0.008, pad: 0.007, rough: 0.4}};
export const bootTop = SK => SK.shin_L.t[1] - 0.075 * (SK.pelvis.u ?? 1);
export const GLSL_SHOE = `
uniform vec4 uShF; uniform vec4 uShP; uniform vec2 uShQ; // her left foot's frame; kind, sole height, where the front opening ends, scale; top edge, knee height
float shoeE(vec3 p){ // above 0 inside the shoe's edge
  vec2 d = vec2(abs(p.x) - uShF.z, p.z - uShF.w); float lz = d.x * uShF.x + d.y * uShF.y, lx = d.x * uShF.y - d.y * uShF.x, u = uShP.w;
  if (uShP.x < 1.5) return uShQ.x + 0.15 * lz - p.y;
  if (uShP.x < 2.5) { float a = uShP.y + 0.03 * u + 0.028 * u * smoothstep(0.0, -0.05 * u, lz) - p.y, b = lz - uShP.z + 3.0 * lx * lx / u, k = 0.022 * u, h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }
  return uShQ.x - p.y;
}
`;
export function buildShoe(src, SK, sd, spec, bones) {
  const u = SK.pelvis.u ?? 1, ank = SK['foot_' + sd].t, top = bootTop(SK), pos = src.pos, use = new Uint8Array(src.n), sgn = ank[0] >= 0 ? 1 : -1;
  let ys = 1e9, hz = 1e9, tz = -1e9; const ext = [];
  for (let v = 0; v < src.n; v++) { if (pos[3 * v] * sgn < 0.001 || pos[3 * v + 1] > SK.shin_L.t[1]) continue; let w = 0; for (let k = 4 * v; k < 4 * v + 4; k++) if (src.si[k] === bones.foot || src.si[k] === bones.shin) w += src.sw[k]; if (w < 0.5) continue; use[v] = 1; if (pos[3 * v + 1] < ank[1]) { ys = Math.min(ys, pos[3 * v + 1]); ext.push(v); } }
  // the way the foot points: from the middle of the heel to the middle of the toes
  for (const v of ext) { hz = Math.min(hz, pos[3 * v + 2]); tz = Math.max(tz, pos[3 * v + 2]); }
  const midX = (a, b) => { let lo = 1e9, hi = -1e9; for (const v of ext) if (pos[3 * v + 2] >= a && pos[3 * v + 2] <= b) { lo = Math.min(lo, pos[3 * v]); hi = Math.max(hi, pos[3 * v]); } return (lo + hi) / 2; };
  const len = tz - hz, dx = midX(hz + 0.68 * len, hz + 0.78 * len) - midX(hz + 0.08 * len, hz + 0.18 * len), fl = Math.hypot(dx, 0.6 * len), f = [dx / fl, 0.6 * len / fl];
  const L = new Float32Array(3 * src.n); let back = 1e9, toe = -1e9;
  for (let v = 0; v < src.n; v++) if (use[v]) { const x = pos[3 * v] - ank[0], z = pos[3 * v + 2] - ank[2]; L[3 * v] = x * f[1] - z * f[0]; L[3 * v + 1] = pos[3 * v + 1]; L[3 * v + 2] = x * f[0] + z * f[1]; }
  for (const v of ext) { back = Math.min(back, L[3 * v + 2]); toe = Math.max(toe, L[3 * v + 2]); }
  const tri = []; for (let t = 0; t < src.idx.length; t += 3) if (use[src.idx[t]] && use[src.idx[t + 1]] && use[src.idx[t + 2]]) tri.push(src.idx[t], src.idx[t + 1], src.idx[t + 2]);
  // a flat cut through the leg: the outline as little lines, and how far it reaches from a centre along a direction
  const slice = (oy, oz, Uy, Uz) => { const ny = Uz, nz = -Uy, out = [], d = v => (L[3 * v + 1] - oy) * ny + (L[3 * v + 2] - oz) * nz;
    for (let t = 0; t < tri.length; t += 3) { const q = [tri[t], tri[t + 1], tri[t + 2]], e = q.map(d), p = []; for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; if (e[i] < 0 === e[j] < 0) continue; const s = e[i] / (e[i] - e[j]), g = k => mix(L[3 * q[i] + k], L[3 * q[j] + k], s); p.push(g(0), (g(1) - oy) * Uy + (g(2) - oz) * Uz); } if (p.length === 4) out.push(p); } return out; };
  const cast = (S, cx, ch, th) => { const c = Math.cos(th), s = Math.sin(th); let best = 0; for (const [ax, ay, bx, by] of S) { const x0 = ax - cx, y0 = ay - ch, ex = bx - ax, ey = by - ay, den = c * ey - s * ex; if (Math.abs(den) < 1e-9) continue; const r = (x0 * ey - y0 * ex) / den, m = (x0 * s - y0 * c) / den; if (m >= -1e-4 && m <= 1.0001 && r > best) best = r; } return best; };
  const A = 44, TH = j => j / A * TAU, rows = [], up = Math.PI / 2, ball = back + 0.70 * (toe - back), pad = spec.pad * u;
  const measure = (oy, oz, Uy, Uz, ch) => { const S = slice(oy, oz, Uy, Uz), cx = (cast(S, 0, ch, 0) - cast(S, 0, ch, Math.PI)) / 2, r = new Float32Array(A); for (let j = 0; j < A; j++) r[j] = cast(S, cx, ch, TH(j)); for (let it = 0; it < 6; it++) for (let j = 0; j < A; j++) if (!r[j]) r[j] = Math.max(r[(j + 1) % A], r[(j + A - 1) % A]); return {oy, oz, Uy, Uz, ch, cx, r}; };
  const yv = ank[1] + 0.02 * u, zv = cast(slice(yv, 0, 0, 1), 0, 0, up) + 0.022 * u;
  if (spec.k === 3) for (let i = 0; i < 20; i++) rows.push(measure(mix(top + 0.004 * u, yv + 0.01 * u, i / 19), 0, 0, 1, 0)); // the shaft, from the top down
  for (let i = 0; i <= 14; i++) { const al = (1 - i / 14) * up, Uy = Math.cos(al), Uz = Math.sin(al), R = cast(slice(yv, zv, Uy, Uz), 0, 0, -up) || 0.05 * u; rows.push(measure(yv, zv, Uy, Uz, -R / 2)); } // fanned round the ankle
  for (let i = 1; i <= 10; i++) { const z = mix(zv, ball, i / 10), S = slice(ys, z, 1, 0), h = cast(S, 0, 0.012 * u, up) + 0.012 * u; rows.push(measure(ys, z, 1, 0, h / 2)); }
  // the toe box: its own shape, pointed or round
  const B = rows[rows.length - 1], aB = (B.r[0] + B.r[A / 2]) / 2, hB = B.ch * 2, tip = toe + (spec.k === 2 ? 0.022 : 0.006) * u, hT = (spec.k === 2 ? 0.02 : spec.k === 1 ? 0.04 : 0.036) * u;
  for (let i = 1; i <= 16; i++) { const s = 1 - (1 - i / 16) ** 1.6, a = Math.max(1e-4, aB * (spec.k === 2 ? (1 - s ** 1.7) ** 0.72 : (1 - s ** 2.8) ** 0.5)), h = mix(hB, hT, sst(0, 0.85, s)) * Math.max(0.02, (1 - s ** 8) ** 0.5), r = new Float32Array(A), k = sst(0, 0.35, s), n = 2.5;
    for (let j = 0; j < A; j++) { const c = Math.abs(Math.cos(TH(j))) / a, e = Math.abs(Math.sin(TH(j))) / (h / 2); r[j] = mix(B.r[j], (c ** n + e ** n) ** (-1 / n), k); }
    rows.push({oy: ys, oz: mix(ball, tip, s), Uy: 1, Uz: 0, ch: h / 2, cx: mix(B.cx, 0.1 * B.cx - sgn * 0.004 * u, s), r, toe: s}); }
  const P = [], part = [], I = [], W = []; let phi = 0; if (spec.heel) phi = Math.asin(Math.min(0.75, spec.heel * u / (ball - back - 0.02 * u)));
  const add = (x, y, z, pt) => { P.push(x, y, z); part.push(pt); W.push(pt ? 0 : sst(ank[1] - 0.005 * u, ank[1] + 0.05 * u, y)); return part.length - 1; };
  const grid = rows.map(o => { const g = new Float32Array(3 * A); for (let j = 0; j < A; j++) { const th = TH(j), r = o.r[j] + pad * (o.toe ? 1 - 0.6 * o.toe : 1), h = o.ch + Math.sin(th) * r; g[3 * j] = o.cx + Math.cos(th) * r; g[3 * j + 1] = Math.max(ys, o.oy + h * o.Uy); g[3 * j + 2] = o.oz + h * o.Uz; } return g; });
  for (let it = 0; it < (spec.k === 2 ? 4 : 7); it++) { const Q = grid.map(g => g.slice()); for (let i = 1; i < rows.length - 1; i++) { if (rows[i].toe > 0.5) continue; for (let j = 0; j < A; j++) for (let k = 0; k < 3; k++) { const a = 3 * j + k, m = (Q[i - 1][a] + Q[i + 1][a] + Q[i][3 * ((j + 1) % A) + k] + Q[i][3 * ((j + A - 1) % A) + k]) / 4; grid[i][a] = mix(Q[i][a], m, 0.55); } } }
  rows.forEach((o, i) => { for (let j = 0; j < A; j++) { add(grid[i][3 * j], grid[i][3 * j + 1], grid[i][3 * j + 2], 0);
    if (i) { const a = (i - 1) * A + j, b = (i - 1) * A + (j + 1) % A, c = i * A + j, d = i * A + (j + 1) % A; I.push(a, b, c, b, d, c); } } });
  // the sole: an outline along the foot, given its thickness
  const N = 40, so = (spec.k === 1 ? 0.005 : spec.k === 3 ? 0.003 : -0.0045) * u, tk = spec.sole * u, yt = ys + (spec.k === 1 ? 0.012 : spec.k === 2 ? 0.0012 : 0.003) * u, line = [], low = []; let b0 = 1e9, b1 = -1e9;
  for (const g of grid) for (let j = 0; j < A; j++) if (g[3 * j + 1] < ys + 0.013 * u) { low.push([g[3 * j], g[3 * j + 2]]); b0 = Math.min(b0, g[3 * j + 2]); b1 = Math.max(b1, g[3 * j + 2]); }
  b0 -= so; b1 += so; const rb = 0.024 * u, rt = (spec.k === 2 ? 0.006 : 0.03) * u;
  for (let i = 0; i <= N; i++) { const z = mix(b0, b1, (1 - Math.cos(i / N * Math.PI)) / 2), q = Math.min(b1 - rt * 0.8, Math.max(b0 + rb * 0.8, z)); let lo = 1e9, hi = -1e9;
    for (const [x, c] of low) if (Math.abs(c - q) < 0.008 * u) { lo = Math.min(lo, x); hi = Math.max(hi, x); } if (lo > hi) { lo = line.length ? line[line.length - 1][0] : -0.02 * u; hi = line.length ? line[line.length - 1][1] : 0.02 * u; }
    const c = (lo + hi) / 2, e = z < b0 + rb ? Math.sqrt(Math.max(0, 1 - ((b0 + rb - z) / rb) ** 2)) : z > b1 - rt ? Math.sqrt(Math.max(0, 1 - ((z - b1 + rt) / rt) ** 2)) : 1;
    line.push([c + (lo - so - c) * e, c + (hi + so - c) * e, z]); }
  for (let it = 0; it < 3; it++) { const Q = line.map(l => l.slice()); for (let i = 1; i < N; i++) for (const k of [0, 1]) line[i][k] = (Q[i - 1][k] + 2 * Q[i][k] + Q[i + 1][k]) / 4; }
  const strip = (g, flip, pt = 1) => { let p; line.forEach((l, i) => { const a = add(...g(l, 0), pt), b = add(...g(l, 1), pt); if (i) { const [c, d] = p; if (flip) I.push(c, d, a, a, d, b); else I.push(c, a, d, d, a, b); } p = [a, b]; }); };
  strip((l, e) => [l[e], ys - tk, l[2]], false); strip((l, e) => [l[e], yt, l[2]], true); strip((l, e) => [l[1], e ? yt : ys - tk, l[2]], false, spec.k === 2 ? 2 : 1); strip((l, e) => [l[0], e ? yt : ys - tk, l[2]], true, spec.k === 2 ? 2 : 1);
  const bendTo = part.length;
  // the heel: straight down to the floor from under her own heel, as the tilted foot sees it
  if (phi) { const c = Math.cos(phi), s = Math.sin(phi), thin = spec.k === 2, z0 = back + (thin ? 0.0165 : 0.027) * u, cx = (line[6][0] + line[6][1]) / 2, H = (ball - z0) * s + 0.004 * u, M = 14, K = 20; let p = -1;
    for (let i = 0; i <= M; i++) { const t = i / M, R = (thin ? mix(0.0052, 0.0165, (1 - t) ** 2.6) : mix(0.0225, 0.028, (1 - t) ** 2)) * u, d = H * t, z = z0 - (thin ? 0.006 * u * Math.sin(t * Math.PI) * -1 : 0), y = ys + 0.004 * u, st = part.length;
      for (let j = 0; j < K; j++) { const a = j / K * TAU, x = Math.cos(a) * R * (thin ? 0.92 : 1), q = Math.sin(a) * R, sq = thin ? q : Math.min(q, R * 0.62); add(cx + x, y - d * c + (1 - t) * 0 - sq * s * t, z + d * s + sq * mix(1, c, t), 2); }
      if (i) for (let j = 0; j < K; j++) { const a = p + j, b = p + (j + 1) % K, e = st + j, g = st + (j + 1) % K; I.push(a, b, e, b, g, e); } p = st; }
    const m = add(cx, ys + 0.004 * u - H * c, z0 + H * s, 2); for (let j = 0; j < K; j++) I.push(p + j, p + (j + 1) % K, m); }
  // back to her own space: first the rest shape (for the edge), then with the toes bent up
  const n = part.length, rest = new Float32Array(3 * n), out = new Float32Array(3 * n), si = new Uint16Array(4 * n), sw = new Float32Array(4 * n);
  for (let v = 0; v < n; v++) { const x = P[3 * v]; let y = P[3 * v + 1], z = P[3 * v + 2]; const put = (T, y, z) => { T[3 * v] = ank[0] + x * f[1] + z * f[0]; T[3 * v + 1] = y; T[3 * v + 2] = ank[2] - x * f[0] + z * f[1]; }; put(rest, y, z);
    if (phi && v < bendTo) { const a = phi * sst(ball - 0.03 * u, ball + 0.02 * u, z), dy = y - ys, dz = z - ball; y = ys + dy * Math.cos(a) + dz * Math.sin(a); z = ball - dy * Math.sin(a) + dz * Math.cos(a); }
    put(out, y, z); si[4 * v] = bones.foot; sw[4 * v] = 1 - W[v]; si[4 * v + 1] = bones.shin; sw[4 * v + 1] = W[v]; }
  const idx = Uint32Array.from(I), yb = ys - ank[1];
  return {pos: out, nor: normals(out, idx), rest, part: Float32Array.from(part), idx, si, sw, phi, axis: [f[1], 0, -f[0]], lift: ball * Math.sin(phi) + yb * (1 - Math.cos(phi)) + tk, frame: [f[0] * sgn, f[1], Math.abs(ank[0]), ank[2]], ys, vamp: ball - (spec.k === 2 ? 0.01 : 0.004) * u};
}
