// sdf.js — signed-distance sculpting and surface extraction (no dependencies).
// Shapes are blended with smooth unions so the body reads as one continuous skin.
const {sqrt, abs, min, max} = Math;

export const I3 = () => [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => sqrt(dot(a, a));
export const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// R is a list of three axis vectors (columns): R[0] = local x expressed in parent space.
export const rot = (R, v) => [
  R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2],
  R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2],
  R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];
export const rotT = (R, v) => [dot(R[0], v), dot(R[1], v), dot(R[2], v)];
export const mulR = (A, B) => B.map(c => rot(A, c));
// Affine X = {R, t, s}: p -> t + s * R p
export const ap = (X, p) => add(X.t, mul(rot(X.R, p), X.s));
export const compose = (A, B) => ({R: mulR(A.R, B.R), t: ap(A, B.t), s: A.s * B.s});
export const scaleX = s => ({R: I3(), t: [0, 0, 0], s});
export const inv = X => {
  const R = X.R, Rt = [[R[0][0], R[1][0], R[2][0]], [R[0][1], R[1][1], R[2][1]], [R[0][2], R[1][2], R[2][2]]];
  return {R: Rt, t: mul(rot(Rt, X.t), -1 / X.s), s: 1 / X.s};
};

function placePrim(p, X) {
  const s = X.s, ax = () => (p.ax || I3()).map(a => rot(X.R, a));
  switch (p.t) {
    case 'e': return {t: 'e', c: ap(X, p.c), r: mul(p.r, s), ax: ax()};
    case 'c': return {t: 'c', a: ap(X, p.a), b: ap(X, p.b), r1: p.r1 * s, r2: p.r2 * s};
    case 's': return {t: 's', c: ap(X, p.c), r: p.r * s};
    case 'b': return {t: 'b', c: ap(X, p.c), h: mul(p.h, s), rr: p.rr * s, ax: ax()};
    case 'l': return {...p, c: ap(X, p.c), ax: ax(), s: (p.s || 1) * s};
    case 'p': return {t: 'p', o: ap(X, p.o), n: rot(X.R, p.n)};
  }
}
export function placeItem(it, X) {
  const o = {...it, k: it.k * X.s};
  if (it.prim) o.prim = placePrim(it.prim, X);
  if (it.kids) o.kids = it.kids.map(k => placeItem(k, X));
  return o;
}

