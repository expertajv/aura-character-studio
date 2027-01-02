// camfly.js — a tiny camera that flies anywhere but never goes through anything: a little ball (radius r) that is pushed
// out of whatever it touches and slides along it. Here: the things in the room. Her body is handed in by main.js.
import * as THREE from 'three';
const _q = new THREE.Vector3(), _c = new THREE.Vector3(), _b = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _im = new THREE.Matrix4(), _tri = new THREE.Triangle(), _sp = new THREE.Sphere();

// a mesh's triangles, sorted into little boxes (at the size the mesh has in the room, so distances are true)
class Grid {
  constructor(geo, sx, sy, sz) {
    const p = geo.attributes.position, ix = geo.index, n = ix ? ix.count : p.count, T = [], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], s = [sx, sy, sz]; this.s = s;
    for (let i = 0; i + 2 < n; i += 3) for (let k = 0; k < 3; k++) { const v = ix ? ix.getX(i + k) : i + k, c = [p.getX(v) * sx, p.getY(v) * sy, p.getZ(v) * sz]; for (let j = 0; j < 3; j++) { T.push(c[j]); if (c[j] < lo[j]) lo[j] = c[j]; if (c[j] > hi[j]) hi[j] = c[j]; } }
    this.T = Float32Array.from(T); this.C = Math.max(0.02, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 64); this.g = new Map(); this.big = []; this.mark = new Int32Array(T.length / 9); this.st = 0;
    const f = x => Math.floor(x / this.C);
    for (let t = 0; t < T.length / 9; t++) { const a = k => f(Math.min(T[9 * t + k], T[9 * t + k + 3], T[9 * t + k + 6])), b = k => f(Math.max(T[9 * t + k], T[9 * t + k + 3], T[9 * t + k + 6])), x0 = a(0), x1 = b(0), y0 = a(1), y1 = b(1), z0 = a(2), z1 = b(2);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 300) { this.big.push(t); continue; }
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) { const k = this.key(x, y, z), l = this.g.get(k); if (l) l.push(t); else this.g.set(k, [t]); } }
  }
  key(x, y, z) { return (x + 2048) * 16777216 + (y + 2048) * 4096 + z + 2048; }
  // the nearest point of it within r of q; its distance, or r when there is none
  closest(q, r, out) {
    const T = this.T, st = ++this.st, C = this.C; let best = r; const hit = t => { if (this.mark[t] === st) return; this.mark[t] = st; const o = 9 * t; _tri.a.fromArray(T, o); _tri.b.fromArray(T, o + 3); _tri.c.fromArray(T, o + 6); _tri.closestPointToPoint(q, _b); const d = _b.distanceTo(q); if (d < best) { best = d; out.copy(_b); } };
    for (const t of this.big) hit(t); const f = x => Math.floor(x / C);
    if (this.g.size) for (let x = f(q.x - r); x <= f(q.x + r); x++) for (let y = f(q.y - r); y <= f(q.y + r); y++) for (let z = f(q.z - r); z <= f(q.z + r); z++) { const l = this.g.get(this.key(x, y, z)); if (l) for (const t of l) hit(t); }
    return best;
  }
}

