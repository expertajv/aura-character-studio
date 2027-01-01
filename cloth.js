// cloth.js — simulated fabric. A skirt is a grid of particles: its waistband rides the pelvis, the rest hangs under
// gravity, keeps its weave with distance, shear and bend constraints (position-based dynamics), swings with her
// hips and is pushed out by her legs and hips. No three.js here: main.js draws it.

// Body measured in the rest pose: per angle around the pelvis, how far out the skin reaches at a given height.
export function bodyRadius(pos, n, skip, cx, cz, y0, y1, bins = 48) {
  const r = new Float32Array(bins);
  for (let v = 0; v < n; v++) {
    if (skip && skip(v)) continue;
    const y = pos[3 * v + 1]; if (y < y0 || y > y1) continue;
    const dx = pos[3 * v] - cx, dz = pos[3 * v + 2] - cz, a = Math.atan2(dz, dx);
    const b = ((Math.round(a / (2 * Math.PI) * bins) % bins) + bins) % bins, d = Math.hypot(dx, dz);
    if (d > r[b]) r[b] = d;
  }
  // fill and smooth (an empty bin takes its neighbours' reach)
  for (let it = 0; it < 3; it++) for (let b = 0; b < bins; b++) if (!r[b]) r[b] = Math.max(r[(b + 1) % bins], r[(b + bins - 1) % bins]);
  const o = new Float32Array(bins);
  for (let b = 0; b < bins; b++) o[b] = Math.max(r[b], (r[(b + 1) % bins] + r[(b + bins - 1) % bins] + 2 * r[b]) / 4);
  return o;
}

