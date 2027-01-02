// crawl.js — lets a creature go anywhere over her skin and the floor: it follows her real, moving surface, steered by
// a direction (keys, buttons) or sent to a spot (it finds its own way over her body to get there).
import * as THREE from 'three';
const qm = new THREE.Matrix4(), V = () => new THREE.Vector3();
const t1 = V(), t2 = V(), t3 = V(), t4 = V(), sP = V(), sN = V(), sQ = V(), vP = V(), vN = V(), ONE = V();

// her surface: where every point of it is right now (the same dual-quaternion skinning the picture uses)
export class Skin {
  constructor() { this.idx = null; this.dq = null; this.r = new THREE.Quaternion(); this.t = V(); this.lift = null; }
  set(geo, skel) {
    const a = geo.attributes, idx = geo.index.array; this.P = a.position.array; this.N = a.normal.array; this.si = a.skinIndex.array; this.sw = a.skinWeight.array; this.sk = skel; this.n = this.P.length / 3; this.now = (this.now ?? 0) + 1; if (this.cs?.length !== this.n) { this.cs = new Int32Array(this.n); this.cp = new Float32Array(6 * this.n); }
    if (this.idx === idx && this.n0 === this.n) return; this.idx = idx; this.n0 = this.n;
    const n = this.n, rep = this.rep = new Int32Array(n), m = new Map(), P = this.P;
    for (let v = 0; v < n; v++) { const k = Math.round(P[3 * v] * 2e4) + ',' + Math.round(P[3 * v + 1] * 2e4) + ',' + Math.round(P[3 * v + 2] * 2e4), r = m.get(k); if (r === undefined) { m.set(k, v); rep[v] = v; } else rep[v] = r; }
    const c = this.off = new Int32Array(n + 1), E = (a, b) => { c[a + 1]++; c[b + 1]++; };
    const each = f => { for (let i = 0; i < idx.length; i += 3) { const a = rep[idx[i]], b = rep[idx[i + 1]], d = rep[idx[i + 2]]; if (a !== b) f(a, b); if (b !== d) f(b, d); if (d !== a) f(d, a); } };
    each(E); for (let i = 0; i < n; i++) c[i + 1] += c[i]; const w = c.slice(), nb = this.nb = new Int32Array(c[n]); each((a, b) => { nb[w[a]++] = b; nb[w[b]++] = a; });
    // her body is the biggest connected piece (eyes, teeth and lashes are their own)
    const seen = new Int32Array(n).fill(-1); let best = 0, bi = 0; for (let s = 0, id = 0; s < n; s++) { if (rep[s] !== s || seen[s] >= 0) continue; const q = [s]; seen[s] = id; for (let h = 0; h < q.length; h++) for (let k = c[q[h]]; k < c[q[h] + 1]; k++) if (seen[nb[k]] < 0) { seen[nb[k]] = id; q.push(nb[k]); } if (q.length > best) { best = q.length; bi = id; } id++; }
    this.ok = Uint8Array.from({length: n}, (_, v) => rep[v] === v && seen[v] === bi ? 1 : 0); this.mark = new Int32Array(n); this.stamp = 0;
  }
  frame() {
    this.now++; // (where a point is gets worked out once a frame, and remembered)
    const B = this.sk.bones, I = this.sk.boneInverses, D = this.dq?.length === B.length * 8 ? this.dq : (this.dq = new Float64Array(B.length * 8)), q = this.r;
    for (let i = 0; i < B.length; i++) { qm.multiplyMatrices(B[i].matrixWorld, I[i]); qm.decompose(t1, q, ONE); D.set([q.x, q.y, q.z, q.w, 0.5 * (t1.x * q.w + t1.y * q.z - t1.z * q.y), 0.5 * (t1.y * q.w + t1.z * q.x - t1.x * q.z), 0.5 * (t1.z * q.w + t1.x * q.y - t1.y * q.x), -0.5 * (t1.x * q.x + t1.y * q.y + t1.z * q.z)], 8 * i); }
  }
  xf(v) { // how the skin at point v has moved: a turn (r) and a shift (t)
    const D = this.dq, e = [0, 0, 0, 0, 0, 0, 0, 0], b0 = 8 * this.si[4 * v];
    for (let k = 0; k < 4; k++) { let w = this.sw[4 * v + k]; if (w <= 0) continue; const b = 8 * this.si[4 * v + k]; if (D[b] * D[b0] + D[b + 1] * D[b0 + 1] + D[b + 2] * D[b0 + 2] + D[b + 3] * D[b0 + 3] < 0) w = -w; for (let i = 0; i < 8; i++) e[i] += w * D[b + i]; }
    const l = Math.hypot(e[0], e[1], e[2], e[3]) || 1, [x, y, z, w, a, b, c, d] = e.map(k => k / l); this.r.set(x, y, z, w);
    this.t.set(2 * (-d * x + a * w - b * z + c * y), 2 * (-d * y + a * z + b * w - c * x), 2 * (-d * z - a * y + b * x + c * w));
  }
  at(v, p, n) {
    const c = this.cp, o = 6 * v; if (this.cs[v] !== this.now) { this.cs[v] = this.now; this.xf(v); sQ.fromArray(this.P, 3 * v).applyQuaternion(this.r).add(this.t).toArray(c, o); sQ.fromArray(this.N, 3 * v).applyQuaternion(this.r).toArray(c, o + 3); }
    p.fromArray(c, o); if (n) n.fromArray(c, o + 3); return p;
  }
  nearest(p, step = 1) { let b = -1, bd = 1e9; for (let v = 0; v < this.n; v += step) { if (!this.ok[v]) continue; const d = this.at(v, t1).distanceToSquared(p); if (d < bd) { bd = d; b = v; } } return b < 0 ? b : this.near(b, p); }
  near(v, p) { let d = this.at(v, t1).distanceToSquared(p); for (let it = 0; it < 60; it++) { let b = v; for (let k = this.off[v]; k < this.off[v + 1]; k++) { const a = this.nb[k], e = this.at(a, t1).distanceToSquared(p); if (e < d) { d = e; b = a; } for (let j = this.off[a]; j < this.off[a + 1]; j++) { const c = this.nb[j], f = this.at(c, t1).distanceToSquared(p); if (f < d) { d = f; b = c; } } } if (b === v) break; v = b; } return v; }
  // the smoothed surface round p: its height under p (returned) and its normal (out)
  height(v, p, rad, out) {
    const st = ++this.stamp, q = [v]; this.mark[v] = st; let W = 0, H = 0; out.set(0, 0, 0); const r2 = Math.max(rad * rad, 1.7 * this.at(v, t1).distanceToSquared(p));
    for (let h = 0; h < q.length && q.length < 260; h++) { const a = q[h]; this.at(a, vP, vN); const d = vP.distanceToSquared(p); if (d >= r2 && h) continue; const w = (1 - Math.min(0.999, d / r2)) ** 2; W += w; H += w * (t2.copy(p).sub(vP).dot(vN) - (this.lift ? this.lift[a] : 0)); out.addScaledVector(vN, w); for (let k = this.off[a]; k < this.off[a + 1]; k++) { const b = this.nb[k]; if (this.mark[b] !== st) { this.mark[b] = st; q.push(b); } } }
    out.normalize(); return H / W;
  }
  // how far every point is from the given ones, walking over her skin
  field(src) {
    const n = this.n, F = new Float32Array(n).fill(1e9), B = [], P = this.P, S = 0.004; const put = (v, d) => { F[v] = d; (B[Math.floor(d / S)] ??= []).push(v); }; for (const v of src) put(v, 0);
    for (let i = 0; i < B.length; i++) { const q = B[i]; if (!q) continue; for (let h = 0; h < q.length; h++) { const v = q[h]; if (Math.floor(F[v] / S) < i) continue; for (let k = this.off[v]; k < this.off[v + 1]; k++) { const a = this.nb[k], d = F[v] + Math.hypot(P[3 * a] - P[3 * v], P[3 * a + 1] - P[3 * v + 1], P[3 * a + 2] - P[3 * v + 2]); if (d < F[a] - 1e-7) put(a, d); } } } return F;
  }
  // what she wears stands off her skin: how far out the cloth is over each point, straight along the skin's normal (all at
  // rest). list: [{geo, keep(x, y, z, arm)}], keep leaving out the strips past a hem or neckline that are never drawn
  wear(list) {
    const L = this.lift = new Float32Array(this.n); if (!list.length) return; const g = new Map(), C = 0.012, K = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512, T = [], f = x => Math.floor(x / C);
    for (const {geo, keep} of list) { const p = geo.attributes.position.array, ix = geo.index?.array, am = geo.attributes.arm?.array, n = ix ? ix.length : p.length / 3;
      for (let i = 0; i < n; i += 3) { const a = ix ? ix[i] : i, b = ix ? ix[i + 1] : i + 1, c = ix ? ix[i + 2] : i + 2, q = [p[3 * a], p[3 * a + 1], p[3 * a + 2], p[3 * b], p[3 * b + 1], p[3 * b + 2], p[3 * c], p[3 * c + 1], p[3 * c + 2]];
        if (keep && !keep((q[0] + q[3] + q[6]) / 3, (q[1] + q[4] + q[7]) / 3, (q[2] + q[5] + q[8]) / 3, am ? am[a] : 0)) continue;
        const t = T.length / 9; T.push(...q); const lo = k => f(Math.min(q[k], q[k + 3], q[k + 6])), hi = k => f(Math.max(q[k], q[k + 3], q[k + 6]));
        for (let x = lo(0), X = hi(0); x <= X; x++) for (let y = lo(1), Y = hi(1); y <= Y; y++) for (let z = lo(2), Z = hi(2); z <= Z; z++) { const k = K(x, y, z), l = g.get(k); if (l) l.push(t); else g.set(k, [t]); } } }
    const seen = new Int32Array(T.length / 9).fill(-1);
    for (let v = 0; v < this.n; v++) { if (!this.ok[v]) continue; const e = 3 * v, x = this.P[e], y = this.P[e + 1], z = this.P[e + 2], a = this.N[e], b = this.N[e + 1], c = this.N[e + 2]; let m = 0, was = NaN;
      for (let s = 0; s <= 0.045; s += C / 4) { const k = K(f(x + a * s), f(y + b * s), f(z + c * s)); if (k === was) continue; was = k; const l = g.get(k); if (!l) continue;
        for (const t of l) { if (seen[t] === v) continue; seen[t] = v; const o = 9 * t, ux = T[o + 3] - T[o], uy = T[o + 4] - T[o + 1], uz = T[o + 5] - T[o + 2], wx = T[o + 6] - T[o], wy = T[o + 7] - T[o + 1], wz = T[o + 8] - T[o + 2];
          const hx = b * wz - c * wy, hy = c * wx - a * wz, hz = a * wy - b * wx, d = ux * hx + uy * hy + uz * hz; if (Math.abs(d) < 1e-14) continue; const sx = x - T[o], sy = y - T[o + 1], sz = z - T[o + 2], r = (sx * hx + sy * hy + sz * hz) / d; if (r < -0.01 || r > 1.01) continue;
          const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, w = (a * qx + b * qy + c * qz) / d; if (w < -0.01 || r + w > 1.01) continue; const h = (wx * qx + wy * qy + wz * qz) / d; if (h > m && h < 0.045) m = h; } }
      L[v] = m; }
    // evened out a little, never lower than the cloth itself
    for (let it = 0; it < 2; it++) { const o = L.slice(); for (let v = 0; v < this.n; v++) { if (!this.ok[v] || !o[v]) continue; let s = o[v], n = 1; for (let k = this.off[v]; k < this.off[v + 1]; k++) if (o[this.nb[k]]) { s += o[this.nb[k]]; n++; } L[v] = Math.max(o[v], s / n); } }
  }
}

