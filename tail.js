// tail.js — animal tails: a springy chain of joints hanging from the base of her spine, drawn as a tube wrapped in
// layers of fur (each layer a little further out, keeping only the dots where a hair passes through it).
import * as THREE from 'three';
// len, r: length and thickness of the tail itself (m); fur: hair length; prof: [how far along, thickness, hair] ;
// arc: the angle it points at, root to tip (degrees: 0 straight back, 90 up); pat: 0 pale tip, 1 rings, 2 dark back, 3 tuft, 4 plain, 5 spots, 6 a pale stripe on top, 7 scales; c: the underside
export const TAILS = {none: null,
  fox: {n: 'Fox', len: 0.62, r: 0.026, fur: 0.055, prof: [[0, 0.5, 0.25], [0.3, 1, 0.8], [0.62, 1.15, 1], [0.88, 0.7, 0.85], [1, 0.12, 0.5]], arc: [-25, -42, -30, 0, 28], pat: 0, a: '#c8662a', b: '#f5efe4', c: '#e9b48c', wag: 0.2},
  wolf: {n: 'Wolf', len: 0.52, r: 0.024, fur: 0.046, prof: [[0, 0.6, 0.35], [0.3, 1, 0.9], [0.7, 1, 1], [1, 0.15, 0.6]], arc: [-20, -35, -28, -12, 0], pat: 2, a: '#8b8f96', b: '#23242a', c: '#d9dade', wag: 0.28},
  cat: {n: 'Cat', len: 0.66, r: 0.013, fur: 0.012, prof: [[0, 1.2, 0.8], [0.5, 1, 1], [0.92, 0.85, 1], [1, 0.3, 0.9]], arc: [-35, -40, 10, 75, 120], pat: 4, a: '#1d1a1c', b: '#1d1a1c', c: '#1d1a1c', wag: 0.3},
  tiger: {n: 'Tiger', len: 0.7, r: 0.018, fur: 0.012, prof: [[0, 1.2, 0.8], [0.5, 1, 1], [0.92, 0.85, 1], [1, 0.3, 0.9]], arc: [-45, -60, -30, 25, 70], pat: 1, a: '#d98a2c', b: '#1d1a1c', c: '#f3e3cb', wag: 0.22},
  lion: {n: 'Lion', len: 0.7, r: 0.013, fur: 0.045, prof: [[0, 1.3, 0.15], [0.5, 1, 0.13], [0.78, 0.9, 0.15], [0.86, 1, 0.75], [0.94, 1, 1], [1, 0.2, 0.7]], arc: [-45, -62, -40, 5, 45], pat: 3, a: '#d9b98c', b: '#4a2f1c', c: '#e9d3ae', wag: 0.25},
  squirrel: {n: 'Squirrel', len: 0.7, r: 0.026, fur: 0.07, prof: [[0, 0.5, 0.3], [0.25, 1, 0.75], [0.65, 1.1, 1], [0.9, 0.8, 1], [1, 0.2, 0.7]], arc: [5, 55, 98, 92, -25], pat: 0, a: '#8a4a26', b: '#d9a070', c: '#c98a58', wag: 0.1},
  raccoon: {n: 'Raccoon', len: 0.5, r: 0.022, fur: 0.036, prof: [[0, 0.6, 0.4], [0.3, 1, 0.9], [0.75, 1, 1], [1, 0.2, 0.7]], arc: [-20, -38, -25, 0, 15], pat: 1, a: '#9a948c', b: '#26221f', c: '#b9b3aa', wag: 0.2},
  bunny: {n: 'Bunny', len: 0.07, r: 0.03, fur: 0.04, prof: [[0, 0.8, 0.9], [0.5, 1.1, 1], [1, 0.5, 1]], arc: [15, 15, 15, 15, 15], pat: 4, a: '#f5f2ec', b: '#f5f2ec', c: '#f5f2ec', wag: 0.5},
  husky: {n: 'Husky', len: 0.56, r: 0.024, fur: 0.055, prof: [[0, 0.6, 0.4], [0.3, 1, 0.9], [0.7, 1, 1], [1, 0.2, 0.7]], arc: [25, 70, 120, 170, 215], pat: 2, a: '#aab0b8', b: '#2b2e36', c: '#f6f6f4', wag: 0.25},
  horse: {n: 'Horse', len: 0.8, r: 0.016, fur: 0.07, prof: [[0, 1.3, 0.1], [0.14, 1.2, 0.35], [0.4, 1, 0.9], [0.8, 0.7, 1], [1, 0.1, 0.9]], arc: [-10, -62, -80, -84, -86], pat: 4, a: '#3a2416', b: '#1d120b', c: '#3a2416', wag: 0.14},
  leopard: {n: 'Leopard', len: 0.72, r: 0.018, fur: 0.012, prof: [[0, 1.2, 0.8], [0.5, 1, 1], [0.92, 0.85, 1], [1, 0.3, 0.9]], arc: [-40, -55, -25, 35, 80], pat: 5, a: '#d6a45a', b: '#1d1612', c: '#f4e8d2', wag: 0.25},
  snowleopard: {n: 'Snow leopard', len: 0.78, r: 0.03, fur: 0.034, prof: [[0, 0.8, 0.5], [0.4, 1, 1], [0.85, 1, 1], [1, 0.35, 0.8]], arc: [-35, -50, -25, 20, 60], pat: 5, a: '#d4d2cd', b: '#4a4848', c: '#f5f4f1', wag: 0.18},
  redpanda: {n: 'Red panda', len: 0.6, r: 0.026, fur: 0.042, prof: [[0, 0.6, 0.45], [0.3, 1, 0.95], [0.75, 1, 1], [1, 0.25, 0.8]], arc: [-20, -36, -22, 5, 25], pat: 1, a: '#a8441e', b: '#e0a468', c: '#7a2f14', wag: 0.2},
  skunk: {n: 'Skunk', len: 0.58, r: 0.024, fur: 0.075, prof: [[0, 0.6, 0.4], [0.3, 1, 0.9], [0.7, 1, 1], [1, 0.3, 0.8]], arc: [20, 62, 92, 75, 10], pat: 6, a: '#17161a', b: '#f6f5f2', c: '#17161a', wag: 0.12},
  monkey: {n: 'Monkey', len: 0.85, r: 0.012, fur: 0.01, prof: [[0, 1.3, 1], [0.5, 1, 1], [1, 0.5, 0.9]], arc: [-30, -45, 20, 130, 290], pat: 4, a: '#5a3c26', b: '#3a2416', c: '#a8835c', wag: 0.25},
  cow: {n: 'Cow', len: 0.72, r: 0.012, fur: 0.05, prof: [[0, 1.5, 0.08], [0.6, 1, 0.08], [0.76, 0.9, 0.12], [0.84, 1, 0.8], [0.94, 0.9, 1], [1, 0.2, 0.7]], arc: [-30, -72, -82, -84, -84], pat: 3, a: '#f1eae0', b: '#2a1d16', c: '#f1eae0', wag: 0.25},
  dragon: {n: 'Dragon', len: 0.85, r: 0.036, fur: 0.0015, prof: [[0, 1.25, 1], [0.4, 0.8, 1], [0.8, 0.35, 1], [0.89, 0.24, 1], [0.91, 0.85, 1], [0.94, 0.7, 1], [1, 0.05, 1]], arc: [-30, -48, -20, 15, 45], pat: 7, a: '#2f6b4f', b: '#c9a23a', c: '#d9c79a', wag: 0.25}};
