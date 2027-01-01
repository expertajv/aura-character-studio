// clothes.js — her two garments, a drop-shoulder top and straight jeans, as real surfaces standing off her body.
// Each is cut from her own smooth body mesh, loosened the way the cloth hangs (the top falls from the shoulders and the
// bust, the legs run straight down from the knee), pulled taut over hollows, creased, and carried by her bones. Seams,
// pockets, ribbing and weave are drawn per pixel. No three.js here: main.js draws them.
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

// the cut: every length is in metres for a pelvis unit of 1, measured from her joints
export function cutOf(SK) {
  const u = SK.pelvis.u ?? 1, nk = SK.neck.t, pv = SK.pelvis.t, arm = {};
  for (const sd of ['L', 'R']) {
    const s = SK['upperArm_' + sd].t, e = SK['forearm_' + sd].t, d = [e[0] - s[0], e[1] - s[1], e[2] - s[2]], l = Math.hypot(...d);
    arm[sd] = {s, d: d.map(x => x / l), l};
  }
  const ankle = SK.foot_L.t[1];
  return {u, nk, pv, arm, sleeve: arm.L.l * 0.84, hem: pv[1] - 0.035 * u, waist: pv[1] + 0.088 * u, cuff: ankle - 0.012 * u,
    hip: SK.thigh_L.t, knee: SK.shin_L.t, ankle: SK.foot_L.t,
    // the neckline: a plane tipped forward through the base of her neck (y = a + b * z), and how far out it reaches
    neck: [nk[1] - 0.008 * u - nk[2] * -0.62, -0.62, nk[2] + 0.008 * u, 0.088 * u]};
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

// spreads the bones' pull over the cloth where on(v) is above 0, so it bends in one soft sweep and not at a line
function evenPull(g, nb, on, times) {
  const n = on.length, li = [], bones = [], at = new Map(); for (let v = 0; v < n; v++) if (on[v] > 0) li.push(v);
  for (let i = 0; i < g.si.length; i++) if (g.sw[i] > 0 && !at.has(g.si[i])) { at.set(g.si[i], bones.length); bones.push(g.si[i]); }
  const K = bones.length, X = new Float32Array(n * K); for (let i = 0; i < g.si.length; i++) if (g.sw[i] > 0) X[(i >> 2) * K + at.get(g.si[i])] += g.sw[i];
  for (let it = 0; it < times; it++) for (const v of li) { const a = nb.st[v], b = nb.st[v + 1]; if (b === a) continue;
    for (let j = 0; j < K; j++) { let s = 0; for (let i = a; i < b; i++) s += X[nb.li[i] * K + j]; X[v * K + j] += (s / (b - a) - X[v * K + j]) * 0.9 * on[v]; } }
  for (const v of li) { const top = bones.map((b, j) => [b, X[v * K + j]]).sort((a, b) => b[1] - a[1]).slice(0, 4), tot = top.reduce((a, b) => a + b[1], 0) || 1; top.forEach(([b, w], k) => { g.si[4 * v + k] = b; g.sw[4 * v + k] = w / tot; }); }
}

export function buildTop(src, SK, c, remap) {
  const {u, hem, arm, sleeve} = c, keep = new Uint8Array(src.n), P0 = src.pos, sdOf = x => (x * arm.L.s[0] >= 0 ? 'L' : 'R');
  const along = (x, y, z) => { const a = arm[sdOf(x)]; return (x - a.s[0]) * a.d[0] + (y - a.s[1]) * a.d[1] + (z - a.s[2]) * a.d[2]; };
  const headW = v => { let w = 0; for (let k = 4 * v; k < 4 * v + 4; k++) if (src.si[k] === src.head) w += src.sw[k]; return w; };
  c.chin = 1e9; for (let v = 0; v < src.n; v++) if (P0[3 * v + 2] > c.neck[2] + 0.03 * u && headW(v) > 0.2) c.chin = Math.min(c.chin, P0[3 * v + 1]);
  for (let v = 0; v < src.n; v++) {
    const x = P0[3 * v], y = P0[3 * v + 1], z = P0[3 * v + 2], aw = Math.max(0, src.zone[v]);
    if (y > c.nk[1] + 0.06 * u || headW(v) > 0.2) continue; // not her head, nor the underside of her chin
    keep[v] = aw > 0.4 ? along(x, y, z) < sleeve + 0.05 * u : y > hem - 0.05 * u && neckDist(c, x, y, z) > -0.03 * u;
  }
  const cut = sub(src, keep), {B, N} = gather(src, cut.from), n = cut.from.length, P = new Float32Array(3 * n), loose = new Float32Array(n);
  const nb = neighbours(n, cut.idx);
  const aw = Float32Array.from(cut.from, v => Math.max(0, src.zone[v])), pad = 0.011 * u, y1 = SK.chest.t[1] + 0.18 * u, cz = SK.abdomen.t[2];
  const G = reach(B, v => aw[v] < 0.2, 0, cz, y1, hem - 0.07 * u, 0.0125 * u, 0.014 * u, 0.1, 12, 4);
  // the chest and midriff are first drawn tight like a drumskin, so nothing under the bust is folded over itself once it hangs
  const free = Float32Array.from(aw, (a, v) => { const y = B[3 * v + 1]; return sst(c.waist, c.waist + 0.08 * u, y) * (1 - sst(y1 - 0.1 * u, y1 - 0.02 * u, y)) * (1 - sst(0.05, 0.3, a)); });
  const D = B.slice(), on = []; for (let v = 0; v < n; v++) if (free[v] > 0.01) on.push(v);
  for (let it = 0; it < 160; it++) for (const v of on) {
    const a = nb.st[v], b = nb.st[v + 1], w = 0.95 * Math.min(1, free[v] * 2); if (b === a) continue;
    for (let j = 0; j < 3; j++) { let s = 0; for (let i = a; i < b; i++) s += D[3 * nb.li[i] + j]; D[3 * v + j] += (s / (b - a) - D[3 * v + j]) * w; }
  }
  for (let v = 0; v < n; v++) {
    const k = 3 * v, pd = pad * (1 - free[v]); let x = D[k] + N[k] * pd, y = D[k + 1] + N[k + 1] * pd, z = D[k + 2] + N[k + 2] * pd;
    const t = (1 - sst(0.05, 0.6, aw[v])) * (1 - sst(y1 - 0.09 * u, y1, y));
    if (t > 0) { const r = Math.hypot(x, z - cz) || 1e-6, hip = 1 - sst(c.waist, c.waist + 0.08 * u, B[k + 1]), R = G(x, y, z), g = mix(r, mix(R, Math.max(r, R), hip), t) / r; x *= g; z = cz + (z - cz) * g; }
    // the sleeve: a wide tube whose top rests on her arm, the slack hanging under it
    const a = arm[sdOf(B[k])], s = along(B[k], B[k + 1], B[k + 2]), q = sst(0.045 * u, 0.15 * u, s) * sst(0.35, 0.95, aw[v]);
    if (q > 0) {
      const ox = a.s[0] + a.d[0] * s, oy = a.s[1] + a.d[1] * s, oz = a.s[2] + a.d[2] * s, dn = [a.d[1] * a.d[0], a.d[1] * a.d[1] - 1, a.d[1] * a.d[2]], dl = Math.hypot(...dn) || 1;
      let ex = x - ox, ey = y - oy, ez = z - oz; const r = Math.hypot(ex, ey, ez) || 1e-6, R = mix(0.064, 0.078, sst(0, sleeve, s)) * u, drop = Math.max(0, R - 0.05 * u);
      const nx = ox + ex / r * R + dn[0] / dl * drop, ny = oy + ey / r * R + dn[1] / dl * drop, nz = oz + ez / r * R + dn[2] / dl * drop;
      x = mix(x, nx, q); y = mix(y, ny, q); z = mix(z, nz, q);
    }
    P[k] = x; P[k + 1] = y; P[k + 2] = z;
  }
  // over the hips it also has to clear the jeans
  // and over the chest it hangs free (her skin is not drawn there), so it never prints the details under it
  const clear = Float32Array.from(aw, (a, v) => ((a < 0.2 ? mix(0.004, 0.017, 1 - sst(c.waist, c.waist + 0.08 * u, B[3 * v + 1])) : 0.004) - 0.16 * free[v] ** 1.5) * u);
  taut(P, B, N, nb, clear, 16, 0.6);
  // the slack: how far it hangs off her, evened out, as a jump in it would show as a line in the folds
  for (let v = 0; v < n; v++) { const k = 3 * v; loose[v] = mix(Math.max(0, (P[k] - B[k]) * N[k] + (P[k + 1] - B[k + 1]) * N[k + 1] + (P[k + 2] - B[k + 2]) * N[k + 2] - pad), 0.022 * u, Math.min(1, free[v] * 1.5)); }
  for (let it = 0; it < 12; it++) { const Q = loose.slice(); for (let v = 0; v < n; v++) { const a = nb.st[v], b = nb.st[v + 1]; if (a === b) continue; let s = 0; for (let i = a; i < b; i++) s += Q[nb.li[i]]; loose[v] += (s / (b - a) - Q[v]) * 0.6; } }
  // folds, deeper where there is more slack: down the body from the bust, and along the sleeve
  const F = normals(P, cut.idx);
  for (let v = 0; v < n; v++) {
    const k = 3 * v, l = loose[v], x = P[k], y = P[k + 1], z = P[k + 2];
    const arms = sst(0.3, 0.8, aw[v]), th = Math.atan2(z - cz, x), dn = (y1 - y) / u;
    const body = Math.sin(th * 5 + dn * 2.2 + 0.6) * 0.55 + Math.sin(th * 9 - dn * 3.5 + 2) * 0.35 + Math.sin(th * 15 + dn * 5) * 0.16;
    const a = arm[sdOf(x)], s = along(x, y, z), sl = Math.sin(z / u * 62 + s / u * 14) * 0.5 + Math.sin(s / u * 48 + z / u * 30 + y / u * 22) * 0.4;
    const A = Math.min(0.013 * u, l * 0.45 + 0.0015 * u) * mix(sst(0.1, 0.32, dn), 0.75, arms), h = mix(body, sl, arms) * A;
    P[k] += F[k] * h; P[k + 1] += F[k + 1] * h; P[k + 2] += F[k + 2] * h;
  }
  taut(P, B, N, nb, clear, 1, 0.3);
  const g = pack(src, cut, P, B, loose, remap); g.arm = aw;
  evenPull(g, nb, Float32Array.from(aw, (a, v) => a > 0.1 ? 0 : Math.max(free[v], 1 - sst(c.waist - 0.02 * u, c.waist + 0.06 * u, B[3 * v + 1]))), 40);
  // her mesh is crowded where her body creases; the cloth is shaded evenly across those places, so none of them shows
  const M = g.nor, soft = v => Math.max(free[v], aw[v] < 0.1 ? 0.5 : 0);
  for (let it = 0; it < 10; it++) { const Q = M.slice(); for (let v = 0; v < n; v++) { const w = soft(v), a = nb.st[v], b = nb.st[v + 1]; if (!w || a === b) continue;
    for (let j = 0; j < 3; j++) { let s = 0; for (let i = a; i < b; i++) s += Q[3 * nb.li[i] + j]; M[3 * v + j] += (s / (b - a) - Q[3 * v + j]) * 0.7 * w; } } }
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
    }
    P[k] = x; P[k + 1] = y; P[k + 2] = z;
  }
  const nb = neighbours(n, cut.idx); taut(P, B, N, nb, pad * 0.9, 16, 0.6);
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
uniform vec4 uGp; uniform vec4 uGn; uniform vec4 uGe; uniform vec3 uGs; uniform vec3 uGd; uniform vec3 uGh; uniform vec3 uGk; uniform vec3 uGa; uniform float uGf; uniform float uGc; uniform float uGo;
float gH = 0.0, gR = 0.0;
float ch31(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float cvn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(ch31(i), ch31(i+vec3(1,0,0)), f.x), mix(ch31(i+vec3(0,1,0)), ch31(i+vec3(1,1,0)), f.x), f.y), mix(mix(ch31(i+vec3(0,0,1)), ch31(i+vec3(1,0,1)), f.x), mix(ch31(i+vec3(0,1,1)), ch31(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fine(float w, float px){ return 1.0 - smoothstep(0.25, 0.6, px / w); } // a pattern of width w fades before it shimmers
float ln(float d, float w, float e){ return 1.0 - smoothstep(w - e, w + e, abs(d)); }
// a row of stitches: a line cut into dashes along s
float stitch(float d, float s, float e){ return ln(d, 0.0007, e) * mix(0.62, smoothstep(0.15, 0.3, abs(fract(s / 0.0036) - 0.5) * 2.0 * 0.8 + 0.1), fine(0.0036, e)); }
float seamH(float d, float w){ return exp(-d*d/(w*w)); }
`;
// the neck, sleeve and hem edges are cut per pixel, so they stay clean lines whatever the mesh
export const GLSL_TOP = `
void garment(inout vec3 col){
  vec3 p = vP; float u = uGp.w, px = max(length(fwidth(p)), 1e-5), e = px * 0.8 + 0.0001;
  vec3 ap = vec3(abs(p.x), p.yz) - vec3(abs(uGs.x), uGs.yz); vec3 ad = vec3(abs(uGd.x), uGd.yz); float s = dot(ap, ad), rr = length(ap - ad * s);
  vec3 pe = ap - ad * s; float ra = atan(pe.z, pe.y); bool arm = vArmG > 0.5; float join = smoothstep(0.03, 0.15, abs(vArmG - 0.5));
  float eN = max((uGn.x + uGn.y * p.z - p.y) * 0.85, length(vec2(p.x, p.z - uGn.z)) - uGn.w), eH = p.y - uGe.x, eS = uGe.y - s;
  float edge = min(eN, arm ? eS : eH); if (edge < 0.0) discard;
  vec3 n = abs(vPN); float across = arm ? ra * 0.07 : (n.z > n.x ? p.x : p.z), down = arm ? s : p.y;
  float h = 0.0, shade = 1.0;
  if (uGf < 0.5) { float w = 0.0011; h += 0.00005 * sin(across / w * 6.283) * sin(down / w * 4.0) * fine(w, px); }
  else if (uGf < 1.5) { float w = 0.0016; float a1 = cvn(vec3(across / 0.0011, down / 0.03, 1.0)), a2 = cvn(vec3(across / 0.03, down / 0.0011, 5.0)); shade *= 1.0 - 0.13 * (a1 * a2) * fine(0.0011, px) + 0.05 * (cvn(vec3(across / 0.006, down / 0.06, 2.0)) - 0.5); h += 0.00009 * (a1 + a2) * fine(w, px); }
  else if (uGf < 2.5) { float w = 0.0046, r = 0.5 + 0.5 * cos(across / w * 6.283); h += 0.0006 * r * fine(w, px); shade *= mix(1.0, 0.8 + 0.2 * r, fine(w, px)); }
  else if (uGf > 3.5) { h += 0.00035 * cvn(p * 900.0) * fine(0.0011, px) + 0.0006 * cvn(p * 220.0) * fine(0.0045, px); shade *= 0.95 + 0.08 * cvn(p * 300.0); }
  h *= join;
  // the ribbed collar, standing a little proud, and its seam
  float cw = 0.021 * u, c = 1.0 - smoothstep(cw - e, cw + e, eN), an = atan(p.x, p.z - uGn.z) * 0.09;
  float rib = 0.5 + 0.5 * cos(an / 0.0032 * 6.283); h = mix(h, 0.0012 + 0.0004 * rib * fine(0.0032, px), c); shade *= mix(1.0, 0.9 + 0.1 * mix(0.6, rib, fine(0.0032, px)), c);
  shade *= 1.0 - 0.28 * ln(eN - cw, 0.0009, e); shade *= 1.0 - 0.12 * stitch(eN - cw - 0.004, an, e);
  // the dropped shoulder seam, well down the arm, and the shoulder seam along the top
  float ds = s - 0.06 * u; if (rr < 0.16 * u && vArmG > 0.45) { h += 0.0007 * seamH(ds - 0.0025, 0.0022); shade *= 1.0 - 0.3 * ln(ds, 0.0008, e); shade *= 1.0 - 0.12 * stitch(ds + 0.005, rr * ra, e); }
  // turned and twin-stitched hems
  float he = arm ? eS : eH, hw = (arm ? 0.02 : 0.024) * u, al = arm ? ra * 0.075 : across;
  h += 0.0006 * (1.0 - smoothstep(hw - 0.001, hw + 0.001, he)); shade *= 1.0 - 0.16 * max(stitch(he - hw + 0.002, al, e), stitch(he - hw + 0.0062, al, e));
  shade *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.0016 + e, edge));
  // small soft creases over the folds the mesh already has
  float sl = smoothstep(0.004, 0.03, vLoose); vec3 cp = arm ? vec3(across * 30.0, down * 20.0, 3.0) : vec3(p.x * 26.0, p.y * 7.0, p.z * 26.0);
  h += (0.0025 * cvn(cp) + 0.001 * cvn(cp * 2.3 + 7.0)) * (0.35 + 0.65 * sl) * (1.0 - c) * join;
  gH = h; col *= shade; if (!gl_FrontFacing) col *= 0.5;
}
`;
export const GLSL_JEANS = `
void garment(inout vec3 col){
  vec3 p = vP; float u = uGp.w, px = max(length(fwidth(p)), 1e-5), e = px * 0.8 + 0.0001, sx = p.x < 0.0 ? -1.0 : 1.0;
  vec3 r = (p - uGp.xyz) / u; float ax = abs(r.x), eW = uGe.z - p.y, eC = p.y - uGe.w;
  if (min(eW, eC) < 0.0) discard;
  if (uGo > 0.5 && p.y > uGe.x + 0.06 * u) discard; // under the top
  // round each leg: its own centre line, hip to knee to ankle
  vec3 a = p.y > uGk.y ? uGh : uGk, b = p.y > uGk.y ? uGk : uGa; float t = clamp((a.y - p.y) / (a.y - b.y), 0.0, 1.15);
  vec2 cc = mix(vec2(abs(a.x), a.z), vec2(abs(b.x), b.z), t), lg = vec2(abs(p.x), p.z) - cc; float th = atan(lg.y, lg.x), rad = length(lg); // 0 at the outer side, pi inside
  vec3 n = abs(vPN); float across = n.z > n.x ? p.x : p.z, h = 0.0; vec3 thr = uGf > 6.5 ? col * 0.72 : mix(vec3(0.62, 0.36, 0.13), col, 0.25); float st = 0.0, dk = 0.0;
  float leather = step(7.5, uGf), cord = step(6.5, uGf) * (1.0 - leather), den = 1.0 - max(leather, cord), wash = step(5.5, uGf) * den;
  if (den > 0.5) {
    col = mix(col, vec3(dot(col, vec3(0.3, 0.55, 0.15))), 0.28) * 0.85;
    // twill: fine diagonal ribs, uneven yarns running down, and the colour worn pale where cloth rubs
    float w = 0.0017, tw = 0.5 + 0.5 * sin((across * 1.0 + p.y * 0.8) / w * 6.283); float f = fine(w, px);
    float yarn = cvn(vec3(across / 0.0009, p.y / 0.035, 2.0)), y2 = cvn(vec3(across / 0.004, p.y / 0.09, 4.0));
    h += 0.00012 * tw * f; col *= 1.0 + 0.16 * (tw - 0.5) * f + 0.2 * (yarn - 0.5) * fine(0.0009, px) + 0.12 * (y2 - 0.5);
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
  gH = h; if (!gl_FrontFacing) col = mix(col, vec3(dot(col, vec3(0.33))) * 1.5, 0.5) * 0.55;
}
`;