export class Crawler {
  constructor(skin) { this.s = skin; this.p = V(); this.h = V().set(0, 0, 1); this.n = V().set(0, 1, 0); this.v = -1; this.goal = null; this.seeds = []; this.fl = 0; this.water = false; this.lim = null; this.rp = V(); this.rh = V(); this.rn = V(); }
  hold() { if (this.v < 0) return; this.s.xf(this.v); const q = this.s.r.clone().invert(); this.rp.copy(this.p).sub(this.s.t).applyQuaternion(q); this.rh.copy(this.h).applyQuaternion(q); this.rn.copy(this.n).applyQuaternion(q); if (this.m) (this.rm ??= V()).copy(this.m).applyQuaternion(q); }
  ride() { if (this.v < 0) return; this.s.xf(this.v); this.p.copy(this.rp).applyQuaternion(this.s.r).add(this.s.t); this.h.copy(this.rh).applyQuaternion(this.s.r); this.n.copy(this.rn).applyQuaternion(this.s.r); if (this.m && this.rm) this.m.copy(this.rm).applyQuaternion(this.s.r); }
  place(p, h, off) { this.p.copy(p); this.h.copy(h).normalize(); const v = this.s.nearest(p, 2), d = v < 0 ? 9 : this.s.at(v, t3).distanceTo(p); if (p.y < this.fl + 1.6 * off && d > 2.5 * off) { this.v = -1; this.n.set(0, 1, 0); } else { this.v = v; this.s.height(v, p, 3 * off, this.n); } this.goal = null; this.hold(); }
  // standing still it stays on top: if she puts something on, it comes up through it, and down again when that goes
  settle(dt, rad, off) { if (!this.rail || this.v < 0) return; const e = off - this.s.height(this.v, this.p, rad, sN); if (Math.abs(e) > 0.15 * off) this.p.addScaledVector(this.n, e * Math.min(1, dt * 12)); }
  // send it to a point of her skin, or (v < 0) to a place on the floor
  send(v, p) { let src = [v]; if (v < 0) { const s = this.s, y = []; let lo = 1e9; for (let i = 0; i < s.n; i++) if (s.ok[i]) { const h = s.at(i, t1).y; y[i] = h; if (h < lo) lo = h; } const at = Math.max(lo, this.fl); src = []; for (const i in y) if (Math.abs(y[i] - at) < 0.015) src.push(+i); } this.goal = {v, p: p.clone(), F: this.s.field(src), t: 0, best: 1e9}; }
  // a dead straight line: aim() fixes the flat slice through her (m, its side) that the line lies in, way() is the way on
  // along it from where it is now. The slice rides along with her, and nothing but a new aim() turns it
  aim(w, m) { this.m = m ? m.clone() : V().crossVectors(this.n, w); if (this.m.lengthSq() < 1e-6) this.m.crossVectors(this.n, this.h); this.m.normalize(); this.turning = true; this.flat = null; this.hold(); }
  way() {
    const u = V().crossVectors(this.m, this.n), l = u.length(); if (l > 1e-6) u.divideScalar(l); const k = u.dot(this.h); if (k > 0.8) this.turning = false;
    if (l < 0.25 && !this.turning) { this.flat ||= this.h.clone(); return this.h.clone(); } // the slice lies flat on her here: straight on over it
    if (this.flat) { const was = u.dot(this.flat); this.flat = null; if (was < -0.5 && !this.turning && Math.abs(this.m.y) > 0.7) { this.m.negate(); this.hold(); u.negate(); } } // a level line going over her shoulder: on the other side still on, not back. (up stays up)
    return u;
  }
  // want: the way to go, as a direction in the room; off: how high its middle rides; returns how far it went
  step(dt, want, speed, off) {
    const s = this.s, rad = this.rad ?? Math.max(0.02, 1.5 * off), g = this.goal, u = V(); this.ride(); let drop = false, slide = false;
    if (g && !want) { let left; // finding its own way
      if (this.v >= 0) { const look = Math.max(0.05, 2.2 * off); let c = this.v, e = s.at(c, t3).distanceTo(this.p); for (let i = 0; i < 80 && g.F[c] > 0; i++) { let b = c; for (let k = s.off[c]; k < s.off[c + 1]; k++) if (g.F[s.nb[k]] < g.F[b]) b = s.nb[k]; if (b === c) break; c = b; if (s.at(c, t3).distanceTo(this.p) > look + 0.5 * e) break; }
        u.copy(s.at(c, t3)).sub(this.p); left = g.F[this.v] + (g.v < 0 ? 5 : 0); if (g.v >= 0 && g.F[this.v] < Math.max(0.012, 1.1 * off)) { this.goal = null; u.set(0, 0, 0); } else if (g.v < 0 && g.F[this.v] < 0.05 + off) { drop = true; u.copy(g.p).sub(this.p).setY(-0.1); } }
      else { const a = g.v < 0 ? g.p : this.foot(g.F); u.copy(a).sub(this.p).setY(0); left = u.length() + (g.v < 0 ? 0 : 5); slide = g.v < 0; if (g.v < 0 && left < 0.02) { this.goal = null; u.set(0, 0, 0); } }
      if (left < g.best - 0.004) { g.best = left; g.t = 0; } else if ((g.t += dt) > 2) this.goal = null;
    } else if (want) { this.goal = null; u.copy(want); }
    if (g && g.t > 0.45 && !this.rail) g.rail = true; // stuck on the way: keep to the route point by point
    if ((this.rail || g?.rail) && g && this.goal && !want && !drop && this.v >= 0) return this.along(g.F, speed * dt, dt, off);
    u.addScaledVector(this.n, -u.dot(this.n)); const go = u.length() > 1e-4; if (!go) { this.settle(dt, rad, off); this.hold(); return 0; } u.normalize(); u.addScaledVector(t3.crossVectors(this.n, u), (this.weave ?? 1) * (this.v < 0 ? 0.6 : 0.3) * Math.sin((this.d ??= 0) / (4.5 * off))).normalize(); // the slither
    // it turns smoothly; asked to go straight back, it swings round one side
    if (u.dot(this.h) < -0.6) u.addScaledVector(t3.crossVectors(this.n, this.h), this.side ??= 0.8).normalize(); else this.side = undefined;
    this.h.lerp(u, Math.min(1, dt * (this.weave === 0 && !this.rail ? Math.max(4, speed / (1.5 * off)) : Math.max(2.2, speed / (2.2 * off))))).addScaledVector(this.n, -this.h.dot(this.n)).normalize();
    if (want && this.weave === 0 && this.m && !this.turning) this.h.copy(u); // on its line: exactly along it
    const was = t4.copy(this.p); this.p.addScaledVector(this.h, speed * dt);
    if (this.v >= 0) {
      this.v = s.near(this.v, sP.copy(this.p).addScaledVector(this.n, -off)); let H = s.height(this.v, this.p, rad, sN);
      if (!this.rail) { // past an edge (an ear, a fingertip) there is no skin under it any more: what counts is how far the nearest skin is, or it would go straight on through the air
        let d = s.at(this.v, t3).distanceTo(this.p), l = s.lift ? s.lift[this.v] : 0; if (d > l + 2 * off + 0.03 && (this.seek = (this.seek ?? 0) + 1) % 6 === 1) { this.v = s.nearest(this.p, 2); H = s.height(this.v, this.p, rad, sN); d = s.at(this.v, t3).distanceTo(this.p); l = s.lift ? s.lift[this.v] : 0; }
        if (d > H + l + 0.02 && d > off + l + 0.01) { H = d - l; sN.copy(this.p).sub(t3).divideScalar(d); } }
      this.p.addScaledVector(sN, Math.max(-1, Math.min(1, (off - H) * Math.min(1, dt * 12)))); if (want && this.weave === 0 && this.m && !this.turning) this.p.addScaledVector(this.m, -t3.copy(this.p).sub(t4).dot(this.m)); this.n.lerp(sN, Math.min(1, dt * 12)).normalize(); this.h.addScaledVector(this.n, -this.h.dot(this.n)).normalize();
      const y0 = this.fl + off; if (!this.water && this.p.y < y0) this.p.y = y0; // (in the water it may go below the surface)
      if ((drop && Math.abs(this.p.y - y0) < 0.6) || (want && this.weave === 0 && !this.water && this.p.y < y0 + 0.08 && this.h.y < -0.15) || (!this.water && this.p.y < y0 + 0.05 * off + 0.004 && this.h.y < -0.15 && !(g && g.v >= 0))) { this.v = -1; t3.copy(this.n).setY(0); this.h.setY(0).addScaledVector(t3, 1.2).normalize(); this.n.set(0, 1, 0); this.p.addScaledVector(t3, 0.3 * off); this.free = 0.5; }
    } else {
      if (this.box && !this.lim) { const b = this.box; this.p.x = Math.max(Math.min(b[0], was.x), Math.min(Math.max(b[1], was.x), this.p.x)); this.p.z = Math.max(Math.min(b[2], was.z), Math.min(Math.max(b[3], was.z), this.p.z)); } // the room's walls
      if (this.lim) { const a = this.p.x - this.lim[0], b = this.p.z - this.lim[1], l = Math.hypot(a, b); if (l > this.lim[2]) { this.p.x -= a * (1 - this.lim[2] / l); this.p.z -= b * (1 - this.lim[2] / l); } } // it stays on the bed or the stage
      { const d = this.fl + off - this.p.y, m = Math.max(0.3, 1.5 * speed) * dt; this.p.y += Math.max(-m, Math.min(m, d * Math.min(1, dt * 10))); } // it lets itself down, it doesn't fall
      this.free = Math.max(0, (this.free ?? 0) - dt);
      for (let i = 0; i < this.seeds.length; i++) { const v = this.seeds[i] = s.near(this.seeds[i], this.p), H = s.height(v, this.p, rad, sN), d = s.at(v, t3).distanceTo(this.p); if (d > off * 1.6 + 0.03 || H > off) { // her feet off the ground (on a stool, the bed's edge): it rears up to them
          const a = t3.x - this.p.x, b = t3.z - this.p.z, l = Math.hypot(a, b), up = t3.y - this.p.y; if (slide || this.free > 0 || up < 0 || up > 0.6 || l > off + 0.05 || (!g && a * this.h.x + b * this.h.z < 0.3 * l)) continue;
          this.v = v; this.n.lerp(sN, 0.5).normalize(); this.h.y += 1; this.h.addScaledVector(this.n, -this.h.dot(this.n)).normalize(); break; }
        t3.copy(sN).setY(0); if (t3.lengthSq() < 0.01) t3.copy(this.p).sub(s.at(v, sP)).setY(0); t3.normalize();
        if (slide || this.free > 0 || this.h.dot(t3) > 0.1) { this.p.addScaledVector(t3, Math.min(0.02, off - H)); const k = this.h.dot(t3); if (k < 0) this.h.addScaledVector(t3, -k).addScaledVector(t1.set(-t3.z, 0, t3.x), this.h.x * -t3.z + this.h.z * t3.x < 0 ? -0.3 : 0.3).normalize(); }
        else { this.v = v; this.n.lerp(sN, 0.5).normalize(); this.h.y += 1; this.h.addScaledVector(this.n, -this.h.dot(this.n)).normalize(); break; } }
    }
    this.hold(); const l = was.distanceTo(this.p); this.d += l; return l;
  }
  // a tiny one finding its way keeps to its route from point to point of the skin: where an arm rests against the body
  // the two surfaces press together, and feeling for the nearest skin there left it stuck between them
  along(F, go, dt, off) {
    const s = this.s, down = c => { let b = c; for (let k = s.off[c]; k < s.off[c + 1]; k++) if (F[s.nb[k]] < F[b]) b = s.nb[k]; return b; };
    const was = t4.copy(this.p); let left = go, c = this.v;
    for (let i = 0; i < 40 && left > 1e-6; i++) {
      c = this.v; for (let k = 0; k < 2; k++) c = down(c);
      s.at(c, t3, sN); t3.addScaledVector(sN, off + (s.lift ? s.lift[c] : 0)).sub(this.p); const l = t3.length(), q = Math.min(l, left); if (l > 1e-6) { this.p.addScaledVector(t3, q / l); this.h.lerp(t1.copy(t3).divideScalar(l), Math.min(1, dt * 14 * q / go)); } left -= q;
      if (q >= 0.5 * l) { const b = down(this.v); if (b === this.v) break; this.v = b; }
    }
    s.at(this.v, t3, sN); this.n.lerp(sN, Math.min(1, dt * 14)).normalize(); this.h.addScaledVector(this.n, -this.h.dot(this.n)); if (this.h.lengthSq() < 1e-6) this.h.set(this.n.y, this.n.z, this.n.x).addScaledVector(this.n, -this.h.dot(this.n)); this.h.normalize();
    this.hold(); const l = was.distanceTo(this.p); this.d = (this.d ?? 0) + l; return l;
  }
  foot(F) { let b = null, bd = 1e9; for (const v of this.seeds) { const p = this.s.at(v, V()); const d = F[v] + p.distanceTo(this.p) + 4 * Math.max(0, p.y - this.fl - 0.05); if (d < bd) { bd = d; b = p; } } return b ?? this.p; }
}
