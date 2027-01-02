// camlegs.js — four legs for the tiny camera: it lands on whatever surface is there, stands and walks on it (floor, wall,
// table, her), and goes along when that surface moves. The surfaces themselves are found by main.js and handed in.
import * as THREE from 'three';
const V = () => new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), a = V(), b = V(), c = V(), q = new THREE.Quaternion(), ease = (k, dt) => 1 - Math.exp(-k * dt);
export const STAND = 2.2; // how high it stands, in radii
const ANG = [0.56, -0.56, 2.5, -2.5]; // where its feet are, turned from straight ahead: front left and right, back left and right

// turn n towards m by the share k (also when they point opposite ways, where a plain blend would stick)
const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), swing = (n, m, k) => n.applyQuaternion(q1.identity().slerp(q0.setFromUnitVectors(n, m), k)).normalize();
// env: surf(p, R) → the nearest surface {c, d, n, skin, at()} or null; move(p, v) → moves p by v without going through things
export class Legs {
  constructor() { this.state = 'fly'; this.n = V().set(0, 1, 0); this.h = V().set(0, 0, 1); this.v = V(); this.dir = V(); this.hold = null; this.turn = 0; this.lost = 0; this.t = 0; this.feet = ANG.map((g, i) => ({g, o: V(), a: V(), b: V(), t: 1, pair: i === 0 || i === 3 ? 0 : 1, on: false})); this.r = 0; }
  reset() { this.state = 'fly'; this.hold = null; this.v.set(0, 0, 0); this.lost = this.t = 0; for (const f of this.feet) { f.t = 1; f.on = false; } }
  down(dir) { this.state = 'down'; this.dir.copy(dir).normalize(); this.t = 0; this.v.set(0, 0, 0); }
  off() { this.reset(); }
  // the surface it stands on has moved since the last frame: p, its feet and its heading go with it. Returns how far it turned
  ride(p) {
    if (!this.hold) return 0; const now = this.hold.at(); if (!now) { this.hold = null; return 0; } const was = this.hold.was; q.copy(now.q).multiply(a4.copy(was.q).invert()); if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    p.sub(was.p).applyQuaternion(q).add(now.p); this.n.applyQuaternion(q); this.h.applyQuaternion(q); for (const f of this.feet) { f.o.applyQuaternion(q); f.a.applyQuaternion(q); f.b.applyQuaternion(q); }
    this.hold.was = now; return 2 * Math.atan2(q.y, q.w);
  }
  grip(s) { const w = s.at(); this.hold = w ? {at: s.at, was: w} : null; }
  // which way is "ahead" on this surface, for someone looking along look with the picture's top at top
  ahead(look, top, out) { const k = look.dot(this.n); out.copy(look).addScaledVector(this.n, -k); a.copy(top).addScaledVector(this.n, -top.dot(this.n)); return out.addScaledVector(a, -k).normalize(); }
  // one frame. I: {look, top, right, f, s, spd}. Returns 'landed' or 'lost' when that happens
  step(dt, p, r, I, env) {
    const H = STAND * r; let ev = ''; this.r = r; const was = b.copy(p).clone();
    if (this.state === 'down') {
      const s = env.surf(p, 0.3); this.t += dt;
      if (s && s.d <= H * 1.08) { this.state = 'on'; this.v.set(0, 0, 0); this.lost = 0; ev = 'landed'; for (const f of this.feet) f.on = false; }
      else { if (s) swing(this.n, s.n, ease(9, dt)); const near = s && (s.d < 2 * H || this.dir.dot(s.n) < -0.3); if (s && s.d < 2.5 * H) swing(this.dir, c.copy(s.n).negate(), ease(12, dt)); // close to anything, it turns to it
        const k = near ? Math.min(0.9, Math.max(0.12, 5 * (s.d - H))) : 0.9; let l = k * dt; if (near) l = Math.min(l, Math.max(0.1 * r, s.d - H)); env.move(p, a.copy(this.dir).multiplyScalar(l)); if (this.t > 5) { this.reset(); ev = 'lost'; } }
    }
    if (this.state === 'on') {
      const A = this.ahead(I.look, I.top, V()), S = V().crossVectors(A, this.n); if (S.dot(I.right) < 0) S.negate(); const want = A.clone().multiplyScalar(I.f).addScaledVector(S, I.s); if (want.lengthSq() > 1) want.normalize(); want.multiplyScalar(I.spd);
      this.v.lerp(want, ease(14, dt)); this.v.addScaledVector(this.n, -this.v.dot(this.n)); if (this.v.length() < 0.02 * r) this.v.set(0, 0, 0);
      const l = this.v.length() * dt, N = Math.max(1, Math.min(12, Math.ceil(l / (0.4 * r)))); let s = null;
      for (let i = 0; i < N; i++) { if (l) env.move(p, a.copy(this.v).multiplyScalar(dt / N)); s = env.surf(p, 2.4 * H); if (!s) break;
        c.copy(s.c).addScaledVector(s.n, H).sub(p); const m = c.length(), k = Math.min(m, Math.max(0.5 * m * Math.min(1, 30 * dt), l / N + 0.02 * r)); if (m > 1e-7) env.move(p, c.multiplyScalar(k / m)); const o = this.n.clone(); swing(this.n, s.n, ease(N > 1 ? 30 : 16, dt)); q.setFromUnitVectors(o, this.n); this.v.applyQuaternion(q); this.h.applyQuaternion(q); }
      if (s) { this.lost = 0; this.grip(s); } else if ((this.lost += dt) > 0.12) { this.reset(); ev = 'lost'; }
      this.h.lerp(A, ease(10, dt)).addScaledVector(this.n, -this.h.dot(this.n)); if (this.h.lengthSq() < 1e-4) this.h.copy(A); this.h.normalize();
    } else if (this.state === 'fly') { swing(this.n, UP, ease(8, dt)); a.copy(I.look).setY(0); if (a.lengthSq() > 1e-4) this.h.lerp(a.normalize(), ease(10, dt)); this.h.addScaledVector(this.n, -this.h.dot(this.n)); if (this.h.lengthSq() < 1e-4) this.h.copy(a); this.h.normalize(); }
    else { this.h.addScaledVector(this.n, -this.h.dot(this.n)); if (this.h.lengthSq() < 1e-4) this.h.set(1, 0, 0).addScaledVector(this.n, -this.n.x); this.h.normalize(); }
    this.walk(dt, p, r, c.subVectors(p, was).clone(), env); return ev;
  }
  walk(dt, p, r, went, env) {
    const side = V().crossVectors(this.n, this.h), D = V(), home = V(), goal = V(), v = this.v.length(), dur = v > 0 ? Math.max(0.045, Math.min(0.13, 1.1 * r / v)) : 0.13;
    for (const f of this.feet) {
      D.copy(this.h).multiplyScalar(Math.cos(f.g)).addScaledVector(side, Math.sin(f.g));
      if (this.state !== 'on') { const d = this.state === 'down'; goal.copy(D).multiplyScalar((d ? 2.1 : 1.5) * r).addScaledVector(this.n, -(d ? 2 : 0.9) * r); if (f.o.lengthSq() === 0) f.o.copy(goal); f.o.lerp(goal, ease(11, dt)); f.on = false; f.t = 1; continue; }
      if (f.on) { f.o.sub(went); f.a.sub(went); f.b.sub(went); } // a foot that stands stays where it is while the camera moves on
      home.copy(p).addScaledVector(D, 2.4 * r).addScaledVector(this.n, -1.2 * r).addScaledVector(this.v, Math.min(0.06, 0.9 * r / Math.max(v, 1e-6))); const s = env.surf(home, 2.2 * r);
      if (s) goal.copy(s.c).sub(p); else goal.copy(D).multiplyScalar(1.9 * r).addScaledVector(this.n, -2 * r);
      if (goal.length() > 3.3 * r) goal.setLength(3.3 * r);
      const other = this.feet.some(g => g.pair !== f.pair && g.t < 0.7), far = f.o.distanceTo(goal);
      if (f.t >= 1 && (!f.on || far > 0.9 * r && (!other || far > 1.9 * r) || v === 0 && far > 0.35 * r && !other)) { f.a.copy(f.o); f.t = 0; f.on = true; }
      if (f.t < 1) { f.b.copy(goal); f.t = Math.min(1, f.t + dt / dur); const k = f.t * f.t * (3 - 2 * f.t); f.o.lerpVectors(f.a, f.b, k).addScaledVector(this.n, 0.65 * r * Math.sin(Math.PI * k)); }
      else if (s && s.skin) { const t = env.surf(D.copy(p).add(f.o), 0.8 * r); if (t) f.o.copy(t.c).sub(p); } // her skin gives: the foot stays on it
    }
  }
}
const a4 = new THREE.Quaternion();

