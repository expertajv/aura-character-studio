// ant.js — a tiny ant you ride over her: its body and its walking legs. Where it goes is worked out in crawl.js.
import * as THREE from 'three';
// drawn 1 unit long, looking along +z, its feet at y = 0
export class Ant {
  constructor(parent) {
    const g = this.g = new THREE.Group(), body = this.body = new THREE.Group(); g.add(body); parent.add(g);
    const skin = this.mat = new THREE.MeshPhysicalMaterial({color: '#5a2412', roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.25, envMapIntensity: 0.9}), dark = new THREE.MeshStandardMaterial({color: '#0b0706', roughness: 0.15});
    const ball = new THREE.SphereGeometry(1, 20, 14), part = (x, y, z, a, b, c, m = skin, to = body) => { const o = new THREE.Mesh(ball, m); o.position.set(x, y, z); o.scale.set(a, b, c); to.add(o); return o; };
    part(0, 0.2, 0, 0.075, 0.075, 0.15); part(0, 0.225, 0.08, 0.07, 0.07, 0.08); part(0, 0.19, -0.16, 0.035, 0.05, 0.035);
    this.gaster = part(0, 0.215, -0.33, 0.125, 0.115, 0.17);
    const head = this.head = new THREE.Group(); head.position.set(0, 0.225, 0.2); body.add(head);
    part(0, 0, 0.06, 0.1, 0.08, 0.1, skin, head); for (const s of [-1, 1]) part(0.085 * s, 0.025, 0.08, 0.022, 0.028, 0.03, dark, head);
    const rod = new THREE.CylinderGeometry(1, 0.75, 1, 7), Y = new THREE.Vector3(0, 1, 0), stick = (a, b, r, to) => { const o = new THREE.Mesh(rod, skin), d = b.clone().sub(a), l = d.length(); o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(Y, d.normalize()); o.scale.set(r, l, r); to.add(o); return o; }, v = (x, y, z) => new THREE.Vector3(x, y, z);
    this.feel = []; for (const s of [-1, 1]) { const f = new THREE.Group(); f.position.set(0.04 * s, 0.04, 0.13); head.add(f); stick(v(0, 0, 0), v(0.07 * s, 0.09, 0.07), 0.009, f); stick(v(0.07 * s, 0.09, 0.07), v(0.1 * s, 0.03, 0.2), 0.008, f); stick(v(0.018 * s, -0.055, 0.0), v(-0.012 * s, -0.065, 0.07), 0.013, f); this.feel.push(f); }
    this.legs = []; // three a side; front, middle and back reach forward, out and back
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      const l = new THREE.Group(), z = [0.1, 0.02, -0.06][i], a = [0.75, 0.05, -0.75][i], ox = Math.cos(a) * s, oz = Math.sin(a), R = [0.3, 0.3, 0.36][i]; l.position.set(0.05 * s, 0.17, z); body.add(l);
      const k = v(ox * R * 0.5, 0.15, oz * R * 0.5), t = v(ox * R, -0.15, oz * R); stick(v(0, 0, 0), k, 0.017, l); stick(k, t, 0.012, l); stick(t, v(ox * (R + 0.05), -0.168, oz * (R + 0.05)), 0.009, l);
      this.legs.push({l, s, ph: (i + (s > 0 ? 1 : 0)) % 2 * Math.PI}); }
    // the soft dark patch under it, so it stands on her rather than hovering
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(20,6,0,.55)'); gr.addColorStop(1, 'rgba(20,6,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.sh = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.05), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2})); this.sh.rotation.x = -Math.PI / 2; this.sh.position.y = 0.012; g.add(this.sh);
    this.ph = 0; this.t = 0; this.m = new THREE.Matrix4(); this.x = new THREE.Vector3();
  }
  // p: the skin under it, h: the way it faces, n: out of the skin; len: its length; went: how far it walked
  step(dt, p, h, n, len, went) {
    this.x.crossVectors(n, h).normalize(); this.m.makeBasis(this.x, n, h); this.g.quaternion.setFromRotationMatrix(this.m); this.g.position.copy(p); this.g.scale.setScalar(len);
    this.ph += went / len * 9; this.t += dt; const go = this.go = (this.go ?? 0) + ((went > 1e-6 ? 1 : 0) - (this.go ?? 0)) * Math.min(1, dt * 10);
    for (const L of this.legs) { const a = this.ph + L.ph; L.l.rotation.y = -L.s * 0.36 * Math.cos(a) * go; L.l.rotation.z = L.s * 0.28 * Math.max(0, Math.sin(a)) * go; }
    this.body.position.y = 0.006 * Math.sin(2 * this.ph) * go; this.head.rotation.y = 0.1 * Math.sin(this.t * 1.7); this.gaster.position.y = 0.215 + 0.006 * Math.sin(this.t * 2.3);
    this.feel.forEach((f, i) => { f.rotation.x = 0.22 * Math.sin(this.t * (5 + i) + i * 2); f.rotation.y = 0.18 * Math.sin(this.t * (3.7 + i)); });
  }
}