function compilePrim(p) {
  switch (p.t) {
    case 'e': {
      const [cx, cy, cz] = p.c, [rx, ry, rz] = p.r, [A, B, C] = p.ax || I3(), mr = min(rx, ry, rz);
      return (x, y, z) => {
        const dx = x - cx, dy = y - cy, dz = z - cz;
        const u = (dx * A[0] + dy * A[1] + dz * A[2]) / rx, v = (dx * B[0] + dy * B[1] + dz * B[2]) / ry, w = (dx * C[0] + dy * C[1] + dz * C[2]) / rz;
        const k0 = sqrt(u * u + v * v + w * w), k1 = sqrt(u * u / (rx * rx) + v * v / (ry * ry) + w * w / (rz * rz));
        return k1 < 1e-12 ? -mr : k0 * (k0 - 1) / k1;
      };
    }
    case 'c': {
      // exact round cone (two spheres joined by a tangent cone): its surface has no kink where the cone meets the caps,
      // so tapered limbs shade without rings
      const [ax, ay, az] = p.a, bx = p.b[0] - ax, by = p.b[1] - ay, bz = p.b[2] - az, l2 = bx * bx + by * by + bz * bz, r1 = p.r1, r2 = p.r2;
      const rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
      if (l2 < 1e-14 || a2 <= 1e-12) { // one end swallows the other: just the larger sphere
        const big = r1 >= r2, cx = big ? ax : p.b[0], cy = big ? ay : p.b[1], cz = big ? az : p.b[2], r = max(r1, r2);
        return (x, y, z) => sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - r;
      }
      const sg = Math.sign(rr) * rr * rr;
      return (x, y, z) => {
        const px = x - ax, py = y - ay, pz = z - az;
        const yy = px * bx + py * by + pz * bz, zz = yy - l2;
        const qx = px * l2 - bx * yy, qy = py * l2 - by * yy, qz = pz * l2 - bz * yy;
        const x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2, k = sg * x2;
        if (Math.sign(zz) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
        if (Math.sign(yy) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
        return (sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
      };
    }
    case 's': { const [cx, cy, cz] = p.c, r = p.r; return (x, y, z) => sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - r; }
    case 'b': {
      const [cx, cy, cz] = p.c, [hx, hy, hz] = p.h, [A, B, C] = p.ax || I3(), rr = p.rr;
      return (x, y, z) => {
        const dx = x - cx, dy = y - cy, dz = z - cz;
        const qx = abs(dx * A[0] + dy * A[1] + dz * A[2]) - hx, qy = abs(dx * B[0] + dy * B[1] + dz * B[2]) - hy, qz = abs(dx * C[0] + dy * C[1] + dz * C[2]) - hz;
        const ox = max(qx, 0), oy = max(qy, 0), oz = max(qz, 0);
        return sqrt(ox * ox + oy * oy + oz * oz) + min(max(qx, qy, qz), 0) - rr;
      };
    }
    case 'l': { // eyelid: a spherical shell cut by a curved horizontal line, front half only
      const [cx, cy, cz] = p.c, [A, B, C] = p.ax || I3(), s = p.s || 1, {r, th, up, y0, yc, w, zc} = p;
      return (x, y, z) => {
        const dx = (x - cx) / s, dy = (y - cy) / s, dz = (z - cz) / s;
        const qx = dx * A[0] + dy * A[1] + dz * A[2], qy = dx * B[0] + dy * B[1] + dz * B[2], qz = dx * C[0] + dy * C[1] + dz * C[2];
        const shell = abs(sqrt(qx * qx + qy * qy + qz * qz) - r) - th, t = qx / w, cut = y0 - yc * t * t;
        return max(shell, up * (cut - qy), -(qz + zc)) * s;
      };
    }
    case 'p': { const [ox, oy, oz] = p.o, [nx, ny, nz] = p.n; return (x, y, z) => (x - ox) * nx + (y - oy) * ny + (z - oz) * nz; }
  }
}
function bsPrim(p) {
  switch (p.t) {
    case 'e': return [...p.c, max(...p.r)];
    case 'c': return [...mul(add(p.a, p.b), 0.5), len(sub(p.b, p.a)) / 2 + max(p.r1, p.r2)];
    case 's': return [...p.c, p.r];
    case 'b': return [...p.c, len(p.h) + p.rr];
    case 'l': return [...p.c, (p.r + p.th) * (p.s || 1)];
    case 'p': return [0, 0, 0, Infinity];
  }
}
function unionBS(list) {
  const u = list.filter(x => x.op === 'u' && isFinite(x.bs[3]));
  if (!u.length) return [0, 0, 0, Infinity];
  let c = [0, 0, 0];
  for (const x of u) c = add(c, x.bs);
  c = mul(c, 1 / u.length);
  let R = 0;
  for (const x of u) R = max(R, len(sub(x.bs, c)) + x.bs[3] + x.k * 0.4);
  return [...c, R];
}
function combine(list, d0) {
  const n = list.length;
  return (x, y, z, dStart) => {
    let d = dStart ?? 1e9;
    for (let i = 0; i < n; i++) {
      const it = list[i], b = it.bs, k = it.k;
      const dc = sqrt((x - b[0]) ** 2 + (y - b[1]) ** 2 + (z - b[2]) ** 2) - b[3];
      // cubic smooth min/max: curvature stays continuous across a blend, so joins carry no faint shading line.
      // Its width is 1.5k so the fillet is as full as the old quadratic blend of width k.
      if (it.op === 'u') {
        if (dc > d + 1.5 * k) continue;
        // never below the bounding-sphere distance, so skipping a far part above is exactly the same as blending it
        // (otherwise a part switches off along a sphere and leaves a faint line on the skin)
        const e = max(it.f(x, y, z), dc);
        if (k > 0) { const kk = 1.5 * k, h = max(kk - abs(d - e), 0) / kk; d = min(d, e) - h * h * h * kk / 6; } else d = min(d, e);
      } else {
        if (dc > 1.5 * k) continue;
        const e = -max(it.f(x, y, z), dc), kk = 1.5 * k, h = k > 0 ? max(kk - abs(d - e), 0) / kk : 0;
        d = max(d, e) + h * h * h * kk / 6;
      }
    }
    return d;
  };
}
function compileNode(it) {
  if (it.prim) return {...it, f: compilePrim(it.prim), bs: bsPrim(it.prim)};
  const kids = it.kids.map(compileNode);
  return {...it, f: combine(kids), bs: unionBS(kids)};
}
// Items marked with a side (each leg and each arm is its own) blend smoothly into the shared centre of the body but
// only meet the other side with a hard union, so the two legs (or an arm and a leg) never melt together.
// Arms (side +-2) blend only with the upper body (items marked up: chest, breasts, neck), so a hanging arm never
// melts into the waist or hips beside it; legs blend with the whole centre.
export const sideKeys = list => [...new Set(list.map(i => i.side || 0))].filter(k => k);
function sided(list) {
  const keys = sideKeys(list);
  if (!keys.length) return combine(list);
  const centre = list.filter(i => !i.side), fc = combine(centre), arms = keys.some(k => Math.abs(k) === 2), fu = arms ? combine(centre.filter(i => i.up)) : null;
  const fs = keys.map(k => [Math.abs(k) === 2, combine(list.filter(i => i.side === k))]);
  return (x, y, z) => {
    const d0 = fc(x, y, z), du = fu ? fu(x, y, z) : 0; let d = d0;
    for (const [arm, f] of fs) d = min(d, f(x, y, z, arm ? du : d0));
    return d;
  };
}
// The shapes with their bounding spheres, nested as they are: what the GPU reshaper (live.js) needs.
export function bsTree(it) {
  if (it.prim) return {...it, bs: bsPrim(it.prim)};
  const kids = it.kids.map(bsTree);
  return {...it, kids, bs: unionBS(kids)};
}
export function compileItems(items) {
  const list = items.map(compileNode), f = sided(list);
  const bounds = m => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const it of list) if (it.op === 'u' && isFinite(it.bs[3]))
      for (let j = 0; j < 3; j++) { lo[j] = min(lo[j], it.bs[j] - it.bs[3]); hi[j] = max(hi[j], it.bs[j] + it.bs[3]); }
    return {min: lo.map(v => v - m), max: hi.map(v => v + m)};
  };
  return {f, list, bounds};
}

// Naive surface nets over a block-sparse grid: only blocks near the surface are sampled finely.
// Generators: they yield now and then so a build can be spread over frames (see drain for a straight run).
export const drain = g => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
// The heavy loops live in plain functions called a chunk at a time; the generators only step between chunks
// (engines optimise long loops in plain functions far better than loops inside a generator).
export function* surfaceNetsGen(f, lo, hi, v) {
  const nx = Math.ceil((hi[0] - lo[0]) / v) + 1, ny = Math.ceil((hi[1] - lo[1]) / v) + 1, nz = Math.ceil((hi[2] - lo[2]) / v) + 1;
  const sxy = nx * ny, F = new Float32Array(nx * ny * nz), B = 5;
  // sample one row of blocks; blocks far from the surface are filled with one value
  const sampleRow = (bz, by) => {
    const ez = min(bz + B, nz), ey = min(by + B, ny);
    for (let bx = 0; bx < nx; bx += B) {
      const ex = min(bx + B, nx);
      const dc = f(lo[0] + (bx + ex - 1) * 0.5 * v, lo[1] + (by + ey - 1) * 0.5 * v, lo[2] + (bz + ez - 1) * 0.5 * v);
      const rad = 0.5 * v * sqrt((ex - bx - 1) ** 2 + (ey - by - 1) ** 2 + (ez - bz - 1) ** 2);
      if (abs(dc) > rad + 1.5 * v) {
        for (let z = bz; z < ez; z++) for (let y = by; y < ey; y++) { let o = bx + nx * y + sxy * z; for (let x = bx; x < ex; x++) F[o++] = dc; }
        continue;
      }
      for (let z = bz; z < ez; z++) {
        const pz = lo[2] + z * v;
        for (let y = by; y < ey; y++) {
          const py = lo[1] + y * v; let o = bx + nx * y + sxy * z;
          for (let x = bx; x < ex; x++) F[o++] = f(lo[0] + x * v, py, pz);
        }
      }
    }
  };
  for (let bz = 0; bz < nz; bz += B) for (let by = 0; by < ny; by += B) { sampleRow(bz, by); yield; }
  const cx = nx - 1, cy = ny - 1, cz = nz - 1, cxy = cx * cy;
  const vid = new Int32Array(cx * cy * cz).fill(-1), P = [], g = new Float64Array(8);
  const off = [0, 1, nx, 1 + nx, sxy, 1 + sxy, nx + sxy, 1 + nx + sxy];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const verts = (z0, z1) => {
    for (let z = z0; z < z1; z++) for (let y = 0; y < cy; y++) for (let x = 0; x < cx; x++) {
      const o = x + nx * y + sxy * z; let m = 0;
      for (let c = 0; c < 8; c++) { const val = F[o + off[c]]; g[c] = val; if (val < 0) m |= 1 << c; }
      if (m === 0 || m === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let e = 0; e < 12; e++) {
        const a = E[e][0], b = E[e][1];
        if (((m >> a) & 1) === ((m >> b) & 1)) continue;
        const t = g[a] / (g[a] - g[b]);
        const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1;
        sx += ax + t * ((b & 1) - ax); sy += ay + t * (((b >> 1) & 1) - ay); sz += az + t * (((b >> 2) & 1) - az); n++;
      }
      vid[x + cx * y + cxy * z] = P.length / 3;
      P.push(lo[0] + (x + sx / n) * v, lo[1] + (y + sy / n) * v, lo[2] + (z + sz / n) * v);
    }
  };
  for (let z = 0; z < cz; z += 4) { verts(z, min(z + 4, cz)); yield; }
  const T = [], C = (x, y, z) => vid[x + cx * y + cxy * z];
  const quad = (a, b, c, d, fl) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (fl) T.push(a, b, c, a, c, d); else T.push(a, d, c, a, c, b); };
  const faces = (z0, z1) => {
    for (let z = z0; z < z1; z++) for (let y = 0; y < cy; y++) for (let x = 0; x < cx; x++) {
      const o = x + nx * y + sxy * z, a = F[o] < 0;
      if (y > 0 && z > 0 && a !== (F[o + 1] < 0)) quad(C(x, y, z), C(x, y - 1, z), C(x, y - 1, z - 1), C(x, y, z - 1), a);
      if (x > 0 && z > 0 && a !== (F[o + nx] < 0)) quad(C(x, y, z), C(x, y, z - 1), C(x - 1, y, z - 1), C(x - 1, y, z), a);
      if (x > 0 && y > 0 && a !== (F[o + sxy] < 0)) quad(C(x, y, z), C(x - 1, y, z), C(x - 1, y - 1, z), C(x, y - 1, z), a);
    }
  };
  for (let z = 0; z < cz; z += 4) { faces(z, min(z + 4, cz)); yield; }
  return {pos: new Float32Array(P), idx: new Uint32Array(T)};
}

