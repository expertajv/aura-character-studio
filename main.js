// main.js — Female character creator: rendering, build pipeline, pose and soft tissue, hair, muscle physics, editor UI.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import * as CANNON from 'cannon-es';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {placeItem, compose, scaleX, inv, ap, rot, rotT, add, sub, mul, norm, rng, dot, len} from './sdf.js';
import * as A from './anatomy.js';
import * as MHB from './mhbody.js';

{
const $ = id => document.getElementById(id);
const clone = o => JSON.parse(JSON.stringify(o));
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const KEY = 'female-body-creator-v3';
// the shape values are MakeHuman's (mhbody.js); colours and clothing carry over from the earlier figure
const DEFP = {...Object.fromEntries(['skin', 'hair', 'eyes', 'cloth', 'topCol', 'botCol', 'base', 'top', 'bottom'].map(k => [k, A.DEFAULT_P[k]])), ...MHB.MH_P, baseUnder: 'hide', hairOp: 0.9, hairThick: 1, browStyle: 'natural', browThick: 1, browLen: 1, browArch: 0, browDens: 1, browDark: 1, hairFric: 1, hairVol: 1, hairInter: 1, weapon: 'none', horns: 'none', form: 'none', formHair: 1, formHorns: 1, formAura: 0, hornSize: 1, hornTilt: 0, hornSpread: 0, horn: '#2a2220', seg: {}};
const DEFAULT = {p: DEFP, att: clone(A.DEFAULT_ATT.filter(a => a.type === 'brow' || A.LIB[a.type].scalp)), nid: 20};
let S = clone(DEFAULT);
const G = {float: localStorage.getItem('bc_float') !== '0', grav: 1, wind: 0, eyesFollow: true, mirror: true, motion: 'idle', hold: true, stiff: 0.55, follow: true};

// ---------------- renderer & scene ----------------
const stage = $('stage'), canvas = $('view');
const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
// Resolution adapts to keep motion smooth: start at up to 1.5x, step down when frames run slow, back up when there is room.
// Performance mode (phones and slow tablets): lower resolution, smaller shadows, half the hair strands, lighter physics.
// It starts on by itself on touch devices with a small screen; the switch in Scene overrides that and is remembered.
const PERF = {on: (() => {
  const v = localStorage.getItem('bc_perf'); if (v === '1' || v === '0') return v === '1';
  const touch = matchMedia('(pointer: coarse)').matches, small = Math.min(screen.width, screen.height) < 900;
  return touch && (small || (navigator.hardwareConcurrency || 8) <= 4);
})()};
const prCap = () => Math.min(devicePixelRatio, PERF.on ? 1 : 1.5);
let PR_MAX = prCap(); const perf = {pr: PR_MAX, acc: 0, n: 0, t: 0};
renderer.setPixelRatio(PR_MAX);
function adaptRes(dtRaw) {
  perf.acc += dtRaw; perf.n++;
  if (perf.acc < 1.2) return;
  const avg = perf.acc / perf.n * 1000; perf.acc = 0; perf.n = 0;
  if (document.hidden) return;
  let pr = perf.pr;
  const prMin = PERF.on ? 0.5 : 0.75;
  if (avg > 24 && pr > prMin) pr = Math.max(prMin, pr - 0.25);
  else if (avg < 13 && pr < PR_MAX) pr = Math.min(PR_MAX, pr + 0.25);
  if (pr !== perf.pr) { perf.pr = pr; renderer.setPixelRatio(pr); renderer.setSize(stage.clientWidth, stage.clientHeight, false); }
}
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 80);
camera.position.set(0.9, 1.3, 3.9);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.95, 0);
controls.enableDamping = true;
controls.minDistance = 0.25; controls.maxDistance = 10; controls.zoomSpeed = 0.6;
controls.maxPolarAngle = Math.PI * 0.55;
const pm = new THREE.PMREMGenerator(renderer);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;

const key = new THREE.DirectionalLight(0xfff0e4, 2.6);
key.position.set(2.2, 4.2, 3.2);
key.castShadow = true;
key.shadow.mapSize.set(PERF.on ? 1024 : 2048, PERF.on ? 1024 : 2048);
Object.assign(key.shadow.camera, {left: -2, right: 2, top: 2.6, bottom: -1, near: 0.5, far: 12});
key.shadow.bias = -0.0003; key.shadow.normalBias = 0.015;
scene.add(key); scene.add(key.target);
const rim = new THREE.DirectionalLight(0xd6e4ff, 1.5); rim.position.set(-3, 2.6, -3.2); scene.add(rim);
const fill = new THREE.HemisphereLight(0xeef2ff, 0x6a5a50, 0.55); scene.add(fill); scene.add(rim.target);
// ---------------- lighting ----------------
// a preset sets everything; the sliders then adjust it. Kept in this browser, separate from the design.
const LPRE = {
  Studio: {kc: '#fff0e4', key: 2.6, az: 35, el: 46, rc: '#d6e4ff', rim: 1.5, fc: '#eef2ff', amb: 0.55, exp: 1.05, bg: ''},
  'Soft daylight': {kc: '#fff8f0', key: 1.6, az: 20, el: 60, rc: '#e8f0ff', rim: 0.7, fc: '#f4f6ff', amb: 1.2, exp: 1.1, bg: ''},
  Beauty: {kc: '#fff6ee', key: 2.1, az: 0, el: 28, rc: '#ffffff', rim: 1.1, fc: '#fff4ee', amb: 0.95, exp: 1.08, bg: ''},
  'Golden hour': {kc: '#ffad62', key: 3.1, az: 70, el: 14, rc: '#8fa3ff', rim: 1.4, fc: '#ffd9b0', amb: 0.45, exp: 1.05, bg: '#3a2a24'},
  Dramatic: {kc: '#fff4ea', key: 3.6, az: 88, el: 28, rc: '#cfe0ff', rim: 2.6, fc: '#eef2ff', amb: 0.12, exp: 0.95, bg: '#0e0e10'},
  Moonlight: {kc: '#a9bcff', key: 1.6, az: -40, el: 40, rc: '#6f86ff', rim: 2.2, fc: '#5a6a9a', amb: 0.28, exp: 0.95, bg: '#0b1020'},
  'Neon club': {kc: '#ff4fb8', key: 2.4, az: -70, el: 25, rc: '#39d5ff', rim: 3.2, fc: '#6a4aff', amb: 0.2, exp: 1, bg: '#120818'},
  Backlit: {kc: '#ffe8d0', key: 0.7, az: 25, el: 40, rc: '#ffffff', rim: 4.2, fc: '#eef2ff', amb: 0.35, exp: 1.05, bg: ''},
  Candlelight: {kc: '#ff9a4a', key: 2.2, az: 45, el: 10, rc: '#ff7a3a', rim: 0.9, fc: '#7a4a2a', amb: 0.25, exp: 1, bg: '#1a0f0a'}};
let LT = {preset: 'Studio', ...LPRE.Studio, warm: 0, shadow: true};
try { const o = JSON.parse(localStorage.getItem('bc_light') || 'null'); if (o && LPRE[o.preset]) LT = {...LT, ...o}; } catch {}
const LDIR = {k: [0, 1, 0], r: [0, 1, 0]};
const _warm = new THREE.Color(), _cool = new THREE.Color('#b9cfff'), _hot = new THREE.Color('#ffb070');
function dirOf(az, el) { const a = az * Math.PI / 180, e = el * Math.PI / 180; return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; }
function applyLight(saveIt) {
  const L = window.__envLight?.() || LT;
  _warm.set(L.kc); if (L.warm) _warm.lerp(L.warm > 0 ? _hot : _cool, Math.abs(L.warm) * 0.6);
  key.color.copy(_warm); key.intensity = L.key; key.castShadow = !!L.shadow;
  rim.color.set(L.rc); rim.intensity = L.rim;
  fill.color.set(L.fc); fill.intensity = L.amb;
  renderer.toneMappingExposure = L.exp;
  LDIR.k = dirOf(L.az, L.el); LDIR.r = dirOf(L.az + 172, Math.max(18, L.el * 0.7));
  hairU.uL.value.set(...LDIR.k); hairU.uL2.value.set(...LDIR.r);
  hairU.uKc.value.copy(key.color).multiplyScalar(L.key / 2.6); hairU.uRc.value.copy(rim.color).multiplyScalar(L.rim / 1.5); hairU.uAmb.value = Math.min(2.5, L.amb / 0.55);
  applyTheme();
  if (typeof STU !== 'undefined') STU.fillBase = fill.intensity;
  if (saveIt) try { localStorage.setItem('bc_light', JSON.stringify(LT)); } catch {}
}
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({opacity: 0.22}));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
// a faint floor grid, fading into the fog, so you can see her travel across the floor
const grid = new THREE.GridHelper(40, 80, 0x888888, 0x888888);
grid.material.transparent = true; grid.material.opacity = 0.32; grid.material.depthWrite = false; grid.position.y = 0.0005; scene.add(grid);
const blob = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.6), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false}));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.001; scene.add(m); return m;
})();
const probe = document.createElement('i');
probe.style.cssText = 'position:absolute;width:0;height:0;color:var(--stage)';
document.body.append(probe);
function applyTheme() {
  if (window.__envSky && window.__envSky()) return;
  const c = new THREE.Color(typeof LT !== 'undefined' && LT.bg ? LT.bg : getComputedStyle(probe).color);
  scene.background = c;
  if (typeof grid !== 'undefined') { const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; grid.material.color.copy(c).offsetHSL(0, 0, l < 0.5 ? 0.22 : -0.25); }
  scene.fog = new THREE.Fog(c, 7, 22);
}
applyTheme();
new MutationObserver(applyTheme).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
new ResizeObserver(() => {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / Math.max(h, 1); camera.updateProjectionMatrix();
}).observe(stage);

// ---------------- skin material: procedural pores, selection glow ----------------
const U = {uSel: {value: -1}, uBump: {value: 0.00007}, uSss: {value: 1}, uChT: {value: new THREE.Vector4(0, 1, 0, 1)}, uPvT: {value: new THREE.Vector4(0, 1, 0, 1)},
  uBr: {value: new THREE.Vector3(0.056, 0.128, 0.074)}, uBs: {value: 1}, uCloth: {value: new THREE.Color('#1d1d22')},
  uC1: {value: new THREE.Color('#ece7df')}, uC2: {value: new THREE.Color('#3b5a86')}, uWear: {value: new THREE.Vector3()}, uKeep: {value: 0}, uSim: {value: new THREE.Vector2()},
  uSh: {value: new THREE.Vector4(0.15, 1.3, 0, 0.5)}, uAd: {value: new THREE.Vector3(0.27, -0.96, 0)}, uLegY: {value: new THREE.Vector2(-0.42, -0.82)},
  uJigL: {value: new THREE.Vector3()}, uJigR: {value: new THREE.Vector3()},
  uBodyC: {value: new THREE.Color()}, uBodyK: {value: 0}, uMarkC: {value: new THREE.Color()}, uMarkK: {value: 0}, uPat: {value: 0}, uTime: {value: 0}, uHitP: {value: new THREE.Vector3()}, uHitC: {value: new THREE.Color()}, uHitK: {value: 0}, uHitR: {value: 0.06}, uHitL: {value: 4},
  uPaint: {value: null}, uPMin: {value: new THREE.Vector3(-0.46, -0.02, -0.26)}, uPSize: {value: new THREE.Vector3(0.918, 2.04, 0.618)},
  uLm0: {value: new THREE.Vector4(0, 1.4, 0, 0.3)}, uLm1: {value: new THREE.Vector4(0.16, 1.42, 0, 1)}, uLm2: {value: new THREE.Vector4(0.12, 0.92, 0, 9)},
  uLm3: {value: new THREE.Vector4(0.09, 0.45, 0.02, 0)}, uPore: {value: 0.5}, uFrk: {value: 0}, uFrkZ: {value: 0}, uEye: {value: new THREE.Vector4(0.03, 1.6, 0.08, 0.012)}, uTan: {value: 0}, uTanS: {value: 0}, uWet: {value: 0}, uLm4: {value: new THREE.Vector4(0.2, 1.05, -0.02, 0)}, uLm5: {value: new THREE.Vector4(0.09, 0.75, -9, 0)}};
// Full-body transformations: the skin takes a new colour (keeping its own light and shade) and glowing markings
// run over it: veins, lava cracks, scales, rune lines, circuit traces or starry sparkles (uPat 0..5)
const BODYT = `{ float bk = uBodyK * (1.0 - gCw); if (bk > 0.001) { float lum = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)) / 0.62;
  diffuseColor.rgb = mix(diffuseColor.rgb, uBodyC * (0.35 + 0.65 * lum), bk); } }`;
const MARKS = `
float markPat(vec3 p) {
  if (uMarkK < 0.001) return 0.0;
  float m = 0.0, pulse = 0.7 + 0.3 * sin(uTime * 3.0 - p.y * 9.0);
  if (uPat < 0.5) { float a = 1.0 - abs(vn(p * 26.0) * 2.0 - 1.0), b = 1.0 - abs(vn(p * 61.0 + 7.0) * 2.0 - 1.0); m = pow(a, 26.0) + 0.5 * pow(b, 34.0); }
  else if (uPat < 1.5) { float a = 1.0 - abs(vn(p * 15.0) * 2.0 - 1.0), b = 1.0 - abs(vn(p * 38.0 + 3.0) * 2.0 - 1.0); m = pow(a, 24.0) * 1.2 + 0.35 * pow(b, 40.0); }
  else if (uPat < 2.5) { float c = fract(vn(p * 55.0) * 5.0); m = pow(1.0 - abs(c - 0.5) * 2.0, 14.0) * 0.6; }
  else if (uPat < 3.5) { float c = fract(vn(p * 7.0 + 1.0) * 7.0); m = pow(1.0 - abs(c - 0.5) * 2.0, 30.0) * 1.2; }
  else if (uPat < 4.5) { vec3 q = p * 28.0 + vn(p * 4.0) * 2.0; vec3 f = abs(fract(q) - 0.5); float l = max(step(0.46, f.x) * step(vn(floor(q) * 1.7), 0.55), step(0.46, f.y) * step(0.45, vn(floor(q) * 2.3)));
    m = l * 1.2 + step(0.92, h31(floor(q))) * step(max(f.x, f.y), 0.18) * 2.0; }
  else { m = step(0.982, h31(floor(p * 320.0))) * 3.0 * (0.5 + 0.5 * sin(uTime * 4.0 + h31(floor(p * 320.0)) * 40.0)) + pow(1.0 - abs(vn(p * 9.0) * 2.0 - 1.0), 24.0) * 0.6; }
  return m * pulse;
}`;
const NOISE = `
float h31(vec3 p){ p=fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float skinH(vec3 p){ return vn(p*650.0)*0.55 + vn(p*190.0)*0.3 + vn(p*48.0)*0.15; }
`;
// Clothing is drawn per pixel from the rest-pose position, so edges stay crisp and the fabric rides on the skin.
// q is chest space, r pelvis space (both in body units). Layers: base (always on), bottom, then top over it.
const CLOTH = `
uniform vec4 uChT; uniform vec4 uPvT; uniform vec3 uBr; uniform float uBs; uniform vec3 uCloth; uniform vec3 uC1; uniform vec3 uC2;
uniform vec3 uWear; uniform float uKeep; uniform vec2 uSim; uniform vec4 uSh; uniform vec3 uAd; uniform vec2 uLegY; uniform float uClothOn;
varying float vArm;
float gCw = 0.0, gRough = 0.5;
float bnd(float v, float lo, float hi, float e){ return smoothstep(lo-e, lo+e, v) * (1.0 - smoothstep(hi-e, hi+e, v)); }
float below(float v, float hi, float e){ return 1.0 - smoothstep(hi-e, hi+e, v); }
float above(float v, float lo, float e){ return smoothstep(lo-e, lo+e, v); }
float sg2(vec2 p, vec2 a, vec2 b){ vec2 d = b-a; float t = clamp(dot(p-a, d)/dot(d, d), 0.0, 1.0); return length(p-a-d*t); }
float triTop(vec3 q, float e, float sz, float band){
  bool nano = sz < 0.8;
  float t = 0.0, bs = uBs;
  for (int i = 0; i < 2; i++) {
    float d = i == 0 ? 1.0 : -1.0; vec3 bc = vec3(d*uBr.x, uBr.y, uBr.z);
    if (q.z > bc.z - 0.05*bs) {
      float dx = (q.x - bc.x)*d, dy = q.y - bc.y, top = 0.042*bs*sz, bot = -0.036*bs*sz;
      float hw2 = 0.046*bs*sz*(top - dy)/(top - bot);
      t = max(t, bnd(dy, bot, top, e) * (1.0 - smoothstep(hw2-e, hw2+e, abs(dx + 0.004))));
      if (dy > 0.0 && q.z > 0.0) t = max(t, 1.0 - smoothstep(0.0022-e, 0.0022+e, sg2(q.xy, vec2(bc.x - d*0.004, bc.y + top), vec2(d*0.034, 0.236))));
    }
  }
  float yb = uBr.y - 0.036*bs*sz;
  t = max(t, bnd(q.y, yb - band, yb + band*0.8, e));
  if (q.z < 0.0) t = max(t, bnd(q.y, 0.238, 0.245, e) * (1.0 - smoothstep(0.044, 0.05, abs(q.x))));
  return t;
}
float microBottom(vec3 r, float e){
  float x = abs(r.x), y = r.y, ys = 0.035 + 0.045*min(1.0, x/0.15);
  float t = bnd(y, ys-0.0042, ys+0.0042, e) * (1.0 - smoothstep(0.205, 0.215, x));
  float top = 0.037, bot = -0.115, f = clamp((y-bot)/(top-bot), 0.0, 1.0);
  float hw2 = r.z > 0.0 ? 0.015 + 0.056*f*f*(3.0-2.0*f)*0.35 + 0.056*f*0.65 : 0.01 + 0.05*f;
  return max(t, bnd(y, bot, top, e) * (1.0 - smoothstep(hw2-e, hw2+e, x)));
}
float nanoBottom(vec3 r, float e){
  float x = abs(r.x), y = r.y, ys = 0.03 + 0.05 * min(1.0, x / 0.15);
  float t = bnd(y, ys - 0.003, ys + 0.003, e) * (1.0 - smoothstep(0.205, 0.215, x));
  float top = 0.026, bot = -0.112, f = clamp((y - bot) / (top - bot), 0.0, 1.0);
  float hw2 = r.z > 0.0 ? 0.011 + 0.036 * f : 0.008 + 0.03 * f;
  return max(t, bnd(y, bot, top, e) * (1.0 - smoothstep(hw2 - e, hw2 + e, x)));
}
float briefs(vec3 r, float e, float rise, float cut){
  float x = abs(r.x), c = r.z > 0.0 ? cut : cut * 0.6;
  float leg = mix(-0.125, rise - c, smoothstep(0.012, 0.13, x));
  return below(r.y, rise, e) * above(r.y, leg, e) * (1.0 - smoothstep(0.24, 0.25, x));
}
float upper(vec3 q, float e, float neckF, float neckB, float sIn, float sOut, float arm){
  float x = abs(q.x), neck = q.z > 0.0 ? neckF + 3.0*x*x : neckB + 2.0*x*x;
  float top = mix(neck, 0.28, smoothstep(sIn-0.005, sIn+0.005, x));
  top = mix(top, arm, smoothstep(sOut-0.006, sOut+0.006, x));
  return below(q.y, top, e);
}
float pants(vec3 r, float e, float rise, float hem){ return below(r.y, rise, e) * above(r.y, hem, e); }
void wearClothes(inout vec3 col){
  if (uClothOn < 0.5) return;
  vec3 q = (vOP - uChT.xyz) / uChT.w, r = (vOP - uPvT.xyz) / uPvT.w;
  float e = 0.0006 + fwidth(q.y) * 0.8, bodyW = 1.0 - vArm, armW = vArm, yb = uBr.y - 0.036*uBs;
  float c0t, c0b, c1 = 0.0, c2 = 0.0, rb = 0.8, wb = 0.0;
  if (uWear.x > 4.5) { c0t = 0.0; c0b = 0.0; }
  else if (uWear.x > 3.5) { c0t = triTop(q, e, 0.66, 0.003); c0b = nanoBottom(r, e); }
  else if (uWear.x < 0.5) { c0t = triTop(q, e, 1.0, 0.0042); c0b = microBottom(r, e); }
  else if (uWear.x < 1.5) { c0t = triTop(q, e, 1.32, 0.006); c0b = briefs(r, e, 0.03, 0.07); }
  else if (uWear.x < 2.5) { c0t = upper(q, e, 0.172, 0.19, 0.036, 0.088, 0.135) * above(q.y, yb - 0.018, e); c0b = briefs(r, e, 0.065, 0.045); }
  else { c0t = upper(q, e, 0.15, 0.11, 0.03, 0.075, 0.13) * above(r.y, 0.02, e); c0b = briefs(r, e, 0.06, 0.085); }
  // a top or bottom worn over the base layer replaces that half of it unless the base layer is kept on under clothes
  bool skirt = uSim.y > 0.5;
  if (uWear.y > 0.5 && uKeep < 0.5) c0t = 0.0;
  if (uWear.z > 0.5 && uKeep < 0.5) c0b = 0.0;
  float c0 = max(c0t, c0b) * bodyW;
  int bi = int(uWear.z + 0.5), ti = int(uWear.y + 0.5);
  if (bi > 0 && !skirt) {
    // 1 shorts, 2 leggings, 3 jeans, 7 hot pants, 9 capri pants, 10 bike shorts
    float rise = 0.06, hem = uLegY.y + 0.012;
    if (bi == 1) { rise = 0.07; hem = uLegY.x * 0.36; rb = 0.8; }
    else if (bi == 2) { rise = 0.1; rb = 0.5; }
    else if (bi == 3) { rb = 0.92; wb = bnd(r.y, 0.03, 0.033, e); }
    else if (bi == 7) { rise = 0.055; hem = mix(-0.132, -0.095, smoothstep(0.05, 0.16, abs(r.x))); rb = 0.8; }
    else if (bi == 9) { rise = 0.08; hem = mix(uLegY.x, uLegY.y, 0.45); rb = 0.6; }
    else if (bi == 10) { rise = 0.09; hem = uLegY.x * 0.6; rb = 0.45; }
    else if (bi >= 15) { rise = 0.075; hem = uLegY.x * 0.52; rb = 0.9; wb = bnd(r.y, 0.045, 0.049, e); } // loose trousers: only the hips are painted; the legs are simulated fabric
    c2 = pants(r, e, rise, hem) * bodyW;
  }
  vec3 pa = vec3(abs(vOP.x), vOP.yz); float sl = dot(pa - uSh.xyz, uAd) / uChT.w;
  float band = below(q.y, uBr.y + 0.05 * uBs, e) * above(q.y, yb - 0.03, e);
  if (ti == 1) c1 = upper(q, e, 0.17, 0.2, 0.04, 0.095, 0.14) * above(q.y, yb - 0.035, e) * bodyW;
  else if (ti == 2) c1 = upper(q, e, 0.165, 0.2, 0.035, 0.1, 0.13) * above(r.y, 0.03, e) * bodyW;
  else if (ti == 3 || ti == 4) c1 = upper(q, e, 0.205, 0.22, 0.045, 0.6, 0.28) * above(r.y, 0.02, e) * bodyW + armW * below(sl, ti == 3 ? 0.12 : uSh.w - 0.012, e);
  else if (ti == 5) c1 = band * bodyW;
  else if (ti == 6) {
    // halter: a front panel whose straps run up to tie behind the neck
    float t = clamp((q.y - (uBr.y + 0.05 * uBs)) / max(0.19 - (uBr.y + 0.05 * uBs), 0.01), 0.0, 1.0), sx = mix(0.065, 0.028, t);
    float strap = bnd(abs(q.x), sx - 0.012, sx + 0.012, e) * above(q.y, uBr.y, e) * below(q.y, 0.2, e);
    c1 = max(upper(q, e, 0.13, 0.04, 0.03, 0.075, 0.09) * above(r.y, 0.03, e) * (q.z > 0.0 ? 1.0 : below(q.y, uBr.y + 0.03, e)), strap) * bodyW;
  }
  else if (ti == 7) c1 = upper(q, e, 0.172, 0.19, 0.036, 0.088, 0.135) * above(q.y, yb - 0.03, e) * bodyW; // sports bra
  else if (ti == 8) c1 = below(q.y, 0.15, e) * above(r.y, 0.03, e) * bodyW + armW * bnd(sl, 0.02, 0.11, e); // off the shoulder
  else if (ti == 9) c1 = upper(q, e, 0.16, 0.2, 0.04, 0.09, 0.13) * above(r.y, -0.22, e) * bodyW; // slip dress (thin straps)
  else if (ti == 21) c1 = below(q.y, uBr.y + 0.055 * uBs, 0.006) * above(r.y, -0.22, e) * bodyW; // the gown: a smooth strapless bodice
  else if (ti == 10) c1 = upper(q, e, 0.165, 0.19, 0.035, 0.1, 0.13) * above(r.y, -0.22, e) * bodyW; // maxi dress
  else if (ti == 11) c1 = below(q.y, uBr.y + 0.035 * uBs, e) * above(r.y, 0.035, e) * bodyW; // corset: strapless, bust to hip
  else if (ti == 12) c1 = upper(q, e, 0.085, 0.2, 0.045, 0.6, 0.28) * above(r.y, 0.03, e) * bodyW + armW * below(sl, uSh.w - 0.012, e); // wrap top: deep V, long sleeves
  else if (ti == 14) c1 = upper(q, e, 0.15, 0.19, 0.03, 0.075, 0.12) * above(q.y, yb - 0.012, e) * bodyW; // bralette
  else if (ti == 15) c1 = upper(q, e, 0.215, 0.23, 0.05, 0.6, 0.29) * above(r.y, 0.02, e) * bodyW + armW * below(sl, uSh.w - 0.008, e); // hoodie: high neck, long sleeves
  else if (ti == 16) c1 = upper(q, e, 0.15, 0.21, 0.045, 0.6, 0.28) * above(r.y, 0.02, e) * bodyW + armW * below(sl, 0.2, e); // blouse: open collar, elbow sleeves
  else if (ti == 17) c1 = upper(q, e, 0.15, 0.19, 0.035, 0.085, 0.125) * above(r.y, 0.03, e) * bodyW; // camisole: lace-thin straps
  else if (ti == 18) c1 = upper(q, e, 0.3, 0.3, 0.06, 0.6, 0.29) * above(r.y, 0.02, e) * bodyW + armW * below(sl, uSh.w - 0.006, e); // turtleneck: up the neck, long sleeves
  else if (ti == 19) c1 = upper(q, e, 0.165, 0.2, 0.05, 0.105, 0.135) * above(r.y, -0.22, e) * bodyW; // sundress: wide straps, square neck
  else if (ti == 20) c1 = upper(q, e, 0.12, 0.22, 0.045, 0.6, 0.28) * above(q.y, yb - 0.075, e) * bodyW + armW * below(sl, 0.12, e); // tied shirt: open collar, knotted under the bust
  else if (ti == 13) c1 = upper(q, e, 0.15, 0.17, 0.035, 0.09, 0.13) * above(r.y, -0.28, e) * bodyW; // bodycon dress to mid thigh
  col = mix(col, uCloth, c0) * (1.0 - 0.4 * c0 * (1.0 - c0));
  col = mix(col, uC2, c2) * (1.0 - 0.4 * c2 * (1.0 - c2)) * (1.0 - 0.3 * wb * c2);
  col = mix(col, uC1, c1) * (1.0 - 0.4 * c1 * (1.0 - c1));
  gCw = max(c0, max(c1, c2));
  gRough = mix(mix(0.42, rb, c2), 0.84, c1);
}
`;
// Anatomy that shows through the skin, placed from her own joints so it follows every body shape: collarbones with
// the hollow above them, a shallow sternum line, hip bones (stronger on a lean body), the fold under each buttock and
// the crease at the front of each hip. Knees and elbows are a touch redder. Heights are in metres, for the bump.
const LAND = `
uniform vec4 uLm0; uniform vec4 uLm1; uniform vec4 uLm2; uniform vec4 uLm3; uniform vec4 uLm4; uniform vec4 uLm5;
float gLH = 0.0, gAO = 0.0, gRed = 0.0;
float g2(float d, float w){ return exp(-(d*d)/(w*w)); }
void landmarks(vec3 p){
  vec3 a = vec3(abs(p.x), p.y, p.z); float u = uLm1.w, lean = uLm0.w, h = 0.0;
  if (a.z > uLm0.z) {
    vec2 n = vec2(0.012*u, uLm0.y), s = uLm1.xy, sn = s - n;
    float t = clamp(dot(a.xy - n, sn) / dot(sn, sn), 0.0, 1.0), d = length(a.xy - n - sn*t), up = a.y - (n.y + sn.y*t);
    float mid = smoothstep(0.05, 0.25, t) * (1.0 - smoothstep(0.8, 1.0, t));
    h += (0.0012 + 0.001*lean)*u * g2(d, 0.0095*u) * (1.0 - smoothstep(0.9, 1.0, t));
    h -= (0.0008 + 0.0012*lean)*u * g2(up - 0.016*u, 0.008*u) * mid;
    h -= 0.001*u * g2(a.x, 0.009*u) * smoothstep(uLm0.y - 0.15*u, uLm0.y - 0.1*u, a.y) * (1.0 - smoothstep(uLm0.y - 0.035*u, uLm0.y - 0.01*u, a.y));
  }
  if (a.z > uLm2.w) {
    vec2 dd = (a.xy - uLm2.xy) / (0.022*u);
    h += (0.0008 + 0.0024*lean)*u * exp(-dot(dd, dd));
    // the crease where the thigh meets the front of the hip, fading out before it reaches the middle
    vec2 c0 = uLm2.xy - vec2(0.0, 0.035*u), c1 = vec2(uLm5.x - 0.035*u, uLm5.y + 0.045*u), cc = c1 - c0;
    float t = clamp(dot(a.xy - c0, cc) / dot(cc, cc), 0.0, 1.0), d = length(a.xy - c0 - cc*t), k = g2(d, 0.006*u) * (1.0 - smoothstep(0.75, 1.0, t)) * smoothstep(0.0, 0.15, t);
    h -= 0.0009*u * k; gAO += 0.1 * k;
  }
  if (a.z < uLm5.z) {
    // the fold under each buttock: a gentle curve, deepest under the middle of the buttock
    float x = (a.x - uLm5.x + 0.012*u) / (0.06*u), yf = uLm5.y + 0.03*u*max(x, 0.0)*max(x, 0.0) + 0.006*u*x*x;
    float k = g2(a.y - yf, 0.009*u) * (1.0 - smoothstep(0.4, 1.0, abs(x)));
    h -= 0.0016*u * k; gAO += 0.1 * k;
  }
  vec3 kn = (a - uLm3.xyz) / vec3(0.045*u, 0.05*u, 0.05*u), el = (a - uLm4.xyz) / vec3(0.035*u, 0.04*u, 0.035*u);
  gRed = exp(-dot(kn, kn)) * step(uLm3.z, a.z) + 0.8 * exp(-dot(el, el)) * step(a.z, uLm4.z);
  gLH = h;
}
`;
// Skin detail: pores (tiny darker dots), freckles (face, shoulders or all over), tan lines (paler skin where a
// swimsuit would sit, soft edged) and water beads when she is wet. Positions are rest-pose, so all of it rides on the skin.
const SKH = `
uniform float uPore; uniform float uFrk; uniform float uFrkZ; uniform vec4 uEye; uniform float uTan; uniform float uTanS; uniform float uWet;
float gDrop = 0.0, gDropH = 0.0;
float cellDot(vec3 p, float th, float rad, out float hv){ vec3 i = floor(p), f = fract(p); float h = h31(i + 0.37); hv = h31(i + 5.1);
  if (h < th) return 0.0; vec3 o = vec3(h31(i + 11.3), h31(i + 23.7), h31(i + 37.1)) * 0.5 + 0.25; float s = rad * (0.55 + 0.45 * hv);
  return 1.0 - smoothstep(s * 0.45, s, length(f - o)); }
void skinDetail(inout vec3 col){
  float px = length(fwidth(vOP));
  // pores: fine dark pits, faded out before they would shimmer
  { float pf = 1.0 - smoothstep(0.25, 0.6, px * 1400.0); float pd = smoothstep(0.72, 0.92, vn(vOP * 1400.0)); col *= 1.0 - 0.09 * uPore * pd * pf; }
  // freckles
  if (uFrk > 0.001) {
    vec3 q = (vOP - uChT.xyz) / uChT.w; float er = uEye.w;
    float fm = vOP.z > uEye.z - 2.5 * er ? exp(-pow(vOP.x / (3.6 * er), 2.0) - pow((vOP.y - (uEye.y - 1.5 * er)) / (1.7 * er), 2.0)) : 0.0;
    if (uFrkZ > 0.5) fm = max(fm, smoothstep(uBr.y + 0.02, uBr.y + 0.1, q.y) * (1.0 - smoothstep(0.24, 0.3, q.y)) * 0.85);
    if (uFrkZ > 1.5) fm = max(fm, 0.55);
    if (fm > 0.01) {
      float ff = 1.0 - smoothstep(0.3, 0.7, px * 260.0), h1, h2;
      float d = cellDot(vOP * 260.0, 1.0 - 0.78 * fm * uFrk, 0.45, h1) * (0.6 + 0.4 * h1) + 0.8 * cellDot(vOP * 520.0 + 3.0, 1.0 - 0.6 * fm * uFrk, 0.4, h2);
      d = min(d, 1.0) * ff * (0.6 + 0.4 * vn(vOP * 30.0));
      col = mix(col, col * vec3(0.66, 0.47, 0.34), 0.9 * d * min(1.0, uFrk * 1.3)); }
  }
  // tan lines: tanned skin everywhere except under the swimsuit's shape
  if (uTan > 0.001) {
    vec3 q = (vOP - uChT.xyz) / uChT.w, r = (vOP - uPvT.xyz) / uPvT.w; float e = 0.0045, m;
    if (uTanS < 0.5) m = max(triTop(q, e, 1.0, 0.0042), microBottom(r, e));
    else if (uTanS < 1.5) m = max(triTop(q, e, 1.32, 0.006), briefs(r, e, 0.03, 0.07));
    else m = max(upper(q, e, 0.172, 0.19, 0.036, 0.088, 0.135) * above(q.y, uBr.y - 0.036 * uBs - 0.018, e), briefs(r, e, 0.065, 0.045));
    m *= 1.0 - vArm;
    col *= mix(vec3(1.0 - 0.16 * uTan, 1.0 - 0.22 * uTan, 1.0 - 0.28 * uTan), vec3(1.0 + 0.03 * uTan), m);
  }
  // water beads: round drops a few millimetres across, more of them the wetter she is
  if (uWet > 0.02) { float h1, h2; float d1 = cellDot(vOP * 150.0, 1.0 - 0.32 * uWet, 0.4, h1), d2 = cellDot(vOP * 330.0 + 1.7, 1.0 - 0.42 * uWet, 0.36, h2);
    float b = max(d1, d2 * 0.8); gDrop = smoothstep(0.0, 0.25, b) * (1.0 - smoothstep(0.5, 1.0, px * 330.0)); gDropH = sqrt(max(b, 0.0)) * 0.00035 * (0.4 + 0.6 * uWet); }
}
`;
const BUMP = `
{ float hh = skinH(vOP);
  vec3 sp = -vViewPosition; vec3 sx = dFdx(sp), sy = dFdy(sp);
  float fade = 1.0 - smoothstep(0.6, 2.4, length(vViewPosition));
  vec2 dh = vec2(dFdx(hh), dFdy(hh)) * uBump * fade;
  float lh = (gLH + gDropH * (1.0 - smoothstep(0.6, 1.8, length(vViewPosition)))) * (1.0 - gCw); dh += vec2(dFdx(lh), dFdy(lh));
  vec3 R1 = cross(sy, normal), R2 = cross(normal, sx); float det = dot(sx, R1) * faceDirection;
  vec3 gg = sign(det) * (dh.x * R1 + dh.y * R2); normal = normalize(abs(det) * normal - gg); }
`;
// Living skin is never one flat colour: faint, broad warm and cool patches (blood and melanin) at two scales.
const MOTTLE = `
{ float m1 = vn(vOP * 7.0), m2 = vn(vOP * 23.0 + 3.1);
  float mt = (m1 - 0.5) * 0.7 + (m2 - 0.5) * 0.3;
  diffuseColor.rgb *= vec3(1.0 + 0.045 * mt, 1.0 - 0.012 * mt, 1.0 - 0.03 * mt) * (1.0 + 0.02 * (m2 - 0.5));
  landmarks(vOP);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0, 0.9, 0.88), 0.4 * gRed) * (1.0 - gAO); }
`;
// Light scatters under skin, so the edge between lit and shadowed skin glows warm instead of turning grey.
// A wrapped diffuse term, tinted blood red, added only in the band the plain term leaves dark.
const SSS = `
{ vec3 sc = vec3(0.2, 0.055, 0.03) * uSss * (1.0 - gCw) * (1.0 - vHw) * (1.0 - 0.85 * uBodyK);
#if NUM_DIR_LIGHTS > 0
  { float nl = dot(normal, directionalLights[0].direction); float w = max(0.0, (nl + 0.35) / 1.35) - max(0.0, nl);
    reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * w * sc; }
#endif
#if NUM_DIR_LIGHTS > 1
  { float nl = dot(normal, directionalLights[1].direction); float w = max(0.0, (nl + 0.35) / 1.35) - max(0.0, nl);
    reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[1].color * w * sc; }
#endif
  reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.03, 0.985, 0.975), uSss * (1.0 - gCw)); }
`;
const SEL = `
{ float sl = 1.0 - step(0.5, abs(vBid - uSel));
  if (sl > 0.0) { float fr = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.2, 0.36, 1.0), 0.14 + 0.55 * fr * fr); } }
`;
function skinMat(clothOn, Uo = U) {
  const m = new THREE.MeshPhysicalMaterial({vertexColors: true, roughness: 0.52, sheen: 0.18, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.7, 0.36, 0.28),
    clearcoat: 0.06, clearcoatRoughness: 0.45, envMapIntensity: 0.6, specularIntensity: 0.5});
  m.onBeforeCompile = sh => {
    for (const k in Uo) sh.uniforms[k] = Uo[k];
    sh.uniforms.uClothOn = {value: clothOn ? 1 : 0};
    sh.vertexShader = 'attribute vec2 jig;\nuniform vec3 uJigL;\nuniform vec3 uJigR;\nattribute float bid;\nattribute float hw;\nattribute float zone;\nattribute float cut;\nvarying float vBid;\nvarying float vHw;\nvarying float vArm;\nvarying float vCut;\nvarying vec3 vOP;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += jig.x * uJigL + jig.y * uJigR;\nvBid = bid; vHw = hw; vArm = zone; vCut = cut; vOP = position;');
    // cut: the hidden end of a head, hand or foot mesh, under the body's skin past the band it shares with it
    sh.fragmentShader = 'uniform vec3 uHitP;\nuniform vec3 uHitC;\nuniform float uHitK;\nuniform float uHitR;\nuniform vec3 uBodyC;\nuniform float uBodyK;\nuniform vec3 uMarkC;\nuniform float uMarkK;\nuniform float uPat;\nuniform float uTime;\nuniform float uSel;\nuniform float uBump;\nuniform float uSss;\nvarying float vBid;\nvarying float vHw;\nvarying float vCut;\nvarying vec3 vOP;\nuniform highp sampler3D uPaint;\nuniform vec3 uPMin;\nuniform vec3 uPSize;\n' + NOISE + MARKS + CLOTH + SKH + LAND +
      sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCut > 0.5) discard;').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + BUMP).replace('#include <dithering_fragment>', SEL + '\n#include <dithering_fragment>')
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + MOTTLE + '\nskinDetail(diffuseColor.rgb);\nwearClothes(diffuseColor.rgb);\n' + BODYT + '\n{ vec4 pc = texture(uPaint, (vOP - uPMin) / uPSize); diffuseColor.rgb = diffuseColor.rgb * (1.0 - pc.a) + pc.rgb; gCw = max(gCw, pc.a * 0.5); }')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uMarkC * (0.6 * uMarkK * (1.0 - gCw) * markPat(vOP)) + uHitC * (uHitK * (1.0 - smoothstep(0.0, uHitR, distance(vOP, uHitP))));')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + SSS)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.roughness = mix(material.roughness, 1.0, vHw); material.clearcoat *= 1.0 - vHw; material.specularColor *= 1.0 - 0.85 * vHw; material.specularF90 *= 1.0 - 0.85 * vHw; material.sheenColor *= (1.0 - vHw) * (1.0 - 0.8 * uBodyK);\n' +
          'material.roughness = mix(material.roughness, gRough, gCw); material.roughness = clamp(material.roughness + (skinH(vOP) - 0.5) * 0.14 * (1.0 - gCw), 0.05, 1.0); material.roughness = mix(material.roughness, 0.06, gDrop * (1.0 - gCw)); material.clearcoat = mix(material.clearcoat, 1.0, gDrop * (1.0 - gCw)); material.clearcoat *= 1.0 - gCw; material.specularColor *= 1.0 - 0.45 * gCw; material.sheenColor = mix(material.sheenColor, vec3(0.25), gCw);');
  };
  return m;
}
const matSk = skinMat(true), matRg = skinMat(false);
// Hands and feet overlap the end of the forearm and shin they carry. Drawn a hair nearer the camera, their finer
// surface always wins where the two coincide, so the wrist and ankle show no jagged line where one dips under the other.
const matHF = skinMat(false); Object.assign(matHF, {polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2});
// Hair: camera-facing ribbons a fraction of a millimetre wide, lit with Kajiya-Kay (light runs along the strand):
// a white primary highlight and a tinted secondary one shifted toward the tip, roots in their own shadow.
// Strands thinner than a pixel fade out instead of flickering (alpha to coverage, no sorting needed).
const hairU = {uL: {value: new THREE.Vector3(2.2, 4.2, 3.2).normalize()}, uL2: {value: new THREE.Vector3(-3, 2, -2).normalize()}, uPix: {value: 0.002}, uOp: {value: 0.9}, uThick: {value: 1}, uKc: {value: new THREE.Color(1, 1, 1)}, uRc: {value: new THREE.Color(1, 1, 1)}, uAmb: {value: 1}};
// ---------------- horns ----------------
// Each horn is a tapered tube grown from a point on the cranium (d: direction on the skull ellipsoid, x outward, y up,
// z forward) along a cubic curve (c: three control points, metres, x outward) or a spiral (ram). r: base radius;
// rid: growth-ring ridges; tw: spiral grooves; m: mirrored pair (false: one horn at the centre)
const HORNS = {
  none: {name: 'None'},
  nubs: {name: 'Small nubs', h: [{d: [0.42, 0.8, 0.42], c: [[0.004, 0.012, 0], [0.008, 0.024, -0.004], [0.01, 0.032, -0.01]], r: 0.009}]},
  devil: {name: 'Devil', h: [{d: [0.4, 0.78, 0.48], c: [[0.012, 0.03, 0.004], [0.024, 0.062, 0], [0.012, 0.085, 0.014]], r: 0.011}]},
  demon: {name: 'Demon', h: [{d: [0.42, 0.76, 0.42], c: [[0.022, 0.05, -0.02], [0.045, 0.095, -0.09], [0.03, 0.145, -0.16]], r: 0.016, rid: 0.5}]},
  antelope: {name: 'Antelope', h: [{d: [0.3, 0.86, 0.36], c: [[0.008, 0.06, -0.03], [0.02, 0.12, -0.085], [0.028, 0.18, -0.15]], r: 0.012, rid: 1}]},
  ram: {name: 'Ram', h: [{d: [0.55, 0.72, 0.3], ram: 1, r: 0.02, rid: 1}]},
  bull: {name: 'Bull', h: [{d: [0.78, 0.56, 0.18], c: [[0.05, 0.0, 0.012], [0.095, 0.03, 0.03], [0.105, 0.085, 0.05]], r: 0.018}]},
  dragon: {name: 'Dragon', h: [{d: [0.4, 0.78, 0.42], c: [[0.015, 0.045, -0.03], [0.03, 0.08, -0.1], [0.028, 0.1, -0.17]], r: 0.014, rid: 0.6},
    {d: [0.7, 0.5, 0.1], c: [[0.02, 0.01, -0.025], [0.035, 0.02, -0.06], [0.04, 0.03, -0.1]], r: 0.009, rid: 0.6}]},
  crown: {name: 'Spiked crown', h: [0, 1, 2, 3].map(i => ({d: [0.12 + 0.2 * i, 0.9 - 0.1 * i, 0.55 - 0.15 * i], c: [[0.003, 0.015, 0.002], [0.006, 0.03, 0], [0.008, 0.045 - 0.006 * i, -0.004]], r: 0.007}))},
  unicorn: {name: 'Unicorn', h: [{d: [0, 0.55, 0.84], m: false, c: [[0, 0.04, 0.03], [0, 0.09, 0.05], [0, 0.13, 0.07]], r: 0.012, tw: 1}]},
  halo: {name: 'Halo', halo: 1}};
class HornCurve extends THREE.Curve {
  constructor(H, s) { super(); this.H = H; this.s = s; }
  getPoint(t, out = new THREE.Vector3()) {
    const H = this.H, s = this.s;
    if (H.ram) { // a spiral: up and back over the ear, down, and forward around it
      const R0 = 0.0585, R = R0 * (1 - 0.42 * t), th = Math.atan2(0.055, 0.02) + 1.6 * Math.PI * t;
      return out.set(s * (0.045 * t + 0.012 * Math.sin(Math.PI * t)), -0.055 + R * Math.sin(th), -0.02 + R * Math.cos(th));
    }
    const [a, b, c] = H.c, u = 1 - t, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
    return out.set(s * (k1 * a[0] + k2 * b[0] + k3 * c[0]), k1 * a[1] + k2 * b[1] + k3 * c[1], k1 * a[2] + k2 * b[2] + k3 * c[2]);
  }
}
function hornGeo(H, s) {
  const TS = 48, RS = 14, cv = new HornCurve(H, s), g = new THREE.TubeGeometry(cv, TS, 1, RS, false), P = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= TS; i++) {
    const t = i / TS; cv.getPointAt(t, c);
    let r = H.r * (1 - 0.93 * Math.pow(t, 1.15)) * (t < 0.08 ? 1.15 - 0.15 * t / 0.08 : 1);
    if (H.rid) r *= 1 + H.rid * 0.09 * Math.pow(Math.abs(Math.sin(t * Math.PI * 9)), 0.35) * (1 - t);
    for (let j = 0; j <= RS; j++) {
      const ix = i * (RS + 1) + j; v.fromBufferAttribute(P, ix).sub(c);
      const tw = H.tw ? 1 + 0.16 * Math.sin(j / RS * Math.PI * 6 + t * 26) : 1;
      v.multiplyScalar(r * tw).add(c); P.setXYZ(ix, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}
const hornMat = new THREE.MeshPhysicalMaterial({color: 0x2a2220, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.35, sheen: 0.2, sheenColor: new THREE.Color(0.5, 0.45, 0.4)});
const haloMat = new THREE.MeshBasicMaterial({color: 0xffe9a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false});
let hornGrp = null, hornKey = '';
// built in the head bone's frame: on the skull ellipsoid fitted in headFrame (HCOLL), moved with the head
function buildHorns(style, size, tilt, spread) {
  if (!bonesObj.head || !HCOLL) return;
  if (!hornGrp) { hornGrp = new THREE.Group(); bonesObj.head.add(hornGrp); }
  for (const m of hornGrp.children) m.geometry.dispose();
  hornGrp.clear();
  const S0 = HORNS[style]; if (!S0 || style === 'none') return;
  const C = HCOLL[0], u = HV.u;
  if (S0.halo) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.075 * u, 0.0045 * u, 10, 64), haloMat);
    m.rotation.x = Math.PI / 2 - 0.25; m.position.set(HOFF[0] + C.c[0], HOFF[1] + C.c[1] + C.r[1] + 0.05 * u, HOFF[2] + C.c[2] - 0.01);
    m.userData.halo = 1; hornGrp.add(m); return;
  }
  for (const H of S0.h) for (const sd of H.m === false ? [1] : [1, -1]) {
    const d = norm([sd * H.d[0] * (1 + 0.5 * spread), H.d[1], H.d[2]]), base = [0, 1, 2].map(k => HOFF[k] + C.c[k] + C.r[k] * d[k] * 0.93);
    const m = new THREE.Mesh(hornGeo(H, sd), hornMat); m.castShadow = true;
    m.position.fromArray(base); m.rotation.set(-tilt, 0, -sd * spread * 0.35); m.scale.setScalar(u * size);
    m.userData.bid = A.BONES.indexOf('head'); hornGrp.add(m);
  }
}
// the user's horns, or while a transformation with its own horns plays, those growing in over them
function updateHorns() {
  if (!bonesObj.head || !HCOLL) return;
  const tr = PWR.hw > 0.02, style = tr ? PWR.horns : (S.p.horns || 'none'), size = tr ? 1 : S.p.hornSize ?? 1, tilt = tr ? 0 : S.p.hornTilt ?? 0, spread = tr ? 0 : S.p.hornSpread ?? 0;
  const key = [style, size, tilt, spread, HV.u.toFixed(4), HOFF.map(v => v.toFixed(4)), HCOLL[0].c.map(v => v.toFixed(4))].join('|');
  if (key !== hornKey) { hornKey = key; buildHorns(style, size, tilt, spread); }
  if (!hornGrp) return;
  const g = tr ? Math.min(1, PWR.hw * 1.15) : 1;
  for (const m of hornGrp.children) { const k = m.userData.halo ? 1 : g; m.scale.setScalar(HV.u * size * Math.max(0.001, k)); if (m.userData.halo) { m.scale.setScalar(Math.max(0.001, g)); m.rotation.z = performance.now() / 4000; } }
  hornMat.color.set(tr ? PWR.hornCol : S.p.horn || '#2a2220');
  hornMat.emissive.copy(PWR.mark).multiplyScalar(tr ? 0.35 * Math.min(1, PWR.mk) : 0);
  haloMat.color.copy(tr ? PWR.hornCol : new THREE.Color(S.p.horn || '#ffe9a0')); haloMat.opacity = 0.9 * g;
}
function hairMaterial(w, shade) {
  return new THREE.ShaderMaterial({
    uniforms: {...hairU, uColor: {value: new THREE.Color()}, uW: {value: w}, uShade: {value: shade}, uMinA: {value: w < 0.0005 ? 0.22 : 1}},
    alphaToCoverage: true, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 aTan; attribute float aSide; attribute float aT; attribute float aVar;
      uniform float uW; uniform float uPix; uniform float uMinA; uniform float uThick; varying vec3 vT; varying vec3 vV; varying float vt; varying float vVar; varying float vA; varying float vS;
      void main(){ vec3 p = position; vec3 V = cameraPosition - p; float dist = length(V); V /= dist; vec3 T = normalize(aTan + vec3(1e-7));
        vec3 S = normalize(cross(T, V) + vec3(1e-7)); float w = uW * (uMinA > 0.9 ? uThick : 1.0) * (1.0 - 0.6 * aT * aT), wp = max(w, (uMinA > 0.9 ? 1.15 : 0.75) * dist * uPix);
        p += S * aSide * wp; vT = T; vV = V; vt = aT; vVar = aVar; vA = max(w / wp, uMinA); vS = aSide;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform vec3 uColor; uniform vec3 uL; uniform vec3 uL2; uniform vec3 uKc; uniform vec3 uRc; uniform float uAmb; uniform float uShade; uniform float uMinA; uniform float uOp; varying vec3 vT; varying vec3 vV; varying float vt; varying float vVar; varying float vA; varying float vS;
      float ks(vec3 T, vec3 H, float e){ float d = dot(T, H); return pow(sqrt(max(0.0, 1.0 - d * d)), e); }
      void main(){ vec3 T = normalize(vT), V = normalize(vV);
        float TL = dot(T, uL), diff = sqrt(max(0.0, 1.0 - TL * TL)), TL2 = dot(T, uL2), diff2 = sqrt(max(0.0, 1.0 - TL2 * TL2));
        float occ = 0.35 + 0.65 * smoothstep(0.0, 0.6, vt);
        vec3 H = normalize(uL + V), Hs = normalize(H + T * 0.12), Hs2 = normalize(H - T * 0.18);
        vec3 c = uColor * vVar * uShade * (0.18 * uAmb + 0.85 * diff * uKc + 0.25 * diff2 * uRc) * occ;
        c += (vec3(0.22) * ks(T, Hs, 60.0) + uColor * 0.8 * ks(T, Hs2, 22.0)) * uKc * occ;
        float edge = 1.0 - smoothstep(0.55, 1.0, abs(vS));
        gl_FragColor = vec4(c, uMinA > 0.9 ? uOp * (1.0 - smoothstep(0.93, 1.0, vt) * 0.5) : clamp(vA * (0.55 + 0.45 * edge) * (1.0 - smoothstep(0.88, 1.0, vt) * 0.6), 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
}

// ---------------- eyes ----------------
function eyeTexture(hex) {
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), R = rng(7);
  const gr = x.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#f6f1eb'); gr.addColorStop(0.45, '#efe4dc'); gr.addColorStop(1, '#d4aa9e');
  x.fillStyle = gr; x.fillRect(0, 0, W, H);
  x.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    let px = R() * W, py = H * (0.45 + R() * 0.55);
    x.strokeStyle = `rgba(${170 + R() * 40},${30 + R() * 30},${35 + R() * 20},${0.12 + R() * 0.18})`;
    x.lineWidth = 0.5 + R() * 1.1; x.beginPath(); x.moveTo(px, py);
    for (let j = 0; j < 7; j++) { px += (R() - 0.5) * 22; py -= 8 + R() * 14; x.lineTo(px, py); if (py < H * 0.2) break; }
    x.stroke();
  }
  const ir = 0.165 * H, pu = 0.052 * H, col = new THREE.Color(hex), hsl = {};
  col.getHSL(hsl);
  x.fillStyle = hex; x.fillRect(0, 0, W, ir);
  for (let i = 0; i < 1400; i++) {
    const px = R() * W, l = 0.35 + R() * 0.65, li = Math.min(0.9, Math.max(0.05, hsl.l + (R() - 0.5) * 0.35));
    x.strokeStyle = `hsla(${hsl.h * 360 + (R() - 0.5) * 24},${hsl.s * 100}%,${li * 100}%,0.55)`;
    x.lineWidth = 0.6 + R() * 1.4; x.beginPath(); x.moveTo(px, pu); x.lineTo(px + (R() - 0.5) * 5, pu + (ir - pu) * l); x.stroke();
  }
  const g2 = x.createLinearGradient(0, pu, 0, ir);
  g2.addColorStop(0, 'rgba(0,0,0,0.45)'); g2.addColorStop(0.3, 'rgba(255,214,150,0.16)'); g2.addColorStop(0.75, 'rgba(0,0,0,0.05)'); g2.addColorStop(1, 'rgba(10,8,8,0.75)');
  x.fillStyle = g2; x.fillRect(0, pu, W, ir - pu);
  const g3 = x.createLinearGradient(0, ir, 0, ir + 0.03 * H);
  g3.addColorStop(0, 'rgba(40,30,30,0.55)'); g3.addColorStop(1, 'rgba(40,30,30,0)');
  x.fillStyle = g3; x.fillRect(0, ir, W, 0.03 * H);
  x.fillStyle = '#040404'; x.fillRect(0, 0, W, pu);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const eyeGeo = new THREE.SphereGeometry(1, 48, 32).rotateX(Math.PI / 2);
const corneaGeo = new THREE.SphereGeometry(1.025, 48, 32);
const eyeMat = new THREE.MeshPhysicalMaterial({roughness: 0.35, map: eyeTexture(S.p.eyes)});
const corneaMat = new THREE.MeshPhysicalMaterial({color: 0x000000, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false});

// ---------------- build pipeline: the MakeHuman body ----------------
// One realistic mesh (MakeHuman's CC0 base mesh, see mhbody.js). Every slider reshapes it in a few milliseconds:
// targets are blended, the limbs re-posed onto the rig, and the skeleton refitted, all on the spot.
const RQ = {}, RQi = {}, RP = {}, soft = {};
let SK = null, rig = null, bonesObj = {}, skel = null, meshes = [], eyes = [], strands = [], act = {};
const cache = {};
const hairRoot = new THREE.Group(); scene.add(hairRoot);
const basis = R => new THREE.Matrix4().makeBasis(new THREE.Vector3(...R[0]), new THREE.Vector3(...R[1]), new THREE.Vector3(...R[2]));
const boneX = b => ({R: b.R, t: b.t, s: 1});
function activeBones() { return Object.fromEntries(A.BONES.map(n => [n, true])); }
let MH = null, MR = null, mhDirty = false, mhFull = false, HV = null, HOFF = [0, 0, 0], bodyMesh = null, hairKey = null;
const _m4 = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
// Hair, brows and their collision shapes were laid out around a head frame with the eyes at (±0.031, 0.106, 0.073)
// head units. HV is that frame fitted to this face; the real head bone pivots at the top of the neck, HOFF apart.
let HCOLL = null;
function headFrame(r) {
  const h = r.SK.head, eL = r.eye.L.c, eR = r.eye.R.c, mid = mul(add(eL, eR), 0.5);
  // sized by the crown's height above the eyes (0.1 head units); the eyes keep their place in the frame
  const pos = r.pos, dom = cache.body?.info.dom, hi = A.BONES.indexOf('head');
  let top = 0.1, lo = [0, 0, 0], hi3 = [0, 0, 0];
  if (dom) {
    top = 0;
    for (let v = 0; v < dom.length; v++) {
      if (dom[v] !== hi) continue;
      const q = rotT(h.R, [pos[3 * v] - mid[0], pos[3 * v + 1] - mid[1], pos[3 * v + 2] - mid[2]]);
      top = Math.max(top, q[1]);
      if (q[1] > -0.01) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi3[k] = Math.max(hi3[k], q[k]); }
    }
  }
  const u = Math.min(1.25, Math.max(0.8, top / 0.1));
  const O = sub(mid, rot(h.R, [0, 0.106 * u, 0.073 * u]));
  HV = {R: h.R, t: O, u, type: 'head'};
  HOFF = rotT(h.R, sub(O, h.t));
  // hair collision shapes fitted to this skull (frame space, meters): the cranium, then the face
  const e0 = [0, 0.106 * u, 0.073 * u], ry = 0.09 * u;
  HCOLL = dom ? [{c: [0, e0[1] + top - ry, e0[2] + (lo[2] + hi3[2]) / 2], r: [Math.max(hi3[0], -lo[0]) * 0.97, ry, (hi3[2] - lo[2]) / 2]},
    {c: mul([0, 0.072, 0.034], u), r: mul([0.063, 0.072, 0.066], u)}] : null;
}
function createBody(r) {
  const nb = MH.nBody, W = MHB.skinWeights(MH, r), si = W.si, sw = W.sw;
  const dom = new Uint8Array(nb), bid = new Float32Array(nb), zone = new Float32Array(nb), tint = new Float32Array(nb * 3), brW = new Float32Array(nb);
  const armT = new Set(['upperArm', 'forearm', 'hand']), LIP = [0.84, 0.56, 0.55];
  for (let v = 0; v < nb; v++) {
    let best = -1, bw = 0, arm = 0;
    for (let k = 0; k < 4; k++) {
      const n = A.BONES[si[4 * v + k]], w = sw[4 * v + k], main = A.hostOf(n);
      if (w > bw) { bw = w; best = A.BONES.indexOf(main); }
      if (armT.has(A.typeOf(main))) arm += w;
      if (A.typeOf(n) === 'breast') brW[v] += w;
    }
    dom[v] = best; bid[v] = best; zone[v] = Math.min(1, Math.max(0, (arm - 0.15) / 0.7));
    const l = Math.min(1, Math.max(0, (MH.lip[v] - 0.45) / 0.4)), lt = l * l * (3 - 2 * l);
    for (let k = 0; k < 3; k++) tint[3 * v + k] = 1 + (LIP[k] - 1) * lt;
  }
  const pos = new Float32Array(r.pos), nor = MHB.normals(MH, pos);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(new THREE.BufferAttribute(MH.idx, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nb * 3), 3));
  geo.setAttribute('bid', new THREE.BufferAttribute(bid, 1));
  geo.setAttribute('hw', new THREE.BufferAttribute(new Float32Array(nb), 1));
  geo.setAttribute('zone', new THREE.BufferAttribute(zone, 1));
  geo.setAttribute('cut', new THREE.BufferAttribute(new Float32Array(nb), 1));
  geo.setAttribute('jig', new THREE.BufferAttribute(new Float32Array(nb * 2), 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
  cache.body = {geo, m: {pos, nor, idx: MH.idx}, info: {tint, dom, zone, brW}};
  bodyMesh = new THREE.SkinnedMesh(geo, matSk);
  bodyMesh.frustumCulled = false; bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
  bodyMesh.userData = {group: 'body', dom};
  rig.add(bodyMesh); bodyMesh.bind(skel, new THREE.Matrix4());
  meshes = [bodyMesh];
}
function updateRig() {
  if (!rig) {
    rig = new THREE.Group(); scene.add(rig);
    const list = [];
    for (const n of A.BONES) { const bo = new THREE.Bone(); bo.name = n; rig.add(bo); bonesObj[n] = bo; list.push(bo); }
    skel = new THREE.Skeleton(list, list.map(() => new THREE.Matrix4()));
  }
  A.BONES.forEach((n, i) => {
    const b = SK[n], bo = bonesObj[n], p = new THREE.Vector3(...b.t), q = new THREE.Quaternion().setFromRotationMatrix(basis(b.R));
    bo.userData.rest = {p, q};
    RQ[n] = q.clone(); RQi[n] = q.clone().invert(); RP[n] = p.clone();
    skel.boneInverses[i].copy(_m4.compose(p, q, _one)).invert();
  });
}
function placeEyes(r) {
  if (!eyes.length) for (const k of ['L', 'R']) {
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(eyeGeo, eyeMat), new THREE.Mesh(corneaGeo, corneaMat));
    grp.children[0].castShadow = true;
    grp.userData.k = k; grp.userData.bid = A.BONES.indexOf('head');
    bonesObj.head.add(grp); eyes.push(grp);
  }
  const h = SK.head;
  for (const e of eyes) {
    const E = r.eye[e.userData.k];
    e.position.fromArray(rotT(h.R, sub(E.c, h.t)));
    e.scale.setScalar(E.r * 0.97);
    e.userData.n = new THREE.Vector3(...rotT(h.R, [0, 0, 1]));
  }
}
// eye frame for the lashes: unit eye space (lid ring radius 0.0156) onto this eyeball, in head-bone space
function eyeFrame(k) {
  const h = SK.head, E = MR.eye[k], fl = k === 'R' ? -1 : 1;
  return {R: [[fl, 0, 0], [0, 1, 0], [0, 0, 1]], t: rotT(h.R, sub(E.c, h.t)), s: E.r * 1.06 / 0.0156};
}
function mhUpdate(full) {
  mhDirty = false;
  if (!MH) return;
  if (world) exitPhysics();
  const r = MHB.build(MH, S.p); MR = r;
  SK = r.SK; act = activeBones();
  headFrame(r);
  updateRig();
  if (!bodyMesh) { createBody(r); headFrame(r); }
  else {
    const ce = cache.body, g = ce.geo;
    ce.m.pos.set(r.pos); MHB.normals(MH, ce.m.pos, ce.m.nor);
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
  }
  rigUniforms(S.p);
  placeEyes(r);
  if (full) {
    showMeasure(takeMeasure());
    const hk = [JSON.stringify(S.att), r.height.toFixed(3), HV.u.toFixed(3), S.p.mWeight, S.p.neckLen, S.p.neckW,
      ...['browY', 'browAngle', 'browStyle', 'browThick', 'browLen', 'browArch', 'browDens', 'eyeY', 'eyeGap', 'eyeSize', 'headW', 'headL', 'foreH', 'face', 'faceAmt'].map(k => S.p[k])].join('|');
    if (hk !== hairKey) { hairKey = hk; buildStrands(); paint(); }
    measureLimbs(r.pos); for (const st of strands) st.mask = null; HW.w?.postMessage({t: 'mask'});
  }
  for (const s of strands) s.bone = bonesObj[s.a.bone];
}
function takeMeasure() {
  const pos = cache.body.m.pos, slice = MHB.measure(MH, pos, cache.body.info.zone), u = MR.s;
  const by = (SK.breast_L.t[1] + SK.breast_R.t[1]) / 2;
  let bust = 0, waist = Infinity, hips = 0;
  for (let d = -0.03; d <= 0.031; d += 0.01) bust = Math.max(bust, slice(by + d * u));
  for (let y = SK.abdomen.t[1] - 0.03 * u; y <= SK.chest.t[1] + 0.02 * u; y += 0.01 * u) waist = Math.min(waist, slice(y));
  for (let y = SK.pelvis.t[1] - 0.14 * u; y <= SK.pelvis.t[1] + 0.03 * u; y += 0.01 * u) hips = Math.max(hips, slice(y));
  return {bust, waist, hips};
}
// requests from the sliders: reshape on the next frame (cheap), the extras (tape, hair) once let go
function requestLive() { mhDirty = true; }
function requestBuild() { mhDirty = true; mhFull = true; }
function liveStep() { if (mhDirty) { const f = mhFull; mhFull = false; mhUpdate(f); if (first) { first = false; $('loading').hidden = true; setTimeout(fullView, 400); } } }
const softSize = k => k === 'bust' ? Math.max(0.4, 0.6 + 0.8 * S.p.cup + 0.25 * S.p.bust + 0.3 * (S.p.mWeight - 0.5))
  : k === 'glutes' ? Math.max(0.5, 1 + 0.35 * S.p.glutes + 0.4 * (S.p.mWeight - 0.5)) : Math.max(0.5, 1 + 0.4 * S.p.belly + 0.8 * (S.p.mWeight - 0.5));
// Rigid bodies for the ragdoll, fitted to the skin each bone carries (bone space).
function physShapeMH(n) {
  const b = SK[n], i = A.BONES.indexOf(n), pos = cache.body.m.pos, dom = cache.body.info.dom, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let v = 0; v < dom.length; v++) {
    if (dom[v] !== i) continue;
    const q = rotT(b.R, [pos[3 * v] - b.t[0], pos[3 * v + 1] - b.t[1], pos[3 * v + 2] - b.t[2]]);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); }
  }
  const c = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2), h = [0, 1, 2].map(k => Math.max(0.012, (hi[k] - lo[k]) / 2));
  const t = A.typeOf(n);
  if (t === 'head') return {c, r: Math.min(h[0], h[1], h[2]) * 1.05};
  const sh = t === 'hand' || t === 'foot' ? 0.9 : 0.82;
  return {c, h: [h[0] * sh, h[1] * (t === 'hand' || t === 'foot' ? 0.9 : 0.8), h[2] * sh]};
}

function rigUniforms() {
  U.uChT.value.set(...SK.chest.t, SK.chest.u); U.uPvT.value.set(...SK.pelvis.t, SK.pelvis.u);
  // the cups sit on the breasts as they are: centred on the tip (where MakeHuman's breast bone ends), sized to the breast
  const pos = cache.body?.m.pos ?? MR.pos, brW = cache.body?.info.brW, c = SK.chest, u = c.u;
  let ylo = 1e9, yhi = -1e9;
  if (brW) for (let v = 0; v < brW.length; v++) {
    if (brW[v] < 0.3 || pos[3 * v] < 0) continue;
    const y = rotT(c.R, [pos[3 * v] - c.t[0], pos[3 * v + 1] - c.t[1], pos[3 * v + 2] - c.t[2]])[1];
    ylo = Math.min(ylo, y); yhi = Math.max(yhi, y);
  }
  // the triangle runs from 0.036 bs below its centre to 0.042 bs above: cover the breast from its fold to its upper pole
  const bs = brW ? Math.max(0.7, Math.min(2.4, 0.9 * (yhi - ylo) / u / 0.078)) : 1;
  const tp = rotT(c.R, sub(MR.tip.L, c.t));
  U.uBr.value.set(tp[0] / u + 0.004, (ylo + yhi) / 2 / u - 0.004 * bs, tp[2] / u - 0.05 * bs);
  U.uBs.value = bs;
  const ua = SK.upperArm_L, ad = ua.R[1], u0 = SK.pelvis.u, hd = [0, 1, 2].map(i => SK.hand_L.t[i] - ua.t[i]);
  U.uSh.value.set(...ua.t, (hd[0] * ad[0] + hd[1] * ad[1] + hd[2] * ad[2]) / u0); U.uAd.value.set(...ad);
  U.uLegY.value.set((SK.shin_L.t[1] - SK.pelvis.t[1]) / u0, (SK.foot_L.t[1] - SK.pelvis.t[1]) / u0);
  const nk = SK.neck.t, sh = SK.upperArm_L.t, th = SK.thigh_L.t, pv = SK.pelvis.t, kn = SK.shin_L.t, eb = SK.forearm_L.t;
  const lean = Math.max(0, Math.min(1, (0.62 - (S.p.mWeight ?? 0.5)) * 2.2 + 0.25 * ((S.p.mMuscle ?? 0.5) - 0.5)));
  U.uLm0.value.set(0, nk[1] - 0.035 * u0, nk[2], lean);
  U.uLm1.value.set(Math.abs(sh[0]) + 0.005 * u0, sh[1] + 0.07 * u0, sh[2], u0);
  U.uLm2.value.set(Math.abs(th[0]) + 0.03 * u0, pv[1] + 0.075 * u0, 0, pv[2] + 0.03 * u0);
  U.uLm3.value.set(Math.abs(kn[0]), kn[1], kn[2] + 0.02 * u0, 0);
  U.uLm4.value.set(Math.abs(eb[0]), eb[1], eb[2] - 0.015 * u0, 0);
  U.uLm5.value.set(Math.abs(th[0]), th[1] - 0.07 * u0, pv[2] - 0.03 * u0, 0);
}

let lastM = null;
function showMeasure(M) {
  lastM = M || lastM; const el = $('meas'); if (!el || !lastM) return;
  const cm = v => Math.round(v), inch = v => Math.round(v / 2.54), X = lastM;
  el.innerHTML = `<span><b>${(MR?.height ?? 0).toFixed(2)} m</b> tall</span><span>Bust <b>${cm(X.bust)}</b></span><span>Waist <b>${cm(X.waist)}</b></span><span>Hips <b>${cm(X.hips)}</b> cm</span>` +
    `<span class="sub">${inch(X.bust)}-${inch(X.waist)}-${inch(X.hips)} in · waist to hip ${(X.waist / X.hips).toFixed(2)}</span>`;
}

// ---------------- hair strands ----------------
class Strands {
  constructor(a, data) {
    Object.assign(this, data);
    this.a = a; this.bone = bonesObj[a.bone]; this.spec = A.STRANDS[a.type];
    if (this.spec.color) this.color = new THREE.Color(this.spec.color);
    const N = this.N, cnt = this.cnt;
    this.P = new Float32Array(cnt * N * 3); this.Q = new Float32Array(cnt * N * 3); this.init = false;
    const st = this.spec.stiff, sm = a.stiff ?? 1;
    this.k = new Float32Array(N); this.bend = new Float32Array(N);
    const bs = this.spec.bend ?? [0.55, 0.12];
    for (let i = 0; i < N; i++) {
      const t = N > 1 ? i / (N - 1) : 0;
      this.k[i] = Math.min(1, st[0] * sm * Math.exp(-t * (this.spec.hold ?? 9)) + st[1] * sm * 0.3);
      this.bend[i] = Math.min(0.95, (bs[0] + (bs[1] - bs[0]) * t) * (0.6 + 0.4 * sm));
    }
    // Each strand is a thin ribbon that turns to face the camera, lit like hair (see hairMaterial): two vertices per point.
    const nvx = cnt * N * 2, R = rng(a.id * 7 + 3);
    this.pos = new Float32Array(nvx * 3); this.tan = new Float32Array(nvx * 3); this.vari = new Float32Array(cnt);
    const side = new Float32Array(nvx), tt = new Float32Array(nvx), va = new Float32Array(nvx), idx = new Uint32Array(cnt * (N - 1) * 6);
    let o = 0;
    for (let i = 0; i < cnt; i++) {
      this.vari[i] = 0.72 + R() * 0.5;
      for (let j = 0; j < N; j++) for (let k = 0; k < 2; k++) { const v = (i * N + j) * 2 + k; side[v] = k ? 1 : -1; tt[v] = j / (N - 1); va[v] = this.vari[i]; }
      for (let j = 0; j + 1 < N; j++) { const v = (i * N + j) * 2; idx[o++] = v; idx[o++] = v + 1; idx[o++] = v + 2; idx[o++] = v + 1; idx[o++] = v + 3; idx[o++] = v + 2; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aTan', new THREE.BufferAttribute(this.tan, 3));
    geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    geo.setAttribute('aT', new THREE.BufferAttribute(tt, 1));
    geo.setAttribute('aVar', new THREE.BufferAttribute(va, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = hairMaterial(this.spec.w ?? (this.spec.len < 0.02 ? 0.00022 : 0.0009), this.spec.shade ?? 1);
    this.line = new THREE.Mesh(geo, this.mat); this.line.frustumCulled = false;
    hairRoot.add(this.line);
    // Guide strands: only some strands are simulated; every other strand copies the motion of the nearest guide
    // (its offset from rest), which keeps big hairstyles smooth. Roots are random, so the first ng are a fair sample.
    const ng = cnt > 400 ? Math.max(300, Math.ceil(cnt / 4)) : cnt;
    this.ng = ng; this.gOf = new Int32Array(cnt);
    if (ng < cnt) {
      const Rr = this.rest, cell = 0.012, grid = new Map(), keyOf = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
      for (let g = 0; g < ng; g++) { const j = g * N * 3, k = keyOf(Rr[j], Rr[j + 1], Rr[j + 2]); (grid.get(k) || grid.set(k, []).get(k)).push(g); }
      for (let s = 0; s < cnt; s++) {
        if (s < ng) { this.gOf[s] = s; continue; }
        const j = s * N * 3, x = Rr[j], y = Rr[j + 1], z = Rr[j + 2];
        let best = 0, bd = Infinity;
        for (let r = 1; r <= 4 && bd === Infinity; r++) {
          const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
          for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
            for (const g of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) { if (this.pinS && (this.pinS[g] > 0) !== (this.pinS[s] > 0)) continue; const q = g * N * 3, d = (Rr[q] - x) ** 2 + (Rr[q + 1] - y) ** 2 + (Rr[q + 2] - z) ** 2; if (d < bd) { bd = d; best = g; } }
          }
        }
        if (bd === Infinity) for (let g = 0; g < ng; g++) { if (this.pinS && (this.pinS[g] > 0) !== (this.pinS[s] > 0) && g + 1 < ng) continue; const q = g * N * 3, d = (Rr[q] - x) ** 2 + (Rr[q + 1] - y) ** 2 + (Rr[q + 2] - z) ** 2; if (d < bd) { bd = d; best = g; } }
        this.gOf[s] = best;
      }
    }
    this.lit = new Float32Array(ng * N * 2); // per guide vertex: diffuse light and highlight, shared by its followers
  }
  step(dt, wind, cols) {
    // Verlet strands. Each point keeps the strand's own shape locally (its rest segment, turned with the head) rather
    // than being pulled to a fixed place, so hair swings, falls and drapes freely and still keeps its curl or wave;
    // only the first few points near the scalp also hold the hairstyle's volume. Lengths are kept with
    // follow-the-leader plus its velocity correction (no energy gain, no stretching); collisions push out along the
    // shapes of her head, shoulders, back, chest and arms, with friction, and never add speed.
    const e = this.bone.matrixWorld.elements, N = this.N, P = this.P, Q = this.Q, Rr = this.rest, K = this.k, sl = this.sl;
    // energy lifts the hair: gravity turns upward and each strand holds its own shape less, so it rises and streams
    const lift = this.spec.len > 0.03 && this.a.type !== 'brow' ? PWR.l : 0, dt2 = dt * dt, gy = -9.8 * G.grav * dt2 * (1 - 2.3 * lift), damp = 0.975 - 0.02 * lift, B = this.bend, bk = 1 - 0.75 * lift;
    if (cols.length && (!this.mask || this.maskN !== cols.length)) this.mask = this.restMask(cols), this.maskN = cols.length;
    const mask = this.mask, near = Math.max(2, Math.ceil(N * 0.3)), wl = Math.hypot(wind[0], wind[1], wind[2]);
    for (let s = 0; s < this.ng; s++) {
      const b = s * N * 3;
      // gusts: each strand catches the wind a little differently, and it flutters
      const gust = 0.65 + 0.35 * Math.sin(time * 2.3 + s * 1.7) + 0.25 * Math.sin(time * 7.1 + s * 0.61), pinned = this.pinS ? this.pinS[s] : 0;
      for (let i = 0; i < N; i++) {
        const j = b + i * 3, rx = Rr[j], ry = Rr[j + 1], rz = Rr[j + 2];
        const tx = e[0] * rx + e[4] * ry + e[8] * rz + e[12], ty = e[1] * rx + e[5] * ry + e[9] * rz + e[13], tz = e[2] * rx + e[6] * ry + e[10] * rz + e[14];
        if (i <= pinned || !this.init) { P[j] = Q[j] = tx; P[j + 1] = Q[j + 1] = ty; P[j + 2] = Q[j + 2] = tz; continue; }
        const j0 = j - 3, rl = sl[s * (N - 1) + i - 1];
        let px = P[j], py = P[j + 1], pz = P[j + 2];
        let vx = (px - Q[j]) * damp, vy = (py - Q[j + 1]) * damp, vz = (pz - Q[j + 2]) * damp;
        const vv = vx * vx + vy * vy + vz * vz, vmax = 0.06;
        if (vv > vmax * vmax) { const f = vmax / Math.sqrt(vv); vx *= f; vy *= f; vz *= f; }
        Q[j] = px; Q[j + 1] = py; Q[j + 2] = pz;
        // wind is air moving past the hair: it pushes by how much faster than the strand it flows (drag), and the
        // inner layers sit in the outer ones' wind shadow
        const sh = wl > 0.01 ? 1 - 0.7 * hairShield(px, py, pz) : 1, ws = (0.35 + 0.65 * i / (N - 1)) * gust * dt2 * sh, fl = wl * 0.15 * sh * Math.sin(time * 11 + s * 2.3 + i * 0.9) * dt2;
        if (wl > 0.01) { const ad = 0.04 * sh; vx -= (vx - wind[0] * 0.02 * gust) * ad * (i / (N - 1)); vz -= (vz - wind[2] * 0.02 * gust) * ad * (i / (N - 1)); }
        px += vx + wind[0] * ws; py += vy + gy + wind[1] * ws + fl + (lift ? lift * 0.004 * Math.sin(time * 23 + s * 1.3 + i) * dt2 * 60 : 0); pz += vz + wind[2] * ws + fl;
        // local shape: where the rest segment, turned with the head, would put this point from the one before it
        const sx = rx - Rr[j0], sy = ry - Rr[j0 + 1], sz = rz - Rr[j0 + 2];
        const lx = P[j0] + e[0] * sx + e[4] * sy + e[8] * sz, ly = P[j0 + 1] + e[1] * sx + e[5] * sy + e[9] * sz, lz = P[j0 + 2] + e[2] * sx + e[6] * sy + e[10] * sz;
        const kb = B[i] * bk; px += (lx - px) * kb; py += (ly - py) * kb; pz += (lz - pz) * kb;
        // the hairstyle's volume, near the scalp only
        const k = K[i]; if (k > 0.002) { px += (tx - px) * k; py += (ty - py) * k; pz += (tz - pz) * k; }
        // length (follow the leader)
        let dx = px - P[j0], dy = py - P[j0 + 1], dz = pz - P[j0 + 2], f = rl / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9);
        const fx = P[j0] + dx * f, fy = P[j0 + 1] + dy * f, fz = P[j0 + 2] + dz * f;
        if (i > 1) { Q[j0] += (fx - px) * 0.9; Q[j0 + 1] += (fy - py) * 0.9; Q[j0 + 2] += (fz - pz) * 0.9; } // the leader's share of the correction
        px = fx; py = fy; pz = fz;
        const cx0 = px, cy0 = py, cz0 = pz, mk = mask && i < near ? mask[s * N + i] : 0;
        let hit = false;
        for (let pass = 0; pass < 2; pass++) {
          for (let ci = 0; ci < cols.length; ci++) {
            if (mk & (1 << ci)) continue;
            const c = cols[ci], ox = px - c.bx, oy = py - c.by, oz = pz - c.bz;
            if (ox * ox + oy * oy + oz * oz > c.bR2) continue;
            if (c.a) {
              const ax = c.a[0], ay = c.a[1], az = c.a[2], bx = c.b[0] - ax, by = c.b[1] - ay, bz = c.b[2] - az;
              const qx = px - ax, qy = py - ay, qz = pz - az, t = Math.min(1, Math.max(0, (qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz)));
              const ex = qx - bx * t, ey = qy - by * t, ez = qz - bz * t, d = Math.sqrt(ex * ex + ey * ey + ez * ez);
              if (d < c.r && d > 1e-9) { const g = c.r / d; px = ax + bx * t + ex * g; py = ay + by * t + ey * g; pz = az + bz * t + ez * g; hit = true; }
              continue;
            }
            const ie = c.ie, me = c.me;
            const ux = ie[0] * px + ie[4] * py + ie[8] * pz + ie[12] - c.c[0], uy = ie[1] * px + ie[5] * py + ie[9] * pz + ie[13] - c.c[1], uz = ie[2] * px + ie[6] * py + ie[10] * pz + ie[14] - c.c[2];
            const qx = ux / c.r[0], qy = uy / c.r[1], qz = uz / c.r[2], q2 = qx * qx + qy * qy + qz * qz;
            if (q2 < 1 && q2 > 1e-12) {
              const m = 1 / Math.sqrt(q2), nx = c.c[0] + qx * m * c.r[0], ny = c.c[1] + qy * m * c.r[1], nz = c.c[2] + qz * m * c.r[2];
              px = me[0] * nx + me[4] * ny + me[8] * nz + me[12]; py = me[1] * nx + me[5] * ny + me[9] * nz + me[13]; pz = me[2] * nx + me[6] * ny + me[10] * nz + me[14]; hit = true;
            }
          }
          if (!hit) break; // nothing touched: no second pass needed
          if (pass === 0) { // keep the length after a push, then collide once more
            const ex = px - P[j0], ey = py - P[j0 + 1], ez = pz - P[j0 + 2], g = rl / (Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-9);
            px = P[j0] + ex * g; py = P[j0 + 1] + ey * g; pz = P[j0 + 2] + ez * g;
          }
        }
        if (hit) { // the push adds no speed, and friction slows sliding over skin
          const kx = px - cx0, ky = py - cy0, kz = pz - cz0;
          Q[j] += kx + (px - kx - Q[j]) * 0.35; Q[j + 1] += ky + (py - ky - Q[j + 1]) * 0.35; Q[j + 2] += kz + (pz - kz - Q[j + 2]) * 0.35;
        }
        P[j] = px; P[j + 1] = py; P[j + 2] = pz;
      }
    }
    this.init = true;
  }
  restMask(cols) {
    const e = this.bone.matrixWorld.elements, N = this.N, R = this.rest, m = new Uint32Array(this.ng * N);
    for (let s = 0; s < this.ng; s++) for (let i = 1; i < N; i++) {
      const k = (s * N + i) * 3, rx = R[k], ry = R[k + 1], rz = R[k + 2];
      const px = e[0] * rx + e[4] * ry + e[8] * rz + e[12], py = e[1] * rx + e[5] * ry + e[9] * rz + e[13], pz = e[2] * rx + e[6] * ry + e[10] * rz + e[14];
      let bits = 0;
      cols.forEach((c, ci) => {
        let inside;
        if (c.a) {
          const bx = c.b[0] - c.a[0], by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2], qx = px - c.a[0], qy = py - c.a[1], qz = pz - c.a[2];
          const t = Math.min(1, Math.max(0, (qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz)));
          inside = Math.hypot(qx - bx * t, qy - by * t, qz - bz * t) < c.r;
        } else {
          const ie = c.ie, lx = (ie[0] * px + ie[4] * py + ie[8] * pz + ie[12] - c.c[0]) / c.r[0], ly = (ie[1] * px + ie[5] * py + ie[9] * pz + ie[13] - c.c[1]) / c.r[1], lz = (ie[2] * px + ie[6] * py + ie[10] * pz + ie[14] - c.c[2]) / c.r[2];
          inside = lx * lx + ly * ly + lz * lz < 1;
        }
        if (inside) bits |= 1 << ci;
      });
      m[s * N + i] = bits;
    }
    return m;
  }
  // followers ride on their guide: their own rest shape carried by the head, plus the guide's swing
  follow() {
    const e = this.bone.matrixWorld.elements, N = this.N, P = this.P, Rr = this.rest, gOf = this.gOf;
    for (let s = this.ng; s < this.cnt; s++) {
      const b = s * N * 3, gb = gOf[s] * N * 3;
      for (let i = 0; i < N; i++) {
        const j = b + i * 3, rx = Rr[j], ry = Rr[j + 1], rz = Rr[j + 2], g = gb + i * 3, gx = Rr[g], gy = Rr[g + 1], gz = Rr[g + 2];
        const ox = P[g] - (e[0] * gx + e[4] * gy + e[8] * gz + e[12]), oy = P[g + 1] - (e[1] * gx + e[5] * gy + e[9] * gz + e[13]), oz = P[g + 2] - (e[2] * gx + e[6] * gy + e[10] * gz + e[14]);
        const w = i / (N - 1);
        P[j] = e[0] * rx + e[4] * ry + e[8] * rz + e[12] + ox * w; P[j + 1] = e[1] * rx + e[5] * ry + e[9] * rz + e[13] + oy * w; P[j + 2] = e[2] * rx + e[6] * ry + e[10] * rz + e[14] + oz * w;
      }
    }
  }
  draw(L, H, base) {
    const N = this.N, P = this.P, pos = this.pos, tan = this.tan;
    this.mat.uniforms.uColor.value.copy(this.color || base);
    for (let s = 0; s < this.cnt; s++) {
      for (let i = 0; i < N; i++) {
        const j = (s * N + i) * 3, a = i ? j - 3 : j, b = i ? j : j + 3, o = j * 2;
        const tx = P[b] - P[a], ty = P[b + 1] - P[a + 1], tz = P[b + 2] - P[a + 2];
        pos[o] = pos[o + 3] = P[j]; pos[o + 1] = pos[o + 4] = P[j + 1]; pos[o + 2] = pos[o + 5] = P[j + 2];
        tan[o] = tan[o + 3] = tx; tan[o + 1] = tan[o + 4] = ty; tan[o + 2] = tan[o + 5] = tz;
      }
    }
    this.line.geometry.attributes.position.needsUpdate = true;
    this.line.geometry.attributes.aTan.needsUpdate = true;
  }
  dispose() { hairRoot.remove(this.line); this.line.geometry.dispose(); this.mat.dispose(); }
}

function groupToBone(g, b) { return g === 'body' ? inv(boneX(b)) : null; }
function buildStrands() {
  for (const s of strands) s.dispose();
  strands = [];
  for (const g in cache) cache[g].hairW = null;
  for (const [k, id] of [['L', 1], ['R', 2]]) {
    const F = eyeFrame(k), la = {id: 5000 + id, type: 'lash', bone: 'head'};
    strands.push(new Strands(la, A.growStrands('lash', A.lashRoots(F, id * 31 + 7), F.s, false, 1, id * 53 + 1)));
  }
  for (const a of S.att) {
    const L = A.LIB[a.type];
    if (!L || L.kind !== 'strand' || !act[a.bone]) continue;
    const g = 'body', ce = cache[g];
    if (!ce) continue;
    const b = a.bone === 'head' ? HV : SK[a.bone], F = A.attFrame(a.type === 'brow' ? {...a, p: [a.p[0] * (1.04 + 0.04 * S.p.eyeGap), a.p[1] - 0.012 + 0.008 * S.p.browY + 0.004 * S.p.foreH, a.p[2] - 0.003]} : a, b, null), Fi = inv(F), toB = groupToBone(g, b), region = A.strandRegion(a.type === 'brow' ? {...a, bs: S.p.browStyle, bt: S.p.browThick, bl: S.p.browLen, bh: S.p.browArch} : a), spec = A.STRANDS[a.type];
    const pos = ce.m.pos, nor = ce.m.nor, idx = ce.m.idx, nv = pos.length / 3;
    const local = new Float32Array(nv * 3), wv = new Float32Array(nv);
    for (let v = 0; v < nv; v++) {
      let p = [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]];
      if (toB) p = ap(toB, p);
      local[3 * v] = p[0]; local[3 * v + 1] = p[1]; local[3 * v + 2] = p[2];
      wv[v] = region(mul(p, 1 / b.u), ap(Fi, p));
    }
    // darken the skin under the hair so no bare scalp shows between strands
    ce.hairW ??= new Float32Array(nv);
    for (let v = 0; v < nv; v++) ce.hairW[v] = Math.max(ce.hairW[v], wv[v] * spec.scalpTint);
    // area-weighted random roots on triangles inside the region
    const tris = [], cum = [];
    let tot = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      if ((wv[i0] + wv[i1] + wv[i2]) / 3 < 0.5) continue;
      const ax = local[3 * i1] - local[3 * i0], ay = local[3 * i1 + 1] - local[3 * i0 + 1], az = local[3 * i1 + 2] - local[3 * i0 + 2];
      const bx = local[3 * i2] - local[3 * i0], by = local[3 * i2 + 1] - local[3 * i0 + 1], bz = local[3 * i2 + 2] - local[3 * i0 + 2];
      tot += 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
      tris.push(t); cum.push(tot);
    }
    if (!tris.length) continue;
    const R = rng(a.id * 131 + 17), count = Math.round(spec.count * (a.amt ?? 1) * (a.type === 'brow' ? S.p.browThick * S.p.browLen * S.p.browDens : 1) * (PERF.on && a.type !== 'brow' && a.type !== 'lash' ? 0.5 : 1)), roots = [];
    const bUp = (A.BROWS[S.p.browStyle] || A.BROWS.natural).up;
    for (let i = 0; i < count; i++) {
      const r = R() * tot; let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
      const t = tris[lo], i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      let u = R(), w = R(); if (u + w > 1) { u = 1 - u; w = 1 - w; }
      const c0 = 1 - u - w, P = [0, 1, 2].map(k => local[3 * i0 + k] * c0 + local[3 * i1 + k] * u + local[3 * i2 + k] * w);
      let n = [0, 1, 2].map(k => nor[3 * i0 + k] * c0 + nor[3 * i1 + k] * u + nor[3 * i2 + k] * w);
      if (toB) n = rotT(b.R, n);
      roots.push(a.type === 'brow' ? {p: P, n: norm(n), f: norm([Math.sign(P[0]) || 1, bUp, -0.05])} : {p: P, n: norm(n)});
    }
    const data = A.growStrands(a.type, roots, b.u * (L.scalp || L.face ? 1 : F.s / b.u), a.bone === 'head', a.len ?? 1, a.id * 977 + 5, b === HV ? HCOLL : null);
    if (b === HV) for (let i = 0; i < data.rest.length; i += 3) { data.rest[i] += HOFF[0]; data.rest[i + 1] += HOFF[1]; data.rest[i + 2] += HOFF[2]; }
    const st = new Strands(a, data);
    st.collide = !!spec.collide;
    if (a.type === 'brow') st.mat.uniforms.uShade.value = (spec.shade ?? 1) * S.p.browDark;
    strands.push(st);
  }
  hairWorkerInit();
}
// ---------------- cloth: skirts ----------------
// A skirt is simulated fabric (cloth.js), not paint: its waistband rides the hips and the rest swings, drapes
// and is pushed out by her legs. It is rebuilt from the body whenever her shape or the skirt changes.
const LIMB_R = {}; // per limb bone: [radius near its start, radius near its end], measured from the mesh
function measureLimbs(pos) {
  const dom = cache.body.info.dom, nb = MH.nBody;
  for (const n of ['thigh_L', 'shin_L', 'thigh_R', 'shin_R', 'upperArm_L', 'forearm_L', 'upperArm_R', 'forearm_R']) {
    const bi = A.BONES.indexOf(n), a = SK[n].t, ch = n.startsWith('thigh') ? 'shin' : n.startsWith('shin') ? 'foot' : n.startsWith('upperArm') ? 'forearm' : 'hand';
    const b = SK[ch + n.slice(n.indexOf('_'))].t, d = sub(b, a), dd = dot(d, d), near = [], far = [];
    for (let v = 0; v < nb; v++) {
      if (dom[v] !== bi) continue;
      const p = [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]], q = sub(p, a), t = Math.min(1, Math.max(0, dot(q, d) / dd)), r = len(sub(q, mul(d, t)));
      if (t < 0.35) near.push(r); else if (t > 0.65) far.push(r);
    }
    const pc = x => { x.sort((m, k) => m - k); return x.length ? x[Math.floor(x.length * 0.95)] : 0.04; };
    LIMB_R[n] = [pc(near), pc(far)];
  }
  // hair rests on her real shoulders and bust: a capsule along each shoulder top (neck base to shoulder joint) with
  // its thickness measured from the mesh, and ellipsoids around the breasts
  const ch = A.BONES.indexOf('chest'), nk = A.BONES.indexOf('neck'), brW = cache.body.info.brW;
  for (const sd of ['L', 'R']) {
    const a = SK.neck.t, b = SK['upperArm_' + sd].t, d = sub(b, a), dd = dot(d, d), rs = [];
    for (let v = 0; v < nb; v++) {
      if (dom[v] !== ch && dom[v] !== nk && dom[v] !== A.BONES.indexOf('upperArm_' + sd)) continue;
      const q = sub([pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]], a), t = dot(q, d) / dd;
      if (t < 0.15 || t > 1) continue;
      const r = len(sub(q, mul(d, t)));
      if (r < 0.14 && q[1] - d[1] * t > -0.02) rs.push(r); // the upper half: what hair actually lies on
    }
    rs.sort((x, y) => x - y);
    LIMB_R['shoulder_' + sd] = rs.length ? rs[Math.floor(rs.length * 0.9)] : 0.05;
    // the ends in the chest's frame, so the shoulder line rides the chest and not the arm when she raises it
    const ci = restInv('chest');
    SH_LOCAL[sd] = [new THREE.Vector3(...a).applyMatrix4(ci), new THREE.Vector3(...b).applyMatrix4(ci)];
  }
  // long hair also lies on her back, waist and hips instead of sinking into them
  const abI = A.BONES.indexOf('abdomen'), pvI = A.BONES.indexOf('pelvis');
  HAIR_ELL = [ellAround('breast_L', v => brW[v] > 0.5 && pos[3 * v] > 0, 1.06), ellAround('breast_R', v => brW[v] > 0.5 && pos[3 * v] < 0, 1.06),
    ellAround('abdomen', v => dom[v] === abI, 1.04), ellAround('pelvis', v => dom[v] === pvI && brW[v] < 0.5, 1.03)].filter(Boolean);
}
let HAIR_ELL = [];
const SH_LOCAL = {};
// Garments simulated as fabric: skirts hang from the hips, tops from the bust line down (above the bust a top is
// painted on the skin, where real fabric clings anyway). Each is a tube of cloth (cloth.js) pinned to one bone.
// skirts: length as a fraction of hip to ankle, how much the hem flares, and how loose the fabric sits
function restInv(b) { return new THREE.Matrix4().compose(RP[b], RQ[b], _one).invert(); }
// an ellipsoid around the vertices picked by test(), in the frame of bone b at rest
function ellAround(b, test, grow) {
  const pos = cache.body.m.pos, nb = MH.nBody, inv = restInv(b), v3 = new THREE.Vector3(), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  let any = false;
  for (let v = 0; v < nb; v++) {
    if (!test(v)) continue;
    any = true; v3.set(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]).applyMatrix4(inv);
    for (let k = 0; k < 3; k++) { const x = v3.getComponent(k); if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  }
  return any ? {bone: b, c: [0, 1, 2].map(k => (lo[k] + hi[k]) / 2), r: [0, 1, 2].map(k => (hi[k] - lo[k]) / 2 * grow + 0.005)} : null;
}
// thin ellipsoid slices stacked along bone b's y axis, each as wide as the body at its own height,
// so the fabric follows the waist in and the hips out instead of ballooning around one big ellipsoid
function hairBounds(cols) {
  for (const c of cols) {
    if (c.a) { const bx = (c.a[0] + c.b[0]) / 2, by = (c.a[1] + c.b[1]) / 2, bz = (c.a[2] + c.b[2]) / 2, R = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]) / 2 + c.r;
      c.bx = bx; c.by = by; c.bz = bz; c.bR2 = (R * 1.05 + 0.01) ** 2; continue; }
    const me = c.me, x = c.c[0], y = c.c[1], z = c.c[2], sc = Math.cbrt(Math.abs(me[0] * (me[5] * me[10] - me[6] * me[9]) - me[4] * (me[1] * me[10] - me[2] * me[9]) + me[8] * (me[1] * me[6] - me[2] * me[5]))) || 1;
    c.bx = me[0] * x + me[4] * y + me[8] * z + me[12]; c.by = me[1] * x + me[5] * y + me[9] * z + me[13]; c.bz = me[2] * x + me[6] * y + me[10] * z + me[14];
    c.bR2 = (Math.max(c.r[0], c.r[1], c.r[2]) * sc * 1.1 + 0.01) ** 2;
  }
  return cols;
}
function hairColliders() {
  const out = [];
  const addC = (bn, list, u) => {
    if (!act[bn]) return;
    const bo = bonesObj[bn], me = bo.matrixWorld.elements, ie = new THREE.Matrix4().copy(bo.matrixWorld).invert().elements;
    for (const c of list) out.push({me, ie, c: mul(c.c, u), r: mul(c.r, u * 1.04)});
  };
  addC('head', (HCOLL || A.HEAD_COLL.map(c => ({c: mul(c.c, HV.u), r: mul(c.r, HV.u)}))).map(c => ({c: add(c.c, HOFF), r: c.r})), 1);
  addC('chest', A.chestColl({shoulders: 1 + 0.12 * (S.p.shoulders ?? 0)}), SK.chest.u);
  // long hair falls over the shoulders and arms instead of through them
  for (const sd of ['L', 'R']) {
    const r = LIMB_R['shoulder_' + sd]; if (!r || !act['upperArm_' + sd]) continue;
    if (!SH_LOCAL[sd]) continue;
    const cm = bonesObj.chest.matrixWorld;
    out.push({a: SH_LOCAL[sd][0].clone().applyMatrix4(cm).toArray(), b: SH_LOCAL[sd][1].clone().applyMatrix4(cm).toArray(), r: r + 0.005});
  }
  // upper arms and forearms, so hair falls over them as she lifts or crosses her arms
  const wp = n => { const m = bonesObj[n].matrixWorld.elements; return [m[12], m[13], m[14]]; }, u = SK.pelvis.u;
  for (const sd of ['L', 'R']) {
    if (!act['upperArm_' + sd]) continue;
    out.push({a: wp('upperArm_' + sd), b: wp('forearm_' + sd), r: 0.045 * u});
    out.push({a: wp('forearm_' + sd), b: wp('hand_' + sd), r: 0.034 * u});
  }
  for (const el of HAIR_ELL) {
    const bo = bonesObj[el.bone]; if (!bo) continue;
    out.push({me: bo.matrixWorld.elements, ie: new THREE.Matrix4().copy(bo.matrixWorld).invert().elements, c: el.c, r: el.r});
  }
  return out;
}

function paint() {
  const sk = new THREE.Color(S.p.skin), hr = new THREE.Color(S.p.hair);
  matSk.color.copy(sk); matRg.color.copy(sk); matHF.color.copy(sk); U.uCloth.value.set(S.p.cloth); U.uC1.value.set(S.p.topCol); U.uC2.value.set(S.p.botCol);
  U.uWear.value.set(A.wearId('base', S.p.base), A.wearId('top', S.p.top), A.wearId('bottom', S.p.bottom));
  U.uKeep.value = S.p.baseUnder === 'show' ? 1 : 0; applySkin();
  const rr = [0.6 * hr.r / Math.max(sk.r, 1e-3), 0.6 * hr.g / Math.max(sk.g, 1e-3), 0.6 * hr.b / Math.max(sk.b, 1e-3)].map(v => Math.min(v, 4));
  for (const g in cache) {
    const ce = cache[g], col = ce.geo.attributes.color.array, t = ce.info.tint, hw = ce.hairW, n = col.length / 3;
    for (let v = 0; v < n; v++) {
      const w = hw ? hw[v] : 0;
      for (let k = 0; k < 3; k++) col[3 * v + k] = t[3 * v + k] * (1 - w) + rr[k] * w;
    }
    if (g === 'body') applyMakeup(col, sk);
    ce.geo.attributes.color.needsUpdate = true;
    const ha = ce.geo.attributes.hw.array;
    for (let v = 0; v < n; v++) ha[v] = hw ? Math.min(1, hw[v] * 1.1) : 0;
    ce.geo.attributes.hw.needsUpdate = true;
  }
}

// ---------------- pose & motion ----------------
// Each motion gives joint rotations about the body's rest axes (x: left, y: up, z: forward), blended by weight.
// Signs: +x pitches a part's far end backward (knee bend, head nod forward for the head and chest).
const TAU = Math.PI * 2;
const MOTIONS = {
  still: () => null,
  idle(t) {
    const br = Math.sin(t * TAU / 4.4), sw = Math.sin(t * 0.55), yw = Math.sin(t * 0.31);
    return {br, off: [0.012 * sw, 0, 0], r: {
      pelvis: [0, 0.03 * yw, 0.028 * sw], abdomen: [0.012 * br, 0, -0.014 * sw], chest: [-0.03 * br, -0.025 * yw, -0.016 * sw], neck: [0.015 * br, 0, 0],
      head: [0.03 + 0.05 * Math.sin(t * 0.37), 0.28 * Math.sin(t * 0.21) * Math.sin(t * 0.13 + 1), 0.05 * Math.sin(t * 0.29)],
      thigh_L: [0, 0, -0.028 * sw], thigh_R: [0, 0, -0.028 * sw], shin_L: [0.05 * (1 - sw), 0, 0], shin_R: [0.05 * (1 + sw), 0, 0],
      foot_L: [-0.025 * (1 - sw), 0, 0], foot_R: [-0.025 * (1 + sw), 0, 0],
      upperArm_L: [0.03 * Math.sin(t * 0.4), 0, 0.02 * br], upperArm_R: [0.03 * Math.sin(t * 0.4 + 1), 0, -0.02 * br],
      forearm_L: [-0.14, 0, 0], forearm_R: [-0.14, 0, 0], hand_L: [-0.05, 0, 0], hand_R: [-0.05, 0, 0]}};
  },
  walk(t) {
    const f = t * TAU * 0.9, s = Math.sin(f), c = Math.cos(f), br = Math.sin(t * TAU / 3);
    const knL = 0.08 + 0.75 * Math.max(0, c) ** 1.5, knR = 0.08 + 0.75 * Math.max(0, -c) ** 1.5;
    return {br: br * 0.6, off: [-0.018 * c, 0, 0], r: {
      pelvis: [0.03, -0.09 * s, -0.045 * c], abdomen: [0, 0.05 * s, 0.02 * c], chest: [-0.02, 0.1 * s, 0.025 * c], neck: [0, -0.03 * s, 0], head: [0.02, -0.03 * s, 0],
      thigh_L: [-0.42 * s, 0, 0.045 * c], thigh_R: [0.42 * s, 0, 0.045 * c],
      shin_L: [knL, 0, 0], shin_R: [knR, 0, 0], foot_L: [-0.6 * knL - 0.16 * s + 0.05, 0, 0], foot_R: [-0.6 * knR + 0.16 * s + 0.05, 0, 0],
      upperArm_L: [0.32 * s, 0, 0.05], upperArm_R: [-0.32 * s, 0, -0.05],
      forearm_L: [-0.2 - 0.22 * Math.max(0, -s), 0, 0], forearm_R: [-0.2 - 0.22 * Math.max(0, s), 0, 0], hand_L: [-0.08, 0, 0], hand_R: [-0.08, 0, 0]}};
  },
  run(t) {
    // jog: longer stride, knees driven high, elbows bent near 90 degrees, a short flight between footfalls
    const f = t * TAU * 1.35, s = Math.sin(f), c = Math.cos(f), fl = Math.max(0, Math.abs(s) - 0.35) / 0.65;
    const knL = 0.25 + 1.35 * Math.max(0, c) ** 1.2, knR = 0.25 + 1.35 * Math.max(0, -c) ** 1.2;
    return {br: Math.sin(t * TAU * 0.7) * 0.8, off: [-0.012 * c, 0, 0], air: 0.035 * fl * fl, r: {
      pelvis: [0.12, -0.12 * s, -0.05 * c], abdomen: [0.04, 0.07 * s, 0.02 * c], chest: [0.06, 0.16 * s, 0.03 * c], neck: [-0.06, -0.05 * s, 0], head: [-0.06, -0.06 * s, 0],
      thigh_L: [-0.72 * s - 0.18, 0, 0.03], thigh_R: [0.72 * s - 0.18, 0, -0.03],
      shin_L: [knL, 0, 0], shin_R: [knR, 0, 0], foot_L: [-0.45 * knL - 0.25 * s + 0.2, 0, 0], foot_R: [-0.45 * knR + 0.25 * s + 0.2, 0, 0],
      upperArm_L: [0.65 * s, 0, 0.12], upperArm_R: [-0.65 * s, 0, -0.12],
      forearm_L: [-1.35 - 0.2 * s, 0, 0], forearm_R: [-1.35 + 0.2 * s, 0, 0], hand_L: [-0.15, 0, 0], hand_R: [-0.15, 0, 0]}};
  },
  jump(t) {
    // crouch, launch, hang in the air, land and absorb: a 1.4 s cycle
    const ph = (t / 1.4) % 1, air = ph > 0.3 && ph < 0.62 ? Math.sin((ph - 0.3) / 0.32 * Math.PI) : 0;
    const crouch = ph < 0.3 ? Math.sin(ph / 0.3 * Math.PI * 0.5) ** 2 * (ph < 0.25 ? 1 : (0.3 - ph) / 0.05) : ph > 0.62 && ph < 0.85 ? Math.sin((ph - 0.62) / 0.23 * Math.PI) * 0.8 : 0;
    const reach = air;
    return {br: 0, off: [0, 0, 0], air: 0.22 * air, r: {
      pelvis: [0.14 * crouch, 0, 0], chest: [0.08 * crouch - 0.05 * reach, 0, 0], head: [-0.14 * crouch + 0.05 * reach, 0, 0],
      thigh_L: [-0.7 * crouch - 0.12 * reach, 0, 0.04], thigh_R: [-0.7 * crouch - 0.12 * reach, 0, -0.04],
      shin_L: [1.3 * crouch + 0.25 * reach, 0, 0], shin_R: [1.3 * crouch + 0.25 * reach, 0, 0],
      foot_L: [-0.6 * crouch + 0.5 * reach, 0, 0], foot_R: [-0.6 * crouch + 0.5 * reach, 0, 0],
      upperArm_L: [0.5 * crouch - 2.2 * reach, 0, 0.1 + 0.15 * reach], upperArm_R: [0.5 * crouch - 2.2 * reach, 0, -0.1 - 0.15 * reach],
      forearm_L: [-0.3 - 0.2 * crouch, 0, 0], forearm_R: [-0.3 - 0.2 * crouch, 0, 0]}};
  },
  sit(t) {
    // seated on a bench: thighs level, shins down, forearms resting on the thighs, breathing and looking about
    const br = Math.sin(t * TAU / 4.4);
    return {br, off: [0, 0, 0], r: {abdomen: [0.04, 0, 0], chest: [0.02 * br, 0, 0], head: [0.04 + 0.04 * Math.sin(t * 0.4), 0.25 * Math.sin(t * 0.23), 0],
      thigh_L: [-1.5, 0, 0.1], thigh_R: [-1.5, 0, -0.1], shin_L: [1.45, 0, 0], shin_R: [1.45, 0, 0],
      upperArm_L: [-0.3, 0, 0.14], upperArm_R: [-0.3, 0, -0.14], forearm_L: [-0.95, 0, 0], forearm_R: [-0.95, 0, 0]}};
  },
  turn(t) {
    // a slow turntable: she turns on the spot, breathing and shifting her weight, so a design can be seen all round
    const br = Math.sin(t * TAU / 4.4), sw = Math.sin(t * 0.7), a = t * TAU / 14;
    return {br, off: [0.01 * sw, 0, 0], yaw: Math.atan2(Math.sin(a), Math.cos(a)), r: {
      pelvis: [0, 0, 0.02 * sw], chest: [-0.02 * br, 0, -0.012 * sw], head: [0.03, 0.08 * Math.sin(t * 0.4), 0.03 * sw],
      thigh_L: [0, 0, -0.02 * sw], thigh_R: [0, 0, -0.02 * sw], shin_L: [0.04 * (1 - sw), 0, 0], shin_R: [0.04 * (1 + sw), 0, 0],
      upperArm_L: [0.02, 0, 0.03 * br], upperArm_R: [0.02, 0, -0.03 * br], forearm_L: [-0.15, 0, 0], forearm_R: [-0.15, 0, 0]}};
  },
  pose(t) {
    // model poses: three looks held for a few seconds each, gliding from one to the next
    const P = [
      // hand on hip, weight on one leg, head tilted
      {off: [0.035, 0, 0], r: {pelvis: [0, -0.12, 0.09], abdomen: [0, 0.04, -0.05], chest: [-0.04, 0.08, -0.06], neck: [0, 0.05, 0.05], head: [0.04, 0.16, 0.1],
        thigh_L: [0, 0, -0.06], thigh_R: [-0.14, -0.2, -0.02], shin_R: [0.32, 0, 0], foot_R: [-0.12, 0, 0],
        upperArm_L: [0.05, 0, 0.12], upperArm_R: [0.75, 0, -0.55], forearm_L: [-0.12, 0, 0], forearm_R: [-2.0, 1.1, 0], hand_R: [0.2, 0, -0.3]}},
      // both hands on the hips, chest lifted, a look over the shoulder
      {off: [-0.02, 0, 0], r: {pelvis: [0.03, 0.22, -0.05], abdomen: [0, -0.1, 0.03], chest: [-0.08, -0.16, 0.03], neck: [0, -0.22, 0], head: [0.06, -0.38, -0.05],
        thigh_L: [-0.08, 0.15, 0.02], thigh_R: [0, 0, 0.04], shin_L: [0.22, 0, 0], foot_L: [-0.1, 0, 0],
        upperArm_L: [0.75, 0, 0.55], upperArm_R: [0.75, 0, -0.55], forearm_L: [-2.0, -1.1, 0], forearm_R: [-2.0, 1.1, 0], hand_L: [0.2, 0, 0.3], hand_R: [0.2, 0, -0.3]}},
      // one arm raised to the back of the head, hip pushed out the other way
      {off: [-0.035, 0, 0], r: {pelvis: [0, 0.1, -0.1], abdomen: [0, -0.03, 0.06], chest: [-0.06, -0.05, 0.08], neck: [0, 0, -0.04], head: [-0.02, -0.12, -0.1],
        thigh_L: [-0.12, 0.18, 0.02], thigh_R: [0, 0, 0.06], shin_L: [0.3, 0, 0], foot_L: [-0.12, 0, 0],
        upperArm_L: [-0.6, 0, 2.3], upperArm_R: [0.05, 0, -0.1], forearm_L: [-2.0, 0, 0], forearm_R: [-0.2, 0, 0], hand_L: [0.2, 0, 0]}}];
    const D = 3.2, k = t / D, i = Math.floor(k) % 3, f = k - Math.floor(k), e = f < 0.7 ? 0 : (x => x * x * (3 - 2 * x))((f - 0.7) / 0.3);
    const A0 = P[i], A1 = P[(i + 1) % 3], br = Math.sin(t * TAU / 4.4), r = {};
    for (const n of new Set([...Object.keys(A0.r), ...Object.keys(A1.r)])) { const a = A0.r[n] || [0, 0, 0], b = A1.r[n] || [0, 0, 0]; r[n] = [0, 1, 2].map(j => a[j] + (b[j] - a[j]) * e); }
    r.chest = [(r.chest?.[0] ?? 0) - 0.02 * br, r.chest?.[1] ?? 0, r.chest?.[2] ?? 0];
    return {br, off: [0, 1, 2].map(j => A0.off[j] + (A1.off[j] - A0.off[j]) * e), r};
  },
  sway(t) {
    // slow hip sway from side to side, as if to music, arms loose
    const b = t * TAU * 0.45, s = Math.sin(b), c = Math.cos(b), br = Math.sin(t * TAU / 4);
    return {br: 0.6 * br, off: [0.04 * s, 0, 0], r: {
      pelvis: [0.02, 0.06 * c, 0.15 * s], abdomen: [0, -0.03 * c, -0.09 * s], chest: [-0.02, -0.04 * c, -0.07 * s], neck: [0, 0, -0.02 * s], head: [0.03, 0.1 * Math.sin(b * 0.5), 0.06 * s],
      thigh_L: [-0.05 * Math.max(0, -s), 0, -0.11 * s], thigh_R: [-0.05 * Math.max(0, s), 0, -0.11 * s],
      shin_L: [0.04 + 0.2 * Math.max(0, -s), 0, 0], shin_R: [0.04 + 0.2 * Math.max(0, s), 0, 0], foot_L: [-0.1 * Math.max(0, -s), 0, 0.1 * s], foot_R: [-0.1 * Math.max(0, s), 0, 0.1 * s],
      upperArm_L: [0.08 * c, 0, 0.12 + 0.06 * s], upperArm_R: [-0.08 * c, 0, -0.12 + 0.06 * s], forearm_L: [-0.35 - 0.1 * s, 0, 0], forearm_R: [-0.35 + 0.1 * s, 0, 0]}};
  },
  hula(t) {
    // hip circles: the hips trace a circle while the shoulders stay quiet, hands resting on the hips
    const b = t * TAU * 0.7, s = Math.sin(b), c = Math.cos(b);
    return {br: 0, off: [0.035 * s, 0, 0.025 * c], r: {
      pelvis: [0.08 * c, 0, 0.13 * s], abdomen: [-0.05 * c, 0, -0.08 * s], chest: [-0.03 * c, 0, -0.05 * s], head: [0.02, 0, -0.02 * s],
      thigh_L: [-0.08 * c, 0, -0.12 * s], thigh_R: [-0.08 * c, 0, -0.12 * s], shin_L: [0.12 + 0.08 * c, 0, 0], shin_R: [0.12 + 0.08 * c, 0, 0],
      foot_L: [-0.06 - 0.04 * c, 0, 0.12 * s], foot_R: [-0.06 - 0.04 * c, 0, 0.12 * s],
      upperArm_L: [0.75, 0, 0.55], upperArm_R: [0.75, 0, -0.55], forearm_L: [-2.0, -1.1, 0], forearm_R: [-2.0, 1.1, 0], hand_L: [0.2, 0, 0.3], hand_R: [0.2, 0, -0.3]}};
  },
  cheer(t) {
    // cheer: a small jump with arms flung up in a V, landing soft
    const ph = (t / 1.2) % 1, crouch = ph < 0.3 ? Math.sin(ph / 0.3 * Math.PI) * 0.7 : ph > 0.7 ? Math.sin((ph - 0.7) / 0.3 * Math.PI) * 0.6 : 0;
    const air = ph > 0.3 && ph < 0.7 ? Math.sin((ph - 0.3) / 0.4 * Math.PI) : 0, arms = Math.min(1, Math.max(0, (ph - 0.2) / 0.15)) * (ph < 0.8 ? 1 : 1 - (ph - 0.8) / 0.2);
    return {br: 0, off: [0, 0, 0], air: 0.12 * air, r: {
      pelvis: [0.12 * crouch, 0, 0], chest: [0.06 * crouch - 0.08 * air, 0, 0], head: [-0.12 * crouch - 0.08 * air, 0, 0],
      thigh_L: [-0.55 * crouch - 0.15 * air, 0, 0.06], thigh_R: [-0.55 * crouch - 0.15 * air, 0, -0.06], shin_L: [1.0 * crouch + 0.5 * air, 0, 0], shin_R: [1.0 * crouch + 0.5 * air, 0, 0],
      foot_L: [-0.45 * crouch + 0.45 * air, 0, 0], foot_R: [-0.45 * crouch + 0.45 * air, 0, 0],
      upperArm_L: [-0.6 * arms + 0.3 * crouch, 0, 0.15 + 2.3 * arms], upperArm_R: [-0.6 * arms + 0.3 * crouch, 0, -0.15 - 2.3 * arms],
      forearm_L: [-0.2, 0, 0], forearm_R: [-0.2, 0, 0], hand_L: [0, 0, 0.2 * arms], hand_R: [0, 0, -0.2 * arms]}};
  },
};
// ---- dances and more fitness moves. flat() keeps a foot level on the floor: its pitch cancels the pelvis, thigh and knee above it.
const s3 = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const flat = (pv, th, sh) => -(pv + th + sh);
// Transformations: original power-ups in one shape. She gathers power, curled and trembling; releases it in her own
// pose as her hair lifts and changes colour and the aura bursts; then holds that form, floating, until another motion.
const TRANS = {
  ascend: {name: 'Golden ascension', hair: '#ffd04a', fx: '#ffe070', aura: '#ffc22e', glow: 1.1, lift: 1, pose: 'roar', flick: 0},
  inferno: {name: 'Crimson inferno', hair: '#ff4a1c', fx: '#ffb347', aura: '#ff5a1f', glow: 1.0, lift: 0.9, pose: 'flame', flick: 0.5},
  frost: {name: 'Frost empress', hair: '#e8f6ff', fx: '#c8f0ff', aura: '#7fd4ff', glow: 0.8, lift: 0.45, pose: 'spread', flick: 0, calm: 1},
  shadow: {name: 'Shadow form', hair: '#3a1450', fx: '#b070ff', aura: '#7a2cff', glow: 0.35, lift: 0.7, pose: 'claw', flick: 0.15},
  storm: {name: 'Storm goddess', hair: '#dff0ff', fx: '#bfe6ff', aura: '#58b4ff', glow: 1.0, lift: 0.85, pose: 'raise', flick: 1},
  celestial: {name: 'Celestial radiance', hair: '#fff3d6', fx: '#fffbe8', aura: '#ffe6a8', glow: 1.3, lift: 0.6, pose: 'spread', flick: 0, calm: 1, rise: 0.25},
  ascend2: {name: 'Golden ascension II', hair: '#ffd84f', fx: '#fff1a0', aura: '#ffcc33', glow: 1.35, lift: 1.25, pose: 'roar', flick: 0.8, zap: 1},
  emerald: {name: 'Emerald fury', hair: '#7dff6a', fx: '#c8ffb0', aura: '#3ee05a', glow: 1.1, lift: 1.1, pose: 'roar', flick: 0.4},
  azure: {name: 'Azure tide', hair: '#5ac8ff', fx: '#bfeaff', aura: '#2f9cff', glow: 1.0, lift: 0.7, pose: 'spread', flick: 0, calm: 1},
  rose: {name: 'Rose blaze', hair: '#ff6fb1', fx: '#ffc2dc', aura: '#ff4f9a', glow: 1.0, lift: 0.85, pose: 'flame', flick: 0.5},
  solar: {name: 'Solar flare', hair: '#fffbe0', fx: '#ffffff', aura: '#fff1b0', glow: 1.7, lift: 1.0, pose: 'raise', flick: 0.25, rise: 0.15},
  // full-body transformations: skin colour, glowing markings (pattern), and horns that grow in
  demoness: {name: 'Infernal form', hair: '#1a0806', fx: '#ffb040', aura: '#ff3a10', glow: 0.25, lift: 0.8, pose: 'claw', flick: 0.5,
    body: {skin: '#a52a22', k: 0.85, mark: '#ffa030', mk: 1.6, pat: 1}, horns: 'demon', hornCol: '#1b1210'},
  glacier: {name: 'Glacier form', hair: '#f2fbff', fx: '#d8f6ff', aura: '#8fe0ff', glow: 0.9, lift: 0.5, pose: 'spread', calm: 1,
    body: {skin: '#b8dcef', k: 0.8, mark: '#9ff0ff', mk: 1.1, pat: 1}, horns: 'antelope', hornCol: '#dff6ff'},
  stone: {name: 'Living stone', hair: '#2b2622', fx: '#ff8a2a', aura: '#ff6a1a', glow: 0.2, lift: 0.4, pose: 'roar', flick: 0.3,
    body: {skin: '#6e665e', k: 0.9, mark: '#ff6a1a', mk: 1.8, pat: 1}},
  golden: {name: 'Golden goddess', hair: '#ffe27a', fx: '#fff3b0', aura: '#ffc93a', glow: 1.2, lift: 0.9, pose: 'spread', calm: 1, rise: 0.15,
    body: {skin: '#e8b54a', k: 0.75, mark: '#fff2a0', mk: 1.3, pat: 3}},
  voidform: {name: 'Void walker', hair: '#2a0f40', fx: '#c88bff', aura: '#7a2cff', glow: 0.35, lift: 0.75, pose: 'claw', flick: 0.15,
    body: {skin: '#2e2448', k: 0.85, mark: '#c07bff', mk: 1.5, pat: 0}, horns: 'nubs', hornCol: '#120a1c'},
  serpent: {name: 'Jade serpent', hair: '#1f4a2c', fx: '#d0ffb0', aura: '#4fd07a', glow: 0.4, lift: 0.6, pose: 'flame', flick: 0.2,
    body: {skin: '#5f9e74', k: 0.75, mark: '#d8ffb0', mk: 0.9, pat: 2}, horns: 'dragon', hornCol: '#2a3a26'},
  cyber: {name: 'Cyber goddess', hair: '#bff6ff', fx: '#9ff4ff', aura: '#33d6ff', glow: 1.0, lift: 0.5, pose: 'raise', zap: 1, flick: 0.6,
    body: {skin: '#c6cad2', k: 0.85, mark: '#33e8ff', mk: 1.6, pat: 4}},
  cosmic: {name: 'Cosmic being', hair: '#f2eaff', fx: '#e8dcff', aura: '#9a7bff', glow: 1.1, lift: 0.7, pose: 'spread', calm: 1, rise: 0.25,
    body: {skin: '#2a2a6a', k: 0.85, mark: '#ffffff', mk: 1.2, pat: 5}},
  angelic: {name: 'Seraph', hair: '#fffaf0', fx: '#fffbe8', aura: '#fff0c0', glow: 1.4, lift: 0.5, pose: 'spread', calm: 1, rise: 0.3,
    body: {skin: '#fbefe0', k: 0.5, mark: '#ffe9a0', mk: 1.0, pat: 3}, horns: 'halo', hornCol: '#ffe9a0'},
  unicorn: {name: 'Unicorn spirit', hair: '#f8d8ff', fx: '#ffe6ff', aura: '#e8a8ff', glow: 1.1, lift: 0.6, pose: 'spread', calm: 1, rise: 0.1,
    body: {skin: '#f6e6f4', k: 0.45, mark: '#ffd0ff', mk: 0.9, pat: 5}, horns: 'unicorn', hornCol: '#fff4d8'},
  magma: {name: 'Magma titan', hair: '#ff6a10', fx: '#ffc060', aura: '#ff4a0a', glow: 0.9, lift: 1.1, pose: 'roar', flick: 0.5,
    body: {skin: '#2a1a16', k: 0.92, mark: '#ff7a18', mk: 2.0, pat: 1}, horns: 'bull', hornCol: '#1a100c'},
  crystal: {name: 'Crystal queen', hair: '#e6f2ff', fx: '#f0f8ff', aura: '#b8d8ff', glow: 1.2, lift: 0.6, pose: 'spread', calm: 1, rise: 0.2,
    body: {skin: '#cfe0f4', k: 0.7, mark: '#ffffff', mk: 1.3, pat: 2}, horns: 'crown', hornCol: '#e8f4ff'},
  valkyrie: {name: 'Thunder valkyrie', hair: '#f0f6ff', fx: '#d6ecff', aura: '#6ab8ff', glow: 1.1, lift: 1.0, pose: 'raise', zap: 1, flick: 1,
    body: {skin: '#d8dde8', k: 0.55, mark: '#7fd0ff', mk: 1.7, pat: 4}, horns: 'antelope', hornCol: '#e6eef8'},
  phoenix: {name: 'Phoenix rebirth', hair: '#ffb030', fx: '#ffe080', aura: '#ff7a1a', glow: 1.4, lift: 1.0, pose: 'spread', flick: 0.4, rise: 0.3,
    body: {skin: '#f0a050', k: 0.7, mark: '#fff0a0', mk: 1.6, pat: 3}},
  siren: {name: 'Abyssal siren', hair: '#0f4a6a', fx: '#9ff0ff', aura: '#1a8acc', glow: 0.6, lift: 0.5, pose: 'flame', calm: 1,
    body: {skin: '#3a7a9a', k: 0.8, mark: '#7ff8ff', mk: 1.2, pat: 2}, horns: 'dragon', hornCol: '#14303e'},
  oni: {name: 'Oni warlord', hair: '#f4f0ea', fx: '#ffb0a0', aura: '#ff2a2a', glow: 0.5, lift: 0.9, pose: 'claw', flick: 0.3,
    body: {skin: '#8a1e1e', k: 0.88, mark: '#ffd040', mk: 1.3, pat: 3}, horns: 'devil', hornCol: '#f0e6d0'},
  nebula: {name: 'Nebula empress', hair: '#ffb8ff', fx: '#ffe0ff', aura: '#c060ff', glow: 1.2, lift: 0.7, pose: 'spread', calm: 1, rise: 0.25,
    body: {skin: '#3a1a5a', k: 0.85, mark: '#ffc8ff', mk: 1.4, pat: 5}, horns: 'crown', hornCol: '#ffd8ff'},
  titan: {name: 'Gilded titan', hair: '#fff0b0', fx: '#fff4c0', aura: '#ffd040', glow: 1.3, lift: 1.2, pose: 'roar', flick: 0.6, zap: 1,
    body: {skin: '#c8a040', k: 0.85, mark: '#fff8d0', mk: 1.5, pat: 4}, horns: 'ram', hornCol: '#e8c060'},
  eclipse: {name: 'Eclipse queen', hair: '#120c18', fx: '#ffcf70', aura: '#ffa630', glow: 0.6, lift: 0.8, pose: 'spread', calm: 1, rise: 0.2,
    body: {skin: '#1c1826', k: 0.88, mark: '#ffc860', mk: 1.7, pat: 3}, horns: 'crown', hornCol: '#ffcc66'},
  venom: {name: 'Venom form', hair: '#0c1a08', fx: '#c8ff60', aura: '#7cff2a', glow: 0.5, lift: 0.8, pose: 'claw', flick: 0.4,
    body: {skin: '#24301e', k: 0.85, mark: '#9dff3a', mk: 1.8, pat: 0}, horns: 'nubs', hornCol: '#0e140c'},
  ember: {name: 'Ember spirit', hair: '#ffd060', fx: '#fff0a0', aura: '#ff8a1a', glow: 1.3, lift: 1.1, pose: 'flame', flick: 0.6,
    body: {skin: '#d0602a', k: 0.75, mark: '#ffe060', mk: 2.0, pat: 1}},
  aurora: {name: 'Aurora spirit', hair: '#b8fff0', fx: '#c8fff0', aura: '#5af0c8', glow: 1.1, lift: 0.6, pose: 'spread', calm: 1, rise: 0.25,
    body: {skin: '#6aa8b8', k: 0.75, mark: '#c8b0ff', mk: 1.3, pat: 5}},
  chrome: {name: 'Chrome sentinel', hair: '#d8dce4', fx: '#ff8a90', aura: '#ff3040', glow: 0.8, lift: 0.7, pose: 'raise', zap: 1, flick: 0.6,
    body: {skin: '#b4b8c2', k: 0.9, mark: '#ff3040', mk: 1.6, pat: 4}, horns: 'antelope', hornCol: '#9aa0aa'},
  sakura: {name: 'Sakura spirit', hair: '#ffc8dc', fx: '#ffe0ec', aura: '#ff8ab8', glow: 1.0, lift: 0.5, pose: 'spread', calm: 1, rise: 0.15,
    body: {skin: '#f6d0dc', k: 0.5, mark: '#ff80b0', mk: 1.0, pat: 5}, horns: 'halo', hornCol: '#ffd0e4'},
  // superhuman forms
  steel: {name: 'Steel titaness', hair: '#d8dde3', fx: '#e8f4ff', aura: '#9fc4ff', glow: 0.7, lift: 0.8, pose: 'roar', flick: 0.3,
    body: {skin: '#9aa3ad', k: 0.92, mark: '#e8f4ff', mk: 0.9, pat: 4}},
  plasma: {name: 'Plasma surge', hair: '#ff7af0', fx: '#ffc8fa', aura: '#ff4ae0', glow: 1.2, lift: 1.0, pose: 'raise', zap: 1, flick: 0.8,
    body: {skin: '#3a1f6e', k: 0.85, mark: '#ff5cf0', mk: 1.8, pat: 1}},
  quantum: {name: 'Quantum flux', hair: '#bff8ff', fx: '#d8fcff', aura: '#5af8ff', glow: 1.1, lift: 0.7, pose: 'spread', calm: 1, rise: 0.2, flick: 0.4,
    body: {skin: '#1c3a5a', k: 0.85, mark: '#5af8ff', mk: 1.6, pat: 5}},
  obsidian: {name: 'Obsidian queen', hair: '#0e0c10', fx: '#ff8aa8', aura: '#ff3b6b', glow: 0.5, lift: 0.7, pose: 'claw', flick: 0.2,
    body: {skin: '#141216', k: 0.92, mark: '#ff3b6b', mk: 1.7, pat: 0}, horns: 'crown', hornCol: '#2a2026'},
  mercury: {name: 'Liquid silver', hair: '#eef2f8', fx: '#ffffff', aura: '#cfe0ff', glow: 1.2, lift: 0.6, pose: 'spread', calm: 1, rise: 0.15,
    body: {skin: '#c9ced6', k: 0.95, mark: '#ffffff', mk: 0.7, pat: 2}},
  starborn: {name: 'Starborn', hair: '#fff2c8', fx: '#fff8e0', aura: '#ffd870', glow: 1.5, lift: 0.8, pose: 'raise', rise: 0.3, flick: 0.2,
    body: {skin: '#f4dcb8', k: 0.6, mark: '#ffd040', mk: 1.5, pat: 3}, horns: 'halo', hornCol: '#ffe08a'},
  biolume: {name: 'Bioluminescent', hair: '#2ad8c0', fx: '#b0fff0', aura: '#2affc8', glow: 0.9, lift: 0.5, pose: 'flame', calm: 1,
    body: {skin: '#1d3b46', k: 0.85, mark: '#4dffd2', mk: 1.7, pat: 2}},
  guardian: {name: 'Solar guardian', hair: '#ffe066', fx: '#fff6c0', aura: '#ffb020', glow: 1.4, lift: 1.1, pose: 'roar', flick: 0.5, zap: 1,
    body: {skin: '#e8a43a', k: 0.7, mark: '#fff6c0', mk: 1.6, pat: 4}},
  stalker: {name: 'Shadow stalker', hair: '#16161c', fx: '#a0f4ff', aura: '#3ac8ff', glow: 0.4, lift: 0.6, pose: 'claw', flick: 0.3,
    body: {skin: '#202028', k: 0.9, mark: '#7cf0ff', mk: 1.5, pat: 0}, horns: 'nubs', hornCol: '#0c0c10'},
  thunder: {name: 'Thunder titaness', hair: '#e8f2ff', fx: '#d0ecff', aura: '#6ab0ff', glow: 1.2, lift: 1.2, pose: 'raise', zap: 1, flick: 1,
    body: {skin: '#4a5a7a', k: 0.85, mark: '#bfe8ff', mk: 1.9, pat: 4}, horns: 'antelope', hornCol: '#dfe8f8'},
  quartz: {name: 'Rose quartz', hair: '#ffd6e4', fx: '#fff0f6', aura: '#ff9ec0', glow: 1.1, lift: 0.5, pose: 'spread', calm: 1, rise: 0.15,
    body: {skin: '#f2b8c6', k: 0.65, mark: '#fff0f6', mk: 1.1, pat: 2}, horns: 'unicorn', hornCol: '#fff0f6'},
  dragon: {name: 'Dragon empress', hair: '#d8a030', fx: '#ffe080', aura: '#ff9a20', glow: 0.8, lift: 0.9, pose: 'roar', flick: 0.5,
    body: {skin: '#3a5a2e', k: 0.88, mark: '#ffd040', mk: 1.5, pat: 1}, horns: 'dragon', hornCol: '#3a2a16'}};
// Measured arm poses (left arm; armTo mirrors them for the right): where the hand lands, checked on the model.
const AP = {rest: {u: [0, 0, 0.2], f: -0.15, h: [0, 0, 0]}, chest: {u: [-0.9, 0, 0.4], f: -1.6, h: [0.2, 0, 0]},
  hair: {u: [-1.3, 0.3, 1.4], f: -2.45, h: [-0.4, 0, -0.3]}, hip: {u: [1.1, -0.6, 0.4], f: -1.8, h: [0, 0, 0.5]},
  mouth: {u: [-1.3, -1.4, -0.2], f: -2.3, h: [0.2, 0, 0]}, cheek: {u: [-0.6, 0.3, 2.0], f: -2.0, h: [-0.3, 0, 0]},
  heart: {u: [-0.6, -0.5, 0], f: -1.3, fy: -0.22, h: [0.6, 0, 0]}, up: {u: [-2.9, 0, 0.35], f: -0.5, h: [0, 0, 0]},
  reach: {u: [-1.25, -0.3, 0.1], f: -0.45, h: [0.25, 0, 0]}, wave: {u: [-0.4, 0.2, 1.75], f: -1.75, h: [0, 0, 0]}};
// superpowers: she flies, hovers and throws energy, always in the air (air lifts her clear of the floor even with Float off)
Object.assign(MOTIONS, {
  fly(t) {
    // superhero flight: body level and turned side-on to the camera, one fist forward, legs long with the toes pointed,
    // banking gently and rising and falling on the air
    const b = Math.sin(t * 0.9), w = Math.sin(t * 0.55), q = Math.sin(t * 2.1);
    return {br: 0.4 * q, fx: [0, 0.35 + 0.1 * q, 0], off: [0, 0.03 * b, 0], air: 0.55 + 0.05 * b, yaw: 1.3 + 0.08 * w, r: {
      pelvis: [1.38 + 0.05 * b, 0, 0.12 * w], abdomen: [-0.06, 0, -0.03 * w], chest: [-0.1, 0.04 * w, -0.04 * w], neck: [-0.45, 0, 0], head: [-0.6 + 0.04 * q, 0.05 * w, 0],
      upperArm_R: [-2.95, 0, -0.18], forearm_R: [-0.05, 0, 0], hand_R: [0, 0, 0],
      upperArm_L: [0.25, 0, 0.12 + 0.04 * b], forearm_L: [-0.12, 0, 0], hand_L: [0.15, 0, 0],
      thigh_L: [0.06 + 0.03 * q, 0, 0.02], thigh_R: [0.02 - 0.03 * q, 0, -0.02], shin_L: [0.08, 0, 0], shin_R: [0.35 + 0.05 * q, 0, 0],
      foot_L: [0.75, 0, 0], foot_R: [0.7, 0, 0]}};
  },
  hover(t) {
    // levitating upright: arms floating out from her sides with the palms down, legs hanging with one knee soft
    const b = Math.sin(t * 1.1), s = Math.sin(t * 0.47), br = Math.sin(t * TAU / 4.5);
    return {br, fx: [0.35 + 0.1 * b, 0.35 + 0.1 * b, 0.25], off: [0.01 * s, 0.04 * b, 0], air: 0.3 + 0.04 * b, r: {
      pelvis: [-0.04, 0.05 * s, 0.03 * s], chest: [-0.06 * br - 0.05, 0, 0], neck: [-0.05, 0, 0], head: [-0.18 + 0.05 * b, 0.1 * s, 0],
      upperArm_L: [-0.15, 0, 0.75 + 0.08 * b], upperArm_R: [-0.15, 0, -0.75 - 0.08 * b], forearm_L: [-0.25, 0, 0], forearm_R: [-0.25, 0, 0], hand_L: [0, 0, -0.35], hand_R: [0, 0, 0.35],
      thigh_L: [-0.05, 0, 0.02], thigh_R: [-0.22, 0, -0.02], shin_L: [0.12, 0, 0], shin_R: [0.55, 0, 0], foot_L: [0.65, 0, 0], foot_R: [0.6, 0, 0]}};
  },
  charge(t) {
    // powering up: curled tight with clenched fists, trembling with gathered energy, then she bursts open, arms flung
    // wide and head thrown back, and holds before gathering again (4 s)
    const ph = (t / 4) % 1, s3_ = x => x * x * (3 - 2 * x);
    const curl = ph < 0.55 ? s3_(Math.min(1, ph / 0.2)) : ph < 0.62 ? 1 - s3_((ph - 0.55) / 0.07) : 0;
    const open = ph < 0.55 ? 0 : ph < 0.62 ? s3_((ph - 0.55) / 0.07) : ph < 0.85 ? 1 : 1 - s3_((ph - 0.85) / 0.15);
    const tr = curl * 0.018 * Math.sin(t * 55), br = Math.sin(t * TAU / 3);
    return {br: 0.5 * br, fx: [0.5 * curl + 1.1 * open, 0.5 * curl + 1.1 * open, 0.3 * curl + 1.3 * open * (1 - 0.5 * (ph > 0.62 ? (ph - 0.62) / 0.38 : 0))], off: [0, 0, 0], air: 0.35 + 0.1 * open, r: {
      pelvis: [0.25 * curl - 0.05 * open, 0, tr], abdomen: [0.18 * curl, 0, 0], chest: [0.22 * curl - 0.3 * open + tr, 0, 0], neck: [0.2 * curl - 0.2 * open, 0, 0], head: [0.3 * curl - 0.45 * open, 0, tr],
      upperArm_L: [0.25 * curl - 0.7 * open, 0, 0.25 * curl + 1.75 * open], upperArm_R: [0.25 * curl - 0.7 * open, 0, -0.25 * curl - 1.75 * open],
      forearm_L: [-1.9 * curl - 0.1 * open, 0, 0], forearm_R: [-1.9 * curl - 0.1 * open, 0, 0], hand_L: [0.2 * curl - 0.3 * open, 0, 0], hand_R: [0.2 * curl - 0.3 * open, 0, 0],
      thigh_L: [-0.95 * curl - 0.05, 0, 0.05 + 0.15 * open], thigh_R: [-0.85 * curl - 0.05, 0, -0.05 - 0.15 * open],
      shin_L: [1.5 * curl + 0.1, 0, 0], shin_R: [1.4 * curl + 0.1, 0, 0], foot_L: [0.45 + 0.2 * open, 0, 0], foot_R: [0.45 + 0.2 * open, 0, 0]}};
  },
  blast(t) {
    // energy blast: both palms thrust forward together and fire, the recoil rocking her back, then she draws them in
    // to her hip and fires again (1.6 s)
    const ph = (t / 1.6) % 1, s3_ = x => x * x * (3 - 2 * x);
    const out = ph < 0.25 ? s3_(ph / 0.25) : ph < 0.6 ? 1 : 1 - s3_((ph - 0.6) / 0.4), kick = ph > 0.22 && ph < 0.5 ? Math.sin((ph - 0.22) / 0.28 * Math.PI) : 0;
    return {br: 0, fx: [0.25 * out + 1.6 * kick, 0.25 * out + 1.6 * kick, 0.15 * kick], off: [0, 0, -0.02 * kick], air: 0.25, r: {
      pelvis: [0.05, 0.25 * (1 - out), 0], chest: [-0.12 * kick + 0.05 * out, -0.3 * (1 - out), 0], neck: [0.05 * kick, 0, 0], head: [-0.05, 0.25 * (1 - out), 0],
      upperArm_L: [-1.45 * out + 0.4 * (1 - out), -0.35 * out, 0.12 + 0.2 * (1 - out)], upperArm_R: [-1.45 * out + 0.4 * (1 - out), 0.35 * out, -0.12 - 0.2 * (1 - out)],
      forearm_L: [-0.15 * out - 1.6 * (1 - out), 0, 0], forearm_R: [-0.15 * out - 1.6 * (1 - out), 0, 0],
      hand_L: [-1.0 * out, 0, 0], hand_R: [-1.0 * out, 0, 0],
      thigh_L: [-0.25, 0, 0.1], thigh_R: [0.15, 0, -0.08], shin_L: [0.45, 0, 0], shin_R: [0.3, 0, 0], foot_L: [0.4, 0, 0], foot_R: [0.55, 0, 0]}};
  },
  forcepush(t) {
    // telekinetic push: one hand drawn back by the shoulder then thrust out, palm open, alternating arms (2.4 s)
    const ph = (t / 2.4) % 1, sd = ph < 0.5 ? 1 : -1, q = (ph % 0.5) / 0.5, s3_ = x => x * x * (3 - 2 * x);
    const back = q < 0.35 ? s3_(q / 0.35) : q < 0.45 ? 1 - s3_((q - 0.35) / 0.1) : 0, out = q < 0.35 ? 0 : q < 0.45 ? s3_((q - 0.35) / 0.1) : q < 0.75 ? 1 : 1 - s3_((q - 0.75) / 0.25);
    const A = {u: [-0.2, -0.6, 0.6], f: -2.1, h: [0.2, 0, 0]}, F = {u: [-1.5, -0.1, 0.15], f: -0.08, h: [-1.0, 0, 0]}, Rr = AP.rest;
    const push = sd > 0 ? 'L' : 'R', other = sd > 0 ? 'R' : 'L';
    const arm = back > 0 ? armTo(push, Rr, A, back) : armTo(push, A, F, out);
    return {br: 0, fx: [push === 'L' ? 0.2 + 1.2 * out : 0.1, push === 'R' ? 0.2 + 1.2 * out : 0.1, 0], off: [0, 0, 0], air: 0.25, r: {
      pelvis: [0.04, 0.22 * sd * (out - back), 0], chest: [0.06 * out, 0.2 * sd * (out - back), 0], head: [0, -0.1 * sd * (out - back), 0],
      ...arm, ...armTo(other, Rr, {u: [0.2, 0, 0.35], f: -0.5, h: [0, 0, 0]}, 0.6),
      thigh_L: [-0.15, 0, 0.06], thigh_R: [0.08, 0, -0.06], shin_L: [0.35, 0, 0], shin_R: [0.25, 0, 0], foot_L: [0.45, 0, 0], foot_R: [0.5, 0, 0]}};
  },
  levspin(t) {
    // levitation spin: hovering upright and turning slowly round, arms rising and falling like wings
    const b = Math.sin(t * 1.1), wing = Math.sin(t * 1.6);
    return {br: 0.3 * b, fx: [0.45 + 0.2 * wing, 0.45 - 0.2 * wing, 0.35], off: [0, 0.05 * b, 0], air: 0.35 + 0.05 * b, yaw: (t * 0.9) % TAU, r: {
      pelvis: [-0.03, 0, 0.04 * wing], chest: [-0.08, 0, -0.03 * wing], head: [-0.25, 0, 0.05 * wing],
      upperArm_L: [-0.1, 0, 1.1 + 0.35 * wing], upperArm_R: [-0.1, 0, -1.1 - 0.35 * wing], forearm_L: [-0.15 - 0.15 * wing, 0, 0], forearm_R: [-0.15 - 0.15 * wing, 0, 0],
      hand_L: [0, 0, -0.3 * wing], hand_R: [0, 0, 0.3 * wing],
      thigh_L: [-0.02, 0, 0.03], thigh_R: [-0.3, 0, -0.03], shin_L: [0.1, 0, 0], shin_R: [0.7, 0, 0], foot_L: [0.7, 0, 0], foot_R: [0.6, 0, 0]}};
  }});
Object.assign(MOTIONS, {
  fireball(t) {
    // throwing a fireball: she winds her right arm back as the energy grows in her palm, then hurls it forward (2.2 s)
    const ph = (t / 2.2) % 1, s3_ = x => x * x * (3 - 2 * x);
    const wind = ph < 0.55 ? s3_(ph / 0.55) : ph < 0.68 ? 1 - s3_((ph - 0.55) / 0.13) : 0, thr = ph < 0.55 ? 0 : ph < 0.68 ? s3_((ph - 0.55) / 0.13) : ph < 0.85 ? 1 : 1 - s3_((ph - 0.85) / 0.15);
    const R0 = AP.rest, back = {u: [0.55, 0.3, 0.9], f: -1.7, h: [-0.6, 0, 0]}, out = {u: [-1.55, -0.15, 0.15], f: -0.05, h: [-0.9, 0, 0]};
    return {br: 0, fx: [0.15, 0.2 + 1.3 * wind * (ph < 0.6 ? 1 : 0) + (ph > 0.55 && ph < 0.66 ? 1.6 : 0), 0, 0], off: [0, 0, 0.02 * thr], air: 0.25, r: {
      pelvis: [0.04, -0.3 * wind + 0.25 * thr, 0], chest: [-0.05 * wind + 0.1 * thr, -0.35 * wind + 0.35 * thr, 0], head: [0, 0.3 * wind - 0.2 * thr, 0],
      ...(wind > 0 ? armTo('R', R0, back, wind) : armTo('R', back, out, thr)), ...armTo('L', R0, {u: [-0.9, 0, 0.3], f: -0.6, h: [0, 0, 0]}, 0.5 + 0.5 * wind - 0.4 * thr),
      thigh_L: [-0.3 * thr, 0, 0.08], thigh_R: [0.1, 0, -0.08], shin_L: [0.35, 0, 0], shin_R: [0.4, 0, 0], foot_L: [0.45, 0, 0], foot_R: [0.55, 0, 0]}};
  },
  shield(t) {
    // force field: forearms crossed in front of her face, knees drawn up, a pulsing shield of light round her
    const b = Math.sin(t * 1.3), p = 0.5 + 0.5 * Math.sin(t * 5), X = {u: [-1.5, -0.6, 0.1], f: -1.9, h: [0.2, 0, 0]};
    return {br: 0.2 * b, fx: [0.3 + 0.2 * p, 0.3 + 0.2 * p, 1.2 + 0.4 * p, 0], off: [0, 0.03 * b, 0], air: 0.35, r: {
      pelvis: [0.12, 0, 0], chest: [0.12, 0, 0], neck: [0.1, 0, 0], head: [0.12, 0, 0], ...armTo('L', X, X, 0), ...armTo('R', {...X, u: [-1.35, -0.55, 0.1]}, X, 0),
      thigh_L: [-0.7, 0, 0.08], thigh_R: [-0.55, 0, -0.08], shin_L: [1.2, 0, 0], shin_R: [1.1, 0, 0], foot_L: [0.5, 0, 0], foot_R: [0.5, 0, 0]}};
  },
  lightning(t) {
    // calling down lightning: arms thrown up, head back, the whole body trembling as it crackles through her hands
    const k = Math.min(1, (t % 3) / 0.4), fl = Math.random() < 0.35 ? 1.8 : 0.6, tr = 0.02 * Math.sin(t * 61) + 0.012 * Math.sin(t * 37);
    const U = {u: [-2.75, 0, 0.55], f: -0.1, h: [-0.3, 0, 0]};
    return {br: 0.6 * Math.sin(t * 9), fx: [fl, fl, 0.5 + 0.4 * Math.random(), 0], off: [tr, 0, 0], air: 0.4, r: {
      pelvis: [-0.06 + tr, 0, tr], chest: [-0.2 + tr, 0, tr], neck: [-0.2, 0, 0], head: [-0.45 + tr, 0, tr], ...armTo('L', AP.rest, U, k), ...armTo('R', AP.rest, U, k),
      thigh_L: [-0.05, 0, 0.12], thigh_R: [-0.05, 0, -0.12], shin_L: [0.12, 0, 0], shin_R: [0.12, 0, 0], foot_L: [0.6, 0, 0], foot_R: [0.6, 0, 0]}};
  },
  meditate(t) {
    // levitating meditation: legs crossed, hands resting on her knees with soft light in the palms, slowly breathing
    const br = Math.sin(t * TAU / 5), b = Math.sin(t * 0.7), H = {u: [-0.55, 0, 0.45], f: -0.55, h: [-0.25, 0, 0]};
    return {br, fx: [0.5 + 0.15 * br, 0.5 + 0.15 * br, 0.45 + 0.15 * br, 0], off: [0, 0.03 * b, 0], air: 0.5, r: {
      pelvis: [-0.05, 0, 0], chest: [-0.04 * br, 0, 0], head: [0.08, 0, 0], ...armTo('L', H, H, 0), ...armTo('R', H, H, 0),
      thigh_L: [-1.45, 0, 0.8], thigh_R: [-1.45, 0, -0.8], shin_L: [2.4, 0, 0], shin_R: [2.4, 0, 0], foot_L: [0.35, 0, 0], foot_R: [0.35, 0, 0]}};
  },
  telekinesis(t) {
    // lifting something with her mind: palms turned up, slowly raising her hands from her waist to her chest and back (5 s)
    const k = 0.5 - 0.5 * Math.cos(t * TAU / 5), A0 = {u: [-0.35, -0.15, 0.3], f: -1.45, fy: 1.35, h: [0.25, 0, 0]}, A1 = {u: [-1.15, -0.15, 0.35], f: -1.0, fy: 1.35, h: [0.3, 0, 0]};
    return {br: 0.3 * Math.sin(t * 1.2), fx: [0.4 + 0.6 * k, 0.4 + 0.6 * k, 0.2 + 0.3 * k, 0], off: [0, 0.03 * k, 0], air: 0.3 + 0.1 * k, r: {
      pelvis: [0, 0, 0], chest: [-0.06 * k, 0, 0], head: [0.15 - 0.3 * k, 0, 0], ...armTo('L', A0, A1, k), ...armTo('R', A0, A1, k),
      thigh_L: [-0.05, 0, 0.04], thigh_R: [-0.25, 0, -0.04], shin_L: [0.15, 0, 0], shin_R: [0.5, 0, 0], foot_L: [0.6, 0, 0], foot_R: [0.6, 0, 0]}};
  },
  beam(t) {
    // energy beam: she gathers light between her hands, then pushes both palms forward and a beam pours out (4 s)
    const ph = (t / 4) % 1, s3_ = x => x * x * (3 - 2 * x);
    const gather = ph < 0.4 ? s3_(Math.min(1, ph / 0.15)) : ph < 0.48 ? 1 - s3_((ph - 0.4) / 0.08) : ph > 0.9 ? s3_((ph - 0.9) / 0.1) : 0;
    const fire = ph < 0.4 ? 0 : ph < 0.48 ? s3_((ph - 0.4) / 0.08) : ph < 0.82 ? 1 : ph < 0.9 ? 1 - s3_((ph - 0.82) / 0.08) : 0;
    const C = {u: [0.25, -0.55, 0.35], f: -1.9, h: [-0.3, 0, 0]}, F = {u: [-1.45, -0.42, 0.05], f: -0.12, h: [-1.0, 0, 0]}, R0 = AP.rest;
    const arm = sd => fire > 0 ? armTo(sd, C, F, fire) : armTo(sd, R0, C, gather), tr = fire * 0.01 * Math.sin(t * 47);
    return {br: 0, fx: [0.3 + 0.9 * gather + 0.6 * fire, 0.3 + 0.9 * gather + 0.6 * fire, 0.3 * fire, fire > 0.6 ? fire : 0], off: [0, 0, -0.03 * fire + tr], air: 0.3, r: {
      pelvis: [0.05, 0.35 * gather, 0], chest: [0.06 * gather - 0.08 * fire, 0.3 * gather, 0], head: [0, -0.3 * gather, 0], ...arm('L'), ...arm('R'),
      thigh_L: [-0.3, 0, 0.1], thigh_R: [0.15, 0, -0.08], shin_L: [0.5, 0, 0], shin_R: [0.35, 0, 0], foot_L: [0.4, 0, 0], foot_R: [0.55, 0, 0]}};
  },
  flycircle(t) {
    // circling flight: the flying pose banked into a turn, sweeping round and round on the spot
    const fl = MOTIONS.fly(t), w = Math.sin(t * 1.7);
    return {...fl, yaw: (t * 0.8) % TAU, r: {...fl.r, pelvis: [1.3, 0, -0.38 + 0.06 * w], chest: [-0.1, 0, -0.1], head: [-0.6, 0.15, 0.15],
      upperArm_L: [-2.9, 0, 0.2], forearm_L: [-0.05, 0, 0], hand_L: [0, 0, 0]}, fx: [0.35, 0.35, 0, 0]};
  }});
Object.assign(MOTIONS, {
  tornado(t) {
    // whirlwind: spinning fast on the spot with arms flung out, hair streaming, a swirl of light around her
    const sp = (t * 5.5) % TAU, b = Math.sin(t * 2), r = Math.sin(t * 11);
    return {br: 0, yaw: sp, lift: 0.7, fx: [0.6, 0.6, 0.9 + 0.2 * r, 0], off: [0, 0.03 * b, 0], air: 0.45, r: {
      pelvis: [0.05, 0, 0.08], chest: [-0.05, 0, -0.05], head: [-0.1, 0, 0.1], upperArm_L: [-0.2, 0, 1.4 + 0.1 * r], upperArm_R: [-0.2, 0, -1.4 - 0.1 * r],
      forearm_L: [-0.1, 0, 0], forearm_R: [-0.1, 0, 0], hand_L: [0, 0, -0.3], hand_R: [0, 0, 0.3],
      thigh_L: [-0.05, 0, 0.05], thigh_R: [-0.15, 0, -0.05], shin_L: [0.12, 0, 0], shin_R: [0.4, 0, 0], foot_L: [0.65, 0, 0], foot_R: [0.65, 0, 0]}};
  },
  superpunch(t) {
    // power punch: the right fist drawn back to the hip as it charges, then driven forward with a flash (2.2 s)
    const ph = (t / 2.2) % 1, s3_ = x => x * x * (3 - 2 * x);
    const ch = ph < 0.6 ? s3_(Math.min(1, ph / 0.3)) : ph < 0.66 ? 1 - s3_((ph - 0.6) / 0.06) : 0, hit = ph < 0.6 ? 0 : ph < 0.66 ? s3_((ph - 0.6) / 0.06) : ph < 0.85 ? 1 : 1 - s3_((ph - 0.85) / 0.15);
    const flash = ph > 0.62 && ph < 0.75 ? Math.sin((ph - 0.62) / 0.13 * Math.PI) : 0, tr = ch * 0.008 * Math.sin(t * 50);
    const B = {u: [0.45, 0, 0.3], f: -2.0, h: [0, 0, 0]}, O = {u: [-1.55, -0.1, 0.1], f: -0.05, h: [0, 0, 0]}, G0 = {u: [-0.9, -0.4, 0.2], f: -1.9, h: [0, 0, 0]};
    return {br: 0, fx: [0.2, 0.3 + 1.1 * ch + 2 * flash, 0.2 * ch + 0.6 * flash, 0], off: [tr, 0, 0.03 * hit], air: 0.25, r: {
      pelvis: [0.04, -0.3 * ch + 0.3 * hit, 0], chest: [0.05 + tr, -0.35 * ch + 0.4 * hit, 0], head: [0, 0.3 * ch - 0.3 * hit, 0],
      ...(hit > 0 ? armTo('R', B, O, hit) : armTo('R', AP.rest, B, ch)), ...armTo('L', AP.rest, G0, 0.7 + 0.3 * ch),
      thigh_L: [-0.35, 0, 0.1], thigh_R: [0.15, 0, -0.08], shin_L: [0.5, 0, 0], shin_R: [0.3, 0, 0], foot_L: [0.4, 0, 0], foot_R: [0.55, 0, 0]}};
  },
  superspeed(t) {
    // super speed: sprinting flat out in the air, leaning hard into it, side-on, arms and legs a blur
    const f = t * TAU * 2.6, s = Math.sin(f), c = Math.cos(f);
    return {br: 0.5 * s, yaw: 1.35, lift: 0.3, fx: [0, 0, 0.35, 0], off: [0, 0.02 * Math.abs(s), 0], air: 0.35, r: {
      pelvis: [0.42, -0.08 * s, 0], abdomen: [0.05, 0.05 * s, 0], chest: [0.1, 0.12 * s, 0], neck: [-0.25, 0, 0], head: [-0.25, -0.05 * s, 0],
      thigh_L: [-0.85 * s - 0.4, 0, 0.04], thigh_R: [0.85 * s - 0.4, 0, -0.04], shin_L: [0.7 + 0.8 * Math.max(0, c), 0, 0], shin_R: [0.7 + 0.8 * Math.max(0, -c), 0, 0], foot_L: [0.3, 0, 0], foot_R: [0.3, 0, 0],
      upperArm_L: [1.0 * s, 0, 0.12], upperArm_R: [-1.0 * s, 0, -0.12], forearm_L: [-1.55, 0, 0], forearm_R: [-1.55, 0, 0], hand_L: [0, 0, 0], hand_R: [0, 0, 0]}};
  }});
const TPOSE = { // [release pose, held pose] for the arms, and the body's attitude: chest, head, knees
  roar: {a: {u: [0.25, 0, 0.45], f: -0.35, h: [0.2, 0, 0]}, b: {u: [0.1, 0, 0.32], f: -0.5, h: [0.1, 0, 0]}, chest: -0.25, head: -0.55, knee: 0.15},
  flame: {a: {u: [-0.5, -0.35, 0.45], f: -1.8, h: [0.1, 0, 0]}, b: {u: [-0.35, -0.25, 0.5], f: -1.6, h: [0.1, 0, 0]}, chest: -0.12, head: -0.15, knee: 0.35, wide: 0.12},
  spread: {a: {u: [-0.35, 0, 1.35], f: -0.15, h: [0, 0, -0.3]}, b: {u: [-0.25, 0, 1.1], f: -0.25, h: [0, 0, -0.35]}, chest: -0.15, head: -0.35, knee: 0.1},
  claw: {a: {u: [-0.75, -0.2, 0.55], f: -1.45, h: [-0.55, 0, 0]}, b: {u: [-0.6, -0.15, 0.5], f: -1.35, h: [-0.5, 0, 0]}, chest: 0.28, head: -0.2, knee: 0.55, hunch: 1},
  raise: {a: {u: [-2.8, 0, 0.5], f: -0.1, h: [-0.3, 0, 0]}, b: {u: [-2.6, 0, 0.65], f: -0.25, h: [-0.2, 0, 0]}, chest: -0.2, head: -0.45, knee: 0.12}};
function makeTrans(key) {
  const T = TRANS[key], Q = TPOSE[T.pose];
  return t => {
    const lt = t - (MSTART[key] ?? t), cl = x => Math.min(1, Math.max(0, x)), s3_ = x => cl(x) ** 2 * (3 - 2 * cl(x)), calm = T.calm ? 0.4 : 1;
    const curl = (lt < 1.2 ? s3_(lt / 0.5) : 1 - s3_((lt - 1.2) / 0.35)) * (T.calm ? 0.55 : 1), rel = s3_((lt - 1.2) / 0.5) * (1 - s3_((lt - 3.0) / 0.8)), held = s3_((lt - 2.8) / 0.8);
    const gold = s3_((lt - 1.4) / 1.1), burst = lt > 2.4 && lt < 2.9 ? Math.sin((lt - 2.4) / 0.5 * Math.PI) : 0, b = Math.sin(t * 1.1);
    const fl = T.flick ? 1 + T.flick * (key === 'storm' || T.zap ? (Math.random() < 0.3 ? 0.9 : -0.3) : 0.35 * Math.sin(t * 19) + 0.2 * Math.sin(t * 31)) : 1;
    const shake = calm * ((0.4 * curl + rel) * 0.016 * Math.sin(t * 57) + 0.006 * held * Math.sin(t * 41));
    const C = {u: [0.25, 0, 0.25], f: -1.9, h: [0.2, 0, 0]};
    const arm = sd => lt < 1.2 ? armTo(sd, AP.rest, C, curl / (T.calm ? 0.55 : 1)) : held > 0 ? armTo(sd, Q.a, Q.b, held) : armTo(sd, C, Q.a, s3_((lt - 1.2) / 0.5));
    const pose = Math.max(rel, held), hn = Q.hunch || 0, wd = Q.wide || 0;
    return {br: 0.6 * Math.sin(t * 7) * rel * calm, gold, trans: key, lift: gold * T.lift,
      fx: [(0.4 * curl + 0.8 * gold + 1.5 * burst) * fl, (0.4 * curl + 0.8 * gold + 1.5 * burst) * fl, (0.3 * curl + 1.4 * gold + 1.2 * burst) * fl, 0],
      off: [shake, 0.03 * b * held, 0], air: 0.35 + (0.1 + (T.rise || 0)) * gold, r: {
      pelvis: [0.25 * curl - 0.05 * rel + 0.12 * hn * pose + shake, 0, shake], abdomen: [0.15 * curl + 0.1 * hn * pose, 0, 0],
      chest: [0.2 * curl + Q.chest * rel + (hn ? Q.chest * held : -0.05 * held) + shake, 0, shake], neck: [0.2 * curl + 0.45 * Q.chest * pose, 0, 0],
      head: [0.35 * curl + Q.head * rel + (hn ? Q.head * held : 0.05 * held) + shake, 0, shake], ...arm('L'), ...arm('R'),
      thigh_L: [-0.8 * curl - 0.05 - 0.5 * hn * pose, 0, 0.06 + (0.12 + wd) * pose], thigh_R: [-0.7 * curl - 0.05 - 0.4 * hn * pose, 0, -0.06 - (0.12 + wd) * pose],
      shin_L: [1.3 * curl + 0.12 + Q.knee * pose, 0, 0], shin_R: [1.2 * curl + 0.15 + Q.knee * pose, 0, 0], foot_L: [0.5, 0, 0], foot_R: [0.5, 0, 0]}};
  };
}
for (const k in TRANS) MOTIONS[k] = makeTrans(k);
function armTo(sd, A, B, k) {
  const m = sd === 'L' ? 1 : -1, l = (a, b) => a.map((v, i) => v + (b[i] - v) * k), u = l(A.u, B.u), h = l(A.h, B.h), f = A.f + (B.f - A.f) * k, fy = (A.fy || 0) + ((B.fy || 0) - (A.fy || 0)) * k;
  return {['upperArm_' + sd]: [u[0], u[1] * m, u[2] * m], ['forearm_' + sd]: [f, fy * m, 0], ['hand_' + sd]: [h[0], h[1] * m, h[2] * m]};
}
// a relaxed stance with the weight on one leg (w: -1 left .. 1 right), knees soft, the free foot turned out
function stance(w, pv, bend = 0) {
  const a = Math.max(0, w), b = Math.max(0, -w), thL = -0.03 - 0.1 * a - bend, thR = -0.03 - 0.1 * b - bend, shL = 0.04 + 0.26 * a + 2 * bend, shR = 0.04 + 0.26 * b + 2 * bend;
  return {thigh_L: [thL, 0.1 * a, 0.03], thigh_R: [thR, -0.1 * b, -0.03], shin_L: [shL, 0, 0], shin_R: [shR, 0, 0],
    foot_L: [flat(pv, thL, shL) + 0.25 * a, 0, 0], foot_R: [flat(pv, thR, shR) + 0.25 * b, 0, 0]};
}
const W = {}, Dq = {}, ACC = {};
for (const k in MOTIONS) W[k] = k === 'idle' ? 1 : 0;
// Follow-through: each joint chases its animated angle through a spring. Legs and spine track tightly (feet
// must stay planted); arms, hands and the head lag a little and overshoot, the way real limbs carry momentum.
const LAG = {pelvis: [40, 1], abdomen: [26, 0.9], chest: [22, 0.85], neck: [15, 0.6], head: [13, 0.55], upperArm: [15, 0.55], forearm: [12, 0.5], hand: [10, 0.45],
  thigh: [40, 1], shin: [40, 1], foot: [40, 1]};
const SA = {}, SV = {};
for (const n of A.MAIN_BONES) { SA[n] = [0, 0, 0]; SV[n] = [0, 0, 0]; }
function followThrough(dt) {
  const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
  for (const n of A.MAIN_BONES) {
    const [w, z] = LAG[A.typeOf(n)], a = ACC[n], x = SA[n], v = SV[n];
    for (let s = 0; s < steps; s++) for (let i = 0; i < 3; i++) { v[i] += (w * w * (a[i] - x[i]) - 2 * z * w * v[i]) * h; x[i] += v[i] * h; }
    a[0] = x[0]; a[1] = x[1]; a[2] = x[2];
  }
}
const TGT = {};
for (const n of A.MAIN_BONES) { Dq[n] = new THREE.Quaternion(); ACC[n] = [0, 0, 0]; TGT[n] = {p: new THREE.Vector3(), q: new THREE.Quaternion()}; }
const FOOTPTS = [[0, 0.075, -0.035], [0.025, 0.072, 0.1], [-0.025, 0.072, 0.1], [0, 0.068, 0.15]];
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _p2 = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const PREV = {}; let lastDt = 0;
// Every motion plays on the spot. ROOT is only where she stands (after physics she gets up where she fell)
// and which way she faces (the Turn motion spins her slowly in place).
const ROOT = {x: 0, z: 0, yaw: 0};
const _ry = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
for (const n of A.MAIN_BONES) PREV[n] = {p: new THREE.Vector3(), q: new THREE.Quaternion()};
// Moves built from steps and hits change pose quickly: a short Gaussian blur in time turns any jump into a quick,
// smooth swing (about a fifth of a second) without softening the beat. Smooth moves are sampled as they are.
const BLUR = {zumba: 0.06, hiphop: 0.05, vogue: 0.035, tango: 0.05, armwave: 0.045, glide: 0.05, jazz: 0.05, mambo: 0.05, party: 0.05, bachata: 0.05, cancan: 0.05,
  electro: 0.045, waltz: 0.05, kpop: 0.045, chacha: 0.045, toprock: 0.05, cumbia: 0.05, kick: 0.035, samba: 0.035, jig: 0.035, robot: 0.03, boxing: 0.03, disco: 0.035,
  bollywood: 0.035, shuffle: 0.03, salsa: 0.035, cheer: 0.035, jump: 0.03, swing: 0.035, reggae: 0.035, charleston: 0.03, tutting: 0.02, blowkiss: 0.03};
const TAPS = [-3, -2, -1, 0, 1, 2, 3].map(k => [k * 0.8, Math.exp(-((k * 0.8) ** 2) / 2)]), TAPW = TAPS.reduce((a, x) => a + x[1], 0);
function sampleMotion(m, t) {
  const sg = BLUR[m]; if (!sg) return MOTIONS[m](t);
  const o = {br: 0, air: 0, yaw: 0, off: [0, 0, 0], r: {}};
  for (const [k, w0] of TAPS) {
    const p = MOTIONS[m](t + k * sg); if (!p) return null; const w = w0 / TAPW;
    o.br += p.br * w; o.air += (p.air || 0) * w; o.yaw += (p.yaw || 0) * w;
    for (let i = 0; i < 3; i++) o.off[i] += p.off[i] * w;
    for (const n in p.r) { const a = o.r[n] ??= [0, 0, 0], r = p.r[n]; a[0] += r[0] * w; a[1] += r[1] * w; a[2] += r[2] * w; }
  }
  return o;
}
// ---- feet on the floor. After the motion is posed: the body is lowered so that every foot meant to be standing
// reaches the floor (when both feet are within a few centimetres of each other, both stand: the lower one's knee
// bends instead of the other hovering); a standing foot is turned flat onto the floor unless the move points it on
// purpose; no part of a foot goes below the floor; and a standing foot is pinned where it landed, so swaying hips
// don't slide it, until the move clearly lifts or steps it. Legs reach their feet by two-bone IK (hip, knee, ankle).
const FEET = ['L', 'R'], PLANT = {L: {lock: null, k: 0}, R: {lock: null, k: 0}};
const _ik = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _iq = new THREE.Quaternion(), _iq2 = new THREE.Quaternion();
const _down = new THREE.Vector3(0, -1, 0), _fy = new THREE.Vector3();
function footLow(sd) {
  const T = TGT['foot_' + sd], u = SK['foot_' + sd].u; let low = Infinity;
  for (const q of FOOTPTS) low = Math.min(low, _p.set(q[0] * u, q[1] * u, q[2] * u).applyQuaternion(T.q).add(T.p).y);
  return low;
}
// move the ankle of one leg by (dx, dy, dz), bending the knee in its own plane; the foot keeps its world orientation
function legIK(sd, dx, dy, dz) {
  const T = TGT['thigh_' + sd], K = TGT['shin_' + sd], F = TGT['foot_' + sd];
  const [tg, D, pole, nk, a, b] = _ik;
  tg.copy(F.p).add(_p.set(dx, dy, dz));
  const L1 = K.p.distanceTo(T.p), L2 = F.p.distanceTo(K.p);
  D.copy(tg).sub(T.p); let dist = D.length(); if (dist < 1e-6) return;
  D.divideScalar(dist); dist = Math.min((L1 + L2) * 0.9995, Math.max(Math.abs(L1 - L2) + 1e-4, dist));
  tg.copy(T.p).addScaledVector(D, dist);
  // the knee is a hinge: it always bends toward the front of the thigh (its rest forward, carried by the thigh's
  // turn), never toward wherever the knee happens to sit, which flips backward once the hip passes a planted foot
  pole.set(0, 0, 1).applyQuaternion(_iq.copy(T.q).multiply(RQi['thigh_' + sd])); pole.addScaledVector(D, -pole.dot(D));
  if (pole.lengthSq() < 1e-8) { pole.copy(K.p).sub(T.p); pole.addScaledVector(D, -pole.dot(D)); }
  if (pole.lengthSq() < 1e-10) return;
  pole.normalize();
  const ca = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist))), sa = Math.sqrt(1 - ca * ca);
  nk.copy(T.p).addScaledVector(D, L1 * ca).addScaledVector(pole, L1 * sa);
  _iq.setFromUnitVectors(a.copy(K.p).sub(T.p).normalize(), b.copy(nk).sub(T.p).normalize());
  T.q.premultiply(_iq);
  a.copy(F.p).sub(K.p).applyQuaternion(_iq).normalize(); b.copy(tg).sub(nk).normalize();
  _iq2.setFromUnitVectors(a, b).multiply(_iq);
  K.q.premultiply(_iq2); K.p.copy(nk); F.p.copy(tg);
}
function plantFeet(dt, air) {
  const u = SK.pelvis.u, on = FEET.filter(sd => act['foot_' + sd] && act['shin_' + sd] && act['thigh_' + sd]);
  if (!on.length) {
    let low = Infinity; for (const sd of FEET) if (act['foot_' + sd]) low = Math.min(low, footLow(sd));
    if (isFinite(low)) for (const n of A.MAIN_BONES) TGT[n].p.y -= low - air * u;
    return;
  }
  // a foot near the floor (relative to the lower one) is turned flat first, unless the move points it on purpose
  const h0 = {}; for (const sd of on) h0[sd] = footLow(sd);
  const lo0 = Math.min(...on.map(sd => h0[sd]));
  for (const sd of on) {
    const F = TGT['foot_' + sd], near = air > 0.01 ? 0 : 1 - s3((h0[sd] - lo0 - 0.006 * u) / (0.05 * u));
    _fy.set(0, 1, 0).applyQuaternion(F.q);
    const ang = _fy.angleTo(_down), fk = near * (1 - s3((ang - 0.22) / 0.25));
    if (fk > 0.001) { _iq.setFromUnitVectors(_fy, _down); _iq2.identity().slerp(_iq, fk); F.q.premultiply(_iq2); }
  }
  const h = {}; for (const sd of on) h[sd] = footLow(sd);
  const lo = Math.min(...on.map(sd => h[sd])), hi = Math.max(...on.map(sd => h[sd]));
  // both standing: lower the body to the higher foot (the other knee bends); one foot clearly up: stand on the lower
  const both = on.length === 2 ? 1 - s3(((hi - lo) - 0.025 * u) / (0.045 * u)) : 0;
  const shift = lo + both * (hi - lo) - air * u;
  for (const n of A.MAIN_BONES) TGT[n].p.y -= shift;
  const k = Math.min(1, dt * 10), want = {};
  for (const sd of on) {
    const F = TGT['foot_' + sd], st = PLANT[sd], ht = h[sd] - shift;
    const contact = air > 0.01 ? 0 : 1 - s3((ht - 0.006 * u) / (0.05 * u));
    // pinned while standing; let go when the move lifts the foot or carries it well away
    const ax = F.p.x, az = F.p.z;
    if (contact > 0.85 && !st.lock) st.lock = [ax, az];
    if (st.lock && (contact < 0.4 || Math.hypot(st.lock[0] - ax, st.lock[1] - az) > 0.32 * u)) st.lock = null;
    st.k += ((st.lock ? 1 : 0) - st.k) * (st.lock ? k : Math.min(1, dt * 6));
    if (st.lock) st.last = st.lock; else if (st.k < 0.01) st.last = null;
    const px = st.last ? (st.last[0] - ax) * st.k : 0, pz = st.last ? (st.last[1] - az) * st.k : 0;
    // onto the floor: never below it, and a standing foot reaches down to it
    const dy = ht < 0 ? -ht : -ht * contact;
    want[sd] = [F.p.x + px, F.p.y + dy, F.p.z + pz];
  }
  // a planted foot a straight leg can't reach: the knees soften (the body sinks) just enough, as a person's would
  let sink = 0;
  for (const sd of on) {
    const T = TGT['thigh_' + sd], Kb = TGT['shin_' + sd], F = TGT['foot_' + sd], w = want[sd];
    const R = (Kb.p.distanceTo(T.p) + F.p.distanceTo(Kb.p)) * 0.996, hx = w[0] - T.p.x, hz = w[2] - T.p.z, hd2 = hx * hx + hz * hz, vd = T.p.y - w[1];
    if (hd2 < R * R) sink = Math.max(sink, vd - Math.sqrt(R * R - hd2));
  }
  sink = Math.min(sink, 0.12 * u);
  if (sink > 0) for (const n of A.MAIN_BONES) TGT[n].p.y -= sink;
  for (const sd of on) {
    const F = TGT['foot_' + sd], w = want[sd], dx = w[0] - F.p.x, dy = w[1] - F.p.y, dz = w[2] - F.p.z;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1e-5) legIK(sd, dx, dy, dz);
  }
}
const FLT = {k: G.float ? 1 : 0, h: 0.4, y: 0, p: [0, 0, 0], v: [0, 0, 0], a: [0, 0, 0], al: [0, 0, 0]};
// energy effects for the superpowers: a glow in each palm and an aura round her, additive sprites and one light
const SKN = {k: 0, key: null}, FXA = [0, 0, 0, 0], FXS = [0, 0, 0, 0], MSTART = {}, PWR = {sw: 0, skin: null, gold: 0, lift: 0, g: 0, l: 0, tw: {}, hair: new THREE.Color(0xffd04a), fx: new THREE.Color(0xffe070), aura: new THREE.Color(0xffc22e), glow: 1.1, body: new THREE.Color(), bk: 0, mark: new THREE.Color(), mk: 0, pat: 0, horns: 'none', hw: 0, hornCol: new THREE.Color()};
const fxTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.9)'); g.addColorStop(0.45, 'rgba(220,220,220,0.35)'); g.addColorStop(1, 'rgba(200,200,200,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
})();
const auraTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.35, 'rgba(255,255,255,0.08)'); g.addColorStop(0.62, 'rgba(255,255,255,0.6)'); g.addColorStop(0.8, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
})();
const fxSpr = [0, 1, 2].map(() => { const m = new THREE.Sprite(new THREE.SpriteMaterial({map: fxTex, color: 0x9fe0ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0})); m.visible = false; m.renderOrder = 5; scene.add(m); return m; });
fxSpr[2].material.map = auraTex;
// the beam: a glowing core and a soft outer sheath, from between her palms straight out along her forearms
const beam = new THREE.Group(), beamGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true); beamGeo.translate(0, 0.5, 0);
const beamCore = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({color: 0xeaffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false}));
const beamGlow = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({color: 0x3aa8ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.35, side: THREE.DoubleSide}));
beam.add(beamCore, beamGlow); beam.visible = false; scene.add(beam);
const _bd = new THREE.Vector3(), _bq = new THREE.Quaternion(), _by = new THREE.Vector3(0, 1, 0);
const fxLight = new THREE.PointLight(0x7fc8ff, 0, 1.6, 2); scene.add(fxLight);
const _fxp = new THREE.Vector3(), _fxc = new THREE.Color(), FXBLUE = new THREE.Color(0x9fe0ff), FXGOLD = new THREE.Color(0xffe070), AURABLUE = new THREE.Color(0x6fb8ff), AURAGOLD = new THREE.Color(0xffc22e);
function stepFX(dt) {
  for (let k = 0; k < 4; k++) FXS[k] += (FXA[k] - FXS[k]) * Math.min(1, dt * 12);
  PWR.g += (PWR.gold - PWR.g) * Math.min(1, dt * 4); PWR.l += (Math.max(PWR.lift, PWR.gold) - 0.3 * WET.k - PWR.l) * Math.min(1, dt * 3);
  // energy turns from blue to gold as she ascends
  // the colours drift toward the transformations playing now, weighted by how far each has come
  let tws = 0; for (const k in PWR.tw) tws += PWR.tw[k];
  if (tws > 0.001) {
    const r = Math.min(1, dt * 4), th = new THREE.Color(0, 0, 0), tf = th.clone(), ta = th.clone(); let gl = 0;
    for (const k in PWR.tw) { const w = PWR.tw[k] / tws, T = TRANS[k]; th.add(_fxc.set(T.hair).multiplyScalar(w)); tf.add(_fxc.set(T.fx).multiplyScalar(w)); ta.add(_fxc.set(T.aura).multiplyScalar(w)); gl += T.glow * w; }
    PWR.hair.lerp(th, r); PWR.fx.lerp(tf, r); PWR.aura.lerp(ta, r); PWR.glow += (gl - PWR.glow) * r;
  }
  // the body transformation: skin colour and markings follow each transformation's own progress
  {
    const r = Math.min(1, dt * 3), tb = new THREE.Color(0, 0, 0), tm = tb.clone(); let bk = 0, mk = 0, bw = 0, top = null, tw = 0, hw = 0;
    for (const k in PWR.tw) {
      const T = TRANS[k], w = PWR.tw[k]; if (!T.body || w < 1e-4) continue;
      bw += w; bk += T.body.k * w; mk += T.body.mk * w; tb.add(_fxc.set(T.body.skin).multiplyScalar(w)); tm.add(_fxc.set(T.body.mark).multiplyScalar(w));
      if (w > tw) { tw = w; top = T; }
    }
    for (const k in PWR.tw) { const T = TRANS[k], w = PWR.tw[k]; if (T.horns && w > hw && !(k === PWR.skin && !S.p.formHorns && w <= PWR.sw + 1e-4)) { hw = w; PWR.horns = T.horns; PWR.hornCol.set(T.hornCol); } }
    if (bw > 1e-4) { PWR.body.lerp(tb.multiplyScalar(1 / bw), r); PWR.mark.lerp(tm.multiplyScalar(1 / bw), r); PWR.pat = top.body.pat; }
    PWR.bk += (bk - PWR.bk) * r; PWR.mk += (mk - PWR.mk) * r; PWR.hw += (hw - PWR.hw) * Math.min(1, dt * 2.5);
    U.uBodyC.value.copy(PWR.body); U.uBodyK.value = PWR.bk; U.uMarkC.value.copy(PWR.mark); U.uMarkK.value = PWR.mk; U.uPat.value = PWR.pat;
    U.uTime.value = performance.now() / 1000;
    updateHorns();
  }
  _fxc.copy(FXBLUE).lerp(PWR.fx, PWR.g); fxSpr[0].material.color.copy(_fxc); fxSpr[1].material.color.copy(_fxc);
  _fxc.copy(AURABLUE).lerp(PWR.aura, PWR.g); fxSpr[2].material.color.copy(_fxc); fxLight.color.copy(_fxc);
  beamGlow.material.color.copy(_fxc);
  if (!SK || !bonesObj.hand_L) return;
  const u = SK.pelvis.u; let lp = new THREE.Vector3(), tot = 0;
  ['hand_L', 'hand_R'].forEach((n, k) => {
    const v = FXS[k], m = fxSpr[k]; m.visible = v > 0.02 && act[n]; if (!m.visible) return;
    bonesObj[n].localToWorld(_fxp.set(0, 0.075 * u, 0.02 * u));
    const fl = 1 + 0.12 * Math.sin(time * 31 + k * 2) + 0.08 * Math.sin(time * 17 + k);
    m.position.copy(_fxp); m.scale.setScalar((0.07 + 0.13 * Math.min(1, v)) * u * fl); m.material.opacity = Math.min(0.85, v);
    lp.addScaledVector(_fxp, v); tot += v;
  });
  const a = FXS[2], m = fxSpr[2]; m.visible = a > 0.02;
  if (m.visible) { bonesObj.chest.localToWorld(_fxp.set(0, -0.05 * u, 0)); m.position.copy(_fxp).addScaledVector(_fxp.clone().sub(camera.position).normalize(), 0.35 * u); m.scale.setScalar((1.5 + 0.7 * a) * u * (1 + 0.05 * Math.sin(time * 9))); m.material.opacity = Math.min(1, 0.7 * a); }
  const bm = FXS[3]; beam.visible = bm > 0.03;
  if (beam.visible) {
    const a = bonesObj.hand_L.localToWorld(new THREE.Vector3(0, 0.07 * u, 0.02 * u)), b = bonesObj.hand_R.localToWorld(new THREE.Vector3(0, 0.07 * u, 0.02 * u)), mid = a.add(b).multiplyScalar(0.5);
    // straight out in front of her chest: across the shoulders (right to left) crossed with up
    const sl = bonesObj.upperArm_L.getWorldPosition(new THREE.Vector3()), sr = bonesObj.upperArm_R.getWorldPosition(new THREE.Vector3());
    _bd.copy(sl).sub(sr).cross(_by).normalize(); _bq.setFromUnitVectors(_by, _bd);
    const L = 4.5 * Math.min(1, bm * 1.5), r = (0.04 + 0.012 * Math.sin(time * 40)) * u * Math.min(1, bm);
    beam.position.copy(mid); beam.quaternion.copy(_bq);
    beamCore.scale.set(r, L, r); beamGlow.scale.set(r * 3.2, L, r * 3.2); beamCore.material.opacity = Math.min(1, bm); beamGlow.material.opacity = 0.35 * Math.min(1, bm);
  }
  fxLight.intensity = Math.min(0.12, tot * 0.06);
  if (tot > 0) fxLight.position.copy(lp.multiplyScalar(1 / tot));
}
function computePose(dt) {
  for (const n of A.MAIN_BONES) { PREV[n].p.copy(TGT[n].p); PREV[n].q.copy(TGT[n].q); }
  lastDt = dt;
  const want = placing ? 'still' : G.motion, rate = placing ? 1 : Math.min(1, dt * 2.5);
  for (const m in W) W[m] += ((m === want ? 1 : 0) - W[m]) * rate;
  for (const n of A.MAIN_BONES) ACC[n].fill(0);
  FXA.fill(0); PWR.gold = 0; PWR.lift = 0; PWR.tw = {};
  const off = [0, 0, 0];
  let br = 0, air = 0, rootYaw = 0, gnd = null, gndW = 0;
  for (const m in MOTIONS) {
    if (W[m] < 1e-3) continue;
    const p = sampleMotion(m, CITY.on && CITY.ph[m] != null ? CITY.ph[m] : CITY.on && m === 'jump' ? time - CITY.jumpT : time); if (!p) continue;
    const w = W[m];
    for (const n in p.r) { const r = p.r[n], acc = ACC[n]; acc[0] += r[0] * w; acc[1] += r[1] * w; acc[2] += r[2] * w; }
    if (p.off) for (let k = 0; k < 3; k++) off[k] += p.off[k] * w * SK.pelvis.u;
    br += p.br * w; air += (p.air || 0) * w; rootYaw += (p.yaw || 0) * w;
    if (p.fx) for (let k = 0; k < 4; k++) FXA[k] += (p.fx[k] || 0) * w;
    if (p.gnd && w > gndW) { gnd = p.gnd; gndW = w; }
    PWR.gold += (p.gold || 0) * w; PWR.lift += (p.lift || 0) * w; if (p.trans) PWR.tw[p.trans] = (PWR.tw[p.trans] || 0) + (p.gold || 0) * w;
  }
  // a power-up form kept as her everyday skin: it sits under any transformation that is playing
  {
    const want = S.p.form && S.p.form !== 'none' && TRANS[S.p.form] ? S.p.form : null;
    if (want && want !== SKN.key && SKN.k < 0.05) SKN.key = want;
    SKN.k += ((want && want === SKN.key ? 1 : 0) - SKN.k) * Math.min(1, dt * 2.5);
    let ts = 0; for (const k in PWR.tw) if (TRANS[k].body) ts += PWR.tw[k];
    const sw = SKN.key ? SKN.k * Math.max(0, 1 - ts) : 0; PWR.sw = sw; PWR.skin = SKN.key;
    if (sw > 1e-3) {
      PWR.tw[SKN.key] = (PWR.tw[SKN.key] || 0) + sw;
      if (S.p.formAura) { PWR.gold += 0.55 * sw; FXA[2] += 0.75 * sw; FXA[0] += 0.25 * sw; FXA[1] += 0.25 * sw; }
    }
  }
  if (CITY.on && !CITY.drive) { const lf = Math.max(-0.12, Math.min(0.22, CITY.lf)), lr = Math.max(-0.2, Math.min(0.2, CITY.lr)); ACC.pelvis[0] += lf * 0.6; ACC.chest[0] += lf * 0.4; ACC.head[0] -= lf * 0.5; ACC.pelvis[2] += lr; ACC.head[2] -= lr * 0.6; }
  if (dt > 0 && !placing) followThrough(Math.min(dt, 0.05));
  // float: ease in and out over about a second; legs hang relaxed with the toes pointed
  FLT.k += ((G.float && !placing && gndW < 0.3 ? 1 : 0) - FLT.k) * Math.min(1, dt * (gndW > 0.3 ? 4 : 2.2));
  const fl = FLT.k < 1e-3 ? 0 : s3(FLT.k);
  if (fl > 0) {
    // Buoyant drift: she is carried by a slowly wandering current (layered slow waves, never repeating) through a
    // soft spring, so she overshoots and settles like a body in water. She leans into each drift, her legs trail
    // behind it like pendulums, and her arms float out from her sides as limbs do with no weight on them.
    const u = SK.pelvis.u, t = time, h = Math.min(dt, 0.05), K = 5.5, C = 2 * 0.32 * Math.sqrt(K);
    const tg = [0.035 * u * (Math.sin(t * 0.31) + 0.6 * Math.sin(t * 0.73 + 1.3)), 0.03 * u * (Math.sin(t * 0.53 + 0.4) + 0.5 * Math.sin(t * 1.21 + 2.1)), 0.03 * u * (Math.sin(t * 0.27 + 2) + 0.5 * Math.sin(t * 0.91 + 0.7))];
    for (let k = 0; k < 3; k++) {
      const a = K * (tg[k] - FLT.p[k]) - C * FLT.v[k];
      FLT.v[k] += a * h; FLT.p[k] += FLT.v[k] * h; FLT.a[k] = a;
      FLT.al[k] += (a - FLT.al[k]) * Math.min(1, h * 2.5); // the legs feel the push a moment later
    }
    const [ax, ay, az] = FLT.al, sw = Math.sin(time * 0.9);
    ACC.pelvis[0] += (-1.6 * FLT.a[2] / u) * fl; ACC.pelvis[2] += (1.6 * FLT.a[0] / u) * fl;
    ACC.chest[0] += (0.8 * FLT.a[2] / u - 0.03) * fl; ACC.head[0] += (-0.6 * FLT.a[2] / u) * fl;
    for (const sd of FEET) {
      const m = sd === 'L' ? 1 : -1;
      ACC['thigh_' + sd][0] += (-0.08 - 0.04 * m * sw + 2.2 * az / u) * fl; ACC['thigh_' + sd][2] += (-2 * ax / u) * fl;
      ACC['shin_' + sd][0] += ((sd === 'L' ? 0.14 : 0.3) + 0.05 * m * sw + Math.max(0, 1.5 * ay / u)) * fl;
      ACC['foot_' + sd][0] += (0.6 + 0.8 * Math.max(0, az / u)) * fl;
    }
    // weightless arms: drift out from the body with the elbows soft, swaying against the drift
    for (const sd of ['L', 'R']) {
      const m = sd === 'L' ? 1 : -1;
      ACC['upperArm_' + sd][2] += m * (0.22 + 0.05 * Math.sin(t * 0.7 + m) - 1.5 * m * ax / u) * fl; ACC['upperArm_' + sd][0] += (-0.12 + 1.6 * az / u) * fl;
      ACC['forearm_' + sd][0] += (-0.3 - 0.06 * Math.sin(t * 0.9 + m)) * fl;
    }
  }
  // knees only bend one way: never past straight, and a floating leg always keeps a soft bend
  for (const sd of FEET) { const r = ACC['shin_' + sd]; r[0] = Math.max(r[0], 0.1 * fl); }
  for (const n of A.MAIN_BONES) {
    const T = TGT[n], par = A.PARENT[n], r = ACC[n];
    _q.setFromEuler(_e.set(r[0], r[1], r[2], 'YXZ'));
    if (!par) { Dq[n].copy(_q); T.p.copy(RP[n]).add(_p.set(off[0], off[1], off[2])); }
    else { Dq[n].copy(Dq[par]).multiply(_q); T.p.copy(RP[n]).sub(RP[par]).applyQuaternion(Dq[par]).add(TGT[par].p); }
    T.q.copy(Dq[n]).multiply(RQ[n]);
  }
  if (fl < 0.02) plantFeet(dt, air);
  else {
    // she hangs from her rest height: no feet on the floor, a slow breathing bob, never through the floor
    const u = SK.pelvis.u;
    let low = Infinity; for (const sd of FEET) if (act['foot_' + sd]) low = Math.min(low, footLow(sd));
    if (!isFinite(low)) low = 0;
    const lift = FLT.h * u + FLT.p[1] * fl + 0.006 * u * Math.sin(time * 2.9 + 1);
    let shift = (1 - fl) * (air * u - low) + fl * (air * u * 0.35 + lift);
    if (low + shift < 0.05 * u * fl) shift = 0.05 * u * fl - low;
    for (const n of A.MAIN_BONES) { TGT[n].p.y += shift; TGT[n].p.x += FLT.p[0] * fl; TGT[n].p.z += FLT.p[2] * fl; }
    for (const sd of FEET) { PLANT[sd].lock = null; PLANT[sd].k = 0; PLANT[sd].last = null; }
  }
  FLT.y = fl * FLT.h * SK.pelvis.u;
  ROOT.yaw = rootYaw + (CITY.on ? CITY.yaw : 0);
  _ry.setFromAxisAngle(_Y, ROOT.yaw);
  for (const n of A.MAIN_BONES) { const T = TGT[n]; T.p.applyQuaternion(_ry); T.p.x += ROOT.x; T.p.z += ROOT.z; T.q.premultiply(_ry); }
  return br;
}
function applyPose(dt) {
  const br = computePose(dt);
  for (const n of A.MAIN_BONES) { const bo = bonesObj[n]; bo.position.copy(TGT[n].p); bo.quaternion.copy(TGT[n].q); }
  bonesObj.chest.scale.set(1 + 0.012 * br, 1 + 0.004 * br, 1 + 0.024 * br);
}
// ---- fingers. A hand shape is 5 fingers (thumb first) x [curl at each of 3 joints, spread]; each motion picks one
// per hand and they blend with the motions. On top, inertia: when the hand whips toward its palm the fingers lag
// and bend back, then spring forward again, as real, loosely held fingers do.
const HS = {
  relaxed: [[0.15, 0.15, 0.2, 0], [0.2, 0.3, 0.18, 0.05], [0.26, 0.36, 0.2, 0], [0.32, 0.42, 0.24, -0.05], [0.4, 0.48, 0.28, -0.1]],
  open: [[0, 0.05, 0.05, 0.3], [0.02, 0.05, 0.03, 0.14], [0.03, 0.05, 0.03, 0.02], [0.05, 0.06, 0.04, -0.09], [0.06, 0.08, 0.05, -0.2]],
  fist: [[0.55, 0.45, 0.55, 0.15], [1.45, 1.55, 0.95, 0], [1.5, 1.6, 0.95, 0], [1.5, 1.6, 0.95, 0], [1.45, 1.55, 0.9, 0]],
  loose: [[0.35, 0.3, 0.35, 0.05], [0.75, 0.9, 0.55, 0], [0.85, 1.0, 0.6, 0], [0.9, 1.05, 0.62, 0], [0.95, 1.05, 0.6, -0.05]],
  flat: [[0.12, 0, 0.02, -0.08], [0, 0, 0, -0.03], [0, 0, 0, 0], [0, 0, 0, 0.03], [0, 0, 0, 0.06]],
  graceful: [[0.4, 0.25, 0.2, 0.05], [0.12, 0.14, 0.1, 0.07], [0.42, 0.42, 0.22, 0], [0.3, 0.3, 0.16, -0.05], [0.1, 0.12, 0.08, -0.14]],
  point: [[0.5, 0.4, 0.4, 0.1], [0, 0.02, 0.02, 0.05], [1.4, 1.5, 0.9, 0], [1.45, 1.55, 0.9, 0], [1.4, 1.5, 0.85, 0]],
  jazz: [[-0.05, 0, 0, 0.42], [-0.08, -0.05, 0, 0.24], [-0.06, -0.04, 0, 0.04], [-0.05, -0.04, 0, -0.16], [-0.04, -0.03, 0, -0.32]],
  heart: [[0.05, 0.1, 0.25, 0.45], [0.75, 0.95, 0.75, 0], [0.8, 1.0, 0.75, 0], [0.85, 1.05, 0.75, 0], [0.9, 1.05, 0.75, 0]],
  kiss: [[0.4, 0.3, 0.3, 0.05], [0.25, 0.3, 0.15, 0.03], [0.22, 0.28, 0.14, 0], [0.26, 0.32, 0.16, -0.03], [0.32, 0.38, 0.2, -0.06]]};
const DYN = { // shapes that change over time (t), from a hand's height (lift, 0 hanging to 1 overhead)
  dance: (t, lift) => mixHS(HS.relaxed, HS.open, 0.25 + 0.6 * lift),
  floreo: t => HS.open.map((r, f) => { const c = 0.55 + 0.55 * Math.sin(t * TAU * 1.2 - f * 0.8); return f ? [c, c * 0.9, c * 0.5, r[3] * 1.4] : [0.2 + 0.2 * c, 0.2, 0.2, 0.25]; }),
  jazzy: t => HS.jazz.map(r => r.map((v, k) => k === 3 ? v : v + 0.07 * Math.sin(t * TAU * 7))),
  beckon: t => { const k = 0.5 - 0.5 * Math.cos(t * TAU * 1.3); return [[0.35, 0.3, 0.3, 0.1], [0.15 + 0.9 * k, 0.2 + 1.1 * k, 0.15 + 0.7 * k, 0.05], [1.3, 1.4, 0.9, 0], [1.35, 1.45, 0.9, 0], [1.3, 1.4, 0.85, 0]]; },
  ripple: t => HS.open.map((r, f) => { if (!f) return [0.3, 0.2, 0.2, 0.15]; const c = 0.35 + 0.35 * Math.sin(t * TAU * 2.2 - f * 0.9); return [c, c * 1.1, c * 0.6, r[3] * 0.5]; }),
  snap: t => { const k = Math.exp(-((t * 1.8) % 1) * 9); return [[0.45 + 0.25 * k, 0.3, 0.3, 0.12 - 0.1 * k], [0.4 + 0.5 * k, 0.5, 0.3, 0.05], [0.55 - 0.45 * k, 0.5 - 0.4 * k, 0.3, 0], [1.2, 1.3, 0.8, 0], [1.25, 1.35, 0.8, 0]]; }};
HS.grip = [[0.5, 0.4, 0.5, 0.12], [1.15, 1.25, 0.8, 0], [1.2, 1.3, 0.8, 0], [1.2, 1.3, 0.8, 0], [1.15, 1.25, 0.8, 0]];
const mixHS = (a, b, k) => a.map((r, f) => r.map((v, i) => v + (b[f][i] - v) * k));
const HANDS = {ascend2: 'fist', emerald: 'fist', azure: 'graceful', rose: 'fist', solar: 'open', demoness: 'loose', glacier: 'graceful', stone: 'fist', golden: 'graceful', voidform: 'loose', serpent: 'fist', cyber: 'open', cosmic: 'graceful', angelic: 'graceful', unicorn: 'graceful', ascend: 'fist', inferno: 'fist', frost: 'graceful', shadow: 'loose', storm: 'open', celestial: 'open', tornado: 'open', superpunch: ['fist', 'fist'], superspeed: 'flat', fireball: ['loose', 'open'], shield: 'fist', lightning: 'open', meditate: 'graceful', telekinesis: 'open', beam: 'open', flycircle: ['fist', 'fist'], fly: ['flat', 'fist'], hover: 'graceful', charge: 'fist', blast: 'open', forcepush: 'open', levspin: 'graceful', boxing: 'fist', run: 'loose', jump: 'loose', cheer: 'fist', jacks: 'open', wave: ['relaxed', 'open'], stretch: 'open', yoga: 'flat', squat: 'loose',
  vogue: 'flat', robot: 'flat', tutting: 'flat', flamenco: 'floreo', belly: 'graceful', hula: 'graceful', bollywood: 'graceful', waltz: 'graceful', tango: 'graceful', ballet: 'graceful',
  contemporary: 'dance', jazz: 'jazzy', charleston: 'jazzy', cancan: 'jazzy', hiphop: 'loose', toprock: 'loose', disco: ['relaxed', 'point'], sultry: 'graceful', bodyroll: 'graceful',
  pose: 'graceful', snap: 'snap', bhangra: 'open', tease: 'graceful', lookback: 'graceful', blowkiss: ['relaxed', 'kiss'], shy: 'relaxed', hippop: 'graceful', hairflip: 'graceful', hairtwirl: ['graceful', 'relaxed'], beckon: ['graceful', 'beckon'], shoulders: 'relaxed',
  lazystretch: 'open', heart: 'heart', giggle: ['relaxed', 'kiss'], fingerwave: ['graceful', 'ripple'], leanin: 'relaxed', catwalk: 'relaxed', walk: 'relaxed', idle: 'relaxed', still: 'relaxed', turn: 'relaxed'};
const FING = {L: {c: HS.relaxed.map(r => r.slice()), th: 0, tv: 0, pp: null, p: null}, R: {c: HS.relaxed.map(r => r.slice()), th: 0, tv: 0, pp: null, p: null}};
const _fq = new THREE.Quaternion(), _fd = new THREE.Quaternion(), _fn = new THREE.Vector3(), _fa = new THREE.Vector3();
function handShape(m, sd, lift) {
  let h = HANDS[m] ?? 'dance'; if (Array.isArray(h)) h = h[sd === 'L' ? 0 : 1];
  if (world) h = 'relaxed';
  return DYN[h] ? DYN[h](time, lift) : HS[h];
}
function poseFingers(dt) {
  const u = SK.pelvis.u;
  for (const sd of ['L', 'R']) {
    const F = FING[sd], hn = 'hand_' + sd, hb = bonesObj[hn];
    const lift = s3((hb.position.y - bonesObj.chest.position.y + 0.1 * u) / (0.5 * u));
    // the target shape: the motions' shapes, weighted as the motions are
    const tgt = HS.relaxed.map(() => [0, 0, 0, 0]); let tot = 0;
    for (const m in W) { const w = world ? (m === 'still' ? 1 : 0) : W[m]; if (w < 1e-3) continue; const S2 = handShape(m, sd, lift); tot += w; for (let f = 0; f < 5; f++) for (let i = 0; i < 4; i++) tgt[f][i] += S2[f][i] * w; }
    const k = Math.min(1, dt * 14);
    for (let f = 0; f < 5; f++) for (let i = 0; i < 4; i++) F.c[f][i] += (tgt[f][i] / (tot || 1) - F.c[f][i]) * k;
    // the hand's world rotation since rest, and its acceleration along the palm normal
    _fd.copy(hb.quaternion).multiply(RQi[hn]);
    const pos = hb.position.clone();
    if (dt > 0 && F.p && F.pp) {
      _fa.set(pos.x - 2 * F.p.x + F.pp.x, pos.y - 2 * F.p.y + F.pp.y, pos.z - 2 * F.p.z + F.pp.z).divideScalar(dt * dt);
      _fn.set(...SK['f31_' + sd].R[2]).applyQuaternion(_fd);
      const an = Math.max(-60, Math.min(60, _fa.dot(_fn))), wn = 22, z = 0.35, steps = Math.max(1, Math.ceil(dt * 240)), h = dt / steps;
      for (let i = 0; i < steps; i++) { F.tv += (wn * wn * (-0.011 * an - F.th) - 2 * z * wn * F.tv) * h; F.th += F.tv * h; }
      F.th = Math.max(-0.45, Math.min(0.5, F.th));
    }
    if (dt > 0) { F.pp = F.p; F.p = pos; }
    for (let f = 0; f < 5; f++) {
      let par = hn; _fq.copy(_fd);
      for (let j = 0; j < 3; j++) {
        const n = `f${f + 1}${j + 1}_${sd}`, bo = bonesObj[n];
        bo.position.copy(RP[n]).sub(RP[par]).applyQuaternion(_fq).add(bonesObj[par].position);
        const curl = Math.max(-0.4, F.c[f][j] + F.th * (f ? [1, 0.7, 0.45][j] : 0.3)), spr = j ? 0 : F.c[f][3] * (sd === 'L' ? 1 : -1) * FSPR;
        _q.setFromEuler(_e.set(-curl, 0, spr, 'ZXY')); // the bone frames' x points so that negative is toward the palm
        bo.quaternion.copy(_fq).multiply(RQ[n]).multiply(_q);
        _fq.copy(bo.quaternion).multiply(RQi[n]); par = n;
      }
    }
  }
}
const FSPR = -1; // spread direction, checked on the model
const WET = {k: 0};
const _dp = {L: new THREE.Vector3(), R: new THREE.Vector3()}, _dc = new THREE.Color(0.3, 0.26, 0.2);
// ---- effects: one pool of glowing particles, flashes, rings, streaks, bolts and projectiles ----
const PN_ = 1400, pP = new Float32Array(PN_ * 3), pC = new Float32Array(PN_ * 3), pV = new Float32Array(PN_ * 3), pL = new Float32Array(PN_), pM = new Float32Array(PN_), pB = new Float32Array(PN_ * 3), pG = new Float32Array(PN_);
const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pP, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pC, 3));
const pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({size: 0.03, map: fxTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true}));
pPts.frustumCulled = false; pPts.renderOrder = 6; scene.add(pPts);
let pNext = 0;
function emit(p, v, col, life, grav = 1) {
  const i = pNext; pNext = (pNext + 1) % PN_;
  pP.set([p.x, p.y, p.z], i * 3); pV.set([v.x, v.y, v.z], i * 3); pB.set([col.r, col.g, col.b], i * 3); pL[i] = life; pM[i] = life; pG[i] = grav;
}
const FXL = []; // live one-shot effects: {t, life, obj, step(k), done()}
function addFX(obj, life, step) { scene.add(obj); FXL.push({t: 0, life, obj, step}); }
function flash(p, col, size, life = 0.22) {
  life *= 1.7; size *= 1.5;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: fxTex, color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false})); s.position.copy(p); s.renderOrder = 7;
  addFX(s, life, k => { s.scale.setScalar(size * (0.5 + 1.2 * k)); s.material.opacity = (1 - k) ** 1.5; });
}
function ring(p, n, col, size, life = 0.45) {
  life *= 1.5;
  const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide}));
  m.position.copy(p); m.lookAt(_v1.copy(p).add(n)); m.renderOrder = 7;
  addFX(m, life, k => { m.scale.setScalar(size * (0.1 + k)); m.material.opacity = 0.9 * (1 - k) ** 2; });
}
function streak(p, dir, col, size) {
  // a slash: a bright crescent across the blow, drawn on in a flash and fading
  const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 40, 1, 0, 2.2), new THREE.MeshBasicMaterial({color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide}));
  m.position.copy(p); m.lookAt(_v1.copy(p).sub(dir)); m.rotateZ(Math.random() * TAU); m.translateX(-size * 0.55); m.translateY(-size * 0.4); m.renderOrder = 7;
  addFX(m, 0.5, k => { m.scale.setScalar(size * (0.9 + 0.25 * k)); m.material.opacity = k < 0.15 ? k / 0.15 : (1 - k) ** 1.4; });
}
function bolt(p, col) {
  const N = 14, pos = new Float32Array(N * 3), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false})), l2 = l.clone(); l2.material = l.material.clone();
  const grp = new THREE.Group(); grp.add(l, l2); const top = new THREE.Vector3(p.x + (Math.random() - 0.5) * 0.6, p.y + 2.2, p.z + (Math.random() - 0.5) * 0.6);
  const zig = (arr, j) => { for (let i = 0; i < N; i++) { const t = i / (N - 1), w = Math.sin(Math.PI * t) * 0.09; arr[i * 3] = top.x + (p.x - top.x) * t + (Math.random() - 0.5) * w; arr[i * 3 + 1] = top.y + (p.y - top.y) * t; arr[i * 3 + 2] = top.z + (p.z - top.z) * t + (Math.random() - 0.5) * w; } };
  addFX(grp, 0.55, k => { zig(pos, 0); g.attributes.position.needsUpdate = true; const o = Math.random() < 0.3 ? 0.2 : 1 - k; l.material.opacity = o; l2.material.opacity = o * 0.6; l2.position.set(0.004, 0, 0.004); });
}
function burst(p, n, col, count, speed, life, grav = 1, spread = 1) {
  count = Math.round(count * 1.4); life *= 1.4;
  for (let i = 0; i < count; i++) {
    _v2.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(spread).add(n).normalize().multiplyScalar(speed * (0.35 + Math.random() * 0.9));
    _hc.set(col).offsetHSL((Math.random() - 0.5) * 0.04, 0, (Math.random() - 0.5) * 0.15);
    emit(p, _v2, _hc, life * (0.6 + Math.random() * 0.6), grav);
  }
}
// ---- more superpowers: each one is a timed move (lt = seconds since it started) with one-shot effects fired by stepPowerFX ----
const pLt = k => time - (MSTART[k] ?? time);
const legsTuck = (k, s = 0) => ({thigh_L: [-0.1 - 0.9 * k, 0, 0.05], thigh_R: [-0.15 - 0.8 * k, 0, -0.05], shin_L: [0.15 + 1.4 * k, 0, 0], shin_R: [0.35 + 1.2 * k, 0, 0], foot_L: [0.6 + s, 0, 0], foot_R: [0.6 + s, 0, 0]});
Object.assign(MOTIONS, {
  quake(t) {
    // ground slam: she rises with both fists raised, then drops and drives them into the floor in a shockwave (3 s)
    const ph = (pLt('quake') % 3) / 3, up = sm3(ph / 0.4) * (1 - sm3((ph - 0.44) / 0.08)), sl = sm3((ph - 0.44) / 0.08) * (1 - sm3((ph - 0.75) / 0.25));
    const H = {u: [-2.75, 0, 0.45], f: -0.7, h: [0, 0, 0]}, D = {u: [-0.75, 0, 0.12], f: -0.15, h: [0.3, 0, 0]};
    const arm = sd => sl > 0.01 ? armTo(sd, H, D, sl) : armTo(sd, AP.rest, H, up), sh = up * 0.006 * Math.sin(t * 60);
    return {br: 0, lift: 0.5 * up, fx: [0.3 + 1.2 * up, 0.3 + 1.2 * up, 0.2 + 0.8 * up + 1.2 * sl, 0], off: [sh, 0, 0], air: 0.3 + 0.45 * up - 0.22 * sl, r: {
      pelvis: [0.1 * sl, 0, 0], abdomen: [0.15 * sl, 0, 0], chest: [-0.2 * up + 0.45 * sl + sh, 0, 0], neck: [0.2 * sl, 0, 0], head: [-0.3 * up + 0.1 * sl, 0, 0],
      ...arm('L'), ...arm('R'), ...legsTuck(0.25 * up + 0.75 * sl)}};
  },
  nova(t) {
    // nova burst: she curls into a ball gathering light, then explodes open, arms and legs flung wide (3.5 s)
    const ph = (pLt('nova') % 3.5) / 3.5, c = sm3(ph / 0.45) * (1 - sm3((ph - 0.5) / 0.06)), o = sm3((ph - 0.5) / 0.06) * (1 - sm3((ph - 0.8) / 0.2));
    const C = {u: [-0.6, -0.3, 0.3], f: -2.2, h: [0.3, 0, 0]}, O = {u: [-1.6, 0, 1.6], f: -0.05, h: [0, 0, -0.3]}, tr = c * 0.01 * Math.sin(t * 55);
    const arm = sd => o > 0.01 ? armTo(sd, C, O, o) : armTo(sd, AP.rest, C, c);
    return {br: 0, lift: 0.8 * o, fx: [0.4 + 1.4 * c, 0.4 + 1.4 * c, 0.3 + 1.2 * c + 2.2 * o, 0], off: [tr, 0, 0], air: 0.5 + 0.1 * o, r: {
      pelvis: [0.3 * c - 0.1 * o, 0, 0], abdomen: [0.3 * c, 0, 0], chest: [0.35 * c - 0.3 * o + tr, 0, 0], neck: [0.3 * c - 0.2 * o, 0, 0], head: [0.4 * c - 0.45 * o, 0, 0],
      ...arm('L'), ...arm('R'), thigh_L: [-1.3 * c - 0.1 * o, 0, 0.05 + 0.45 * o], thigh_R: [-1.2 * c - 0.1 * o, 0, -0.05 - 0.45 * o],
      shin_L: [2.0 * c + 0.1 * o, 0, 0], shin_R: [1.9 * c + 0.1 * o, 0, 0], foot_L: [0.6, 0, 0], foot_R: [0.6, 0, 0]}};
  },
  thunderclap(t) {
    // thunder clap: arms swing wide, then clap together overhead; lightning answers from the sky (2.4 s)
    const ph = (pLt('thunderclap') % 2.4) / 2.4, w = sm3(ph / 0.35) * (1 - sm3((ph - 0.4) / 0.08)), cl = sm3((ph - 0.4) / 0.08) * (1 - sm3((ph - 0.8) / 0.2));
    const Wd = {u: [-1.2, 0, 1.7], f: -0.1, h: [0, 0, 0]}, Cl = {u: [-2.75, 0, -0.05], f: -0.35, h: [0, 0, 0.2]};
    const arm = sd => cl > 0.01 ? armTo(sd, Wd, Cl, cl) : armTo(sd, AP.rest, Wd, w);
    return {br: 0, lift: 0.3 + 0.5 * cl, fx: [0.3 + 0.5 * w + 1.4 * cl, 0.3 + 0.5 * w + 1.4 * cl, 0.3 + 0.9 * cl, 0], off: [0, 0, 0], air: 0.4, r: {
      pelvis: [0, 0, 0], chest: [-0.12 * w - 0.2 * cl, 0, 0], head: [-0.15 * w - 0.35 * cl, 0, 0], ...arm('L'), ...arm('R'), ...legsTuck(0.15)}};
  },
  stream(t) {
    // energy stream: both palms pushed forward, a steady river of sparks pouring from them; she leans into the recoil
    const lt = pLt('stream'), k = sm3(lt / 0.6), q = Math.sin(t * 23) * 0.004 * k;
    const P = {u: [-1.5, -0.25, 0.12], f: -0.12, h: [-1.1, 0, 0]};
    return {br: 0, lift: 0.4 * k, fx: [0.6 + 0.7 * k, 0.6 + 0.7 * k, 0.4 * k, 0], off: [q, 0, -0.03 * k], air: 0.4, r: {
      pelvis: [-0.04, 0, 0], chest: [0.1 * k + q * 3, 0, 0], head: [0.05, 0, 0], ...armTo('L', AP.rest, P, k), ...armTo('R', AP.rest, P, k), ...legsTuck(0.2)}};
  },
  orbit(t) {
    // spiral orbs: her hands circle in front of her, opposite to each other, trailing sparks like two orbiting stars
    const a = t * 3.4, k = sm3(pLt('orbit') / 0.6), s = Math.sin(a), c = Math.cos(a);
    const L = {u: [-1.1 + 0.45 * s, -0.2, 0.55 + 0.35 * c], f: -0.9 - 0.3 * c, h: [-0.3, 0, 0]}, Rr = {u: [-1.1 - 0.45 * s, -0.2, 0.55 - 0.35 * c], f: -0.9 + 0.3 * c, h: [-0.3, 0, 0]};
    return {br: 0.3 * s, lift: 0.35, fx: [1.0, 1.0, 0.45, 0], off: [0, 0.02 * Math.sin(t * 1.3), 0], air: 0.45, r: {
      pelvis: [0, 0.08 * s, 0], chest: [0.05, 0.12 * s, 0], head: [0.1, -0.1 * s, 0], ...armTo('L', AP.rest, L, k), ...armTo('R', AP.rest, Rr, k), ...legsTuck(0.2)}};
  },
  launch(t) {
    // sky launch: a deep crouch, then she shoots straight up trailing light and drifts back down (3.6 s)
    const ph = (pLt('launch') % 3.6) / 3.6, cr = sm3(ph / 0.25) * (1 - sm3((ph - 0.27) / 0.05)), up = sm3((ph - 0.27) / 0.18) * (1 - sm3((ph - 0.55) / 0.45));
    const U = {u: [-2.9, 0, 0.25], f: -0.05, h: [0, 0, 0]}, Cr = {u: [0.2, 0, 0.35], f: -0.6, h: [0, 0, 0]};
    const arm = sd => up > 0.01 ? armTo(sd, Cr, U, Math.min(1, up * 1.5)) : armTo(sd, AP.rest, Cr, cr);
    return {br: 0, lift: up, fx: [0.3 + 0.8 * up, 0.3 + 0.8 * up, 0.2 + 0.6 * cr + 0.6 * up, 0], off: [0, 0, 0], air: 0.3 - 0.12 * cr + 1.6 * up, r: {
      pelvis: [0.2 * cr, 0, 0], chest: [0.3 * cr - 0.15 * up, 0, 0], head: [0.1 * cr - 0.3 * up, 0, 0], ...arm('L'), ...arm('R'),
      thigh_L: [-1.1 * cr - 0.02, 0, 0.1 * cr], thigh_R: [-1.1 * cr - 0.05, 0, -0.1 * cr], shin_L: [2.0 * cr + 0.08, 0, 0], shin_R: [2.0 * cr + 0.1, 0, 0], foot_L: [0.2 + 0.5 * up, 0, 0], foot_R: [0.2 + 0.5 * up, 0, 0]}};
  },
  pulse(t) {
    // pulse wave: she draws her palms in to her chest and thrusts them out, sending a ring of force forward (2 s)
    const ph = (pLt('pulse') % 2) / 2, d = sm3(ph / 0.35) * (1 - sm3((ph - 0.38) / 0.07)), p = sm3((ph - 0.38) / 0.07) * (1 - sm3((ph - 0.75) / 0.25));
    const In = {u: [-0.7, -0.5, 0.25], f: -2.0, h: [-0.9, 0, 0]}, Out = {u: [-1.5, -0.2, 0.15], f: -0.05, h: [-1.2, 0, 0]};
    const arm = sd => p > 0.01 ? armTo(sd, In, Out, p) : armTo(sd, AP.rest, In, d);
    return {br: 0, lift: 0.3 * p, fx: [0.3 + 1.0 * d + 1.2 * p, 0.3 + 1.0 * d + 1.2 * p, 0.2 + 0.6 * p, 0], off: [0, 0, -0.04 * p], air: 0.4, r: {
      pelvis: [0, 0.15 * d - 0.1 * p, 0], chest: [-0.1 * d + 0.12 * p, 0.2 * d - 0.15 * p, 0], head: [0.05, 0, 0], ...arm('L'), ...arm('R'), ...legsTuck(0.2)}};
  },
  starfall(t) {
    // starfall: arms raised to the sky, she calls down a rain of falling stars and lightning around her
    const k = sm3(pLt('starfall') / 0.8), b = Math.sin(t * 1.4), U = {u: [-2.6, 0, 0.75 + 0.05 * b], f: -0.2, h: [-0.2, 0, 0]};
    return {br: 0.4 * b, lift: 0.6 * k, fx: [0.8 * k, 0.8 * k, 0.6 + 0.4 * k, 0], off: [0, 0.03 * b, 0], air: 0.55 + 0.04 * b, r: {
      pelvis: [-0.05, 0, 0], chest: [-0.2 * k, 0, 0], neck: [-0.15 * k, 0, 0], head: [-0.45 * k, 0, 0], ...armTo('L', AP.rest, U, k), ...armTo('R', AP.rest, U, k), ...legsTuck(0.12)}};
  }});
for (const k of ['quake', 'nova', 'thunderclap', 'stream', 'orbit', 'launch', 'pulse', 'starfall']) W[k] = 0;
Object.assign(HANDS, {quake: 'fist', nova: 'fist', thunderclap: 'open', stream: 'open', orbit: 'open', launch: 'open', pulse: 'open', starfall: 'open'});
// one-shot and continuous effects for those powers, fired as each move crosses its moments
const PFX = {
  quake: {P: 3, at: [[0.52, B => { const f = B('foot_L').lerp(B('foot_R'), 0.5); f.y = 0.02; const c = pcol(); ring(f, _UP, c, 1.8, 0.7); ring(f, _UP, c, 1.1, 0.5); burst(f, _UP, c, 40, 2.2, 0.8, 0.6, 0.8); flash(B('hand_L').lerp(B('hand_R'), 0.5), c, 0.7); }]]},
  nova: {P: 3.5, at: [[0.5, B => { const p = B('chest'), c = pcol(); flash(p, c, 1.6, 0.4); ring(p, _v4.set(0, 0, 1), c, 1.6, 0.6); ring(p, _UP, c, 1.4, 0.6); burst(p, _UP, c, 60, 2.6, 0.9, 0, 3); }]]},
  thunderclap: {P: 2.4, at: [[0.47, B => { const p = B('hand_L').lerp(B('hand_R'), 0.5), c = '#cfe9ff'; flash(p, c, 0.9); ring(p, _UP, c, 1.2, 0.5);
    for (let i = 0; i < 4; i++) { const a = Math.random() * TAU, r = 0.7 + Math.random() * 0.8; bolt(_v4.set(Math.cos(a) * r + p.x, 0.02, Math.sin(a) * r + p.z), c); } }]]},
  launch: {P: 3.6, at: [[0.28, B => { const f = B('foot_L').lerp(B('foot_R'), 0.5), c = pcol(); f.y = 0.02; ring(f, _UP, c, 1.4, 0.6); burst(f, _UP, c, 30, 1.6, 0.6, 0.3, 1.2); }]],
    run: (dt, ph, B) => { if (ph > 0.28 && ph < 0.5) for (const s of ['foot_L', 'foot_R']) burst(B(s), _v4.set(0, -1, 0), pcol(), 2, 0.8, 0.5, 0.2, 0.4); }},
  pulse: {P: 2, at: [[0.42, B => { const p = B('hand_L').lerp(B('hand_R'), 0.5), d = B('hand_L').sub(B('chest')).setY(0).normalize(), c = pcol();
    for (let i = 0; i < 3; i++) setTimeout(() => ring(p.clone().addScaledVector(d, 0.3 + 0.45 * i), d, c, 0.5 + 0.35 * i, 0.5), i * 90); flash(p, c, 0.6); }]]},
  stream: {run: (dt, ph, B) => { const c = pcol(), d = B('hand_L').sub(B('chest')).setY(0).normalize(); for (const s of ['hand_L', 'hand_R']) burst(B(s), d, c, 3, 2.6, 0.7, 0, 0.18); }},
  orbit: {run: (dt, ph, B) => { const c = pcol(); for (const s of ['hand_L', 'hand_R']) burst(B(s), _v4.set(0, 0, 0), c, 2, 0.15, 0.6, -0.1, 1); }},
  starfall: {run: (dt, ph, B) => { const p = B('pelvis'), c = pcol();
    if (Math.random() < dt * 5) { const a = Math.random() * TAU, r = 0.6 + Math.random() * 1.4, q = _v4.set(p.x + Math.cos(a) * r, 0.02, p.z + Math.sin(a) * r); flash(q, c, 0.5, 0.3); ring(q, _UP, c, 0.6, 0.4); burst(q, _UP, c, 10, 1.2, 0.6, 0.5, 0.8); }
    if (Math.random() < dt * 0.8) { const a = Math.random() * TAU, r = 0.8 + Math.random(); bolt(_v4.set(p.x + Math.cos(a) * r, 0.02, p.z + Math.sin(a) * r), '#dff0ff'); }
    if (Math.random() < dt * 25) { const a = Math.random() * TAU, r = Math.random() * 1.8; emit(_v4.set(p.x + Math.cos(a) * r, 2.6, p.z + Math.sin(a) * r), _v3.set(0, -2.5, 0), _hc.set(c), 1.1, 0); } }}};
const _UP = new THREE.Vector3(0, 1, 0), _v4 = new THREE.Vector3(), _pfxc = new THREE.Color();
const pcol = () => _pfxc.copy(fxSpr[0].material.color).getStyle();
let pfxPrev = {};
function stepPowerFX(dt) {
  const k = G.motion, D = PFX[k];
  if (!D || !rig || world || (W[k] ?? 0) < 0.5) { pfxPrev = {}; return; }
  const B = n => bonesObj[n].getWorldPosition(new THREE.Vector3()), lt = pLt(k);
  const ph = D.P ? (lt % D.P) / D.P : 0, prev = pfxPrev[k];
  if (D.at && prev !== undefined) for (const [x, f] of D.at) if ((prev < x && ph >= x) || (ph < prev && (prev < x || ph >= x))) f(B);
  if (D.run && !PERF.on || D.run && Math.random() < 0.5) D.run(dt, ph, B);
  pfxPrev = {[k]: ph};
}
function stepParticles(dt) {
  for (let i = FXL.length - 1; i >= 0; i--) {
    const f = FXL[i]; f.t += dt; const k = Math.min(1, f.t / f.life);
    f.step(k);
    if (k >= 1) { scene.remove(f.obj); f.obj.traverse(o => { o.geometry?.dispose(); if (o.material) o.material.dispose?.(); }); FXL.splice(i, 1); }
  }
  for (let i = 0; i < PN_; i++) {
    if (pL[i] <= 0) { if (pM[i]) { pC[i * 3] = pC[i * 3 + 1] = pC[i * 3 + 2] = 0; pM[i] = 0; } continue; }
    pL[i] -= dt; const j = i * 3, a = Math.max(0, pL[i] / pM[i]);
    pV[j + 1] -= 9.8 * pG[i] * dt * 0.35; const dr = Math.exp(-dt * 2.5); pV[j] *= dr; pV[j + 1] *= dr; pV[j + 2] *= dr;
    pP[j] += pV[j] * dt; pP[j + 1] += pV[j + 1] * dt; pP[j + 2] += pV[j + 2] * dt;
    if (pP[j + 1] < 0.005) { pP[j + 1] = 0.005; pV[j + 1] *= -0.3; }
    pC[j] = pB[j] * a; pC[j + 1] = pB[j + 1] * a; pC[j + 2] = pB[j + 2] * a;
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}
// ---- sound: every effect is synthesised live with WebAudio (no sound files) ----
const SFX = (() => {
  let ac = null, out = null, comp = null, hum = null, noiseBuf = null, on = true, vol = 0.6;
  const ctx = () => {
    if (!on) return null;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      ac = new AC(); comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
      out = ac.createGain(); out.gain.value = vol; out.connect(comp); comp.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  };
  const env = (g, t, a, peak, hold, rel) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel); };
  const noise = (t, dur, type, f0, f1, q, peak, a = 0.01, dest = out) => {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ac.createGain(); env(g, t, a, peak, Math.max(0, dur - a - 0.08), 0.08);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.1);
  };
  const tone = (t, dur, type, f0, f1, peak, a = 0.01, dest = out) => {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ac.createGain(); env(g, t, a, peak, Math.max(0, dur - a - 0.1), 0.1);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.15);
  };
  const crackle = (t, dur, peak) => { for (let i = 0; i < dur * 22; i++) { const s = t + Math.random() * dur; noise(s, 0.03 + Math.random() * 0.05, 'highpass', 2500 + Math.random() * 3000, 1800, 0.7, peak * (0.4 + Math.random() * 0.6), 0.002); } };
  // the flavour of a transformation picks its sound: electric, fiery, serene or a deep roar
  const flavour = T => T.zap || T.flick >= 0.6 ? 'zap' : T.calm ? 'calm' : T.pose === 'flame' || /ff[3-7]/.test(T.aura) ? 'fire' : 'roar';
  function stopHum(fade = 0.6) {
    if (!hum || !ac) return; const h = hum; hum = null; const t = ac.currentTime;
    h.g.gain.cancelScheduledValues(t); h.g.gain.setValueAtTime(h.g.gain.value, t); h.g.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    for (const n of h.nodes) try { n.stop(t + fade + 0.05); } catch (e) {}
    clearInterval(h.iv);
  }
  function startHum(t, base, kind, level) {
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + 0.8); g.connect(out);
    const nodes = [], lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = kind === 'calm' ? 0.25 : 5.5; lg.gain.value = level * 0.35; lfo.connect(lg); lg.connect(g.gain); lfo.start(t); nodes.push(lfo);
    const ratios = kind === 'calm' ? [1, 1.5, 2, 2.52] : [1, 1.007, 2.01];
    for (const r of ratios) { const o = ac.createOscillator(); o.type = kind === 'calm' ? 'sine' : 'sawtooth'; o.frequency.value = base * r; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'calm' ? 2400 : 520; const og = ac.createGain(); og.gain.value = 1 / ratios.length; o.connect(f); f.connect(og); og.connect(g); o.start(t); nodes.push(o); }
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; const nf = ac.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = kind === 'fire' ? 380 : kind === 'zap' ? 3200 : 900; nf.Q.value = 0.8; const ng = ac.createGain(); ng.gain.value = kind === 'calm' ? 0.25 : 0.9; s.connect(nf); nf.connect(ng); ng.connect(g); s.start(t); nodes.push(s);
    const h = {g, nodes, iv: 0}; hum = h;
    if (kind === 'zap') h.iv = setInterval(() => { if (hum === h && ac) crackle(ac.currentTime, 0.4, 0.22); }, 450);
  }
  function transform(key) {
    const T = TRANS[key]; if (!T || !ctx()) return; stopHum(0.3);
    const t = ac.currentTime, k = flavour(T), base = k === 'calm' ? 130 : k === 'zap' ? 70 : 55;
    // 0 - 2.4 s: the charge: a rising rumble and whine as she gathers power
    noise(t, 2.4, 'lowpass', 120, 900, 1.2, 0.5, 0.4);
    tone(t + 0.2, 2.2, k === 'calm' ? 'sine' : 'sawtooth', base, base * 4, 0.12, 1.2);
    tone(t + 0.6, 1.8, 'sine', 300, 1400, 0.07, 1.0);
    if (k === 'zap') crackle(t + 0.8, 1.6, 0.35);
    // 2.4 s: the burst, a boom with a bright shimmer on top
    const b = t + 2.4;
    tone(b, 1.2, 'sine', 120, 32, 0.9, 0.005); noise(b, 1.4, 'lowpass', 2200, 90, 0.9, 0.8, 0.005);
    noise(b, 1.8, 'highpass', 6000, 3000, 0.6, k === 'calm' ? 0.35 : 0.2, 0.01);
    if (k === 'calm') for (const [i, f] of [523, 659, 784, 1047].entries()) tone(b + i * 0.08, 2.2, 'sine', f, f, 0.08, 0.05);
    if (k === 'zap') crackle(b, 0.6, 0.6);
    if (k === 'fire') noise(b + 0.2, 1.6, 'bandpass', 400, 200, 0.6, 0.45, 0.1);
    // then the aura's hum for as long as she holds the form
    startHum(b + 0.4, base, k, k === 'calm' ? 0.07 : 0.09);
  }
  const POWER = {
    fly: 'whoosh', hover: 'hum', flycircle: 'whoosh', superspeed: 'whoosh', levspin: 'whoosh', tornado: 'wind',
    charge: 'charge', meditate: 'calm', shield: 'shield', telekinesis: 'calm', forcepush: 'push', superpunch: 'push',
    blast: 'blast', fireball: 'fire', beam: 'beam', lightning: 'zap',
    quake: 'charge', nova: 'charge', thunderclap: 'zap', stream: 'beam', orbit: 'calm', launch: 'whoosh', pulse: 'push', starfall: 'zap'};
  function power(key) {
    if (!ctx()) return; stopHum(0.3);
    const t = ac.currentTime, k = POWER[key] || 'whoosh';
    if (k === 'whoosh' || k === 'wind') { noise(t, 1.2, 'bandpass', 300, 1800, 1.2, 0.45, 0.25); startHum(t + 0.6, 60, k === 'wind' ? 'fire' : 'roar', 0.05); }
    else if (k === 'hum' || k === 'calm') { tone(t, 1.5, 'sine', 220, 440, 0.08, 0.6); startHum(t + 0.4, 110, 'calm', 0.06); }
    else if (k === 'charge') { noise(t, 2, 'lowpass', 100, 800, 1, 0.45, 0.5); tone(t, 2, 'sawtooth', 50, 180, 0.1, 1); startHum(t + 1.6, 55, 'roar', 0.08); }
    else if (k === 'shield') { tone(t, 0.9, 'sine', 180, 900, 0.18, 0.05); tone(t + 0.05, 0.9, 'triangle', 360, 1800, 0.06, 0.05); startHum(t + 0.6, 220, 'calm', 0.05); }
    else if (k === 'push') { noise(t + 0.35, 0.5, 'lowpass', 1500, 80, 1, 0.8, 0.005); tone(t + 0.35, 0.6, 'sine', 140, 40, 0.6, 0.005); }
    else if (k === 'zap') { crackle(t, 1.5, 0.5); startHum(t + 0.3, 70, 'zap', 0.05); }
    else { // blast, fireball, beam: a charge, then a release
      noise(t, 0.7, 'lowpass', 200, 1400, 1, 0.35, 0.3); tone(t, 0.7, 'sawtooth', 80, 320, 0.08, 0.5);
      noise(t + 0.7, 0.9, k === 'fire' ? 'bandpass' : 'lowpass', 2400, 120, 0.8, 0.7, 0.005);
      if (k === 'beam') startHum(t + 0.7, 90, 'zap', 0.06);
    }
  }
  // blows: a short body thud, a metal ring for blades, a sizzle for fire and ice
  function hit(fx, str = 1) {
    if (!ctx()) return; const t = ac.currentTime, s = Math.min(1.4, 0.4 + str * 0.5);
    tone(t, 0.18, 'sine', 150, 50, 0.6 * s, 0.003); noise(t, 0.12, 'lowpass', 1800, 300, 0.8, 0.5 * s, 0.002);
    if (fx === 'slash' || fx === 'stab') { tone(t, 0.5, 'triangle', 2400, 2300, 0.06 * s, 0.002); noise(t, 0.15, 'highpass', 5000, 3000, 0.7, 0.25 * s, 0.002); }
    if (fx === 'fire' || fx === 'ice' || fx === 'energy' || fx === 'shock') noise(t, 0.5, 'highpass', 3500, 1500, 0.6, 0.3 * s, 0.01);
    if (fx === 'shock') crackle(t, 0.4, 0.4);
  }
  const swing = () => { if (ctx()) noise(ac.currentTime, 0.18, 'bandpass', 700, 2200, 1.5, 0.18, 0.04); };
  const down = () => { if (!ctx()) return; stopHum(0.4); const t = ac.currentTime; tone(t, 1.2, 'sawtooth', 220, 55, 0.12, 0.02); noise(t + 0.4, 0.4, 'lowpass', 600, 80, 1, 0.6, 0.005); };
  const revive = () => { if (!ctx()) return; const t = ac.currentTime; for (const [i, f] of [392, 523, 659, 784].entries()) tone(t + i * 0.09, 0.9, 'sine', f, f, 0.1, 0.02); };
  function motion(key) { if (TRANS[key]) transform(key); else if (POWER[key]) power(key); else stopHum(0.6); }
  return {motion, transform, power, hit, swing, down, revive, stopHum,
    setOn(v) { on = v; if (!v) stopHum(0.2); if (v) ctx(); }, setVol(v) { vol = v; if (out) out.gain.value = v; }, get on() { return on; }};
})();
function stepLife(dt) {
  if (!SK || !bonesObj.head) return;
  const wk = Math.max(WET.k, S.p.skWet ?? 0); U.uWet.value = wk; // the Wet look slider
  for (const m of [matSk, matRg, matHF]) { m.clearcoat = 0.06 + 0.6 * wk; m.clearcoatRoughness = 0.45 - 0.32 * wk; m.roughness = 0.52 - 0.17 * wk; }
}
function setRestPose(keepMotion) {
  for (const n in bonesObj) { const bo = bonesObj[n]; bo.position.copy(RP[n]); bo.quaternion.copy(RQ[n]); bo.scale.set(1, 1, 1); }
  if (keepMotion) return;
  for (const m in W) W[m] = m === 'still' ? 1 : 0;
  for (const n of A.MAIN_BONES) { SA[n].fill(0); SV[n].fill(0); }
}
// Soft tissue: each soft bone is a damped spring that trails the place its parent carries it to.
// Stiffness differs per axis (in the parent's frame), bigger volumes are softer, the travel limit is a
// progressive cushion rather than a wall, and gravity pulls relative to the rest pose, so tissue sags
// toward the floor when she leans or lies down.
// Thigh flesh: no bone carries it, so each thigh gets a damped spring that trails the middle of the thigh, and its
// lag moves the soft back and inner side of the thigh (weights in the 'jig' attribute) in the thigh's rest frame.
const jigSt = {}, _jc = new THREE.Vector3();
const smst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function ensureJig() {
  const geo = cache.body?.geo; if (!geo || geo.userData.jigDone || !SK || !geo.attributes.jig) return;
  const pos = cache.body.m.pos, dom = cache.body.info.dom, J = geo.attributes.jig.array;
  ['L', 'R'].forEach((sd, c) => {
    const bi = A.BONES.indexOf('thigh_' + sd), a = SK['thigh_' + sd].t, b = SK['shin_' + sd].t, d = sub(b, a), dd = dot(d, d);
    for (let v = 0; v < dom.length; v++) {
      if (dom[v] !== bi) continue;
      const p = [pos[3 * v] - a[0], pos[3 * v + 1] - a[1], pos[3 * v + 2] - a[2]], t = dot(p, d) / dd;
      const rx = p[0] - d[0] * t, rz = p[2] - d[2] * t, rl = Math.hypot(rx, rz) || 1;
      const back = -rz / rl, inward = -Math.sign(a[0]) * rx / rl;
      J[2 * v + c] = smst(0.06, 0.3, t) * (1 - smst(0.55, 0.85, t)) * Math.min(1, Math.max(0.15, 0.45 + 0.35 * back + 0.25 * inward));
    }
  });
  geo.attributes.jig.needsUpdate = true; geo.userData.jigDone = true;
}
function thighJiggle(dt, sf0, u) {
  ensureJig();
  const bt = S.p.bncThigh ?? 0.5;
  for (const sd of ['L', 'R']) {
    const th = bonesObj['thigh_' + sd], kn = bonesObj['shin_' + sd], out = sd === 'L' ? U.uJigL.value : U.uJigR.value;
    if (!th || !kn || !act['thigh_' + sd] || bt <= 0) { out.set(0, 0, 0); continue; }
    _p.copy(th.position).lerp(kn.position, 0.35);
    let st = jigSt[sd]; if (!st) st = jigSt[sd] = {x: _p.clone(), v: new THREE.Vector3(), pt: _p.clone()};
    const vt = _p2.copy(_p).sub(st.pt).multiplyScalar(1 / dt); st.pt.copy(_p);
    const k = 520 - 330 * sf0, c = 2 * (0.18 + 0.14 * (1 - bt)) * Math.sqrt(k), h = dt / 6, lim = 0.012 * u * (0.5 + bt);
    for (let i = 0; i < 6; i++) {
      _a.copy(st.x).sub(_p);
      _b.copy(_a).multiplyScalar(-k).addScaledVector(_jc.copy(st.v).sub(vt), -c);
      st.v.addScaledVector(_b, h); st.x.addScaledVector(st.v, h);
      _a.copy(st.x).sub(_p); const l = _a.length();
      if (l > lim) { st.x.copy(_p).addScaledVector(_a, lim / l); if (l > lim * 3) st.v.copy(vt); }
    }
    _a.copy(st.x).sub(_p).multiplyScalar(2 * bt);
    _qi.copy(th.quaternion).invert(); _a.applyQuaternion(_qi).applyQuaternion(RQ['thigh_' + sd]);
    out.copy(_a);
  }
}
const _gl = new THREE.Vector3(), _qi = new THREE.Quaternion(), BNC = {breast: 'bncBust', glute: 'bncGlute', belly: 'bncBelly'};
function softStep(dt) {
  if (!dt) return;
  dt = Math.min(dt, 1 / 30);
  const sf0 = S.p.soft ?? 0.6, u = SK.pelvis.u;
  for (const n of A.SOFT_BONES) {
    if (!act[n]) continue;
    const par = A.PARENT[n], pb = bonesObj[par], bo = bonesObj[n], cfg = A.SOFT[A.typeOf(n)];
    // each part has its own bounce on top of the overall softness (50% leaves it as the softness sets it)
    const bnc = S.p[BNC[A.typeOf(n)]] ?? 0.5, sf = Math.max(0, Math.min(1, sf0 * (0.3 + 1.4 * bnc) + (bnc - 0.5) * 0.3));
    _q.copy(pb.quaternion).multiply(RQi[par]); _qi.copy(_q).invert();
    _p.copy(RP[n]).sub(RP[par]).applyQuaternion(_q).add(pb.position);
    let st = soft[n];
    if (!st) st = soft[n] = {x: _p.clone(), v: new THREE.Vector3(), pt: _p.clone()};
    const vt = _p2.copy(_p).sub(st.pt).multiplyScalar(1 / dt);
    st.pt.copy(_p);
    const sz = softSize(cfg.size), k = (1000 + (110 - 1000) * sf) * cfg.k * Math.pow(sz, -0.6);
    const c = (2 * 0.32 - 0.22 * sf) * Math.sqrt(k), h = dt / 6;
    const lim = cfg.max * u * Math.pow(sz, 0.7) * (0.8 + 0.5 * sf);
    // gravity in excess of the rest pose's, which the sculpted sag already shows
    const gf = 9.8 * G.grav * (0.1 + 0.6 * A.sagOf(S.p, cfg.sag)) * cfg.grav;
    _gl.set(0, -1, 0).applyQuaternion(_q); const gx = -_gl.x * gf, gy = (-1 - _gl.y) * gf, gz = -_gl.z * gf;
    for (let i = 0; i < 6; i++) {
      _a.copy(st.x).sub(_p);
      const l = _a.length();
      _b.copy(_a).applyQuaternion(_qi);
      _b.x *= -k * cfg.ax[0]; _b.y *= -k * cfg.ax[1]; _b.z *= -k * cfg.ax[2];
      _b.applyQuaternion(_q);
      if (l > lim) _b.addScaledVector(_a, -k * 10 * (l - lim) / l);  // cushion past the travel limit
      _b.x += gx - c * (st.v.x - vt.x); _b.y += gy - c * (st.v.y - vt.y); _b.z += gz - c * (st.v.z - vt.z);
      st.v.addScaledVector(_b, h); st.x.addScaledVector(st.v, h);
      _a.copy(st.x).sub(_p);
      const l2 = _a.length();
      if (l2 > lim * 1.7) { st.x.copy(_p).addScaledVector(_a, lim * 1.7 / l2); st.v.lerp(vt, 0.5); }
    }
    bo.position.copy(st.x);
    bo.quaternion.copy(_q).multiply(RQ[n]);
  }
  thighJiggle(dt, sf0, u);
}

// ---------------- muscle-driven physics ----------------
// Rigid bodies per main bone with anatomical joint limits, moved by the muscles below.
let world = null, bodies = {}, drag = null, joints = [];
const CV = (x, y, z) => new CANNON.Vec3(x, y, z);
function enterPhysics(drop) {
  if (world) exitPhysics();
  placing = null;
  // Starting from the animation keeps its pose and momentum, so a jump or a stride carries on into physics.
  const carry = !drop && lastDt > 0 && rig ? {} : null;
  if (carry) for (const n of A.MAIN_BONES) {
    const T = TGT[n], P = PREV[n], dq = T.q.clone().multiply(P.q.clone().invert());
    if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const s = Math.hypot(dq.x, dq.y, dq.z), ang = 2 * Math.atan2(s, dq.w), k = s > 1e-9 ? ang / s / lastDt : 0;
    carry[n] = {p: T.p.clone(), q: T.q.clone(), v: T.p.clone().sub(P.p).divideScalar(lastDt), w: new THREE.Vector3(dq.x * k, dq.y * k, dq.z * k)};
  }
  setRestPose(!!carry); rig.updateMatrixWorld(true);
  balance.bal = 1; balance.down = 0; balance.calm = 0; balance.ox = 0; balance.oz = 0; balance.g = 9;
  world = new CANNON.World();
  world.gravity.set(0, -9.82 * G.grav, 0);
  world.solver.iterations = 30;
  world.defaultContactMaterial.friction = 0.7;
  world.defaultContactMaterial.restitution = 0.02;
  const ground = new CANNON.Body({mass: 0, shape: new CANNON.Plane()});
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.collisionFilterGroup = 1; ground.collisionFilterMask = 2;
  world.addBody(ground);
  const lift = drop ? 1.3 : 0, R = rng(Date.now() & 0xffff);
  bodies = {}; joints = [];
  for (const n of A.MAIN_BONES) {
    if (!act[n]) continue;
    const b = SK[n], sp = physShapeMH(n), bo = bonesObj[n];
    const cw = add(b.t, rot(b.R, sp.c)); cw[1] += lift;
    const shape = sp.r ? new CANNON.Sphere(sp.r) : new CANNON.Box(CV(...sp.h));
    const vol = sp.r ? 4.19 * sp.r ** 3 : 8 * sp.h[0] * sp.h[1] * sp.h[2];
    const q = bo.userData.rest.q;
    const body = new CANNON.Body({mass: Math.max(b.type === 'neck' ? 1.1 : 0.3, 1000 * vol), shape, position: CV(...cw), quaternion: new CANNON.Quaternion(q.x, q.y, q.z, q.w), linearDamping: b.type === 'hand' ? 0.3 : 0.05, angularDamping: b.type === 'hand' ? 0.6 : 0.3});
    body.collisionFilterGroup = 2; body.collisionFilterMask = 1 | 2;
    world.addBody(body);
    bodies[n] = {body, c: sp.c};
  }
  const subtree = n => [n, ...A.MAIN_BONES.filter(k => A.PARENT[k] === n && bodies[k]).flatMap(subtree)];
  for (const n of A.MAIN_BONES) {
    const p = A.PARENT[n];
    if (!p || !bodies[n] || !bodies[p]) continue;
    const b = SK[n], pb = bodies[p].body, cb = bodies[n].body;
    const pivot = CV(b.t[0], b.t[1] + lift, b.t[2]), axis = CV(...b.R[1]);
    const [ang, tw] = A.JOINT[b.type];
    const ct = new CANNON.ConeTwistConstraint(pb, cb, {
      pivotA: pb.pointToLocalFrame(pivot), pivotB: cb.pointToLocalFrame(pivot),
      axisA: pb.vectorToLocalFrame(axis), axisB: cb.vectorToLocalFrame(axis), angle: ang, twistAngle: tw, collideConnected: false});
    // cannon-es picks each body's twist reference in its own frame, so the two disagree at rest and the
    // twist limit fights itself; give both the same world tangent instead.
    const t1 = new CANNON.Vec3(), t2 = new CANNON.Vec3(); axis.tangents(t1, t2);
    const tA = pb.vectorToLocalFrame(t1), tB = cb.vectorToLocalFrame(t1), base = ct.update.bind(ct);
    ct.update = () => { base(); pb.vectorToWorldFrame(tA, ct.twistEquation.axisA); cb.vectorToWorldFrame(tB, ct.twistEquation.axisB); };
    world.addConstraint(ct);
    const sub = subtree(n).map(k => bodies[k].body), rest = Object.values(bodies).map(x => x.body).filter(x => !sub.includes(x));
    const Iab = list => list.reduce((I, x) => I + x.mass * x.position.vsub(pivot).lengthSquared() + (x.inertia.x + x.inertia.y + x.inertia.z) / 3, 0);
    // hinge axes for the one-way joints, in the child's rest frame: y runs along the bone, x is the bend axis
    const lim = HINGE[b.type], hx = new THREE.Vector3(1, 0, 0).applyQuaternion(RQi[n]);
    hx.y = 0; hx.normalize();
    joints.push({p: pb, c: cb, sub, rest, m: sub.reduce((m, x) => m + x.mass, 0), Ic: Iab(sub), Ir: Iab(rest), lim, hx,
      qrel: pb.quaternion.conjugate().mult(cb.quaternion), piv: cb.pointToLocalFrame(pivot)});
  }
  if (carry) for (const n in bodies) {
    const {body, c} = bodies[n], C = carry[n]; if (!C) continue;
    const r = new THREE.Vector3(c[0], c[1], c[2]).applyQuaternion(C.q), v = C.v.clone().add(C.w.clone().cross(r));
    body.position.set(C.p.x + r.x, C.p.y + r.y, C.p.z + r.z); body.quaternion.set(C.q.x, C.q.y, C.q.z, C.q.w);
    body.velocity.set(v.x, v.y, v.z); body.angularVelocity.set(C.w.x, C.w.y, C.w.z);
  }
  G.hold = !drop; $('hold').checked = G.hold;
  if (drop) { for (const n in bodies) bodies[n].body.angularVelocity.set((R() - 0.5) * 3, (R() - 0.5) * 3, (R() - 0.5) * 3); }
  world.addEventListener('postStep', muscles);
  setMode('phys');
}
const _t = new CANNON.Vec3(), _r = new CANNON.Vec3(), _w = new CANNON.Vec3(), _qe = new CANNON.Quaternion(), _qd = new CANNON.Quaternion(), _qc = new CANNON.Quaternion();
function rotErr(qDes, q, out) {
  q.conjugate(_qc); qDes.mult(_qc, _qe);
  if (_qe.w < 0) { _qe.x = -_qe.x; _qe.y = -_qe.y; _qe.z = -_qe.z; _qe.w = -_qe.w; }
  const s = Math.hypot(_qe.x, _qe.y, _qe.z), ang = 2 * Math.atan2(s, _qe.w), f = s > 1e-9 ? ang / s : 2;
  return out.set(_qe.x * f, _qe.y * f, _qe.z * f);
}
// Implicit (unconditionally stable) PD, applied as velocity changes each physics step, so light parts such
// as the neck or a hand never blow up however strong the muscles are set.
const HSTEP = 1 / 90;
// Turn a set of bodies rigidly about a point by an angular-velocity change, so joints stay consistent.
function spin(list, pv, dw, k) {
  for (const x of list) {
    const rx = x.position.x - pv.x, ry = x.position.y - pv.y, rz = x.position.z - pv.z, wx = dw.x * k, wy = dw.y * k, wz = dw.z * k;
    x.angularVelocity.x += wx; x.angularVelocity.y += wy; x.angularVelocity.z += wz;
    x.velocity.x += wy * rz - wz * ry; x.velocity.y += wz * rx - wx * rz; x.velocity.z += wx * ry - wy * rx;
  }
}
// Two kinds of muscle. Holding upright, every part is pulled toward where the current motion puts it
// (a powered ragdoll), and carries its own weight. Otherwise each joint pulls back toward its rest angle.
const _tq = new CANNON.Quaternion(), _tp = new THREE.Vector3();
// Knees and elbows are hinges: they bend one way only, barely twist, and stop softly at full flexion and
// just past straight. [bend min, bend max] in the motions' sign convention, twist and sideways limits.
const HINGE = {shin: {b: [-0.03, 2.45], t: 0.3, s: 0.08}, forearm: {b: [-2.5, 0.04], t: 1.3, s: 0.12}};
const _ql = new CANNON.Quaternion(), _qq = new CANNON.Quaternion(), _lv = new THREE.Vector3(), _ax = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function jointLimits() {
  const h = HSTEP;
  for (const j of joints) {
    if (!j.lim) continue;
    j.p.quaternion.mult(j.qrel, _qq);                     // where the child would sit at its rest angle
    _qq.conjugate(_ql); _ql.mult(j.c.quaternion, _ql);     // the joint's rotation, in the child's rest frame
    if (_ql.w < 0) { _ql.x = -_ql.x; _ql.y = -_ql.y; _ql.z = -_ql.z; _ql.w = -_ql.w; }
    const s = Math.hypot(_ql.x, _ql.y, _ql.z), ang = 2 * Math.atan2(s, _ql.w), f = s > 1e-9 ? ang / s : 2;
    _lv.set(_ql.x * f, _ql.y * f, _ql.z * f);
    const hx = j.hx; _ax[0].copy(hx); _ax[1].set(0, 1, 0); _ax[2].crossVectors(_ax[1], hx);
    // hx is the body's rest x axis seen from the child, so the bend reads with the motions' sign
    const lo = [j.lim.b[0], -j.lim.t, -j.lim.s], hi = [j.lim.b[1], j.lim.t, j.lim.s];
    for (let i = 0; i < 3; i++) {
      const val = _lv.dot(_ax[i]), cl = Math.min(hi[i], Math.max(lo[i], val)), e = cl - val;
      if (Math.abs(e) < 1e-4) continue;
      // push back along that axis (in world space), only when the joint is not already returning fast enough
      const n = _ax[i].clone().applyQuaternion(new THREE.Quaternion(_qq.x, _qq.y, _qq.z, _qq.w)).normalize();
      const rw = (j.c.angularVelocity.x - j.p.angularVelocity.x) * n.x + (j.c.angularVelocity.y - j.p.angularVelocity.y) * n.y + (j.c.angularVelocity.z - j.p.angularVelocity.z) * n.z;
      const want = e * 0.3 / h, dl = want - rw;
      if (Math.sign(dl) !== Math.sign(e)) continue;
      const pv = j.c.pointToWorldFrame(j.piv), tot = j.Ic + j.Ir;
      _t.set(n.x * dl, n.y * dl, n.z * dl);
      spin(j.sub, pv, _t, j.Ir / tot); spin(j.rest, pv, _t, -j.Ic / tot);
    }
  }
}
// Balance: holding upright, a hard enough shove or tilt makes her lose her footing and go limp. Once she has
// settled for a moment she gathers herself and gets back up.
// ox/oz: where she stands now, relative to the pose's spot (she gets up where she fell)
const balance = {bal: 1, down: 0, calm: 0, t: 0, ox: 0, oz: 0, g: 9};
function updateBalance() {
  const pb = bodies.pelvis?.body; if (!pb) return 1;
  const up = pb.quaternion.vmult(CV(0, 1, 0)), tq = TGT.pelvis.q, tu = new THREE.Vector3(0, 1, 0).applyQuaternion(tq);
  const tilt = Math.acos(Math.max(-1, Math.min(1, up.x * tu.x + up.y * tu.y + up.z * tu.z)));
  const low = TGT.pelvis.p.y - pb.position.y, side = Math.hypot(TGT.pelvis.p.x + balance.ox - pb.position.x, TGT.pelvis.p.z + balance.oz - pb.position.z);
  // settled = the core is still (a hand trapped under her can jitter forever)
  let vmax = 0; for (const n of ['pelvis', 'abdomen', 'chest', 'thigh_L', 'thigh_R']) if (bodies[n]) vmax = Math.max(vmax, bodies[n].body.velocity.length());
  const fresh = balance.g < 4; // just got up: only a real collapse counts
  if (!balance.down && balance.bal > 0.999 && (fresh ? (low > 0.5 || tilt > 1.3) : (tilt > 0.7 || low > 0.35 || side > 0.2))) { balance.down = 1; balance.t = 0; }
  if (balance.down) {
    balance.bal = Math.max(0.06, balance.bal - HSTEP * 4);
    balance.calm = vmax < 0.35 ? balance.calm + HSTEP : 0; balance.t += HSTEP;
    if ((balance.calm > 1.2 || balance.t > 5) && !drag) {
      balance.down = 0; balance.calm = 0;
      balance.ox = pb.position.x - TGT.pelvis.p.x; balance.oz = pb.position.z - TGT.pelvis.p.z;
    }
  } else {
    balance.bal = Math.min(1, balance.bal + HSTEP / 1.8);
    // once fully up, a short grace period to finish straightening before she can be floored again
    balance.g = balance.bal >= 1 ? balance.g + HSTEP : 0;
    // while getting up, her standing spot follows where her hips actually rise
    if (balance.g < 4) {
      const k = Math.min(1, HSTEP * 3);
      balance.ox += (pb.position.x - TGT.pelvis.p.x - balance.ox) * k;
      balance.oz += (pb.position.z - TGT.pelvis.p.z - balance.oz) * k;
    }
  }
  return balance.bal;
}
function muscles() {
  const h = HSTEP;
  jointLimits();
  if (G.hold) {
    const bl = updateBalance(), g = 9.82 * G.grav * bl, sb = Math.sqrt(bl);
    // getting up takes extra effort: stronger muscles until she is standing again
    const up = !balance.down && balance.g < 4 ? 1.6 : 1;
    const w = (4 + 12 * G.stiff) * sb * up, wq = (5 + 15 * G.stiff) * sb * up, z = 1;
    const d = 1 + 2 * z * w * h + w * w * h * h, a = w * w * h / d, b = (2 * z * w * h + w * w * h * h) / d;
    const dq = 1 + 2 * z * wq * h + wq * wq * h * h, aq = wq * wq * h / dq, bq = (2 * z * wq * h + wq * wq * h * h) / dq;
    for (const n in bodies) {
      const {body, c} = bodies[n], T = TGT[n];
      _tp.set(c[0], c[1], c[2]).applyQuaternion(T.q).add(T.p); _tp.x += balance.ox; _tp.z += balance.oz;
      const v = body.velocity, x = body.position;
      // sideways the pull is softer (except the planted feet), so a shove really moves her
      const sa = n.startsWith('foot') ? 1 : 0.4, sbh = n.startsWith('foot') ? 1 : 0.6;
      v.x += (_tp.x - x.x) * a * sa - v.x * b * sbh; v.y += (_tp.y - x.y) * a - v.y * b + g * h; v.z += (_tp.z - x.z) * a * sa - v.z * b * sbh;
      _tq.set(T.q.x, T.q.y, T.q.z, T.q.w);
      rotErr(_tq, body.quaternion, _r);
      const o = body.angularVelocity;
      o.x += _r.x * aq - o.x * bq; o.y += _r.y * aq - o.y * bq; o.z += _r.z * aq - o.z * bq;
    }
    return;
  }
  const w0 = 16 * G.stiff, z = 0.9;
  if (w0 <= 0) return;
  const den = 1 + 2 * z * w0 * h + w0 * w0 * h * h, kp = w0 * w0 * h / den, kd = (2 * z * w0 * h + w0 * w0 * h * h) / den;
  for (const j of joints) {
    const pv = j.c.pointToWorldFrame(j.piv);
    j.p.quaternion.mult(j.qrel, _qd);
    rotErr(_qd, j.c.quaternion, _r);
    j.c.angularVelocity.vsub(j.p.angularVelocity, _w);
    _t.set(_r.x * kp - _w.x * kd, _r.y * kp - _w.y * kd, _r.z * kp - _w.z * kd);
    const tot = j.Ic + j.Ir;
    spin(j.sub, pv, _t, j.Ir / tot); spin(j.rest, pv, _t, -j.Ic / tot);
  }
}
function exitPhysics() {
  if (world) { ROOT.x += balance.ox ?? 0; ROOT.z += balance.oz ?? 0; }
  world = null; bodies = {}; joints = []; endDrag();
  setRestPose();
  for (const m in W) W[m] = m === G.motion ? 1 : 0;
  setMode('sculpt');
}
const _v = new THREE.Vector3();
function syncBones() {
  for (const n in bodies) {
    const {body, c} = bodies[n], bo = bonesObj[n];
    bo.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    _v.set(c[0], c[1], c[2]).applyQuaternion(bo.quaternion);
    bo.position.set(body.position.x - _v.x, body.position.y - _v.y, body.position.z - _v.z);
  }
}
function endDrag() {
  if (!drag) return;
  if (world) { world.removeConstraint(drag.c); world.removeBody(drag.j); }
  drag = null; controls.enabled = true;
}

// ---------------- picking ----------------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(ev) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(meshes, false);
  if (!hits.length) return null;
  const h = hits[0], m = h.object, geo = m.geometry, a = h.face.a;
  const boneIdx = m.userData.dom ? m.userData.dom[a] : m.userData.boneIdx;
  return {h, mesh: m, bid: geo.attributes.bid.getX(a), bone: A.BONES[boneIdx]};
}
let down = null;
stage.addEventListener('pointerdown', ev => {
  if (ev.target !== canvas || ev.button !== 0) return;
  if (drawStart(ev)) { ev.stopPropagation(); return; }
  down = {x: ev.clientX, y: ev.clientY};
  if (world) {
    const hit = pick(ev);
    if (!hit || !bodies[hit.bone]) return;
    controls.enabled = false;
    const body = bodies[hit.bone].body, p = hit.h.point;
    const j = new CANNON.Body({mass: 0}); j.collisionFilterGroup = 0; j.collisionFilterMask = 0;
    j.position.set(p.x, p.y, p.z); world.addBody(j);
    const c = new CANNON.PointToPointConstraint(body, body.pointToLocalFrame(new CANNON.Vec3(p.x, p.y, p.z)), j, new CANNON.Vec3(0, 0, 0), 900);
    world.addConstraint(c);
    const nrm = camera.getWorldDirection(new THREE.Vector3());
    drag = {c, j, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(nrm, p.clone())};
    canvas.setPointerCapture(ev.pointerId);
  }
}, {capture: true});
canvas.addEventListener('pointermove', ev => {
  if (draw.stroke) { drawMove(ev); return; }
  if (!drag) return;
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const p = ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
  if (p) { p.y = Math.max(p.y, 0.02); drag.j.position.set(p.x, p.y, p.z); }
});
canvas.addEventListener('pointerup', ev => {
  if (draw.stroke) { drawEnd(); down = null; return; }
  const wasDrag = !!drag;
  endDrag();
  if (!down || wasDrag) { down = null; return; }
  const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
  down = null;
  if (moved > 5 || world) return;
  const hit = pick(ev);
  if (placing) { if (hit) placeAt(hit); return; }
  if (!hit) { setSel(null); return; }
  setSel(hit.bid >= 1000 ? {kind: 'att', id: hit.bid - 1000} : {kind: 'bone', n: hit.bone});
});
canvas.addEventListener('dblclick', () => focusSel());

// ---------------- drawing on the body and clothes ----------------
// The body is painted in a 3D grid laid over her rest pose (6 mm cells), sampled at each pixel's rest position, so
// paint stays on the skin through every pose and covers the painted-on clothes too. Simulated fabric (skirts, dresses,
// loose tops and trousers) has its own 2D canvas laid along the fabric. Colours are stored premultiplied.
const PV = 0.006, PMIN = [-0.46, -0.02, -0.26], PN = [153, 340, 103];
const draw = {on: false, erase: false, col: '#e0457b', size: 0.008, op: 0.9, hard: 0.6, stroke: null, undo: []};
let pData = null, pTex = null, pDirty = null, pBefore = null;
const CP = {}; // cloth paint canvases by garment
function paintTex() {
  if (pTex) return pTex;
  pData = new Uint8Array(PN[0] * PN[1] * PN[2] * 4);
  pTex = new THREE.Data3DTexture(pData, PN[0], PN[1], PN[2]);
  Object.assign(pTex, {format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1,
    wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, wrapR: THREE.ClampToEdgeWrapping});
  pTex.needsUpdate = true; U.uPaint.value = pTex;
  return pTex;
}
function growBox(b, x0, y0, z0, x1, y1, z1) { if (!b) return [x0, y0, z0, x1, y1, z1]; b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.min(b[2], z0); b[3] = Math.max(b[3], x1); b[4] = Math.max(b[4], y1); b[5] = Math.max(b[5], z1); return b; }
function stampBody(p, n) {
  paintTex();
  const r = draw.size, c = new THREE.Color(draw.col), rgb = [c.r * 255, c.g * 255, c.b * 255];
  const lo = [0, 1, 2].map(k => Math.max(0, Math.floor((p[k] - r - PMIN[k]) / PV))), hi = [0, 1, 2].map(k => Math.min(PN[k] - 1, Math.ceil((p[k] + r - PMIN[k]) / PV)));
  for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
    const dx = PMIN[0] + (x + 0.5) * PV - p[0], dy = PMIN[1] + (y + 0.5) * PV - p[1], dz = PMIN[2] + (z + 0.5) * PV - p[2];
    const d = Math.hypot(dx, dy, dz); if (d > r + PV * 0.5) continue;
    const sd = dx * n[0] + dy * n[1] + dz * n[2]; if (sd < -0.012 || sd > 0.02) continue; // only the skin facing the brush
    const a = draw.op * (1 - smst(draw.hard, 1, Math.min(1, d / (r + PV * 0.5)))); if (a <= 0.002) continue;
    const i = 4 * (x + PN[0] * (y + PN[1] * z));
    if (draw.erase) { for (let k = 0; k < 4; k++) pData[i + k] = Math.round(pData[i + k] * (1 - a)); }
    else { for (let k = 0; k < 3; k++) pData[i + k] = Math.round(rgb[k] * a + pData[i + k] * (1 - a)); pData[i + 3] = Math.round(255 * a + pData[i + 3] * (1 - a)); }
  }
  pDirty = growBox(pDirty, lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]);
  if (draw.stroke) draw.stroke.box = growBox(draw.stroke.box, lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]);
}
function uploadPaint() {
  if (!pDirty || !pTex) return;
  const props = renderer.properties.get(pTex), gl = renderer.getContext();
  if (!props.__webglTexture) { pTex.needsUpdate = true; pDirty = null; return; }
  const [x0, y0, z0, x1, y1, z1] = pDirty; pDirty = null;
  renderer.state.bindTexture(gl.TEXTURE_3D, props.__webglTexture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, PN[0]); gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, PN[1]);
  gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0); gl.pixelStorei(gl.UNPACK_SKIP_IMAGES, z0);
  gl.texSubImage3D(gl.TEXTURE_3D, 0, x0, y0, z0, x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1, gl.RGBA, gl.UNSIGNED_BYTE, pData);
  for (const k of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_IMAGE_HEIGHT, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_IMAGES]) gl.pixelStorei(k, 0);
}
function clothCanvas(key) {
  if (CP[key]) return CP[key];
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.ClampToEdgeWrapping;
  CP[key] = {cv, ctx: cv.getContext('2d', {willReadFrequently: true}), tex};
  const saved = loadClothPaint()[key];
  if (saved) { const im = new Image(); im.onload = () => { CP[key].ctx.drawImage(im, 0, 0); tex.needsUpdate = true; }; im.src = saved; }
  return CP[key];
}
function stampCloth(g, h) {
  const P = g.posR, uv = g.mesh.geometry.attributes.uv.array, f = h.face, ids = [f.a, f.b, f.c];
  const pp = ids.map(i => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]), uu = ids.map(i => [uv[2 * i], uv[2 * i + 1]]);
  const e1 = sub(pp[1], pp[0]), e2 = sub(pp[2], pp[0]), du1 = uu[1][0] - uu[0][0], dv1 = uu[1][1] - uu[0][1], du2 = uu[2][0] - uu[0][0], dv2 = uu[2][1] - uu[0][1];
  const det = du1 * dv2 - du2 * dv1; if (Math.abs(det) < 1e-12) return;
  const Pu = [0, 1, 2].map(k => (dv2 * e1[k] - dv1 * e2[k]) / det), Pv = [0, 1, 2].map(k => (-du2 * e1[k] + du1 * e2[k]) / det);
  const c = g.paint, W = c.cv.width, H = c.cv.height, ru = draw.size / Math.max(1e-4, Math.hypot(...Pu)) * W, rv = draw.size / Math.max(1e-4, Math.hypot(...Pv)) * H;
  const x = h.uv.x * W, y = (1 - h.uv.y) * H, ctx = c.ctx, col = new THREE.Color(draw.col).getStyle(THREE.SRGBColorSpace).replace('rgb(', 'rgba(').replace(')', ',');
  const dab = (x, y) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(ru, rv);
    const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, col + draw.op + ')'); gr.addColorStop(Math.min(0.99, draw.hard), col + draw.op + ')'); gr.addColorStop(1, col + '0)');
    ctx.globalCompositeOperation = draw.erase ? 'destination-out' : 'source-over';
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill(); ctx.restore();
  };
  // join up with the last dab on the same garment, so a quick stroke stays a line
  const st = draw.stroke, L = st?.lastC;
  if (L && L.c === c && Math.abs(x - L.x) < W * 0.2 && Math.abs(y - L.y) < H * 0.3) {
    const m = Math.min(60, Math.floor(Math.hypot((x - L.x) / ru, (y - L.y) / rv) / 0.4));
    for (let i = 1; i <= m; i++) dab(L.x + (x - L.x) * i / (m + 1), L.y + (y - L.y) * i / (m + 1));
  }
  dab(x, y);
  if (st) st.lastC = {c, x, y};
  c.tex.needsUpdate = true;
}
function drawHit(ev) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const targets = [];
  if (bodyMesh) { bodyMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50); targets.push(bodyMesh); }
  const h = ray.intersectObjects(targets, false)[0];
  if (!h) return null;
  if (h.object !== bodyMesh) return null;
  // back from the posed triangle to the rest pose, where the paint grid lives
  const f = h.face, A3 = new THREE.Vector3(), B3 = new THREE.Vector3(), C3 = new THREE.Vector3(), lp = bodyMesh.worldToLocal(h.point.clone());
  bodyMesh.getVertexPosition(f.a, A3); bodyMesh.getVertexPosition(f.b, B3); bodyMesh.getVertexPosition(f.c, C3);
  const bc = THREE.Triangle.getBarycoord(lp, A3, B3, C3, new THREE.Vector3());
  const ps = bodyMesh.geometry.attributes.position.array, ns = bodyMesh.geometry.attributes.normal.array, w = [bc.x, bc.y, bc.z], id = [f.a, f.b, f.c];
  const p = [0, 1, 2].map(k => id.reduce((s, v, i) => s + ps[3 * v + k] * w[i], 0)), n = norm([0, 1, 2].map(k => id.reduce((s, v, i) => s + ns[3 * v + k] * w[i], 0)));
  return {p, n};
}
function drawAt(hit) {
  const st = draw.stroke;
  if (hit.cloth) { if (!st.cloth) { st.cloth = hit.cloth.paint; st.img = st.cloth.ctx.getImageData(0, 0, st.cloth.cv.width, st.cloth.cv.height); } stampCloth(hit.cloth, hit.h); return; }
  if (!st.body) { st.body = true; paintTex(); if (!pBefore) pBefore = new Uint8Array(pData.length); pBefore.set(pData); }
  // fill in between brush positions so a quick stroke stays a line
  const last = st.last, step = Math.max(PV * 0.6, draw.size * 0.35);
  if (last) {
    const d = Math.hypot(hit.p[0] - last.p[0], hit.p[1] - last.p[1], hit.p[2] - last.p[2]), m = Math.min(40, Math.floor(d / step));
    if (d < 0.25) for (let i = 1; i <= m; i++) { const t = i / (m + 1); stampBody([0, 1, 2].map(k => last.p[k] + (hit.p[k] - last.p[k]) * t), norm([0, 1, 2].map(k => last.n[k] + (hit.n[k] - last.n[k]) * t))); }
  }
  stampBody(hit.p, hit.n); st.last = hit;
}
function drawStart(ev) {
  if (!draw.on || world || ev.button !== 0) return false;
  const hit = drawHit(ev); if (!hit) return false;
  draw.stroke = {cx: ev.clientX, cy: ev.clientY}; controls.enabled = false; canvas.setPointerCapture(ev.pointerId);
  drawAt(hit); return true;
}
function drawMove(ev) {
  // pointer events can be far apart on a quick stroke: brush along the screen path between them
  const st = draw.stroke, lx = st.cx ?? ev.clientX, ly = st.cy ?? ev.clientY, d = Math.hypot(ev.clientX - lx, ev.clientY - ly), m = Math.min(10, Math.floor(d / 5));
  for (let i = 1; i <= m; i++) { const t = i / (m + 1), hit = drawHit({clientX: lx + (ev.clientX - lx) * t, clientY: ly + (ev.clientY - ly) * t}); if (hit) drawAt(hit); }
  const hit = drawHit(ev); if (hit) drawAt(hit);
  st.cx = ev.clientX; st.cy = ev.clientY;
}
function drawEnd() {
  const st = draw.stroke; draw.stroke = null; controls.enabled = true;
  if (!st) return;
  if (st.body && st.box) {
    const [x0, y0, z0, x1, y1, z1] = st.box, w = x1 - x0 + 1, hh = y1 - y0 + 1, out = new Uint8Array(w * hh * (z1 - z0 + 1) * 4);
    let o = 0;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) { const i = 4 * (x0 + PN[0] * (y + PN[1] * z)); out.set(pBefore.subarray(i, i + 4 * w), o); o += 4 * w; }
    draw.undo.push({box: st.box, data: out});
  }
  if (st.cloth) draw.undo.push({cloth: st.cloth, img: st.img});
  while (draw.undo.length > 25) draw.undo.shift();
  savePaintSoon();
}
function undoStroke() {
  const u = draw.undo.pop(); if (!u) { showHint('Nothing to undo.', 1500); return; }
  if (u.cloth) { u.cloth.ctx.putImageData(u.img, 0, 0); u.cloth.tex.needsUpdate = true; }
  else {
    const [x0, y0, z0, x1, y1, z1] = u.box, w = x1 - x0 + 1; let o = 0;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) { const i = 4 * (x0 + PN[0] * (y + PN[1] * z)); pData.set(u.data.subarray(o, o + 4 * w), i); o += 4 * w; }
    pDirty = growBox(pDirty, ...u.box);
  }
  savePaintSoon();
}
function clearPaint(which) {
  if (which === 'body' && pData) { pData.fill(0); pDirty = [0, 0, 0, PN[0] - 1, PN[1] - 1, PN[2] - 1]; draw.undo = draw.undo.filter(u => u.cloth); }
  if (which === 'cloth') { for (const k in CP) { CP[k].ctx.clearRect(0, 0, 1024, 512); CP[k].tex.needsUpdate = true; } draw.undo = draw.undo.filter(u => !u.cloth); }
  savePaintSoon();
}
// saved apart from the design: painted cells as runs, clothes as images
const PKEY = 'female-body-creator-paint-v1';
let paintT = 0;
const DRAWCOL = ['#e0457b', '#b3122e', '#1d1d22', '#f1eee8', '#1f4fd1', '#0f7a6a', '#e8b32a', '#7a4ad8', '#5a3a28'];
function buildDrawTab() {
  const mm = v => Math.round(v * 2000) + ' mm', pc = v => Math.round(v * 100) + '%';
  $('tab-draw').innerHTML = '<p class="note">Turn drawing on, then drag on her skin or clothes to paint. Drag on empty space to turn the camera as usual. Paint on the skin stays on her body; paint on swinging fabric stays on that garment.</p>' +
    '<div class="chips" role="group" aria-label="Drawing"><button class="chip" id="d-on" aria-pressed="false">Drawing off</button><button class="chip" data-dtool="brush" aria-pressed="true">Brush</button><button class="chip" data-dtool="erase" aria-pressed="false">Eraser</button></div>' +
    `<h2>Colour</h2><div class="swatches" role="group" aria-label="Brush colour">${DRAWCOL.map(c => `<button class="sw" data-dc="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}<input type="color" id="d-col" value="${draw.col}" aria-label="Custom brush colour"></div>` +
    slider('d-size', 'Brush size', 0.002, 0.04, 0.001, draw.size, mm) + slider('d-op', 'Opacity', 0.05, 1, 0.01, draw.op, pc) + slider('d-hard', 'Hardness', 0, 0.95, 0.01, draw.hard, pc) +
    '<div class="chips"><button class="chip" id="d-undo">Undo stroke</button><button class="chip" id="d-clrb">Clear body paint</button><button class="chip" id="d-clrc">Clear clothes paint</button></div>';
  const sync = () => {
    $('d-on').textContent = draw.on ? 'Drawing on' : 'Drawing off'; $('d-on').classList.toggle('on', draw.on); $('d-on').setAttribute('aria-pressed', draw.on);
    document.querySelectorAll('[data-dtool]').forEach(b => { const on = (b.dataset.dtool === 'erase') === draw.erase; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    document.querySelectorAll('[data-dc]').forEach(b => b.classList.toggle('on', b.dataset.dc === draw.col));
  };
  $('tab-draw').addEventListener('click', e => {
    if (e.target.id === 'd-on') { draw.on = !draw.on; if (draw.on && world) exitPhysics(); showHint(draw.on ? 'Drag on her to paint.' : '', draw.on ? 2000 : 0); }
    const t = e.target.closest('[data-dtool]'); if (t) draw.erase = t.dataset.dtool === 'erase';
    const c = e.target.closest('[data-dc]'); if (c) { draw.col = c.dataset.dc; $('d-col').value = draw.col; draw.erase = false; }
    if (e.target.id === 'd-undo') undoStroke();
    if (e.target.id === 'd-clrb') clearPaint('body');
    if (e.target.id === 'd-clrc') clearPaint('cloth');
    sync();
  });
  $('d-col').addEventListener('input', e => { draw.col = e.target.value; draw.erase = false; sync(); });
  for (const [id, k, f] of [['d-size', 'size', mm], ['d-op', 'op', pc], ['d-hard', 'hard', pc]]) $(id).addEventListener('input', e => { draw[k] = +e.target.value; $(id + '-o').textContent = f(draw[k]); });
  sync();
}
function savePaintSoon() { clearTimeout(paintT); paintT = setTimeout(() => { paintT = 0; savePaint(); }, 800); }
function loadClothPaint() { try { return JSON.parse(localStorage.getItem(PKEY + '-cloth') || '{}'); } catch { return {}; } }
// the drawing as data: the body grid as runs of painted cells packed into bytes and deflated (a whole-body drawing
// is megabytes raw, a few hundred KB packed), the cloth paint as PNG images. Saved in this browser, and carried by Copy design.
const b64 = u8 => { let bin = ''; for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(bin); };
const unb64 = s => { const bin = atob(s), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };
async function zipBytes(u8, inflate) {
  const cs = inflate ? new DecompressionStream('deflate-raw') : new CompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(cs)).arrayBuffer());
}
async function packBody() {
  if (!pData) return null;
  const n = pData.length / 4, runs = []; let cells = 0;
  for (let i = 0; i < n; i++) { if (!pData[4 * i + 3]) continue; let j = i; while (j < n && pData[4 * j + 3]) j++; runs.push(i, j - i); cells += j - i; i = j; }
  if (!runs.length) return null;
  const out = new Uint8Array(4 + runs.length * 4 + cells * 4), dv = new DataView(out.buffer); dv.setUint32(0, runs.length / 2, true);
  let o = 4; for (const v of runs) { dv.setUint32(o, v, true); o += 4; }
  for (let r = 0; r < runs.length; r += 2) { out.set(pData.subarray(4 * runs[r], 4 * (runs[r] + runs[r + 1])), o); o += 4 * runs[r + 1]; }
  try { return {z: b64(await zipBytes(out))}; } catch { return {r: b64(out)}; }
}
async function unpackBody(sv) {
  paintTex(); pData.fill(0);
  if (sv?.runs) { const bin = atob(sv.data); let o = 0; for (let r = 0; r < sv.runs.length; r += 2) { const i = sv.runs[r], len = sv.runs[r + 1]; for (let k = 0; k < 4 * len; k++) pData[4 * i + k] = bin.charCodeAt(o++); } } // older saves
  else if (sv?.z || sv?.r) {
    const u8 = sv.z ? await zipBytes(unb64(sv.z), true) : unb64(sv.r), dv = new DataView(u8.buffer), nr = dv.getUint32(0, true);
    let o = 4 + nr * 8;
    for (let r = 0; r < nr; r++) { const i = dv.getUint32(4 + r * 8, true), len = dv.getUint32(8 + r * 8, true); pData.set(u8.subarray(o, o + 4 * len), 4 * i); o += 4 * len; }
  }
  pTex.needsUpdate = true; pDirty = null;
}
async function paintSnap() {
  const out = {body: await packBody(), cloth: {}};
  const saved = loadClothPaint();
  for (const k in saved) out.cloth[k] = saved[k];
  for (const k in CP) { const d = CP[k].ctx.getImageData(0, 0, 1024, 512).data; let any = false; for (let i = 3; i < d.length; i += 64) if (d[i]) { any = true; break; } if (any) out.cloth[k] = CP[k].cv.toDataURL('image/png'); else delete out.cloth[k]; }
  return out;
}
async function applyPaint(sn) {
  if (sn?.body) await unpackBody(sn.body); else if (pData) { pData.fill(0); pTex.needsUpdate = true; }
  const cl = sn?.cloth || {};
  try { localStorage.setItem(PKEY + '-cloth', JSON.stringify(cl)); } catch {}
  for (const k in CP) { const c = CP[k]; c.ctx.clearRect(0, 0, 1024, 512); c.tex.needsUpdate = true;
    if (cl[k]) { const im = new Image(); im.onload = () => { c.ctx.drawImage(im, 0, 0); c.tex.needsUpdate = true; }; im.src = cl[k]; } }
  draw.undo = []; await savePaint();
}
let paintSaving = null;
async function savePaint() {
  clearTimeout(paintT);
  const sn = await paintSnap();
  try {
    if (sn.body) localStorage.setItem(PKEY, JSON.stringify(sn.body)); else localStorage.removeItem(PKEY);
    localStorage.setItem(PKEY + '-cloth', JSON.stringify(sn.cloth));
  } catch { showHint('This drawing is too big to keep in this browser. Use Copy design to keep it.', 4000); }
}
async function loadPaint() {
  try { const sv = JSON.parse(localStorage.getItem(PKEY) || 'null'); if (sv) await unpackBody(sv); } catch {}
}
// save straight away when the page is hidden or closed, not only after the short pause
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && paintT) savePaint(); });
addEventListener('pagehide', () => { if (paintT) savePaint(); });


function placeAt(hit) {
  const type = placing, L = A.LIB[type], bn = hit.bone, b = SK[bn], m = hit.mesh;
  let p, n;
  if (m.userData.group === 'body') {
    p = rotT(b.R, sub(hit.h.point.toArray(), b.t));
    n = rotT(b.R, hit.h.face.normal.toArray());
  } else {
    p = bonesObj[bn].worldToLocal(hit.h.point.clone()).toArray();
    n = hit.h.face.normal.toArray();
  }
  const a = {id: S.nid++, type, bone: bn, p: mul(p, 1 / b.u), n: norm(n), size: 1, spin: 0, d: L.d || 0};
  S.att.push(a);
  if (G.mirror && Math.abs(a.p[0]) > 0.004) S.att.push(mirrorOf(a));
  commit(); requestBuild('full');
  setSel({kind: 'att', id: a.id});
  setPlacing(null);
}
function mirrorOf(a) {
  return {...clone(a), id: S.nid++, bone: A.mirrorBone(a.bone), p: [-a.p[0], a.p[1], a.p[2]], n: [-a.n[0], a.n[1], a.n[2]], spin: -(a.spin || 0)};
}

// ---------------- wheel zoom ----------------
// OrbitControls' wheel zoom jumps by a fixed ratio per event, so trackpads (many small events) race and
// mice (few big ones) lurch. This replaces it: zoom is proportional to the scroll amount, eased over a
// few frames, and always toward her (the camera stays locked on her). Pinch zoom on touch still goes through OrbitControls.
const zoom = {goal: null, shift: new THREE.Vector3()};
$('stage').addEventListener('wheel', e => {
  if (e.target !== canvas) return;
  e.preventDefault(); e.stopPropagation();
  focus = null;
  let d = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1);
  if (e.ctrlKey) d *= 2.5;  // trackpad pinch arrives as ctrl+wheel with small deltas
  d = Math.max(-150, Math.min(150, d));
  const f = Math.exp(d * 0.0012), cur = camera.position.distanceTo(controls.target);
  const from = zoom.goal ?? cur, goal = Math.max(controls.minDistance, Math.min(controls.maxDistance, from * f)), rf = goal / from;
  zoom.goal = goal;
}, {passive: false, capture: true});
function stepZoom(dt) {
  if (zoom.goal == null) return;
  const s = 1 - Math.exp(-dt * 14);
  const mv = zoom.shift.clone().multiplyScalar(s); zoom.shift.sub(mv);
  controls.target.add(mv); camera.position.add(mv);
  controls.target.y = Math.max(0.05, Math.min(2.1, controls.target.y));
  const off = camera.position.clone().sub(controls.target), d = off.length(), nd = d + (zoom.goal - d) * s;
  camera.position.copy(controls.target).addScaledVector(off, nd / d);
  if (Math.abs(zoom.goal - nd) < 1e-4 && zoom.shift.lengthSq() < 1e-10) zoom.goal = null;
}

// ---------------- camera lock ----------------
// The camera stays locked on her: it glides with where she stands (her spot after a fall in physics), not with
// every sway of her hips, so motions play steadily in frame while the view the user chose is kept.
const fol = {x: 0, z: 0, vx: 0, vz: 0, init: false};
function anchorXZ() {
  if (world && bodies.pelvis) { const p = bodies.pelvis.body.position; return [p.x, p.z]; }
  return [ROOT.x, ROOT.z];
}
function followCam(dt) {
  if (!bonesObj.pelvis) return;
  const [hx, hz] = anchorXZ();
  if (!fol.init) { fol.x = hx; fol.z = hz; fol.init = true; }
  // critically damped glide: no lurch when she starts moving, no overshoot when she stops
  const w = world ? 2.6 : 6, h = Math.min(dt, 0.05);
  fol.vx += (w * w * (hx - fol.x) - 2 * w * fol.vx) * h; fol.vz += (w * w * (hz - fol.z) - 2 * w * fol.vz) * h;
  const dx = fol.vx * h, dz = fol.vz * h;
  fol.x += dx; fol.z += dz;
  if (!drag) { controls.target.x += dx; controls.target.z += dz; camera.position.x += dx; camera.position.z += dz; }
  const dy = FLT.y - (fol.y ?? FLT.y); fol.y = FLT.y;
  if (!drag && Math.abs(dy) > 1e-6) { controls.target.y += dy; camera.position.y += dy; }
  const kd = CITY.on ? 60 : 5.8; key.target.position.set(fol.x, 0.9, fol.z); key.position.set(fol.x + LDIR.k[0] * kd, LDIR.k[1] * kd, fol.z + LDIR.k[2] * kd);
  rim.position.set(fol.x + LDIR.r[0] * 5, LDIR.r[1] * 5, fol.z + LDIR.r[2] * 5); rim.target.position.set(fol.x, 1, fol.z);
}
function recentre() {
  ROOT.x = 0; ROOT.z = 0;
  if (world) { balance.ox = 0; balance.oz = 0; }
}

// ---------------- focus animation ----------------
let focus = null;
function focusSel() {
  if (!sel || !SK) return;
  let p, dist;
  if (sel.kind === 'bone') {
    const b = SK[sel.n], bo = bonesObj[sel.n];
    p = bo.localToWorld(new THREE.Vector3(0, b.type === 'head' ? 0.1 * b.u : b.type === 'foot' ? 0.05 * b.u : b.len / 2, 0));
    dist = {head: 0.75, hand: 0.55, foot: 0.6}[b.type] ?? Math.max(0.9, b.len * 3.2);
    if (b.type === 'pelvis' || b.type === 'chest' || b.type === 'abdomen') dist = 1.6;
  } else {
    const a = S.att.find(x => x.id === sel.id); if (!a) return;
    const b = SK[a.bone], F = A.attFrame(a, b, S.p);
    const t = A.groupOf(a.bone) === 'body' ? rotT(b.R, sub(ap(boneX(b), F.t), b.t)) : F.t;
    p = bonesObj[a.bone].localToWorld(new THREE.Vector3(...t));
    dist = A.LIB[a.type].cat === 'Limbs' ? 1.4 : 0.55;
  }
  const dir = camera.position.clone().sub(controls.target).normalize();
  zoom.goal = null; zoom.shift.set(0, 0, 0);
  focus = {t0: controls.target.clone(), c0: camera.position.clone(), t1: p, c1: p.clone().add(dir.multiplyScalar(dist)), k: 0};
}
// frame her whole body, from the side the camera is already on, a little above her waist
function fullView() {
  if (!SK || !bonesObj.pelvis) return;
  const dir = camera.position.clone().sub(controls.target); dir.y = 0; if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
  const right = new THREE.Vector3(dir.z, 0, -dir.x).normalize(), v = new THREE.Vector3(), u = SK.pelvis.u;
  let lo = Infinity, hi = -Infinity, l = Infinity, r = -Infinity;
  for (const n of A.MAIN_BONES) {
    if (!bonesObj[n]) continue; bonesObj[n].getWorldPosition(v);
    const pad = n === 'head' ? 0.2 * u : n.startsWith('hand') ? 0.2 * u : n.startsWith('foot') ? 0.16 * u : 0.08 * u, x = v.dot(right);
    lo = Math.min(lo, v.y - pad); hi = Math.max(hi, v.y + pad); l = Math.min(l, x - pad); r = Math.max(r, x + pad);
  }
  lo = Math.max(0, lo);
  const h = hi - lo, w = Math.max(r - l, 0.6 * u), cx = (l + r) / 2, pv = bonesObj.pelvis.getWorldPosition(new THREE.Vector3());
  const t = pv.clone().addScaledVector(right, cx - pv.dot(right)); t.y = (lo + hi) / 2;
  const half = Math.tan(camera.fov * Math.PI / 360), d = Math.max(h * 0.58 / half, w * 0.6 / (half * camera.aspect));
  dir.normalize().multiplyScalar(Math.cos(0.12)).setY(Math.sin(0.12));
  zoom.goal = null; zoom.shift.set(0, 0, 0);
  focus = {t0: controls.target.clone(), c0: camera.position.clone(), t1: t, c1: t.clone().add(dir.multiplyScalar(d)), k: 0};
}
function stepFocus(dt) {
  if (!focus) return;
  focus.k = Math.min(1, focus.k + dt * (matchMedia('(prefers-reduced-motion: reduce)').matches ? 99 : 2.2));
  const e = 1 - (1 - focus.k) ** 3;
  controls.target.lerpVectors(focus.t0, focus.t1, e);
  camera.position.lerpVectors(focus.c0, focus.c1, e);
  if (focus.k >= 1) focus = null;
}

// ---------------- build scheduling ----------------
let first = true;

// ---------------- history & persistence ----------------
let hist = [], hi = -1;
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
function commit() {
  hist = hist.slice(0, hi + 1); hist.push(JSON.stringify(S)); hi = hist.length - 1;
  if (hist.length > 80) { hist.shift(); hi--; }
  save(); updateUndo();
}
function restore(j) {
  S = JSON.parse(j); save();
  if (sel?.kind === 'att' && !S.att.some(a => a.id === sel.id)) sel = null;
  eyeMat.map.dispose(); eyeMat.map = eyeTexture(S.p.eyes); eyeMat.needsUpdate = true;
  syncBodyTab(); requestLive(); requestBuild('full');
}
function undo() { if (hi > 0) { hi--; restore(hist[hi]); updateUndo(); } }
function redo() { if (hi < hist.length - 1) { hi++; restore(hist[hi]); updateUndo(); } }
function updateUndo() { $('undo').disabled = hi <= 0; $('redo').disabled = hi >= hist.length - 1; }
function sane(o) {
  if (!o || typeof o !== 'object' || !o.p || !Array.isArray(o.att)) return null;
  const p = {...DEFP, seg: {}, ...o.p}; p.weapon = 'none';
  for (const k in MKD) if (typeof p[k] !== typeof MKD[k]) p[k] = MKD[k];
  for (const k in SKD) if (typeof p[k] !== typeof SKD[k] || (typeof SKD[k] === 'number' && !(p[k] >= 0 && p[k] <= 1))) p[k] = SKD[k];
  if (!FRKZ.some(z => z[0] === p.skFrkZ)) p.skFrkZ = 'face'; if (!TANS.some(z => z[0] === p.skTanS)) p.skTanS = 'micro';
  for (const k of NUMK) if (typeof p[k] !== 'number' || !isFinite(p[k])) p[k] = DEFP[k];
  for (const k of COLK) if (!/^#[0-9a-f]{6}$/i.test(p[k])) p[k] = DEFP[k];
  for (const k of ['base', 'top', 'bottom']) if (!A.WEAR[k].some(w => w[0] === p[k])) p[k] = DEFP[k];
  if (!MHB.SHAPES.some(x => x[0] === p.shape)) p.shape = 'none';
  if (!MHB.FACES.some(x => x[0] === p.face)) p.face = 'none';
  if (p.baseUnder !== 'show') p.baseUnder = 'hide';
  if (!A.BROWS[p.browStyle]) p.browStyle = 'natural';
  if (!HORNS[p.horns]) p.horns = 'none';
  if (!/^#[0-9a-f]{6}$/i.test(p.horn)) p.horn = DEFP.horn;
  p.top = 'none'; p.bottom = 'none';
  // only the curly styles remain: any other hairstyle becomes Curly
  o.att = o.att.map(a => /^hair_/.test(a?.type) && !HAIRS.some(h => h[0] === a.type) ? {...a, type: 'hair_curly'} : a);
  for (const [k, a, b] of [['hairOp', 0.3, 1], ['hairThick', 0.5, 2], ['browThick', 0.5, 1.8], ['browLen', 0.75, 1.2], ['browArch', -1, 1], ['browDens', 0.4, 1.6], ['browDark', 0.4, 1.8], ['hairFric', 0, 2], ['hairVol', 0, 3], ['hairInter', 0, 1], ['hornSize', 0.4, 2], ['hornTilt', -0.8, 0.8], ['hornSpread', -1, 1]]) if (typeof p[k] !== 'number' || !(p[k] >= a && p[k] <= b)) p[k] = DEFP[k];
  // the face and limbs come with the realistic body: only hair and brows are attached
  const att = o.att.filter(a => a && A.LIB[a.type] && (A.LIB[a.type].scalp || a.type === 'brow') && a.bone === 'head' && Array.isArray(a.p) && Array.isArray(a.n));
  return {p, att, nid: Math.max(o.nid | 0, ...att.map(a => a.id + 1), 20)};
}

// ---------------- UI ----------------
let sel = null, placing = null, mode = 'sculpt';
const pct = v => +(v * 100).toFixed(1) + '%';
const sgn = v => (v > 0 ? '+' : '') + Math.round(v * 100);
const off = v => (v > 0 ? '+' : '') + +(v * 100).toFixed(1) + '%';
const SLG = [
  ['Overall', [['mHeight', 'Height', 0, 1, 0.01, pct], ['mWeight', 'Weight', 0, 1, 0.01, pct], ['mMuscle', 'Muscle tone', 0, 1, 0.01, pct],
    ['mProp', 'Proportions', 0, 1, 0.01, pct], ['soft', 'Softness', 0, 1, 0.01, pct, true],
    ['bncBust', 'Bust bounce', 0, 1, 0.01, pct, true], ['bncGlute', 'Glute bounce', 0, 1, 0.01, pct, true], ['bncBelly', 'Belly bounce', 0, 1, 0.01, pct, true], ['bncThigh', 'Thigh bounce', 0, 1, 0.01, pct, true]]],
  ['Bust', [['cup', 'Cup size', 0, 1.5, 0.01, pct], ['firm', 'Firmness', 0, 1, 0.01, pct], ['bust', 'Bust (around)', -2, 2, 0.02, off], ['underbust', 'Ribcage (under bust)', -2, 2, 0.02, off],
    ['bustGap', 'Bust spacing', -2, 2, 0.02, off], ['bustLift', 'Bust height', -2, 2, 0.02, off], ['bustProj', 'Bust projection', -2, 2, 0.02, off], ['bustFull', 'Upper fullness', -2, 2, 0.02, off],
    ['bustRound', 'Upper roundness', -2, 2, 0.02, off], ['bustLower', 'Lower fullness', -2, 2, 0.02, off], ['bustSide', 'Side fullness', -2, 2, 0.02, off],
    ['bustAngle', 'Outward angle', -2, 2, 0.02, off], ['cleavage', 'Cleavage fullness', -2, 2, 0.02, off], ['sagBust', 'Bust sag', 0, 1, 0.01, pct], ['shoulders', 'Shoulder width', -2, 2, 0.02, off]]],
  ['Waist and hips', [['waist', 'Waist (around)', -2, 2, 0.02, off], ['belly', 'Belly', -2, 2, 0.02, off], ['sagBelly', 'Belly sag', 0, 1, 0.01, pct],
    ['hips', 'Hips (around)', -2, 2, 0.02, off], ['hipWidth', 'Hip width', -2, 2, 0.02, off], ['glutes', 'Glutes', -2, 2, 0.02, off], ['sagGlute', 'Glute sag', 0, 1, 0.01, pct],
    ['vshape', 'Back V-shape', -2, 2, 0.02, off], ['torsoLen', 'Torso length', -2, 2, 0.02, off], ['waistHip', 'Waist to hip length', -2, 2, 0.02, off]]],
  ['Glutes and hip shape', [['gluteLift', 'Glute lift', -2, 2, 0.02, off], ['gluteRound', 'Glute projection', -2, 2, 0.02, off], ['gluteWidth', 'Glute width', -2, 2, 0.02, off],
    ['gluteLower', 'Lower glute fullness', -2, 2, 0.02, off], ['hipDips', 'Hip dips (fill)', -2, 2, 0.02, off], ['loveHandles', 'Love handles', -2, 2, 0.02, off], ['saddle', 'Outer thighs', -2, 2, 0.02, off]]],
  ['Legs', [['thighs', 'Thighs', -1, 1, 0.02, off], ['thighGap', 'Thigh gap', 0, 1, 0.01, pct], ['knees', 'Knees', -1, 1, 0.02, off], ['calves', 'Calves', -1, 1, 0.02, off],
    ['ankles', 'Ankles', -1, 1, 0.02, off], ['upperLeg', 'Upper leg length', -1, 1, 0.02, off], ['lowerLeg', 'Lower leg length', -1, 1, 0.02, off], ['feet', 'Foot size', -1, 1, 0.02, off]]],
  ['Arms and neck', [['armFull', 'Upper arms', -1, 1, 0.02, off], ['wrists', 'Wrists', -1, 1, 0.02, off], ['upperArm', 'Upper arm length', -1, 1, 0.02, off],
    ['lowerArm', 'Forearm length', -1, 1, 0.02, off], ['hands', 'Hand size', -1, 1, 0.02, off], ['fingers', 'Finger length', -1, 1, 0.02, off],
    ['neckLen', 'Neck length', -1, 1, 0.02, off], ['neckW', 'Neck width', -1, 1, 0.02, off]]],
  ['Torso detail', [['torsoW', 'Torso width', -2, 2, 0.02, off], ['torsoD', 'Torso depth', -2, 2, 0.02, off], ['torsoH', 'Torso height', -2, 2, 0.02, off],
    ['torsoFwd', 'Torso lean', -2, 2, 0.02, off], ['backW', 'Back width', -2, 2, 0.02, off], ['pecs', 'Chest muscle', -2, 2, 0.02, off],
    ['chestFront', 'Front chest width', -2, 2, 0.02, off], ['absTone', 'Stomach tone', -2, 2, 0.02, off], ['navelY', 'Navel height', -2, 2, 0.02, off], ['navelD', 'Navel depth', -2, 2, 0.02, off]]],
  ['Pelvis and hips', [['hipD', 'Hip depth', -2, 2, 0.02, off], ['hipH', 'Hip height (size)', -2, 2, 0.02, off], ['hipY', 'Hip position', -2, 2, 0.02, off],
    ['pelvisTilt', 'Pelvic tilt', -2, 2, 0.02, off], ['waistLine', 'Waistline height', -2, 2, 0.02, off], ['legValgus', 'Knee angle (in / out)', -2, 2, 0.02, off]]]];
const fs = (k, l) => [k, l, -1, 1, 0.02, off];
const SLF = [
  ['Head and face', [fs('headW', 'Head width'), fs('headL', 'Face length'), fs('headD', 'Head depth'), fs('faceFat', 'Face fullness'), fs('foreH', 'Forehead height'),
    fs('temples', 'Temples'), fs('cheekBones', 'Cheekbones'), fs('cheekFull', 'Cheek fullness'), fs('cheekInner', 'Inner cheeks'), fs('earSize', 'Ear size'), fs('earAngle', 'Ear angle')]],
  ['Eyes and brows', [fs('eyeSize', 'Eye size'), fs('eyeY', 'Eye height'), fs('eyeGap', 'Eye spacing'), fs('eyeOpen', 'Eye opening'), fs('eyeTilt', 'Eye tilt'),
    fs('eyeBags', 'Under-eye'), fs('eyeFold', 'Eyelid fold'), fs('browY', 'Brow height'), fs('browAngle', 'Brow angle'),
    fs('lidUpper', 'Upper lid'), fs('lidLower', 'Lower lid'), fs('eyeInner', 'Inner corner'), fs('eyeDepth', 'Eye depth'), fs('foldAngle', 'Lid fold angle'),
    fs('foldShape', 'Lid fold shape'), fs('browDepth', 'Brow ridge')]],
  ['Nose', [fs('noseSize', 'Nose size'), fs('noseW', 'Nose width'), fs('noseL', 'Nose length'), fs('noseProj', 'Nose projection'), fs('noseY', 'Nose height'),
    fs('noseTip', 'Tip angle'), fs('noseTipW', 'Tip width'), fs('noseBridge', 'Bridge'), fs('nostrils', 'Nostrils'),
    fs('noseCurve', 'Profile curve'), fs('noseGreek', 'Straight (Greek) line'), fs('noseBase', 'Base height'), fs('septum', 'Septum angle'),
    fs('nostrilW', 'Nostril width'), fs('nostrilAngle', 'Nostril angle'), fs('bridgeW', 'Bridge width'), fs('noseMidW', 'Mid width')]],
  ['Mouth, chin and jaw', [fs('mouthW', 'Mouth width'), fs('mouthY', 'Mouth height'), fs('upperLip', 'Upper lip'), fs('lowerLip', 'Lower lip'), fs('cupid', "Cupid's bow"),
    fs('smile', 'Smile'), fs('dimples', 'Dimples'), fs('chinH', 'Chin height'), fs('chinW', 'Chin width'), fs('chinProj', 'Chin projection'), fs('jawline', 'Jawline'), fs('jawDrop', 'Jaw drop'),
    fs('chinCleft', 'Chin cleft'), fs('underbite', 'Jaw forward'), fs('doubleChin', 'Under-chin fullness')]],
  ['Lips (detail)', [fs('upperLipH', 'Upper lip height'), fs('lowerLipH', 'Lower lip height'), fs('upperLipW', 'Upper lip width'), fs('lowerLipW', 'Lower lip width'),
    fs('cupidW', "Cupid's bow width"), fs('philtrum', 'Philtrum'), fs('lipCenterUp', 'Upper lip centre'), fs('lipCenterLow', 'Lower lip centre'),
    fs('mouthFwd', 'Mouth forward'), fs('laughLines', 'Smile lines')]],
  ['Cheeks, forehead and ears', [fs('cheekY', 'Cheek height'), fs('foreSlope', 'Forehead slope'), fs('faceAge', 'Face maturity'),
    fs('earLobe', 'Ear lobes'), fs('earFlap', 'Ear rim'), fs('earY', 'Ear height')]]];
const SL = [...SLG, ...SLF].flatMap(g => g[1]);
// Quick starts for the face: a complete face to fine-tune instead of 76 sliders from zero
const FACE_PRESETS = {
  Soft: {faceFat: 0.3, cheekFull: 0.4, chinProj: -0.2, jawline: -0.4, eyeSize: 0.3, noseSize: -0.2, upperLip: 0.2, lowerLip: 0.3, face: 'round', faceAmt: 0.5},
  Sharp: {cheekBones: 0.7, jawline: 0.4, chinProj: 0.3, cheekFull: -0.4, cheekInner: -0.3, noseBridge: 0.2, eyeTilt: 0.3, face: 'diamond', faceAmt: 0.5},
  'Doll-like': {eyeSize: 0.6, noseSize: -0.5, noseTipW: -0.3, mouthW: -0.3, upperLip: 0.4, lowerLip: 0.5, chinH: -0.3, cheekFull: 0.2, face: 'oval', faceAmt: 0.6},
  Elfin: {eyeTilt: 0.5, chinW: -0.5, cheekBones: 0.5, noseSize: -0.3, noseTip: 0.3, earSize: -0.2, face: 'invertedtriangular', faceAmt: 0.6},
  Strong: {jawline: 0.7, chinW: 0.5, browDepth: 0.4, noseSize: 0.3, noseBridge: 0.3, eyeSize: -0.15, face: 'square', faceAmt: 0.5},
  'Full lips': {upperLip: 0.7, lowerLip: 0.8, cupid: 0.4, mouthW: 0.2, upperLipH: 0.3, lowerLipH: 0.3, philtrum: 0.2},
  Mature: {faceAge: 0.6, eyeBags: 0.4, laughLines: 0.5, cheekFull: -0.2, foldShape: -0.3, lidUpper: -0.2},
  Long: {headL: 0.3, noseL: 0.3, chinH: 0.3, cheekFull: -0.2, face: 'rectangular', faceAmt: 0.5},
  // adult faces: a fresh-faced woman in her twenties, and a flirty, glamorous look
  'Fresh-faced': {faceAge: -0.35, faceFat: 0.15, cheekFull: 0.3, cheekBones: 0.25, jawline: -0.15, chinW: -0.2, eyeSize: 0.15, eyeOpen: 0.2, eyeBags: -0.4, laughLines: -0.4,
    noseSize: -0.25, noseTip: 0.25, noseTipW: -0.2, upperLip: 0.3, lowerLip: 0.4, cupid: 0.3, smile: 0.25, dimples: 0.2, face: 'invertedtriangular', faceAmt: 0.45},
  'Flirty glam': {cheekBones: 0.6, cheekFull: -0.1, cheekInner: -0.25, jawline: 0.15, chinW: -0.25, chinProj: 0.15, eyeTilt: 0.45, eyeOpen: -0.15, lidUpper: 0.25, foldShape: 0.3,
    eyeInner: 0.2, browAngle: 0.35, browY: 0.15, noseSize: -0.2, noseTip: 0.3, noseBridge: 0.15, upperLip: 0.65, lowerLip: 0.75, cupid: 0.5, upperLipH: 0.3, lowerLipH: 0.35,
    philtrum: 0.2, smile: 0.35, eyeBags: -0.3, face: 'invertedtriangular', faceAmt: 0.55}};
const FACE_KEYS = () => SLF.flatMap(g => g[1].map(r => r[0]));
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); };
const clampF = x => Math.max(-1, Math.min(1, x));
// a whole new character: body, face, hair, colours and an outfit, each drawn around natural values
const choose = a => a[Math.floor(Math.random() * a.length)];
function randomCharacter() {
  randomizeS();
  eyeMat.map.dispose(); eyeMat.map = eyeTexture(S.p.eyes); eyeMat.needsUpdate = true;
  paint(); syncBodyTab(); commit(); requestLive(); requestBuild('full');
  showHint('New random character. Press again for another, or Undo to go back.', 3000);
}
function randomizeS() {
  S.p.skFrk = Math.random() < 0.3 ? 0.2 + 0.5 * Math.random() : 0; S.p.skFrkZ = choose(FRKZ)[0];
  const base = choose(Object.values(PRESETS)), keys = new Set(Object.values(PRESETS).flatMap(Object.keys));
  for (const k of keys) S.p[k] = base[k] ?? MHB.MH_P[k];
  for (const g of SLG) for (const [k, , lo, hi] of g[1]) {
    if (typeof S.p[k] !== 'number' || k === 'soft') continue;
    const v = S.p[k] + gauss() * Math.min(hi - lo, 2) * (Math.random() < 0.25 ? 0.12 : 0.05);
    S.p[k] = Math.min(hi, Math.max(lo, v));
  }
  S.p.mHeight = 0.3 + Math.random() * 0.45;
  const shapes = MHB.SHAPES.map(x => x[0]);
  if (Math.random() < 0.6) { S.p.shape = choose(shapes.slice(1)); S.p.shapeAmt = 0.3 + Math.random() * 0.5; }
  for (const k of FACE_KEYS()) S.p[k] = clampF(gauss() * (Math.random() < 0.2 ? 0.45 : 0.18));
  const faces = MHB.FACES.map(f => f[0]);
  S.p.face = Math.random() < 0.5 ? choose(faces.slice(1)) : 'none'; S.p.faceAmt = 0.3 + Math.random() * 0.4;
  for (const k of ['skin', 'hair', 'eyes', 'cloth', 'topCol', 'botCol']) S.p[k] = choose(SWATCH[k]);
  S.p.base = choose(A.WEAR.base.map(x => x[0]).filter(x => x !== 'none'));
  S.p.top = 'none'; S.p.bottom = 'none';
  S.p.browStyle = choose(Object.keys(A.BROWS)); S.p.browThick = 0.8 + Math.random() * 0.5; S.p.browArch = gauss() * 0.3;
  S.att = S.att.filter(a => !A.LIB[a.type]?.scalp);
  const hs = choose(HAIRS.slice(1).map(h => h[0]));
  S.att.push({id: S.nid++, type: hs, bone: 'head', p: [0, 0.2, 0], n: [0, 1, 0], size: 1, spin: 0, d: 0});
}
function faceQuick(kind, name) {
  const keys = FACE_KEYS();
  if (kind === 'preset') {
    for (const k of keys) S.p[k] = MHB.MH_P[k];
    S.p.face = 'none'; S.p.faceAmt = MHB.MH_P.faceAmt;
    Object.assign(S.p, FACE_PRESETS[name]);
  } else if (kind === 'random') {
    // mostly small changes with a few bolder ones, so the result looks like a person rather than noise
    for (const k of keys) S.p[k] = clampF(gauss() * (Math.random() < 0.2 ? 0.45 : 0.18));
    const shapes = MHB.FACES.map(f => f[0]);
    S.p.face = Math.random() < 0.5 ? shapes[1 + Math.floor(Math.random() * (shapes.length - 1))] : 'none';
    S.p.faceAmt = 0.3 + Math.random() * 0.4;
  } else {
    for (const k of keys) S.p[k] = clampF(S.p[k] + gauss() * 0.07);
  }
  syncBodyTab(); commit(); requestLive(); requestBuild('full');
}
const NUMK = Object.keys(MHB.MH_P).filter(k => typeof MHB.MH_P[k] === 'number'), COLK = ['skin', 'hair', 'eyes', 'cloth', 'topCol', 'botCol'], BODYCOL = ['skin', 'hair', 'eyes'], WEARCOL = ['cloth', 'topCol', 'botCol'];
const PRESETS = {
  // classic hourglass: about 1.70 m, firm and toned, waist to hip ratio near 0.7
  'Perfect figure': {mHeight: 0.57, mWeight: 0.44, mMuscle: 0.58, mProp: 1, cup: 0.66, firm: 0.8, waist: -0.25, belly: -0.4, hips: 0.05, glutes: 0.3,
    shape: 'neat-hourglass', shapeAmt: 0.7, sagBust: 0.12, sagGlute: 0.1, sagBelly: 0.1, thighGap: 0.65},
  Slim: {mWeight: 0.25, mMuscle: 0.45, mProp: 0.7, cup: 0.35, firm: 0.65, shape: 'lean-column', shapeAmt: 0.4, thighGap: 0.7},
  Average: {},
  Curvy: {mWeight: 0.62, mMuscle: 0.45, cup: 0.82, firm: 0.5, waist: -0.2, hips: 0.5, glutes: 0.6, thighs: 0.3, shape: 'full-hourglass', shapeAmt: 0.7, thighGap: 0.35},
  Athletic: {mWeight: 0.35, mMuscle: 0.92, mProp: 0.8, cup: 0.4, firm: 0.85, glutes: 0.45, shoulders: 0.3, belly: -0.5, shape: 'rectangle', shapeAmt: 0.3, sagBust: 0.15, sagGlute: 0.1},
  'Plus size': {mWeight: 0.95, mMuscle: 0.35, cup: 0.92, firm: 0.3, belly: 0.4, hips: 0.4, glutes: 0.3, shape: 'apple', shapeAmt: 0.5, sagBust: 0.5, sagBelly: 0.5, thighGap: 0.15}};
const SWATCH = {skin: ['#f3d6c4', '#e6bc9e', '#d9a98a', '#c08a66', '#9c6644', '#74462c', '#4a2d1e'], hair: ['#120e0c', '#3a2416', '#5e3a20', '#9a6c3c', '#d8b97e', '#8a2e14', '#b9b3ad', '#e9e2d6'],
  eyes: ['#3d2614', '#5a4a2e', '#5b6f3c', '#3f6f9e', '#6d7d88'], cloth: ['#1d1d22', '#f1eee8', '#b3122e', '#e0457b', '#1f4fd1', '#0f7a6a', '#e8b32a', '#7a4ad8'],
  topCol: ['#ece7df', '#1d1d22', '#8fa9c9', '#c23a4c', '#e9c46a', '#5c7a52', '#d9a0b8', '#6b4e3d'], botCol: ['#3b5a86', '#1d1d22', '#2b3340', '#c9b79c', '#7d2a3a', '#eeeae2', '#4c5f45', '#8d6fc9']};
SWATCH.horn = ['#2a2220', '#0d0b0a', '#6b4a32', '#c9b79a', '#f3ead8', '#7a1c14', '#3b2a5a', '#d4af37'];
const CNAME = {horn: 'Horn colour', skin: 'Skin', hair: 'Hair', eyes: 'Eyes', cloth: 'Base layer colour', topCol: 'Dress colour', botCol: 'Bottom colour'};

function slider(id, label, min, max, step, val, fmt) {
  return `<div class="row"><label for="${id}"><span>${esc(label)}</span><output id="${id}-o">${esc(fmt(val))}</output></label>` +
    `<div class="micro"><button class="nudge" data-for="${id}" data-d="-1" aria-label="Decrease ${esc(label).toLowerCase()} slightly">−</button>` +
    `<input type="range" id="${id}" min="${min}" max="${max}" step="${step / 4}" value="${val}">` +
    `<button class="nudge" data-for="${id}" data-d="1" aria-label="Increase ${esc(label).toLowerCase()} slightly">+</button></div></div>`;
}
// The − and + buttons nudge a slider by a quarter of its normal step, for fine adjustment; the body
// rebuilds roughly as you click and fully once you stop.
let nudgeT = 0;
document.addEventListener('click', e => {
  const b = e.target.closest('.nudge'); if (!b) return;
  const el = $(b.dataset.for); if (!el) return;
  el.value = Math.min(+el.max, Math.max(+el.min, +el.value + +b.dataset.d * +el.step));
  el.dispatchEvent(new Event('input'));
  clearTimeout(nudgeT); nudgeT = setTimeout(() => el.dispatchEvent(new Event('change')), 500);
});
const HAIRS = [['none', 'None'], ['hair_curly', 'Curly'], ['hair_curlylong', 'Long curls'], ['hair_shortcurly', 'Short curls'], ['hair_afro', 'Afro']];
const BROWSL = [['browThick', 'Thickness', 0.5, 1.8], ['browLen', 'Length', 0.75, 1.2], ['browArch', 'Arch', -1, 1], ['browDens', 'Density', 0.4, 1.6], ['browDark', 'Darkness', 0.4, 1.8]];
function buildBodyTab() {
  const sw = k => `<h2>${CNAME[k]}</h2><div class="swatches" role="group" aria-label="${CNAME[k]} colour">${SWATCH[k].map(c => `<button class="sw" data-k="${k}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}<input type="color" id="c-${k}" aria-label="Custom ${CNAME[k].toLowerCase()} colour"></div>`;
  $('tab-body').innerHTML =
    `<h2>Body type</h2><div class="chips">${Object.keys(PRESETS).map(p => `<button class="chip" data-preset="${p}">${p}</button>`).join('')}</div>` +
    `<div id="meas" class="meas" aria-live="polite">Measuring…</div>` +
    `<h2>Body shape</h2><div class="chips" role="group" aria-label="Body shape">${MHB.SHAPES.map(([k, l]) => `<button class="chip" data-shape="${k}" aria-pressed="false">${esc(l)}</button>`).join('')}</div>` +
    slider('s-shapeAmt', 'Shape strength', 0, 1, 0.01, S.p.shapeAmt, pct) +
    SLG.map(([t, rows]) => `<h2>${t}</h2>` + rows.map(([k, l, a, b, st, f]) => slider('s-' + k, l, a, b, st, S.p[k], f)).join('')).join('') +
    ['skin', 'eyes'].map(sw).join('') +
    `<h2>Character skin</h2><p class="note">Keep a power-up form as her everyday look: skin colour, glowing markings, horns and hair colour, with no transformation playing.</p>` +
    `<div class="chips" role="group" aria-label="Character skin"><button class="chip" data-form="none" aria-pressed="false">Normal</button>${Object.entries(TRANS).map(([k, T]) => `<button class="chip" data-form="${k}" aria-pressed="false">${esc(T.name)}</button>`).join('')}</div>` +
    `<div class="chips"><button class="chip" data-formopt="formHair" aria-pressed="false">Form hair colour</button><button class="chip" data-formopt="formHorns" aria-pressed="false">Form horns</button><button class="chip" data-formopt="formAura" aria-pressed="false">Powered-up aura</button></div>` +
    `<h2>Base layer</h2><div class="chips" role="group" aria-label="Base layer">${A.WEAR.base.map(w => `<button class="chip" data-wear="base" data-v="${w[0]}" aria-pressed="false">${esc(w[1])}</button>`).join('')}</div>` + sw('cloth');
  $('tab-hair').innerHTML =
    `<h2>Hair style</h2><div class="chips" role="group" aria-label="Hair style">${HAIRS.map(([k, l]) => `<button class="chip" data-hair="${k}" aria-pressed="false">${l}</button>`).join('')}</div>` +
    `<div class="chips" style="margin-top:6px"><button class="chip" id="hairset">Adjust length and stiffness…</button></div>` +
    slider('s-hairOp', 'Hair opacity', 0.3, 1, 0.01, S.p.hairOp, pct) + slider('s-hairThick', 'Strand thickness', 0.5, 2, 0.02, S.p.hairThick, pct) +
    `<h2>Hair physics</h2><label class="ctl"><input type="checkbox" id="hairInter"> Strands touch each other (volume and friction)</label>` +
    slider('s-hairFric', 'Strand friction (moves together)', 0, 2, 0.02, S.p.hairFric, pct) + slider('s-hairVol', 'Volume (strands push apart)', 0, 3, 0.02, S.p.hairVol, pct) + sw('hair') +
    `<h2>Eyebrow shape</h2><div class="chips" role="group" aria-label="Eyebrow shape">${Object.entries(A.BROWS).map(([k, b]) => `<button class="chip" data-brow="${k}" aria-pressed="false">${esc(b.name)}</button>`).join('')}</div>` +
    BROWSL.map(([k, l, a, b]) => slider('s-' + k, l, a, b, 0.01, S.p[k], k === 'browArch' ? sgn : pct)).join('') +
    `<p class="note">Eyebrows take the hair colour; Darkness makes them lighter or deeper. Brow height and angle are on the Face tab.</p>`;
  $('tab-face').innerHTML =
    `<h2>Quick start</h2><p class="note">Start from a complete face, then fine-tune it with the sliders below. Undo steps back.</p>` +
    `<div class="chips" role="group" aria-label="Face presets">${Object.keys(FACE_PRESETS).map(k => `<button class="chip" data-fpreset="${esc(k)}">${esc(k)}</button>`).join('')}</div>` +
    `<div class="chips"><button class="chip" id="face-random">Random face</button><button class="chip" id="face-vary">Vary this face</button></div>` +
    `<h2>Face shape</h2><div class="chips" role="group" aria-label="Face shape">${MHB.FACES.map(([k, l]) => `<button class="chip" data-face="${k}" aria-pressed="false">${esc(l)}</button>`).join('')}</div>` +
    slider('s-faceAmt', 'Face shape strength', 0, 1, 0.01, S.p.faceAmt, pct) +
    SLF.map(([t, rows]) => `<h2>${t}</h2>` + rows.map(([k, l, a, b, st, f]) => slider('s-' + k, l, a, b, st, S.p[k], f)).join('')).join('') +
    `<h2>Horns</h2><div class="chips" role="group" aria-label="Horns">${Object.entries(HORNS).map(([k, h]) => `<button class="chip" data-horn="${k}" aria-pressed="false">${esc(h.name)}</button>`).join('')}</div>` +
    slider('s-hornSize', 'Horn size', 0.4, 2, 0.01, S.p.hornSize, pct) + slider('s-hornTilt', 'Horn tilt (back / forward)', -0.8, 0.8, 0.01, S.p.hornTilt, sgn) + slider('s-hornSpread', 'Horn spread', -1, 1, 0.01, S.p.hornSpread, sgn) + sw('horn') +
    '<div class="chips"><button class="chip" id="face-reset">Reset face</button></div>';
  for (const k of ['hornSize', 'hornTilt', 'hornSpread']) {
    const el = $('s-' + k);
    el.addEventListener('input', () => { S.p[k] = +el.value; $('s-' + k + '-o').textContent = (k === 'hornSize' ? pct : sgn)(S.p[k]); });
    el.addEventListener('change', () => commit());
  }
  $('c-horn').addEventListener('input', e => setColor('horn', e.target.value, false)); $('c-horn').addEventListener('change', () => commit());
  $('tab-face').addEventListener('click', e => {
    const hn = e.target.closest('[data-horn]');
    if (hn) { S.p.horns = hn.dataset.horn; syncBodyTab(); commit(); return; }
    const hs = e.target.closest('.sw[data-k="horn"]');
    if (hs) { setColor('horn', hs.dataset.c, true); return; }
    const f = e.target.closest('[data-face]');
    if (f) { S.p.face = f.dataset.face; syncBodyTab(); commit(); requestLive(); requestBuild('full'); }
    const fp = e.target.closest('[data-fpreset]');
    if (fp) faceQuick('preset', fp.dataset.fpreset);
    if (e.target.id === 'face-random') faceQuick('random');
    if (e.target.id === 'face-vary') faceQuick('vary');
    if (e.target.id === 'face-reset') {
      for (const [, rows] of SLF) for (const [k] of rows) S.p[k] = MHB.MH_P[k];
      S.p.face = 'none'; S.p.faceAmt = MHB.MH_P.faceAmt; syncBodyTab(); commit(); requestLive(); requestBuild('full');
    }
  });
  $('baseon').addEventListener('change', e => {
    if (e.target.checked) S.p.base = S.p.baseLast && S.p.baseLast !== 'none' ? S.p.baseLast : 'micro';
    else { if (S.p.base !== 'none') S.p.baseLast = S.p.base; S.p.base = 'none'; }
    paint(); syncBodyTab(); commit();
  });
  $('floattog').checked = G.float;
  $('floattog').addEventListener('change', e => { G.float = e.target.checked; localStorage.setItem('bc_float', G.float ? '1' : '0'); });
  for (const [k, , , , ] of BROWSL) {
    const el = $('s-' + k), f = k === 'browArch' ? sgn : pct;
    el.addEventListener('input', () => { S.p[k] = +el.value; $('s-' + k + '-o').textContent = f(S.p[k]); });
    el.addEventListener('change', () => { if (k === 'browDark') { for (const st of strands) if (st.a.type === 'brow') st.mat.uniforms.uShade.value = (st.spec.shade ?? 1) * S.p.browDark; } else requestBuild('full'); commit(); });
  }
  $('tab-hair').addEventListener('click', e => {
    const hr = e.target.closest('[data-hair]');
    if (hr) {
      S.att = S.att.filter(a => !A.LIB[a.type]?.scalp);
      if (hr.dataset.hair !== 'none') S.att.push({id: S.nid++, type: hr.dataset.hair, bone: 'head', p: [0, 0.2, 0], n: [0, 1, 0], size: 1, spin: 0, d: 0});
      syncBodyTab(); commit(); requestBuild('full');
    }
    const br = e.target.closest('[data-brow]');
    if (br) { S.p.browStyle = br.dataset.brow; syncBodyTab(); commit(); requestBuild('full'); }
    if (e.target.id === 'hairset') { const a = S.att.find(x => A.LIB[x.type]?.scalp); if (a) setSel({kind: 'att', id: a.id}); else showHint('Pick a hair style first.', 2500); }
    const s = e.target.closest('.sw');
    if (s) setColor(s.dataset.k, s.dataset.c, true);
  });
  $('hairInter').checked = (S.p.hairInter ?? 1) > 0; $('hairInter').addEventListener('change', e => { S.p.hairInter = e.target.checked ? 1 : 0; commit(); });
  for (const k of ['hairOp', 'hairThick', 'hairFric', 'hairVol']) {
    const el = $('s-' + k);
    el.addEventListener('input', () => { S.p[k] = +el.value; $('s-' + k + '-o').textContent = pct(S.p[k]); });
    el.addEventListener('change', () => commit());
  }
  for (const [k, , , , , f, live] of [...SL, ['shapeAmt', '', 0, 1, 0.01, pct], ['faceAmt', '', 0, 1, 0.01, pct]]) {
    const el = $('s-' + k);
    el.addEventListener('input', () => { S.p[k] = +el.value; $('s-' + k + '-o').textContent = f(S.p[k]); if (!live) requestLive(); });
    el.addEventListener('change', () => { commit(); if (!live) requestBuild('full'); });
  }
  $('tab-body').addEventListener('click', e => {
    const fm = e.target.closest('[data-form]');
    if (fm) { S.p.form = fm.dataset.form; syncBodyTab(); commit(); return; }
    const fo = e.target.closest('[data-formopt]');
    if (fo) { const k = fo.dataset.formopt; S.p[k] = S.p[k] ? 0 : 1; syncBodyTab(); commit(); return; }
    const sh = e.target.closest('[data-shape]');
    if (sh) { S.p.shape = sh.dataset.shape; syncBodyTab(); commit(); requestBuild(); }
    const w = e.target.closest('[data-wear]');
    if (w && w.dataset.wear === 'top') { S.p.top = w.dataset.v; paint(); syncBodyTab(); commit(); }
    else if (w) { if (w.dataset.v !== 'none') S.p.baseLast = w.dataset.v; S.p.base = w.dataset.v; paint(); syncBodyTab(); commit(); }
    const pr = e.target.closest('[data-preset]');
    if (pr) {
      // every preset sets the same full set of shape values, so switching never leaves another preset's leftovers
      const keys = new Set(Object.values(PRESETS).flatMap(Object.keys)), pv = PRESETS[pr.dataset.preset];
      for (const k of keys) S.p[k] = pv[k] ?? MHB.MH_P[k];
      syncBodyTab(); commit(); requestLive(); requestBuild('full');
    }
    const s = e.target.closest('.sw');
    if (s) setColor(s.dataset.k, s.dataset.c, true);
  });
  for (const k of COLK) {
    if (!$('c-' + k)) continue;
    $('c-' + k).addEventListener('input', e => setColor(k, e.target.value, false));
    $('c-' + k).addEventListener('change', () => commit());
  }
  syncBodyTab();
}
function syncBodyTab() {
  document.querySelectorAll('[data-form]').forEach(b => { const on = (S.p.form || 'none') === b.dataset.form; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('[data-formopt]').forEach(b => { const on = !!S.p[b.dataset.formopt]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  for (const [k, , , , , f] of SL) { const el = $('s-' + k); if (el) { el.value = S.p[k]; $('s-' + k + '-o').textContent = f(S.p[k]); } }
  for (const k of COLK) {
    const c = $('c-' + k); if (c) c.value = S.p[k];
    document.querySelectorAll(`.sw[data-k="${k}"]`).forEach(b => b.classList.toggle('on', b.dataset.c.toLowerCase() === S.p[k].toLowerCase()));
  }
  document.querySelectorAll('[data-shape]').forEach(b => { const on = S.p.shape === b.dataset.shape; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const hs = S.att.find(a => A.LIB[a.type]?.scalp)?.type ?? 'none';
  document.querySelectorAll('[data-hair]').forEach(b => { const on = hs === b.dataset.hair; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  { const hi = $('hairInter'); if (hi) hi.checked = (S.p.hairInter ?? 1) > 0; }
  for (const k of ['shapeAmt', 'faceAmt', 'hairOp', 'hairThick', 'hairFric', 'hairVol']) { const el = $('s-' + k); if (el) { el.value = S.p[k]; $('s-' + k + '-o').textContent = pct(S.p[k]); } }
  document.querySelectorAll('[data-face]').forEach(b => { const on = S.p.face === b.dataset.face; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('[data-horn]').forEach(b => { const on = (S.p.horns || 'none') === b.dataset.horn; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  for (const k of ['hornSize', 'hornTilt', 'hornSpread']) { const el = $('s-' + k); if (el) { el.value = S.p[k]; $('s-' + k + '-o').textContent = (k === 'hornSize' ? pct : sgn)(S.p[k]); } }
  { const c = $('c-horn'); if (c) c.value = S.p.horn; }
  document.querySelectorAll('[data-brow]').forEach(b => { const on = S.p.browStyle === b.dataset.brow; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  for (const [k] of BROWSL) { const el = $('s-' + k); if (el) { el.value = S.p[k]; $('s-' + k + '-o').textContent = (k === 'browArch' ? sgn : pct)(S.p[k]); } }
  if ($('baseon')) $('baseon').checked = S.p.base !== 'none';
  document.querySelectorAll('[data-under]').forEach(b => { const on = S.p.baseUnder === b.dataset.under; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('[data-wear]').forEach(b => { const on = S.p[b.dataset.wear] === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
function setColor(k, c, doCommit) {
  S.p[k] = c;
  if (k === 'eyes') { eyeMat.map.dispose(); eyeMat.map = eyeTexture(c); eyeMat.needsUpdate = true; }
  paint(); syncBodyTab();
  if (doCommit) commit();
}

const PART_GROUPS = [['Head and torso', ['head', 'neck', 'chest', 'abdomen', 'pelvis']], ['Arms', ['upperArm_L', 'forearm_L', 'hand_L', 'upperArm_R', 'forearm_R', 'hand_R']], ['Legs', ['thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R']]];
function attName(a) {
  const L = A.LIB[a.type];
  let side = '';
  if (a.bone === 'head' || ['neck', 'chest', 'abdomen', 'pelvis'].includes(a.bone)) side = a.p[0] > 0.004 ? ', left' : a.p[0] < -0.004 ? ', right' : '';
  const where = a.bone === 'head' && L.cat !== 'Limbs' ? '' : ' on ' + A.boneLabel(a.bone).toLowerCase();
  return L.name + side + where;
}
function renderParts() {
  const isSel = (k, v) => sel && sel.kind === k && (k === 'bone' ? sel.n === v : sel.id === v);
  let h = '';
  for (const [title, list] of PART_GROUPS) {
    h += `<h2>${title}</h2>`;
    for (const n of list) {
      const off = !!S.p.seg[n]?.off, gone = !act[n] && !off, root = n === 'pelvis';
      h += `<div class="prow${isSel('bone', n) ? ' on' : ''}${off || gone ? ' off' : ''}"><button class="nm" data-selbone="${n}">${esc(A.boneLabel(n))}${gone ? '<small> removed with its parent</small>' : ''}</button>` +
        (root ? '<span class="mini ghost">Root</span>' : `<button class="mini" data-tog="${n}">${off ? 'Restore' : 'Remove'}</button>`) + '</div>';
    }
  }
  h += `<h2>Features (${S.att.length})</h2>`;
  if (!S.att.length) h += '<p class="note">No features yet. Add some from the Add features tab.</p>';
  for (const a of S.att) {
    h += `<div class="prow${isSel('att', a.id) ? ' on' : ''}${act[a.bone] ? '' : ' off'}"><button class="nm" data-selatt="${a.id}">${esc(attName(a))}</button><button class="mini" data-delatt="${a.id}">Remove</button></div>`;
  }
  $('tab-parts').innerHTML = h;
}
function renderAdd() {
  const cats = ['Face', 'Hair', 'Limbs'];
  let h = `<p class="note">Pick a feature, then click anywhere on the body to attach it. Hair styles go straight onto the head.</p>
    <label class="check"><input type="checkbox" id="mirror" ${G.mirror ? 'checked' : ''}> Add a mirrored copy on the other side</label>`;
  for (const c of cats) {
    h += `<h2>${c}</h2><div class="lib">` + Object.entries(A.LIB).filter(([, L]) => L.cat === c)
      .map(([k, L]) => `<button class="card${placing === k ? ' on' : ''}" data-lib="${k}"><b>${esc(L.name)}</b><span>${esc(L.desc)}</span></button>`).join('') + '</div>';
  }
  $('tab-add').innerHTML = h;
  $('mirror').addEventListener('change', e => { G.mirror = e.target.checked; });
}
function renderInspector() {
  const el = $('insp');
  if (!sel) { el.innerHTML = '<p class="note">Click any part of the body to select it. Double-click to zoom in.</p>'; return; }
  if (sel.kind === 'bone') {
    el.innerHTML = `<div class="ihead"><h3>${esc(A.boneLabel(sel.n))}</h3><button class="mini" id="i-focus">Zoom to</button></div><p class="note">Shape this part with the sliders in the Body tab.</p>`;
  } else {
    const a = S.att.find(x => x.id === sel.id);
    if (!a) { sel = null; return renderInspector(); }
    const L = A.LIB[a.type], strand = L.kind === 'strand', mm = v => Math.round(v * 1000) + ' mm', deg = v => Math.round(v * 180 / Math.PI) + '°';
    const rows = [];
    if (!strand || a.type === 'brow') rows.push(['size', 'Size', 0.4, 2.5, 0.01, pct, 1], ['spin', 'Rotation', -3.14, 3.14, 0.01, deg, 0]);
    if (!strand) rows.push(['d', 'Depth', -0.03, 0.015, 0.0005, mm, 0]);
    if (strand) rows.push(['len', 'Strand length', 0.3, 3, 0.01, pct, 1], ['amt', 'Density', 0.2, 1.6, 0.01, pct, 1], ['stiff', 'Stiffness', 0.2, 2, 0.01, pct, 1]);
    el.innerHTML = `<div class="ihead"><h3>${esc(attName(a))}</h3><button class="mini" id="i-focus">Zoom to</button></div>` +
      rows.map(([k, l, lo, hi2, st, f, def]) => slider('i-' + k, l, lo, hi2, st, a[k] ?? def, f)).join('') +
      `<div class="btns"><button class="btn danger" id="i-del">Remove</button></div>`;
    for (const [k, , , , , f] of rows) {
      const r = $('i-' + k);
      r.addEventListener('input', () => { a[k] = +r.value; $('i-' + k + '-o').textContent = f(a[k]); if (strand && k !== 'size' && k !== 'spin') { buildStrands(); paint(); } else requestLive(); });
      r.addEventListener('change', () => { commit(); requestBuild('full'); });
    }
    $('i-del').addEventListener('click', () => removeAtt(a.id));
  }
  $('i-focus')?.addEventListener('click', focusSel);
}
function toggleBone(n) {
  return;
  const sg = (S.p.seg[n] ??= {});
  sg.off = !sg.off;
  commit(); requestBuild('full');
}
function removeAtt(id) {
  S.att = S.att.filter(a => a.id !== id);
  if (sel?.kind === 'att' && sel.id === id) sel = null;
  commit(); requestBuild('full');
}
function setSel(s) {
  sel = s;
  U.uSel.value = !s ? -1 : s.kind === 'bone' ? A.BONES.indexOf(s.n) : 1000 + s.id;
  renderParts(); renderInspector();
  if (typeof poseSelHook === 'function') poseSelHook(s);
}
function setPlacing(type) {
  placing = type;
  stage.classList.toggle('placing', !!type);
  showHint(type ? `Click on the body to attach: ${A.LIB[type].name}. Press Esc to cancel.` : '');
  renderAdd();
}
function addStyle(type) {
  if (!act.head) { showHint('Restore the head first: hair grows on the head.', 3000); return; }
  const L = A.LIB[type];
  if (L.scalp) S.att = S.att.filter(a => !(a.bone === 'head' && A.LIB[a.type]?.scalp));
  const a = {id: S.nid++, type, bone: 'head', p: [0, 0.2, 0], n: [0, 1, 0], size: 1, spin: 0, d: 0};
  S.att.push(a); commit(); requestBuild('full'); setSel({kind: 'att', id: a.id});
}
let hintT = 0;
function showHint(t, ms) {
  const h = $('hint'); clearTimeout(hintT);
  h.textContent = t; h.hidden = !t;
  if (ms) hintT = setTimeout(() => { h.hidden = true; }, ms);
}
function setMode(m) {
  mode = m;
  $('m-sculpt').classList.toggle('on', m === 'sculpt'); $('m-phys').classList.toggle('on', m === 'phys');
  $('m-sculpt').setAttribute('aria-pressed', m === 'sculpt'); $('m-phys').setAttribute('aria-pressed', m === 'phys');
  document.querySelectorAll('.physonly').forEach(e => { e.hidden = m !== 'phys'; });
  document.querySelectorAll('.sculptonly').forEach(e => { e.hidden = m === 'phys'; });
  showHint(m === 'phys' ? 'Drag any body part to push or pull it. Her muscles pull it back.' : '', m === 'phys' ? 3500 : 0);
}
const LSL = [['exp', 'Brightness', 0.4, 1.8, 0.01, pct], ['key', 'Main light', 0, 6, 0.05, v => v.toFixed(1)], ['az', 'Light direction', -180, 180, 1, v => Math.round(v) + '°'],
  ['el', 'Light height', 3, 88, 1, v => Math.round(v) + '°'], ['rim', 'Rim light', 0, 6, 0.05, v => v.toFixed(1)], ['amb', 'Ambient fill', 0, 2, 0.01, v => v.toFixed(2)], ['warm', 'Warmth', -1, 1, 0.01, sgn]];
const BGS = [['', 'Auto'], ['#000000', 'Black'], ['#16161a', 'Charcoal'], ['#5a5a5e', 'Grey'], ['#f2f0ed', 'White'], ['#e8d9c8', 'Warm'], ['#0f1a33', 'Navy'], ['#2a1030', 'Plum']];
function buildLightUI() {
  $('light').innerHTML = `<div class="chips" role="group" aria-label="Lighting preset">${Object.keys(LPRE).map(k => `<button class="chip" data-lpre="${esc(k)}" aria-pressed="false">${esc(k)}</button>`).join('')}</div>` +
    LSL.map(([k, l, a, b, st, f]) => slider('l-' + k, l, a, b, st, LT[k], f)).join('') +
    `<label class="check"><input type="checkbox" id="l-shadow"> Shadows</label>` +
    `<h2>Background</h2><div class="swatches" role="group" aria-label="Background">${BGS.map(([c, n]) => `<button class="sw" data-bg="${c}" title="${n}" aria-label="${n} background" style="background:${c || 'var(--stage)'}"></button>`).join('')}<input type="color" id="l-bgc" aria-label="Custom background colour"></div>`;
  const sync = () => {
    document.querySelectorAll('[data-lpre]').forEach(b => { const on = LT.preset === b.dataset.lpre; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    for (const [k, , , , , f] of LSL) { $('l-' + k).value = LT[k]; $('l-' + k + '-o').textContent = f(LT[k]); }
    $('l-shadow').checked = !!LT.shadow; $('l-bgc').value = LT.bg || '#28282b';
    document.querySelectorAll('[data-bg]').forEach(b => b.classList.toggle('on', b.dataset.bg === (LT.bg || '')));
  };
  $('light').addEventListener('click', e => {
    const p = e.target.closest('[data-lpre]');
    if (p) { LT = {...LT, ...LPRE[p.dataset.lpre], preset: p.dataset.lpre, warm: 0}; applyLight(true); sync(); }
    const b = e.target.closest('[data-bg]');
    if (b) { LT.bg = b.dataset.bg; applyLight(true); sync(); }
  });
  for (const [k, , , , , f] of LSL) $('l-' + k).addEventListener('input', e => { LT[k] = +e.target.value; $('l-' + k + '-o').textContent = f(LT[k]); applyLight(true); });
  $('l-shadow').addEventListener('change', e => { LT.shadow = e.target.checked; applyLight(true); });
  $('l-bgc').addEventListener('input', e => { LT.bg = e.target.value; applyLight(true); sync(); });
  sync();
}
// full screen: the model alone fills the screen (and the browser goes full screen where it is allowed)
function setFull(on) {
  $('app').classList.toggle('fs', on);
  $('fullscreen').textContent = on ? 'Exit full screen' : 'Full screen';
  $('fullscreen').setAttribute('aria-pressed', on);
  document.body.classList.toggle('fsmode', on); if (on) scrollTo(0, 0);
  // the browser's own full screen where it is offered (Safari needs the webkit names; iPhone has none, so there the
  // panels are simply hidden and the model fills the page)
  const el = document.documentElement, fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen, exit = document.exitFullscreen || document.webkitExitFullscreen;
  try { if (on && !fsEl && req) { const r = req.call(el); r?.catch?.(() => {}); } if (!on && fsEl && exit) { const r = exit.call(document); r?.catch?.(() => {}); } } catch (e) {}
  setTimeout(fullView, 80); setTimeout(fullView, 400);
}
$('fullscreen').addEventListener('click', () => setFull(!$('app').classList.contains('fs')));
$('fullview').addEventListener('click', fullView);
// capture: render one frame and read it straight back, show it, and offer it as a PNG (through the viewer's own
// save prompt inside Claude, or an ordinary download link elsewhere)
// hosting toolbars (Netlify's team toolbar) float over the bottom of the page: measure them and give them their own strip
(() => {
  let ro = null, seen = null;
  const fit = () => {
    const f = document.getElementById('nl-hud-frame') || document.querySelector('iframe[id^="netlify"], #netlify-drawer, netlify-drawer');
    if (f !== seen) { ro?.disconnect(); seen = f; if (f && window.ResizeObserver) { ro = new ResizeObserver(fit); ro.observe(f); } }
    let d = 0;
    if (f) { const r = f.getBoundingClientRect(), cs = getComputedStyle(f); if (r.height > 0 && r.width > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && r.top > innerHeight * 0.5) d = Math.ceil(innerHeight - r.top) + 4; }
    const v = d + 'px'; if (document.documentElement.style.getPropertyValue('--dock') !== v) { document.documentElement.style.setProperty('--dock', v); window.dispatchEvent(new Event('resize')); }
  };
  new MutationObserver(fit).observe(document.body, {childList: true});
  addEventListener('resize', () => requestAnimationFrame(fit)); fit(); setTimeout(fit, 1500); setTimeout(fit, 5000);
})();
let DL = null;
try { window.claude?.use?.('downloads').then(d => { DL = d; }).catch(() => {}); } catch {}
let shot = null;
function saveShot() {
  if (!shot) return;
  if (DL) {
    fetch(shot.url).then(r => r.blob()).then(blob => DL.save({filename: shot.name, data: blob}))
      .then(() => showHint('Picture saved.', 2500))
      .catch(e => showHint(e?.code === 'declined' ? 'Not saved.' : 'This view cannot save files; right-click the picture to save it.', 3500));
  } else {
    const a = document.createElement('a'); a.href = shot.url; a.download = shot.name; document.body.append(a); a.click(); a.remove();
  }
}
$('capture').addEventListener('click', () => {
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png'), d = new Date(), z = n => String(n).padStart(2, '0');
  shot = {url, name: `character-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.png`};
  $('shotimg').src = url; $('shotbox').hidden = false;
});
$('shotdl').addEventListener('click', saveShot);
$('shotclose').addEventListener('click', () => { $('shotbox').hidden = true; });
// zoom buttons and slider: the slider runs from far (left) to close (right) on a log scale, like the scroll wheel
const zLog = Math.log(10 / 0.25), dOf = v => 0.25 * Math.exp((1 - v) * zLog), vOf = d => 1 - Math.log(Math.max(0.25, Math.min(10, d)) / 0.25) / zLog;
let zoomDrag = false;
const zoomBy = f => { focus = null; const cur = zoom.goal ?? camera.position.distanceTo(controls.target); zoom.goal = Math.max(controls.minDistance, Math.min(controls.maxDistance, cur * f)); };
$('zoomin').addEventListener('click', () => zoomBy(0.8));
$('zoomout').addEventListener('click', () => zoomBy(1.25));
$('zoomr').addEventListener('input', e => { zoomDrag = true; focus = null; zoom.goal = dOf(+e.target.value); });
$('zoomr').addEventListener('change', () => { zoomDrag = false; });
function syncZoom() { if (!zoomDrag) $('zoomr').value = vOf(zoom.goal ?? camera.position.distanceTo(controls.target)); }
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => { if (!(document.fullscreenElement || document.webkitFullscreenElement) && $('app').classList.contains('fs')) setFull(false); });
function refreshUI() { renderParts(); renderInspector(); if (!$('tab-add').hidden) renderAdd(); }

document.querySelector('.tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  document.querySelectorAll('.tabs button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
  for (const t of ['body', 'face', 'hair', 'style', 'pose', 'cast', 'draw']) $('tab-' + t).hidden = t !== b.dataset.tab;
  if (b.dataset.tab === 'add') renderAdd();
  if (b.dataset.tab === 'parts') renderParts();
});
$('tab-parts').addEventListener('click', e => {
  const t = e.target.closest('[data-tog]'); if (t) return toggleBone(t.dataset.tog);
  const sb = e.target.closest('[data-selbone]'); if (sb) return setSel({kind: 'bone', n: sb.dataset.selbone});
  const sa = e.target.closest('[data-selatt]'); if (sa) return setSel({kind: 'att', id: +sa.dataset.selatt});
  const da = e.target.closest('[data-delatt]'); if (da) return removeAtt(+da.dataset.delatt);
});
$('tab-add').addEventListener('click', e => {
  const c = e.target.closest('[data-lib]'); if (!c) return;
  const k = c.dataset.lib, L = A.LIB[k];
  if (world) exitPhysics();
  if (L.scalp) { setPlacing(null); addStyle(k); return; }
  setPlacing(placing === k ? null : k);
});
$('m-sculpt').addEventListener('click', () => { if (world) exitPhysics(); });
$('m-phys').addEventListener('click', () => enterPhysics(false));
$('sndtog').addEventListener('change', e => { SFX.setOn(e.target.checked); localStorage.setItem('bc_snd', e.target.checked ? '1' : '0'); });
$('sndvol').addEventListener('input', e => { SFX.setVol(+e.target.value); $('sndvol-o').textContent = pct(+e.target.value); localStorage.setItem('bc_sndvol', e.target.value); });
{ const on = localStorage.getItem('bc_snd') !== '0', v = +(localStorage.getItem('bc_sndvol') ?? 0.6); $('sndtog').checked = on; $('sndvol').value = v; $('sndvol-o').textContent = pct(v); SFX.setVol(v); if (!on) SFX.setOn(false); }
$('drop').addEventListener('click', () => enterPhysics(true));
$('standup').addEventListener('click', () => { recentre(); enterPhysics(false); });
$('grav').addEventListener('input', e => { G.grav = +e.target.value; $('grav-o').textContent = pct(G.grav); world?.gravity.set(0, -9.82 * G.grav, 0); });
$('motion').addEventListener('click', e => {
  const b = e.target.closest('[data-mot]'); if (!b) return;
  G.motion = b.dataset.mot; if (W[G.motion] < 0.05) MSTART[G.motion] = time;
  SFX.motion(G.motion);
  if (world) exitPhysics(); // motions play in Sculpt; picking one leaves Physics
  for (const x of $('motion').querySelectorAll('button')) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }
});
// motions come in three sets; the switch shows one set's buttons at a time (the playing motion keeps playing)
$('motcat').addEventListener('click', e => {
  const c = e.target.closest('[data-cat]'); if (!c) return;
  for (const x of $('motcat').querySelectorAll('button')) { x.classList.toggle('on', x === c); x.setAttribute('aria-pressed', x === c); }
  for (const x of $('motion').querySelectorAll('button')) x.hidden = x.dataset.cat !== c.dataset.cat;
});
$('hold').addEventListener('change', e => {
  G.hold = e.target.checked;
  // switching Hold back on: she starts from a fall wherever she lies and gets up there
  const pb = bodies.pelvis?.body;
  if (G.hold && pb) Object.assign(balance, {bal: 0.06, down: 1, calm: 0, t: 0, ox: pb.position.x - TGT.pelvis.p.x, oz: pb.position.z - TGT.pelvis.p.z});
});
$('stiff').addEventListener('input', e => { G.stiff = +e.target.value; $('stiff-o').textContent = pct(G.stiff); });
$('recentre').addEventListener('click', recentre);
function setPerf(on) {
  PERF.on = on; localStorage.setItem('bc_perf', on ? '1' : '0'); $('perftog').checked = on;
  PR_MAX = prCap(); perf.pr = PR_MAX; renderer.setPixelRatio(PR_MAX); renderer.setSize(stage.clientWidth, stage.clientHeight, false);
  const m = on ? 1024 : 2048; key.shadow.mapSize.set(m, m); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
  buildStrands();
}
$('perftog').checked = PERF.on;
$('perftog').addEventListener('change', e => { setPerf(e.target.checked); showHint(e.target.checked ? 'Performance mode on: lighter hair, shadows and resolution' : 'Performance mode off: full quality', 2200); });
$('wind').addEventListener('input', e => { G.wind = +e.target.value; $('wind-o').textContent = pct(G.wind); });
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('randomchar').addEventListener('click', randomCharacter);
$('reset').addEventListener('click', () => { S = clone(DEFAULT); sel = null; restore(JSON.stringify(S)); commit(); });
const designText = async () => { const sn = await paintSnap(); return JSON.stringify(sn.body || Object.keys(sn.cloth).length ? {...S, paint: sn} : S); };
$('copy').addEventListener('click', async () => {
  // the clipboard item is handed over at once with the text still being packed, so Safari keeps the click's permission
  const txt = designText();
  try {
    if (window.ClipboardItem && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({'text/plain': txt.then(t => new Blob([t], {type: 'text/plain'}))})]);
    else await navigator.clipboard.writeText(await txt); showHint('Design copied. Paste it into Load design later to bring it back.', 3000); }
  catch { $('loadbox').hidden = false; $('loadtext').value = await txt; $('loadtext').select(); showHint('Copy the text in the box.', 3000); }
});
$('paste').addEventListener('click', () => { $('loadbox').hidden = false; $('loadtext').value = ''; $('loadtext').focus(); });
$('loadcancel').addEventListener('click', () => { $('loadbox').hidden = true; });
$('loadapply').addEventListener('click', () => {
  let o = null, paint; try { const raw = JSON.parse($('loadtext').value); paint = raw?.paint; o = sane(raw); } catch {}
  if (!o) { $('loaderr').hidden = false; return; }
  $('loaderr').hidden = true; $('loadbox').hidden = true;
  S = o; sel = null; restore(JSON.stringify(S)); commit();
  applyPaint(paint).then(() => showHint(paint ? 'Design and drawing loaded.' : 'Design loaded.', 2500)); // a design copied with its drawing brings the drawing back; one without clears it
});
addEventListener('keydown', e => {
  const typing = /input|textarea/i.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (typing) return;
  if (e.key === 'Escape') { if ($('app').classList.contains('fs')) setFull(false); else if (placing) setPlacing(null); else setSel(null); }
  if (e.key === 'f' || e.key === 'F') fullView();
  if (e.key === '+' || e.key === '=') zoomBy(0.8);
  if (e.key === '-' || e.key === '_') zoomBy(1.25);
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
    e.preventDefault();
    if (sel.kind === 'att') removeAtt(sel.id); else if (!S.p.seg[sel.n]?.off) toggleBone(sel.n);
  }
});

// ---------------- frame loop ----------------
const clock = new THREE.Clock(), Zv = new THREE.Vector3(0, 0, 1), camL = new THREE.Vector3(), dv = new THREE.Vector3(), axv = new THREE.Vector3();
let time = 0, hairAcc = 0;
const HAIRGOLD = new THREE.Color(0xffd04a);
function updateEyes() {
  for (const e of eyes) {
    const n = e.userData.n;
    if (!G.eyesFollow) { e.quaternion.setFromUnitVectors(Zv, n); continue; }
    camL.copy(camera.position); e.parent.worldToLocal(camL);
    dv.copy(camL).sub(e.position).normalize();
    const ang = n.angleTo(dv), lim = 0.3;
    if (ang > lim) { axv.crossVectors(n, dv).normalize(); dv.copy(n).applyAxisAngle(axv, lim); }
    e.quaternion.setFromUnitVectors(Zv, dv);
  }
}
const Lw = norm([2.2, 4.2, 3.2]);
// Hair-to-hair interaction on a voxel grid (the method real-time hair renderers use): every simulated point drops its
// mass and velocity into the grid. Each point then (1) takes on part of its neighbours' average velocity: friction
// between strands, so hair moves as one soft mass instead of single jittery wisps; (2) is pushed down the density
// gradient where strands crowd: hair keeps its volume and lies in layers instead of passing through itself; and
// (3) feels less wind the deeper it sits inside the hair (shielding).
const HGR = {cell: 0.02, n: [0, 0, 0], o: [0, 0, 0], d: new Float32Array(0), vx: null, vy: null, vz: null, mean: 0, ok: false};
function hairGrid(list, pass) {
  const c = HGR.cell; let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9, cnt = 0;
  for (const st of list) { const P = st.P, m = st.ng * st.N * 3; for (let j = 0; j < m; j += 3) { const x = P[j], y = P[j + 1], z = P[j + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; } cnt += m; }
  if (!cnt) { HGR.ok = false; return; }
  const nx = Math.min(48, Math.ceil((x1 - x0) / c) + 3), ny = Math.min(80, Math.ceil((y1 - y0) / c) + 3), nz = Math.min(48, Math.ceil((z1 - z0) / c) + 3), tot = nx * ny * nz;
  if (HGR.d.length < tot) { HGR.d = new Float32Array(tot); HGR.vx = new Float32Array(tot); HGR.vy = new Float32Array(tot); HGR.vz = new Float32Array(tot); }
  const D = HGR.d, VX = HGR.vx, VY = HGR.vy, VZ = HGR.vz; D.fill(0, 0, tot); VX.fill(0, 0, tot); VY.fill(0, 0, tot); VZ.fill(0, 0, tot);
  HGR.n = [nx, ny, nz]; HGR.o = [x0 - c, y0 - c, z0 - c];
  const ox = x0 - c, oy = y0 - c, oz = z0 - c, sxy = nx * ny;
  // splat with trilinear weights
  for (const st of list) {
    const P = st.P, Q = st.Q, N = st.N;
    for (let s = 0; s < st.ng; s++) for (let i = 1; i < N; i++) {
      const j = (s * N + i) * 3, gx = (P[j] - ox) / c, gy = (P[j + 1] - oy) / c, gz = (P[j + 2] - oz) / c;
      const ix = Math.min(nx - 2, Math.max(0, gx | 0)), iy = Math.min(ny - 2, Math.max(0, gy | 0)), iz = Math.min(nz - 2, Math.max(0, gz | 0)), fx = gx - ix, fy = gy - iy, fz = gz - iz;
      const vx = P[j] - Q[j], vy = P[j + 1] - Q[j + 1], vz = P[j + 2] - Q[j + 2];
      for (let k = 0; k < 8; k++) {
        const a = k & 1, b = (k >> 1) & 1, d = k >> 2, w = (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (d ? fz : 1 - fz), q = ix + a + (iy + b) * nx + (iz + d) * sxy;
        D[q] += w; VX[q] += vx * w; VY[q] += vy * w; VZ[q] += vz * w;
      }
    }
  }
  let sum = 0, nz0 = 0;
  for (let q = 0; q < tot; q++) if (D[q] > 1e-4) { VX[q] /= D[q]; VY[q] /= D[q]; VZ[q] /= D[q]; sum += D[q]; nz0++; }
  HGR.mean = nz0 ? sum / nz0 : 1; HGR.ok = true;
  // apply: friction toward the local average velocity, and a push out of crowded cells
  const FR = 0.1 + 0.1 * (S.p.hairFric ?? 1), RHO = HGR.mean * 1.6, PUSH = 0.0011 * (S.p.hairVol ?? 1);
  for (const st of list) {
    const P = st.P, Q = st.Q, N = st.N;
    for (let s = 0; s < st.ng; s++) {
      const pin = st.pinS ? st.pinS[s] : 0;
      for (let i = Math.max(2, pin + 1); i < N; i++) {
        const j = (s * N + i) * 3, gx = (P[j] - ox) / c, gy = (P[j + 1] - oy) / c, gz = (P[j + 2] - oz) / c;
        const ix = Math.min(nx - 2, Math.max(1, Math.round(gx))), iy = Math.min(ny - 2, Math.max(1, Math.round(gy))), iz = Math.min(nz - 2, Math.max(1, Math.round(gz))), q = ix + iy * nx + iz * sxy;
        const t = i / (N - 1), f = FR * (0.4 + 0.6 * t);
        // velocity smoothing (keeps momentum: Q moves, P stays)
        Q[j] += ((P[j] - Q[j]) - VX[q]) * f; Q[j + 1] += ((P[j + 1] - Q[j + 1]) - VY[q]) * f; Q[j + 2] += ((P[j + 2] - Q[j + 2]) - VZ[q]) * f;
        const dn = D[q];
        if (dn > RHO) {
          let gxd = D[q + 1] - D[q - 1], gyd = D[q + nx] - D[q - nx], gzd = D[q + sxy] - D[q - sxy];
          const gl = Math.hypot(gxd, gyd, gzd);
          if (gl > 1e-6) {
            const k = Math.min(1, dn / RHO - 1) * PUSH / gl; gxd *= k; gyd *= k; gzd *= k;
            P[j] -= gxd; P[j + 1] -= gyd; P[j + 2] -= gzd; Q[j] -= gxd * 0.8; Q[j + 1] -= gyd * 0.8; Q[j + 2] -= gzd * 0.8;
          }
        }
      }
    }
  }
}
// how deep a point sits inside the hair (0 outside .. 1 deep), from the last grid
function hairShield(x, y, z) {
  if (!HGR.ok) return 0;
  const c = HGR.cell, [nx, ny, nz] = HGR.n, ix = Math.round((x - HGR.o[0]) / c), iy = Math.round((y - HGR.o[1]) / c), iz = Math.round((z - HGR.o[2]) / c);
  if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return 0;
  return Math.min(1, HGR.d[ix + iy * nx + iz * nx * ny] / (HGR.mean * 2.5));
}
// ---- hair physics on a background thread. The worker runs the very same strand code (step, restMask, hairGrid
// below, sent across as text), on its own copy of the guide strands; each frame it is given the bones and body shapes
// and sends the guide points back. Its answer is a frame old, so before drawing it is carried along by however far
// each strand's bone has moved since. If a worker cannot start, the hair simply runs here as before. ----
const HW = {w: null, failed: false, busy: false, since: 0, gen: 0, acc: 0, res: null};
function hairWorkerSrc() {
  const fn = (f, name) => f.toString().replace(new RegExp('^' + name + '\\s*\\('), 'function (');
  return `'use strict';
let time = 0; const G = {grav: 1}, PWR = {l: 0}, S = {p: {}};
const HGR = {cell: 0.02, n: [0, 0, 0], o: [0, 0, 0], d: new Float32Array(0), vx: null, vy: null, vz: null, mean: 0, ok: false};
${hairBounds.toString()}
${hairGrid.toString()}
${hairShield.toString()}
const stepFn = ${fn(Strands.prototype.step, 'step')};
const maskFn = ${fn(Strands.prototype.restMask, 'restMask')};
let gen = -1, list = [], acc = 0;
onmessage = e => {
  const m = e.data;
  if (m.t === 'init') {
    gen = m.gen; acc = 0;
    list = m.strands.map(d => Object.assign(d, {P: new Float32Array(d.ng * d.N * 3), Q: new Float32Array(d.ng * d.N * 3), init: false, mask: null, maskN: 0,
      bone: {matrixWorld: {elements: null}}, spec: {len: d.len}, a: {type: d.type}, step: stepFn, restMask: maskFn}));
    return;
  }
  if (m.t === 'mask') { for (const s of list) s.mask = null; return; }
  if (m.t !== 'step' || m.gen !== gen) return;
  time = m.time; G.grav = m.grav; PWR.l = m.lift; S.p = m.sp;
  const cols = hairBounds(m.cols), h = 1 / 90;
  for (let i = 0; i < list.length; i++) list[i].bone.matrixWorld.elements = m.mats[i];
  acc += m.dt; let steps = 0;
  while (acc >= h && steps < m.max) { for (const s of list) s.step(h, m.wind, s.collide ? cols : []); acc -= h; steps++; }
  if (acc > h) acc = 0;
  if (steps && m.grid) hairGrid(list.filter(s => s.len > 0.03 && s.type !== 'brow' && s.type !== 'lash'));
  const out = list.map(s => s.P.slice());
  postMessage({gen, out, mats: m.mats}, out.map(a => a.buffer));
};`;
}
function hairWorkerInit() {
  if (HW.failed) return;
  if (!HW.w) {
    try {
      const url = URL.createObjectURL(new Blob([hairWorkerSrc()], {type: 'text/javascript'}));
      HW.w = new Worker(url);
      HW.w.onmessage = e => { if (e.data.gen === HW.gen) { HW.res = e.data; HW.busy = false; } };
      HW.w.onerror = e => { console.warn('Hair worker stopped; hair physics continues on the main thread.', e.message || ''); hairWorkerFail(); };
    } catch (e) { hairWorkerFail(); return; }
  }
  HW.gen++; HW.busy = false; HW.res = null; HW.acc = 0;
  HW.w.postMessage({t: 'init', gen: HW.gen, strands: strands.map(s => ({N: s.N, ng: s.ng, rest: s.rest.slice(0, s.ng * s.N * 3), sl: s.sl.slice(0, s.ng * (s.N - 1)),
    k: s.k, bend: s.bend, pinS: s.pinS ? s.pinS.slice(0, s.ng) : null, len: s.spec.len, type: s.a.type, collide: !!s.collide}))});
}
function hairWorkerFail() { HW.failed = true; try { HW.w?.terminate(); } catch (e) {} HW.w = null; for (const s of strands) s.init = false; }
const _hwA = new THREE.Matrix4(), _hwB = new THREE.Matrix4();
// send this frame's job if the worker is free, and lay its latest answer into the strands, moved with their bones
function hairWorkerFrame(dt, wind) {
  HW.acc += dt;
  if (HW.busy && performance.now() - HW.since > 1500) HW.busy = false; // a lost answer: ask again
  if (!HW.busy) {
    HW.busy = true; HW.since = performance.now();
    HW.w.postMessage({t: 'step', gen: HW.gen, dt: HW.acc, time, grav: G.grav, lift: PWR.l, wind, cols: hairColliders(), max: PERF.on ? 1 : 3,
      mats: strands.map(s => s.bone.matrixWorld.elements.slice()), grid: (S.p.hairInter ?? 1) > 0 && !PERF.on, sp: {hairFric: S.p.hairFric, hairVol: S.p.hairVol}});
    HW.acc = 0;
  }
  const r = HW.res; if (!r || r.out.length !== strands.length) return false;
  for (let i = 0; i < strands.length; i++) {
    const s = strands[i], src = r.out[i], P = s.P, n = src.length;
    _hwB.fromArray(r.mats[i]).invert(); _hwA.fromArray(s.bone.matrixWorld.elements).multiply(_hwB);
    const e = _hwA.elements;
    if (Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) + Math.abs(e[0] - 1) + Math.abs(e[5] - 1) + Math.abs(e[10] - 1) < 1e-7) { P.set(src); continue; }
    for (let j = 0; j < n; j += 3) {
      const x = src[j], y = src[j + 1], z = src[j + 2];
      P[j] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[j + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[j + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
  }
  return true;
}
function updateHair(dt) {
  if (!strands.length) return;
  hairAcc += dt;
  const h = 1 / 90;
  let steps = 0;
  const w = G.wind * 6, wind = [w * (0.75 + 0.35 * Math.sin(time * 1.3) + 0.2 * Math.sin(time * 3.7)), w * 0.1 * Math.sin(time * 2.1), w * 0.35 * Math.cos(time * 0.9)];
  if (HW.w) { hairAcc = 0; if (!hairWorkerFrame(dt, wind)) return; }
  else {
  const cols = hairBounds(hairColliders()), long = strands.filter(s => s.spec.len > 0.03 && s.a.type !== 'brow' && s.a.type !== 'lash');
  const maxSteps = PERF.on ? 1 : 2;
  while (hairAcc >= h && steps < maxSteps) {
    for (const s of strands) s.step(h, wind, s.collide ? cols : []);
    hairAcc -= h; steps++;
  }
  // hair against hair once per frame: it shapes volume and shields from wind, and does not need every substep
  if (steps && long.length && (S.p.hairInter ?? 1) > 0 && !PERF.on) hairGrid(long);
  if (hairAcc > h) hairAcc = PERF.on ? hairAcc % h : 0;
  }
  for (const s of strands) s.follow();
  hairU.uOp.value = S.p.hairOp ?? 0.9; hairU.uThick.value = (S.p.hairThick ?? 1) * (PERF.on ? 1.4 : 1);
  hairU.uPix.value = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, renderer.domElement.height);
  const V = camera.position.clone().sub(controls.target).normalize(), H = norm(add(LDIR.k, V.toArray())), base = new THREE.Color(S.p.hair);
  if (WET.k > 0.01) base.multiplyScalar(1 - 0.3 * WET.k);
  if (PWR.sw > 0.01 && S.p.formHair && TRANS[PWR.skin]) base.lerp(_fxc.set(TRANS[PWR.skin].hair), PWR.sw);
  if (PWR.g > 0.01) base.lerp(PWR.hair, PWR.g).multiplyScalar(1 + PWR.glow * PWR.g * (0.9 + 0.1 * Math.sin(time * 13)));
  for (const s of strands) s.draw(LDIR.k, H, base);
}
function frame() {
  requestAnimationFrame(frame);
  const dtRaw = clock.getDelta(), dt = Math.min(dtRaw, 0.05);
  adaptRes(dtRaw);
  time += dt;
  liveStep();
  if (world) { computePose(dt); world.step(HSTEP, dt, 6); syncBones(); }
  else if (rig) applyPose(dt);
  if (rig) { poseFingers(dt); softStep(dt); }
  stepPowerFX(dt); stepParticles(dt); stepLife(dt); stepStudio(dt);
  stepFocus(dt); stepZoom(dt); syncZoom();
  followCam(dt);
  { // the camera may sink right down to the floor and look up, but never below it
    const d = camera.position.distanceTo(controls.target), c = (0.03 - controls.target.y) / Math.max(d, 1e-3);
    controls.maxPolarAngle = Math.min(Math.PI * 0.85, Math.acos(Math.max(-1, Math.min(1, c))));
  }
  controls.update();
  if (rig) {
    rig.updateMatrixWorld(true);
    const pb = bonesObj.pelvis; blob.position.x = pb.position.x; blob.position.z = pb.position.z + 0.02;
    const hgt = Math.max(0, pb.position.y - (SK?.pelvis.t[1] ?? 1));
    blob.material.opacity = Math.max(0.15, 1 - hgt * 0.8);
  }
  stepFX(dt);
  updateEyes();
  updateHair(dt);
  uploadPaint();
  renderer.render(scene, camera);
}

// =========================== studio ===========================
// World (environments, sky, time of day, weather), flight, a pose editor, an animation timeline, power-up chains,
// makeup, accessories and a photo mode. Everything here is driven by stepStudio(dt) once a frame.
const STU = {};
const lsGet = (k, d) => { const v = localStorage.getItem(k); return v === null ? d : v; };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
const mixHex = (a, b, k) => _c1.set(a).lerp(_c2.set(b), Math.max(0, Math.min(1, k))).getHexString();
// play a motion the way a click on its button does (sound, highlight); one with no button is set directly
function playMotion(k) {
  const b = document.querySelector(`#motion [data-mot="${k}"]`);
  if (b) { b.click(); return; }
  G.motion = k; if ((W[k] ?? 0) < 0.05) MSTART[k] = time;
  for (const x of $('motion').querySelectorAll('[data-mot]')) { x.classList.remove('on'); x.setAttribute('aria-pressed', false); }
}

// ---------------- pose editor ----------------
// Turn any joint with three sliders (bend, twist, side), or click a part of her to pick it; choose each hand's shape;
// start from the motion playing now; mirror one side onto the other; save poses by name to play or use in a timeline.
const PBONES = [['Torso', ['pelvis', 'abdomen', 'chest', 'neck', 'head']], ['Left arm', ['upperArm_L', 'forearm_L', 'hand_L']], ['Right arm', ['upperArm_R', 'forearm_R', 'hand_R']],
  ['Left leg', ['thigh_L', 'shin_L', 'foot_L']], ['Right leg', ['thigh_R', 'shin_R', 'foot_R']]];
const PNAME = {pelvis: 'Hips', abdomen: 'Waist', chest: 'Chest', neck: 'Neck', head: 'Head', upperArm: 'Upper arm', forearm: 'Forearm', hand: 'Hand', thigh: 'Thigh', shin: 'Knee / shin', foot: 'Foot'};
const pbName = n => PNAME[n.split('_')[0]] ?? n;
const POSE = {cur: {}, hand: ['relaxed', 'relaxed'], yaw: 0, lift: 0, bone: 'upperArm_L', saved: []};
try { POSE.saved = JSON.parse(lsGet('bc_poses', '[]')) || []; } catch { POSE.saved = []; }
MOTIONS.userpose = t => ({br: 0.35 * Math.sin(t * 1.3), off: [0, POSE.lift, 0], yaw: POSE.yaw, r: POSE.cur});
W.userpose = 0; HANDS.userpose = POSE.hand;
const pclone = o => JSON.parse(JSON.stringify(o));
function poseFromMotion() {
  const p = G.motion === 'userpose' ? null : sampleMotion(G.motion, time);
  POSE.cur = {}; if (p?.r) for (const [, bs] of PBONES) for (const n of bs) if (p.r[n]) POSE.cur[n] = p.r[n].slice(0, 3);
  POSE.yaw = 0; POSE.lift = 0;
}
function usePose() { if (G.motion !== 'userpose') playMotion('userpose'); }
function buildPoseTab() {
  const hs = Object.keys(HS).filter(k => k !== 'grip');
  $('tab-pose').innerHTML =
    `<h2>Pose editor</h2><p class="note">Pick a part (or click it on her), then turn it with the sliders. Start from the motion playing now or from standing.</p>` +
    `<div class="chips"><button class="chip" id="pe-from">Start from current motion</button><button class="chip" id="pe-rest">Start from standing</button></div>` +
    PBONES.map(([g, bs]) => `<h2>${g}</h2><div class="pbones">${bs.map(n => `<button class="chip" data-pb="${n}" aria-pressed="false">${pbName(n)}</button>`).join('')}</div>`).join('') +
    `<h2 id="pe-title">Joint</h2>` + slider('pe-x', 'Bend', -3.14, 3.14, 0.04, 0, v => Math.round(v * 57.3) + '°') + slider('pe-y', 'Twist', -3.14, 3.14, 0.04, 0, v => Math.round(v * 57.3) + '°') + slider('pe-z', 'Side', -3.14, 3.14, 0.04, 0, v => Math.round(v * 57.3) + '°') +
    `<div class="chips"><button class="chip" id="pe-zero">Reset this joint</button><button class="chip" id="pe-mlr">Copy left side to right</button><button class="chip" id="pe-mrl">Copy right side to left</button></div>` +
    `<h2>Hands</h2><label class="ctl2">Left hand <select id="pe-hl">${hs.map(k => `<option value="${k}">${k}</option>`).join('')}</select></label> <label class="ctl2">Right hand <select id="pe-hr">${hs.map(k => `<option value="${k}">${k}</option>`).join('')}</select></label>` +
    `<h2>Whole body</h2>` + slider('pe-yaw', 'Turn', -3.14, 3.14, 0.04, 0, v => Math.round(v * 57.3) + '°') + slider('pe-lift', 'Raise / lower', -0.4, 0.6, 0.01, 0, v => Math.round(v * 100) + ' cm') +
    `<h2>Saved poses</h2><div class="chips"><input id="pe-name" placeholder="Pose name" maxlength="30" style="flex:1;min-width:0"><button class="chip" id="pe-save">Save pose</button></div><div id="pe-list" class="tl"></div>` +
    `<h2>Animation timeline</h2><p class="note">Chain motions and your poses into a sequence. Each step plays for its number of seconds.</p>` +
    `<div id="tl" class="tl"></div><div class="chips"><button class="chip" id="tl-add">Add step</button><button class="chip" id="tl-play">Play</button><button class="chip" id="tl-stop">Stop</button><label class="check"><input type="checkbox" id="tl-loop"> Loop</label></div>`;
  const ax = ['x', 'y', 'z'];
  for (let i = 0; i < 3; i++) $('pe-' + ax[i]).addEventListener('input', e => {
    const v = +e.target.value; (POSE.cur[POSE.bone] ??= [0, 0, 0])[i] = v; $('pe-' + ax[i] + '-o').textContent = Math.round(v * 57.3) + '°'; usePose();
  });
  $('pe-yaw').addEventListener('input', e => { POSE.yaw = +e.target.value; $('pe-yaw-o').textContent = Math.round(POSE.yaw * 57.3) + '°'; usePose(); });
  $('pe-lift').addEventListener('input', e => { POSE.lift = +e.target.value; $('pe-lift-o').textContent = Math.round(POSE.lift * 100) + ' cm'; usePose(); });
  $('pe-hl').addEventListener('change', e => { POSE.hand[0] = e.target.value; usePose(); });
  $('pe-hr').addEventListener('change', e => { POSE.hand[1] = e.target.value; usePose(); });
  $('tab-pose').addEventListener('click', e => {
    const b = e.target.closest('[data-pb]'); if (b) { POSE.bone = b.dataset.pb; syncPose(); return; }
    const id = e.target.id;
    if (id === 'pe-from') { poseFromMotion(); usePose(); syncPose(); }
    if (id === 'pe-rest') { POSE.cur = {}; POSE.yaw = 0; POSE.lift = 0; usePose(); syncPose(); }
    if (id === 'pe-zero') { POSE.cur[POSE.bone] = [0, 0, 0]; usePose(); syncPose(); }
    if (id === 'pe-mlr' || id === 'pe-mrl') {
      const [a, b2] = id === 'pe-mlr' ? ['_L', '_R'] : ['_R', '_L'];
      for (const n in POSE.cur) if (n.endsWith(a)) { const r = POSE.cur[n]; POSE.cur[n.slice(0, -2) + b2] = [r[0], -r[1], -r[2]]; }
      if (id === 'pe-mlr') POSE.hand[1] = POSE.hand[0]; else POSE.hand[0] = POSE.hand[1];
      usePose(); syncPose();
    }
    if (id === 'pe-save') {
      const name = ($('pe-name').value || '').trim() || 'Pose ' + (POSE.saved.length + 1);
      const i = POSE.saved.findIndex(p => p.name === name), rec = {name, r: pclone(POSE.cur), hand: POSE.hand.slice(), yaw: POSE.yaw, lift: POSE.lift};
      if (i >= 0) POSE.saved[i] = rec; else POSE.saved.push(rec);
      lsSet('bc_poses', JSON.stringify(POSE.saved)); $('pe-name').value = ''; renderPoseList(); showHint('Pose saved.', 1500);
    }
    const pl = e.target.closest('[data-pplay]'); if (pl) { loadPose(+pl.dataset.pplay); }
    const pd = e.target.closest('[data-pdel]'); if (pd) { POSE.saved.splice(+pd.dataset.pdel, 1); lsSet('bc_poses', JSON.stringify(POSE.saved)); renderPoseList(); }
  });

  renderPoseList(); syncPose();
}
function loadPose(i) { const p = POSE.saved[i]; if (!p) return; POSE.cur = pclone(p.r); POSE.hand[0] = p.hand?.[0] ?? 'relaxed'; POSE.hand[1] = p.hand?.[1] ?? 'relaxed'; POSE.yaw = p.yaw || 0; POSE.lift = p.lift || 0; MSTART.userpose = time; usePose(); syncPose(); }
function renderPoseList() {
  $('pe-list').innerHTML = POSE.saved.length ? POSE.saved.map((p, i) => `<div class="st"><span style="flex:1">${esc(p.name)}</span><button class="chip" data-pplay="${i}">Use</button><button class="chip" data-pdel="${i}" aria-label="Delete ${esc(p.name)}">✕</button></div>`).join('') : '<p class="note">No saved poses yet.</p>';
}
function syncPose() {
  if (!$('pe-x')) return;
  document.querySelectorAll('[data-pb]').forEach(b => { const on = b.dataset.pb === POSE.bone; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const r = POSE.cur[POSE.bone] || [0, 0, 0], side = POSE.bone.endsWith('_L') ? ' (left)' : POSE.bone.endsWith('_R') ? ' (right)' : '';
  $('pe-title').textContent = pbName(POSE.bone) + side;
  ['x', 'y', 'z'].forEach((a, i) => { $('pe-' + a).value = r[i]; $('pe-' + a + '-o').textContent = Math.round(r[i] * 57.3) + '°'; });
  $('pe-yaw').value = POSE.yaw; $('pe-yaw-o').textContent = Math.round(POSE.yaw * 57.3) + '°'; $('pe-lift').value = POSE.lift; $('pe-lift-o').textContent = Math.round(POSE.lift * 100) + ' cm';
  $('pe-hl').value = POSE.hand[0]; $('pe-hr').value = POSE.hand[1];
}
// clicking a part of her while the Pose tab is open picks that joint
function poseSelHook(s) {
  if ($('tab-pose')?.hidden !== false || s?.kind !== 'bone') return;
  const n = A.hostOf(s.n); if (PBONES.some(([, bs]) => bs.includes(n))) { POSE.bone = n; syncPose(); }
}

// ---------------- makeup ----------------
// painted into the skin's vertex colours, as the lip tint is: lipstick on the lips, shadow on the lids above each eye,
// a liner close round the upper lid flicking out at the corner, and blush on the cheeks. Each has a colour and strength.
const MKD = {mkLip: 0, mkLipC: '#b3263e', mkShadow: 0, mkShadowC: '#7a5a8c', mkLiner: 0, mkLinerC: '#141016', mkBlush: 0, mkBlushC: '#e0707a'};
function makeupMasks() {
  const ce = cache.body, r = MR; if (!ce || !r?.eye) return null;
  if (ce.mk && ce.mk.r === MR) return ce.mk;
  const pos = ce.m.pos, nb = MH.nBody, dom = ce.info.dom, hi = A.BONES.indexOf('head');
  const lip = new Float32Array(nb), sh = new Float32Array(nb), ln = new Float32Array(nb), bl = new Float32Array(nb);
  const er = r.eye.L.r;
  for (let v = 0; v < nb; v++) {
    const l = Math.min(1, Math.max(0, (MH.lip[v] - 0.35) / 0.4)); lip[v] = l * l * (3 - 2 * l);
    if (dom[v] !== hi) continue;
    const x = pos[3 * v], y = pos[3 * v + 1], z = pos[3 * v + 2];
    for (const s of ['L', 'R']) {
      const c = r.eye[s].c, out = Math.sign(c[0]) || 1, dx = (x - c[0]) * out, dy = y - c[1], dz = z - c[2];
      if (dz < -1.6 * er) continue;
      // lid shadow: an oval over the upper lid, reaching a little past the outer corner, fading up to the brow
      const e1 = ((dx - 0.25 * er) / (2.0 * er)) ** 2 + ((dy - 0.85 * er) / (1.15 * er)) ** 2;
      sh[v] = Math.max(sh[v], (1 - sm3((e1 - 0.45) / 0.55)) * sm3((dy + 0.15 * er) / (0.5 * er)));
      // liner: a band just outside the eyeball along the upper lid, with a flick up at the outer corner
      const rr = Math.hypot(dx, dy) / er, band = 1 - sm3(Math.abs(rr - 1.12) / 0.16), top = sm3((dy + 0.2 * er) / (0.35 * er));
      const wing = dx > 0.8 * er && dx < 1.8 * er ? 1 - sm3(Math.abs(dy - (dx - 0.8 * er) * 0.45 - 0.15 * er) / (0.12 * er)) : 0;
      ln[v] = Math.max(ln[v], band * top, wing * (1 - sm3((dx - 1.5 * er) / (0.3 * er))));
      // blush: a soft round on the apple of the cheek
      const bx = dx - 0.55 * er, by = dy + 2.4 * er, d2 = Math.hypot(bx, by) / (2.0 * er);
      if (dz > -0.6 * er) bl[v] = Math.max(bl[v], 1 - sm3((d2 - 0.25) / 0.75));
    }
  }
  return (ce.mk = {r: MR, pos, lip, sh, ln, bl});
}
function applyMakeup(col, sk) {
  const p = S.p, m = makeupMasks(); if (!m) return;
  const layers = [[m.sh, p.mkShadow, p.mkShadowC, 0.75], [m.bl, p.mkBlush, p.mkBlushC, 0.55], [m.ln, p.mkLiner, p.mkLinerC, 1], [m.lip, p.mkLip, p.mkLipC, 0.95]];
  for (const [mask, amt, hex, max] of layers) {
    if (!(amt > 0.001)) continue;
    const c = _hc.set(hex || '#000000'), t = [c.r / Math.max(sk.r, 1e-3), c.g / Math.max(sk.g, 1e-3), c.b / Math.max(sk.b, 1e-3)].map(v => Math.min(v, 4));
    for (let v = 0; v < mask.length; v++) { const k = mask[v] * amt * max; if (k < 0.002) continue; for (let i = 0; i < 3; i++) col[3 * v + i] += (t[i] - col[3 * v + i]) * k; }
  }
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _hc = new THREE.Color();
const sm3 = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const SKD = {skPore: 0.5, skFrk: 0, skFrkZ: 'face', skTan: 0, skTanS: 'micro', skWet: 0};
const FRKZ = [['face', 'Face'], ['upper', 'Face and shoulders'], ['all', 'All over']], TANS = [['micro', 'Micro bikini'], ['classic', 'Classic bikini'], ['sport', 'Sporty']];
function applySkin(p = S.p, u = U) {
  u.uPore.value = p.skPore; u.uBump.value = 0.00002 + 0.00016 * p.skPore; u.uFrk.value = p.skFrk; u.uFrkZ.value = Math.max(0, FRKZ.findIndex(z => z[0] === p.skFrkZ));
  u.uTan.value = p.skTan; u.uTanS.value = Math.max(0, TANS.findIndex(z => z[0] === p.skTanS));
}
Object.assign(DEFP, MKD, SKD);
function buildStyleTab() {
  const sw = (k, label, list) => `<div class="swatches" role="group" aria-label="${label}">${list.map(c => `<button class="sw" data-sk="${k}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}<input type="color" data-ck="${k}" aria-label="Custom ${label.toLowerCase()}"></div>`;
  const mk = [['mkLip', 'Lipstick', ['#b3263e', '#d6385a', '#8a1c2c', '#e07a7a', '#c25a6a', '#7a2a4a', '#f0a0a8', '#3a1a24']], ['mkShadow', 'Eyeshadow', ['#7a5a8c', '#b08a6a', '#3a3a5a', '#c8a070', '#5a8ab0', '#d0a0c0', '#2a2a2a', '#8a6a4a']],
    ['mkLiner', 'Eyeliner', ['#141016', '#3a2416', '#1a2a4a', '#4a1a3a']], ['mkBlush', 'Blush', ['#e0707a', '#f09080', '#d06070', '#e8a090', '#c07080']]];
  const chipsOf = (attr, list, label) => `<div class="chips" role="group" aria-label="${label}">${list.map(([v, n]) => `<button class="chip" data-${attr}="${v}" aria-pressed="false">${n}</button>`).join('')}</div>`;
  $('tab-style').innerHTML = `<h2>Skin detail</h2>` + slider('st-skPore', 'Pores', 0, 1, 0.02, S.p.skPore, pct) +
    slider('st-skFrk', 'Freckles', 0, 1, 0.02, S.p.skFrk, pct) + chipsOf('frkz', FRKZ, 'Where the freckles are') +
    slider('st-skTan', 'Tan lines', 0, 1, 0.02, S.p.skTan, pct) + chipsOf('tans', TANS, 'Tan line shape') +
    slider('st-skWet', 'Wet look', 0, 1, 0.02, S.p.skWet, pct) + `<p class="note">Wet look adds a glossy sheen and water beads.</p>` +
    `<h2>Makeup</h2>` + mk.map(([k, l, cs]) => slider('st-' + k, l, 0, 1, 0.04, S.p[k] ?? 0, pct) + sw(k + 'C', l + ' colour', cs)).join('') +
    `<div class="chips"><button class="chip" id="mk-none">No makeup</button><button class="chip" id="mk-natural">Natural</button><button class="chip" id="mk-glam">Glam</button><button class="chip" id="mk-smoky">Smoky</button></div>`;
  for (const k of ['skPore', 'skFrk', 'skTan', 'skWet']) $('st-' + k).addEventListener('input', e => { S.p[k] = +e.target.value; $('st-' + k + '-o').textContent = pct(S.p[k]); applySkin(); }), $('st-' + k).addEventListener('change', () => commit());
  for (const [k] of mk) $('st-' + k).addEventListener('input', e => { S.p[k] = +e.target.value; $('st-' + k + '-o').textContent = pct(S.p[k]); paint(); }), $('st-' + k).addEventListener('change', () => commit());
  const LOOKS = {none: {mkLip: 0, mkShadow: 0, mkLiner: 0, mkBlush: 0}, natural: {mkLip: 0.35, mkLipC: '#c25a6a', mkShadow: 0.25, mkShadowC: '#b08a6a', mkLiner: 0.3, mkLinerC: '#3a2416', mkBlush: 0.3, mkBlushC: '#e8a090'},
    glam: {mkLip: 0.85, mkLipC: '#b3263e', mkShadow: 0.6, mkShadowC: '#c8a070', mkLiner: 0.9, mkLinerC: '#141016', mkBlush: 0.45, mkBlushC: '#e0707a'}, smoky: {mkLip: 0.5, mkLipC: '#7a2a4a', mkShadow: 0.85, mkShadowC: '#2a2a2a', mkLiner: 1, mkLinerC: '#141016', mkBlush: 0.2, mkBlushC: '#c07080'}};
  $('tab-style').addEventListener('click', e => {
    const fz = e.target.closest('[data-frkz]'); if (fz) { S.p.skFrkZ = fz.dataset.frkz; applySkin(); syncStyle(); commit(); return; }
    const ts = e.target.closest('[data-tans]'); if (ts) { S.p.skTanS = ts.dataset.tans; applySkin(); syncStyle(); commit(); return; }
    const s = e.target.closest('[data-sk]'); if (s) { S.p[s.dataset.sk] = s.dataset.c; paint(); syncStyle(); commit(); return; }
    const l = e.target.id.startsWith('mk-') && LOOKS[e.target.id.slice(3)]; if (l) { Object.assign(S.p, l); paint(); syncStyle(); commit(); }
  });
  $('tab-style').addEventListener('input', e => { const k = e.target.dataset?.ck; if (k) { S.p[k] = e.target.value; paint(); } });
  $('tab-style').addEventListener('change', e => { if (e.target.dataset?.ck) { syncStyle(); commit(); } });
  syncStyle();
}
function syncStyle() {
  if (!$('st-mkLip')) return;
  for (const k of ['skPore', 'skFrk', 'skTan', 'skWet']) { $('st-' + k).value = S.p[k]; $('st-' + k + '-o').textContent = pct(S.p[k]); }
  document.querySelectorAll('[data-frkz]').forEach(b => { const on = b.dataset.frkz === S.p.skFrkZ; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('[data-tans]').forEach(b => { const on = b.dataset.tans === S.p.skTanS; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  for (const k of ['mkLip', 'mkShadow', 'mkLiner', 'mkBlush']) { $('st-' + k).value = S.p[k] ?? 0; $('st-' + k + '-o').textContent = pct(S.p[k] ?? 0); }
  document.querySelectorAll('[data-sk]').forEach(b => b.classList.toggle('on', (S.p[b.dataset.sk] || '').toLowerCase() === b.dataset.c.toLowerCase()));
  document.querySelectorAll('[data-ck]').forEach(i => { if (/^#[0-9a-f]{6}$/i.test(S.p[i.dataset.ck] || '')) i.value = S.p[i.dataset.ck]; });
}


// ---------------- character library ----------------
// saved in the browser's own database (room for drawings too), each with a little picture
const LIB = {db: null, items: [], del: null};
function libDB() {
  return LIB.db ??= new Promise((res, rej) => { const r = indexedDB.open('bc_library', 1); r.onupgradeneeded = () => r.result.createObjectStore('chars', {keyPath: 'id'}); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function libTx(mode, fn) { const db = await libDB(); return new Promise((res, rej) => { const st = db.transaction('chars', mode).objectStore('chars'), q = fn(st); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function libLoadAll() { try { LIB.items = (await libTx('readonly', s => s.getAll())).sort((a, b) => b.t - a.t); } catch (e) { console.error(e); LIB.items = []; } renderLib(); }
function thumbShot() {
  renderer.render(scene, camera);
  const src = renderer.domElement, w = src.width, h = src.height, c = document.createElement('canvas'); c.width = 150; c.height = 200;
  const s = Math.min(w / 150, h / 200) * 0.95, sw = 150 * s, sh = 200 * s;
  c.getContext('2d').drawImage(src, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, 150, 200);
  return c.toDataURL('image/jpeg', 0.82);
}
async function libSave() {
  const name = ($('lib-name').value.trim() || 'Character ' + (LIB.items.length + 1)).slice(0, 40);
  const old = LIB.items.find(i => i.name.toLowerCase() === name.toLowerCase());
  const item = {id: old?.id ?? Date.now() + '-' + Math.random().toString(36).slice(2, 7), name, t: Date.now(), thumb: thumbShot(), S: JSON.parse(JSON.stringify(S)), paint: await paintSnap()};
  try { await libTx('readwrite', s => s.put(item)); showHint((old ? 'Updated ' : 'Saved ') + name + ' in the library.', 2200); $('lib-name').value = ''; }
  catch (e) { console.error(e); showHint('Could not save: the browser refused the storage.', 3000); }
  libLoadAll();
}
async function libLoad(id) {
  const it = LIB.items.find(i => i.id === id), s = it && sane(JSON.parse(JSON.stringify(it.S)));
  if (!s) return showHint('That character could not be read.', 2500);
  restore(JSON.stringify(s)); commit(); syncStyle(); await applyPaint(it.paint || null);
  showHint('Loaded ' + it.name + '. Undo goes back.', 2500);
}
// move the library between devices: one .json file with every character, thumbnail and drawing
function libExport() {
  if (!LIB.items.length) return showHint('The library is empty: save a character first.', 2500);
  const blob = new Blob([JSON.stringify({app: 'aura-character-studio', v: 1, t: Date.now(), chars: LIB.items})], {type: 'application/json'});
  const a = document.createElement('a'), d = new Date(); a.href = URL.createObjectURL(blob);
  a.download = `aura-library-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  showHint(`Exported ${LIB.items.length} character${LIB.items.length > 1 ? 's' : ''}. Open the file with Import on your other device.`, 3200);
}
function libClean(it) {
  if (!it || typeof it !== 'object' || typeof it.name !== 'string' || !sane(JSON.parse(JSON.stringify(it.S ?? null)))) return null;
  const str = v => typeof v === 'string', img = v => str(v) && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
  let paint = null;
  if (it.paint && typeof it.paint === 'object') {
    const b = it.paint.body, cl = {};
    for (const k in it.paint.cloth || {}) if (img(it.paint.cloth[k])) cl[k] = it.paint.cloth[k];
    paint = {body: b && (str(b.z) || str(b.r)) ? (str(b.z) ? {z: b.z} : {r: b.r}) : null, cloth: cl};
  }
  return {id: str(it.id) && /^[\w-]{1,60}$/.test(it.id) ? it.id : Date.now() + '-' + Math.random().toString(36).slice(2, 7), name: it.name.slice(0, 40), t: +it.t || Date.now(),
    thumb: img(it.thumb) ? it.thumb : '', S: it.S, paint};
}
async function libImport(file) {
  let data; try { data = JSON.parse(await file.text()); } catch { return showHint('That file is not a character library.', 3000); }
  const list = Array.isArray(data?.chars) ? data.chars : [];
  let n = 0, bad = 0;
  for (const raw of list) { const it = libClean(raw); if (!it) { bad++; continue; } try { await libTx('readwrite', s => s.put(it)); n++; } catch (e) { console.error(e); bad++; } }
  await libLoadAll();
  showHint(n ? `Imported ${n} character${n > 1 ? 's' : ''}${bad ? `, skipped ${bad} that could not be read` : ''}.` : 'No characters could be read from that file.', 3200);
}
function renderLib() {
  const el = $('lib-list'); if (!el) return;
  el.innerHTML = LIB.items.length ? LIB.items.map(i => `<div class="libcard">${i.thumb ? `<img src="${i.thumb}" alt="${esc(i.name)}">` : '<div class="nothumb"></div>'}<b title="${esc(i.name)}">${esc(i.name)}</b>
    <div class="libbtns"><button class="chip" data-libload="${i.id}">Load</button>
    <button class="chip ${LIB.del === i.id ? 'warn' : ''}" data-libdel="${i.id}">${LIB.del === i.id ? 'Delete for good?' : 'Delete'}</button></div></div>`).join('')
    : `<p class="note">No saved characters yet. Give her a name and press Save.</p>`;
}
function buildCastTab() {
  $('tab-cast').innerHTML = `<h2>Character library</h2><p class="note">Save characters, drawings included, and switch between them. They are kept in this browser.</p>
    <div class="librow"><input id="lib-name" maxlength="40" placeholder="Name" aria-label="Character name"><button class="btn" id="lib-save">Save</button></div><div id="lib-list" class="libgrid"></div>
    <div class="chips"><button class="chip" id="lib-export">Export library file</button><button class="chip" id="lib-import">Import library file</button><input type="file" id="lib-file" accept=".json,application/json" hidden></div>
    <p class="note">Export saves every character, drawings included, to one file. Send it to your phone or iPad and open it with Import there. Characters with the same name and id are updated.</p>`;
  $('lib-save').addEventListener('click', libSave);
  $('lib-export').addEventListener('click', libExport);
  $('lib-import').addEventListener('click', () => $('lib-file').click());
  $('lib-file').addEventListener('change', e => { const f = e.target.files?.[0]; if (f) libImport(f); e.target.value = ''; });
  $('lib-name').addEventListener('keydown', e => { if (e.key === 'Enter') libSave(); });
  $('lib-list').addEventListener('click', async e => {
    const l = e.target.closest('[data-libload]'), x = e.target.closest('[data-libdel]');
    if (l) libLoad(l.dataset.libload);
    if (x) {
      const id = x.dataset.libdel;
      if (LIB.del !== id) { LIB.del = id; renderLib(); setTimeout(() => { if (LIB.del === id) { LIB.del = null; renderLib(); } }, 4000); return; }
      LIB.del = null; try { await libTx('readwrite', s => s.delete(id)); } catch (er) { console.error(er); } libLoadAll();
    }
  });
  libLoadAll();
}

// ---------------- city ----------------
// An open city to roam: a grid of streets around a central plaza. Walk and run her with the keys (or the on-screen
// stick on touch screens), jump, sit on benches, kick the ball, throw a coin in the fountain, buy a can from the
// vending machine, and get into any parked car and drive it. Traffic circles the plaza and stops for her.
// Everything is built once, on first entry, from a few instanced meshes; buildings draw their windows in the shader.
const CITY = {on: false, built: false, grp: null, yaw: 0, spd: 0, yawV: 0, lf: 0, lr: 0, ph: {walk: 0, run: 0}, keys: {}, solids: [], benches: [], vend: [], cars: [], traffic: [],
  drive: null, sit: null, jumpT: -9, prevFloat: false, near: null, joy: {x: 0, y: 0, id: null}, run: false, ball: null, camT: -9, water: null, sky: new THREE.Color('#a9cdef')};
const CB = {block: 44, road: 14, n: 5}; CB.span = CB.n * CB.block + (CB.n + 1) * CB.road; CB.half = CB.span / 2;
const roadC = i => -CB.half + CB.road / 2 + i * (CB.block + CB.road); // centre line of road i (0..n)
const blockLo = i => -CB.half + CB.road + i * (CB.block + CB.road); // block i spans [lo, lo + block]
const cRng = rng(4242);
function cityBuildingMat() {
  const m = new THREE.MeshStandardMaterial({roughness: 0.85, metalness: 0.05});
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec4 wp = vec4(transformed, 1.0), wn = vec4(objectNormal, 0.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp; wn = instanceMatrix * wn;
      #endif
        wp = modelMatrix * wp; vWP = wp.xyz; vWN = normalize((modelMatrix * wn).xyz); }`);
    sh.fragmentShader = 'varying vec3 vWP; varying vec3 vWN; float gWin = 0.0;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 n = abs(vWN);
        if (n.y < 0.5) {
          float along = n.x > 0.5 ? vWP.z : vWP.x, fy = fract(vWP.y / 3.4), fx = fract(along / 2.6);
          vec2 cell = floor(vec2(along / 2.6, vWP.y / 3.4)); float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
          float win = step(0.24, fy) * step(fy, 0.82) * step(0.14, fx) * step(fx, 0.86) * step(1.0, vWP.y);
          float shop = step(vWP.y, 3.4) * step(0.06, fract(along / 6.0)) * step(0.4, fy);
          win = max(win, shop);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.13, 0.18) + vec3(0.18, 0.2, 0.22) * h, win);
          diffuseColor.rgb *= 1.0 - 0.18 * (1.0 - step(0.06, fract(vWP.y / 3.4))); // floor lines
          gWin = win;
        } } `).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, gWin);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.6, gWin);');
  };
  return m;
}
function inst(geo, mat, list, colorOf) {
  const m = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D();
  list.forEach((t, i) => { o.position.set(t.x, t.y ?? 0, t.z); o.rotation.set(0, t.yaw ?? 0, 0); o.scale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (colorOf) m.setColorAt(i, colorOf(t, i)); });
  m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  return m;
}
const CAR_COLS = ['#c8102e', '#1d4e89', '#f2f2f2', '#1a1a1a', '#f4b400', '#2e7d32', '#7a7f87', '#ff6f00', '#6a1b9a', '#00838f'];
const carDark = new THREE.MeshStandardMaterial({color: '#15181c', roughness: 0.35, metalness: 0.3});
const carLight = new THREE.MeshStandardMaterial({color: '#fff6d8', emissive: '#fff2c0', emissiveIntensity: 0.6});
const carTail = new THREE.MeshStandardMaterial({color: '#a00', emissive: '#f00', emissiveIntensity: 0.4});
function boxAt(w, h, l, x, y, z) { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); return g; }
const CARGEO = (() => {
  // forward is +z; 1.9 m wide, 4.4 m long
  const paint = mergeGeometries([boxAt(1.9, 0.62, 4.4, 0, 0.62, 0), boxAt(1.7, 0.56, 2.3, 0, 1.2, -0.2)]);
  const wheels = []; for (const [x, z] of [[-0.86, 1.4], [0.86, 1.4], [-0.86, -1.4], [0.86, -1.4]]) { const g = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 18); g.rotateZ(Math.PI / 2); g.translate(x, 0.36, z); wheels.push(g); }
  const dark = mergeGeometries([boxAt(1.72, 0.4, 2.32, 0, 1.22, -0.2), boxAt(1.92, 0.16, 4.42, 0, 0.34, 0), ...wheels]);
  const head = mergeGeometries([boxAt(0.4, 0.14, 0.04, -0.62, 0.74, 2.2), boxAt(0.4, 0.14, 0.04, 0.62, 0.74, 2.2)]);
  const tail = mergeGeometries([boxAt(0.4, 0.12, 0.04, -0.62, 0.76, -2.2), boxAt(0.4, 0.12, 0.04, 0.62, 0.76, -2.2)]);
  return {paint, dark, head, tail};
})();
function makeCar(col) {
  const g = new THREE.Group(), pm = new THREE.MeshStandardMaterial({color: col, roughness: 0.38, metalness: 0.15, envMapIntensity: 0.6});
  g.add(new THREE.Mesh(CARGEO.paint, pm), new THREE.Mesh(CARGEO.dark, carDark), new THREE.Mesh(CARGEO.head, carLight), new THREE.Mesh(CARGEO.tail, carTail));
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return {g, x: 0, z: 0, yaw: 0, v: 0, steer: 0};
}
function buildCity() {
  const G2 = new THREE.Group(); CITY.grp = G2; CITY.built = true;
  const S = CITY.solids, R = cRng;
  // ground: asphalt everywhere, sidewalks on every block, paving in the plaza
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(CB.span + 400, CB.span + 400), new THREE.MeshStandardMaterial({color: '#3b3e44', roughness: 0.95}));
  asphalt.rotation.x = -Math.PI / 2; asphalt.position.y = -0.002; asphalt.receiveShadow = true; G2.add(asphalt);
  const walks = [], dash = [], zebra = [];
  for (let i = 0; i < CB.n; i++) for (let j = 0; j < CB.n; j++) walks.push({x: blockLo(i) + CB.block / 2, y: 0.004, z: blockLo(j) + CB.block / 2, sx: CB.block, sz: CB.block, plaza: i === 2 && j === 2});
  const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
  const walkM = inst(pg, new THREE.MeshStandardMaterial({roughness: 0.9}), walks, t => new THREE.Color(t.plaza ? '#a8977a' : '#8f9196')); walkM.receiveShadow = true; G2.add(walkM);
  // lane dashes along every road, and a zebra crossing at each side of every crossroads
  for (let i = 0; i <= CB.n; i++) for (let s = -CB.half; s < CB.half; s += 6) {
    const inX = ((s + CB.half) % (CB.block + CB.road)) < CB.road + 1; if (inX) continue;
    dash.push({x: roadC(i), y: 0.006, z: s, sx: 0.18, sz: 2.6}, {x: s, y: 0.006, z: roadC(i), sx: 2.6, sz: 0.18});
  }
  for (let i = 0; i <= CB.n; i++) for (let j = 0; j <= CB.n; j++) for (let k = -5; k <= 5; k += 1.25) {
    const cx = roadC(i), cz = roadC(j), e = CB.road / 2 + 1.6;
    zebra.push({x: cx + k, y: 0.007, z: cz - e, sx: 0.6, sz: 2.6}, {x: cx + k, y: 0.007, z: cz + e, sx: 0.6, sz: 2.6}, {x: cx - e, y: 0.007, z: cz + k, sx: 2.6, sz: 0.6}, {x: cx + e, y: 0.007, z: cz + k, sx: 2.6, sz: 0.6});
  }
  const paintM = new THREE.MeshStandardMaterial({color: '#e8e6dc', roughness: 0.8});
  G2.add(inst(pg, paintM, dash), inst(pg, paintM, zebra));
  // buildings: every block but the plaza, split into one to four towers, set back from the sidewalk
  const blds = [], PAL = ['#d8cfc0', '#b9a58c', '#8f9aa6', '#c4c8cc', '#a46e5a', '#6f7d8c', '#e2ddd2', '#9b8f7d', '#7c8a7a', '#c7b299'];
  for (let i = 0; i < CB.n; i++) for (let j = 0; j < CB.n; j++) {
    if (i === 2 && j === 2) continue;
    const x0 = blockLo(i) + 4, z0 = blockLo(j) + 4, w = CB.block - 8, split = R() < 0.35 ? 1 : 2;
    for (let a = 0; a < split; a++) for (let b = 0; b < split; b++) {
      const bw = w / split - (split > 1 ? 2 : 0), cx = x0 + (a + 0.5) * w / split, cz = z0 + (b + 0.5) * w / split;
      const far = Math.hypot(cx, cz) / CB.half, h = 10 + R() * 26 + (1 - far) * R() * 50;
      const sx = bw * (0.8 + 0.2 * R()), sz = bw * (0.8 + 0.2 * R());
      blds.push({x: cx, y: h / 2, z: cz, sx, sy: h, sz, c: PAL[Math.floor(R() * PAL.length)]});
      S.push({t: 'box', x0: cx - sx / 2, x1: cx + sx / 2, z0: cz - sz / 2, z1: cz + sz / 2});
    }
  }
  const bg = new THREE.BoxGeometry(1, 1, 1);
  { const bm = inst(bg, cityBuildingMat(), blds, t => new THREE.Color(t.c)); bm.castShadow = bm.receiveShadow = true; G2.add(bm); }
  // rooftop plant rooms and water tanks, so the skyline is not all flat boxes
  const roofs = [], tanks = [];
  for (const b of blds) { if (R() < 0.7) roofs.push({x: b.x + (R() - 0.5) * b.sx * 0.4, y: b.sy + 1.2, z: b.z + (R() - 0.5) * b.sz * 0.4, sx: b.sx * (0.2 + 0.2 * R()), sy: 2.4, sz: b.sz * (0.2 + 0.2 * R()), c: '#8a8d92'}); if (R() < 0.4) tanks.push({x: b.x - b.sx * 0.25, y: b.sy, z: b.z + b.sz * 0.25, sx: 1, sy: 1, sz: 1}); }
  { const rm = inst(bg, new THREE.MeshStandardMaterial({roughness: 0.85}), roofs, t => new THREE.Color(t.c)); rm.castShadow = true; G2.add(rm);
    const tg = new THREE.CylinderGeometry(1.3, 1.3, 2.6, 12); tg.translate(0, 3.1, 0); const legs = mergeGeometries([tg, boxAt(0.15, 1.8, 0.15, -0.9, 0.9, -0.9), boxAt(0.15, 1.8, 0.15, 0.9, 0.9, 0.9), boxAt(0.15, 1.8, 0.15, -0.9, 0.9, 0.9), boxAt(0.15, 1.8, 0.15, 0.9, 0.9, -0.9)]);
    const tm = inst(legs, new THREE.MeshStandardMaterial({color: '#6b4f3a', roughness: 0.9}), tanks); tm.castShadow = true; G2.add(tm); }
  // kerbs: a raised edge of stone round every block
  const kerbs = [], kh = 0.14;
  for (let i = 0; i < CB.n; i++) for (let j = 0; j < CB.n; j++) { const x0 = blockLo(i), z0 = blockLo(j), L = CB.block, c = 0.15;
    kerbs.push({x: x0 + L / 2, y: kh / 2, z: z0 + c, sx: L, sy: kh, sz: 0.3}, {x: x0 + L / 2, y: kh / 2, z: z0 + L - c, sx: L, sy: kh, sz: 0.3}, {x: x0 + c, y: kh / 2, z: z0 + L / 2, sx: 0.3, sy: kh, sz: L}, {x: x0 + L - c, y: kh / 2, z: z0 + L / 2, sx: 0.3, sy: kh, sz: L}); }
  { const km = inst(bg, new THREE.MeshStandardMaterial({color: '#b4b2aa', roughness: 0.9}), kerbs); km.receiveShadow = true; G2.add(km); }
  // a sky dome: deep blue overhead fading to a pale haze at the horizon, and a warm glow towards the sun
  { const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), new THREE.ShaderMaterial({side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {top: {value: new THREE.Color('#3f78c9')}, hor: {value: new THREE.Color('#b6d2ee')}, sun: {value: new THREE.Vector3(0.55, 0.62, 0.55).normalize()}},
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 top, hor, sun; varying vec3 vD; void main(){ float h = clamp(vD.y, 0.0, 1.0); vec3 c = mix(hor, top, pow(h, 0.55)); float s = max(dot(normalize(vD), sun), 0.0); c += vec3(1.0, 0.85, 0.6) * (pow(s, 8.0) * 0.25 + pow(s, 600.0) * 2.0); if (vD.y < 0.0) c = hor; gl_FragColor = vec4(c, 1.0); }'}));
    sky.frustumCulled = false; sky.renderOrder = -1; CITY.dome = sky; G2.add(sky); }
  // street trees and lamps along the sidewalks; trees, benches, a fountain, a ball and a vending machine in the plaza
  const trees = [], lamps = [];
  for (let i = 0; i < CB.n; i++) for (let j = 0; j < CB.n; j++) {
    const lo = blockLo(i), lz = blockLo(j), plaza = i === 2 && j === 2;
    for (let s = 6; s < CB.block - 2; s += 12) {
      const pts = [[lo + s, lz + 1.8], [lo + s, lz + CB.block - 1.8], [lo + 1.8, lz + s], [lo + CB.block - 1.8, lz + s]];
      for (const [k, [x, z]] of pts.entries()) { if ((s / 12 | 0) % 2 === 0 && !plaza) trees.push({x, z, s: 0.8 + 0.4 * R()}); else lamps.push({x, z, yaw: [Math.PI, 0, Math.PI / 2, -Math.PI / 2][k]}); }
    }
  }
  for (const [x, z] of [[-14, -14], [14, -14], [-14, 14], [14, 14], [-16, 0], [16, 0], [0, 16]]) trees.push({x, z, s: 1.1 + 0.3 * R()});
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 3, 8); trunk.translate(0, 1.5, 0);
  const crown = new THREE.IcosahedronGeometry(1.9, 1); crown.translate(0, 4.2, 0);
  const tl = trees.map(t => ({...t, sx: t.s, sy: t.s, sz: t.s}));
  const trM = inst(trunk, new THREE.MeshStandardMaterial({color: '#5a4030', roughness: 1}), tl), crM = inst(crown, new THREE.MeshStandardMaterial({color: '#4f8a3c', roughness: 0.95, flatShading: true}), tl, () => new THREE.Color().setHSL(0.27 + 0.06 * R(), 0.45, 0.32 + 0.1 * R()));
  trM.castShadow = crM.castShadow = true; G2.add(trM, crM);
  for (const t of trees) S.push({t: 'c', x: t.x, z: t.z, r: 0.35 * t.s});
  const pole = mergeGeometries([(() => { const g = new THREE.CylinderGeometry(0.07, 0.1, 6, 8); g.translate(0, 3, 0); return g; })(), boxAt(0.08, 0.08, 1.2, 0, 5.9, 0.6)]);
  const lampHead = boxAt(0.36, 0.12, 0.6, 0, 5.82, 1.15);
  G2.add(inst(pole, new THREE.MeshStandardMaterial({color: '#2b2e33', roughness: 0.6, metalness: 0.4}), lamps), inst(lampHead, new THREE.MeshStandardMaterial({color: '#ddd', emissive: '#ffe9b0', emissiveIntensity: 0.4}), lamps));
  for (const l of lamps) S.push({t: 'c', x: l.x, z: l.z, r: 0.15});
  // benches round the fountain, facing it
  const u = SK?.pelvis.u ?? 1, seatH = 0.44 * u;
  const bench = mergeGeometries([boxAt(1.8, 0.06, 0.48, 0, seatH, 0), boxAt(1.8, 0.42, 0.06, 0, seatH + 0.25, -0.25), boxAt(0.06, seatH, 0.44, -0.8, seatH / 2, 0), boxAt(0.06, seatH, 0.44, 0.8, seatH / 2, 0)]);
  for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + 0.3, r = 8.2; CITY.benches.push({x: Math.sin(a) * r, z: -10 + Math.cos(a) * r, yaw: a + Math.PI}); }
  CITY.benches.push({x: -6, z: 12, yaw: Math.PI}, {x: 6, z: 12, yaw: Math.PI});
  G2.add(inst(bench, new THREE.MeshStandardMaterial({color: '#7a5434', roughness: 0.8}), CITY.benches));
  for (const b of CITY.benches) S.push({t: 'obox', x: b.x, z: b.z, yaw: b.yaw, hw: 0.9, hd: 0.27});
  // fountain
  const fz = -10, fnt = new THREE.Group();
  const rimG = new THREE.CylinderGeometry(4.2, 4.4, 0.6, 40, 1, true); rimG.translate(0, 0.3, 0);
  const stone = new THREE.MeshStandardMaterial({color: '#bdb6a8', roughness: 0.85, side: THREE.DoubleSide});
  const lip = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.18, 8, 48), stone); lip.rotation.x = Math.PI / 2; lip.position.y = 0.6;
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 2.2, 16), stone); col.position.y = 1.1;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.4, 0.4, 24), stone); bowl.position.y = 2.2;
  CITY.water = new THREE.Mesh(new THREE.CircleGeometry(4.15, 40), new THREE.MeshStandardMaterial({color: '#3d7fa6', roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.85}));
  CITY.water.rotation.x = -Math.PI / 2; CITY.water.position.y = 0.45;
  fnt.add(new THREE.Mesh(rimG, stone), lip, col, bowl, CITY.water); fnt.position.set(0, 0, fz); G2.add(fnt);
  S.push({t: 'c', x: 0, z: fz, r: 4.5});
  CITY.fountain = {x: 0, z: fz};
  // vending machine at the plaza's edge
  const vm = new THREE.Group();
  vm.add(new THREE.Mesh(boxAt(1, 1.95, 0.8, 0, 0.975, 0), new THREE.MeshStandardMaterial({color: '#c62828', roughness: 0.5})), new THREE.Mesh(boxAt(0.7, 1.1, 0.02, -0.05, 1.2, 0.41), new THREE.MeshStandardMaterial({color: '#cfe8ff', emissive: '#9fd0ff', emissiveIntensity: 0.5})));
  vm.position.set(18, 0, 8); vm.rotation.y = -Math.PI / 2; G2.add(vm);
  CITY.vend.push({x: 18, z: 8, yaw: -Math.PI / 2}); S.push({t: 'obox', x: 18, z: 8, yaw: -Math.PI / 2, hw: 0.5, hd: 0.4});
  // a ball to kick about
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.33, 24, 16), new THREE.MeshStandardMaterial({color: '#f5f5f5', roughness: 0.5}));
  ball.castShadow = true; G2.add(ball); CITY.ball = {m: ball, x: 4, z: 4, y: 0.33, vx: 0, vz: 0, vy: 0};
  // parked cars along the kerbs round the plaza, and traffic driving a loop round it
  const kerb = CB.block / 2 + 2.6;
  const spots = [[-kerb, -10, 0], [-kerb, 6, 0], [kerb, -4, Math.PI], [kerb, 14, Math.PI], [-12, kerb, Math.PI / 2], [10, kerb, Math.PI / 2], [-4, -kerb, -Math.PI / 2], [14, -kerb, -Math.PI / 2]];
  spots.forEach(([x, z, yaw], k) => { const c = makeCar(CAR_COLS[k % CAR_COLS.length]); Object.assign(c, {x, z, yaw, parked: true}); c.g.position.set(x, 0, z); c.g.rotation.y = yaw; G2.add(c.g); CITY.cars.push(c); });
  const lane = CB.block / 2 + CB.road / 2 + 3.3, L4 = 2 * lane;
  for (let k = 0; k < 5; k++) { const c = makeCar(CAR_COLS[(k + 4) % CAR_COLS.length]); Object.assign(c, {s: k * 8 * lane / 5, sp: 9 + 2 * R(), lane}); G2.add(c.g); CITY.traffic.push(c); }
  const lane2 = lane + CB.block + CB.road;
  for (let k = 0; k < (PERF.on ? 4 : 7); k++) { const c = makeCar(CAR_COLS[(k + 1) % CAR_COLS.length]); Object.assign(c, {s: k * 8 * lane2 / 7, sp: 10 + 3 * R(), lane: lane2}); G2.add(c.g); CITY.traffic.push(c); }
  buildPeds(G2);
  scene.add(G2); G2.visible = false;
}
// a point on the traffic loop: a square of side 2*lane round the plaza, driven anticlockwise
function loopAt(s, lane) {
  const L = 2 * lane, per = 4 * L; s = ((s % per) + per) % per; const k = Math.floor(s / L), f = s - k * L;
  return [[-lane + f, lane, Math.PI / 2], [lane, lane - f, Math.PI], [lane - f, -lane, -Math.PI / 2], [-lane, -lane + f, 0]][k];
}
// push a circle (x, z, r) out of every solid; returns the corrected point
function cityCollide(x, z, r, skipCar) {
  for (const s of CITY.solids) {
    if (s.t === 'box') { const cx = Math.max(s.x0, Math.min(x, s.x1)), cz = Math.max(s.z0, Math.min(z, s.z1)), dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
      if (d < r) { if (d > 1e-6) { x = cx + dx / d * r; z = cz + dz / d * r; } else { const m = [x - s.x0, s.x1 - x, z - s.z0, s.z1 - z], i = m.indexOf(Math.min(...m)); if (i === 0) x = s.x0 - r; else if (i === 1) x = s.x1 + r; else if (i === 2) z = s.z0 - r; else z = s.z1 + r; } } }
    else if (s.t === 'c') { const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), m = r + s.r; if (d < m && d > 1e-6) { x = s.x + dx / d * m; z = s.z + dz / d * m; } }
    else { // oriented box
      const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), lx = (x - s.x) * c - (z - s.z) * sn, lz = (x - s.x) * sn + (z - s.z) * c;
      const qx = Math.max(-s.hw, Math.min(lx, s.hw)), qz = Math.max(-s.hd, Math.min(lz, s.hd)), dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz);
      if (d < r && d > 1e-6) { const nx = qx + dx / d * r, nz = qz + dz / d * r; x = s.x + nx * c + nz * sn; z = s.z - nx * sn + nz * c; }
    }
  }
  for (const c of [...CITY.cars, ...CITY.traffic]) {
    if (c === skipCar) continue;
    const sx = Math.sin(c.yaw), cz = Math.cos(c.yaw);
    for (const o of [-1.4, 0, 1.4]) { const px = c.x + sx * o, pz = c.z + cz * o, dx = x - px, dz = z - pz, d = Math.hypot(dx, dz), m = r + 0.98; if (d < m && d > 1e-6) { x = px + dx / d * m; z = pz + dz / d * m; } }
  }
  if (skipCar) for (const p of PED.list) { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), m = r + 0.28; if (d < m && d > 1e-6) { x = p.x + dx / d * m; z = p.z + dz / d * m; } }
  const lim = CB.half + 30; x = Math.max(-lim, Math.min(lim, x)); z = Math.max(-lim, Math.min(lim, z));
  return [x, z];
}
// small synthesised sounds for the city
let cAC = null;
function cityBeep(kind) {
  if ($('sndtog')?.checked === false) return;
  try { cAC ??= new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  const t = cAC.currentTime, g = cAC.createGain(); g.connect(cAC.destination); const vol = +($('sndvol')?.value ?? 0.6);
  const tone = (f, a, d, type = 'square') => { const o = cAC.createOscillator(), gg = cAC.createGain(); o.type = type; o.frequency.value = f; o.connect(gg); gg.connect(g); gg.gain.setValueAtTime(0.0001, t + a); gg.gain.exponentialRampToValueAtTime(0.25 * vol, t + a + 0.02); gg.gain.exponentialRampToValueAtTime(0.0001, t + a + d); o.start(t + a); o.stop(t + a + d + 0.05); };
  if (kind === 'honk') { tone(410, 0, 0.35); tone(520, 0, 0.35); }
  else if (kind === 'coin') { tone(1760, 0, 0.12, 'sine'); tone(2350, 0.08, 0.25, 'sine'); }
  else if (kind === 'can') { tone(180, 0, 0.12, 'triangle'); tone(140, 0.18, 0.15, 'triangle'); tone(900, 0.4, 0.08, 'sine'); }
  else if (kind === 'kick') tone(120, 0, 0.12, 'sine');
  else if (kind === 'door') { tone(220, 0, 0.08, 'triangle'); tone(160, 0.06, 0.1, 'triangle'); }
}
function cityPrompt(txt) { const el = $('cityprompt'); if (!el) return; if (!txt) { el.hidden = true; return; } el.hidden = false; el.textContent = txt; }
// ---- pedestrians ----
// People who walk the sidewalks round each block, cross at the zebra crossings, stand about in the plaza (some on
// their phones) and sit on two of the benches. Each is a simple jointed figure, but all of them together are drawn
// with one instanced mesh per body part, so a crowd costs only a handful of draw calls. They step aside for her,
// look at her as she passes, stumble if she runs into them, and the traffic stops for them.
const PED = {list: [], parts: null};
const PEDPAL = {skin: ['#f3cdb0', '#e8b48f', '#d09a70', '#b07a52', '#8a5a3a', '#5e3c26', '#3f281a'],
  top: ['#d9d9d9', '#2b2b2b', '#b23a3a', '#2f5d8a', '#e2b33c', '#3f7a4a', '#7a4a8a', '#f0e6d2', '#c96a2b', '#5a6b7a', '#e57fa0', '#1f3d5c'],
  low: ['#26344d', '#1d1d1d', '#5a4a3a', '#7a7f87', '#3b4f3a', '#c8b89a', '#2b2f4a', '#8a3a3a'],
  hair: ['#140e0b', '#2e1c12', '#5a3a20', '#8a5a2e', '#c9a060', '#e3cf9a', '#3a3a3a', '#9a9a9a', '#7a2a1a'], shoe: ['#141414', '#eeeeee', '#5a3a22', '#2a3a5a', '#8a1a1a']};
function pedCaps(r, len) { const g = new THREE.CapsuleGeometry(r, len, 4, 10); g.translate(0, -(len / 2 + r) + r * 0.7, 0); return g; } // pivot near the top
function buildPeds(grp) {
  const N = PERF.on ? 20 : 40, R = rng(777), pick = a => a[Math.floor(R() * a.length)];
  const torso = new THREE.CapsuleGeometry(0.15, 0.3, 4, 12); torso.scale(1.18, 1, 0.68);
  const hips = new THREE.CapsuleGeometry(0.1, 0.16, 4, 10); hips.rotateZ(Math.PI / 2); hips.scale(1, 1, 1.05);
  const head = new THREE.SphereGeometry(0.1, 16, 12); head.scale(0.92, 1.08, 1);
  const hair = new THREE.SphereGeometry(0.11, 16, 10, 0, TAU, 0, Math.PI * 0.62); hair.scale(0.95, 1.05, 1.05);
  const foot = new THREE.BoxGeometry(0.09, 0.07, 0.22); foot.translate(0, -0.035, 0.05);
  const defs = {hips: [hips, 1], torso: [torso, 1], head: [head, 1], hair: [hair, 1], uarm: [pedCaps(0.046, 0.2), 2], farm: [pedCaps(0.04, 0.19), 2], thigh: [pedCaps(0.072, 0.3), 2], shin: [pedCaps(0.056, 0.32), 2], foot: [foot, 2]};
  PED.parts = {};
  for (const k in defs) {
    const [g, m] = defs[k], mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({roughness: k === 'hair' ? 0.75 : 0.85}), N * m);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
    grp.add(mesh); PED.parts[k] = mesh;
  }
  const u = SK?.pelvis.u ?? 1;
  for (let i = 0; i < N; i++) {
    const skin = new THREE.Color(pick(PEDPAL.skin)), top = new THREE.Color(pick(PEDPAL.top)), low = new THREE.Color(pick(PEDPAL.low)), sleeves = R() < 0.5;
    const p = {i, h: 0.92 + R() * 0.16, x: 0, z: 0, yaw: 0, spd: 0, base: 1.15 + R() * 0.35, ph: R() * TAU, lat: 0, look: 0, t: 0, inset: 2.6 + R() * 0.8, dir: R() < 0.5 ? 1 : -1,
      hairS: [0.95 + R() * 0.15, 0.9 + R() * 0.4, 1 + R() * 0.25], phone: R() < 0.3, stag: 0, wide: R() < 0.5 ? 1 : 1.12};
    // most walk the blocks round the plaza; some stand in the plaza; two sit on benches
    if (i < 6) { const a = (i + R() * 0.6) / 6 * TAU, r = 5.3 + R() * 1.1; Object.assign(p, {mode: 'stand', x: Math.sin(a) * r, z: -10 + Math.cos(a) * r}); p.yaw = Math.atan2(-p.x, -10 - p.z); }
    else if (i < 8) { const b = CITY.benches[CITY.benches.length - 1 - (i - 6)]; b.taken = true; Object.assign(p, {mode: 'sit', x: b.x - Math.sin(b.yaw) * 0.06 * u, z: b.z - Math.cos(b.yaw) * 0.06 * u, yaw: b.yaw, seat: 0.44 * u}); }
    else { const bi = 1 + Math.floor(R() * 3), bj = 1 + Math.floor(R() * 3); Object.assign(p, {mode: 'walk', bi, bj, s: R() * 200}); }
    PED.list.push(p);
    const set = (k, j, c) => PED.parts[k].setColorAt(j, c);
    set('hips', i, low); set('torso', i, top); set('head', i, skin); set('hair', i, new THREE.Color(pick(PEDPAL.hair)));
    for (const s of [0, 1]) { set('uarm', 2 * i + s, sleeves ? top : skin); set('farm', 2 * i + s, skin); set('thigh', 2 * i + s, low); set('shin', 2 * i + s, R() < 0.25 ? skin : low); set('foot', 2 * i + s, new THREE.Color(pick(PEDPAL.shoe))); }
  }
  for (const k in PED.parts) PED.parts[k].instanceColor.needsUpdate = true;
}
// a sidewalk loop round block (i, j), set in by `inset`: point and heading at distance s
function rectAt(i, j, inset, s, dir) {
  const x0 = blockLo(i) + inset, z0 = blockLo(j) + inset, sd = CB.block - 2 * inset, per = 4 * sd; s = ((s % per) + per) % per;
  const k = Math.floor(s / sd), f = s - k * sd;
  const P = [[x0 + f, z0, Math.PI / 2], [x0 + sd, z0 + f, 0], [x0 + sd - f, z0 + sd, -Math.PI / 2], [x0, z0 + sd - f, Math.PI]][k];
  return [P[0], P[1], dir > 0 ? P[2] : P[2] + Math.PI, k, sd];
}
function cornerAt(i, j, inset, k) { const x0 = blockLo(i) + inset, z0 = blockLo(j) + inset, sd = CB.block - 2 * inset; return [[x0, z0], [x0 + sd, z0], [x0 + sd, z0 + sd], [x0, z0 + sd]][k]; }
const _pm = new THREE.Matrix4(), _pb = new THREE.Matrix4(), _pt = new THREE.Matrix4(), _pl = new THREE.Matrix4(), _pk = new THREE.Matrix4(), _pq = new THREE.Quaternion(), _pe = new THREE.Euler(), _pv = new THREE.Vector3(), _ps = new THREE.Vector3();
function pmx(out, parent, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) { _pe.set(rx, ry, rz, 'YXZ'); _pq.setFromEuler(_pe); out.compose(_pv.set(x, y, z), _pq, _ps.set(s, s, s)); if (parent) out.premultiply(parent); return out; }
function stepPeds(dt) {
  if (!PED.parts) return;
  const u = SK.pelvis.u, hx = CITY.drive ? CITY.drive.x : ROOT.x, hz = CITY.drive ? CITY.drive.z : ROOT.z, her = CITY.drive ? 0 : CITY.spd;
  const P = PED.parts;
  for (const p of PED.list) {
    p.t += dt;
    const dx = hx - p.x, dz = hz - p.z, d = Math.hypot(dx, dz);
    let want = 0, latW = 0;
    if (p.mode === 'walk' || p.mode === 'cross') {
      want = p.base;
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), ahead = dx * fx + dz * fz, side = dx * fz - dz * fx;
      // she is in the way: slow down and step to the side away from her
      if (d < 2.4 && ahead > -0.3) { latW = side > 0 ? -0.9 : 0.9; want *= 0.55 + 0.45 * Math.min(1, d / 2.4); }
      // a car she drives is coming: hurry out of the way
      if (CITY.drive && d < 7) want = p.base * 1.6;
    }
    if (p.stag > 0) { p.stag -= dt; want = 0; }
    p.spd += (want - p.spd) * Math.min(1, dt * 3);
    p.lat += (latW - p.lat) * Math.min(1, dt * 2.5);
    if (p.mode === 'walk') {
      const prevK = rectAt(p.bi, p.bj, p.inset, p.s, p.dir)[3];
      p.s += p.dir * p.spd * dt;
      const [x, z, yaw, k] = rectAt(p.bi, p.bj, p.inset, p.s, p.dir);
      // reaching a corner: sometimes cross over to the next block by the zebra crossing
      if (k !== prevK && Math.random() < 0.4) {
        const ck = p.dir > 0 ? k : prevK, opts = [];
        const di = ck === 1 || ck === 2 ? 1 : -1, dj = ck === 2 || ck === 3 ? 1 : -1;
        if (p.bi + di >= 0 && p.bi + di < CB.n) opts.push([p.bi + di, p.bj, {0: 1, 1: 0, 2: 3, 3: 2}[ck]]);
        if (p.bj + dj >= 0 && p.bj + dj < CB.n) opts.push([p.bi, p.bj + dj, {0: 3, 3: 0, 1: 2, 2: 1}[ck]]);
        if (opts.length) { const [ni, nj, nk] = opts[Math.floor(Math.random() * opts.length)], [tx, tz] = cornerAt(ni, nj, p.inset, nk); Object.assign(p, {mode: 'cross', ni, nj, nk, tx, tz}); }
      }
      if (p.mode === 'walk') {
        let dy = yaw - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.yaw += dy * Math.min(1, dt * 6);
        p.x = x + Math.cos(yaw) * p.lat; p.z = z - Math.sin(yaw) * p.lat;
      }
    } else if (p.mode === 'cross') {
      const ex = p.tx - p.x, ez = p.tz - p.z, e = Math.hypot(ex, ez);
      if (e < 0.15) { const sd = CB.block - 2 * p.inset; Object.assign(p, {mode: 'walk', bi: p.ni, bj: p.nj, s: p.nk * sd + (p.dir > 0 ? 0.01 : -0.01)}); }
      else { const yaw = Math.atan2(ex, ez); let dy = yaw - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.yaw += dy * Math.min(1, dt * 6); const st = Math.min(e, p.spd * dt); p.x += ex / e * st; p.z += ez / e * st; }
    }
    // she bumps into someone: they are pushed and stumble
    const reach = 0.3 + 0.3 * u;
    if (!CITY.drive && d < reach && d > 1e-4) {
      const k = (reach - d) / d; p.x -= dx * k; p.z -= dz * k;
      if (her > 2 * u && p.stag <= 0 && p.mode !== 'sit') { p.stag = 1.1; cityBeep('kick'); }
    }
    // look at her as she passes
    let lw = 0; if (d < 6) { let a = Math.atan2(dx, dz) - p.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(a) < 1.9) lw = Math.max(-1, Math.min(1, a)); }
    p.look += (lw - p.look) * Math.min(1, dt * 3);
    // pose: a walking cycle in step with their speed, or standing, sitting or stumbling
    const h = p.h, a = Math.min(1.3, p.spd / 1.3);
    p.ph += TAU * (p.spd / (1.45 * h)) * dt;
    const s = Math.sin(p.ph), c = Math.cos(p.ph);
    let thL = -0.42 * s * a, thR = 0.42 * s * a, knL = (0.06 + 0.72 * Math.max(0, c) ** 1.5) * a, knR = (0.06 + 0.72 * Math.max(0, -c) ** 1.5) * a;
    let arL = 0.36 * s * a + 0.03, arR = -0.36 * s * a + 0.03, faL = -0.22 - 0.18 * a, faR = -0.22 - 0.18 * a, pitch = 0.05 * a, bob = 0.018 * a * Math.cos(2 * p.ph), hy = 0.07 * s * a, headP = 0;
    let by = 0, spreadL = 0.06, spreadR = -0.06;
    if (p.mode === 'stand') { const sw = Math.sin(p.t * 0.6 + p.i); hy = 0.04 * sw; pitch = 0.01; spreadL = 0.1; spreadR = -0.1; thL = 0.03 * sw; thR = -0.03 * sw; knL = knR = 0.05; arL = arR = 0.02; faL = faR = -0.15; if (p.phone) { arR = -0.45; faR = -1.9; headP = 0.35; } }
    if (p.mode === 'sit') { thL = thR = -1.5; knL = knR = 1.5; arL = arR = -0.3; faL = faR = -0.9; pitch = 0.02; by = p.seat + 0.02 - 0.92 * h; spreadL = 0.12; spreadR = -0.12; if (p.phone) { arR = -0.5; faR = -1.8; headP = 0.4; } }
    if (p.stag > 0) { const k = Math.sin(Math.min(1, p.stag / 1.1) * Math.PI); pitch -= 0.45 * k; arL = arR = -1.1 * k; spreadL += 0.5 * k; spreadR -= 0.5 * k; knL += 0.3 * k; knR += 0.3 * k; }
    if (p.mode === 'walk' && p.phone && a > 0.2) { arR = -0.45; faR = -1.9; headP = 0.3; }
    pmx(_pb, null, p.x, by + bob * h, p.z, 0, p.yaw, 0, h);
    pmx(_pm, _pb, 0, 0.95, 0, 0, hy, 0); P.hips.setMatrixAt(p.i, _pm);
    pmx(_pt, _pb, 0, 0.95, 0, pitch, -0.8 * hy, 0);
    _pm.copy(_pt).multiply(_pl.makeTranslation(0, 0.3, 0)).multiply(_pk.makeScale(p.wide, 1, 1)); P.torso.setMatrixAt(p.i, _pm);
    pmx(_pm, _pt, 0, 0.7, 0.01, headP, p.look, 0); P.head.setMatrixAt(p.i, _pm);
    _pm.multiply(_pl.makeTranslation(0, 0.02, -0.012)).multiply(_pk.makeScale(...p.hairS)); P.hair.setMatrixAt(p.i, _pm);
    for (const [sd, ar, fa, sp] of [[0, arL, faL, spreadL], [1, arR, faR, spreadR]]) {
      const x = (sd ? -0.2 : 0.2) * p.wide;
      pmx(_pl, _pt, x, 0.52, 0, ar, 0, sp); P.uarm.setMatrixAt(2 * p.i + sd, _pl);
      pmx(_pm, _pl, 0, -0.27, 0, fa, 0, 0); P.farm.setMatrixAt(2 * p.i + sd, _pm);
    }
    for (const [sd, th, kn] of [[0, thL, knL], [1, thR, knR]]) {
      pmx(_pl, _pb, sd ? -0.095 : 0.095, 0.92, 0, th, 0, sd ? -0.03 : 0.03); P.thigh.setMatrixAt(2 * p.i + sd, _pl);
      pmx(_pk, _pl, 0, -0.42, 0, kn, 0, 0); P.shin.setMatrixAt(2 * p.i + sd, _pk);
      pmx(_pm, _pk, 0, -0.42, 0, p.mode === 'sit' ? 0 : -(th + kn) * 0.85, 0, 0); P.foot.setMatrixAt(2 * p.i + sd, _pm);
    }
  }
  for (const k in P) P[k].instanceMatrix.needsUpdate = true;
}
function setCity(on) {
  if (on === CITY.on) return;
  if (on && !SK) { showHint('Still loading her: try again in a moment.', 2000); return; }
  if (on && !CITY.built) buildCity();
  CITY.on = on; CITY.grp.visible = on; document.body.classList.toggle('city', on);
  $('cityhud').hidden = !on; $('citytog').textContent = on ? 'Leave the city' : 'Explore the city';
  if (on) {
    if (world) exitPhysics();
    CITY.prevFloat = G.float; G.float = false;
    ROOT.x = 0; ROOT.z = 3; CITY.yaw = Math.PI; CITY.spd = 0; G.motion = 'idle';
    Object.assign(key.shadow.camera, {left: -22, right: 22, top: 22, bottom: -22, near: 20, far: 140}); key.shadow.camera.updateProjectionMatrix(); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.04;
    grid.visible = false; camera.far = 700; camera.updateProjectionMatrix(); controls.maxDistance = 45;
    const u = SK.pelvis.u; controls.target.set(ROOT.x, 1.15 * u, ROOT.z); camera.position.set(ROOT.x, 2.3 * u, ROOT.z + 5.5 * u); fol.init = false;
  } else {
    if (CITY.drive) exitCar(true);
    CITY.sit = null; G.float = CITY.prevFloat; G.motion = 'idle'; ROOT.x = 0; ROOT.z = 0; CITY.yaw = 0;
    Object.assign(key.shadow.camera, {left: -2, right: 2, top: 2.6, bottom: -1, near: 0.5, far: 12}); key.shadow.camera.updateProjectionMatrix(); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.015;
    grid.visible = true; camera.far = 80; camera.updateProjectionMatrix(); controls.maxDistance = 10; fol.init = false; floor.position.set(0, 0, 0);
    cityPrompt(null); setTimeout(fullView, 100);
  }
  applyLight(); syncCityPad();
}
window.__envSky = () => { if (!CITY.on) return false; scene.background = CITY.sky; scene.fog = new THREE.Fog(CITY.sky, 70, 330); return true; };
window.__envLight = () => CITY.on ? {kc: '#fff4e2', key: 2.4, az: 40, el: 52, rc: '#cfe2ff', rim: 0.9, fc: '#dfeaff', amb: 1.0, exp: 1.08, warm: 0, shadow: true} : null;
// what she can use from where she stands
function cityNearest() {
  const x = ROOT.x, z = ROOT.z, u = SK.pelvis.u; let best = null, bd = 2.2 * u;
  const take = (d, o) => { if (d < bd) { bd = d; best = o; } };
  for (const b of CITY.benches) if (!b.taken) take(Math.hypot(x - b.x, z - b.z), {k: 'bench', o: b, txt: 'Sit on the bench'});
  for (const c of CITY.cars) take(Math.hypot(x - c.x, z - c.z) - 1.2, {k: 'car', o: c, txt: 'Get in the car'});
  for (const v of CITY.vend) take(Math.hypot(x - v.x, z - v.z) - 0.3, {k: 'vend', o: v, txt: 'Buy a drink'});
  take(Math.hypot(x - CITY.fountain.x, z - CITY.fountain.z) - 4.4, {k: 'fountain', txt: 'Throw a coin in the fountain'});
  return best;
}
function cityUse() {
  if (!CITY.on) return;
  if (CITY.drive) { exitCar(); return; }
  if (CITY.sit) { CITY.sit = null; G.motion = 'idle'; return; }
  const n = cityNearest(); if (!n) return;
  if (n.k === 'bench') { const b = n.o, u = SK.pelvis.u; CITY.sit = b; CITY.yaw = b.yaw; ROOT.x = b.x - Math.sin(b.yaw) * 0.06 * u; ROOT.z = b.z - Math.cos(b.yaw) * 0.06 * u; CITY.spd = 0; G.motion = 'sit'; MSTART.sit = time; }
  else if (n.k === 'car') enterCar(n.o);
  else if (n.k === 'vend') { cityBeep('can'); showHint('A cold can rolls out. Refreshing!', 1800); G.motion = 'cheer'; MSTART.cheer = time; CITY.jumpT = time; CITY.actT = time + 1.6; }
  else if (n.k === 'fountain') {
    cityBeep('coin'); showHint('Plink. Make a wish.', 1800);
    const a = Math.atan2(ROOT.x - CITY.fountain.x, ROOT.z - CITY.fountain.z), p = _v1.set(CITY.fountain.x + Math.sin(a) * 2.6, 0.5, CITY.fountain.z + Math.cos(a) * 2.6);
    burst(p, _v3.set(0, 1, 0), '#bfe6ff', 26, 1.6, 0.7, 1, 0.8);
  }
}
function enterCar(c) {
  CITY.drive = c; c.parked = false; c.v = 0; CITY.sit = null; cityBeep('door');
  rig.visible = false; hairRoot.visible = false; blob.visible = false;
  showHint('Driving. W/S throttle and brake, A/D steer, Space handbrake, H horn, E to get out.', 3200);
}
function exitCar(quiet) {
  const c = CITY.drive; if (!c) return; CITY.drive = null; c.v = 0;
  // she steps out on the driver's side, beside the door
  const sx = Math.cos(c.yaw), sz = -Math.sin(c.yaw), u = SK.pelvis.u;
  [ROOT.x, ROOT.z] = cityCollide(c.x - sx * 1.6, c.z - sz * 1.6, 0.35 * u);
  CITY.yaw = c.yaw; CITY.spd = 0; G.motion = 'idle';
  rig.visible = true; hairRoot.visible = true; blob.visible = true;
  for (const s of strands) s.init = false; hairWorkerInit();
  if (!quiet) cityBeep('door');
}
const _cf = new THREE.Vector3();
function cityInput() {
  const K = CITY.keys; let x = (K.d || K.arrowright ? 1 : 0) - (K.a || K.arrowleft ? 1 : 0), y = (K.w || K.arrowup ? 1 : 0) - (K.s || K.arrowdown ? 1 : 0);
  if (CITY.joy.id !== null) { x = CITY.joy.x; y = CITY.joy.y; }
  return [x, y];
}
function stepCity(dt) {
  if (!CITY.on || !SK) return;
  const u = SK.pelvis.u, [ix, iy] = cityInput(), run = CITY.keys.shift || CITY.run;
  // traffic: round the plaza, slowing and stopping for her (or the car she drives) in front
  for (const c of CITY.traffic) {
    const [px, pz, yaw] = loopAt(c.s, c.lane), fx = Math.sin(yaw), fz = Math.cos(yaw);
    let block = false;
    const tx = CITY.drive ? CITY.drive.x : ROOT.x, tz = CITY.drive ? CITY.drive.z : ROOT.z;
    for (const [ox, oz] of [[tx, tz], ...CITY.traffic.filter(o => o !== c).map(o => [o.x, o.z]), ...PED.list.map(o => [o.x, o.z])]) { const dx = ox - px, dz = oz - pz, ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx); if (ahead > 0 && ahead < 8 && side < 2.2) block = true; }
    c.v += ((block ? 0 : c.sp) - c.v) * Math.min(1, dt * (block ? 4 : 1));
    c.s += c.v * dt; const [nx, nz, ny] = loopAt(c.s, c.lane);
    let dy = ny - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * Math.min(1, dt * 5);
    c.x = nx; c.z = nz; c.g.position.set(nx, 0, nz); c.g.rotation.y = c.yaw;
  }
  // the fountain's water shimmers and sprays
  if (CITY.water) { CITY.water.material.color.setHSL(0.56, 0.45, 0.42 + 0.03 * Math.sin(time * 2)); if (Math.random() < dt * 40) emit(_v1.set(CITY.fountain.x + (Math.random() - 0.5) * 0.3, 2.45, CITY.fountain.z + (Math.random() - 0.5) * 0.3), _v2.set((Math.random() - 0.5) * 1.6, 2.2 + Math.random(), (Math.random() - 0.5) * 1.6), _hc.set('#cfeaff'), 1.1, 1.6); }
  stepPeds(dt); if (CITY.dome) CITY.dome.position.copy(camera.position);
  if (CITY.drive) { stepDrive(dt, ix, iy); cityPrompt('Press E to get out'); return; }
  // walking and running: the stick or keys steer relative to the camera
  _cf.subVectors(controls.target, camera.position); _cf.y = 0; if (_cf.lengthSq() < 1e-6) _cf.set(0, 0, -1); _cf.normalize();
  let mx = _cf.x * iy - _cf.z * ix, mz = _cf.z * iy + _cf.x * ix; const mag = Math.min(1, Math.hypot(mx, mz));
  if (mag > 0.15 && CITY.sit) { CITY.sit = null; G.motion = 'idle'; }
  // Human-like locomotion: speed builds and falls at the rates a person can push off and brake, she turns with a
  // limited turning rate (slower when running), slows for a sharp turn, keeps her momentum in the air, and loses
  // speed when she walks into something.
  const air = time - CITY.jumpT < 1.0, prevSpd = CITY.spd;
  let d = 0;
  if (mag > 0.15) { d = Math.atan2(mx, mz) - CITY.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); }
  let top = CITY.sit ? 0 : (run ? 3.7 : 1.45) * u * mag;
  if (Math.abs(d) > 1.2) top *= 0.35 + 0.65 * Math.max(0, (2.6 - Math.abs(d)) / 1.4); // plant and pivot on a sharp turn
  if (!air) { const acc = (run ? 4.2 : 2.6) * u, dec = 5.5 * u, dv = top - CITY.spd; CITY.spd += Math.max(-dec * dt, Math.min(acc * dt, dv)); }
  const maxW = (air ? 1.2 : CITY.spd > 2.3 * u ? 4.2 : 7) , wantW = mag > 0.15 ? Math.max(-maxW, Math.min(maxW, d * 7)) : 0;
  CITY.yawV += (wantW - CITY.yawV) * Math.min(1, dt * 12); CITY.yaw += CITY.yawV * dt;
  if (!CITY.sit) {
    const ox = ROOT.x, oz = ROOT.z, st = CITY.spd * dt;
    ROOT.x += Math.sin(CITY.yaw) * st; ROOT.z += Math.cos(CITY.yaw) * st;
    [ROOT.x, ROOT.z] = cityCollide(ROOT.x, ROOT.z, 0.32 * u);
    if (st > 1e-5) { const got = Math.hypot(ROOT.x - ox, ROOT.z - oz) / st; if (got < 0.6) CITY.spd *= Math.max(0, 1 - dt * 6 * (1 - got)); }
  }
  // stride phase follows her real speed, so each footfall matches the ground she covers (no skating)
  CITY.ph.walk += dt * Math.max(0.35, CITY.spd / (1.45 * u)); CITY.ph.run += dt * Math.max(0.5, CITY.spd / (3.7 * u));
  // lean: forward into acceleration and speed, back when braking, into the curve when turning
  const accel = (CITY.spd - prevSpd) / Math.max(dt, 1e-3);
  CITY.lf += ((CITY.sit ? 0 : 0.035 * CITY.spd / u + 0.03 * Math.max(-3, Math.min(3, accel / u))) - CITY.lf) * Math.min(1, dt * 6);
  CITY.lr += ((CITY.sit ? 0 : -0.035 * CITY.yawV * CITY.spd / u) - CITY.lr) * Math.min(1, dt * 6);
  // pick the motion from her speed (a jump or a short action plays through first)
  const busy = time < (CITY.actT ?? 0) || time - CITY.jumpT < 1.25;
  if (!CITY.sit && !busy) {
    const m = CITY.spd > 2.3 * u ? 'run' : CITY.spd > 0.2 * u ? 'walk' : (G.motion === 'walk' || G.motion === 'run' || G.motion === 'jump' || G.motion === 'cheer' || G.motion === 'sit') ? 'idle' : G.motion;
    if (m !== G.motion) { if (W[m] < 0.05) MSTART[m] = time; G.motion = m; }
  }
  // the ball: kicked when she runs into it, rolls, bounces off walls and slows on the ground
  const B = CITY.ball; if (B) {
    const dx = B.x - ROOT.x, dz = B.z - ROOT.z, d = Math.hypot(dx, dz), reach = 0.33 + 0.3 * u;
    if (d < reach && d > 1e-4) { const k = 1.4 + CITY.spd * 1.5; B.vx = dx / d * k + Math.sin(CITY.yaw) * CITY.spd * 0.8; B.vz = dz / d * k + Math.cos(CITY.yaw) * CITY.spd * 0.8; B.vy = CITY.spd > 2 ? 2.8 : 1.2; B.x = ROOT.x + dx / d * reach; B.z = ROOT.z + dz / d * reach; cityBeep('kick'); }
    B.vy -= 9.8 * dt; B.y += B.vy * dt; if (B.y < 0.33) { B.y = 0.33; B.vy = Math.abs(B.vy) > 1 ? -B.vy * 0.5 : 0; }
    const fr = B.y <= 0.34 ? Math.exp(-dt * 0.9) : 1; B.vx *= fr; B.vz *= fr;
    const ox = B.x + B.vx * dt, oz = B.z + B.vz * dt, [nx, nz] = cityCollide(ox, oz, 0.33);
    if (nx !== ox) B.vx *= -0.6; if (nz !== oz) B.vz *= -0.6; B.x = nx; B.z = nz;
    B.m.position.set(B.x, B.y, B.z); B.m.rotation.x += B.vz * dt / 0.33; B.m.rotation.z -= B.vx * dt / 0.33;
  }
  floor.position.set(ROOT.x, 0, ROOT.z);
  // the camera swings round behind her as she moves, unless you have just turned it yourself
  if (CITY.spd > 0.3 * u && time - CITY.camT > 1.5) cityCamBehind(CITY.yaw, dt * 1.1 * Math.min(1, CITY.spd / (2 * u)));
  CITY.near = CITY.sit ? {txt: 'Stand up'} : cityNearest();
  cityPrompt(CITY.near ? (matchMedia('(pointer: coarse)').matches ? 'Use: ' : 'Press E: ') + CITY.near.txt : null);
}
function cityCamBehind(yaw, k) {
  const ox = camera.position.x - controls.target.x, oz = camera.position.z - controls.target.z, r = Math.hypot(ox, oz);
  const az = Math.atan2(ox, oz); let d = yaw + Math.PI - az; d = Math.atan2(Math.sin(d), Math.cos(d));
  const na = az + d * Math.min(1, k); camera.position.x = controls.target.x + Math.sin(na) * r; camera.position.z = controls.target.z + Math.cos(na) * r;
}
// driving: simple arcade handling. Throttle, brake and reverse, steering that tightens at low speed, a handbrake.
function stepDrive(dt, ix, iy) {
  const c = CITY.drive, K = CITY.keys, hb = K[' '];
  const acc = iy > 0 ? 9 * iy : iy < 0 ? (c.v > 0.5 ? 16 * iy : 5 * iy) : 0;
  c.v += acc * dt; c.v *= Math.exp(-dt * (hb ? 2.5 : 0.35)); c.v = Math.max(-6, Math.min(26, c.v));
  if (Math.abs(c.v) < 0.05 && !iy) c.v = 0;
  c.steer += (-ix * 0.6 - c.steer) * Math.min(1, dt * 6);
  c.yaw += c.steer * c.v * dt / 2.6 * (hb ? 1.6 : 1);
  let nx = c.x + Math.sin(c.yaw) * c.v * dt, nz = c.z + Math.cos(c.yaw) * c.v * dt;
  // three circles along the body against everything solid
  const sx = Math.sin(c.yaw), sz = Math.cos(c.yaw); let hit = false;
  for (const o of [1.4, 0, -1.4]) { const px = nx + sx * o, pz = nz + sz * o, [qx, qz] = cityCollide(px, pz, 0.98, c); if (Math.abs(qx - px) + Math.abs(qz - pz) > 1e-4) { nx += qx - px; nz += qz - pz; hit = true; } }
  if (hit) { if (Math.abs(c.v) > 6) cityBeep('kick'); c.v *= 0.4; }
  c.x = nx; c.z = nz; c.g.position.set(nx, 0, nz); c.g.rotation.y = c.yaw; c.g.rotation.z = -c.steer * c.v * 0.004;
  ROOT.x = c.x; ROOT.z = c.z; floor.position.set(c.x, 0, c.z);
  if (time - CITY.camT > 1.2) cityCamBehind(c.yaw, dt * 2.5);
  // a little higher and further back while driving
  const want = 7.5, ox = camera.position.x - controls.target.x, oz = camera.position.z - controls.target.z, r = Math.hypot(ox, oz);
  if (time - CITY.camT > 1.2 && r > 1e-3) { const nr = r + (want - r) * Math.min(1, dt * 2); camera.position.x = controls.target.x + ox / r * nr; camera.position.z = controls.target.z + oz / r * nr; camera.position.y += (controls.target.y + 2.2 - camera.position.y) * Math.min(1, dt * 2); }
}
function cityKey(e, down) {
  if (!CITY.on) return false;
  if (/input|textarea|select/i.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return false;
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' ', 'e', 'h', 'escape'].includes(k)) {
    CITY.keys[k] = down; e.preventDefault();
    if (down && !e.repeat) {
      if (k === 'e') cityUse();
      if (k === ' ' && !CITY.drive && !CITY.sit) cityJump();
      if (k === 'h' && CITY.drive) cityBeep('honk');
      if (k === 'escape') setCity(false);
    }
    return true;
  }
  return false;
}
function cityJump() { if (time - CITY.jumpT < 1.25) return; CITY.jumpT = time; G.motion = 'jump'; MSTART.jump = time; W.jump = Math.max(W.jump, 0.6); }
addEventListener('keydown', e => { if (cityKey(e, true)) e.stopImmediatePropagation(); }, true);
addEventListener('keyup', e => { cityKey(e, false); }, true);
addEventListener('blur', () => { CITY.keys = {}; });
// touch: a stick on the left, buttons on the right
function syncCityPad() { const pad = $('citypad'); if (pad) pad.hidden = !(CITY.on && matchMedia('(pointer: coarse)').matches); }
function buildCityPad() {
  const pad = $('citypad'); if (!pad) return;
  pad.innerHTML = `<div id="cjoy" aria-label="Move"><div id="cknob"></div></div><div class="cbtns"><button id="c-run" aria-pressed="false">Run</button><button id="c-jump">Jump</button><button id="c-use">Use</button><button id="c-horn">Horn</button></div>`;
  const J = $('cjoy'), knob = $('cknob');
  const move = e => { const r = J.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, R0 = r.width / 2;
    let dx = (e.clientX - cx) / R0, dy = (e.clientY - cy) / R0; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    CITY.joy.x = dx; CITY.joy.y = -dy; knob.style.transform = `translate(${dx * R0 * 0.6}px, ${dy * R0 * 0.6}px)`; };
  J.addEventListener('pointerdown', e => { CITY.joy.id = e.pointerId; J.setPointerCapture(e.pointerId); move(e); e.preventDefault(); });
  J.addEventListener('pointermove', e => { if (e.pointerId === CITY.joy.id) move(e); });
  const end = e => { if (e.pointerId !== CITY.joy.id) return; CITY.joy = {x: 0, y: 0, id: null}; knob.style.transform = ''; };
  J.addEventListener('pointerup', end); J.addEventListener('pointercancel', end);
  $('c-run').addEventListener('click', e => { CITY.run = !CITY.run; e.currentTarget.classList.toggle('on', CITY.run); e.currentTarget.setAttribute('aria-pressed', CITY.run); });
  $('c-jump').addEventListener('click', () => { if (CITY.drive) { CITY.keys[' '] = true; setTimeout(() => { CITY.keys[' '] = false; }, 400); } else if (!CITY.sit) cityJump(); });
  $('c-use').addEventListener('click', cityUse);
  $('c-horn').addEventListener('click', () => cityBeep('honk'));
}
function initCity() {
  $('citytog').addEventListener('click', () => setCity(!CITY.on));
  $('cityleave').addEventListener('click', () => setCity(false));
  controls.addEventListener('start', () => { CITY.camT = time; });
  buildCityPad();
}

// ---------------- each frame, and setup ----------------
function stepStudio(dt) {
  stepCity(dt);
  const ey = MR?.eye?.L; if (ey) U.uEye.value.set(Math.abs(ey.c[0]), ey.c[1], ey.c[2], ey.r);
}
function initStudio() {
  for (const k in {...MKD, ...SKD}) if (S.p[k] === undefined) S.p[k] = {...MKD, ...SKD}[k];
  buildPoseTab(); buildStyleTab(); buildCastTab(); initCity();
  STU.ready = true;
}

// ---------------- boot ----------------
function start(data) {
  let saved = null;
  try { saved = sane(data?.S) || sane(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch {}
  if (saved) S = saved;
  eyeMat.map.dispose(); eyeMat.map = eyeTexture(S.p.eyes);
  window.claude?.hot?.snapshot?.(() => ({S}));
  buildBodyTab(); buildDrawTab(); loadPaint(); buildLightUI(); initStudio(); applyLight(false);
  renderAdd();
  setMode('sculpt');
  hist = [JSON.stringify(S)]; hi = 0; updateUndo();
  MHB.loadMH('mh/').then(m => { MH = m; requestBuild(); }).catch(e => { console.error(e); $('loading').textContent = 'Could not load the body model.'; });
  frame();
}
const hot = window.claude?.hot;
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
}
