// mosquito.js — the mosquito you fly round the room: six long legs to land, stand and walk on anything (floor, walls,
// furniture, her), and going along when that surface moves; two wings that beat in flight and fold on landing.
// Where it can go is worked out in camfly.js and main.js; this file only holds its legs and its look.
import * as THREE from 'three';
const V = () => new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), a = V(), b = V(), c = V(), q = new THREE.Quaternion(), ease = (k, dt) => 1 - Math.exp(-k * dt);
export const STAND = 2.2; // how high it stands, in radii
const ANG = [0.62, -0.62, 1.6, -1.6, 2.55, -2.55]; // its six feet, turned from straight ahead: front, middle and back, left and right

// turn n towards m by the share k (also when they point opposite ways, where a plain blend would stick)
const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), swing = (n, m, k) => n.applyQuaternion(q1.identity().slerp(q0.setFromUnitVectors(n, m), k)).normalize();
// env: surf(p, R) → the nearest surface {c, d, n, skin, at()} or null; move(p, v) → moves p by v without going through things
export class Legs {
  constructor() { this.state = 'fly'; this.n = V().set(0, 1, 0); this.h = V().set(0, 0, 1); this.v = V(); this.dir = V(); this.hold = null; this.turn = 0; this.lost = 0; this.t = 0; this.feet = ANG.map((g, i) => ({g, o: V(), a: V(), b: V(), t: 1, pair: i === 0 || i === 3 || i === 4 ? 0 : 1, on: false})); this.r = 0; }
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


// what it looks like, in units of its radius r, looking along +z: a slim striped body, big dark eyes, a long
// proboscis, feathery antennae, two clear wings and six long jointed legs (drawn from where its feet really are)
export class Mosquito {
  constructor(parent) {
    const g = this.g = new THREE.Group(), body = this.body = new THREE.Group(); g.add(body); parent.add(g); g.visible = false;
    const M = (color, roughness, x = {}) => new THREE.MeshStandardMaterial({color, roughness, metalness: 0, ...x}), dark = M('#2a2420', 0.55), pale = M('#d9d2c4', 0.6), leg = M('#3a322b', 0.6), eye = new THREE.MeshPhysicalMaterial({color: '#140d0c', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1});
    const put = (geo, m, to) => { const o = new THREE.Mesh(geo, m); o.userData.noCam = true; o.castShadow = true; to.add(o); return o; }, sph = new THREE.SphereGeometry(1, 20, 14), rod = new THREE.CylinderGeometry(1, 0.7, 1, 8);
    const at = (m, to, x, y, z, sx, sy, sz) => { const o = put(sph, m, to); o.position.set(x, y, z); o.scale.set(sx, sy, sz); return o; };
    at(dark, body, 0, 0.1, 0, 0.55, 0.6, 0.7); // thorax
    const ab = this.abdomen = new THREE.Group(); ab.position.set(0, 0.05, -0.55); ab.rotation.x = -0.22; body.add(ab); // abdomen: dark and pale bands
    for (let i = 0; i < 7; i++) { const t = i / 6, w = 0.42 * Math.sin(Math.PI * (0.18 + 0.78 * t)) + 0.08; at(i % 2 ? pale : dark, ab, 0, 0, -0.32 - 0.36 * i, w, w * 0.92, 0.26); }
    const head = new THREE.Group(); head.position.set(0, 0.05, 0.78); body.add(head);
    at(dark, head, 0, 0, 0, 0.3, 0.3, 0.3); for (const s of [-1, 1]) at(eye, head, 0.19 * s, 0.05, 0.08, 0.2, 0.24, 0.22);
    const pb = put(rod, leg, head); pb.scale.set(0.035, 1.9, 0.035); pb.rotation.x = Math.PI / 2 + 0.38; pb.position.set(0, -0.36, 1.0); // proboscis, pointing forwards and down
    for (const s of [-1, 1]) { const an = put(rod, leg, head); an.scale.set(0.03, 1.1, 0.03); an.rotation.set(Math.PI / 2 - 0.5, 0, -0.3 * s); an.position.set(0.12 * s, 0.32, 0.52);
      for (let k = 1; k < 5; k++) at(leg, head, 0.12 * s + 0.0 * s, 0.32 + 0.12 * k * Math.sin(0.5) * 0.9, 0.52 + 0.1 * k, 0.11, 0.02, 0.02); } // feathery bits
    const wingG = new THREE.CircleGeometry(1, 24); wingG.translate(1, 0, 0); // hinged at its left end
    const wm = new THREE.MeshPhysicalMaterial({color: '#c9d3da', roughness: 0.25, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, iridescence: 0.8, iridescenceIOR: 1.4});
    this.wings = [-1, 1].map(s => { const h = new THREE.Group(); h.position.set(0.28 * s, 0.5, 0.15); body.add(h); const w = put(wingG, wm, h); w.castShadow = false; w.scale.set(1.35 * s, 0.36, 1); w.rotation.x = -Math.PI / 2; return h; });
    this.legs = ANG.map(() => ({up: put(rod, leg, g), lo: put(rod, leg, g), knee: put(sph, leg, g)})); this.m = new THREE.Matrix4(); this.t = 0; this.fold = 0;
  }
  show(body, legs) { this.g.visible = body || legs; this.body.visible = body; for (const l of this.legs) for (const k in l) l[k].visible = legs; }
  // flying: wings beat; standing: they fold back over the body
  draw(p, L, look, dt = 0.016) {
    const r = L.r; if (!this.g.visible || !r) return; this.t += dt; this.fold += ((L.state === 'on' ? 1 : 0) - this.fold) * ease(8, dt);
    this.g.position.copy(p); this.g.scale.setScalar(r);
    if (L.state === 'on') this.m.lookAt(c.set(0, 0, 0), b.copy(L.h).negate(), L.n); else this.m.lookAt(look, c.set(0, 0, 0), Math.abs(look.y) > 0.98 ? L.h : UP); this.body.quaternion.setFromRotationMatrix(this.m); // (an object looks along +z)
    const beat = Math.sin(this.t * 95) * 0.9 * (1 - this.fold); this.wings.forEach((h, i) => { const s = i ? 1 : -1; h.rotation.set(0, s * (0.15 + 1.25 * this.fold), s * beat); });
    const side = V().crossVectors(L.n, L.h), D = V(), hip = V(), knee = V(), f = V(), A = 1.7, rod = (o, x, y, t) => { o.position.addVectors(x, y).multiplyScalar(0.5); c.subVectors(y, x); const l = c.length(); o.scale.set(t, l, t); if (l > 1e-6) o.quaternion.setFromUnitVectors(UP, c.divideScalar(-l)); };
    L.feet.forEach((F, i) => { const l = this.legs[i]; D.copy(L.h).multiplyScalar(Math.cos(F.g)).addScaledVector(side, Math.sin(F.g)); hip.copy(D).multiplyScalar(0.3).addScaledVector(L.n, -0.25); f.copy(F.o).divideScalar(r).addScaledVector(L.n, 0.05);
      c.subVectors(f, hip); let d = c.length(); if (d > 1.96 * A) { f.copy(hip).addScaledVector(c, 1.96 * A / d); c.subVectors(f, hip); d = c.length(); }
      c.divideScalar(Math.max(d, 1e-6)); knee.copy(D).addScaledVector(L.n, 1.3); knee.addScaledVector(c, -knee.dot(c)).normalize().multiplyScalar(Math.sqrt(Math.max(0, A * A - d * d / 4))).addScaledVector(hip, 0.5).addScaledVector(f, 0.5); // knees high, like a mosquito's
      rod(l.up, hip, knee, 0.045); rod(l.lo, knee, f, 0.03); l.knee.position.copy(knee); l.knee.scale.setScalar(0.055); });
  }
}