// Extract, snap vertices onto the true surface, take normals from the field gradient, fix winding.
export const surfaceNets = (f, lo, hi, v) => drain(surfaceNetsGen(f, lo, hi, v));
export const meshify = (f, lo, hi, v) => drain(meshifyGen(f, lo, hi, v));
export function* meshifyGen(f, lo, hi, v) {
  const {pos, idx} = yield* surfaceNetsGen(f, lo, hi, v);
  const n = pos.length / 3, nor = new Float32Array(n * 3), e = v * 0.35;
  const project = (i0, i1) => {
    for (let i = i0; i < i1; i++) {
      let x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2], gx = 0, gy = 0, gz = 0;
      for (let it = 0; it < 3; it++) {
        const d = f(x, y, z);
        gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
        const g2 = gx * gx + gy * gy + gz * gz;
        if (g2 < 1e-20 || it === 2) break;
        const s = d * 2 * e / g2; let mx = gx * s, my = gy * s, mz = gz * s;
        const ml = sqrt(mx * mx + my * my + mz * mz); if (ml > v) { mx *= v / ml; my *= v / ml; mz *= v / ml; }
        x -= mx; y -= my; z -= mz;
      }
      const gl = sqrt(gx * gx + gy * gy + gz * gz) || 1;
      pos[3 * i] = x; pos[3 * i + 1] = y; pos[3 * i + 2] = z;
      nor[3 * i] = gx / gl; nor[3 * i + 1] = gy / gl; nor[3 * i + 2] = gz / gl;
    }
  };
  for (let i = 0; i < n; i += 96) { project(i, min(i + 96, n)); yield; }
  let vote = 0;
  const step = Math.max(3, Math.floor(idx.length / 3 / 400) * 3);
  for (let t = 0; t < idx.length; t += step) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
    const cxp = uy * wz - uz * wy, cyp = uz * wx - ux * wz, czp = ux * wy - uy * wx;
    vote += Math.sign(cxp * (nor[a] + nor[b] + nor[c]) + cyp * (nor[a + 1] + nor[b + 1] + nor[c + 1]) + czp * (nor[a + 2] + nor[b + 2] + nor[c + 2]));
  }
  if (vote < 0) for (let t = 0; t < idx.length; t += 3) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
  return {pos, nor, idx};
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Tape-measure girth of a horizontal slice through the body at height y: rays from the slice centre find the
// outermost skin in each direction and the convex hull of those points is measured, the way a tape bridges hollows.
export function girth(f, y, cx, cz, rmax = 0.36) {
  const N = 72, pts = [];
  for (let i = 0; i < N; i++) {
    const a = i / N * 2 * Math.PI, dx = Math.cos(a), dz = Math.sin(a);
    let r = rmax, step = 0.006, hit = -1;
    for (; r > 0; r -= step) if (f(cx + dx * r, y, cz + dz * r) < 0) { hit = r; break; }
    if (hit < 0) continue;
    let lo = hit, hi = hit + step;
    for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (f(cx + dx * m, y, cz + dz * m) < 0) lo = m; else hi = m; }
    pts.push([cx + dx * lo, cz + dz * lo]);
  }
  if (pts.length < 3) return 0;
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), H = [];
  for (const p of pts) { while (H.length >= 2 && cr(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop(); H.push(p); }
  for (let i = pts.length - 2, t = H.length + 1; i >= 0; i--) { const p = pts[i]; while (H.length >= t && cr(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop(); H.push(p); }
  let L = 0; for (let i = 1; i < H.length; i++) L += Math.hypot(H[i][0] - H[i - 1][0], H[i][1] - H[i - 1][1]);
  return L;
}