// how wide the tail is where it leaves her body: the opening in her clothes is cut to this
export const rootR = (kind, o) => { const T = TAILS[kind]; return (T.r * o.thick * T.prof[0][1] * 1.42 + 0.0025) * o.scale; };
const at = (T, s, k) => { for (let i = 1; i < T.length; i++) if (s <= T[i][0]) { let t = (s - T[i - 1][0]) / (T[i][0] - T[i - 1][0]); t = t * t * (3 - 2 * t); return T[i - 1][k] + (T[i][k] - T[i - 1][k]) * t; } return T[T.length - 1][k]; };
const N = 16, R = 48, A = 24, LAYERS = 26; // joints, rings, points round, fur layers
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export class Tail {
  constructor(parent) {
    this.p = Array.from({length: N}, () => new THREE.Vector3()); this.v = this.p.map(() => new THREE.Vector3()); this.fresh = true; this.ph = 0;
    const g = this.geo = new THREE.InstancedBufferGeometry(), nv = R * (A + 1), idx = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(3 * nv), 3); this.nor = new THREE.BufferAttribute(new Float32Array(3 * nv), 3); this.tan = new THREE.BufferAttribute(new Float32Array(3 * nv), 3); this.inf = new THREE.BufferAttribute(new Float32Array(4 * nv), 4);
    for (const a of [this.pos, this.nor, this.tan, this.inf]) a.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i + 1 < R; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, b = a + A + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    g.setIndex(idx); g.setAttribute('position', this.pos); g.setAttribute('normal', this.nor); g.setAttribute('aTan', this.tan); g.setAttribute('aInf', this.inf);
    g.setAttribute('aH', new THREE.InstancedBufferAttribute(Float32Array.from({length: LAYERS}, (_, i) => i / (LAYERS - 1)), 1)); g.instanceCount = LAYERS; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
    const u = this.u = {uB: {value: new THREE.Color()}, uC: {value: new THREE.Color()}, uPat: {value: 0}, uLen: {value: 0.6}, uG: {value: new THREE.Vector3(0, -1, 0)}};
    const m = this.mat = new THREE.MeshStandardMaterial({roughness: 0.85, envMapIntensity: 0.55, side: THREE.DoubleSide});
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'attribute float aH; attribute vec3 aTan; attribute vec4 aInf; uniform vec3 uG; varying float vH; varying vec4 vInf;\n' + sh.vertexShader
        // the hair leans back along the tail and sags a little
        .replace('#include <begin_vertex>', 'vec3 transformed = position + (normal * aH * (1.0 - 0.28 * aH) + aTan * 0.75 * aH * aH + uG * 0.16 * aH * aH) * aInf.z; vH = aH; vInf = aInf;');
      sh.fragmentShader = `varying float vH; varying vec4 vInf; uniform vec3 uB; uniform vec3 uC; uniform float uPat; uniform float uLen; float furA = 1.0;
float th(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float tn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(th(i), th(i + vec2(1,0)), f.x), mix(th(i + vec2(0,1)), th(i + vec2(1,1)), f.x), f.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float s = vInf.x, an = vInf.y, tone = 1.0;
  { float round_ = 128.0, along = uLen * 300.0; vec2 uv = vec2(an * round_, s * along); float cl = tn(vec2(an * 22.0, s * uLen * 34.0)); // hairs gather into soft clumps
    vec2 c = floor(uv), f = fract(uv) - 0.5; c.x = mod(c.x, round_); float h = th(c + 3.1), tall = (0.45 + 0.55 * h) * (0.62 + 0.5 * cl);
    vec2 o = vec2(th(c + 9.7), th(c + 21.3)) * 0.5 - 0.25; float rad = 0.62 * (1.0 - vH / max(tall, 0.01));
    float dd = length(f - o), aw = max(fwidth(uv.x), fwidth(uv.y)) * 0.7; aw = min(aw, 1.5); furA = vH > 0.0 ? (vH > tall ? 0.0 : clamp((max(rad, 0.16) - dd) / max(aw, 0.05) + 0.5, 0.0, 1.0)) : 1.0; if (furA < 0.5) discard;
    tone = (0.34 + 0.66 * smoothstep(0.0, 0.75, vH)) * (0.82 + 0.3 * h) * (0.86 + 0.24 * cl); }
  float wob = (tn(vec2(an * 9.0, s * 20.0)) - 0.5), k = 0.0, up = vInf.w;
  if (uPat < 0.5) k = smoothstep(0.74, 0.82, s + 0.08 * wob + 0.03 * vH);
  else if (uPat < 1.5) { float q = s * (uLen > 0.58 ? 8.5 : 6.5) + 0.25 * wob; k = smoothstep(0.28, 0.36, abs(fract(q) - 0.5)) * smoothstep(0.1, 0.16, s); k = max(k, smoothstep(0.91, 0.94, s)); }
  else if (uPat < 2.5) k = max(0.8 * smoothstep(0.1, 0.8, up + 0.5 * wob) * (0.4 + 0.6 * vH), smoothstep(0.84, 0.93, s + 0.06 * wob));
  else if (uPat < 3.5) k = smoothstep(0.76, 0.84, s + 0.05 * wob);
  else if (uPat > 6.5) { vec2 g = vec2(an * 14.0, s * uLen * 62.0); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 f = fract(g) - vec2(0.5, 0.0); float d = length(f * vec2(1.0, 0.8)); tone = (0.5 + 0.5 * smoothstep(0.62, 0.3, d)) * (0.8 + 0.35 * f.y); k = max(smoothstep(0.86, 0.95, up), smoothstep(0.885, 0.9, s)); }
  else if (uPat > 5.5) k = smoothstep(0.2, 0.5, up + 0.5 * wob) * smoothstep(0.02, 0.1, s);
  else if (uPat > 4.5) { float nr = 5.0; vec2 g = vec2(an * nr, s * uLen * 17.0); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 c = floor(g); c.x = mod(c.x, nr); vec2 f = fract(g) - 0.5 - 0.22 * (vec2(th(c + 2.0), th(c + 5.0)) - 0.5); float d = length(f) + 0.22 * (tn(vec2(an * 30.0, s * 60.0)) - 0.5); k = smoothstep(0.42, 0.37, d) * smoothstep(0.1, 0.19, d + 0.25 * step(0.72, s)); }
  float under = smoothstep(-0.1, -0.65, up + 0.4 * wob);
  diffuseColor.rgb = mix(mix(diffuseColor.rgb, uC, under), uB, k * (uPat > 4.5 && uPat < 5.5 ? 1.0 - 0.5 * under : 1.0)) * tone;`);
    };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; parent.add(this.mesh);
    // a plain core casts the shadow
    const core = new THREE.BufferGeometry(); core.setIndex(idx); this.cpos = new THREE.BufferAttribute(new Float32Array(3 * nv), 3); core.setAttribute('position', this.cpos); core.boundingSphere = g.boundingSphere;
    this.core = new THREE.Mesh(core, new THREE.MeshBasicMaterial({colorWrite: false, depthWrite: false})); this.core.castShadow = true; this.core.frustumCulled = false; parent.add(this.core);
  }
  show(on) { this.mesh.visible = this.core.visible = on; if (!on) this.fresh = true; }
  // base: where it starts; q: how her hips have turned since rest; side: 0 behind her, 1 laid round beside her (sitting)
  step(dt, kind, base, q, o) {
    const T = TAILS[kind], L = T.len * o.scale * (kind === 'bunny' ? 0.5 + 0.5 * o.len : o.len), seg = L / (N - 1), P = this.p, V = this.v; this.ph += dt * (o.lively ? 7.5 : 2.6);
    this.u.uB.value.set(o.tip); this.u.uC.value.set(o.bel); const sw = o.swing, G = o.gait; this.mat.color.set(o.col); this.u.uPat.value = T.pat; this.u.uLen.value = L;
    // where it would like to be: its own curve, swishing from side to side, each joint a little after the last
    // it starts inside her back and comes straight out through the skin before it bends
    const deep = Math.min(0.03 * o.scale, 0.25 * L), pin = Math.max(1, Math.ceil((deep + 0.006) / seg));
    base = (this.root ??= new THREE.Vector3()).set(0, 0, deep).applyQuaternion(q).add(base);
    const goal = this.goal ??= P.map(() => new THREE.Vector3()); goal[0].copy(base); const M = T.arc.length - 1;
    for (let i = 1; i < N; i++) { const s = i / (N - 1), f = Math.min(M - 1e-4, s * M), j = Math.floor(f), a = (T.arc[j] + (T.arc[j + 1] - T.arc[j]) * (f - j)) * Math.PI / 180 * (1 - 0.8 * o.side) + (o.lift * (1 - 0.35 * s) + G.run * (0.5 * (T.arc[0] < 0 ? 1 : 0.1) * (1 - 0.3 * s) + 0.5 * s * Math.sin(2 * G.ph - s * 3.2)) + G.walk * 0.14 * s * Math.sin(2 * G.ph - s * 2.6)) * (1 - o.side), root = Math.min(1, 0.08 + Math.max(0, (i - pin) * seg / (0.045 * o.scale))), w = (G.run * 0.75 + G.walk * 0.5) * (0.25 + 0.75 * s) * (0.4 + 1.2 * sw) * Math.sin(G.ph - s * 2.6) + T.wag * (0.3 + 1.4 * sw) * (0.25 + s) * Math.sin(this.ph - s * 2.2) * (o.lively ? 1.5 : 1) + o.side * 1.25 * Math.min(1, s * 2.5);
      _v.set(Math.sin(w * root) * Math.cos(a * root), Math.sin(a * root), -Math.cos(w * root) * Math.cos(a * root)).applyQuaternion(q); goal[i].copy(goal[i - 1]).addScaledVector(_v, seg); }
    if (this.fresh || P[0].distanceTo(base) > 0.5) { for (let i = 0; i < N; i++) { P[i].copy(goal[i]); V[i].set(0, 0, 0); } this.fresh = false; }
    const n = Math.max(1, Math.ceil(Math.min(dt, 0.05) * 120)), h = Math.min(dt, 0.05) / n;
    // how hard her hips are being moved: the tail is left behind, then whips after them
    const B0 = this.b0 ??= base.clone(), VB = this.vb ??= new THREE.Vector3(), AC = this.ac ??= new THREE.Vector3();
    if (dt > 0) { _a.copy(base).sub(B0).divideScalar(dt); if (_a.length() > 8) _a.setLength(8); _b.copy(_a).sub(VB).divideScalar(dt); if (_b.length() > 45) _b.setLength(45); AC.lerp(_b, Math.min(1, dt * 22)); VB.copy(_a); B0.copy(base); }
    const qi = _q.copy(q).invert(), back = 1 - Math.min(1, o.side * 2);
    if (dt > 0) for (let it = 0; it < n; it++) {
      for (let i = 1; i < N; i++) { const s = i / (N - 1), k = (260 - 205 * s) * (1.35 - 0.95 * sw), c = 2 * (0.46 - 0.2 * sw) * Math.sqrt(k); _a.copy(goal[i]).sub(P[i]).multiplyScalar(k).addScaledVector(V[i], -c); _a.x += o.wind * s * 2; _a.addScaledVector(AC, -1.1 * sw * s); V[i].addScaledVector(_a, h); _b.copy(P[i]); P[i].addScaledVector(V[i], h); }
      P[0].copy(base); for (let i = 1; i <= pin; i++) { P[i].copy(goal[i]); V[i].set(0, 0, 0); }
      for (let i = pin + 1; i < N; i++) { _a.copy(P[i]).sub(P[i - 1]); const l = _a.length() || 1e-6; _b.copy(P[i]); P[i].copy(P[i - 1]).addScaledVector(_a, seg / l);
        // never in through her seat or between her legs
        if (back > 0 && i > 1) { _a.copy(P[i]).sub(base).applyQuaternion(qi); const sc = o.scale, lim = (_a.y > -0.24 * sc && _a.y < 0 ? -0.055 * Math.sin(-_a.y / (0.24 * sc) * Math.PI) * sc : 0) - T.r * 0.5; if (_a.z > lim && Math.abs(_a.x) < 0.17 * sc && _a.y > -0.95 * sc && _a.y < 0.5 * sc) { _a.z += (lim - _a.z) * back * 0.5; P[i].copy(_a.applyQuaternion(q)).add(base); } }
        const s = i / (N - 1), rr = T.r * o.thick * o.scale * at(T.prof, s, 1) + 0.35 * T.fur * o.scale * at(T.prof, s, 2); if (P[i].y < o.floor + rr) { P[i].y = o.floor + rr; if (V[i].y < 0) V[i].y = 0; V[i].x *= 0.9; V[i].z *= 0.9; }
      }
    }
    if (kind === 'bunny') for (let i = 1; i < N; i++) { P[i].copy(goal[i]).addScaledVector(AC, -0.0004 * sw * i / (N - 1)); V[i].set(0, 0, 0); } // too short to swing: it bobs
    // the tube along the joints
    _c.set(1, 0, 0).applyQuaternion(q); const X = this.pos.array, Nn = this.nor.array, Tn = this.tan.array, I = this.inf.array, C = this.cpos.array;
    for (let r = 0; r < R; r++) { const s = r / (R - 1), f = s * (N - 1), i = Math.min(N - 2, Math.floor(f)), t = f - i, p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(N - 1, i + 2)], t2 = t * t, t3 = t2 * t;
      for (const k of ['x', 'y', 'z']) { _v[k] = 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3); _t[k] = (p2[k] - p0[k]) + 2 * (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t + 3 * (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t2; }
      _t.normalize(); _a.copy(_c).addScaledVector(_t, -_c.dot(_t)).normalize(); _c.copy(_a); _b.crossVectors(_a, _t).normalize();
      const end = s > 0.97 ? Math.sqrt(Math.max(0, 1 - ((s - 0.97) / 0.03) ** 2)) : 1, ruff = Math.exp(-s / 0.035), rad = T.r * o.thick * o.scale * at(T.prof, s, 1) * Math.max(0.02, end) * (1 + 0.45 * ruff), fur = (T.fur * o.fluff * at(T.prof, s, 2) + (kind === 'dragon' ? 0 : 0.011 * ruff)) * o.scale, sg = 1;
      for (let j = 0; j <= A; j++) { const th = j / A * Math.PI * 2, c = Math.cos(th), d = Math.sin(th), v = r * (A + 1) + j, e = 3 * v;
        for (let k = 0; k < 3; k++) { const q1 = 'xyz'[k], nn = _a[q1] * c + _b[q1] * d; let m = nn; if (s > 0.94) m = nn * (1 - (s - 0.94) / 0.06 * 0.6) + _t[q1] * (s - 0.94) / 0.06 * 0.8; Nn[e + k] = m; X[e + k] = _v[q1] + nn * rad; C[e + k] = _v[q1] + nn * (rad + fur * 0.55); Tn[e + k] = _t[q1]; }
        I[4 * v] = s; I[4 * v + 1] = j / A; I[4 * v + 2] = fur; I[4 * v + 3] = d * sg; } }
    for (const a of [this.pos, this.nor, this.tan, this.inf, this.cpos]) a.needsUpdate = true;
  }
}