export class Skirt {
  // rings: [{y, r: Float32Array(bins)}] from the waistband down, in the pelvis frame at rest (meters); first ring is pinned
  // open (radians): a gap left at the front (+z), for a jacket or cardigan worn open; the columns then run from one
  // edge of the opening round the back to the other, and nothing joins across it
  constructor(rings, bins, open = 0) {
    this.W = bins; this.H = rings.length; this.open = open; const W = bins, H = this.H, n = W * H;
    this.local = new Float32Array(n * 3);
    const rAt = (ring, a) => { const f = ((a / (2 * Math.PI) * W) % W + W) % W, j0 = Math.floor(f), j1 = (j0 + 1) % W, t = f - j0; return ring.r[j0] * (1 - t) + ring.r[j1] * t; };
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      const a = open ? Math.PI / 2 + open / 2 + j / (W - 1) * (2 * Math.PI - open) : j / W * 2 * Math.PI, k = 3 * (i * W + j), r = open ? rAt(rings[i], a) : rings[i].r[j];
      this.local[k] = Math.cos(a) * r; this.local[k + 1] = rings[i].y; this.local[k + 2] = Math.sin(a) * r;
    }
    this.P = new Float32Array(n * 3); this.Q = new Float32Array(n * 3); this.init = false;
    const C = [], L = this.local, add = (a, b, k) => C.push(a, b, Math.hypot(L[3 * a] - L[3 * b], L[3 * a + 1] - L[3 * b + 1], L[3 * a + 2] - L[3 * b + 2]), k);
    const id = (i, j) => i * W + ((j + W) % W), ok = (j, d) => !open || j + d < W;
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      if (ok(j, 1)) add(id(i, j), id(i, j + 1), 1);
      if (i + 1 < H) { add(id(i, j), id(i + 1, j), 1); if (ok(j, 1)) { add(id(i, j), id(i + 1, j + 1), 0.5); add(id(i, j + 1), id(i + 1, j), 0.5); } }
      if (i + 2 < H) add(id(i, j), id(i + 2, j), 0.25);
      if (ok(j, 2)) add(id(i, j), id(i, j + 2), 0.15);
    }
    this.C = Float32Array.from(C);
    const idx = [];
    for (let i = 0; i + 1 < H; i++) for (let j = 0; j < (open ? W - 1 : W); j++) {
      const a = id(i, j), b = id(i, j + 1), c = id(i + 1, j), d = id(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
    this.idx = Uint16Array.from(idx);
  }
  // M: the pelvis bone's world matrix (column-major 16); cols: [{a, b, ra, rb}] capsules and [{c, r, M, Mi}] ellipsoids in world space
  step(dt, M, cols, grav, wind) {
    const W = this.W, n = W * this.H, P = this.P, Q = this.Q, L = this.local, e = M;
    const pin = k => { const x = L[k], y = L[k + 1], z = L[k + 2]; return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
    if (!this.init) { for (let v = 0; v < n; v++) { const p = pin(3 * v); P.set(p, 3 * v); Q.set(p, 3 * v); } this.init = true; }
    const sub = this.sub ?? 3, h = dt / sub, g = -9.8 * grav * h * h * (this.light ?? 1), damp = this.damp ?? 0.985;
    for (let s = 0; s < sub; s++) {
      for (let v = 0; v < n; v++) {
        const k = 3 * v;
        if (v < W) { const p = pin(k); Q[k] = P[k]; Q[k + 1] = P[k + 1]; Q[k + 2] = P[k + 2]; P.set(p, k); continue; }
        const vx = (P[k] - Q[k]) * damp, vy = (P[k + 1] - Q[k + 1]) * damp, vz = (P[k + 2] - Q[k + 2]) * damp;
        Q[k] = P[k]; Q[k + 1] = P[k + 1]; Q[k + 2] = P[k + 2];
        const f = (v / W) / this.H;
        P[k] += vx + wind[0] * h * h * f; P[k + 1] += vy + g + wind[1] * h * h * f; P[k + 2] += vz + wind[2] * h * h * f;
      }
      if (this.aero) this.air(h, wind);
      for (let it = 0; it < 5; it++) {
        const C = this.C;
        for (let c = 0; c < C.length; c += 4) {
          const a = C[c], b = C[c + 1], rl = C[c + 2], st = C[c + 3], ka = 3 * a, kb = 3 * b;
          const wa = a < W ? 0 : 1, wb = b < W ? 0 : 1, ws = wa + wb; if (!ws) continue;
          const dx = P[kb] - P[ka], dy = P[kb + 1] - P[ka + 1], dz = P[kb + 2] - P[ka + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
          // fabric barely stretches but folds freely: stiff in tension, soft in compression
          const diff = (d - rl) / d * st * (d > rl ? 1 : 0.35) / ws;
          P[ka] += dx * diff * wa; P[ka + 1] += dy * diff * wa; P[ka + 2] += dz * diff * wa;
          P[kb] -= dx * diff * wb; P[kb + 1] -= dy * diff * wb; P[kb + 2] -= dz * diff * wb;
        }
        for (let v = W; v < n; v++) collide(P, 3 * v, cols);
        // the top rows of a skirt may not sink inside their own rest shape (which sits just outside the body), so
        // hip bones and other corners the colliders round off never poke through below the waistband
        for (let v = W, end = Math.min(n, W * (this.shellRows || 0)); v < end; v++) {
          const k = 3 * v, px = P[k] - e[12], py = P[k + 1] - e[13], pz = P[k + 2] - e[14];
          const lx = e[0] * px + e[1] * py + e[2] * pz, ly = e[4] * px + e[5] * py + e[6] * pz, lz = e[8] * px + e[9] * py + e[10] * pz;
          const rr = Math.hypot(lx, lz), r0 = Math.hypot(L[k], L[k + 2]) * 0.985;
          if (rr < r0 && rr > 1e-6) { const f = r0 / rr, nx = lx * f, nz = lz * f; P[k] = e[0] * nx + e[4] * ly + e[8] * nz + e[12]; P[k + 1] = e[1] * nx + e[5] * ly + e[9] * nz + e[13]; P[k + 2] = e[2] * nx + e[6] * ly + e[10] * nz + e[14]; }
        }
      }
      // long-range limit: no point may hang further from its column's pinned top than the fabric's own length down
      // to it (plus 2%), however fast she moves, so long dresses and trousers never stretch like elastic
      if (!this.lra) {
        this.lra = new Float32Array(n);
        for (let v = W; v < n; v++) { const k = 3 * v, u = k - 3 * W; this.lra[v] = this.lra[v - W] + Math.hypot(L[k] - L[u], L[k + 1] - L[u + 1], L[k + 2] - L[u + 2]); }
      }
      for (let v = W; v < n; v++) {
        const k = 3 * v, k0 = 3 * (v % W), dx = P[k] - P[k0], dy = P[k + 1] - P[k0 + 1], dz = P[k + 2] - P[k0 + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz), m = this.lra[v] * 1.02;
        if (d > m) { const f = m / d; P[k] = P[k0] + dx * f; P[k + 1] = P[k0 + 1] + dy * f; P[k + 2] = P[k0 + 2] + dz * f; }
      }
    }
    // the floor: a hem that reaches it pools there instead of passing through
    for (let v = W; v < n; v++) if (P[3 * v + 1] < 0.004) { P[3 * v + 1] = 0.004; Q[3 * v + 1] = P[3 * v + 1] + (Q[3 * v + 1] - P[3 * v + 1]) * -0.2; Q[3 * v] += (P[3 * v] - Q[3 * v]) * 0.5; Q[3 * v + 2] += (P[3 * v + 2] - Q[3 * v + 2]) * 0.5; }
    // tangle recovery: fabric caught on a knee or between the legs and bunched up for a second drapes afresh
    {
      let sum = 0, rest = 0;
      for (let v = n - W; v < n; v++) { const k = 3 * v, k0 = 3 * (v % W); sum += Math.hypot(P[k] - P[k0], P[k + 1] - P[k0 + 1], P[k + 2] - P[k0 + 2]); rest += this.lra[v]; }
      this.bunch = sum < rest * 0.5 ? (this.bunch || 0) + dt : 0;
      if (this.bunch > 1) { this.init = false; this.bunch = 0; }
    }
  }
}
// Air on light fabric: each triangle meets the air it moves through (its own velocity against the wind) and is
// pushed back along its normal by how squarely it meets it. Fabric moving edge-on slips through; a swinging panel
// billows and slows. This is what makes a light skirt float, ripple and settle slowly instead of dropping like a sheet.
Skirt.prototype.air = function (h, wind) {
  const P = this.P, Q = this.Q, I = this.idx, W = this.W, k = this.aero * 0.12, wx = wind[0] * 0.05, wy = wind[1] * 0.05, wz = wind[2] * 0.05;
  for (let t = 0; t < I.length; t += 3) {
    const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2];
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x; const ar = Math.hypot(nx, ny, nz); if (ar < 1e-12) continue;
    nx /= ar; ny /= ar; nz /= ar;
    // the triangle's velocity relative to the air (per step), from its corners
    const vx = (P[a] + P[b] + P[c] - Q[a] - Q[b] - Q[c]) / 3 - wx * h, vy = (P[a + 1] + P[b + 1] + P[c + 1] - Q[a + 1] - Q[b + 1] - Q[c + 1]) / 3 - wy * h, vz = (P[a + 2] + P[b + 2] + P[c + 2] - Q[a + 2] - Q[b + 2] - Q[c + 2]) / 3 - wz * h;
    const vn = vx * nx + vy * ny + vz * nz, f = -k * vn * Math.min(1, ar * 600);
    for (const q of [a, b, c]) { if (q < 3 * W) continue; P[q] += nx * f; P[q + 1] += ny * f; P[q + 2] += nz * f; }
  }
};
const _l = [0, 0, 0];
function collide(P, k, cols) {
  for (const c of cols) {
    if (c.a) {
      const ax = c.a[0], ay = c.a[1], az = c.a[2], bx = c.b[0] - ax, by = c.b[1] - ay, bz = c.b[2] - az;
      const px = P[k] - ax, py = P[k + 1] - ay, pz = P[k + 2] - az, bb = bx * bx + by * by + bz * bz;
      const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / bb)), r = c.ra + (c.rb - c.ra) * t;
      const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < r && c.aw) {
        // the other leg, for a trouser leg: always leave it toward this leg's own side, so legs never tangle
        const hx = c.aw[0], hz = c.aw[1], dh = dx * hx + dz * hz, sq = dh * dh - (d * d - r * r), s = -dh + Math.sqrt(Math.max(0, sq));
        P[k] += hx * s; P[k + 2] += hz * s;
      } else if (d < r && c.in) {
        // an arm hanging by her side: move the fabric inward, toward her body, so it stays between hand and hip
        let hx = c.in[0] - (ax + bx * t), hz = c.in[1] - (az + bz * t); const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
        const dh = dx * hx + dz * hz, sq = dh * dh - (d * d - r * r), s = -dh + Math.sqrt(Math.max(0, sq));
        P[k] += hx * s; P[k + 2] += hz * s;
      } else if (d < r && d > 1e-9) { const f = r / d; P[k] = ax + bx * t + dx * f; P[k + 1] = ay + by * t + dy * f; P[k + 2] = az + bz * t + dz * f; }
    } else {
      const ie = c.Mi, me = c.M, x = P[k], y = P[k + 1], z = P[k + 2];
      _l[0] = (ie[0] * x + ie[4] * y + ie[8] * z + ie[12] - c.c[0]) / c.r[0];
      _l[1] = (ie[1] * x + ie[5] * y + ie[9] * z + ie[13] - c.c[1]) / c.r[1];
      _l[2] = (ie[2] * x + ie[6] * y + ie[10] * z + ie[14] - c.c[2]) / c.r[2];
      const q = Math.hypot(_l[0], _l[1], _l[2]);
      if (q < 1 && q > 1e-9) {
        const nx = c.c[0] + _l[0] / q * c.r[0], ny = c.c[1] + _l[1] / q * c.r[1], nz = c.c[2] + _l[2] / q * c.r[2];
        P[k] = me[0] * nx + me[4] * ny + me[8] * nz + me[12]; P[k + 1] = me[1] * nx + me[5] * ny + me[9] * nz + me[13]; P[k + 2] = me[2] * nx + me[6] * ny + me[10] * nz + me[14];
      }
    }
  }
}