export class Solids {
  constructor() { this.list = []; this.near = []; this.geo = new WeakMap(); this.bodies = []; }
  // every solid thing that is showing now; solid(mesh) says what counts. Other people are taken from their skeletons
  collect(root, solid, mine) {
    this.list = []; const sk = new Set(); const go = o => { if (!o.visible) return; if (o.isSkinnedMesh) { if (o.skeleton && o.skeleton !== mine) sk.add(o.skeleton); } else if (o.isMesh && o.geometry?.attributes.position && solid(o)) this.list.push(o); for (const c of o.children) go(c); };
    go(root); this.bodies = [...sk];
  }
  info(g) { let i = this.geo.get(g); const v = g.attributes.position.version; if (!i) this.geo.set(g, i = {v, n: 0, grids: []}); else if (v !== i.v) { i.v = v; i.n++; i.grids = []; g.boundingSphere = null; } i.dyn = i.n > 1 || g.attributes.position.usage === THREE.DynamicDrawUsage; return i; }
  // the things within R of p, for this frame
  frame(p, R) {
    this.near = []; const put = (o, M, i, j = -1) => {
      const e = M.elements, x = Math.hypot(e[0], e[1], e[2]), y = Math.hypot(e[4], e[5], e[6]), z = Math.hypot(e[8], e[9], e[10]); if (Math.min(x, y, z) < 1e-6) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); _sp.copy(o.geometry.boundingSphere).applyMatrix4(M); if (_sp.center.distanceTo(p) > _sp.radius + R) return;
      this.near.push({o, i, j, e: Float64Array.from(e), x: M.determinant() < 0 ? -x : x, y, z}); };
    for (const o of this.list) { const i = this.info(o.geometry); if (i.dyn) { this.shape(o, p, R); continue; }
      if (o.isInstancedMesh) { const n = Math.min(o.count, 400); for (let k = 0; k < n; k++) { o.getMatrixAt(k, _im); put(o, _im.premultiply(o.matrixWorld), i, k); } } else put(o, o.matrixWorld, i); }
    for (const s of this.bodies) this.person(s, p, R);
  }
  // something that changes shape all the time (a plait, a tail, a snake, a rope): its points themselves, as small balls
  shape(o, p, R) { const a = o.geometry.attributes.position, st = Math.max(1, Math.floor(a.count / 2500)), B = []; for (let i = 0; i < a.count; i += st) { _w.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); if (_w.distanceToSquared(p) < R * R) B.push(_w.x, _w.y, _w.z); } if (B.length) this.near.push({o, B}); }
  person(s, p, R) {
    const size = n => /^(chest|abdomen|pelvis|belly)/.test(n) ? 0.13 : /^head/.test(n) ? 0.12 : /^thigh/.test(n) ? 0.085 : /^neck/.test(n) ? 0.06 : /^(shin|foot)/.test(n) ? 0.058 : /^upperArm/.test(n) ? 0.05 : /^(forearm|hand)/.test(n) ? 0.042 : 0, L = [];
    for (const b of s.bones) { const r = size(b.name || ''), kid = b.children.find(c => c.isBone && size(c.name || '')); if (!r) continue; const a = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld), c = kid ? new THREE.Vector3().setFromMatrixPosition(kid.matrixWorld) : a.clone().add(/^head/.test(b.name) ? _w.set(0, 0.09, 0).transformDirection(b.matrixWorld).multiplyScalar(0.09) : _w.set(0, 0, 0)); if (a.distanceTo(p) < R + r + a.distanceTo(c)) L.push({a, c, r}); }
    if (L.length) this.near.push({L});
  }
  // the grid of a near thing, and p as that thing sees it (_q)
  into(k, p) {
    const {e, x, y, z, i, o} = k; let g = i.grids.find(g => Math.abs(g.s[0] - x) < 0.01 * Math.abs(x) && Math.abs(g.s[1] - y) < 0.01 * y && Math.abs(g.s[2] - z) < 0.01 * z); if (!g) { if (i.grids.length > 24) i.grids.shift(); i.grids.push(g = new Grid(o.geometry, x, y, z)); }
    const a = p.x - e[12], b = p.y - e[13], c = p.z - e[14]; _q.set((e[0] * a + e[1] * b + e[2] * c) / x, (e[4] * a + e[5] * b + e[6] * c) / y, (e[8] * a + e[9] * b + e[10] * c) / z); return g;
  }
  // and back into the room
  back({e, x, y, z}, v) { const {x: a, y: b, z: c} = v; return v.set(e[0] / x * a + e[4] / y * b + e[8] / z * c + e[12], e[1] / x * a + e[5] / y * b + e[9] / z * c + e[13], e[2] / x * a + e[6] / y * b + e[10] / z * c + e[14]); }
  // the nearest surface within R of p, to land on: {c: the point, d: how far, n: out of it, at(): where that place is now}.
  // (Other people are only known roughly, so nothing lands on them)
  surface(p, R) {
    let best = R, hit = null; for (const k of this.near) {
      if (k.L) continue; if (k.B) { const h = this.shapeAt(k.o, p, best); if (h) { best = h.d; hit = h; } continue; }
      const d = this.into(k, p).closest(_q, best, _c); if (d < best) { best = d; hit = {c: this.back(k, _c.clone()), d, k}; } }
    if (!hit) return null; const {c, d, k} = hit; hit.n = d > 1e-6 ? new THREE.Vector3().subVectors(p, c).divideScalar(d) : new THREE.Vector3(0, 1, 0);
    if (k) { const o = k.o, j = k.j; hit.at = () => { if (!this.list.includes(o)) return null; _im.identity(); if (j >= 0) o.getMatrixAt(j, _im); _im.premultiply(o.matrixWorld); const t = {p: new THREE.Vector3(), q: new THREE.Quaternion()}; _im.decompose(t.p, t.q, _w); return t; }; } return hit;
  }
  // the same on something that changes shape (a plait, a tail, a snake): its triangles as they are now
  shapeAt(o, p, R) {
    const a = o.geometry.attributes.position, A = a.array, ix = o.geometry.index?.array, n = Math.min(ix ? ix.length : a.count, o.geometry.drawRange.start + o.geometry.drawRange.count), s = o.matrixWorld.getMaxScaleOnAxis(), q = o.worldToLocal(p.clone()); let best = R / s, t = -1; const c = new THREE.Vector3(), S = a.itemSize;
    if (a.isInterleavedBufferAttribute) return null;
    for (let i = o.geometry.drawRange.start; i + 2 < n; i += 3) { const u = S * (ix ? ix[i] : i), v = S * (ix ? ix[i + 1] : i + 1), w = S * (ix ? ix[i + 2] : i + 2); let far = false; for (let k = 0; k < 3; k++) { const g = k ? k > 1 ? q.z : q.y : q.x; if (Math.min(A[u + k], A[v + k], A[w + k]) > g + best || Math.max(A[u + k], A[v + k], A[w + k]) < g - best) { far = true; break; } } if (far) continue;
      _tri.a.fromArray(A, u); _tri.b.fromArray(A, v); _tri.c.fromArray(A, w); _tri.closestPointToPoint(q, _b); const d = _b.distanceTo(q); if (d < best) { best = d; t = i; c.copy(_b); } }
    if (t < 0) return null; const at = () => { if (!this.list.includes(o)) return null; const P = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(a, ix ? ix[t + k] : t + k).applyMatrix4(o.matrixWorld)), x = P[1].clone().sub(P[0]).normalize(), z = x.clone().cross(P[2].clone().sub(P[0])).normalize(); if (z.lengthSq() < 0.5) return null; return {p: P[0].add(P[1]).add(P[2]).divideScalar(3), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z))}; };
    return {c: o.localToWorld(c), d: best * s, at};
  }
  // push p (a ball of radius r) out of everything near; true if it touched something
  push(p, r) {
    let any = false; const out = (c, d, r) => { any = true; if (d > 1e-7) p.addScaledVector(_d.subVectors(p, c), (r - d) / d); else p.y += r; };
    for (const k of this.near) {
      if (k.B) { const R = r + 0.004, B = k.B; for (let i = 0; i < B.length; i += 3) { _c.set(B[i], B[i + 1], B[i + 2]); const d = _c.distanceTo(p); if (d < R) out(_c, d, R); } continue; }
      if (k.L) { for (const {a, c, r: q} of k.L) { _w.subVectors(c, a); const l = _w.lengthSq(), t = l ? Math.max(0, Math.min(1, _d.subVectors(p, a).dot(_w) / l)) : 0; _c.copy(a).addScaledVector(_w, t); const d = _c.distanceTo(p); if (d < q + r) out(_c, d, q + r); } continue; }
      const d = this.into(k, p).closest(_q, r, _c); if (d < r) out(this.back(k, _c), d, r);
    }
    return any;
  }
}

// move p by v: in steps smaller than the ball, each pushed clear, so however fast it goes it can't pass through a wall.
// body(p, r) does the same for her. Where it is wedged between two things it stays where it was.
export function fly(p, v, r, solids, body) {
  const l = v.length(), n = Math.max(1, Math.min(60, Math.ceil(l / (0.45 * r)))), lim = Math.min(1, 60 * 0.45 * r / Math.max(l, 1e-9)); let hit = false;
  const clear = () => { for (let i = 0; i < 6; i++) { const a = solids.push(p, r), b = body ? body(p, r) : false; if (!a && !b) return true; hit = true; } _w.copy(p); _o.copy(p); const a = solids.push(_o, 0.8 * r), b = body ? body(_o, 0.8 * r) : false; return !a && !b; };
  for (let i = 0; i < n; i++) { const x = p.x, y = p.y, z = p.z; p.addScaledVector(v, lim / n); if (!clear() && l > 0) { p.set(x, y, z); break; } }
  return hit;
}