// what it looks like: a little round camera with a lens, on four jointed legs
export class CamBot {
  constructor(parent) {
    const g = this.g = new THREE.Group(), body = this.body = new THREE.Group(); g.add(body); parent.add(g); g.visible = false;
    const M = (color, roughness, metalness, x = {}) => new THREE.MeshStandardMaterial({color, roughness, metalness, ...x}), shell = M('#e9e7e2', 0.38, 0.1), dark = M('#17181b', 0.35, 0.5), foot = M('#e2622b', 0.6, 0);
    const put = (geo, m, to) => { const o = new THREE.Mesh(geo, m); o.userData.noCam = true; o.castShadow = o.receiveShadow = true; to.add(o); return o; }, sph = new THREE.SphereGeometry(1, 24, 18), rod = new THREE.CylinderGeometry(1, 0.8, 1, 10);
    put(sph, shell, body).scale.setScalar(0.95); const ring = put(new THREE.CylinderGeometry(0.62, 0.7, 0.34, 28), dark, body); ring.rotation.x = Math.PI / 2; ring.position.z = 0.82;
    const lens = put(sph, new THREE.MeshPhysicalMaterial({color: '#0a1426', roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03}), body); lens.scale.set(0.5, 0.5, 0.18); lens.position.z = 0.98;
    const lamp = put(sph, M('#ff3b30', 0.4, 0, {emissive: '#ff2a1c', emissiveIntensity: 1.6}), body); lamp.scale.setScalar(0.09); lamp.position.set(0.42, 0.78, 0.38);
    this.legs = ANG.map(() => ({up: put(rod, dark, g), lo: put(rod, dark, g), knee: put(sph, shell, g), foot: put(sph, foot, g)})); this.m = new THREE.Matrix4();
  }
  show(body, legs) { this.g.visible = body || legs; this.body.visible = body; for (const l of this.legs) for (const k in l) l[k].visible = legs; }
  draw(p, L, look) {
    const r = L.r; if (!this.g.visible || !r) return; this.g.position.copy(p); this.g.scale.setScalar(r); this.m.lookAt(look, c.set(0, 0, 0), Math.abs(look.y) > 0.98 ? L.h : UP); this.body.quaternion.setFromRotationMatrix(this.m); // (an object looks along +z)
    const side = V().crossVectors(L.n, L.h), D = V(), hip = V(), knee = V(), f = V(), A = 1.6, rod = (o, x, y, t) => { o.position.addVectors(x, y).multiplyScalar(0.5); c.subVectors(y, x); const l = c.length(); o.scale.set(t, l, t); if (l > 1e-6) o.quaternion.setFromUnitVectors(UP, c.divideScalar(-l)); };
    L.feet.forEach((F, i) => { const l = this.legs[i]; D.copy(L.h).multiplyScalar(Math.cos(F.g)).addScaledVector(side, Math.sin(F.g)); hip.copy(D).multiplyScalar(0.72).addScaledVector(L.n, -0.5); f.copy(F.o).divideScalar(r).addScaledVector(L.n, 0.1);
      c.subVectors(f, hip); let d = c.length(); if (d > 1.96 * A) { f.copy(hip).addScaledVector(c, 1.96 * A / d); c.subVectors(f, hip); d = c.length(); }
      c.divideScalar(Math.max(d, 1e-6)); knee.copy(D).addScaledVector(L.n, 0.9); knee.addScaledVector(c, -knee.dot(c)).normalize().multiplyScalar(Math.sqrt(Math.max(0, A * A - d * d / 4))).addScaledVector(hip, 0.5).addScaledVector(f, 0.5); // bent out and up, like a spider's
      rod(l.up, hip, knee, 0.12); rod(l.lo, knee, f, 0.085); l.knee.position.copy(knee); l.knee.scale.setScalar(0.15); l.foot.position.copy(f); l.foot.scale.setScalar(0.17); });
  }
}
