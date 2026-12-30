// main.js — Female character creator: rendering, build pipeline, pose and soft tissue, hair, muscle physics, editor UI.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as CANNON from 'cannon-es';
import {inv, ap, rot, rotT, add, sub, mul, norm, rng, dot, len} from './sdf.js';
import * as A from './anatomy.js';
import * as MHB from './mhbody.js';

{
const $ = id => document.getElementById(id);
const clone = o => JSON.parse(JSON.stringify(o));
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const KEY = 'female-body-creator-v3';
// the shape values are MakeHuman's (mhbody.js); colours and clothing carry over from the earlier figure
const DEFP = {...Object.fromEntries(['skin', 'hair', 'eyes', 'cloth', 'topCol', 'botCol', 'base', 'top', 'bottom'].map(k => [k, A.DEFAULT_P[k]])), ...MHB.MH_P, baseUnder: 'hide', braidLen: 0.55, browStyle: 'natural', browThick: 1, browLen: 1, browArch: 0, browDens: 1, browDark: 1, weapon: 'none', horns: 'none', hornSize: 1, hornTilt: 0, hornSpread: 0, horn: '#2a2220', seg: {}};
const DEFAULT = {p: DEFP, att: clone(A.DEFAULT_ATT.filter(a => a.type === 'brow')), nid: 20};
let S = clone(DEFAULT);
const G = {float: localStorage.getItem('bc_float') !== '0', grav: 1, wind: 0, eyesFollow: true, mirror: true, motion: 'idle', hold: true, stiff: 0.55, follow: true};

// ---------------- renderer & scene ----------------
const stage = $('stage'), canvas = $('view');
const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
// Resolution adapts to keep motion smooth: start at up to 1.5x, step down when frames run slow, back up when there is room.
// Performance mode (phones and slow tablets): lower resolution, smaller shadows, lighter physics.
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
  // a slow computer: still under about 36 frames a second at the lowest resolution for a few seconds, so Performance
  // mode turns itself on (unless it was switched off by hand)
  if (!PERF.on && pr <= prMin && avg > 28 && localStorage.getItem('bc_perf_manual') !== '0') { perf.slow = (perf.slow || 0) + 1; if (perf.slow >= 3) { perf.slow = 0; setPerf(true); showHint('Performance mode turned on to keep her smooth on this computer. You can turn it off in Scene.', 5000); } }
  else perf.slow = 0;
}
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PERF.on ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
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
  Candlelight: {kc: '#ff9a4a', key: 2.2, az: 45, el: 10, rc: '#ff7a3a', rim: 0.9, fc: '#7a4a2a', amb: 0.25, exp: 1, bg: '#1a0f0a'},
  // night with the lights off: a dull, cool glow from a window, deep shadows, everything dim
  Night: {kc: '#8d9bd0', key: 0.75, az: -35, el: 32, rc: '#4c5c94', rim: 0.55, fc: '#26304c', amb: 0.12, exp: 0.6, bg: '#05070d'}};
let LT = {preset: 'Studio', ...LPRE.Studio, warm: 0, shadow: true};
try { const o = JSON.parse(localStorage.getItem('bc_light') || 'null'); if (o && LPRE[o.preset]) LT = {...LT, ...o}; } catch {}
const LDIR = {k: [0, 1, 0], r: [0, 1, 0]};
const _warm = new THREE.Color(), _cool = new THREE.Color('#b9cfff'), _hot = new THREE.Color('#ffb070');
function dirOf(az, el) { const a = az * Math.PI / 180, e = el * Math.PI / 180; return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; }
function applyLight(saveIt) {
  const L = LT;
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
  if (clubOn()) clubLights();
  if (poolOn()) poolLights();
  if (saveIt) try { localStorage.setItem('bc_light', JSON.stringify(LT)); } catch {}
}
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({opacity: 0.22}));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
// a faint floor grid, fading into the fog, so you can see her travel across the floor
const grid = new THREE.GridHelper(40, 80, 0x888888, 0x888888);
grid.material.transparent = true; grid.material.opacity = 0.32; grid.material.depthWrite = false; grid.position.y = 0.0005; scene.add(grid); grid.visible = false; floor.visible = false;
const blob = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.6), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false}));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.001; scene.add(m); m.visible = false; return m;
})();
const probe = document.createElement('i');
probe.style.cssText = 'position:absolute;width:0;height:0;color:var(--stage)';
document.body.append(probe);
function applyTheme() {
  if (clubOn()) { scene.background = new THREE.Color('#050307'); scene.fog = new THREE.Fog('#0a0610', 6, 19); return; }
  if (poolOn() && POOL.sky) { scene.background = POOL.sky; scene.fog = new THREE.Fog('#d6e8f3', 30, 95); return; }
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
  uJigL: {value: new THREE.Vector3()}, uJigR: {value: new THREE.Vector3()}, uLaugh: {value: 0}, uPout: {value: 0}, uYawn: {value: 0}, uPT: {value: new THREE.Vector2()},
  uWrap: {value: new THREE.Vector4()}, uCos: {value: 0}, uCosK: {value: 0}, uCosA: {value: new THREE.Color()}, uCosB: {value: new THREE.Color()}, uCosC: {value: new THREE.Color()},
  uMaskK: {value: 0}, uMaskC: {value: new THREE.Color('#9fcfae')}, uToe: {value: new THREE.Vector4(0, 0, -9, -9)}, uNailK: {value: new THREE.Vector2()}, uNailC: {value: new THREE.Color('#c41a3b')}, uLotion: {value: 0}, uHeadI: {value: -9},
  uTime: {value: 0}, uHitP: {value: new THREE.Vector3()}, uHitC: {value: new THREE.Color()}, uHitK: {value: 0}, uHitR: {value: 0.06}, uHitL: {value: 4},
  uPaint: {value: null}, uPMin: {value: new THREE.Vector3(-0.46, -0.02, -0.26)}, uPSize: {value: new THREE.Vector3(0.918, 2.04, 0.618)},
  uLm0: {value: new THREE.Vector4(0, 1.4, 0, 0.3)}, uLm1: {value: new THREE.Vector4(0.16, 1.42, 0, 1)}, uLm2: {value: new THREE.Vector4(0.12, 0.92, 0, 9)},
  uLm3: {value: new THREE.Vector4(0.09, 0.45, 0.02, 0)}, uPore: {value: 0.5}, uFrk: {value: 0}, uFrkZ: {value: 0}, uEye: {value: new THREE.Vector4(0.03, 1.6, 0.08, 0.012)}, uTan: {value: 0}, uTanS: {value: 0}, uWet: {value: 0}, uMkA: {value: new THREE.Vector4()}, uBrowM: {value: new THREE.Matrix4()}, uBrowP: {value: new THREE.Vector4()}, uBrowQ: {value: new THREE.Vector4()}, uBrowC: {value: new THREE.Color()}, uBrowS: {value: -1}, uMkB: {value: new THREE.Vector4()}, uMkT: {value: new THREE.Vector4(1.22, 0.42, -0.06, 0.1)}, uMkS: {value: new THREE.Color()}, uMkL: {value: new THREE.Color()}, uMkBl: {value: new THREE.Color()}, uMkH: {value: new THREE.Color()}, uMkC: {value: new THREE.Color()}, uMkP: {value: new THREE.Color()}, uLm4: {value: new THREE.Vector4(0.2, 1.05, -0.02, 0)}, uLm5: {value: new THREE.Vector4(0.09, 0.75, -9, 0)}};
const NOISE = `
float h31(vec3 p){ p=fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float skinH(vec3 p){ return vn(p*650.0)*0.55 + vn(p*190.0)*0.3 + vn(p*48.0)*0.15; }
`;
const PAMPER = `
uniform float uMaskK; uniform vec3 uMaskC; uniform vec4 uToe; uniform vec2 uNailK; uniform vec3 uNailC; uniform float uLotion; uniform float uHeadI;
float gMask = 0.0, gNail = 0.0;
// a peel-off clay mask over her face (eyes, brows and lips left clear), spread from the forehead down and peeled from
// the chin up; polish on the tips of her toes; and lotion, which only changes how the skin takes the light
void pamper(inout vec3 col){
  if (uMaskK > 0.001 && abs(vBid - uHeadI) < 0.5) {
    float s = uEye.w / 0.012, ax = abs(vOP.x), y = vOP.y - uEye.y;
    float face = smoothstep(uEye.z - 0.06 * s, uEye.z - 0.045 * s, vOP.z) * (1.0 - smoothstep(uEye.x + 0.03 * s, uEye.x + 0.045 * s, ax)) * smoothstep(-0.11 * s, -0.095 * s, y) * (1.0 - smoothstep(0.045 * s, 0.06 * s, y));
    float eye = 1.0 - smoothstep(uEye.w * 1.45, uEye.w * 1.85, length(vec2((ax - uEye.x) * 0.8, y)));
    float brow = bnd(y, 0.018 * s, 0.03 * s, 0.003) * (1.0 - smoothstep(uEye.x + 0.02 * s, uEye.x + 0.03 * s, ax)) * smoothstep(uEye.x - 0.025 * s, uEye.x - 0.015 * s, ax);
    float mouth = 1.0 - smoothstep(0.85, 1.1, length(vec2(vOP.x / (0.03 * s), (y + 0.071 * s) / (0.014 * s))));
    float wipe = smoothstep(-0.004, 0.004, y - (0.06 * s - uMaskK * 0.175 * s));
    gMask = face * (1.0 - eye) * (1.0 - brow) * (1.0 - mouth) * wipe;
    col = mix(col, uMaskC * (0.93 + 0.07 * skinH(vOP * 0.5)), gMask * 0.96);
  }
  float fl = 1.0 - step(0.5, abs(vBid - uToe.z)), fr = 1.0 - step(0.5, abs(vBid - uToe.w));
  if (fl + fr > 0.5) {
    float zt = fl > 0.5 ? uToe.x : uToe.y, k = fl > 0.5 ? uNailK.x : uNailK.y;
    gNail = smoothstep(zt - 0.032, zt - 0.024, vOP.z) * smoothstep(0.011, 0.016, vOP.y) * k;
    col = mix(col, uNailC, gNail);
  }
}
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
uniform vec4 uWrap; uniform float uCos; uniform float uCosK; uniform vec3 uCosA; uniform vec3 uCosB; uniform vec3 uCosC;
float gGlow = 0.0;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Costumes (all original designs) and the towel and robe she can put on and take off. Each costume is three paint
// layers: a main colour, a second colour and a trim (gold, steel or glowing lines). A costume appears with a sweep
// up from her feet (uCosK) as she twirls into it. The towel wraps from her back round to the front and the robe
// goes on sleeve by sleeve and then closes round her; both use the angle round her body for the sweep.
void extras(inout vec3 col, vec3 q, vec3 r, float e, float bodyW, float armW, float sl, float yb){
  // costumes, the towel wrap and the robe were taken out; nothing is painted here now
}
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
  extras(col, q, r, e, bodyW, armW, sl, yb);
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

// Makeup, drawn per pixel so every edge is clean whatever the mesh: lipstick on the lips (their outline taken from
// the model's lip map, sharpened), and round each eye an almond lash line (uMkT: half-width, height, centre and tilt,
// in eyeball radii) that the liner hugs and the shadow fills up to the crease; blush, contour and highlight on the
// cheeks, blended into the skin rather than painted over it.
uniform vec4 uMkA; uniform vec4 uMkB; uniform vec4 uMkT; uniform vec3 uMkS; uniform vec3 uMkL; uniform vec3 uMkBl; uniform vec3 uMkH; uniform vec3 uMkC; uniform vec3 uMkP;
float gMkLip = 0.0, gMkHi = 0.0;

// The brows' base, drawn per pixel under the hairs: the brow's own shape (the same shape the hairs are grown in,
// worked out in the brow's frame, uBrowM, mirrored for the other side), filled in with fine strokes along the way
// the hairs grow, softer at the head of the brow, so it reads as dense hair lying on the skin, not a few loose ones.
uniform mat4 uBrowM; uniform vec4 uBrowP; uniform vec4 uBrowQ; uniform vec3 uBrowC; uniform float uBrowS;
void browFill(inout vec3 col) {
  if (uBrowQ.z < 0.5) return;
  vec3 q = (uBrowM * vec4(uBrowS * abs(vOP.x), vOP.y, vOP.z, 1.0)).xyz;
  if (abs(q.z) > 0.012) return;
  float w = uBrowP.x, ax = q.x / w; if (abs(ax) > 1.1) return;
  float d = ax - uBrowP.z, shape = uBrowP.w > 0.5 ? 1.0 - abs(d) / (d > 0.0 ? 1.15 - uBrowP.z : 1.3 + uBrowP.z) : 1.0 - d * d / 1.6;
  float tail = ax > 0.55 ? 1.0 - 0.75 * pow((ax - 0.55) / 0.45, 1.5) : 1.0, head = ax < -0.8 ? 0.7 + 0.3 * (1.0 - (-0.8 - ax) / 0.2) : 1.0;
  float cy = uBrowP.y * shape - 0.0006, th = max((uBrowQ.x + (uBrowQ.y - uBrowQ.x) * max(0.0, ax)) * tail * head, 1e-4);
  float r = abs(q.y - cy) / th;
  float m = (1.0 - smoothstep(0.5, 1.05, r)) * (1.0 - smoothstep(0.86, 1.04, ax)) * smoothstep(-1.04, -0.8, ax);
  float ang = mix(1.25, 0.2 - 0.35 * smoothstep(0.4, 1.0, ax), smoothstep(-0.9, -0.35, ax)) + 0.35 * (q.y - cy) / th * smoothstep(-0.5, 0.0, ax) * -1.0;
  vec2 dir = vec2(cos(ang), sin(ang)), pq = q.xy * 1000.0;
  float along = dot(pq, dir), across = dot(pq, vec2(-dir.y, dir.x));
  float st = smoothstep(0.3, 0.8, vn(vec3(across * 7.0, along * 0.3, 0.0))) * 0.7 + 0.3 * smoothstep(0.4, 0.9, vn(vec3(across * 13.0 + 5.0, along * 0.5, 1.0)));
  m *= (0.6 + 0.4 * st) * mix(0.55, 1.0, smoothstep(-0.98, -0.55, ax));
  col = mix(col, uBrowC * (0.8 + 0.35 * st), clamp(m * 0.95 * uBrowQ.w, 0.0, 0.95));
}
float mkLum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
void makeup(inout vec3 col) {
  if (uMkB.y > 0.001) {
    float w = clamp(fwidth(vLip) * 1.2, 0.02, 0.12), k = smoothstep(0.5 - w, 0.5 + w, vLip) * uMkB.y;
    float ln = vn(vec3(vOP.x * 1800.0, vOP.y * 160.0, vOP.z * 1800.0));
    vec3 lc = uMkP * (0.9 + 0.16 * ln) * clamp(mkLum(col) / 0.45, 0.55, 1.25);
    col = mix(col, lc, 0.94 * k); gMkLip = k;
  }
  float er = uEye.w; if (er <= 0.0 || vOP.z < uEye.z - 3.5 * er) return;
  float ax = (abs(vOP.x) - uEye.x) / er, ay = (vOP.y - uEye.y) / er, az = (vOP.z - uEye.z) / er;
  float L = clamp(mkLum(col) / 0.5, 0.35, 1.3), px = max(length(fwidth(vec2(ax, ay))), 0.01);
  // the lash line: the top of an almond, from the inner corner to the outer one, tipped up at the outside
  float W = uMkT.x, xn = (ax - uMkT.z * 0.0) / W, yl = uMkT.z + uMkT.w * ax + uMkT.y * sqrt(max(0.0, 1.0 - xn * xn)), dl = ay - yl;
  float inside = 1.0 - smoothstep(0.95, 1.08, abs(xn)), front = smoothstep(-2.2, -1.4, az);
  float SS = uMkB.z, LS = uMkB.w;
  // eyeshadow: from the lashes up to the crease, deepest at the lashes, swept out past the outer corner
  if (uMkA.x > 0.001) {
    float cr = (SS > 2.5 ? 1.15 : 0.85) * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - xn * xn * 0.8)));
    float sh = smoothstep(-0.06, 0.04, dl) * (1.0 - smoothstep(cr * 0.7, cr, dl)) * (1.0 - smoothstep(0.92, 1.25, abs(xn)));
    sh *= mix(1.0, 0.55, smoothstep(0.0, cr, dl));
    if (SS > 0.5 && SS < 1.5 || SS > 2.5) { // winged: swept up and out from the outer corner
      vec2 q = vec2(ax - W * 1.05, ay - (uMkT.z + uMkT.w * W) - 0.25 - 0.55 * (ax - W * 1.05)); float t = clamp((ax - W * 0.8) / 0.9, 0.0, 1.0);
      sh = max(sh, (1.0 - smoothstep(0.55, 1.0, length(q / vec2(0.75, 0.32 * (1.0 - 0.6 * t) + 0.05)))) * step(W * 0.7, ax));
    }
    if (SS > 1.5 && SS < 2.5) { // cut crease: a defined line along the crease, a lighter lid
      float cl = 1.0 - smoothstep(0.06, 0.16, abs(dl - cr * 0.85)); sh = max(sh * 0.45, cl * inside);
    }
    if (SS > 2.5) { // smoky: smudged along the lower lashes too
      float yb = uMkT.z + uMkT.w * ax - uMkT.y * 0.75 * sqrt(max(0.0, 1.0 - xn * xn));
      sh = max(sh, 0.75 * (1.0 - smoothstep(0.05, 0.3, abs(ay - yb + 0.08))) * (1.0 - smoothstep(0.85, 1.1, abs(xn))) * smoothstep(-0.3, 0.4, ax));
    }
    float a = sh * front * uMkA.x;
    col = mix(col, uMkS * mix(L, 1.0, 0.4), min(1.0, 1.1 * a));
  }
  // eyeliner: a line hugging the upper lashes, thicker toward the outside, with a flick at the outer corner
  if (uMkA.y > 0.001) {
    float th = (LS < 0.5 ? 0.06 : LS < 1.5 ? 0.09 : LS < 2.5 ? 0.12 : 0.18) * (0.55 + 0.6 * smoothstep(-0.8, 0.9, xn));
    float li = smoothstep(-0.05 - px, -0.05 + px, dl) * (1.0 - smoothstep(th - px, th + px, dl)) * inside;
    if (LS > 0.5 && LS < 2.5) {
      float len = LS > 1.5 ? 0.75 : 0.55, x0 = W * 0.92, t = (ax - x0) / len, y0 = uMkT.z + uMkT.w * x0 + 0.04, sl = LS > 1.5 ? 0.62 : 0.5;
      float wy = ay - y0 - sl * (ax - x0), hw = (LS > 1.5 ? 0.075 : 0.06) * max(0.0, 1.0 - t);
      li = max(li, (1.0 - smoothstep(hw - px, hw + px, abs(wy))) * step(0.0, t) * step(t, 1.0));
    }
    if (LS > 1.5) { // the outer half of the lower lash line
      float yb = uMkT.z + uMkT.w * ax - uMkT.y * 0.7 * sqrt(max(0.0, 1.0 - xn * xn)), d2 = yb - ay;
      float lw = LS > 2.5 ? 0.12 : 0.05;
      li = max(li, (LS > 2.5 ? 0.6 : 0.85) * smoothstep(-0.03, 0.0, d2) * (1.0 - smoothstep(lw - px, lw + px, d2)) * smoothstep(0.0, 0.5, xn) * inside);
    }
    col = mix(col, uMkL, li * front * uMkA.y * 0.95);
  }
  if (az < -2.6) return;
  float cheek = smoothstep(-2.6, -1.6, az);
  // blush: a soft glow on the apple of the cheek, lifted toward the temple
  if (uMkA.z > 0.001) {
    vec2 q = vec2(ax - 1.0, ay + 1.85 - 0.3 * (ax - 1.0)); float e = dot(q / vec2(1.4, 0.95), q / vec2(1.4, 0.95));
    col *= mix(vec3(1.0), clamp(uMkBl * 1.5, 0.0, 1.4), 0.55 * exp(-1.6 * e) * cheek * uMkA.z);
  }
  // contour: a shadow in the hollow under the cheekbone, from the ear toward the mouth
  if (uMkB.x > 0.001) {
    vec2 q = vec2(ax - 2.3, ay + 2.45 - 0.4 * (ax - 2.3)); float e = dot(q / vec2(1.5, 0.4), q / vec2(1.5, 0.4));
    col *= mix(vec3(1.0), clamp(uMkC * 1.7, 0.0, 1.0), 0.5 * exp(-1.4 * e) * smoothstep(0.8, 1.6, ax) * smoothstep(-3.2, -2.0, az) * uMkB.x);
  }
  // highlighter: the top of the cheekbone and the bridge of the nose catch the light
  if (uMkA.w > 0.001) {
    vec2 q = vec2(ax - 1.3, ay + 1.05 - 0.3 * (ax - 1.3)); float e = dot(q / vec2(0.95, 0.32), q / vec2(0.95, 0.32));
    vec2 n = vec2((abs(vOP.x) / er) / 0.28, (ay + 1.6) / 1.2); float en = dot(n, n);
    float h = max(exp(-1.8 * e) * cheek, 0.7 * exp(-2.0 * en) * step(-2.8, ay)) * uMkA.w;
    col = mix(col, col * (1.0 + 0.35 * uMkH), 0.6 * h); gMkHi = h;
  }
}
float cellDot(vec3 p, float th, float rad, out float hv){ vec3 i = floor(p), f = fract(p); float h = h31(i + 0.37); hv = h31(i + 5.1);
  if (h < th) return 0.0; vec3 o = vec3(h31(i + 11.3), h31(i + 23.7), h31(i + 37.1)) * 0.5 + 0.25; float s = rad * (0.55 + 0.45 * hv);
  return 1.0 - smoothstep(s * 0.45, s, length(f - o)); }
void skinDetail(inout vec3 col){
  makeup(col); browFill(col);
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
{ vec3 sc = vec3(0.2, 0.055, 0.03) * uSss * (1.0 - gCw) * (1.0 - vHw);
#if NUM_DIR_LIGHTS > 0
  { float nl = dot(normal, directionalLights[0].direction); float w = max(0.0, (nl + 0.35) / 1.35) - max(0.0, nl);
    reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * w * sc; }
#endif
#if NUM_DIR_LIGHTS > 1
  { float nl = dot(normal, directionalLights[1].direction); float w = max(0.0, (nl + 0.35) / 1.35) - max(0.0, nl);
    reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[1].color * w * sc; }
#endif
  // the room's lamps and ceiling lights scatter the same way, so the effect holds in the bedroom and washroom
#if NUM_POINT_LIGHTS > 0
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
    vec3 lv = pointLights[i].position - geometryPosition; float ld = length(lv); vec3 L = lv / max(ld, 1e-4);
    float at = getDistanceAttenuation(ld, pointLights[i].distance, pointLights[i].decay);
    float nl = dot(normal, L), w = max(0.0, (nl + 0.35) / 1.35) - max(0.0, nl);
    reflectedLight.directDiffuse += diffuseColor.rgb * pointLights[i].color * at * w * sc;
  }
#endif
  // lit from behind, the thin edges of the body (ears, fingers, the outline) glow red as light passes through
#if NUM_DIR_LIGHTS > 0
  { vec3 V = normalize(-geometryPosition); float ed = 1.0 - abs(dot(normal, V)); ed *= ed;
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      float bk = pow(max(0.0, dot(V, -directionalLights[i].direction)), 3.0);
      reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[i].color * (bk * ed * 1.6) * sc;
    } }
#endif
  reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.03, 0.985, 0.975), uSss * (1.0 - gCw)); }
`;
const SEL = `
{ float sl = 1.0 - step(0.5, abs(vBid - uSel));
  if (sl > 0.0) { float fr = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.2, 0.36, 1.0), 0.14 + 0.55 * fr * fr); } }
`;
// dual-quaternion skinning: a bent elbow or knee keeps its volume instead of collapsing into a pinch, as plain
// linear blending makes it. Each bone's matrix becomes a rotation and a shift (and its overall scale), blended as
// dual quaternions. Swapped in for three.js's skinning in the body's (and the scalp shell's) shaders.
const DQS_HEAD = `
vec4 dqM2Q(mat3 m) {
  float t = m[0][0] + m[1][1] + m[2][2], s; vec4 q;
  if (t > 0.0) { s = sqrt(t + 1.0) * 2.0; q = vec4((m[1][2] - m[2][1]) / s, (m[2][0] - m[0][2]) / s, (m[0][1] - m[1][0]) / s, 0.25 * s); }
  else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { s = sqrt(1.0 + m[0][0] - m[1][1] - m[2][2]) * 2.0; q = vec4(0.25 * s, (m[1][0] + m[0][1]) / s, (m[2][0] + m[0][2]) / s, (m[1][2] - m[2][1]) / s); }
  else if (m[1][1] > m[2][2]) { s = sqrt(1.0 + m[1][1] - m[0][0] - m[2][2]) * 2.0; q = vec4((m[1][0] + m[0][1]) / s, 0.25 * s, (m[2][1] + m[1][2]) / s, (m[2][0] - m[0][2]) / s); }
  else { s = sqrt(1.0 + m[2][2] - m[0][0] - m[1][1]) * 2.0; q = vec4((m[2][0] + m[0][2]) / s, (m[2][1] + m[1][2]) / s, 0.25 * s, (m[0][1] - m[1][0]) / s); }
  return q;
}
vec4 dqMul(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
vec4 dqR = vec4(0.0, 0.0, 0.0, 1.0), dqT = vec4(0.0); float dqS = 1.0;
void dqAdd(mat4 b, float w, vec4 ref, inout vec4 r, inout vec4 d, inout float sc) {
  if (w <= 0.0) return;
  float k = length(b[0].xyz); mat3 m = mat3(b[0].xyz / k, b[1].xyz / k, b[2].xyz / k);
  vec4 q = dqM2Q(m); if (dot(q, ref) < 0.0) { q = -q; }
  vec4 e = 0.5 * dqMul(vec4(b[3].xyz, 0.0), q);
  r += w * q; d += w * e; sc += w * k;
}
void dqBlend(mat4 bx, mat4 by, mat4 bz, mat4 bw, vec4 w) {
  vec4 ref = dqM2Q(mat3(normalize(bx[0].xyz), normalize(bx[1].xyz), normalize(bx[2].xyz))), r = vec4(0.0), d = vec4(0.0); float sc = 0.0;
  dqAdd(bx, w.x, ref, r, d, sc); dqAdd(by, w.y, ref, r, d, sc); dqAdd(bz, w.z, ref, r, d, sc); dqAdd(bw, w.w, ref, r, d, sc);
  float l = length(r); dqR = r / l; dqT = d / l; dqS = sc / max(1e-4, w.x + w.y + w.z + w.w);
}
vec3 dqPoint(vec3 p) {
  p *= dqS;
  vec3 v = p + 2.0 * cross(dqR.xyz, cross(dqR.xyz, p) + dqR.w * p);
  return v + 2.0 * (dqR.w * dqT.xyz - dqT.w * dqR.xyz + cross(dqR.xyz, dqT.xyz));
}
vec3 dqDir(vec3 p) { return p + 2.0 * cross(dqR.xyz, cross(dqR.xyz, p) + dqR.w * p); }
`;
function dqs(vs) {
  return vs.replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>\n#ifdef USE_SKINNING\n' + DQS_HEAD + '#endif')
    .replace('#include <skinnormal_vertex>', `#ifdef USE_SKINNING
  dqBlend(boneMatX, boneMatY, boneMatZ, boneMatW, skinWeight);
  objectNormal = (bindMatrixInverse * vec4(dqDir((bindMatrix * vec4(objectNormal, 0.0)).xyz), 0.0)).xyz;
  #ifdef USE_TANGENT
  objectTangent = (bindMatrixInverse * vec4(dqDir((bindMatrix * vec4(objectTangent, 0.0)).xyz), 0.0)).xyz;
  #endif
#endif`)
    .replace('#include <skinning_vertex>', `#ifdef USE_SKINNING
  transformed = (bindMatrixInverse * vec4(dqPoint((bindMatrix * vec4(transformed, 1.0)).xyz), 1.0)).xyz;
#endif`);
}
function skinMat(clothOn, Uo = U) {
  const m = new THREE.MeshPhysicalMaterial({vertexColors: true, roughness: 0.52, sheen: 0.18, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.7, 0.36, 0.28),
    clearcoat: 0.06, clearcoatRoughness: 0.45, envMapIntensity: 0.6, specularIntensity: 0.5});
  m.onBeforeCompile = sh => {
    for (const k in Uo) sh.uniforms[k] = Uo[k];
    sh.uniforms.uClothOn = {value: clothOn ? 1 : 0};
    sh.vertexShader = 'attribute vec3 lau;\nuniform float uLaugh;\nattribute vec3 pou;\nattribute vec3 ywn;\nuniform float uPout;\nuniform float uYawn;\nattribute vec3 pta;\nattribute vec3 ptb;\nuniform vec2 uPT;\nattribute vec2 jig;\nuniform vec3 uJigL;\nuniform vec3 uJigR;\nattribute float bid;\nattribute float hw;\nattribute float zone;\nattribute float cut;\nvarying float vBid;\nvarying float vHw;\nvarying float vArm;\nvarying float vCut;\nvarying vec3 vOP;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += jig.x * uJigL + jig.y * uJigR + lau * uLaugh + pou * uPout + ywn * uYawn + pta * uPT.x + ptb * uPT.y;\nvBid = bid; vHw = hw; vArm = zone; vCut = cut; vOP = position;');
    // cut: the hidden end of a head, hand or foot mesh, under the body's skin past the band it shares with it
    sh.fragmentShader = 'uniform vec3 uHitP;\nuniform vec3 uHitC;\nuniform float uHitK;\nuniform float uHitR;\nuniform float uTime;\nuniform float uSel;\nuniform float uBump;\nuniform float uSss;\nvarying float vBid;\nvarying float vHw;\nvarying float vCut;\nvarying vec3 vOP;\nuniform highp sampler3D uPaint;\nuniform vec3 uPMin;\nuniform vec3 uPSize;\n' + NOISE + CLOTH + SKH + LAND + PAMPER +
      sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCut > 0.5) discard;').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + BUMP).replace('#include <dithering_fragment>', SEL + '\n#include <dithering_fragment>')
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + MOTTLE + '\nskinDetail(diffuseColor.rgb);\nwearClothes(diffuseColor.rgb);\npamper(diffuseColor.rgb);\n{ vec4 pc = texture(uPaint, (vOP - uPMin) / uPSize); diffuseColor.rgb = diffuseColor.rgb * (1.0 - pc.a) + pc.rgb; gCw = max(gCw, pc.a * 0.5); }')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uHitC * (uHitK * (1.0 - smoothstep(0.0, uHitR, distance(vOP, uHitP))));')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + SSS)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uCosC * gGlow * 1.2;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.roughness = mix(material.roughness, 0.3, uLotion * (1.0 - gCw)); material.clearcoat += 0.35 * uLotion * (1.0 - gCw);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.roughness = mix(material.roughness, 1.0, vHw); material.clearcoat *= 1.0 - vHw; material.specularColor *= 1.0 - 0.85 * vHw; material.specularF90 *= 1.0 - 0.85 * vHw; material.sheenColor *= (1.0 - vHw);\n' +
          'material.roughness = mix(material.roughness, gRough, gCw); material.roughness = clamp(material.roughness + (skinH(vOP) - 0.5) * 0.14 * (1.0 - gCw), 0.05, 1.0); material.roughness = mix(material.roughness, 0.06, gDrop * (1.0 - gCw)); material.clearcoat = mix(material.clearcoat, 1.0, gDrop * (1.0 - gCw)); material.clearcoat *= 1.0 - gCw; material.specularColor *= 1.0 - 0.45 * gCw; material.sheenColor = mix(material.sheenColor, vec3(0.25), gCw);');
    sh.vertexShader = dqs('varying float vLip;\n' + sh.vertexShader.replace('vOP = position;', 'vOP = position; vLip = max(-zone, 0.0); vArm = max(zone, 0.0);'));
    sh.fragmentShader = 'varying float vLip;\n' + sh.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.roughness = mix(material.roughness, 0.18, 0.85 * gMkLip); material.clearcoat = max(material.clearcoat, 0.5 * gMkLip); material.roughness = mix(material.roughness, 0.3, 0.5 * gMkHi);');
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
// the user's horns
function updateHorns() {
  if (!bonesObj.head || !HCOLL) return;
  const style = S.p.horns || 'none', size = S.p.hornSize ?? 1, tilt = S.p.hornTilt ?? 0, spread = S.p.hornSpread ?? 0;
  const key = [style, size, tilt, spread, HV.u.toFixed(4), HOFF.map(v => v.toFixed(4)), HCOLL[0].c.map(v => v.toFixed(4))].join('|');
  if (key !== hornKey) { hornKey = key; buildHorns(style, size, tilt, spread); }
  if (!hornGrp) return;
  const g = 1;
  for (const m of hornGrp.children) { const k = m.userData.halo ? 1 : g; m.scale.setScalar(HV.u * size * Math.max(0.001, k)); if (m.userData.halo) { m.scale.setScalar(Math.max(0.001, g)); m.rotation.z = performance.now() / 4000; } }
  hornMat.color.set(S.p.horn || '#2a2220');
  haloMat.color.set(S.p.horn || '#ffe9a0'); haloMat.opacity = 0.9 * g;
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
    dom[v] = best; bid[v] = best; zone[v] = Math.min(1, Math.max(0, (arm - 0.15) / 0.7)) || -MH.lip[v]; // arms positive, the lip map negative (they never meet)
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
  geo.setAttribute('lau', new THREE.BufferAttribute(new Float32Array(nb * 3), 3));
  geo.setAttribute('pou', new THREE.BufferAttribute(new Float32Array(nb * 3), 3)); geo.setAttribute('ywn', new THREE.BufferAttribute(new Float32Array(nb * 3), 3));
  geo.setAttribute('pta', new THREE.BufferAttribute(new Float32Array(nb * 3), 3)); geo.setAttribute('ptb', new THREE.BufferAttribute(new Float32Array(nb * 3), 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
  cache.body = {geo, m: {pos, nor, idx: MH.idx}, info: {tint, dom, zone, brW}};
  bodyMesh = new THREE.SkinnedMesh(geo, matSk);
  bodyMesh.frustumCulled = false; bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
  bodyMesh.userData = {group: 'body', dom};
  rig.add(bodyMesh); bodyMesh.bind(skel, new THREE.Matrix4());
  meshes = [bodyMesh];
  // what is drawn is a smoother copy (SUB below); this mesh stays, undrawn, for picking, drawing on her, the scalp
  // shell and the look-alike copies
  subBuild();
  const sm = SUB.mesh = new THREE.SkinnedMesh(SUB.geo, matSk);
  sm.frustumCulled = false; sm.castShadow = true; sm.receiveShadow = true; sm.userData = {group: 'body'};
  rig.add(sm); sm.bind(skel, new THREE.Matrix4()); subSync();
}
// ---- the body as drawn: every triangle split in four, the new points on its edges pushed out onto the curve the
// surface makes there (Phong tessellation from the vertex normals), so the silhouette and the shading are round
// and soft instead of showing the mesh's flat facets. Every attribute of the body follows: whenever one changes, its
// values are copied over (and averaged along each edge). Under the hair shell and round the eyes the new points stay
// flat, so the shell and the eyeballs still fit.
const SUB = {geo: null, mesh: null, ea: null, eb: null, nb: 0, n: 0, ver: {}};
function subBuild() {
  const src = cache.body.geo, nb = MH.nBody, I = MH.idx, key = new Map(), ea = [], eb = [];
  const E = (a, b) => { const k = a < b ? a * 65536 + b : b * 65536 + a; let e = key.get(k); if (e === undefined) { e = ea.length; key.set(k, e); ea.push(a); eb.push(b); } return nb + e; };
  const idx = new Uint32Array(I.length * 4);
  for (let t = 0, o = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2], ab = E(a, b), bc = E(b, c), ca = E(c, a);
    idx[o++] = a; idx[o++] = ab; idx[o++] = ca; idx[o++] = ab; idx[o++] = b; idx[o++] = bc; idx[o++] = ca; idx[o++] = bc; idx[o++] = c; idx[o++] = ab; idx[o++] = bc; idx[o++] = ca;
  }
  SUB.ea = Uint32Array.from(ea); SUB.eb = Uint32Array.from(eb); SUB.nb = nb; SUB.n = nb + ea.length;
  const g = new THREE.BufferGeometry();
  for (const k in src.attributes) { const A0 = src.attributes[k]; g.setAttribute(k, new THREE.BufferAttribute(new A0.array.constructor(SUB.n * A0.itemSize), A0.itemSize, A0.normalized)); }
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
  SUB.geo = g; SUB.ver = {};
}
function subSync() {
  if (!SUB.geo) return;
  const src = cache.body.geo, g = SUB.geo, nb = SUB.nb, ea = SUB.ea, eb = SUB.eb, ne = ea.length;
  let shape = false, skin = false;
  for (const k in src.attributes) {
    const A0 = src.attributes[k]; if (SUB.ver[k] === A0.version) continue; SUB.ver[k] = A0.version;
    if (k === 'skinIndex' || k === 'skinWeight') { skin = true; continue; }
    const s0 = A0.array, d = g.attributes[k].array, n = A0.itemSize; d.set(s0.subarray(0, nb * n));
    if (k === 'bid') for (let e = 0; e < ne; e++) d[nb + e] = s0[ea[e]];
    else for (let e = 0; e < ne; e++) { const o = (nb + e) * n, a = ea[e] * n, b = eb[e] * n; for (let j = 0; j < n; j++) d[o + j] = 0.5 * (s0[a + j] + s0[b + j]); }
    if (k === 'normal') for (let e = 0; e < ne; e++) { const o = (nb + e) * 3, l = Math.hypot(d[o], d[o + 1], d[o + 2]) || 1; d[o] /= l; d[o + 1] /= l; d[o + 2] /= l; }
    if (k === 'position' || k === 'normal') shape = true;
    g.attributes[k].needsUpdate = true;
  }
  if (skin) {
    const si = src.attributes.skinIndex.array, sw = src.attributes.skinWeight.array, di = g.attributes.skinIndex.array, dw = g.attributes.skinWeight.array;
    di.set(si.subarray(0, nb * 4)); dw.set(sw.subarray(0, nb * 4));
    for (let e = 0; e < ne; e++) {
      const m = new Map();
      for (const v of [ea[e], eb[e]]) for (let j = 0; j < 4; j++) { const w = sw[4 * v + j]; if (w > 0) m.set(si[4 * v + j], (m.get(si[4 * v + j]) ?? 0) + 0.5 * w); }
      const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4), tot = top.reduce((x, y) => x + y[1], 0) || 1, o = 4 * (nb + e);
      for (let j = 0; j < 4; j++) { di[o + j] = top[j]?.[0] ?? 0; dw[o + j] = (top[j]?.[1] ?? 0) / tot; }
    }
    g.attributes.skinIndex.needsUpdate = g.attributes.skinWeight.needsUpdate = true;
  }
  if (shape) subPhong();
}
function subPhong() {
  const src = cache.body.geo, P = src.attributes.position.array, N = src.attributes.normal.array, d = SUB.geo.attributes.position.array, nb = SUB.nb, ea = SUB.ea, eb = SUB.eb;
  // how round each vertex may go: flat under the hair shell, and close round the eyes
  const hw = cache.body.hairW, eye = MR?.eye, sv = SUB.sv ??= new Float32Array(nb);
  for (let v = 0; v < nb; v++) {
    let k = 0.75 * (1 - Math.min(1, (hw?.[v] ?? 0) * 4));
    if (eye) for (const sd of ['L', 'R']) { const c = eye[sd].c, r = eye[sd].r, dd = Math.hypot(P[3 * v] - c[0], P[3 * v + 1] - c[1], P[3 * v + 2] - c[2]); if (dd < 2.4 * r) k *= Math.max(0, (dd - 1.3 * r) / (1.1 * r)); }
    sv[v] = k;
  }
  for (let e = 0; e < ea.length; e++) {
    const a = 3 * ea[e], b = 3 * eb[e], o = 3 * (nb + e), al = Math.min(sv[ea[e]], sv[eb[e]]);
    d[o] = 0.5 * (P[a] + P[b]); d[o + 1] = 0.5 * (P[a + 1] + P[b + 1]); d[o + 2] = 0.5 * (P[a + 2] + P[b + 2]); if (al <= 0) continue;
    const hx = 0.5 * (P[b] - P[a]), hy = 0.5 * (P[b + 1] - P[a + 1]), hz = 0.5 * (P[b + 2] - P[a + 2]);
    const da = hx * N[a] + hy * N[a + 1] + hz * N[a + 2], db = -(hx * N[b] + hy * N[b + 1] + hz * N[b + 2]);
    d[o] -= 0.5 * al * (da * N[a] + db * N[b]); d[o + 1] -= 0.5 * al * (da * N[a + 1] + db * N[b + 1]); d[o + 2] -= 0.5 * al * (da * N[a + 2] + db * N[b + 2]);
  }
  SUB.geo.attributes.position.needsUpdate = true;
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
let lauDone = false;
const laughP = P => ({...P, smile: Math.min(2, (P.smile ?? 0) + 1.1), cheekFull: Math.min(2, (P.cheekFull ?? 0) + 0.35), cheekBones: Math.min(2, (P.cheekBones ?? 0) + 0.2), eyeOpen: Math.max(-2, (P.eyeOpen ?? 0) - 0.55), mouthW: Math.min(2, (P.mouthW ?? 0) + 0.35), dimples: Math.min(2, (P.dimples ?? 0) + 0.6)});
// a kiss pout: the mouth narrowed and pushed forward, both lips fuller, cheeks drawn in a little; and a yawn: eyes
// squeezed shut, the jaw long and the mouth narrow
const poutP = P => ({...P, mouthW: Math.max(-2, (P.mouthW ?? 0) - 1.3), mouthFwd: Math.min(2, (P.mouthFwd ?? 0) + 1.2), upperLip: Math.min(2, (P.upperLip ?? 0) + 0.5), lowerLip: Math.min(2, (P.lowerLip ?? 0) + 0.6), smile: (P.smile ?? 0) - 0.2, cheekFull: (P.cheekFull ?? 0) - 0.4});
const yawnP = P => ({...P, eyeOpen: Math.max(-2, (P.eyeOpen ?? 0) - 1.6), jawDrop: Math.min(2, (P.jawDrop ?? 0) + 1.2), mouthW: (P.mouthW ?? 0) - 0.5, cheekFull: (P.cheekFull ?? 0) - 0.3});
function mhUpdate(full) {
  mhDirty = false;
  if (!MH) return;
  if (world) exitPhysics();
  // her laughing face, worked out with the same shape: the corners of the mouth up, cheeks lifted, eyes narrowed.
  // Only the difference on her head is kept and blended in on the GPU, so it costs nothing to animate.
  const rl = full || !bodyMesh || !lauDone ? MHB.build(MH, laughP(S.p)) : null, rp = rl && MHB.build(MH, poutP(S.p)), ry = rl && MHB.build(MH, yawnP(S.p));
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
  if (rl) { lauDone = true; const L = cache.body.geo.attributes.lau, a = L.array, dom = cache.body.info.dom, hi = A.BONES.indexOf('head'), ni = A.BONES.indexOf('neck');
    for (let v = 0; v < dom.length; v++) { const k = dom[v] === hi ? 1 : dom[v] === ni ? 0.5 : 0; for (let j = 0; j < 3; j++) a[3 * v + j] = k ? (rl.pos[3 * v + j] - r.pos[3 * v + j]) * k : 0; }
    L.needsUpdate = true;
    for (const [nm, rx] of [['pou', rp], ['ywn', ry]]) { const L2 = cache.body.geo.attributes[nm], b = L2.array;
      for (let v = 0; v < dom.length; v++) { const k = dom[v] === hi ? 1 : 0; for (let j = 0; j < 3; j++) b[3 * v + j] = k ? rx.pos[3 * v + j] - r.pos[3 * v + j] : 0; }
      L2.needsUpdate = true; }
    const t0 = MHB.build(MH, {...S.p, pelvisTilt: 0}), tA = MHB.build(MH, {...S.p, pelvisTilt: 2}), tB = MHB.build(MH, {...S.p, pelvisTilt: -2});
    for (const [nm, rx] of [['pta', tA], ['ptb', tB]]) { const L3 = cache.body.geo.attributes[nm], b = L3.array; for (let i = 0; i < b.length; i++) b[i] = (rx.pos[i] - t0.pos[i]) / 2; L3.needsUpdate = true; } }
  rigUniforms(S.p);
  placeEyes(r);
  if (full) {
    showMeasure(takeMeasure());
    const hk = [JSON.stringify(S.att), r.height.toFixed(3), HV.u.toFixed(3), S.p.mWeight, S.p.neckLen, S.p.neckW,
      ...['browY', 'browAngle', 'browStyle', 'browThick', 'browLen', 'browArch', 'browDens', 'eyeY', 'eyeGap', 'eyeSize', 'headW', 'headL', 'foreH', 'face', 'faceAmt'].map(k => S.p[k])].join('|');
    if (hk !== hairKey) { hairKey = hk; buildStrands(); paint(); }
    else if (['mkLip', 'mkShadow', 'mkLiner', 'mkBlush', 'mkHi', 'mkCont'].some(k => S.p[k] > 0.001)) paint();
    toeTips(); measureLimbs(r.pos);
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

// ---------------- brows and lashes ----------------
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
  step(dt, wind) {
    // Verlet: each point keeps the hair's own shape locally (its rest segment, turned with the head) and the first
    // ones are held near their rest place; lengths are kept follow-the-leader with its velocity correction. Brows and
    // lashes are short and firm, so this mostly lets them settle and quiver a little.
    const e = this.bone.matrixWorld.elements, N = this.N, P = this.P, Q = this.Q, Rr = this.rest, K = this.k, sl = this.sl, B = this.bend;
    const dt2 = dt * dt, gy = -9.8 * G.grav * dt2, damp = 0.975;
    for (let s = 0; s < this.ng; s++) {
      const b = s * N * 3, gust = 0.65 + 0.35 * Math.sin(time * 2.3 + s * 1.7) + 0.25 * Math.sin(time * 7.1 + s * 0.61);
      for (let i = 0; i < N; i++) {
        const j = b + i * 3, rx = Rr[j], ry = Rr[j + 1], rz = Rr[j + 2];
        const tx = e[0] * rx + e[4] * ry + e[8] * rz + e[12], ty = e[1] * rx + e[5] * ry + e[9] * rz + e[13], tz = e[2] * rx + e[6] * ry + e[10] * rz + e[14];
        if (i === 0 || !this.init) { P[j] = Q[j] = tx; P[j + 1] = Q[j + 1] = ty; P[j + 2] = Q[j + 2] = tz; continue; }
        const j0 = j - 3, rl = sl[s * (N - 1) + i - 1];
        let px = P[j], py = P[j + 1], pz = P[j + 2];
        let vx = (px - Q[j]) * damp, vy = (py - Q[j + 1]) * damp, vz = (pz - Q[j + 2]) * damp;
        const vv = vx * vx + vy * vy + vz * vz;
        if (vv > 0.0036) { const f = 0.06 / Math.sqrt(vv); vx *= f; vy *= f; vz *= f; }
        Q[j] = px; Q[j + 1] = py; Q[j + 2] = pz;
        const ws = (0.35 + 0.65 * i / (N - 1)) * gust * dt2;
        px += vx + wind[0] * ws; py += vy + gy + wind[1] * ws; pz += vz + wind[2] * ws;
        const sx = rx - Rr[j0], sy = ry - Rr[j0 + 1], sz = rz - Rr[j0 + 2];
        const lx = P[j0] + e[0] * sx + e[4] * sy + e[8] * sz, ly = P[j0 + 1] + e[1] * sx + e[5] * sy + e[9] * sz, lz = P[j0 + 2] + e[2] * sx + e[6] * sy + e[10] * sz;
        const kb = B[i]; px += (lx - px) * kb; py += (ly - py) * kb; pz += (lz - pz) * kb;
        const k = K[i]; if (k > 0.002) { px += (tx - px) * k; py += (ty - py) * k; pz += (tz - pz) * k; }
        const dx = px - P[j0], dy = py - P[j0 + 1], dz = pz - P[j0 + 2], f = rl / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9);
        const fx = P[j0] + dx * f, fy = P[j0 + 1] + dy * f, fz = P[j0 + 2] + dz * f;
        if (i > 1) { Q[j0] += (fx - px) * 0.9; Q[j0 + 1] += (fy - py) * 0.9; Q[j0 + 2] += (fz - pz) * 0.9; }
        P[j] = fx; P[j + 1] = fy; P[j + 2] = fz;
      }
    }
    this.init = true;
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
    strands.push(new Strands(la, A.growStrands('lash', A.lashRoots(F, id * 31 + 7), F.s, 1, id * 53 + 1)));
  }
  buildBraid();
  U.uBrowQ.value.z = 0;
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
    if (a.type === 'brow') {
      // the same frame, object space to brow space, for the brow drawn on the skin under the hairs
      const f = v3 => ap(Fi, toB ? ap(toB, v3) : v3), o = f([0, 0, 0]), X = f([1, 0, 0]), Y = f([0, 1, 0]), Z = f([0, 0, 1]);
      U.uBrowM.value.set(X[0] - o[0], Y[0] - o[0], Z[0] - o[0], o[0], X[1] - o[1], Y[1] - o[1], Z[1] - o[1], o[1], X[2] - o[2], Y[2] - o[2], Z[2] - o[2], o[2], 0, 0, 0, 1);
      let sx = 0; for (let v = 0; v < nv; v++) if (wv[v] > 0) sx += pos[3 * v]; U.uBrowS.value = Math.sign(sx) || -1;
      const B = A.BROWS[S.p.browStyle] || A.BROWS.natural;
      U.uBrowP.value.set(B.w * S.p.browLen, B.h + S.p.browArch * 0.003, B.pk, B.sharp ? 1 : 0); U.uBrowQ.value.set(B.ti * S.p.browThick, B.to * S.p.browThick, 1, Math.min(1.4, 0.55 + 0.45 * S.p.browDens));
    }
    // tint the skin under the brow hairs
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
    const R = rng(a.id * 131 + 17), count = Math.round(spec.count * (a.amt ?? 1) * (a.type === 'brow' ? S.p.browThick * S.p.browLen * S.p.browDens : 1)), roots = [];
    const ba = a.type === 'brow' ? {...a, bs: S.p.browStyle, bl: S.p.browLen, bh: S.p.browArch, bt: S.p.browThick} : null;
    for (let i = 0; i < count; i++) {
      const r = R() * tot; let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
      const t = tris[lo], i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      let u = R(), w = R(); if (u + w > 1) { u = 1 - u; w = 1 - w; }
      const c0 = 1 - u - w, P = [0, 1, 2].map(k => local[3 * i0 + k] * c0 + local[3 * i1 + k] * u + local[3 * i2 + k] * w);
      let n = [0, 1, 2].map(k => nor[3 * i0 + k] * c0 + nor[3 * i1 + k] * u + nor[3 * i2 + k] * w);
      if (toB) n = rotT(b.R, n);
      if (a.type === 'brow') {
        // real brows: hairs at the head grow upward, through the body they run outward with the lower rows angled up
        // and the upper rows angled down so they meet along a ridge, and at the tail they follow the line down
        const q = ap(Fi, P), bw = A.browAt(ba, q[0]), row = Math.max(-1, Math.min(1, (q[1] - bw.cy) / Math.max(bw.th, 1e-4)));
        const ss = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }, hd = ss((bw.ax + 1) / 0.5), tl = ss((bw.ax - 0.5) / 0.4), j = (R() - 0.5) * 0.35;
        const yb = bw.sl + (bw.up - 0.42 * row) * (1 - 0.6 * tl) + j, dl = [0.55 * (1 - hd) + hd, (1 - hd) * (0.85 + 0.25 * j) + hd * yb, 0];
        roots.push({p: P, n: norm(n), f: norm(rot(F.R, norm(dl)))});
      } else roots.push({p: P, n: norm(n)});
    }
    const data = A.growStrands(a.type, roots, b.u * (L.face ? 1 : F.s / b.u), a.len ?? 1, a.id * 977 + 5);
    if (b === HV) for (let i = 0; i < data.rest.length; i += 3) { data.rest[i] += HOFF[0]; data.rest[i + 1] += HOFF[1]; data.rest[i + 2] += HOFF[2]; }
    const st = new Strands(a, data);
    if (a.type === 'brow') st.mat.uniforms.uShade.value = (spec.shade ?? 1) * S.p.browDark;
    strands.push(st);
  }
}
// ---------------- braided hair ----------------
// Her hair is pulled back close to her head into one three-strand braid. The scalp is covered by a thin shell of hair
// lying flat, its strands combed toward the braid, with a soft, uneven hairline. The braid runs down the back of her
// head, held to it and filling out as it gathers the hair, to the lower curve of the skull; from there it hangs free:
// a chain of points with gravity, wind and collisions with her head, neck, shoulders, back and arms, drawn as three
// bundles woven over and under each other and closed with a tie above a small loose tuft. Copies of her get the same.
const BRAID = {main: null, cap: null, capMat: null, path: null, hw: 0.017, tex: null, tieGeo: null, tieMat: null, hide: false};
const braidLenM = v => 0.12 + 0.68 * Math.min(1, Math.max(0, v ?? 0.55));
const braidTxt = v => Math.round(braidLenM(+v) * 100) + ' cm';
function braidTex() {
  if (BRAID.tex) return BRAID.tex;
  const W = 256, H = 64, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data, R = rng(91), col = new Float32Array(W);
  // hairs side by side across the width, each a shade of its own, with a few darker partings between locks
  for (let i = 0; i < W; i++) col[i] = (0.68 + 0.32 * R()) * (R() < 0.07 ? 0.7 : 1);
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) {
    const v = (0.5 * col[i] + 0.25 * (col[(i + W - 1) % W] + col[(i + 1) % W])) * (0.94 + 0.06 * Math.sin(y / H * TAU * 2 + i * 1.7)), k = (y * W + i) * 4;
    d[k] = d[k + 1] = d[k + 2] = Math.round(255 * v); d[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return BRAID.tex = t;
}
// the shell over the scalp: lifted off the skin by how much hair is there and streaked along the combed direction
// (worked out per pixel, so the pattern has no seam). The scalp mesh is coarse, so the hairline is drawn per pixel
// too, from the same shape as anatomy.js, its edge broken up strand by strand and softened (alpha to coverage)
function capMaterial() {
  const m = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4});
  m.alphaToCoverage = true;
  const HL = A.HAIRLINE.map(([z, y]) => `vec2(${z.toFixed(4)}, ${y.toFixed(4)})`).join(', ');
  m.onBeforeCompile = sh => {
    sh.uniforms.uStripe = {value: braidTex()};
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float cw; attribute vec3 cd; attribute vec3 hp; varying vec3 vCd; varying vec3 vHp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCd = cd; vHp = hp; transformed += normal * (0.0012 + 0.003 * cw);');
    sh.vertexShader = dqs(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uStripe; varying vec3 vCd; varying vec3 vHp;
      const vec2 HL[${A.HAIRLINE.length}] = vec2[${A.HAIRLINE.length}](${HL});
      float hairY0(float z) { if (z <= HL[0].x) return HL[0].y; for (int i = 1; i < ${A.HAIRLINE.length}; i++) if (z <= HL[i].x) return mix(HL[i - 1].y, HL[i].y, (z - HL[i - 1].x) / (HL[i].x - HL[i - 1].x)); return HL[${A.HAIRLINE.length - 1}].y; }
      float scalpW(vec3 p) {
        float y0 = hairY0(p.z), ax = abs(p.x);
        float a = smoothstep(0.052, 0.06, ax) * (1.0 - smoothstep(0.106, 0.116, p.y)) * smoothstep(-0.042, -0.03, p.z) * (1.0 - smoothstep(0.022, 0.032, p.z));
        float b = smoothstep(0.068, 0.0725, ax) * (1.0 - smoothstep(0.114, 0.122, p.y)) * smoothstep(-0.04, -0.03, p.z) * (1.0 - smoothstep(0.02, 0.03, p.z));
        return smoothstep(y0 - 0.003, y0 + 0.009, p.y) * (1.0 - max(a, b));
      }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float hAn = atan(vCd.y, vCd.x) / 6.2831853, hB = fract(hAn), hU = fwidth(hAn) <= fwidth(hB) + 1e-6 ? hAn : hB;
        float hSt = texture2D(uStripe, vec2(hU * 6.0, acos(clamp(vCd.z, -1.0, 1.0)) * 1.2)).r, hW = scalpW(vHp);
        float hA = smoothstep(0.0, 0.22, hW - 0.22 - 0.55 * (0.95 - hSt));
        if (hA < 0.02) discard;
        diffuseColor.a = hA; diffuseColor.rgb *= hSt * (0.74 + 0.26 * smoothstep(0.3, 1.0, hW));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (0.85 - hSt) * 0.8, 0.3, 1.0);')
      .replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight, diffuseColor.a);');
  };
  return m;
}
// push a point (a ball of radius r) out of her body shapes; the result is left in _bp
const _bp = [0, 0, 0];
function braidPush(px, py, pz, cols, r) {
  for (let pass = 0; pass < 2; pass++) {
    let hit = false;
    for (const c of cols) {
      const ox = px - c.bx, oy = py - c.by, oz = pz - c.bz;
      if (ox * ox + oy * oy + oz * oz > (c.bR ??= Math.sqrt(c.bR2) + 0.03) ** 2) continue;
      if (c.a) {
        const ax = c.a[0], ay = c.a[1], az = c.a[2], bx = c.b[0] - ax, by = c.b[1] - ay, bz = c.b[2] - az, R = c.r + r;
        const qx = px - ax, qy = py - ay, qz = pz - az, t = Math.min(1, Math.max(0, (qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz || 1e-9)));
        const ex = qx - bx * t, ey = qy - by * t, ez = qz - bz * t, d = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (d < R && d > 1e-9) { const g = R / d; px = ax + bx * t + ex * g; py = ay + by * t + ey * g; pz = az + bz * t + ez * g; hit = true; }
        continue;
      }
      const ie = c.ie, me = c.me, rx = c.r[0] + r, ry = c.r[1] + r, rz = c.r[2] + r;
      const ux = ie[0] * px + ie[4] * py + ie[8] * pz + ie[12] - c.c[0], uy = ie[1] * px + ie[5] * py + ie[9] * pz + ie[13] - c.c[1], uz = ie[2] * px + ie[6] * py + ie[10] * pz + ie[14] - c.c[2];
      const qx = ux / rx, qy = uy / ry, qz = uz / rz, q2 = qx * qx + qy * qy + qz * qz;
      if (q2 < 1 && q2 > 1e-12) {
        const m = 1 / Math.sqrt(q2), nx = c.c[0] + qx * m * rx, ny = c.c[1] + qy * m * ry, nz = c.c[2] + qz * m * rz;
        px = me[0] * nx + me[4] * ny + me[8] * nz + me[12]; py = me[1] * nx + me[5] * ny + me[9] * nz + me[13]; pz = me[2] * nx + me[6] * ny + me[10] * nz + me[14]; hit = true;
      }
    }
    if (!hit) break;
  }
  _bp[0] = px; _bp[1] = py; _bp[2] = pz;
}
const _bm = new THREE.Matrix4(), _bv = new THREE.Vector3(), _bY = new THREE.Vector3(0, 1, 0);
const _ring = Array.from({length: 8}, (_, j) => [Math.cos(2 * Math.PI * j / 7), Math.sin(2 * Math.PI * j / 7)]), _xyz = [['x', 0], ['y', 1], ['z', 2]];
class Braid {
  // bo: her bones; parent: what the mesh hangs in (it is drawn in that space); path: from the start of the braid down
  // to where it leaves her nape, each point in the head's frame (h) and the neck's (n), carried by the neck by w; hw: half width
  constructor(bo, parent, path, hw, color) {
    this.bo = bo; this.bone = bo.head; this.parent = parent; this.len = 0.5; this.L = -1; this.setPath(path, hw);
    const NS = this.NS = 90, RS = this.RS = 7, nv = 3 * NS * (RS + 1), idx = [];
    this.pos = new Float32Array(nv * 3); this.nor = new Float32Array(nv * 3); this.ao = new Float32Array(nv * 3); this.uv = new Float32Array(nv * 2);
    for (let k = 0; k < 3; k++) for (let i = 0; i < NS; i++) for (let j = 0; j <= RS; j++) {
      const v = (k * NS + i) * (RS + 1) + j; this.uv[2 * v] = j / RS * 2 + k * 0.37;
      if (i + 1 < NS && j < RS) { const b = v + RS + 1; idx.push(v, v + 1, b, v + 1, b + 1, b); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.ao, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2)); geo.setIndex(idx);
    for (const k of ['position', 'normal', 'color', 'uv']) geo.attributes[k].setUsage(THREE.DynamicDrawUsage);
    this.mat = new THREE.MeshStandardMaterial({color: color ?? 0x3a2a20, map: braidTex(), bumpMap: braidTex(), bumpScale: 1.5, roughness: 0.52, metalness: 0, vertexColors: true});
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    BRAID.tieGeo ??= new THREE.CylinderGeometry(1, 1, 1, 16, 1); BRAID.tieMat ??= new THREE.MeshStandardMaterial({color: 0x1b1716, roughness: 0.45});
    this.tie = new THREE.Mesh(BRAID.tieGeo, BRAID.tieMat); this.tie.castShadow = true;
    parent.add(this.mesh, this.tie);
    this.C = new Float32Array(NS * 3); this.T = new Float32Array(NS * 3); this.Wd = new Float32Array(NS * 3); this.Dd = new Float32Array(NS * 3); this.Sk = new Float32Array(NS * 3);
    this.pv = Array.from({length: 32}, () => new THREE.Vector3()); this.cl = new Float32Array(32);
  }
  setPath(path, hw) { this.path = path.map(p => ({h: new THREE.Vector3(...p.h), n: new THREE.Vector3(...p.n), w: p.w})); this.A = this.path.map(() => new THREE.Vector3()); this.hw = hw; this.init = false; }
  setLen(L) {
    this.L = L; this.n = Math.max(5, Math.min(16, Math.round(L / 0.045) + 2)); this.seg = L / (this.n - 1);
    this.P = new Float32Array(this.n * 3); this.Q = new Float32Array(this.n * 3); this.init = false;
  }
  // where the floor (or the bed she lies on) is: just under her lowest part; upside down, the last floor she stood on
  floorOf(bo, u) {
    const y = n => bo[n].matrixWorld.elements[13];
    if (this.fl === undefined || y('head') > y('pelvis') - 0.15) {
      let low = Infinity; for (const n of A.MAIN_BONES) if (bo[n]) low = Math.min(low, y(n) - (n.startsWith('foot') ? 0.065 : n === 'head' ? 0.1 : 0.05) * u);
      this.fl = low;
    }
    return this.fl;
  }
  update(dt, cols, wind, bo, color) {
    if (color) this.mat.color.copy(color);
    if (this.len !== this.L) this.setLen(this.len);
    const bw = this.bone.matrixWorld, e = bw.elements, sc = Math.hypot(e[0], e[1], e[2]), A = this.A, na = A.length;
    const nw = this.bo.neck.matrixWorld;
    for (let i = 0; i < na; i++) { const q = this.path[i]; A[i].copy(q.h).applyMatrix4(bw); if (q.w > 0) A[i].lerp(_bv.copy(q.n).applyMatrix4(nw), q.w); }
    const n = this.n, P = this.P, Q = this.Q, seg = this.seg * sc, r = this.hw * sc * 0.8, root = A[na - 1], fl = this.floorOf(bo, SK.pelvis.u * sc) + r;
    let dx = root.x - A[na - 2].x, dy = root.y - A[na - 2].y, dz = root.z - A[na - 2].z; const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    if (!this.init) {
      const ix = dx * 0.5, iy = dy * 0.5 - 1, iz = dz * 0.5, il = Math.hypot(ix, iy, iz);
      for (let i = 0; i < n; i++) { P[3 * i] = root.x + ix / il * seg * i; P[3 * i + 1] = root.y + iy / il * seg * i; P[3 * i + 2] = root.z + iz / il * seg * i; }
      Q.set(P); this.init = true; this.acc = 0; this.hp = null;
    }
    // carried along with her, as the air around her moves with her: walking gives a natural swing, not a gale
    if (this.hp) {
      const mx = e[12] - this.hp[0], my = e[13] - this.hp[1], mz = e[14] - this.hp[2], far = mx * mx + my * my + mz * mz > 0.09, kx = far ? 1 : 0.85, ky = far ? 1 : 0.75;
      for (let j = 3; j < 3 * n; j += 3) { P[j] += mx * kx; P[j + 1] += my * ky; P[j + 2] += mz * kx; Q[j] += mx * kx; Q[j + 1] += my * ky; Q[j + 2] += mz * kx; }
    }
    this.hp = [e[12], e[13], e[14]];
    P[0] = Q[0] = root.x; P[1] = Q[1] = root.y; P[2] = Q[2] = root.z;
    const h = 1 / 90, g = -9.8 * G.grav * h * h;
    this.acc += dt; let steps = 0;
    while (this.acc >= h && steps < 3) {
      for (let i = 1; i < n; i++) {
        const j = 3 * i, ws = (0.7 + 0.3 * Math.sin(time * 2.1 + i * 0.7)) * 0.3 * (i / (n - 1)) * h * h;
        let vx = (P[j] - Q[j]) * 0.985, vy = (P[j + 1] - Q[j + 1]) * 0.985, vz = (P[j + 2] - Q[j + 2]) * 0.985;
        const vv = vx * vx + vy * vy + vz * vz; if (vv > 0.0036) { const f = 0.06 / Math.sqrt(vv); vx *= f; vy *= f; vz *= f; }
        Q[j] = P[j]; Q[j + 1] = P[j + 1]; Q[j + 2] = P[j + 2];
        P[j] += vx + wind[0] * ws; P[j + 1] += vy + g + wind[1] * ws; P[j + 2] += vz + wind[2] * ws;
      }
      for (let i = 1; i < n; i++) {
        const j = 3 * i, j0 = j - 3;
        // a braid is springy: each point leans toward the straight line through the two before it, firmest at her head
        const ax = i === 1 ? A[na - 2].x : P[j0 - 3], ay = i === 1 ? A[na - 2].y : P[j0 - 2], az = i === 1 ? A[na - 2].z : P[j0 - 1];
        const ux = P[j0] - ax, uy = P[j0 + 1] - ay, uz = P[j0 + 2] - az, ul = Math.hypot(ux, uy, uz) || 1, kb = i === 1 ? 0.25 : 0.03 + 0.06 * (1 - i / n);
        let px = P[j] + (P[j0] + ux / ul * seg - P[j]) * kb, py = P[j + 1] + (P[j0 + 1] + uy / ul * seg - P[j + 1]) * kb, pz = P[j + 2] + (P[j0 + 2] + uz / ul * seg - P[j + 2]) * kb;
        // its length (follow the leader; the leader takes back part of the correction as velocity)
        const ex = px - P[j0], ey = py - P[j0 + 1], ez = pz - P[j0 + 2], f = seg / (Math.hypot(ex, ey, ez) || 1e-9);
        const fx = P[j0] + ex * f, fy = P[j0 + 1] + ey * f, fz = P[j0 + 2] + ez * f;
        if (i > 1) { Q[j0] += (fx - px) * 0.9; Q[j0 + 1] += (fy - py) * 0.9; Q[j0 + 2] += (fz - pz) * 0.9; }
        // her body, then the floor or whatever she lies on; a push adds no speed, and it slides with some friction
        braidPush(fx, fy, fz, cols, r); px = _bp[0]; py = Math.max(fl, _bp[1]); pz = _bp[2];
        if (px !== fx || py !== fy || pz !== fz) { const kx = px - fx, ky = py - fy, kz = pz - fz; Q[j] += kx + (px - kx - Q[j]) * 0.3; Q[j + 1] += ky + (py - ky - Q[j + 1]) * 0.3; Q[j + 2] += kz + (pz - kz - Q[j + 2]) * 0.3; }
        P[j] = px; P[j + 1] = py; P[j + 2] = pz;
      }
      this.acc -= h; steps++;
    }
    if (this.acc > h) this.acc = 0;
    this.draw();
  }
  draw() {
    const NS = this.NS, RS = this.RS, A = this.A, na = A.length, n = this.n, P = this.P, pv = this.pv, cl = this.cl, hw = this.hw;
    // the centre line through the points on her head and the hanging chain, in the space the mesh is drawn in
    _bm.copy(this.parent.matrixWorld).invert();
    let m = 0;
    for (let i = 0; i < na; i++) pv[m++].copy(A[i]).applyMatrix4(_bm);
    for (let i = 1; i < n; i++) pv[m++].set(P[3 * i], P[3 * i + 1], P[3 * i + 2]).applyMatrix4(_bm);
    cl[0] = 0; for (let i = 1; i < m; i++) cl[i] = cl[i - 1] + pv[i].distanceTo(pv[i - 1]);
    const Lt = cl[m - 1], La = cl[na - 1], C = this.C, T = this.T, Wd = this.Wd, Dd = this.Dd;
    // even steps along it, on a smooth (Catmull-Rom) curve
    for (let i = 0, k = 0; i < NS; i++) {
      const s = Lt * i / (NS - 1); while (k < m - 2 && cl[k + 1] < s) k++;
      const t = Math.min(1, Math.max(0, (s - cl[k]) / Math.max(1e-6, cl[k + 1] - cl[k]))), t2 = t * t, t3 = t2 * t;
      const p0 = pv[Math.max(0, k - 1)], p1 = pv[k], p2 = pv[k + 1], p3 = pv[Math.min(m - 1, k + 2)];
      for (const [c, o] of _xyz) C[3 * i + o] = 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t3);
    }
    // a frame carried along the curve (parallel transport), starting level with her head, so the braid lies flat on her back
    _bv.set(this.bone.matrixWorld.elements[0], this.bone.matrixWorld.elements[1], this.bone.matrixWorld.elements[2]).transformDirection(_bm);
    let wx = _bv.x, wy = _bv.y, wz = _bv.z;
    for (let i = 0; i < NS; i++) {
      const a = Math.max(0, i - 1), b = Math.min(NS - 1, i + 1);
      let tx = C[3 * b] - C[3 * a], ty = C[3 * b + 1] - C[3 * a + 1], tz = C[3 * b + 2] - C[3 * a + 2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const dw = wx * tx + wy * ty + wz * tz; wx -= tx * dw; wy -= ty * dw; wz -= tz * dw; const wl = Math.hypot(wx, wy, wz) || 1; wx /= wl; wy /= wl; wz /= wl;
      T[3 * i] = tx; T[3 * i + 1] = ty; T[3 * i + 2] = tz; Wd[3 * i] = wx; Wd[3 * i + 1] = wy; Wd[3 * i + 2] = wz;
      Dd[3 * i] = ty * wz - tz * wy; Dd[3 * i + 1] = tz * wx - tx * wz; Dd[3 * i + 2] = tx * wy - ty * wx;
    }
    const pitch = 5.2 * hw, tuft = Math.min(0.055, 0.22 * Math.max(0.02, Lt - La)), sT = Lt - tuft, wT = 0.78, sm = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    const pos = this.pos, nor = this.nor, ao = this.ao, uv = this.uv, Sk = this.Sk;
    for (let k = 0; k < 3; k++) {
      // the centre of this strand all the way down: it crosses over and under the other two (a figure of eight
      // across the braid), gathers in at the tie and then splays a little into the tuft
      for (let i = 0; i < NS; i++) {
        const s = Lt * i / (NS - 1); let o1, o2;
        if (s <= sT) {
          const wf = s < La ? 0.42 + 0.58 * sm(s / La) : 1 - (1 - wT) * (s - La) / Math.max(1e-3, sT - La), ga = 1 - 0.55 * sm((s - sT + 0.4 * pitch) / (0.4 * pitch)), ph = TAU * s / pitch + TAU * k / 3;
          o1 = 0.62 * hw * wf * ga * Math.sin(ph); o2 = 0.3 * hw * wf * ga * Math.sin(2 * ph);
        } else {
          const t = (s - sT) / tuft, ph = TAU * sT / pitch + TAU * k / 3;
          o1 = (0.62 * 0.45 * hw * wT + 0.35 * hw * t) * Math.sin(ph); o2 = (0.3 * 0.45 * hw * wT + 0.15 * hw * t) * Math.sin(2 * ph);
        }
        for (let c = 0; c < 3; c++) Sk[3 * i + c] = C[3 * i + c] + Wd[3 * i + c] * o1 + Dd[3 * i + c] * o2;
      }
      for (let i = 0; i < NS; i++) {
        const s = Lt * i / (NS - 1), a = Math.max(0, i - 1), b = Math.min(NS - 1, i + 1);
        const rt = s <= sT ? 0.47 * hw * (s < La ? 0.42 + 0.58 * sm(s / La) : 1 - (1 - wT) * (s - La) / Math.max(1e-3, sT - La))
          : 0.47 * hw * wT * Math.pow(Math.max(0, 1 - (s - sT) / tuft), 0.8) * (1 + 0.35 * Math.sin(Math.PI * Math.min(1, (s - sT) / tuft * 1.6)));
        let tx = Sk[3 * b] - Sk[3 * a], ty = Sk[3 * b + 1] - Sk[3 * a + 1], tz = Sk[3 * b + 2] - Sk[3 * a + 2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        let wx2 = Wd[3 * i], wy2 = Wd[3 * i + 1], wz2 = Wd[3 * i + 2]; const dw = wx2 * tx + wy2 * ty + wz2 * tz; wx2 -= tx * dw; wy2 -= ty * dw; wz2 -= tz * dw;
        const wl = Math.hypot(wx2, wy2, wz2) || 1; wx2 /= wl; wy2 /= wl; wz2 /= wl;
        const dx2 = ty * wz2 - tz * wy2, dy2 = tz * wx2 - tx * wz2, dz2 = tx * wy2 - ty * wx2;
        // shade where the strand turns in toward the others (they hide each other's light)
        let qx = Sk[3 * i] - C[3 * i], qy = Sk[3 * i + 1] - C[3 * i + 1], qz = Sk[3 * i + 2] - C[3 * i + 2]; const ql = Math.hypot(qx, qy, qz);
        if (ql > 1e-6) { qx /= ql; qy /= ql; qz /= ql; } else { qx = Dd[3 * i]; qy = Dd[3 * i + 1]; qz = Dd[3 * i + 2]; }
        for (let j = 0; j <= RS; j++) {
          const [cj, sj] = _ring[j], v = (k * NS + i) * (RS + 1) + j, o = 3 * v;
          const nx = cj * wx2 + sj * dx2, ny = cj * wy2 + sj * dy2, nz = cj * wz2 + sj * dz2;
          pos[o] = Sk[3 * i] + nx * rt; pos[o + 1] = Sk[3 * i + 1] + ny * rt; pos[o + 2] = Sk[3 * i + 2] + nz * rt;
          nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
          const sh = 0.6 + 0.4 * Math.min(1, Math.max(0, 0.55 + 0.65 * (nx * qx + ny * qy + nz * qz)));
          ao[o] = ao[o + 1] = ao[o + 2] = sh; uv[2 * v + 1] = s / 0.05;
        }
      }
    }
    const G2 = this.mesh.geometry.attributes; G2.position.needsUpdate = G2.normal.needsUpdate = G2.color.needsUpdate = G2.uv.needsUpdate = true;
    // the tie, round the gathered strands
    const iT = Math.min(NS - 1, Math.round(sT / Lt * (NS - 1))), rT = 0.62 * hw;
    this.tie.position.set(C[3 * iT], C[3 * iT + 1], C[3 * iT + 2]); this.tie.quaternion.setFromUnitVectors(_bY, _bv.set(T[3 * iT], T[3 * iT + 1], T[3 * iT + 2]));
    this.tie.scale.set(rT, 0.009, rT);
  }
  dispose() { this.parent.remove(this.mesh, this.tie); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
// her scalp shell and braid, fitted to her head: the profile of the back of her skull along the middle gives the
// braid's path, and every scalp vertex gets how much hair covers it and its direction from the skull's centre
function buildBraid() {
  const ce = cache.body;
  if (!ce || !act.head || !bonesObj.head) { if (BRAID.cap) BRAID.cap.visible = false; if (BRAID.main) BRAID.main.mesh.visible = BRAID.main.tie.visible = false; return; }
  const pos = ce.m.pos, nv = pos.length / 3, dom = ce.info.dom, hi = A.BONES.indexOf('head'), ni = A.BONES.indexOf('neck'), Bi = inv(boneX(HV)), u = HV.u;
  const c = HCOLL ? HCOLL[0].c : mul(A.HEAD_COLL[0].c, u), T0 = 0.5, T1 = 2.75, NB = 80, rb = new Float32Array(NB), rv = new Int32Array(NB).fill(-1);
  const cw = new Float32Array(nv), cd = new Float32Array(nv * 3), hp = new Float32Array(nv * 3), pad = new Uint8Array(nv), th0 = 0.72, th1 = 2.4, thp = (th0 + th1) / 2;
  // the point the combed strands run to (mid-braid); the seam of their pattern runs from it down under the braid
  const ax = [0, Math.cos(thp), -Math.sin(thp)], e1 = [0, Math.sin(thp), Math.cos(thp)], e2 = [1, 0, 0];
  for (let v = 0; v < nv; v++) {
    if (dom[v] !== hi && dom[v] !== ni) continue;
    const p = ap(Bi, [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]]), d = norm(sub(p, c)), q = mul(p, 1 / u);
    cw[v] = A.scalpW(q); pad[v] = A.scalpW(q, 0.012) > 0 ? 1 : 0; hp.set(q, 3 * v); cd[3 * v] = dot(d, e1); cd[3 * v + 1] = dot(d, e2); cd[3 * v + 2] = dot(d, ax);
    if (Math.abs(p[0]) < 0.012 * u) {
      const dy = p[1] - c[1], dz = p[2] - c[2], th = Math.atan2(-dz, dy);
      if (th >= T0 && th < T1) { const b = Math.floor((th - T0) / (T1 - T0) * NB), r = Math.hypot(dy, dz); if (r > rb[b]) { rb[b] = r; rv[b] = v; } }
    }
  }
  for (let i = 0; i < NB; i++) if (!rb[i]) { let a = i - 1, b = i + 1; while (a >= 0 && !rb[a]) a--; while (b < NB && !rb[b]) b++; rb[i] = a >= 0 && b < NB ? (rb[a] + rb[b]) / 2 : a >= 0 ? rb[a] : b < NB ? rb[b] : 0.09 * u; }
  const rs = rb.map((x, i) => (rb[Math.max(0, i - 1)] + 2 * x + rb[Math.min(NB - 1, i + 1)]) / 4);
  const R = th => { const f = Math.min(NB - 1.001, Math.max(0, (th - T0) / (T1 - T0) * NB - 0.5)), i = Math.floor(f); return rs[i] + (rs[i + 1] - rs[i]) * (f - i); };
  // the path, 2 mm of shell plus half the braid off the skin; low on the nape the neck carries it as it does the skin there
  const hw = 0.017 * u, path = [], BX = boneX(HV), iH = restInv('head'), iN = restInv('neck'), si = ce.geo.attributes.skinIndex.array, sw = ce.geo.attributes.skinWeight.array, v3 = new THREE.Vector3();
  for (let k = 0; k < 11; k++) {
    const t = k / 10, th = th0 + (th1 - th0) * t, r = R(th) + 0.0035 + 0.5 * hw * (0.42 + 0.58 * t * t * (3 - 2 * t));
    const q = ap(BX, [0, c[1] + r * Math.cos(th), c[2] - r * Math.sin(th)]);
    const b0 = Math.min(NB - 1, Math.max(0, Math.floor((th - T0) / (T1 - T0) * NB))); let vv = -1;
    for (let o = 0; o < NB && vv < 0; o++) vv = b0 + o < NB && rv[b0 + o] >= 0 ? rv[b0 + o] : b0 - o >= 0 && rv[b0 - o] >= 0 ? rv[b0 - o] : -1;
    let wh = 0, wn = 0;
    if (vv >= 0) for (let j = 0; j < 4; j++) { const bi = si[4 * vv + j]; if (bi === hi) wh += sw[4 * vv + j]; else if (bi === ni) wn += sw[4 * vv + j]; }
    path.push({h: v3.fromArray(q).applyMatrix4(iH).toArray(), n: v3.fromArray(q).applyMatrix4(iN).toArray(), w: wh + wn > 0 ? wn / (wh + wn) : 0});
  }
  // the skin under the shell takes on the hair colour, so no scalp shows at its broken edge
  ce.hairW ??= new Float32Array(nv);
  for (let v = 0; v < nv; v++) ce.hairW[v] = Math.max(ce.hairW[v], cw[v]);
  if (SUB.geo) SUB.ver.position = -1;
  const idx = ce.m.idx;
  if (!BRAID.cap) {
    const g = new THREE.BufferGeometry(), src = ce.geo;
    for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) g.setAttribute(k, src.attributes[k]);
    g.setAttribute('cw', new THREE.BufferAttribute(new Float32Array(nv), 1)); g.setAttribute('cd', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); g.setAttribute('hp', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx.length), 1));
    BRAID.capMat = capMaterial();
    const cap = BRAID.cap = new THREE.SkinnedMesh(g, BRAID.capMat); cap.frustumCulled = false; cap.receiveShadow = true;
    hairRoot.add(cap); cap.bind(skel, new THREE.Matrix4());
  }
  const g = BRAID.cap.geometry, I = g.index.array; let m = 0;
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], d = idx[t + 2]; if (pad[a] || pad[b] || pad[d]) { I[m++] = a; I[m++] = b; I[m++] = d; } }
  g.setDrawRange(0, m); g.index.needsUpdate = true;
  g.attributes.cw.array.set(cw); g.attributes.cw.needsUpdate = true; g.attributes.cd.array.set(cd); g.attributes.cd.needsUpdate = true; g.attributes.hp.array.set(hp); g.attributes.hp.needsUpdate = true;
  BRAID.path = path; BRAID.hw = hw; BRAID.cap.visible = true;
  if (BRAID.main) BRAID.main.setPath(path, hw); else BRAID.main = new Braid(bonesObj, hairRoot, path, hw);
  BRAID.main.mesh.visible = BRAID.main.tie.visible = true;
}
// ---------------- body colliders (for the braid) ----------------
// Limb, neck, shoulder and torso sizes measured from her mesh, rebuilt whenever her shape changes.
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
  { // the back of her neck (the braid lies against it): how far the skin there is from the neck's axis
    const a = SK.neck.t, b = SK.head.t, d = sub(b, a), dd = dot(d, d), ni = A.BONES.indexOf('neck'), bk = rot(SK.neck.R, [0, 0, -1]), rs = [];
    for (let v = 0; v < nb; v++) {
      if (dom[v] !== ni) continue;
      const q = sub([pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]], a), t = dot(q, d) / dd, e = sub(q, mul(d, t));
      if (t > 0.2 && t < 0.95 && dot(e, bk) > 0.7 * len(e)) rs.push(len(e));
    }
    rs.sort((x, y) => x - y); LIMB_R.neck = rs.length ? rs[Math.floor(rs.length * 0.8)] : 0.05;
  }
  // the braid rests on her real shoulders and bust: a capsule along each shoulder top (neck base to shoulder joint) with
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
  // and lies on her back, waist and hips instead of sinking into them
  const abI = A.BONES.indexOf('abdomen'), pvI = A.BONES.indexOf('pelvis');
  HAIR_ELL = [ellAround('breast_L', v => brW[v] > 0.5 && pos[3 * v] > 0, 1.06), ellAround('breast_R', v => brW[v] > 0.5 && pos[3 * v] < 0, 1.06),
    ellAround('abdomen', v => dom[v] === abI, 1.04), ellAround('pelvis', v => dom[v] === pvI && brW[v] < 0.5, 1.03)].filter(Boolean);
  if (SNAKE.on) snakeMeasure(); else SNAKE.sec = null;
}
let HAIR_ELL = [];
const SH_LOCAL = {};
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
// her body as simple shapes for the braid to rest on and fall around (for her own bones, or a copy's)
function hairColliders(bo = bonesObj) {
  const out = [];
  const addC = (bn, list, u) => {
    if (!act[bn] || !bo[bn]) return;
    const m = bo[bn].matrixWorld, me = m.elements, ie = new THREE.Matrix4().copy(m).invert().elements;
    for (const c of list) out.push({me, ie, c: mul(c.c, u), r: mul(c.r, u * 1.04)});
  };
  addC('head', (HCOLL || A.HEAD_COLL.map(c => ({c: mul(c.c, HV.u), r: mul(c.r, HV.u)}))).map(c => ({c: add(c.c, HOFF), r: c.r})), 1);
  addC('chest', A.chestColl({shoulders: 1 + 0.12 * (S.p.shoulders ?? 0)}), SK.chest.u);
  const wp = n => { const m = bo[n].matrixWorld.elements; return [m[12], m[13], m[14]]; }, u = SK.pelvis.u;
  if (LIMB_R.neck && act.neck && bo.neck) out.push({a: wp('neck'), b: wp('head'), r: LIMB_R.neck});
  // over the shoulders and arms instead of through them (the shoulder line starts out from the neck: at the neck
  // itself its round end would stand off her back)
  for (const sd of ['L', 'R']) {
    const r = LIMB_R['shoulder_' + sd]; if (!r || !act['upperArm_' + sd] || !SH_LOCAL[sd]) continue;
    const cm = bo.chest.matrixWorld, a = SH_LOCAL[sd][0].clone().lerp(SH_LOCAL[sd][1], 0.4).applyMatrix4(cm), b = SH_LOCAL[sd][1].clone().applyMatrix4(cm);
    out.push({a: a.toArray(), b: b.toArray(), r: r + 0.005});
  }
  for (const sd of ['L', 'R']) {
    if (!act['upperArm_' + sd]) continue;
    out.push({a: wp('upperArm_' + sd), b: wp('forearm_' + sd), r: 0.045 * u});
    out.push({a: wp('forearm_' + sd), b: wp('hand_' + sd), r: 0.034 * u});
  }
  for (const el of HAIR_ELL) {
    const b = bo[el.bone]; if (!b) continue;
    out.push({me: b.matrixWorld.elements, ie: new THREE.Matrix4().copy(b.matrixWorld).invert().elements, c: el.c, r: el.r});
  }
  return hairBounds(out);
}

function paint() {
  const sk = new THREE.Color(S.p.skin), hr = new THREE.Color(S.p.hair);
  matSk.color.copy(sk); matRg.color.copy(sk); matHF.color.copy(sk); U.uCloth.value.set(S.p.cloth); U.uC1.value.set(S.p.topCol); U.uC2.value.set(S.p.botCol);
  U.uWear.value.set(A.wearId('base', S.p.base), A.wearId('top', S.p.top), A.wearId('bottom', S.p.bottom));
  U.uKeep.value = S.p.baseUnder === 'show' ? 1 : 0; applySkin(); applyMakeup();
  U.uBrowC.value.set(S.p.hair).multiplyScalar(Math.max(0.15, 0.95 - 0.35 * (S.p.browDark - 1)));
  const rr = [0.6 * hr.r / Math.max(sk.r, 1e-3), 0.6 * hr.g / Math.max(sk.g, 1e-3), 0.6 * hr.b / Math.max(sk.b, 1e-3)].map(v => Math.min(v, 4));
  for (const g in cache) {
    const ce = cache[g], col = ce.geo.attributes.color.array, t = ce.info.tint, hw = ce.hairW, n = col.length / 3;
    for (let v = 0; v < n; v++) {
      const w = hw ? hw[v] : 0;
      for (let k = 0; k < 3; k++) col[3 * v + k] = t[3 * v + k] * (1 - w) + rr[k] * w;
    }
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
// a pose made of weighted parts: each part's bone angles scaled by its weight and summed, plus a common base
function mixPose(br, parts, base = {}) {
  const r = {}; for (const n in base) r[n] = base[n].slice();
  for (const [w, P] of parts) { if (w < 1e-4) continue; for (const n in P.r) { const a = r[n] ??= [0, 0, 0], v = P.r[n]; a[0] += v[0] * w; a[1] += v[1] * w; a[2] += v[2] * w; } }
  return {br, off: [0, 0, 0], r};
}
// ---- dressing, the bath seat and their poses
const NAILY = 0.0;
const DRESS_T = {dtowelon: 4.2, dtoweloff: 3.8, drobeon: 6, drobeoff: 5, dturbanon: 5, dturbanoff: 4.2, dmaskon: 6, dmaskoff: 4, twirl: 1.8};
const dressP = m => Math.min(1, Math.max(0, (time - (MSTART[m] ?? 0)) / DRESS_T[m]));
// a pose from a standing motion moved into the bath: sitting up in the water, legs bent, the arms kept
const BSEAT = {chest: [0.22, 0, 0], neck: [0.05, 0, 0], thigh_L: [-1.65, 0, 0.06], shin_L: [1.4, 0, 0], foot_L: [0.8, 0, 0], thigh_R: [-1.55, 0, -0.04], shin_R: [1.22, 0, 0], foot_R: [0.88, 0, 0]};
function bathSeat(p) {
  for (const n of ['pelvis', 'abdomen', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R']) delete p.r[n];
  for (const n in BSEAT) { const a = p.r[n] ??= [0, 0, 0]; if (n === 'chest' || n === 'neck') { a[0] += BSEAT[n][0]; } else p.r[n] = BSEAT[n].slice(); }
  p.gnd = 1; p.flr = 1; p.tilt = -0.5; p.air = 0; p.yaw = 0; p.off = [0, 0, 0]; return p;
}
function towelPose(p) {
  // the towel held open behind her, wrapped round to the front, then tucked in at her chest
  const out = kf(p, [[0, 0], [0.1, 1], [0.3, 1], [0.6, 0]]), front = kf(p, [[0.3, 0], [0.6, 1], [0.72, 1], [0.86, 0]]), tuck = kf(p, [[0.7, 0], [0.82, 1], [0.95, 1], [1, 0.4]]);
  return mixPose(Math.sin(time * TAU / 4), [
    [out, {r: {head: [0.12, 0, 0], upperArm_L: [0.4, 0, 1.15], forearm_L: [-0.3, 0, 0], upperArm_R: [0.4, 0, -1.15], forearm_R: [-0.3, 0, 0]}}],
    [front, {r: {chest: [0.05, 0, 0], head: [0.3, 0, 0], upperArm_L: [-0.85, 0, -0.3], forearm_L: [-0.95, 0, 0], upperArm_R: [-0.85, 0, 0.3], forearm_R: [-0.95, 0, 0]}}],
    [tuck, {r: {head: [0.35, 0, 0], upperArm_R: [-0.7, 0, 0.32], forearm_R: [-2.0, 0, 0], hand_R: [0.3, 0, 0], upperArm_L: [-0.2, 0, 0.15], forearm_L: [-0.9, 0, 0]}}]]);
}
function robePose(p) {
  // right arm back into its sleeve, then the left, the robe drawn closed at her chest, the belt tied at her waist
  const a1 = kf(p, [[0, 0], [0.08, 1], [0.3, 1], [0.38, 0]]), a2 = kf(p, [[0.3, 0], [0.38, 1], [0.6, 1], [0.68, 0]]), a3 = kf(p, [[0.6, 0], [0.68, 1], [0.78, 1], [0.84, 0]]), a4 = kf(p, [[0.8, 0], [0.88, 1], [0.97, 1], [1, 0.3]]), ti = Math.sin(time * 10);
  return mixPose(Math.sin(time * TAU / 4), [
    [a1, {r: {chest: [0, 0.25, 0], head: [0.2, 0.35, 0], upperArm_R: [0.6, 0, -0.45], forearm_R: [-0.15, 0, 0], upperArm_L: [-0.75, 0, -0.2], forearm_L: [-1.7, 0, 0]}}],
    [a2, {r: {chest: [0, -0.25, 0], head: [0.2, -0.35, 0], upperArm_L: [0.6, 0, 0.45], forearm_L: [-0.15, 0, 0], upperArm_R: [-0.75, 0, 0.2], forearm_R: [-1.7, 0, 0]}}],
    [a3, {r: {head: [0.3, 0, 0], upperArm_L: [-0.45, 0, -0.12], forearm_L: [-2.1, 0, 0], upperArm_R: [-0.45, 0, 0.12], forearm_R: [-2.1, 0, 0]}}],
    [a4, {r: {head: [0.4, 0, 0], upperArm_L: [-0.35, 0, -0.08], forearm_L: [-1.35 + 0.12 * ti, 0, 0], upperArm_R: [-0.35, 0, 0.08], forearm_R: [-1.35 - 0.12 * ti, 0, 0]}}]]);
}
function turbanPose(p, t) {
  // bent forward with her hair hanging, the towel twisted round it, then up with the twist tucked in at the back
  const b = kf(p, [[0, 0], [0.15, 1], [0.55, 1], [0.7, 0]]), u = kf(p, [[0.55, 0], [0.7, 1], [0.86, 1], [1, 0]]), tw = 0.15 * Math.sin(t * 8);
  return mixPose(Math.sin(t * TAU / 4), [
    [b, {r: {pelvis: [0.65, 0, 0], abdomen: [0.25, 0, 0], chest: [0.25, 0, 0], neck: [0.3, 0, 0], head: [0.35, 0, 0], thigh_L: [-0.1, 0, 0.05], thigh_R: [-0.1, 0, -0.05], shin_L: [0.2, 0, 0], shin_R: [0.2, 0, 0],
      upperArm_L: [-2.0, 0, 0.45], forearm_L: [-1.6 + tw, 0, 0], upperArm_R: [-2.0, 0, -0.45], forearm_R: [-1.6 - tw, 0, 0]}}],
    [u, {r: {head: [-0.1, 0, 0], upperArm_L: [-2.35, 0, 0.6], forearm_L: [-1.9, 0, 0], upperArm_R: [-2.35, 0, -0.6], forearm_R: [-1.9, 0, 0]}}]]);
}
// a value through keyframes [[time, value], ...], eased between keys
const pT = (k, t) => t - (MSTART[k] ?? t);
function kf(x, K) {
  if (x <= K[0][0]) return K[0][1];
  // A monotone cubic through the keys (Fritsch-Butland tangents): the speed carries smoothly through each key
  // instead of stopping dead at every one, and it never overshoots a key, so a pose reads the same, only fluid.
  const n = K.length - 1;
  for (let i = 1; i <= n; i++) if (x <= K[i][0]) {
    const [a, va] = K[i - 1], [b, vb] = K[i], h = b - a || 1, f = (x - a) / h;
    const tan = j => {
      if (j <= 0 || j >= n) return 0;
      const d0 = (K[j][1] - K[j - 1][1]) / (K[j][0] - K[j - 1][0] || 1), d1 = (K[j + 1][1] - K[j][1]) / (K[j + 1][0] - K[j][0] || 1);
      return d0 * d1 <= 0 ? 0 : 2 / (1 / d0 + 1 / d1);
    };
    const m0 = tan(i - 1) * h, m1 = tan(i) * h, f2 = f * f, f3 = f2 * f;
    return (2 * f3 - 3 * f2 + 1) * va + (f3 - 2 * f2 + f) * m0 + (-2 * f3 + 3 * f2) * vb + (f3 - f2) * m1;
  }
  return K[n][1];
}
// ---- yoga. Each pose is a set of joint angles (YOGA), held with slow, deep breaths: the ribs widen and the spine
// lengthens on the in-breath. Every yoga move rests on the floor by its lowest point, so the flow can pass from
// standing down to the mat and back up without a jump. A flow eases from one pose to the next.
const YOGA = {
  prayer: {r: {upperArm_L: [-0.55, 0, 0.1], upperArm_R: [-0.55, 0, -0.1], forearm_L: [-1.6, -1.45, 0], forearm_R: [-1.6, 1.45, 0], hand_L: [0, 0, 1.3], hand_R: [0, 0, -1.3]}},
  armsup: {r: {chest: [-0.06, 0, 0], neck: [-0.08, 0, 0], head: [-0.15, 0, 0], upperArm_L: [-2.95, 0, 0.08], upperArm_R: [-2.95, 0, -0.08], forearm_L: [-0.05, 0, 0], forearm_R: [-0.05, 0, 0]}},
  fold: {r: {pelvis: [1.55, 0, 0], abdomen: [0.3, 0, 0], chest: [0.25, 0, 0], neck: [0.1, 0, 0], head: [0.1, 0, 0], thigh_L: [-1.55, 0, 0.03], thigh_R: [-1.55, 0, -0.03],
    upperArm_L: [-2.1, 0, 0.12], upperArm_R: [-2.1, 0, -0.12], forearm_L: [-0.1, 0, 0], forearm_R: [-0.1, 0, 0]}},
  // hands under the shoulders, the body one straight line down to the toes
  plank: {r: {pelvis: [1.3, 0, 0], neck: [-0.15, 0, 0], head: [-0.15, 0, 0], upperArm_L: [-1.3, 0, 0.1], upperArm_R: [-1.3, 0, -0.1], hand_L: [-1.3, 0, 0], hand_R: [-1.3, 0, 0], foot_L: [-0.3, 0, 0], foot_R: [-0.3, 0, 0]}},
  cobra: {r: {pelvis: [1.57, 0, 0], abdomen: [-0.45, 0, 0], chest: [-0.5, 0, 0], neck: [-0.2, 0, 0], head: [-0.2, 0, 0], upperArm_L: [0.1, 0, 0.25], upperArm_R: [0.1, 0, -0.25],
    forearm_L: [-1.3, 0, 0], forearm_R: [-1.3, 0, 0], hand_L: [-1.0, 0, 0], hand_R: [-1.0, 0, 0], foot_L: [1.3, 0, 0], foot_R: [1.3, 0, 0]}},
  // hips high, heels reaching for the floor, arms in one line with the back
  dog: {r: {pelvis: [2.45, 0, 0], abdomen: [0.05, 0, 0], head: [0.1, 0, 0], thigh_L: [-1.75, 0, 0.04], thigh_R: [-1.75, 0, -0.04], foot_L: [-0.7, 0, 0], foot_R: [-0.7, 0, 0],
    upperArm_L: [-2.95, 0, 0.12], upperArm_R: [-2.95, 0, -0.12], hand_L: [-0.8, 0, 0], hand_R: [-0.8, 0, 0]}},
  chair: {r: {pelvis: [0.45, 0, 0], abdomen: [0.05, 0, 0], head: [-0.15, 0, 0], thigh_L: [-1.4, 0, 0.03], thigh_R: [-1.4, 0, -0.03], shin_L: [1.25, 0, 0], shin_R: [1.25, 0, 0], foot_L: [-0.3, 0, 0], foot_R: [-0.3, 0, 0],
    upperArm_L: [-2.6, 0, 0.1], upperArm_R: [-2.6, 0, -0.1]}},
  // the right foot pressed to the inside of the left thigh, knee out to the side, palms together overhead
  tree: {r: {thigh_R: [-0.9, -1.6, 0], shin_R: [2.4, 0, 0], foot_R: [0.6, 0, 0], thigh_L: [0, 0, -0.04], head: [-0.05, 0, 0],
    upperArm_L: [-2.95, 0, -0.3], upperArm_R: [-2.95, 0, 0.3], forearm_L: [-0.15, 0, -0.4], forearm_R: [-0.15, 0, 0.4]}},
  warrior1: {r: {pelvis: [0.05, 0, 0], chest: [-0.12, 0, 0], head: [-0.2, 0, 0], thigh_L: [-1.15, 0, 0.05], shin_L: [1.0, 0, 0], foot_L: [-0.1, 0, 0], thigh_R: [0.75, 0, -0.05], shin_R: [0.05, 0, 0], foot_R: [-0.6, 0, 0],
    upperArm_L: [-2.95, 0, 0.1], upperArm_R: [-2.95, 0, -0.1]}},
  // legs wide, the left knee bent out over the left foot, arms stretched out level, looking past the left hand
  warrior2: {r: {thigh_L: [-1.2, 1.45, 0], shin_L: [1.0, 0, 0], foot_L: [0, 0, 0], thigh_R: [0, 0, -0.8], foot_R: [0, 0, 0.8], head: [0, 0.9, 0],
    upperArm_L: [0, 0, 1.15], upperArm_R: [0, 0, -1.15], forearm_L: [-0.05, 0, 0], forearm_R: [-0.05, 0, 0]}},
  child: {r: {pelvis: [1.35, 0, 0], abdomen: [0.25, 0, 0], chest: [0.2, 0, 0], neck: [0.1, 0, 0], thigh_L: [-2.75, 0, 0.18], thigh_R: [-2.75, 0, -0.18], shin_L: [2.85, 0, 0], shin_R: [2.85, 0, 0], foot_L: [1.0, 0, 0], foot_R: [1.0, 0, 0],
    upperArm_L: [-2.9, 0, 0.1], upperArm_R: [-2.9, 0, -0.1]}},
  table: {r: {pelvis: [1.57, 0, 0], thigh_L: [-1.57, 0, 0.04], thigh_R: [-1.57, 0, -0.04], shin_L: [1.57, 0, 0], shin_R: [1.57, 0, 0], foot_L: [1.4, 0, 0], foot_R: [1.4, 0, 0],
    upperArm_L: [-1.57, 0, 0.08], upperArm_R: [-1.57, 0, -0.08], head: [-0.2, 0, 0]}},
  // cross-legged: each thigh flexed, turned out about its own length and spread (as one rotation), so the knees
  // drop out to the sides and the shins cross in front; the wrists rest out over the knees
  lotus: {r: {pelvis: [-0.05, 0, 0], abdomen: [0.12, 0, 0], thigh_L: [-0.27, 2.247, -1.551], thigh_R: [-0.27, -2.247, 1.551], shin_L: [2.6, 0, 0], shin_R: [2.6, 0, 0], foot_L: [0.4, 0, 0], foot_R: [0.4, 0, 0],
    upperArm_L: [-0.45, 0, 0.32], upperArm_R: [-0.45, 0, -0.32], forearm_L: [-0.1, 0, 0], forearm_R: [-0.1, 0, 0], hand_L: [0.4, 0, 0], hand_R: [0.4, 0, 0], head: [0.05, 0, 0]}},
};
// a yoga pose with its breath: the chest rises and the spine lengthens a little on each slow in-breath
function yogaP(name, t, mirror) {
  const br = Math.sin(t * TAU / 6.5), P = YOGA[name], r = {};
  for (const n in P.r) r[n] = P.r[n].slice();
  const c = r.chest ??= [0, 0, 0]; c[0] -= 0.025 * br; const h = r.head ??= [0, 0, 0]; h[0] += 0.015 * br;
  const p = {br: 1.4 * br, gnd: 1, flr: 1, off: [0, 0, 0], r};
  return mirror ? mirrorP(p) : p;
}
// a sequence: each step [pose, seconds held]; the poses blend into each other over the last part of each step
function yogaSeq(seq, lt, ease = 1.2) {
  let T = 0; for (const [, d] of seq) T += d;
  let x = ((lt % T) + T) % T, i = 0; while (x >= seq[i][1]) { x -= seq[i][1]; i++; }
  const [a, d] = seq[i], b = seq[(i + 1) % seq.length][0], k = s3((x - (d - ease)) / ease);
  const A = YOGA[a].r, B = YOGA[b].r, r = {}, Z = [0, 0, 0];
  for (const n of new Set([...Object.keys(A), ...Object.keys(B)])) { const u = A[n] ?? Z, v = B[n] ?? Z; r[n] = [u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k, u[2] + (v[2] - u[2]) * k]; }
  return r;
}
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
    // A full gait cycle per leg, built from where the foot goes rather than from joint angles: for the first 60% of
    // the cycle the foot is on the floor and travels straight back under her at exactly her walking speed (so a
    // planted foot never has to be held against the leg and never slides), then it swings through, knee folding to
    // clear the floor, reaching a touch past the landing spot and settling back onto it. The hip angle that puts the
    // foot there is solved from the knee bend. The stride (LOCO.A, in leg lengths) and the cadence are set together
    // from her speed, so the two always agree. The pelvis turns with the forward leg and drops on the swinging side,
    // the weight shifts over the standing foot, the chest turns against the pelvis, the arms swing a beat late.
    const P = t, br = Math.sin(time * TAU / 3), A = LOCO.A ?? 0.36, m = -2 * A / 0.6, big = Math.min(1, A / 0.34);
    const leg = ph => {
      ph -= Math.floor(ph);
      const g = (c, w) => { let d = ph - c; d -= Math.round(d); return Math.exp(-d * d / (2 * w * w)); };
      let z;
      if (ph < 0.6) z = A + m * ph;
      else { const s = (ph - 0.6) / 0.4, s2 = s * s, s3_ = s2 * s; z = -A * (2 * s3_ - 3 * s2 + 1) + A * (-2 * s3_ + 3 * s2) + 0.4 * m * (s3_ - 2 * s2 + s + s3_ - s2); }
      const knee = 0.05 + 0.24 * big * g(0.1, 0.055) + (0.45 + 0.6 * big) * g(0.72, 0.095) + 0.35 * big * g(0.9, 0.04); // the last term keeps the foot clear until it lands
      let a = Math.asin(Math.max(-0.95, Math.min(0.95, z))) + knee / 2;
      for (let k = 0; k < 4; k++) { const f = 0.5 * (Math.sin(a) + Math.sin(a - knee)) - z, fp = 0.5 * (Math.cos(a) + Math.cos(a - knee)); a -= f / fp; }
      const pitch = -0.2 * big * g(0, 0.04) + 0.42 * big * g(0.57, 0.05) + 0.08 * g(0.7, 0.06);
      return [-a, knee, pitch + a - knee - 0.03];
    };
    const [hL, kL, fL] = leg(P), [hR, kR, fR] = leg(P + 0.5), c = Math.cos(TAU * P), sn = Math.sin(TAU * P);
    const stance = ph => { ph -= Math.floor(ph); return ph < 0.58 || ph > 0.975 ? 1 : 0; };
    // momentum: she leans into speeding up and back against slowing down, the head keeping level
    const sp = 0.4 + 0.6 * big, ac = Math.max(-1, Math.min(1, (LOCO.acc ?? 0) / (2.5 * (SK ? SK.pelvis.u : 1)))), lean = 0.07 * ac;
    const py = -0.075 * sp * c, pz = 0.05 * sp * sn, armL = 0.32 * sp * Math.cos(TAU * (P - 0.05)), armR = -armL;
    return {br: br * 0.6, off: [0.03 * sp * sn, 0, 0], st: [stance(P), stance(P + 0.5)], r: {
      pelvis: [0.03 + 0.4 * lean, py, pz], abdomen: [0.3 * lean, -0.4 * py, -0.35 * pz], chest: [-0.02 + 0.01 * br + 0.4 * lean, -1.1 * py, -0.5 * pz], neck: [-0.4 * lean, 0.3 * py, 0.2 * pz], head: [0.02 - 0.5 * lean, 0.35 * py, 0.25 * pz],
      thigh_L: [hL, 0, 0.03 - 0.3 * pz], thigh_R: [hR, 0, -0.03 - 0.3 * pz],
      shin_L: [kL, 0, 0], shin_R: [kR, 0, 0], foot_L: [fL, 0, 0], foot_R: [fR, 0, 0],
      upperArm_L: [armL, 0, 0.07], upperArm_R: [armR, 0, -0.07],
      forearm_L: [-0.18 - 0.3 * Math.max(0, -armL / 0.3), 0, 0], forearm_R: [-0.18 - 0.3 * Math.max(0, -armR / 0.3), 0, 0],
      hand_L: [-0.06 + 0.07 * Math.sin(TAU * (P - 0.15)), 0, 0], hand_R: [-0.06 - 0.07 * Math.sin(TAU * (P - 0.15)), 0, 0]}};
  },
  run(t) {
    // A run built, like the walk, from where each foot goes: on the floor for the first 36% of its cycle, travelling
    // straight back under her at exactly her running speed (so the planted foot never skates), then a short flight
    // while both feet are up (a real ballistic hop, about 0.1 s), the heel kicking up behind as the leg folds and
    // swings through, reaching forward and pulling back onto the landing spot. The knee gives on landing as it takes
    // her weight, the body leans forward from the ankles, the pelvis and chest counter-rotate, the arms drive.
    const P = t, A = LOCO.Ar ?? 0.45, m = -2 * A / 0.36, big = Math.min(1, A / 0.45), TS = 0.36;
    const leg = ph => {
      ph -= Math.floor(ph);
      const g = (c, w) => { let d = ph - c; d -= Math.round(d); return Math.exp(-d * d / (2 * w * w)); };
      let z;
      // the swing ends a little early, the foot already travelling back at ground speed as it comes down, so it
      // touches the floor at rest instead of being caught still moving
      const E = 0.045, S1 = 1 - E;
      if (ph < TS) z = A + m * ph;
      else if (ph > S1) z = A + m * (ph - 1);
      else { const D = S1 - TS, s = (ph - TS) / D, s2 = s * s, s3_ = s2 * s; z = -A * (2 * s3_ - 3 * s2 + 1) + (A - m * E) * (-2 * s3_ + 3 * s2) + D * m * (s3_ - 2 * s2 + s + s3_ - s2); }
      const knee = 0.2 + 0.42 * big * g(0.14, 0.07) + (0.9 + 0.8 * big) * g(0.62, 0.12) + 0.6 * big * g(0.86, 0.05); // and the last, the leading foot coming down onto the floor from above
      let a = Math.asin(Math.max(-0.95, Math.min(0.95, z))) + knee / 2;
      for (let k = 0; k < 4; k++) { const f = 0.5 * (Math.sin(a) + Math.sin(a - knee)) - z, fp = 0.5 * (Math.cos(a) + Math.cos(a - knee)); a -= f / fp; }
      const pitch = -0.08 * g(0, 0.04) + 0.5 * g(0.32, 0.05) + 0.25 * g(0.44, 0.07) - 0.15 * g(0.85, 0.08);
      return [-a, knee, pitch + a - knee - 0.12];
    };
    const [hL, kL, fL] = leg(P), [hR, kR, fR] = leg(P + 0.5), c = Math.cos(TAU * P), sn = Math.sin(TAU * P);
    // the flight between footfalls (both feet up): a parabola, its height set by gravity and the flight time
    const fp = ((P % 0.5) + 0.5) % 0.5, x = (fp - TS) / (0.5 - TS), ft = (0.5 - TS) / Math.max(0.5, LOCO.rr ?? 1.4);
    const air = x > 0 && x < 1 ? (9.8 * ft * ft / 8) * 4 * x * (1 - x) / (SK ? SK.pelvis.u : 1) : 0;
    const ac = Math.max(-1, Math.min(1, (LOCO.acc ?? 0) / (3 * (SK ? SK.pelvis.u : 1)))), lean = 0.06 * ac, arm = 0.55 * Math.cos(TAU * (P - 0.04));
    const stance = ph => { ph -= Math.floor(ph); return ph < TS - 0.02 || ph > 0.96 ? 1 : 0; };
    return {br: Math.sin(time * TAU * 0.7) * 0.8, off: [0.012 * sn, 0, 0], air, st: [stance(P), stance(P + 0.5)], r: {
      pelvis: [0.12 + 0.3 * lean, -0.11 * c, 0.04 * sn], abdomen: [0.04 + 0.3 * lean, 0.06 * c, -0.02 * sn], chest: [0.06 + 0.3 * lean, 0.15 * c, -0.02 * sn], neck: [-0.06 - 0.3 * lean, -0.05 * c, 0], head: [-0.06 - 0.4 * lean, -0.05 * c, 0],
      thigh_L: [hL, 0, 0.03], thigh_R: [hR, 0, -0.03], shin_L: [kL, 0, 0], shin_R: [kR, 0, 0], foot_L: [fL, 0, 0], foot_R: [fR, 0, 0],
      upperArm_L: [arm, 0, 0.12], upperArm_R: [-arm, 0, -0.12],
      forearm_L: [-1.4 + 0.25 * Math.cos(TAU * (P - 0.04)), 0, 0], forearm_R: [-1.4 - 0.25 * Math.cos(TAU * (P - 0.04)), 0, 0], hand_L: [-0.15, 0, 0], hand_R: [-0.15, 0, 0]}};
  },
  jump(t) {
    // A standing jump on a 1.8 s cycle: settle, sink into a crouch with the arms swung back, drive up through the
    // legs as the arms swing overhead and the toes push off, fly on a true parabola (about 0.6 s of air) with the
    // knees tucking at the top and the feet reaching for the floor, land toes first and absorb it through the knees
    // with the arms forward for balance, then stand tall again.
    const ph = (((t - (MSTART.jump ?? 0)) / 1.8) % 1 + 1) % 1;
    const crouch = kf(ph, [[0, 0], [0.12, 0], [0.36, 1], [0.4, 0.94], [0.47, 0], [0.8, 0], [0.86, 0.8], [0.95, 0.22], [1, 0]]);
    const arm = kf(ph, [[0, 0.05], [0.12, 0.05], [0.36, 0.95], [0.47, -2.5], [0.62, -2.25], [0.8, -1.1], [0.88, -0.75], [1, 0.05]]);
    const toe = kf(ph, [[0, 0], [0.38, 0], [0.45, 0.75], [0.55, 0.5], [0.74, 0.05], [0.8, -0.08], [0.84, 0], [1, 0]]);
    const tuck = kf(ph, [[0, 0], [0.5, 0], [0.62, 0.55], [0.75, 0.12], [0.8, 0], [1, 0]]);
    const lean = kf(ph, [[0, 0], [0.12, 0], [0.36, 0.38], [0.47, 0.04], [0.62, 0], [0.8, 0], [0.86, 0.3], [1, 0]]);
    const x = (ph - 0.47) / 0.33, air = x > 0 && x < 1 ? 0.42 * 4 * x * (1 - x) : 0;
    const pel = 0.22 * crouch + 0.06 * lean, th = -0.95 * crouch - 0.85 * tuck, kn = 1.6 * crouch + 1.35 * tuck + 0.04;
    const ft = toe - (th + kn) - 0.02, up = Math.max(0, -arm) / 2.5;
    return {br: 0, off: [0, 0, 0], air, r: {
      pelvis: [pel, 0, 0], abdomen: [0.1 * lean, 0, 0], chest: [0.22 * lean - 0.08 * up, 0, 0], neck: [-0.08 * lean, 0, 0], head: [-0.2 * lean + 0.06 * up, 0, 0],
      thigh_L: [th - pel, 0, 0.05], thigh_R: [th - pel, 0, -0.05], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [ft, 0, 0], foot_R: [ft, 0, 0],
      upperArm_L: [arm, 0, 0.1 + 0.2 * up], upperArm_R: [arm, 0, -0.1 - 0.2 * up],
      forearm_L: [-0.25 - 0.35 * crouch + 0.15 * up, 0, 0], forearm_R: [-0.25 - 0.35 * crouch + 0.15 * up, 0, 0],
      hand_L: [-0.1 - 0.3 * crouch, 0, 0], hand_R: [-0.1 - 0.3 * crouch, 0, 0]}};
  },
  floorsit(t) {
    // sitting on the floor: knees up, leaning back a little on her hands, breathing and glancing about
    const br = Math.sin(t * TAU / 4.6), sw = Math.sin(t * 0.35);
    return {br, gnd: 1, flr: 1, off: [0, 0, 0], r: {pelvis: [-0.3, 0, 0], abdomen: [0.1, 0, 0], chest: [0.12 + 0.02 * br, 0.05 * sw, 0], neck: [0.05, 0, 0], head: [0.08 + 0.04 * Math.sin(t * 0.4), 0.3 * Math.sin(t * 0.23), 0.05 * sw],
      thigh_L: [-1.95, 0.06, 0.1 + 0.03 * sw], thigh_R: [-1.95, -0.06, -0.1 + 0.03 * sw], shin_L: [1.5, 0, 0], shin_R: [1.5, 0, 0], foot_L: [0.75, 0, 0], foot_R: [0.75, 0, 0],
      upperArm_L: [0.72, 0, 0.32], upperArm_R: [0.72, 0, -0.32], forearm_L: [-0.2, 0, 0], forearm_R: [-0.2, 0, 0], hand_L: [-0.9, 0, 0], hand_R: [-0.9, 0, 0]}};
  },
  lie(t) {
    // lying on her back on the floor, one knee raised, a hand behind her head, breathing slowly
    const br = Math.sin(t * TAU / 5), sw = Math.sin(t * 0.3);
    return {br: br * 1.3, gnd: 1, flr: 1, tilt: -Math.PI / 2, yaw: Math.PI / 2, off: [0, 0, 0], r: {pelvis: [0, 0, 0.02 * sw], abdomen: [0, 0, 0], chest: [0.02 * br, 0, 0], neck: [0.12, 0, 0], head: [0.18, -0.45 + 0.08 * sw, 0],
      thigh_L: [-0.95 + 0.05 * sw, 0, 0.06], shin_L: [1.7, 0, 0], foot_L: [-0.2, 0, 0], thigh_R: [-0.06, 0, -0.04], shin_R: [0.12, 0, 0], foot_R: [0.55, 0, 0],
      upperArm_R: [-2.75, 0, -0.45], forearm_R: [-0.35, 0, 0], hand_R: [0.15, 0, 0], upperArm_L: [-0.15, 0, 0.3], forearm_L: [-0.5, 0, 0], hand_L: [0.1, 0, 0]}};
  },
  roll(t) {
    // rolling over on the floor: arms stretched overhead and legs together, she rolls from her back over her side
    // onto her front and back over, travelling the distance her body rolls, then rolls back the other way
    const lt = ((t - (MSTART.roll ?? 0)) % 7 + 7) % 7;
    const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    const ang = lt < 1 ? 0 : lt < 3.3 ? TAU * ease((lt - 1) / 2.3) : lt < 4.5 ? TAU : lt < 6.8 ? TAU * (1 - ease((lt - 4.5) / 2.3)) : 0;
    const mv = Math.sin(ang) ** 2;
    return {br: 0, gnd: 1, flr: 1, tilt: -Math.PI / 2, roll: ang, yaw: Math.PI / 2, off: [-0.15 * (ang - Math.PI), 0, 0], r: {neck: [0.05, 0, 0], head: [0.05, 0, 0], chest: [0, 0.1 * Math.sin(ang), 0],
      upperArm_L: [-2.85, 0, 0.12], upperArm_R: [-2.85, 0, -0.12], forearm_L: [-0.12, 0, 0], forearm_R: [-0.12, 0, 0],
      thigh_L: [-0.04 - 0.25 * mv, 0, -0.02], thigh_R: [-0.04, 0, 0.02], shin_L: [0.08 + 0.4 * mv, 0, 0], shin_R: [0.08, 0, 0], foot_L: [0.5, 0, 0], foot_R: [0.5, 0, 0]}};
  },
  lipstick(t) {
    // lipstick at the mirror: the lipstick up to her lips, drawn across the top lip and then the bottom one, the
    // lips pressed together a few times, then she leans in to her reflection with a kiss pout and a smile
    const lt = t - (MSTART.lipstick ?? 0), c = (lt % 14) / 14, br = Math.sin(t * TAU / 4.4), sw = Math.sin(lt * TAU * 0.9);
    const app = kf(c, [[0, 0], [0.08, 1], [0.46, 1], [0.52, 0]]), press = kf(c, [[0.5, 0], [0.55, 1], [0.68, 1], [0.72, 0]]), lean = kf(c, [[0.7, 0], [0.76, 1], [0.9, 1], [0.95, 0]]);
    const top = c < 0.27 ? 1 : 0;
    const p = mixPose(br, [
      [app, {r: {neck: [-0.04, 0, 0], head: [-0.08, 0.08 * sw, 0.06], upperArm_R: [-1.3 + 0.05 * top, 0, 0.36 + 0.07 * sw], forearm_R: [-2.3, 0, 0], hand_R: [0.1, 0.25 * sw, 0],
        upperArm_L: [-0.5, 0, 0.12], forearm_L: [-1.6, 0, 0], hand_L: [0.2, 0, 0]}}],
      [press, {r: {head: [0.02, 0.1 * Math.sin(lt * 2), 0], upperArm_R: [-0.5, 0, 0.15], forearm_R: [-1.5, 0, 0], upperArm_L: [-0.5, 0, 0.12], forearm_L: [-1.5, 0, 0]}}],
      [lean, {r: {abdomen: [0.1, 0, 0], chest: [0.16, 0, 0], neck: [-0.1, 0, 0], head: [-0.05, 0.12, -0.14], upperArm_L: [0.12, 0, 0.3], forearm_L: [-0.3, 0, 0], upperArm_R: [0.12, 0, -0.3], forearm_R: [-0.3, 0, 0],
        thigh_R: [-0.12, 0, -0.04], shin_R: [0.22, 0, 0]}}]], {pelvis: [0, 0, 0.03]});
    p.pout = app * 0.3 + press * (0.25 + 0.35 * Math.max(0, Math.sin(lt * 5))) + lean; p.laugh = kf(c, [[0.92, 0], [0.96, 0.4], [1, 0]]); return p;
  },
  fogwipe(t) {
    // in her towel at the steamed-up mirror: a hand wiped round and round over the glass to clear it, then she
    // leans in to look at herself, turning her face side to side, touching her cheek and smiling at what she sees
    const lt = t - (MSTART.fogwipe ?? 0), c = (lt % 13) / 13, br = Math.sin(t * TAU / 4.4), w = lt * TAU * 0.85;
    const wipe = kf(c, [[0, 0], [0.07, 1], [0.48, 1], [0.54, 0]]), look = kf(c, [[0.52, 0], [0.6, 1], [0.94, 1], [1, 0]]), tw = Math.sin(lt * 1.3), ch = kf(c, [[0.7, 0], [0.74, 1], [0.84, 1], [0.88, 0]]);
    const p = mixPose(br, [
      [wipe, {r: {abdomen: [0.2, 0, 0], chest: [0.32, 0, 0], neck: [-0.15, 0, 0], head: [-0.2, 0, 0], upperArm_R: [-2.55 + 0.2 * Math.sin(w), 0, 0.5 + 0.2 * Math.cos(w)], forearm_R: [-0.12, 0, 0], hand_R: [-0.45, 0, 0],
        thigh_R: [-0.15, 0, 0], shin_R: [0.2, 0, 0]}}],
      [look, {r: {abdomen: [0.1, 0, 0], chest: [0.12, 0.05 * tw, 0], neck: [-0.05, 0.12 * tw, 0], head: [-0.04, 0.3 * tw, 0.06 * tw], upperArm_R: [0.1, 0, -0.12], forearm_R: [-0.25, 0, 0],
        upperArm_L: [-1.0 * ch, 0, 0.35 * ch], forearm_L: [-2.0 * ch, 0, 0], hand_L: [0.2 * ch, 0, 0]}}]],
      {upperArm_L: [-0.35, 0, 0.12], forearm_L: [-1.9, 0, 0], hand_L: [0.3, 0, 0]});
    p.laugh = look * 0.25; p.pout = ch * 0.5; return p;
  },
  wakeup(t) {
    // waking up on the floor: asleep, then a long stretch, arms right up past her head and toes pointed, her back
    // arching off the floor with a big yawn; she rubs her eyes, then props herself up on her elbows with a smile
    const lt = (t - (MSTART.wakeup ?? 0)) % 14, br = Math.sin(t * TAU / 5.5);
    const sl = kf(lt, [[0, 1], [1, 1], [1.8, 0], [12.4, 0], [13.6, 1]]), st = kf(lt, [[1, 0], [2.4, 1], [4.8, 1], [5.8, 0]]), rub = kf(lt, [[5.4, 0], [6.1, 1], [7.8, 1], [8.4, 0]]), up = kf(lt, [[8.2, 0], [9.2, 1], [12, 1], [12.8, 0]]);
    const tr = Math.sin(lt * 9) * 0.12, qv = Math.sin(lt * 18) * 0.03 * st;
    const p = mixPose(br * 1.3, [
      [sl, {r: {head: [0.12, -0.45, 0], upperArm_L: [-0.1, 0, 0.12], forearm_L: [-0.4, 0, 0], upperArm_R: [-0.1, 0, -0.12], forearm_R: [-0.4, 0, 0], thigh_L: [-0.05, 0, 0.03], shin_L: [0.15, 0, 0]}}],
      [st, {r: {abdomen: [-0.04, 0, 0], chest: [-0.07 + qv, 0, 0], neck: [-0.05, 0, 0], head: [-0.1, 0, 0], upperArm_L: [-2.95, 0, 0.18], upperArm_R: [-2.95, 0, -0.18], forearm_L: [-0.1, 0, 0], forearm_R: [-0.1, 0, 0],
        hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0], thigh_L: [0.06, 0, 0], thigh_R: [0.06, 0, 0], foot_L: [0.75, 0, 0], foot_R: [0.75, 0, 0]}}],
      [rub, {r: {head: [0.2, 0, 0], upperArm_L: [-1.3, 0, -0.42], forearm_L: [-2.35, 0, 0], hand_L: [0.3, tr, 0], upperArm_R: [-1.3, 0, 0.42], forearm_R: [-2.35, 0, 0], hand_R: [0.3, -tr, 0],
        thigh_L: [-0.8, 0, 0.05], shin_L: [1.5, 0, 0]}}],
      [up, {r: {abdomen: [0.25, 0, 0], chest: [0.3, 0, 0], neck: [0.05, 0, 0], head: [0.25, 0.15 * Math.sin(lt * 0.8), 0.08], upperArm_L: [0.75, 0, 0.3], forearm_L: [-1.2, 0, 0], upperArm_R: [0.75, 0, -0.3], forearm_R: [-1.2, 0, 0],
        thigh_L: [-0.95, 0, 0.06], shin_L: [1.65, 0, 0], foot_L: [-0.2, 0, 0], foot_R: [0.4, 0, 0]}}]]);
    Object.assign(p, {gnd: 1, flr: 1, tilt: -Math.PI / 2, yaw: Math.PI / 2, yawn: kf(lt, [[2.4, 0], [3.0, 1], [4.4, 1], [5.0, 0]]), laugh: up * 0.3}); return p;
  },
  phonelie(t) {
    // on her tummy on the floor, up on her elbows with the phone in both hands, scrolling, her feet kicking up
    // and down behind her by turns, ankles crossing now and then, giggling at something now and again
    const br = Math.sin(t * TAU / 4.8), k = t * 2.3, cr = 0.5 + 0.5 * Math.sin(t * 0.31), gg = Math.max(0, Math.sin(t * 0.43) - 0.7) / 0.3;
    const sc = Math.max(0, Math.sin(t * 2.1)) ** 4;
    return {br, gnd: 1, flr: 1, tilt: -Math.PI / 2, roll: Math.PI, yaw: Math.PI / 2, off: [0, 0, 0], laugh: gg * 0.6, r: {
      abdomen: [-0.18, 0, 0], chest: [-0.35, 0, 0], neck: [-0.25, 0, 0], head: [0.1 + 0.05 * gg, 0.08 * Math.sin(t * 0.37), 0.06 * gg],
      upperArm_L: [-1.25, 0, -0.22], upperArm_R: [-1.25, 0, 0.22], forearm_L: [-1.85, 0, 0], forearm_R: [-1.85, 0, 0], hand_L: [0.45, 0, 0], hand_R: [0.45 + 0.08 * sc, 0, 0],
      thigh_L: [0.06, 0, 0.03 - 0.06 * cr], thigh_R: [0.06, 0, -0.03 + 0.06 * cr], shin_L: [1.15 + 0.55 * Math.sin(k), 0, 0], shin_R: [1.15 - 0.55 * Math.sin(k), 0, 0], foot_L: [0.55, 0, 0], foot_R: [0.55, 0, 0]}};
  },
  beckon(t) {
    // "come here": a hand on her hip, the other held out palm up, one finger curling her toward you, a tilt of
    // the head and a small smile
    const br = Math.sin(t * TAU / 4.2), k = 0.5 - 0.5 * Math.cos(t * TAU * 1.3), sw = Math.sin(t * 0.9);
    return {br, off: [0.015 * sw, 0, 0], laugh: 0.2, pout: 0.15, r: {pelvis: [0, -0.04, 0.06], chest: [0.02, 0.04, -0.03], head: [0.06, 0.08, -0.14 + 0.03 * sw],
      upperArm_R: [-0.85, 0, -0.18], forearm_R: [-0.85, 0, 0], hand_R: [-0.15 + 0.2 * k, 0, 0], upperArm_L: [0.2, 0, 0.5], forearm_L: [-1.65, 0, 0], hand_L: [0.35, 0, 0],
      thigh_L: [-0.12, 0, 0.05], shin_L: [0.3, 0, 0], foot_L: [0.15, 0, 0]}};
  },
  closeby(t) {
    // close to you now: hands clasped behind her back, swaying shyly from side to side, rising on her toes a
    // little, head tipped, smiling up at you
    const br = Math.sin(t * TAU / 4.2), sw = Math.sin(t * 1.1), bo = Math.max(0, Math.sin(t * 0.7)) ** 3;
    return {br, off: [0.02 * sw, 0, 0], laugh: 0.3 + 0.2 * bo, r: {pelvis: [0, 0.08 * sw, 0.03 * sw], chest: [-0.04, -0.06 * sw, 0], neck: [-0.05, 0, 0], head: [-0.08, 0.1 * sw, -0.16],
      upperArm_L: [0.35, 0, 0.12], upperArm_R: [0.35, 0, -0.12], forearm_L: [-0.95, 0, 0], forearm_R: [-0.95, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0],
      thigh_L: [-0.08 * Math.max(0, sw), 0, 0], shin_L: [0.2 * Math.max(0, sw), 0, 0], foot_L: [0.25 * bo, 0, 0], foot_R: [0.25 * bo, 0, 0]}};
  },
  hug(t) {
    // a hug: arms open, a step in, arms up round your neck, her head resting to one side against you, swaying
    // together for a while with a squeeze or two, then she lets go and smiles at you
    const lt = t - (MSTART.hug ?? 0), br = Math.sin(t * TAU / 4.6), sw = Math.sin(lt * 1.2);
    const op = kf(lt, [[0, 0], [0.7, 1], [1.4, 1], [2.0, 0]]), hg = kf(lt, [[1.4, 0], [2.3, 1], [7.4, 1], [8.2, 0]]), sq = Math.max(0, Math.sin(lt * 1.6)) ** 6 * hg, end = kf(lt, [[7.8, 0], [8.6, 1]]);
    const p = mixPose(br, [
      [op, {r: {chest: [-0.05, 0, 0], head: [-0.08, 0, -0.1], upperArm_L: [-1.1, 0, 0.85], upperArm_R: [-1.1, 0, -0.85], forearm_L: [-0.35, 0, 0], forearm_R: [-0.35, 0, 0], hand_L: [-0.2, 0, 0], hand_R: [-0.2, 0, 0]}}],
      [hg, {r: {pelvis: [0, 0.05 * sw, 0.03 * sw], abdomen: [0.06, 0, 0], chest: [0.12 + 0.04 * sq, 0, 0], neck: [0.08, 0.25, 0], head: [0.12, 0.5, 0.25],
        upperArm_L: [-1.65 - 0.06 * sq, 0, -0.28 - 0.1 * sq], upperArm_R: [-1.65 - 0.06 * sq, 0, 0.28 + 0.1 * sq], forearm_L: [-1.45 - 0.15 * sq, 0, 0], forearm_R: [-1.45 - 0.15 * sq, 0, 0], hand_L: [0.25, 0, 0], hand_R: [0.25, 0, 0],
        thigh_R: [-0.1, 0, 0], shin_R: [0.25, 0, 0], foot_L: [0.12, 0, 0], foot_R: [0.12, 0, 0]}}],
      [end, {r: {head: [-0.06, 0.06, -0.14], upperArm_L: [-0.5, 0, 0.15], forearm_L: [-1.2, 0, 0], upperArm_R: [-0.5, 0, -0.15], forearm_R: [-1.2, 0, 0]}}]]);
    p.laugh = 0.25 + 0.15 * end; return p;
  },
  camkiss(t) {
    // she comes right up to you, arms round your neck, leans in and kisses you; a shy giggle, then a second kiss
    const lt = t - (MSTART.camkiss ?? 0), k = camKissK(lt), br = Math.sin(t * TAU / 4.6), sw = Math.sin(lt * 1.1);
    const op = kf(lt, [[0, 0], [0.6, 1], [1.2, 0]]), hg = kf(lt, [[0.6, 0], [1.4, 1], [8.4, 1], [9.1, 0]]), gig = kf(lt, [[4.9, 0], [5.3, 1], [6.0, 1], [6.4, 0]]);
    const p = mixPose(br, [
      [op, {r: {upperArm_L: [-1.1, 0, 0.85], upperArm_R: [-1.1, 0, -0.85], forearm_L: [-0.35, 0, 0], forearm_R: [-0.35, 0, 0]}}],
      [hg, {r: {pelvis: [0, 0.03 * sw, 0.02 * sw], abdomen: [0.04 + 0.05 * k, 0, 0], chest: [0.08 + 0.08 * k, 0, 0], neck: [0.02 - 0.06 * k, 0.06 * gig, 0], head: [-0.04 + 0.1 * gig, 0.12 * gig, 0.16 * k - 0.1 * gig],
        upperArm_L: [-1.7, 0, -0.3], upperArm_R: [-1.7, 0, 0.3], forearm_L: [-1.4, 0, 0], forearm_R: [-1.4, 0, 0], hand_L: [0.25, 0, 0], hand_R: [0.25, 0, 0],
        thigh_R: [0.12 * k, 0, 0], shin_R: [0.75 * k, 0, 0], foot_R: [0.3 * k, 0, 0], foot_L: [0.15 + 0.15 * k, 0, 0]}}]]);
    p.pout = k; p.laugh = 0.2 + 0.65 * gig + 0.2 * (1 - hg); return p;
  },
  // ---- with you: she treats the camera as the person she is with
  uforehead(t) {
    // forehead to forehead: arms round your neck, she leans in until your foreheads touch, swaying slowly
    // together, then draws back a little with a smile
    const lt = pT('uforehead', t), k = uForeK(lt), br = Math.sin(t * TAU / 5), sw = Math.sin(lt * 0.9), hg = kf(lt, [[0, 0], [0.8, 1], [8.6, 1], [9.2, 0]]), sm = kf(lt, [[7.6, 0], [8.2, 1]]);
    const p = mixPose(br, [[hg, {r: {...NECK_ARMS, pelvis: [0, 0.03 * sw, 0.03 * sw], abdomen: [0.04 + 0.04 * k, 0, 0], chest: [0.06 + 0.08 * k, 0, 0], neck: [0.06 * k, 0, 0.03 * sw], head: [0.16 * k, 0, 0.04 * sw], foot_L: [0.1, 0, 0], foot_R: [0.1, 0, 0]}}]]);
    p.laugh = 0.2 + 0.5 * sm; return p;
  },
  uwhisper(t) {
    // she leans in past your cheek to whisper in your ear, giggling, turns and kisses your cheek, then draws back
    // with a hand over her smile
    const lt = pT('uwhisper', t), br = Math.sin(t * TAU / 4.6), ap = kf(lt, [[0, 0], [1, 1], [4.4, 1], [5.2, 0]]), ws = kf(lt, [[1.1, 0], [1.3, 1], [3.3, 1], [3.5, 0]]), ks = kf(lt, [[3.4, 0], [3.8, 1], [4.3, 1], [4.6, 0]]), bk = kf(lt, [[4.6, 0], [5.2, 1]]), nod = Math.sin(lt * 9) * ws * 0.03;
    const p = mixPose(br, [
      [ap, {r: {abdomen: [0.06, 0, 0], chest: [0.12, 0, UWH.lean * 0.12], neck: [0.05 + nod, UWH.turn * (0.15 + 0.2 * ks), UWH.lean * 0.1], head: [0.02 + nod, UWH.turn * (0.2 + 0.3 * ks), UWH.lean * 0.1],
        upperArm_L: [-1.35, 0, 0.05], forearm_L: [-0.6, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-1.25 * ws, 0, 0.3 * ws], forearm_R: [-2.2 * ws, 0, 0], hand_R: [0.1, 0, 0], foot_L: [0.15, 0, 0], foot_R: [0.15, 0, 0]}}],
      [bk, {r: {head: [-0.1, 0.1, -0.08], upperArm_L: [-1.25, 0, -0.32], forearm_L: [-2.2, 0, 0], hand_L: [0.15, 0, 0]}}]]);
    p.laugh = 0.3 + 0.4 * Math.max(0, Math.sin(lt * 5)) * ws + 0.7 * bk; p.pout = ks; return p;
  },
  uface(t) {
    // she reaches up and holds your face in both hands, looks into your eyes, strokes your cheeks, then boops your
    // nose with hers and laughs
    const lt = pT('uface', t), br = Math.sin(t * TAU / 4.6), up = kf(lt, [[0, 0], [1, 1], [5.8, 1], [6.6, 0]]), st = Math.sin(lt * 2.2) * 0.06 * up, bp = kf(lt, [[3.8, 0], [4.2, 1], [4.5, 1], [4.9, 0]]), la = kf(lt, [[4.6, 0], [5, 1], [6.4, 1], [7, 0.3]]);
    const p = mixPose(br, [[up, {r: {abdomen: [0.04, 0, 0], chest: [0.06 + 0.08 * bp, 0, 0], neck: [-0.04 + 0.06 * bp, 0, 0], head: [-0.08 + 0.12 * bp, 0.05 * la, 0.06 * la],
      upperArm_L: UFACE.ua(1), upperArm_R: UFACE.ua(-1), forearm_L: [UFACE.fa + st, 0, 0], forearm_R: [UFACE.fa - st, 0, 0], hand_L: [0.15, 0.5, 0], hand_R: [0.15, -0.5, 0], foot_L: [0.12, 0, 0], foot_R: [0.12, 0, 0]}}]]);
    p.laugh = 0.25 + 0.6 * la; return p;
  },
  ushoulder(t) {
    // her head on your shoulder: tucked in at your side, an arm round your back, her head resting against you,
    // a contented sigh now and then
    const lt = pT('ushoulder', t), sg = Math.max(0, Math.sin(lt * 0.5)) ** 6, br = Math.sin(t * TAU / 5.5) * (1 + sg);
    return {br, off: [0, 0, 0], laugh: 0.25 + 0.15 * sg, r: {pelvis: [0, -0.08, 0], chest: [0.03, -0.1, UWH.lean * -0.06], neck: [0.08, -0.15, UWH.lean * -0.2], head: [0.1, -0.2, UWH.lean * -0.3],
      upperArm_R: [-0.9, 0, -0.85], forearm_R: [-0.9, 0, 0], hand_R: [0.2, 0, 0], upperArm_L: [-0.8, 0, -0.35], forearm_L: [-1.2, 0, 0], hand_L: [0.2, 0, 0]}};
  },
  udance(t) {
    // a slow dance with you: close, arms round your neck, swaying and turning slowly round together; out to arm's
    // length holding your hand, a twirl under your arm, back in close, a dip, cheek to cheek, a kiss
    const lt = pT('udance', t), c = lt % 32, br = Math.sin(t * TAU / 5), sw = Math.sin(lt * 1.3);
    const hold = kf(c, [[0, 1], [8, 1], [9, 0], [14.5, 0], [15.5, 1], [32, 1]]), arm = kf(c, [[8, 0], [9, 1], [10.6, 1], [11, 0], [13.8, 0], [14.5, 1], [15.5, 0]]), spin = kf(c, [[10.6, 0], [11, 1], [13.6, 1], [13.9, 0]]);
    const dip = kf(c, [[16.5, 0], [18, 1], [20.5, 1], [22, 0]]), chk = kf(c, [[22, 0], [23, 1], [26, 1], [27, 0]]), ks = kf(c, [[28, 0], [28.6, 1], [29.6, 1], [30.2, 0]]), yaw = uDanceRot(lt) + TAU * s3((c - 11) / 2.5);
    const p = mixPose(br, [
      [hold, {r: {...NECK_ARMS, pelvis: [0, 0.06 * sw, 0.05 * sw], abdomen: [0.04, 0, -0.03 * sw], chest: [0.06, -0.04 * sw, 0], neck: [0.03, 0.4 * chk, 0], head: [0.03 + 0.08 * ks, 0.06 * sw + 0.5 * chk, 0.06 * sw],
        thigh_L: [-0.08 * Math.max(0, sw), 0, 0], shin_L: [0.2 * Math.max(0, sw), 0, 0], thigh_R: [-0.08 * Math.max(0, -sw), 0, 0], shin_R: [0.2 * Math.max(0, -sw), 0, 0], foot_L: [0.1, 0, 0], foot_R: [0.1, 0, 0]}}],
      [arm, {r: {upperArm_R: [-1.1, 0, -0.15], forearm_R: [-0.5, 0, 0], hand_R: [0.1, 0, 0], upperArm_L: [-0.9, 0, -0.2], forearm_L: [-1.2, 0, 0], head: [-0.05, 0, 0.08]}}],
      [spin, {r: {upperArm_R: [-2.7, 0, -0.15], forearm_R: [-0.25, 0, 0], upperArm_L: [-0.3, 0, 0.6], forearm_L: [-0.4, 0, 0], head: [-0.1, 0, 0], foot_L: [0.35, 0, 0], foot_R: [0.35, 0, 0]}}],
      [dip, {r: {pelvis: [-0.12, 0, 0], abdomen: [-0.22, 0, 0], chest: [-0.28, 0, 0], neck: [-0.22, 0, 0], head: [-0.3, 0.15, 0], thigh_R: [-0.2, 0, 0], shin_R: [0.6, 0, 0], thigh_L: [-0.5, 0, 0.05], shin_L: [0.12, 0, 0], foot_L: [0.45, 0, 0]}}]]);
    p.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)); p.laugh = 0.3 + 0.35 * (arm + spin) + 0.2 * chk; p.pout = ks; return p;
  },
  upeek(t) {
    // peekaboo: hands over her face, then they part and she peeks out at you, one side then the other, laughing
    const lt = pT('upeek', t), c = lt % 5, br = Math.sin(t * TAU / 4.4), cov = kf(c, [[0, 0], [0.5, 1], [3.9, 1], [4.4, 0]]), pk = kf(c, [[2, 0], [2.3, 1], [3.2, 1], [3.5, 0]]), side = lt % 10 < 5 ? 1 : -1, la = kf(c, [[4.2, 0], [4.5, 1], [5, 0.4]]);
    const p = mixPose(br, [[cov, {r: {chest: [0.05, 0, 0], head: [0.12, 0, 0], upperArm_L: [-1.4, 0, -0.36], forearm_L: [-2.4, 0, 0], hand_L: [0.1, 0, 0], upperArm_R: [-1.4, 0, 0.36], forearm_R: [-2.4, 0, 0], hand_R: [0.1, 0, 0]}}],
      [pk, {r: {upperArm_L: [0, 0, 0.55], upperArm_R: [0, 0, -0.55], head: [-0.12, 0.2 * side, 0.15 * side]}}]], {upperArm_L: [0.05, 0, 0.1], upperArm_R: [0.05, 0, -0.1], forearm_L: [-0.2, 0, 0], forearm_R: [-0.2, 0, 0]});
    p.laugh = 0.3 + 0.6 * pk + la; return p;
  },
  ushy(t) {
    // shy: eyes down, swaying, a hand tucking her hair behind her ear, then a glance up at you and a smile
    const lt = pT('ushy', t), c = lt % 8, br = Math.sin(t * TAU / 4.4), sw = Math.sin(lt * 0.9), dn = kf(c, [[0, 0.3], [1, 1], [4, 1], [4.6, 0], [6.8, 0], [7.6, 0.3], [8, 0.3]]), tk = kf(c, [[1, 0], [1.6, 1], [2.8, 1], [3.4, 0]]), up = kf(c, [[4.4, 0], [5, 1], [6.6, 1], [7.2, 0]]);
    const p = mixPose(br, [[1, {r: {pelvis: [0, 0.06 * sw, 0.04 * sw], chest: [0.04 * dn, 0, 0], neck: [0.12 * dn, 0, 0], head: [0.3 * dn - 0.06 * up, 0.1 * sw * dn + 0.12 * up, 0.1 * up], upperArm_L: [0.15, 0, 0.1], forearm_L: [-1.0, 0, 0], hand_L: [0.2, 0, 0],
      thigh_L: [-0.08, 0, -0.05], thigh_R: [0, 0, 0.04], shin_L: [0.25, 0, 0], foot_L: [0.3, 0, 0]}}], [tk, {r: {upperArm_R: [-1.15, 0, -0.8], forearm_R: [-2.3, 0, 0], hand_R: [0.2, 0, 0], head: [0, -0.15, -0.12]}}]]);
    p.laugh = 0.25 + 0.55 * up; return p;
  },
  upull(t) {
    // she reaches out, takes hold of your collar, pulls you in close and kisses you, then giggles
    const lt = pT('upull', t), br = Math.sin(t * TAU / 4.6), rc = kf(lt, [[0, 0], [0.8, 1], [1.4, 1], [2.2, 0]]), pl = kf(lt, [[1.2, 0], [2.2, 1], [6.6, 1], [7.2, 0]]), k = uPullK(lt), gig = kf(lt, [[5.4, 0], [5.8, 1], [6.8, 1], [7.2, 0]]);
    const p = mixPose(br, [
      [rc, {r: {chest: [0.08, 0, 0], upperArm_R: [-1.5, 0, -0.05], forearm_R: [-0.2, 0, 0], hand_R: [0.3, 0, 0], head: [-0.06, 0, 0]}}],
      [pl, {r: {abdomen: [0.04 + 0.05 * k, 0, 0], chest: [0.06 + 0.08 * k, 0, 0], neck: [-0.04 * k + 0.06 * gig, 0, 0], head: [-0.04 + 0.1 * gig, 0.12 * gig, 0.16 * k - 0.1 * gig], upperArm_R: [-1.0, 0, 0.1], forearm_R: [-1.5, 0, 0], hand_R: [0.4, 0, 0],
        upperArm_L: [-1.7, 0, -0.3], forearm_L: [-1.4, 0, 0], hand_L: [0.25, 0, 0], thigh_R: [0.12 * k, 0, 0], shin_R: [0.75 * k, 0, 0], foot_L: [0.15 * k, 0, 0]}}]]);
    p.pout = k; p.laugh = 0.25 + 0.6 * gig; return p;
  },
  ulookback(t) {
    // walking away she stops, looks back at you over her shoulder with a smile, kisses her fingertips and blows
    // the kiss back to you
    const lt = pT('ulookback', t), c = lt % 6, br = Math.sin(t * TAU / 4.6), lk = kf(lt, [[0, 0], [0.9, 1]]), lip = kf(c, [[1.4, 0], [1.8, 1], [2.3, 1], [2.5, 0]]), bl = kf(c, [[2.4, 0], [2.7, 1], [3.3, 1], [3.8, 0]]), sw = Math.sin(lt * 0.8);
    const p = mixPose(br, [[lk, {r: {pelvis: [0, -0.15, 0.08], abdomen: [0, -0.2, 0], chest: [-0.04, -0.35, -0.04], neck: [0, -0.45, 0], head: [-0.05, -0.6, -0.12 + 0.03 * sw], upperArm_L: [0.15, 0, 0.15], forearm_L: [-0.3, 0, 0], thigh_L: [-0.12, 0, 0.03], shin_L: [0.28, 0, 0], foot_L: [0.25, 0, 0]}}],
      [lip, {r: {upperArm_R: [-1.3, 0, 0.36], forearm_R: [-2.3, 0, 0], hand_R: [0.1, 0, 0]}}],
      [bl, {r: {upperArm_R: [-0.6, 0, -1.0], forearm_R: [-0.4, 0, 0], hand_R: [-0.3, 0, 0]}}]]);
    p.pout = lip + 0.8 * bl; p.laugh = 0.35 + 0.3 * (1 - lip - bl); return p;
  },
  ubedlie(t) {
    // lying on her side facing you: she pats the bed beside her, smiles, then reaches out to you
    const lt = pT('ubedlie', t), c = lt % 10, p = lieTogetherP(lt, -1), pat = kf(c, [[0, 1], [2.6, 1], [3, 0], [9.4, 0], [10, 1]]), pb = Math.max(0, Math.sin(lt * 7)) * pat, rch = kf(c, [[4.6, 0], [5.4, 1], [7.6, 1], [8.4, 0]]);
    p.r.upperArm_L = [-0.9 - 0.6 * rch, 0, -0.1 * rch]; p.r.forearm_L = [-0.9 + 0.7 * rch - 0.25 * pb, 0, 0]; p.r.hand_L = [0.15 + 0.4 * pb, 0, 0];
    p.laugh = 0.35 + 0.25 * rch; return p;
  },
  ubedmorning(t) {
    // good morning: asleep beside you, she stirs, stretches with a yawn, opens her eyes to you with a sleepy smile
    // and leans over to kiss you
    const lt = pT('ubedmorning', t), sl = kf(lt, [[0, 1], [3.5, 1], [4.5, 0]]), st = kf(lt, [[3.8, 0], [5, 1], [7, 1], [8, 0]]), sm = kf(lt, [[7.5, 0], [8.5, 1]]), k = uMornK(lt);
    const p = lieTogetherP(lt, -1); lerpR(p.r, MOTIONS.sleepside(t).r, sl);
    for (const sd of ['L', 'R']) { lerpR3(p.r, 'upperArm_' + sd, [-2.7, 0, 0], st); lerpR3(p.r, 'forearm_' + sd, [-0.2, 0, 0], st); }
    p.r.chest = [(p.r.chest?.[0] ?? 0) - 0.15 * st + 0.12 * k, 0, 0]; p.r.neck = [(p.r.neck?.[0] ?? 0) - 0.05 * k, 0, 0];
    p.yawn = 0.35 * sl + st; p.laugh = 0.1 + 0.4 * sm * (1 - k); p.pout = k; return p;
  },
  ubednight(t) {
    // goodnight: tucked in facing you, she whispers goodnight, kisses her fingertips and blows you the kiss, then
    // settles down and drifts off to sleep
    const lt = pT('ubednight', t), wh = kf(lt, [[0.8, 0], [1.2, 1], [3.6, 1], [4, 0]]), lip = kf(lt, [[4, 0], [4.4, 1], [4.9, 1], [5.1, 0]]), bl = kf(lt, [[5, 0], [5.3, 1], [5.9, 1], [6.3, 0]]), sl = kf(lt, [[6.5, 0], [8.5, 1]]);
    const p = lieTogetherP(lt, -1);
    lerpR3(p.r, 'upperArm_L', [-1.3, 0, -0.36], lip); lerpR3(p.r, 'forearm_L', [-2.3, 0, 0], lip); lerpR3(p.r, 'upperArm_L', [-1.5, 0, -0.1], bl); lerpR3(p.r, 'forearm_L', [-0.35, 0, 0], bl);
    p.r.head = [(p.r.head?.[0] ?? 0) + 0.04 * Math.sin(lt * 8) * wh, p.r.head?.[1] ?? 0, p.r.head?.[2] ?? 0];
    lerpR(p.r, MOTIONS.sleepside(t).r, sl);
    p.yawn = 0.35 * sl; p.laugh = (0.3 + 0.3 * wh) * (1 - sl); p.pout = lip + 0.8 * bl; return p;
  },
  uwaist(t) {
    // her arms round your waist: close in front of you, hands joined behind your back, her head tipped back to
    // look up at you, swaying, a squeeze now and then
    const lt = pT('uwaist', t), br = Math.sin(t * TAU / 4.8), sw = Math.sin(lt * 0.9), k = kf(lt, [[0, 0], [1, 1]]), sq = Math.max(0, Math.sin(lt * 0.8)) ** 8;
    const p = mixPose(br, [[k, {r: {pelvis: [0, 0.04 * sw, 0.03 * sw], abdomen: [0.04, 0, 0], chest: [0.06 + 0.04 * sq, 0, 0], neck: [-0.08, 0, 0], head: [-0.16, 0.05 * sw, 0.06 * sw],
      upperArm_L: [-0.85 - 0.05 * sq, 0, -0.42 - 0.08 * sq], upperArm_R: [-0.85 - 0.05 * sq, 0, 0.42 + 0.08 * sq], forearm_L: [-1.25, 0, 0], forearm_R: [-1.25, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0], foot_L: [0.1, 0, 0], foot_R: [0.1, 0, 0]}}]]);
    p.laugh = 0.3 + 0.3 * sq; return p;
  },
  ubackhug(t) {
    // hugging you from behind: her arms wrapped round you in front, her chin on your shoulder, her cheek by yours,
    // rocking slowly from side to side
    const lt = pT('ubackhug', t), br = Math.sin(t * TAU / 5), sw = Math.sin(lt * 0.8), k = kf(lt, [[0, 0], [1.2, 1]]), sq = Math.max(0, Math.sin(lt * 0.7)) ** 8;
    const p = mixPose(br, [[k, {r: {pelvis: [0, 0, 0.03 * sw], abdomen: [0.06, 0, 0], chest: [0.14 + 0.04 * sq, 0, 0.04 * sw], neck: [0.06, -0.12, -0.14], head: [0.02, -0.4, -0.2 + 0.03 * sw],
      upperArm_L: [-1.2, 0, -0.55 - 0.06 * sq], upperArm_R: [-1.2, 0, 0.55 + 0.06 * sq], forearm_L: [-1.55, 0, 0], forearm_R: [-1.55, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0], foot_L: [0.15, 0, 0], foot_R: [0.15, 0, 0]}}]]);
    p.laugh = 0.35 + 0.2 * sq; return p;
  },
  utiptoe(t) {
    // up on tiptoe to kiss you: arms round your neck, she rises onto her toes and reaches up for the kiss, sinks
    // back down with a giggle, then up again for another
    const lt = pT('utiptoe', t), k = camKissK(lt), p = subM('camkiss', MSTART.utiptoe ?? 0, t);
    p.r.foot_L = [0.15 + 0.6 * k, 0, 0]; p.r.foot_R = [0.15 + 0.6 * k, 0, 0]; p.r.thigh_R = [0, 0, 0]; p.r.shin_R = [0.05 * k, 0, 0];
    p.r.head = [(p.r.head?.[0] ?? 0) - 0.14 * k, p.r.head?.[1] ?? 0, p.r.head?.[2] ?? 0]; p.off = [0, 0.05 * k, 0]; return p;
  },
  ucollar(t) {
    // fixing your collar: both hands up to it, straightening it with little tugs, smoothing it down your chest,
    // two pats, then a look up at you and a pleased smile
    const lt = pT('ucollar', t), br = Math.sin(t * TAU / 4.6), up = kf(lt, [[0, 0], [0.8, 1], [3.6, 1], [4.4, 0]]), tg = Math.sin(lt * 7) * kf(lt, [[1, 0], [1.3, 1], [3.2, 1], [3.5, 0]]),
      sm = kf(lt, [[3.6, 0], [4.4, 1], [5.6, 1], [6.2, 0]]), pat = Math.max(0, Math.sin((lt - 4.6) * 9)) * kf(lt, [[4.6, 0], [4.7, 1], [5.6, 1], [5.7, 0]]), lk = kf(lt, [[5.6, 0], [6.2, 1]]);
    const p = mixPose(br, [
      [up, {r: {abdomen: [0.03, 0, 0], chest: [0.05, 0, 0], neck: [0.1, 0, 0], head: [0.18, 0, 0], upperArm_L: [-1.25, 0, -0.7], upperArm_R: [-1.25, 0, 0.7], forearm_L: [-1.2 - 0.12 * tg, 0, 0], forearm_R: [-1.2 + 0.12 * tg, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0]}}],
      [sm, {r: {chest: [0.05, 0, 0], head: [0.12, 0, 0], upperArm_L: [-1.0, 0, -0.6], upperArm_R: [-1.0, 0, 0.6], forearm_L: [-0.95 - 0.15 * pat, 0, 0], forearm_R: [-0.95 - 0.15 * pat, 0, 0], hand_L: [-0.25, 0, 0], hand_R: [-0.25, 0, 0]}}],
      [lk, {r: {head: [-0.12, 0.08, -0.12], upperArm_L: [0.3, 0, 0.12], upperArm_R: [0.3, 0, -0.12], forearm_L: [-0.95, 0, 0], forearm_R: [-0.95, 0, 0]}}]]);
    p.laugh = 0.2 + 0.5 * lk; return p;
  },
  unuzzle(t) {
    // nuzzling into your neck: arms round your neck, she tucks her face in against it and rubs her nose there,
    // giggling, comes out smiling, then does it again
    const lt = pT('unuzzle', t), c = lt % 5, br = Math.sin(t * TAU / 4.4), hg = kf(lt, [[0, 0], [0.8, 1]]), nz = kf(c, [[0.4, 0], [1.1, 1], [3.2, 1], [3.8, 0]]), rub = Math.sin(lt * 9) * nz;
    const p = mixPose(br, [[hg, {r: {...NECK_ARMS, abdomen: [0.05, 0, 0], chest: [0.1 + 0.06 * nz, 0, UWH.lean * 0.1 * nz], neck: [0.1 * nz, UWH.turn * 0.2 * nz, UWH.lean * 0.12 * nz], head: [0.22 * nz, UWH.turn * (0.35 * nz + 0.12 * rub), UWH.lean * 0.12 * nz],
      foot_L: [0.15, 0, 0], foot_R: [0.15, 0, 0]}}]]);
    p.laugh = 0.3 + 0.5 * nz * Math.abs(Math.sin(lt * 6)) + 0.3 * (1 - nz); return p;
  },
  uheart(t) {
    // her hand on your heart: she lays her palm flat on your chest, the other hand over her own heart, tips her
    // head and goes quiet for a moment, then smiles up at you
    const lt = pT('uheart', t), br = Math.sin(t * TAU / 5.2), k = kf(lt, [[0, 0], [1.2, 1], [7.2, 1], [8, 0]]), cl = kf(lt, [[2.6, 0], [3.1, 1], [4.8, 1], [5.3, 0]]), sm = kf(lt, [[5, 0], [5.6, 1]]);
    const p = mixPose(br, [[k, {r: {chest: [0.04, 0, 0], neck: [0.05 + 0.08 * cl, 0, 0], head: [0.06 + 0.12 * cl - 0.1 * sm, 0.05, -0.16],
      upperArm_R: [-1.35, 0, 0.55], forearm_R: [-0.55, 0, 0], hand_R: [-0.35, 0, 0], upperArm_L: [-0.5, 0, -0.32], forearm_L: [-1.95, 0, 0], hand_L: [0.1, 0, 0]}}]]);
    p.laugh = 0.25 + 0.4 * sm; return p;
  },
  upillow(t) {
    // a pillow throw: swung back over her shoulder and thrown at you, a burst of laughter behind her hands, then
    // she comes in to make up with a hug
    const lt = pT('upillow', t), br = Math.sin(t * TAU / 4.6), wu = kf(lt, [[0, 0], [0.9, 1], [1.5, 1], [1.75, 0]]), th = kf(lt, [[1.5, 0], [1.75, 1], [2.2, 1], [2.6, 0]]),
      la = kf(lt, [[2.2, 0], [2.6, 1], [4.2, 1], [4.6, 0]]), hg = kf(lt, [[4.6, 0], [5.4, 1], [10, 1], [10.8, 0]]), g = Math.abs(Math.sin(lt * 9));
    const p = mixPose(br, [
      [wu, {r: {pelvis: [0, -0.15, 0], chest: [-0.12, -0.25, 0], head: [-0.05, 0.15, 0], upperArm_R: [-2.6, 0, -0.3], forearm_R: [-0.9, 0, 0], upperArm_L: [-2.4, 0, 0.2], forearm_L: [-1.0, 0, 0], thigh_R: [0.15, 0, 0], foot_R: [0.3, 0, 0]}}],
      [th, {r: {pelvis: [0, 0.12, 0], chest: [0.22, 0.2, 0], head: [-0.08, -0.1, 0], upperArm_R: [-1.35, 0, 0.1], forearm_R: [-0.15, 0, 0], upperArm_L: [-1.3, 0, -0.1], forearm_L: [-0.2, 0, 0], thigh_L: [-0.3, 0, 0], shin_L: [0.3, 0, 0]}}],
      [la, {r: {chest: [0.1 + 0.05 * g, 0, 0], head: [0.1 + 0.08 * g, 0, 0], upperArm_L: [-1.25, 0, -0.32], forearm_L: [-2.2, 0, 0], upperArm_R: [-1.25, 0, 0.32], forearm_R: [-2.2, 0, 0]}}],
      [hg, {r: {...NECK_ARMS, chest: [0.1, 0, 0], neck: [0.06, 0.2, 0], head: [0.1, 0.4, 0.2], foot_L: [0.12, 0, 0], foot_R: [0.12, 0, 0]}}]]);
    p.laugh = 0.4 + 0.6 * la + 0.2 * hg; return p;
  },
  utickle(t) {
    // tickling you: wiggling fingers at your sides, darting in and out, laughing, until she jumps back with her
    // hands up, giggling
    const lt = pT('utickle', t), br = Math.sin(t * TAU / 3), k = kf(lt, [[0, 0], [0.6, 1], [5.6, 1], [6.1, 0]]), dart = 0.5 + 0.5 * Math.sin(lt * 4.2), wg = Math.sin(lt * 18), bk = kf(lt, [[5.8, 0], [6.3, 1]]), g = Math.abs(Math.sin(lt * 8));
    const p = mixPose(br, [
      [k, {r: {pelvis: [0, 0.06 * Math.sin(lt * 4.2), 0], abdomen: [0.08 + 0.05 * dart, 0, 0], chest: [0.1 + 0.06 * dart, 0, 0], head: [-0.05 + 0.08 * g, 0.1 * Math.sin(lt * 2), 0],
        upperArm_L: [-0.8 - 0.25 * dart, 0, -0.1], upperArm_R: [-0.8 - 0.25 * dart, 0, 0.1], forearm_L: [-0.9 + 0.3 * dart + 0.08 * wg, 0, 0], forearm_R: [-0.9 + 0.3 * dart - 0.08 * wg, 0, 0], hand_L: [0.2 * wg, 0, 0], hand_R: [-0.2 * wg, 0, 0]}}],
      [bk, {r: {chest: [-0.08, 0, 0], head: [-0.1, 0.1, 0.1], upperArm_L: [-1.2, 0, 0.6], upperArm_R: [-1.2, 0, -0.6], forearm_L: [-1.6, 0, 0], forearm_R: [-1.6, 0, 0]}}]]);
    p.laugh = 0.5 + 0.5 * g; return p;
  },
  uspin(t) {
    // spin me: she holds your hand up high and twirls under it, once, twice, then a little curtsy and a laugh
    const lt = pT('uspin', t), br = Math.sin(t * TAU / 4), cl = v => Math.min(1, Math.max(0, v)), hd = kf(lt, [[0, 0], [0.8, 1], [5.8, 1], [6.4, 0]]), s1 = s3(cl((lt - 1.2) / 1.5)), s2 = s3(cl((lt - 3.5) / 1.5)),
      a = Math.sin(Math.PI * s1) + Math.sin(Math.PI * s2), cu = kf(lt, [[6.2, 0], [6.8, 1], [7.8, 1], [8.4, 0]]);
    const p = mixPose(br, [
      [hd, {r: {upperArm_R: [-2.75, 0, 0.15], forearm_R: [-0.35, 0, 0], hand_R: [0.2, 0, 0], upperArm_L: [-0.3, 0, 0.75], forearm_L: [-0.3, 0, 0], chest: [-0.04, 0, 0], head: [-0.06 - 0.05 * a, 0, 0], foot_L: [0.45 * a, 0, 0], foot_R: [0.45 * a, 0, 0]}}],
      [cu, {r: {chest: [0.15, 0, 0], neck: [0.1, 0, 0], head: [0.15, 0, -0.1], thigh_R: [0.35, 0, -0.12], shin_R: [0.7, 0, 0], foot_R: [0.4, 0, 0], thigh_L: [-0.2, 0, 0], shin_L: [0.4, 0, 0],
        upperArm_L: [0.1, 0, 0.45], upperArm_R: [0.1, 0, -0.45], forearm_L: [-0.3, 0, 0], forearm_R: [-0.3, 0, 0]}}]]);
    p.yaw = TAU * ((s1 + s2) % 1); p.off = [0, -0.05 * cu, 0]; p.laugh = 0.35 + 0.4 * a + 0.3 * cu; return p;
  },
  usteal(t) {
    // a stolen kiss: she darts in on her toes, a quick kiss, and pulls back laughing behind her hand
    const lt = pT('usteal', t), k = kf(lt, [[0, 0], [0.35, 1], [0.8, 1], [1.1, 0]]), la = kf(lt, [[0.9, 0], [1.2, 1]]), br = Math.sin(t * TAU / 3);
    const p = mixPose(br, [[k, {r: {abdomen: [0.08, 0, 0], chest: [0.14, 0, 0], neck: [-0.04, 0, 0], head: [-0.06, 0, 0.16], upperArm_L: [0.2, 0, 0.2], upperArm_R: [0.2, 0, -0.2], forearm_L: [-0.6, 0, 0], forearm_R: [-0.6, 0, 0], foot_L: [0.5, 0, 0], foot_R: [0.5, 0, 0]}}],
      [la, {r: {head: [0.08, 0.15, 0.1], upperArm_L: [-1.25, 0, -0.32], forearm_L: [-2.2, 0, 0]}}]]);
    p.pout = k; p.laugh = 0.3 + 0.7 * la; return p;
  },
  ublind(t) {
    // guess who: her hands over your eyes (the screen goes dark), then she lets go and laughs, hands clasped
    // under her chin
    const lt = pT('ublind', t), br = Math.sin(t * TAU / 4.4), cv = kf(lt, [[0, 0], [0.5, 1], [3.6, 1], [4.0, 0]]), la = kf(lt, [[3.8, 0], [4.2, 1]]), g = Math.abs(Math.sin(lt * 7));
    const p = mixPose(br, [[cv, {r: {chest: [0.06, 0, 0], head: [-0.06, 0, 0], upperArm_L: [-1.85, 0, -0.2], upperArm_R: [-1.85, 0, 0.2], forearm_L: [-0.55, 0, 0], forearm_R: [-0.55, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0], foot_L: [0.3, 0, 0], foot_R: [0.3, 0, 0]}}],
      [la, {r: {chest: [0.06 * g, 0, 0], head: [-0.05 + 0.08 * g, 0.12, 0.14], upperArm_L: [-1.0, 0, -0.38], upperArm_R: [-1.0, 0, 0.38], forearm_L: [-2.2, 0, 0], forearm_R: [-2.2, 0, 0]}}]]);
    p.laugh = 0.3 + 0.3 * la + 0.4 * la * g; return p;
  },
  utreat(t) {
    // feeding you a treat: a strawberry held up to your lips, snatched back with a giggle, offered again, and then
    // she pops it in her own mouth and laughs
    const lt = pT('utreat', t), br = Math.sin(t * TAU / 4.6), of = kf(lt, [[0.4, 0], [1.2, 1], [3.0, 1], [3.4, 0], [4.4, 0], [5.0, 1], [5.6, 1], [5.9, 0]]), bk = kf(lt, [[3.0, 0], [3.4, 1], [4.4, 1], [4.8, 0]]),
      ea = kf(lt, [[5.7, 0], [6.1, 1], [6.8, 1], [7.2, 0]]), la = kf(lt, [[3.4, 0], [3.7, 1], [4.3, 0]]) + kf(lt, [[6.8, 0], [7.2, 1], [8.4, 1], [9, 0.3]]), ch = Math.abs(Math.sin(lt * 9)) * kf(lt, [[6.6, 0], [6.8, 1], [8.4, 1], [8.6, 0]]);
    const p = mixPose(br, [
      [of, {r: {chest: [0.06, 0, 0], head: [0.02, 0, -0.08], upperArm_R: [-1.6, 0, 0.4], forearm_R: [-0.6, 0, 0], hand_R: [0.25, 0, 0]}}],
      [bk, {r: {chest: [-0.04, 0.1, 0], head: [-0.06, 0.1, 0.1], upperArm_R: [-0.7, 0, -0.25], forearm_R: [-1.9, 0, 0]}}],
      [ea, {r: {head: [-0.05, 0, 0], upperArm_R: [-1.3, 0, 0.36], forearm_R: [-2.3, 0, 0], hand_R: [0.1, 0, 0]}}]],
      {upperArm_L: [0.2, 0, 0.5], forearm_L: [-1.65, 0, 0], hand_L: [0.35, 0, 0]});
    p.pout = ea * 0.6; p.laugh = 0.25 + 0.6 * Math.min(1, la) + 0.2 * ch; return p;
  },
  ulap(t) {
    // her head in your lap on the sofa: lying along it on her back looking up at you, a hand reaching up now and
    // then to touch your cheek, the other resting on her tummy, knees up and swaying
    const p = MOTIONS.sofalounge(t), lt = pT('ulap', t), c = lt % 9, rc = kf(c, [[2, 0], [2.8, 1], [5, 1], [5.8, 0]]), sw = Math.sin(lt * 0.5);
    Object.assign(p.r, {head: [0.05, 0.04 * sw, 0], upperArm_L: [-0.6, 0, -0.35], forearm_L: [-1.4, 0, 0], hand_L: [0.1, 0, 0],
      upperArm_R: [-0.2 - 2.4 * rc, 0, 0.25 * (1 - rc)], forearm_R: [-1.1 + 0.8 * rc, 0, 0], hand_R: [0.2, 0, 0]});
    p.laugh = 0.3 + 0.3 * rc; return p;
  },
  ustars(t) {
    // stargazing on the bed: on her back beside you under the star lights, pointing out shapes, turning to smile
    // at you, a hand reaching across for yours
    const p = MOTIONS.lie(t), lt = pT('ustars', t), c = lt % 12, pt = kf(c, [[1, 0], [1.8, 1], [4.4, 1], [5.2, 0]]), tw = Math.sin(lt * 1.4) * pt, lk = kf(c, [[6, 0], [6.8, 1], [9, 1], [9.8, 0]]);
    Object.assign(p.r, {thigh_L: [-0.5, 0, 0.04], shin_L: [0.9, 0, 0], foot_L: [0.2, 0, 0], head: [0.05, 0.3 * lk, 0], upperArm_L: [-0.15, 0, 0.3 + 0.35 * lk], forearm_L: [-0.3, 0, 0]});
    lerpR3(p.r, 'upperArm_R', [-1.55 + 0.15 * tw, 0, -0.1 + 0.15 * tw], pt); lerpR3(p.r, 'forearm_R', [-0.1, 0, 0], pt);
    p.laugh = 0.3 + 0.35 * lk; return p;
  },
  udoze(t) {
    // cuddled up with her head on your chest: on her side against you, her arm over you, talking softly for a
    // bit, then her eyes close and she dozes off
    const lt = pT('udoze', t), p = lieTogetherP(lt, -1), sl = kf(lt, [[6, 0], [9, 1]]);
    lerpR(p.r, MOTIONS.sleepside(t).r, 0.8 * sl);
    lerpR3(p.r, 'upperArm_L', [-1.25, 0, -0.1], 1); lerpR3(p.r, 'forearm_L', [-0.5, 0, 0], 1); lerpR3(p.r, 'hand_L', [0.15, 0, 0], 1);
    p.yawn = 0.35 * sl; p.laugh = 0.3 * (1 - sl); return p;
  },
  uwake(t) {
    // waking you with kisses: beside you, she leans over and kisses your cheek, your forehead, your cheek again,
    // whispering good morning, and laughs when you open your eyes
    const lt = pT('uwake', t), p = lieTogetherP(lt, -1), k = kf(lt, [[1.6, 0], [2.2, 1], [2.6, 1], [3.0, 0], [3.8, 0], [4.4, 1], [4.8, 1], [5.2, 0], [6.0, 0], [6.6, 1], [7.0, 1], [7.4, 0]]), la = kf(lt, [[8.2, 0], [8.8, 1]]);
    p.r.chest = [(p.r.chest?.[0] ?? 0) + 0.2 * k, 0, 0]; p.r.neck = [(p.r.neck?.[0] ?? 0) + 0.1 * k, 0, 0];
    p.pout = k; p.laugh = 0.3 + 0.5 * la; return p;
  },
  ufloat(t) {
    // floating together, holding hands: on her back like a star, her hand out to the side in yours, turning her
    // head to smile at you now and then
    const p = MOTIONS.floatback(t), lt = pT('ufloat', t), lk = kf(lt % 10, [[2, 0], [3, 1], [6, 1], [7, 0]]);
    p.yaw = 0; p.r.upperArm_R = [-0.25, 0, -1.25]; p.r.forearm_R = [-0.15, 0, 0]; p.r.hand_R = [0.1, 0, 0];
    p.r.head = [0.05, -0.5 * lk, 0]; p.laugh = 0.3 + 0.3 * lk; return p;
  },
  uswimto(t) {
    // splash and swim to you: treading water a few metres off she splashes you, laughing, then swims over in a few
    // strokes and wraps her arms round your neck
    const lt = pT('uswimto', t), t0 = MSTART.uswimto ?? 0, sw = kf(lt, [[4.0, 0], [4.5, 1]]), hg = kf(lt, [[6.6, 0], [7.3, 1]]);
    let p = blendPose(subM('splashplay', t0, t), subM('swimbreast', t0 + 4, t), sw);
    if (hg > 0) p = blendPose(p, {br: Math.sin(t * TAU / 3.5), gnd: 1, sw: -0.55 + 0.02 * Math.sin(lt * 2), tilt: 0.12, off: [0, 0, 0], r: {...treadR(lt), ...NECK_ARMS, head: [-0.05, 0.3, 0.15]}, laugh: 0.6}, hg);
    return p;
  },
  uclub(t) {
    // dancing with you on the club floor: grooving to the beat facing you, hands up, a spin, then arms round your
    // neck, swaying together
    const lt = pT('uclub', t), c = lt % 16, b = Math.sin(lt * TAU * 2), b2 = Math.sin(lt * TAU), up = kf(c, [[0, 0], [1, 1], [5, 1], [6, 0]]), sp = s3(Math.min(1, Math.max(0, (c - 6) / 1.2))), nk = kf(c, [[7.4, 0], [8.2, 1], [14.6, 1], [15.4, 0]]);
    const p = mixPose(Math.sin(t * TAU / 3), [
      [1, {r: {pelvis: [0.04 * b, 0.12 * b2, 0.08 * b2], abdomen: [0, -0.06 * b2, -0.04 * b2], chest: [0.03 * b, -0.1 * b2, -0.05 * b2], head: [-0.05 + 0.04 * b, 0.1 * b2, 0.06 * b2],
        thigh_L: [-0.15 - 0.1 * Math.max(0, b2), 0, 0.04], shin_L: [0.3 + 0.2 * Math.max(0, b2), 0, 0], thigh_R: [-0.15 - 0.1 * Math.max(0, -b2), 0, -0.04], shin_R: [0.3 + 0.2 * Math.max(0, -b2), 0, 0]}}],
      [Math.max(0, 1 - up - nk), {r: {upperArm_L: [-0.4, 0, 0.25], upperArm_R: [-0.4, 0, -0.25], forearm_L: [-1.4, 0, 0], forearm_R: [-1.4, 0, 0]}}],
      [up, {r: {upperArm_L: [-2.8 + 0.15 * b, 0, 0.3], upperArm_R: [-2.8 - 0.15 * b, 0, -0.3], forearm_L: [-0.5, 0, 0], forearm_R: [-0.5, 0, 0]}}],
      [nk, {r: NECK_ARMS}]]);
    p.yaw = TAU * (sp % 1); p.off = [0, -0.02 * Math.abs(b), 0]; p.laugh = 0.4 + 0.3 * up + 0.2 * nk; return p;
  },
  ueskimo(t) {
    // an Eskimo kiss: arms round your neck, she rubs her nose against yours from side to side, giggling, then a
    // quick little peck
    const lt = pT('ueskimo', t), br = Math.sin(t * TAU / 4.4), hg = kf(lt, [[0, 0], [0.9, 1]]), rb = kf(lt, [[1.2, 0], [1.5, 1], [4.0, 1], [4.3, 0]]), pk = uEskPk(lt), g = Math.abs(Math.sin(lt * 7)), w = Math.sin(lt * 7) * rb;
    const p = mixPose(br, [[hg, {r: {...NECK_ARMS, abdomen: [0.05, 0, 0], chest: [0.1 + 0.04 * pk, 0, 0], neck: [0.02, 0.12 * w, 0], head: [-0.06 + 0.04 * pk, 0.22 * w, 0.05 * w], foot_L: [0.15 + 0.3 * pk, 0, 0], foot_R: [0.15 + 0.3 * pk, 0, 0]}}]]);
    p.pout = pk; p.laugh = 0.35 + 0.45 * rb * g + 0.3 * kf(lt, [[5.6, 0], [6, 1]]); return p;
  },
  uhands(t) {
    // holding your hand: at your side, her hand in yours swinging back and forth, then she leans her head on your
    // shoulder for a while and the swinging slows
    const lt = pT('uhands', t), c = lt % 14, br = Math.sin(t * TAU / 5), ld = kf(c, [[3, 0], [4, 1], [12.5, 1], [13.5, 0]]), sg = Math.sin(lt * 2.2) * kf(lt, [[0, 0], [0.8, 1]]) * (1 - 0.6 * ld);
    const p = mixPose(br, [[1, {r: {pelvis: [0, -0.06, 0.02 * sg], chest: [0.02, -0.06, UWH.lean * -0.05 * ld], neck: [0.04 + 0.04 * ld, -0.1 - 0.05 * ld, UWH.lean * -0.18 * ld], head: [0.04 + 0.06 * ld, -0.12 - 0.08 * ld, UWH.lean * -0.28 * ld],
      upperArm_R: [-0.15 - 0.45 * sg, 0, -0.32], forearm_R: [-0.3 - 0.15 * Math.max(0, sg), 0, 0], hand_R: [0.1, 0, 0], upperArm_L: [0.05 + 0.15 * sg, 0, 0.12], forearm_L: [-0.25, 0, 0]}}]]);
    p.laugh = 0.3 + 0.25 * (1 - ld) * Math.max(0, sg); return p;
  },
  uhairtuck(t) {
    // shy: she looks down, tucks a loose strand behind her ear, then looks up at you through her lashes, bites her
    // lip, and smiles
    const lt = pT('uhairtuck', t), br = Math.sin(t * TAU / 4.6), dn = kf(lt, [[0, 0], [0.8, 1], [3.0, 1], [3.8, 0]]), tk = kf(lt, [[0.8, 0], [1.5, 1], [2.6, 1], [3.2, 0]]), up = kf(lt, [[3.2, 0], [4.0, 1]]), sm = kf(lt, [[5.6, 0], [6.3, 1]]), sw = Math.sin(lt * 0.9);
    const p = mixPose(br, [
      [1, {r: {pelvis: [0, 0.05 * sw, 0.03], chest: [0.03, 0.04 * sw, 0], thigh_L: [-0.05, 0, 0], shin_L: [0.15, 0, 0], foot_L: [0.2, 0, 0], upperArm_L: [0.1, 0, 0.12], forearm_L: [-0.5, 0, 0]}}],
      [dn, {r: {neck: [0.12, 0, 0], head: [0.25, 0.15, 0.08]}}],
      [tk, {r: {upperArm_R: [-1.05, 0.7, -0.75], forearm_R: [-2.5, 0, 0], hand_R: [0.15, 0, 0], head: [0, 0, 0.08]}}],
      [up, {r: {neck: [0.1, 0, 0], head: [0.1 - 0.12 * sm, -0.08, -0.14], upperArm_R: [0.1, 0, -0.12], forearm_R: [-0.6, 0, 0]}}]]);
    p.pout = 0.35 * up * (1 - sm); p.laugh = 0.15 + 0.2 * up + 0.4 * sm; return p;
  },
  ubrow(t) {
    // foreheads together: arms round your neck, she rests her forehead against yours, eyes down, breathing slowly,
    // whispers that she missed you, then draws back with a soft smile
    const lt = pT('ubrow', t), b = uBrowK(lt), br = Math.sin(t * TAU / 6) * (1 + 0.6 * b), sm = kf(lt, [[7.4, 0], [8.2, 1]]);
    const p = mixPose(br, [[kf(lt, [[0, 0], [0.9, 1]]), {r: {...NECK_ARMS, abdomen: [0.05, 0, 0], chest: [0.08 + 0.06 * b, 0, 0], neck: [0.06 + 0.08 * b, 0, 0], head: [0.04 + 0.2 * b, 0, 0.04 * Math.sin(lt * 0.6) * b], foot_L: [0.12, 0, 0], foot_R: [0.12, 0, 0]}}]]);
    p.laugh = 0.2 + 0.1 * b + 0.35 * sm; return p;
  },
  ucount(t) {
    // counting kisses: arms round your neck, a kiss on one cheek, the other, your nose, up on tiptoe for your
    // forehead, then she leans in for your lips, stops just short, smiles and pulls away laughing
    const lt = pT('ucount', t), br = Math.sin(t * TAU / 4.4), hg = kf(lt, [[0, 0], [0.9, 1], [6.9, 1], [7.5, 0]]), K = uCountK(lt), la = kf(lt, [[7.1, 0], [7.6, 1]]), sd = K.a - K.b;
    const p = mixPose(br, [[hg, {r: {...NECK_ARMS, abdomen: [0.05, 0, 0], chest: [0.1 + 0.06 * K.m, 0, 0.1 * sd * UWH.lean], neck: [0.04, 0.18 * sd * UWH.turn, 0.06 * sd * UWH.lean], head: [0.02 - 0.14 * K.d, 0.32 * sd * UWH.turn, 0.1 * sd * UWH.lean],
      foot_L: [0.15 + 0.5 * K.d, 0, 0], foot_R: [0.15 + 0.5 * K.d, 0, 0]}}],
      [la, {r: {head: [-0.08, 0.1, -0.1], upperArm_L: [-1.25, 0, -0.32], forearm_L: [-2.2, 0, 0], upperArm_R: [0.2, 0, -0.15], forearm_R: [-0.4, 0, 0]}}]]);
    p.off = [0, 0.04 * K.d, 0]; p.pout = Math.max(K.a, K.b, K.c, K.d, 0.5 * K.e); p.laugh = 0.3 + 0.6 * la + 0.2 * K.e; return p;
  },
  ujump(t) {
    // into your arms: a little crouch, a hop up, her arms round your neck and her legs round your waist, and you
    // spin her round once, both laughing, before she slides back down
    const lt = pT('ujump', t), br = Math.sin(t * TAU / 3.6), cr = kf(lt, [[0, 0], [0.5, 1], [0.75, 0]]), up = uJumpK(lt), g = Math.abs(Math.sin(lt * 8));
    const p = mixPose(br, [
      [cr, {r: {pelvis: [0.15, 0, 0], abdomen: [0.1, 0, 0], thigh_L: [-0.6, 0, 0], thigh_R: [-0.6, 0, 0], shin_L: [1.0, 0, 0], shin_R: [1.0, 0, 0], foot_L: [-0.3, 0, 0], foot_R: [-0.3, 0, 0], upperArm_L: [0.4, 0, 0.2], upperArm_R: [0.4, 0, -0.2]}}],
      [up, {r: {...NECK_ARMS, abdomen: [0.06, 0, 0], chest: [0.08, 0, 0], neck: [0.04, 0.2, 0], head: [0.06 + 0.06 * g, 0.35, 0.15], thigh_L: [-1.25, 0, 0.35], thigh_R: [-1.25, 0, -0.35], shin_L: [1.5, 0, 0], shin_R: [1.5, 0, 0], foot_L: [0.6, 0, 0], foot_R: [0.6, 0, 0]}}]]);
    p.air = 0.3 * up; p.yaw = uJumpSpin(lt); p.laugh = 0.35 + 0.55 * up * g; return p;
  },
  uconfess(t) {
    // a shy confession: eyes down, fiddling with her fingers, a whisper that she likes you, then she hides her face
    // against your chest, hands on it, giggling
    const lt = pT('uconfess', t), br = Math.sin(t * TAU / 4), fd = kf(lt, [[0, 0], [0.7, 1], [3.6, 1], [4.2, 0]]), fg = Math.sin(lt * 6), lk = kf(lt, [[2.0, 0], [2.4, 1], [3.4, 1], [3.8, 0]]), hd = uConfK(lt), g = Math.abs(Math.sin(lt * 7));
    const p = mixPose(br, [
      [fd, {r: {chest: [0.06, 0.05 * Math.sin(lt * 1.5), 0], neck: [0.12, 0, 0], head: [0.28 - 0.3 * lk, 0.12 * (1 - lk), 0.08], upperArm_L: [-0.45, 0, -0.22], upperArm_R: [-0.45, 0, 0.22], forearm_L: [-1.25 + 0.08 * fg, 0, 0], forearm_R: [-1.25 - 0.08 * fg, 0, 0],
        hand_L: [0.2 * fg, 0, 0], hand_R: [-0.2 * fg, 0, 0], foot_L: [0.15, 0, 0], thigh_L: [-0.06, 0, 0.04], shin_L: [0.18, 0, 0]}}],
      [hd, {r: {abdomen: [0.06, 0, 0], chest: [0.14, 0, 0], neck: [0.15, 0, 0], head: [0.35 + 0.05 * g, 0.15, 0.1], upperArm_L: [-1.0, 0, -0.32], upperArm_R: [-1.0, 0, 0.32], forearm_L: [-1.7, 0, 0], forearm_R: [-1.7, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0], foot_L: [0.2, 0, 0], foot_R: [0.2, 0, 0]}}]]);
    p.laugh = 0.2 + 0.2 * lk + 0.45 * hd * g; p.pout = 0.25 * fd * (1 - lk); return p;
  },
  unote(t) {
    // a love note: she draws on her palm with a fingertip, turns her hand to show you the heart there, then kisses
    // her fingertips and blows the kiss over it to you
    const lt = pT('unote', t), br = Math.sin(t * TAU / 4.6), dr = kf(lt, [[0.2, 0], [0.9, 1], [3.0, 1], [3.5, 0]]), sh = kf(lt, [[3.2, 0], [3.8, 1], [7.4, 1], [8.0, 0]]), lip = kf(lt, [[5.0, 0], [5.4, 1], [5.9, 1], [6.1, 0]]), bl = kf(lt, [[6.0, 0], [6.3, 1], [6.9, 1], [7.3, 0]]), wg = Math.sin(lt * 9) * dr;
    const p = mixPose(br, [
      [dr, {r: {chest: [0.06, 0, 0], neck: [0.12, 0, 0], head: [0.3, 0, 0], upperArm_L: [-0.75, 0, -0.32], forearm_L: [-1.25, 0, 0], hand_L: [-0.6, 0, 0], upperArm_R: [-0.75, 0, 0.2], forearm_R: [-1.35 + 0.08 * wg, 0, 0], hand_R: [0.25 + 0.15 * wg, 0, 0]}}],
      [sh, {r: {head: [-0.04, 0, -0.1], upperArm_L: [-1.1, 0, -0.35], forearm_L: [-0.75, 0, 0], hand_L: [-1.0, 0, 0]}}],
      [lip, {r: {upperArm_R: [-1.3, 0, 0.36], forearm_R: [-2.3, 0, 0], hand_R: [0.1, 0, 0]}}],
      [bl, {r: {upperArm_R: [-0.6, 0, -1.0], forearm_R: [-0.4, 0, 0], hand_R: [-0.3, 0, 0]}}]]);
    p.pout = lip + 0.8 * bl; p.laugh = 0.25 + 0.35 * sh * Math.max(0, 1 - lip - bl); return p;
  },
  utray(t) {
    // breakfast in bed: kneeling on the bed by the tray she brought you, she holds a strawberry up to your lips,
    // then claps her hands under her chin and laughs as you take it
    const p = MOTIONS.seiza(t), lt = pT('utray', t), c = lt % 10, of = kf(c, [[1, 0], [1.8, 1], [4.4, 1], [5.0, 0]]), la = kf(c, [[4.8, 0], [5.2, 1], [6.8, 1], [7.4, 0]]), g = Math.abs(Math.sin(lt * 8));
    lerpR3(p.r, 'upperArm_R', [-1.55, 0, 0.35], of); lerpR3(p.r, 'forearm_R', [-0.65, 0, 0], of); lerpR3(p.r, 'hand_R', [0.25, 0, 0], of);
    lerpR3(p.r, 'chest', [0.1, 0, 0], of); lerpR3(p.r, 'head', [-0.02, 0, -0.1], of);
    lerpR3(p.r, 'upperArm_L', [-1.0, 0, -0.32], la); lerpR3(p.r, 'upperArm_R', [-1.0, 0, 0.32], la); lerpR3(p.r, 'forearm_L', [-2.1, 0, 0], la); lerpR3(p.r, 'forearm_R', [-2.1, 0, 0], la);
    p.laugh = 0.3 + 0.5 * la * g + 0.1 * of; return p;
  },
  uhairbrush(t) {
    // you brush her hair: sitting on the edge of the bed with her back to you, her head tipping back a little with
    // each stroke, a happy sigh now and then
    const p = MOTIONS.sit(t), lt = pT('uhairbrush', t), k = (lt % 2.4) / 2.4, st = Math.sin(Math.PI * Math.min(1, k / 0.75));
    Object.assign(p.r, {neck: [-0.08 * st, 0, 0], head: [0.12 - 0.14 * st, 0.06 * Math.sin(lt * 0.4), 0.04 * Math.sin(lt * 0.3)], chest: [-0.03 * st, 0, 0], upperArm_L: [-0.25, 0, 0.12], upperArm_R: [-0.25, 0, -0.12], forearm_L: [-1.0, 0, 0], forearm_R: [-1.0, 0, 0]});
    p.laugh = 0.3 + 0.1 * st; return p;
  },
  ufort(t) {
    // a blanket fort: on her side facing you under the duvet held up over you both, giggling, whispering secrets,
    // a finger to her lips
    const lt = pT('ufort', t), c = lt % 12, p = lieTogetherP(lt, -1), sh = kf(c, [[5, 0], [5.6, 1], [7.4, 1], [8, 0]]), g = Math.abs(Math.sin(lt * 7));
    lerpR3(p.r, 'upperArm_L', [-1.3, 0, -0.36], sh); lerpR3(p.r, 'forearm_L', [-2.3, 0, 0], sh);
    p.laugh = 0.35 + 0.4 * g * kf(c, [[0, 1], [3, 1], [4, 0], [8.5, 0], [9, 1], [12, 1]]); p.pout = 0.4 * sh; return p;
  },
  urain(t) {
    // the rainy window: she draws a heart in the mist on the glass with a fingertip, looks at it, then leans back
    // against you with your arms round her, and you both watch the rain
    const lt = pT('urain', t), br = Math.sin(t * TAU / 5), sw = Math.sin(lt * 0.5), dr = kf(lt, [[0.3, 0], [1.1, 1], [3.8, 1], [4.4, 0]]), hp = uRainH(lt) * TAU, lb = kf(lt, [[4.4, 0], [5.4, 1]]);
    const hx = Math.pow(Math.sin(hp), 3), hy = (13 * Math.cos(hp) - 5 * Math.cos(2 * hp) - 2 * Math.cos(3 * hp) - Math.cos(4 * hp)) / 16;
    const p = mixPose(br, [
      [dr, {r: {chest: [0.06, 0.1, 0], neck: [0.04, 0.05, 0], head: [0.06, 0.08, 0], upperArm_R: [-1.25 - 0.12 * hy, 0, -0.05 + 0.14 * hx], forearm_R: [-0.35, 0, 0], hand_R: [-0.2, 0, 0], upperArm_L: [-0.1, 0, 0.1], forearm_L: [-0.3, 0, 0]}}],
      [lb, {r: {pelvis: [-0.04, 0, 0.02 * sw], abdomen: [-0.06, 0, 0], chest: [-0.08, 0, 0.03 * sw], neck: [-0.06, -0.1, 0.06], head: [-0.06, -0.25, 0.18],
        upperArm_L: [-0.35, 0, -0.12], upperArm_R: [-0.35, 0, 0.12], forearm_L: [-1.0, 0, 0], forearm_R: [-1.0, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0]}}]]);
    p.laugh = 0.2 + 0.3 * lb; return p;
  },
  utuckin(t) {
    // tucking you in: by the bed she pulls the cover up to your chin, leans down and kisses your forehead,
    // whispers goodnight, and reaches over to switch off the lamp
    const lt = pT('utuckin', t), br = Math.sin(t * TAU / 4.8), pl = kf(lt, [[0, 0], [0.8, 1], [3.0, 1], [3.6, 0]]), py = kf(lt, [[0.8, 0], [2.6, 1]]), ks = uTuckK(lt), lp = kf(lt, [[6.6, 0], [7.2, 1], [8.0, 1], [8.6, 0]]);
    const p = mixPose(br, [
      [pl, {r: {abdomen: [0.25 - 0.1 * py, 0, 0], chest: [0.3 - 0.1 * py, 0, 0], head: [0.25, 0, 0], upperArm_L: [-0.9 - 0.4 * py, 0, -0.15], upperArm_R: [-0.9 - 0.4 * py, 0, 0.15], forearm_L: [-0.4, 0, 0], forearm_R: [-0.4, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0]}}],
      [ks, {r: {pelvis: [0.15, 0, 0], abdomen: [0.45, 0, 0], chest: [0.55, 0, 0], neck: [0.2, 0, 0], head: [0.2, 0, 0], upperArm_L: [-0.5, 0, 0.1], upperArm_R: [-0.7, 0, -0.1], forearm_L: [-0.3, 0, 0], forearm_R: [-0.6, 0, 0]}}],
      [lp, {r: {chest: [0.1, -0.25, 0], head: [0, -0.3, 0], upperArm_R: [-1.2, 0, -0.5], forearm_R: [-0.3, 0, 0]}}]]);
    p.pout = ks; p.laugh = 0.3 + 0.15 * (1 - ks); return p;
  },
  uedge(t) {
    // sunset on the edge with you: sitting with her feet in the water, her head on your shoulder, kicking her
    // feet slowly, a contented sigh now and then
    const p = MOTIONS.pooledge(t), lt = pT('uedge', t), sg = Math.max(0, Math.sin(lt * 0.45)) ** 6, k = kf(lt, [[0, 0], [1.2, 1]]);
    lerpR3(p.r, 'chest', [0.03, -0.08, UWH.lean * -0.08], k); lerpR3(p.r, 'neck', [0.1, -0.15, UWH.lean * -0.2], k); lerpR3(p.r, 'head', [0.12, -0.2, UWH.lean * -0.3], k);
    lerpR3(p.r, 'upperArm_L', [-0.6, 0, -0.5], k); lerpR3(p.r, 'forearm_L', [-0.9, 0, 0], k);
    p.br *= 1 + sg; p.laugh = 0.3 + 0.1 * sg; return p;
  },
  upiggy(t) {
    // a piggyback through the water: on your back, arms round your neck from behind and legs round you, her chin
    // on your shoulder, laughing as you wade across the pool
    const lt = pT('upiggy', t), r = treadR(lt), k = kf(lt, [[0, 0], [1.2, 1]]), g = Math.abs(Math.sin(lt * 6)), sw = Math.sin(lt * 2.4);
    const P = {pelvis: [0.15, 0, 0.03 * sw], abdomen: [0.08, 0, 0], chest: [0.16, 0, 0.03 * sw], neck: [0.06, -0.12, -0.14], head: [0.02 + 0.05 * g, -0.4, -0.2],
      upperArm_L: [-1.2, 0, -0.55], upperArm_R: [-1.2, 0, 0.55], forearm_L: [-1.55, 0, 0], forearm_R: [-1.55, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0],
      thigh_L: [-1.1, 0, 0.45], thigh_R: [-1.1, 0, -0.45], shin_L: [1.2, 0, 0], shin_R: [1.2, 0, 0], foot_L: [0.5, 0, 0], foot_R: [0.5, 0, 0]};
    for (const n in P) lerpR3(r, n, P[n], k);
    return {br: Math.sin(t * TAU / 3), gnd: 1, sw: -0.58 + 0.2 * k + 0.03 * Math.sin(lt * 4.8), tilt: 0.12 * (1 - k), off: [0, 0, 0], r, laugh: 0.4 + 0.4 * g};
  },
  udip(t) {
    // an underwater kiss: treading water close to you, a deep breath, you both duck under, bubbles, a kiss, and you
    // come up laughing
    const lt = pT('udip', t), r = treadR(lt), dp = uDipK(lt), ks = uDipKs(lt), bth = kf(lt, [[0.8, 0], [1.3, 1], [1.7, 1], [2.0, 0]]), la = kf(lt, [[6.0, 0], [6.4, 1], [8, 1], [8.6, 0.4]]), g = Math.abs(Math.sin(lt * 8));
    Object.assign(r, {head: [-0.15 * bth + 0.06 * ks - 0.1 * la * g, 0, 0], chest: [-0.1 * bth + 0.08 * ks, 0, 0]});
    for (const sd of ['L', 'R']) { lerpR3(r, 'upperArm_' + sd, NECK_ARMS['upperArm_' + sd], ks); lerpR3(r, 'forearm_' + sd, NECK_ARMS['forearm_' + sd], ks); }
    return {br: 0.8 * Math.sin(t * TAU / 3.5) + bth, gnd: 1, sw: -0.58 - 0.95 * dp + 0.022 * Math.sin(lt * TAU / 0.55), tilt: 0.16, off: [0, 0, 0], r, pout: ks + 0.5 * bth, laugh: 0.2 + 0.6 * la};
  },
  uspot(t) {
    // spotted across the room: dancing on her own, she catches your eye, holds it with a slow smile, beckons you
    // with a finger, dances her way over and puts her arms round your neck
    const lt = pT('uspot', t), b = Math.sin(lt * TAU * 2), b2 = Math.sin(lt * TAU), lk = kf(lt, [[0.8, 0], [1.5, 1]]), sm = kf(lt, [[1.5, 0], [3, 1]]), bk = kf(lt, [[3.0, 0], [3.4, 1], [4.6, 1], [5.0, 0]]),
      wk = kf(lt, [[4.6, 0], [5.0, 1], [8.0, 1], [8.4, 0]]), nk = kf(lt, [[8.0, 0], [8.8, 1]]), st = Math.sin(lt * TAU * 1.1), cu = Math.max(0, Math.sin(lt * 9));
    const p = mixPose(Math.sin(t * TAU / 3), [
      [1, {r: {pelvis: [0.04 * b, 0.12 * b2, 0.08 * b2], abdomen: [0, -0.06 * b2, -0.04 * b2], chest: [0.03 * b, -0.1 * b2, -0.05 * b2], head: [-0.03, 0.5 * (1 - lk) + 0.06 * b2, 0.05 * b2]}}],
      [1 - wk, {r: {thigh_L: [-0.15 - 0.1 * Math.max(0, b2), 0, 0.04], shin_L: [0.3 + 0.2 * Math.max(0, b2), 0, 0], thigh_R: [-0.15 - 0.1 * Math.max(0, -b2), 0, -0.04], shin_R: [0.3 + 0.2 * Math.max(0, -b2), 0, 0]}}],
      [wk, {r: {thigh_L: [-0.45 * Math.max(0, st), 0, 0.03], shin_L: [0.6 * Math.max(0, st), 0, 0], thigh_R: [-0.45 * Math.max(0, -st), 0, -0.03], shin_R: [0.6 * Math.max(0, -st), 0, 0], pelvis: [0, 0, 0.1 * st]}}],
      [Math.max(0, 1 - bk - nk), {r: {upperArm_L: [-0.4, 0, 0.25], upperArm_R: [-0.4, 0, -0.25], forearm_L: [-1.4, 0, 0], forearm_R: [-1.4, 0, 0]}}],
      [bk, {r: {upperArm_R: [-1.2, 0, -0.2], forearm_R: [-0.5 - 0.6 * cu, 0, 0], hand_R: [0.5 * cu, 0, 0], upperArm_L: [-0.4, 0, 0.25], forearm_L: [-1.4, 0, 0], head: [-0.06, 0, -0.08]}}],
      [nk, {r: NECK_ARMS}]]);
    p.laugh = 0.1 + 0.45 * sm; p.pout = 0.2 * sm * (1 - nk); return p;
  },
  uclubwh(t) {
    // a whisper over the music: still moving to the beat, she leans in to your ear, says something, and pulls back
    // laughing
    const p = subM('uwhisper', MSTART.uclubwh ?? 0, t), lt = pT('uclubwh', t), b = Math.sin(lt * TAU * 2), b2 = Math.sin(lt * TAU);
    Object.assign(p.r, {pelvis: [0.04 * b, 0.1 * b2, 0.06 * b2], thigh_L: [-0.12 - 0.08 * Math.max(0, b2), 0, 0.04], shin_L: [0.25 + 0.15 * Math.max(0, b2), 0, 0], thigh_R: [-0.12 - 0.08 * Math.max(0, -b2), 0, -0.04], shin_R: [0.25 + 0.15 * Math.max(0, -b2), 0, 0]});
    return p;
  },
  ulast(t) {
    // the last dance: the lights down low, a slow song, her arms round you and her head resting on your chest,
    // swaying slowly round together
    const lt = pT('ulast', t), sw = Math.sin(lt * 1.1), k = kf(lt, [[0, 0], [1.4, 1]]), br = Math.sin(t * TAU / 5.5);
    const p = mixPose(br, [[k, {r: {upperArm_L: [-1.2, 0, -0.5], upperArm_R: [-1.2, 0, 0.5], forearm_L: [-1.5, 0, 0], forearm_R: [-1.5, 0, 0], hand_L: [0.15, 0, 0], hand_R: [0.15, 0, 0],
      pelvis: [0, 0.05 * sw, 0.04 * sw], abdomen: [0.06, 0, -0.03 * sw], chest: [0.12, -0.03 * sw, 0], neck: [0.12, 0.35, 0.1], head: [0.18, 0.55, 0.25],
      thigh_L: [-0.08 * Math.max(0, sw), 0, 0], shin_L: [0.2 * Math.max(0, sw), 0, 0], thigh_R: [-0.08 * Math.max(0, -sw), 0, 0], shin_R: [0.2 * Math.max(0, -sw), 0, 0]}}]]);
    p.yaw = uLastRot(lt); p.laugh = 0.25; return p;
  },
  ucheek(t) {
    // her hand on your cheek: she cups it, strokes it with her thumb, looks into your eyes and smiles softly
    const lt = pT('ucheek', t), br = Math.sin(t * TAU / 5), k = kf(lt, [[0, 0], [1, 1], [5.6, 1], [6.4, 0]]), st = Math.sin(lt * 2) * 0.05 * k, sm = kf(lt, [[2.5, 0], [3.5, 1]]);
    const p = mixPose(br, [[k, {r: {abdomen: [0.03, 0, 0], chest: [0.05, 0, 0], head: [-0.08, 0.05, -0.12 * sm], upperArm_R: UFACE.ua(-1), forearm_R: [UFACE.fa + st, 0, 0], hand_R: [0.15, -0.5, 0], upperArm_L: [0.1, 0, 0.12], forearm_L: [-0.4, 0, 0], foot_L: [0.1, 0, 0], foot_R: [0.1, 0, 0]}}]]);
    p.laugh = 0.15 + 0.35 * sm; return p;
  },
  ufixhair(t) {
    // fixing your hair: up on her toes she smooths it back with both hands, tilts her head to look, one more touch,
    // and a pleased nod
    const lt = pT('ufixhair', t), br = Math.sin(t * TAU / 4.6), up = kf(lt, [[0, 0], [0.8, 1], [2.8, 1], [3.3, 0], [3.9, 0], [4.3, 1], [4.9, 1], [5.3, 0]]), sm = Math.sin(lt * 3) * up, lk = Math.min(1, kf(lt, [[3.1, 0], [3.5, 1], [3.9, 0]]) + kf(lt, [[5.2, 0], [5.6, 1]]));
    const p = mixPose(br, [[up, {r: {chest: [-0.04, 0, 0], head: [-0.2, 0, 0], upperArm_L: [-2.3, 0, -0.35], upperArm_R: [-2.3, 0, 0.35], forearm_L: [-0.5 - 0.15 * sm, 0, 0], forearm_R: [-0.5 + 0.15 * sm, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0], foot_L: [0.45, 0, 0], foot_R: [0.45, 0, 0]}}],
      [lk, {r: {head: [-0.05, 0.12, -0.2], upperArm_L: [0.1, 0, 0.12], upperArm_R: [0.1, 0, -0.12], forearm_L: [-0.5, 0, 0], forearm_R: [-0.5, 0, 0]}}]]);
    p.off = [0, 0.03 * up, 0]; p.laugh = 0.25 + 0.35 * lk; return p;
  },
  utease(t) {
    // a tease: arms round your neck she leans in slowly for a kiss, stops a breath away, then turns her face away
    // laughing
    const lt = pT('utease', t), br = Math.sin(t * TAU / 4.4), hg = kf(lt, [[0, 0], [0.8, 1]]), k = uTeaseK(lt), aw = kf(lt, [[2.8, 0], [3.3, 1]]), g = Math.abs(Math.sin(lt * 8));
    const p = mixPose(br, [[hg, {r: {...NECK_ARMS, abdomen: [0.04, 0, 0], chest: [0.08 + 0.08 * k, 0, 0], neck: [-0.04 * k, UWH.turn * 0.25 * aw, 0], head: [-0.06 + 0.04 * k + 0.12 * aw, UWH.turn * 0.55 * aw, UWH.lean * 0.15 * aw], foot_L: [0.15 + 0.3 * k, 0, 0], foot_R: [0.15 + 0.3 * k, 0, 0]}}]]);
    p.pout = 0.7 * k * (1 - aw); p.laugh = 0.25 + 0.7 * aw * g; return p;
  },
  uflutter(t) {
    // butterfly kisses: her face against your cheek, fluttering her lashes on it, giggling
    const lt = pT('uflutter', t), br = Math.sin(t * TAU / 4.4), ap = kf(lt, [[0, 0], [1, 1], [4.6, 1], [5.4, 0]]), fl = Math.sin(lt * 22) * kf(lt, [[1.2, 0], [1.4, 1], [4.2, 1], [4.4, 0]]), g = Math.abs(Math.sin(lt * 6));
    const p = mixPose(br, [[ap, {r: {...NECK_ARMS, abdomen: [0.06, 0, 0], chest: [0.12, 0, UWH.lean * 0.12], neck: [0.05, UWH.turn * 0.2, UWH.lean * 0.1], head: [0.04 + 0.025 * fl, UWH.turn * 0.32, UWH.lean * 0.12], foot_L: [0.15, 0, 0], foot_R: [0.15, 0, 0]}}]]);
    p.laugh = 0.3 + 0.5 * g * ap; return p;
  },
  ubighug(t) {
    // a long hug: her arms wrapped round you, her cheek against yours, rocking slowly side to side, humming
    const lt = pT('ubighug', t), br = Math.sin(t * TAU / 5.5), k = kf(lt, [[0, 0], [1.2, 1]]), sw = Math.sin(lt * 1.0), sq = Math.max(0, Math.sin(lt * 0.6)) ** 8;
    const p = mixPose(br, [[k, {r: {pelvis: [0, 0.04 * sw, 0.05 * sw], abdomen: [0.06, 0, 0.03 * sw], chest: [0.12 + 0.04 * sq, 0, 0.04 * sw], neck: [0.08, 0.25, 0], head: [0.12, 0.5, 0.25],
      upperArm_L: [-1.25, 0, -0.55 - 0.08 * sq], upperArm_R: [-1.25, 0, 0.55 + 0.08 * sq], forearm_L: [-1.6, 0, 0], forearm_R: [-1.6, 0, 0], hand_L: [0.15, 0, 0], hand_R: [0.15, 0, 0], foot_L: [0.12, 0, 0], foot_R: [0.12, 0, 0]}}]]);
    p.laugh = 0.3 + 0.15 * sq; return p;
  },
  uname(t) {
    // writing on your chest: with a fingertip she traces letters on it, eyes down, biting back a smile, then looks
    // up, hands on her hips, and asks if you can guess what she wrote
    const lt = pT('uname', t), br = Math.sin(t * TAU / 4.6), k = kf(lt, [[0, 0], [0.8, 1], [4.6, 1], [5.2, 0]]), tx = Math.sin(lt * 5), ty = Math.sin(lt * 3.3 + 1), lk = kf(lt, [[4.4, 0], [5, 1]]);
    const p = mixPose(br, [[k, {r: {chest: [0.06, 0, 0], neck: [0.1, 0, 0], head: [0.22, 0, 0], upperArm_R: [-1.25 + 0.08 * ty, 0, 0.45 + 0.1 * tx], forearm_R: [-0.65, 0, 0], hand_R: [0.1, 0, 0], upperArm_L: [-0.3, 0, -0.2], forearm_L: [-1.4, 0, 0]}}],
      [lk, {r: {head: [-0.1, 0.06, -0.12], upperArm_L: [0.2, 0, 0.5], forearm_L: [-1.65, 0, 0], upperArm_R: [0.2, 0, -0.5], forearm_R: [-1.65, 0, 0]}}]]);
    p.laugh = 0.25 + 0.15 * k + 0.4 * lk; p.pout = 0.25 * k * (1 - lk); return p;
  },
  upinky(t) {
    // a pinky promise: she holds up her little finger, hooks it round yours, shakes on it and whispers
    const lt = pT('upinky', t), br = Math.sin(t * TAU / 4.6), k = kf(lt, [[0.3, 0], [1.1, 1], [5.0, 1], [5.6, 0]]), sh = Math.sin(lt * 9) * kf(lt, [[2.4, 0], [2.6, 1], [3.6, 1], [3.8, 0]]);
    const p = mixPose(br, [[k, {r: {chest: [0.04, 0, 0], head: [0.04, 0, -0.1], upperArm_R: [-1.25 - 0.06 * sh, 0, 0.3], forearm_R: [-1.0, 0, 0], hand_R: [-0.2, 0, 0], upperArm_L: [-0.2, 0, -0.25], forearm_L: [-1.5, 0, 0]}}]]);
    p.laugh = 0.3 + 0.3 * kf(lt, [[4, 0], [4.6, 1]]); return p;
  },
  usway(t) {
    // swaying with no music: both your hands in hers, swaying slowly from side to side, smiling up at you
    const lt = pT('usway', t), br = Math.sin(t * TAU / 5), sw = Math.sin(lt * 1.2), k = kf(lt, [[0, 0], [1, 1]]);
    const p = mixPose(br, [[k, {r: {pelvis: [0, 0.06 * sw, 0.06 * sw], abdomen: [0, -0.03 * sw, -0.03 * sw], chest: [0.02, -0.04 * sw, -0.02 * sw], head: [-0.08, 0.06 * sw, -0.08 * sw],
      upperArm_L: [-0.7, 0, -0.1], upperArm_R: [-0.7, 0, 0.1], forearm_L: [-0.45, 0, 0], forearm_R: [-0.45, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0],
      thigh_L: [-0.08 * Math.max(0, sw), 0, 0], shin_L: [0.2 * Math.max(0, sw), 0, 0], thigh_R: [-0.08 * Math.max(0, -sw), 0, 0], shin_R: [0.2 * Math.max(0, -sw), 0, 0]}}]]);
    p.laugh = 0.35 + 0.1 * sw; return p;
  },
  ureadto(t) {
    // reading to you: lying back with her head on your chest, a book held up over her, reading aloud softly,
    // turning a page now and then and glancing up at you with a smile
    const p = MOTIONS.lie(t), lt = pT('ureadto', t), c = lt % 11, pg = kf(c, [[6, 0], [6.3, 1], [6.8, 1], [7.1, 0]]), lk = kf(c, [[8.4, 0], [8.9, 1], [10, 1], [10.5, 0]]);
    Object.assign(p.r, {head: [-0.1 - 0.12 * lk, 0, 0], upperArm_L: [-1.35, 0, -0.25 + 0.3 * pg], forearm_L: [-1.0, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-1.35, 0, 0.25], forearm_R: [-1.0, 0, 0], hand_R: [0.2, 0, 0], thigh_L: [-0.45, 0, 0.04], shin_L: [0.85, 0, 0]});
    p.laugh = 0.25 + 0.4 * lk; return p;
  },
  upillowtalk(t) {
    // pillow talk: on her side facing you, playing with your fingers between you, whispering about her day,
    // giggling
    const lt = pT('upillowtalk', t), p = lieTogetherP(lt, -1), w = Math.sin(lt * 3);
    lerpR3(p.r, 'upperArm_L', [-1.15, 0, -0.05], 1); lerpR3(p.r, 'forearm_L', [-0.55 + 0.1 * w, 0, 0], 1); lerpR3(p.r, 'hand_L', [0.2 + 0.2 * w, 0.2 * Math.sin(lt * 2.1), 0], 1);
    p.laugh = 0.3 + 0.35 * Math.max(0, Math.sin(lt * 0.9)) ** 3; return p;
  },
  ucoffee(t) {
    // morning coffee at the window: she hands you a mug, keeps one herself, sips, and leans her head on your
    // shoulder to watch the sun come up
    const lt = pT('ucoffee', t), br = Math.sin(t * TAU / 5), of = kf(lt, [[0.4, 0], [1.2, 1], [2.4, 1], [3.0, 0]]), sp = kf(lt % 9, [[4, 0], [4.6, 1], [5.6, 1], [6.2, 0]]) * kf(lt, [[3, 0], [3.5, 1]]), ld = kf(lt, [[3.2, 0], [4.2, 1]]);
    const p = mixPose(br, [
      [1 - sp, {r: {upperArm_L: [-0.55, 0, -0.3], forearm_L: [-1.5, 0, 0], hand_L: [0.1, 0, 0]}}],
      [of, {r: {chest: [0, -0.3, 0], head: [0, -0.4, 0], upperArm_R: [-1.2, 0, -0.5], forearm_R: [-0.4, 0, 0]}}],
      [ld, {r: {neck: [0.06, -0.12, UWH.lean * -0.15], head: [0.08, -0.15, UWH.lean * -0.25], upperArm_R: [-0.4, 0, 0.2], forearm_R: [-1.5, 0, 0]}}],
      [sp, {r: {head: [-0.06, 0, 0], upperArm_L: [-1.3, 0, -0.36], forearm_L: [-2.2, 0, 0]}}]]);
    p.laugh = 0.25 + 0.15 * ld; return p;
  },
  umirror2(t) {
    // the two of you in the mirror: standing in front of you she pulls your arms round her, holds them there, leans
    // back against you and smiles at your reflection
    const lt = pT('umirror2', t), br = Math.sin(t * TAU / 5), sw = Math.sin(lt * 0.7), k = kf(lt, [[0, 0], [1.2, 1]]), lk = kf(lt % 10, [[3, 0], [3.6, 1], [6, 1], [6.6, 0]]);
    const p = mixPose(br, [[k, {r: {pelvis: [-0.04, 0.04 * sw, 0.02 * sw], abdomen: [-0.05, 0, 0], chest: [-0.07, 0.03 * sw, 0], neck: [-0.05, -0.1 * lk, 0.05 * lk], head: [-0.04, -0.3 * lk, 0.14 * lk],
      upperArm_L: [-0.45, 0, -0.25], upperArm_R: [-0.45, 0, 0.25], forearm_L: [-1.55, 0, 0], forearm_R: [-1.55, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0]}}]]);
    p.laugh = 0.35 + 0.25 * lk; return p;
  },
  umovie(t) {
    // a film on the sofa: curled up against you, her head on your shoulder; at the scary part she jumps, grabs your
    // arm and hides her face, then laughs at herself
    const p = MOTIONS.usofa(t), lt = pT('umovie', t), c = lt % 14, jp = kf(c, [[8, 0], [8.2, 1], [9.4, 1], [10, 0]]), la = kf(c, [[9.6, 0], [10, 1], [11, 1], [11.6, 0]]);
    lerpR3(p.r, 'head', [0.25, -0.55, UWH.lean * -0.2], jp); lerpR3(p.r, 'chest', [0.08, -0.2, UWH.lean * -0.12], jp);
    lerpR3(p.r, 'upperArm_L', [-1.0, 0, -0.55], jp); lerpR3(p.r, 'forearm_L', [-1.6, 0, 0], jp);
    p.laugh = (p.laugh ?? 0.3) + 0.5 * la; return p;
  },
  usocks(t) {
    // dancing in socks: a run and a slide across the floor toward you with her arms out, a wobble, a laugh, then a
    // silly dance and a beckon to come and join her
    const lt = pT('usocks', t), sl = kf(lt, [[0.2, 0], [0.5, 1], [2.0, 1], [2.4, 0]]), wb = Math.sin(lt * 10) * kf(lt, [[1.8, 0], [2.0, 1], [2.6, 0]]), dn = kf(lt, [[2.4, 0], [3.0, 1]]), b = Math.sin(lt * TAU * 1.6), b2 = Math.sin(lt * TAU * 0.8),
      bk = kf(lt % 8, [[5, 0], [5.4, 1], [6.6, 1], [7, 0]]) * dn, cu = Math.max(0, Math.sin(lt * 9));
    const p = mixPose(Math.sin(t * TAU / 3), [
      [sl, {r: {pelvis: [0.1, 0.4, 0], chest: [0.05, -0.3, 0.1 * wb], head: [-0.05, -0.2, 0], upperArm_L: [-0.1, 0, 1.3 + 0.2 * wb], upperArm_R: [-0.1, 0, -1.3 + 0.2 * wb], forearm_L: [-0.2, 0, 0], forearm_R: [-0.2, 0, 0], thigh_L: [-0.3, 0, 0.1], shin_L: [0.5, 0, 0], thigh_R: [-0.2, 0, -0.1], shin_R: [0.4, 0, 0]}}],
      [dn * (1 - bk), {r: {pelvis: [0.05 * b, 0.25 * b2, 0.1 * b2], chest: [0.05 * b, -0.2 * b2, 0], head: [0.1 * b, 0.25 * b2, 0.15 * b2], upperArm_L: [-1.4 - 0.5 * b, 0, 0.5], upperArm_R: [-1.4 + 0.5 * b, 0, -0.5], forearm_L: [-1.2, 0, 0], forearm_R: [-1.2, 0, 0],
        thigh_L: [-0.3 * Math.max(0, b2), 0, 0], shin_L: [0.6 * Math.max(0, b2), 0, 0], thigh_R: [-0.3 * Math.max(0, -b2), 0, 0], shin_R: [0.6 * Math.max(0, -b2), 0, 0]}}],
      [bk, {r: {upperArm_R: [-1.2, 0, -0.2], forearm_R: [-0.5 - 0.6 * cu, 0, 0], hand_R: [0.5 * cu, 0, 0], upperArm_L: [0.2, 0, 0.5], forearm_L: [-1.65, 0, 0], head: [-0.06, 0, -0.1], pelvis: [0, 0, 0.08]}}]]);
    p.laugh = 0.4 + 0.5 * dn; return p;
  },
  uwrestle(t) {
    // a play fight on the bed: kneeling over you she pins your wrists and laughs that she wins, you push back and
    // she tumbles over sideways giggling, then comes back at you tickling
    const p = MOTIONS.seiza(t), lt = pT('uwrestle', t), c = lt % 12, pin = kf(c, [[0, 0], [0.8, 1], [4.6, 1], [5.2, 0]]), st = Math.sin(lt * 5) * kf(c, [[1.6, 0], [2, 1], [3.6, 1], [4, 0]]), tb = kf(c, [[5, 0], [5.6, 1], [7.2, 1], [7.8, 0]]),
      tk = kf(c, [[7.8, 0], [8.4, 1], [11.2, 1], [11.8, 0]]), dart = 0.5 + 0.5 * Math.sin(lt * 4.2), g = Math.abs(Math.sin(lt * 8));
    lerpR(p.r, {pelvis: [0.15, 0.05 * st, 0], abdomen: [0.3, 0, 0.05 * st], chest: [0.45, 0, 0.06 * st], neck: [-0.1, 0, 0], head: [-0.25, 0.08 * st, 0], upperArm_L: [-1.2, 0, -0.6], upperArm_R: [-1.2, 0, 0.6], forearm_L: [-0.3, 0, 0], forearm_R: [-0.3, 0, 0], hand_L: [-0.5, 0, 0], hand_R: [-0.5, 0, 0]}, pin);
    lerpR(p.r, {pelvis: [0, 0, 0.3], abdomen: [0.05, 0, 0.3], chest: [0.05, 0, 0.35], head: [0.05, 0.3, 0.2], upperArm_L: [-1.4, 0, 0.6], upperArm_R: [-1.4, 0, -0.6], forearm_L: [-1.5, 0, 0], forearm_R: [-1.5, 0, 0]}, tb);
    lerpR(p.r, {abdomen: [0.25, 0, 0], chest: [0.3 + 0.08 * dart, 0, 0], head: [-0.1 + 0.08 * g, 0.1 * Math.sin(lt * 2), 0], upperArm_L: [-0.9 - 0.25 * dart, 0, -0.15], upperArm_R: [-0.9 - 0.25 * dart, 0, 0.15],
      forearm_L: [-0.8 + 0.3 * dart, 0, 0], forearm_R: [-0.8 + 0.3 * dart, 0, 0], hand_L: [0.2 * Math.sin(lt * 18), 0, 0], hand_R: [-0.2 * Math.sin(lt * 18), 0, 0]}, tk);
    p.laugh = 0.4 + 0.5 * g; return p;
  },
  umoon(t) { return subM('ufloat', MSTART.umoon ?? 0, t); },
  uwallwh(t) {
    // at the wall beside you: forearms folded on the edge, she turns her head to you and leans in to whisper,
    // giggles, and rests her chin back on her arms smiling at you
    const p = MOTIONS.wallhang(t), lt = pT('uwallwh', t), c = lt % 10, ln = kf(c, [[1, 0], [1.6, 1], [4, 1], [4.6, 0]]), g = Math.abs(Math.sin(lt * 7));
    p.r.head = [-0.15, -0.7 - 0.15 * ln, -0.15 * ln]; p.r.neck = [-0.15, -0.3, -0.1 * ln]; p.r.chest = [-0.2, -0.1 * ln, -0.08 * ln];
    p.laugh = 0.3 + 0.4 * g * kf(c, [[4.4, 0], [4.8, 1], [6, 1], [6.4, 0]]); return p;
  },
  utowel(t) {
    // wrapping you in a towel: she swings a big towel round your shoulders, then rubs your arms up and down to warm
    // you, laughing
    const lt = pT('utowel', t), br = Math.sin(t * TAU / 4.6), wr = kf(lt, [[0, 0], [0.8, 1], [2.0, 1], [2.5, 0]]), rb = kf(lt, [[2.2, 0], [2.7, 1]]), r = Math.sin(lt * 7) * rb;
    const p = mixPose(br, [[wr, {r: {chest: [0.06, 0, 0], head: [-0.08, 0, 0], upperArm_L: [-1.7, 0, 0.15], upperArm_R: [-1.7, 0, -0.15], forearm_L: [-0.5, 0, 0], forearm_R: [-0.5, 0, 0]}}],
      [rb, {r: {chest: [0.06, 0, 0], head: [-0.04, 0.05 * r, 0], upperArm_L: [-1.0 - 0.15 * r, 0, -0.45], upperArm_R: [-1.0 + 0.15 * r, 0, 0.45], forearm_L: [-0.7 + 0.1 * r, 0, 0], forearm_R: [-0.7 - 0.1 * r, 0, 0], hand_L: [-0.2, 0, 0], hand_R: [-0.2, 0, 0]}}]]);
    p.laugh = 0.35 + 0.4 * rb * Math.abs(r); return p;
  },
  ulotion2(t) {
    // sunscreen on your shoulders: behind you, a squeeze of lotion, then her hands rubbing it slowly into your
    // shoulders and the back of your neck, humming
    const lt = pT('ulotion2', t), br = Math.sin(t * TAU / 5), sq = kf(lt, [[0, 0], [0.4, 1], [1.4, 1], [1.8, 0]]), rb = kf(lt, [[1.6, 0], [2.2, 1]]), a = lt * 2.4;
    const p = mixPose(br, [[sq, {r: {head: [0.25, 0, 0], upperArm_R: [-0.7, 0, 0.3], forearm_R: [-1.3, 0, 0], upperArm_L: [-0.7, 0, -0.3], forearm_L: [-1.3, 0, 0]}}],
      [rb, {r: {chest: [0.06, 0, 0], neck: [0.06, 0, 0], head: [0.18, 0.05 * Math.sin(lt * 0.5), 0], upperArm_L: [-1.25 + 0.08 * Math.sin(a), 0, -0.3 + 0.06 * Math.cos(a)], upperArm_R: [-1.25 + 0.08 * Math.sin(a + 1.5), 0, 0.3 - 0.06 * Math.cos(a + 1.5)],
        forearm_L: [-0.85, 0, 0], forearm_R: [-0.85, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0]}}]]);
    p.laugh = 0.25; return p;
  },
  ushare(t) {
    // sharing her drink: she holds her glass to your lips for a sip, takes one herself, then clinks it against yours
    const lt = pT('ushare', t), c = lt % 9, br = Math.sin(t * TAU / 4), b = Math.sin(lt * TAU), of = kf(c, [[0.6, 0], [1.4, 1], [2.8, 1], [3.3, 0]]), sp = kf(c, [[3.2, 0], [3.7, 1], [4.4, 1], [4.8, 0]]), ck = kf(c, [[5.0, 0], [5.5, 1], [6.2, 1], [6.8, 0]]);
    const p = mixPose(br, [
      [1, {r: {pelvis: [0, 0.08 * b, 0.05 * b], chest: [0, -0.05 * b, 0], upperArm_L: [0.2, 0, 0.5], forearm_L: [-1.65, 0, 0], hand_L: [0.35, 0, 0]}}],
      [Math.max(0, 1 - of - sp - ck), {r: {upperArm_R: [-0.4, 0, -0.1], forearm_R: [-1.4, 0, 0]}}],
      [of, {r: {chest: [0.06, 0, 0], head: [0.02, 0, -0.08], upperArm_R: [-1.6, 0, 0.4], forearm_R: [-0.6, 0, 0], hand_R: [0.25, 0, 0]}}],
      [sp, {r: {head: [-0.1, 0, 0], upperArm_R: [-1.3, 0, 0.36], forearm_R: [-2.3, 0, 0], hand_R: [0.1, 0, 0]}}],
      [ck, {r: {head: [-0.05, 0, -0.1], upperArm_R: [-1.5, 0, 0.15], forearm_R: [-0.8, 0, 0], hand_R: [0.1, 0, 0]}}]]);
    p.laugh = 0.3 + 0.4 * ck; return p;
  },
  ushoulders(t) {
    // dancing close with her hands on your shoulders, hips moving to the beat, smiling up at you
    const lt = pT('ushoulders', t), b = Math.sin(lt * TAU * 2), b2 = Math.sin(lt * TAU), k = kf(lt, [[0, 0], [0.8, 1]]);
    const p = mixPose(Math.sin(t * TAU / 3), [[k, {r: {pelvis: [0.04 * b, 0.14 * b2, 0.08 * b2], abdomen: [0, -0.06 * b2, -0.04 * b2], chest: [0.04, -0.06 * b2, -0.03 * b2], head: [-0.12 + 0.03 * b, 0.06 * b2, 0.05 * b2],
      upperArm_L: [-1.45, 0, -0.25], upperArm_R: [-1.45, 0, 0.25], forearm_L: [-0.45, 0, 0], forearm_R: [-0.45, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0],
      thigh_L: [-0.15 - 0.1 * Math.max(0, b2), 0, 0.04], shin_L: [0.3 + 0.2 * Math.max(0, b2), 0, 0], thigh_R: [-0.15 - 0.1 * Math.max(0, -b2), 0, -0.04], shin_R: [0.3 + 0.2 * Math.max(0, -b2), 0, 0]}}]]);
    p.laugh = 0.4; return p;
  },
  utug(t) {
    // pulling you onto the floor: she holds out her hand, takes yours and leans back tugging, laughing
    const lt = pT('utug', t), br = Math.sin(t * TAU / 3), rc = kf(lt, [[0, 0], [0.6, 1]]), tg = kf(lt, [[0.9, 0], [1.3, 1], [2.8, 1], [3.1, 0]]) * (0.7 + 0.3 * Math.sin(lt * 7)), g = Math.abs(Math.sin(lt * 8));
    const p = mixPose(br, [[rc, {r: {upperArm_R: [-1.35, 0, 0.1], forearm_R: [-0.2, 0, 0], hand_R: [0.1, 0, 0], upperArm_L: [-0.2, 0, 0.3], forearm_L: [-0.5, 0, 0], head: [-0.05, 0, -0.08]}}],
      [tg, {r: {pelvis: [-0.15, 0, 0], abdomen: [-0.1, 0, 0], chest: [-0.12, 0, 0], head: [0.05 * g, 0.1, 0.1], thigh_L: [0.25, 0, 0], shin_L: [0.2, 0, 0], thigh_R: [-0.35, 0, 0], shin_R: [0.4, 0, 0], foot_R: [-0.2, 0, 0], upperArm_L: [0.2, 0, 0.5]}}]]);
    p.laugh = 0.4 + 0.5 * tg * g; return p;
  },
  uphoto(t) {
    // the photo booth: four flashes, four poses: a sweet smile with her hands under her chin, a silly face, a kiss
    // on your cheek, and a laugh
    const lt = pT('uphoto', t), br = Math.sin(t * TAU / 4), a = kf(lt, [[0.3, 0], [0.8, 1], [1.8, 1], [2.0, 0]]), b = kf(lt, [[1.9, 0], [2.3, 1], [3.4, 1], [3.6, 0]]), c = kf(lt, [[3.5, 0], [3.9, 1], [5.0, 1], [5.2, 0]]), d = kf(lt, [[5.1, 0], [5.5, 1], [6.8, 1], [7.2, 0]]), g = Math.abs(Math.sin(lt * 8));
    const p = mixPose(br, [
      [a, {r: {head: [0.02, 0, -0.14], upperArm_L: [-1.0, 0, -0.32], upperArm_R: [-1.0, 0, 0.32], forearm_L: [-2.1, 0, 0], forearm_R: [-2.1, 0, 0]}}],
      [b, {r: {chest: [0, 0.1, 0.06], head: [-0.05, 0.15, 0.3], upperArm_L: [-1.4, 0, -0.36], upperArm_R: [-1.4, 0, 0.36], forearm_L: [-2.4, 0, 0], forearm_R: [-2.4, 0, 0]}}],
      [c, {r: {abdomen: [0.04, 0, 0], chest: [0.08, 0, UWH.lean * 0.15], neck: [0.04, UWH.turn * 0.25, UWH.lean * 0.1], head: [0.02, UWH.turn * 0.5, UWH.lean * 0.12], foot_L: [0.3, 0, 0], foot_R: [0.3, 0, 0]}}],
      [d, {r: {chest: [-0.06 + 0.04 * g, 0, 0], head: [-0.15 + 0.06 * g, 0.1, 0.1], upperArm_L: [-0.9, 0, -0.35], upperArm_R: [-0.9, 0, 0.35], forearm_L: [-1.6, 0, 0], forearm_R: [-1.6, 0, 0]}}]]);
    p.pout = 0.9 * b + c; p.laugh = 0.2 + 0.4 * a + 0.9 * d * g; return p;
  },
  unose(t) {
    // a kiss on the nose: she boops your nose with a fingertip, then rises on her toes and kisses it, and laughs
    // with her hands under her chin
    const lt = pT('unose', t), br = Math.sin(t * TAU / 4.6), rs = kf(lt, [[0, 0], [0.6, 1], [2.2, 1], [2.6, 0]]), bp = Math.max(0, Math.sin(lt * 9)) * kf(lt, [[0.8, 0], [1, 1], [1.9, 1], [2.1, 0]]), k = uNoseK(lt),
      la = kf(lt, [[4.2, 0], [4.7, 1]]), g = Math.abs(Math.sin(lt * 7));
    const p = mixPose(br, [
      [rs, {r: {head: [-0.08, 0, -0.08], upperArm_R: [-1.55 - 0.05 * bp, 0, 0.3], forearm_R: [-0.55 + 0.15 * bp, 0, 0], hand_R: [0.1, 0, 0], upperArm_L: [0.1, 0, 0.12], forearm_L: [-0.4, 0, 0]}}],
      [k, {r: {abdomen: [0.04, 0, 0], chest: [0.1, 0, 0], neck: [0.04, 0, 0], head: [-0.04, 0, 0], upperArm_L: [0.15, 0, 0.15], upperArm_R: [0.15, 0, -0.15], forearm_L: [-0.6, 0, 0], forearm_R: [-0.6, 0, 0], foot_L: [0.35, 0, 0], foot_R: [0.35, 0, 0]}}],
      [la, {r: {head: [-0.05, 0.08, -0.1], upperArm_L: [-1.0, 0, -0.32], upperArm_R: [-1.0, 0, 0.32], forearm_L: [-2.1, 0, 0], forearm_R: [-2.1, 0, 0]}}]]);
    p.off = [0, 0.03 * k, 0]; p.pout = 0.8 * k; p.laugh = 0.25 + la * (0.3 + 0.3 * g); return p;
  },
  uhandkiss(t) {
    // kissing your hand: she takes it in both of hers, bows her head and kisses your knuckles, then looks up at you
    // over them with a smile
    const lt = pT('uhandkiss', t), br = Math.sin(t * TAU / 5), tk = kf(lt, [[0, 0], [0.8, 1]]), bw = kf(lt, [[1.4, 0], [2.2, 1], [3.6, 1], [4.2, 0]]), lu = kf(lt, [[3.8, 0], [4.4, 1]]);
    const p = mixPose(br, [
      [tk, {r: {upperArm_L: [-0.75, 0, -0.2], upperArm_R: [-0.75, 0, 0.2], forearm_L: [-0.9, 0, 0], forearm_R: [-0.9, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0]}}],
      [bw, {r: {pelvis: [0.05, 0, 0], abdomen: [0.18, 0, 0], chest: [0.22, 0, 0], neck: [0.1, 0, 0], head: [0.12, 0, 0], upperArm_L: [-0.35, 0, 0], upperArm_R: [-0.35, 0, 0], forearm_L: [-0.6, 0, 0], forearm_R: [-0.6, 0, 0], thigh_L: [-0.1, 0, 0], shin_L: [0.2, 0, 0]}}],
      [lu, {r: {head: [-0.12, 0.04, -0.12], upperArm_L: [-0.15, 0, 0], upperArm_R: [-0.15, 0, 0], forearm_L: [-0.3, 0, 0], forearm_R: [-0.3, 0, 0]}}]]);
    p.pout = 0.8 * kf(lt, [[2, 0], [2.4, 1], [3.4, 1], [3.8, 0]]); p.laugh = 0.2 + 0.4 * lu; return p;
  },
  uslowkiss(t) {
    // a long slow kiss: her hands on your shoulders, she rises slowly on her toes, her head tilted, and holds the
    // kiss, then sinks back down smiling
    const lt = pT('uslowkiss', t), br = Math.sin(t * TAU / 5.5), hs = kf(lt, [[0, 0], [0.8, 1]]), k = uSlowK(lt), sm = kf(lt, [[6.4, 0], [7, 1]]), sw = Math.sin(lt * 0.8);
    const p = mixPose(br, [
      [hs, {r: {pelvis: [0, 0.02 * sw, 0.02 * sw], upperArm_L: [-1.45, 0, -0.25], upperArm_R: [-1.45, 0, 0.25], forearm_L: [-0.45, 0, 0], forearm_R: [-0.45, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0]}}],
      [k, {r: {abdomen: [0.04, 0, 0], chest: [0.08, 0, UWH.lean * 0.06], neck: [0.02, 0, UWH.lean * 0.06], head: [-0.06, 0, UWH.lean * 0.15], foot_L: [0.3, 0, 0], foot_R: [0.3, 0, 0], forearm_L: [-0.25, 0, 0], forearm_R: [-0.25, 0, 0]}}],
      [sm, {r: {head: [-0.05, 0, -0.08]}}]]);
    p.off = [0, 0.025 * k, 0]; p.pout = 0.85 * k; p.laugh = 0.2 + 0.4 * sm; return p;
  },
  usleepyhug(t) {
    // a sleepy hug: a big stretch and a yawn, then she shuffles in and flops against you, her cheek on your
    // shoulder, breathing slow, another little yawn
    const lt = pT('usleepyhug', t), br = Math.sin(t * TAU / 6), yw = kf(lt, [[0, 0], [0.5, 1], [2.2, 1], [2.8, 0]]), hg = kf(lt, [[2.6, 0], [3.8, 1]]), sw = Math.sin(lt * 0.6);
    const p = mixPose(br, [
      [yw, {r: {chest: [-0.1, 0, 0], head: [-0.2, 0, 0], upperArm_L: [-2.6, 0, -0.2], upperArm_R: [-2.6, 0, 0.2], forearm_L: [-0.3, 0, 0], forearm_R: [-0.3, 0, 0]}}],
      [hg, {r: {abdomen: [0.08, 0, 0], chest: [0.14, 0, 0.03 * sw], neck: [0.1, 0.25, 0], head: [0.15, 0.5, 0.28], upperArm_L: [-1.15, 0, -0.45], upperArm_R: [-1.15, 0, 0.45], forearm_L: [-1.5, 0, 0], forearm_R: [-1.5, 0, 0],
        hand_L: [0.25, 0, 0], hand_R: [0.25, 0, 0], thigh_L: [-0.05, 0, 0], shin_L: [0.12, 0, 0]}}]]);
    p.yawn = 0.9 * yw + 0.4 * hg * Math.max(0, Math.sin(lt * 0.5 - 2)) ** 8; p.laugh = 0.15 * hg; return p;
  },
  usqueeze(t) {
    // a squeeze hug: up on her toes, arms tight round you, bouncing and rocking from side to side with little
    // squeezes and a happy hum
    const lt = pT('usqueeze', t), b = Math.abs(Math.sin(lt * 3.2)), sw = Math.sin(lt * 2.2), k = kf(lt, [[0, 0], [0.7, 1]]), sq = Math.max(0, Math.sin(lt * 3.2)) ** 4;
    const p = mixPose(Math.sin(t * TAU / 3), [[k, {r: {pelvis: [0, 0.06 * sw, 0.06 * sw], abdomen: [0.06, 0, 0.04 * sw], chest: [0.14 + 0.05 * sq, 0, 0.05 * sw], neck: [0.08, 0.25, 0], head: [0.1, 0.5, 0.25 + 0.05 * sw],
      upperArm_L: [-1.25, 0, -0.6 - 0.12 * sq], upperArm_R: [-1.25, 0, 0.6 + 0.12 * sq], forearm_L: [-1.7, 0, 0], forearm_R: [-1.7, 0, 0], hand_L: [0.15, 0, 0], hand_R: [0.15, 0, 0], foot_L: [0.3, 0, 0], foot_R: [0.3, 0, 0]}}]]);
    p.off = [0, (0.02 + 0.015 * b) * k, 0]; p.laugh = 0.5 + 0.3 * sq; return p;
  },
  ucoat(t) {
    // warming up in your coat: shivering, rubbing her arms, then she tucks herself inside your coat, arms round
    // your waist and her cheek on your chest, and sighs
    const lt = pT('ucoat', t), br = Math.sin(t * TAU / 5), cr = kf(lt, [[0, 0], [0.4, 1], [1.8, 1], [2.4, 0]]), sh = Math.sin(lt * 38) * cr, rb = Math.sin(lt * 6) * cr, tk = kf(lt, [[2.2, 0], [3.2, 1]]), sw = Math.sin(lt * 0.7);
    const p = mixPose(br, [
      [cr, {r: {pelvis: [0, 0, 0.015 * sh], chest: [0.1, 0, 0.01 * sh], neck: [0.06, 0, 0], head: [0.12, 0, 0.01 * sh], upperArm_L: [-0.8, 0, -0.6], upperArm_R: [-0.8, 0, 0.6], forearm_L: [-1.9 + 0.1 * rb, 0, 0], forearm_R: [-1.9 - 0.1 * rb, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0], thigh_L: [-0.05, 0, 0.04], thigh_R: [-0.05, 0, -0.04]}}],
      [tk, {r: {pelvis: [0, 0.02 * sw, 0], abdomen: [0.06, 0, 0], chest: [0.12, 0, 0], neck: [0.12, 0.3, 0], head: [0.2, 0.55, 0.3], upperArm_L: [-0.85, 0, -0.6], upperArm_R: [-0.85, 0, 0.6], forearm_L: [-1.6, 0, 0], forearm_R: [-1.6, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0]}}]]);
    p.laugh = 0.15 + 0.25 * tk; return p;
  },
  uspoon(t) {
    // spooning: on her side with her back to you, she pulls your arm round her and holds your hand against her
    // chest, settling back into you with a sigh
    const lt = pT('uspoon', t), p = lieTogetherP(lt, -1), top = LIE_TOP.arm, k = kf(lt, [[0.4, 0], [1.4, 1]]);
    lerpR(p.r, {['upperArm_' + top]: [-1.35, 0, 0], ['forearm_' + top]: [-1.7, 0, 0], ['hand_' + top]: [0.3, 0, 0], neck: [0.1, 0, 0], head: [0.12, 0, 0.05]}, k);
    p.laugh = 0.3 + 0.1 * Math.max(0, Math.sin(lt * 0.5)) ** 6; return p;
  },
  ulapcurl(t) {
    // curled up against you on the sofa: her knees pulled up onto the cushion, an arm round them, leaning into you
    // with her head on your shoulder and a contented sigh now and then
    const p = MOTIONS.usofa(t), lt = pT('ulapcurl', t), sg = Math.max(0, Math.sin(lt * 0.45)) ** 6, k = kf(lt, [[0, 0], [1.2, 1]]);
    lerpR(p.r, {thigh_L: [-2.0, 0, 0.12], shin_L: [2.2, 0, 0], foot_L: [0.4, 0, 0], thigh_R: [-1.95, 0, -0.05], shin_R: [2.15, 0, 0], foot_R: [0.4, 0, 0],
      upperArm_R: [-0.95, 0, -0.25], forearm_R: [-1.25, 0, 0], hand_R: [0.15, 0, 0]}, k);
    p.br *= 1 + sg; p.laugh = 0.3 + 0.1 * sg; return p;
  },
  uchest(t) {
    // her chin on your chest: lying on her tummy on you, propped on her elbows, smiling at you, tracing little
    // circles on your chest with a fingertip, her feet kicking slowly behind her
    const p = MOTIONS.phonelie(t * 0.6), lt = pT('uchest', t), a = lt * 2.2, lk = Math.sin(lt * 0.4);
    Object.assign(p.r, {head: [-0.12, 0.1 * lk, 0.12 * lk], upperArm_L: [-1.25, 0, -0.22], forearm_L: [-2.2, 0, 0], hand_L: [0.7, 0, 0],
      upperArm_R: [-1.45 + 0.06 * Math.sin(a), 0, 0.3 + 0.06 * Math.cos(a)], forearm_R: [-0.7, 0, 0], hand_R: [-0.2, 0, 0]});
    p.laugh = 0.35 + 0.3 * Math.max(0, Math.sin(lt * 0.7)) ** 4; return p;
  },
  ublanket(t) {
    // under a blanket on the sofa: she pulls it over the two of you, tucks it round her and snuggles in against you
    const p = MOTIONS.usofa(t), lt = pT('ublanket', t), pl = kf(lt, [[0, 0], [0.5, 1], [1.4, 1], [1.9, 0]]);
    lerpR3(p.r, 'upperArm_R', [-1.3, 0, -0.2], pl); lerpR3(p.r, 'forearm_R', [-1.2, 0, 0], pl); lerpR3(p.r, 'upperArm_L', [-1.2, 0, -0.6], pl); lerpR3(p.r, 'forearm_L', [-1.3, 0, 0], pl);
    p.laugh = (p.laugh ?? 0.3) + 0.2 * kf(lt, [[1.6, 0], [2.2, 1]]); return p;
  },
  uhairplay(t) {
    // your head on her lap: sitting on the sofa she looks down at you, running her fingers through your hair,
    // humming, her other hand resting on your chest
    const p = MOTIONS.sit(t), lt = pT('uhairplay', t), a = lt * 1.6, k = kf(lt, [[0, 0], [1, 1]]);
    lerpR(p.r, {neck: [0.18, 0, 0], head: [0.38, 0.05 * Math.sin(lt * 0.4), 0.06 * Math.sin(lt * 0.3)], chest: [0.06, 0, 0],
      upperArm_R: [-0.7 + 0.12 * Math.sin(a), 0, -0.1], forearm_R: [-0.9 + 0.2 * Math.sin(a), 0, 0], hand_R: [0.2, 0, 0], upperArm_L: [-0.45, 0, 0.1], forearm_L: [-1.0, 0, 0]}, k);
    p.laugh = 0.3 + 0.15 * Math.max(0, Math.sin(lt * 0.6)) ** 4; return p;
  },
  utangle(t) {
    // face to face, tangled up: lying close facing you, her forehead nearly touching yours, her leg hooked over
    // yours, whispering and smiling
    const lt = pT('utangle', t), p = lieTogetherP(lt, -1), top = LIE_TOP.arm;
    Object.assign(p.r, {neck: [0.15, 0, 0], head: [0.2, 0, 0.12], thigh_L: [-1.0, 0, 0], shin_L: [0.95, 0, 0], ['upperArm_' + top]: [-1.2, 0, -0.1], ['forearm_' + top]: [-0.6, 0, 0]});
    p.laugh = 0.3 + 0.35 * Math.max(0, Math.sin(lt * 0.8)) ** 3; return p;
  },
  uwakecuddle(t) {
    // five more minutes: in the morning she rolls onto you, throws an arm and a leg over you and buries her face in
    // your shoulder, holding on tight and giggling when you try to get up
    const lt = pT('uwakecuddle', t), p = lieTogetherP(lt, -1), top = LIE_TOP.arm, rl = kf(lt, [[0.5, 0], [1.8, 1]]), sq = Math.max(0, Math.sin(lt * 1.3 - 2)) ** 6, g = Math.abs(Math.sin(lt * 8));
    lerpR(p.r, {chest: [0.12, 0, 0], neck: [0.15, 0, 0], head: [0.3, 0, 0.1], ['upperArm_' + top]: [-1.5, 0, 0.1 * sq], ['forearm_' + top]: [-0.35 - 0.3 * sq, 0, 0], ['thigh_' + top]: [-1.25, 0, 0], ['shin_' + top]: [1.1, 0, 0]}, rl);
    p.yawn = 0.6 * kf(lt, [[0, 1], [0.6, 0]]); p.laugh = 0.3 + 0.5 * sq * g; return p;
  },
  umassage(t) {
    // a back massage: lying on her tummy on the bed, her arms folded under her cheek, she melts a little more with
    // each slow press of your hands on her back, sighing, now and then lifting a foot in contentment
    const p = MOTIONS.phonelie(t * 0.3), lt = pT('umassage', t), br = Math.sin(t * TAU / 5.5), pr = Math.max(0, Math.sin(lt * TAU / 1.6)) ** 2, kk = Math.max(0, Math.sin(lt * 0.35 - 1)) ** 8;
    Object.assign(p.r, {abdomen: [-0.02, 0, 0], chest: [-0.04 + 0.02 * pr, 0, 0], neck: [0.02, 0.45, 0], head: [0.1, 0.55, 0.12], upperArm_L: [-2.55, 0, -0.45], upperArm_R: [-2.55, 0, 0.45],
      forearm_L: [-2.0, 0, 0], forearm_R: [-2.0, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0], thigh_L: [0.05, 0, 0.04], thigh_R: [0.05, 0, -0.04], shin_L: [0.15 + 1.1 * kk, 0, 0], shin_R: [0.12, 0, 0], foot_L: [0.5, 0, 0], foot_R: [0.5, 0, 0]});
    p.br = br * 1.2; p.laugh = 0.3 + 0.1 * pr; return p;
  },
  umassage2(t) {
    // a shoulder and arm massage: lying back on the bed, her eyes on you, your hands on her shoulders; then she
    // lifts her arm to you and you work down it to her hand, and she smiles and sighs
    const p = MOTIONS.lie(t * 0.5), lt = pT('umassage2', t), ar = kf(lt, [[10, 0], [11.5, 1]]), pr = Math.max(0, Math.sin(lt * TAU / 1.8)) ** 2;
    Object.assign(p.r, {neck: [0.1, 0, 0], head: [0.14 + 0.02 * pr, -0.35 * ar, 0], chest: [0.02 * pr, 0, 0], upperArm_R: [-0.15 - 1.05 * ar, 0, -0.3 + 0.1 * ar], forearm_R: [-0.5 + 0.2 * ar, 0, 0], hand_R: [0.1, 0, 0],
      upperArm_L: [-0.15, 0, 0.3], forearm_L: [-0.5, 0, 0], hand_L: [0.1, 0, 0]});
    p.laugh = 0.35 + 0.15 * ar; return p;
  },
  ualmost(t) {
    // the almost-kiss: hands on your shoulders she comes in until your noses touch and holds it there, lips
    // nearly meeting, then draws back with a little smile, and comes in again for a slow kiss
    const lt = pT('ualmost', t), br = Math.sin(t * TAU / 5.5), hs = kf(lt, [[0, 0], [0.8, 1]]), k = uAlmostK(lt), sm = kf(lt, [[4.6, 0], [5.2, 1], [6.2, 1], [6.8, 0]]), ks = kf(lt, [[6.6, 0], [7.2, 1], [9, 1], [9.6, 0]]), sw = Math.sin(lt * 0.8);
    const p = mixPose(br, [
      [hs, {r: {pelvis: [0, 0.02 * sw, 0.02 * sw], upperArm_L: [-1.45, 0, -0.25], upperArm_R: [-1.45, 0, 0.25], forearm_L: [-0.45, 0, 0], forearm_R: [-0.45, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0]}}],
      [k, {r: {abdomen: [0.04, 0, 0], chest: [0.08, 0, UWH.lean * 0.05], neck: [0.02, 0, UWH.lean * 0.05], head: [-0.06, 0, UWH.lean * (0.06 + 0.1 * ks)], foot_L: [0.3, 0, 0], foot_R: [0.3, 0, 0], forearm_L: [-0.25, 0, 0], forearm_R: [-0.25, 0, 0]}}],
      [sm, {r: {head: [-0.05, 0.06, -0.1]}}]]);
    p.off = [0, 0.025 * k, 0]; p.pout = 0.3 * kf(lt, [[1.6, 0], [2.2, 1], [4.4, 1], [4.8, 0]]) + 0.85 * ks; p.laugh = 0.2 + 0.5 * sm + 0.3 * kf(lt, [[9.6, 0], [10.2, 1]]); return p;
  },
  ukissawake(t) {
    // kissing you awake: lying beside you while your eyes are still shut, she kisses your eyelids, your nose and
    // your cheek, whispers good morning and kisses your lips as you wake
    const lt = pT('ukissawake', t), p = lieTogetherP(lt, -1), k = uWakeK(lt), la = kf(lt, [[9.8, 0], [10.4, 1]]);
    p.r.chest = [(p.r.chest?.[0] ?? 0) + 0.2 * k, 0, 0]; p.r.neck = [(p.r.neck?.[0] ?? 0) + 0.1 * k, 0, 0];
    p.pout = Math.min(1, k * 1.2); p.laugh = 0.3 + 0.5 * la; return p;
  },
  uthumb(t) {
    // her thumb on your lips: she cups your cheek, runs her thumb along your lower lip, looks at your mouth and up
    // into your eyes, and kisses you
    const lt = pT('uthumb', t), br = Math.sin(t * TAU / 5), up = kf(lt, [[0, 0], [1, 1], [7.4, 1], [8, 0]]), lk = kf(lt, [[1.8, 0], [2.3, 1], [3.6, 1], [4, 0]]), ks = uThumbK(lt), th = Math.sin(lt * 2.4) * 0.05 * kf(lt, [[1.2, 0], [1.6, 1], [3.8, 1], [4.2, 0]]);
    const p = mixPose(br, [[up, {r: {abdomen: [0.04, 0, 0], chest: [0.06 + 0.06 * ks, 0, 0], neck: [0.03 * lk, 0, 0], head: [-0.06 + 0.12 * lk + 0.05 * ks, 0, UWH.lean * 0.1 * ks],
      upperArm_R: UFACE.ua(-1), forearm_R: [UFACE.fa + th, 0, 0], hand_R: [0.15, -0.5, 0], upperArm_L: [-1.4, 0, -0.25], forearm_L: [-0.5, 0, 0], hand_L: [-0.3, 0, 0], foot_L: [0.25 * ks, 0, 0], foot_R: [0.25 * ks, 0, 0]}}]]);
    p.off = [0, 0.02 * ks, 0]; p.pout = 0.85 * ks; p.laugh = 0.2 + 0.3 * kf(lt, [[7.2, 0], [7.8, 1]]); return p;
  },
  ujaw(t) {
    // kisses along your jaw: close against you she kisses your chin, then along your jaw to your ear, one small kiss
    // at a time, whispers, and draws back giggling
    const lt = pT('ujaw', t), br = Math.sin(t * TAU / 4.6), ap = kf(lt, [[0, 0], [1, 1], [5.8, 1], [6.6, 0]]), al = kf(lt, [[1.2, 0], [4.8, 1]]), ks = uJawK(lt), bk = kf(lt, [[6.2, 0], [6.8, 1]]);
    const p = mixPose(br, [
      [ap, {r: {abdomen: [0.06, 0, 0], chest: [0.12, 0, UWH.lean * 0.1 * al], neck: [0.06 + 0.05 * ks, UWH.turn * 0.3 * al, UWH.lean * 0.08 * al], head: [0.04 + 0.05 * ks, UWH.turn * 0.45 * al, UWH.lean * 0.1 * al],
        upperArm_L: [-1.45, 0, -0.25], upperArm_R: [-1.45, 0, 0.25], forearm_L: [-0.45, 0, 0], forearm_R: [-0.45, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0], foot_L: [0.25, 0, 0], foot_R: [0.25, 0, 0]}}],
      [bk, {r: {head: [-0.1, 0.1, -0.08], upperArm_L: [-1.25, 0, -0.32], forearm_L: [-2.2, 0, 0], hand_L: [0.15, 0, 0]}}]]);
    p.off = [0, 0.02 * ap, 0]; p.pout = ks; p.laugh = 0.3 + 0.6 * bk * (0.6 + 0.4 * Math.abs(Math.sin(lt * 7))); return p;
  },
  uhairkiss(t) {
    // fingers in your hair: both hands in your hair, a long kiss, then she rests her forehead on yours and laughs
    // softly, her fingers still moving through your hair
    const lt = pT('uhairkiss', t), br = Math.sin(t * TAU / 5.5), hs = kf(lt, [[0, 0], [0.9, 1]]), k = uHairK(lt), rest = kf(lt, [[6.2, 0], [7, 1]]), fg = Math.sin(lt * 1.8) * 0.12, sw = Math.sin(lt * 0.7);
    const p = mixPose(br, [
      [hs, {r: {pelvis: [0, 0.02 * sw, 0.02 * sw], upperArm_L: [-2.15, 0, -0.35 + fg], upperArm_R: [-2.15, 0, 0.35 - fg], forearm_L: [-1.05 + fg, 0, 0], forearm_R: [-1.05 - fg, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0]}}],
      [k, {r: {abdomen: [0.04, 0, 0], chest: [0.08, 0, UWH.lean * 0.06 * (1 - rest)], head: [-0.06 + 0.12 * rest, 0, UWH.lean * 0.15 * (1 - rest)], foot_L: [0.3, 0, 0], foot_R: [0.3, 0, 0]}}]]);
    p.off = [0, 0.025 * k, 0]; p.pout = 0.85 * k * (1 - rest); p.laugh = 0.2 + 0.4 * rest * (0.7 + 0.3 * Math.abs(Math.sin(lt * 5))); return p;
  },
  ufallasleep(t) {
    // falling asleep in the kiss: a slow goodnight kiss in bed, her hand on your face; she grows sleepier, rests her
    // forehead against you and drifts off, her hand still on your cheek
    const lt = pT('ufallasleep', t), p = lieTogetherP(lt, -1), top = LIE_TOP.arm, hd = kf(lt, [[0.3, 0], [1.2, 1]]), k = uSleepK(lt), sl = kf(lt, [[5, 0], [9, 1]]);
    lerpR(p.r, {['upperArm_' + top]: [-1.6, 0, -0.1], ['forearm_' + top]: [-1.2, 0, 0], ['hand_' + top]: [0.2, 0, 0]}, hd);
    p.r.chest = [(p.r.chest?.[0] ?? 0) + 0.18 * k + 0.08 * sl, 0, 0]; p.r.neck = [(p.r.neck?.[0] ?? 0) + 0.1 * k + 0.12 * sl, 0, 0]; p.r.head = [(p.r.head?.[0] ?? 0) + 0.1 * sl, p.r.head?.[1] ?? 0, p.r.head?.[2] ?? 0];
    p.br *= 1 + 0.6 * sl; p.pout = Math.min(1, k * 1.1); p.yawn = 0.5 * kf(lt, [[4.4, 0], [5, 1], [6, 1], [6.6, 0]]) + 0.35 * sl; p.laugh = 0.25 * (1 - sl); return p;
  },
  ustay(t) {
    // "stay": you step away to leave and she catches your hand, pulls you back to her and wraps you in a hug
    const lt = pT('ustay', t), br = Math.sin(t * TAU / 4.8), rc = kf(lt, [[0.9, 0], [1.6, 1], [2.6, 1], [3.4, 0]]), pl = kf(lt, [[2.4, 0], [3.2, 1], [3.6, 0]]), hg = kf(lt, [[3.3, 0], [4.2, 1]]), sq = Math.max(0, Math.sin(lt * 1.4 - 2)) ** 6, sw = Math.sin(lt * 0.8);
    const p = mixPose(br, [
      [rc, {r: {abdomen: [0.06 - 0.1 * pl, 0, 0], chest: [0.1 - 0.12 * pl, 0, 0], head: [-0.06, 0, 0], upperArm_R: [-1.45 + 0.3 * pl, 0, 0.1], forearm_R: [-0.15 - 0.9 * pl, 0, 0], hand_R: [0.1, 0, 0],
        thigh_R: [-0.25 * (1 - pl), 0, 0], shin_R: [0.1, 0, 0], thigh_L: [0.1 * (1 - pl), 0, 0]}}],
      [hg, {r: {pelvis: [0, 0.03 * sw, 0], abdomen: [0.06, 0, 0], chest: [0.14 + 0.05 * sq, 0, 0], neck: [0.08, 0.25, 0], head: [0.1, 0.5, 0.25], upperArm_L: [-1.25, 0, -0.6 - 0.1 * sq], upperArm_R: [-1.25, 0, 0.6 + 0.1 * sq],
        forearm_L: [-1.7, 0, 0], forearm_R: [-1.7, 0, 0], hand_L: [0.15, 0, 0], hand_R: [0.15, 0, 0], foot_L: [0.2, 0, 0], foot_R: [0.2, 0, 0]}}]]);
    p.off = [0, 0.015 * hg, 0]; p.pout = 0.3 * rc; p.laugh = 0.2 + 0.4 * hg; return p;
  },
  uonemore(t) {
    // one more goodnight: she kisses you goodnight and turns to go, turns back for one more, turns away again,
    // and back once more, giggling
    const lt = pT('uonemore', t), br = Math.sin(t * TAU / 5), k = uOneK(lt), tw = uOneTurn(lt), g = Math.abs(Math.sin(lt * 7)), la = kf(lt, [[9.4, 0], [9.9, 1]]);
    const p = mixPose(br, [
      [k, {r: {abdomen: [0.04, 0, 0], chest: [0.08, 0, UWH.lean * 0.05], head: [-0.06, 0, UWH.lean * 0.12], upperArm_L: [-1.45, 0, -0.25], upperArm_R: [-1.45, 0, 0.25], forearm_L: [-0.45, 0, 0], forearm_R: [-0.45, 0, 0], foot_L: [0.3, 0, 0], foot_R: [0.3, 0, 0]}}],
      [tw, {r: {neck: [0, -0.35, 0], head: [-0.05, -0.55, -0.08], upperArm_L: [0.1, 0, 0.12], upperArm_R: [0.1, 0, -0.12], forearm_L: [-0.3, 0, 0], forearm_R: [-0.3, 0, 0]}}],
      [la, {r: {head: [-0.05, 0.08, -0.1], upperArm_L: [-1.0, 0, -0.32], upperArm_R: [-1.0, 0, 0.32], forearm_L: [-2.1, 0, 0], forearm_R: [-2.1, 0, 0]}}]]);
    p.yaw = 1.25 * tw; p.off = [0, 0.025 * k, 0]; p.pout = 0.85 * k; p.laugh = 0.25 + 0.3 * tw * g + la * (0.4 + 0.3 * g); return p;
  },
  ueyelids(t) {
    // kisses on your eyelids: "close your eyes", her hands on your face, and the dark comes; two soft kisses on
    // your eyelids, your eyes open to her right there, and she kisses your lips
    const lt = pT('ueyelids', t), br = Math.sin(t * TAU / 4.6), up = kf(lt, [[0.6, 0], [1.4, 1], [7.6, 1], [8.2, 0]]), lid = uLidK(lt), ks = kf(lt, [[5.6, 0], [6.1, 1], [7.4, 1], [7.9, 0]]);
    const p = mixPose(br, [[up, {r: {abdomen: [0.04, 0, 0], chest: [0.06 + 0.06 * (lid + ks), 0, 0], head: [-0.12 + 0.04 * ks, 0, UWH.lean * 0.12 * ks], upperArm_L: UFACE.ua(1), upperArm_R: UFACE.ua(-1),
      forearm_L: [UFACE.fa, 0, 0], forearm_R: [UFACE.fa, 0, 0], hand_L: [0.15, 0.5, 0], hand_R: [0.15, -0.5, 0], foot_L: [0.35 * (lid + ks), 0, 0], foot_R: [0.35 * (lid + ks), 0, 0]}}]]);
    p.off = [0, 0.03 * Math.min(1, lid + ks), 0]; p.pout = Math.min(1, lid + ks); p.laugh = 0.3 + 0.3 * kf(lt, [[4.8, 0], [5.2, 1], [5.5, 0]]) + 0.3 * kf(lt, [[7.8, 0], [8.4, 1]]); return p;
  },
  ucheekdance(t) {
    // dancing cheek to cheek in the dark: arms round your neck, her cheek against yours, swaying slowly and turning
    // round together while she hums
    const lt = pT('ucheekdance', t), br = Math.sin(t * TAU / 5), sw = Math.sin(lt * 1.1), k = kf(lt, [[0, 0], [1.2, 1]]);
    const p = mixPose(br, [[k, {r: {...NECK_ARMS, pelvis: [0, 0.06 * sw, 0.05 * sw], abdomen: [0.04, 0, -0.03 * sw], chest: [0.08, -0.04 * sw, 0], neck: [0.05, 0.4, 0], head: [0.05, 0.5 + 0.04 * sw, 0.05 * sw],
      thigh_L: [-0.08 * Math.max(0, sw), 0, 0], shin_L: [0.2 * Math.max(0, sw), 0, 0], thigh_R: [-0.08 * Math.max(0, -sw), 0, 0], shin_R: [0.2 * Math.max(0, -sw), 0, 0], foot_L: [0.15, 0, 0], foot_R: [0.15, 0, 0]}}]]);
    const yaw = 0.12 * lt; p.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)); p.off = [0, 0.01 * k, 0]; p.laugh = 0.3; return p;
  },
  uwindow(t) {
    // wrapped up at the window: a blanket round the two of you, her back against you, holding its edges together
    // in front, her head tipped back against your shoulder, looking out at the night
    const lt = pT('uwindow', t), br = Math.sin(t * TAU / 5.5), sw = Math.sin(lt * 0.5), k = kf(lt, [[0, 0], [1.2, 1]]), lk = kf(lt % 14, [[5, 0], [6, 1], [8.5, 1], [9.5, 0]]);
    const p = mixPose(br, [[k, {r: {pelvis: [-0.04, 0.02 * sw, 0], abdomen: [-0.04, 0, 0], chest: [-0.06, 0, 0], neck: [-0.06, 0.2 * lk, 0], head: [-0.12, 0.35 * lk, 0.18 - 0.08 * lk],
      upperArm_L: [-0.4, 0, -0.3], upperArm_R: [-0.4, 0, 0.3], forearm_L: [-1.3, 0, 0], forearm_R: [-1.3, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0]}}]]);
    p.laugh = 0.25 + 0.25 * lk; return p;
  },
  uceiling(t) {
    // lying side by side on the carpet looking up: her head on your arm, she points out shapes on the ceiling, and
    // now and then turns her head to look at you and smile
    const p = MOTIONS.lie(t), lt = pT('uceiling', t), c = lt % 16, pt = kf(c, [[1, 0], [1.8, 1], [5, 1], [5.8, 0]]), lk = kf(c, [[7, 0], [7.8, 1], [12, 1], [12.8, 0]]), wv = Math.sin(lt * 1.5) * 0.15 * pt;
    Object.assign(p.r, {neck: [0.1, 0, 0], head: [0.12, 0.25 * (1 - lk) + 0.85 * lk, 0], upperArm_R: [-1.45 - 0.3 * pt, wv, 0.05], forearm_R: [-0.1 - 0.9 * (1 - pt), 0, 0], hand_R: [0.1, 0, 0],
      upperArm_L: [-0.3, 0, 0.35], forearm_L: [-0.8, 0, 0]});
    p.laugh = 0.3 + 0.35 * lk; return p;
  },
  usofa(t) {
    // curled up beside you on the sofa, leaning into you, her head resting near your shoulder, a hand on your knee
    const p = MOTIONS.sit(t), lt = pT('usofa', t), sg = Math.max(0, Math.sin(lt * 0.45)) ** 6;
    Object.assign(p.r, {abdomen: [0.04, -0.08, UWH.lean * -0.06], chest: [0.02, -0.12, UWH.lean * -0.1], neck: [0.03, -0.2, UWH.lean * -0.12], head: [-0.02, -0.4, UWH.lean * -0.2],
      upperArm_R: [-0.8, 0, -0.9], forearm_R: [-0.7, 0, 0], upperArm_L: [-0.7, 0, -0.45], forearm_L: [-0.9, 0, 0], hand_L: [0.2, 0, 0]});
    p.br *= 1 + sg; p.laugh = 0.3 + 0.1 * sg; return p;
  },
  mirrorflirt(t) {
    // flirting with herself in the mirror: turning side to side admiring herself, a hand in her hair, then she
    // kisses her fingertips, blows the kiss at her reflection, and bursts out laughing at herself behind her hand
    const lt = t - (MSTART.mirrorflirt ?? 0), c = (lt % 12) / 12, br = Math.sin(t * TAU / 4.4), tw = Math.sin(lt * 1.2);
    const adm = kf(c, [[0, 1], [0.24, 1], [0.3, 0], [0.94, 0], [1, 1]]), lip = kf(c, [[0.26, 0], [0.31, 1], [0.37, 1], [0.4, 0]]), blow = kf(c, [[0.37, 0], [0.42, 1], [0.5, 1], [0.55, 0]]), lau = kf(c, [[0.52, 0], [0.57, 1], [0.84, 1], [0.92, 0]]);
    const sh = Math.abs(Math.sin(lt * 13)) * lau;
    const p = mixPose(br, [
      [adm, {r: {pelvis: [0, 0.18 * tw, 0.03], chest: [-0.03, 0.1 * tw, 0], neck: [0, -0.12 * tw, 0], head: [-0.03, -0.2 * tw, 0.08], upperArm_L: [-1.0, 0, 0.9], forearm_L: [-1.7, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [0.2, 0, -0.5], forearm_R: [-1.65, 0, 0], hand_R: [0.35, 0, 0]}}],
      [lip, {r: {head: [-0.05, 0, 0.05], upperArm_R: [-1.3, 0, 0.36], forearm_R: [-2.3, 0, 0], hand_R: [0.1, 0, 0]}}],
      [blow, {r: {chest: [0.06, 0, 0], head: [-0.08, 0, 0.1], upperArm_R: [-1.45, 0, -0.15], forearm_R: [-0.35, 0, 0], hand_R: [-0.4, 0, 0]}}],
      [lau, {r: {abdomen: [0.08 + 0.05 * sh, 0, 0], chest: [0.1 + 0.04 * sh, 0, 0], neck: [-0.12, 0, 0], head: [-0.16, 0.12, -0.1], upperArm_L: [-1.25, 0, -0.32], forearm_L: [-2.2, 0, 0], hand_L: [0.15, 0, 0], upperArm_R: [0.1, 0, -0.15], forearm_R: [-0.5, 0, 0]}}]],
      {pelvis: [0, 0, 0.03], thigh_R: [-0.1, 0, -0.03], shin_R: [0.2, 0, 0]});
    p.pout = lip + 0.8 * blow; p.laugh = 0.25 * adm + lau; return p;
  },
  spinsway(t) {
    // a slow dance spin on the spot, up on her toes with her arms floating out (her braid swings out behind her),
    // then a slow sway of the hips before the next spin
    const lt = t - (MSTART.spinsway ?? 0), n = Math.floor(lt / 8), ph = lt % 8, sp = s3(Math.min(1, ph / 2.6)), br = Math.sin(t * TAU / 4.4);
    const up = kf(ph, [[0, 0], [0.5, 1], [2.3, 1], [3.1, 0], [7.6, 0], [8, 0]]), sw = Math.sin((ph - 2.6) * 1.6) * s3((ph - 2.6) / 0.8) * s3((8 - ph) / 0.6), yaw = TAU * (n + sp);
    return {br, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), off: [0.03 * sw, 0, 0], laugh: 0.3 + 0.3 * up, r: {
      pelvis: [0, 0.1 * sw, 0.08 * sw], abdomen: [0, -0.04 * sw, -0.04 * sw], chest: [-0.06 * up, -0.05 * sw, -0.05 * sw], neck: [-0.05 * up, 0, 0.04 * sw], head: [-0.12 * up, 0.1 * sw, 0.08 * sw],
      upperArm_L: [-0.4 * up - 0.15 * (1 - up), 0, 0.2 + 1.1 * up + 0.08 * sw], upperArm_R: [-0.4 * up - 0.15 * (1 - up), 0, -0.2 - 1.1 * up + 0.08 * sw],
      forearm_L: [-0.35 - 0.2 * (1 - up), 0, 0], forearm_R: [-0.35 - 0.2 * (1 - up), 0, 0], hand_L: [0.1, 0, 0.25 * up], hand_R: [0.1, 0, -0.25 * up],
      thigh_L: [-0.05 * Math.max(0, sw), 0, 0], shin_L: [0.15 * Math.max(0, sw), 0, 0], thigh_R: [-0.05 * Math.max(0, -sw), 0, 0], shin_R: [0.15 * Math.max(0, -sw), 0, 0], foot_L: [0.3 * up, 0, 0], foot_R: [0.3 * up, 0, 0]}};
  },
  mirroradmire(t) {
    // admiring herself in the mirror: hands on her hips turning this way and that, two happy little jumps, a sway
    // of the hips, then she bends right down to check her toes and comes back up smiling
    const lt = t - (MSTART.mirroradmire ?? 0), L = lt % 16, c = L / 16, br = Math.sin(t * TAU / 4.4), tw = Math.sin(lt * 1.1), s2 = Math.sin(lt * 2.2);
    const adm = kf(c, [[0, 1], [0.2, 1], [0.23, 0], [0.96, 0], [1, 1]]), jmp = kf(c, [[0.21, 0], [0.24, 1], [0.38, 1], [0.41, 0]]), swy = kf(c, [[0.39, 0], [0.43, 1], [0.56, 1], [0.6, 0]]), bend = kf(c, [[0.58, 0], [0.66, 1], [0.84, 1], [0.92, 0]]);
    const jl = L - 3.84; let air = 0, cr = 0;
    if (jl >= 0 && jl < 2.24) { const jp = (jl / 1.12) % 1; air = jp > 0.3 && jp < 0.72 ? Math.sin((jp - 0.3) / 0.42 * Math.PI) : 0; cr = jp < 0.3 ? Math.sin(jp / 0.3 * Math.PI) * 0.8 : jp > 0.72 ? Math.sin((jp - 0.72) / 0.28 * Math.PI) * 0.6 : 0; }
    const p = mixPose(br, [
      [adm, {r: {pelvis: [0, 0.3 * tw, 0.04], chest: [-0.04, 0.12 * tw, 0], neck: [0, -0.15 * tw, 0], head: [-0.02, -0.3 * tw, 0.06], upperArm_L: [0.2, 0, 0.5], forearm_L: [-1.65, 0, 0], hand_L: [0.35, 0, 0], upperArm_R: [0.2, 0, -0.5], forearm_R: [-1.65, 0, 0], hand_R: [0.35, 0, 0]}}],
      [jmp, {r: {pelvis: [0.12 * cr, 0, 0], chest: [0.05 * cr - 0.06 * air, 0, 0], head: [-0.1 * cr - 0.1 * air, 0, 0], thigh_L: [-0.5 * cr - 0.1 * air, 0, 0.05], thigh_R: [-0.5 * cr - 0.1 * air, 0, -0.05], shin_L: [0.9 * cr + 0.4 * air, 0, 0], shin_R: [0.9 * cr + 0.4 * air, 0, 0],
        foot_L: [-0.4 * cr + 0.4 * air, 0, 0], foot_R: [-0.4 * cr + 0.4 * air, 0, 0], upperArm_L: [-0.5 - 0.5 * air, 0, 0.3], upperArm_R: [-0.5 - 0.5 * air, 0, -0.3], forearm_L: [-1.4, 0, 0], forearm_R: [-1.4, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0]}}],
      [swy, {r: {pelvis: [0, 0.12 * s2, 0.1 * s2], abdomen: [0, 0, -0.05 * s2], chest: [0, -0.06 * s2, -0.06 * s2], head: [-0.04, 0.12 * s2, 0.1 * s2], upperArm_L: [-0.2, 0, 0.25 + 0.1 * s2], upperArm_R: [-0.2, 0, -0.25 + 0.1 * s2], forearm_L: [-0.6, 0, 0], forearm_R: [-0.6, 0, 0],
        thigh_L: [-0.1 * Math.max(0, s2), 0, 0], shin_L: [0.25 * Math.max(0, s2), 0, 0], thigh_R: [-0.1 * Math.max(0, -s2), 0, 0], shin_R: [0.25 * Math.max(0, -s2), 0, 0]}}],
      [bend, {r: {pelvis: [1.45, 0, 0], abdomen: [0.3, 0, 0], chest: [0.25, 0, 0], neck: [0.25, 0, 0], head: [0.3, 0.15 * Math.sin(lt * 1.5), 0], thigh_L: [-1.5, 0, 0.03], thigh_R: [-1.5, 0, -0.03], shin_L: [0.1, 0, 0], shin_R: [0.1, 0, 0],
        upperArm_L: [-2.0, 0, 0.1], upperArm_R: [-2.0, 0, -0.1], forearm_L: [-0.2 - 0.15 * Math.max(0, Math.sin(lt * 4)), 0, 0], forearm_R: [-0.2, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0]}}]]);
    p.air = 0.12 * air * jmp; p.laugh = 0.3 + 0.5 * jmp + 0.2 * swy; return p;
  },
  lietogether(t) { return lieTogetherP(pT('lietogether', t), 1); },
  lietogether2(t) { return mirrorP(lieTogetherP(pT('lietogether2', t), -1)); },
  twerk(t) {
    // twerking: a wide low squat, hands on her knees, the hips popped back and forth on the beat while the chest
    // stays still, a bounce in the knees, looking back over her shoulder now and then
    const lt = t - (MSTART.twerk ?? 0), w = lt * TAU * 2.2, pop = Math.sin(w), bo = 0.5 + 0.5 * Math.sin(w * 0.5), look = kf((lt % 8) / 8, [[0, 0], [0.45, 0], [0.55, 1], [0.8, 1], [0.9, 0]]);
    const pel = 0.42 + 0.24 * pop, th = -0.85 - 0.08 * bo, kn = 1.2 + 0.12 * bo;
    return {br: 0, off: [0.02 * Math.sin(lt * 0.9), 0, 0], laugh: 0.15 + 0.2 * look, r: {pelvis: [pel, 0, 0], abdomen: [0.05 - 0.16 * pop, 0, 0], chest: [0.16 - 0.05 * pop, 0.12 * look, 0], neck: [-0.25, 0.2 * look, 0], head: [-0.2, 0.55 * look, 0.08 * look],
      thigh_L: [th - pel, 0, 0.36], thigh_R: [th - pel, 0, -0.36], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) + 0.02, 0, -0.05], foot_R: [-(th + kn) + 0.02, 0, 0.05],
      upperArm_L: [-0.75, 0, 0.12], upperArm_R: [-0.75, 0, -0.12], forearm_L: [-0.25, 0, 0], forearm_R: [-0.25, 0, 0], hand_L: [0.35, 0, 0], hand_R: [0.35, 0, 0]}};
  },
  bodyroll(t) {
    // a slow body roll: a wave travelling down from the chest through the waist to the hips and knees, one hand in
    // her hair, the other sliding down her side
    const w = t * TAU * 0.55, s1 = Math.sin(w), s2 = Math.sin(w - 0.9), s3_ = Math.sin(w - 1.8), s4 = Math.sin(w - 2.4);
    const pel = -0.16 * s3_, kn = 0.28 + 0.25 * s4, th = -0.14 - 0.12 * s4;
    return {br: 0, off: [0, 0, 0], r: {pelvis: [pel, 0, 0.04 * s2], abdomen: [0.2 * s2, 0, 0], chest: [0.24 * s1, 0, -0.03 * s2], neck: [-0.1 * s1, 0, 0], head: [-0.15 * Math.sin(w + 0.6), 0.1 * s2, 0.08],
      thigh_L: [th - pel, 0, 0.06], thigh_R: [th - pel, 0, -0.06], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) * 0.8, 0, 0], foot_R: [-(th + kn) * 0.8, 0, 0],
      upperArm_R: [-2.45, 0, -0.55], forearm_R: [-2.0, 0, 0], hand_R: [0.2, 0, 0], upperArm_L: [-0.25 + 0.15 * s2, 0, 0.3], forearm_L: [-0.55 - 0.3 * s1, 0, 0], hand_L: [0.2, 0, 0]}, laugh: 0.15};
  },
  hipsway(t) {
    // a hip sway: the hips swinging side to side and round in a figure of eight with a soft knee on each side,
    // arms flowing up over her head, head tilting with the music
    const w = t * TAU * 0.5, s = Math.sin(w), c2 = Math.sin(2 * w), up = 0.5 + 0.5 * Math.sin(w * 0.5);
    return {br: 0, off: [0.05 * s, 0, 0], laugh: 0.2, r: {pelvis: [0.04 * c2, 0.14 * c2, 0.15 * s], abdomen: [0, -0.06 * c2, -0.06 * s], chest: [0, -0.06 * c2, -0.08 * s], neck: [0, 0, 0.05 * s], head: [0.02, 0.1 * c2, 0.14 * s],
      thigh_L: [-0.16 * Math.max(0, -s), 0, -0.15 * s], thigh_R: [-0.16 * Math.max(0, s), 0, -0.15 * s], shin_L: [0.38 * Math.max(0, -s), 0, 0], shin_R: [0.38 * Math.max(0, s), 0, 0], foot_L: [0.15 * Math.max(0, -s), 0, 0], foot_R: [0.15 * Math.max(0, s), 0, 0],
      upperArm_L: [-1.2 - 1.2 * up + 0.2 * s, 0, 0.45], forearm_L: [-0.9 - 0.4 * up, 0, 0], hand_L: [0.2, 0.2 * s, 0], upperArm_R: [-1.2 - 1.2 * up - 0.2 * s, 0, -0.45], forearm_R: [-0.9 - 0.4 * up, 0, 0], hand_R: [0.2, -0.2 * s, 0]}};
  },
  stepclap(t) {
    // a happy step-touch: stepping side to side on the beat with a bounce, clapping on every other beat, shoulders
    // bouncing, a big smile
    const b = t * 2.1, ph = b % 2, side = Math.sin(Math.PI * b / 2), bo = Math.abs(Math.sin(Math.PI * b)), clap = Math.max(0, Math.cos(Math.PI * b)) ** 6;
    const lL = Math.max(0, side), lR = Math.max(0, -side);
    return {br: 0, off: [0.13 * side, 0, 0], laugh: 0.5, r: {pelvis: [0, 0, 0.05 * side], chest: [0.04 * bo, 0.08 * side, -0.04 * side], head: [0.05 * bo, -0.1 * side, 0.06 * side],
      thigh_L: [-0.2 * lR, 0, 0.12 * lR], thigh_R: [-0.2 * lL, 0, -0.12 * lL], shin_L: [0.15 + 0.3 * lR + 0.1 * bo, 0, 0], shin_R: [0.15 + 0.3 * lL + 0.1 * bo, 0, 0], foot_L: [0.2 * lR, 0, 0], foot_R: [0.2 * lL, 0, 0],
      upperArm_L: [-1.3, 0, -0.1 + 0.5 * (1 - clap)], upperArm_R: [-1.3, 0, 0.1 - 0.5 * (1 - clap)], forearm_L: [-1.2 + 0.4 * (1 - clap), 0, 0], forearm_R: [-1.2 + 0.4 * (1 - clap), 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0]}};
  },
  singalong(t) {
    // singing into a hairbrush: the brush up at her mouth like a microphone, belting it out, head thrown back on the
    // big notes with the free arm flung out wide, bouncing to the beat, eyes squeezed shut, then laughing
    const lt = t - (MSTART.singalong ?? 0), c = (lt % 6) / 6, big = kf(c, [[0, 0], [0.35, 0], [0.45, 1], [0.7, 1], [0.8, 0]]), bo = Math.abs(Math.sin(lt * Math.PI * 2.1)) * 0.5;
    return {br: 0, off: [0, 0, 0], laugh: kf(c, [[0.8, 0], [0.88, 0.6], [1, 0.2]]), yawn: 0.35 * big, pout: 0.3 * (1 - big), r: {
      chest: [-0.15 * big + 0.04 * bo, 0, 0], neck: [-0.15 * big, 0, 0], head: [-0.35 * big + 0.06 * bo, 0.15 * Math.sin(lt * 1.3), -0.1],
      upperArm_R: [-1.25, 0.6, 0.72], forearm_R: [-2.25, 0, 0], hand_R: [0.2, 0, 0.75], upperArm_L: [-0.2 - 1.6 * big, 0, 0.25 + 0.8 * big], forearm_L: [-1.2 * (1 - big) - 0.15, 0, 0], hand_L: [-0.2 * big, 0, 0],
      thigh_R: [-0.12 * bo, 0, 0], shin_R: [0.25 * bo, 0, 0], thigh_L: [-0.06 * bo, 0, 0], shin_L: [0.12 * bo, 0, 0]}};
  },
  // ---- pole dance: each move also returns pole: [orbit angle, distance from the pole, facing offset]. stepPole
  // places her round the pole from those (0 facing offset = facing the pole, +PI/2 = the pole at her right side).
  polewalk(t) {
    // a slow, deliberate saunter round the pole, right hand high on it, hips rolling with each step, the free hand
    // trailing through her hair; the legs are the real walk, timed to the ground she covers
    const lt = pT('polewalk', t), w = MOTIONS.walk(LOCO.ph.walk), s = Math.sin(lt * TAU * 0.46), h = 0.5 + 0.5 * Math.sin(lt * 0.9);
    const r = {...w.r};
    r.pelvis = [0.04, w.r.pelvis[1] * 1.6, w.r.pelvis[2] * 2.4 + 0.05]; r.chest = [-0.1, w.r.chest[1] * 0.6, -0.08]; r.head = [-0.05, 0.25, 0.12 + 0.05 * s];
    r.upperArm_R = [-1.15, 0, -1.25]; r.forearm_R = [-0.5, 0, 0]; r.hand_R = [0.1, 0, 0.3];
    r.upperArm_L = [-1.6 - 0.9 * h, 0, 0.55 + 0.2 * s]; r.forearm_L = [-1.3 - 0.6 * h, 0, 0]; r.hand_L = [0.2, 0, 0];
    return {br: w.br, off: [0, 0, 0], r, laugh: 0.12, grip: [0, 1], pole: [-0.85 * lt, 0.5, Math.PI / 2]};
  },
  polespin(t) {
    // a fireman spin: a step in, both hands high on the pole, then she swings up off the floor with her knees
    // together and tucked, leaning out as she sweeps round, sinking as the spin slows, and steps down into the next
    const lt = pT('polespin', t), T = 3.4, ph = (lt / T) % 1, cyc = Math.floor(lt / T);
    const up = kf(ph, [[0, 0], [0.18, 0], [0.3, 1], [0.72, 1], [0.86, 0], [1, 0]]);
    const air = kf(ph, [[0, 0], [0.2, 0], [0.34, 0.34], [0.55, 0.22], [0.8, 0.02], [0.86, 0], [1, 0]]);
    const spin = kf(ph, [[0, 0], [0.18, 0.35], [0.34, 1.6], [0.6, 3.7], [0.84, 4.9], [1, 5.3]]);
    const st = Math.sin(ph * TAU * 2) * (1 - up);
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.1, grip: [1, 1], pole: [-(cyc * 5.3 + spin), 0.37 - 0.08 * up, Math.PI / 2 - 0.5 - 0.25 * up], r: {
      pelvis: [0.15 * up, 0, -0.12 * up], abdomen: [0.1 * up, 0, -0.05 * up], chest: [-0.12 + 0.05 * up, 0, -0.14 * up], neck: [0, 0, 0.1 * up], head: [-0.15 * up, 0.3 * up, 0.2 * up],
      thigh_L: [-0.25 * st - 1.25 * up, 0, 0.04 - 0.08 * up], thigh_R: [0.25 * st - 1.15 * up, 0, -0.04 - 0.08 * up],
      shin_L: [0.25 * Math.max(0, st) + 1.65 * up, 0, 0], shin_R: [0.25 * Math.max(0, -st) + 1.75 * up, 0, 0], foot_L: [0.5 * up, 0, 0], foot_R: [0.55 * up, 0, 0],
      upperArm_R: [-1.7 - 0.5 * up, 0, -1.0], forearm_R: [-0.35, 0, 0], hand_R: [0, 0, 0.3],
      upperArm_L: [-1.7 - 0.3 * up, 0, -0.35], forearm_L: [-0.6, 0, 0], hand_L: [0, 0, -0.4]}};
  },
  poleclimb(t) {
    // climb and pose: hand over hand up the pole with the knees gripping in turn, then a seated pose high up with
    // the legs crossed round the pole, back arched and one arm opened out as she turns slowly, then a slow slide down
    const lt = pT('poleclimb', t), T = 13, ph = (lt / T) % 1;
    const air = kf(ph, [[0, 0], [0.06, 0], [0.12, 0.3], [0.16, 0.3], [0.22, 0.62], [0.26, 0.62], [0.32, 0.86], [0.74, 0.86], [0.92, 0], [1, 0]]);
    const clb = kf(ph, [[0, 0], [0.05, 1], [0.32, 1], [0.38, 0], [0.74, 0], [0.8, 0.5], [0.92, 0.3], [0.97, 0], [1, 0]]);
    const sit = kf(ph, [[0, 0], [0.32, 0], [0.4, 1], [0.72, 1], [0.82, 0], [1, 0]]);
    const g = Math.sin(lt * TAU * 0.9), arch = sit * (0.5 + 0.5 * Math.sin(lt * 1.2));
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.1 * sit, grip: [1 - sit, 1], pole: [-0.32 * lt, 0.17 + 0.05 * sit, 0], r: {
      pelvis: [0.1 * clb - 0.1 * sit, 0, 0], abdomen: [0.05 * clb - 0.12 * arch, 0, 0], chest: [0.1 * clb - 0.3 * arch, 0, 0], neck: [-0.15 * arch, 0, 0], head: [-0.3 * arch + 0.05, 0.2 * sit, 0.1 * sit],
      thigh_L: [-(0.75 + 0.35 * g) * clb - 1.1 * sit, 0, 0.12 * clb + 0.05 * sit], thigh_R: [-(0.75 - 0.35 * g) * clb - 1.0 * sit, 0, -0.12 * clb - 0.12 * sit],
      shin_L: [(1.1 + 0.4 * g) * clb + 1.2 * sit, 0, 0.2 * sit], shin_R: [(1.1 - 0.4 * g) * clb + 1.35 * sit, 0, -0.25 * sit], foot_L: [0.45 * (clb + sit), 0, 0], foot_R: [0.45 * (clb + sit), 0, 0],
      upperArm_R: [-2.75 + 0.25 * g * clb, 0, -0.2], forearm_R: [-0.4 - 0.4 * clb, 0, 0], hand_R: [0, 0, 0],
      upperArm_L: [-2.55 * (1 - sit) - 0.9 * sit - 0.25 * g * clb, 0, 0.2 + 1.0 * sit], forearm_L: [-0.5 * (1 - sit) - 0.15 * sit, 0, 0], hand_L: [0.2 * sit, 0, 0]}};
  },
  polewave(t) {
    // body waves on the pole: facing it with both hands on it, a slow roll down into a deep squat and back up,
    // then she turns her back to it, reaches up behind for it and slides down it and back up, hips circling
    const lt = pT('polewave', t), T = 10, ph = (lt / T) % 1, back = kf(ph, [[0, 0], [0.45, 0], [0.55, 1], [0.92, 1], [1, 0]]);
    const w = lt * TAU * 0.4, s1 = Math.sin(w), s2 = Math.sin(w - 0.9), s3_ = Math.sin(w - 1.8);
    const dip = 0.5 - 0.5 * Math.cos(lt * TAU / 5), kn = 0.25 + 1.55 * dip, th = -0.15 - 1.05 * dip;
    const pel = -0.15 * s3_ * (1 - back) + 0.25 * dip, fr = 1 - back;
    return {br: 0, off: [0, 0, 0], laugh: 0.12, grip: [1, 1], pole: [-0.08 * lt, 0.34 - 0.13 * back, Math.PI * back], r: {
      pelvis: [pel, 0.1 * s1 * back, 0.08 * s2], abdomen: [0.2 * s2 * fr - 0.08 * back, 0, 0], chest: [0.25 * s1 * fr - 0.12 * back + 0.15 * dip * fr, 0, 0], neck: [-0.1 * s1, 0, 0], head: [-0.12 * Math.sin(w + 0.6) - 0.1 * back, 0.12 * s2, 0.08],
      thigh_L: [th - pel, 0, 0.12 + 0.3 * dip * back], thigh_R: [th - pel, 0, -0.12 - 0.3 * dip * back], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) * 0.85, 0, 0], foot_R: [-(th + kn) * 0.85, 0, 0],
      upperArm_R: [(-1.9 + 0.4 * dip) * fr - 2.85 * back, 0, -0.2 * fr - 0.25 * back], forearm_R: [-0.7 * fr - 0.6 * back, 0, 0], hand_R: [0.1, 0, 0],
      upperArm_L: [(-1.9 + 0.4 * dip) * fr - 2.85 * back, 0, 0.2 * fr + 0.25 * back], forearm_L: [-0.7 * fr - 0.6 * back, 0, 0], hand_L: [0.1, 0, 0]}};
  },
  poleback(t) {
    // a lean-back spin: the right hand high on the pole and the inside knee hooked round it, she leans right back
    // with her chest open and her hair hanging, the free arm sweeping wide, the outside leg long, carried round
    const lt = pT('poleback', t), T = 4.2, ph = (lt / T) % 1, cyc = Math.floor(lt / T);
    const up = kf(ph, [[0, 0], [0.15, 0], [0.28, 1], [0.75, 1], [0.88, 0], [1, 0]]);
    const air = kf(ph, [[0, 0], [0.16, 0], [0.3, 0.2], [0.72, 0.1], [0.86, 0], [1, 0]]);
    const spin = kf(ph, [[0, 0], [0.15, 0.3], [0.3, 1.5], [0.75, 4.6], [0.9, 5.4], [1, 5.7]]);
    const sw = Math.sin(lt * TAU * 0.45), st = Math.sin(ph * TAU * 2) * (1 - up);
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.15, grip: [0, 1], pole: [-(cyc * 5.7 + spin), 0.42 + 0.06 * up, Math.PI / 2 - 0.2 * up], r: {
      pelvis: [-0.05 * up, 0, -0.1 * up], abdomen: [-0.25 * up, 0, -0.05 * up], chest: [-0.4 * up, 0, -0.1 * up], neck: [-0.25 * up, 0, 0], head: [-0.45 * up, 0.15 * up, 0.1 * up],
      thigh_R: [0.2 * st - 1.2 * up, 0, -0.05 - 0.15 * up], shin_R: [0.25 * Math.max(0, -st) + 1.7 * up, 0, 0], foot_R: [0.4 * up, 0, 0],
      thigh_L: [-0.2 * st + 0.35 * up, 0, 0.05 + 0.25 * up], shin_L: [0.25 * Math.max(0, st) + 0.1 * up, 0, 0], foot_L: [0.6 * up, 0, 0],
      upperArm_R: [-1.6 - 0.6 * up, 0, -1.0], forearm_R: [-0.25, 0, 0], hand_R: [0, 0, 0.3],
      upperArm_L: [-0.5 - 0.6 * up - 0.3 * sw, 0, 0.6 + 0.9 * up], forearm_L: [-0.3, 0, 0], hand_L: [0.2, 0, 0]}};
  },
  poleinvert(t) {
    // an inverted hold: she climbs, tips back until she hangs upside down with her legs hooked round the pole and
    // her arms open wide, turning slowly with her hair hanging, then rights herself and slides down
    const lt = pT('poleinvert', t), T = 15, ph = (lt / T) % 1;
    const air = kf(ph, [[0, 0], [0.05, 0], [0.12, 0.42], [0.18, 0.78], [0.8, 0.78], [0.94, 0], [1, 0]]);
    const clb = kf(ph, [[0, 0], [0.04, 1], [0.18, 1], [0.24, 0.3], [0.74, 0.3], [0.8, 0.8], [0.94, 0.4], [0.98, 0], [1, 0]]);
    const inv = kf(ph, [[0, 0], [0.2, 0], [0.32, 1], [0.66, 1], [0.78, 0], [1, 0]]);
    const g = Math.sin(lt * TAU * 0.9) * clb * (1 - inv), op = inv * (0.85 + 0.15 * Math.sin(lt * 1.3));
    return {br: 0, off: [0, 0, 0], air, flr: 1, tilt: -2.95 * inv, grip: [1 - inv, 1 - inv], pole: [-0.35 * lt, 0.16, 0], r: {
      pelvis: [0.1 * clb, 0, 0], abdomen: [0.05 * clb - 0.12 * inv, 0, 0], chest: [0.08 * clb - 0.2 * inv, 0, 0], neck: [-0.15 * inv, 0, 0], head: [-0.25 * inv, 0.15 * inv, 0],
      thigh_L: [-(0.75 + 0.35 * g) * clb - 0.55 * inv, 0, 0.1 * clb + 0.1 * inv], thigh_R: [-(0.75 - 0.35 * g) * clb - 0.5 * inv, 0, -0.1 * clb - 0.1 * inv],
      shin_L: [(1.1 + 0.4 * g) * clb + 1.5 * inv, 0, 0], shin_R: [(1.1 - 0.4 * g) * clb + 1.6 * inv, 0, 0], foot_L: [0.5 * clb + 0.5 * inv, 0, 0], foot_R: [0.5 * clb + 0.5 * inv, 0, 0],
      upperArm_R: [-2.75 * (1 - inv) - 0.2 * op, 0, -0.2 * (1 - inv) - 1.35 * op], forearm_R: [-0.6 * (1 - inv) - 0.15 * op, 0, 0], hand_R: [0, 0, 0],
      upperArm_L: [-2.6 * (1 - inv) - 0.2 * op, 0, 0.2 * (1 - inv) + 1.35 * op], forearm_L: [-0.6 * (1 - inv) - 0.15 * op, 0, 0], hand_L: [0, 0, 0]}};
  },
  chairspin(t) {
    // a chair spin: both hands on the pole, she lifts off with her knees drawn up as if sitting in a chair, back
    // tall, and sweeps round in a wide fast circle, then sets her feet down and goes again
    const lt = pT('chairspin', t), T = 3.6, ph = (lt / T) % 1, cyc = Math.floor(lt / T);
    const up = kf(ph, [[0, 0], [0.16, 0], [0.28, 1], [0.74, 1], [0.86, 0], [1, 0]]);
    const air = kf(ph, [[0, 0], [0.18, 0], [0.32, 0.42], [0.58, 0.3], [0.82, 0.02], [0.86, 0], [1, 0]]);
    const spin = kf(ph, [[0, 0], [0.16, 0.4], [0.32, 1.8], [0.62, 4.3], [0.84, 5.6], [1, 6.0]]);
    const st = Math.sin(ph * TAU * 2) * (1 - up);
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.12, grip: [1, 1], pole: [-(cyc * 6.0 + spin), 0.4 - 0.06 * up, Math.PI / 2 - 0.55 - 0.2 * up], r: {
      pelvis: [0.05 * up, 0, -0.1 * up], abdomen: [-0.05 * up, 0, -0.04 * up], chest: [-0.15 * up, 0, -0.1 * up], neck: [0, 0, 0.08 * up], head: [-0.1 * up, 0.35 * up, 0.15 * up],
      thigh_L: [-0.25 * st - 1.55 * up, 0, 0.03], thigh_R: [0.25 * st - 1.5 * up, 0, -0.03], shin_L: [0.25 * Math.max(0, st) + 1.5 * up, 0, 0], shin_R: [0.25 * Math.max(0, -st) + 1.55 * up, 0, 0],
      foot_L: [0.6 * up, 0, 0], foot_R: [0.6 * up, 0, 0],
      upperArm_R: [-2.2 - 0.3 * up, 0, -0.5], forearm_R: [-0.3, 0, 0], hand_R: [0, 0, 0.3], upperArm_L: [-1.9, 0, -0.4], forearm_L: [-0.5, 0, 0], hand_L: [0, 0, -0.3]}};
  },
  hipcircle(t) {
    // hip circles against the pole: her back to it and both hands reaching up behind her to hold it, the hips
    // drawing slow wide circles while she sinks into a low squat with the knees opening, then rises up again
    const lt = pT('hipcircle', t), w = lt * TAU * 0.5, c = Math.cos(w), sn = Math.sin(w), dip = 0.5 - 0.5 * Math.cos(lt * TAU / 7);
    const kn = 0.2 + 1.7 * dip, th = -0.12 - 1.15 * dip, pel = 0.12 * c + 0.3 * dip;
    return {br: 0, off: [0.06 * sn, 0, 0], laugh: 0.15, grip: [1, 1], pole: [-0.05 * lt, 0.24, Math.PI], r: {
      pelvis: [pel, 0.12 * sn, 0.14 * sn], abdomen: [-0.1 * c, -0.05 * sn, -0.06 * sn], chest: [-0.16 - 0.05 * c + 0.1 * dip, -0.05 * sn, -0.06 * sn], neck: [-0.1, 0, 0.05 * sn], head: [-0.15 + 0.08 * c, 0.15 * sn, 0.1 * sn],
      thigh_L: [th - pel, 0, 0.14 + 0.4 * dip], thigh_R: [th - pel, 0, -0.14 - 0.4 * dip], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) * 0.85, 0, -0.2 * dip], foot_R: [-(th + kn) * 0.85, 0, 0.2 * dip],
      upperArm_R: [-2.85, 0, -0.3], forearm_R: [-0.7, 0, 0], hand_R: [0.1, 0, 0], upperArm_L: [-2.85, 0, 0.3], forearm_L: [-0.7, 0, 0], hand_L: [0.1, 0, 0]}};
  },
  flyspin(t) {
    // the superman: she holds the pole at arm's length, kicks off and lays her body out flat in the air, legs
    // together and toes pointed, flying round the pole, then sweeps her feet back down to the floor
    const lt = pT('flyspin', t), T = 5, ph = (lt / T) % 1, cyc = Math.floor(lt / T);
    const fly = kf(ph, [[0, 0], [0.14, 0], [0.3, 1], [0.72, 1], [0.88, 0], [1, 0]]);
    const air = kf(ph, [[0, 0], [0.14, 0], [0.3, 0.88], [0.72, 0.8], [0.88, 0.02], [0.9, 0], [1, 0]]);
    const spin = kf(ph, [[0, 0], [0.14, 0.4], [0.3, 2.2], [0.72, 7.4], [0.9, 8.6], [1, 9.0]]);
    const st = Math.sin(ph * TAU * 2) * (1 - fly), sw = Math.sin(lt * TAU * 0.8) * fly;
    return {br: 0, off: [0, 0, 0], air, flr: 1, tilt: 1.35 * fly, laugh: 0.15, grip: [1, 1], pole: [-(cyc * 9.0 + spin), 0.42 + 0.36 * fly, 0.35 * (1 - fly)], r: {
      pelvis: [-0.05 * fly, 0, 0], abdomen: [-0.1 * fly, 0, 0], chest: [-0.15 * fly, 0, 0], neck: [-0.35 * fly, 0, 0], head: [-0.35 * fly, 0, 0],
      thigh_L: [-0.25 * st + 0.18 * fly + 0.06 * sw, 0, 0.02], thigh_R: [0.25 * st + 0.18 * fly - 0.06 * sw, 0, -0.02], shin_L: [0.25 * Math.max(0, st) + 0.05 * fly, 0, 0], shin_R: [0.25 * Math.max(0, -st) + 0.05 * fly, 0, 0],
      foot_L: [0.75 * fly, 0, 0], foot_R: [0.75 * fly, 0, 0],
      upperArm_R: [-2.3 - 0.6 * fly, 0, -0.15], forearm_R: [-0.25, 0, 0], hand_R: [0, 0, 0], upperArm_L: [-2.3 - 0.6 * fly, 0, 0.15], forearm_L: [-0.25, 0, 0], hand_L: [0, 0, 0]}};
  },
  invertv(t) {
    // an inverted V: up the pole, tipped upside down holding on with both hands, legs opening into a wide
    // straddle and closing again as she turns, then folding back down to the floor
    const lt = pT('invertv', t), T = 14, ph = (lt / T) % 1;
    const air = kf(ph, [[0, 0], [0.05, 0], [0.12, 0.42], [0.18, 0.8], [0.82, 0.8], [0.94, 0], [1, 0]]);
    const clb = kf(ph, [[0, 0], [0.04, 1], [0.18, 1], [0.24, 0], [0.76, 0], [0.82, 0.8], [0.94, 0.4], [0.98, 0], [1, 0]]);
    const inv = kf(ph, [[0, 0], [0.2, 0], [0.32, 1], [0.68, 1], [0.8, 0], [1, 0]]);
    const open = inv * (0.5 - 0.5 * Math.cos(lt * TAU / 4)), g = Math.sin(lt * TAU * 0.9) * clb * (1 - inv);
    return {br: 0, off: [0, 0, 0], air, flr: 1, tilt: -2.9 * inv, grip: [1, 1], pole: [-0.4 * lt, 0.2, 0], r: {
      pelvis: [0.1 * clb, 0, 0], abdomen: [0.05 * clb - 0.08 * inv, 0, 0], chest: [0.08 * clb - 0.12 * inv, 0, 0], neck: [-0.2 * inv, 0, 0], head: [-0.3 * inv, 0, 0],
      thigh_L: [-(0.75 + 0.35 * g) * clb - 0.1 * inv, 0, 0.1 * clb + 1.05 * open + 0.05 * inv], thigh_R: [-(0.75 - 0.35 * g) * clb - 0.1 * inv, 0, -0.1 * clb - 1.05 * open - 0.05 * inv],
      shin_L: [(1.1 + 0.4 * g) * clb + 0.05 * inv, 0, 0], shin_R: [(1.1 - 0.4 * g) * clb + 0.05 * inv, 0, 0], foot_L: [0.5 * clb + 0.7 * inv, 0, 0], foot_R: [0.5 * clb + 0.7 * inv, 0, 0],
      upperArm_R: [-2.75 * (1 - inv) - 2.6 * inv, 0, -0.2], forearm_R: [-0.6 * (1 - inv) - 0.2 * inv, 0, 0], hand_R: [0, 0, 0],
      upperArm_L: [-2.6 * (1 - inv) - 2.6 * inv, 0, 0.2], forearm_L: [-0.6 * (1 - inv) - 0.2 * inv, 0, 0], hand_L: [0, 0, 0]}};
  },
  polefloor(t) {
    // floor work: she slides down the pole into a sit, lies back on her elbows with one hand still on the pole,
    // scissors her legs up into a high V and down again, rolls her hips, then sits up and rises back up the pole
    const lt = pT('polefloor', t), T = 13, ph = (lt / T) % 1;
    const down = kf(ph, [[0, 0], [0.12, 1], [0.84, 1], [0.97, 0], [1, 0]]);
    const sit = kf(ph, [[0, 0], [0.1, 0], [0.18, 1], [0.8, 1], [0.88, 0], [1, 0]]);
    const lie = kf(ph, [[0, 0], [0.22, 0], [0.32, 1], [0.66, 1], [0.76, 0], [1, 0]]);
    const sc = Math.sin(lt * TAU * 0.55) * lie, v = lie * (0.6 + 0.4 * Math.sin(lt * 1.4));
    const th = -0.5 * down * (1 - sit) - 1.5 * sit - 0.5 * v, kn = 1.6 * down * (1 - sit) + 0.2 * sit * (1 - lie);
    return {br: 0, off: [0, 0, 0], air: 0, flr: 1, tilt: -1.0 * lie, laugh: 0.15, grip: [0, 1 - 0.4 * lie], pole: [-0.02 * lt, 0.42, Math.PI / 2 - 0.25], r: {
      pelvis: [0.25 * down * (1 - sit), 0, 0], abdomen: [0.1 * down * (1 - sit) + 0.15 * lie, 0, 0], chest: [0.1 * sit * (1 - lie) + 0.25 * lie, 0, 0], neck: [0.2 * lie, 0, 0], head: [0.25 * lie, 0.2 * sit, 0],
      thigh_L: [th + 0.5 * sc, 0, 0.06], thigh_R: [th - 0.5 * sc, 0, -0.06], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [0.6 * sit, 0, 0], foot_R: [0.6 * sit, 0, 0],
      upperArm_R: [-1.9 * (1 - lie) - 1.2 * lie, 0, -0.5], forearm_R: [-0.4, 0, 0], hand_R: [0, 0, 0],
      upperArm_L: [-0.3 * (1 - lie) + 0.55 * lie, 0, 0.35 + 0.1 * lie], forearm_L: [-0.4 - 1.2 * lie, 0, 0], hand_L: [0.3, 0, 0]}};
  },
  hairwhip(t) {
    // a hair-whip spin: one hand on the pole, quick circling steps round it while she throws her head round in
    // big circles, the chest following, the free arm flung out, her hair flying out from the spin
    const lt = pT('hairwhip', t), w = MOTIONS.walk(LOCO.ph.walk), a = lt * TAU * 0.8, c = Math.cos(a), sn = Math.sin(a);
    const r = {...w.r};
    r.pelvis = [0.06, w.r.pelvis[1] * 1.3, w.r.pelvis[2] * 1.5]; r.abdomen = [0.1 + 0.1 * c, 0, 0.08 * sn]; r.chest = [0.12 + 0.18 * c, 0.1 * sn, 0.16 * sn];
    r.neck = [0.2 * c, 0, 0.25 * sn]; r.head = [0.35 * c, 0.15 * sn, 0.4 * sn];
    r.upperArm_R = [-1.4, 0, -1.2]; r.forearm_R = [-0.35, 0, 0]; r.hand_R = [0, 0, 0.3];
    r.upperArm_L = [-0.4 + 0.3 * c, 0, 1.2 + 0.25 * sn]; r.forearm_L = [-0.3, 0, 0]; r.hand_L = [0.2, 0, 0];
    return {br: w.br, off: [0, 0, 0], r, laugh: 0.3, grip: [0, 1], pole: [-1.55 * lt, 0.52, Math.PI / 2]};
  },
  ballerina(t) {
    // a ballerina spin: right hand high on the pole, she rises onto one leg and swings round with the other leg
    // stretched long behind her in an arabesque, chest lifted, free arm reaching out, then steps through again
    const lt = pT('ballerina', t), T = 3.8, ph = (lt / T) % 1, cyc = Math.floor(lt / T);
    const up = kf(ph, [[0, 0], [0.15, 0], [0.28, 1], [0.76, 1], [0.88, 0], [1, 0]]);
    const air = kf(ph, [[0, 0], [0.18, 0], [0.32, 0.22], [0.6, 0.14], [0.84, 0], [1, 0]]);
    const spin = kf(ph, [[0, 0], [0.15, 0.35], [0.32, 1.7], [0.66, 4.2], [0.88, 5.3], [1, 5.6]]);
    const st = Math.sin(ph * TAU * 2) * (1 - up);
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.15, grip: [0, 1], pole: [-(cyc * 5.6 + spin), 0.5, Math.PI / 2 - 0.15 * up], r: {
      pelvis: [0.12 * up, 0, -0.06 * up], abdomen: [0.06 * up, 0, 0], chest: [-0.12 * up, 0, -0.08 * up], neck: [-0.05 * up, 0, 0], head: [-0.15 * up, 0.25 * up, 0.08 * up],
      thigh_R: [0.2 * st - 0.1 * up, 0, -0.03], shin_R: [0.25 * Math.max(0, -st) + 0.1 * up, 0, 0], foot_R: [0.7 * up, 0, 0],
      thigh_L: [-0.2 * st + 1.05 * up, 0, 0.06 + 0.12 * up], shin_L: [0.25 * Math.max(0, st) + 0.05 * up, 0, 0], foot_L: [0.8 * up, 0, 0],
      upperArm_R: [-2.3, 0, -0.6], forearm_R: [-0.2, 0, 0], hand_R: [0, 0, 0.3],
      upperArm_L: [-1.3 * up - 0.2, 0, 0.5 + 0.7 * up], forearm_L: [-0.2, 0, 0], hand_L: [0.2, 0, 0]}};
  },
  highkick(t) {
    // a high-kick spin: a fast swing round the pole on the right hand with the outside leg flung up in a high
    // straight kick at the top of the spin, the inside knee tucked, landing with a stamp into the next one
    const lt = pT('highkick', t), T = 3.2, ph = (lt / T) % 1, cyc = Math.floor(lt / T);
    const up = kf(ph, [[0, 0], [0.14, 0], [0.26, 1], [0.7, 1], [0.84, 0], [1, 0]]);
    const kick = kf(ph, [[0, 0], [0.24, 0], [0.4, 1], [0.56, 1], [0.7, 0], [1, 0]]);
    const air = kf(ph, [[0, 0], [0.16, 0], [0.3, 0.3], [0.56, 0.24], [0.8, 0], [1, 0]]);
    const spin = kf(ph, [[0, 0], [0.14, 0.4], [0.3, 1.9], [0.62, 4.6], [0.84, 5.7], [1, 6.0]]);
    const st = Math.sin(ph * TAU * 2) * (1 - up);
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.2, grip: [0, 1], pole: [-(cyc * 6.0 + spin), 0.46, Math.PI / 2 - 0.3 * up], r: {
      pelvis: [-0.1 * kick, 0, -0.08 * up], abdomen: [-0.05 * kick, 0, 0], chest: [-0.1 * up - 0.1 * kick, 0, -0.1 * up], neck: [0, 0, 0.05], head: [-0.1 * kick, 0.3 * up, 0.1 * up],
      thigh_R: [0.2 * st - 1.3 * up, 0, -0.05], shin_R: [0.25 * Math.max(0, -st) + 1.8 * up, 0, 0], foot_R: [0.5 * up, 0, 0],
      thigh_L: [-0.2 * st - 0.4 * up - 1.6 * kick, 0, 0.08 + 0.2 * kick], shin_L: [0.25 * Math.max(0, st) + 0.3 * up * (1 - kick), 0, 0], foot_L: [0.8 * up, 0, 0],
      upperArm_R: [-1.8 - 0.4 * up, 0, -0.9], forearm_R: [-0.3, 0, 0], hand_R: [0, 0, 0.3],
      upperArm_L: [-0.6 - 0.8 * kick, 0, 0.9 + 0.4 * up], forearm_L: [-0.3, 0, 0], hand_L: [0.2, 0, 0]}};
  },
  crucifix(t) {
    // the crucifix: up the pole, she locks it between her thighs and lets go with both hands, leaning back with
    // her arms spread wide and her chest open, turning slowly, then takes hold again and slides down
    const lt = pT('crucifix', t), T = 13, ph = (lt / T) % 1;
    const air = kf(ph, [[0, 0], [0.06, 0], [0.12, 0.32], [0.18, 0.62], [0.24, 0.84], [0.76, 0.84], [0.92, 0], [1, 0]]);
    const clb = kf(ph, [[0, 0], [0.05, 1], [0.24, 1], [0.3, 0], [0.74, 0], [0.8, 0.6], [0.94, 0.3], [1, 0]]);
    const free = kf(ph, [[0, 0], [0.28, 0], [0.38, 1], [0.68, 1], [0.76, 0], [1, 0]]);
    const g = Math.sin(lt * TAU * 0.9), lean = free * (0.75 + 0.25 * Math.sin(lt * 1.1));
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.2 * free, grip: [1 - free, 1 - free], pole: [-0.3 * lt, 0.17, 0], r: {
      pelvis: [0.1 * clb - 0.05 * free, 0, 0], abdomen: [0.05 * clb - 0.25 * lean, 0, 0], chest: [0.1 * clb - 0.4 * lean, 0, 0], neck: [-0.2 * lean, 0, 0], head: [-0.35 * lean, 0, 0],
      thigh_L: [-(0.75 + 0.35 * g) * clb * (1 - free) - 0.9 * free, 0, 0.12 * clb + 0.32 * free], thigh_R: [-(0.75 - 0.35 * g) * clb * (1 - free) - 0.85 * free, 0, -0.12 * clb - 0.32 * free],
      shin_L: [(1.1 + 0.4 * g) * clb * (1 - free) + 1.3 * free, 0, -0.35 * free], shin_R: [(1.1 - 0.4 * g) * clb * (1 - free) + 1.4 * free, 0, 0.35 * free],
      foot_L: [0.45 * clb + 0.6 * free, 0, 0], foot_R: [0.45 * clb + 0.6 * free, 0, 0],
      upperArm_R: [-2.75 * (1 - free) - 0.15 * free, 0, -0.2 * (1 - free) - 1.45 * free], forearm_R: [-0.4 * (1 - free) - 0.1 * free, 0, 0], hand_R: [0.2 * free, 0, 0],
      upperArm_L: [-2.6 * (1 - free) - 0.15 * free, 0, 0.2 * (1 - free) + 1.45 * free], forearm_L: [-0.4 * (1 - free) - 0.1 * free, 0, 0], hand_L: [0.2 * free, 0, 0]}};
  },
  butterfly(t) {
    // the butterfly: upside down, one knee hooked over the pole and the other leg stretched out long, both hands
    // on the pole below her, chest turned out to the room, slowly turning, then she comes back up and down
    const lt = pT('butterfly', t), T = 14, ph = (lt / T) % 1;
    const air = kf(ph, [[0, 0], [0.05, 0], [0.12, 0.42], [0.18, 0.82], [0.82, 0.82], [0.94, 0], [1, 0]]);
    const clb = kf(ph, [[0, 0], [0.04, 1], [0.18, 1], [0.24, 0], [0.76, 0], [0.82, 0.8], [0.94, 0.4], [0.98, 0], [1, 0]]);
    const inv = kf(ph, [[0, 0], [0.2, 0], [0.32, 1], [0.68, 1], [0.8, 0], [1, 0]]);
    const g = Math.sin(lt * TAU * 0.9) * clb * (1 - inv), ex = inv * (0.85 + 0.15 * Math.sin(lt * 1.2));
    return {br: 0, off: [0, 0, 0], air, flr: 1, tilt: -2.85 * inv, roll: 0.35 * inv, grip: [1, 1], pole: [-0.35 * lt, 0.2, 0], r: {
      pelvis: [0.1 * clb, 0, 0], abdomen: [0.05 * clb - 0.1 * inv, 0, 0], chest: [0.08 * clb - 0.18 * inv, 0.2 * inv, 0], neck: [-0.15 * inv, 0, 0], head: [-0.3 * inv, 0.2 * inv, 0],
      thigh_R: [-(0.75 - 0.35 * g) * clb - 0.45 * inv, 0, -0.1 * clb - 0.1 * inv], shin_R: [(1.1 - 0.4 * g) * clb + 1.6 * inv, 0, 0], foot_R: [0.5 * clb + 0.5 * inv, 0, 0],
      thigh_L: [-(0.75 + 0.35 * g) * clb + 0.55 * ex, 0, 0.1 * clb + 0.5 * ex], shin_L: [(1.1 + 0.4 * g) * clb + 0.05 * inv, 0, 0], foot_L: [0.5 * clb + 0.8 * inv, 0, 0],
      upperArm_R: [-2.75 * (1 - inv) - 2.5 * inv, 0, -0.2], forearm_R: [-0.6 * (1 - inv) - 0.3 * inv, 0, 0], hand_R: [0, 0, 0],
      upperArm_L: [-2.6 * (1 - inv) - 2.5 * inv, 0, 0.2], forearm_L: [-0.6 * (1 - inv) - 0.3 * inv, 0, 0], hand_L: [0, 0, 0]}};
  },
  spiral(t) {
    // a spiral descent: she climbs right to the top, then lets the pole carry her round and round in a seated
    // spin, knees together and back arched, sinking slowly all the way to the floor
    const lt = pT('spiral', t), T = 12, ph = (lt / T) % 1, cyc = Math.floor(lt / T);
    const air = kf(ph, [[0, 0], [0.05, 0], [0.12, 0.35], [0.2, 0.72], [0.28, 1.0], [0.34, 1.0], [0.9, 0], [1, 0]]);
    const clb = kf(ph, [[0, 0], [0.04, 1], [0.28, 1], [0.36, 0], [0.92, 0], [0.97, 0], [1, 0]]);
    const sit = kf(ph, [[0, 0], [0.3, 0], [0.38, 1], [0.88, 1], [0.95, 0], [1, 0]]);
    const spin = kf(ph, [[0, 0], [0.32, 0.6], [0.4, 1.6], [0.88, 12.5], [1, 13.0]]);
    const g = Math.sin(lt * TAU * 0.9) * clb;
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.12 * sit, grip: [1, 1], pole: [-(cyc * 13.0 + spin), 0.2 + 0.12 * sit, 0.6 * sit], r: {
      pelvis: [0.1 * clb, 0, -0.08 * sit], abdomen: [0.05 * clb - 0.12 * sit, 0, 0], chest: [0.1 * clb - 0.25 * sit, 0, -0.1 * sit], neck: [-0.1 * sit, 0, 0.05 * sit], head: [-0.25 * sit, 0.3 * sit, 0.1 * sit],
      thigh_L: [-(0.75 + 0.35 * g) - 0.8 * sit + 0.75 * (1 - clb) * (1 - sit), 0, 0.12 * clb], thigh_R: [-(0.75 - 0.35 * g) - 0.75 * sit + 0.75 * (1 - clb) * (1 - sit), 0, -0.12 * clb],
      shin_L: [(1.1 + 0.4 * g) * clb + 1.45 * sit, 0, 0], shin_R: [(1.1 - 0.4 * g) * clb + 1.5 * sit, 0, 0], foot_L: [0.45 * clb + 0.6 * sit, 0, 0], foot_R: [0.45 * clb + 0.6 * sit, 0, 0],
      upperArm_R: [-2.75 + 0.3 * sit, 0, -0.2], forearm_R: [-0.4, 0, 0], hand_R: [0, 0, 0], upperArm_L: [-2.2 + 0.2 * sit, 0, -0.2], forearm_L: [-0.5, 0, 0], hand_L: [0, 0, 0]}};
  },
  attitude(t) {
    // an attitude spin: on the right hand, both knees bent behind her, the back arched and the head dropped back
    // so her hair hangs, spinning down in a long slow sweep, then a hair flip as she lands
    const lt = pT('attitude', t), T = 4.4, ph = (lt / T) % 1, cyc = Math.floor(lt / T);
    const up = kf(ph, [[0, 0], [0.15, 0], [0.28, 1], [0.74, 1], [0.86, 0], [1, 0]]);
    const flip = kf(ph, [[0, 0], [0.84, 0], [0.9, 1], [0.97, 0], [1, 0]]);
    const air = kf(ph, [[0, 0], [0.16, 0], [0.3, 0.32], [0.7, 0.12], [0.84, 0], [1, 0]]);
    const spin = kf(ph, [[0, 0], [0.15, 0.35], [0.3, 1.6], [0.74, 4.8], [0.88, 5.6], [1, 5.9]]);
    const st = Math.sin(ph * TAU * 2) * (1 - up);
    return {br: 0, off: [0, 0, 0], air, flr: 1, laugh: 0.15, grip: [0, 1], pole: [-(cyc * 5.9 + spin), 0.44, Math.PI / 2 - 0.25 * up], r: {
      pelvis: [-0.05 * up + 0.2 * flip, 0, -0.08 * up], abdomen: [-0.2 * up + 0.15 * flip, 0, 0], chest: [-0.35 * up + 0.3 * flip, 0, -0.08 * up], neck: [-0.25 * up + 0.3 * flip, 0, 0], head: [-0.45 * up + 0.5 * flip, 0.2 * up, 0],
      thigh_L: [-0.2 * st + 0.35 * up, 0, 0.12 * up], thigh_R: [0.2 * st + 0.2 * up, 0, -0.12 * up], shin_L: [0.25 * Math.max(0, st) + 1.9 * up, 0, 0], shin_R: [0.25 * Math.max(0, -st) + 2.0 * up, 0, 0],
      foot_L: [0.6 * up, 0, 0], foot_R: [0.6 * up, 0, 0],
      upperArm_R: [-1.9 - 0.4 * up, 0, -0.8], forearm_R: [-0.25, 0, 0], hand_R: [0, 0, 0.3],
      upperArm_L: [-0.8 - 1.4 * up, 0, 0.6 + 0.3 * up], forearm_L: [-0.4 - 0.3 * up, 0, 0], hand_L: [0.2, 0, 0]}};
  },
  // ---- club dances and activities. ff() keeps a foot flat: its pitch cancels the pelvis, thigh and knee above it.
  shuffle(t) {
    // the shuffle: quick running-man steps on the beat, one foot kicking out and sliding back while the other
    // pivots heel-to-toe, a springy bounce, arms pumping close to the body
    const lt = pT('shuffle', t), b = lt * 2.3 * Math.PI, s = Math.sin(b), c = Math.cos(b), bo = Math.abs(Math.sin(b)), kL = Math.max(0, s), kR = Math.max(0, -s);
    const pel = 0.08 + 0.04 * bo, thL = -0.12 - 0.7 * kL + 0.25 * kR, thR = -0.12 - 0.7 * kR + 0.25 * kL, knL = 0.25 + 0.9 * kL, knR = 0.25 + 0.9 * kR;
    return {br: 0, off: [0.03 * c, 0, 0], air: 0.03 * bo, laugh: 0.45, r: {pelvis: [pel, 0.12 * s, 0.04 * s], abdomen: [0.04, -0.06 * s, 0], chest: [0.05 + 0.03 * bo, -0.12 * s, 0.03 * s], head: [0.06 * bo, 0.12 * s, 0],
      thigh_L: [thL - pel, 0.35 * c, 0.08], thigh_R: [thR - pel, 0.35 * c, -0.08], shin_L: [knL, 0, 0], shin_R: [knR, 0, 0], foot_L: [-(thL + knL) * 0.8 + 0.25 * kL, 0, 0], foot_R: [-(thR + knR) * 0.8 + 0.25 * kR, 0, 0],
      upperArm_L: [-0.5 - 0.5 * kR, 0, 0.25], upperArm_R: [-0.5 - 0.5 * kL, 0, -0.25], forearm_L: [-1.6, 0, 0], forearm_R: [-1.6, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0]}};
  },
  ravejump(t) {
    // hands up: jumping on the beat with both arms high, fists pumping at the top, hair flying, a big grin
    const lt = pT('ravejump', t), b = lt * 2.2 * Math.PI, j = Math.abs(Math.sin(b)), dip = 1 - j, pump = Math.sin(b * 2);
    return {br: 0, off: [0, 0, 0], air: 0.13 * j * j, laugh: 0.7, r: {pelvis: [0.12 * dip, 0, 0], chest: [-0.05 - 0.06 * j, 0, 0], neck: [-0.1 * j, 0, 0], head: [-0.15 * j + 0.1 * dip, 0.15 * Math.sin(b * 0.5), 0],
      thigh_L: [-0.55 * dip, 0, 0.07], thigh_R: [-0.55 * dip, 0, -0.07], shin_L: [1.0 * dip + 0.15 * j, 0, 0], shin_R: [1.0 * dip + 0.15 * j, 0, 0], foot_L: [-0.45 * dip + 0.5 * j, 0, 0], foot_R: [-0.45 * dip + 0.5 * j, 0, 0],
      upperArm_L: [-2.75 + 0.15 * pump, 0, 0.35], upperArm_R: [-2.75 - 0.15 * pump, 0, -0.35], forearm_L: [-0.25 - 0.2 * pump, 0, 0], forearm_R: [-0.25 + 0.2 * pump, 0, 0], hand_L: [0, 0, 0], hand_R: [0, 0, 0]}};
  },
  shimmy(t) {
    // a shoulder shimmy: leaning in a little, the shoulders shaking fast forward and back against each other, knees
    // soft and bouncing, arms out low and loose, a cheeky look
    const lt = pT('shimmy', t), f = Math.sin(lt * TAU * 5.5), bo = 0.5 + 0.5 * Math.sin(lt * TAU * 1.1), sw = Math.sin(lt * 1.2);
    const pel = 0.12, th = -0.3 - 0.15 * bo, kn = 0.5 + 0.25 * bo;
    return {br: 0, off: [0.03 * sw, 0, 0], laugh: 0.4, r: {pelvis: [pel, 0, 0.03 * sw], abdomen: [0.08, 0, 0], chest: [0.12, 0.22 * f, 0.04 * f], neck: [-0.1, -0.12 * f, 0], head: [-0.1, -0.1 * f + 0.15 * sw, 0.1 * sw],
      thigh_L: [th - pel, 0, 0.12], thigh_R: [th - pel, 0, -0.12], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) * 0.85, 0, 0], foot_R: [-(th + kn) * 0.85, 0, 0],
      upperArm_L: [-0.5, 0, 0.75], upperArm_R: [-0.5, 0, -0.75], forearm_L: [-0.7, 0, 0], forearm_R: [-0.7, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0]}};
  },
  slowwine(t) {
    // a slow wine: the hips rolling in slow circles while she sinks right down into a low squat and winds back up,
    // hands sliding down her thighs and back up through her hair
    const lt = pT('slowwine', t), w = lt * TAU * 0.6, c = Math.cos(w), sn = Math.sin(w), dip = 0.5 - 0.5 * Math.cos(lt * TAU / 8);
    const pel = 0.1 * c + 0.35 * dip, th = -0.15 - 1.1 * dip, kn = 0.25 + 1.65 * dip, up = 1 - dip;
    return {br: 0, off: [0.05 * sn, 0, 0], laugh: 0.2, r: {pelvis: [pel, 0.12 * sn, 0.16 * sn], abdomen: [-0.08 * c, -0.05 * sn, -0.08 * sn], chest: [-0.06 * c + 0.15 * dip, -0.05 * sn, -0.08 * sn], neck: [-0.05, 0, 0.05 * sn], head: [-0.1 + 0.05 * c, 0.12 * sn, 0.1 * sn],
      thigh_L: [th - pel, 0, 0.14 + 0.35 * dip], thigh_R: [th - pel, 0, -0.14 - 0.35 * dip], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) * 0.85, 0, -0.15 * dip], foot_R: [-(th + kn) * 0.85, 0, 0.15 * dip],
      upperArm_L: [-0.5 * dip - 2.6 * up * 0.8, 0, 0.3 + 0.2 * up], upperArm_R: [-0.5 * dip - 2.4 * up * 0.8, 0, -0.3 - 0.2 * up], forearm_L: [-0.3 - 1.4 * up, 0, 0], forearm_R: [-0.3 - 1.5 * up, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0]}};
  },
  salsa(t) {
    // salsa: the basic step, forward and back on the quick-quick-slow, with the Cuban hip action and arms held up in
    // frame, and every few bars a fast spin on the spot
    const lt = pT('salsa', t), b = lt * 2.4, ph = b % 4, st = ph < 1 ? s3(ph) : ph < 2 ? 1 - s3(ph - 1) : ph < 3 ? -s3(ph - 2) : -1 + s3(ph - 3);
    const spinP = (lt % 9.6) / 9.6, spin = kf(spinP, [[0, 0], [0.8, 0], [0.9, 1], [1, 1]]), hip = Math.sin(b * Math.PI);
    const fwd = Math.max(0, st), bk = Math.max(0, -st);
    return {br: 0, off: [0, 0, 0.12 * st], yaw: TAU * spin, laugh: 0.4, r: {pelvis: [0.04, 0.15 * hip, 0.12 * hip], abdomen: [0, -0.08 * hip, -0.06 * hip], chest: [-0.04, -0.1 * hip, -0.05 * hip], head: [0, 0.08 * hip, 0.05],
      thigh_L: [-0.35 * fwd + 0.25 * bk, 0, 0.05], thigh_R: [0.1, 0, -0.05], shin_L: [0.15 + 0.2 * fwd, 0, 0], shin_R: [0.15 + 0.35 * (1 - Math.abs(st)), 0, 0], foot_L: [0.2 * fwd, 0, 0], foot_R: [0.2, 0, 0],
      upperArm_L: [-0.9, 0, 0.75], upperArm_R: [-0.9, 0, -0.75], forearm_L: [-1.4, 0, 0], forearm_R: [-1.4, 0, 0], hand_L: [0.3, 0.2 * hip, 0], hand_R: [0.3, -0.2 * hip, 0]}};
  },
  droplow(t) {
    // drop it low: grooving on her feet, then a quick drop right down into a deep squat on the beat, a few bounces
    // down there with her hands on her knees, and a slow roll back up through the body
    const lt = pT('droplow', t), T = 6.4, ph = (lt / T) % 1, b = lt * TAU * 2.1, bo = Math.abs(Math.sin(b * 0.5));
    const low = kf(ph, [[0, 0], [0.3, 0], [0.38, 1], [0.66, 1], [0.92, 0], [1, 0]]), roll = ph > 0.66 && ph < 0.92 ? Math.sin((ph - 0.66) / 0.26 * Math.PI) : 0;
    const pel = 0.08 + 0.45 * low - 0.15 * roll, th = -0.2 - 0.12 * bo * (1 - low) - 1.45 * low, kn = 0.3 + 0.15 * bo + 2.0 * low;
    return {br: 0, off: [0.04 * Math.sin(b * 0.25), 0, 0], laugh: 0.35, r: {pelvis: [pel, 0, 0.05 * Math.sin(b * 0.5)], abdomen: [0.1 * low - 0.2 * roll, 0, 0], chest: [0.15 * low - 0.25 * roll + 0.05 * bo, 0, 0], neck: [-0.2 * low + 0.15 * roll, 0, 0], head: [-0.15 * low + 0.1 * roll, 0.1 * Math.sin(b * 0.25), 0],
      thigh_L: [th - pel, 0, 0.15 + 0.3 * low], thigh_R: [th - pel, 0, -0.15 - 0.3 * low], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) * 0.85, 0, 0], foot_R: [-(th + kn) * 0.85, 0, 0],
      upperArm_L: [-0.6 - 0.4 * low, 0, 0.35 - 0.2 * low], upperArm_R: [-0.6 - 0.4 * low, 0, -0.35 + 0.2 * low], forearm_L: [-1.2 * (1 - low) - 0.2 * low, 0, 0], forearm_R: [-1.2 * (1 - low) - 0.2 * low, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0]}};
  },
  vogue(t) {
    // vogue: sharp poses struck on the beat, the hands framing her face, snapping out wide and up, hips cocked to
    // one side then the other, the head turning with each pose
    const lt = pT('vogue', t), beat = lt * 2.0, k = Math.floor(beat) % 4, f = s3(Math.min(1, (beat % 1) * 4));
    const P = [[[-2.4, 0, 0.9], [-2.0], [-2.4, 0, -0.9], [-2.0], 0.15, 0.3], [[-1.6, 0, 1.4], [-0.1], [-2.2, 0, -0.7], [-2.3], -0.15, -0.3], [[-2.2, 0, 0.7], [-2.3], [-1.6, 0, -1.4], [-0.1], 0.15, 0.3], [[-3.0, 0, 0.2], [-0.3], [-0.8, 0, -0.3], [-1.9], -0.15, -0.2]];
    const A = P[(k + 3) % 4], B = P[k], m = (a, b) => a + (b - a) * f, mv = (a, b) => a.map((x, i) => m(x, b[i]));
    const hip = m(A[4], B[4]), hd = m(A[5], B[5]);
    return {br: 0, off: [0.06 * hip, 0, 0], laugh: 0.2, r: {pelvis: [0.03, 0.2 * hip, 0.25 * hip], abdomen: [0, -0.1 * hip, -0.12 * hip], chest: [-0.06, -0.1 * hip, -0.1 * hip], neck: [0, hd * 0.5, 0], head: [-0.05, hd, 0.08 * hip],
      thigh_L: [-0.1 - 0.3 * Math.max(0, -hip) * 4, 0, -0.1 * hip], thigh_R: [-0.1 - 0.3 * Math.max(0, hip) * 4, 0, -0.1 * hip], shin_L: [0.1 + 0.5 * Math.max(0, -hip) * 4, 0, 0], shin_R: [0.1 + 0.5 * Math.max(0, hip) * 4, 0, 0],
      upperArm_L: mv(A[0], B[0]), forearm_L: [m(A[1][0], B[1][0]), 0, 0], hand_L: [0.2, 0, 0.4], upperArm_R: mv(A[2], B[2]), forearm_R: [m(A[3][0], B[3][0]), 0, 0], hand_R: [0.2, 0, -0.4]}};
  },
  barlean(t) {
    // leaning back against the bar: both elbows resting on the counter behind her, one knee bent with that foot
    // against the bar, a drink in her right hand that she sips now and then, watching the room
    const lt = pT('barlean', t), br = Math.sin(lt * TAU / 4.4), c = (lt % 7) / 7, sip = kf(c, [[0, 0], [0.55, 0], [0.65, 1], [0.8, 1], [0.9, 0], [1, 0]]), lk = Math.sin(lt * 0.35);
    return {br, off: [0, 0, 0], laugh: 0.15, pout: 0.3 * sip, r: {pelvis: [-0.06, 0.05, 0.03], abdomen: [-0.08, 0, 0], chest: [-0.12 + 0.02 * br, 0, 0], neck: [0, 0.2 * lk, 0], head: [0.05 + 0.15 * sip * 0, 0.35 * lk, 0.05],
      thigh_L: [0.06, 0, 0.03], thigh_R: [-0.35, 0.15, -0.08], shin_L: [0.05, 0, 0], shin_R: [0.85, 0, 0], foot_L: [0, 0, 0], foot_R: [-0.3, 0, 0],
      upperArm_L: [0.75, 0, 0.32], forearm_L: [-1.5, 0, 0], hand_L: [0.2, 0, 0],
      upperArm_R: [0.75 * (1 - sip) - 1.25 * sip, 0.6 * sip, -0.32 * (1 - sip) + 0.72 * sip], forearm_R: [-1.5 * (1 - sip) - 2.25 * sip, 0, 0], hand_R: [0.2, 0, 0.75 * sip]}};
  },
  stoolsip(t) {
    // sitting on a bar stool with a cocktail: legs crossed, sipping now and then, swaying a little to the music
    const p = MOTIONS.sit(t), lt = pT('stoolsip', t), c = (lt % 6.5) / 6.5, sip = kf(c, [[0, 0], [0.5, 0], [0.6, 1], [0.78, 1], [0.88, 0], [1, 0]]), sw = Math.sin(lt * TAU * 0.5);
    const r = {...p.r};
    r.thigh_L = [-1.45, 0, -0.18]; r.thigh_R = [-1.5, 0, -0.05]; r.shin_L = [1.2, 0, 0]; r.shin_R = [1.45, 0, 0];
    r.chest = [0.02, 0.06 * sw, 0.03 * sw]; r.head = [0.04, 0.2 * sw, 0.06 * sw];
    r.upperArm_R = [-0.35 * (1 - sip) - 1.25 * sip, 0.6 * sip, -0.14 * (1 - sip) + 0.72 * sip]; r.forearm_R = [-1.2 * (1 - sip) - 2.25 * sip, 0, 0]; r.hand_R = [0.2, 0, 0.75 * sip];
    return {br: p.br, off: [0, 0, 0], laugh: 0.2, pout: 0.3 * sip, r};
  },
  toast(t) {
    // cheers: drink raised high for a toast, a little clink in the air, a sip, then dancing on the spot with the
    // glass held up, laughing
    const lt = pT('toast', t), c = (lt % 8) / 8, up = kf(c, [[0, 0], [0.08, 1], [0.25, 1], [0.32, 0], [1, 0]]), sip = kf(c, [[0, 0], [0.34, 0], [0.42, 1], [0.55, 1], [0.62, 0], [1, 0]]);
    const b = lt * TAU * 1.05, bo = Math.abs(Math.sin(b)), sw = Math.sin(b), clink = up * Math.max(0, Math.sin(lt * TAU * 2)) * 0.15;
    const dn = 1 - up - sip;
    return {br: 0, off: [0.03 * sw, 0, 0], laugh: 0.6 * (1 - sip), pout: 0.3 * sip, r: {pelvis: [0.05, 0.1 * sw, 0.06 * sw], chest: [0.02 * bo, -0.06 * sw, -0.04 * sw], head: [0.04 * bo - 0.1 * up, 0.1 * sw, 0.05 * sw],
      thigh_L: [-0.12 * Math.max(0, -sw), 0, 0.05], thigh_R: [-0.12 * Math.max(0, sw), 0, -0.05], shin_L: [0.12 + 0.2 * Math.max(0, -sw), 0, 0], shin_R: [0.12 + 0.2 * Math.max(0, sw), 0, 0],
      upperArm_R: [(-2.4 + clink) * up - 1.25 * sip + (-0.9) * dn, 0.6 * sip, -0.3 * up + 0.72 * sip - 0.3 * dn], forearm_R: [-0.3 * up - 2.25 * sip - 1.3 * dn, 0, 0], hand_R: [0.1, 0, 0.75 * sip],
      upperArm_L: [-0.4 - 0.9 * bo * dn, 0, 0.3 + 0.3 * up], forearm_L: [-0.9, 0, 0], hand_L: [0.2, 0, 0]}};
  },
  djdeck(t) {
    // playing a DJ set: hands on the decks, the right hand scratching and riding the crossfader, nodding hard to the
    // beat with the knees bouncing, one hand up to the headphones for the cue, and a fist in the air at the drop
    const lt = pT('djdeck', t), b = lt * TAU * 2.05, nod = Math.max(0, Math.sin(b)), bo = Math.abs(Math.sin(b)), c = (lt % 12) / 12;
    const cue = kf(c, [[0, 0], [0.3, 0], [0.36, 1], [0.55, 1], [0.6, 0], [1, 0]]), drop = kf(c, [[0, 0], [0.78, 0], [0.82, 1], [0.94, 1], [0.98, 0], [1, 0]]), scr = Math.sin(lt * TAU * 3.2) * (1 - cue);
    return {br: 0, off: [0, 0, 0], laugh: 0.3 + 0.4 * drop, r: {pelvis: [0.06 + 0.03 * bo, 0, 0], abdomen: [0.06, 0, 0], chest: [0.12 + 0.03 * nod, 0.05 * scr, 0], neck: [0.15 * nod, 0, 0], head: [0.2 * nod - 0.1, 0.25 * cue, 0.2 * cue],
      thigh_L: [-0.18 - 0.1 * bo, 0, 0.08], thigh_R: [-0.18 - 0.1 * bo, 0, -0.08], shin_L: [0.3 + 0.18 * bo, 0, 0], shin_R: [0.3 + 0.18 * bo, 0, 0], foot_L: [-0.2, 0, 0], foot_R: [-0.2, 0, 0],
      upperArm_L: [(-0.75) * (1 - drop) - 2.85 * drop, 0, 0.15 + 0.15 * drop], forearm_L: [-0.9 * (1 - drop) - 0.3 * drop, 0, 0], hand_L: [0.3 * (1 - drop), 0, 0],
      upperArm_R: [(-0.75) * (1 - cue) - 1.25 * cue, 0.25 * scr + 0.6 * cue, -0.15 * (1 - cue) + 0.72 * cue], forearm_R: [-0.9 * (1 - cue) - 2.25 * cue, 0, 0], hand_R: [0.3 * (1 - cue) + 0.2 * cue, 0, 0.75 * cue]}};
  },
  mirrorball(t) {
    // under the mirror ball: arms up and swaying, head back watching the lights, turning slowly round on the spot
    const lt = pT('mirrorball', t), b = lt * TAU * 1.0, sw = Math.sin(b), bo = Math.abs(Math.sin(b)), wv = Math.sin(lt * TAU * 0.5);
    return {br: 0, yaw: lt * 0.5, off: [0.025 * sw, 0, 0], laugh: 0.55, r: {pelvis: [0.04, 0.08 * sw, 0.07 * sw], abdomen: [-0.04, 0, -0.03 * sw], chest: [-0.1, -0.05 * sw, -0.05 * sw], neck: [-0.12, 0, 0], head: [-0.28, 0.1 * sw, 0.05 * sw],
      thigh_L: [-0.1 * bo, 0, 0.04], thigh_R: [-0.1 * bo, 0, -0.04], shin_L: [0.05 + 0.18 * bo, 0, 0], shin_R: [0.05 + 0.18 * bo, 0, 0],
      upperArm_L: [-2.55 + 0.15 * wv, 0, 0.35 + 0.15 * sw], forearm_L: [-0.35 - 0.2 * wv, 0, 0], hand_L: [0.3, 0, 0.2 * sw],
      upperArm_R: [-2.55 - 0.15 * wv, 0, -0.35 + 0.15 * sw], forearm_R: [-0.35 + 0.2 * wv, 0, 0], hand_R: [0.3, 0, 0.2 * sw]}};
  },
  neonpose(t) {
    // posing for photos in front of the neon sign: the model poses on her own clock, with a smile
    const p = MOTIONS.pose(pT('neonpose', t)); p.laugh = 0.3; return p;
  },
  fanself(t) {
    // hot from dancing: leaning on the bar, fanning her face with one hand, catching her breath
    const lt = pT('fanself', t), f = Math.sin(lt * TAU * 3.2), br = Math.sin(lt * TAU / 2.6), lk = Math.sin(lt * 0.5);
    return {br: 1.4 * br, off: [0, 0, 0], laugh: 0.4, r: {pelvis: [-0.06, 0.05, 0.03], abdomen: [-0.08, 0, 0], chest: [-0.1 + 0.03 * br, 0, 0], neck: [-0.1, 0.2 * lk, 0], head: [-0.12, 0.3 * lk, 0.05],
      thigh_L: [0.06, 0, 0.03], thigh_R: [-0.35, 0.15, -0.08], shin_L: [0.05, 0, 0], shin_R: [0.85, 0, 0], foot_R: [-0.3, 0, 0],
      upperArm_L: [0.75, 0, 0.32], forearm_L: [-1.5, 0, 0], hand_L: [0.2, 0, 0],
      upperArm_R: [-1.1, 0.5, 0.35], forearm_R: [-2.05, 0, 0], hand_R: [0.15 + 0.3 * f, 0, 0.45]}};
  },
  boothsip(t) {
    // relaxing in a booth with a drink: sat back, legs crossed, one arm along the seat back, swaying her shoulders
    const p = MOTIONS.sit(t), lt = pT('boothsip', t), c = (lt % 7) / 7, sip = kf(c, [[0, 0], [0.5, 0], [0.6, 1], [0.78, 1], [0.88, 0], [1, 0]]), sw = Math.sin(lt * TAU * 0.5);
    const r = {...p.r};
    r.thigh_L = [-1.4, 0, -0.18]; r.thigh_R = [-1.5, 0, -0.05]; r.shin_L = [1.25, 0, 0]; r.shin_R = [1.45, 0, 0];
    r.abdomen = [-0.06, 0, 0]; r.chest = [-0.06, 0.07 * sw, 0.04 * sw]; r.head = [0.02, 0.22 * sw, 0.07 * sw];
    r.upperArm_L = [0.1, 0, 1.15]; r.forearm_L = [-0.5, 0, 0]; r.hand_L = [0.2, 0, 0];
    r.upperArm_R = [-0.35 * (1 - sip) - 1.25 * sip, 0.6 * sip, -0.14 * (1 - sip) + 0.72 * sip]; r.forearm_R = [-1.2 * (1 - sip) - 2.25 * sip, 0, 0]; r.hand_R = [0.2, 0, 0.75 * sip];
    return {br: p.br, off: [0, 0, 0], laugh: 0.3, pout: 0.3 * sip, r};
  },
  stagehype(t) {
    // hyping the crowd from the front of the stage: a fist pumping up to the beat, then both hands clapping overhead
    const lt = pT('stagehype', t), b = lt * TAU * 2.05, bo = Math.abs(Math.sin(b)), c = (lt % 8) / 8, clap = kf(c, [[0, 0], [0.45, 0], [0.52, 1], [0.78, 1], [0.85, 0], [1, 0]]), pump = 1 - clap;
    const pk = Math.max(0, Math.sin(b)), cl = clap * (0.5 + 0.5 * Math.sin(lt * TAU * 4.1)), sw = Math.sin(b / 2);
    return {br: 0, off: [0.02 * sw, 0, 0], laugh: 0.75, r: {pelvis: [0.04, 0.1 * sw, 0.03 * sw], chest: [-0.05 - 0.03 * bo, 0.05 * sw, 0], head: [-0.08 + 0.1 * bo, 0.15 * sw, 0],
      thigh_L: [-0.15 * bo, 0, 0.06], thigh_R: [-0.15 * bo, 0, -0.06], shin_L: [0.05 + 0.3 * bo, 0, 0], shin_R: [0.05 + 0.3 * bo, 0, 0],
      upperArm_R: [-(2.0 + 0.5 * pk) * pump - 2.6 * clap, 0, -0.25 * pump - 0.3 * (1 - cl) * clap], forearm_R: [-0.5 * pump - 0.45 * clap, 0, 0],
      upperArm_L: [-0.4 * pump - 2.6 * clap, 0, 0.3 * pump + 0.3 * (1 - cl) * clap], forearm_L: [-1.0 * pump - 0.45 * clap, 0, 0]}};
  },
  // ---- the swimming pool. Moves in the water carry sw: where her hips sit, relative to the water's surface (or,
  // with swAbs, to the ground), and swk how much that holds her instead of her feet. Positions in body lengths (u).
  swimfree(t) {
    // front crawl: long alternating strokes, a high-elbow pull under the body and the arm swung out over the water,
    // the body rolling toward each pulling arm, a breath to the side each cycle, a steady six-beat flutter kick
    const lt = pT('swimfree', t), T = 1.45, c = ((lt / T) % 1 + 1) % 1, aL = crawlArm(c), aR = crawlArm((c + 0.5) % 1);
    const b = kf(c, [[0.04, 0], [0.16, 1], [0.32, 1], [0.44, 0]]), k = lt / T * TAU * 3;
    return {br: 0.3 * Math.sin(lt * 2), gnd: 1, sw: -0.1 + 0.008 * Math.sin(lt / T * TAU * 2), tilt: Math.PI / 2 - 0.05, roll: -0.55 * Math.sin(c * TAU),
      off: [0, 0, 0.035 * Math.sin(lt / T * TAU * 2)], r: {neck: [-0.1, -0.25 * b, 0], head: [-0.2 + 0.1 * b, -0.95 * b, 0],
        upperArm_L: [aL[0], 0, aL[1]], forearm_L: [aL[2], 0, 0], hand_L: [0.1, 0, 0], upperArm_R: [aR[0], 0, -aR[1]], forearm_R: [aR[2], 0, 0], hand_R: [0.1, 0, 0],
        ...kickR(k, 0.22)}};
  },
  swimbreast(t) {
    // breaststroke: the hands sweep out and round and come together under the chin as the head and shoulders rise
    // for a breath, then shoot forward as the legs draw up and whip round together, and she glides
    const lt = pT('swimbreast', t), T = 1.7, c = ((lt / T) % 1 + 1) % 1;
    const ux = kf(c, [[0, -3.05], [0.25, -2.55], [0.4, -1.35], [0.5, -1.2], [0.66, -3.05], [1, -3.05]]), uz = kf(c, [[0, 0.08], [0.25, 0.75], [0.4, 0.35], [0.5, 0.12], [0.66, 0.05], [1, 0.08]]);
    const fa = kf(c, [[0, -0.05], [0.25, -0.35], [0.4, -1.7], [0.5, -2.1], [0.66, -0.1], [1, -0.05]]);
    const lift = kf(c, [[0.15, 0], [0.4, 1], [0.55, 1], [0.72, 0]]), rec = kf(c, [[0.4, 0], [0.6, 1], [0.68, 1], [0.8, 0]]), kick = kf(c, [[0.64, 0], [0.72, 1], [0.84, 0]]);
    const leg = s => ({['thigh_' + s]: [-0.05 - 0.95 * rec, 0, (s === 'L' ? 1 : -1) * (0.05 + 0.3 * rec + 0.25 * kick)], ['shin_' + s]: [0.05 + 2.0 * rec, 0, 0], ['foot_' + s]: [0.9 - 1.3 * rec, 0, 0]});
    return {br: 0.6 * lift, gnd: 1, sw: -0.07 + 0.08 * lift, tilt: Math.PI / 2 - 0.08 - 0.42 * lift, off: [0, 0, 0.05 * Math.sin((c - 0.75) * TAU)],
      r: {chest: [-0.1 * lift, 0, 0], neck: [-0.2 * lift, 0, 0], head: [0.1 - 0.5 * lift, 0, 0], upperArm_L: [ux, 0, uz], forearm_L: [fa, 0, 0], upperArm_R: [ux, 0, -uz], forearm_R: [fa, 0, 0],
        hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0], ...leg('L'), ...leg('R')}};
  },
  swimback(t) {
    // backstroke: on her back, head first, one straight arm swung up over the water while the other pulls through
    // beside her, the body rolling with each stroke, the flutter kick breaking the surface
    const lt = pT('swimback', t), T = 1.6, c = ((lt / T) % 1 + 1) % 1, aL = backArm(c), aR = backArm((c + 0.5) % 1);
    return {br: 0.6 * Math.sin(lt * 1.8), gnd: 1, sw: -0.06, tilt: -Math.PI / 2 + 0.06, roll: 0.45 * Math.sin(c * TAU), yaw: Math.PI, off: [0, 0, 0],
      r: {neck: [0.1, 0, 0], head: [0.15, 0, 0], upperArm_L: [aL[0], 0, aL[1]], forearm_L: [aL[2], 0, 0], upperArm_R: [aR[0], 0, -aR[1]], forearm_R: [aR[2], 0, 0],
        ...kickR(lt / T * TAU * 3, 0.2)}, laugh: 0.1};
  },
  tread(t) {
    // treading water: upright with the head clear, legs turning in an eggbeater kick, hands sculling flat just
    // under the surface, bobbing gently and looking about
    const lt = pT('tread', t), r = treadR(lt);
    return {br: 0.8 * Math.sin(t * TAU / 3.5), gnd: 1, sw: -0.58 + 0.022 * Math.sin(lt * TAU / 0.55), tilt: 0.16, off: [0, 0, 0], r, laugh: 0.12};
  },
  floatback(t) {
    // floating on her back like a star: arms and legs spread, ears in the water, drifting round slowly, at ease
    const lt = pT('floatback', t), s = Math.sin(lt * 0.5), b = Math.sin(t * TAU / 5);
    return {br: 1.2 * b, gnd: 1, sw: -0.05 + 0.012 * b, tilt: -Math.PI / 2 + 0.16, roll: 0.03 * s, yaw: 0.35 * Math.sin(lt * 0.08), off: [0, 0, 0],
      r: {neck: [0.05, 0, 0], head: [0.05, 0.12 * s, 0], upperArm_L: [-0.25, 0, 1.4 + 0.05 * s], forearm_L: [-0.25, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-0.25, 0, -1.4 - 0.05 * s], forearm_R: [-0.25, 0, 0], hand_R: [0.2, 0, 0],
        thigh_L: [-0.12, 0, 0.24], shin_L: [0.15, 0, 0], foot_L: [0.6, 0, 0], thigh_R: [-0.12, 0, -0.24], shin_R: [0.15, 0, 0], foot_R: [0.6, 0, 0]}, laugh: 0.25};
  },
  splashplay(t) {
    // playing in the water: treading, slapping the surface with both hands in turn to throw the water up, laughing
    const lt = pT('splashplay', t), a = Math.max(0, Math.sin(lt * TAU / 0.9)) ** 2, b = Math.max(0, Math.sin(lt * TAU / 0.9 + Math.PI)) ** 2, r = treadR(lt), g = Math.abs(Math.sin(lt * 8));
    Object.assign(r, {upperArm_L: [-2.05 + 0.75 * a, 0, 0.45], forearm_L: [-0.35, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-2.05 + 0.75 * b, 0, -0.45], forearm_R: [-0.35, 0, 0], hand_R: [0.2, 0, 0],
      head: [-0.12 - 0.1 * g, 0.3 * Math.sin(lt * 0.7), 0.08 * Math.sin(lt * 1.3)]});
    return {br: 0.4 * Math.sin(lt * 11), gnd: 1, sw: -0.5 + 0.04 * Math.max(a, b), tilt: 0.1, off: [0, 0, 0], r, laugh: 0.55 + 0.35 * g};
  },
  wallhang(t) {
    // resting at the side: forearms folded on the edge, chin on them, legs floating out behind and kicking lazily
    const lt = pT('wallhang', t), k = lt * TAU / 1.1, s = Math.sin(lt * 0.3);
    return {br: Math.sin(t * TAU / 4.5), gnd: 1, sw: -0.24, tilt: 0.78, off: [0, 0, 0], laugh: 0.2,
      r: {chest: [-0.2, 0, 0], neck: [-0.2, 0, 0], head: [-0.25, 0.35 * s, 0.05 * s], upperArm_L: [-1.55, 0, 0.42], forearm_L: [-1.55, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-1.55, 0, -0.42], forearm_R: [-1.55, 0, 0], hand_R: [0.2, 0, 0],
        thigh_L: [0.15 + 0.3 * Math.sin(k), 0, 0.05], shin_L: [0.4 + 0.3 * Math.max(0, Math.sin(k + 0.8)), 0, 0], foot_L: [0.9, 0, 0], thigh_R: [0.15 - 0.3 * Math.sin(k), 0, -0.05], shin_R: [0.4 + 0.3 * Math.max(0, Math.sin(k + 0.8 + Math.PI)), 0, 0], foot_R: [0.9, 0, 0]}};
  },
  pooledge(t) {
    // sitting on the edge, feet in the water: leaning back on her hands, kicking her feet slowly, now and then a
    // harder kick to splash, looking about and down at the water
    const lt = pT('pooledge', t), sp = kf((lt % 14) / 14, [[0, 0], [0.7, 0], [0.76, 1], [0.9, 1], [0.95, 0]]), f = 1 / (1.7 - 0.9 * sp), s = Math.sin(lt * 0.3), k = lt * TAU * f;
    return {br: Math.sin(t * TAU / 4.4), gnd: 1, sw: 0.12, off: [0, 0, 0], laugh: 0.15 + 0.4 * sp,
      r: {abdomen: [-0.08, 0, 0], chest: [-0.04, 0, 0], neck: [0.1, 0, 0], head: [0.2 - 0.15 * sp, 0.45 * s, 0], upperArm_L: [0.45, 0, 0.32], forearm_L: [-0.08, 0, 0], hand_L: [-0.5, 0, 0], upperArm_R: [0.45, 0, -0.32], forearm_R: [-0.08, 0, 0], hand_R: [-0.5, 0, 0],
        thigh_L: [-1.52, 0, 0.08], shin_L: [1.35 + (0.3 + 0.25 * sp) * Math.sin(k), 0, 0], foot_L: [0.7, 0, 0], thigh_R: [-1.52, 0, -0.08], shin_R: [1.35 + (0.3 + 0.25 * sp) * Math.sin(k + Math.PI), 0, 0], foot_R: [0.7, 0, 0]}};
  },
  ladderout(t) {
    // climbing out by the ladder: hands up on the rails, a step up, the other, pulled up and over onto the deck
    const lt = pT('ladderout', t), u = SK?.pelvis.u ?? 1, wy = POOL.wy / u, H = MREF.h0;
    const y = kf(lt, [[0, wy - 0.56], [0.5, wy - 0.5], [1.3, wy - 0.18], [2.1, 0.12], [2.8, 0.62 * H], [3.3, H], [3.6, H]]);
    const sL = kf(lt, [[0.3, 0], [0.7, 1], [1.3, 0.3], [2.1, 0.7], [2.5, 1], [3.0, 0]]), sR = kf(lt, [[0.9, 0], [1.4, 1], [2.0, 0.3], [2.9, 0.6], [3.3, 0]]), up = kf(lt, [[0, 1], [2.0, 1], [3.2, 0]]);
    return {br: 0.6 * Math.sin(t * 3), gnd: 1, sw: y, swAbs: 1, swk: kf(lt, [[3.1, 1], [3.55, 0]]), tilt: 0.12 * up, off: [0, 0, 0],
      r: {chest: [0.15 * up, 0, 0], head: [-0.15 * up, 0, 0], upperArm_L: [-0.55 - 1.4 * up, 0, 0.32], forearm_L: [-0.3 - 0.6 * up, 0, 0], upperArm_R: [-0.55 - 1.4 * up, 0, -0.32], forearm_R: [-0.3 - 0.6 * up, 0, 0],
        thigh_L: [-0.1 - 1.2 * sL, 0, 0.06], shin_L: [0.1 + 1.6 * sL, 0, 0], foot_L: [0.4 * up, 0, 0], thigh_R: [-0.1 - 1.2 * sR, 0, -0.06], shin_R: [0.1 + 1.6 * sR, 0, 0], foot_R: [0.4 * up, 0, 0]}};
  },
  dive(t) {
    // a racing dive from the edge or a block: down into the set, toes over the edge and hands by the feet, then a
    // drive off the legs, arms swung forward into a streamline, a flat arc and in fingertips first, a glide under
    // the water and up to the surface
    const lt = pT('dive', t), u = SK?.pelvis.u ?? 1, B = MREF.b / u, H = MREF.h0, wy = POOL.wy / u;
    const y = kf(lt, [[0.78, B + 0.8 * H], [0.95, B + 0.98 * H], [1.15, B + H + 0.12], [1.55, wy + 0.05], [1.95, wy - 0.75], [2.5, wy - 0.45], [3.3, wy - 0.07]]);
    const set = kf(lt, [[0, 0], [0.55, 1], [0.8, 1], [0.95, 0]]), str = kf(lt, [[0.8, 0], [0.98, 1]]);
    const tilt = kf(lt, [[0, 0], [0.6, 0.2], [0.9, 0.55], [1.2, 1.2], [1.55, 2.05], [1.95, 1.95], [2.5, 1.62], [3.3, Math.PI / 2 - 0.05]]);
    const p = mixPose(0, [
      [set, {r: {pelvis: [0.5, 0, 0], abdomen: [0.25, 0, 0], chest: [0.2, 0, 0], neck: [0.1, 0, 0], head: [0.35, 0, 0], thigh_L: [-0.55, 0, 0.04], thigh_R: [-0.55, 0, -0.04], shin_L: [1.0, 0, 0], shin_R: [1.0, 0, 0],
        upperArm_L: [-0.9, 0, 0.1], upperArm_R: [-0.9, 0, -0.1], forearm_L: [-0.1, 0, 0], forearm_R: [-0.1, 0, 0]}}],
      [str, {r: {head: [0.25, 0, 0], upperArm_L: [-3.05, 0, 0.04], upperArm_R: [-3.05, 0, -0.04], forearm_L: [-0.05, 0, 0], forearm_R: [-0.05, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0],
        thigh_L: [0.05, 0, 0.02], thigh_R: [0.05, 0, -0.02], shin_L: [0.03, 0, 0], shin_R: [0.03, 0, 0], foot_L: [1.0, 0, 0], foot_R: [1.0, 0, 0]}}]]);
    return Object.assign(p, {br: 0.5 * Math.sin(t * 2), gnd: 1, sw: y, swAbs: 1, swk: kf(lt, [[0.78, 0], [0.9, 1]]), tilt});
  },
  boarddive(t) {
    // off the springboard: a bounce on the end to load it, a big press down, launched up, folded into a pike at
    // the top, opened out straight and in head first, a glide and up again
    const lt = pT('boarddive', t), u = SK?.pelvis.u ?? 1, B = MREF.b / u, H = MREF.h0, wy = POOL.wy / u;
    const y = kf(lt, [[0.4, B + H - 0.1], [0.58, B + H + 0.2], [0.8, B + H - 0.08], [1.0, B + H - 0.16], [1.45, B + H + 0.72], [1.9, wy + 0.3], [2.05, wy - 0.1], [2.45, wy - 1.0], [3.0, wy - 0.6], [3.8, wy - 0.07]]);
    const tilt = kf(lt, [[1.0, 0], [1.45, 0.9], [1.75, 2.2], [2.0, 2.95], [2.45, 2.4], [3.0, 1.75], [3.8, Math.PI / 2 - 0.05]]);
    const bend = kf(lt, [[0, 0], [0.35, 1], [0.5, 0], [0.75, 0], [0.95, 1], [1.12, 0]]), arms = kf(lt, [[0, 0], [0.3, 0], [0.5, 1], [0.75, 0.2], [0.95, 0], [1.25, 1]]);
    const pike = kf(lt, [[1.2, 0], [1.45, 1], [1.65, 1], [1.85, 0]]), str = kf(lt, [[1.7, 0], [1.9, 1]]);
    const p = mixPose(0, [
      [bend, {r: {pelvis: [0.3, 0, 0], chest: [0.1, 0, 0], thigh_L: [-0.6, 0, 0.04], thigh_R: [-0.6, 0, -0.04], shin_L: [0.9, 0, 0], shin_R: [0.9, 0, 0], foot_L: [-0.3, 0, 0], foot_R: [-0.3, 0, 0]}}],
      [arms * (1 - pike), {r: {upperArm_L: [-2.9, 0, 0.12], upperArm_R: [-2.9, 0, -0.12], forearm_L: [-0.1, 0, 0], forearm_R: [-0.1, 0, 0], foot_L: [0.6, 0, 0], foot_R: [0.6, 0, 0]}}],
      [pike, {r: {abdomen: [0.3, 0, 0], chest: [0.3, 0, 0], head: [0.3, 0, 0], thigh_L: [-1.75, 0, 0.03], thigh_R: [-1.75, 0, -0.03], foot_L: [1.0, 0, 0], foot_R: [1.0, 0, 0],
        upperArm_L: [-1.55, 0, 0.1], upperArm_R: [-1.55, 0, -0.1]}}],
      [str, {r: {head: [0.25, 0, 0], upperArm_L: [-3.05, 0, 0.04], upperArm_R: [-3.05, 0, -0.04], forearm_L: [-0.05, 0, 0], forearm_R: [-0.05, 0, 0], foot_L: [1.0, 0, 0], foot_R: [1.0, 0, 0]}}]]);
    return Object.assign(p, {br: 0.5 * Math.sin(t * 2), gnd: 1, sw: y, swAbs: 1, swk: kf(lt, [[0.3, 0], [0.42, 1]]), tilt, laugh: 0.2 * (1 - str)});
  },
  cannonball(t) {
    // a cannonball: a crouch, a jump up and out, knees hugged to the chest, in with a crash, then up laughing
    const lt = pT('cannonball', t), u = SK?.pelvis.u ?? 1, B = MREF.b / u, H = MREF.h0, wy = POOL.wy / u;
    const y = kf(lt, [[0.45, B + 0.85 * H], [0.62, B + H + 0.05], [0.85, B + H + 0.25], [1.1, wy + 0.35], [1.3, wy - 0.55], [1.65, wy - 1.0], [2.3, wy - 0.75], [3.0, wy - 0.58]]);
    const cr = kf(lt, [[0, 0], [0.4, 1], [0.55, 0]]), up = kf(lt, [[0.5, 0], [0.62, 1], [0.72, 0]]), tuck = kf(lt, [[0.6, 0], [0.8, 1], [1.55, 1], [2.0, 0]]), tr = kf(lt, [[1.8, 0], [2.6, 1]]);
    const p = mixPose(0, [
      [cr, {r: {pelvis: [0.35, 0, 0], chest: [0.15, 0, 0], thigh_L: [-0.7, 0, 0.05], thigh_R: [-0.7, 0, -0.05], shin_L: [1.2, 0, 0], shin_R: [1.2, 0, 0], upperArm_L: [0.5, 0, 0.2], upperArm_R: [0.5, 0, -0.2]}}],
      [up, {r: {upperArm_L: [-2.6, 0, 0.3], upperArm_R: [-2.6, 0, -0.3], foot_L: [0.7, 0, 0], foot_R: [0.7, 0, 0]}}],
      [tuck, {r: {abdomen: [0.35, 0, 0], chest: [0.4, 0, 0], neck: [0.25, 0, 0], head: [0.3, 0, 0], thigh_L: [-2.25, 0, 0.15], thigh_R: [-2.25, 0, -0.15], shin_L: [2.3, 0, 0], shin_R: [2.3, 0, 0], foot_L: [0.7, 0, 0], foot_R: [0.7, 0, 0],
        upperArm_L: [-0.95, 0, -0.1], upperArm_R: [-0.95, 0, 0.1], forearm_L: [-1.5, 0, 0], forearm_R: [-1.5, 0, 0]}}],
      [tr, {r: treadR(lt)}]]);
    return Object.assign(p, {br: 0.5 * Math.sin(t * 2), gnd: 1, sw: y, swAbs: 1, swk: kf(lt, [[0.45, 0], [0.55, 1]]), tilt: kf(lt, [[0, 0], [0.7, -0.15], [1.2, -0.35], [1.8, -0.2], [2.6, 0.16]]), laugh: kf(lt, [[2.0, 0], [2.5, 0.8], [3.0, 0.5]])});
  },
  pencil(t) {
    // a pencil jump: up off the edge, arms swung up, then held straight at her sides, feet first into the water,
    // down to the deep and back up treading water
    const lt = pT('pencil', t), u = SK?.pelvis.u ?? 1, B = MREF.b / u, H = MREF.h0, wy = POOL.wy / u;
    const y = kf(lt, [[0.45, B + 0.85 * H], [0.62, B + H + 0.05], [0.85, B + H + 0.28], [1.15, wy + 0.85], [1.45, wy - 0.15], [1.8, wy - 1.05], [2.4, wy - 0.85], [3.0, wy - 0.58]]);
    const cr = kf(lt, [[0, 0], [0.4, 1], [0.55, 0]]), up = kf(lt, [[0.5, 0], [0.62, 1], [0.8, 0]]), st = kf(lt, [[0.7, 0], [0.85, 1], [1.7, 1], [2.1, 0]]), tr = kf(lt, [[1.8, 0], [2.6, 1]]);
    const p = mixPose(0, [
      [cr, {r: {pelvis: [0.35, 0, 0], chest: [0.15, 0, 0], thigh_L: [-0.7, 0, 0.05], thigh_R: [-0.7, 0, -0.05], shin_L: [1.2, 0, 0], shin_R: [1.2, 0, 0], upperArm_L: [0.5, 0, 0.2], upperArm_R: [0.5, 0, -0.2]}}],
      [up, {r: {upperArm_L: [-2.7, 0, 0.2], upperArm_R: [-2.7, 0, -0.2], foot_L: [0.8, 0, 0], foot_R: [0.8, 0, 0]}}],
      [st, {r: {head: [-0.1, 0, 0], upperArm_L: [0.05, 0, 0.05], upperArm_R: [0.05, 0, -0.05], foot_L: [1.0, 0, 0], foot_R: [1.0, 0, 0], thigh_L: [0, 0, 0.01], thigh_R: [0, 0, -0.01]}}],
      [tr, {r: treadR(lt)}]]);
    return Object.assign(p, {br: 0.5 * Math.sin(t * 2), gnd: 1, sw: y, swAbs: 1, swk: kf(lt, [[0.45, 0], [0.55, 1]]), tilt: 0.16 * tr, laugh: kf(lt, [[2.0, 0], [2.6, 0.6]])});
  },
  racewin(t) {
    // the race won: up out of the water to the chest, a fist pumped in the air, laughing, then a slap of the water
    const lt = pT('racewin', t), r = treadR(lt), pump = Math.max(0, Math.sin(lt * TAU / 0.8)), h = kf(lt, [[0, 0], [0.4, 1], [3.5, 1], [4.5, 0.4]]);
    Object.assign(r, {upperArm_R: [-2.9 + 0.25 * pump, 0, -0.25], forearm_R: [-0.5 - 0.6 * pump, 0, 0], head: [-0.3, 0.15 * Math.sin(lt * 1.5), 0]});
    return {br: 0.6 * Math.sin(lt * 9), gnd: 1, sw: -0.58 + 0.14 * h, tilt: 0.05, off: [0, 0, 0], r, laugh: 0.85};
  },
  sunback(t) {
    // sunbathing on her back on a lounger: reclined on the raised back, hands behind her head, one knee up, now and
    // then an arm over her eyes against the sun, or both by her sides
    const lt = pT('sunback', t), c = (lt % 48) / 48, s = Math.sin(lt * 0.2), b = Math.sin(t * TAU / 5.5);
    const hh = kf(c, [[0, 1], [0.38, 1], [0.44, 0], [0.92, 0], [1, 1]]), sh = kf(c, [[0.38, 0], [0.44, 1], [0.66, 1], [0.72, 0]]), sd = kf(c, [[0.66, 0], [0.72, 1], [0.92, 1], [1, 0]]);
    const kn = kf(c, [[0, 1], [0.5, 1], [0.56, 0], [0.86, 0], [0.92, 1]]);
    const p = mixPose(1.2 * b, [
      [hh, {r: {upperArm_L: [-2.7, 0, 0.75], forearm_L: [-2.1, 0, 0], upperArm_R: [-2.7, 0, -0.75], forearm_R: [-2.1, 0, 0]}}],
      [sh, {r: {upperArm_R: [-2.2, 0, 0.2], forearm_R: [-2.2, 0, 0], hand_R: [0.3, 0, 0], upperArm_L: [-0.15, 0, 0.18], forearm_L: [-0.2, 0, 0]}}],
      [sd, {r: {upperArm_L: [-0.12, 0, 0.2], forearm_L: [-0.25, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-0.12, 0, -0.2], forearm_R: [-0.25, 0, 0], hand_R: [0.2, 0, 0]}}]],
      {neck: [0.12, 0, 0], head: [0.15, 0.3 * s, 0], thigh_L: [-0.19, 0, 0.05], shin_L: [0.06, 0, 0], foot_L: [0.55, 0, 0], thigh_R: [-0.19 - 0.75 * kn, 0, -0.04], shin_R: [0.06 + 1.2 * kn, 0, 0], foot_R: [0.55 - 0.3 * kn, 0, 0]});
    return Object.assign(p, {gnd: 1, flr: 1, tilt: -1.38, laugh: 0.2});
  },
  sunfront(t) {
    // sunbathing on her front: head resting on her folded arms, turned to one side, feet idly kicking up behind
    const lt = pT('sunfront', t), b = Math.sin(t * TAU / 5.5), k = lt * TAU / 3.4, s = Math.sin(lt * 0.15);
    return {br: b, gnd: 1, flr: 1, tilt: 1.38, off: [0, 0, 0], laugh: 0.15,
      r: {neck: [-0.15, 0, 0], head: [-0.1, 0.65 + 0.1 * s, 0], upperArm_L: [-2.35, 0, 0.55], forearm_L: [-1.95, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-2.35, 0, -0.55], forearm_R: [-1.95, 0, 0], hand_R: [0.2, 0, 0],
        thigh_L: [0.19, 0, 0.06], shin_L: [0.5 + 0.5 * (1 + Math.sin(k)), 0, 0], foot_L: [0.8, 0, 0], thigh_R: [0.19, 0, -0.06], shin_R: [0.5 + 0.5 * (1 + Math.sin(k + 2.2)), 0, 0], foot_R: [0.8, 0, 0]}};
  },
  edgekiss(t) {
    // sitting on the edge beside her friend, feet in the water: turning to her, leaning in, an arm round her
    // shoulders, a slow gentle kiss, then easing back with a smile, looking at each other, and again
    const lt = pT('edgekiss', t), p = MOTIONS.pooledge(t), k = kissK(lt), r = p.r;
    const add = (n, x, y, z) => { const a = r[n] ??= [0, 0, 0]; a[0] += x * k; a[1] += y * k; a[2] += z * k; };
    add('abdomen', 0, 0.15, -0.08); add('chest', 0.05, 0.35, -0.12); const up = Math.max(-0.35, Math.min(0.35, KISS.dy * 3.3)); r.neck = lerp3(r.neck, [-0.02 - up, 0.3, -0.1], k); r.head = lerp3(r.head, [-0.12 - 0.3 * up, 0.75, 0.28], k);
    { const a = kissA(lt); r.upperArm_L = lerp3(r.upperArm_L, [-0.75, 0, 1.15], a); r.forearm_L = lerp3(r.forearm_L, [-1.35, 0, 0], a); r.hand_L = lerp3(r.hand_L, [0.1, 0, 0], a); }
    return Object.assign(p, {pout: 0.55 * kissL(lt), laugh: 0.2 + 0.45 * kissS(lt)});
  },
  edgekiss2(t) {
    // her friend's side of the kiss: turning the other way to meet her, a hand coming up to her cheek
    const lt = pT('edgekiss2', t), p = MOTIONS.pooledge(t), k = kissK(lt), r = p.r;
    const add = (n, x, y, z) => { const a = r[n] ??= [0, 0, 0]; a[0] += x * k; a[1] += y * k; a[2] += z * k; };
    add('abdomen', 0, -0.15, 0.08); add('chest', 0.05, -0.35, 0.12); const up = Math.max(-0.35, Math.min(0.35, KISS.dy * 3.3)); r.neck = lerp3(r.neck, [-0.02 + up, -0.3, 0.1], k); r.head = lerp3(r.head, [-0.12 + 0.3 * up, -0.75, 0.28], k);
    { const h = kissH(lt); r.upperArm_R = lerp3(r.upperArm_R, [-1.3, 0, -0.55], h); r.forearm_R = lerp3(r.forearm_R, [-1.95, 0, 0], h); r.hand_R = lerp3(r.hand_R, [0.25, 0, 0], h); }
    return Object.assign(p, {pout: 0.55 * kissL(lt), laugh: 0.2 + 0.45 * kissS(lt)});
  },
  sitpair(t) {
    // sitting close beside someone: as sit, but the hands resting on her own thighs, not out beside them
    const p = MOTIONS.sit(t); Object.assign(p.r, {upperArm_L: [-0.42, 0, -0.1], upperArm_R: [-0.42, 0, 0.1], forearm_L: [-1.1, 0, 0], forearm_R: [-1.1, 0, 0], hand_L: [0.15, 0, 0], hand_R: [0.15, 0, 0]}); return p;
  },
  sitkiss(t) {
    // sitting side by side with her friend (on a booth bench or the sofa): turning to her, an arm round her
    // shoulders, a slow gentle kiss, easing back with a smile, and again
    const lt = pT('sitkiss', t), p = MOTIONS.sitpair(t), k = kissK(lt), r = p.r;
    const add = (n, x, y, z) => { const a = r[n] ??= [0, 0, 0]; a[0] += x * k; a[1] += y * k; a[2] += z * k; };
    add('abdomen', 0, 0.15, -0.06); add('chest', 0.04, 0.35, -0.1); const up = Math.max(-0.35, Math.min(0.35, KISS.dy * 3.3)); r.neck = lerp3(r.neck, [-0.02 - up, 0.3, -0.1], k); r.head = lerp3(r.head, [-0.12 - 0.3 * up, 0.75, 0.28], k);
    { const a = kissA(lt); r.upperArm_L = lerp3(r.upperArm_L, [-0.9, 0.8, 0.9], a); r.forearm_L = lerp3(r.forearm_L, [-0.8, 0, 0], a); r.hand_L = lerp3(r.hand_L, [0.1, 0, 0], a); }
    r.upperArm_R = lerp3(r.upperArm_R, [-0.45, 0, -0.05], k); r.forearm_R = lerp3(r.forearm_R, [-1.1, 0, 0], k);
    return Object.assign(p, {pout: 0.55 * kissL(lt), laugh: 0.2 + 0.45 * kissS(lt)});
  },
  guestsit(t) {
    // her friend sitting beside her, relaxed, glancing about and at her (hips held on the seat)
    const p = MOTIONS.sitpair(t + 3.1); p.r.head = [0.04, -0.35 + 0.3 * Math.sin(t * 0.21), 0]; return Object.assign(p, {sw: 0.12, laugh: 0.15});
  },
  sitkiss2(t) {
    // her friend's side of the kiss: turning the other way to meet her, a hand coming up to her cheek
    const lt = pT('sitkiss2', t), p = MOTIONS.sitpair(t), k = kissK(lt), r = p.r;
    const add = (n, x, y, z) => { const a = r[n] ??= [0, 0, 0]; a[0] += x * k; a[1] += y * k; a[2] += z * k; };
    add('abdomen', 0, -0.15, 0.06); add('chest', 0.04, -0.35, 0.1); const up = Math.max(-0.35, Math.min(0.35, KISS.dy * 3.3)); r.neck = lerp3(r.neck, [-0.02 + up, -0.3, 0.1], k); r.head = lerp3(r.head, [-0.12 + 0.3 * up, -0.75, 0.28], k);
    { const h = kissH(lt); r.upperArm_R = lerp3(r.upperArm_R, [-1.3, 0, -0.55], h); r.forearm_R = lerp3(r.forearm_R, [-1.95, 0, 0], h); r.hand_R = lerp3(r.hand_R, [0.25, 0, 0], h); }
    return Object.assign(p, {sw: 0.12, pout: 0.55 * kissL(lt), laugh: 0.2 + 0.45 * kissS(lt)});
  },
  // ---- playing together: her and her look-alike friend. Each pair move has a second half for the friend ('…2'),
  // run on the same clock as hers, so the two parts stay in step.
  tickle(t) { return tickleP(pT('tickle', t), 1); },
  tickle2(t) { return tickleP(pT('tickle2', t) + 6, -1); },
  whisper(t) { return whisperP(pT('whisper', t), 1, 1); },
  whisper2(t) { return whisperP(pT('whisper2', t), -1, 0); },
  hairplay(t) {
    // on the sofa, brushing her friend's hair as she sits on the rug in front, between her knees: long strokes
    // down from the crown, the other hand gathering the hair
    const lt = pT('hairplay', t), p = MOTIONS.sit(t), r = p.r, c = (lt % 2.4) / 2.4, d = kf(c, [[0, 0], [0.62, 1], [0.78, 1], [1, 0]]), st = Math.min(1, lt);
    const H = {ab: [0.45, 0, 0], ch: [0.3, 0, 0], R0: [-1.6, 0, 0.4], R1: [-1.0, 0, 0.4], f0: -0.4, f1: -0.1, L: [-1.0, 0, -0.3], fL: -0.6};
    mixInto(r, st, {abdomen: H.ab, chest: H.ch, neck: [0.1, 0, 0], head: [0.3, 0.1 * Math.sin(lt * 0.4), 0],
      thigh_L: [-1.5, 0, 0.38], thigh_R: [-1.5, 0, -0.38], shin_L: [1.45, 0, -0.05], shin_R: [1.45, 0, 0.05],
      upperArm_R: lerp3(H.R0, H.R1, d), forearm_R: [H.f0 + (H.f1 - H.f0) * d, 0, 0], hand_R: [0.15, 0, 0],
      upperArm_L: H.L, forearm_L: [H.fL, 0, 0], hand_L: [0.3, 0, 0]});
    p.laugh = 0.3; return p;
  },
  hairplay2(t) {
    // sitting on the rug at her feet with her hair being brushed: upright, hands on her knees, chatting and smiling
    const lt = pT('hairplay2', t), p = MOTIONS.floorsit(t), d = kf((lt % 2.4) / 2.4, [[0, 0], [0.62, 1], [0.78, 1], [1, 0]]);
    Object.assign(p.r, {pelvis: [-0.12, 0, 0], abdomen: [0.06, 0, 0], chest: [0.04, 0, 0], neck: [0, 0, 0], head: [-0.04 - 0.07 * d, 0.15 * Math.sin(lt * 0.3), 0],
      upperArm_L: [-0.6, 0, 0.18], forearm_L: [-1.0, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-0.6, 0, -0.18], forearm_R: [-1.0, 0, 0], hand_R: [0.2, 0, 0]});
    p.laugh = 0.35 + 0.15 * Math.sin(lt * 0.7); return p;
  },
  slowdance(t) { return slowP(pT('slowdance', t), 1); },
  slowdance2(t) { return slowP(pT('slowdance2', t), 0); },
  hugselfie(t) { return hugSP(pT('hugselfie', t), 1); },
  hugselfie2(t) { return mirrorP(hugSP(pT('hugselfie2', t), 0)); },
  splashwar(t) { return splashP(pT('splashwar', t)); },
  splashwar2(t) { return splashP(pT('splashwar2', t) + 4); },
  pushin(t) {
    // creeping up behind her friend on the edge, crouching, a gentle two-handed push on her back, then standing up
    // laughing as she goes in
    const lt = pT('pushin', t), p = MOTIONS.idle(t), r = p.r, cr = kf(lt, [[0, 0], [0.6, 1], [1.75, 1], [2.4, 0]]), ps = kf(lt, [[1.0, 0], [1.3, 1], [1.6, 1], [1.9, 0.3]]);
    const lg = kf(lt, [[2.1, 0], [2.6, 1], [7, 1], [8, 0.4]]), bo = Math.abs(Math.sin(lt * 12)) * lg;
    mixInto(r, cr, {abdomen: [0.5, 0, 0], chest: [0.25, 0, 0], neck: [-0.2, 0, 0], head: [-0.25, 0, 0], thigh_L: [-1.3, 0, 0.12], thigh_R: [-1.3, 0, -0.12], shin_L: [1.75, 0, 0], shin_R: [1.75, 0, 0], foot_L: [-0.45, 0, 0], foot_R: [-0.45, 0, 0],
      upperArm_L: [-0.55 - 0.15 * ps, 0, -0.35], upperArm_R: [-0.55 - 0.15 * ps, 0, 0.35], forearm_L: [-0.4 + 0.4 * ps, 0, 0], forearm_R: [-0.4 + 0.4 * ps, 0, 0], hand_L: [-0.6, 0, 0], hand_R: [-0.6, 0, 0]});
    mixInto(r, lg * (1 - cr), {abdomen: [0.3 + 0.05 * bo, 0, 0], chest: [0.12 + 0.05 * bo, 0, 0], head: [-0.15, 0, 0.1], thigh_L: [-0.25, 0, 0.06], thigh_R: [-0.25, 0, -0.06], shin_L: [0.45, 0, 0], shin_R: [0.45, 0, 0], foot_L: [-0.2, 0, 0], foot_R: [-0.2, 0, 0],
      upperArm_L: [-0.45, 0, 0.12], upperArm_R: [-0.45, 0, -0.12], forearm_L: [-0.35, 0, 0], forearm_R: [-0.35, 0, 0]});
    p.gnd = 1; p.laugh = 0.2 + 0.75 * lg; p.br = p.br * (1 - lg) + 0.5 * bo; return p;
  },
  pushin2(t) {
    // her friend's side: sitting on the edge, a push, tipping forward into the water with a splash, coming up
    // laughing and splashing back, then swimming in and pulling herself back up to sit on the edge again
    const lt = pT('pushin2', t), u = SK?.pelvis.u ?? 1, wsw = (POOL.wy - (KISS.b ?? 0)) / u - 0.58;
    const fa = kf(lt, [[1.3, 0], [1.7, 0.35], [2.25, 1]]), up = kf(lt, [[9.4, 0], [11.4, 1]]), inW = kf(lt, [[2.0, 0], [2.4, 1]]) * (1 - up);
    const seat = MOTIONS.pooledge(t), wat = MOTIONS.splashplay(t), tr = MOTIONS.tread(t);
    const w = kf(lt, [[2.1, 0], [3.4, 1], [8.6, 1], [9.4, 0]]);
    const r = {}, Z = [0, 0, 0]; for (const n of new Set([...Object.keys(seat.r), ...Object.keys(wat.r), ...Object.keys(tr.r)])) r[n] = lerp3(lerp3(seat.r[n], tr.r[n] ?? Z, inW), wat.r[n] ?? Z, w * inW);
    // the fall: tipping forward, arms flung out
    if (fa > 0 && fa < 1) mixInto(r, Math.sin(fa * Math.PI), {abdomen: [0.3, 0, 0], upperArm_L: [-1.6, 0, 1.0], upperArm_R: [-1.6, 0, -1.0], forearm_L: [-0.2, 0, 0], forearm_R: [-0.2, 0, 0]});
    // coming back up: hands on the edge, pressing up and swinging round to sit
    mixInto(r, Math.sin(up * Math.PI), {upperArm_L: [0.3, 0, 0.35], upperArm_R: [0.3, 0, -0.35], forearm_L: [-0.4, 0, 0], forearm_R: [-0.4, 0, 0], abdomen: [0.35, 0, 0]});
    const swv = 0.12 + (wsw - 0.12) * (lt < 2.4 ? s3(fa) : 1 - up) + (lt > 2.2 && lt < 3.2 ? -0.25 * Math.sin((lt - 2.2) * Math.PI) : 0);
    return {br: seat.br, gnd: 1, sw: swv, off: [0, 0, 0.55 * s3(Math.min(fa, 1 - up))], tilt: 0.7 * Math.sin(Math.min(1, fa) * Math.PI) * (1 - inW) + 0.12 * inW, r,
      laugh: 0.15 + 0.75 * w * inW + 0.3 * (fa > 0 && fa < 1 ? 1 : 0)};
  },
  tvwatch(t) {
    // on the sofa watching TV: settled back into the cushions, the remote resting on her thigh and now and then
    // pointed at the screen, a laugh at something on it
    const lt = pT('tvwatch', t), p = MOTIONS.sitpair(t), c = lt % 14, pt = kf(c, [[0, 0], [6, 0], [6.5, 1], [7.6, 1], [8.1, 0], [14, 0]]), la = kf(lt % 23, [[0, 0], [15, 0], [15.4, 1], [17.5, 1], [18.2, 0], [23, 0]]), bo = Math.abs(Math.sin(lt * 14));
    mixInto(p.r, 1, {abdomen: [-0.12, 0, 0], chest: [-0.06, 0, 0], neck: [0.05, 0, 0], head: [0.06, 0.08 * Math.sin(lt * 0.2), 0]});
    mixInto(p.r, pt, {upperArm_R: [-1.05, 0, 0.15], forearm_R: [-0.35, 0, 0], hand_R: [0.1, 0, 0]});
    mixInto(p.r, la, {abdomen: [0.05 + 0.05 * bo, 0, 0], head: [0.1, 0.05, 0.08]});
    p.laugh = 0.15 + 0.7 * la; p.br = p.br * (1 - la) + 0.3 * bo * la; return p;
  },
  movienight(t) { return movieP(pT('movienight', t), 1); },
  movienight2(t) { return movieP(pT('movienight2', t), 0); },
  piggy(t) {
    // giving her friend a piggyback: a bend of the knees to take her up, then standing tall under her weight
    const lt = pT('piggy', t), d = kf(lt, [[0, 0], [0.3, 1], [0.95, 1], [1.5, 0.12]]), br = Math.sin(t * TAU / 3.2), pel = 0.12 * d, th = -0.62 * d, kn = 1.0 * d;
    return {br, off: [0, 0, 0], laugh: 0.35, r: {pelvis: [pel, 0, 0], abdomen: [0.12 + 0.15 * d, 0, 0], chest: [0.06, 0, 0], neck: [-0.08, 0, 0], head: [-0.06, 0, 0],
      thigh_L: [th - pel, 0, 0.06], thigh_R: [th - pel, 0, -0.06], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) * 0.85, 0, 0], foot_R: [-(th + kn) * 0.85, 0, 0]}};
  },
  piggyoff(t) {
    // letting her down again: knees bending to set her on her feet, then straightening, laughing
    const lt = pT('piggyoff', t), d = kf(lt, [[0, 0.12], [0.3, 1], [0.95, 1], [1.5, 0]]), pel = 0.12 * d, th = -0.62 * d, kn = 1.0 * d;
    return {br: 0, off: [0, 0, 0], laugh: 0.5, r: {pelvis: [pel, 0, 0], abdomen: [0.12 + 0.15 * d, 0, 0], chest: [0.06, 0, 0], neck: [-0.08, 0, 0], head: [-0.06, 0, 0],
      thigh_L: [th - pel, 0, 0.06], thigh_R: [th - pel, 0, -0.06], shin_L: [kn, 0, 0], shin_R: [kn, 0, 0], foot_L: [-(th + kn) * 0.85, 0, 0], foot_R: [-(th + kn) * 0.85, 0, 0]}};
  },
  piggy2(t) {
    // riding on her back: a hop up, then knees round her waist and arms round her shoulders, cheek by her ear, laughing
    const lt = pT('piggy2', t), on = s3(Math.min(1, Math.max(0, (lt - 0.25) / 0.6))), bo = Math.sin(lt * 1.3);
    const r = mixInto({pelvis: [0, 0, 0], abdomen: [0, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0], thigh_L: [-0.3, 0, 0.05], thigh_R: [-0.3, 0, -0.05], shin_L: [0.6, 0, 0], shin_R: [0.6, 0, 0], foot_L: [0, 0, 0], foot_R: [0, 0, 0],
      upperArm_L: [-0.8, 0, -0.2], upperArm_R: [-0.8, 0, 0.2], forearm_L: [-0.6, 0, 0], forearm_R: [-0.6, 0, 0]}, on, PIGR);
    r.head = [PIGR.head[0] * on, (0.3 + 0.08 * bo) * on, PIGR.head[2] * on];
    return {br: 0.3, off: [0, 0, 0], laugh: 0.4 + 0.3 * on * (0.5 + 0.5 * bo), r};
  },
  piggyoff2(t) {
    // sliding down off her back onto her feet
    const lt = pT('piggyoff2', t), on = 1 - s3(Math.min(1, Math.max(0, (lt - 0.1) / 0.7))), r = mixInto({pelvis: [0, 0, 0], abdomen: [0.05, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0], thigh_L: [-0.1, 0, 0.05], thigh_R: [-0.1, 0, -0.05], shin_L: [0.2, 0, 0], shin_R: [0.2, 0, 0],
      upperArm_L: [-0.1, 0, 0.12], upperArm_R: [-0.1, 0, -0.12], forearm_L: [-0.3, 0, 0], forearm_R: [-0.3, 0, 0]}, on, PIGR);
    return {br: 0.3, off: [0, 0, 0], laugh: 0.6, r};
  },
  backrub(t) {
    // standing at the side of the bed, sunscreen pumped into her palm, then bending over her friend to smooth it on
    // in slow circles: over her shoulders, down the middle of her back, over the small of her back
    const lt = pT('backrub', t), c = lt % 16, r1 = Math.sin(lt * TAU * 0.55), r2 = Math.cos(lt * TAU * 0.55), br = Math.sin(t * TAU / 4.4);
    const w = [kf(c, [[0, 1], [1.7, 1], [2.3, 0], [15.6, 0], [16, 1]]), kf(c, [[1.7, 0], [2.3, 1], [6.4, 1], [7, 0]]), kf(c, [[6.4, 0], [7, 1], [11.4, 1], [12, 0]]), kf(c, [[11.4, 0], [12, 1], [15.4, 1], [16, 0]])];
    const pump = Math.max(0, Math.sin(lt * TAU * 1.6)) * w[0], R = {}, k = BRUB;
    for (const [i, P] of [[0, k.pump], [1, k.sh], [2, k.mid], [3, k.arm]]) { if (w[i] < 1e-3) continue;
      for (const n in P) { const v = P[n], a = R[n] ??= [0, 0, 0]; for (let j = 0; j < 3; j++) a[j] += v[j] * w[i]; } }
    const rub = 1 - w[0]; for (const sd of ['L', 'R']) { const s = sd === 'L' ? 1 : -1, a = R['upperArm_' + sd], f = R['forearm_' + sd]; a[0] += 0.08 * rub * (sd === 'L' ? r1 : -r1); a[2] += 0.07 * rub * s * r2; f[0] += 0.12 * rub * (sd === 'L' ? r2 : -r2); }
    R.forearm_R[0] -= 0.25 * pump; const pel = R.pelvis?.[0] ?? 0;
    Object.assign(R, {thigh_L: [-pel, 0, 0.08], thigh_R: [-pel, 0, -0.08], shin_L: [0.06, 0, 0], shin_R: [0.06, 0, 0], foot_L: [0, 0, 0], foot_R: [0, 0, 0]});
    return {br, off: [0, 0, 0], laugh: 0.2, r: R};
  },
  backrub2(t) {
    // lying on her front on the bed while her back is done: head on her folded arms, turned to her, feet idly
    // kicking up now and then, a contented laugh
    const lt = pT('backrub2', t), p = MOTIONS.sunfront(t), k = lt * TAU / 5, kk = Math.max(0, Math.sin(lt * 0.4));
    p.tilt = 1.5; p.r.head = [-0.1, -0.7, 0]; p.r.shin_L = [0.15 + 0.9 * kk * (0.5 + 0.5 * Math.sin(k)), 0, 0]; p.r.shin_R = [0.15 + 0.9 * kk * (0.5 + 0.5 * Math.sin(k + 2)), 0, 0];
    p.r.thigh_L = [0.05, 0, 0.06]; p.r.thigh_R = [0.05, 0, -0.06]; p.laugh = 0.25 + 0.35 * Math.max(0, Math.sin(lt * 0.5) - 0.6) / 0.4; return p;
  },
  seiza(t) {
    // kneeling sitting back on her heels at the low table, hands resting on her thighs
    const br = Math.sin(t * TAU / 4.6);
    return {br, flr: 1, gnd: 1, off: [0, 0, 0], r: {...SEIZA, upperArm_L: [-0.35, 0, 0.12], upperArm_R: [-0.35, 0, -0.12], forearm_L: [-0.9, 0, 0], forearm_R: [-0.9, 0, 0], hand_L: [0.1, 0, 0], hand_R: [0.1, 0, 0],
      head: [0.05, 0.2 * Math.sin(t * 0.3), 0]}};
  },
  armwrestle(t) { return armP(pT('armwrestle', t), 1); },
  armwrestle2(t) { return armP(pT('armwrestle2', t), -1); },
  bedchat(t) { return chatP(pT('bedchat', t), 1); },
  bedchat2(t) { return chatP(pT('bedchat2', t) + 4.3, -1); },
  sleepover(t) { const p = MOTIONS.sleepside(t); p.laugh = 0.05; return p; },
  sleepover2(t) { return mirrorP(MOTIONS.sleepside(t + 2.7)); },
  pillowfight(t) {
    // a pillow fight, standing on the bed: the pillow swung up over her head with both hands and brought down hard
    // (feathers burst out), side swipes, laughing, bouncing on the mattress
    const lt = t - (MSTART.pillowfight ?? 0), c = (lt % 1.6) / 1.6, up = kf(c, [[0, 0.1], [0.45, 1], [0.58, 1], [0.72, -0.15], [1, 0.1]]), side = Math.sin(lt * 1.9) * 0.3, bo = Math.abs(Math.sin(lt * 3.9)) * 0.12;
    return {br: 0, off: [0, 0, 0], air: bo * 0.4, laugh: 0.6, r: {abdomen: [0.15 - 0.25 * up, side * 0.5, 0], chest: [0.12 - 0.2 * up, side, 0], head: [0.1, side * 0.6, 0],
      upperArm_L: [-0.9 - 1.75 * up, 0, -0.15], upperArm_R: [-0.9 - 1.75 * up, 0, 0.15], forearm_L: [-0.35, 0, 0], forearm_R: [-0.35, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0],
      thigh_L: [-0.25, 0, 0.12], thigh_R: [-0.25, 0, -0.12], shin_L: [0.45 + bo, 0, 0], shin_R: [0.45 + bo, 0, 0], foot_L: [-0.18, 0, 0], foot_R: [-0.18, 0, 0]}};
  },
  laptop(t) {
    // on the laptop in bed: sitting up against the headboard, legs out with the laptop on her thighs, typing,
    // stopping to read, a hand to her chin, a laugh at something on the screen
    const br = Math.sin(t * TAU / 5), lt = t - (MSTART.laptop ?? 0), ty = (lt % 9) < 5.5 ? 1 : 0, tp = Math.sin(lt * 17) * 0.05 * ty, chin = kf((lt % 9) / 9, [[0.62, 0], [0.68, 1], [0.92, 1], [0.97, 0]]);
    return {br, gnd: 1, flr: 1, off: [0, 0, 0], laugh: Math.max(0, Math.sin(lt * 0.27) - 0.85) * 4, r: {pelvis: [-0.3, 0, 0], abdomen: [0.05, 0, 0], chest: [0.02, 0, 0], neck: [0.25, 0, 0], head: [0.35, 0.05 * Math.sin(lt * 0.5), 0],
      thigh_L: [-1.28, 0, 0.04], thigh_R: [-1.28, 0, -0.04], shin_L: [0.06, 0, 0], shin_R: [0.06, 0, 0], foot_L: [0.5, 0, 0], foot_R: [0.5, 0, 0],
      upperArm_L: [-0.42, 0, 0.12], forearm_L: [-1.0 + tp, 0, 0], hand_L: [0.1, 0, 0], upperArm_R: [-0.42 - 0.7 * chin, 0, -0.12 + 0.25 * chin], forearm_R: [-1.0 - tp - 1.2 * chin, 0, 0], hand_R: [0.1 + 0.3 * chin, 0, 0]}};
  },
  phonecall(t) {
    // on the phone, lying on her back on the bed: phone at her ear, chatting and laughing, twirling her hair with
    // the other hand, knees up and her feet kicking slowly in the air
    const br = Math.sin(t * TAU / 4.6), k = t * 1.7, tw = Math.sin(t * 3.2), gg = Math.max(0, Math.sin(t * 0.41) - 0.7) / 0.3;
    return {br, gnd: 1, flr: 1, tilt: -Math.PI / 2, yaw: Math.PI / 2, off: [0, 0, 0], laugh: 0.15 + 0.5 * gg, pout: 0.15 * (1 - gg), r: {chest: [0.02 * br, 0, 0], neck: [0.1, 0, 0], head: [0.12, 0.25, 0.1 * gg],
      thigh_L: [-1.15 + 0.15 * Math.sin(k), 0, 0.05], thigh_R: [-1.0 - 0.15 * Math.sin(k + 1.4), 0, -0.05], shin_L: [0.9 + 0.5 * Math.sin(k + 0.6), 0, 0], shin_R: [1.0 + 0.5 * Math.sin(k + 2.0), 0, 0], foot_L: [0.5, 0, 0], foot_R: [0.5, 0, 0],
      upperArm_R: [-2.25, 0, -0.55], forearm_R: [-2.05, 0, 0], hand_R: [0.2, 0, 0], upperArm_L: [-2.5, 0, 0.45], forearm_L: [-1.7 + 0.12 * tw, 0, 0], hand_L: [0.2, 0.2 * tw, 0]}};
  },
  readbed(t) {
    // reading in bed: sitting up against the headboard, one knee raised, the book held open in front of her,
    // reading along the lines, a page turned every so often, now and then a smile at something
    const br = Math.sin(t * TAU / 5), lt = t - (MSTART.readbed ?? 0), pg = kf((lt % 7) / 7, [[0, 0], [0.82, 0], [0.88, 1], [0.95, 0]]), rd = Math.sin(lt * 0.9) * 0.06;
    return {br, gnd: 1, flr: 1, off: [0, 0, 0], laugh: Math.max(0, Math.sin(lt * 0.2) - 0.8) * 2, r: {pelvis: [-0.3, 0, 0], abdomen: [0.02, 0, 0], chest: [-0.02 + 0.02 * br, 0, 0], neck: [0.2, 0, 0], head: [0.3, rd, 0],
      thigh_L: [-1.85, 0.05, 0.08], shin_L: [1.35, 0, 0], foot_L: [0.5, 0, 0], thigh_R: [-1.25, 0, -0.06], shin_R: [0.12, 0, 0], foot_R: [0.45, 0, 0],
      upperArm_L: [-0.35, 0, -0.12], forearm_L: [-1.15, 0, 0], hand_L: [0.35, 0, 0], upperArm_R: [-0.35 - 0.12 * pg, 0, 0.12 + 0.3 * pg], forearm_R: [-1.15 + 0.25 * pg, 0, 0], hand_R: [0.35, 0.4 * pg, 0]}};
  },
  sleepside(t) {
    // asleep on her side, hugging a pillow: knees drawn up, the top leg a little forward, slow deep breathing,
    // now and then a small shift and a sigh
    const br = Math.sin(t * TAU / 6.2), sh = Math.max(0, Math.sin(t * 0.13) - 0.9) * 10;
    return {br: br * 1.5, gnd: 1, flr: 1, tilt: -Math.PI / 2, roll: Math.PI / 2, yaw: Math.PI / 2, off: [0, 0, 0], yawn: 0.35, r: {
      abdomen: [0.12, 0, 0], chest: [0.1 + 0.02 * br, 0, 0], neck: [0.2, 0, 0], head: [0.25 + 0.03 * sh, 0, 0.1],
      thigh_L: [-1.05, 0, 0], shin_L: [1.45, 0, 0], foot_L: [0.4, 0, 0], thigh_R: [-0.8 - 0.05 * sh, 0, 0], shin_R: [1.25, 0, 0], foot_R: [0.4, 0, 0],
      upperArm_L: [-1.35, 0, -0.35], forearm_L: [-1.6, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-1.25, 0, 0.35], forearm_R: [-1.5, 0, 0], hand_R: [0.2, 0, 0]}};
  },
  bedjump(t) {
    // jumping on the bed: the standing jump, quicker and springier, laughing
    const lt = t - (MSTART.bedjump ?? 0), p = MOTIONS.jump((MSTART.jump ?? 0) + lt * 1.3);
    p.air *= 1.15; p.laugh = 0.6; return p;
  },
  makebed(t) {
    // making the bed: leaning over it, both hands smoothing the duvet out in long sweeps, stepping along with it,
    // then patting the pillows straight
    const br = Math.sin(t * TAU / 4), lt = t - (MSTART.makebed ?? 0), sw = Math.sin(lt * 2.2), c = (lt % 8) / 8, pat = kf(c, [[0.7, 0], [0.76, 1], [0.95, 1], [1, 0]]), pb = Math.abs(Math.sin(lt * 9)) * pat;
    return mixPose(br, [[1 - pat, {r: {upperArm_L: [-1.25 + 0.1 * sw, 0, 0.1 + 0.35 * sw], upperArm_R: [-1.25 - 0.1 * sw, 0, -0.1 + 0.35 * sw], forearm_L: [-0.3, 0, 0], forearm_R: [-0.3, 0, 0], hand_L: [-0.4, 0, 0], hand_R: [-0.4, 0, 0]}}],
      [pat, {r: {upperArm_L: [-1.45, 0, -0.1], upperArm_R: [-1.45, 0, 0.1], forearm_L: [-0.6 - 0.25 * pb, 0, 0], forearm_R: [-0.6 - 0.25 * pb, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0]}}]],
      {pelvis: [0.12, 0.05 * sw, 0], abdomen: [0.32, 0, 0], chest: [0.32, 0.08 * sw, 0], neck: [-0.15, 0, 0], head: [-0.1, 0.1 * sw, 0], thigh_L: [-0.18, 0, 0.04], thigh_R: [-0.08, 0, -0.04], shin_L: [0.22, 0, 0], shin_R: [0.15, 0, 0]});
  },
  wardrobe(t) {
    // at the open wardrobe: one hand flicking along the hangers, her head following, the other on her hip; she
    // stops, takes one out and holds it up against herself to look
    const br = Math.sin(t * TAU / 4.4), lt = t - (MSTART.wardrobe ?? 0), c = Math.min(1, lt / 5), fl = Math.sin(lt * 1.6), hold = kf(c, [[0.7, 0], [0.82, 1]]);
    return mixPose(br, [[1 - hold, {r: {chest: [0.04, 0.08 * fl, 0], head: [0.05, 0.2 * fl, 0], upperArm_R: [-1.6, 0, -0.05 + 0.32 * fl], forearm_R: [-0.5, 0, 0], hand_R: [0.1, 0, 0]}}],
      [hold, {r: {head: [0.3, 0, 0], upperArm_R: [-0.9, 0, 0.35], forearm_R: [-1.9, 0, 0], upperArm_L: [-0.9, 0, -0.35], forearm_L: [-1.9, 0, 0]}}]],
      {upperArm_L: [0.2 * (1 - hold), 0, 0.5 * (1 - hold)], forearm_L: [-1.65 * (1 - hold), 0, 0], hand_L: [0.35, 0, 0], thigh_R: [-0.12, 0, -0.04], shin_R: [0.25, 0, 0]});
  },
  curtains(t) {
    // drawing the curtains: hands up to the middle of the window, then swept out to the sides (or in together)
    const lt = t - (MSTART.curtains ?? 0), a = kf(lt, [[0, 0], [0.5, 1]]), s = kf(lt, [[0.5, 0], [2.0, 1]]), dn = kf(lt, [[2.2, 0], [2.8, 1]]);
    return {br: Math.sin(t * TAU / 4), off: [0, 0, 0], r: {chest: [-0.04 * a, 0, 0], head: [-0.15 * a, 0, 0],
      upperArm_L: [(-1.9 + 0.2 * s) * a * (1 - dn), 0, (0.05 + 0.9 * s) * (1 - dn)], upperArm_R: [(-1.9 + 0.2 * s) * a * (1 - dn), 0, (-0.05 - 0.9 * s) * (1 - dn)],
      forearm_L: [-0.3 * a, 0, 0], forearm_R: [-0.3 * a, 0, 0]}};
  },
  lampswitch(t) {
    // reaching down to the lamp's switch on the nightstand and clicking it
    const lt = t - (MSTART.lampswitch ?? 0), r = kf(lt, [[0, 0], [0.6, 1], [1.1, 1], [1.6, 0]]), ck = kf(lt, [[0.7, 0], [0.8, 1], [0.9, 0]]);
    return {br: Math.sin(t * TAU / 4), off: [0, 0, 0], r: {abdomen: [0.15 * r, 0, 0], chest: [0.15 * r, 0, 0], head: [0.2 * r, 0, 0], upperArm_R: [-0.95 * r, 0, 0.12 * r], forearm_R: [-0.5 * r, 0, 0], hand_R: [0.3 * ck, 0, 0],
      thigh_R: [-0.1 * r, 0, 0], shin_R: [0.2 * r, 0, 0]}};
  },
  sofalounge(t) {
    // lounging on the sofa on her back, head and shoulders propped on the cushions against the arm, knees up and
    // swaying together, the phone held up over her face, scrolling, a laugh now and then
    const br = Math.sin(t * TAU / 5), sw = Math.sin(t * 0.5), sc = Math.max(0, Math.sin(t * 2.1)) ** 4, gg = Math.max(0, Math.sin(t * 0.37) - 0.75) * 4;
    return {br, gnd: 1, flr: 1, tilt: -Math.PI / 2, yaw: Math.PI / 2, off: [0, 0, 0], laugh: gg * 0.6, r: {abdomen: [0.2, 0, 0], chest: [0.3, 0, 0], neck: [0.25, 0, 0], head: [0.15, 0.05 * sw, 0],
      thigh_L: [-1.0, 0, 0.08 + 0.06 * sw], thigh_R: [-0.95, 0, -0.08 + 0.06 * sw], shin_L: [1.6, 0, 0], shin_R: [1.5, 0, 0], foot_L: [0.2, 0, 0], foot_R: [0.2, 0, 0],
      upperArm_L: [-1.25, 0, -0.12], upperArm_R: [-1.25, 0, 0.12], forearm_L: [-1.2, 0, 0], forearm_R: [-1.2, 0, 0], hand_L: [0.4, 0, 0], hand_R: [0.4 + 0.08 * sc, 0, 0]}};
  },
  window(t) {
    // at the window: hands on the sill, leaning a little, looking out and slowly round, weight shifting
    const br = Math.sin(t * TAU / 4.6), sw = Math.sin(t * 0.4), wt = Math.sin(t * 0.27);
    return {br, off: [0.015 * wt, 0, 0], r: {pelvis: [0, 0, 0.04 * wt], abdomen: [0.08, 0, 0], chest: [0.12, 0.04 * sw, 0], neck: [-0.05, 0.15 * sw, 0], head: [-0.06, 0.35 * sw, 0.04 * sw],
      upperArm_L: [-0.7, 0, 0.16], forearm_L: [-0.65, 0, 0], hand_L: [-0.5, 0, 0], upperArm_R: [-0.7, 0, -0.16], forearm_R: [-0.65, 0, 0], hand_R: [-0.5, 0, 0],
      thigh_R: [-0.1 * Math.max(0, wt), 0, 0], shin_R: [0.22 * Math.max(0, wt), 0, 0], thigh_L: [-0.1 * Math.max(0, -wt), 0, 0], shin_L: [0.22 * Math.max(0, -wt), 0, 0]}};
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
  shower(t) {
    // under the rain head: rinsing her hair with both hands and her head tipped back, then running her hands down
    // each arm in turn, turning a little in the water
    const lt = t - (MSTART.shower ?? 0), ph = (lt % 9) / 9, br = Math.sin(t * TAU / 4);
    const hair = kf(ph, [[0, 1], [0.4, 1], [0.5, 0], [0.9, 0], [1, 1]]), arm = 1 - hair, sideA = Math.sin(lt * TAU / 4.5) > 0 ? 1 : 0;
    const rub = Math.sin(lt * TAU * 0.9), sw = Math.sin(lt * 0.5);
    const aL = sideA ? 0 : arm, aR = sideA ? arm : 0; // which hand is washing the other arm
    return {br, yaw: 0.35 * sw, off: [0.01 * sw, 0, 0], r: {pelvis: [0, 0, 0.03 * sw], chest: [-0.05 * hair, 0, 0], neck: [-0.15 * hair, 0, 0], head: [-0.3 * hair + 0.15 * arm, 0, 0],
      thigh_L: [0, 0, -0.02 * sw], thigh_R: [0, 0, -0.02 * sw], shin_L: [0.04, 0, 0], shin_R: [0.04, 0, 0],
      upperArm_L: [-2.45 * hair + (-0.9 * aL - 0.25 * aR) + 0.12 * rub * hair, 0.2 * hair, 0.3 * hair + (-0.45 * aL + 0.35 * aR)], forearm_L: [-2.35 * hair + (-1.4 - 0.35 * rub) * aL - 0.2 * aR, 0, 0],
      upperArm_R: [-2.45 * hair + (-0.9 * aR - 0.25 * aL) - 0.12 * rub * hair, -0.2 * hair, -0.3 * hair - (-0.45 * aR + 0.35 * aL)], forearm_R: [-2.35 * hair + (-1.4 - 0.35 * rub) * aR - 0.2 * aL, 0, 0],
      hand_L: [0.2 * hair, 0, 0], hand_R: [0.2 * hair, 0, 0]}};
  },
  stepin(t) {
    // stepping over a high edge: lift one leg high and over, shift onto it, bring the other over after it
    const ph = Math.min(1, (t - (MSTART.stepin ?? 0)) / 1.6);
    const a = kf(ph, [[0, 0], [0.12, 1], [0.38, 1], [0.5, 0], [1, 0]]), b = kf(ph, [[0, 0], [0.5, 0], [0.62, 1], [0.88, 1], [1, 0]]);
    return {br: 0, off: [0.03 * (a - b), 0, 0], r: {pelvis: [0.05 * (a + b), 0, 0.06 * (b - a)], chest: [0.1 * (a + b), 0, 0],
      thigh_L: [-1.25 * a, 0, 0.1 * a], shin_L: [1.7 * a, 0, 0], foot_L: [-0.3 * a, 0, 0], thigh_R: [-1.25 * b, 0, -0.1 * b], shin_R: [1.7 * b, 0, 0], foot_R: [-0.3 * b, 0, 0],
      upperArm_L: [-0.3, 0, 0.35 + 0.2 * b], upperArm_R: [-0.3, 0, -0.35 - 0.2 * a], forearm_L: [-0.5, 0, 0], forearm_R: [-0.5, 0, 0]}};
  },
  bathe(t) {
    // reclining in the bath: leaning back against the sloped end, legs stretched out under the water, arms resting
    // along the rim, one hand now and then trailing water over her shoulder
    const br = Math.sin(t * TAU / 5.5), lt = t - (MSTART.bathe ?? 0), sp = Math.max(0, Math.sin(lt * TAU / 12)) ** 3, sw = Math.sin(t * 0.3);
    return {br: 1.2 * br, gnd: 1, flr: 1, tilt: -0.95, off: [0, 0, 0], r: {chest: [0.12 + 0.02 * br, 0, 0], neck: [0.25, 0, 0], head: [0.15, 0.25 * sw, 0.06 * sw],
      thigh_L: [-1.0, 0, 0.02], shin_L: [0.75, 0, 0], foot_L: [0.75, 0, 0], thigh_R: [-0.85, 0, -0.01], shin_R: [0.45, 0, 0], foot_R: [0.85, 0, 0],
      upperArm_L: [-0.5, 0, 0.22], forearm_L: [-1.0, 0, 0], upperArm_R: [-0.5 - 1.5 * sp, 0, -0.22 - 0.15 * sp], forearm_R: [-1.0 - 1.1 * sp, 0, 0], hand_R: [-0.3 * sp, 0, 0]}};
  },
  washface(t) {
    // at the basin: leaning over it, cupping water from the tap and splashing her face, again and again
    const lt = t - (MSTART.washface ?? 0), c = (lt % 2.4) / 2.4, up = kf(c, [[0, 0], [0.2, 0], [0.45, 1], [0.6, 1], [0.8, 0], [1, 0]]), br = Math.sin(t * TAU / 4);
    return {br, off: [0, 0, 0], r: {pelvis: [0.35, 0, 0], abdomen: [0.15, 0, 0], chest: [0.2 - 0.1 * up, 0, 0], neck: [-0.1, 0, 0], head: [-0.15 + 0.35 * up, 0, 0],
      thigh_L: [-0.35, 0, 0.05], thigh_R: [-0.35, 0, -0.05], shin_L: [0.1, 0, 0], shin_R: [0.1, 0, 0], foot_L: [0, 0, 0], foot_R: [0, 0, 0],
      upperArm_L: [-0.75 - 0.55 * up, 0, 0.05 - 0.25 * up], upperArm_R: [-0.75 - 0.55 * up, 0, -0.05 + 0.25 * up],
      forearm_L: [-0.7 - 1.3 * up, 0.3 * up, 0], forearm_R: [-0.7 - 1.3 * up, -0.3 * up, 0], hand_L: [0.2 - 0.3 * up, 0, 0], hand_R: [0.2 - 0.3 * up, 0, 0]}};
  },
  mirror(t) {
    // in front of the mirror: looking herself over, turning her head side to side and fixing her hair
    const lt = t - (MSTART.mirror ?? 0), ph = (lt % 8) / 8, fix = kf(ph, [[0, 0], [0.4, 0], [0.5, 1], [0.85, 1], [0.95, 0], [1, 0]]), tw = Math.sin(lt * TAU / 4), br = Math.sin(t * TAU / 4.4);
    return {br, off: [0.02 * tw, 0, 0], r: {pelvis: [0, -0.06 * tw, 0.05 * tw], chest: [0, 0.06 * tw, -0.03 * tw], neck: [0, 0.15 * tw, 0], head: [0.04, 0.3 * tw * (1 - 0.5 * fix), 0.08 * tw],
      thigh_L: [0, 0, -0.03 * tw], thigh_R: [-0.12 * Math.max(0, tw), 0, -0.03 * tw], shin_R: [0.3 * Math.max(0, tw), 0, 0], shin_L: [0.3 * Math.max(0, -tw), 0, 0],
      upperArm_L: [-2.1 * fix + 0.1 * (1 - fix), 0, 0.6 * fix + 0.35 * (1 - fix)], forearm_L: [-2.0 * fix - 1.5 * (1 - fix), 0, 0],
      upperArm_R: [-1.9 * fix + 0.1 * (1 - fix), 0, -0.6 * fix - 0.35 * (1 - fix)], forearm_R: [-2.1 * fix - 1.5 * (1 - fix) + 0.2 * Math.sin(lt * 5) * fix, 0, 0],
      hand_L: [0.3 * fix, 0, 0], hand_R: [0.3 * fix, 0, 0]}};
  },
  towel(t) {
    // drying off with a towel: rubbing her hair, then across her shoulders and down her arms
    const lt = t - (MSTART.towel ?? 0), ph = (lt % 7) / 7, hair = kf(ph, [[0, 1], [0.45, 1], [0.55, 0], [0.92, 0], [1, 1]]), rub = Math.sin(lt * TAU * 1.4), br = Math.sin(t * TAU / 4);
    const back = 1 - hair;
    return {br, off: [0, 0, 0], r: {chest: [0.05 * hair, 0.1 * back * rub, 0], neck: [0.2 * hair, 0, 0], head: [0.25 * hair, 0.1 * rub * hair, 0],
      upperArm_L: [-2.0 * hair - 0.6 * back + 0.15 * rub * hair, 0, 0.55 * hair - 0.3 * back], forearm_L: [-2.0 * hair - 1.6 * back, 0, 0],
      upperArm_R: [-2.0 * hair - 2.3 * back - 0.15 * rub * hair, 0, -0.55 * hair - 0.6 * back], forearm_R: [-2.0 * hair - 1.2 * back + 0.25 * rub * back, 0, 0],
      hand_L: [0.2 * hair, 0, 0], hand_R: [0.2 * hair, 0, 0]}};
  },
  showerface(t) {
    // facing into the water: face tipped up into the rain, eyes to the ceiling, both hands smoothing her hair back
    // from her forehead over and over, shifting her weight as she does
    const lt = t - (MSTART.showerface ?? 0), c = (lt % 3.2) / 3.2, sw = kf(c, [[0, 0], [0.55, 1], [0.75, 1], [1, 0]]), br = Math.sin(t * TAU / 3.6), wsh = Math.sin(lt * 0.6);
    return {br, off: [0.015 * wsh, 0, 0], r: {pelvis: [-0.03, 0, 0.03 * wsh], chest: [-0.08, 0, -0.02 * wsh], neck: [-0.25, 0, 0], head: [-0.4 + 0.08 * sw, 0, 0],
      thigh_L: [0, 0, -0.025 * wsh], thigh_R: [0, 0, -0.025 * wsh], shin_L: [0.05 * (1 - wsh), 0, 0], shin_R: [0.05 * (1 + wsh), 0, 0],
      upperArm_L: [-2.05 - 0.6 * sw, 0, 0.42 - 0.1 * sw], upperArm_R: [-2.05 - 0.6 * sw, 0, -0.42 + 0.1 * sw], forearm_L: [-2.45 + 0.75 * sw, 0, 0], forearm_R: [-2.45 + 0.75 * sw, 0, 0],
      hand_L: [0.35 - 0.2 * sw, 0, 0], hand_R: [0.35 - 0.2 * sw, 0, 0]}};
  },
  showerback(t) {
    // her back to the water: a slow arch as it runs down her back, fingers drawn through her hair from the crown to
    // the nape, hips swaying a little from side to side
    const lt = t - (MSTART.showerback ?? 0), c = (lt % 4) / 4, dr = kf(c, [[0, 0], [0.6, 1], [0.75, 1], [1, 0]]), sw = Math.sin(lt * TAU / 5), br = Math.sin(t * TAU / 4);
    return {br, off: [0.02 * sw, 0, 0], r: {pelvis: [0.06, 0, 0.04 * sw], abdomen: [-0.06, 0, -0.02 * sw], chest: [-0.12, 0, -0.03 * sw], neck: [-0.1, 0, 0], head: [-0.22 + 0.25 * dr, 0, 0.05 * sw],
      thigh_L: [0, 0, -0.03 * sw], thigh_R: [0, 0, -0.03 * sw], shin_L: [0.06 * (1 - sw), 0, 0], shin_R: [0.06 * (1 + sw), 0, 0],
      upperArm_L: [-2.55 + 0.45 * dr, 0, 0.5 + 0.1 * dr], upperArm_R: [-2.55 + 0.45 * dr, 0, -0.5 - 0.1 * dr], forearm_L: [-2.0 - 0.35 * dr, 0, 0], forearm_R: [-2.0 - 0.35 * dr, 0, 0],
      hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0]}};
  },
  scrub(t) {
    // washing with a sponge, part by part: her left arm, across her shoulders and chest, bending to her legs, then
    // the back of her neck, scrubbing in small quick circles
    const lt = t - (MSTART.scrub ?? 0), c = (lt % 12) / 12, r = Math.sin(lt * TAU * 2.2), q = Math.cos(lt * TAU * 2.2);
    const w = [kf(c, [[0, 1], [0.22, 1], [0.28, 0], [0.97, 0], [1, 1]]), kf(c, [[0.22, 0], [0.28, 1], [0.47, 1], [0.53, 0]]), kf(c, [[0.47, 0], [0.55, 1], [0.78, 1], [0.84, 0]]), kf(c, [[0.78, 0], [0.84, 1], [0.95, 1], [1, 0]])];
    return mixPose(Math.sin(t * TAU / 4), [
      [w[0], {r: {chest: [0.05, -0.1, 0], head: [0.2, -0.25, 0], upperArm_L: [-0.9, 0, 0.55], forearm_L: [-0.35, 0, 0], upperArm_R: [-1.05 + 0.1 * q, 0, 0.5 + 0.18 * r], forearm_R: [-1.25 - 0.3 * r, 0, 0], hand_R: [0, 0, 0]}}],
      [w[1], {r: {chest: [0.04, 0, 0], head: [0.25, 0.1 * r, 0], upperArm_R: [-1.05 + 0.12 * q, 0, 0.45 + 0.1 * r], forearm_R: [-2.15 + 0.2 * r, 0, 0], upperArm_L: [-0.95, 0, -0.4], forearm_L: [-2.1 - 0.15 * r, 0, 0]}}],
      [w[2], {r: {pelvis: [0.55, 0, 0], abdomen: [0.2, 0, 0], chest: [0.3, 0, 0], head: [0.2, 0, 0], thigh_L: [-0.25, 0, 0.05], shin_L: [0.3, 0, 0], foot_L: [-0.05, 0, 0], thigh_R: [-0.1, 0, -0.04], shin_R: [0.15, 0, 0],
        upperArm_R: [-0.55 + 0.15 * r, 0, 0.3], forearm_R: [-0.3 - 0.15 * q, 0, 0], upperArm_L: [-0.5, 0, 0.12], forearm_L: [-0.5, 0, 0]}}],
      [w[3], {r: {head: [0.3, 0, 0], neck: [0.15, 0, 0], upperArm_R: [-2.35 + 0.1 * q, 0, -0.45], forearm_R: [-2.3 + 0.2 * r, 0, 0], upperArm_L: [0.2, 0, 0.45], forearm_L: [-1.5, 0, 0], hand_L: [0.3, 0, 0]}}]]);
  },
  shave(t) {
    // shaving her legs: one foot up on the stool, leaning over her knee, the razor drawn slowly up her shin and
    // lifted back down, the other hand steadying her knee
    const lt = t - (MSTART.shave ?? 0), c = (lt % 2.6) / 2.6, s = kf(c, [[0, 0], [0.12, 0], [0.62, 1], [0.78, 1], [1, 0]]), br = Math.sin(t * TAU / 4);
    return {br, off: [-0.02, 0, 0], r: {pelvis: [0.3, 0, 0.02], abdomen: [0.12, 0, 0], chest: [0.3 - 0.08 * s, 0, 0], neck: [0.1, 0, 0], head: [0.3 - 0.1 * s, 0.1, 0],
      thigh_L: [-1.4, 0.05, 0.1], shin_L: [1.15, 0, 0], foot_L: [-0.05, 0, 0], thigh_R: [-0.25, 0, -0.03], shin_R: [0.12, 0, 0],
      upperArm_R: [-0.65 - 0.45 * s, 0, 0.35], forearm_R: [-0.35 - 0.6 * s, 0, 0], hand_R: [0.2, 0, 0], upperArm_L: [-1.05, 0, 0.15], forearm_L: [-0.55, 0, 0], hand_L: [0.4, 0, 0]}};
  },
  fixhair(t) {
    // fixing herself up: tucking her hair behind one ear, smoothing it back with both hands, then the other ear
    const lt = t - (MSTART.fixhair ?? 0), c = (lt % 6) / 6, br = Math.sin(t * TAU / 4.2);
    const a = kf(c, [[0, 0], [0.08, 1], [0.3, 1], [0.38, 0]]), b = kf(c, [[0.36, 0], [0.45, 1], [0.62, 1], [0.7, 0]]), d = kf(c, [[0.68, 0], [0.76, 1], [0.94, 1], [1, 0]]);
    return mixPose(br, [[a, {r: {head: [0.05, -0.18, -0.12], upperArm_R: [-1.45, 0, -0.8], forearm_R: [-2.25, 0, 0], hand_R: [0.35, 0, 0]}}],
      [b, {r: {head: [-0.1, 0, 0], neck: [-0.05, 0, 0], upperArm_L: [-2.25, 0, 0.55], upperArm_R: [-2.25, 0, -0.55], forearm_L: [-2.0, 0, 0], forearm_R: [-2.0, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0]}}],
      [d, {r: {head: [0.05, 0.18, 0.12], upperArm_L: [-1.45, 0, 0.8], forearm_L: [-2.25, 0, 0], hand_L: [0.35, 0, 0]}}]], {pelvis: [0, 0, 0.02 * Math.sin(lt * 0.8)]});
  },
  itch(t) {
    // an itch: scratching the back of her neck, then her forearm, then her side, head turning to look
    const lt = t - (MSTART.itch ?? 0), c = (lt % 7) / 7, s = 0.09 * Math.sin(lt * TAU * 4.5), br = Math.sin(t * TAU / 4);
    const a = kf(c, [[0, 0], [0.06, 1], [0.3, 1], [0.37, 0]]), b = kf(c, [[0.35, 0], [0.42, 1], [0.64, 1], [0.7, 0]]), d = kf(c, [[0.68, 0], [0.75, 1], [0.94, 1], [1, 0]]);
    return mixPose(br, [[a, {r: {head: [0.22, 0.15, 0.1], neck: [0.1, 0, 0], upperArm_R: [-2.0, 0, -0.4], forearm_R: [-2.35 + s, 0, 0], hand_R: [0.2 + s, 0, 0]}}],
      [b, {r: {head: [0.35, 0.25, 0], upperArm_L: [-0.75, 0, 0.25], forearm_L: [-1.3, 0, 0], upperArm_R: [-0.85, 0, 0.5], forearm_R: [-1.2 + s, 0, 0], hand_R: [s, 0, 0]}}],
      [d, {r: {head: [0.3, -0.35, 0], chest: [0, -0.1, 0.06], upperArm_L: [0.05, 0, 0.2], forearm_L: [-0.55 + s, 0, 0], hand_L: [0.3 + s, 0, 0]}}]]);
  },
  blowkiss(t) {
    // a kiss: fingertips to her lips, a moment, then the kiss sent out toward you with a little lean and a smile
    const lt = t - (MSTART.blowkiss ?? 0), c = (lt % 3.6) / 3.6, br = Math.sin(t * TAU / 4);
    const lip = kf(c, [[0, 0], [0.2, 1], [0.42, 1], [0.55, 0], [1, 0]]), out = kf(c, [[0.42, 0], [0.58, 1], [0.78, 1], [0.95, 0]]);
    return mixPose(br, [[lip, {r: {head: [0.06, 0.05, 0.08], upperArm_R: [-1.35, 0, 0.42], forearm_R: [-2.35, 0, 0], hand_R: [0.15, 0, 0]}}],
      [out, {r: {chest: [0.06, 0.05, 0], head: [-0.05, 0.05, -0.1], upperArm_R: [-1.55, 0, 0.05], forearm_R: [-0.35, 0, 0], hand_R: [-0.25, 0, 0]}}]], {thigh_R: [-0.1 * out, 0, -0.03], shin_R: [0.25 * out, 0, 0], foot_R: [-0.15 * out, 0, 0], upperArm_L: [0.15, 0, 0.35], forearm_L: [-1.4, 0, 0], hand_L: [0.3, 0, 0]});
  },
  adjust(t) {
    // adjusting herself: thumbs run under the straps at her shoulders, a tug, then settling the bottoms at her hips
    const lt = t - (MSTART.adjust ?? 0), c = (lt % 6) / 6, br = Math.sin(t * TAU / 4);
    const a = kf(c, [[0, 0], [0.1, 1], [0.4, 1], [0.48, 0]]), sl = kf(c, [[0.1, 0], [0.38, 1]]), b = kf(c, [[0.46, 0], [0.56, 1], [0.88, 1], [0.96, 0]]), tg = Math.max(0, Math.sin(lt * TAU * 1.6)) * b;
    return mixPose(br, [[a, {r: {head: [0.28, 0.1, 0], upperArm_L: [-0.75 + 0.3 * sl, 0, 0.02], upperArm_R: [-0.75 + 0.3 * sl, 0, -0.02], forearm_L: [-2.35 + 0.5 * sl, 0, 0], forearm_R: [-2.35 + 0.5 * sl, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0]}}],
      [b, {r: {head: [0.35, -0.15, 0], pelvis: [0, 0, 0.04 * Math.sin(lt * 5)], upperArm_L: [0.05 - 0.08 * tg, 0, 0.28], upperArm_R: [0.05 - 0.08 * tg, 0, -0.28], forearm_L: [-0.55, 0, 0], forearm_R: [-0.55, 0, 0], hand_L: [0.45, 0, 0], hand_R: [0.45, 0, 0]}}]]);
  },
  fitcheck(t) {
    // a fit check: hands on her hips, turning one way and the other to see herself, looking down at the outfit and
    // back over her shoulder, weight on one leg and then the other
    const lt = t - (MSTART.fitcheck ?? 0), y = Math.sin(lt * TAU / 6), br = Math.sin(t * TAU / 4), dn = Math.max(0, Math.sin(lt * TAU / 6 + 1.5)) ** 2;
    return {br, yaw: 0.6 * y, off: [0.03 * y, 0, 0], r: {pelvis: [0.02, 0, 0.06 * y], chest: [0.03, -0.15 * y, -0.03 * y], neck: [0.1 * dn, -0.3 * y, 0], head: [0.35 * dn - 0.05, -0.7 * y, 0.06 * y],
      thigh_L: [-0.12 * Math.max(0, -y), 0, -0.04 * y], thigh_R: [-0.12 * Math.max(0, y), 0, -0.04 * y], shin_L: [0.3 * Math.max(0, -y), 0, 0], shin_R: [0.3 * Math.max(0, y), 0, 0],
      upperArm_L: [0.2, 0, 0.5], upperArm_R: [0.2, 0, -0.5], forearm_L: [-1.65, 0, 0], forearm_R: [-1.65, 0, 0], hand_L: [0.35, 0, 0], hand_R: [0.35, 0, 0]}};
  },
  bathsoak(t) {
    // soaking low: slid down until the water reaches her shoulders, head resting back on the rim, arms floating
    const br = Math.sin(t * TAU / 6), sw = Math.sin(t * 0.25);
    return {br: 1.1 * br, gnd: 1, flr: 1, tilt: -1.1, off: [0, 0, 0], r: {chest: [0.12 + 0.02 * br, 0, 0], neck: [0.4, 0, 0], head: [0.05, 0.15 * sw, 0],
      thigh_L: [-1.05, 0, 0.02], shin_L: [1.2, 0, 0], foot_L: [0.7, 0, 0], thigh_R: [-0.9, 0, -0.01], shin_R: [0.95, 0, 0], foot_R: [0.8, 0, 0],
      upperArm_L: [-0.45, 0, 0.1 + 0.03 * sw], forearm_L: [-1.2, 0, 0], upperArm_R: [-0.45, 0, -0.1 - 0.03 * sw], forearm_R: [-1.2, 0, 0]}};
  },
  bathpour(t) {
    // sitting up in the bath, scooping water in her cupped hands and pouring it over her shoulders
    const lt = t - (MSTART.bathpour ?? 0), c = (lt % 3.4) / 3.4, up = kf(c, [[0, 0], [0.25, 0], [0.55, 1], [0.72, 1], [0.9, 0], [1, 0]]), br = Math.sin(t * TAU / 4.5);
    return {br, gnd: 1, flr: 1, tilt: -0.55, off: [0, 0, 0], r: {chest: [0.2 - 0.12 * up, 0, 0], neck: [0.05, 0, 0], head: [0.2 - 0.3 * up, 0, 0.08 * up],
      thigh_L: [-1.65, 0, 0.06], shin_L: [1.4, 0, 0], foot_L: [0.8, 0, 0], thigh_R: [-1.55, 0, -0.04], shin_R: [1.22, 0, 0], foot_R: [0.88, 0, 0],
      upperArm_L: [-0.35 - 1.2 * up, 0, 0.1 + 0.35 * up], upperArm_R: [-0.35 - 1.2 * up, 0, -0.1 - 0.35 * up], forearm_L: [-0.6 - 1.75 * up, 0, 0], forearm_R: [-0.6 - 1.75 * up, 0, 0],
      hand_L: [0.4 - 0.5 * up, 0, 0], hand_R: [0.4 - 0.5 * up, 0, 0]}};
  },
  bathleg(t) {
    // one leg raised out of the water, her hands drawing slowly along it from knee to ankle and back
    const lt = t - (MSTART.bathleg ?? 0), s = (1 - Math.cos(lt * TAU / 5)) / 2, lf = 0.5 + 0.5 * Math.sin(lt * TAU / 9), br = Math.sin(t * TAU / 5);
    return {br, gnd: 1, flr: 1, tilt: -0.8, off: [0, 0, 0], r: {chest: [0.18, 0, 0], neck: [0.1, 0, 0], head: [0.25, -0.1, 0],
      thigh_R: [-1.55 - 0.2 * lf, 0, -0.05], shin_R: [0.55 - 0.15 * lf, 0, 0], foot_R: [0.55, 0, 0], thigh_L: [-1.3, 0, 0.06], shin_L: [1.22, 0, 0], foot_L: [0.88, 0, 0],
      upperArm_R: [-1.25 - 0.25 * s, 0, -0.15], forearm_R: [-0.5 + 0.35 * s, 0, 0], upperArm_L: [-1.05 - 0.3 * s, 0, 0.25], forearm_L: [-0.7 + 0.4 * s, 0, 0], hand_L: [0.3, 0, 0], hand_R: [0.3, 0, 0]}};
  },
  bathboth(t) {
    // leaning back with both legs lifted out of the water, heels on the far rim, feet flexing and toes curling in turn
    const lt = t - (MSTART.bathboth ?? 0), br = Math.sin(t * TAU / 5), fa = Math.sin(lt * TAU / 3.2), fb = Math.sin(lt * TAU / 3.2 + 1.9), sw = Math.sin(t * 0.3);
    return {br: 1.1 * br, gnd: 1, flr: 1, tilt: -0.9, off: [0, 0, 0], r: {chest: [0.14 + 0.02 * br, 0, 0], neck: [0.2, 0, 0], head: [0.22, 0.2 * sw, 0.05 * sw],
      thigh_L: [-1.62, 0, 0.07], shin_L: [0.5 + 0.06 * fa, 0, 0], foot_L: [0.35 + 0.25 * fa, 0, 0], thigh_R: [-1.58, 0, -0.07], shin_R: [0.5 + 0.06 * fb, 0, 0], foot_R: [0.35 + 0.25 * fb, 0, 0],
      upperArm_L: [-0.5, 0, 0.22], forearm_L: [-1.0, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-0.5, 0, -0.22], forearm_R: [-1.0, 0, 0], hand_R: [0.2, 0, 0]}, laugh: 0.15};
  },
  bathshave(t) {
    // shaving in the bath: one leg lifted out of the water, the razor drawn slowly up her shin from ankle to knee,
    // a rinse in the water, the other hand steadying her calf
    const lt = t - (MSTART.bathshave ?? 0), c = (lt % 3.4) / 3.4, s = kf(c, [[0, 0], [0.12, 0], [0.62, 1], [0.72, 1], [0.86, 0.4], [1, 0]]), dip = kf(c, [[0.72, 0], [0.82, 1], [0.9, 1], [1, 0]]), br = Math.sin(t * TAU / 5);
    return {br, gnd: 1, flr: 1, tilt: -0.8, off: [0, 0, 0], r: {abdomen: [0.15, 0, 0], chest: [0.35, 0, 0], neck: [0.15, 0, 0], head: [0.35, -0.12, 0],
      thigh_R: [-1.75, 0, -0.05], shin_R: [0.75, 0, 0], foot_R: [0.55, 0, 0], thigh_L: [-1.3, 0, 0.06], shin_L: [1.22, 0, 0], foot_L: [0.88, 0, 0],
      upperArm_R: [-1.2 + 0.15 * s + 0.35 * dip, 0, 0.24], forearm_R: [-0.12 - 0.85 * s + 0.15 * dip, 0, 0], hand_R: [0.15, 0, 0],
      upperArm_L: [-1.2, 0, -0.05], forearm_L: [-0.3, 0, 0], hand_L: [0.35, 0, 0]}};
  },
  bathwash(t) {
    // sitting up in the water washing herself with the sponge: her left arm, her shoulders and chest, then the back
    // of her neck, in small quick circles, dipping the sponge between
    const lt = t - (MSTART.bathwash ?? 0), c = (lt % 10) / 10, r = Math.sin(lt * TAU * 2.2), q = Math.cos(lt * TAU * 2.2), br = Math.sin(t * TAU / 4.5);
    const w = [kf(c, [[0, 1], [0.3, 1], [0.36, 0], [0.96, 0], [1, 1]]), kf(c, [[0.3, 0], [0.36, 1], [0.62, 1], [0.68, 0]]), kf(c, [[0.62, 0], [0.68, 1], [0.92, 1], [0.98, 0]])];
    const legs = {chest: [0.22, 0, 0], neck: [0.05, 0, 0], thigh_L: [-1.65, 0, 0.06], shin_L: [1.4, 0, 0], foot_L: [0.8, 0, 0], thigh_R: [-1.55, 0, -0.04], shin_R: [1.22, 0, 0], foot_R: [0.88, 0, 0]};
    const p = mixPose(br, [
      [w[0], {r: {head: [0.25, -0.3, 0], upperArm_L: [-0.75, 0, 0.25], forearm_L: [-0.4, 0, 0], upperArm_R: [-1.05 + 0.1 * q, 0, 0.45 + 0.15 * r], forearm_R: [-1.2 - 0.3 * r, 0, 0]}}],
      [w[1], {r: {head: [0.2, 0.1 * r, 0], upperArm_R: [-1.0 + 0.12 * q, 0, 0.4 + 0.1 * r], forearm_R: [-2.1 + 0.2 * r, 0, 0], upperArm_L: [-0.95, 0, -0.35], forearm_L: [-2.05 - 0.15 * r, 0, 0]}}],
      [w[2], {r: {head: [0.35, 0, 0], neck: [0.2, 0, 0], upperArm_R: [-2.3 + 0.1 * q, 0, -0.45], forearm_R: [-2.3 + 0.2 * r, 0, 0], upperArm_L: [-0.4, 0, 0.3], forearm_L: [-0.9, 0, 0]}}]], legs);
    p.gnd = 1; p.flr = 1; p.tilt = -0.5; return p;
  },
  bathsoap(t) {
    // working up a lather: the soap turned over and over between her palms, then smoothed over her arms and shoulders
    const lt = t - (MSTART.bathsoap ?? 0), c = (lt % 8) / 8, r = Math.sin(lt * TAU * 2.6), br = Math.sin(t * TAU / 4.5);
    const a = kf(c, [[0, 1], [0.42, 1], [0.5, 0], [0.95, 0], [1, 1]]), b = kf(c, [[0.42, 0], [0.5, 1], [0.95, 1], [1, 0]]), sl = 0.5 + 0.5 * Math.sin(lt * TAU / 2.2);
    const legs = {chest: [0.2, 0, 0], neck: [0.05, 0, 0], thigh_L: [-1.65, 0, 0.06], shin_L: [1.4, 0, 0], foot_L: [0.8, 0, 0], thigh_R: [-1.55, 0, -0.04], shin_R: [1.22, 0, 0], foot_R: [0.88, 0, 0]};
    const p = mixPose(br, [
      [a, {r: {head: [0.4, 0, 0], upperArm_L: [-0.85, 0, -0.12], forearm_L: [-1.45 + 0.12 * r, 0.2, 0], hand_L: [0.1 * r, 0.2, 0], upperArm_R: [-0.85, 0, 0.12], forearm_R: [-1.45 - 0.12 * r, -0.2, 0], hand_R: [-0.1 * r, -0.2, 0]}}],
      [b, {r: {head: [0.25, 0.3, 0], chest: [0.2, 0.12, 0], upperArm_L: [-0.75 + 0.1 * sl, 0, -0.12], forearm_L: [-1.1, 0, 0], upperArm_R: [-1.0 + 0.3 * sl, 0, 1.0 - 0.3 * sl], forearm_R: [-1.3 - 0.7 * sl, 0, 0]}}]], legs);
    p.gnd = 1; p.flr = 1; p.tilt = -0.5; p.laugh = 0.2; return p;
  },
  bathsubmerge(t) {
    // a breath, then sliding all the way under; a few seconds beneath the surface, up again with her hands
    // smoothing the water from her face and back over her hair, a little shake of the head
    const lt = t - (MSTART.bathsubmerge ?? 0), c = (lt % 11) / 11, br = Math.sin(t * TAU / 5);
    const inh = kf(c, [[0, 0], [0.08, 1], [0.14, 0.6], [0.2, 0]]), dn = kf(c, [[0.1, 0], [0.24, 1], [0.5, 1], [0.6, 0]]), wipe = kf(c, [[0.56, 0], [0.64, 1], [0.8, 1], [0.86, 0]]), shake = kf(c, [[0.8, 0], [0.84, 1], [0.92, 1], [0.95, 0]]) * Math.sin(lt * 24);
    return {br: 1.2 * br * (1 - dn) + 1.5 * inh, gnd: 1, flr: 1, tilt: -1.1 - 0.42 * dn + 0.25 * wipe, off: [0, 0, 0], r: {chest: [0.12 - 0.1 * dn, 0, 0], neck: [0.4 - 0.3 * dn - 0.2 * wipe, 0, 0], head: [0.05 - 0.25 * dn + 0.25 * wipe, 0.25 * shake, 0],
      thigh_L: [-1.3 - 0.35 * dn, 0, 0.05], shin_L: [1.95, 0, 0], foot_L: [0.45, 0, 0], thigh_R: [-1.2 - 0.35 * dn, 0, -0.04], shin_R: [1.8, 0, 0], foot_R: [0.5, 0, 0],
      upperArm_L: [-0.45 - 1.55 * wipe, 0, 0.1 + 0.25 * wipe], forearm_L: [-1.2 - 1.15 * wipe, 0, 0], hand_L: [0.4 * wipe, 0, 0], upperArm_R: [-0.45 - 1.55 * wipe, 0, -0.1 - 0.25 * wipe], forearm_R: [-1.2 - 1.15 * wipe, 0, 0], hand_R: [0.4 * wipe, 0, 0]}, laugh: 0.35 * shake * shake + 0.3 * kf(c, [[0.88, 0], [0.94, 1], [1, 0]])};
  },
  bathplay(t) {
    // playing in the bath: slapping the water with both hands in turn, kicking her feet, chasing the duck about,
    // laughing at the splashes
    const lt = t - (MSTART.bathplay ?? 0), a = Math.max(0, Math.sin(lt * TAU / 0.9)) ** 2, b = Math.max(0, Math.sin(lt * TAU / 0.9 + Math.PI)) ** 2, k = Math.sin(lt * TAU / 0.6), ch = Math.sin(lt * TAU / 7), gg = Math.abs(Math.sin(lt * 9)) * (0.6 + 0.4 * Math.sin(lt * 0.9));
    return {br: 0.4 * Math.sin(lt * 11), gnd: 1, flr: 1, tilt: -0.55 - 0.08 * ch, off: [0, 0, 0], r: {chest: [0.18 + 0.04 * gg, 0.12 * ch, 0], neck: [-0.05, 0, 0], head: [-0.15 - 0.12 * gg, 0.35 * ch, 0.08 * ch],
      thigh_L: [-1.45 + 0.12 * k, 0, 0.06], shin_L: [1.05 - 0.2 * k, 0, 0], foot_L: [0.6, 0, 0], thigh_R: [-1.45 - 0.12 * k, 0, -0.04], shin_R: [1.05 + 0.2 * k, 0, 0], foot_R: [0.6, 0, 0],
      upperArm_L: [-1.05 + 0.85 * a, 0, -0.06 + 0.04 * ch], forearm_L: [-0.9 + 0.75 * a, 0, 0], hand_L: [-0.3 + 0.6 * a, 0, 0], upperArm_R: [-1.05 + 0.85 * b, 0, 0.06 + 0.04 * ch], forearm_R: [-0.9 + 0.75 * b, 0, 0], hand_R: [-0.3 + 0.6 * b, 0, 0]}, laugh: 0.7 + 0.3 * gg};
  },
  laugh(t) {
    // a real laugh: it builds, her head tips back and her shoulders shake with it, one hand to her chest, a lean
    // forward as it peaks, then it settles into a smile and starts again
    const lt = t - (MSTART.laugh ?? 0), c = (lt % 5) / 5, k = kf(c, [[0, 0.2], [0.12, 1], [0.6, 1], [0.8, 0.35], [1, 0.2]]), sh = Math.abs(Math.sin(lt * 14)) * k, fw = kf(c, [[0.35, 0], [0.5, 1], [0.62, 0]]);
    return {br: 0.6 * sh, off: [0, -0.01 * fw, 0], r: {pelvis: [0.1 * fw, 0, 0.03], abdomen: [0.06 * sh + 0.15 * fw, 0, 0], chest: [-0.06 * k + 0.05 * sh + 0.2 * fw, 0, 0], neck: [-0.1 * k, 0, 0], head: [-0.32 * k + 0.08 * sh + 0.25 * fw, 0.12, 0.08 * k],
      thigh_L: [-0.04, 0, 0.04], thigh_R: [-0.18 * fw, 0, -0.06], shin_R: [0.3 * fw, 0, 0],
      upperArm_R: [-0.55, 0, 0.25], forearm_R: [-2.0, 0, 0], hand_R: [0.2, 0, 0], upperArm_L: [0.12 + 0.05 * sh, 0, 0.18], forearm_L: [-0.35 - 0.6 * fw, 0, 0], hand_L: [0.2, 0, 0]}, laugh: 0.55 + 0.45 * k};
  },
  giggle(t) {
    // giggling: fingertips over her mouth, shoulders bouncing, turning half away and glancing back, a little knee pop
    const lt = t - (MSTART.giggle ?? 0), c = (lt % 4.2) / 4.2, k = kf(c, [[0, 0.3], [0.1, 1], [0.55, 1], [0.75, 0.4], [1, 0.3]]), bo = Math.abs(Math.sin(lt * 17)) * k, aw = kf(c, [[0.05, 0], [0.2, 1], [0.6, 1], [0.8, 0]]);
    return {br: 0.4 * bo, yaw: 0.35 * aw, off: [0, 0, 0], r: {pelvis: [0, 0, 0.05], chest: [0.05 + 0.05 * bo, 0.1 * aw, 0], neck: [0.06, 0, 0], head: [0.15 + 0.06 * bo, -0.45 * aw, -0.15 * aw],
      thigh_R: [-0.2 * aw, 0, -0.05], shin_R: [0.4 * aw, 0, 0], foot_R: [0.25 * aw, 0, 0], thigh_L: [0, 0, 0.04],
      upperArm_R: [-1.25, 0, 0.45], forearm_R: [-2.3 + 0.06 * bo, 0, 0], hand_R: [0.25, 0, 0], upperArm_L: [0.1, 0, 0.18], forearm_L: [-1.5, 0, 0], hand_L: [0.4, 0, 0]}, laugh: 0.45 + 0.4 * k};
  },
  // ---- pampering, play and dressing
  lotion(t) {
    // body lotion: a pump into her palm, then smoothed slowly over her arms, down her legs and over her shoulders
    const lt = t - (MSTART.lotion ?? 0), c = (lt % 10) / 10, r = Math.sin(lt * TAU * 0.9), q = Math.cos(lt * TAU * 0.9), br = Math.sin(t * TAU / 4);
    const w = [kf(c, [[0, 1], [0.14, 1], [0.2, 0], [0.97, 0], [1, 1]]), kf(c, [[0.14, 0], [0.2, 1], [0.42, 1], [0.48, 0]]), kf(c, [[0.42, 0], [0.5, 1], [0.76, 1], [0.82, 0]]), kf(c, [[0.76, 0], [0.82, 1], [0.95, 1], [1, 0]])];
    const pump = Math.max(0, Math.sin(lt * TAU * 1.6)) * w[0];
    return mixPose(br, [
      [w[0], {r: {head: [0.35, 0, 0], upperArm_L: [-0.55, 0, -0.05], forearm_L: [-1.5, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-0.62, 0, 0.05], forearm_R: [-1.25 - 0.25 * pump, 0, 0]}}],
      [w[1], {r: {chest: [0.05, -0.1, 0], head: [0.2, -0.25, 0], upperArm_L: [-0.9, 0, 0.55], forearm_L: [-0.35, 0, 0], upperArm_R: [-1.05 + 0.12 * q, 0, 0.5 + 0.2 * r], forearm_R: [-1.25 - 0.35 * r, 0, 0]}}],
      [w[2], {r: {pelvis: [0.55, 0, 0], abdomen: [0.2, 0, 0], chest: [0.3, 0, 0], head: [0.2, 0, 0], thigh_L: [-0.25, 0, 0.05], shin_L: [0.3, 0, 0], foot_L: [-0.05, 0, 0], thigh_R: [-0.1, 0, -0.04], shin_R: [0.15, 0, 0],
        upperArm_R: [-0.55 + 0.25 * r, 0, 0.3], forearm_R: [-0.3 - 0.15 * q, 0, 0], upperArm_L: [-0.55 + 0.25 * r, 0, -0.1], forearm_L: [-0.3, 0, 0]}}],
      [w[3], {r: {head: [0.15, 0.3, 0], upperArm_R: [-1.3, 0, 0.65], forearm_R: [-2.0 + 0.2 * r, 0, 0], upperArm_L: [-1.3, 0, -0.65], forearm_L: [-2.0 - 0.2 * r, 0, 0]}}]]);
  },
  beachball(t) {
    // tossing a beach ball up and catching it, then bouncing it off the floor and catching it again
    const lt = t - (MSTART.beachball ?? 0), c = (lt % 3.4) / 3.4, br = Math.sin(t * TAU / 3);
    const hold = kf(c, [[0, 1], [0.1, 1], [0.16, 0], [0.4, 0], [0.47, 1], [0.58, 1], [0.64, 0], [0.84, 0], [0.9, 1], [1, 1]]);
    const up = kf(c, [[0.1, 0], [0.18, 1], [0.24, 0.3], [0.38, 0.6], [0.47, 0]]), dn = kf(c, [[0.58, 0], [0.64, 1], [0.7, 0], [0.82, 0.5], [0.9, 0]]), look = kf(c, [[0.12, 0], [0.22, 1], [0.42, 0.6], [0.5, 0]]);
    return mixPose(br, [
      [hold, {r: {upperArm_L: [-0.95, 0, -0.08], forearm_L: [-0.95, 0, 0], hand_L: [0, 0, -0.3], upperArm_R: [-0.95, 0, 0.08], forearm_R: [-0.95, 0, 0], hand_R: [0, 0, 0.3]}}],
      [up, {r: {upperArm_L: [-2.45, 0, 0.12], forearm_L: [-0.35, 0, 0], upperArm_R: [-2.45, 0, -0.12], forearm_R: [-0.35, 0, 0], thigh_L: [-0.05, 0, 0], shin_L: [0.1, 0, 0], foot_L: [-0.25, 0, 0], foot_R: [-0.25, 0, 0]}}],
      [dn, {r: {pelvis: [0.18, 0, 0], chest: [0.1, 0, 0], upperArm_L: [-0.45, 0, 0], forearm_L: [-0.35, 0, 0], upperArm_R: [-0.45, 0, 0], forearm_R: [-0.35, 0, 0], thigh_L: [-0.2, 0, 0.04], shin_L: [0.35, 0, 0], thigh_R: [-0.2, 0, -0.04], shin_R: [0.35, 0, 0]}}],
      [look, {r: {neck: [-0.15, 0, 0], head: [-0.45, 0, 0]}}]], {head: [0.25 * (1 - look), 0, 0]});
  },
  skip(t) {
    // skipping rope: small springy hops, the rope swung by the wrists in little circles and passing under her feet
    const th = TAU * t / 0.6, hop = Math.max(0, -Math.cos(th)) ** 2, land = Math.max(0, Math.cos(th)) ** 2;
    return {br: 0.3 * Math.sin(th), air: 0.07 * hop, off: [0, 0, 0], r: {pelvis: [0.04 + 0.05 * land, 0, 0], chest: [0.02, 0, 0], head: [0.05, 0, 0],
      thigh_L: [-0.1 - 0.15 * land - 0.1 * hop, 0, 0.03], shin_L: [0.15 + 0.3 * land + 0.25 * hop, 0, 0], foot_L: [0.35 * hop, 0, 0], thigh_R: [-0.1 - 0.15 * land - 0.1 * hop, 0, -0.03], shin_R: [0.15 + 0.3 * land + 0.25 * hop, 0, 0], foot_R: [0.35 * hop, 0, 0],
      upperArm_L: [-0.3 + 0.08 * Math.sin(th), 0, 0.38], forearm_L: [-0.75, 0, 0], hand_L: [0.3 * Math.sin(th), 0, 0.3 * Math.cos(th)],
      upperArm_R: [-0.3 + 0.08 * Math.sin(th), 0, -0.38], forearm_R: [-0.75, 0, 0], hand_R: [0.3 * Math.sin(th), 0, -0.3 * Math.cos(th)]}, laugh: 0.25};
  },
  hoop(t) {
    // hula hoop: her hips drive the hoop round in quick circles, knees soft and alternating, arms held out of its way
    const w = TAU * t / 0.8, c = Math.cos(w), sn = Math.sin(w);
    return {br: 0.4 * Math.sin(t * 2), off: [0.035 * c, 0, 0.035 * sn], r: {pelvis: [0.07 * sn, 0, -0.08 * c], abdomen: [-0.03 * sn, 0, 0.04 * c], chest: [-0.04 * sn, 0, 0.04 * c], head: [0.02 * sn, 0, -0.03 * c],
      thigh_L: [-0.1 - 0.07 * c, 0, 0.05], shin_L: [0.16 + 0.1 * c, 0, 0], thigh_R: [-0.1 + 0.07 * c, 0, -0.05], shin_R: [0.16 - 0.1 * c, 0, 0],
      upperArm_L: [-0.25, 0, 1.35 + 0.05 * sn], forearm_L: [-0.35, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-0.25, 0, -1.35 - 0.05 * sn], forearm_R: [-0.35, 0, 0], hand_R: [0.2, 0, 0]}, laugh: 0.3};
  },
  bubbles(t) {
    // blowing bubbles: dipping the wand in the bottle, raising it to her lips and blowing a stream, then waving it
    // through the air so more bubbles stream off it
    const lt = t - (MSTART.bubbles ?? 0), c = (lt % 6) / 6, br = Math.sin(t * TAU / 4), sw = Math.sin(lt * TAU * 0.8);
    const dip = kf(c, [[0, 1], [0.16, 1], [0.22, 0], [0.97, 0], [1, 1]]), blow = kf(c, [[0.16, 0], [0.26, 1], [0.6, 1], [0.66, 0]]), wave = kf(c, [[0.6, 0], [0.68, 1], [0.95, 1], [1, 0]]);
    return mixPose(blow > 0.5 ? 0.4 * br - 0.6 : br, [
      [dip, {r: {head: [0.35, 0, 0], upperArm_R: [-0.62, 0, 0.12], forearm_R: [-1.55 + 0.1 * Math.sin(lt * 9), 0, 0]}}],
      [blow, {r: {head: [0.05, 0, 0], upperArm_R: [-1.35, 0, 0.38], forearm_R: [-2.1, 0, 0], hand_R: [0.25, 0, 0]}}],
      [wave, {r: {head: [-0.1, -0.3 * sw, 0], chest: [0, -0.1 * sw, 0], upperArm_R: [-1.6 + 0.25 * sw, 0, -0.4 - 0.45 * sw], forearm_R: [-0.5, 0, 0]}}]],
      {upperArm_L: [-0.55, 0, -0.05], forearm_L: [-1.5, 0, 0], hand_L: [0.2, 0, 0]});
  },
  selfie(t) {
    // a mirror selfie: the phone up in front of her, three poses in turn: a hand on her hip, a peace sign by her
    // face, then a turn to look back over her shoulder with a hand in her hair
    const lt = t - (MSTART.selfie ?? 0), c = (lt % 9) / 9, br = Math.sin(t * TAU / 4);
    const a = kf(c, [[0, 1], [0.28, 1], [0.36, 0], [0.97, 0], [1, 1]]), b = kf(c, [[0.28, 0], [0.36, 1], [0.62, 1], [0.7, 0]]), d = kf(c, [[0.62, 0], [0.7, 1], [0.95, 1], [1, 0]]);
    const p = mixPose(br, [
      [a, {r: {pelvis: [0, 0, 0.07], chest: [0, 0, -0.04], head: [0.1, 0, 0.12], upperArm_L: [0.2, 0, 0.5], forearm_L: [-1.65, 0, 0], hand_L: [0.35, 0, 0], thigh_R: [-0.15, 0, -0.06], shin_R: [0.35, 0, 0]}}],
      [b, {r: {pelvis: [0, 0, -0.06], head: [0.05, 0.1, -0.14], upperArm_L: [-1.25, 0, -0.28], forearm_L: [-2.2, 0, 0], hand_L: [0.1, 0, 0], thigh_L: [-0.15, 0, 0.05], shin_L: [0.35, 0, 0]}}],
      [d, {r: {chest: [0, 0.25, 0], neck: [0, 0.3, 0], head: [0.05, 0.45, 0], upperArm_L: [-2.3, 0, 0.45], forearm_L: [-2.0, 0, 0], thigh_R: [-0.12, 0, -0.04], shin_R: [0.3, 0, 0], foot_R: [0.3, 0, 0]}}]],
      {upperArm_R: [-1.2, 0, -0.08], forearm_R: [-1.3, 0, 0], hand_R: [0.3, 0, 0]});
    p.yaw = -0.4 * d; p.laugh = 0.35; return p;
  },
  nails(t) {
    // painting her toenails, sitting on the edge of the bath: one foot drawn up across the other knee, leaning over
    // it with the brush, then the other foot, then both legs out in front to admire them, toes wiggling
    const lt = t - (MSTART.nails ?? 0), br = Math.sin(t * TAU / 4.4), st = Math.sin(lt * TAU * 1.3);
    const R1 = kf(lt, [[0, 0], [0.8, 1], [6.4, 1], [7.0, 0]]), L1 = kf(lt, [[6.6, 0], [7.4, 1], [13.2, 1], [13.8, 0]]), ad = kf(lt, [[13.4, 0], [14.2, 1]]);
    const sit = {abdomen: [0.04, 0, 0], thigh_L: [-1.5, 0, 0.1], thigh_R: [-1.5, 0, -0.1], shin_L: [1.45, 0, 0], shin_R: [1.45, 0, 0]};
    const paint = (sd, m) => ({r: {abdomen: [0.25, 0, 0], chest: [0.3, 0.12 * m, 0], neck: [0.2, 0, 0], head: [0.45, 0.15 * m, 0],
      ['thigh_' + sd]: [-0.55, NAILY * m, -0.3 * m], ['shin_' + sd]: [0.75, 0, 0], ['foot_' + sd]: [0.15, 0, 0], ['thigh_' + (sd === 'R' ? 'L' : 'R')]: [0.1, 0, 0.12 * m],
      upperArm_R: [-0.95 + 0.04 * st, 0, 0.2 * m], forearm_R: [-0.75, 0, 0], hand_R: [0.25, 0, 0], upperArm_L: [-0.9, 0, -0.2 * m], forearm_L: [-0.8, 0, 0], hand_L: [0.2, 0, 0]}});
    return mixPose(br, [[R1, paint('R', 1)], [L1, paint('L', -1)],
      [ad, {r: {chest: [-0.1, 0, 0], head: [0.35, 0, 0], thigh_L: [0.25, 0, -0.05], thigh_R: [0.25, 0, 0.05], shin_L: [-1.25, 0, 0], shin_R: [-1.25, 0, 0], foot_L: [-0.4 + 0.25 * st, 0, 0], foot_R: [-0.4 - 0.25 * st, 0, 0],
        upperArm_L: [0.55, 0, 0.2], forearm_L: [-0.1, 0, 0], upperArm_R: [0.55, 0, -0.2], forearm_R: [-0.1, 0, 0]}}]], sit);
  },
  bathbubbles(t) { const p = MOTIONS.bubbles(t - (MSTART.bathbubbles ?? 0) + (MSTART.bubbles ?? 0)); return bathSeat(p); },
  bathbomb(t) {
    // a bath bomb: held up to look at, then dropped into the water; she watches it fizz and swirls the colour
    // through the water with her fingers, laughing
    const lt = t - (MSTART.bathbomb ?? 0), c = (lt % 11) / 11, sw = Math.sin(lt * 3.5);
    const show = kf(c, [[0, 1], [0.24, 1], [0.3, 0]]), drop = kf(c, [[0.24, 0], [0.3, 1], [0.42, 1], [0.48, 0]]), swirl = kf(c, [[0.44, 0], [0.52, 1], [0.95, 1], [1, 0]]);
    const p = mixPose(Math.sin(t * TAU / 4.5), [
      [show, {r: {head: [0.2, -0.1, 0], upperArm_R: [-1.15, 0, 0.25], forearm_R: [-1.5, 0, 0], hand_R: [0.1, 0, 0]}}],
      [drop, {r: {head: [0.45, 0, 0], upperArm_R: [-1.0, 0, -0.08], forearm_R: [-0.45, 0, 0], hand_R: [0.3, 0, 0]}}],
      [swirl, {r: {head: [0.45, 0.15 * sw, 0], upperArm_R: [-0.55 + 0.12 * sw, 0, -0.05 + 0.15 * Math.cos(lt * 3.5)], forearm_R: [-0.6, 0, 0], hand_R: [0.3, 0, 0]}}]],
      {upperArm_L: [-0.5, 0, 0.22], forearm_L: [-1.0, 0, 0]});
    p.laugh = 0.45 * swirl; return bathSeat(p);
  },
  bathboat(t) {
    // a wind-up boat: winding its key, setting it on the water at her feet, then watching it paddle about
    const lt = t - (MSTART.bathboat ?? 0), c = (lt % 14) / 14, wd = Math.sin(lt * 14);
    const wind = kf(c, [[0, 1], [0.4, 1], [0.46, 0]]), place = kf(c, [[0.4, 0], [0.46, 1], [0.58, 1], [0.64, 0]]), watch = kf(c, [[0.6, 0], [0.68, 1], [0.96, 1], [1, 0]]);
    const p = mixPose(Math.sin(t * TAU / 4.5), [
      [wind, {r: {head: [0.35, 0, 0], upperArm_L: [-0.9, 0, -0.12], forearm_L: [-1.45, 0, 0], hand_L: [0.1, 0, 0], upperArm_R: [-0.95, 0, 0.18], forearm_R: [-1.6 + 0.12 * wd, 0, 0], hand_R: [0.15 * wd, 0, 0]}}],
      [place, {r: {chest: [0.15, 0, 0], head: [0.4, 0, 0], upperArm_L: [-0.85, 0, 0.0], forearm_L: [-0.3, 0, 0], hand_L: [0.3, 0, 0], upperArm_R: [-0.5, 0, -0.22], forearm_R: [-1.0, 0, 0]}}],
      [watch, {r: {head: [0.3, 0.2 * Math.sin(lt * 0.8), 0], upperArm_L: [-0.5, 0, 0.22], forearm_L: [-1.0, 0, 0], upperArm_R: [-0.5, 0, -0.22], forearm_R: [-1.0, 0, 0]}}]]);
    p.laugh = 0.5 * watch; return bathSeat(p);
  },
  // dressing: each plays once, start to finish, as she puts the thing on or takes it off
  dtowelon(t) { return towelPose(dressP('dtowelon')); }, dtoweloff(t) { return towelPose(1 - dressP('dtoweloff')); },
  drobeon(t) { return robePose(dressP('drobeon')); }, drobeoff(t) { return robePose(1 - dressP('drobeoff')); },
  dturbanon(t) { return turbanPose(dressP('dturbanon'), t); }, dturbanoff(t) { return turbanPose(1 - dressP('dturbanoff'), t); },
  dmaskon(t) {
    const p = dressP('dmaskon'), sw = Math.sin(t * 9);
    return mixPose(Math.sin(t * TAU / 4), [
      [kf(p, [[0, 1], [0.5, 1], [0.6, 0]]), {r: {upperArm_L: [-0.6, 0, 0.15], forearm_L: [-1.5, 0, 0], hand_L: [0.2, 0, 0]}}],
      [kf(p, [[0, 0], [0.06, 1], [0.15, 1], [0.21, 0]]), {r: {head: [0.35, 0, 0], upperArm_R: [-0.62, 0, 0.0], forearm_R: [-1.6, 0, 0]}}],
      [kf(p, [[0.17, 0], [0.25, 1], [0.86, 1], [0.94, 0]]), {r: {head: [0.03, 0, 0], upperArm_R: [-1.38, 0, 0.42 + 0.07 * sw], forearm_R: [-2.3, 0, 0], hand_R: [0.15, 0, 0]}}],
      [kf(p, [[0.52, 0], [0.6, 1], [0.86, 1], [0.94, 0]]), {r: {upperArm_L: [-1.38, 0, -0.42 - 0.07 * sw], forearm_L: [-2.3, 0, 0], hand_L: [0.15, 0, 0]}}]]);
  },
  dmaskoff(t) {
    const p = dressP('dmaskoff'), up = s3((p - 0.18) / 0.55), lift = kf(p, [[0, 0], [0.15, 1], [0.76, 1], [0.86, 0]]), toss = kf(p, [[0.76, 0], [0.86, 1], [1, 0]]);
    return mixPose(Math.sin(t * TAU / 4), [
      [lift, {r: {head: [-0.05, 0, 0], upperArm_L: [-1.2 - 0.95 * up, 0, -0.38], forearm_L: [-2.45 + 0.5 * up, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-1.2 - 0.95 * up, 0, 0.38], forearm_R: [-2.45 + 0.5 * up, 0, 0], hand_R: [0.2, 0, 0]}}],
      [toss, {r: {upperArm_R: [-1.0, 0, -0.6], forearm_R: [-0.4, 0, 0], head: [0.1, -0.3, 0]}}]]);
  },
  twirl(t) {
    // a quick spin on the spot as a costume appears, arms rising and opening, landing in a pose
    const p = dressP('twirl'), sp = s3(p / 0.75), up = kf(p, [[0, 0], [0.25, 1], [0.7, 1], [0.9, 0.3], [1, 0]]);
    return {br: 0.5, yaw: Math.atan2(Math.sin(TAU * sp), Math.cos(TAU * sp)), air: 0.03 * Math.sin(Math.PI * Math.min(1, p / 0.75)), off: [0, 0, 0], r: {chest: [-0.05 * up, 0, 0], head: [-0.15 * up, 0, 0],
      thigh_R: [-0.2 * up, 0, -0.05], shin_R: [0.45 * up, 0, 0], foot_R: [0.4 * up, 0, 0],
      upperArm_L: [-1.6 * up, 0, 0.3 + 0.9 * up], forearm_L: [-0.3, 0, 0], upperArm_R: [-1.6 * up, 0, -0.3 - 0.9 * up], forearm_R: [-0.3, 0, 0]}, laugh: 0.6};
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
  snakepet(t) {
    // holding still for her pet snake: arms eased out from her sides to give it room, watching it climb, then
    // turning her head to it as it settles on her shoulder, a hand lifting to stroke it (slowly while it naps)
    const br = Math.sin(t * TAU / 4.8), pr = SNAKE.prog ?? 0, look = s3((pr - 0.55) / 0.35), st = s3((pr - 0.85) / 0.15), sw = Math.sin(t * (SNAKE.act === 'nap' ? 0.8 : 1.6)) * 0.06 * st;
    const taste = SNAKE.act === 'taste' ? 1 : 0;
    return {br, off: [0, 0, 0], laugh: 0.25 * st, r: {chest: [0.02 * br, 0, 0], neck: [0.25 * (1 - look), -0.2 * look, 0], head: [0.3 * (1 - look) - 0.05 * look - 0.06 * taste, -0.35 * look - 0.1 * taste * Math.sin(t * 0.9), -0.08 * look],
      upperArm_L: [-0.15 - 0.9 * st, 0, 0.5 - 0.75 * st], forearm_L: [-0.35 - 1.1 * st + sw, 0, 0], hand_L: [0.1, 0, 0], upperArm_R: [-0.1, 0, -0.55], forearm_R: [-0.3, 0, 0], hand_R: [0.1, 0, 0],
      thigh_L: [0, 0, 0.06], thigh_R: [0, 0, -0.06]}};
  },
  snakelook(t) {
    // face to face: its head held up in front of hers, she looks into its eyes, smiling, a hand under its neck
    const p = MOTIONS.snakepet(t), b = Math.sin(t * 0.7);
    Object.assign(p.r, {neck: [0.02, -0.04, 0], head: [0.06 + 0.03 * b, -0.08, 0.06 * b], upperArm_L: [-0.95, 0, -0.05], forearm_L: [-1.25, 0, 0], hand_L: [-0.3, 0, 0]}); p.laugh = 0.35; return p;
  },
  snakenuzzle(t) {
    // it rubs its head against her cheek; she leans her head into it, eyes half shut, giggling
    const p = MOTIONS.snakepet(t), g = Math.max(0, Math.sin(t * 2.3));
    Object.assign(p.r, {neck: [0.05, -0.15, -0.1], head: [0.05, -0.3, -0.22 - 0.04 * g]}); p.laugh = 0.45 + 0.4 * g; return p;
  },
  snakearm(t) {
    // her right arm held out in front, the snake sliding along it to her hand; she watches it come
    const p = MOTIONS.snakepet(t), b = Math.sin(t * 0.8);
    Object.assign(p.r, {upperArm_R: [-1.25, 0, -0.3], forearm_R: [-0.2, 0, 0], hand_R: [0.15, 0, 0], neck: [0.12, -0.25, 0], head: [0.18, -0.35 + 0.05 * b, 0]}); p.laugh = 0.3; return p;
  },
  snakehiss(t) {
    // it rears up in front of her and hisses: she leans back with a start, hands up, then laughs it off
    const lt = t - (MSTART.snakehiss ?? 0), sc = kf(lt, [[0, 0], [0.4, 1], [2.2, 1], [3.2, 0.35]]), p = MOTIONS.snakepet(t);
    Object.assign(p.r, {abdomen: [-0.06 * sc, 0, 0], chest: [-0.12 * sc, 0, 0], neck: [-0.1 * sc, 0, 0], head: [-0.06 * sc + 0.1, -0.05, 0],
      upperArm_L: [-0.7 * sc, 0, 0.3 - 0.2 * sc], forearm_L: [-1.6 * sc - 0.3, 0, 0], upperArm_R: [-0.7 * sc, 0, -0.3 + 0.2 * sc], forearm_R: [-1.6 * sc - 0.3, 0, 0]});
    p.laugh = kf(lt, [[0, 0], [2.4, 0], [3.2, 0.6]]); return p;
  },
  snakecharm(t) {
    // she leads it with her left hand, drawing slow loops in the air in front of her; it follows her fingers
    const p = MOTIONS.snakepet(t), w = t * 0.9, a = Math.sin(w), b = Math.sin(2 * w);
    Object.assign(p.r, {upperArm_L: [-1.05 + 0.2 * b, -0.15 + 0.45 * a, 0.1], forearm_L: [-0.55 - 0.15 * b, 0, 0], hand_L: [-0.35 + 0.15 * a, 0, 0.1 * b],
      neck: [0.1, 0.18 * a, 0], head: [0.08 - 0.05 * b, 0.22 * a, 0], chest: [0.03, 0.08 * a, 0]}); p.laugh = 0.3; return p;
  },
  snakepeek(t) {
    // peek-a-boo: she turns her head to look for it each time it pops out by her ear, and laughs
    const p = MOTIONS.snakepet(t), lt = (t - (MSTART.snakepeek ?? 0)) % 8, w = lt % 2, side = [0, 1, 0, -1][Math.floor(lt / 2)];
    const look = side * s3((w - 0.2) / 0.5) * s3((2 - w) / 0.4), seek = side === 0 ? Math.sin(t * 2.2) * 0.15 : 0;
    Object.assign(p.r, {neck: [0.02, 0.2 * look + seek * 0.5, 0], head: [0.02, 0.4 * look + seek, -0.05 * look]}); p.laugh = Math.abs(look) * 0.75; return p;
  },
  snakeboop(t) {
    // nose to nose: she leans in to touch her nose to its nose, then sits back smiling
    const p = MOTIONS.snakepet(t), lt = (t - (MSTART.snakeboop ?? 0)) % 4, b = kf(lt, [[0, 0], [1.2, 0], [1.8, 1], [2.4, 1], [3.1, 0]]);
    Object.assign(p.r, {abdomen: [0.04 * b, 0, 0], chest: [0.06 * b, -0.05, 0], neck: [0.1 * b, -0.08, 0], head: [0.06 + 0.08 * b, -0.12, 0.05 * b]}); p.laugh = 0.2 + 0.5 * kf(lt, [[1.8, 0], [2.3, 1], [3.4, 0.3]]); return p;
  },
  snakesway(t) {
    // swaying together, side to side, her arms out and loose
    const p = MOTIONS.snakepet(t), s1 = Math.sin((t - (MSTART.snakesway ?? 0)) * 1.3);
    Object.assign(p.r, {pelvis: [0, 0.05 * s1, 0.05 * s1], abdomen: [0, 0, -0.04 * s1], chest: [0.02, -0.05 * s1, -0.06 * s1], head: [0.05, 0.15 * s1, 0.08 * s1],
      upperArm_L: [-0.2, 0, 0.6 + 0.1 * s1], forearm_L: [-0.4, 0, 0], upperArm_R: [-0.2, 0, -0.6 + 0.1 * s1], forearm_R: [-0.4, 0, 0], thigh_L: [0, 0, 0.08 - 0.03 * s1], thigh_R: [0, 0, -0.08 - 0.03 * s1]});
    p.laugh = 0.4; return p;
  },
  snakeroam(t) {
    // standing still for it while it explores her: arms held a little out from her sides and legs a touch apart to
    // give it room, her head turning to follow it, giggling when it tickles
    const br = Math.sin(t * TAU / 4.8), ly = SNAKE.lkY ?? 0, lx = SNAKE.lkX ?? 0, g = Math.max(0, Math.sin(t * 1.7)) ** 2;
    return {br, off: [0, 0, 0], laugh: 0.3 + 0.35 * g, r: {chest: [0.02 * br, 0.12 * ly, 0], neck: [0.4 * lx, 0.42 * ly, 0], head: [0.5 * lx, 0.5 * ly, 0.04 * Math.sin(t * 0.8) + 0.05 * g],
      upperArm_L: [-0.12, 0, 0.6], forearm_L: [-0.3, 0, 0], hand_L: [0.1, 0, 0], upperArm_R: [-0.12, 0, -0.6], forearm_R: [-0.3, 0, 0], hand_R: [0.1, 0, 0],
      thigh_L: [0, 0, 0.11], thigh_R: [0, 0, -0.11]}};
  },
  snakehug(t) {
    // it hugs her, its coils tightening and easing; she laughs and hugs it back, arms round the coil at her waist
    const p = MOTIONS.snakepet(t), q = Math.sin(t * 1.4);
    Object.assign(p.r, {chest: [0.04 + 0.03 * q, 0, 0], upperArm_L: [-0.45, 0, -0.05], forearm_L: [-1.5, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-0.45, 0, 0.05], forearm_R: [-1.5, 0, 0], hand_R: [0.2, 0, 0],
      head: [0.15, -0.1, 0.05 * q]}); p.laugh = 0.55 + 0.25 * q; return p;
  },
  // ---- yoga poses (YOGA), each held with slow breathing
  ymountain(t) {
    // mountain pose: standing tall, palms together at her heart, then the arms sweep up overhead and back down
    const lt = t - (MSTART.ymountain ?? 0), p = yogaP('prayer', t); p.r = yogaSeq([['prayer', 5], ['armsup', 5]], lt, 1.6); p.r.chest[0] -= 0.025 * Math.sin(t * TAU / 6.5); return p;
  },
  ytree(t) { return yogaP('tree', t); },
  ywarrior1(t) { return yogaP('warrior1', t); },
  ywarrior2(t) { return yogaP('warrior2', t); },
  ychair(t) { return yogaP('chair', t); },
  yfold(t) { return yogaP('fold', t); },
  ydog(t) { return yogaP('dog', t); },
  yplank(t) { return yogaP('plank', t); },
  ycobra(t) { return yogaP('cobra', t); },
  ychild(t) { return yogaP('child', t); },
  ylotus(t) { const p = yogaP('lotus', t); p.r.head[1] = 0; return p; },
  ycatcow(t) {
    // cat and cow on hands and knees: breathing in, the belly drops and the head lifts; breathing out, the back
    // rounds up and the head drops
    const lt = t - (MSTART.ycatcow ?? 0), w = Math.sin(lt * TAU / 6), p = yogaP('table', t);
    p.r.abdomen = [0.28 * w, 0, 0]; p.r.chest = [0.3 * w, 0, 0]; p.r.neck = [0.25 * w, 0, 0]; p.r.head = [-0.2 + 0.35 * w, 0, 0]; p.r.pelvis[0] -= 0.12 * w; p.br = 1.4 * w; return p;
  },
  yflow(t) {
    // a sun salutation: prayer, arms up, fold, plank, cobra, downward dog, fold, arms up, back to prayer
    const lt = t - (MSTART.yflow ?? 0), p = yogaP('prayer', t);
    p.r = yogaSeq([['prayer', 4], ['armsup', 4], ['fold', 4.5], ['plank', 4], ['cobra', 4.5], ['dog', 5], ['fold', 4], ['armsup', 4]], lt, 1.8); return p;
  },
};
// ---- dances and more fitness moves. flat() keeps a foot level on the floor: its pitch cancels the pelvis, thigh and knee above it.
const s3 = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const flat = (pv, th, sh) => -(pv + th + sh);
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
const ROOT = {x: 0, z: 0, yaw: 0}, ACT = {q: [], cur: null, yaw: 0, fy: 0, at: null, seatK: 0, seatY: 0}, LOCO = {px: 0, pz: 0, v: 0, ph: {walk: 0, run: 0}};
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
// the same two-bone solve for an arm: the hand to a point, the elbow bending the way the pose already bends it
const _ak = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function armIK(sd, tx, ty, tz) {
  const T = TGT['upperArm_' + sd], K = TGT['forearm_' + sd], F = TGT['hand_' + sd];
  const [tg, D, pole, nk, a, b] = _ak;
  tg.set(tx, ty, tz);
  const L1 = K.p.distanceTo(T.p), L2 = F.p.distanceTo(K.p);
  D.copy(tg).sub(T.p); let dist = D.length(); if (dist < 1e-6) return;
  D.divideScalar(dist); dist = Math.min((L1 + L2) * 0.999, Math.max(Math.abs(L1 - L2) + 1e-4, dist));
  tg.copy(T.p).addScaledVector(D, dist);
  pole.copy(K.p).sub(T.p); pole.addScaledVector(D, -pole.dot(D));
  if (pole.lengthSq() < 1e-8) { pole.set(0, -1, -0.4); pole.addScaledVector(D, -pole.dot(D)); }
  if (pole.lengthSq() < 1e-10) return;
  pole.normalize();
  const ca = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist))), sa = Math.sqrt(1 - ca * ca);
  nk.copy(T.p).addScaledVector(D, L1 * ca).addScaledVector(pole, L1 * sa);
  _iq.setFromUnitVectors(a.copy(K.p).sub(T.p).normalize(), b.copy(nk).sub(T.p).normalize());
  T.q.premultiply(_iq);
  a.copy(F.p).sub(K.p).applyQuaternion(_iq).normalize(); b.copy(tg).sub(nk).normalize();
  _iq2.setFromUnitVectors(a, b).multiply(_iq);
  K.q.premultiply(_iq2); F.q.premultiply(_iq2); K.p.copy(nk); F.p.copy(tg);
}
// The pole is solid. Each part of her is a capsule (a bone with the body's radius round it). The torso and head
// can't pass into the pole: the whole body is moved off it. A thigh, shin or arm that would cut into it is turned
// at its joint just far enough to lie against it, so a leg wraps round the pole instead of through it.
const _cA = new THREE.Vector3(), _cB = new THREE.Vector3(), _cC = new THREE.Vector3(), _cD = new THREE.Vector3(), _cq = new THREE.Quaternion();
const POLE_R = 0.0225;
function segHit(a, b, px, pz, rad) {
  // the closest point of segment a-b to the pole's vertical axis, measured across the floor
  const ux = b.x - a.x, uz = b.z - a.z, L2 = ux * ux + uz * uz;
  const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((px - a.x) * ux + (pz - a.z) * uz) / L2)) : 0;
  _cC.copy(a).lerp(b, t);
  let nx = _cC.x - px, nz = _cC.z - pz; const d = Math.hypot(nx, nz), pen = rad + POLE_R - d;
  if (pen <= 0) return 0;
  if (d > 1e-6) { nx /= d; nz /= d; } else { nx = 1; nz = 0; }
  _cD.set(nx * pen, 0, nz * pen); return pen;
}
function turnChain(names, piv, from, to) {
  _cA.copy(from).sub(piv); _cB.copy(to).sub(piv); if (_cA.lengthSq() < 1e-8 || _cB.lengthSq() < 1e-8) return;
  _cq.setFromUnitVectors(_cA.normalize(), _cB.normalize());
  const P = piv.clone();
  for (const n of names) { const T = TGT[n]; T.p.sub(P).applyQuaternion(_cq).add(P); T.q.premultiply(_cq); }
}
function poleCollide(yaw, arms) {
  const u = SK.pelvis.u, cy = Math.cos(yaw), sy = Math.sin(yaw), ex = POLE.x - ROOT.x, ez = POLE.z - ROOT.z;
  const px = ex * cy - ez * sy, pz = ex * sy + ez * cy;
  if (Math.hypot(px - TGT.pelvis.p.x, pz - TGT.pelvis.p.z) > 1.4 * u) return;
  if (!arms) {
    // the torso: hips, waist, chest, the bust in front of the chest, neck and head
    const top = _lp.set(0, 0.2 * u, 0).applyQuaternion(TGT.head.q).add(TGT.head.p).clone();
    const fw = new THREE.Vector3(0, 0, 1).applyQuaternion(_iq.copy(TGT.chest.q).multiply(RQi.chest)), up = new THREE.Vector3(0, 1, 0).applyQuaternion(_iq);
    const bust = TGT.chest.p.clone().addScaledVector(fw, 0.075 * u).addScaledVector(up, -0.06 * u);
    const segs = [[TGT.pelvis.p, TGT.abdomen.p, 0.13], [TGT.abdomen.p, TGT.chest.p, 0.11], [TGT.chest.p, TGT.neck.p, 0.12], [bust, bust, 0.105], [TGT.neck.p, TGT.head.p, 0.055], [TGT.head.p, top, 0.095]];
    for (let it = 0; it < 2; it++) {
      let best = 0, bx = 0, bz = 0;
      for (const [a, b, r] of segs) { const pen = segHit(a, b, px, pz, r * u); if (pen > best) { best = pen; bx = _cD.x; bz = _cD.z; } }
      if (best <= 0) break;
      for (const n of A.MAIN_BONES) { TGT[n].p.x += bx; TGT[n].p.z += bz; }
      bust.x += bx; bust.z += bz; top.x += bx; top.z += bz;
    }
  }
  // the limbs, upper part then lower part, a couple of passes so a turned thigh's shin is checked again
  const legs = [['thigh_L', 'shin_L', ['thigh_L', 'shin_L', 'foot_L'], 0.085], ['shin_L', 'foot_L', ['shin_L', 'foot_L'], 0.055],
    ['thigh_R', 'shin_R', ['thigh_R', 'shin_R', 'foot_R'], 0.085], ['shin_R', 'foot_R', ['shin_R', 'foot_R'], 0.055]];
  const armS = [['upperArm_L', 'forearm_L', ['upperArm_L', 'forearm_L', 'hand_L'], 0.05], ['forearm_L', 'hand_L', ['forearm_L', 'hand_L'], 0.04],
    ['upperArm_R', 'forearm_R', ['upperArm_R', 'forearm_R', 'hand_R'], 0.05], ['forearm_R', 'hand_R', ['forearm_R', 'hand_R'], 0.04]];
  const list = arms ? armS.filter(l => !arms.includes(l[0].slice(-1))) : legs;
  for (let it = 0; it < 2; it++) for (const [a, b, chain, r] of list) {
    const pen = segHit(TGT[a].p, TGT[b].p, px, pz, r * u); if (pen <= 0) continue;
    const from = _cC.clone(), to = _cC.clone().add(_cD);
    turnChain(chain, TGT[a].p, from, to);
  }
}
// arm wrestling: her right hand keeps hold of her friend's, wherever the struggle takes the two of them: each
// frame the gap between the hands (in the world) is folded into an offset her arm reaches by (the two-bone solve)
const ARMC = {c: new THREE.Vector3()};
function armClasp(yaw, dt) {
  const C = KISS.C, w = Math.min(1, W.armwrestle ?? 0);
  if (!C.bones?.hand_R || !bonesObj.hand_R || w < 0.3) { ARMC.c.set(0, 0, 0); return; }
  const fh = C.bones.hand_R.getWorldPosition(_cA), mh = bonesObj.hand_R.getWorldPosition(_cB);
  let dx = ROOT.x - C.x, dz = ROOT.z - C.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  const ex = fh.x + dx * 0.07 - mh.x, ey = fh.y - mh.y, ez = fh.z + dz * 0.07 - mh.z, cy = Math.cos(yaw), sy = Math.sin(yaw), k = Math.min(1, dt * 8);
  ARMC.c.x += (ex * cy - ez * sy) * k; ARMC.c.y += ey * k; ARMC.c.z += (ex * sy + ez * cy) * k; ARMC.c.clampLength(0, 0.45);
  const H = TGT.hand_R.p; armIK('R', H.x + ARMC.c.x * w, H.y + ARMC.c.y * w, H.z + ARMC.c.z * w);
}
// hands that hold the pole: each one carried sideways onto it at the height the move holds it, the wrist set just
// short of it so the palm wraps round the chrome
function poleGrip(gL, gR, yaw) {
  const u = SK.pelvis.u, cy = Math.cos(yaw), sy = Math.sin(yaw), ex = POLE.x - ROOT.x, ez = POLE.z - ROOT.z;
  const px = ex * cy - ez * sy, pz = ex * sy + ez * cy;
  for (const [sd, g] of [['L', gL], ['R', gR]]) {
    if (g < 0.01) continue;
    const S = TGT['upperArm_' + sd].p, H = TGT['hand_' + sd].p;
    let dx = px - S.x, dz = pz - S.z; const dh = Math.hypot(dx, dz) || 1; dx /= dh; dz /= dh;
    const wx = px - dx * 0.075 * u, wz = pz - dz * 0.075 * u;
    armIK(sd, H.x + (wx - H.x) * g, H.y, H.z + (wz - H.z) * g);
  }
}
const _lq = new THREE.Quaternion(), _lq2 = new THREE.Quaternion(), _lp = new THREE.Vector3(), _X = new THREE.Vector3(1, 0, 0), _Z = new THREE.Vector3(0, 0, 1);
// the body's surface round each joint, and half way along each bone, as a radius (in body units): enough to find
// what touches the floor first when she sits, lies or rolls
const BODYR = {pelvis: 0.13, abdomen: 0.11, chest: 0.12, neck: 0.05, head: 0.095, upperArm: 0.05, forearm: 0.04, hand: 0.03, thigh: 0.09, shin: 0.055, foot: 0.04};
let KIDS = null;
function restOnFloor(air) {
  const u = SK.pelvis.u; let low = Infinity;
  KIDS ??= (() => { const k = {}; for (const n of A.MAIN_BONES) { const p = A.PARENT[n]; if (p) (k[p] ??= []).push(n); } return k; })();
  for (const n of A.MAIN_BONES) {
    const T = TGT[n], r = (BODYR[A.typeOf(n)] ?? BODYR[n.replace(/_[LR]$/, '')] ?? 0.05) * u;
    low = Math.min(low, T.p.y - r);
    for (const c of KIDS[n] || []) { const C = TGT[c]; if (n === 'chest' && c.startsWith('upperArm')) continue; low = Math.min(low, (T.p.y + C.p.y) / 2 - r * 0.9); }
  }
  // the top of the head, and the hands' and feet's far ends
  _lp.set(0, 0.2 * u, 0).applyQuaternion(TGT.head.q).add(TGT.head.p); low = Math.min(low, _lp.y - 0.09 * u);
  for (const sd of FEET) { if (act['foot_' + sd]) low = Math.min(low, footLow(sd)); _lp.set(0, -0.08 * u, 0).applyQuaternion(TGT['hand_' + sd].q).add(TGT['hand_' + sd].p); low = Math.min(low, _lp.y - 0.02 * u); }
  if (!isFinite(low)) return;
  for (const n of A.MAIN_BONES) TGT[n].p.y -= low - air * u;
  for (const sd of FEET) { PLANT[sd].lock = null; PLANT[sd].k = 0; PLANT[sd].last = null; }
}
function plantFeet(dt, air, yaw = 0) {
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
  // (a foot swinging through near the floor is not standing: it must not pull the body down onto it)
  let both = on.length === 2 ? 1 - s3(((hi - lo) - 0.025 * u) / (0.045 * u)) : 0;
  if (both > 0) { const up = h[on[0]] > h[on[1]] ? on[0] : on[1]; both *= 1 - s3(((PLANT[up].fv ?? 0) - 0.3 * u) / (0.5 * u)); }
  let shift = lo + both * (hi - lo) - air * u;
  // in a run she can't come down faster than she falls: between footfalls (both feet off the floor) and on landing
  // the body drops under gravity rather than snapping onto whichever foot is lowest
  { const g = LOCO.stg, running = g && (W.run ?? 0) > 0.2 && on.length === 2 && ACT.seatK < 0.05;
    if (running && PLANT.shP !== undefined && shift > PLANT.shP) { PLANT.vf = (PLANT.vf ?? 0) + 9.8 * G.grav * dt * u; shift = Math.min(shift, PLANT.shP + PLANT.vf * dt); }
    else PLANT.vf = 0;
    PLANT.shP = shift; }
  // walking or running, the body's height follows the feet smoothly: a foot landing or lifting changes which foot she stands on
  // and by how much, and taken at once that is a 1-2 cm jolt at every step. The feet below still reach the floor.
  const gaitW = (W.walk ?? 0) + (W.run ?? 0) > 0.3 && !(ACT.seatK > 0.001) && air <= 0.01;
  if (gaitW && PLANT.sf !== undefined) { PLANT.sf += (shift - PLANT.sf) * Math.min(1, dt * 12); shift = PLANT.sf; } else PLANT.sf = shift;
  const seat = ACT.seatK > 0.001 ? ACT.seatK : 0;
  if (seat) shift += ((TGT.pelvis.p.y - 0.12 * u - ACT.seatY) - shift) * seat;
  for (const n of A.MAIN_BONES) TGT[n].p.y -= shift;
  // in a walk or run the pin takes hold at once as the foot lands (it lands at rest), otherwise it eases in
  const k = Math.min(1, dt * ((W.walk ?? 0) + (W.run ?? 0) > 0.3 ? 30 : 10)), want = {};
  // how fast she is turning: while she turns, a planted foot pivots and scuffs round with her rather than holding
  // the leg twisted out to the side (which would make the body sink to reach it)
  if (dt > 0) { let dy = yaw - (PLANT.yaw0 ?? yaw); dy -= Math.round(dy / TAU) * TAU; PLANT.yaw0 = yaw; PLANT.yr = (PLANT.yr ?? 0) + (Math.abs(dy) / dt - (PLANT.yr ?? 0)) * Math.min(1, dt * 8); }
  if (TGT.thigh_L && TGT.shin_L && TGT.foot_L) LOCO.L = TGT.thigh_L.p.distanceTo(TGT.shin_L.p) + TGT.shin_L.p.distanceTo(TGT.foot_L.p);
  for (const sd of on) {
    const F = TGT['foot_' + sd], st = PLANT[sd], ht = h[sd] - shift;
    const contact = air > 0.01 ? 0 : seat > 0.5 ? 1 - s3((ht - 0.03 * u) / (0.09 * u)) : 1 - s3((ht - 0.006 * u) / (0.05 * u));
    // pinned while standing; let go when the move lifts the foot or carries it well away. The pin is kept on the
    // floor (world space), not on her body, so while she walks the standing foot stays put and the body travels
    // over it instead of the foot sliding along with her.
    const ax = F.p.x, az = F.p.z, cy = Math.cos(yaw), sy = Math.sin(yaw);
    const wx = ax * cy + az * sy + ROOT.x, wz = -ax * sy + az * cy + ROOT.z;
    // a new pin starts where the foot is shown now (not where the move would put it), so it never pops
    // it only takes hold once the foot has come to rest over the floor: a foot still swinging through at floor
    // height glides on instead of being caught and skated
    const fv = st.pw && dt > 0 ? Math.hypot(wx - st.pw[0], wz - st.pw[1]) / dt : 0; st.pw = [wx, wz];
    st.fv = (st.fv ?? 0) + (fv - (st.fv ?? 0)) * Math.min(1, dt * (fv < (st.fv ?? 0) ? 45 : 20)); // settles fast as the foot comes to rest
    const gate = LOCO.stg ? LOCO.stg[sd === 'L' ? 0 : 1] : 1;
    if (st.lock && gate < 0.25) st.lock = null;
    const gait = LOCO.stg && (W.walk ?? 0) + (W.run ?? 0) > 0.3; // the gait itself says when a foot is down
    if (contact > 0.85 && !st.lock && (st.fv < 0.7 * u || gait) && gate > 0.5) st.lock = st.last && st.k > 0.01 ? [st.last[0] + (wx - st.last[0]) * (1 - st.k), st.last[1] + (wz - st.last[1]) * (1 - st.k)] : [wx, wz];
    if (st.lock && contact < 0.4) st.lock = null;
    if (st.lock) {
      // a foot the move carries away is dragged along smoothly (a small shuffle), never snapped
      const ex = wx - st.lock[0], ez = wz - st.lock[1], dd = Math.hypot(ex, ez), lim = 0.16 * u / (1 + 2 * Math.min(3, PLANT.yr ?? 0));
      // while walking or running a foot the gait carries off the floor is a step, not a shuffle: let it go
      // in a gait a pin left far behind (the step is only blending in) lets go rather than stretching the leg
      if (gait && dd > 1.1 * lim) st.lock = null;
      else if (dd > lim) { const f = Math.min(1, dt * 8) * (dd - lim) / dd; st.lock[0] += ex * f; st.lock[1] += ez * f; }
    }
    st.k += ((st.lock ? 1 : 0) - st.k) * (st.lock ? k : Math.min(1, dt * 6));
    // while the foot is free its old pin follows it, so the fade-out never drags it back toward the last footstep
    // and the next pin starts where the foot really lands
    if (st.lock) st.last = st.lock; else if (st.k < 0.01) st.last = null; else if (st.last) { const f = Math.min(1, dt * 10); st.last = [st.last[0] + (wx - st.last[0]) * f, st.last[1] + (wz - st.last[1]) * f]; }
    let px = 0, pz = 0;
    if (st.last) {
      const ex = st.last[0] - ROOT.x, ez = st.last[1] - ROOT.z, lx = ex * cy - ez * sy, lz = ex * sy + ez * cy;
      px = (lx - ax) * st.k; pz = (lz - az) * st.k;
    }
    // onto the floor: never below it, and a standing foot reaches down to it
    const sw = st.lock ? 1 : 1 - s3((st.fv - 0.5 * u) / (0.9 * u));
    let dy = ht < 0 ? -ht : -ht * contact * sw;
    // a foot swinging through in a walk or run clears the floor, even while the step is only blending in
    if (LOCO.stg && (W.walk ?? 0) + (W.run ?? 0) > 0.05 && gate < 0.5 && !st.lock) dy = Math.max(dy, 0.015 * u - ht);
    // and a foot leaving the floor peels away from it over a few frames instead of popping up (never below the floor)
    if (gaitW && st.dyS !== undefined) { st.dyS += (dy - st.dyS) * Math.min(1, dt * 18); dy = Math.max(st.dyS, -ht); } else st.dyS = dy;
    want[sd] = [F.p.x + px, F.p.y + dy, F.p.z + pz];
  }
  // a planted foot a straight leg can't reach: the knees soften (the body sinks) just enough, as a person's would
  let sink = 0;
  for (const sd of on) {
    const T = TGT['thigh_' + sd], Kb = TGT['shin_' + sd], F = TGT['foot_' + sd], w = want[sd];
    const R = (Kb.p.distanceTo(T.p) + F.p.distanceTo(Kb.p)) * 0.996, hx = w[0] - T.p.x, hz = w[2] - T.p.z, hd2 = hx * hx + hz * hz, vd = T.p.y - w[1];
    if (hd2 < R * R) sink = Math.max(sink, vd - Math.sqrt(R * R - hd2));
  }
  sink = seat > 0.5 ? 0 : Math.min(sink, 0.12 * u);
  // the body may drop at once (a foot has to reach the floor), but it rises back smoothly, the knees taking up the
  // difference: no hop when the back foot leaves the floor or a foot lets go
  const D = shift + sink;
  let X = 0;
  if (seat) PLANT.D = D;
  else if (gaitW && PLANT.D !== undefined) { PLANT.D += (D - PLANT.D) * Math.min(1, dt * (D >= PLANT.D ? 22 : 8)); X = Math.max(-0.03 * u, Math.min(0.08 * u, PLANT.D - D)); }
  else if (air <= 0.01) { PLANT.D = PLANT.D === undefined || D >= PLANT.D ? D : PLANT.D + (D - PLANT.D) * Math.min(1, dt * 8); X = Math.min(0.08 * u, PLANT.D - D); }
  else { X = (PLANT.X ?? 0) * Math.max(0, 1 - dt * 15); PLANT.D = D + X; } // in the air: what was held lets go quickly but smoothly
  PLANT.X = X; sink += X;
  if (sink !== 0) for (const n of A.MAIN_BONES) TGT[n].p.y -= sink;
  for (const sd of on) {
    const F = TGT['foot_' + sd], w = want[sd], dx = w[0] - F.p.x, dy = w[1] - F.p.y, dz = w[2] - F.p.z;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1e-5) legIK(sd, dx, dy, dz);
  }
}
// dances are danced on the floor, even with Float in air on
const NOFLOAT = new Set(['ualmost', 'ukissawake', 'uthumb', 'ujaw', 'uhairkiss', 'ufallasleep', 'ustay', 'uonemore', 'ueyelids', 'ucheekdance', 'uwindow', 'uceiling', 'umassage', 'umassage2', 'unose', 'uhandkiss', 'uslowkiss', 'usleepyhug', 'usqueeze', 'ucoat', 'uspoon', 'ulapcurl', 'uchest', 'ublanket', 'uhairplay', 'utangle', 'uwakecuddle', 'ucheek', 'ufixhair', 'utease', 'uflutter', 'ubighug', 'uname', 'upinky', 'usway', 'ureadto', 'upillowtalk', 'ucoffee', 'umirror2', 'umovie', 'usocks', 'uwrestle', 'umoon', 'uwallwh', 'utowel', 'ulotion2', 'ushare', 'ushoulders', 'utug', 'uphoto', 'ueskimo', 'uhands', 'uhairtuck', 'ubrow', 'ucount', 'ujump', 'uconfess', 'unote', 'utray', 'uhairbrush', 'ufort', 'urain', 'utuckin', 'uedge', 'upiggy', 'udip', 'uspot', 'uclubwh', 'ulast', 'ulap', 'ustars', 'udoze', 'uwake', 'ubedlie', 'ubedmorning', 'ubednight', 'usofa', 'lietogether', 'tvwatch', 'movienight', 'piggy', 'piggyoff', 'backrub', 'seiza', 'armwrestle', 'bedchat', 'sleepover', 'edgekiss', 'sitkiss', 'tickle', 'whisper', 'hairplay', 'slowdance', 'hugselfie', 'splashwar', 'pushin', 'swimfree', 'swimbreast', 'swimback', 'tread', 'floatback', 'splashplay', 'wallhang', 'pooledge', 'ladderout', 'dive', 'boarddive', 'cannonball', 'pencil', 'racewin', 'sunback', 'sunfront', 'mirrorball', 'neonpose', 'fanself', 'stagehype', 'twerk', 'bodyroll', 'hipsway', 'stepclap', 'singalong', 'shuffle', 'ravejump', 'shimmy', 'slowwine', 'salsa', 'droplow', 'vogue', 'toast', 'djdeck', 'barlean']);
const FLT = {k: G.float ? 1 : 0, h: 0.4, y: 0, p: [0, 0, 0], v: [0, 0, 0], a: [0, 0, 0], al: [0, 0, 0]};
const MSTART = {};
function computePose(dt) {
  for (const n of A.MAIN_BONES) { PREV[n].p.copy(TGT[n].p); PREV[n].q.copy(TGT[n].q); }
  lastDt = dt;
  const want = placing ? 'still' : G.motion, loco = want === 'walk' || want === 'run' || (W.walk ?? 0) + (W.run ?? 0) > 0.05, rate = placing ? 1 : Math.min(1, dt * (loco ? 5 : 2.5));
  for (const m in W) W[m] += ((m === want ? 1 : 0) - W[m]) * rate;
  for (const n of A.MAIN_BONES) ACC[n].fill(0);
  const off = [0, 0, 0];
  if (dt > 0) {
    // (she was moved after last frame's pose, by last frame's time step: divide by that one, or the speed flickers)
    const v = Math.hypot(ROOT.x - LOCO.px, ROOT.z - LOCO.pz) / (LOCO.pdt || dt), u = SK.pelvis.u; LOCO.px = ROOT.x; LOCO.pz = ROOT.z; LOCO.pdt = dt;
    const v0 = LOCO.v; LOCO.v += (Math.min(v, 6 * u) - LOCO.v) * Math.min(1, dt * 8);
    LOCO.acc = (LOCO.acc ?? 0) + ((dt > 0 ? (LOCO.v - v0) / dt : 0) - (LOCO.acc ?? 0)) * Math.min(1, dt * 4);
    // cadence rises with speed; the stride is then exactly what that speed needs at that cadence
    LOCO.vg = (LOCO.vg ?? 0) + (LOCO.v - (LOCO.vg ?? 0)) * Math.min(1, dt * 3);
    // while the walk is still blending in it only moves the feet part of the way, so its stride is worked out for the
    // speed it alone would need: blended, the standing foot then travels back at exactly her speed and never skates
    const L = LOCO.L || 0.76 * u, vv = LOCO.vg / u, Wl = Math.max(0.55, (W.walk ?? 0) + (W.run ?? 0)), gw = Math.min(LOCO.v / Wl, 2.4 * u);
    let rate = LOCO.turn ? 0.8 : 1, A = LOCO.turn ? 0.1 : 0.06;
    if (gw / u > 0.05) { rate = Math.max(0.5, Math.min(1.4, 0.55 + 0.5 * vv)); A = 0.3 * gw / (rate * L); if (A > 0.46) { A = 0.46; rate = 0.3 * gw / (A * L); } if (A < 0.06) { A = 0.06; rate = 0.3 * gw / (A * L); } }
    // a walk from standing starts with one foot under her and the other stepping off (not mid-stride, which would
    // drag a foot along the floor); a run taken up from the walk carries on with the same foot forward
    // the walk and the run share one stride clock: each foot's time on the floor in one maps onto its time on the
    // floor in the other, so blending between them (speeding up, or slowing from a run to a stop) never has one gait
    // standing on a foot the other is swinging
    const fr_ = x => x - Math.floor(x), w2r = f => f < 0.6 ? f / 0.6 * 0.36 : 0.36 + (f - 0.6) / 0.4 * 0.64, r2w = f => f < 0.36 ? f / 0.36 * 0.6 : 0.6 + (f - 0.36) / 0.64 * 0.4;
    if (want === 'walk' && !LOCO.wOn) { LOCO.wOn = true; if ((W.walk ?? 0) < 0.2) LOCO.ph.walk = Math.floor(LOCO.ph.walk) + ((W.run ?? 0) > 0.1 ? r2w(fr_(LOCO.ph.run)) : 0.3); }
    if (want !== 'walk' && (W.walk ?? 0) < 0.02) LOCO.wOn = false;
    if (want === 'run' && !LOCO.rOn) { LOCO.rOn = true; if ((W.run ?? 0) < 0.2) LOCO.ph.run = Math.floor(LOCO.ph.run) + ((W.walk ?? 0) > 0.1 ? w2r(fr_(LOCO.ph.walk)) : 0.18); }
    if (want !== 'run' && (W.run ?? 0) < 0.02) LOCO.rOn = false;
    LOCO.A = A; LOCO.ph.walk += dt * rate;
    // running: about 165 steps a minute, a little quicker the faster she goes; the stride matches the speed exactly
    let rr = 1.25, Ar = 0.2;
    const gr = Math.min(LOCO.v / Wl, 6 * u);
    if (gr / u > 0.3) { rr = Math.max(1.2, Math.min(1.6, 1.2 + 0.08 * vv)); Ar = 0.18 * gr / (rr * L); if (Ar > 0.55) { Ar = 0.55; rr = 0.18 * gr / (Ar * L); } }
    LOCO.Ar = Ar; LOCO.rr = rr; LOCO.ph.run += dt * rr;
    // while one gait fades out it follows the clock of the one taking over
    if (want === 'walk' && (W.run ?? 0) > 0.01) LOCO.ph.run = Math.floor(LOCO.ph.run) + w2r(fr_(LOCO.ph.walk));
    if (want === 'run' && (W.walk ?? 0) > 0.01) LOCO.ph.walk = Math.floor(LOCO.ph.walk) + r2w(fr_(LOCO.ph.run));
  }
  let br = 0, air = 0, rootYaw = 0, gnd = null, gndW = 0, tilt = 0, roll = 0, flrW = 0, lau = 0, pou = 0, ywn = 0, gpL = 0, gpR = 0, stL = 0, stR = 0, stW = 0, wSum = 0, swW = 0, swY = 0;
  MREF.b = ACT.fy; MREF.h0 = RP.pelvis ? RP.pelvis.y / SK.pelvis.u : 0.95;
  for (const m in MOTIONS) {
    if (W[m] < 1e-3) continue;
    const p = sampleMotion(m, LOCO.ph[m] ?? time); if (!p) continue;
    const w = W[m];
    for (const n in p.r) { const r = p.r[n], acc = ACC[n]; acc[0] += r[0] * w; acc[1] += r[1] * w; acc[2] += r[2] * w; }
    if (p.off) for (let k = 0; k < 3; k++) off[k] += p.off[k] * w * SK.pelvis.u;
    br += p.br * w; air += (p.air || 0) * w; rootYaw += (p.yaw || 0) * w;
    if (p.gnd && w > gndW) { gnd = p.gnd; gndW = w; }
    if (p.grip) { gpL += p.grip[0] * w; gpR += p.grip[1] * w; }
    wSum += w; if (p.st) { stL += p.st[0] * w; stR += p.st[1] * w; stW += w; }
    if (p.sw !== undefined) { const k = (p.swk ?? 1) * w; swW += k; swY += (p.sw - (p.swAbs ? ACT.fy / SK.pelvis.u : 0)) * k; }
    tilt += (p.tilt || 0) * w; roll += (p.roll || 0) * w; if (p.flr) flrW += w; lau += (p.laugh || 0) * w; pou += (p.pout || 0) * w; ywn += (p.yawn || 0) * w;
  }
  if (PIGGY.k > 1e-3) { const k = PIGGY.k; for (const n in PIGA) { const a = ACC[n], r = PIGA[n]; for (let i = 0; i < 3; i++) a[i] += (r[i] * wSum - a[i]) * k; } ACC.abdomen[0] += 0.14 * k * wSum; ACC.chest[0] += 0.06 * k * wSum; ACC.head[0] -= 0.1 * k * wSum; }
  // her face: the laugh shape eased in and out (it lingers a moment as a smile)
  U.uLaugh.value += (Math.min(1, lau) - U.uLaugh.value) * Math.min(1, dt * (lau > U.uLaugh.value ? 6 : 2.5));
  U.uPout.value += (Math.min(1, pou) - U.uPout.value) * Math.min(1, dt * 7); U.uYawn.value += (Math.min(1, ywn) - U.uYawn.value) * Math.min(1, dt * 4);
  // being alive: a person never holds quite still. Small slow, never-repeating drifts of the head, neck and chest,
  // the weight easing from one hip to the other, the shoulders settling with each breath; less when she is walking
  // or lying down, where the motion itself carries her.
  if (!placing) {
    const t = time, lv = Math.max(0, 1 - (W.walk ?? 0) - (W.run ?? 0) - (W.jump ?? 0) - gndW - flrW), n1 = Math.sin(t * 0.37) + 0.6 * Math.sin(t * 0.91 + 1.7), n2 = Math.sin(t * 0.29 + 2.3) + 0.5 * Math.sin(t * 0.77 + 0.4), n3 = Math.sin(t * 0.21 + 4.1) + 0.4 * Math.sin(t * 0.63 + 2.9);
    if (lv > 0.02) {
      ACC.head[0] += 0.025 * n1 * lv; ACC.head[1] += 0.045 * n2 * lv; ACC.head[2] += 0.02 * n3 * lv; ACC.neck[1] += 0.015 * n2 * lv;
      ACC.chest[1] += 0.015 * n3 * lv; ACC.chest[2] += 0.01 * n1 * lv; ACC.pelvis[2] += 0.025 * n3 * lv; ACC.abdomen[2] -= 0.015 * n3 * lv;
      ACC.thigh_L[2] += 0.012 * n3 * lv; ACC.thigh_R[2] += 0.012 * n3 * lv; ACC.shin_L[0] += 0.03 * Math.max(0, -n3) * lv; ACC.shin_R[0] += 0.03 * Math.max(0, n3) * lv;
      for (const sd of FEET) { const m = sd === 'L' ? 1 : -1; ACC['upperArm_' + sd][2] += m * 0.012 * (1 + n1) * lv; ACC['forearm_' + sd][0] -= 0.03 * (1 + Math.sin(t * 0.43 + m)) * lv; }
    }
  }
  if (dt > 0 && !placing) followThrough(Math.min(dt, 0.05));
  // float: ease in and out over about a second; legs hang relaxed with the toes pointed
  FLT.k += ((G.float && !placing && gndW < 0.3 && !NOFLOAT.has(G.motion) && !ACT.at && ACT.seatK < 0.05 && !ACT.q.length && !ACT.cur ? 1 : 0) - FLT.k) * Math.min(1, dt * (gndW > 0.3 ? 4 : 2.2));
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
  // lying and rolling: the whole body turns about the hips (tilted back onto the floor, then rolled about its
  // own length), then rests its lowest point on the floor instead of standing on its feet
  if (Math.abs(tilt) + Math.abs(roll) > 1e-4) {
    _lq.setFromAxisAngle(_Z, roll).multiply(_lq2.setFromAxisAngle(_X, tilt)); const pc = _lp.copy(TGT.pelvis.p);
    for (const n of A.MAIN_BONES) { const T = TGT[n]; T.p.sub(pc).applyQuaternion(_lq).add(pc); T.q.premultiply(_lq); }
  }
  // which feet the gait has on the floor (moves that don't say leave both free to stand)
  // (once a walk or run is under way at all, only it decides, so a foot never flickers on and off while it blends in)
  LOCO.stg = stW > 0.05 ? [stL / stW, stR / stW] : wSum > 1e-3 ? [(stL + wSum - stW) / wSum, (stR + wSum - stW) / wSum] : null;
  // in the water (or sitting on its edge) her hips are held where the move puts them, not on her feet
  if (swW > 0.5) { for (const sd of FEET) { PLANT[sd].lock = null; PLANT[sd].k = 0; PLANT[sd].last = null; } }
  else if (flrW > 0.02 && fl < 0.02) restOnFloor(air);
  else if (fl < 0.02) plantFeet(dt, air, rootYaw + ACT.yaw);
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
  if (swW > 1e-3) { const sh = (swY / swW * SK.pelvis.u - TGT.pelvis.p.y) * Math.min(1, swW * 2); for (const n of A.MAIN_BONES) TGT[n].p.y += sh; }
  FLT.y = fl * FLT.h * SK.pelvis.u;
  if (ACT.fy) for (const n of A.MAIN_BONES) TGT[n].p.y += ACT.fy;
  if (CLUB.on && SK) poleCollide(rootYaw + ACT.yaw, null);
  if (ACT.at === 'pole' && gpL + gpR > 0.01) poleGrip(gpL, gpR, rootYaw + ACT.yaw);
  if (CLUB.on && SK) poleCollide(rootYaw + ACT.yaw, ACT.at === 'pole' ? [gpL > 0.5 ? 'L' : '', gpR > 0.5 ? 'R' : ''] : []);
  if (G.motion === 'armwrestle' && ACT.at === 'kneel' && KISS.C && KISS.mot === 'armwrestle') armClasp(rootYaw + ACT.yaw, dt); else ARMC.c.set(0, 0, 0);
  ROOT.yaw = rootYaw + ACT.yaw;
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
HS.pinky = HS.fist.map((r, f) => f === 4 ? [0, 0.02, 0.02, -0.1] : r); // a little finger held up
const DYN = { // shapes that change over time (t), from a hand's height (lift, 0 hanging to 1 overhead)
  dance: (t, lift) => mixHS(HS.relaxed, HS.open, 0.25 + 0.6 * lift),
  floreo: t => HS.open.map((r, f) => { const c = 0.55 + 0.55 * Math.sin(t * TAU * 1.2 - f * 0.8); return f ? [c, c * 0.9, c * 0.5, r[3] * 1.4] : [0.2 + 0.2 * c, 0.2, 0.2, 0.25]; }),
  jazzy: t => HS.jazz.map(r => r.map((v, k) => k === 3 ? v : v + 0.07 * Math.sin(t * TAU * 7))),
  beckon: t => { const k = 0.5 - 0.5 * Math.cos(t * TAU * 1.3); return [[0.35, 0.3, 0.3, 0.1], [0.15 + 0.9 * k, 0.2 + 1.1 * k, 0.15 + 0.7 * k, 0.05], [1.3, 1.4, 0.9, 0], [1.35, 1.45, 0.9, 0], [1.3, 1.4, 0.85, 0]]; },
  ripple: t => HS.open.map((r, f) => { if (!f) return [0.3, 0.2, 0.2, 0.15]; const c = 0.35 + 0.35 * Math.sin(t * TAU * 2.2 - f * 0.9); return [c, c * 1.1, c * 0.6, r[3] * 0.5]; }),
  snap: t => { const k = Math.exp(-((t * 1.8) % 1) * 9); return [[0.45 + 0.25 * k, 0.3, 0.3, 0.12 - 0.1 * k], [0.4 + 0.5 * k, 0.5, 0.3, 0.05], [0.55 - 0.45 * k, 0.5 - 0.4 * k, 0.3, 0], [1.2, 1.3, 0.8, 0], [1.25, 1.35, 0.8, 0]]; }};
HS.grip = [[0.5, 0.4, 0.5, 0.12], [1.15, 1.25, 0.8, 0], [1.2, 1.3, 0.8, 0], [1.2, 1.3, 0.8, 0], [1.15, 1.25, 0.8, 0]];
const mixHS = (a, b, k) => a.map((r, f) => r.map((v, i) => v + (b[f][i] - v) * k));
const HANDS = {ualmost: 'relaxed', ukissawake: 'relaxed', uthumb: 'relaxed', ujaw: 'relaxed', uhairkiss: 'relaxed', ufallasleep: 'relaxed', ustay: 'relaxed', uonemore: 'relaxed', ueyelids: 'relaxed', ucheekdance: 'relaxed', uwindow: 'loose', uceiling: ['point', 'relaxed'],
  umassage: 'relaxed', umassage2: 'relaxed', unose: ['relaxed', 'point'], uhandkiss: 'relaxed', uslowkiss: 'relaxed', usleepyhug: 'relaxed', usqueeze: 'relaxed', ucoat: 'relaxed', uspoon: 'relaxed', ulapcurl: 'relaxed', uchest: ['relaxed', 'point'], ublanket: 'relaxed', uhairplay: 'relaxed', utangle: 'relaxed', uwakecuddle: 'relaxed',
  ucheek: 'relaxed', ufixhair: 'relaxed', utease: 'relaxed', uflutter: 'relaxed', ubighug: 'relaxed', uname: ['relaxed', 'point'], upinky: ['relaxed', 'pinky'], usway: 'relaxed', ureadto: 'loose', upillowtalk: 'relaxed', ucoffee: 'loose', umirror2: 'relaxed', umovie: 'relaxed', usocks: 'open', uwrestle: 'open', umoon: 'relaxed', uwallwh: 'relaxed', utowel: 'loose', ulotion2: 'flat', ushare: ['relaxed', 'loose'], ushoulders: 'relaxed', utug: 'relaxed', uphoto: 'relaxed',
  ueskimo: 'relaxed', uhands: 'relaxed', uhairtuck: 'relaxed', ubrow: 'relaxed', ucount: 'relaxed', ujump: 'relaxed', uconfess: 'relaxed', unote: ['flat', 'point'], utray: ['relaxed', 'loose'], uhairbrush: 'relaxed', ufort: 'relaxed', urain: ['relaxed', 'point'], utuckin: 'relaxed', uedge: 'relaxed', upiggy: 'relaxed', udip: 'relaxed', uspot: ['graceful', 'point'], uclubwh: 'relaxed', ulast: 'relaxed',
  uwaist: 'relaxed', ubackhug: 'relaxed', utiptoe: 'relaxed', ucollar: 'relaxed', unuzzle: 'relaxed', uheart: ['relaxed', 'flat'], upillow: 'fist', utickle: 'open', uspin: 'graceful', usteal: 'relaxed', ublind: 'flat', utreat: ['relaxed', 'loose'],
  ulap: 'relaxed', ustars: ['relaxed', 'point'], udoze: 'relaxed', uwake: 'relaxed', ufloat: 'relaxed', uswimto: 'flat', uclub: 'graceful', uforehead: 'relaxed', uwhisper: 'relaxed', uface: 'open', ushoulder: 'relaxed', udance: 'graceful', upeek: 'open', ushy: 'relaxed', upull: ['relaxed', 'fist'], ulookback: 'graceful', ubedlie: 'relaxed', ubedmorning: 'relaxed', ubednight: 'relaxed', usofa: 'relaxed', lietogether: ['relaxed', 'point'], lietogether2: 'relaxed', camkiss: ['relaxed', 'relaxed'], mirrorflirt: ['graceful', 'relaxed'], spinsway: 'graceful', mirroradmire: 'relaxed', snakeroam: 'relaxed', snakecharm: ['graceful', 'relaxed'], snakepeek: 'relaxed', snakeboop: 'relaxed', snakesway: 'graceful', snakepet: 'relaxed', snakelook: ['relaxed', 'relaxed'], snakenuzzle: 'relaxed', snakearm: ['relaxed', 'flat'], snakehiss: 'open', snakehug: 'relaxed', ymountain: 'flat', ytree: 'flat', ywarrior1: 'flat', ywarrior2: 'flat', ychair: 'flat', yfold: 'flat', ydog: 'flat', yplank: 'flat', ycobra: 'flat', ychild: 'flat', ylotus: 'graceful', ycatcow: 'flat', yflow: 'flat', tvwatch: ['relaxed', 'fist'], movienight: ['relaxed', 'fist'], piggy: 'relaxed', piggyoff: 'relaxed', backrub: 'flat', seiza: 'relaxed', armwrestle: ['flat', 'fist'], bedchat: 'relaxed', sleepover: 'relaxed', edgekiss: ['relaxed', 'flat'], sitkiss: ['relaxed', 'flat'], tickle: 'open', whisper: 'relaxed', hairplay: 'relaxed', slowdance: 'relaxed', hugselfie: 'relaxed', splashwar: 'flat', pushin: 'open', swimfree: 'flat', swimbreast: 'flat', swimback: 'flat', tread: 'flat', floatback: 'relaxed', splashplay: 'flat', wallhang: 'relaxed', pooledge: 'flat', ladderout: 'fist', dive: 'flat', boarddive: 'flat', cannonball: 'relaxed', pencil: 'flat', racewin: ['flat', 'fist'], sunback: 'relaxed', sunfront: 'relaxed', mirrorball: 'graceful', fanself: ['relaxed', 'flat'], boothsip: ['relaxed'], stagehype: 'fist', shuffle: 'fist', ravejump: 'fist', shimmy: 'relaxed', slowwine: 'graceful', salsa: 'graceful', droplow: 'relaxed', vogue: 'flat', barlean: ['relaxed', 'fist'], stoolsip: ['relaxed', 'fist'], toast: ['relaxed', 'fist'], djdeck: ['relaxed', 'relaxed'], ballerina: ['graceful', 'fist'], highkick: ['graceful', 'fist'], crucifix: 'graceful', butterfly: 'fist', spiral: 'fist', attitude: ['graceful', 'fist'], chairspin: 'fist', hipcircle: 'fist', flyspin: 'fist', invertv: 'fist', polefloor: ['graceful', 'fist'], hairwhip: ['graceful', 'fist'], polewalk: ['graceful', 'fist'], polespin: 'fist', poleclimb: 'fist', polewave: 'fist', poleback: ['graceful', 'fist'], poleinvert: 'graceful', ascend2: 'fist', emerald: 'fist', azure: 'graceful', rose: 'fist', solar: 'open', demoness: 'loose', glacier: 'graceful', stone: 'fist', golden: 'graceful', voidform: 'loose', serpent: 'fist', cyber: 'open', cosmic: 'graceful', angelic: 'graceful', unicorn: 'graceful', ascend: 'fist', inferno: 'fist', frost: 'graceful', shadow: 'loose', storm: 'open', celestial: 'open', tornado: 'open', superpunch: ['fist', 'fist'], superspeed: 'flat', fireball: ['loose', 'open'], shield: 'fist', lightning: 'open', meditate: 'graceful', telekinesis: 'open', beam: 'open', flycircle: ['fist', 'fist'], fly: ['flat', 'fist'], hover: 'graceful', charge: 'fist', blast: 'open', forcepush: 'open', levspin: 'graceful', boxing: 'fist', run: 'loose', jump: 'loose', cheer: 'fist', jacks: 'open', wave: ['relaxed', 'open'], stretch: 'open', yoga: 'flat', squat: 'loose',
  vogue: 'flat', robot: 'flat', tutting: 'flat', flamenco: 'floreo', belly: 'graceful', hula: 'graceful', bollywood: 'graceful', waltz: 'graceful', tango: 'graceful', ballet: 'graceful',
  contemporary: 'dance', jazz: 'jazzy', charleston: 'jazzy', cancan: 'jazzy', hiphop: 'loose', toprock: 'loose', disco: ['relaxed', 'point'], sultry: 'graceful', bodyroll: 'graceful',
  pose: 'graceful', snap: 'snap', bhangra: 'open', tease: 'graceful', lookback: 'graceful', blowkiss: ['relaxed', 'kiss'], shy: 'relaxed', hippop: 'graceful', hairflip: 'graceful', hairtwirl: ['graceful', 'relaxed'], beckon: ['graceful', 'beckon'], shoulders: 'relaxed',
  lazystretch: 'open', heart: 'heart', giggle: ['relaxed', 'kiss'], fingerwave: ['graceful', 'ripple'], leanin: 'relaxed', catwalk: 'relaxed', walk: 'relaxed', idle: 'relaxed', still: 'relaxed', turn: 'relaxed',
  twerk: 'relaxed', bodyroll: ['graceful', 'graceful'], hipsway: 'graceful', stepclap: 'flat', singalong: ['open', 'fist'], pillowfight: 'fist', laptop: 'relaxed', phonecall: ['graceful', 'loose'],
  readbed: ['loose', 'loose'], sleepside: 'relaxed', bedjump: 'open', makebed: 'flat', wardrobe: ['relaxed', 'graceful'], curtains: 'loose', lampswitch: ['relaxed', 'point'], sofalounge: ['loose', 'loose'],
  window: 'flat', lipstick: ['relaxed', 'loose'], fogwipe: ['loose', 'open'], wakeup: 'open', phonelie: ['relaxed', 'loose'], beckon: ['relaxed', 'beckon'], closeby: 'relaxed', hug: 'relaxed',
  floorsit: 'flat', lie: 'relaxed', roll: 'flat', shower: 'open', showerface: 'open', showerback: 'open', stepin: 'relaxed', bathe: 'relaxed', bathboth: 'relaxed', bathshave: 'loose', bathwash: 'loose', bathsoap: 'loose', bathsubmerge: 'flat', bathplay: 'flat', laugh: 'relaxed', giggle: 'graceful', lotion: 'flat', beachball: 'open', skip: 'loose', hoop: 'graceful', bubbles: 'loose', bathbubbles: 'loose', selfie: 'loose', nails: 'loose', bathbomb: 'loose', bathboat: 'loose', dtowelon: 'loose', dtoweloff: 'loose', drobeon: 'loose', drobeoff: 'loose', dturbanon: 'loose', dturbanoff: 'loose', dmaskon: 'relaxed', dmaskoff: 'relaxed', twirl: 'graceful', bathsoak: 'relaxed', bathpour: 'loose', bathleg: 'graceful', washface: 'loose', mirror: 'graceful', towel: 'loose',
  scrub: ['open', 'loose'], shave: ['flat', 'loose'], fixhair: 'graceful', itch: 'loose', adjust: 'loose', fitcheck: 'flat', sit: 'relaxed'};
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
  const splash = s => { if (!ctx()) return; const t = ac.currentTime, k = Math.min(1.5, s); noise(t, 0.25 + 0.5 * k, 'lowpass', 2800, 300, 0.7, 0.1 + 0.3 * k, 0.005); noise(t + 0.02, 0.15 + 0.3 * k, 'bandpass', 1400, 600, 1.2, 0.06 + 0.18 * k, 0.003); if (k > 0.6) tone(t, 0.25, 'sine', 120, 45, 0.25 * k, 0.004); };
  const beep = (f, d) => { if (ctx()) tone(ac.currentTime, d, 'sine', f, f, 0.18, 0.005); };
  function motion() { stopHum(0.6); }
  // a soft breathy whisper and a little kiss, from filtered noise
  function whisper() { if (!ctx()) return; const t = ac.currentTime; for (let i = 0; i < 7; i++) noise(t + i * 0.16 + Math.random() * 0.05, 0.08 + Math.random() * 0.07, 'bandpass', 2400 + Math.random() * 1600, 2000, 1.2, 0.04, 0.02); }
  function kiss() { if (!ctx()) return; const t = ac.currentTime; noise(t, 0.07, 'bandpass', 1600, 700, 3, 0.14, 0.004); }
  // her giggle, laugh and sigh: short breathy voiced bursts with the pitch falling through them, a sawtooth shaped
  // into a vowel by formant filters over a little breath noise; and a soft pillow thump
  function voiced(t, dur, f0, f1, fm, peak) {
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain(); env(g, t, 0.012, peak, Math.max(0, dur - 0.05), 0.04); o.connect(g);
    for (const [f, q, a] of fm) { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; const ga = ac.createGain(); ga.gain.value = a; g.connect(b); b.connect(ga); ga.connect(out); }
    o.start(t); o.stop(t + dur + 0.08);
  }
  function giggle() { if (!ctx()) return; const n = 5 + (Math.random() * 3 | 0), t0 = ac.currentTime + 0.02, p = 1 + (Math.random() - 0.5) * 0.1;
    for (let i = 0; i < n; i++) { const t = t0 + i * (0.11 + Math.random() * 0.03), f = (560 - i * 22) * p;
      noise(t, 0.05, 'bandpass', 2600, 2200, 1.5, 0.05, 0.004); voiced(t + 0.012, 0.075, f * 1.06, f * 0.9, [[650, 5, 1.4], [1900, 7, 0.7], [2900, 9, 0.3]], 0.3); } }
  function laugh() { if (!ctx()) return; const n = 4 + (Math.random() * 2 | 0), t0 = ac.currentTime + 0.02, p = 1 + (Math.random() - 0.5) * 0.1;
    for (let i = 0; i < n; i++) { const t = t0 + i * 0.17, last = i === n - 1, f = (440 - i * 18) * p, d = last ? 0.26 : 0.12;
      noise(t, 0.07, 'bandpass', 1800, 1500, 1.2, 0.08, 0.005); voiced(t + 0.02, d, f * 1.04, last ? f * 0.72 : f * 0.92, [[880, 5, 1.4], [1300, 7, 0.8], [2800, 9, 0.3]], 0.34); } }
  function sigh() { if (!ctx()) return; const t = ac.currentTime; noise(t, 1.1, 'bandpass', 1400, 500, 0.9, 0.06, 0.25); voiced(t + 0.15, 0.85, 320, 220, [[420, 4, 1.2], [950, 5, 0.4]], 0.12); }
  function puff() { if (!ctx()) return; const t = ac.currentTime; noise(t, 0.2, 'lowpass', 900, 180, 0.7, 0.45, 0.004); }
  // a soft hum to a slow tune, lips closed: the voice shaped into an 'mm'
  function humTune() { if (!ctx()) return; let t = ac.currentTime + 0.05;
    for (const [f, d] of [[294, 0.5], [330, 0.5], [349, 0.7], [330, 0.4], [294, 0.5], [262, 0.9], [294, 0.5], [330, 1.1]]) { voiced(t, d * 0.95, f, f * 0.995, [[290, 3, 1.6], [2500, 8, 0.06]], 0.1); t += d; } }
  // a glass clink, a camera shutter, and a slow heartbeat (as if your ear were to her chest)
  function ping(t, f, dur, peak) { const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f; const g = ac.createGain(); env(g, t, 0.003, peak, 0.01, dur); o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.1); }
  function clink() { if (!ctx()) return; const t = ac.currentTime; ping(t, 2650, 0.6, 0.12); ping(t, 3980, 0.4, 0.06); ping(t + 0.06, 2900, 0.5, 0.08); }
  function shutter() { if (!ctx()) return; const t = ac.currentTime; noise(t, 0.025, 'highpass', 3000, 3000, 0.8, 0.3, 0.002); noise(t + 0.07, 0.03, 'highpass', 2500, 2500, 0.8, 0.25, 0.002); }
  function heartbeat(n = 7) { if (!ctx()) return; const t0 = ac.currentTime + 0.05;
    for (let i = 0; i < n; i++) for (const [d, a] of [[0, 0.5], [0.24, 0.32]]) { const t = t0 + i * 0.86 + d, o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.12);
      const g = ac.createGain(); env(g, t, 0.006, a, 0.03, 0.1); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3); } }
  return {get ac() { return ctx(); }, get out() { return out; }, motion, whisper, kiss, giggle, laugh, sigh, puff, hum: humTune, clink, shutter, heartbeat, get vol() { return vol; }, hit, swing, down, revive, stopHum, splash, beep,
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
  const kd = 5.8; key.target.position.set(fol.x, 0.9, fol.z); key.position.set(fol.x + LDIR.k[0] * kd, LDIR.k[1] * kd, fol.z + LDIR.k[2] * kd);
  rim.position.set(fol.x + LDIR.r[0] * 5, LDIR.r[1] * 5, fol.z + LDIR.r[2] * 5); rim.target.position.set(fol.x, 1, fol.z);
}
function recentre() {
  ROOT.x = SUITE.on ? BED.ox : 0; ROOT.z = SUITE.on ? 0.9 + BED.oz : 0;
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
  if (!['soft', 'wing', 'crease', 'smoky'].includes(p.mkShadowS)) p.mkShadowS = 'soft';
  if (!['thin', 'wing', 'cat', 'smudge'].includes(p.mkLinerS)) p.mkLinerS = 'wing';
  if (!HORNS[p.horns]) p.horns = 'none';
  if (!/^#[0-9a-f]{6}$/i.test(p.horn)) p.horn = DEFP.horn;
  p.top = 'none'; p.bottom = 'none';
  // her hair is one braid now: the old hairstyles' settings go
  for (const k of ['hairOp', 'hairThick', 'hairFric', 'hairVol', 'hairInter']) delete p[k];
  for (const [k, a, b] of [['braidLen', 0, 1], ['browThick', 0.5, 1.8], ['browLen', 0.75, 1.2], ['browArch', -1, 1], ['browDens', 0.4, 1.6], ['browDark', 0.4, 1.8], ['hornSize', 0.4, 2], ['hornTilt', -0.8, 0.8], ['hornSpread', -1, 1]]) if (typeof p[k] !== 'number' || !(p[k] >= a && p[k] <= b)) p[k] = DEFP[k];
  // the face and limbs come with the realistic body: only the brows are attached
  const att = o.att.filter(a => a && a.type === 'brow' && a.bone === 'head' && Array.isArray(a.p) && Array.isArray(a.n));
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
    philtrum: 0.2, smile: 0.35, eyeBags: -0.3, face: 'invertedtriangular', faceAmt: 0.55},
  // beautiful faces, after what studies of facial attractiveness keep finding: balanced, even proportions; clear,
  // slightly up-tilted eyes; high cheekbones; a defined jaw tapering to a narrow chin; a small, straight nose; full,
  // well-shaped lips; smooth, rested skin
  'Classic beauty': {eyeSize: 0.45, eyeOpen: 0.15, eyeTilt: 0.25, eyeBags: -0.4, browY: 0.1, browAngle: 0.2, cheekBones: 0.55, cheekFull: 0.05, cheekInner: -0.15, jawline: 0.1,
    chinW: -0.3, chinProj: 0.15, chinH: -0.05, noseSize: -0.3, noseW: -0.25, noseTip: 0.2, noseTipW: -0.3, noseBridge: 0.1, nostrilW: -0.2, upperLip: 0.15, lowerLip: 0.25,
    cupid: 0.45, mouthW: 0.05, philtrum: 0.15, laughLines: -0.4, faceAge: -0.15, face: 'oval', faceAmt: 0.5, headW: -0.15, faceFat: -0.1, temples: -0.1},
  'Model': {cheekBones: 0.8, cheekInner: -0.45, cheekFull: -0.25, cheekY: 0.15, jawline: 0.35, chinW: -0.2, chinProj: 0.25, eyeTilt: 0.4, eyeSize: 0.25, eyeOpen: -0.1, lidUpper: 0.2,
    eyeBags: -0.4, browAngle: 0.3, noseSize: -0.2, noseBridge: 0.25, noseW: -0.2, noseTipW: -0.2, upperLip: 0.25, lowerLip: 0.35, mouthW: 0.15, cupid: 0.5, headL: 0.1,
    laughLines: -0.4, face: 'diamond', faceAmt: 0.4, headW: -0.2, faceFat: -0.2},
  'Sweet beauty': {eyeSize: 0.6, eyeOpen: 0.25, eyeTilt: 0.15, eyeBags: -0.45, cheekFull: 0.3, cheekBones: 0.3, chinW: -0.35, chinH: -0.1, jawline: -0.2, noseSize: -0.35,
    noseTip: 0.35, noseTipW: -0.3, upperLip: 0.1, lowerLip: 0.2, cupid: 0.35, smile: 0.3, dimples: 0.25, laughLines: -0.3, faceAge: -0.2, face: 'oval', faceAmt: 0.5, headW: -0.08},
  'Most beautiful': {eyeSize: 0.55, eyeOpen: 0.2, eyeTilt: 0.35, eyeInner: 0.15, eyeBags: -0.5, lidUpper: 0.1, foldShape: 0.2, browY: 0.12, browAngle: 0.3,
    cheekBones: 0.65, cheekFull: 0.05, cheekInner: -0.25, cheekY: 0.15, jawline: 0.2, chinW: -0.3, chinProj: 0.2, chinH: -0.05,
    noseSize: -0.3, noseW: -0.35, noseTip: 0.25, noseTipW: -0.3, noseBridge: 0.15, nostrilW: -0.25, bridgeW: -0.2,
    upperLip: 0.15, lowerLip: 0.25, cupid: 0.5, upperLipH: 0.05, lowerLipH: 0.1, philtrum: 0.15, mouthW: 0.0, smile: 0.15, laughLines: -0.5, faceAge: -0.15, face: 'oval', faceAmt: 0.55, headW: -0.15, faceFat: -0.1, temples: -0.1},
  // anime-style faces (an adult woman drawn in that style, not any particular character): large eyes set a little
  // lower and wider, a tiny nose and mouth, a small pointed chin, soft cheeks
  'Anime heroine': {eyeSize: 1, eyeOpen: 0.8, eyeY: -0.25, eyeGap: 0.25, eyeTilt: 0.1, lidLower: -0.2, browY: 0.25, noseSize: -1, noseW: -0.7, noseProj: -0.4, noseTipW: -0.6,
    nostrils: -0.6, nostrilW: -0.6, mouthW: -0.5, upperLip: -0.25, lowerLip: -0.1, chinW: -0.8, chinH: -0.4, chinProj: 0.1, jawline: -0.3, cheekFull: 0.25, cheekBones: 0.1,
    foreH: 0.25, headW: -0.1, eyeBags: -0.5, laughLines: -0.5, faceAge: -0.1, face: 'invertedtriangular', faceAmt: 0.7, noseL: -0.5, headL: -0.12, upperLipH: -0.3, lowerLipH: -0.2, cupid: 0.2},
  'Anime cool': {eyeSize: 0.8, eyeTilt: 0.6, eyeOpen: 0.3, lidUpper: 0.3, eyeGap: 0.15, browAngle: 0.5, noseSize: -0.9, noseW: -0.6, noseProj: -0.3, noseBridge: 0.2, nostrils: -0.5,
    mouthW: -0.45, upperLip: -0.2, lowerLip: -0.05, chinW: -0.9, chinProj: 0.3, jawline: 0.1, cheekFull: -0.1, cheekBones: 0.45, cheekInner: -0.3, eyeBags: -0.5, laughLines: -0.5,
    face: 'diamond', faceAmt: 0.6, noseL: -0.4, chinH: -0.3, upperLipH: -0.25, lowerLipH: -0.15, headW: -0.1},
  'Anime gentle': {eyeSize: 1, eyeOpen: 0.8, eyeTilt: -0.15, eyeY: -0.2, eyeGap: 0.3, browY: 0.3, browAngle: -0.2, noseSize: -1, noseProj: -0.5, noseW: -0.6, nostrils: -0.6,
    mouthW: -0.5, lowerLip: -0.1, chinW: -0.7, chinH: -0.4, cheekFull: 0.45, faceFat: 0.2, jawline: -0.45, foreH: 0.3, smile: 0.3, eyeBags: -0.5, laughLines: -0.5,
    face: 'oval', faceAmt: 0.6, noseL: -0.5, headL: -0.12, upperLip: -0.25, upperLipH: -0.3, lowerLipH: -0.2, cupid: 0.2, headW: -0.1},
  'Anime idol': {eyeSize: 0.95, eyeOpen: 0.6, eyeTilt: 0.25, eyeInner: 0.2, eyeGap: 0.2, noseSize: -0.95, noseTip: 0.4, noseTipW: -0.5, noseProj: -0.3, nostrils: -0.5,
    mouthW: -0.5, upperLip: -0.25, lowerLip: -0.1, cupid: 0.2, smile: 0.45, dimples: 0.3, chinW: -0.75, chinH: -0.4, jawline: -0.25, cheekFull: 0.3, cheekBones: 0.3,
    eyeBags: -0.5, laughLines: -0.5, face: 'invertedtriangular', faceAmt: 0.65, noseL: -0.5, headL: -0.12, upperLipH: -0.3, lowerLipH: -0.2, headW: -0.1}};

// Complete anime looks: an original face in the anime style together with makeup, eye colour and brows to match
// (her skin and hair stay as they are). Inspired by the genre's common looks, not by any particular character.
const ANIME_LOOKS = {
  'Sakura': {base: 'Anime heroine', eyes: '#6b4a9e', browStyle: 'rounded', browThick: 0.8, browDens: 1, mkLip: 0.55, mkLipC: '#e0707e', mkShadow: 0.35, mkShadowC: '#d9a0b4', mkShadowS: 'soft',
    mkLiner: 0.7, mkLinerC: '#2a1a1e', mkLinerS: 'wing', mkBlush: 0.6, mkBlushC: '#f08a9a', mkHi: 0.35, mkHiC: '#fff0f4', mkCont: 0, skPore: 0.2},
  'Moonlight': {base: 'Anime cool', eyes: '#6fa6d8', browStyle: 'straight', browThick: 0.75, browDens: 0.9, mkLip: 0.5, mkLipC: '#b0607a', mkShadow: 0.45, mkShadowC: '#8a90b8', mkShadowS: 'wing',
    mkLiner: 0.95, mkLinerC: '#141016', mkLinerS: 'cat', mkBlush: 0.3, mkBlushC: '#e0909a', mkHi: 0.5, mkHiC: '#f4f0ff', mkCont: 0.25, mkContC: '#7a5c58', skPore: 0.2},
  'Sunny': {base: 'Anime idol', eyes: '#c8862a', browStyle: 'natural', browThick: 0.85, browDens: 1, mkLip: 0.6, mkLipC: '#f07a6a', mkShadow: 0.4, mkShadowC: '#e0a878', mkShadowS: 'soft',
    mkLiner: 0.6, mkLinerC: '#3a2416', mkLinerS: 'thin', mkBlush: 0.65, mkBlushC: '#f49080', mkHi: 0.45, mkHiC: '#fff2dc', mkCont: 0, skPore: 0.2},
  'Velvet': {base: 'Anime gentle', eyes: '#8a4ab8', browStyle: 'arched', browThick: 0.8, browDens: 1, mkLip: 0.7, mkLipC: '#9a2a4a', mkShadow: 0.5, mkShadowC: '#a07090', mkShadowS: 'crease',
    mkLiner: 0.85, mkLinerC: '#1a1018', mkLinerS: 'wing', mkBlush: 0.4, mkBlushC: '#d87888', mkHi: 0.4, mkHiC: '#ffe8f0', mkCont: 0.2, mkContC: '#7a5442', skPore: 0.2},
  'Ember': {base: 'Anime cool', eyes: '#c0392b', browStyle: 'angled', browThick: 0.85, browDens: 1.1, mkLip: 0.8, mkLipC: '#c0283a', mkShadow: 0.55, mkShadowC: '#a04a3a', mkShadowS: 'smoky',
    mkLiner: 1, mkLinerC: '#120c0e', mkLinerS: 'cat', mkBlush: 0.35, mkBlushC: '#e0707a', mkHi: 0.4, mkHiC: '#fff1dc', mkCont: 0.3, mkContC: '#6a4434', skPore: 0.2},
  'Snow': {base: 'Anime gentle', eyes: '#8fb8cc', browStyle: 'thin', browThick: 0.7, browDens: 0.85, mkLip: 0.45, mkLipC: '#f0a0b0', mkShadow: 0.3, mkShadowC: '#c8c0e0', mkShadowS: 'soft',
    mkLiner: 0.5, mkLinerC: '#3a3040', mkLinerS: 'thin', mkBlush: 0.55, mkBlushC: '#f4a0b0', mkHi: 0.55, mkHiC: '#f8f4ff', mkCont: 0, skPore: 0.15},
};
for (const [k, l] of Object.entries(ANIME_LOOKS)) { const {base, ...rest} = l; FACE_PRESETS[k] = {...FACE_PRESETS[base], ...rest}; }
const FACE_GROUPS = [['Faces', ['Soft', 'Sharp', 'Doll-like', 'Elfin', 'Strong', 'Full lips', 'Mature', 'Long', 'Fresh-faced', 'Flirty glam']],
  ['Beautiful', ['Most beautiful', 'Classic beauty', 'Model', 'Sweet beauty']], ['Anime style', ['Anime heroine', 'Anime cool', 'Anime gentle', 'Anime idol']], ['Anime looks (face, makeup, eyes and brows)', Object.keys(ANIME_LOOKS)]];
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
  S.p.braidLen = 0.25 + Math.random() * 0.7;
}
function faceQuick(kind, name) {
  const keys = FACE_KEYS();
  if (kind === 'preset') {
    for (const k of keys) S.p[k] = MHB.MH_P[k];
    S.p.face = 'none'; S.p.faceAmt = MHB.MH_P.faceAmt;
    Object.assign(S.p, FACE_PRESETS[name]);
    if (FACE_PRESETS[name].eyes) { eyeMat.map.dispose(); eyeMat.map = eyeTexture(S.p.eyes); eyeMat.needsUpdate = true; }
    if (FACE_PRESETS[name].mkLip !== undefined) { applySkin(); paint(); syncStyle(); }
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
const NUMK = Object.keys(MHB.MH_P).filter(k => typeof MHB.MH_P[k] === 'number'), COLK = ['skin', 'hair', 'eyes', 'cloth', 'topCol', 'botCol'];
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

// each slider's default, for its reset button: the design default for body, face and style sliders, the light
// preset's value for lighting, else the value the slider first showed this session
const SL0 = {};
function sliderDef(id, val, def) {
  if (def !== undefined) return def;
  const k = id.replace(/^(s|st|l)-/, '');
  if (/^(s|st)-/.test(id) && DEFP[k] !== undefined && typeof DEFP[k] === 'number') return DEFP[k];
  if (id.startsWith('l-')) { const v = LPRE[LT.preset]?.[k]; if (typeof v === 'number') return v; if (k === 'warm') return 0; }
  if (id.startsWith('pe-')) return 0;
  return SL0[id] ??= val;
}
function slider(id, label, min, max, step, val, fmt, def) {
  const d0 = sliderDef(id, val, def);
  return `<div class="row"><label for="${id}"><span>${esc(label)}</span><output id="${id}-o">${esc(fmt(val))}</output></label>` +
    `<div class="micro"><button class="nudge" data-for="${id}" data-d="-1" aria-label="Decrease ${esc(label).toLowerCase()} slightly">−</button>` +
    `<input type="range" id="${id}" min="${min}" max="${max}" step="${step / 4}" value="${val}">` +
    `<button class="nudge" data-for="${id}" data-d="1" aria-label="Increase ${esc(label).toLowerCase()} slightly">+</button>` +
    `<button class="sreset" data-for="${id}" data-def="${d0}" title="Reset to default" aria-label="Reset ${esc(label).toLowerCase()}">↺</button></div></div>`;
}
// the ↺ button puts its slider back to the default; plain range inputs in the page get one too, resetting to
// the value the page starts with
document.addEventListener('click', e => {
  const b = e.target.closest('.sreset'); if (!b) return;
  const el = $(b.dataset.for); if (!el) return;
  const d = b.dataset.def !== undefined ? +b.dataset.def : +el.defaultValue;
  el.value = Math.min(+el.max, Math.max(+el.min, d));
  el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change'));
});
for (const el of document.querySelectorAll('label.ctl input[type=range]')) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'sreset'; b.dataset.for = el.id; b.dataset.def = el.defaultValue;
  b.title = 'Reset to default'; b.setAttribute('aria-label', 'Reset ' + el.parentElement.textContent.trim().split(/\s+/)[0].toLowerCase()); b.textContent = '↺';
  el.parentElement.appendChild(b);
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
    `<h2>Base layer</h2><div class="chips" role="group" aria-label="Base layer">${A.WEAR.base.map(w => `<button class="chip" data-wear="base" data-v="${w[0]}" aria-pressed="false">${esc(w[1])}</button>`).join('')}</div>` + sw('cloth');
  $('tab-hair').innerHTML =
    `<h2>Braid</h2><p class="note">Her hair is pulled back close to her head into one braid. Pick its colour and length.</p>` +
    slider('s-braidLen', 'Braid length', 0, 1, 0.01, S.p.braidLen ?? 0.55, braidTxt) + sw('hair') +
    `<h2>Eyebrow shape</h2><div class="chips" role="group" aria-label="Eyebrow shape">${Object.entries(A.BROWS).map(([k, b]) => `<button class="chip" data-brow="${k}" aria-pressed="false">${esc(b.name)}</button>`).join('')}</div>` +
    BROWSL.map(([k, l, a, b]) => slider('s-' + k, l, a, b, 0.01, S.p[k], k === 'browArch' ? sgn : pct)).join('') +
    `<p class="note">Eyebrows take the hair colour; Darkness makes them lighter or deeper. Brow height and angle are on the Face tab.</p>`;
  $('tab-face').innerHTML =
    `<h2>Quick start</h2><p class="note">Start from a complete face, then fine-tune it with the sliders below. Undo steps back.</p>` +
    FACE_GROUPS.map(([g, ks]) => `<p class="note">${esc(g)}</p><div class="chips" role="group" aria-label="${esc(g)} face presets">${ks.map(k => `<button class="chip" data-fpreset="${esc(k)}">${esc(k)}</button>`).join('')}</div>`).join('') +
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
    const br = e.target.closest('[data-brow]');
    if (br) { S.p.browStyle = br.dataset.brow; syncBodyTab(); commit(); requestBuild('full'); }
    const s = e.target.closest('.sw');
    if (s) setColor(s.dataset.k, s.dataset.c, true);
  });
  { const el = $('s-braidLen'); el.addEventListener('input', () => { S.p.braidLen = +el.value; $('s-braidLen-o').textContent = braidTxt(S.p.braidLen); }); el.addEventListener('change', () => commit()); }
  for (const [k, , , , , f, live] of [...SL, ['shapeAmt', '', 0, 1, 0.01, pct], ['faceAmt', '', 0, 1, 0.01, pct]]) {
    const el = $('s-' + k);
    el.addEventListener('input', () => { S.p[k] = +el.value; $('s-' + k + '-o').textContent = f(S.p[k]); if (!live) requestLive(); });
    el.addEventListener('change', () => { commit(); if (!live) requestBuild('full'); });
  }
  $('tab-body').addEventListener('click', e => {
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
  for (const [k, , , , , f] of SL) { const el = $('s-' + k); if (el) { el.value = S.p[k]; $('s-' + k + '-o').textContent = f(S.p[k]); } }
  for (const k of COLK) {
    const c = $('c-' + k); if (c) c.value = S.p[k];
    document.querySelectorAll(`.sw[data-k="${k}"]`).forEach(b => b.classList.toggle('on', b.dataset.c.toLowerCase() === S.p[k].toLowerCase()));
  }
  document.querySelectorAll('[data-shape]').forEach(b => { const on = S.p.shape === b.dataset.shape; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  { const el = $('s-braidLen'); if (el) { el.value = S.p.braidLen ?? 0.55; $('s-braidLen-o').textContent = braidTxt(el.value); } }
  for (const k of ['shapeAmt', 'faceAmt']) { const el = $('s-' + k); if (el) { el.value = S.p[k]; $('s-' + k + '-o').textContent = pct(S.p[k]); } }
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
      rows.map(([k, l, lo, hi2, st, f, def]) => slider('i-' + k, l, lo, hi2, st, a[k] ?? def, f, def)).join('') +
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
// hide either side panel to give the view more room (the arrows at the bottom corners, or the [ and ] keys); remembered
{
  const side = (cls, btn, on) => { $('app').classList.toggle(cls, on); $(btn).setAttribute('aria-pressed', on); localStorage.setItem('bc_' + cls, on ? '1' : '0');
    $('hideL').innerHTML = $('app').classList.contains('noleft') ? '&#8250;' : '&#8249;'; $('hideR').innerHTML = $('app').classList.contains('noright') ? '&#8249;' : '&#8250;'; };
  const flip = (cls, btn) => side(cls, btn, !$('app').classList.contains(cls));
  $('hideL').addEventListener('click', () => flip('noleft', 'hideL')); $('hideR').addEventListener('click', () => flip('noright', 'hideR'));
  side('noleft', 'hideL', localStorage.getItem('bc_noleft') === '1'); side('noright', 'hideR', localStorage.getItem('bc_noright') === '1');
  addEventListener('keydown', e => { if (e.target.closest?.('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '[') flip('noleft', 'hideL'); else if (e.key === ']') flip('noright', 'hideR'); });
}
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
  const k = c.dataset.lib;
  if (world) exitPhysics();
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
  if (e.isTrusted && ACT.cur) actCancel();
  G.motion = b.dataset.mot; if (W[G.motion] < 0.05) MSTART[G.motion] = time;
  AUTOW.on = G.motion === 'walk' || G.motion === 'run'; AUTOW.run = G.motion === 'run'; AUTOW.t = 0; AUTOW.goal = null;
  if (!AUTOW.on && kWalking) { kWalking = false; kSpd = 0; }
  if (CAMGO[G.motion]) { const k = G.motion, g = CAMGO[k]; G.motion = g.nob || g.wink ? 'idle' : 'beckon'; MSTART[G.motion] = time; setTimeout(() => comeGo(k)); }
  SFX.motion(G.motion);
  if (world) exitPhysics(); // motions play in Sculpt; picking one leaves Physics
  for (const x of $('motion').querySelectorAll('button')) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }
});
// motions come in three sets; the switch shows one set's buttons at a time (the playing motion keeps playing)
$('motcat').addEventListener('click', e => {
  const c = e.target.closest('[data-cat]'); if (!c) return;
  // clicking the open set again folds its list away (and back), to save room
  const shut = c.classList.contains('on') ? !c.classList.contains('shut') : false;
  for (const x of $('motcat').querySelectorAll('button')) { x.classList.toggle('on', x === c); x.classList.toggle('shut', x === c && shut); x.setAttribute('aria-pressed', x === c); }
  for (const x of $('motion').querySelectorAll('button')) x.hidden = x.dataset.cat !== c.dataset.cat;
  $('motion').hidden = shut; c.title = shut ? 'Show these motions' : 'Click again to hide these motions';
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
  renderer.shadowMap.type = on ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  // live mirrors draw the whole scene a second time: off in Performance mode (scenes built later leave them out)
  scene.traverse(o => { if (o.isReflector) o.visible = !on; });
  buildStrands();
}
$('perftog').checked = PERF.on;
$('snaketog')?.addEventListener('change', e => setSnake(e.target.checked));
$('perftog').addEventListener('change', e => { localStorage.setItem('bc_perf_manual', e.target.checked ? '1' : '0'); setPerf(e.target.checked); showHint(e.target.checked ? 'Performance mode on: lighter hair, shadows and resolution' : 'Performance mode off: full quality', 2200); });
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
function updateHair(dt) {
  const h = 1 / 90, w = G.wind * 6, wind = [w * (0.75 + 0.35 * Math.sin(time * 1.3) + 0.2 * Math.sin(time * 3.7)), w * 0.1 * Math.sin(time * 2.1), w * 0.35 * Math.cos(time * 0.9)];
  hairAcc += dt;
  let steps = 0;
  while (hairAcc >= h && steps < 2) { for (const s of strands) s.step(h, wind); hairAcc -= h; steps++; }
  if (hairAcc > h) hairAcc = 0;
  for (const s of strands) s.follow();
  hairU.uThick.value = PERF.on ? 1.4 : 1;
  hairU.uPix.value = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, renderer.domElement.height);
  const V = camera.position.clone().sub(controls.target).normalize(), H = norm(add(LDIR.k, V.toArray())), base = new THREE.Color(S.p.hair);
  if (WET.k > 0.01) base.multiplyScalar(1 - 0.3 * WET.k);
  for (const s of strands) s.draw(LDIR.k, H, base);
  const B = BRAID.main;
  if (B) {
    const on = !BRAID.hide && !!act.head;
    B.mesh.visible = B.tie.visible = on; if (BRAID.cap) BRAID.cap.visible = on;
    if (on) { B.len = braidLenM(S.p.braidLen); B.update(dt, hairColliders(), wind, bonesObj, base); BRAID.capMat.color.copy(base); }
  }
}
// ---- a pet snake. It slithers in over the floor, coils round her calf, goes up the outside of her thigh, winds
// round her hips, waist and chest and over her right shoulder, and settles with its head by her cheek. Its path is
// rebuilt every frame from her bones, wound round cross-sections measured from her own mesh (slice by slice, so it
// hugs a slim ankle and a full hip alike); the body follows the head along that path, as a real snake's does.
// Each ring of the body is turned so its pale belly scales face what it lies on (her body, or the floor).
// Several species, each with its own colours, pattern, build and head; and things it does once it is up there.
const SNAKE_TYPES = {
  thread: {name: 'Thread snake (tiny)', full: 0.14, R: 0.0035, head: [0.75, 0.6, 1.05], eye: 0x2a1c18, rough: 0.18, coat: 0.9, belly: null, draw: 'thread'},
  ringneck: {name: 'Ring-necked snake', full: 0.3, R: 0.006, head: [0.72, 0.52, 1.2], eye: 0x0a0a0a, rough: 0.25, coat: 0.7, belly: '#f08a24', draw: 'ringneck'},
  garter: {name: 'Garter snake', full: 0.62, R: 0.01, head: [0.75, 0.52, 1.25], eye: 0x0a0a0a, rough: 0.35, coat: 0.45, belly: '#d8d8a8', draw: 'garter'},
  ball: {name: 'Ball python', len: 1.45, R: 0.027, head: [0.9, 0.55, 1.35], eye: 0x120c08, rough: 0.42, coat: 0.35, belly: '#e9dcc0', draw: 'ball'},
  albino: {name: 'Albino python', len: 1.5, R: 0.027, head: [0.9, 0.55, 1.35], eye: 0xc2202a, rough: 0.38, coat: 0.45, belly: '#fbf6ea', draw: 'albino'},
  green: {name: 'Green tree python', len: 1.3, R: 0.022, head: [0.95, 0.6, 1.3], eye: 0x6b5a1c, rough: 0.3, coat: 0.6, belly: '#e7e25a', draw: 'green'},
  corn: {name: 'Corn snake', len: 1.25, R: 0.018, head: [0.7, 0.5, 1.3], eye: 0x3a1408, rough: 0.35, coat: 0.5, belly: '#f2efe8', draw: 'corn'},
  milk: {name: 'Milk snake', len: 1.2, R: 0.018, head: [0.68, 0.5, 1.25], eye: 0x0a0a0a, rough: 0.3, coat: 0.6, belly: null, draw: 'milk'},
  rat: {name: 'Black rat snake', len: 1.6, R: 0.019, head: [0.7, 0.5, 1.35], eye: 0x0a0a0a, rough: 0.25, coat: 0.75, belly: '#d9d6cc', draw: 'rat'},
  cobra: {name: 'King cobra', len: 1.75, R: 0.022, head: [0.85, 0.5, 1.3], eye: 0x1a1206, rough: 0.33, coat: 0.5, belly: '#e8d9a0', draw: 'cobra', hood: true},
  rainbow: {name: 'Rainbow boa', len: 1.4, R: 0.023, head: [0.8, 0.55, 1.35], eye: 0x1a0e06, rough: 0.28, coat: 0.6, belly: '#e7c49a', draw: 'rainbow', irid: true},
  boa: {name: 'Red-tailed boa', full: 3.0, R: 0.033, head: [0.85, 0.55, 1.45], eye: 0x2a1a0a, rough: 0.38, coat: 0.4, belly: '#e8dcc4', draw: 'boa'},
  burmese: {name: 'Burmese python (big)', full: 3.6, R: 0.042, head: [0.9, 0.55, 1.5], eye: 0x1a120a, rough: 0.4, coat: 0.4, belly: '#efe6cf', draw: 'burmese'},
  retic: {name: 'Reticulated python (longest)', full: 4.3, R: 0.038, head: [0.85, 0.52, 1.55], eye: 0xb07a1a, rough: 0.32, coat: 0.55, belly: '#efe8d4', draw: 'retic', irid: true},
  anaconda: {name: 'Green anaconda (heaviest)', full: 3.7, R: 0.052, head: [0.9, 0.5, 1.45], eye: 0x2a2410, rough: 0.45, coat: 0.5, belly: '#d8c46a', draw: 'anaconda'},
};
// its length along her body, in her heights
const snakeLen = T => T.full ?? T.len + 1.05;
const SNAKE_ACTS = {climb: 'Climb up', roam: 'Roam all over her', roamtwist: 'Corkscrew up and down', roamarms: 'Arm to arm', roamback: 'Zigzag up her back', roamlegs: 'Weave round her legs', roamwaist: 'Belt round her waist', rest: 'Rest on her', look: 'Face to face', nuzzle: 'Nuzzle her cheek', arm: 'Along her arm', taste: 'Taste the air', hiss: 'Rear up and hiss', hug: 'Hug her', nap: 'Take a nap', charm: 'Follow her hand', peek: 'Peek-a-boo', boop: 'Nose to nose', sway: 'Sway with her', yawn: 'Big yawn'};
const SNAKE = {on: false, grp: null, geo: null, head: null, jaw: null, tongue: null, mat: null, sec: null, s: 0, t: 0, N: 170, RN: 16, type: 'ball', size: 1, act: 'climb', at: 0, lkX: 0, lkY: 0, snap: null, bt: 0, anc: null, tight: 0, jawK: 0, hoodK: 0};
// [bone, turns, how it enters]: it coils round her calf and ends on the outside of her leg, goes straight up the
// outside of her thigh, then winds round her hips, waist and chest
const SNAKE_SEG = [['shin_L', 1.75, 'endOut'], ['thigh_L', 0, 'out'], ['pelvis', 0.85], ['abdomen', 0.9], ['chest', 0.85]];
const SNAKE_BONES = ['shin_L', 'thigh_L', 'shin_R', 'thigh_R', 'pelvis', 'abdomen', 'chest', 'upperArm_L', 'forearm_L', 'upperArm_R', 'forearm_R'];
function snakeMeasure() {
  if (!cache.body) return;
  const pos = cache.body.m.pos, nb = MH.nBody, dom = cache.body.info.dom, brW = cache.body.info.brW, v3 = new THREE.Vector3(), sec = {};
  for (const b of SNAKE_BONES) {
    const bi = A.BONES.indexOf(b); if (bi < 0 || !RQ[b]) continue;
    const inv = restInv(b), pts = [];
    for (let v = 0; v < nb; v++) {
      const ok = b === 'chest' ? dom[v] === bi || brW[v] > 0.5 : b === 'pelvis' ? dom[v] === bi && brW[v] < 0.5 : dom[v] === bi;
      if (ok) { v3.set(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]).applyMatrix4(inv); pts.push([v3.x, v3.y, v3.z]); }
    }
    if (!pts.length) continue;
    let lo = Infinity, hi = -Infinity; for (const q of pts) { lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1]); }
    const K = 8, sl = [];
    for (let k = 0; k < K; k++) {
      const a = lo + (hi - lo) * k / K, c = lo + (hi - lo) * (k + 1) / K, xs = [], zs = [];
      for (const q of pts) if (q[1] >= a && q[1] <= c) { xs.push(q[0]); zs.push(q[2]); }
      if (!xs.length) { sl.push(sl[sl.length - 1] ?? [0, 0, 0.05, 0.05]); continue; }
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      sl.push([(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2]);
    }
    // which way it points standing at rest, so a coil never flips direction when she lifts an arm
    const q = RQ[b], ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q), ay = new THREE.Vector3(0, 1, 0).applyQuaternion(q), az = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    sec[b] = {lo, hi, sl, up: ay.y >= 0, flip: new THREE.Vector3().crossVectors(ax, az).y > 0};
  }
  SNAKE.sec = sec;
}
// ---- skins. The texture runs along the snake (u) and round it (v): the middle row is the spine, the top and bottom
// edges the belly. A second, grey texture holds the scales themselves as a bump map.
function snakeSkin(type) {
  const T = SNAKE_TYPES[type], cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const c = cv.getContext('2d');
  let sd = 11 + type.length * 7; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const W = 1024, Hh = 256, mid = 128, blob = (x, y, rx, ry, col, rot = 0) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU); c.fill(); };
  const band = (x, w, col) => { c.fillStyle = col; c.fillRect(x, 0, w, Hh); };
  const grad = (a, b) => { const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, b); g.addColorStop(0.3, a); g.addColorStop(0.5, a); g.addColorStop(0.7, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, Hh); };
  switch (T.draw) {
    case 'ball': case 'albino': {
      const al = T.draw === 'albino', base = al ? '#f4efe6' : '#a8804a', dark = al ? '#f0b432' : '#2c1b0e', win = al ? '#fff6e0' : '#c79c5c';
      grad(base, al ? '#fbf7ef' : '#cdb488');
      for (let i = 0; i < 16; i++) {
        const x = i * 64 + rnd() * 18, w = 18 + rnd() * 10;
        blob(x, mid, w, 62 + rnd() * 12, dark, (rnd() - 0.5) * 0.5);
        blob(x + 5, mid - 34 - rnd() * 10, w * 0.34, 13, win); blob(x - 5, mid + 34 + rnd() * 10, w * 0.32, 12, win);
        blob(x + 32, mid - 80, 9 + rnd() * 6, 8, dark); blob(x + 30, mid + 80, 9 + rnd() * 6, 8, dark);
      }
      break;
    }
    case 'green': {
      grad('#1f9a3a', '#7fc63c');
      c.fillStyle = '#f4fbe9'; for (let i = 0; i < 70; i++) { const x = rnd() * W, y = mid + (rnd() - 0.5) * 30; c.fillRect(x, y, 6 + rnd() * 6, 5); }
      for (let i = 0; i < 40; i++) blob(rnd() * W, mid + (rnd() - 0.5) * 120, 3, 3, '#3db650');
      break;
    }
    case 'corn': {
      grad('#e07a3a', '#f0b884');
      for (let i = 0; i < 18; i++) { const x = i * 57 + rnd() * 10; blob(x, mid, 24, 36, '#111'); blob(x, mid, 20, 32, '#c83a1e'); blob(x + 28, mid - 70, 11, 13, '#111'); blob(x + 28, mid - 70, 8, 10, '#c83a1e'); blob(x + 28, mid + 70, 11, 13, '#111'); blob(x + 28, mid + 70, 8, 10, '#c83a1e'); }
      break;
    }
    case 'milk': {
      for (let i = 0; i < 12; i++) { const x = i * 86; band(x, 40, '#c4261c'); band(x + 40, 9, '#111'); band(x + 49, 14, '#f1e6b8'); band(x + 63, 9, '#111'); band(x + 72, 14, '#c4261c'); }
      break;
    }
    case 'rat': {
      grad('#16171a', '#2a2b2e');
      for (let i = 0; i < 26; i++) blob(i * 40 + rnd() * 10, mid + (rnd() - 0.5) * 60, 10, 18, 'rgba(70,70,74,0.55)');
      break;
    }
    case 'cobra': {
      grad('#5c5530', '#8d7d48');
      for (let i = 0; i < 11; i++) { const x = i * 94 + rnd() * 8; c.fillStyle = 'rgba(236,222,160,0.75)'; c.fillRect(x, 0, 9, Hh); }
      break;
    }
    case 'rainbow': {
      grad('#b6612c', '#d79a5e');
      for (let i = 0; i < 16; i++) { const x = i * 64 + rnd() * 8; c.strokeStyle = '#2a140a'; c.lineWidth = 6; c.beginPath(); c.ellipse(x, mid, 22, 40, 0, 0, TAU); c.stroke(); blob(x + 32, mid - 72, 9, 12, '#2a140a'); blob(x + 32, mid + 72, 9, 12, '#2a140a'); }
      break;
    }
    case 'thread': { grad('#4a3832', '#6a5650'); for (let i = 0; i < 60; i++) blob(rnd() * W, mid + (rnd() - 0.5) * 140, 6, 4, 'rgba(255,230,220,0.08)'); break; } // glossy, plain, worm-like
    case 'ringneck': { grad('#2c3238', '#3c444a'); for (let i = 0; i < 50; i++) blob(rnd() * W, mid + (rnd() - 0.5) * 90, 4, 3, 'rgba(0,0,0,0.25)'); break; } // slate back, orange belly
    case 'garter': {
      grad('#2f3a22', '#4b5534');
      for (let i = 0; i < 40; i++) { const x = i * 26; blob(x, mid - 40, 7, 9, '#14180c'); blob(x + 13, mid + 40, 7, 9, '#14180c'); }
      c.fillStyle = '#e6d860'; c.fillRect(0, mid - 7, W, 14); c.fillRect(0, 38, W, 12); c.fillRect(0, Hh - 50, W, 12); // three yellow stripes
      break;
    }
    case 'boa': {
      grad('#c9b08a', '#ddc9a6');
      for (let i = 0; i < 14; i++) {
        const x = i * 73 + rnd() * 8, red = i > 9;
        c.fillStyle = red ? '#8a2a14' : '#4a3020'; c.beginPath(); c.moveTo(x - 26, mid - 70); c.quadraticCurveTo(x, mid - 30, x - 14, mid); c.quadraticCurveTo(x, mid + 30, x - 26, mid + 70); c.lineTo(x + 26, mid + 70); c.quadraticCurveTo(x + 12, mid + 30, x + 14, mid); c.quadraticCurveTo(x + 12, mid - 30, x + 26, mid - 70); c.fill(); // bow-tie saddles, red towards the tail
        blob(x + 36, mid - 84, 8, 10, '#5a3a22'); blob(x + 36, mid + 84, 8, 10, '#5a3a22');
      }
      break;
    }
    case 'burmese': {
      grad('#c8b27a', '#e0d0a0');
      for (let i = 0; i < 12; i++) {
        const x = i * 88 + rnd() * 10, w = 30 + rnd() * 8, h = 46 + rnd() * 10;
        blob(x, mid, w + 4, h + 4, '#1c140c', (rnd() - 0.5) * 0.4); blob(x, mid, w, h, '#7a5428', (rnd() - 0.5) * 0.4); // big dark-edged saddles
        for (const sy of [-1, 1]) { blob(x + 44, mid + sy * 80, 16, 14, '#1c140c'); blob(x + 44, mid + sy * 80, 12, 10, '#8a6634'); }
      }
      break;
    }
    case 'retic': {
      grad('#8f8460', '#b4a77c');
      c.strokeStyle = '#121010'; c.lineWidth = 7;
      for (let i = 0; i < 20; i++) { const x = i * 52; c.beginPath(); c.moveTo(x, mid); c.lineTo(x + 26, mid - 50); c.lineTo(x + 52, mid); c.lineTo(x + 26, mid + 50); c.closePath(); c.stroke(); } // the net of black diamonds
      c.beginPath(); c.moveTo(0, mid); c.lineTo(W, mid); c.lineWidth = 3; c.stroke();
      for (let i = 0; i < 20; i++) for (const sy of [-1, 1]) { blob(i * 52 + 26, mid + sy * 78, 9, 7, '#f4eee0'); blob(i * 52 + 26, mid + sy * 92, 12, 5, '#121010'); } // white flank spots
      break;
    }
    case 'anaconda': {
      grad('#4f5a2a', '#6f7838');
      for (let i = 0; i < 22; i++) { const x = i * 47 + rnd() * 6; blob(x, mid - 18, 13, 11, '#14160a'); blob(x + 23, mid + 18, 13, 11, '#14160a'); } // paired black ovals down the back
      for (let i = 0; i < 18; i++) for (const sy of [-1, 1]) { const x = i * 57 + 20; blob(x, mid + sy * 74, 13, 12, '#14160a'); blob(x, mid + sy * 74, 7, 6, '#c8a83a'); } // eye-spots on the flanks
      break;
    }
  }
  // the belly: wide plain scutes, one across the snake every few scales
  if (T.belly) for (const y0 of [0, Hh - 40]) {
    const g = c.createLinearGradient(0, y0 === 0 ? 40 : Hh - 40, 0, y0 === 0 ? 0 : Hh); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, T.belly); g.addColorStop(1, T.belly);
    c.fillStyle = g; c.fillRect(0, y0, W, 40);
    c.strokeStyle = 'rgba(0,0,0,0.12)'; c.lineWidth = 1.5; for (let x = 0; x < W; x += 8) { c.beginPath(); c.moveTo(x, y0 === 0 ? 0 : Hh - 30); c.lineTo(x, y0 === 0 ? 30 : Hh); c.stroke(); }
  }
  // overlapping scales: a dark rim round each one keeps the pattern from looking painted on
  c.globalAlpha = 0.16; c.strokeStyle = '#000'; c.lineWidth = 1;
  for (let y = 40; y < Hh - 40; y += 8) for (let x = ((y / 8) % 2) * 5; x < W; x += 10) { c.beginPath(); c.arc(x, y, 5, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke(); }
  c.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
let SNAKE_BUMP = null;
function snakeBump() {
  if (SNAKE_BUMP) return SNAKE_BUMP;
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const c = cv.getContext('2d');
  c.fillStyle = '#000'; c.fillRect(0, 0, 1024, 256);
  // keeled, overlapping dorsal scales, then the broad belly plates
  for (let r = 0, y = 36; y < 222; y += 5, r++) for (let x = (r % 2) * 4 - 4; x < 1034; x += 8) {
    const g = c.createRadialGradient(x - 1, y - 1, 0.4, x, y, 4.4); g.addColorStop(0, '#fff'); g.addColorStop(0.7, '#888'); g.addColorStop(1, '#000');
    c.fillStyle = g; c.beginPath(); c.ellipse(x, y, 4.2, 3.4, 0, 0, TAU); c.fill();
  }
  for (const [y0, y1] of [[0, 36], [220, 256]]) for (let x = 0; x < 1024; x += 8) { const g = c.createLinearGradient(x, 0, x + 8, 0); g.addColorStop(0, '#999'); g.addColorStop(0.8, '#ddd'); g.addColorStop(1, '#222'); c.fillStyle = g; c.fillRect(x, y0, 8, y1 - y0); }
  SNAKE_BUMP = new THREE.CanvasTexture(cv); SNAKE_BUMP.wrapS = SNAKE_BUMP.wrapT = THREE.RepeatWrapping; SNAKE_BUMP.repeat.set(2.5, 1); SNAKE_BUMP.anisotropy = 8; return SNAKE_BUMP;
}
function buildSnake() {
  const N = SNAKE.N, RN = SNAKE.RN, g = new THREE.BufferGeometry(), nv = N * (RN + 1);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nv * 2), 2));
  const idx = []; for (let i = 0; i < N - 1; i++) for (let j = 0; j < RN; j++) { const a = i * (RN + 1) + j, b = a + RN + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  g.setIndex(idx);
  const mat = new THREE.MeshPhysicalMaterial({roughness: 0.4, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.35, bumpMap: snakeBump(), bumpScale: 1.2, sheen: 0.25, sheenRoughness: 0.5});
  const body = new THREE.Mesh(g, mat); body.castShadow = true; body.receiveShadow = true; body.frustumCulled = false;
  // the head: a broad skull with a rounded snout, brow ridges over the eyes, and a lower jaw hinged at the back
  // that drops open when it hisses; a forked tongue flicks out through the notch in its lip
  const head = new THREE.Group(), skullG = new THREE.SphereGeometry(1, 28, 18, 0, TAU, 0, Math.PI * 0.62);
  skullG.translate(0, -0.05, 0);
  const skull = new THREE.Mesh(skullG, mat); skull.castShadow = true;
  const jawG = new THREE.SphereGeometry(1, 24, 12, 0, TAU, Math.PI * 0.55, Math.PI * 0.45); jawG.scale(0.92, 0.75, 0.95); jawG.translate(0, 0.08, 0.92);
  const jawPiv = new THREE.Group(); jawPiv.position.set(0, -0.05, -0.92); const jaw = new THREE.Mesh(jawG, mat); jaw.castShadow = true; jawPiv.add(jaw);
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.82, 20), new THREE.MeshStandardMaterial({color: 0x5a1a22, roughness: 0.6, side: THREE.DoubleSide}));
  mouth.rotation.x = Math.PI / 2; mouth.scale.set(1, 1.15, 1); mouth.position.y = -0.06;
  const eyeM = new THREE.MeshPhysicalMaterial({color: 0x120c08, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02});
  const eyes = [];
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), eyeM); e.position.set(0.66 * sx, 0.24, 0.42); eyes.push(e);
    const brow = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 6, 0, TAU, 0, Math.PI / 2), mat); brow.scale.set(1.1, 0.45, 1.3); brow.position.set(0.58 * sx, 0.36, 0.38); head.add(brow);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshStandardMaterial({color: 0x0a0806})); nose.position.set(0.28 * sx, 0.18, 1.12); head.add(nose);
  }
  const tm = new THREE.MeshStandardMaterial({color: 0x23101a, roughness: 0.45}), tongue = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 1, 6), tm); stem.rotation.x = Math.PI / 2; stem.position.z = 0.5; tongue.add(stem);
  for (const sx of [-1, 1]) { const f = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.04, 0.45, 5), tm); f.rotation.set(Math.PI / 2, 0, -0.45 * sx); f.position.set(0.09 * sx, 0, 1.15); tongue.add(f); }
  tongue.position.set(0, -0.08, 0.9);
  head.add(skull, jawPiv, mouth, tongue, ...eyes);
  const grp = new THREE.Group(); grp.add(body, head); scene.add(grp);
  Object.assign(SNAKE, {grp, geo: g, head, skull, jaw: jawPiv, tongue, mat, eyeM, mouth});
  setSnakeType(SNAKE.type);
}
function setSnakeType(k) {
  SNAKE.type = SNAKE_TYPES[k] ? k : 'ball'; SNAKE.keepProg = SNAKE.prog;
  localStorage.setItem('bc_snake', SNAKE.type);
  for (const b of document.querySelectorAll('#snaketypes [data-st]')) { const on = b.dataset.st === SNAKE.type; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  if (!SNAKE.mat) return;
  const T = SNAKE_TYPES[SNAKE.type];
  SNAKE.mat.map?.dispose(); SNAKE.mat.map = snakeSkin(SNAKE.type);
  SNAKE.mat.roughness = T.rough; SNAKE.mat.clearcoat = T.coat; SNAKE.mat.iridescence = T.irid ? 1 : 0; SNAKE.mat.iridescenceIOR = 1.6; SNAKE.mat.iridescenceThicknessRange = [250, 650];
  SNAKE.mat.needsUpdate = true; SNAKE.eyeM.color.setHex(T.eye);
  SNAKE.skull.scale.set(...T.head); SNAKE.jaw.parent && (SNAKE.jaw.scale.set(1, 1, 1));
  const [hx, hy, hz] = T.head; SNAKE.head.children.forEach(o => { if (o !== SNAKE.skull) { o.userData.p0 ??= o.position.clone(); o.position.set(o.userData.p0.x * hx / 0.9, o.userData.p0.y * hy / 0.55, o.userData.p0.z * hz / 1.35); } });
  SNAKE.jaw.children[0].scale.set(0.99 * hx, 0.8 * hy, 0.99 * hz); SNAKE.mouth.scale.set(hx * 0.95, hz * 0.95, 1);
}
// where its front end goes for each thing it does, as points in her chest's frame (x: her left, y: up, z: forward),
// after the top of her right shoulder; the head travels smoothly from one set to the next
const _sm = new THREE.Matrix4(), _sx = new THREE.Vector3(), _sy = new THREE.Vector3(), _sz = new THREE.Vector3(), _sc = new THREE.Vector3(), _sv = new THREE.Vector3();
function snakeAnchors(act, u, lift, t) {
  const ch = bonesObj.chest.matrixWorld, inv = new THREE.Matrix4().copy(ch).invert(), L = w => w.clone().applyMatrix4(inv);
  const hd = L(bonesObj.head.getWorldPosition(new THREE.Vector3())), top = L(SH_LOCAL.R[0].clone().applyMatrix4(ch).lerp(SH_LOCAL.R[1].clone().applyMatrix4(ch), 0.55));
  const P = (b, x, y, z) => new THREE.Vector3(b.x + x * u, b.y + y * u, b.z + z * u), T0 = P(top, 0, lift / u, -0.06), T1 = P(top, 0, 0.9 * lift / u, 0.08);
  const sw = Math.sin(t * 0.9), sw2 = Math.sin(t * 2.3);
  switch (act) {
    case 'look': return [T0, P(top, -0.02, lift / u, 0.2), P(hd, -0.19, -0.16, 0.4), P(hd, -0.12, -0.11, 0.56), P(hd, -0.06, -0.1, 0.46)]; // out in front of her chin, turned back to look at her // out in front, turned back to look at her
    case 'nuzzle': return [T0, T1, P(hd, -0.2, -0.12, 0.08), P(hd, -0.16, -0.05 + 0.025 * sw2, 0.13), P(hd, -0.1, -0.03 + 0.03 * sw2, 0.1 + 0.01 * sw2)];
    case 'arm': {
      const A = n => L(bonesObj[n].getWorldPosition(new THREE.Vector3())), a = A('upperArm_R'), e = A('forearm_R'), h = A('hand_R'), d = h.clone().sub(e).normalize();
      const up = new THREE.Vector3(0, 1, 0).multiplyScalar(lift * 0.85);
      return [T0, a.clone().add(up), e.clone().add(up), h.clone().add(up), h.clone().add(up).addScaledVector(d, 0.14 * u)];
    }
    case 'hiss': return [T0, P(top, -0.05, lift / u, 0.14), P(top, -0.16, 0.18, 0.34), P(top, -0.2, 0.38, 0.44), P(top, -0.18, 0.44, 0.58)]; // rearing up beside her, off her right shoulder
    case 'taste': return [T0, T1, P(hd, -0.22, -0.02, 0.12), P(hd, -0.2 + 0.05 * sw, 0.08, 0.26), P(hd, -0.18 + 0.09 * sw, 0.12 + 0.03 * sw2, 0.38)];
    case 'nap': return [T0, P(top, -0.02, lift / u, 0.08), P(top, -0.1, lift / u - 0.01, 0.02), P(top, -0.15, lift / u - 0.02, -0.07), P(top, -0.1, lift / u - 0.02, -0.13)]; // curled back on top of her shoulder
    case 'charm': {
      // it follows her hand wherever she leads it, its head held just above her fingers
      const h = L(bonesObj.hand_L.getWorldPosition(new THREE.Vector3()));
      return [T0, P(top, -0.03, lift / u, 0.2), P(top, 0.12, -0.06, 0.4), P(h, -0.1, 0.07, -0.03), P(h, 0, 0.09, 0.08)]; // across in front of her chest, below her chin
    }
    case 'peek': {
      // round behind her neck, then its head pops out by one ear, hides again, and pops out by the other
      const lt = (SNAKE.t - SNAKE.at) % 8, w = lt % 2, side = [0, 1, 0, -1][Math.floor(lt / 2)] * s3(w / 0.5) * s3((2 - w) / 0.4);
      return [T0, P(top, -0.02, lift / u, -0.12), P(hd, -0.15, -0.14, -0.17), P(hd, -0.02, -0.04, -0.21), P(hd, 0.21 * side, 0.03, -0.17 + 0.17 * Math.abs(side))];
    }
    case 'boop': {
      // up in front of her face; every few seconds she leans in and they touch noses
      const lt = (SNAKE.t - SNAKE.at) % 4, b = kf(lt, [[0, 0], [1.2, 0], [1.8, 1], [2.4, 1], [3.1, 0]]);
      return [T0, P(top, -0.02, lift / u, 0.2), P(hd, -0.19, -0.12, 0.4), P(hd, -0.1, 0.0, 0.48 - 0.06 * b), P(hd, -0.03, 0.05, 0.36 - 0.13 * b)];
    }
    case 'sway': {
      const s1 = Math.sin((SNAKE.t - SNAKE.at) * 1.3);
      return [T0, T1, P(hd, -0.24 + 0.06 * s1, -0.04, 0.12), P(hd, -0.24 + 0.12 * s1, 0.06, 0.24), P(hd, -0.22 + 0.18 * s1, 0.12 + 0.02 * s1, 0.34)];
    }
    case 'yawn': return [T0, T1, P(hd, -0.22, -0.06, 0.1), P(hd, -0.21, 0.02, 0.2), P(hd, -0.19, 0.06, 0.3)];
    default: return [T0, T1, P(hd, -0.2, -0.1, 0.06), P(hd, -0.19, -0.08, 0.12), P(hd, -0.17, -0.06, 0.16)];
  }
}
// the path: a winding trail over the floor to her left foot, then each coil, then over the shoulder to where the
// head is going. Each point carries the direction its belly faces.
function snakePath(R, Ls, dt) {
  const u = SK.pelvis.u, pts = [], ins = [], sec = SNAKE.sec, tight = 0.92 - 0.2 * SNAKE.tight;
  let ang = 0;
  const outD = new THREE.Vector3(Math.cos(ROOT.yaw), 0, -Math.sin(ROOT.yaw)); // her left, where the outside of her left leg is
  for (const [b, turns, how] of SNAKE_SEG) {
    const S = sec[b], bo = bonesObj[b]; if (!S || !bo) continue;
    _sm.copy(bo.matrixWorld); _sm.extractBasis(_sx, _sy, _sz); _sx.normalize(); _sy.normalize(); _sz.normalize();
    // wind the same way round her everywhere: if this bone's frame is mirrored about the vertical, flip it
    if (_sv.crossVectors(_sx, _sz).y > 0) _sz.negate();
    const up = _sy.y >= 0, n = Math.max(10, Math.ceil(48 * turns)), a0 = b === 'pelvis' ? 0.5 : 0.08, a1 = b === 'chest' ? 0.72 : 0.94; // round her hips, not low across them
    for (let k = 0; k <= n; k++) {
      const f = k / n, fy = a0 + (a1 - a0) * f, y = up ? S.lo + (S.hi - S.lo) * fy : S.hi - (S.hi - S.lo) * fy;
      const si = Math.min(S.sl.length - 1, Math.max(0, ((y - S.lo) / (S.hi - S.lo)) * S.sl.length - 0.5)), i0 = Math.floor(si), i1 = Math.min(S.sl.length - 1, i0 + 1), w = si - i0;
      const Lo = S.sl[i0], Hi = S.sl[i1], cx = Lo[0] + (Hi[0] - Lo[0]) * w, cz = Lo[1] + (Hi[1] - Lo[1]) * w, rx = Lo[2] + (Hi[2] - Lo[2]) * w + R * tight, rz = Lo[3] + (Hi[3] - Lo[3]) * w + R * tight;
      _sc.set(cx, y, cz).applyMatrix4(_sm);
      // each coil picks up where the last one left off (measured in this bone's own frame), so there is no kink
      if (k === 0 && how) { const oa = Math.atan2(outD.dot(_sz) / rz, outD.dot(_sx) / rx); ang = how === 'endOut' ? oa - TAU * turns : oa; }
      else if (k === 0 && pts.length) { _sv.subVectors(pts[pts.length - 1], _sc); ang = Math.atan2(_sv.dot(_sz) / rz, _sv.dot(_sx) / rx); }
      const th = ang + TAU * turns * f, c = Math.cos(th), s = Math.sin(th);
      const p = _sc.clone().addScaledVector(_sx, c * rx).addScaledVector(_sz, s * rz);
      pts.push(p); ins.push(_sv.subVectors(_sc, p).normalize().clone());
    }
  }
  if (!pts.length || !SH_LOCAL.R) return null;
  // over the right shoulder to where the head is going (eased from one place to the next, in her chest's frame)
  const ch = bonesObj.chest.matrixWorld, lift = (LIMB_R.shoulder_R ?? 0.05) + R * 0.95;
  const goal = snakeAnchors(SNAKE.act === 'climb' || SNAKE.act === 'hug' ? 'rest' : SNAKE.act, u, lift, SNAKE.t);
  if (!SNAKE.anc) SNAKE.anc = goal.map(v => v.clone());
  const k = 1 - Math.exp(-dt * (['nuzzle', 'taste', 'peek', 'boop', 'sway'].includes(SNAKE.act) ? 3.5 : SNAKE.act === 'charm' ? 2.5 : 1.6));
  for (let i = 0; i < goal.length; i++) SNAKE.anc[i].lerp(goal[i], i === 0 ? 1 : k);
  _sm.copy(ch).extractBasis(_sx, _sy, _sz); _sy.normalize();
  for (const a of SNAKE.anc) { pts.push(a.clone().applyMatrix4(ch)); ins.push(_sy.clone().negate()); }
  // the floor trail leading in to the first coil
  const yw = ROOT.yaw, fw = new THREE.Vector3(Math.sin(yw), 0, Math.cos(yw)), lf = new THREE.Vector3(Math.cos(yw), 0, -Math.sin(yw));
  const st = pts[0].clone(); st.y = R; const away = lf.clone().multiplyScalar(0.75).addScaledVector(fw, 0.65).normalize(), side = new THREE.Vector3(away.z, 0, -away.x);
  // the rest of it lies coiled in a loose pile on the floor beside her, its tail in the middle, so even a six-metre
  // python stays close by instead of stretching across the room
  const F = Ls + 0.4 * u, floor = [], fin = [], dn = new THREE.Vector3(0, -1, 0);
  const lead = Math.min(F * 0.5, 0.5 * u), rest = F - lead, sp = 2.3 * R, r0 = 1.3 * R, gk = sp / TAU;
  const thMax = (-r0 + Math.sqrt(r0 * r0 + 2 * gk * rest)) / gk, rMax = r0 + gk * thMax;
  const C = st.clone().addScaledVector(away, lead + rMax), a1 = away.clone().negate(), ns = Math.ceil(thMax / TAU * 36) + 6;
  for (let k = 0; k <= ns; k++) { const th = thMax * k / ns, r = r0 + gk * th, ph = th - thMax; const q = C.clone().addScaledVector(a1, Math.cos(ph) * r).addScaledVector(side, Math.sin(ph) * r); q.y = R; floor.push(q); fin.push(dn); }
  const E = floor[floor.length - 1], ctl = E.clone().addScaledVector(side, lead * 0.6);
  for (let k = 1; k <= 16; k++) { const t = k / 17, q = E.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(ctl, 2 * (1 - t) * t).addScaledVector(st, t * t); q.y = R; floor.push(q); fin.push(dn); }
  return [floor.concat(pts), fin.concat(ins)];
}
// ---- roaming: a closed tour over her whole body that it travels round and round. Each wrap is a spiral round one
// bone, its height given bottom to top as she stands at rest; it carries on from wherever the last one ended.
const posmod = (a, m) => ((a % m) + m) % m;
function snakeWrap(pts, ins, b, fa, fb, R, o) {
  const S = SNAKE.sec[b], bo = bonesObj[b]; if (!S || !bo) return;
  _sm.copy(bo.matrixWorld); _sm.extractBasis(_sx, _sy, _sz); _sx.normalize(); _sy.normalize(); _sz.normalize();
  if (S.flip) _sz.negate();
  const ex = 0.92 + (o.ex ?? 0), K = S.sl.length;
  const ring = f => {
    const y = S.up ? S.lo + (S.hi - S.lo) * f : S.hi - (S.hi - S.lo) * f, si = Math.min(K - 1, Math.max(0, ((y - S.lo) / (S.hi - S.lo)) * K - 0.5)), i0 = Math.floor(si), i1 = Math.min(K - 1, i0 + 1), w = si - i0;
    const Lo = S.sl[i0], Hi = S.sl[i1];
    return [new THREE.Vector3(Lo[0] + (Hi[0] - Lo[0]) * w, y, Lo[1] + (Hi[1] - Lo[1]) * w).applyMatrix4(_sm), Lo[2] + (Hi[2] - Lo[2]) * w + R * ex, Lo[3] + (Hi[3] - Lo[3]) * w + R * ex];
  };
  let [c0, rx0, rz0] = ring(fa), ph0 = o.ph ?? 0;
  if (o.ph === undefined && pts.length) { _sv.subVectors(pts[pts.length - 1], c0); ph0 = Math.atan2(_sv.dot(_sz) / rz0, _sv.dot(_sx) / rx0); }
  const dir = o.dir ?? 1, turns = o.turns ?? 0;
  const dPh = o.to !== undefined ? (dir > 0 ? posmod(o.to - ph0, TAU) : -posmod(ph0 - o.to, TAU)) + dir * TAU * turns : dir * TAU * turns;
  const n = Math.max(6, Math.ceil(Math.abs(dPh) / TAU * 44 + Math.abs(fb - fa) * 10));
  for (let k = 0; k <= n; k++) {
    const [c, rx, rz] = ring(fa + (fb - fa) * k / n), th = ph0 + dPh * k / n;
    const q = c.clone().addScaledVector(_sx, Math.cos(th) * rx).addScaledVector(_sz, Math.sin(th) * rz);
    pts.push(q); ins.push(c.sub(q).normalize());
  }
}
// push points out of her (the same simple shapes the braid rests on), so no stretch of it cuts through her
function snakePushOut(pts, ins, from, to, R) {
  const cols = hairColliders(bonesObj), v = new THREE.Vector3(), l = new THREE.Vector3();
  for (let i = from; i < to; i++) {
    const p = pts[i];
    for (const c of cols) {
      const br = Math.sqrt(c.bR2) + R; if ((p.x - c.bx) ** 2 + (p.y - c.by) ** 2 + (p.z - c.bz) ** 2 > br * br) continue;
      if (c.a) {
        const ax = c.a[0], ay = c.a[1], az = c.a[2], dx = c.b[0] - ax, dy = c.b[1] - ay, dz = c.b[2] - az, L2 = dx * dx + dy * dy + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy + (p.z - az) * dz) / L2));
        v.set(p.x - ax - dx * t, p.y - ay - dy * t, p.z - az - dz * t); const d = v.length(), rr = c.r + R * 0.95;
        if (d < rr && d > 1e-6) { p.addScaledVector(v, (rr - d) / d); ins[i].copy(v).negate().normalize(); }
      } else {
        const ie = c.ie, me = c.me;
        l.set(p.x, p.y, p.z).applyMatrix4(_sm.fromArray(ie));
        const sc = Math.hypot(me[0], me[1], me[2]) || 1, rx = c.r[0] + R / sc, ry = c.r[1] + R / sc, rz = c.r[2] + R / sc;
        const qx = (l.x - c.c[0]) / rx, qy = (l.y - c.c[1]) / ry, qz = (l.z - c.c[2]) / rz, d = Math.hypot(qx, qy, qz);
        if (d < 1 && d > 1e-6) {
          l.set(c.c[0] + qx / d * rx, c.c[1] + qy / d * ry, c.c[2] + qz / d * rz).applyMatrix4(_sm.fromArray(me));
          ins[i].copy(p).sub(l).normalize(); p.copy(l);
        }
      }
    }
  }
}
function snakeRoamPath(R, Ls, route) {
  if (!SH_LOCAL.R || !SH_LOCAL.L) return null;
  const u = SK.pelvis.u, pts = [], ins = [], yw = ROOT.yaw, fw = new THREE.Vector3(Math.sin(yw), 0, Math.cos(yw)), lf = new THREE.Vector3(Math.cos(yw), 0, -Math.sin(yw));
  const ch = bonesObj.chest.matrixWorld, cy = new THREE.Vector3().setFromMatrixColumn(ch, 1).normalize(), down = cy.clone().negate();
  const W = (b, fa, fb, o) => snakeWrap(pts, ins, b, fa, fb, R, o), add = (p, n) => { pts.push(p); ins.push(n.clone()); };
  const shTop = (sd, up) => SH_LOCAL[sd][0].clone().lerp(SH_LOCAL[sd][1], 0.55).applyMatrix4(ch).addScaledVector(cy, (LIMB_R['shoulder_' + sd] ?? 0.05) + R * (0.95 + up));
  const wp = n => bonesObj[n].getWorldPosition(new THREE.Vector3()), back = -Math.PI / 2;
  const sh = (sd, up = 0) => add(shTop(sd, up), down), nape = () => add(wp('neck').lerp(wp('head'), 0.3).addScaledVector(fw, -((LIMB_R.neck ?? 0.05) + R)), fw);
  // an arm out to the wrist and back up over its own coils
  const arm = (sd, t1 = 1, t2 = 0.5) => { W('upperArm_' + sd, 0.9, 0.12, {turns: t1}); W('forearm_' + sd, 0.9, 0.1, {turns: t1}); W('forearm_' + sd, 0.1, 0.9, {turns: t2, ex: 1.6}); W('upperArm_' + sd, 0.12, 0.9, {turns: t2, ex: 1.6}); };
  // every route starts up her left leg and ends down her right one, then round the floor behind her heels
  switch (route) {
    case 'roamtwist': // tight corkscrews up one side and down the other, over her shoulders behind her neck
      W('shin_L', 0.08, 0.9, {turns: 2.5}); W('thigh_L', 0.1, 0.7, {turns: 2}); W('pelvis', 0.55, 0.85, {turns: 1}); W('abdomen', 0.15, 0.5, {to: back, turns: 1}); W('chest', 0.1, 0.72, {to: back - 0.45, dir: -1});
      sh('R'); nape(); sh('L');
      W('chest', 0.72, 0.1, {to: back + 0.45, dir: -1}); W('abdomen', 0.5, 0.15, {turns: 1}); W('pelvis', 0.85, 0.55, {turns: 1}); W('thigh_R', 0.7, 0.1, {turns: 2}); W('shin_R', 0.9, 0.08, {turns: 2.5});
      break;
    case 'roamarms': // straight up her leg and back, then long coils down each arm in turn
      W('shin_L', 0.08, 0.9, {turns: 0.4}); W('thigh_L', 0.1, 0.7, {turns: 0.4}); W('abdomen', 0.15, 0.5, {to: back, turns: 0}); W('chest', 0.1, 0.72, {to: back + 0.45, dir: 1});
      sh('L'); arm('L', 1.75, 0.75); sh('L', 1); nape(); sh('R', 1); arm('R', 1.75, 0.75); sh('R');
      W('chest', 0.72, 0.1, {to: back, dir: 1}); W('abdomen', 0.5, 0.15, {turns: 0}); W('thigh_R', 0.7, 0.1, {turns: 0.4}); W('shin_R', 0.9, 0.08, {turns: 0.4});
      break;
    case 'roamback': // side to side across her back in long S-bends, over her right shoulder and down her side
      W('shin_L', 0.08, 0.9, {turns: 0.75}); W('thigh_L', 0.1, 0.7, {turns: 0.75}); W('pelvis', 0.55, 0.85, {to: back + 0.9, dir: -1});
      W('abdomen', 0.15, 0.35, {to: back - 0.9, dir: -1}); W('abdomen', 0.35, 0.6, {to: back + 0.9, dir: 1});
      W('chest', 0.1, 0.3, {to: back - 0.9, dir: -1}); W('chest', 0.3, 0.5, {to: back + 0.9, dir: 1}); W('chest', 0.5, 0.72, {to: back - 0.9, dir: -1});
      sh('R'); W('chest', 0.72, 0.1, {to: -Math.PI + 0.25, dir: -1}); W('abdomen', 0.5, 0.15, {turns: 0}); W('pelvis', 0.85, 0.55, {turns: 0});
      W('thigh_R', 0.7, 0.1, {turns: 0.75}); W('shin_R', 0.9, 0.08, {turns: 0.75});
      break;
    case 'roamlegs': { // a figure of eight round her legs, crossing behind her knees
      const kb = wp('shin_L').add(wp('shin_R')).multiplyScalar(0.5).addScaledVector(fw, -0.13 * u); kb.y += 0.04 * u;
      W('shin_L', 0.08, 0.85, {turns: 1.5}); W('thigh_L', 0.05, 0.4, {turns: 0.75}); add(kb, fw);
      W('thigh_R', 0.4, 0.05, {turns: 0.75}); W('shin_R', 0.85, 0.08, {turns: 1.5});
      break;
    }
    case 'roamwaist': // round and round her waist like a belt, a second layer over the first on the way down
      W('shin_L', 0.08, 0.9, {turns: 0.75}); W('thigh_L', 0.1, 0.7, {turns: 0.75}); W('pelvis', 0.55, 0.85, {turns: 1});
      W('abdomen', 0.15, 0.45, {turns: 2.5}); W('abdomen', 0.45, 0.2, {turns: 1.5, ex: 1.6}); W('pelvis', 0.85, 0.55, {turns: 1});
      W('thigh_R', 0.7, 0.1, {turns: 0.75}); W('shin_R', 0.9, 0.08, {turns: 0.75});
      break;
    default: // the whole tour: legs, hips, waist, back, both arms, behind her neck
      W('shin_L', 0.08, 0.9, {turns: 1.5}); W('thigh_L', 0.1, 0.7, {turns: 1.25});
      W('pelvis', 0.55, 0.85, {turns: 0.75}); W('abdomen', 0.15, 0.5, {to: back, turns: 0.75}); W('chest', 0.1, 0.72, {to: back - 0.45, dir: -1});
      sh('R'); arm('R'); sh('R', 1); nape(); sh('L', 1); arm('L'); sh('L');
      W('chest', 0.72, 0.1, {to: back + 0.45, dir: -1}); W('abdomen', 0.5, 0.15, {turns: 0.75}); W('pelvis', 0.85, 0.55, {turns: 0.75});
      W('thigh_R', 0.7, 0.1, {turns: 1.25}); W('shin_R', 0.9, 0.08, {turns: 1.5});
  }
  snakePushOut(pts, ins, 0, pts.length, R);
  // round the floor behind her heels back to her left foot; wider for a long snake, so its tail never meets its head
  let body = 0; for (let i = 1; i < pts.length; i++) body += pts[i].distanceTo(pts[i - 1]);
  const C = wp('foot_L').add(wp('foot_R')).multiplyScalar(0.5); C.y = R;
  const rho = Math.min(1.8 * u, Math.max(0.38 * u, (Ls * 1.35 - body) / Math.PI)), nf = Math.max(24, Math.ceil(rho / u * 40)), dn = new THREE.Vector3(0, -1, 0);
  for (let k = 0; k <= nf; k++) {
    const a = Math.PI * k / nf, r = rho + 0.05 * u * Math.sin(a * 7);
    add(C.clone().addScaledVector(lf, -Math.cos(a) * r).addScaledVector(fw, -Math.sin(a) * r), dn);
  }
  return [pts, ins];
}
function setSnake(on) {
  SNAKE.on = on; $('snaketog') && ($('snaketog').checked = on);
  for (const id of ['snaketypes', 'snakesizebox', 'snakeacts', 'snakepovbox']) if ($(id)) $(id).hidden = !on;
  if (!on && POV.on && POV.mode === 'snake') setPOV(false);
  if (on) {
    if (!SNAKE.grp) buildSnake();
    snakeMeasure(); SNAKE.s = 0; SNAKE.t = 0; SNAKE.anc = null; SNAKE.grp.visible = true;
    if (ACT.cur || ACT.at) actCancel();
    snakeAct('climb');
  } else {
    if (SNAKE.grp) SNAKE.grp.visible = false;
    if (String(G.motion).startsWith('snake')) startMotion('idle');
  }
}
function snakeAct(a) {
  const was = SNAKE.act;
  const isR = x => String(x).startsWith('roam');
  if (a !== was && (isR(a) || isR(was)) && SNAKE.geo && SNAKE.grp?.visible && SNAKE.t > 0) {
    SNAKE.snap = SNAKE.geo.attributes.position.array.slice(); SNAKE.snapH = [SNAKE.head.position.clone(), SNAKE.head.quaternion.clone()]; SNAKE.bt = 0;
    if (isR(a)) SNAKE.roamInit = true; else SNAKE.fromRoam = true;
  }
  if (isR(a) && !SNAKE.snap) SNAKE.roamInit = true;
  SNAKE.act = a; SNAKE.at = SNAKE.t;
  if (a === 'climb') { SNAKE.s = 0; SNAKE.anc = null; }
  for (const b of document.querySelectorAll('#snakeacts [data-sa]')) { const on = b.dataset.sa === a; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  startMotion(isR(a) ? 'snakeroam' : {charm: 'snakecharm', peek: 'snakepeek', boop: 'snakeboop', sway: 'snakesway', yawn: 'snakepet', climb: 'snakepet', rest: 'snakepet', look: 'snakelook', nuzzle: 'snakenuzzle', arm: 'snakearm', taste: 'snakepet', hiss: 'snakehiss', hug: 'snakehug', nap: 'snakepet'}[a] ?? 'snakepet');
}
function stepSnake(dt) {
  if (!SNAKE.on || !SK || !SNAKE.grp) return;
  if (!SNAKE.sec) snakeMeasure(); if (!SNAKE.sec) return;
  rig.updateMatrixWorld(true);
  SNAKE.t += dt;
  const TY = SNAKE_TYPES[SNAKE.type], u = SK.pelvis.u, H = 1.75 * u, R = TY.R * H * SNAKE.size, Ls = snakeLen(TY) * H * SNAKE.size, N = SNAKE.N, RN = SNAKE.RN, act = SNAKE.act, lt = SNAKE.t - SNAKE.at;
  SNAKE.tight += ((act === 'hug' ? 0.75 + 0.25 * Math.sin(lt * 1.4) : 0) - SNAKE.tight) * Math.min(1, dt * 2);
  SNAKE.jawK += ((act === 'hiss' ? (lt % 3.2 < 2.2 ? 1 : 0.15) : act === 'yawn' ? kf(lt % 7, [[0, 0], [1, 0], [2.4, 1.65], [3.6, 1.65], [4.4, 0]]) : 0) - SNAKE.jawK) * Math.min(1, dt * (act === 'yawn' ? 3 : 7));
  SNAKE.hoodK += ((act === 'hiss' && TY.hood ? 1 : 0) - SNAKE.hoodK) * Math.min(1, dt * 3);
  const roam = act.startsWith('roam'), PI_ = roam ? snakeRoamPath(R, Ls, act) : snakePath(R, Ls, dt); if (!PI_) return;
  const [P, IN] = PI_;
  if (roam) { P.push(P[0].clone()); IN.push(IN[0].clone()); } // a closed loop
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + P[i].distanceTo(P[i - 1]));
  const tot = cum[cum.length - 1], start = Ls, goal = tot - 0.01;
  // climbing it glides in at an unhurried pace, slowing as it reaches her shoulder; after that its head follows
  // wherever the thing it is doing takes it
  if (roam) {
    // round and round, never stopping: a little quicker along her limbs' straight runs, easing in the turns
    if (SNAKE.roamInit) { let bi = 0, bd = Infinity; for (let i = 0; i < P.length; i++) { const d = P[i].distanceToSquared(SNAKE.head.position); if (d < bd) { bd = d; bi = i; } } SNAKE.s = cum[bi]; SNAKE.roamInit = false; } // it carries on from wherever its head is
    SNAKE.s = posmod(SNAKE.s + 0.17 * u * (1 + 0.2 * Math.sin(SNAKE.t * 0.6)) * dt, tot);
  } else {
  if (SNAKE.fromRoam) { SNAKE.s = goal; SNAKE.fromRoam = false; }
  if (SNAKE.keepProg !== undefined) { if (act === 'climb') SNAKE.s = start + SNAKE.keepProg * (goal - start); SNAKE.keepProg = undefined; } // a new kind or size keeps its place on the way up
  if (!SNAKE.s) SNAKE.s = start;
  const v = act === 'climb' ? 0.16 * u * (0.35 + 0.65 * s3((goal - SNAKE.s) / (0.6 * u))) : 0.45 * u;
  SNAKE.s = Math.max(start, SNAKE.s + Math.max(-v * dt, Math.min(v * dt, goal - SNAKE.s)));
  if (act === 'climb' && SNAKE.s >= goal - 0.002 * u) snakeAct('rest');
  }
  SNAKE.prog = act === 'climb' ? (SNAKE.s - start) / Math.max(1e-3, goal - start) : 1;
  const breath = act === 'nap' ? 0.03 : 0.015, hs = SNAKE.s;
  let seg = 0;
  const at = (s, out, outIn) => {
    s = roam ? posmod(s, tot) : Math.max(0, Math.min(tot, s)); while (seg > 0 && cum[seg] > s) seg--; while (seg < P.length - 2 && cum[seg + 1] < s) seg++;
    const d = cum[seg + 1] - cum[seg] || 1, f = (s - cum[seg]) / d; out.copy(P[seg]).lerp(P[seg + 1], f); outIn.copy(IN[seg]).lerp(IN[seg + 1], f).normalize(); return out;
  };
  const sp = [], si = [];
  for (let i = 0; i < N; i++) { const a = new THREE.Vector3(), b = new THREE.Vector3(), q = hs - Ls * i / (N - 1); if (roam && q < 0 && hs - Ls * (i - 1) / (N - 1) >= 0) seg = P.length - 2; at(q, a, b); sp.push(a); si.push(b); }
  // smooth the belly directions along the body so the rings never twist suddenly
  for (let pass = 0; pass < 2; pass++) for (let i = 1; i < N - 1; i++) si[i].add(si[i - 1]).add(si[i + 1]).normalize();
  const pos = SNAKE.geo.attributes.position.array, nor = SNAKE.geo.attributes.normal.array, uvA = SNAKE.geo.attributes.uv.array;
  const T = new THREE.Vector3(), D = new THREE.Vector3(), Sd = new THREE.Vector3(), d = new THREE.Vector3(), hood = SNAKE.hoodK;
  let ulen = 0;
  for (let i = 0; i < N; i++) {
    T.subVectors(sp[Math.max(0, i - 1)], sp[Math.min(N - 1, i + 1)]); if (T.lengthSq() < 1e-12) T.set(0, 0, 1); T.normalize();
    // back (dorsal) points away from the belly side, the sides across it
    D.copy(si[i]).negate().addScaledVector(T, si[i].dot(T)); if (D.lengthSq() < 1e-8) D.set(0, 1, 0); D.normalize(); Sd.crossVectors(T, D);
    const f = i / (N - 1), lenF = Ls / (TY.len * H), body = (f * lenF);
    let r = R * (f < 0.04 ? 0.66 + 0.34 * s3(f / 0.04) : 1) * (1 + breath * Math.sin(SNAKE.t * 1.3 - f * 9));
    const tailStart = TY.len / (TY.len + 1.05) * 0.0 + 0.55;
    r *= f > tailStart ? Math.max(0.05, 1 - s3((f - tailStart) / (1 - tailStart)) * 0.95) : 1;
    // the cobra spreads its hood: the ribs just behind the head fan out sideways, the neck flattening
    const hk = hood * Math.max(0, Math.sin(Math.min(1, f / 0.09) * Math.PI)) * (f < 0.09 ? 1 : 0);
    if (i > 0) ulen += sp[i].distanceTo(sp[i - 1]);
    for (let j = 0; j <= RN; j++) {
      const a = TAU * j / RN, c = Math.cos(a), s = Math.sin(a), k = 3 * (i * (RN + 1) + j);
      // a slightly flattened belly, the sides full
      const rr = r * (c < 0 ? 1 - 0.18 * c * c : 1), sx = 1 + 1.6 * hk, dy = 1 - 0.45 * hk;
      d.set(0, 0, 0).addScaledVector(D, c * dy).addScaledVector(Sd, s * sx);
      pos[k] = sp[i].x + d.x * rr; pos[k + 1] = sp[i].y + d.y * rr; pos[k + 2] = sp[i].z + d.z * rr;
      d.set(0, 0, 0).addScaledVector(D, c / dy).addScaledVector(Sd, s / sx).normalize();
      nor[k] = d.x; nor[k + 1] = d.y; nor[k + 2] = d.z;
      const q = 2 * (i * (RN + 1) + j); uvA[q] = ulen / (R * 36); uvA[q + 1] = j / RN + 0.5;
    }
  }
  const A = SNAKE.geo.attributes; A.position.needsUpdate = A.normal.needsUpdate = A.uv.needsUpdate = true; SNAKE.geo.computeBoundingSphere();
  // the head rides the front of the body, pointing the way it is going, its chin level with its belly side
  const hd = SNAKE.head, fwd = T.subVectors(sp[0], sp[4]).normalize(), dn = si[0].clone();
  const ya = dn.negate().addScaledVector(fwd, dn.dot(fwd) * -1); if (ya.lengthSq() < 1e-6) ya.set(0, 1, 0); ya.normalize();
  const xa = new THREE.Vector3().crossVectors(ya, fwd).normalize(); ya.crossVectors(fwd, xa);
  hd.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xa, ya, fwd));
  hd.position.copy(sp[0]).addScaledVector(fwd, R * 0.85); hd.scale.setScalar(R * 1.05);
  // switching to or from roaming, it glides from where it was instead of jumping
  if (SNAKE.snap) {
    SNAKE.bt += dt; const e = s3(SNAKE.bt / 0.9), sn = SNAKE.snap;
    for (let k = 0; k < pos.length; k++) pos[k] = sn[k] + (pos[k] - sn[k]) * e;
    hd.position.lerpVectors(SNAKE.snapH[0], hd.position, e); hd.quaternion.slerpQuaternions(SNAKE.snapH[1], hd.quaternion.clone(), e);
    SNAKE.geo.computeBoundingSphere(); if (e >= 1) SNAKE.snap = null;
  }
  // where she looks to follow it (her own turn of the head and how far she tips it down)
  { const hp = bonesObj.head.getWorldPosition(new THREE.Vector3()), dd = hd.position.clone().sub(hp), lfv = new THREE.Vector3(Math.cos(ROOT.yaw), 0, -Math.sin(ROOT.yaw)), fwv = new THREE.Vector3(Math.sin(ROOT.yaw), 0, Math.cos(ROOT.yaw));
    const xl = dd.dot(lfv), zf = dd.dot(fwv), ly = Math.max(-1.0, Math.min(1.0, Math.atan2(xl, Math.max(zf, -0.2 * Math.abs(xl))))), lx = Math.max(-0.4, Math.min(0.8, Math.atan2(-dd.y, Math.hypot(xl, zf) + 0.05 * u)));
    const k = Math.min(1, dt * 3); SNAKE.lkY += (ly - SNAKE.lkY) * k; SNAKE.lkX += (lx - SNAKE.lkX) * k; }
  SNAKE.jaw.rotation.x = 0.75 * SNAKE.jawK; SNAKE.mouth.visible = SNAKE.jawK > 0.04; // the inside of the mouth only shows when it opens
  // the tongue: a quick double flick every couple of seconds, more often when it is tasting the air, never asleep
  const per = act === 'taste' ? 0.9 : roam ? 1.8 : act === 'nap' || (act === 'yawn' && SNAKE.jawK > 0.05) ? 1e9 : act === 'hiss' ? 1.1 : act === 'charm' ? 1.6 : 2.6, fl = SNAKE.t % per, out = fl < 0.42 ? Math.sin(fl / 0.42 * Math.PI) * (0.7 + 0.3 * Math.sin(fl * 30)) : 0;
  SNAKE.tongue.visible = out > 0.02; SNAKE.tongue.scale.set(1, 1, 0.2 + 1.2 * out); SNAKE.tongue.rotation.x = 0.25 * Math.sin(fl * 44) * out - 0.2 * SNAKE.jawK;
}
SNAKE.type = SNAKE_TYPES[localStorage.getItem('bc_snake')] ? localStorage.getItem('bc_snake') : 'ball';
SNAKE.size = Math.max(0.5, Math.min(1.6, +localStorage.getItem('bc_snake_size') || 1));
if ($('snakesize')) { const o = $('snakesize-o'), show = () => { if (o) o.textContent = Math.round(SNAKE.size * 100) + '%'; }; $('snakesize').value = SNAKE.size; show();
  $('snakesize').addEventListener('input', e => { SNAKE.size = +e.target.value; SNAKE.keepProg = SNAKE.prog; localStorage.setItem('bc_snake_size', SNAKE.size); show(); }); }
if ($('snaketypes')) { $('snaketypes').insertAdjacentHTML('beforeend', Object.entries(SNAKE_TYPES).map(([k, T]) => `<button class="pill" data-st="${k}">${T.name}</button>`).join('')); $('snaketypes').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (b) setSnakeType(b.dataset.st); }); setSnakeType(SNAKE.type); }
if ($('snakeacts')) { $('snakeacts').insertAdjacentHTML('beforeend', Object.entries(SNAKE_ACTS).map(([k, l]) => `<button class="pill" data-sa="${k}">${l}</button>`).join('')); $('snakeacts').addEventListener('click', e => { const b = e.target.closest('[data-sa]'); if (b && SNAKE.on) snakeAct(b.dataset.sa); }); }
// ---- a tidier left panel: every section heading and every group heading inside the scene lists folds away
// on a click; what is folded is remembered. Sections and groups start folded except Motion and Scene.
{
  const FK = 'bc_fold', fold = JSON.parse(localStorage.getItem(FK) || '{}'), save = () => localStorage.setItem(FK, JSON.stringify(fold));
  const OPEN = new Set(['Mode', 'Motion', 'Scene']);
  const make = (head, body, key, dflt, count) => {
    head.classList.add('fold'); head.setAttribute('role', 'button'); head.tabIndex = 0;
    if (count) { const n = body.querySelectorAll('button').length; if (n) head.insertAdjacentHTML('beforeend', `<span class="n">${n}</span>`); }
    const set = sh => { head.classList.toggle('shut', sh); body.hidden = sh; head.setAttribute('aria-expanded', !sh); };
    set(fold[key] ?? dflt);
    const go = () => { const sh = !head.classList.contains('shut'); fold[key] = sh; save(); set(sh); };
    head.addEventListener('click', go); head.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  };
  // group headings inside each list of activities: the pills after a heading, up to the next one
  for (const box of document.querySelectorAll('#left .acts')) {
    for (const h of [...box.querySelectorAll(':scope > .acth')]) {
      const g = document.createElement('div'); g.className = 'actg';
      while (h.nextElementSibling && !h.nextElementSibling.classList.contains('acth')) g.appendChild(h.nextElementSibling);
      h.after(g); make(h, g, (box.id || 'acts') + ':' + h.textContent.trim(), true, true);
    }
  }
  // the sections of the panel
  const area = document.querySelector('#left .scrollarea');
  for (const h of [...area.querySelectorAll(':scope > h2')]) {
    const w = document.createElement('div'); w.className = 'sec';
    while (h.nextElementSibling && h.nextElementSibling.tagName !== 'H2') w.appendChild(h.nextElementSibling);
    h.after(w); make(h, w, 'sec:' + h.textContent.trim(), !OPEN.has(h.textContent.trim()), false);
  }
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
  stepLife(dt); stepStudio(dt); U.uTime.value = performance.now() / 1000; updateHorns(); stepSnake(dt);
  stepFocus(dt); stepZoom(dt); syncZoom();
  followCam(dt);
  { // the camera may sink right down to the floor and look up, but never below it
    const d = camera.position.distanceTo(controls.target), c = (0.03 - controls.target.y) / Math.max(d, 1e-3);
    controls.maxPolarAngle = CAMH.on || CAMH.back ? Math.PI : Math.min(Math.PI * 0.85, Math.acos(Math.max(-1, Math.min(1, c)))); // not while the camera is with her (under the water too)
  }
  if (!POV.on) controls.update();
  if (rig) {
    rig.updateMatrixWorld(true);
    const pb = bonesObj.pelvis; blob.position.x = pb.position.x; blob.position.z = pb.position.z + 0.02;
    const hgt = Math.max(0, pb.position.y - (SK?.pelvis.t[1] ?? 1));
    blob.material.opacity = Math.max(0.15, 1 - hgt * 0.8);
  }
  updateEyes();
  stepPOV(dt);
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
const MKD = {mkLip: 0, mkLipC: '#b3263e', mkShadow: 0, mkShadowC: '#7a5a8c', mkShadowS: 'soft', mkLiner: 0, mkLinerC: '#141016', mkLinerS: 'wing', mkBlush: 0, mkBlushC: '#e0707a',
  mkHi: 0, mkHiC: '#fff1dc', mkCont: 0, mkContC: '#7a5442'};
const MK_SH = [['soft', 'Soft lid'], ['wing', 'Winged'], ['crease', 'Cut crease'], ['smoky', 'Smoky']], MK_LN = [['thin', 'Thin'], ['wing', 'Wing'], ['cat', 'Cat eye'], ['smudge', 'Smudged']];
function applyMakeup() {
  const p = S.p, A4 = (v, k) => v.value.set(...k.map(x => +x || 0));
  A4(U.uMkA, [p.mkShadow, p.mkLiner, p.mkBlush, p.mkHi]);
  A4(U.uMkB, [p.mkCont, p.mkLip, Math.max(0, MK_SH.findIndex(z => z[0] === p.mkShadowS)), Math.max(0, MK_LN.findIndex(z => z[0] === p.mkLinerS))]);
  for (const [u, k] of [['uMkS', 'mkShadowC'], ['uMkL', 'mkLinerC'], ['uMkBl', 'mkBlushC'], ['uMkH', 'mkHiC'], ['uMkC', 'mkContC'], ['uMkP', 'mkLipC']]) U[u].value.set(p[k] || '#000000');
}

const _hc = new THREE.Color();
const sm3 = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const SKD = {skPore: 0.5, skFrk: 0, skFrkZ: 'face', skTan: 0, skTanS: 'micro', skWet: 0};
const FRKZ = [['face', 'Face'], ['upper', 'Face and shoulders'], ['all', 'All over']], TANS = [['micro', 'Micro bikini'], ['classic', 'Classic bikini'], ['sport', 'Sporty']];
function applySkin(p = S.p, u = U) {
  u.uPore.value = p.skPore; u.uBump.value = 0.00002 + 0.00016 * p.skPore; u.uFrk.value = p.skFrk; u.uFrkZ.value = Math.max(0, FRKZ.findIndex(z => z[0] === p.skFrkZ));
  u.uTan.value = p.skTan; u.uTanS.value = Math.max(0, TANS.findIndex(z => z[0] === p.skTanS));
}
Object.assign(DEFP, MKD, SKD);
const MK_LOOKS = {none: {mkLip: 0, mkShadow: 0, mkLiner: 0, mkBlush: 0, mkHi: 0, mkCont: 0},
    natural: {mkLip: 0.35, mkLipC: '#c25a6a', mkShadow: 0.25, mkShadowC: '#b08a6a', mkShadowS: 'soft', mkLiner: 0.3, mkLinerC: '#3a2416', mkLinerS: 'thin', mkBlush: 0.3, mkBlushC: '#e8a090', mkHi: 0.2, mkHiC: '#fff1dc', mkCont: 0},
    soft: {mkLip: 0.55, mkLipC: '#c25a6a', mkShadow: 0.45, mkShadowC: '#b08a6a', mkShadowS: 'wing', mkLiner: 0.55, mkLinerC: '#3a2416', mkLinerS: 'wing', mkBlush: 0.4, mkBlushC: '#e8a090', mkHi: 0.45, mkHiC: '#ffe6c8', mkCont: 0.3, mkContC: '#7a5442'},
    glam: {mkLip: 0.85, mkLipC: '#b3263e', mkShadow: 0.6, mkShadowC: '#c8a070', mkShadowS: 'crease', mkLiner: 0.9, mkLinerC: '#141016', mkLinerS: 'wing', mkBlush: 0.45, mkBlushC: '#e0707a', mkHi: 0.6, mkHiC: '#fff1dc', mkCont: 0.45, mkContC: '#7a5442'},
    cat: {mkLip: 0.6, mkLipC: '#d6385a', mkShadow: 0.3, mkShadowC: '#8a6a4a', mkShadowS: 'soft', mkLiner: 1, mkLinerC: '#141016', mkLinerS: 'cat', mkBlush: 0.3, mkBlushC: '#e0707a', mkHi: 0.35, mkHiC: '#fff1dc', mkCont: 0.25, mkContC: '#7a5442'},
    smoky: {mkLip: 0.5, mkLipC: '#7a2a4a', mkShadow: 0.85, mkShadowC: '#2a2a2a', mkShadowS: 'smoky', mkLiner: 1, mkLinerC: '#141016', mkLinerS: 'smudge', mkBlush: 0.2, mkBlushC: '#c07080', mkHi: 0.3, mkHiC: '#f4e6ff', mkCont: 0.4, mkContC: '#5e4034'},
    bronze: {mkLip: 0.5, mkLipC: '#c25a6a', mkShadow: 0.6, mkShadowC: '#c8a070', mkShadowS: 'wing', mkLiner: 0.6, mkLinerC: '#3a2416', mkLinerS: 'wing', mkBlush: 0.35, mkBlushC: '#f09080', mkHi: 0.6, mkHiC: '#ffe6c8', mkCont: 0.6, mkContC: '#8a6450'},
    rose: {mkLip: 0.6, mkLipC: '#f0a0a8', mkShadow: 0.5, mkShadowC: '#d0a0c0', mkShadowS: 'soft', mkLiner: 0.4, mkLinerC: '#3a2416', mkLinerS: 'thin', mkBlush: 0.6, mkBlushC: '#f09080', mkHi: 0.5, mkHiC: '#ffe0ec', mkCont: 0},
    sculpt: {mkLip: 0.45, mkLipC: '#c25a6a', mkShadow: 0.35, mkShadowC: '#8a6a4a', mkShadowS: 'crease', mkLiner: 0.5, mkLinerC: '#141016', mkLinerS: 'wing', mkBlush: 0.25, mkBlushC: '#d06070', mkHi: 0.75, mkHiC: '#fff1dc', mkCont: 0.75, mkContC: '#5e4034'}};
function buildStyleTab() {
  const sw = (k, label, list) => `<div class="swatches" role="group" aria-label="${label}">${list.map(c => `<button class="sw" data-sk="${k}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}<input type="color" data-ck="${k}" aria-label="Custom ${label.toLowerCase()}"></div>`;
  const mk = [['mkLip', 'Lipstick', ['#b3263e', '#d6385a', '#8a1c2c', '#e07a7a', '#c25a6a', '#7a2a4a', '#f0a0a8', '#3a1a24']], ['mkShadow', 'Eyeshadow', ['#7a5a8c', '#b08a6a', '#3a3a5a', '#c8a070', '#5a8ab0', '#d0a0c0', '#2a2a2a', '#8a6a4a']],
    ['mkLiner', 'Eyeliner', ['#141016', '#3a2416', '#1a2a4a', '#4a1a3a']], ['mkBlush', 'Blush', ['#e0707a', '#f09080', '#d06070', '#e8a090', '#c07080']],
    ['mkHi', 'Highlighter', ['#fff1dc', '#ffe6c8', '#ffe0ec', '#f4e6ff']], ['mkCont', 'Contour', ['#7a5442', '#5e4034', '#8a6450', '#4a3028']]];
  const chipsOf = (attr, list, label) => `<div class="chips" role="group" aria-label="${label}">${list.map(([v, n]) => `<button class="chip" data-${attr}="${v}" aria-pressed="false">${n}</button>`).join('')}</div>`;
  $('tab-style').innerHTML = `<h2>Skin detail</h2>` + slider('st-skPore', 'Pores', 0, 1, 0.02, S.p.skPore, pct) +
    slider('st-skFrk', 'Freckles', 0, 1, 0.02, S.p.skFrk, pct) + chipsOf('frkz', FRKZ, 'Where the freckles are') +
    slider('st-skTan', 'Tan lines', 0, 1, 0.02, S.p.skTan, pct) + chipsOf('tans', TANS, 'Tan line shape') +
    slider('st-skWet', 'Wet look', 0, 1, 0.02, S.p.skWet, pct) + `<p class="note">Wet look adds a glossy sheen and water beads.</p>` +
    `<h2>Makeup</h2><p class="note">Looks</p><div class="chips"><button class="chip" id="mk-none">No makeup</button><button class="chip" id="mk-natural">Natural</button><button class="chip" id="mk-soft">Soft glam</button><button class="chip" id="mk-glam">Glam</button>` +
    `<button class="chip" id="mk-cat">Cat eye</button><button class="chip" id="mk-smoky">Smoky</button><button class="chip" id="mk-bronze">Bronzed</button><button class="chip" id="mk-rose">Rosy</button><button class="chip" id="mk-sculpt">Sculpted</button></div>` +
    mk.map(([k, l, cs]) => slider('st-' + k, l, 0, 1, 0.04, S.p[k] ?? 0, pct) + sw(k + 'C', l + ' colour', cs) +
      (k === 'mkShadow' ? chipsOf('mksh', MK_SH, 'Eyeshadow style') : k === 'mkLiner' ? chipsOf('mkln', MK_LN, 'Eyeliner style') : '')).join('');
  for (const k of ['skPore', 'skFrk', 'skTan', 'skWet']) $('st-' + k).addEventListener('input', e => { S.p[k] = +e.target.value; $('st-' + k + '-o').textContent = pct(S.p[k]); applySkin(); }), $('st-' + k).addEventListener('change', () => commit());
  for (const [k] of mk) $('st-' + k).addEventListener('input', e => { S.p[k] = +e.target.value; $('st-' + k + '-o').textContent = pct(S.p[k]); paint(); }), $('st-' + k).addEventListener('change', () => commit());

  $('tab-style').addEventListener('click', e => {
    const ms = e.target.closest('[data-mksh]'); if (ms) { S.p.mkShadowS = ms.dataset.mksh; paint(); syncStyle(); commit(); return; }
    const ml = e.target.closest('[data-mkln]'); if (ml) { S.p.mkLinerS = ml.dataset.mkln; paint(); syncStyle(); commit(); return; }
    const fz = e.target.closest('[data-frkz]'); if (fz) { S.p.skFrkZ = fz.dataset.frkz; applySkin(); syncStyle(); commit(); return; }
    const ts = e.target.closest('[data-tans]'); if (ts) { S.p.skTanS = ts.dataset.tans; applySkin(); syncStyle(); commit(); return; }
    const s = e.target.closest('[data-sk]'); if (s) { S.p[s.dataset.sk] = s.dataset.c; paint(); syncStyle(); commit(); return; }
    const l = e.target.id.startsWith('mk-') && MK_LOOKS[e.target.id.slice(3)]; if (l) { Object.assign(S.p, l); paint(); syncStyle(); commit(); }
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
  document.querySelectorAll('[data-mksh]').forEach(b => { const on = b.dataset.mksh === S.p.mkShadowS; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('[data-mkln]').forEach(b => { const on = b.dataset.mkln === S.p.mkLinerS; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  for (const k of ['mkLip', 'mkShadow', 'mkLiner', 'mkBlush', 'mkHi', 'mkCont']) { $('st-' + k).value = S.p[k] ?? 0; $('st-' + k + '-o').textContent = pct(S.p[k] ?? 0); }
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

// ---------------- washroom ----------------
// A tiled washroom round her: a freestanding oval bathtub with water and a floor-standing filler, a walk-in rain
// shower behind glass, a floating vanity with a vessel basin under an ornate mirror, a heated towel rail with
// towels, a bath mat and a frosted window. Surfaces use photo-scanned CC0 textures from Poly Haven (marble tiles,
// floor tiles, plaster, terry cloth), reflections come from Poly Haven's real bathroom HDRI, and the mirror and
// the rubber duck are Poly Haven CC0 models. The fixtures themselves are modelled here. The walls face inward, so
// whichever wall is between the camera and her is not drawn.
const WASH = {on: false, built: false, grp: null, env: null, envOld: null, rain: null, rainOn: false, duck: null, water: null, light: null};
const wTex = new THREE.TextureLoader();
function wMat(o, name, rx = 1, ry = 1, relief = false) {
  const m = new THREE.MeshPhysicalMaterial(o);
  if (name) for (const [k, f, srgb] of relief ? [['normalMap', 'nor', 0]] : [['map', 'diff', 1], ['normalMap', 'nor', 0], ['roughnessMap', 'rough', 0]]) {
    const t = wTex.load(`wash/${name}_${f}.jpg`, () => { m[k] = t; m.needsUpdate = true; }, undefined, () => {});
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  }
  return m;
}
const wChrome = () => new THREE.MeshStandardMaterial({color: '#e9ecef', metalness: 1, roughness: 0.07});
function wMesh(geo, mat, x, y, z, parent, shadow = true) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; (parent || WASH.grp).add(m); return m; }
function wTube(pts, r, mat, parent) { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))); return wMesh(new THREE.TubeGeometry(c, 48, r, 14), mat, 0, 0, 0, parent); }
function wLathe(pts, seg = 72) { return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg); }
function wModel(path, fit, place) {
  new GLTFLoader().load(path, g => { const o = g.scene, b = new THREE.Box3().setFromObject(o), sz = b.getSize(new THREE.Vector3()); o.scale.setScalar(fit / Math.max(sz.x, sz.y, sz.z));
    o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); place(o); WASH.grp.add(o); }, undefined, () => {});
}
// a seamless wave normal map: a few travelling sine waves of whole-number frequencies, so it tiles
function rippleTex() {
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), im = x.createImageData(n, n);
  const W = [[3, 1, 0.6, 0], [1, 4, 0.5, 1.3], [5, -2, 0.3, 2.1], [-2, 6, 0.25, 0.7], [7, 3, 0.15, 2.9]];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let dx = 0, dy = 0; for (const [a, b, amp, ph] of W) { const k = Math.cos(TAU * (a * i + b * j) / n + ph) * amp; dx += k * a; dy += k * b; }
    const nx = -dx * 0.05, ny = -dy * 0.05, l = Math.hypot(nx, ny, 1), o = 4 * (j * n + i);
    im.data[o] = (nx / l * 0.5 + 0.5) * 255; im.data[o + 1] = (ny / l * 0.5 + 0.5) * 255; im.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; im.data[o + 3] = 255;
  }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); return t;
}
function buildWash() {
  const g = new THREE.Group(); WASH.grp = g; WASH.built = true;
  const Wd = 5.2, D = 4.4, H = 2.9, x0 = -Wd / 2, x1 = Wd / 2, z0 = -2, z1 = z0 + D, zc = (z0 + z1) / 2;
  // floor, walls and ceiling
  const floorM = wMat({color: '#ffffff', roughness: 1, clearcoat: 0.35, clearcoatRoughness: 0.25}, 'tiled_floor_001', Wd / 1.1, D / 1.1);
  const fl = wMesh(new THREE.PlaneGeometry(Wd, D), floorM, 0, 0, zc, g, false); fl.rotation.x = -Math.PI / 2;
  const wall = (w, x, z, ry) => { const m = wMesh(new THREE.PlaneGeometry(w, H), wMat({color: '#f1efea', roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.1, normalScale: new THREE.Vector2(1.4, 1.4)}, 'marble_tiles', w / 2.6, H / 2.6, true), x, H / 2, z, g, false); m.rotation.y = ry; return m; };
  wall(Wd, 0, z0, 0); wall(Wd, 0, z1, Math.PI); wall(D, x1, zc, -Math.PI / 2); // the left side is the suite's glass wall
  const ceil = wMesh(new THREE.PlaneGeometry(Wd, D), wMat({color: '#f4f2ee', roughness: 1}, 'white_plaster_02', 3, 3), 0, H, zc, g, false); ceil.rotation.x = Math.PI / 2;
  // recessed ceiling lights, and one warm light filling the room
  const glow = new THREE.MeshStandardMaterial({color: '#fff', emissive: '#fff3dc', emissiveIntensity: 2.2});
  for (const [x, z] of [[-1.5, -1.2], [1.5, -1.2], [-1.5, 1.2], [1.5, 1.2], [0, 0]]) { const l = wMesh(new THREE.CircleGeometry(0.07, 24), glow, x, H - 0.002, z, g, false); l.rotation.x = Math.PI / 2;
    const ring = wMesh(new THREE.RingGeometry(0.07, 0.085, 24), wChrome(), x, H - 0.003, z, g, false); ring.rotation.x = Math.PI / 2; }
  WASH.light = new THREE.PointLight('#ffe8c8', 6, 9, 1.6); WASH.light.position.set(0, H - 0.3, 0); g.add(WASH.light);
  // a frosted window above the bath, bright with daylight
  const win = wMesh(new THREE.PlaneGeometry(1.1, 0.7), new THREE.MeshStandardMaterial({color: '#fff', emissive: '#e8f2ff', emissiveIntensity: 1.4}), -1.55, 2.05, z0 + 0.004, g, false);
  for (const [w, h, x, y] of [[1.2, 0.05, -1.55, 2.4], [1.2, 0.05, -1.55, 1.7], [0.05, 0.75, -2.125, 2.05], [0.05, 0.75, -0.975, 2.05], [0.03, 0.7, -1.55, 2.05]]) wMesh(new THREE.BoxGeometry(w, h, 0.05), new THREE.MeshStandardMaterial({color: '#f2f2f0', roughness: 0.4}), x, y, z0 + 0.02, g);
  // freestanding oval bathtub: one turned profile (outside, rolled rim, deep bowl) stretched into an oval
  const tubX = -1.33, tubZ = z0 + 0.78, tub = new THREE.Group(); tub.position.set(tubX, 0, tubZ); g.add(tub);
  const prof = [[0.001, 0.0], [0.3, 0.0], [0.345, 0.012], [0.37, 0.05], [0.42, 0.2], [0.47, 0.42], [0.5, 0.56], [0.505, 0.6], [0.495, 0.622], [0.475, 0.628], [0.455, 0.615], [0.445, 0.58],
    [0.43, 0.45], [0.4, 0.28], [0.35, 0.14], [0.27, 0.085], [0.12, 0.07], [0.001, 0.068]];
  const tg = wLathe(prof, 96); tg.scale(2.3, 1, 1.0); // 2.3 m by 1 m: room for her to stretch out
  wMesh(tg, new THREE.MeshPhysicalMaterial({color: '#fbfbf8', roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide}), 0, 0, 0, tub);
  const wg = new THREE.CircleGeometry(0.418, 64); wg.scale(2.3, 1.0, 1); wg.rotateX(-Math.PI / 2);
  WASH.water = wMesh(wg, new THREE.MeshPhysicalMaterial({color: '#bfe3ee', roughness: 0.02, metalness: 0, transparent: true, opacity: 0.5, clearcoat: 1, depthWrite: false}), 0, 0.43, 0, tub, false);
  const drain = wMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.004, 24), wChrome(), -0.7, 0.072, 0, tub, false);
  // floor-standing bath filler: a chrome column, a swan-neck spout over the tub, two lever handles and a hand shower
  const ch = wChrome(), fx = tubX + 1.36;
  wMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 32), ch, fx, 0.006, tubZ, g);
  wMesh(new THREE.CylinderGeometry(0.022, 0.024, 0.95, 24), ch, fx, 0.475, tubZ, g);
  wTube([[fx, 0.94, tubZ], [fx, 1.06, tubZ], [fx - 0.08, 1.11, tubZ], [fx - 0.2, 1.06, tubZ], [fx - 0.24, 0.98, tubZ]], 0.016, ch, g);
  for (const s of [-1, 1]) { wMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 16), ch, fx, 0.82, tubZ + s * 0.04, g).rotation.x = Math.PI / 2; wMesh(new THREE.BoxGeometry(0.012, 0.012, 0.07), ch, fx, 0.85, tubZ + s * 0.08, g); }
  wMesh(new THREE.CylinderGeometry(0.02, 0.016, 0.2, 16), ch, fx + 0.04, 0.68, tubZ, g);
  // walk-in rain shower in the far right corner: stone tray, glass on two sides, a rain head, mixer and drain
  const sx0 = 1.35, sz1 = -0.72;
  wMesh(new THREE.BoxGeometry(x1 - sx0, 0.04, sz1 - z0), wMat({color: '#e9e7e2', roughness: 0.5}, 'marble_tiles', 0.6, 0.6, true), (sx0 + x1) / 2, 0.02, (z0 + sz1) / 2, g);
  wMesh(new THREE.BoxGeometry(0.6, 0.004, 0.05), new THREE.MeshStandardMaterial({color: '#333', metalness: 0.8, roughness: 0.4}), (sx0 + x1) / 2, 0.042, z0 + 0.12, g, false);
  const glass = new THREE.MeshPhysicalMaterial({color: '#eaf6f4', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, envMapIntensity: 1.6});
  const frame = new THREE.MeshStandardMaterial({color: '#1c1c1e', metalness: 0.6, roughness: 0.35});
  wMesh(new THREE.BoxGeometry(0.012, 2.0, sz1 - z0), glass, sx0, 1.04, (z0 + sz1) / 2, g, false);
  wMesh(new THREE.BoxGeometry(0.75, 2.0, 0.012), glass, sx0 + 0.375, 1.04, sz1, g, false);
  for (const [w, h, d, x, y, z] of [[0.03, 2.0, 0.03, sx0, 1.04, sz1], [0.03, 0.03, sz1 - z0, sx0, 2.05, (z0 + sz1) / 2], [0.78, 0.03, 0.03, sx0 + 0.39, 2.05, sz1], [0.03, 0.03, 0.03, sx0 + 0.75, 2.05, sz1],
    [0.025, 0.025, 0.3, sx0 + 0.75, 2.05, sz1 - 0.15]]) wMesh(new THREE.BoxGeometry(w, h, d), frame, x, y, z, g);
  const hx = (sx0 + x1) / 2 + 0.1, hz = z0 + 0.5;
  wTube([[hx, 2.32, z0], [hx, 2.32, z0 + 0.2], [hx, 2.3, hz - 0.02]], 0.014, ch, g);
  wMesh(new THREE.CylinderGeometry(0.15, 0.15, 0.012, 48), ch, hx, 2.29, hz, g);
  const nozz = wMesh(new THREE.CircleGeometry(0.14, 48), new THREE.MeshStandardMaterial({color: '#2a2a2a', roughness: 0.5}), hx, 2.283, hz, g, false); nozz.rotation.x = Math.PI / 2;
  wMesh(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 40), ch, x1 - 0.008, 1.1, z0 + 0.95, g).rotation.z = Math.PI / 2;
  wMesh(new THREE.BoxGeometry(0.04, 0.015, 0.11), ch, x1 - 0.03, 1.1, z0 + 0.95, g);
  wMesh(new THREE.CylinderGeometry(0.01, 0.01, 0.9, 16), ch, x1 - 0.04, 1.35, z0 + 0.62, g);
  wMesh(new THREE.CylinderGeometry(0.035, 0.022, 0.22, 20), ch, x1 - 0.06, 1.55, z0 + 0.62, g).rotation.z = 0.25;
  // the rain: streaks falling from the head while the shower runs
  { const N = PERF.on ? 220 : 520, pos = new Float32Array(N * 6), seed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.13; seed[3 * i] = hx + Math.cos(a) * r; seed[3 * i + 1] = hz + Math.sin(a) * r; seed[3 * i + 2] = Math.random(); }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    WASH.rain = new THREE.LineSegments(ge, new THREE.LineBasicMaterial({color: '#9fc3db', transparent: true, opacity: 0.7})); WASH.rain.frustumCulled = false; WASH.rain.visible = false; WASH.rain.userData.seed = seed; g.add(WASH.rain); }
  // floating vanity on the left wall: walnut cabinet, marble top, vessel basin, a tall faucet, the mirror above
  const vz = 0.95, vx = x0 + 0.26;
  const wood = new THREE.MeshPhysicalMaterial({color: '#5c3a24', roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3});
  wMesh(new THREE.BoxGeometry(0.5, 0.5, 1.2), wood, vx, 0.6, vz, g);
  for (const s of [-1, 1]) { wMesh(new THREE.BoxGeometry(0.004, 0.44, 0.57), new THREE.MeshPhysicalMaterial({color: '#4a2e1c', roughness: 0.4, clearcoat: 0.6}), vx + 0.252, 0.6, vz + s * 0.3, g); wMesh(new THREE.BoxGeometry(0.02, 0.02, 0.18), ch, vx + 0.265, 0.78, vz + s * 0.3, g); }
  wMesh(new THREE.BoxGeometry(0.54, 0.04, 1.26), new THREE.MeshPhysicalMaterial({color: '#f4f3f0', roughness: 0.22, clearcoat: 0.9}), vx + 0.01, 0.87, vz, g);
  const bowl = wLathe([[0.001, 0], [0.12, 0], [0.18, 0.03], [0.21, 0.1], [0.215, 0.14], [0.205, 0.145], [0.195, 0.1], [0.165, 0.04], [0.1, 0.022], [0.001, 0.02]], 64);
  wMesh(bowl, new THREE.MeshPhysicalMaterial({color: '#fbfbf8', roughness: 0.1, clearcoat: 1, side: THREE.DoubleSide}), vx + 0.04, 0.89, vz, g);
  wMesh(new THREE.CylinderGeometry(0.018, 0.022, 0.36, 20), ch, vx - 0.17, 1.07, vz, g);
  wTube([[vx - 0.17, 1.24, vz], [vx - 0.15, 1.3, vz], [vx - 0.06, 1.3, vz], [vx + 0.03, 1.24, vz]], 0.012, ch, g);
  wMesh(new THREE.BoxGeometry(0.06, 0.012, 0.012), ch, vx - 0.17, 1.15, vz + 0.04, g);
  wMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 24), new THREE.MeshPhysicalMaterial({color: '#e7dccb', roughness: 0.25, clearcoat: 1}), vx - 0.1, 0.97, vz + 0.42, g);
  wMesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 12), ch, vx - 0.1, 1.07, vz + 0.42, g);
  wModel('wash/ornate_mirror_01/ornate_mirror_01.gltf', 1.0, o => { o.rotation.y = Math.PI / 2; o.position.set(x0 + 0.03, 1.75, vz); const b = new THREE.Box3().setFromObject(o); o.position.y += 1.75 - (b.min.y + b.max.y) / 2; o.position.x += x0 + 0.01 - b.min.x; makeFog(o); });
  // heated towel rail on the right wall, a towel over it, folded towels and a bath mat
  const ty = 1.0, tz = 1.25, rx = x1 - 0.09;
  for (const y of [ty, ty + 0.25, ty + 0.5]) wMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.66, 16), ch, rx, y, tz, g).rotation.x = Math.PI / 2;
  for (const s of [-1, 1]) wMesh(new THREE.CylinderGeometry(0.014, 0.014, 0.64, 16), ch, rx, ty + 0.25, tz + s * 0.33, g);
  const terry = c => wMat({color: c, roughness: 1, sheen: 1, sheenRoughness: 0.8, sheenColor: new THREE.Color('#ffffff')}, 'terry_cloth', 2, 2, true);
  const towel = terry('#f1ece4');
  for (const s of [-1, 1]) wMesh(new THREE.BoxGeometry(0.012, 0.55, 0.5), towel, rx + s * 0.022, ty + 0.5 - 0.27, tz, g);
  const top = wMesh(new THREE.CylinderGeometry(0.028, 0.028, 0.5, 20, 1, false, 0, Math.PI), towel, rx, ty + 0.5, tz, g); top.rotation.x = Math.PI / 2; top.rotation.z = Math.PI / 2;
  for (const [k, c] of [[0, '#d9cfc2'], [1, '#f1ece4'], [2, '#9fb3b8']]) wMesh(new THREE.BoxGeometry(0.3, 0.07, 0.3), terry(c), vx, 0.06 + 0.072 * k + 0.0, vz - 0.95 + 0.0, g);
  const mat = wMesh(new THREE.BoxGeometry(0.85, 0.018, 0.5), terry('#c9c2b8'), tubX, 0.009, tubZ + 0.85, g, false);
  // a rubber duck floating in the bath
  wModel('wash/rubber_duck_toy/rubber_duck_toy.gltf', 0.12, o => { o.position.set(tubX + 0.3, 0.43, tubZ + 0.05); o.rotation.y = -0.6; WASH.duck = o; WASH.ducks = [0.82, 0.68, 0.92].map(sc => { const c = o.clone(); c.scale.multiplyScalar(sc); WASH.grp.add(c); return c; }); });
  // ---- more of the room
  // a teak stool by the bath (she rests a foot on it to shave her legs)
  const teak = new THREE.MeshPhysicalMaterial({color: '#8a5a34', roughness: 0.55, clearcoat: 0.3});
  const stX = tubX - 0.82, stZ = tubZ + 1.0;
  for (let i = 0; i < 5; i++) wMesh(new THREE.BoxGeometry(0.4, 0.025, 0.055), teak, stX, 0.44, stZ - 0.12 + i * 0.06, g);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) wMesh(new THREE.BoxGeometry(0.035, 0.43, 0.035), teak, stX + a * 0.16, 0.215, stZ + b * 0.1, g);
  wMesh(new THREE.BoxGeometry(0.36, 0.025, 0.025), teak, stX, 0.12, stZ - 0.1, g); wMesh(new THREE.BoxGeometry(0.36, 0.025, 0.025), teak, stX, 0.12, stZ + 0.1, g);
  // a wall-hung toilet between the bath and the shower: oval bowl, seat and lid, flush plate, paper holder
  const tX = 0.55, tZ = z0 + 0.32, ceramic = new THREE.MeshPhysicalMaterial({color: '#fbfbf8', roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05});
  const bowlG = wLathe([[0.001, 0.0], [0.12, 0.0], [0.16, 0.05], [0.2, 0.2], [0.21, 0.36], [0.2, 0.37], [0.15, 0.34], [0.1, 0.25], [0.05, 0.16], [0.001, 0.15]], 48); bowlG.scale(0.85, 1, 1.25);
  wMesh(bowlG, ceramic, tX, 0.06, tZ + 0.05, g);
  wMesh(new THREE.BoxGeometry(0.34, 0.3, 0.2), ceramic, tX, 0.27, z0 + 0.1, g);
  const seatG = new THREE.TorusGeometry(0.155, 0.022, 12, 40); seatG.rotateX(Math.PI / 2); seatG.scale(0.95, 1, 1.25); wMesh(seatG, ceramic, tX, 0.445, tZ + 0.05, g);
  const lidG = new THREE.CylinderGeometry(0.175, 0.175, 0.02, 40); lidG.scale(0.95, 1, 1.25); const lid = wMesh(lidG, ceramic, tX, 0.62, z0 + 0.12, g); lid.rotation.x = -1.38; lid.position.z = z0 + 0.07;
  wMesh(new THREE.BoxGeometry(0.24, 0.16, 0.012), new THREE.MeshStandardMaterial({color: '#d8dadc', metalness: 0.9, roughness: 0.18}), tX, 1.05, z0 + 0.006, g);
  for (const s of [-1, 1]) wMesh(new THREE.BoxGeometry(0.1, 0.11, 0.01), ch, tX + s * 0.057, 1.05, z0 + 0.013, g);
  wMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 24), new THREE.MeshStandardMaterial({color: '#fafafa', roughness: 0.95}), tX + 0.42, 0.68, z0 + 0.075, g).rotation.z = Math.PI / 2;
  wMesh(new THREE.BoxGeometry(0.14, 0.012, 0.012), ch, tX + 0.42, 0.74, z0 + 0.075, g);
  // a full-length mirror standing on the front side of the room, facing the bath and the shower (so she can be seen in
  // it from behind while she uses them), leaning back a touch on its stand:
  // a slim brushed-brass frame round a pane that really reflects (a plain silvered pane in Performance mode)
  const MRX = 0.95, MRZ = 1.75, MRY = Math.atan2(-0.23, -0.97);
  { const fm = new THREE.Group(), mw = 0.66, mh = 1.72, br = new THREE.MeshPhysicalMaterial({color: '#c9a86a', metalness: 0.9, roughness: 0.32, clearcoat: 0.4});
    fm.position.set(MRX, 0.03, MRZ); fm.rotation.set(-0.07, MRY, 0, 'YXZ'); g.add(fm);
    const bar = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.035), br); m.position.set(x, y, 0); m.castShadow = true; fm.add(m); };
    bar(mw + 0.07, 0.035, 0, 0.0175); bar(mw + 0.07, 0.035, 0, mh + 0.0175); bar(0.035, mh, -mw / 2 - 0.0175, mh / 2 + 0.0175); bar(0.035, mh, mw / 2 + 0.0175, mh / 2 + 0.0175);
    const back = new THREE.Mesh(new THREE.BoxGeometry(mw, mh, 0.012), new THREE.MeshStandardMaterial({color: '#3a3430', roughness: 0.8})); back.position.set(0, mh / 2 + 0.0175, -0.012); fm.add(back);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.1, 8), br); leg.position.set(0, 0.55, -0.3); leg.rotation.x = 0.55; fm.add(leg);
    let pane;
    if (!PERF.on) pane = new Reflector(new THREE.PlaneGeometry(mw, mh), {textureWidth: 512, textureHeight: 1024, color: 0xc4c8cc, clipBias: 0.003});
    else pane = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), new THREE.MeshPhysicalMaterial({color: '#dfe6ea', metalness: 1, roughness: 0.04}));
    pane.position.set(0, mh / 2 + 0.0175, 0.002); fm.add(pane); WASH.tall = pane;
    if (!PERF.on) { const fb = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), new THREE.MeshPhysicalMaterial({color: '#dfe6ea', metalness: 1, roughness: 0.06})); fb.position.set(0, mh / 2 + 0.0175, 0); fm.add(fb); } }
  // a window sill with candles, their flames flickering
  wMesh(new THREE.BoxGeometry(1.2, 0.03, 0.14), new THREE.MeshPhysicalMaterial({color: '#f4f3f0', roughness: 0.2, clearcoat: 0.9}), -1.55, 1.66, z0 + 0.07, g);
  WASH.flames = [];
  for (const [x, h] of [[-1.95, 0.14], [-1.82, 0.09], [-1.2, 0.11]]) {
    wMesh(new THREE.CylinderGeometry(0.03, 0.03, h, 20), new THREE.MeshPhysicalMaterial({color: '#f6efe2', roughness: 0.5, transmission: 0, sheen: 0.5}), x, 1.675 + h / 2, z0 + 0.07, g);
    const f = wMesh(new THREE.SphereGeometry(0.009, 10, 8), new THREE.MeshBasicMaterial({color: '#ffcf7a'}), x, 1.675 + h + 0.014, z0 + 0.07, g, false); f.scale.set(1, 2.2, 1); WASH.flames.push(f);
  }
  WASH.candle = new THREE.PointLight('#ffb35c', 0.35, 2.2, 2); WASH.candle.position.set(-1.6, 1.85, z0 + 0.2); g.add(WASH.candle);
  // a niche in the shower wall with bottles on its shelf
  wMesh(new THREE.BoxGeometry(0.012, 0.36, 0.5), new THREE.MeshPhysicalMaterial({color: '#e4e2dc', roughness: 0.3, clearcoat: 0.8}), x1 - 0.006, 1.35, z0 + 0.5, g, false);
  wMesh(new THREE.BoxGeometry(0.1, 0.012, 0.5), ch, x1 - 0.05, 1.17, z0 + 0.5, g);
  for (const [z, c, hh, r] of [[0.32, '#3f6f8f', 0.2, 0.03], [0.44, '#e9e1d2', 0.17, 0.032], [0.56, '#9a5a7a', 0.14, 0.028], [0.67, '#f2f2f2', 0.11, 0.035]]) {
    wMesh(new THREE.CylinderGeometry(r, r, hh, 20), new THREE.MeshPhysicalMaterial({color: c, roughness: 0.25, clearcoat: 1}), x1 - 0.05, 1.176 + hh / 2, z0 + z, g);
    wMesh(new THREE.CylinderGeometry(r * 0.55, r * 0.6, 0.03, 16), new THREE.MeshStandardMaterial({color: '#222', roughness: 0.4}), x1 - 0.05, 1.176 + hh + 0.015, z0 + z, g);
  }
  // a white bathrobe on a hook by the towels
  wMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 12), ch, x1 - 0.03, 1.7, z1 - 0.45, g).rotation.z = Math.PI / 2;
  { const robe = wLathe([[0.03, 0], [0.12, -0.05], [0.2, -0.25], [0.2, -0.6], [0.22, -0.95], [0.24, -1.15], [0.001, -1.16]], 36); robe.scale(1, 1, 0.55);
    WASH.robeHook = wMesh(robe, terry('#f4f1ec'), x1 - 0.14, 1.72, z1 - 0.45, g); }
  // a bath mat by the shower too
  wMesh(new THREE.BoxGeometry(0.6, 0.016, 0.4), terry('#b9b2a8'), 2.2, 0.008, -0.3, g, false);
  // the mirror really reflects: an arched pane in the frame, rendered from the room
  if (!PERF.on) {
    const sh = new THREE.Shape(), w = 0.25, hb = -0.33, ht = 0.12; sh.moveTo(-w, hb); sh.lineTo(w, hb); sh.lineTo(w, ht); sh.absarc(0, ht, w, 0, Math.PI, false); sh.lineTo(-w, hb);
    const mir = new Reflector(new THREE.ShapeGeometry(sh, 24), {textureWidth: 512, textureHeight: 768, color: 0xb8bcc0, clipBias: 0.003});
    mir.rotation.y = Math.PI / 2; mir.position.set(x0 + 0.045, 1.75, vz); g.add(mir); WASH.mirror = mir;
    const fb = new THREE.Mesh(new THREE.ShapeGeometry(sh, 24), new THREE.MeshPhysicalMaterial({color: '#d9dfe3', metalness: 1, roughness: 0.06})); fb.rotation.y = Math.PI / 2; fb.position.set(x0 + 0.043, 1.75, vz); g.add(fb);
  }
  // water: a rippling surface (a tiling wave normal map drifting over it) and steam when the shower runs
  WASH.ripple = rippleTex(); WASH.water.material.normalMap = WASH.ripple; WASH.water.material.normalScale.set(0.35, 0.35); WASH.water.material.needsUpdate = true;
  { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c); WASH.steam = [];
    for (let i = 0; i < 22; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: tex, transparent: true, depthWrite: false, opacity: 0})); sp.userData.t = Math.random(); WASH.steam.push(sp); g.add(sp); } }
  { const N = 160, ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    WASH.splash = new THREE.Points(ge, new THREE.PointsMaterial({color: '#eaf8ff', size: 0.012, transparent: true, opacity: 0.8, depthWrite: false})); WASH.splash.frustumCulled = false; WASH.splash.visible = false; g.add(WASH.splash); }
  WASH.spots = {tub: [tubX, tubZ], shower: [hx, hz], vanity: [vx, vz], rail: [rx, tz], stool: [stX, stZ], toilet: [tX, tZ], tall: [0.95 - 0.23 * 0.95, 1.75 - 0.97 * 0.95]};
  WASH.tap = wMesh(new THREE.CylinderGeometry(0.006, 0.009, 0.33, 10, 1, true), new THREE.MeshPhysicalMaterial({color: '#dff2ff', roughness: 0.05, transparent: true, opacity: 0.55, depthWrite: false}), vx + 0.03, 1.07, vz, g, false); WASH.tap.visible = false;
  WASH.handTowel = null;
  // bath foam: soft white bubbles floating on the water round her once she has used the soap, and a lather on her
  // hands while she works it up; and splashes of water thrown up as she plays
  { const fg = new THREE.IcosahedronGeometry(1, 2), N = 90; WASH.foam = new THREE.InstancedMesh(fg, new THREE.MeshPhysicalMaterial({color: '#ffffff', roughness: 0.35, transmission: 0, sheen: 1, sheenColor: new THREE.Color('#dff3ff'), clearcoat: 0.6}), N);
    WASH.foam.frustumCulled = false; WASH.foam.count = 0; const R = rng(77); WASH.foam.userData.seed = Array.from({length: N * 4}, () => R()); g.add(WASH.foam); WASH.foamK = 0; }
  { const N = 120, ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).fill(-10), 3));
    WASH.bsplash = new THREE.Points(ge, new THREE.PointsMaterial({color: '#eaf8ff', size: 0.018, transparent: true, opacity: 0.85, depthWrite: false})); WASH.bsplash.frustumCulled = false; g.add(WASH.bsplash);
    WASH.bsp = {v: new Float32Array(N * 3), life: new Float32Array(N), i: 0, prev: {L: 1, R: 1}}; }
  // the suite: with the bedroom next door, this wall is glass from the floor to the ceiling on black frames, with
  // a solid tiled stretch behind the basin and its mirror, and a sliding glass door at the front
  { const sg = new THREE.Group(); sg.visible = false; g.add(sg); WASH.suiteG = sg;
    const tile = wMat({color: '#f1efea', roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.1, normalScale: new THREE.Vector2(1.4, 1.4)}, 'marble_tiles', 0.5, H / 2.6, true);
    const plaster = wMat({color: '#e8ddd2', roughness: 0.92}, 'white_plaster_02', 0.6, 1.2);
    const pier = (z0_, z1_) => { const m = wMesh(new THREE.BoxGeometry(0.06, H, z1_ - z0_), [tile, plaster, plaster, plaster, plaster, plaster], x0 - 0.03, H / 2, (z0_ + z1_) / 2, sg); return m; };
    pier(z0 - 0.6, z0); pier(0.3, 1.62);
    const fr = (w, h, d, x, y, z) => wMesh(new THREE.BoxGeometry(w, h, d), frame, x, y, z, sg);
    wMesh(new THREE.BoxGeometry(0.012, H - 0.06, 0.3 - z0), glass, x0, H / 2, (z0 + 0.3) / 2, sg, false);
    for (const z of [z0 + 0.02, 0.3, 1.62, z1 - 0.02]) fr(0.035, H, 0.035, x0, H / 2, z);
    fr(0.035, 0.035, 0.3 - z0, x0, 0.018, (z0 + 0.3) / 2); fr(0.035, 0.035, 0.3 - z0, x0, H - 0.018, (z0 + 0.3) / 2);
    wMesh(new THREE.BoxGeometry(0.012, H - 2.12, z1 - 1.62), glass, x0, (H + 2.12) / 2, (1.62 + z1) / 2, sg, false);
    fr(0.035, 0.035, z1 - 1.62, x0, 2.12, (1.62 + z1) / 2); fr(0.03, 0.03, 1.7, x0 - 0.075, 2.17, 1.55);
    // the door: a glass leaf hung from a track on the passage side, sliding back in front of the tiled stretch
    const dr = new THREE.Group(); dr.position.set(x0 - 0.075, 0, 2.01); sg.add(dr); WASH.door = dr; WASH.doorK = 0;
    wMesh(new THREE.BoxGeometry(0.012, 2.1, 0.8), glass, 0, 1.06, 0, dr, false);
    for (const [h, y] of [[0.03, 0.015], [0.03, 2.1]]) wMesh(new THREE.BoxGeometry(0.025, h, 0.8), frame, 0, y, 0, dr);
    for (const z of [-0.4, 0.4]) wMesh(new THREE.BoxGeometry(0.025, 2.1, 0.025), frame, 0, 1.06, z, dr);
    wMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.5, 12), ch, -0.035, 1.05, -0.3, dr); }
  g.visible = false; scene.add(g);
}
const _fm = new THREE.Matrix4(), _fq2 = new THREE.Quaternion(), _fv = new THREE.Vector3(), _fs = new THREE.Vector3();
function stepFoam(dt) {
  const F = WASH.foam; if (!F) return;
  const inBath = ACT.at === 'bath', soap = (W.bathsoap ?? 0), lath = Math.max(soap, W.bathwash ?? 0), [tx, tz] = WASH.spots.tub, sd = F.userData.seed, u = SK ? SK.pelvis.u : 1;
  WASH.foamK = Math.max(0, Math.min(1, WASH.foamK + dt * (soap > 0.4 ? 0.25 : inBath ? -0.004 : -0.05)));
  let n = 0;
  // floating on the water: a loose raft of bubbles round her chest and knees, drifting slowly
  const nf = Math.round(64 * WASH.foamK), px = SK ? TGT.pelvis.p.x : tx;
  for (let i = 0; i < nf; i++) { const a = sd[4 * i] * TAU + time * 0.05 * (sd[4 * i + 1] - 0.5), rr = 0.12 + 0.3 * sd[4 * i + 1], x = Math.max(tx - 0.72, Math.min(tx + 0.7, px + 0.25 + Math.cos(a) * rr * 1.4)), z = tz + Math.max(-0.33, Math.min(0.33, Math.sin(a) * rr));
    const r = (0.009 + 0.02 * sd[4 * i + 2] ** 2) * (0.6 + 0.4 * WASH.foamK); _fm.compose(_fv.set(x, 0.432 + r * 0.15, z), _fq2.identity(), _fs.set(r, r * 0.45, r)); F.setMatrixAt(n++, _fm); }
  // a lather on her hands while she soaps or washes
  if (lath > 0.3 && SK) for (const sdn of FEET) { const h = TGT['hand_' + sdn].p;
    for (let i = 0; i < 12; i++) { const j = 64 + i + (sdn === 'L' ? 0 : 12), a = sd[4 * j] * TAU + time * 0.6, r = 0.01 + 0.012 * sd[4 * j + 1];
      _fm.compose(_fv.set(h.x + Math.cos(a) * 0.035 * u, h.y + (sd[4 * j + 2] - 0.5) * 0.06 * u, h.z + Math.sin(a) * 0.035 * u), _fq2.identity(), _fs.setScalar(r * lath)); F.setMatrixAt(n++, _fm); } }
  F.count = n; F.instanceMatrix.needsUpdate = true; F.visible = n > 0;
  // splashes: each time a hand slaps down to the water while she plays, a spray of drops is thrown up and falls back
  const B = WASH.bsp, P = WASH.bsplash.geometry.attributes.position.array, N = B.life.length, pl = W.bathplay ?? 0;
  if (pl > 0.4 && SK) for (const sdn of FEET) { const h = TGT['hand_' + sdn].p, wy = 0.53, was = B.prev[sdn]; B.prev[sdn] = h.y - wy;
    if (was > 0 && h.y - wy <= 0) for (let i = 0; i < 18; i++) { const k = B.i++ % N, a = Math.random() * TAU, sp = 0.4 + Math.random() * 0.9;
      P[3 * k] = h.x; P[3 * k + 1] = wy - 0.04; P[3 * k + 2] = h.z; B.v[3 * k] = Math.cos(a) * sp * 0.6; B.v[3 * k + 1] = 1.2 + Math.random() * 1.4; B.v[3 * k + 2] = Math.sin(a) * sp * 0.6; B.life[k] = 1; } }
  let any = false;
  for (let k = 0; k < N; k++) { if (B.life[k] <= 0) continue; any = true; B.v[3 * k + 1] -= 9.8 * dt; P[3 * k] += B.v[3 * k] * dt; P[3 * k + 1] += B.v[3 * k + 1] * dt; P[3 * k + 2] += B.v[3 * k + 2] * dt;
    if (P[3 * k + 1] < 0.43) { B.life[k] = 0; P[3 * k + 1] = -10; } }
  WASH.bsplash.visible = any; if (any) WASH.bsplash.geometry.attributes.position.needsUpdate = true;
}
// the parts of her body the shower's water lands on: spheres round her head, shoulders, chest, hips and limbs
const _rs = [];
function bodySpheres() {
  _rs.length = 0; if (!SK) return _rs; const u = SK.pelvis.u, T = TGT;
  const add = (p, r, oy = 0) => _rs.push(p.x, p.y + oy, p.z, r * u);
  const mid = (a, b, r) => _rs.push((T[a].p.x + T[b].p.x) / 2, (T[a].p.y + T[b].p.y) / 2, (T[a].p.z + T[b].p.z) / 2, r * u);
  add(T.head.p, 0.11, 0.1 * u); add(T.neck.p, 0.065); mid('chest', 'neck', 0.15); add(T.chest.p, 0.16); add(T.abdomen.p, 0.14); add(T.pelvis.p, 0.17);
  for (const sd of ['L', 'R']) { add(T['upperArm_' + sd].p, 0.06); mid('upperArm_' + sd, 'forearm_' + sd, 0.055); mid('forearm_' + sd, 'hand_' + sd, 0.045); add(T['hand_' + sd].p, 0.045); mid('thigh_' + sd, 'shin_' + sd, 0.095); mid('shin_' + sd, 'foot_' + sd, 0.06); }
  return _rs;
}
function stepWash(dt) {
  if (!WASH.on) return;
  stepAct(dt);
  if (WASH.duck) { const [tx, tz] = WASH.spots.tub, pl = (W.bathplay ?? 0), d = WASH.duck; d.userData.k = (d.userData.k ?? 0) + ((pl > 0.5 ? 1 : 0) - (d.userData.k ?? 0)) * Math.min(1, dt * 0.8);
    const k = d.userData.k, a = time * 0.9; // while she plays it bobs about in front of her, pushed by the waves
    d.position.x = tx + 0.3 * (1 - k) + k * (0.25 + 0.18 * Math.cos(a)); d.position.z = tz + 0.05 * (1 - k) + k * 0.2 * Math.sin(a * 1.3);
    d.position.y = 0.43 + (0.006 + 0.02 * k) * Math.sin(time * (1.7 + 4 * k)); d.rotation.z = (0.05 + 0.15 * k) * Math.sin(time * (1.3 + 3 * k)); d.rotation.y = -0.6 + k * a * 0.5; }
  stepFoam(dt);
  if (WASH.ripple) { const k = ACT.at === 'bath' ? 2.2 : 1; WASH.ripple.offset.set(time * 0.012 * k, time * 0.008 * k); }
  if (WASH.flames) for (const [i, f] of WASH.flames.entries()) { const fl = 0.85 + 0.15 * Math.sin(time * 11 + i * 2) * Math.sin(time * 7.3 + i); f.scale.set(1, 2.2 * fl, 1); }
  if (WASH.candle) WASH.candle.intensity = 0.3 + 0.06 * Math.sin(time * 9) * Math.sin(time * 5.7);
  const R = WASH.rain, on = WASH.rainOn; R.visible = on; if (WASH.splash) WASH.splash.visible = on;
  // steam rises and spreads from the shower floor while it runs, and fades after
  if (WASH.steam) { const [hx, hz] = WASH.spots.shower; WASH.steamK = Math.max(0, Math.min(1, (WASH.steamK ?? 0) + dt * (on ? 0.08 : -0.12)));
    for (const [i, sp] of WASH.steam.entries()) { const d = sp.userData; d.t = (d.t + dt * 0.07) % 1; const a = i * 2.4;
      sp.position.set(hx + Math.cos(a) * (0.15 + 0.4 * d.t), 0.3 + d.t * 2.3, hz + Math.sin(a) * (0.12 + 0.3 * d.t)); sp.scale.setScalar(0.35 + 1.1 * d.t); sp.material.opacity = 0.11 * WASH.steamK * Math.sin(d.t * Math.PI); } }
  if (!on) return;
  // each streak falls until it meets her (her head, shoulders, arms...) or the floor; where it lands, it splashes
  const sd = R.userData.seed, pos = R.geometry.attributes.position.array, N = sd.length / 3, top = 2.27, fall = top - 0.045, B = bodySpheres(), sp = WASH.splash.geometry.attributes.position.array;
  let ns = 0;
  for (let i = 0; i < N; i++) {
    const f = ((time * 2.6 + sd[3 * i + 2]) % 1), x = sd[3 * i] + (sd[3 * i] - 1.98) * f * 0.25, z = sd[3 * i + 1] + (sd[3 * i + 1] + 1.5) * f * 0.25;
    let stop = 0.045;
    for (let k = 0; k < B.length; k += 4) { const dx = x - B[k], dz = z - B[k + 2], d2 = dx * dx + dz * dz, r = B[k + 3]; if (d2 < r * r) { const yt = B[k + 1] + Math.sqrt(r * r - d2); if (yt > stop && yt < top) stop = yt; } }
    const y = Math.max(stop, top - f * fall), y2 = Math.max(stop, y - 0.11);
    pos.set([x, y, z, x, y2, z], 6 * i);
    if (y - stop < 0.12 && ns < sp.length / 3) { const j = Math.sin(i * 12.9898 + time * 40) * 0.5; sp.set([x + j * 0.03, stop + Math.abs(j) * 0.05, z - j * 0.025], 3 * ns); ns++; }
  }
  for (let k = ns; k < sp.length / 3; k++) sp.set([0, -10, 0], 3 * k);
  R.geometry.attributes.position.needsUpdate = true; WASH.splash.geometry.attributes.position.needsUpdate = true;
}
// ---- toys, play things and dressing up: the bath ducks, a wind-up boat, bath bombs, bubbles, a beach ball, a
// skipping rope, a hula hoop; the towel wrap, robe, turban and face mask she puts on and takes off; costumes
const BOMBC = ['#f29ac7', '#b79cf2', '#7fd8c9', '#f5b27a', '#9ad0f5'];
const BOMB = {n: 0, st: 0, mesh: null, fizz: null, y: 0, v: 0, x: 0, z: 0, t0: 0, tint: 0, col: new THREE.Color()};
const BOAT = {g: null, on: 0, t0: 0, x: 0, z: 0, h: 0};
const TOY = {prev: {}, ball: null, rope: null, hoop: null, bub: null, ht: null, turban: null};
const DRS = {towel: 0, robe: 0, rsL: 0, rsR: 0, turban: 0, mask: 0}, NAIL = {L: 0, R: 0}, LOT = {k: 0};
let DR = null;
const COS = {none: [0], pyjamas: [5, '#f3d9e6', '#9fb7d9', '#ffffff'], sport: [6, '#e0457b', '#2b3340', '#f1eee8'], bodycon: [7, '#7d2a3a', '#7d2a3a', '#d4af37'], silk: [8, '#d9a0b8', '#d9a0b8', '#f8efe6'], warrior: [1, '#5b3a25', '#8e1f26', '#d6a84a'], idol: [2, '#fdf8fc', '#f490ba', '#ff4f9a'], kunoichi: [3, '#1b1e2c', '#b3202b', '#a7b0ba'], ranger: [4, '#eef2f7', '#2a3450', '#29e3ff']};
const COSS = {key: 'none', k: 0, goal: 0};
function makeBoat() {
  const g = new THREE.Group(), M = (c, o = {}) => new THREE.MeshPhysicalMaterial({color: c, roughness: 0.35, clearcoat: 0.8, ...o});
  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.032, 0.06), M('#d8443a')); hull.position.y = 0.006;
  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.05, 4), M('#d8443a')); bow.rotation.set(0, Math.PI / 4, -Math.PI / 2); bow.scale.set(1, 1, 0.7); bow.position.set(0.084, 0.006, 0);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.045), M('#f7f4ee')); cab.position.set(-0.01, 0.036, 0);
  const fun = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.032, 12), M('#f2c230')); fun.position.set(-0.012, 0.066, 0);
  const key = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.003, 6, 16), M('#c9a24a', {metalness: 0.9})); key.position.set(-0.07, 0.03, 0); key.rotation.y = Math.PI / 2;
  for (const m of [hull, bow, cab, fun, key]) { m.castShadow = true; g.add(m); }
  g.userData.key = key; return g;
}
function ballTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d'), cols = ['#ff4f5e', '#ffffff', '#ffd23f', '#ffffff', '#3fa7ff', '#ffffff'];
  for (let i = 0; i < 6; i++) { x.fillStyle = cols[i]; x.fillRect(i * 256 / 6, 0, 256 / 6 + 1, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const _tv = new THREE.Vector3(), _tv2 = new THREE.Vector3(), _tv3 = new THREE.Vector3(), _tl = new THREE.Vector3(), _tf = new THREE.Vector3(), _tu = new THREE.Vector3(0, 1, 0), _tm = new THREE.Matrix4(), _tq9 = new THREE.Quaternion();
const wpos = (n, v) => bonesObj[n].getWorldPosition(v);
// her facing, from the hips: left (toward her left hip) and forward
function bodyAxes() { wpos('thigh_L', _tl); wpos('thigh_R', _tv); _tl.sub(_tv).setY(0).normalize(); _tf.crossVectors(_tl, _tu).normalize(); }
function toeTips() {
  if (!cache.body) return; const pos = cache.body.m.pos, dom = cache.body.info.dom, iL = A.BONES.indexOf('foot_L'), iR = A.BONES.indexOf('foot_R'); let zL = -9, zR = -9;
  for (let v = 0; v < dom.length; v++) { if (dom[v] === iL) zL = Math.max(zL, pos[3 * v + 2]); else if (dom[v] === iR) zR = Math.max(zR, pos[3 * v + 2]); }
  U.uToe.value.set(zL, zR, iL, iR); U.uHeadI.value = A.BONES.indexOf('head');
}
// a motion's place in its loop, and whether it just passed a point in it (once per loop)
const loopC = (m, P) => ((time - (MSTART[m] ?? 0)) % P) / P;
function crossed(m, P, at) { const c = loopC(m, P), pv = TOY.prev[m] ?? c; TOY.prev[m] = c; return (W[m] ?? 0) > 0.5 && pv < at && c >= at; }
function dressGo(item, on) {
  if (!SK || DR) return;
  const cur = item === 'robe' ? DRS.robe : DRS[item];
  if (on && cur > 0.95 || !on && cur < 0.05) { showHint(on ? 'She is already wearing it' : 'She is not wearing it', 1600); return; }
  if (ACT.cur || ACT.at || ACT.q.length) actCancel();
  if (world) exitPhysics();
  const m = 'd' + item + (on ? 'on' : 'off');
  DR = {m, item, on}; startMotion(m);
}
function startMotion(m) { G.motion = m; MSTART[m] = time; for (const x of $('motion').querySelectorAll('[data-mot]')) { x.classList.remove('on'); x.setAttribute('aria-pressed', false); } }
function setCostume(k, anim = true) {
  if (!COS[k]) k = 'none';
  S.p.costume = k;
  if (k === COSS.key && COSS.goal === (k === 'none' ? 0 : 1)) return;
  if (k === 'none') { COSS.goal = 0; }
  else { const c = COS[k]; COSS.key = k; U.uCos.value = c[0]; U.uCosA.value.set(c[1]); U.uCosB.value.set(c[2]); U.uCosC.value.set(c[3]); COSS.k = anim ? 0 : 1; COSS.goal = 1; }
  if (!anim) { COSS.k = COSS.goal; if (!COSS.goal) { U.uCos.value = 0; COSS.key = 'none'; } }
  else if (!DR && !ACT.at && !world) { DR = {m: 'twirl', item: 'twirl'}; startMotion('twirl'); }
  for (const b of document.querySelectorAll('[data-cos]')) { b.classList.toggle('on', b.dataset.cos === k); b.setAttribute('aria-pressed', b.dataset.cos === k); }
}
function stepDress(dt) {
  if (DR) {
    const p = dressP(DR.m), pp = DR.on ? p : 1 - p;
    if (DR.item === 'towel') DRS.towel = s3((pp - 0.3) / 0.42);
    if (DR.item === 'robe') { DRS.rsR = s3((pp - 0.06) / 0.24); DRS.rsL = s3((pp - 0.36) / 0.24); DRS.robe = s3((pp - 0.15) / 0.6); }
    if (DR.item === 'turban') DRS.turban = s3((pp - 0.2) / 0.4);
    if (DR.item === 'mask') DRS.mask = DR.on ? s3((p - 0.22) / 0.63) : 1 - s3((p - 0.2) / 0.55);
    if (p >= 1) { DR = null; startMotion('idle'); }
  }
  U.uWrap.value.set(DRS.towel, DRS.robe, DRS.rsR, DRS.rsL); U.uMaskK.value = DRS.mask;
  if (WASH.robeHook) WASH.robeHook.visible = DRS.robe < 0.01 && DRS.rsR < 0.01;
  // the towel held open in her hands while she wraps it on or takes it off
  const holdT = DR && DR.item === 'towel' && (DR.on ? dressP(DR.m) < 0.5 : dressP(DR.m) > 0.55);
  if (holdT || TOY.ht) {
    if (!TOY.ht) { TOY.ht = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.012), new THREE.MeshPhysicalMaterial({color: '#efd9e0', roughness: 1, sheen: 1, sheenColor: new THREE.Color('#fff')})); TOY.ht.castShadow = true; scene.add(TOY.ht); }
    TOY.ht.visible = !!holdT;
    if (holdT) { wpos('hand_L', _tv); wpos('hand_R', _tv2); const d = _tv3.subVectors(_tv, _tv2), L = d.length();
      TOY.ht.position.addVectors(_tv, _tv2).multiplyScalar(0.5).add(_tu.clone().multiplyScalar(-0.33)); TOY.ht.scale.set(Math.max(0.3, L), 0.72, 1);
      TOY.ht.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.setY(0).normalize()); }
  }
  // the towel turban on her head; her hair is tucked away under it
  if (DRS.turban > 0.01 || TOY.turban) {
    if (!TOY.turban && bonesObj.head && eyes.length) {
      const g = new THREE.Group(), m = new THREE.MeshPhysicalMaterial({color: '#efd9e0', roughness: 1, sheen: 1, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.5});
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.096, 32, 20), m); dome.scale.set(1, 0.95, 1.1); dome.position.set(0, 0.03, -0.02);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 12, 40), m); band.rotation.x = Math.PI / 2 + 0.3; band.position.set(0, 0.012, -0.004); band.scale.set(1, 1.12, 1);
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.04, 18, 12), m); knot.scale.set(1, 0.8, 1.3); knot.position.set(0, 0.085, -0.085);
      for (const x of [dome, band, knot]) { x.castShadow = true; g.add(x); }
      bonesObj.head.add(g); TOY.turban = g;
    }
    const g = TOY.turban;
    if (g) {
      const e0 = eyes[0].position, e1 = eyes[1].position, n = eyes[0].userData.n, up = new THREE.Vector3(...rotT(SK.head.R, [0, 1, 0])), sc = MR.eye.L.r / 0.0165;
      g.position.addVectors(e0, e1).multiplyScalar(0.5).addScaledVector(up, 0.036 * sc).addScaledVector(n, -0.034 * sc);
      _tm.makeBasis(new THREE.Vector3().crossVectors(up, n).normalize(), up, n); g.quaternion.setFromRotationMatrix(_tm);
      g.visible = DRS.turban > 0.01; g.scale.setScalar(sc * (0.7 + 0.3 * DRS.turban));
    }
    BRAID.hide = DRS.turban >= 0.35;
  }
  // costume sweep
  COSS.k += Math.sign(COSS.goal - COSS.k) * Math.min(Math.abs(COSS.goal - COSS.k), dt / 1.3);
  if (COSS.goal === 0 && COSS.k <= 0 && COSS.key !== 'none') { COSS.key = 'none'; U.uCos.value = 0; }
  U.uCosK.value = s3(COSS.k);
  if (S.p.costume && S.p.costume !== 'none') S.p.costume = 'none';
}
function stepToys(dt) {
  if (!SK) return;
  if (U.uToe.value.z < 0) toeTips();
  stepDress(dt);
  bodyAxes();
  // nail polish dries on as she paints, lotion soaks in slowly
  if ((W.nails ?? 0) > 0.5) { const lt = time - MSTART.nails; NAIL.R = Math.max(NAIL.R, s3((lt - 1.4) / 4.5)); NAIL.L = Math.max(NAIL.L, s3((lt - 8) / 4.5)); }
  U.uNailK.value.set(NAIL.L, NAIL.R);
  if ((W.lotion ?? 0) > 0.5 && (time - MSTART.lotion) % 10 > 2) LOT.k = Math.min(1, LOT.k + dt * 0.12); else LOT.k = Math.max(0, LOT.k - dt * 0.004);
  U.uLotion.value = 0.8 * LOT.k;
  // the phone's flash on each pose
  if (PROPM.phone?.visible) PROPM.phone.userData.flash.emissiveIntensity = ((time - MSTART.selfie) % 3) > 1.45 && ((time - MSTART.selfie) % 3) < 1.6 ? 4 : 0;
  // beach ball: in her hands, tossed up and caught, bounced off the floor and caught
  const wb = W.beachball ?? 0;
  if (wb > 0.3 || TOY.ball) {
    if (!TOY.ball) { TOY.ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 20), new THREE.MeshPhysicalMaterial({map: ballTex(), roughness: 0.25, clearcoat: 1})); TOY.ball.castShadow = true; scene.add(TOY.ball); }
    const B = TOY.ball; B.visible = wb > 0.3;
    if (B.visible) {
      wpos('hand_L', _tv); wpos('hand_R', _tv2); const hm = _tv3.addVectors(_tv, _tv2).multiplyScalar(0.5).addScaledVector(_tf, 0.1), c = loopC('beachball', 3.4);
      let y = hm.y, f = 0, fly = false;
      if (c > 0.12 && c < 0.47) { const s2 = (c - 0.12) / 0.35; y = hm.y + 0.95 * (1 - (2 * s2 - 1) ** 2); fly = true; }
      else if (c > 0.6 && c < 0.88) { const s2 = (c - 0.6) / 0.28, a = Math.abs(2 * s2 - 1), D = hm.y - 0.16; y = 0.16 + D * (1 - (1 - a) ** 2); f = 0.18 * (1 - a); fly = true; }
      B.position.set(hm.x, Math.max(0.16, y), hm.z).addScaledVector(_tf, f); if (fly) B.rotation.x += dt * 4; B.rotation.y += dt * 0.5;
    }
  }
  // skipping rope: swung round her, over her head and under her feet
  const ws = W.skip ?? 0;
  if (ws > 0.3 || TOY.rope) {
    if (!TOY.rope) { TOY.rope = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({color: '#ff4f9a', roughness: 0.5})); TOY.rope.castShadow = true; TOY.rope.frustumCulled = false; scene.add(TOY.rope); }
    TOY.rope.visible = ws > 0.3;
    if (TOY.rope.visible) {
      wpos('hand_L', _tv); wpos('hand_R', _tv2); const hy = (_tv.y + _tv2.y) / 2, top = wpos('head', new THREE.Vector3()).y + 0.3 * SK.pelvis.u, th = TAU * time / 0.6, cth = Math.cos(th);
      const Lr = (top - hy) * (1 + cth) / 2 + (hy + 0.004) * (1 - cth) / 2, dir = new THREE.Vector3().copy(_tu).multiplyScalar(cth).addScaledVector(_tf, Math.sin(th)), pts = [];
      for (let i = 0; i <= 24; i++) { const sv = i / 24, P = new THREE.Vector3().lerpVectors(_tv, _tv2, sv).addScaledVector(dir, Lr * Math.sin(Math.PI * sv)); P.y = Math.max(0.006, P.y); pts.push(P); }
      const old = TOY.rope.geometry; TOY.rope.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.006, 5); old.dispose();
    }
  }
  // hula hoop: round her waist, carried round by her hips
  const wh = W.hoop ?? 0;
  if (wh > 0.3 || TOY.hoop) {
    if (!TOY.hoop) { TOY.hoop = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.012, 10, 72), new THREE.MeshPhysicalMaterial({color: '#7a5cff', roughness: 0.3, clearcoat: 1, iridescence: 0.6})); TOY.hoop.castShadow = true; scene.add(TOY.hoop); }
    TOY.hoop.visible = wh > 0.3;
    if (TOY.hoop.visible) {
      const w = TAU * time / 0.8, c = Math.cos(w), sn = Math.sin(w), waist = wpos('abdomen', new THREE.Vector3()), rw = 0.15 * SK.pelvis.u;
      const d = new THREE.Vector3().copy(_tl).multiplyScalar(c).addScaledVector(_tf, sn);
      TOY.hoop.position.copy(waist).addScaledVector(d, -(0.46 - rw)); TOY.hoop.position.y -= 0.02;
      TOY.hoop.rotation.set(Math.PI / 2 + 0.07 * sn, 0, 0.07 * c);
    }
  }
  // bubbles: from the wand while she blows and while she waves it
  stepBubbles(dt);
  if (!WASH.on || !WASH.spots) return;
  const [tx, tz] = WASH.spots.tub;
  // the extra ducks drift slowly round the foot of the bath
  if (WASH.ducks) for (const [i, d] of WASH.ducks.entries()) { const ph = i * 2.1, t = time, k = (W.bathplay ?? 0) > 0.5 ? 2.5 : 1;
    const x = tx + 0.78 + 0.14 * Math.sin(t * 0.11 * k + ph), z = tz + 0.27 * Math.sin(t * 0.08 * k + ph * 1.7);
    const px = d.position.x, pz = d.position.z; d.position.set(x, 0.43 + 0.006 * Math.sin(t * 1.5 + ph), z); if (Math.hypot(x - px, z - pz) > 1e-5) d.rotation.y = Math.atan2(x - px, z - pz) - Math.PI / 2; d.rotation.z = 0.05 * Math.sin(t * 1.2 + ph); }
  // the wind-up boat: set down on the water at her feet, it paddles in circles there until it runs down
  if (crossed('bathboat', 14, 0.6)) { if (!BOAT.g) { BOAT.g = makeBoat(); WASH.grp.add(BOAT.g); } wpos('hand_L', _tv); BOAT.x = Math.max(tx + 0.45, Math.min(tx + 0.95, _tv.x)); BOAT.z = Math.max(tz - 0.25, Math.min(tz + 0.25, _tv.z)); BOAT.h = 0; BOAT.on = 1; BOAT.t0 = time; }
  if (BOAT.g) {
    BOAT.g.visible = BOAT.on && ACT.at === 'bath';
    if (BOAT.g.visible) {
      const age = time - BOAT.t0, sp = 0.11 * Math.max(0, Math.min(1, 1 - (age - 13) / 6)), cx = tx + 0.72, cz = tz, dx = BOAT.x - cx, dz = BOAT.z - cz;
      BOAT.h += dt * (0.9 + 0.4 * Math.sin(time * 0.7)) * (sp > 0 ? 1 : 0);
      if ((dx / 0.22) ** 2 + (dz / 0.28) ** 2 > 1) { let want = Math.atan2(-dz, -dx), dd = want - BOAT.h; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); BOAT.h += Math.sign(dd) * Math.min(Math.abs(dd), dt * 2.5); }
      BOAT.x += Math.cos(BOAT.h) * sp * dt; BOAT.z += Math.sin(BOAT.h) * sp * dt;
      BOAT.g.position.set(BOAT.x, 0.432 + 0.004 * Math.sin(time * 9), BOAT.z); BOAT.g.rotation.set(0.04 * Math.sin(time * 9 * (sp > 0 ? 1 : 0.2)), -BOAT.h, 0);
      BOAT.g.userData.key.rotation.x += dt * 12 * sp / 0.11;
    }
  }
  // bath bombs: dropped from her hand, they fall in, float and fizz away, colouring the water
  if (crossed('bathbomb', 11, 0.42)) {
    if (!BOMB.mesh) { BOMB.mesh = new THREE.Mesh(new THREE.SphereGeometry(0.032, 20, 14), new THREE.MeshStandardMaterial({roughness: 0.95})); WASH.grp.add(BOMB.mesh);
      const N = 90, ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); BOMB.fizz = new THREE.Points(ge, new THREE.PointsMaterial({color: '#ffffff', size: 0.008, transparent: true, opacity: 0.8, depthWrite: false})); BOMB.fizz.frustumCulled = false; BOMB.fizz.userData.l = new Float32Array(N).map(() => Math.random()); WASH.grp.add(BOMB.fizz); }
    wpos('hand_R', _tv); BOMB.x = Math.max(tx - 0.3, Math.min(tx + 0.9, _tv.x)); BOMB.z = Math.max(tz - 0.3, Math.min(tz + 0.3, _tv.z)); BOMB.y = _tv.y; BOMB.v = 0; BOMB.st = 1;
    BOMB.col.set(BOMBC[BOMB.n % BOMBC.length]); BOMB.mesh.material.color.copy(BOMB.col); BOMB.mesh.scale.setScalar(1); BOMB.n++;
    if (PROPM.bomb) PROPM.bomb.userData.m.material.color.set(BOMBC[BOMB.n % BOMBC.length]);
  }
  if (BOMB.mesh) {
    BOMB.mesh.visible = BOMB.st > 0 && WASH.on; BOMB.fizz.visible = BOMB.st === 2;
    if (BOMB.st === 1) { BOMB.v -= 9.8 * dt; BOMB.y += BOMB.v * dt; if (BOMB.y <= 0.44) { BOMB.y = 0.44; BOMB.st = 2; BOMB.t0 = time; } }
    if (BOMB.st === 2) { const age = time - BOMB.t0, k = Math.max(0, 1 - age / 9); BOMB.mesh.scale.setScalar(Math.max(0.05, k)); BOMB.y = 0.438 + 0.004 * Math.sin(time * 6);
      BOMB.x += Math.sin(time * 0.7) * dt * 0.02; BOMB.tint = Math.min(1, BOMB.tint + dt * 0.12); WASH.bombCol = BOMB.col;
      const P = BOMB.fizz.geometry.attributes.position.array, L = BOMB.fizz.userData.l;
      for (let i = 0; i < L.length; i++) { L[i] += dt * (0.8 + (i % 7) * 0.1); if (L[i] > 1) L[i] = 0; const a = i * 2.39996, r = (0.02 + 0.05 * L[i]) * (0.4 + k);
        P[3 * i] = BOMB.x + Math.cos(a + time) * r; P[3 * i + 1] = 0.44 + 0.07 * L[i] * (0.3 + k); P[3 * i + 2] = BOMB.z + Math.sin(a + time) * r; }
      BOMB.fizz.geometry.attributes.position.needsUpdate = true; BOMB.fizz.material.opacity = 0.8 * k;
      if (age > 9) BOMB.st = 0; }
    BOMB.mesh.position.set(BOMB.x, BOMB.y, BOMB.z);
  }
  // the water takes the colour, and goes clear again once she is out
  if (ACT.at !== 'bath') BOMB.tint = Math.max(0, BOMB.tint - dt * 0.05);
  if (WASH.water) { WASH.baseCol ??= WASH.water.material.color.clone(); WASH.water.material.color.copy(WASH.baseCol).lerp(WASH.bombCol ?? WASH.baseCol, 0.8 * BOMB.tint); WASH.water.material.opacity = 0.5 + 0.3 * BOMB.tint; }
}
const BUB = {n: 60, p: null, v: null, l: null, s: null, life: null, acc: 0};
function stepBubbles(dt) {
  const wm = Math.max(W.bubbles ?? 0, W.bathbubbles ?? 0), m = (W.bubbles ?? 0) >= (W.bathbubbles ?? 0) ? 'bubbles' : 'bathbubbles';
  if (wm < 0.3 && !TOY.bub) return;
  if (!TOY.bub) {
    TOY.bub = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshPhysicalMaterial({color: '#ffffff', roughness: 0, metalness: 0, transparent: true, opacity: 0.22, iridescence: 1, iridescenceIOR: 1.3, iridescenceThicknessRange: [200, 600], envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide}), BUB.n);
    TOY.bub.frustumCulled = false; scene.add(TOY.bub);
    BUB.p = new Float32Array(BUB.n * 3); BUB.v = new Float32Array(BUB.n * 3); BUB.l = new Float32Array(BUB.n); BUB.s = new Float32Array(BUB.n); BUB.life = new Float32Array(BUB.n);
  }
  // spawn at the wand's ring
  const g = PROPM.wand;
  if (wm > 0.5 && g?.visible) {
    const c = loopC(m, 6), rate = c > 0.26 && c < 0.6 ? 12 : c > 0.68 && c < 0.95 ? 6 : 0; BUB.acc += rate * dt;
    g.updateMatrixWorld(true); const ring = g.localToWorld(_tv.set(0, 0.16, 0));
    while (BUB.acc >= 1) { BUB.acc--; let i = -1; for (let k = 0; k < BUB.n; k++) if (BUB.l[k] <= 0) { i = k; break; } if (i < 0) break;
      const blow = rate > 7, sp = blow ? 0.35 + Math.random() * 0.25 : 0.05;
      BUB.p.set([ring.x, ring.y, ring.z], 3 * i); BUB.v.set([_tf.x * sp + (Math.random() - 0.5) * 0.15, 0.05 + Math.random() * 0.1, _tf.z * sp + (Math.random() - 0.5) * 0.15], 3 * i);
      BUB.s[i] = 0.01 + Math.random() * 0.022; BUB.life[i] = 3 + Math.random() * 4; BUB.l[i] = BUB.life[i]; }
  }
  let any = 0;
  for (let i = 0; i < BUB.n; i++) {
    if (BUB.l[i] <= 0) { _tm.makeScale(0, 0, 0); TOY.bub.setMatrixAt(i, _tm); continue; } any = 1;
    BUB.l[i] -= dt; const o = 3 * i, dr = Math.exp(-dt * 0.8);
    BUB.v[o] = BUB.v[o] * dr + Math.sin(time * 1.3 + i) * dt * 0.04; BUB.v[o + 1] = BUB.v[o + 1] * dr + dt * 0.015; BUB.v[o + 2] = BUB.v[o + 2] * dr + Math.cos(time * 1.1 + i * 1.7) * dt * 0.04;
    BUB.p[o] += BUB.v[o] * dt; BUB.p[o + 1] += BUB.v[o + 1] * dt; BUB.p[o + 2] += BUB.v[o + 2] * dt;
    if (BUB.p[o + 1] < 0.02 || BUB.p[o + 1] > 2.8) BUB.l[i] = 0;
    const age = BUB.life[i] - BUB.l[i], sc = BUB.s[i] * Math.min(1, age * 6) * (BUB.l[i] < 0.08 ? BUB.l[i] / 0.08 : 1);
    _tm.compose(_tv2.set(BUB.p[o], BUB.p[o + 1], BUB.p[o + 2]), _tq9.identity(), _tv3.setScalar(sc)); TOY.bub.setMatrixAt(i, _tm);
  }
  TOY.bub.instanceMatrix.needsUpdate = true; TOY.bub.visible = !!any;
}
// ---- things held in her right hand while a motion that uses them plays: a sponge, a razor, a towel
const PROPOF = {scrub: 'sponge', shave: 'razor', towel: 'towel', bathshave: 'razor', bathwash: 'sponge', bathsoap: 'soap'}, PROPM = {};
// [motion, prop, hand, when (seconds since the motion started) or null]
const PROPS = [['ucoffee', 'mug', 'L'], ['ucoffee', 'mug2', 'R', lt => lt < 2.9], ['ushare', 'glass', 'R'], ['utowel', 'towel', 'R', lt => lt < 2.2], ['ulotion2', 'lotion', 'R', lt => lt < 1.6], ['ureadto', 'book', 'R'], ['unote', 'heart', 'L', lt => lt > 2 && lt < 7.8], ['utray', 'berry', 'R', lt => (lt % 10) < 4.6], ['upillow', 'pillow', 'R', lt => lt < 1.72], ['utreat', 'berry', 'R', lt => lt < 6.4], ['tvwatch', 'remote', 'R'], ['movienight', 'remote', 'R'], ['backrub', 'lotion', 'R', lt => (lt % 16) < 1.9], ['hugselfie', 'phone', 'R'], ['hairplay', 'hairbrush', 'R'], ['boothsip', 'glass', 'R'], ['barlean', 'glass', 'R'], ['stoolsip', 'glass', 'R'], ['toast', 'glass', 'R'], ['lotion', 'lotion', 'L', lt => (lt % 10) < 1.9], ['bubbles', 'wand', 'R'], ['bubbles', 'bottle', 'L'], ['bathbubbles', 'wand', 'R'], ['bathbubbles', 'bottle', 'L'], ['selfie', 'phone', 'R'],
  ['nails', 'brush', 'R', lt => lt < 13.4], ['nails', 'polish', 'L', lt => lt < 13.4], ['bathbomb', 'bomb', 'R', lt => (lt % 11) < 11 * 0.42], ['bathboat', 'boat', 'L', lt => (lt % 14) < 14 * 0.6], ['dmaskon', 'jar', 'L', lt => lt < 3.4], ['lipstick', 'lipstick', 'R', lt => (lt % 14) < 14 * 0.5], ['phonelie', 'phone', 'R'], ['readbed', 'book', 'R'], ['sofalounge', 'phone', 'R'], ['phonecall', 'phone', 'R'], ['singalong', 'hairbrush', 'R']];
function propMesh(k) {
  if (PROPM[k]) return PROPM[k];
  const g = new THREE.Group();
  if (k === 'sponge') { const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.035, 3, 3, 2), new THREE.MeshStandardMaterial({color: '#f2c94c', roughness: 1})); g.add(m); }
  if (k === 'razor') { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.13, 12), new THREE.MeshPhysicalMaterial({color: '#e58fb0', roughness: 0.3, clearcoat: 1})); h.position.y = 0.02;
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.014, 0.012), new THREE.MeshStandardMaterial({color: '#dfe3e8', metalness: 0.9, roughness: 0.2})); hd.position.y = 0.09; g.add(h, hd); }
  if (k === 'soap') { const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.035, 6, 14), new THREE.MeshPhysicalMaterial({color: '#f3d9e6', roughness: 0.35, clearcoat: 0.6})); m.scale.set(1, 1, 0.6); m.rotation.z = Math.PI / 2; m.position.y = 0.01; g.add(m); }
  const PM = (c, o = {}) => new THREE.MeshPhysicalMaterial({color: c, roughness: 0.3, clearcoat: 0.6, ...o});
  if (k === 'lotion') { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.13, 20), PM('#f4efe6')); m.position.y = 0.02; const pmp = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.04, 10), PM('#e9b9c8')); pmp.position.y = 0.1; g.add(m, pmp); }
  if (k === 'wand') { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 8), PM('#ff6fae')); st.position.y = 0.06; const rg = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.003, 8, 24), PM('#ff6fae')); rg.position.y = 0.16; g.add(st, rg); }
  if (k === 'bottle') { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.09, 16), PM('#8fd3ff', {transmission: 0.6, opacity: 0.8, transparent: true})); m.position.y = 0.02; const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.015, 16), PM('#ff6fae')); cap.position.y = 0.072; g.add(m, cap); }
  if (k === 'hairbrush') { const hd = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.11, 16), PM('#d9a0b8')); hd.position.y = 0.03; const bh = new THREE.Mesh(new THREE.SphereGeometry(0.034, 20, 14), PM('#d9a0b8')); bh.scale.set(1, 1.35, 0.55); bh.position.y = 0.115;
    const br = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 10), new THREE.MeshStandardMaterial({color: '#2a2224', roughness: 1})); br.scale.set(0.95, 1.3, 0.35); br.position.set(0, 0.115, 0.014); g.add(hd, bh, br); }
  if (k === 'book') { const cv = PM('#7a2a3a', {roughness: 0.6}), pg = PM('#f6f1e6', {roughness: 0.9});
    for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.17, 0.004), cv); c.position.set(s * 0.056, 0.06, 0.02); c.rotation.y = -s * 0.25; g.add(c);
      const pp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.012), pg); pp.position.set(s * 0.052, 0.06, 0.028); pp.rotation.y = -s * 0.25; g.add(pp); } }
  if (k === 'lipstick') { const cs = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.055, 20), PM('#c9a24a', {metalness: 1, roughness: 0.25})); cs.position.y = 0.0;
    const bu = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0078, 0.02, 18), PM('#b3263e', {roughness: 0.35})); bu.position.y = 0.037; bu.rotation.z = 0.25; g.add(cs, bu); }
  if (k === 'phone') { const m = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.155, 0.009), PM('#1b1c22', {metalness: 0.4})); m.position.set(0, 0.06, 0.012); const cam = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 14), new THREE.MeshStandardMaterial({color: '#05060a', emissive: '#ffffff', emissiveIntensity: 0})); cam.rotation.x = Math.PI / 2; cam.position.set(0.02, 0.12, 0.018); g.userData.flash = cam.material; g.add(m, cam); }
  if (k === 'remote') { const m = new THREE.Mesh(new RoundedBoxGeometry(0.045, 0.17, 0.018, 3, 0.008), PM('#1c1d22', {roughness: 0.5})); m.position.set(0, 0.05, 0.01); g.add(m);
    for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.004, 10), PM(i ? '#55575e' : '#d33', {roughness: 0.6})); b.rotation.x = Math.PI / 2; b.position.set((i % 2 - 0.5) * 0.016, 0.1 - Math.floor(i / 2) * 0.02, 0.02); g.add(b); } }
  if (k === 'brush') { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.08, 10), PM('#222')); m.position.y = 0.03; const tip = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.012, 8), PM('#c41a3b')); tip.position.y = 0.075; g.add(m, tip); }
  if (k === 'polish') { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.035, 14), PM('#c41a3b', {transmission: 0.3})); m.position.y = 0.01; const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.03, 10), PM('#111')); cap.position.y = 0.04; g.add(m, cap); }
  if (k === 'bomb') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.032, 20, 14), new THREE.MeshStandardMaterial({color: BOMBC[BOMB.n % BOMBC.length], roughness: 0.95})); m.position.y = 0.02; g.add(m); g.userData.m = m; }
  if (k === 'boat') { const b = makeBoat(); b.scale.setScalar(1); b.position.y = 0.02; g.add(b); }
  if (k === 'jar') { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 20), PM('#f2f2f2')); const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.004, 20), new THREE.MeshStandardMaterial({color: '#9fcfae', roughness: 0.9})); lid.position.y = 0.016; g.add(m, lid); }
  if (k === 'glass') { // a cocktail coupe: a stem on a foot, a shallow bowl of pink drink, a slice on the rim
    const gl = new THREE.MeshPhysicalMaterial({color: '#f4f8ff', roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.55, clearcoat: 1, envMapIntensity: 2.5, emissive: '#30343c'});
    const ft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.004, 24), gl); ft.position.y = -0.03;
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.09, 10), gl); st.position.y = 0.015;
    const bw = new THREE.Mesh(wLathe([[0.004, 0], [0.03, 0.012], [0.048, 0.03], [0.05, 0.034]], 32), gl); bw.material = gl.clone(); bw.material.side = THREE.DoubleSide; bw.position.y = 0.06;
    const lq = new THREE.Mesh(wLathe([[0.003, 0], [0.028, 0.011], [0.044, 0.025], [0, 0.025]], 32), new THREE.MeshPhysicalMaterial({color: '#ff4f8a', roughness: 0.1, transparent: true, opacity: 0.92, emissive: '#7a0f35', clearcoat: 1})); lq.position.y = 0.062;
    const sl = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.003, 16, 1, false, 0, Math.PI), new THREE.MeshStandardMaterial({color: '#c8e86a', roughness: 0.6})); sl.rotation.x = Math.PI / 2; sl.position.set(0.045, 0.094, 0);
    g.add(ft, st, bw, lq, sl); }
  if (k === 'towel') { const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4, 0.28), new THREE.MeshPhysicalMaterial({color: '#f1ece4', roughness: 1, sheen: 1, sheenColor: new THREE.Color('#fff')})); m.position.set(0, -0.1, 0.03); g.add(m); }
  if (k === 'pillow') { const m = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.3, 0.12, 4, 0.055), new THREE.MeshPhysicalMaterial({color: '#f3ece4', roughness: 0.9, sheen: 1, sheenColor: new THREE.Color('#ffffff')})); m.position.set(0, 0.1, 0.08); g.add(m); }
  if (k === 'berry') { // a strawberry: a rounded cone of red, dotted with seeds, a green calyx on top
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.017, 20, 14), PM('#d1182f', {roughness: 0.35, clearcoat: 0.8})); b.scale.set(1, 1.3, 1); b.position.y = 0.035;
    const pa = b.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); if (y < 0) { const f = 1 + y / 0.017 * 0.45; pa.setX(i, pa.getX(i) * f); pa.setZ(i, pa.getZ(i) * f); } } b.geometry.computeVertexNormals();
    const cx = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.008, 7), new THREE.MeshStandardMaterial({color: '#3f8a2e', roughness: 0.8})); cx.position.y = 0.059; cx.rotation.x = Math.PI;
    g.add(b, cx); }
  if (k === 'mug' || k === 'mug2') { const c = k === 'mug' ? '#f1e6d8' : '#d9e6ef', m = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.09, 24), PM(c)); m.position.set(0, 0.04, 0.03);
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 16), PM(c)); h.position.set(0.04, 0.04, 0.03); h.rotation.y = Math.PI / 2;
    const cf = new THREE.Mesh(new THREE.CircleGeometry(0.034, 20), PM('#4a2c1a', {roughness: 0.2})); cf.rotation.x = -Math.PI / 2; cf.position.set(0, 0.083, 0.03); g.add(m, h, cf); }
  if (k === 'heart') { // a little red heart, as if drawn on her palm
    const s = new THREE.Shape(); s.moveTo(0, -0.02); s.bezierCurveTo(-0.03, 0.0, -0.025, 0.022, 0, 0.012); s.bezierCurveTo(0.025, 0.022, 0.03, 0.0, 0, -0.02);
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, {depth: 0.002, bevelEnabled: false}), PM('#e0304e', {roughness: 0.45, emissive: '#5a0a18'})); m.position.set(0, -0.005, 0.022); m.scale.setScalar(1.3); g.add(m); }
  g.traverse(m => { if (m.isMesh) m.castShadow = true; }); g.visible = false; scene.add(g); return PROPM[k] = g;
}
const _hq = new THREE.Quaternion(), _hp = new THREE.Vector3(), _ho = new THREE.Vector3();
function stepProps() {
  if (!SK || !bonesObj.hand_R) return;
  const want = {}; for (const m in PROPOF) if ((W[m] ?? 0) > 0.5) want[PROPOF[m]] = 'R';
  for (const [m, k, hd, when] of PROPS) if ((W[m] ?? 0) > 0.5 && (!when || when(time - (MSTART[m] ?? 0)))) want[k] = hd;
  for (const k of ['sponge', 'razor', 'towel', 'soap', 'lotion', 'wand', 'bottle', 'phone', 'brush', 'polish', 'bomb', 'boat', 'jar', 'lipstick', 'book', 'hairbrush', 'glass', 'pillow', 'berry', 'heart', 'mug', 'mug2']) {
    if (!want[k] && !PROPM[k]) continue; const g = propMesh(k); g.visible = !!want[k]; if (!g.visible) continue;
    const h = bonesObj['hand_' + want[k]]; h.updateWorldMatrix(true, false); h.matrixWorld.decompose(_hp, _hq, _ho);
    // held in the palm: a little way along the hand from the wrist and toward the palm side
    const u = SK.pelvis.u; g.position.copy(_hp).add(_ho.set(0, 0.075 * u, 0.025 * u).applyQuaternion(_hq)); g.quaternion.copy(_hq); g.scale.setScalar(u);
  }
}
// ---- using the washroom: she walks to a fixture, turns to it and uses it. A queue of steps: walk to a point
// (turning toward it first, at a walking pace), turn to face a direction, glide a short way while a motion plays
// (stepping into the bath, sitting down), then play a motion for a while or until the next request.
function actMotion(k) { if (G.motion !== k) { if ((W[k] ?? 0) < 0.05) MSTART[k] = time; G.motion = k; for (const x of $('motion').querySelectorAll('[data-mot]')) { x.classList.remove('on'); x.setAttribute('aria-pressed', false); } } }
function actCancel() {
  const pa = poolOn() ? ACT.at : null, from = ACT.from;
  actCancel0();
  if (!pa && !poolOn()) return;
  if (pa === 'water' || (poolOn() && inPool(ROOT.x, ROOT.z))) { ACT.fy = POOL.wy; ACT.at = 'water'; const m = 0.42; ROOT.x = Math.max(POOL.X0 + m, Math.min(POOL.X1 - m, ROOT.x)); ROOT.z = Math.max(POOL.Z0 + m, Math.min(POOL.Z1 - m, ROOT.z)); }
  else if (['lounger', 'seat', 'edge'].includes(pa) && from) { ROOT.x = from[0]; ROOT.z = from[1]; }
  else if (pa === 'board') { ROOT.x = POOL.X1 + 0.65; ROOT.z = -7.75; }
  else if (pa === 'block') ROOT.z = POOL.Z1 + 0.95;
}
function actCancel0() { if (CAMH.on) camHug(false); ACT.seatK = 0; LOCO.turn = false; if (ACT.at === 'bath') { ROOT.x = WASH.spots.tub[0] + 0.1; ROOT.z = WASH.spots.tub[1] + 0.9; } ACT.q = []; ACT.cur = null; ACT.fy = 0; ACT.at = null; actFx(); }
function actFx(fx = {}) { ACT.fx = fx; if (WASH.tap) WASH.tap.visible = !!fx.tap; if (WASH.handTowel) WASH.handTowel.visible = !!fx.towel; }
// the shower and bath each have several things she can do there; asking for another while she is already in
// them switches straight over, without climbing out and back in
const SHOWERS = {shower: 0, showerface: 0, showerback: Math.PI, scrub: 0}, BATHS = {bathe: 0.15, bathsoak: 0.28, bathpour: -0.04, bathleg: 0.1, bathboth: 0.11, bathshave: 0.0, bathwash: -0.04, bathsoap: -0.04, bathsubmerge: 0.33, bathplay: -0.02, bathbubbles: -0.04, bathbomb: -0.04, bathboat: -0.04};
function actGo(name, how) {
  if (!WASH.on || !SK) return;
  if (world) exitPhysics();
  const S = WASH.spots, [tx, tz] = S.tub, [hx, hz] = S.shower, [vx, vz] = S.vanity, [rx, rz] = S.rail, [sx, sz] = S.stool, q = [];
  if (name === 'shower' && ACT.at === 'shower') { how ??= Object.keys(SHOWERS)[(Object.keys(SHOWERS).indexOf(G.motion) + 1) % 4]; ACT.q = [{face: SHOWERS[how]}, {play: how, fx: {rain: 1, wet: 1}}]; ACT.cur = null; return; }
  if (name === 'bath' && ACT.at === 'bath') { how ??= Object.keys(BATHS)[(Object.keys(BATHS).indexOf(G.motion) + 1) % Object.keys(BATHS).length]; ACT.q = [{move: [tx - 0.6 + BATHS[how], tz], t: 1.2, motion: how}, {play: how, fx: {wet: 1}}]; ACT.cur = null; return; }
  // first leave wherever she is (in the suite, coming over from the bedroom through the door)
  washLeave(q);
  if (SUITE.on && !washSide(ROOT.x)) { bedLeave(q); q.push(...suiteWay(true)); }
  const sh = how && SHOWERS[how] !== undefined ? how : 'shower', bt = how && BATHS[how] !== undefined ? how : 'bathe';
  const P = {
    shower: [{walk: [2.35, -0.3]}, {walk: [2.35, -1.1]}, {walk: [hx, hz], at: 'shower'}, {face: SHOWERS[sh]}, {play: sh, fx: {rain: 1, wet: 1}}],
    bath: [{walk: [tx + 0.1, tz + 0.9]}, {face: Math.PI}, {move: [tx + 0.1, tz], t: 1.6, motion: 'stepin', fy: 0.07, at: 'bath'}, {face: Math.PI / 2}, {move: [tx - 0.6 + BATHS[bt], tz], t: 1.8, motion: bt, fy: 0.07}, {play: bt, fx: {wet: 1}}],
    sink: [{walk: [vx + 0.7, vz]}, {face: -Math.PI / 2}, {play: 'washface', fx: {tap: 1, wet: 0.5}}],
    mirror: [{walk: [vx + 0.8, vz - 0.05]}, {face: -Math.PI / 2}, {play: how || 'mirror'}],
    lipstick: [{walk: [vx + 0.55, vz]}, {face: -Math.PI / 2}, {play: 'lipstick'}],
    fogwipe: [{walk: [vx + 0.42, vz - 0.04]}, {face: -Math.PI / 2}, {fn: () => { FOG.goal = 1; }}, {play: 'fogwipe'}],
    tallmirror: [{walk: S.tall}, {face: Math.atan2(0.23, 0.97)}, {play: how || 'fitcheck'}],
    towel: [{walk: [rx - 0.62, rz]}, {face: Math.PI / 2}, {play: 'towel', fx: {dry: 1}}],
    edge: [{walk: [tx + 0.1, tz + 0.95]}, {face: 0}, {move: [tx + 0.1, tz + 0.55], t: 1.2, motion: 'sit', seat: 1, seatY: 0.63, at: 'edge'}, {play: 'sit'}],
    nails: [{walk: [tx + 0.1, tz + 0.95]}, {face: 0}, {move: [tx + 0.1, tz + 0.55], t: 1.2, motion: 'sit', seat: 1, seatY: 0.63, at: 'edge'}, {play: 'nails'}],
    shave: [{walk: [sx + 0.1, sz + 0.47]}, {face: Math.PI}, {play: 'shave', at: 'stool'}],
    centre: [{walk: [0, 0]}, {face: 0}, {play: 'idle', t: 0.1}]}[name];
  ACT.q = q.concat(P); ACT.cur = null; actFx();
}
function turnTo(yaw, dt, rate) { let d = yaw - ACT.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); const st = Math.sign(d) * Math.min(Math.abs(d), rate * dt); ACT.yaw += st; return Math.abs(d - st); }
function stepAct(dt) {
  // skin: wet under the water, dried by the towel, drying slowly by itself
  const fx = ACT.fx || {};
  if (fx.wet) WET.k = Math.min(fx.wet, WET.k + dt * 0.5 * fx.wet); else if (fx.dry) WET.k = Math.max(0, WET.k - dt * 0.18); else WET.k = Math.max(0, WET.k - dt * 0.01);
  if (WASH.rain) WASH.rainOn = !!fx.rain || !!$('raintog')?.checked;
  if (WASH.handTowel?.visible && bonesObj.hand_R) { bonesObj.hand_R.updateWorldMatrix(true, false); WASH.handTowel.position.setFromMatrixPosition(bonesObj.hand_R.matrixWorld); WASH.handTowel.quaternion.setFromRotationMatrix(bonesObj.hand_R.matrixWorld); }
  if (!ACT.cur) { ACT.cur = ACT.q.shift() || null; if (!ACT.cur) return; const c = ACT.cur; c.t0 = time; c.x0 = ROOT.x; c.z0 = ROOT.z; c.fy0 = ACT.fy; if (c.at !== undefined && !c.walk) ACT.at = c.at; }
  const c = ACT.cur, u = SK.pelvis.u; let done = false;
  if (c.walk) {
    const dx = c.walk[0] - ROOT.x, dz = c.walk[1] - ROOT.z, d = Math.hypot(dx, dz);
    if (d < 0.03) { done = true; if (c.at !== undefined) ACT.at = c.at; }
    else {
      const left = turnTo(Math.atan2(dx, dz), dt, 3.2);
      actMotion('walk'); LOCO.turn = left > 0.9;
      if (left < 0.9) { const sp = Math.min(0.9 * u, d * 3) * (1 - left / 0.9) * Math.min(1, W.walk * 1.5); ROOT.x += dx / d * Math.min(d, sp * dt); ROOT.z += dz / d * Math.min(d, sp * dt); }
    }
  } else if (c.face !== undefined) { const left = turnTo(c.face, dt, 2.2); LOCO.turn = left > 0.02; if (!LOCO.turn) { done = true; if (G.motion === 'walk') actMotion('idle'); } else if (['idle', 'still', 'walk'].includes(G.motion)) actMotion(left > 0.12 ? 'walk' : 'idle'); }
  else if (c.move) {
    actMotion(c.motion); const k = Math.min(1, (time - c.t0) / c.t), e = c.ease ? c.ease(k) : k * k * (3 - 2 * k);
    ROOT.x = c.x0 + (c.move[0] - c.x0) * e; ROOT.z = c.z0 + (c.move[1] - c.z0) * e; if (c.fy !== undefined) ACT.fy = c.fy0 + (c.fy - c.fy0) * e;
    if (c.seat !== undefined) { if (c.sk0 === undefined) { c.sk0 = ACT.seatK; if (c.seatY !== undefined) ACT.seatY = c.seatY; } ACT.seatK = c.sk0 + (c.seat - c.sk0) * e; }
    done = k >= 1;
  } else if (c.swim) {
    // swimming to a point: turning toward it while barely moving, then stroking on at the stroke's own speed
    actMotion(c.m); const dx = c.swim[0] - ROOT.x, dz = c.swim[1] - ROOT.z, d = Math.hypot(dx, dz);
    if (d < 0.04) done = true;
    else { const left = turnTo(Math.atan2(dx, dz), dt, c.v > 1.2 ? 2.8 : 1.6), sp = c.v * u * (left > 0.5 ? 0.25 : 1 - 0.6 * left) * Math.min(1, 0.25 + d * 1.5); ROOT.x += dx / d * Math.min(d, sp * dt); ROOT.z += dz / d * Math.min(d, sp * dt); }
  } else if (c.until) { if (c.until()) done = true;
  } else if (c.fn) { c.fn(); done = true;
  } else if (c.wait !== undefined) { if (time - c.t0 > c.wait) done = true;
  } else if (c.play) { actMotion(c.play); if (c.fx && ACT.fx !== c.fx) actFx(c.fx); if (c.t !== undefined && time - c.t0 > c.t) done = true; }
  if (done) ACT.cur = null;
}
function initActs() {
  const box = $('washacts'); if (!box) return;
  box.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) actGo(b.dataset.act, b.dataset.how); });
  box.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (b && b.dataset.x === 'nailoff') { NAIL.L = 0; NAIL.R = 0; } });
  $('wearacts').addEventListener('click', e => { const d = e.target.closest('[data-dress]'); if (d) dressGo(d.dataset.dress, d.dataset.on === '1');
    const c = e.target.closest('[data-cos]'); if (c) setCostume(c.dataset.cos); });
}
function initWash() {
  initActs();
  $('raintog')?.addEventListener('change', e => { WASH.rainOn = e.target.checked; });
  localStorage.removeItem('bc_wash'); // the old separate washroom's switch
}

// ---- first-person view and keyboard play. V switches to her own eyes: the camera sits just in front of them and
// turns with her head; drag to look round, scroll to widen or narrow the view. The keys work in either view and
// at any time, even in the middle of something else: walk and run her about, jump, sit, lie down, roll, use
// whatever is nearest, or send her to any fixture by number.
const POV = {on: false, mode: 'her', yaw: 0, pitch: 0, fov: 70, drag: null, saved: null, q: new THREE.Quaternion(), init: false};
const KEYS = {};
const _pe1 = new THREE.Vector3(), _pe2 = new THREE.Vector3(), _pf = new THREE.Vector3(), _phq = new THREE.Quaternion(), _pm4 = new THREE.Matrix4();
function setPOV(on, mode = 'her') {
  if (!SK) return;
  if (on && mode === 'snake' && !SNAKE.on) return;
  if (on && POV.on) { // switching between her eyes and the snake's
    if (mode === POV.mode) return;
    POV.mode = mode; POV.yaw = POV.pitch = 0; POV.init = false; if (SNAKE.head) SNAKE.head.visible = mode !== 'snake'; hairRoot.visible = true; if (hornGrp) hornGrp.visible = true; povButtons();
    showHint(mode === 'snake' ? "Snake's view: drag to look round, scroll to change the view" : 'First-person view: drag to look round, scroll to change the view, V to leave', 2200); return;
  }
  if (on === POV.on) return;
  POV.on = on; POV.mode = on ? mode : 'her'; povButtons();
  if (SNAKE.head) SNAKE.head.visible = !(on && mode === 'snake');
  if (on) { POV.saved = {p: camera.position.clone(), t: controls.target.clone(), fov: camera.fov}; POV.yaw = 0; POV.pitch = 0; POV.init = false; controls.enabled = false; camera.fov = POV.fov; camera.near = 0.01; }
  else { const s = POV.saved; if (s) { camera.position.copy(s.p); controls.target.copy(s.t); camera.fov = s.fov; } camera.near = 0.02; controls.enabled = true; hairRoot.visible = true; if (hornGrp) hornGrp.visible = true; }
  camera.updateProjectionMatrix();
  if (on && mode === 'snake') { camera.near = 0.004; camera.updateProjectionMatrix(); showHint("Snake's view: drag to look round, scroll to change the view, press it again to leave", 2600); return; }
  showHint(on ? 'First-person view: drag to look round, scroll to change the view, V to leave' : 'Back to the orbit view', 2200);
}
function povButtons() {
  for (const [id, m] of [['povbtn', 'her'], ['snakepov', 'snake']]) { const b = $(id), on = POV.on && POV.mode === m; b?.classList.toggle('on', on); b?.setAttribute('aria-pressed', on); }
}
// through the snake's eyes: just above and behind its snout, looking the way it is going; it rolls a little with
// the snake as it winds round her, but mostly stays level so the view is not dizzying
const _sq = new THREE.Quaternion(), _sf = new THREE.Vector3(), _su = new THREE.Vector3();
function stepSnakePOV(dt) {
  if (!SNAKE.on || !SNAKE.head) { setPOV(false); return; }
  const hd = SNAKE.head, sc = hd.scale.x; // about the snake's radius
  _sf.set(0, 0, 1).applyQuaternion(hd.quaternion).normalize(); _su.set(0, 1, 0).applyQuaternion(hd.quaternion).normalize();
  camera.position.copy(hd.position).addScaledVector(_su, sc * 0.75).addScaledVector(_sf, sc * 0.4);
  // looking half the way it is going and half at her, so she stays in view as it winds round her
  if (bonesObj.chest) { const tb = bonesObj.chest.getWorldPosition(_pe1).sub(camera.position).normalize(); _sf.multiplyScalar(0.5).addScaledVector(tb, 0.5).normalize(); }
  const yaw = Math.atan2(_sf.x, _sf.z) + POV.yaw, pitch = Math.max(-1.45, Math.min(1.45, Math.asin(Math.max(-1, Math.min(1, _sf.y))) + POV.pitch));
  _pe2.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const up = new THREE.Vector3(0, 1, 0).lerp(_su, 0.3).normalize();
  _pm4.lookAt(_pe2.multiplyScalar(-1), new THREE.Vector3(), up); _sq.setFromRotationMatrix(_pm4);
  if (!POV.init) { POV.q.copy(_sq); POV.init = true; } else POV.q.slerp(_sq, Math.min(1, dt * 8));
  camera.quaternion.copy(POV.q);
}
function stepPOV(dt) {
  if (POV.on && POV.mode === 'snake') { stepSnakePOV(dt); return; }
  if (!POV.on || !eyes.length || !bonesObj.head) return;
  const u = SK.pelvis.u;
  _pe1.set(0, 0, 0); for (const e of eyes) _pe1.add(e.getWorldPosition(_pe2)); _pe1.divideScalar(eyes.length);
  bonesObj.head.getWorldQuaternion(_phq); _pf.copy(eyes[0].userData.n).applyQuaternion(_phq).normalize();
  // where she looks, plus where you drag the view; her head's tilt is followed only in part so the view stays calm
  const yaw = Math.atan2(_pf.x, _pf.z) + POV.yaw, pitch = Math.max(-1.45, Math.min(1.45, Math.asin(Math.max(-1, Math.min(1, _pf.y))) * 0.7 + POV.pitch));
  _pe2.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  camera.position.copy(_pe1).addScaledVector(_pf, 0.06 * u);
  _pm4.lookAt(_pe2.multiplyScalar(-1), new THREE.Vector3(), camera.up); const want = new THREE.Quaternion().setFromRotationMatrix(_pm4);
  if (!POV.init) { POV.q.copy(want); POV.init = true; } else POV.q.slerp(want, Math.min(1, dt * 14));
  camera.quaternion.copy(POV.q);
  hairRoot.visible = false; if (hornGrp) hornGrp.visible = false;
}
// the room's solid parts, as boxes and circles, so she walks round them
function blockers() {
  if (poolOn() && POOL.blk) return {lim: [-7.3, 7.3, -8.35, 7.8], box: POOL.blk};
  if (CLUB.on && CLUB.built) return {lim: [-4.6, 4.6, -3.6, 3.7], box: [[-1.5, 1.5, -3.25, -0.15], [3.1, 5, -2.75, 2.75], [-5, -3.05, -2.0, 3.0], [-3.35, -1.85, -3.1, -2.4], [1.65, 2.85, -3.6, -2.35], [-3.05, -1.85, -1.45, -0.25], [-3.6, -2.4, 2.6, 3.8]]};
  if (BED.on && BED.spots) {
    const o = BED.ox, w = BED.oz, b = BED_BLK.map(([a, c, d, e]) => [a + o, c + o, d + w, e + w]);
    if (!SUITE.on || !WASH.spots) return {lim: [-2.75 + o, 2.75 + o, -2.15 + w, 2.4 + w], box: b};
    // the suite: the bedroom, the passage with its console, and the bathroom behind its glass wall, open at the door
    return {lim: [-2.75 + o, 2.35, -2.15 + w, 2.15], box: b.concat(washBlk(), [[3.2 + o, 4.0 + o, -2.4 + w, -2.1 + w], [-2.68, -2.58, -2.7, 1.62], [-2.68, -2.58, 2.38, 2.6], [-2.6, 2.7, -2.7, -2.0]])};
  }
  return {box: [], lim: [-4, 4, -4, 4]};
}
const BED_BLK = [[-1.5, 0.3, -2.4, -0.2], [-2.0, -1.45, -2.4, -1.95], [0.25, 0.8, -2.4, -1.95], [2.0, 3, -0.15, 2.05], [1.15, 1.95, 0.55, 1.35], [-3, -2.38, -2.4, -1.18], [2.1, 3, -2.4, -1.6], [-3, -2.4, 2.0, 2.6], [-3, -2.68, -1.2, -0.12]];
function washBlk() {
  const [tx, tz] = WASH.spots.tub, b = [[tx - 1.18, tx + 1.18, tz - 0.52, tz + 0.52], [1.33, 2.12, -0.74, -0.7], [1.33, 1.37, -2, -0.72], [-2.6, -2.08, 0.33, 1.57], [tx + 1.31, tx + 1.41, tz - 0.05, tz + 0.05], [0.33, 0.77, -2, -1.4], [tx - 1.04, tx - 0.6, tz + 0.87, tz + 1.13], [0.6, 1.3, 1.5, 2.05]];
  return b;
}
function keyMove(x, z, r) {
  const B = blockers();
  for (const [x0, x1, z0, z1] of B.box) {
    const cx = Math.max(x0, Math.min(x, x1)), cz = Math.max(z0, Math.min(z, z1)), dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
    if (d < r) { if (d > 1e-6) { x = cx + dx / d * r; z = cz + dz / d * r; } else { const m = [x - x0, x1 - x, z - z0, z1 - z], i = m.indexOf(Math.min(...m)); if (i === 0) x = x0 - r; else if (i === 1) x = x1 + r; else if (i === 2) z = z0 - r; else z = z1 + r; } }
  }
  const [a, b, c, d] = B.lim; return [Math.max(a, Math.min(b, x)), Math.max(c, Math.min(d, z))];
}
const KMOT = {c: 'floorsit', x: 'lie', r: 'roll', q: 'idle'}, KACT = {1: 'shower', 2: 'bath', 3: 'sink', 4: 'mirror', 5: 'towel', 6: 'edge', 7: 'tallmirror', 0: 'centre'};
let kWalking = false, kSpd = 0, kTurned = false;
// Walk or Run picked from the menu: she walks round the room by herself, steering clear of the walls and furniture
const AUTOW = {on: false, run: false, t: 0, goal: null};
function freeAhead(x, z, a, r) {
  const lim = WASH.on || BED.on || CLUB.on || poolOn() ? 99 : 1.9; // in the open studio she keeps to a circle in view
  for (let d = 0.25; d <= 1.75; d += 0.25) { const px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d, [qx, qz] = keyMove(px, pz, r); if (Math.hypot(qx - px, qz - pz) > 0.02 || Math.hypot(px, pz) > lim) return d - 0.25; }
  return 1.75;
}
function useNearest() {
  if (!WASH.on || !WASH.spots) return;
  const S = WASH.spots, x = ROOT.x, z = ROOT.z, opts = [['shower', S.shower[0], S.shower[1]], ['bath', S.tub[0], S.tub[1] + 0.6], ['sink', S.vanity[0] + 0.7, S.vanity[1]], ['towel', S.rail[0] - 0.6, S.rail[1]], ['tallmirror', S.tall[0], S.tall[1]]];
  let best = null, bd = 1.6; for (const [k, ox, oz] of opts) { const d = Math.hypot(x - ox, z - oz); if (d < bd) { bd = d; best = k; } }
  if (best) actGo(best); else showHint('Nothing to use here: walk up to the shower, bath, basin, mirror or towels', 2000);
}
function stepKeys(dt) {
  if (!SK || world) return;
  const f = (KEYS.w || KEYS.arrowup ? 1 : 0) - (KEYS.s || KEYS.arrowdown ? 1 : 0), t = (KEYS.a || KEYS.arrowleft ? 1 : 0) - (KEYS.d || KEYS.arrowright ? 1 : 0);
  if (poolOn() && ACT.at === 'water') { swimKeys(dt, f, t); return; }
  const u = SK.pelvis.u, jumping = G.motion === 'jump' && time - (MSTART.jump ?? 0) < 1.8;
  if (f || t) { if (ACT.cur || ACT.at) actCancel(); ACT.q = []; AUTOW.on = false; }
  let fw = f, run = KEYS.shift && f > 0;
  if (AUTOW.on && (ACT.cur || ACT.q.length || ACT.at || !['walk', 'run'].includes(G.motion))) AUTOW.on = false;
  if (AUTOW.on) {
    // look ahead every quarter second for the nearest heading with room to walk
    AUTOW.t -= dt;
    if (AUTOW.t <= 0 || AUTOW.goal === null) { AUTOW.t = 0.25; const r = 0.3 * u;
      let best = ACT.yaw, bd = -1; for (const o of [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.4, -1.4, 2.0, -2.0, 2.6, -2.6, Math.PI]) { const a = ACT.yaw + o, d = freeAhead(ROOT.x, ROOT.z, a, r); if (d >= 1.5) { best = a; bd = d; break; } if (d > bd) { bd = d; best = a; } }
      AUTOW.goal = best; }
    let dy = AUTOW.goal - ACT.yaw; dy -= Math.round(dy / TAU) * TAU;
    ACT.yaw += Math.max(-1.3 * dt, Math.min(1.3 * dt, dy)); fw = Math.abs(dy) > 1.6 ? 0.35 : 1; run = AUTOW.run;
  }
  if (t) ACT.yaw += t * (run ? 1.5 : Math.abs(kSpd) > 0.2 * u ? 1.6 : 2.4) * dt;
  const want = fw > 0 ? (run ? 3.0 : 1.0) * u * fw : fw < 0 ? -0.6 * u : 0;
  kSpd += Math.max(-(kSpd > 1.2 * u ? 3 : 4) * u * dt, Math.min((run ? 3.5 : 2.5) * u * dt, want - kSpd));
  if (Math.abs(kSpd) > 0.01 * u) {
    const nx = ROOT.x + Math.sin(ACT.yaw) * kSpd * dt, nz = ROOT.z + Math.cos(ACT.yaw) * kSpd * dt; [ROOT.x, ROOT.z] = keyMove(nx, nz, 0.28 * u);
    if (!jumping) actMotion(Math.abs(kSpd) > 1.9 * u ? 'run' : 'walk'); kWalking = true;
  } else if (kWalking) { kWalking = false; kSpd = 0; if (!jumping && (G.motion === 'walk' || G.motion === 'run')) actMotion('idle'); }
  else if (t && !jumping && !ACT.cur && ['idle', 'still', 'walk', 'run'].includes(G.motion)) actMotion('walk');
  LOCO.turn = !!t && Math.abs(kSpd) < 0.01 * u;
  if (!t && !f && !kWalking && !ACT.cur && !AUTOW.on && G.motion === 'walk' && LOCO.v < 0.05 * u && kTurned) actMotion('idle');
  kTurned = !!t;
}
function keyDown(e) {
  if (/input|textarea|select/i.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase(); if (!SK) return;
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { KEYS[k] = true; if (k.startsWith('arrow')) e.preventDefault(); return; }
  if (e.repeat) return;
  if (k === 'v') { setPOV(!POV.on, 'her'); return; }
  if (poolOn() && ACT.at === 'water' && (k === ' ' || k === 'e')) { e.preventDefault(); if (k === 'e') poolGo('climbout'); else { ACT.q = []; ACT.cur = null; actMotion('splashplay'); } return; }
  if (k === ' ') { e.preventDefault(); if (ACT.at === 'bath') return; if (ACT.cur || ACT.at) actCancel(); actMotion('jump'); MSTART.jump = time; return; }
  if (KMOT[k]) { if (ACT.cur || ACT.at) actCancel(); actMotion(KMOT[k]); return; }
  if (k === 'e') { useNearest(); return; }
  if (KACT[k] !== undefined) { if (!WASH.on) { if (!SUITE.want) setSuite(true); if (!BED.on) setBed(true); } actGo(KACT[k]); }
}
addEventListener('keydown', keyDown);
addEventListener('keyup', e => { KEYS[e.key.toLowerCase()] = false; if (e.key === 'Shift') KEYS.shift = false; });
addEventListener('blur', () => { for (const k in KEYS) KEYS[k] = false; });
// first-person look: drag on the view; scroll changes the field of view
stage.addEventListener('pointerdown', e => { if (!POV.on || e.target !== canvas) return; e.stopImmediatePropagation(); POV.drag = {x: e.clientX, y: e.clientY}; canvas.setPointerCapture(e.pointerId); }, true);
stage.addEventListener('pointermove', e => { if (!POV.on) return; if (POV.drag) { POV.yaw -= (e.clientX - POV.drag.x) * 0.005; POV.pitch = Math.max(-1.3, Math.min(1.3, POV.pitch - (e.clientY - POV.drag.y) * 0.005)); POV.drag = {x: e.clientX, y: e.clientY}; } e.stopImmediatePropagation(); }, true);
stage.addEventListener('pointerup', e => { if (!POV.on) return; POV.drag = null; e.stopImmediatePropagation(); }, true);
stage.addEventListener('wheel', e => { if (!POV.on || e.target !== canvas) return; e.preventDefault(); e.stopImmediatePropagation(); POV.fov = Math.max(40, Math.min(100, POV.fov + Math.sign(e.deltaY) * 4)); camera.fov = POV.fov; camera.updateProjectionMatrix(); }, {capture: true, passive: false});
function initPOV() { $('povbtn')?.addEventListener('click', () => setPOV(!(POV.on && POV.mode === 'her'), 'her')); $('snakepov')?.addEventListener('click', () => setPOV(!(POV.on && POV.mode === 'snake'), 'snake')); $('keyhelp')?.addEventListener('click', () => $('keys').hidden = !$('keys').hidden); }

// ---- the steamed-up mirror: a film of condensation over the vanity mirror's glass, drawn into a small canvas
// (white is fog). Her hand wipes it clear where it touches the glass; it fogs over again slowly, faster while the
// shower runs, and clears by itself over a couple of minutes once the room cools.
const FOG = {k: 0, goal: 0, cv: null, cx: null, tex: null, mesh: null, x: 0, cy: 0, cz: 0, w: 0, h: 0, dirty: 0};
function makeFog(o) {
  let box = null; o.traverse(m => { if (m.isMesh && /mirror|glass|reflect/i.test((m.material?.name || '') + m.name)) { const b = new THREE.Box3().setFromObject(m); box = box ? box.union(b) : b; } });
  const fb = new THREE.Box3().setFromObject(o), b = box && box.max.z - box.min.z > 0.2 ? box : fb, inset = b === fb ? 0.7 : 0.96;
  FOG.w = (b.max.z - b.min.z) * inset; FOG.h = (b.max.y - b.min.y) * (b === fb ? 0.74 : 0.96); FOG.cy = (b.min.y + b.max.y) / 2; FOG.cz = (b.min.z + b.max.z) / 2; FOG.x = b.max.x + 0.004;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, 256, 256);
  FOG.cv = cv; FOG.cx = cx; FOG.tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.ShaderMaterial({transparent: true, depthWrite: false, uniforms: {tFog: {value: FOG.tex}, uK: {value: 0}},
    vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tFog; uniform float uK; varying vec2 vU;
      float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main() { vec2 e = min(vU, 1.0 - vU); float edge = smoothstep(0.0, 0.08, min(e.x, e.y));
        float n = h(floor(vU * 180.0)) * 0.25 + 0.75, f = texture2D(tFog, vU).r * uK * edge;
        gl_FragColor = vec4(vec3(0.9, 0.93, 0.95) * n, f * 0.82); }`});
  FOG.mesh = new THREE.Mesh(new THREE.PlaneGeometry(FOG.w, FOG.h), mat); FOG.mesh.rotation.y = Math.PI / 2; FOG.mesh.position.set(FOG.x, FOG.cy, FOG.cz); FOG.mesh.renderOrder = 3; FOG.mesh.visible = false;
  WASH.grp?.add ? WASH.grp.add(FOG.mesh) : scene.add(FOG.mesh); FOG.parented = !!WASH.grp?.add;
}
function stepFog(dt) {
  if (!FOG.mesh) return;
  const steam = WASH.on && WASH.rainOn;
  if (steam) FOG.goal = Math.min(1, FOG.goal + dt / 25);
  if (!steam && !(W.fogwipe > 0.3)) FOG.goal = Math.max(0, FOG.goal - dt / 140);
  FOG.k += (FOG.goal - FOG.k) * Math.min(1, dt * 1.2);
  FOG.mesh.visible = WASH.on && FOG.k > 0.01; FOG.mesh.material.uniforms.uK.value = FOG.k;
  if (!FOG.mesh.visible) { if (FOG.k < 0.01 && FOG.dirty !== -1) { FOG.cx.globalAlpha = 1; FOG.cx.fillStyle = '#fff'; FOG.cx.fillRect(0, 0, 256, 256); FOG.tex.needsUpdate = true; FOG.dirty = -1; } return; }
  const cx = FOG.cx; let ch = false;
  // fogging over again where it was wiped
  cx.globalAlpha = Math.min(1, dt * (steam ? 0.08 : 0.012)); cx.fillStyle = '#fff'; cx.fillRect(0, 0, 256, 256); ch = true;
  // her fingers and palm clear it where they touch the glass
  for (const sd of ['R', 'L']) {
    const hb = bonesObj['hand_' + sd]; if (!hb) continue; hb.updateWorldMatrix(true, false); _hp.setFromMatrixPosition(hb.matrixWorld);
    _ho.set(0, 0.07 * SK.pelvis.u, 0).applyQuaternion(_hq.setFromRotationMatrix(hb.matrixWorld)); _hp.add(_ho);
    const p = FOG.parented ? WASH.grp.worldToLocal(_hp.clone()) : _hp.clone(), d = p.x - FOG.x;
    if (d < -0.02 || d > 0.11) continue;
    const u = 0.5 - (p.z - FOG.cz) / FOG.w, v = 0.5 + (p.y - FOG.cy) / FOG.h; if (u < -0.1 || u > 1.1 || v < -0.1 || v > 1.1) continue;
    const px = u * 256, py = (1 - v) * 256, rr = 0.07 / FOG.w * 256, g = cx.createRadialGradient(px, py, 0, px, py, rr);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.6, 'rgba(0,0,0,0.85)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    cx.globalAlpha = 1; cx.fillStyle = g; cx.beginPath(); cx.arc(px, py, rr, 0, TAU); cx.fill(); ch = true;
  }
  if (ch && ++FOG.dirty % 2 === 0) FOG.tex.needsUpdate = true; if (FOG.dirty < 0) FOG.dirty = 0;
}

// ---- lipstick going on: while she draws it across her lips the lipstick layer builds up to a full colour
const LIPK = {from: null, last: 0};
function stepLipstick() {
  if (!(W.lipstick > 0.5)) { LIPK.from = null; return; }
  const lt = time - (MSTART.lipstick ?? 0), c = (lt % 14) / 14;
  if (c < 0.06) { LIPK.from = S.p.mkLip ?? 0; return; }
  if (LIPK.from === null || c > 0.5 || time - LIPK.last < 0.35) return;
  const goal = Math.max(LIPK.from, 0.9), k = Math.min(1, (c - 0.06) / 0.38), v = LIPK.from + (goal - LIPK.from) * k;
  if (Math.abs(v - (S.p.mkLip ?? 0)) < 0.01) return;
  S.p.mkLip = v; LIPK.last = time; paint();
  const el = $('st-mkLip'); if (el) { el.value = v; $('st-mkLip-o').textContent = pct(v); }
}

// ---- "come here" and the hug: she turns to you (the camera), curls a finger, walks over and stops close; for
// the hug she comes right up, the camera moves in to her height and her arms go round you
// what each of her moves with you needs: close (right up to you) or at arm's length, the move, how long it lasts
// (none: until you pick something else), sounds at moments in it, and whether the camera moves in for it
const CAMGO = {u_almost: {close: 1, play: 'ualmost', t: 11, sfx: [[2.2, 'wh:Hi.'], [4.9, 'giggle'], [7.2, 'kiss'], [9.7, 'sigh']]},
  u_thumb: {close: 1, play: 'uthumb', t: 8.6, sfx: [[1.3, 'wh:Hey, you.'], [4.9, 'kiss'], [7.3, 'sigh']]},
  u_jaw: {close: 1, play: 'ujaw', t: 7.8, sfx: [[1.5, 'kiss'], [2.3, 'kiss'], [3.1, 'kiss'], [3.9, 'kiss'], [4.8, 'wh:I missed you.'], [6.5, 'giggle']]},
  u_hairkiss: {close: 1, play: 'uhairkiss', t: 10.6, sfx: [[1.9, 'kiss'], [6.4, 'sigh'], [7.3, 'laugh'], [9.2, 'love']]},
  u_stay: {close: 1, play: 'ustay', sfx: [[1.4, 'wh:Stay.'], [3.4, 'giggle'], [5.2, 'sigh'], [8, 'love']]},
  u_onemore: {close: 1, play: 'uonemore', t: 10.6, sfx: [[0.9, 'kiss'], [1.9, 'wh:Goodnight.'], [4.3, 'say:One more.'], [4.9, 'kiss'], [7.8, 'wh:Okay, one more.'], [8.3, 'kiss'], [9.6, 'giggle']]},
  u_eyelids: {close: 1, play: 'ueyelids', t: 8.8, sfx: [[0.8, 'wh:Close your eyes.'], [2.4, 'kiss'], [3.8, 'kiss'], [5, 'giggle'], [6.1, 'kiss']]},
  u_cheekdance: {close: 1, play: 'ucheekdance', sfx: [[1, 'wh:Just us.'], [3, 'hum'], [12, 'hum'], [20, 'sigh'], [24, 'love']]},
  u_nose: {close: 1, play: 'unose', t: 6, sfx: [[1, 'say:Boop!'], [1.6, 'giggle'], [3.2, 'kiss'], [4.5, 'laugh']]},
  u_handkiss: {close: 1, play: 'uhandkiss', t: 6.5, sfx: [[2.8, 'kiss'], [4.6, 'wh:My {pet}.']]},
  u_slowkiss: {close: 1, play: 'uslowkiss', t: 8, sfx: [[2.6, 'kiss'], [6.8, 'sigh'], [7.4, 'love']]},
  u_sleepyhug: {close: 1, play: 'usleepyhug', sfx: [[0.6, 'sigh'], [3.4, 'wh:So sleepy.'], [5, 'heart'], [9, 'sigh']]},
  u_squeeze: {close: 1, play: 'usqueeze', t: 7, sfx: [[0.8, 'hum'], [2.4, 'giggle'], [4.5, 'say:I missed you!']]},
  u_coat: {close: 1, play: 'ucoat', sfx: [[0.4, 'say:Brr! So cold.'], [3.4, 'sigh'], [4.4, 'wh:Warm.'], [8, 'love']]},
  u_cheek: {close: 1, play: 'ucheek', t: 7, sfx: [[1.4, 'wh:Hey, {pet}.'], [4, 'sigh']]}, u_fixhair: {close: 1, play: 'ufixhair', t: 6.5, sfx: [[3.4, 'giggle'], [5.6, 'say:There. Handsome.']]},
  u_tease: {close: 1, play: 'utease', t: 5.6, sfx: [[3.0, 'laugh'], [4, 'wh:Not so fast.']]}, u_flutter: {close: 1, play: 'uflutter', t: 6, sfx: [[1.4, 'giggle'], [3.2, 'giggle'], [4.6, 'wh:Butterfly kisses.']]},
  u_bighug: {close: 1, play: 'ubighug', sfx: [[1.2, 'sigh'], [2.4, 'hum'], [4, 'heart'], [9, 'love'], [12, 'hum']]}, u_name: {close: 1, play: 'uname', t: 7, sfx: [[1, 'giggle'], [5, 'wh:Guess what I wrote.']]},
  u_pinky: {close: 1, play: 'upinky', t: 6.2, sfx: [[1, 'say:Pinky promise?'], [3.9, 'wh:Forever.'], [4.8, 'giggle']]}, u_sway: {close: 1, play: 'usway', sfx: [[1, 'wh:Who needs music?'], [3, 'hum'], [10, 'love'], [12, 'hum']]},
  u_eskimo: {close: 1, play: 'ueskimo', t: 7.2, sfx: [[1.4, 'giggle'], [3.2, 'giggle'], [5.0, 'kiss'], [5.7, 'laugh']]},
  u_hands: {close: 1, play: 'uhands', sfx: [[0.8, 'say:Hold my hand, {pet}.'], [4, 'sigh']]}, u_hair: {close: 1, play: 'uhairtuck', t: 7.6, sfx: [[4.2, 'wh:Hi.'], [6.2, 'giggle']]},
  u_brow: {close: 1, play: 'ubrow', t: 9, sfx: [[3, 'sigh'], [5, 'wh:I missed you.']]}, u_count: {close: 1, play: 'ucount', t: 8.6, sfx: [[1.5, 'kiss'], [2.8, 'kiss'], [4.1, 'kiss'], [5.4, 'kiss'], [6.6, 'wh:Not yet.'], [7.5, 'laugh']]},
  u_jump: {close: 1, nob: 1, play: 'ujump', t: 7, hi: [[0.3, 'say:Catch me!']], sfx: [[0.8, 'laugh'], [2.5, 'laugh'], [4.5, 'giggle']]},
  u_confess: {close: 1, play: 'uconfess', t: 9.6, sfx: [[2.1, 'wh:I like you.'], [4.8, 'giggle'], [7, 'giggle']]}, u_note: {cam: 1, play: 'unote', t: 8.4, sfx: [[1, 'giggle'], [3.9, 'wh:For you.'], [6.3, 'kiss']]},
  comehere: {hi: [[0.5, 'say:Come here, {pet}.']]}, hug: {close: 1, play: 'hug', t: 9.2, sfx: [[2.4, 'sigh'], [5, 'love'], [7.9, 'giggle']]},
  kissme: {close: 1, play: 'camkiss', t: 9.2, sfx: [[2.6, 'kiss'], [5.3, 'giggle'], [7.0, 'kiss']]},
  u_forehead: {close: 1, play: 'uforehead', t: 9.4, sfx: [[5, 'wh:I like this.']]}, u_whisper: {close: 1, play: 'uwhisper', t: 6.2, sfx: [[1.2, 'wh:Can I tell you a secret? I really like you.'], [3.9, 'kiss'], [4.8, 'giggle']]},
  u_face: {close: 1, play: 'uface', t: 7.2, sfx: [[1.6, 'wh:Hi.'], [4.2, 'kiss'], [4.7, 'laugh']]}, u_shoulder: {close: 1, play: 'ushoulder', sfx: [[1.8, 'sigh']]}, u_dance: {close: 1, play: 'udance', sfx: [[2, 'wh:Dance with me.'], [4.5, 'hum'], [19, 'giggle'], [24, 'hum'], [27, 'love']]},
  u_peek: {play: 'upeek', nob: 1, sfx: [[2.2, 'say:Peekaboo!'], [4.3, 'giggle']]}, u_shy: {play: 'ushy', nob: 1, sfx: [[5, 'giggle']]}, u_pull: {play: 'upull', t: 7.4, cam: 1, sfx: [[1.2, 'say:Come here.'], [3.2, 'kiss'], [5.6, 'giggle']]}, u_catch: {catch: 1}, u_wink: {wink: 1},
  u_waist: {close: 1, play: 'uwaist', sfx: [[1.2, 'wh:Hey, {pet}.'], [4.5, 'giggle']]}, u_backhug: {close: 1, play: 'ubackhug', sfx: [[1.5, 'wh:Guess who missed you?'], [5, 'sigh']]},
  u_tiptoe: {close: 1, play: 'utiptoe', t: 9.2, sfx: [[2.6, 'kiss'], [5.3, 'giggle'], [7.0, 'kiss']]}, u_collar: {close: 1, play: 'ucollar', t: 7.2, sfx: [[4.6, 'say:There. Perfect.']]},
  u_nuzzle: {close: 1, play: 'unuzzle', t: 10, sfx: [[1.2, 'giggle'], [6.2, 'giggle']]}, u_heart: {close: 1, play: 'uheart', t: 8.2, sfx: [[1.6, 'wh:Your heart is racing.'], [5.6, 'giggle']]},
  u_pillow: {play: 'upillow', t: 11, cam: 1, sfx: [[1.7, 'swing'], [2.3, 'laugh'], [6, 'wh:Sorry. Truce?']]}, u_tickle: {close: 1, play: 'utickle', t: 7, sfx: [[0.8, 'giggle'], [2.2, 'laugh'], [3.8, 'giggle'], [5.9, 'laugh']]},
  u_spin: {play: 'uspin', t: 8.6, cam: 1, sfx: [[1.3, 'giggle'], [3.7, 'giggle'], [6.6, 'laugh']]}, u_steal: {steal: 1},
  u_blind: {close: 1, play: 'ublind', t: 7, sfx: [[0.7, 'wh:Guess who?'], [4.1, 'laugh']]}, u_treat: {close: 1, play: 'utreat', t: 9.5, sfx: [[1.0, 'say:Open up.'], [3.4, 'giggle'], [4.9, 'say:Okay, okay. Here.'], [6.8, 'laugh']]}};
function comeGo(kind) {
  if (!SK) return;
  if (world) exitPhysics();
  if (ACT.cur || ACT.q.length || ACT.at) actCancel();
  if (POV.on) setPOV(false);
  const g = CAMGO[kind] ?? {}, u = SK.pelvis.u, dx = camera.position.x - ROOT.x, dz = camera.position.z - ROOT.z, D = Math.hypot(dx, dz) || 1, a = Math.atan2(dx, dz);
  if (g.wink) { ACT.q = [{walk: [ROOT.x - dx / D * 1.3 * u, ROOT.z - dz / D * 1.3 * u]}, {face: a + Math.PI}, {fn: () => camSfx('ulookback', [[2.4, 'kiss'], [3.2, 'giggle']])}, {play: 'ulookback'}]; ACT.cur = null; return; }
  if (g.catch) {
    // catch me: she beckons, runs off a few steps, turns back laughing, and you catch her up for a hug
    ACT.q = [{face: a}, {fn: () => camSfx(null, [[0.3, 'say:Catch me if you can!']])}, {play: 'beckon', t: 1.6}, {walk: [ROOT.x - dx / D * 2 * u, ROOT.z - dz / D * 2 * u]}, {face: a}, {fn: () => camSfx(null, [[0, 'laugh']])}, {play: 'beckon', t: 1.2},
      {fn: () => { camHug(true, 'hug'); camSfx('hug', [[2.4, 'giggle']]); }}, {play: 'hug', t: 9.2}, {fn: () => camHug(false)}, {play: 'closeby'}]; ACT.cur = null; return;
  }
  const stop = (g.close || g.steal ? 0.5 : 0.95) * u, go = Math.min(2.6, Math.max(0, D - stop)), tx = ROOT.x + dx / D * go, tz = ROOT.z + dz / D * go;
  if (g.steal) {
    // a stolen kiss: she comes up, kisses you quickly, then hurries off a couple of metres and looks back at you
    // over her shoulder, laughing, and blows you a kiss
    ACT.q = [{face: a}, ...(go > 0.06 ? [{walk: [tx, tz]}, {face: a}] : []), {fn: () => { camHug(true, 'usteal'); camSfx(null, [[0.4, 'kiss'], [1.0, 'laugh']]); }}, {play: 'usteal', t: 1.5}, {fn: () => camHug(false)},
      {walk: [tx - dx / D * 2.2 * u, tz - dz / D * 2.2 * u]}, {face: a + Math.PI}, {fn: () => camSfx('ulookback', [[0.2, 'giggle'], [2.4, 'kiss']])}, {play: 'ulookback'}]; ACT.cur = null; return;
  }
  const q = [{face: a}]; if (g.hi) q.push({fn: () => camSfx(null, g.hi)}); if (!g.nob) q.push({play: 'beckon', t: g.close ? 2.2 : 3.4});
  if (go > 0.06) q.push({walk: [tx, tz]}, {face: a});
  if (g.play) {
    if (g.close || g.cam) q.push({fn: () => camHug(true, g.play)});
    if (g.sfx) q.push({fn: () => camSfx(g.play, g.sfx)});
    q.push(g.t ? {play: g.play, t: g.t} : {play: g.play});
    if (g.t) { if (g.close || g.cam) q.push({fn: () => camHug(false)}); q.push({play: 'closeby'}); }
  } else q.push({play: 'closeby'});
  ACT.q = q; ACT.cur = null;
}
const CAMH = {fz: null, kick: 0, on: false, k: 0, saveP: new THREE.Vector3(), saveT: new THREE.Vector3(), back: false, mot: null, t0: 0, init: false, cp: new THREE.Vector3(), ct: new THREE.Vector3(), cu: new THREE.Vector3(0, 1, 0)};
function camHug(on, mot = null) {
  if (on) { if (!CAMH.on && !CAMH.back) { CAMH.saveP.copy(camera.position); CAMH.saveT.copy(controls.target); } CAMH.on = true; CAMH.back = false; CAMH.mot = mot; CAMH.fz = null; CAMH.st = null; CAMH.t0 = time; CAMH.init = CAMH.init && CAMH.k > 0.05; controls.enabled = false; }
  else { CAMH.on = false; CAMH.back = true; }
}
const _ch = new THREE.Vector3(), _ct = new THREE.Vector3(), _cu = new THREE.Vector3(), _cup = new THREE.Vector3(), _cfw = new THREE.Vector3(), _cs = new THREE.Vector3();
function stepCamHug(dt) {
  if (!CAMH.on && !CAMH.back) return;
  if (POV.on) { CAMH.on = CAMH.back = false; controls.enabled = true; camera.up.set(0, 1, 0); return; }
  // the move it came in for has ended (she was given something else to do): the camera goes back
  if (CAMH.on && CAMH.mot && G.motion !== CAMH.mot && time - CAMH.t0 > 1 && (W[CAMH.mot] ?? 0) < 0.3) camHug(false);
  CAMH.k += ((CAMH.on ? 1 : 0) - CAMH.k) * Math.min(1, dt * (CAMH.on ? 1.4 : 1.8));
  const hb = bonesObj.head; if (!hb) return; hb.updateWorldMatrix(true, false); _ct.setFromMatrixPosition(hb.matrixWorld);
  const u = SK.pelvis.u, m = CAMF[G.motion] ? G.motion : CAMF[CAMH.mot] ? CAMH.mot : 'hug', cf = CAMF[m](time - (MSTART[m] ?? time)), upW = _cu.set(0, 1, 0);
  if (cf.head && eyes.length) {
    // in front of her face, whichever way she is lying, and rolled part of the way with her
    // (fix: the frame is taken once she has settled, so turning her head does not swing the camera round)
    if (cf.fix && CAMH.fz?.m === m) { _cfw.copy(CAMH.fz.f); _cup.copy(CAMH.fz.u); _cs.copy(CAMH.fz.s); }
    else {
      hb.getWorldQuaternion(_phq); _cfw.copy(eyes[0].userData.n).applyQuaternion(_phq).normalize(); _cup.set(0, 1, 0).applyQuaternion(_phq);
      _cup.addScaledVector(_cfw, -_cup.dot(_cfw)).normalize(); _cs.crossVectors(_cfw, _cup);
      if (cf.fix && (W[m] ?? 0) > 0.95) CAMH.fz = {m, f: _cfw.clone(), u: _cup.clone(), s: _cs.clone()};
    }
    _ch.copy(_ct).addScaledVector(_cfw, cf.d * u).addScaledVector(_cup, (cf.h ?? 0) * u).addScaledVector(_cs, (cf.s ?? 0) * u);
    upW.lerp(_cup, cf.up ?? 0).normalize();
    if (cf.tf) _ct.addScaledVector(_cfw, cf.tf * u);
  } else {
    const yw = ACT.yaw + (cf.rot ?? 0), fx = Math.sin(yw), fz = Math.cos(yw), d = cf.d * u, sd = (cf.s ?? 0) * u;
    _ch.set(_ct.x + fx * d - fz * sd, _ct.y + (cf.h ?? 0) * u, _ct.z + fz * d + fx * sd);
  }
  _ct.y += (cf.ty ?? 0) * u; _ch.y += (cf.wy ?? 0) * u;
  if (cf.wmin && poolOn()) _ch.y = Math.max(_ch.y, POOL.wy + cf.wmin * u); // above the water in the pool
  // still: once she has settled the camera stays where it is (you lying in bed, or standing across the room) and
  // only turns to follow her
  if (cf.still) { if (CAMH.st?.m === m) _ch.copy(CAMH.st.p); else if ((W[m] ?? 0) > 0.95) CAMH.st = {m, p: _ch.clone()}; }
  // eased, so her small movements do not shake the view
  if (!CAMH.init) { CAMH.cp.copy(_ch); CAMH.ct.copy(_ct); CAMH.cu.copy(upW); CAMH.init = true; }
  else { const k = Math.min(1, dt * 5); CAMH.cp.lerp(_ch, k); CAMH.ct.lerp(_ct, k); CAMH.cu.lerp(upW, k).normalize(); }
  const e = CAMH.k * CAMH.k * (3 - 2 * CAMH.k);
  camera.position.lerpVectors(CAMH.saveP, CAMH.cp, e); controls.target.lerpVectors(CAMH.saveT, CAMH.ct, e);
  // a shake: her tickling, or the pillow landing
  const sh = ((cf.shake ?? 0) + 0.05 * CAMH.kick) * u * e; CAMH.kick = Math.max(0, CAMH.kick - dt * 3);
  if (sh > 1e-5) camera.position.add(_cs.set(Math.sin(time * 41), Math.sin(time * 53 + 1), Math.sin(time * 47 + 2)).multiplyScalar(sh));
  camera.up.set(0, 1, 0).lerp(CAMH.cu, e).normalize(); camera.lookAt(controls.target);
  if (CAMH.back && CAMH.k < 0.01) { CAMH.back = false; camera.up.set(0, 1, 0); camera.position.copy(CAMH.saveP); controls.target.copy(CAMH.saveT); controls.enabled = true; controls.update(); }
}

// ---- pelvic tilt on a loop: the slider swings from one end to the other and back, smoothly, whatever she is
// doing. The tilt's shape is worked out once (both ends against none) and blended in on the GPU, so it costs
// nothing to play every frame; the setting itself stays where you left it.
const TILT = {on: false, ph: 0, x: 0, fmt: null};
function addTiltLoop() {
  // a checkbox on the view bar, under the zoom: always there, whatever panel is open
  const c = $('tiltloop'); if (!c || c.dataset.wired) return; c.dataset.wired = '1'; c.checked = TILT.on;
  c.addEventListener('change', () => {
    TILT.on = c.checked;
    if (TILT.on) { TILT.ph = 0; TILT.v0 = S.p.pelvisTilt ?? 0; }
    else { S.p.pelvisTilt = TILT.v0 ?? 0; requestBuild(); tiltShow(S.p.pelvisTilt); }
  });
}
function tiltShow(x) {
  const el = $('s-pelvisTilt'); if (!el) return; el.value = x;
  TILT.fmt ??= (SLG.flatMap(g => g[1]).find(r => r[0] === 'pelvisTilt') || [])[5] || sgn;
  const o = $('s-pelvisTilt-o'); if (o) o.textContent = TILT.fmt(x);
}
function stepTilt(dt) {
  if (!$('tiltloop')?.dataset.wired) addTiltLoop();
  if (U.uPT.value.x || U.uPT.value.y) U.uPT.value.set(0, 0);
  if (!TILT.on) return;
  // the loop moves the real slider value, so the body reshapes and the skeleton refits exactly as it does when
  // the slider is dragged by hand (hips, legs and stance follow, not just the surface)
  TILT.ph += dt; const x = -2 + 4 * (0.5 - 0.5 * Math.cos(TILT.ph * TAU / 4));
  S.p.pelvisTilt = x; requestLive(); tiltShow(x);
}

// ---------------- bedroom ----------------
// A separate room, built from code: a wood floor, plaster walls with a sage accent wall behind the bed, a big
// upholstered bed with a duvet, pillows and a throw, nightstands with lamps, a velvet sofa with a coffee table, a
// patterned carpet, a full-length standing mirror, a window with sheer curtains and a sky that turns to night
// with the Night and Moonlight lighting, a wardrobe, wall art and a plant. She walks to things and uses them.
const BED = {on: false, built: false, grp: null, spots: null, sky: null, skyNight: null, lamps: [], at: null, lampOn: true, curtK: 0, curtGoal: 0, curtMove: 0, mess: 0, doors: [], doorK: 0, doorGoal: 0};
function cvTex(w, h, draw, rx = 1, ry = 1, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const bRnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
function woodTex() {
  return cvTex(1024, 1024, (x, w, h) => {
    const rows = 8, ph = h / rows;
    for (let r = 0; r < rows; r++) { let px = -bRnd() * 400;
      while (px < w) { const L = 380 + bRnd() * 420, tone = 0.82 + bRnd() * 0.3, base = [150 * tone, 104 * tone, 70 * tone];
        x.fillStyle = `rgb(${base.map(v => v | 0)})`; x.fillRect(px, r * ph, L, ph);
        for (let i = 0; i < 26; i++) { const y = r * ph + bRnd() * ph, a = 0.05 + bRnd() * 0.1; x.strokeStyle = `rgba(60,35,20,${a})`; x.lineWidth = 0.6 + bRnd() * 1.6; x.beginPath(); x.moveTo(px, y);
          for (let s = 0; s <= L; s += 40) x.lineTo(px + s, y + Math.sin(s * 0.01 + i) * 3 * bRnd()); x.stroke(); }
        if (bRnd() < 0.35) { x.fillStyle = 'rgba(70,40,22,0.25)'; x.beginPath(); x.ellipse(px + bRnd() * L, r * ph + ph / 2, 12 + bRnd() * 10, 5, 0, 0, TAU); x.fill(); }
        x.fillStyle = 'rgba(40,24,14,0.7)'; x.fillRect(px, r * ph, 2, ph); px += L; }
      x.fillStyle = 'rgba(40,24,14,0.75)'; x.fillRect(0, r * ph, w, 2); }
  }, 3, 3);
}
function rugTex() {
  return cvTex(1024, 768, (x, w, h) => {
    x.fillStyle = '#e9dccb'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#8a5a4a'; x.lineWidth = 18; x.strokeRect(40, 40, w - 80, h - 80); x.lineWidth = 5; x.strokeRect(78, 78, w - 156, h - 156);
    x.strokeStyle = '#b98a6e'; x.lineWidth = 6;
    for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) { const cx = 150 + i * 120, cy = 150 + j * 118; x.beginPath(); x.moveTo(cx, cy - 34); x.lineTo(cx + 34, cy); x.lineTo(cx, cy + 34); x.lineTo(cx - 34, cy); x.closePath(); x.stroke(); }
    const img = x.getImageData(0, 0, w, h), d = img.data; for (let i = 0; i < d.length; i += 4) { const n = (bRnd() - 0.5) * 26; d[i] += n; d[i + 1] += n; d[i + 2] += n; } x.putImageData(img, 0, 0);
  });
}
function skyTex(night) {
  return cvTex(512, 512, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    if (night) { g.addColorStop(0, '#060a1c'); g.addColorStop(0.7, '#14204a'); g.addColorStop(1, '#2a3566'); } else { g.addColorStop(0, '#5f97d8'); g.addColorStop(0.7, '#a9cdf0'); g.addColorStop(1, '#e8f1f8'); }
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    if (night) { for (let i = 0; i < 180; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + bRnd() * 0.7})`; x.fillRect(bRnd() * w, bRnd() * h * 0.75, 1 + bRnd() * 1.5, 1 + bRnd() * 1.5); }
      const mg = x.createRadialGradient(360, 120, 4, 360, 120, 70); mg.addColorStop(0, '#fffbe8'); mg.addColorStop(0.32, '#f4efd8'); mg.addColorStop(0.36, 'rgba(240,235,210,0.35)'); mg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = mg; x.fillRect(0, 0, w, h); }
    else for (let i = 0; i < 9; i++) { const cx = bRnd() * w, cy = 60 + bRnd() * 220; for (let k = 0; k < 7; k++) { x.fillStyle = 'rgba(255,255,255,0.5)'; x.beginPath(); x.ellipse(cx + (bRnd() - 0.5) * 90, cy + (bRnd() - 0.5) * 20, 30 + bRnd() * 40, 12 + bRnd() * 12, 0, 0, TAU); x.fill(); } }
    // distant rooftops and trees along the bottom
    x.fillStyle = night ? '#0a0d18' : '#5d6e5a';
    for (let px = 0; px < w; px += 20 + bRnd() * 40) { const bh = 30 + bRnd() * 70; x.fillRect(px, h - bh, 18 + bRnd() * 36, bh); }
    if (night) for (let i = 0; i < 30; i++) { x.fillStyle = 'rgba(255,210,120,0.8)'; x.fillRect(bRnd() * w, h - 10 - bRnd() * 60, 3, 4); }
  });
}
function artTex(seed) {
  return cvTex(256, 340, (x, w, h) => {
    const pal = seed ? ['#e8d8c8', '#c47a5a', '#3f5a52', '#d9b26a'] : ['#efe6da', '#7d8f86', '#b5654a', '#2d3440'];
    x.fillStyle = pal[0]; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) { x.fillStyle = pal[1 + (i % 3)]; x.globalAlpha = 0.85; x.beginPath(); x.arc(40 + bRnd() * 180, 40 + bRnd() * 260, 20 + bRnd() * 70, bRnd() * TAU, bRnd() * TAU + 2.5); x.fill(); }
    x.globalAlpha = 1; x.strokeStyle = pal[3]; x.lineWidth = 3; x.beginPath(); for (let s = 0; s < w; s += 6) x.lineTo(s, h * 0.6 + Math.sin(s * 0.05 + seed) * 30); x.stroke();
  }, 1, 1);
}
function buildBed() {
  const g = new THREE.Group(); BED.grp = g; BED.built = true; scene.add(g); g.visible = false;
  const Wd = 6, D = 5, H = 2.9, x0 = -3, x1 = 3, z0 = -2.4, z1 = z0 + D, zc = (z0 + z1) / 2;
  const M = (geo, mat, x, y, z, sh = true, p = g) => wMesh(geo, mat, x, y, z, p, sh);
  const RB = (w, h, d, r, mat, x, y, z, p = g, seg = 4) => M(new RoundedBoxGeometry(w, h, d, seg, r), mat, x, y, z, true, p);
  const velvet = c => new THREE.MeshPhysicalMaterial({color: c, roughness: 0.75, sheen: 1, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.35), sheenRoughness: 0.45});
  const cotton = c => new THREE.MeshPhysicalMaterial({color: c, roughness: 0.92, sheen: 0.6, sheenColor: '#ffffff', sheenRoughness: 0.8});
  const wood = new THREE.MeshPhysicalMaterial({color: '#ffffff', map: woodTex(), roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.35});
  const walnut = new THREE.MeshPhysicalMaterial({color: '#6b4428', roughness: 0.5, clearcoat: 0.4});
  const gold = new THREE.MeshStandardMaterial({color: '#c9a24a', metalness: 1, roughness: 0.28});
  const white = new THREE.MeshPhysicalMaterial({color: '#f3f0ea', roughness: 0.5, clearcoat: 0.3});
  // floor, walls, ceiling, skirting
  const fl = M(new THREE.PlaneGeometry(Wd, D), wood, 0, 0, zc, false); fl.rotation.x = -Math.PI / 2;
  const wallM = c => wMat({color: c, roughness: 0.92}, 'white_plaster_02', 2.5, 1.2);
  const wall = (w, x, z, ry, c) => { const m = M(new THREE.PlaneGeometry(w, H), wallM(c), x, H / 2, z, false); m.rotation.y = ry; return m; };
  wall(Wd, 0, z0, 0, '#8d9e93'); BED.wallR = wall(D, x1, zc, -Math.PI / 2, '#e8ddd2'); wall(Wd, 0, z1, Math.PI, '#e8ddd2');
  const ceil = M(new THREE.PlaneGeometry(Wd, D), wMat({color: '#f6f3ee', roughness: 1}, 'white_plaster_02', 3, 3), 0, H, zc, false); ceil.rotation.x = Math.PI / 2;
  for (const [w, x, z, ry] of [[Wd, 0, z0 + 0.01, 0], [D, x0 + 0.01, zc, Math.PI / 2], [D, x1 - 0.01, zc, -Math.PI / 2]]) { const m = M(new THREE.BoxGeometry(w, 0.1, 0.018), white, x, 0.05, z, false); m.rotation.y = ry; BED.skirtR = m; }
  // the bed: a channel-tufted velvet headboard, a frame on low legs, mattress, a soft duvet, pillows and a throw
  const bx = -0.6, bw = 1.7, bl = 2.1, bz = z0 + 0.06 + bl / 2, top = 0.6;
  const hb = velvet('#d8c3b0');
  for (let i = 0; i < 9; i++) RB(bw / 9 - 0.006, 1.15, 0.12, 0.05, hb, bx - bw / 2 + (i + 0.5) * bw / 9, 0.58 + 0.575, z0 + 0.07);
  RB(bw + 0.08, 0.26, bl, 0.05, hb, bx, 0.25, bz + 0.03);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M(new THREE.CylinderGeometry(0.025, 0.018, 0.12, 12), gold, bx + sx * (bw / 2 - 0.08), 0.06, bz + sz * (bl / 2 - 0.08));
  RB(bw - 0.04, 0.2, bl - 0.08, 0.06, cotton('#fbfaf7'), bx, 0.48, bz + 0.03);
  const dg = new RoundedBoxGeometry(bw + 0.02, 0.07, bl - 0.55, 6, 0.03), dp = dg.attributes.position;
  for (let i = 0; i < dp.count; i++) { const x = dp.getX(i), y = dp.getY(i), z = dp.getZ(i); if (y > 0) dp.setY(i, y + 0.012 * Math.sin(x * 9) * Math.cos(z * 7) + 0.02 * Math.sin(z * 3 + x)); if (Math.abs(x) > bw / 2 - 0.02 && y < 0) dp.setY(i, y - 0.18); }
  dg.computeVertexNormals(); M(dg, cotton('#efe4dc'), bx, top - 0.025, bz + 0.27); BED.duvet = {g: dg, base: Float32Array.from(dp.array), mess: -1};
  const fold = RB(bw + 0.02, 0.09, 0.32, 0.04, cotton('#f7f3ef'), bx, top - 0.01, bz - bl / 2 + 0.6);
  RB(bw + 0.06, 0.04, 0.55, 0.02, cotton('#a7685a'), bx, top + 0.02, bz + bl / 2 - 0.35);
  for (const s of [-1, 1]) { const p = RB(0.66, 0.14, 0.4, 0.07, cotton('#ffffff'), bx + s * 0.4, top + 0.08, z0 + 0.32); p.rotation.x = -0.35;
    const c = RB(0.42, 0.1, 0.32, 0.05, velvet(s < 0 ? '#a7685a' : '#7d8f86'), bx + s * 0.32, top + 0.13, z0 + 0.5); c.rotation.x = -0.55; c.rotation.z = s * 0.06; }
  // nightstands, each with a lamp (a real warm light) and a few things on top
  for (const s of [-1, 1]) {
    const nx = bx + s * (bw / 2 + 0.33);
    RB(0.5, 0.52, 0.42, 0.02, walnut, nx, 0.3, z0 + 0.25); M(new THREE.BoxGeometry(0.44, 0.004, 0.005), gold, nx, 0.36, z0 + 0.462, false);
    for (const sx of [-1, 1]) M(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 8), gold, nx + sx * 0.2, 0.025, z0 + 0.25);
    M(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 24), gold, nx, 0.585, z0 + 0.22); M(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 12), gold, nx, 0.78, z0 + 0.22);
    const shade = M(new THREE.CylinderGeometry(0.12, 0.17, 0.24, 32, 1, true), new THREE.MeshStandardMaterial({color: '#f6ead8', emissive: '#ffcf8f', emissiveIntensity: 0.9, side: THREE.DoubleSide}), nx, 0.98, z0 + 0.22, false);
    const L = new THREE.PointLight('#ffc98a', 2.2, 4, 1.8); L.position.set(nx, 0.95, z0 + 0.3); g.add(L); BED.lamps.push({L, shade});
    if (s > 0) { M(new THREE.BoxGeometry(0.16, 0.03, 0.22), velvet('#3f5a52'), nx - 0.08, 0.575, z0 + 0.32); M(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 20), white, nx + 0.15, 0.605, z0 + 0.34); }
    else { M(new THREE.BoxGeometry(0.075, 0.009, 0.155), new THREE.MeshStandardMaterial({color: '#1b1c22', metalness: 0.4, roughness: 0.3}), nx + 0.1, 0.566, z0 + 0.34); }
  }
  // two pieces of art over the bed
  for (const [s, sd] of [[-1, 0], [1, 1]]) {
    const ax = bx + s * 0.42; RB(0.56, 0.74, 0.03, 0.005, gold, ax, 1.95, z0 + 0.02);
    M(new THREE.PlaneGeometry(0.5, 0.68), new THREE.MeshStandardMaterial({map: artTex(sd), roughness: 0.9}), ax, 1.95, z0 + 0.037, false);
  }
  // a pendant light over the room
  M(new THREE.CylinderGeometry(0.004, 0.004, 0.6, 6), gold, 0.3, H - 0.3, 0.4, false);
  M(new THREE.SphereGeometry(0.2, 32, 20), new THREE.MeshStandardMaterial({color: '#fff', emissive: '#fff1da', emissiveIntensity: 1.3, transparent: true, opacity: 0.95}), 0.3, H - 0.72, 0.4, false);
  BED.light = new THREE.PointLight('#ffe6c4', 5, 9, 1.6); BED.light.position.set(0.3, H - 0.8, 0.4); g.add(BED.light);
  // the carpet
  const rug = M(new THREE.PlaneGeometry(3.0, 2.2), new THREE.MeshPhysicalMaterial({map: rugTex(), roughness: 1, sheen: 1, sheenColor: '#fff4e8', sheenRoughness: 0.9}), 0.45, 0.006, 0.95, false); rug.rotation.x = -Math.PI / 2;
  // the sofa against the right wall, facing into the room, with a coffee table
  const sv = velvet('#b5654a'), sxw = x1 - 0.48;
  RB(0.9, 0.3, 2.1, 0.06, sv, sxw, 0.25, 0.95); for (const s of [-1, 1]) RB(0.9, 0.62, 0.22, 0.08, sv, sxw, 0.34, 0.95 + s * 0.99);
  RB(0.26, 0.82, 1.8, 0.1, sv, x1 - 0.17, 0.62, 0.95);
  for (const s of [-1, 1]) { RB(0.66, 0.16, 0.86, 0.07, sv, sxw - 0.1, 0.47, 0.95 + s * 0.44); const bc = RB(0.2, 0.5, 0.86, 0.09, sv, x1 - 0.38, 0.75, 0.95 + s * 0.44); bc.rotation.z = 0.12; }
  for (const [c, z] of [['#efe4dc', 0.4], ['#3f5a52', 1.5]]) { const p = RB(0.14, 0.4, 0.4, 0.07, velvet(c), x1 - 0.52, 0.72, z); p.rotation.z = 0.2; p.rotation.y = 0.2; }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M(new THREE.CylinderGeometry(0.02, 0.014, 0.1, 10), gold, sxw + sx * 0.38, 0.05, 0.95 + sz * 0.98);
  const ctx = 1.55, ctz = 0.95;
  M(new THREE.CylinderGeometry(0.4, 0.4, 0.03, 48), new THREE.MeshPhysicalMaterial({color: '#f1efea', roughness: 0.15, clearcoat: 1}), ctx, 0.42, ctz);
  M(new THREE.TorusGeometry(0.38, 0.008, 8, 48), gold, ctx, 0.2, ctz).rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.4, l = M(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 8), gold, ctx + Math.cos(a) * 0.3, 0.21, ctz + Math.sin(a) * 0.3); l.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); }
  BED.decor = [M(new THREE.BoxGeometry(0.26, 0.04, 0.2), velvet('#2d3440'), ctx - 0.08, 0.455, ctz - 0.05), M(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 20), white, ctx + 0.14, 0.485, ctz + 0.1)]; BED.decor[0].rotation.y = 0.3;
  // the window on the left wall: frame, glass, sill, a sky outside, sheer curtains on a rod
  const wz = 1.0, wy = 1.5, ww = 1.7, wh = 1.5;
  BED.skyDay = skyTex(false); BED.skyNight = skyTex(true);
  BED.sky = M(new THREE.PlaneGeometry(ww * 2.6, wh * 2.2), new THREE.MeshBasicMaterial({map: BED.skyDay, fog: false}), x0 - 1.2, wy + 0.2, wz, false); BED.sky.rotation.y = Math.PI / 2;
  for (const [w, h, y, z] of [[ww + 0.1, 0.07, wy + wh / 2, wz], [ww + 0.1, 0.07, wy - wh / 2, wz], [0.07, wh, wy, wz - ww / 2], [0.07, wh, wy, wz + ww / 2], [0.04, wh, wy, wz], [ww, 0.04, wy + 0.2, wz]])
    M(new THREE.BoxGeometry(0.08, h, w === ww + 0.1 || w === ww ? w : 0.07), white, x0 + 0.02, y, z, false);
  M(new THREE.BoxGeometry(0.22, 0.04, ww + 0.2), white, x0 + 0.1, wy - wh / 2 - 0.02, wz);
  const gl = M(new THREE.PlaneGeometry(ww, wh), new THREE.MeshPhysicalMaterial({color: '#dfeef5', roughness: 0.02, transparent: true, opacity: 0.12, depthWrite: false}), x0 + 0.015, wy, wz, false); gl.rotation.y = Math.PI / 2;
  { const c = document.createElement('canvas'); c.width = c.height = 256; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; BED.fogC = c;
    BED.fogWin = M(new THREE.PlaneGeometry(ww, wh), new THREE.MeshBasicMaterial({map: t, transparent: true, depthWrite: false, fog: false}), x0 + 0.03, wy, wz, false); BED.fogWin.rotation.y = Math.PI / 2; BED.fogWin.visible = false; BED.fogWin.userData = {w: ww, h: wh}; }
  // the hole the window makes in the wall: the left wall is rebuilt round it
  const lw = wallM('#e8ddd2');
  for (const [w, h, y, z] of [[wz - ww / 2 - z0, H, H / 2, (z0 + wz - ww / 2) / 2], [z1 - wz - ww / 2, H, H / 2, (wz + ww / 2 + z1) / 2], [ww, wy - wh / 2, (wy - wh / 2) / 2, wz], [ww, H - wy - wh / 2, (H + wy + wh / 2) / 2, wz]]) {
    const m = M(new THREE.PlaneGeometry(w, h), lw, x0, y, z, false); m.rotation.y = Math.PI / 2; }
  M(new THREE.CylinderGeometry(0.014, 0.014, ww + 1.0, 12), gold, x0 + 0.14, wy + wh / 2 + 0.18, wz).rotation.x = Math.PI / 2;
  const sheer = new THREE.MeshPhysicalMaterial({color: '#fbf8f3', roughness: 0.9, transparent: true, opacity: 0.72, side: THREE.DoubleSide, sheen: 1, sheenColor: '#ffffff', depthWrite: false});
  BED.curtains = [];
  for (const s of [-1, 1]) { const cg = new THREE.PlaneGeometry(0.75, wy + wh / 2 + 0.16, 48, 12), cp = cg.attributes.position;
    for (let i = 0; i < cp.count; i++) cp.setZ(i, 0.035 * Math.sin(cp.getX(i) * 34)); cg.computeVertexNormals();
    const c = M(cg, sheer, x0 + 0.12, (wy + wh / 2 + 0.16) / 2, wz + s * (ww / 2 + 0.12), false); c.rotation.y = Math.PI / 2; BED.curtains.push(c); }
  // a plant by the window
  const pot = M(wLathe([[0.001, 0], [0.14, 0], [0.18, 0.05], [0.19, 0.34], [0.18, 0.36], [0.16, 0.35], [0.001, 0.33]], 40), new THREE.MeshPhysicalMaterial({color: '#d9cfc3', roughness: 0.6}), x0 + 0.35, 0, wz + ww / 2 + 0.45);
  const leaf = new THREE.MeshStandardMaterial({color: '#4f7a45', roughness: 0.6, side: THREE.DoubleSide});
  for (let i = 0; i < 26; i++) { const a = bRnd() * TAU, h = 0.4 + bRnd() * 0.75, lf = M(new THREE.SphereGeometry(0.11, 10, 6), leaf, pot.position.x + Math.cos(a) * 0.12 * h, 0.35 + h, pot.position.z + Math.sin(a) * 0.12 * h);
    lf.scale.set(0.35, 0.06, 1); lf.rotation.set(bRnd() - 0.5, a, 0.6 + bRnd() * 0.6); }
  // the wardrobe in the back left corner
  const wx = x0 + 0.32, wzc = z0 + 0.62, inner = new THREE.MeshStandardMaterial({color: '#e2d9cf', roughness: 0.9});
  M(new THREE.BoxGeometry(0.6, 0.04, 1.2), white, wx, 2.18, wzc); M(new THREE.BoxGeometry(0.6, 0.06, 1.2), white, wx, 0.03, wzc); M(new THREE.BoxGeometry(0.02, 2.2, 1.2), inner, x0 + 0.03, 1.1, wzc);
  for (const s of [-1, 1]) M(new THREE.BoxGeometry(0.6, 2.2, 0.025), white, wx, 1.1, wzc + s * 0.59);
  M(new THREE.BoxGeometry(0.58, 0.025, 1.16), white, wx, 0.45, wzc);
  M(new THREE.CylinderGeometry(0.01, 0.01, 1.14, 10), gold, wx, 1.95, wzc).rotation.x = Math.PI / 2;
  ['#b5654a', '#f1eee8', '#1d1d22', '#8fa9c9', '#d9a0b8', '#3f5a52', '#e9c46a', '#7d2a3a'].forEach((c, i) => { const z = wzc - 0.48 + i * 0.135, gm = RB(0.42, 0.85 + 0.25 * ((i * 7) % 3) / 2, 0.035, 0.012, cotton(c), wx + 0.02, 1.9 - (0.85 + 0.25 * ((i * 7) % 3) / 2) / 2 - 0.05, z); gm.rotation.y = 0.04 * (i % 2 ? 1 : -1); });
  for (let i = 0; i < 4; i++) RB(0.3, 0.12, 0.25, 0.02, cotton(['#efe4dc', '#a7685a', '#2d3440', '#c9b79c'][i]), wx + 0.05, 0.53 + 0.12 * (i % 2), wzc - 0.38 + i * 0.25);
  BED.doors = [];
  for (const [s, zp] of [[1, z0 + 0.025], [-1, z0 + 1.215]]) { const pv = new THREE.Group(); pv.position.set(x0 + 0.625, 1.1, zp); g.add(pv);
    const d = new THREE.Mesh(new RoundedBoxGeometry(0.025, 2.14, 0.59, 3, 0.008), white); d.position.set(0, 0, s * 0.297); d.castShadow = true; pv.add(d);
    const hdl = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 10), gold); hdl.position.set(0.025, 0.05, s * 0.55); pv.add(hdl); BED.doors.push({pv, s}); }
  BED.doorK = 0; BED.doorGoal = 0;
  // the full-length mirror, standing in the back right corner and angled toward the room
  const mx = x1 - 0.55, mz = z0 + 0.5, mry = -Math.PI / 4, mw = 0.72, mh = 1.8, fm = new THREE.Group(); fm.position.set(mx, 0.02, mz); fm.rotation.set(-0.06, mry, 0, 'YXZ'); g.add(fm);
  const bar = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), gold); m.position.set(x, y, 0); m.castShadow = true; fm.add(m); };
  bar(mw + 0.08, 0.04, 0, 0.02); bar(mw + 0.08, 0.04, 0, mh + 0.02); bar(0.04, mh, -mw / 2 - 0.02, mh / 2 + 0.02); bar(0.04, mh, mw / 2 + 0.02, mh / 2 + 0.02);
  const mb = new THREE.Mesh(new THREE.BoxGeometry(mw, mh, 0.012), walnut); mb.position.set(0, mh / 2 + 0.02, -0.014); fm.add(mb);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.2, 8), gold); leg.position.set(0, 0.6, -0.33); leg.rotation.x = 0.55; fm.add(leg);
  let pane; if (!PERF.on) pane = new Reflector(new THREE.PlaneGeometry(mw, mh), {textureWidth: 512, textureHeight: 1280, color: 0xc4c8cc, clipBias: 0.003});
  else pane = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), new THREE.MeshPhysicalMaterial({color: '#dfe6ea', metalness: 1, roughness: 0.04}));
  pane.position.set(0, mh / 2 + 0.02, 0.002); fm.add(pane); BED.mirror = pane;
  if (!PERF.on) { const fb = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), new THREE.MeshPhysicalMaterial({color: '#dfe6ea', metalness: 1, roughness: 0.06})); fb.position.set(0, mh / 2 + 0.02, 0); fm.add(fb); }
  BED.hug = RB(0.42, 0.16, 0.32, 0.07, cotton('#ffffff'), 0, 0, 0); BED.hug.visible = false;
  BED.fightP = RB(0.5, 0.12, 0.34, 0.06, cotton('#a7685a'), 0, 0, 0); BED.fightP.visible = false;
  const fg = new THREE.PlaneGeometry(0.03, 0.012); BED.feathers = new THREE.InstancedMesh(fg, new THREE.MeshStandardMaterial({color: '#fbfaf6', side: THREE.DoubleSide, roughness: 1}), 120); BED.feathers.count = 0; BED.feathers.frustumCulled = false; g.add(BED.feathers);
  BED.fe = Array.from({length: 120}, () => ({p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, rot: 0})); BED.fi = 0; BED.lastC = 0;
  const lpg = new THREE.Group(), al = new THREE.MeshStandardMaterial({color: '#c8ccd2', metalness: 0.9, roughness: 0.3});
  const lb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.015, 0.22), al); lpg.add(lb); const scr = new THREE.Group(); scr.position.set(0, 0.008, 0.11); scr.rotation.x = 1.85; lpg.add(scr);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.21, 0.008), al); lid.position.y = 0.105; scr.add(lid);
  const sc = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.18), new THREE.MeshStandardMaterial({color: '#0b0d12', emissive: '#9db8ff', emissiveIntensity: 0.7})); sc.position.set(0, 0.105, -0.0045); sc.rotation.y = Math.PI; scr.add(sc);
  g.add(lpg); lpg.visible = false; BED.laptop = lpg;
  // the things she holds go with her hands, wherever the room is: kept in the scene, not in the room
  for (const o of [BED.hug, BED.fightP, BED.feathers, BED.laptop]) scene.add(o);
  // a big TV on the wall beside the window: a slim black panel on a wall mount, a floating walnut shelf with a
  // soundbar under it, and a screen that plays a few channels and throws a little of their light into the room
  { const tz = -0.68, ty = 1.42, tw = 1.0, th = 0.5625, tv = new THREE.Group(); tv.position.set(x0 + 0.045, ty, tz); tv.rotation.y = Math.PI / 2; g.add(tv);
    const blk = new THREE.MeshPhysicalMaterial({color: '#0d0e11', roughness: 0.35, metalness: 0.4, clearcoat: 0.6});
    const body = new THREE.Mesh(new RoundedBoxGeometry(tw + 0.024, th + 0.024, 0.035, 3, 0.008), blk); body.position.z = -0.012; body.castShadow = true; tv.add(body);
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.03), blk); mount.position.z = -0.04; tv.add(mount);
    const cv = document.createElement('canvas'); cv.width = 448; cv.height = 252; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), new THREE.MeshPhysicalMaterial({color: '#060709', roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0}));
    scr.position.z = 0.0066; tv.add(scr);
    const led = new THREE.Mesh(new THREE.CircleGeometry(0.004, 10), new THREE.MeshBasicMaterial({color: '#ff3b30'})); led.position.set(tw / 2 - 0.03, -th / 2 - 0.005, 0.0062); tv.add(led);
    const L = new THREE.PointLight('#9fc4ff', 0, 4.5, 1.8); L.position.set(0, 0, 0.7); tv.add(L);
    BED.tv = {on: false, ch: 0, cv, x: cv.getContext('2d'), tex, scr, led, L, last: -1, chT: -9, k: 0};
    M(new THREE.BoxGeometry(0.3, 0.035, 1.1), walnut, x0 + 0.15, 0.62, tz);
    RB(0.09, 0.07, 0.8, 0.02, new THREE.MeshStandardMaterial({color: '#1b1c20', roughness: 0.9}), x0 + 0.1, 0.675, tz);
    for (const s of [-1, 1]) M(new THREE.CylinderGeometry(0.05, 0.04, 0.16, 20), white, x0 + 0.15, 0.72, tz + s * 0.47); }
  // the suite: past the sofa, where the right wall stood, a dressing passage runs the depth of the room to the
  // bathroom's glass wall: its own floor, ceiling and walls, a runner, a slim console with a vase, a downlight
  { const sg = new THREE.Group(); sg.visible = false; g.add(sg); BED.suiteG = sg; const pw = 1.2, px = x1 + pw / 2;
    const w2 = wood.clone(); w2.map = wood.map.clone(); w2.map.repeat.set(3 * pw / Wd, 3); w2.map.needsUpdate = true;
    const f2 = M(new THREE.PlaneGeometry(pw, D), w2, px, 0, zc, false, sg); f2.rotation.x = -Math.PI / 2;
    const c2 = M(new THREE.PlaneGeometry(pw, D), ceil.material, px, H, zc, false, sg); c2.rotation.x = Math.PI / 2;
    const pwall = (c, z, ry) => { const m = M(new THREE.PlaneGeometry(pw, H), wMat({color: c, roughness: 0.92}, 'white_plaster_02', 2.5 * pw / Wd, 1.2), px, H / 2, z, false, sg); m.rotation.y = ry; };
    pwall('#8d9e93', z0, 0); pwall('#e8ddd2', z1, Math.PI);
    M(new THREE.BoxGeometry(pw, 0.1, 0.018), white, px, 0.05, z0 + 0.01, false, sg);
    const run = M(new THREE.PlaneGeometry(0.62, 3.4), new THREE.MeshPhysicalMaterial({roughness: 1, sheen: 1, sheenColor: '#fff4e8', map: cvTex(128, 512, (x, w, h) => {
      x.fillStyle = '#3f5a52'; x.fillRect(0, 0, w, h); x.fillStyle = '#e9dccb'; x.fillRect(10, 10, w - 20, h - 20); x.fillStyle = '#b5654a';
      for (let i = 0; i < 12; i++) x.fillRect(22, 28 + i * 40, w - 44, 10); })}), px, 0.006, 0.35, false, sg); run.rotation.x = -Math.PI / 2;
    RB(0.8, 0.04, 0.28, 0.01, walnut, px, 0.82, z0 + 0.16, sg); for (const s of [-1, 1]) M(new THREE.BoxGeometry(0.03, 0.8, 0.24), gold, px + s * 0.37, 0.4, z0 + 0.16, true, sg);
    M(wLathe([[0.001, 0], [0.06, 0], [0.08, 0.08], [0.05, 0.22], [0.035, 0.26], [0.04, 0.28], [0.001, 0.28]], 32), new THREE.MeshPhysicalMaterial({color: '#e9e4da', roughness: 0.3, clearcoat: 0.8}), px + 0.18, 0.84, z0 + 0.16, true, sg);
    for (let i = 0; i < 5; i++) { const l = M(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({color: '#4f7a45', roughness: 0.6}), px + 0.18 + Math.cos(i * 1.3) * 0.06, 1.18 + 0.05 * (i % 2), z0 + 0.16 + Math.sin(i * 1.3) * 0.05, true, sg); l.scale.set(0.8, 1.6, 0.4); }
    RB(0.26, 0.05, 0.2, 0.01, velvet('#7d2a3a'), px - 0.2, 0.865, z0 + 0.16, sg);
    const dl = M(new THREE.CircleGeometry(0.07, 24), new THREE.MeshStandardMaterial({color: '#fff', emissive: '#fff3dc', emissiveIntensity: 2.2}), px, H - 0.003, 0.4, false, sg); dl.rotation.x = Math.PI / 2;
    const pl = new THREE.PointLight('#ffe6c8', 2.4, 5.5, 1.5); pl.position.set(px, H - 0.3, 0.4); sg.add(pl); }
  // where she goes to use each thing
  BED.spots = {wardrobe: [x0 + 1.15, z0 + 0.62], lampR: [bx + bw / 2 + 0.33, z0 + 0.85], bed: [bx, bz + 0.1], side: [bx + bw / 2 + 0.35, bz + 0.15], sofa: [sxw - 0.05, 0.95], mirror: [mx - 0.85, mz + 0.85], win: [x0 + 0.55, wz], rug: [0.45, 1.05], table: [1.55, 0.95], top, bw}; BED.spots0 = BED.spots; BED.ox = 0; BED.oz = 0;
  g.traverse(m => { if (m.isMesh && m.castShadow) m.receiveShadow = true; });
}
function setBed(on) {
  if (on && poolOn()) setPool(false);
  if (on && clubOn()) setClub(false);
  if (on && !BED.built) buildBed();
  if (!on && (ACT.cur || ACT.at || ACT.q.length)) { actCancel(); actMotion('idle'); }
  if (!on && GUEST.scene === 'bed') removeGuest();
  if (!on) { ROUT.list = null; PIGGY.C = null; PIGGY.k = 0; tvSet(false, true); for (const o of [BED.hug, BED.fightP, BED.laptop]) if (o) o.visible = false; }
  const was = BED.on;
  BED.on = on; if (BED.grp) BED.grp.visible = on; localStorage.setItem('bc_bed', on ? '1' : '0');
  if (BED.built) suiteApply();
  if (!on || !was) { ROOT.x = on ? BED.ox : 0; ROOT.z = on ? 0.9 + BED.oz : 0; ACT.yaw = 0; }
  document.querySelectorAll('.bedonly').forEach(e => e.hidden = !on);
  Object.assign(key.shadow.camera, on ? {left: -3.6, right: 3.6, top: 3.6, bottom: -3.6, near: 0.3, far: 16} : {left: -2, right: 2, top: 2.6, bottom: -1, near: 0.5, far: 12}); key.shadow.camera.updateProjectionMatrix();
  key.shadow.radius = on ? 4 : 1; key.shadow.normalBias = on ? 0.025 : 0.015;
  if ($('bedtog')) $('bedtog').checked = on;
  if (on) bedView();
}
function bedView() { fol.x = ROOT.x; fol.z = ROOT.z; fol.vx = fol.vz = 0; controls.target.set(BED.ox, 0.9, 0.2 + BED.oz); camera.position.set(0.9 + BED.ox, 1.6, 4.6 + BED.oz); controls.update(); }
// ---- the suite: the bedroom moved over to the left of the bathroom, a dressing passage between them where the
// bedroom's right wall stood, and the bathroom's glass wall with its sliding door. Both rooms are live at once: she
// walks between them through the door, and everything in each works as it does on its own
const SUITE = {want: localStorage.getItem('bc_suite') !== '0', on: false, ox: -6.8, oz: -0.2};
const washSide = x => x > -2.6;
function suiteApply() {
  const on = BED.on && SUITE.want; SUITE.on = on;
  BED.ox = on ? SUITE.ox : 0; BED.oz = on ? SUITE.oz : 0; BED.grp.position.set(BED.ox, 0, BED.oz);
  const S0 = BED.spots0, S = {}; for (const k in S0) S[k] = Array.isArray(S0[k]) ? [S0[k][0] + BED.ox, S0[k][1] + BED.oz] : S0[k]; BED.spots = S;
  BED.wallR.visible = BED.skirtR.visible = !on; BED.suiteG.visible = on;
  if (on) { if (!WASH.built) buildWash(); washShow(true); } else if (WASH.suite) washShow(false);
  for (const o of [BED.mirror, WASH.mirror, WASH.tall]) if (o) o.visible = true;
  document.querySelectorAll('.suiteonly').forEach(e => e.hidden = !on);
  if ($('suitetog')) $('suitetog').checked = SUITE.want;
}
function washShow(on) {
  WASH.suite = on; WASH.on = on; WASH.grp.visible = on; WASH.suiteG.visible = on; if (!on) WASH.rainOn = false;
  document.querySelectorAll('.washonly').forEach(e => e.hidden = !on);
}
function setSuite(want) {
  SUITE.want = want; localStorage.setItem('bc_suite', want ? '1' : '0');
  if (!BED.on) return;
  if (ACT.cur || ACT.at || ACT.q.length) { actCancel(); actMotion('idle'); } if (GUEST.scene === 'bed') removeGuest(); ROUT.list = null; PIGGY.C = null; PIGGY.k = 0;
  suiteApply(); ROOT.x = BED.ox; ROOT.z = 0.9 + BED.oz; ACT.yaw = 0; bedView();
}
// the way between the rooms: round the back of the sofa, down the passage and through the door (or back)
function suiteWay(toWash) {
  const x = ROOT.x, q = [];
  if (toWash) { if (x < -3.8) q.push({walk: [-5.0, -1.1]}, {walk: [-3.2, -1.1]}); q.push({walk: [-3.2, 2.0]}, {walk: [-1.9, 2.0]}); }
  else { if (washSide(x)) q.push({walk: [-1.6, 1.95]}, {walk: [-3.2, 2.0]}); q.push({walk: [-3.2, -1.1]}, {walk: [-5.0, -1.1]}); }
  return q;
}
// getting up from whatever she is on, in each room
function bedLeave(q) {
  const S = BED.spots, [sx, sz] = S.side;
  if (ACT.at === 'onbed') q.push({play: 'still', t: 0.4}, {move: [sx, sz], t: 1.4, motion: 'still', fy: 0, at: null}, {face: Math.PI / 2});
  if (ACT.at === 'bededge') q.push({move: [sx, sz], t: 1.0, motion: 'idle', seat: 0, at: null});
  if (ACT.at === 'sofa') q.push({move: ACT.from || [S.sofa[0] - 0.55, S.sofa[1]], t: 1.0, motion: 'idle', seat: 0, at: null});
  if (ACT.at === 'onsofa') q.push({play: 'still', t: 0.4}, {move: [S.sofa[0] - 0.55, S.sofa[1]], t: 1.2, motion: 'still', fy: 0, at: null});
  if (ACT.at === 'kneel') q.push({play: 'idle', t: 1.0, at: null});
}
function washLeave(q) {
  const [tx, tz] = WASH.spots.tub;
  if (ACT.at === 'bath') q.push({play: 'still', t: 0.6}, {move: [tx + 0.1, tz], t: 1.0, motion: 'still'}, {face: 0}, {move: [tx + 0.1, tz + 0.9], t: 1.6, motion: 'stepin', fy: 0, at: null});
  if (ACT.at === 'shower') q.push({walk: [2.35, -1.1]}, {walk: [2.35, -0.3]});
  if (ACT.at === 'edge') q.push({move: [tx + 0.1, tz + 0.95], t: 1.1, motion: 'idle', seat: 0, at: null});
}
// the TV: four channels drawn as they play, its light thrown into the room in the picture's colour
const TVCH = [['Ocean at sunset', '#ff9a62'], ['City at night', '#7b93ff'], ['Hills and birds', '#a6dd9a'], ['Music show', '#ff6fd8']], _tvc = new THREE.Color();
function tvSet(on, quiet) { const T = BED.tv; if (!T) return; if (on && !T.on) T.chT = time; T.on = on; if (!quiet) SFX.click?.(); }
function tvNext() { const T = BED.tv; if (!T) return; if (!T.on) return tvSet(true); T.ch = (T.ch + 1) % TVCH.length; T.chT = time; SFX.click?.(); }
function tvDraw(T, t) {
  const x = T.x, w = T.cv.width, h = T.cv.height;
  if (T.ch === 0) { // the sun going down over the sea, its light on the water, a sailing boat crossing
    let g = x.createLinearGradient(0, 0, 0, h * 0.6); g.addColorStop(0, '#2a1b4a'); g.addColorStop(0.55, '#d9557a'); g.addColorStop(1, '#ffb46b'); x.fillStyle = g; x.fillRect(0, 0, w, h * 0.6 + 1);
    const sx = w * 0.62, sy = h * 0.5 + 10 * Math.sin(t * 0.04); g = x.createRadialGradient(sx, sy, 4, sx, sy, 90); g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.3, 'rgba(255,214,150,0.9)'); g.addColorStop(1, 'rgba(255,170,110,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h * 0.6);
    g = x.createLinearGradient(0, h * 0.6, 0, h); g.addColorStop(0, '#b4506a'); g.addColorStop(1, '#1b2550'); x.fillStyle = g; x.fillRect(0, h * 0.6, w, h * 0.4);
    for (let i = 0; i < 16; i++) { const y = h * 0.61 + i * i * 0.4, a = 0.5 + 0.5 * Math.sin(t * (1.1 + i * 0.13) + i * 1.9), hw = 18 + i * 7 * a; x.fillStyle = `rgba(255,225,170,${0.6 - i * 0.03})`; x.fillRect(sx - hw, y, hw * 2, 1.5 + i * 0.12); }
    const bx = ((t * 9) % (w + 120)) - 60, by = h * 0.6 + 4; x.fillStyle = '#1a1420'; x.beginPath(); x.moveTo(bx - 18, by); x.lineTo(bx + 18, by); x.lineTo(bx + 12, by + 6); x.lineTo(bx - 12, by + 6); x.fill();
    x.beginPath(); x.moveTo(bx, by - 34); x.lineTo(bx, by - 1); x.lineTo(bx + 16, by - 4); x.closePath(); x.fill(); x.beginPath(); x.moveTo(bx - 2, by - 30); x.lineTo(bx - 2, by - 2); x.lineTo(bx - 14, by - 3); x.closePath(); x.fill();
  } else if (T.ch === 1) { // a city at night: towers with lit windows, a moon, traffic streaming along the river road
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#050816'); g.addColorStop(0.75, '#1c2550'); g.addColorStop(1, '#2b2140'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = '#f3eedc'; x.beginPath(); x.arc(w * 0.8, h * 0.2, 16, 0, TAU); x.fill();
    T.bld ??= Array.from({length: 22}, (_, i) => [i * 21 + (i * 37 % 9), 70 + (i * 53 % 110), 16 + (i * 29 % 12)]);
    for (const [i, [bx, bh, bw]] of T.bld.entries()) { x.fillStyle = '#0b0f22'; x.fillRect(bx, h * 0.82 - bh, bw, bh);
      for (let yy = h * 0.82 - bh + 6; yy < h * 0.82 - 6; yy += 8) for (let xx = bx + 3; xx < bx + bw - 3; xx += 5) { const k = Math.sin(xx * 12.9898 + yy * 78.233 + Math.floor(t * 0.3 + i) * 0.7) * 43758.5; if (k - Math.floor(k) > 0.55) { x.fillStyle = (k * 7 % 1) > 0.5 ? '#ffd98a' : '#9fd0ff'; x.fillRect(xx, yy, 2, 3); } } }
    x.fillStyle = '#10142a'; x.fillRect(0, h * 0.82, w, h * 0.18);
    for (let i = 0; i < 14; i++) { const q = ((t * (30 + i * 4) + i * 61) % (w + 40)) - 20, dir = i % 2; x.fillStyle = dir ? '#ffefc2' : '#ff4a4a'; x.fillRect(dir ? q : w - q, h * 0.86 + dir * 6, 4, 2); }
  } else if (T.ch === 2) { // hills in the morning: a soft sky, drifting clouds, three ridges of green, birds going over
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#7fb6ea'); g.addColorStop(0.7, '#d6ecf7'); g.addColorStop(1, '#f6f2df'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) { const cx = ((t * (5 + i) + i * 97) % (w + 160)) - 80, cy = 30 + i * 17; x.fillStyle = 'rgba(255,255,255,0.75)'; for (let k = 0; k < 4; k++) { x.beginPath(); x.ellipse(cx + k * 18 - 27, cy + (k % 2) * 4, 24, 10, 0, 0, TAU); x.fill(); } }
    for (const [j, c, y0, a] of [[0, '#8cbf88', 0.55, 18], [1, '#5f9e5c', 0.68, 22], [2, '#3f7a3a', 0.82, 16]]) { x.fillStyle = c; x.beginPath(); x.moveTo(0, h);
      for (let xx = 0; xx <= w; xx += 8) x.lineTo(xx, h * y0 - a * Math.sin(xx * (0.012 + j * 0.006) + j * 2 + t * 0.01 * (j + 1)) - a * 0.5 * Math.sin(xx * 0.031 + j)); x.lineTo(w, h); x.fill(); }
    x.strokeStyle = '#2a2a33'; x.lineWidth = 1.5; for (let i = 0; i < 7; i++) { const bx = ((t * 22 + i * 23) % (w + 60)) - 30, by = 50 + 12 * Math.sin(i * 1.7) + 4 * Math.sin(t * 2 + i), f = 4 * Math.sin(t * 9 + i * 1.3);
      x.beginPath(); x.moveTo(bx - 6, by - f); x.lineTo(bx, by); x.lineTo(bx + 6, by - f); x.stroke(); }
  } else { // a music show: a stage glow, a ring pulsing to the beat, light beams, an equaliser across the bottom
    x.fillStyle = '#12061f'; x.fillRect(0, 0, w, h); const beat = Math.pow(Math.max(0, Math.sin(t * TAU * 2)), 6), hue = (t * 30) % 360;
    const g = x.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h * 0.45, 160); g.addColorStop(0, `hsla(${hue},90%,65%,0.9)`); g.addColorStop(1, 'rgba(20,0,40,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) { const a = t * 0.7 + i; x.strokeStyle = `hsla(${(hue + i * 60) % 360},90%,70%,0.35)`; x.lineWidth = 3; x.beginPath(); x.moveTo(w / 2, -10); x.lineTo(w / 2 + Math.sin(a) * 260, h); x.stroke(); }
    x.strokeStyle = `hsl(${(hue + 180) % 360},90%,70%)`; x.lineWidth = 6; x.beginPath(); x.arc(w / 2, h * 0.45, 40 + 14 * beat, 0, TAU); x.stroke();
    for (let i = 0; i < 28; i++) { const v = Math.abs(Math.sin(t * (2.1 + i * 0.37) + i)) * (0.5 + 0.5 * beat), bh = 8 + v * 70; x.fillStyle = `hsl(${(hue + i * 9) % 360},85%,60%)`; x.fillRect(12 + i * 15, h - 8 - bh, 10, bh); }
  }
  // the channel's name in the corner for a few seconds after switching
  const lt = time - T.chT; if (lt < 3) { x.globalAlpha = Math.min(1, 3 - lt); x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(14, 14, 200, 30); x.fillStyle = '#fff'; x.font = '600 16px system-ui, sans-serif'; x.fillText(`${T.ch + 1}  ${TVCH[T.ch][0]}`, 24, 35); x.globalAlpha = 1; }
}
function stepTV(dt, night) {
  const T = BED.tv; if (!T) return;
  T.k += ((T.on ? 1 : 0) - T.k) * Math.min(1, dt * (T.on ? 5 : 8));
  T.scr.material.emissiveIntensity = 1.1 * T.k; T.led.material.color.set(T.on ? '#2a2a2a' : '#ff3b30');
  if (T.k < 0.01) { T.L.intensity = 0; return; }
  if (time - T.last > 1 / 15) { T.last = time; tvDraw(T, time); T.tex.needsUpdate = true; }
  const c = T.ch === 3 ? _tvc.setHSL((time * 30 % 360) / 360, 0.8, 0.6) : _tvc.set(TVCH[T.ch][1]);
  T.L.color.copy(c); T.L.intensity = T.k * (night ? 2.4 : 0.9) * (0.85 + 0.15 * Math.sin(time * 3.1) * Math.sin(time * 1.7));
}
// routines that use both rooms of the suite, one thing after another, each held a while once she gets there
const ROUTINES = {night: [['act', 'bath', 24], ['act', 'towel', 9], ['bed', 'lampsoff', 3], ['bed', 'sleep', 0]],
  morning: [['bed', 'wake', 10], ['act', 'sink', 9], ['act', 'mirror', 8], ['bed', 'wardrobe', 0]]};
const ROUT = {list: null, i: 0, t: null};
function routGo(k) { ROUT.list = ROUTINES[k]; ROUT.i = -1; routNext(); }
function routNext() { ROUT.i++; const st = ROUT.list?.[ROUT.i]; if (!st) { ROUT.list = null; return; } ROUT.t = null; const L = ROUT.list; (st[0] === 'act' ? actGo : bedGo)(st[1]); ROUT.list = L; }
function stepRoutine() {
  const st = ROUT.list?.[ROUT.i]; if (!st || !(st[2] > 0)) return;
  if (ROUT.t === null && !ACT.q.length && ACT.cur?.play && ACT.cur.t === undefined) ROUT.t = time;
  if (ROUT.t !== null && time - ROUT.t > st[2]) routNext();
}
function stepBed(dt) {
  if (!BED.on) return;
  const night = LT.preset === 'Night' || LT.preset === 'Moonlight' || LT.preset === 'Candlelight';
  if (BED.sky.material.map !== (night ? BED.skyNight : BED.skyDay)) { BED.sky.material.map = night ? BED.skyNight : BED.skyDay; BED.sky.material.needsUpdate = true; }
  BED.light.intensity = night ? 0.25 : 5; for (const l of BED.lamps) { l.L.intensity = BED.lampOn ? (night ? 3.2 : 1.4) : 0; l.shade.material.emissiveIntensity = BED.lampOn ? (night ? 1.6 : 0.8) : 0.02; }
  BED.curtK += (BED.curtGoal - BED.curtK) * Math.min(1, dt * (BED.curtMove > time ? 1.6 : 0)); BED.doorK += (BED.doorGoal - BED.doorK) * Math.min(1, dt * 2.2);
  for (const d of BED.doors) d.pv.rotation.y = d.s * 1.55 * s3(BED.doorK);
  // the duvet gets rumpled while she lies, sleeps or jumps on the bed, and smooth again when she makes it
  BED.mess = Math.max(0, Math.min(1, BED.mess + dt * ((W.bedjump ?? 0) > 0.5 ? 0.25 : (W.makebed ?? 0) > 0.5 ? -0.16 : ACT.at === 'onbed' ? 0.03 : 0)));
  const D = BED.duvet; if (D && Math.abs(D.mess - BED.mess) > 0.04) { D.mess = BED.mess; const a = D.g.attributes.position, b = D.base, m = BED.mess;
    for (let i = 0; i < a.count; i++) { const x = b[3 * i], y = b[3 * i + 1], z = b[3 * i + 2]; a.array[3 * i + 1] = y > 0 ? y + m * (0.03 * Math.sin(x * 13 + z * 5) * Math.cos(z * 11 - x * 3) + 0.025 * Math.sin(x * 4.3 + z * 7.1)) : y; }
    a.needsUpdate = true; D.g.computeVertexNormals(); }
  // the pillow fight: the pillow between her hands, feathers bursting out each time it comes down
  const fp = BED.fightP; if (fp) { const on = (W.pillowfight ?? 0) > 0.5; fp.visible = on;
    if (on) { const L = TGT.hand_L.p, Rr = TGT.hand_R.p; fp.position.set((L.x + Rr.x) / 2, (L.y + Rr.y) / 2 + 0.05, (L.z + Rr.z) / 2); fp.quaternion.copy(TGT.chest.q);
      const c = ((time - (MSTART.pillowfight ?? 0)) % 1.6) / 1.6; if (BED.lastC < 0.68 && c >= 0.68) for (let i = 0; i < 14; i++) { const f = BED.fe[BED.fi++ % BED.fe.length]; f.p.copy(fp.position); f.v.set((Math.random() - 0.5) * 1.6, 0.4 + Math.random() * 1.2, (Math.random() - 0.5) * 1.6); f.life = 3 + Math.random() * 2; f.rot = Math.random() * 6; }
      BED.lastC = c; } }
  if (BED.feathers) { const F = BED.feathers; let n = 0;
    for (const f of BED.fe) { if (f.life <= 0) continue; f.life -= dt; f.v.y -= dt * 0.6; f.v.multiplyScalar(1 - dt * 2.2); f.p.addScaledVector(f.v, dt); f.p.x += Math.sin(time * 2 + f.rot) * dt * 0.08; if (f.p.y < 0.62 && Math.abs(f.p.x - BED.ox + 0.6) < 0.85 && f.p.z - BED.oz < -0.3) f.p.y = 0.62; if (f.p.y < 0.01) f.p.y = 0.01; f.rot += dt * 2;
      _fm.compose(f.p, _fq2.setFromEuler(new THREE.Euler(f.rot, f.rot * 0.7, f.rot * 1.3)), _fs.setScalar(Math.min(1, f.life))); F.setMatrixAt(n++, _fm); }
    F.count = n; F.instanceMatrix.needsUpdate = true; }
  const lp = BED.laptop; if (lp) { const on = (W.laptop ?? 0) > 0.5; lp.visible = on; if (on) { const a = TGT.thigh_L.p, b = TGT.thigh_R.p, k1 = TGT.shin_L.p, k2 = TGT.shin_R.p; lp.position.set((a.x + b.x + k1.x + k2.x) / 4, (a.y + b.y + k1.y + k2.y) / 4 + 0.08, (a.z + b.z + k1.z + k2.z) / 4); lp.rotation.set(0, ACT.yaw, 0); } }
  // the pillow she hugs while she sleeps, held between her arms
  const hp = BED.hug; if (hp) { const on = (W.sleepside ?? 0) > 0.5; hp.visible = on; if (on) { const L = TGT.hand_L.p, Rr = TGT.hand_R.p, C = TGT.chest.p; hp.position.set((L.x + Rr.x + C.x) / 3, (L.y + Rr.y + C.y) / 3, (L.z + Rr.z + C.z) / 3); hp.quaternion.copy(TGT.chest.q); } }
  // the curtains stir a little in a draught
  const ck = s3(BED.curtK), wz = 1.0, ww = 1.7;
  BED.curtains.forEach((c, i) => { const s = i ? 1 : -1; c.rotation.z = 0.012 * Math.sin(time * 0.7 + i * 2); c.position.x = -3 + 0.12 + 0.01 * Math.sin(time * 0.5 + i); c.position.z = wz + s * ((ww / 2 + 0.05) * (1 - ck) + (ww / 4 + 0.02) * ck); c.scale.x = 0.72 + 0.48 * ck; });
  stepTV(dt, night);
  if (BED.decor) { const show = !(G.motion === 'armwrestle' && ACT.at === 'kneel'); for (const o of BED.decor) o.visible = show; }
  if (SUITE.on && WASH.door) {
    // the bathroom door slides open as she (or her friend) comes up to it, and closes behind
    const near = (x, z) => Math.hypot(x + 2.6, z - 2.0) < 1.25, want = near(ROOT.x, ROOT.z) || (GUEST.C && near(GUEST.C.x, GUEST.C.z)) ? 1 : 0;
    WASH.doorK += (want - WASH.doorK) * Math.min(1, dt * 2.5); WASH.door.position.z = 2.01 - 0.78 * s3(WASH.doorK);
    // a live mirror draws the whole scene again: only those in the room she is in stay live, the others shine plainly
    if (!PERF.on) { const w = fol.x > -3.2; BED.mirror.visible = !w; if (WASH.mirror) WASH.mirror.visible = w; if (WASH.tall) WASH.tall.visible = w; }
  }
  stepRoutine();
}
// she walks to the bed, the sofa, the mirror or the window and uses it
// ---- the dance pole: while she is on it, her place and facing follow the move's pole: [angle, distance, facing]
const POLE = {x: 0, z: -1.7, ang: 0, r: 0.5, f: 0, m: null, base: 0};
const POLEM = new Set(['polewalk', 'polespin', 'poleclimb', 'polewave', 'poleback', 'poleinvert', 'chairspin', 'hipcircle', 'flyspin', 'invertv', 'polefloor', 'hairwhip', 'ballerina', 'highkick', 'crucifix', 'butterfly', 'spiral', 'attitude']);
// the routine: every move in turn, each held for a few of its cycles, then round again
const POLE_ROUTINE = [['polewalk', 7], ['polespin', 6.8], ['hipcircle', 7], ['chairspin', 7.2], ['poleback', 8.4], ['polewave', 10], ['flyspin', 10], ['hairwhip', 6], ['poleclimb', 13], ['invertv', 14], ['polefloor', 13], ['ballerina', 7.6], ['highkick', 6.4], ['crucifix', 13], ['attitude', 8.8], ['butterfly', 14], ['spiral', 12], ['poleinvert', 15]];
function routineSteps() { const q = []; for (let k = 0; k < 3; k++) for (const [m, d] of POLE_ROUTINE) q.push({fn: () => playMotion(m)}, {wait: d}); return q; }
const wrapA = a => a - TAU * Math.round(a / TAU);
function poleStart(m) {
  POLE.ang = Math.atan2(ROOT.x - POLE.x, ROOT.z - POLE.z); POLE.r = Math.hypot(ROOT.x - POLE.x, ROOT.z - POLE.z);
  POLE.f = wrapA(ACT.yaw - POLE.ang - Math.PI); POLE.m = null; ACT.at = 'pole'; playMotion(m);
}
function stepPole(dt) {
  if (ACT.at !== 'pole' || !SK) return;
  const m = G.motion;
  if (!CLUB.on || !POLEM.has(m)) { ACT.at = CLUB.on ? 'stage' : null; POLE.m = null; return; }
  const p = MOTIONS[m](time); if (!p || !p.pole) return;
  const u = SK.pelvis.u, k = Math.min(1, dt * 5);
  if (POLE.m !== m) { POLE.m = m; POLE.base = POLE.ang - p.pole[0]; }
  POLE.ang = POLE.base + p.pole[0];
  POLE.r += (p.pole[1] * u - POLE.r) * k;
  POLE.f += wrapA(p.pole[2] - POLE.f) * k;
  ROOT.x = POLE.x + POLE.r * Math.sin(POLE.ang); ROOT.z = POLE.z + POLE.r * Math.cos(POLE.ang);
  ACT.yaw = POLE.ang + Math.PI + POLE.f;
}
function bedGo(name) {
  if (!BED.on || !SK) return;
  if (world) exitPhysics();
  const S = BED.spots, [bx, bz] = S.bed, [sx, sz] = S.side, q = [], top = S.top;
  if (name === 'tv') { tvSet(!BED.tv.on); return; }
  if (name === 'tvch') { tvNext(); return; }
  if (name === 'rnight' || name === 'rmorning') { routGo(name === 'rnight' ? 'night' : 'morning'); return; }
  // first get off whatever she is on (in the suite, coming back from the bathroom through the door)
  bedLeave(q);
  if (SUITE.on && washSide(ROOT.x)) { washLeave(q); q.push(...suiteWay(false)); }
  // lying on the bed facing you: the camera lies down in front of her
  const uBed = (m, sfx) => [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [bx + 0.2, bz], t: 1.6, motion: 'still', fy: top, at: 'onbed'}, {play: 'still', t: 0.3},
    {fn: () => { camHug(true, m); if (sfx) camSfx(m, sfx); }}, {play: m}];
  // sitting side by side with her friend on the sofa, for a pair move
  const sofaPair = mot => { const [x, z] = S.sofa, m = [x, z - 0.25]; return [...guestSteps('bed', [x, z + 0.25], -Math.PI / 2, 0.47), {walk: [x - 0.6, z - 0.25]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [x - 0.55, z - 0.25]; }},
    {move: m, t: 1.2, motion: 'sit', seat: 1, seatY: 0.47, at: 'sofa'}, {play: 'sit', t: 0.8}, {fn: () => kissSet(GUEST.C, m, [0, -1], mot, 'sofa')}, {play: mot}]; };
  // a move on the bed when she is lying there already: done where she lies, without getting off and back on
  const was = ACT.at === 'onbed' && !KISS.C, onBed = m => was ? Object.assign([...m], {stay: 1}) : [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [bx, bz], t: 1.6, motion: 'still', fy: top, at: 'onbed'}, ...m];
  const P = {
    lie: onBed([{play: 'lie'}]),
    wake: onBed([{play: 'wakeup'}]),
    phone: [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [bx, bz], t: 1.6, motion: 'still', fy: top, at: 'onbed'}, {face: Math.PI / 2}, {play: 'phonelie'}],
    edge: [{walk: [sx + 0.25, sz]}, {face: Math.PI / 2}, {move: [sx - 0.15, sz], t: 1.2, motion: 'sit', seat: 1, seatY: top - 0.02, at: 'bededge'}, {play: 'sit'}],
    kiss: sofaPair('sitkiss'), tickle: sofaPair('tickle'), whisper: sofaPair('whisper'),
    // the TV: on the sofa with the remote; and a film with her friend beside her
    watchtv: [{walk: [S.sofa[0] - 0.6, S.sofa[1] - 0.25]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [S.sofa[0] - 0.55, S.sofa[1] - 0.25]; }}, {move: [S.sofa[0], S.sofa[1] - 0.25], t: 1.2, motion: 'sit', seat: 1, seatY: 0.47, at: 'sofa'},
      {fn: () => tvSet(true)}, {play: 'tvwatch'}],
    movienight: [...sofaPair('movienight').slice(0, -1), {fn: () => tvSet(true)}, {play: 'movienight'}],
    // a piggyback ride: her friend behind her climbs on, two laps round the carpet, and down again
    piggy: (() => { const [rx, rz] = S.rug, cx = rx - 0.55, cz = rz, R0 = 0.62, A = [cx - R0, cz], lap = [];
      for (let k = 1; k <= 16; k++) { const a = k * Math.PI / 4; lap.push({walk: [cx - R0 * Math.cos(a), cz + R0 * Math.sin(a)]}); }
      return [...guestSteps('bed', [A[0], A[1] - 0.42], 0, 0, 'idle'), {walk: [A[0] + 0.5, A[1] + 0.35]}, {walk: A}, {face: 0}, {play: 'idle', t: 0.5},
        {fn: piggyStart}, {play: 'piggy', t: 1.6}, ...lap, {face: 0}, {play: 'idle', t: 0.4}, {fn: piggyEnd}, {play: 'piggyoff', t: 1.6}, {fn: () => { ACT.at = null; }}, {play: 'idle'}]; })(),
    // sunscreen on her friend's back: her friend lying on her front on the bed, she kneels beside it
    backrub: (() => { const [bx_, bz_] = S.bed, f = [bx_ + 0.55, bz_ + 0.15], m = [bx_ + 1.2, bz_ - 0.25];
      return [...guestSteps('bed', f, Math.PI, S.top, 'backrub2'), {walk: [m[0] + 0.3, m[1]]}, {face: -Math.PI / 2}, {move: m, t: 0.6, motion: 'idle'},
        {fn: () => { ACT.at = 'kneel'; kissSet(GUEST.C, m, null, 'backrub', 'kneel'); }}, {play: 'backrub'}]; })(),
    // arm wrestling, kneeling either side of the coffee table (across it between its legs)
    armwrestle: (() => { const [cx, cz] = S.table, dx = 0.375, dz = 0.927, a = Math.atan2(dx, dz), D = 0.51, R = 0.117, m = [cx - dx * D + dz * R, cz - dz * D - dx * R], f = [cx + dx * D - dz * R, cz + dz * D + dx * R];
      return [...guestSteps('bed', f, a + Math.PI, 0, 'seiza'), {walk: [m[0] - dx * 0.45, m[1] - dz * 0.45]}, {face: a}, {move: m, t: 0.7, motion: 'idle'},
        {fn: () => { ACT.at = 'kneel'; }}, {play: 'seiza', t: 1.4}, {fn: () => kissSet(GUEST.C, m, null, 'armwrestle', 'kneel')}, {play: 'armwrestle'}]; })(),
    // a sleepover: both in the bed, chatting and giggling, then the lights go out and they sleep
    lietogether: (() => { const [bx_, bz_] = S.bed, m = [bx_ + 0.36, bz_], f = [bx_ - 0.36, bz_];
      return [...guestSteps('bed', f, Math.PI / 2, S.top, 'lietogether2'), {walk: [sx, sz]}, {face: -Math.PI / 2}, {move: m, t: 1.6, motion: 'still', fy: top, at: 'onbed'},
        {play: 'still', t: 0.3}, {fn: () => kissSet(GUEST.C, m, null, 'lietogether', 'onbed')}, {play: 'lietogether'}]; })(),
    sleepover: (() => { const [bx_, bz_] = S.bed, m = [bx_ + 0.4, bz_], f = [bx_ - 0.4, bz_];
      return [...guestSteps('bed', f, Math.PI / 2, S.top, 'bedchat2'), {walk: [sx, sz]}, {face: -Math.PI / 2}, {move: m, t: 1.6, motion: 'still', fy: top, at: 'onbed'},
        {play: 'still', t: 0.3}, {fn: () => kissSet(GUEST.C, m, null, 'bedchat', 'onbed')}, {play: 'bedchat', t: 18},
        {fn: () => { BED.lampOn = false; tvSet(false, true); SFX.click?.(); kissSet(GUEST.C, m, null, 'sleepover', 'onbed'); }}, {play: 'sleepover'}]; })(),
    // on the edge of the bed, her friend sitting on the floor in front of her, between her knees
    hairplay: (() => { const m = [sx - 0.15, sz]; return [...guestSteps('bed', [sx + 0.38, sz], Math.PI / 2, 0, 'floorsit'), {walk: [sx + 0.05, sz - 0.7]}, {face: Math.PI / 2}, {fn: () => { ACT.from = [sx + 0.05, sz - 0.7]; }},
      {move: m, t: 1.5, motion: 'sit', seat: 1, seatY: top - 0.02, at: 'bededge'}, {play: 'sit', t: 0.6}, {fn: () => kissSet(GUEST.C, m, null, 'hairplay', 'bededge')}, {play: 'hairplay'}]; })(),
    hugselfie: (() => { const [x, z] = S.rug; return [...guestSteps('bed', [x + 0.21, z], 0, 0, 'idle'), {walk: [x - 0.21, z]}, {face: 0}, {play: 'idle', t: 0.4}, {fn: () => kissSet(GUEST.C, [x - 0.21, z], null, 'hugselfie', null)}, {play: 'hugselfie'}]; })(),
    sofa: [{walk: [S.sofa[0] - 0.6, S.sofa[1]]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [S.sofa[0] - 0.55, S.sofa[1]]; }}, {move: [S.sofa[0], S.sofa[1]], t: 1.2, motion: 'sit', seat: 1, seatY: 0.47, at: 'sofa'}, {play: 'sit'}],
    mirror: [{walk: S.mirror}, {face: 3 * Math.PI / 4}, {play: 'fitcheck'}],
    mirrorflirt: [{walk: S.mirror}, {face: 3 * Math.PI / 4}, {play: 'mirrorflirt'}],
    ulie: uBed('ubedlie', [[1, 'say:Come lie with me.']]), umorning: uBed('ubedmorning', [[8.6, 'say:Good morning, sleepyhead.'], [10.4, 'kiss']]),
    unight: [{fn: () => { BED.lampOn = false; tvSet(false, true); SFX.click?.(); }}, ...uBed('ubednight', [[1.3, 'wh:Goodnight. Sweet dreams.'], [5.4, 'kiss']])],
    ustars: [{fn: () => { BED.lampOn = false; tvSet(false, true); SFX.click?.(); }}, ...uBed('ustars', [[1.5, 'wh:Look, that one is ours.'], [7, 'giggle']])],
    udoze: uBed('udoze', [[1, 'wh:Stay like this.'], [2.5, 'heart'], [4, 'sigh']]),
    uwake: uBed('uwake', [[0.5, 'wh:Wake up, sleepyhead.'], [2.2, 'kiss'], [4.5, 'kiss'], [6.7, 'kiss'], [8.4, 'laugh']]),
    ulap: [{walk: [S.sofa[0] - 0.6, S.sofa[1] + 0.3]}, {face: -Math.PI / 2}, {move: [S.sofa[0] + 0.05, S.sofa[1] + 0.25], t: 1.6, motion: 'sofalounge', fy: 0.46, at: 'onsofa'},
      {fn: () => { camHug(true, 'ulap'); camSfx('ulap', [[2, 'wh:Hi, {pet}.'], [6, 'giggle']]); }}, {play: 'ulap'}],
    utray: [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [bx + 0.2, bz], t: 1.6, motion: 'seiza', fy: top, at: 'onbed'}, {play: 'seiza', t: 0.4},
      {fn: () => { camHug(true, 'utray'); camSfx('utray', [[0.6, 'say:Breakfast in bed, {pet}.'], [1.7, 'say:Open up.'], [5.2, 'giggle']]); }}, {play: 'utray'}],
    uhairbrush: [{walk: [sx + 0.25, sz]}, {face: Math.PI / 2}, {move: [sx - 0.15, sz], t: 1.2, motion: 'sit', seat: 1, seatY: top - 0.02, at: 'bededge'}, {play: 'sit', t: 0.5},
      {fn: () => { camHug(true, 'uhairbrush'); camSfx('uhairbrush', [[1, 'wh:Mmm. That feels nice.'], [6, 'sigh'], [12, 'sigh']]); }}, {play: 'uhairbrush'}],
    ufort: uBed('ufort', [[1, 'giggle'], [2.5, 'wh:Shh. Nobody can find us in here.'], [5.6, 'wh:Can you keep a secret?'], [9.2, 'giggle']]),
    urain: [{walk: S.win}, {face: -Math.PI / 2}, {fn: () => { camHug(true, 'urain'); camSfx('urain', [[3.9, 'wh:That one is us.'], [5.6, 'sigh']]); }}, {play: 'urain'}],
    utuckin: [{walk: [sx, sz]}, {face: -Math.PI / 2}, {fn: () => { camHug(true, 'utuckin'); camSfx('utuckin', [[1, 'wh:Time for bed, {pet}.'], [4.6, 'kiss'], [5.6, 'wh:Goodnight. Sweet dreams.']]);
      setTimeout(() => { if (G.motion === 'utuckin') { BED.lampOn = false; tvSet(false, true); SFX.click?.(); } }, 7400); }}, {play: 'utuckin'}],
    ureadto: uBed('ureadto', [[0.8, 'heart'], [1.5, 'wh:Once upon a time, there were two people who could not stop smiling at each other.'], [9, 'giggle'], [12, 'wh:The end. Again?']]),
    upillowtalk: uBed('upillowtalk', [[1, 'wh:Hi.'], [3, 'wh:Guess what happened today.'], [7, 'giggle'], [10, 'wh:I like your hands.']]),
    ucoffee: [{walk: S.win}, {face: -Math.PI / 2}, {fn: () => { camHug(true, 'ucoffee'); camSfx('ucoffee', [[0.6, 'say:Morning, {pet}. Coffee?'], [5, 'sigh']]); }}, {play: 'ucoffee'}],
    umirror2: [{walk: S.mirror}, {face: 3 * Math.PI / 4}, {fn: () => { camHug(true, 'umirror2'); camSfx('umirror2', [[1.2, 'wh:Look at us.'], [4, 'giggle']]); }}, {play: 'umirror2'}],
    umovie: [{walk: [S.sofa[0] - 0.6, S.sofa[1]]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [S.sofa[0] - 0.55, S.sofa[1]]; }}, {move: [S.sofa[0], S.sofa[1]], t: 1.2, motion: 'sit', seat: 1, seatY: 0.47, at: 'sofa'},
      {play: 'sit', t: 0.6}, {fn: () => { tvSet(true); camHug(true, 'umovie'); camSfx('umovie', [[2, 'wh:This part is scary.'], [8.2, 'say:Oh!'], [9.5, 'laugh']]); }}, {play: 'umovie'}],
    usocks: [{walk: S.rug}, {face: -Math.PI / 2}, {fn: () => { camHug(true, 'usocks'); camSfx('usocks', [[0.4, 'laugh'], [2.2, 'laugh'], [5.2, 'say:Come dance with me!']]); }}, {play: 'usocks'}],
    uwrestle: [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [bx + 0.2, bz], t: 1.6, motion: 'seiza', fy: top, at: 'onbed'}, {play: 'seiza', t: 0.3},
      {fn: () => { camHug(true, 'uwrestle'); camSfx('uwrestle', [[1.4, 'say:Got you!'], [3.2, 'say:I win!'], [5.3, 'laugh'], [8.4, 'giggle'], [10, 'laugh']]); }}, {play: 'uwrestle'}],
    uspoon: uBed('uspoon', [[1, 'sigh'], [2.5, 'wh:Hold me.'], [6, 'heart'], [9, 'love']]),
    uchest: [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [bx, bz], t: 1.6, motion: 'still', fy: top, at: 'onbed'}, {face: Math.PI / 2},
      {fn: () => { camHug(true, 'uchest'); camSfx('uchest', [[1, 'wh:Hi.'], [3, 'giggle'], [6, 'wh:I could stay here all day.'], [9, 'heart']]); }}, {play: 'uchest'}],
    utangle: uBed('utangle', [[1, 'wh:Closer.'], [3, 'giggle'], [6, 'wh:I like it here.'], [9, 'love']]),
    uwakecuddle: uBed('uwakecuddle', [[0.3, 'sigh'], [2, 'wh:No. Five more minutes.'], [5, 'giggle'], [7, 'say:You are not going anywhere.'], [8.4, 'laugh']]),
    ulapcurl: [{walk: [S.sofa[0] - 0.6, S.sofa[1]]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [S.sofa[0] - 0.55, S.sofa[1]]; }}, {move: [S.sofa[0], S.sofa[1]], t: 1.2, motion: 'sit', seat: 1, seatY: 0.47, at: 'sofa'},
      {play: 'sit', t: 0.4}, {fn: () => { camHug(true, 'ulapcurl'); camSfx('ulapcurl', [[1.5, 'sigh'], [3, 'wh:Comfy.'], [7, 'heart'], [10, 'love']]); }}, {play: 'ulapcurl'}],
    ublanket: [{walk: [S.sofa[0] - 0.6, S.sofa[1]]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [S.sofa[0] - 0.55, S.sofa[1]]; }}, {move: [S.sofa[0], S.sofa[1]], t: 1.2, motion: 'sit', seat: 1, seatY: 0.47, at: 'sofa'},
      {play: 'sit', t: 0.4}, {fn: () => { camHug(true, 'ublanket'); camSfx('ublanket', [[0.6, 'wh:Get in here.'], [2.2, 'giggle'], [5, 'sigh'], [9, 'love']]); }}, {play: 'ublanket'}],
    uhairplay: [{walk: [S.sofa[0] - 0.6, S.sofa[1]]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [S.sofa[0] - 0.55, S.sofa[1]]; }}, {move: [S.sofa[0], S.sofa[1]], t: 1.2, motion: 'sit', seat: 1, seatY: 0.47, at: 'sofa'},
      {play: 'sit', t: 0.4}, {fn: () => { camHug(true, 'uhairplay'); camSfx('uhairplay', [[1, 'wh:Close your eyes.'], [2.5, 'hum'], [9, 'hum'], [14, 'love']]); }}, {play: 'uhairplay'}],
    umassage: [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [bx, bz], t: 1.6, motion: 'still', fy: top, at: 'onbed'}, {face: Math.PI / 2},
      {fn: () => { camHug(true, 'umassage'); camSfx('umassage', [[1, 'sigh'], [3, 'wh:Mmm. Right there.'], [8, 'sigh'], [12, 'wh:That feels so good.'], [18, 'hum'], [24, 'sigh']]); }}, {play: 'umassage'}],
    umassage2: uBed('umassage2', [[1, 'sigh'], [4, 'wh:My shoulders were so tight.'], [11, 'giggle'], [13, 'wh:You have magic hands.'], [18, 'sigh']]),
    ukissawake: uBed('ukissawake', [[1.6, 'kiss'], [3.2, 'kiss'], [4.8, 'kiss'], [6.3, 'kiss'], [7.3, 'wh:Good morning.'], [8.6, 'kiss'], [10.2, 'giggle']]),
    ufallasleep: uBed('ufallasleep', [[0.8, 'wh:Goodnight, {pet}.'], [2, 'kiss'], [5, 'sigh'], [6.8, "wh:Don't go."], [9.5, 'sigh']]),
    uwindow: [{walk: S.win}, {face: -Math.PI / 2}, {fn: () => { camHug(true, 'uwindow'); camSfx('uwindow', [[1, 'wh:Look how pretty.'], [3.5, 'sigh'], [6.5, 'hum'], [11, 'love']]); }}, {play: 'uwindow'}],
    uceiling: [{walk: S.rug}, {face: 0}, {fn: () => { camHug(true, 'uceiling'); camSfx('uceiling', [[1.6, 'say:That one looks like a heart.'], [5, 'giggle'], [7.8, 'wh:Hi.'], [9, 'love']]); }}, {play: 'uceiling'}],
    usofa: [{walk: [S.sofa[0] - 0.6, S.sofa[1]]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [S.sofa[0] - 0.55, S.sofa[1]]; }}, {move: [S.sofa[0], S.sofa[1]], t: 1.2, motion: 'sit', seat: 1, seatY: 0.47, at: 'sofa'},
      {play: 'sit', t: 0.6}, {fn: () => { camHug(true, 'usofa'); camSfx('usofa', [[1.5, 'sigh']]); }}, {play: 'usofa'}],
    mirroradmire: [{walk: S.mirror}, {face: 3 * Math.PI / 4}, {play: 'mirroradmire'}],
    window: [{walk: S.win}, {face: -Math.PI / 2}, {play: 'window'}],
    rug: [{walk: S.rug}, {face: 0}, {play: 'lie'}],
    rugphone: [{walk: S.rug}, {face: 0}, {play: 'phonelie'}],
    centre: [{walk: [0.2 + BED.ox, 1.4 + BED.oz]}, {face: 0}, {play: 'idle', t: 0.1}],
    pillow: [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [S.bed[0], S.bed[1] + 0.25], t: 1.4, motion: 'still', fy: top, at: 'onbed'}, {face: 0}, {play: 'pillowfight'}],
    laptop: [{walk: [sx, S.bed[1] - 0.45]}, {face: -Math.PI / 2}, {move: [S.bed[0], S.bed[1] - 0.45], t: 1.6, motion: 'still', fy: top, at: 'onbed'}, {face: 0}, {play: 'laptop'}],
    call: onBed([{play: 'phonecall'}]),
    rollbed: onBed([{play: 'roll'}]),
    sing: [{walk: S.mirror}, {face: 3 * Math.PI / 4}, {play: 'singalong'}],
    dance: [{walk: S.rug}, {face: 0}, {play: 'twerk'}],
    read: [{walk: [sx, S.bed[1] - 0.45]}, {face: -Math.PI / 2}, {move: [S.bed[0], S.bed[1] - 0.45], t: 1.6, motion: 'still', fy: top, at: 'onbed'}, {face: 0}, {play: 'readbed'}],
    sleep: onBed([{face: -Math.PI / 2}, {play: 'sleepside'}]),
    jump: [{walk: [sx, sz]}, {face: -Math.PI / 2}, {move: [S.bed[0], S.bed[1] + 0.2], t: 1.4, motion: 'still', fy: top, at: 'onbed'}, {face: 0}, {play: 'bedjump'}],
    make: [{walk: [sx + 0.05, sz - 0.3]}, {face: -Math.PI / 2}, {play: 'makebed', t: 12}, {play: 'idle'}],
    wardrobe: [{walk: S.wardrobe}, {face: -Math.PI / 2}, {fn: () => { BED.doorGoal = 1; ACT.at = 'wardrobe'; }}, {play: 'wardrobe', t: 5.2},
      {fn: () => { BED.doorGoal = 0; ACT.at = null; }}, {play: 'idle', t: 0.5},
      {walk: S.mirror}, {face: 3 * Math.PI / 4}, {play: 'fitcheck'}],
    curtains: [{walk: S.win}, {face: -Math.PI / 2}, {fn: () => { BED.curtGoal = BED.curtGoal > 0.5 ? 0 : 1; BED.curtMove = time + 2.6; }}, {play: 'curtains', t: 3}, {play: 'window'}],
    lamps: [{walk: S.lampR}, {face: Math.PI}, {play: 'lampswitch', t: 0.8}, {fn: () => { BED.lampOn = !BED.lampOn; SFX.click?.(); }}, {play: 'lampswitch', t: 0.9}, {play: 'idle'}],
    lampsoff: [{walk: S.lampR}, {face: Math.PI}, {play: 'lampswitch', t: 0.8}, {fn: () => { BED.lampOn = false; SFX.click?.(); }}, {play: 'lampswitch', t: 0.9}, {play: 'idle'}],
    lounge: [{walk: [S.sofa[0] - 0.6, S.sofa[1] + 0.3]}, {face: -Math.PI / 2}, {move: [S.sofa[0] + 0.05, S.sofa[1] + 0.25], t: 1.6, motion: 'sofalounge', fy: 0.46, at: 'onsofa'}, {play: 'sofalounge'}]};
  // she lies along the whole sofa, so her friend goes; sitting on it, she takes the other cushion
  if (name === 'lounge' && GUEST.scene === 'bed') removeGuest();
  if (name === 'sofa' && GUEST.scene === 'bed' && GUEST.C?.idle === 'guestsit') P.sofa = P.kiss.slice(2, -2).concat({play: 'sit'});
  if (!P[name]) return;
  ACT.q = (P[name].stay ? [] : q).concat(P[name]); ACT.cur = null;
}
function initBed() {
  $('bedtog')?.addEventListener('change', e => setBed(e.target.checked));
  $('bedacts')?.addEventListener('click', e => { const b = e.target.closest('[data-bed]'); if (b) bedGo(b.dataset.bed); });
  $('suitetog')?.addEventListener('change', e => setSuite(e.target.checked));
  // anything picked by hand ends a routine that is running
  for (const id of ['bedacts', 'washacts']) $(id)?.addEventListener('click', e => { if (e.target.closest('[data-bed], [data-act]') && !e.target.closest('[data-bed=rnight], [data-bed=rmorning]')) ROUT.list = null; }, true);
  if (localStorage.getItem('bc_bed') === '1') setBed(true);
}

// ---------------- club ----------------
// A night club, built from code: a glossy dark floor, a round stage with an LED rim and the chrome dance pole, a
// glittering curtain behind it, a lit dance floor, a bar with backlit bottle shelves and stools, velvet booths, a
// mirror ball and a neon sign. Its own lighting: moving coloured spots with beams in the haze, a follow spot on
// her, and a dark, neon-tinted environment for the reflections. Light modes: show, lounge, spotlight, neon.
const CLUB = {on: false, built: false, grp: null, env: null, envOld: null, mode: 'show', exp: 1, spots: null, movers: [], beams: [], tiles: null, ball: null, sparks: null, follow: null, rim: [], curtain: null, neon: null, keep: null};
const STAGE_H = 0.24;
// safe from code that runs before this section has been set up
function clubOn() { try { return CLUB.on; } catch { return false; } }
function beamTex() {
  return cvTex(64, 256, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.5, 'rgba(255,255,255,0.28)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const s = x.createLinearGradient(0, 0, w, 0); s.addColorStop(0, 'rgba(0,0,0,1)'); s.addColorStop(0.5, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(0,0,0,1)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = s; x.fillRect(0, 0, w, h); }, 1, 1, false);
}
function buildClub() {
  const g = new THREE.Group(); CLUB.grp = g; CLUB.built = true; scene.add(g); g.visible = false;
  const Wd = 10, D = 8, H = 3.6, x0 = -5, x1 = 5, z0 = -4, z1 = 4;
  const M = (geo, mat, x, y, z, sh = true, p = g) => wMesh(geo, mat, x, y, z, p, sh);
  const RB = (w, h, d, r, mat, x, y, z, p = g) => M(new RoundedBoxGeometry(w, h, d, 4, r), mat, x, y, z, true, p);
  const chrome = new THREE.MeshStandardMaterial({color: '#f4f4f6', metalness: 1, roughness: 0.08, envMapIntensity: 1.6});
  const blackMetal = new THREE.MeshStandardMaterial({color: '#18181c', metalness: 0.85, roughness: 0.35});
  // floor: big dark polished tiles that catch the coloured light
  const floorT = cvTex(1024, 1024, (x, w, h) => { x.fillStyle = '#0d0c10'; x.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const t = 12 + bRnd() * 7; x.fillStyle = `rgb(${t},${t - 1},${t + 3})`; x.fillRect(i * 256 + 2, j * 256 + 2, 252, 252); } }, 5, 4);
  const fl = M(new THREE.PlaneGeometry(Wd, D), new THREE.MeshPhysicalMaterial({map: floorT, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08, metalness: 0.2}), 0, 0, 0, false); fl.rotation.x = -Math.PI / 2;
  // walls: charcoal acoustic panels, a brick wall behind the bar; single-sided so the camera can look in from outside
  const panelT = cvTex(512, 512, (x, w, h) => { x.fillStyle = '#16131b'; x.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) { x.fillStyle = i % 2 ? '#1b1722' : '#141119'; x.fillRect(i * 128 + 3, 0, 122, h); } }, 6, 2);
  const brickT = cvTex(1024, 512, (x, w, h) => { x.fillStyle = '#1b1210'; x.fillRect(0, 0, w, h); const bh = 32, bw = 96; for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) { const t = 0.7 + bRnd() * 0.5; x.fillStyle = `rgb(${70 * t | 0},${36 * t | 0},${28 * t | 0})`; x.fillRect(c * bw + (r % 2) * bw / 2 + 3, r * bh + 3, bw - 6, bh - 6); } }, 3, 2);
  const wall = new THREE.MeshStandardMaterial({map: panelT, roughness: 0.9}), brick = new THREE.MeshStandardMaterial({map: brickT, roughness: 0.85});
  const W_ = (w, mat, x, y, z, ry) => { const m = M(new THREE.PlaneGeometry(w, H), mat, x, y, z, false); m.rotation.y = ry; return m; };
  W_(Wd, wall, 0, H / 2, z0, 0); W_(D, wall, x0, H / 2, 0, Math.PI / 2); W_(D, brick, x1, H / 2, 0, -Math.PI / 2);
  const ceil = M(new THREE.PlaneGeometry(Wd, D), new THREE.MeshStandardMaterial({color: '#0a090c', roughness: 1}), 0, H, 0, false); ceil.rotation.x = Math.PI / 2;
  // the stage: a low round platform with an LED ring round its edge, the pole in the middle
  const [px, pz] = [POLE.x, POLE.z], SR = 1.45;
  M(new THREE.CylinderGeometry(SR, SR, STAGE_H, 64), new THREE.MeshPhysicalMaterial({color: '#0c0b0e', roughness: 0.12, clearcoat: 1, metalness: 0.3}), px, STAGE_H / 2, pz);
  CLUB.ring = M(new THREE.TorusGeometry(SR + 0.005, 0.018, 8, 96), new THREE.MeshBasicMaterial({color: '#ff3fb4'}), px, STAGE_H - 0.02, pz, false); CLUB.ring.rotation.x = Math.PI / 2;
  CLUB.ring2 = M(new THREE.TorusGeometry(SR + 0.005, 0.012, 8, 96), new THREE.MeshBasicMaterial({color: '#39d5ff'}), px, 0.03, pz, false); CLUB.ring2.rotation.x = Math.PI / 2;
  M(new THREE.CylinderGeometry(0.0225, 0.0225, H - STAGE_H, 32), chrome, px, STAGE_H + (H - STAGE_H) / 2, pz);
  M(new THREE.CylinderGeometry(0.15, 0.16, 0.014, 48), chrome, px, STAGE_H + 0.007, pz);
  M(new THREE.CylinderGeometry(0.035, 0.045, 0.05, 32), chrome, px, STAGE_H + 0.035, pz);
  M(new THREE.CylinderGeometry(0.075, 0.06, 0.045, 40), chrome, px, H - 0.0225, pz);
  // steps up to the stage at the front
  M(new THREE.BoxGeometry(1.1, STAGE_H / 2, 0.3), new THREE.MeshPhysicalMaterial({color: '#0c0b0e', roughness: 0.15, clearcoat: 1}), px, STAGE_H / 4, pz + SR + 0.08);
  // a glittering curtain of thin metallic strands behind the stage, swaying a little
  { const N = PERF.on ? 90 : 180, geo = new THREE.PlaneGeometry(0.035, H - 0.1); geo.translate(0, -(H - 0.1) / 2, 0);
    const mat = new THREE.MeshStandardMaterial({color: '#d9c2ff', metalness: 1, roughness: 0.22, side: THREE.DoubleSide, envMapIntensity: 2});
    const C = new THREE.InstancedMesh(geo, mat, N); C.userData.base = []; for (let i = 0; i < N; i++) C.userData.base.push([-2.6 + 5.2 * i / N + (bRnd() - 0.5) * 0.02, z0 + 0.12 + bRnd() * 0.1, bRnd() * TAU]);
    C.position.y = H - 0.05; g.add(C); CLUB.curtain = C; }
  // the dance floor: a grid of lit tiles in front of the stage, glass over colour
  { const nx = 7, nz = 4, s = 0.5, T = new THREE.InstancedMesh(new THREE.BoxGeometry(s - 0.03, 0.012, s - 0.03), new THREE.MeshBasicMaterial({color: '#ffffff'}), nx * nz); T.userData.n = [nx, nz];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { _fm.compose(_fv.set((i - (nx - 1) / 2) * s, 0.006, 0.7 + j * s), _fq2.identity(), _fs.set(1, 1, 1)); T.setMatrixAt(i * nz + j, _fm); T.setColorAt(i * nz + j, new THREE.Color('#000000')); }
    g.add(T); CLUB.tiles = T; }
  // the bar: a long counter with a wood top and an underglow, stools in front, backlit shelves of bottles behind
  { const bx = 4.0, bz0 = -2.6, bz1 = 2.6, L = bz1 - bz0, wood = new THREE.MeshPhysicalMaterial({color: '#3a2216', roughness: 0.35, clearcoat: 0.8});
    RB(0.55, 1.02, L, 0.02, new THREE.MeshStandardMaterial({color: '#141216', roughness: 0.5, metalness: 0.4}), bx, 0.51, 0);
    RB(0.7, 0.06, L + 0.1, 0.02, wood, bx - 0.05, 1.05, 0);
    CLUB.under = M(new THREE.BoxGeometry(0.02, 0.02, L), new THREE.MeshBasicMaterial({color: '#ffb35c'}), bx - 0.29, 0.98, 0, false);
    M(new THREE.CylinderGeometry(0.015, 0.015, L, 12), chrome, bx - 0.36, 0.22, 0).rotation.x = Math.PI / 2;
    const shelfM = new THREE.MeshStandardMaterial({color: '#0f0d10', roughness: 0.4, metalness: 0.5});
    const glow = new THREE.MeshBasicMaterial({color: '#9a6a34'});
    for (const y of [1.3, 1.75, 2.2]) { M(new THREE.BoxGeometry(0.35, 0.03, L), shelfM, x1 - 0.2, y, 0); M(new THREE.PlaneGeometry(L, 0.4), glow, x1 - 0.02, y + 0.2, 0, false).rotation.y = -Math.PI / 2; }
    const bot = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.045, 0.3, 14), new THREE.MeshPhysicalMaterial({roughness: 0.05, metalness: 0, transparent: true, opacity: 0.82, clearcoat: 1}), 66);
    const cols = ['#2c6b3a', '#7a3a12', '#d8d0b8', '#3a1f5a', '#8a1a22', '#c89a3a']; let n = 0;
    for (const y of [1.3, 1.75, 2.2]) for (let i = 0; i < 22; i++) { const h = 0.85 + bRnd() * 0.4; _fm.compose(_fv.set(x1 - 0.22 + (bRnd() - 0.5) * 0.08, y + 0.015 + 0.15 * h, bz0 + 0.15 + i * (L - 0.3) / 21), _fq2.identity(), _fs.set(1, h, 1)); bot.setMatrixAt(n, _fm); bot.setColorAt(n++, new THREE.Color(cols[(bRnd() * cols.length) | 0])); }
    g.add(bot);
    CLUB.barL = new THREE.PointLight('#ffb35c', 3, 5, 1.6); CLUB.barL.position.set(x1 - 0.6, 1.9, 0); g.add(CLUB.barL);
    const seat = new THREE.MeshPhysicalMaterial({color: '#5a0f22', roughness: 0.55, sheen: 1, sheenColor: '#ff7aa0'});
    CLUB.stools = [];
    for (let i = 0; i < 5; i++) { const z = -1.6 + i * 0.8, sx = bx - 0.62; M(new THREE.CylinderGeometry(0.2, 0.18, 0.08, 32), seat, sx, 0.74, z); M(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 16), chrome, sx, 0.36, z); M(new THREE.CylinderGeometry(0.2, 0.22, 0.02, 32), chrome, sx, 0.01, z);
      M(new THREE.TorusGeometry(0.15, 0.008, 6, 32), chrome, sx, 0.3, z).rotation.x = Math.PI / 2; CLUB.stools.push([sx, z]); } }
  // velvet booths along the left wall, each round a little table with a candle
  { const velv = new THREE.MeshPhysicalMaterial({color: '#3a0d4a', roughness: 0.75, sheen: 1, sheenColor: '#c27aff', sheenRoughness: 0.4});
    CLUB.booths = [];
    for (const z of [-0.9, 1.9]) { RB(0.7, 0.42, 2.0, 0.08, velv, x0 + 0.5, 0.21, z); RB(0.18, 0.9, 2.0, 0.08, velv, x0 + 0.14, 0.55, z);
      const tb = M(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 40), new THREE.MeshPhysicalMaterial({color: '#0a0a0c', roughness: 0.1, clearcoat: 1}), x0 + 1.62, 0.55, z); M(new THREE.CylinderGeometry(0.03, 0.03, 0.54, 12), chrome, x0 + 1.62, 0.27, z);
      M(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 16), new THREE.MeshStandardMaterial({color: '#ff9a3a', emissive: '#ff8a2a', emissiveIntensity: 2}), x0 + 1.62, 0.6, z, false);
      const cl = new THREE.PointLight('#ff9a4a', 0.6, 2.2, 2); cl.position.set(x0 + 1.62, 0.72, z); g.add(cl); CLUB.booths.push([x0 + 0.5, z]); void tb; } }
  // a neon sign on the back wall
  { const t = cvTex(1024, 256, (x, w, h) => { x.clearRect(0, 0, w, h); x.font = 'italic 600 150px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.shadowColor = '#ff4fd0'; x.shadowBlur = 40; x.strokeStyle = '#ffb8f0'; x.lineWidth = 7; x.strokeText('Velvet', w / 2, h / 2); x.shadowBlur = 12; x.strokeStyle = '#fff0fb'; x.lineWidth = 3; x.strokeText('Velvet', w / 2, h / 2); }, 1, 1);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    CLUB.neon = M(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false}), -3.4, 2.6, z0 + 0.03, false);
    CLUB.neonL = new THREE.PointLight('#ff4fd0', 1.6, 4, 1.8); CLUB.neonL.position.set(-3.4, 2.5, z0 + 0.5); g.add(CLUB.neonL); }
  // a lighting truss over the stage with four moving heads; each throws a coloured spot and a beam through the haze
  { const tr = 1.9, ty = H - 0.35, bar = new THREE.CylinderGeometry(0.03, 0.03, 2 * tr, 10);
    for (const [x, z, ry] of [[px, pz - tr + 0.4, Math.PI / 2], [px, pz + tr - 0.4, Math.PI / 2], [px - tr, pz, 0], [px + tr, pz, 0]]) { const b = M(bar, blackMetal, x, ty, z, false); b.rotation.set(ry ? 0 : Math.PI / 2, 0, ry ? Math.PI / 2 : 0); }
    const bt = beamTex(), nM = PERF.on ? 2 : 4;
    for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + Math.PI / 4, hx = px + Math.cos(a) * tr * 0.95, hz = pz + Math.sin(a) * tr * 0.95;
      const head = M(new THREE.CylinderGeometry(0.09, 0.12, 0.2, 16), blackMetal, hx, ty - 0.14, hz, false);
      const sp = new THREE.SpotLight('#ffffff', 0, 12, 0.32, 0.55, 1.3); sp.position.set(hx, ty - 0.2, hz); g.add(sp); g.add(sp.target); sp.visible = i < nM;
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.95, 1, 24, 1, true), new THREE.MeshBasicMaterial({map: bt, color: '#ffffff', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false}));
      cone.geometry.translate(0, -0.5, 0); g.add(cone); cone.visible = i < nM;
      CLUB.movers.push({sp, cone, head, a, hx, hz, y: ty - 0.2}); } }
  // three podiums with poles for the dancers, each with an LED ring and a light of its own from above
  CLUB.crewL = [];
  for (const [i, P0] of CREW_POLES.entries()) {
    M(new THREE.CylinderGeometry(0.5, 0.52, CREW_H, 48), new THREE.MeshPhysicalMaterial({color: '#0c0b0e', roughness: 0.15, clearcoat: 1, metalness: 0.3}), P0.x, CREW_H / 2, P0.z);
    const rg = M(new THREE.TorusGeometry(0.505, 0.014, 8, 64), new THREE.MeshBasicMaterial({color: ['#ff3fb4', '#39d5ff', '#ffb35c'][i]}), P0.x, CREW_H - 0.02, P0.z, false); rg.rotation.x = Math.PI / 2;
    M(new THREE.CylinderGeometry(0.0225, 0.0225, H - CREW_H, 32), chrome, P0.x, CREW_H + (H - CREW_H) / 2, P0.z);
    M(new THREE.CylinderGeometry(0.13, 0.14, 0.012, 40), chrome, P0.x, CREW_H + 0.006, P0.z);
    M(new THREE.CylinderGeometry(0.07, 0.055, 0.04, 32), chrome, P0.x, H - 0.02, P0.z);
    const sl = new THREE.SpotLight(['#ffb3dc', '#9fd8ff', '#ffd6a0'][i], 9, 6, 0.42, 0.6, 1.6); sl.position.set(P0.x + (i === 2 ? 0.7 : 0), H - 0.05, P0.z + (i === 2 ? -0.6 : 0.9)); sl.target.position.set(P0.x, 1.0, P0.z); g.add(sl, sl.target); CLUB.crewL.push(sl);
  }
  // a DJ booth beside the stage: a desk with an LED front, two decks with spinning platters, a mixer and a laptop
  { const dx = -2.6, dz = -2.75, desk = new THREE.MeshStandardMaterial({color: '#121116', roughness: 0.4, metalness: 0.5});
    RB(1.4, 1.0, 0.6, 0.03, desk, dx, 0.5, dz);
    CLUB.djled = M(new THREE.PlaneGeometry(1.32, 0.08), new THREE.MeshBasicMaterial({color: '#39d5ff'}), dx, 0.82, dz + 0.305, false);
    M(new THREE.PlaneGeometry(1.32, 0.04), new THREE.MeshBasicMaterial({color: '#ff3fb4'}), dx, 0.18, dz + 0.305, false);
    CLUB.plat = [];
    for (const s of [-1, 1]) { M(new THREE.BoxGeometry(0.42, 0.04, 0.34), blackMetal, dx + s * 0.42, 1.02, dz); const pl = M(new THREE.CylinderGeometry(0.14, 0.14, 0.012, 40), new THREE.MeshStandardMaterial({color: '#202024', roughness: 0.3, metalness: 0.6, map: cvTex(128, 128, (x, w, h) => { x.fillStyle = '#18181c'; x.fillRect(0, 0, w, h); x.fillStyle = '#ff3fb4'; x.beginPath(); x.arc(w / 2, h / 2, 18, 0, TAU); x.fill(); x.fillStyle = '#f4f4f6'; x.fillRect(w / 2 - 3, 4, 6, 26); })}), dx + s * 0.42, 1.05, dz, false); CLUB.plat.push(pl); }
    M(new THREE.BoxGeometry(0.3, 0.05, 0.32), blackMetal, dx, 1.025, dz);
    for (let i = 0; i < 4; i++) M(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 10), new THREE.MeshStandardMaterial({color: '#e8e8ea', metalness: 0.8, roughness: 0.3}), dx - 0.09 + i * 0.06, 1.06, dz - 0.06, false);
    const lap = M(new THREE.BoxGeometry(0.32, 0.012, 0.22), new THREE.MeshStandardMaterial({color: '#c9c9cf', metalness: 0.9, roughness: 0.3}), dx + 0.95, 1.01, dz + 0.0, false); void lap;
    const scr = M(new THREE.PlaneGeometry(0.31, 0.2), new THREE.MeshBasicMaterial({color: '#4a6aff'}), dx + 0.95, 1.11, dz - 0.11, false); scr.rotation.x = -0.25;
    CLUB.spots_dj = [dx, dz - 0.62]; }
  // speakers flown either side of the stage front, hung on chains
  { const grille = cvTex(128, 128, (x, w, h) => { x.fillStyle = '#0b0b0d'; x.fillRect(0, 0, w, h); x.fillStyle = '#1c1c20'; for (let i = 0; i < w; i += 6) for (let j = 0; j < h; j += 6) x.fillRect(i + 1, j + 1, 3, 3); }, 2, 1);
    const cab = new THREE.MeshStandardMaterial({color: '#141416', roughness: 0.6, metalness: 0.3}), fr = new THREE.MeshStandardMaterial({map: grille, roughness: 0.9});
    for (const sx of [-2.05, 2.05]) { for (let k = 0; k < 4; k++) { const y = 3.05 - k * 0.22, sp = RB(0.62, 0.2, 0.4, 0.015, cab, sx, y, -0.2); sp.rotation.x = 0.05 + k * 0.06; const f = M(new THREE.PlaneGeometry(0.58, 0.17), fr, 0, 0, 0.201, false, sp); void f; }
      M(new THREE.CylinderGeometry(0.006, 0.006, H - 3.15, 6), blackMetal, sx, (H + 3.15) / 2, -0.2, false); } }
  // a laser bar high on the back wall fanning thin beams over the room
  { CLUB.lasers = []; M(new THREE.BoxGeometry(0.5, 0.12, 0.2), blackMetal, 0, 3.35, z0 + 0.12, false);
    const lg = new THREE.CylinderGeometry(0.0035, 0.0035, 1, 5, 1, true); lg.translate(0, 0.5, 0);
    for (let i = 0; i < 8; i++) { const m = M(lg, new THREE.MeshBasicMaterial({color: i % 2 ? '#40ff6a' : '#ff2a4a', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, fog: false}), (i - 3.5) * 0.05, 3.33, z0 + 0.22, false); CLUB.lasers.push(m); } }
  // LED strips round the edge of the ceiling, the colour drifting with the music
  { const lm = new THREE.MeshBasicMaterial({color: '#ff3fb4'}); CLUB.ceilLED = lm;
    for (const [w, d, x, z] of [[Wd - 0.1, 0.03, 0, z0 + 0.05], [Wd - 0.1, 0.03, 0, z1 - 0.05], [0.03, D - 0.1, x0 + 0.05, 0], [0.03, D - 0.1, x1 - 0.05, 0]]) M(new THREE.BoxGeometry(w, 0.03, d), lm, x, H - 0.03, z, false); }
  // a video wall on the back wall: an animated equaliser and colour wash
  { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
    M(new THREE.BoxGeometry(2.1, 1.2, 0.06), blackMetal, 3.2, 2.45, z0 + 0.04, false);
    M(new THREE.PlaneGeometry(2.0, 1.1), new THREE.MeshBasicMaterial({map: tx, toneMapped: false}), 3.2, 2.45, z0 + 0.075, false); CLUB.vw = {cv, ctx: cv.getContext('2d'), tx, t: 0}; }
  // the bar: pendant lamps over the counter, beer taps, cocktail glasses, an ice bucket with a bottle
  { const bx = 4.0, shade = new THREE.MeshStandardMaterial({color: '#1a1418', metalness: 0.7, roughness: 0.35, side: THREE.DoubleSide}), bulb = new THREE.MeshStandardMaterial({color: '#ffd08a', emissive: '#ffb860', emissiveIntensity: 3});
    for (const z of [-1.7, 0, 1.7]) { M(new THREE.CylinderGeometry(0.004, 0.004, H - 2.35, 6), blackMetal, bx - 0.05, (H + 2.35) / 2, z, false); M(new THREE.ConeGeometry(0.16, 0.18, 24, 1, true), shade, bx - 0.05, 2.28, z, false); M(new THREE.SphereGeometry(0.045, 12, 8), bulb, bx - 0.05, 2.22, z, false); }
    for (let i = 0; i < 3; i++) { const z = -0.25 + i * 0.25; M(new THREE.CylinderGeometry(0.02, 0.02, 0.32, 12), chrome, bx + 0.12, 1.24, z); M(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 8), new THREE.MeshStandardMaterial({color: ['#d4af37', '#1a1a1a', '#8a1a22'][i]}), bx + 0.12, 1.46, z); }
    const gl = propMesh('glass'); for (const [x, z, r] of [[3.82, -1.3, 0], [3.86, -0.9, 1], [3.8, 0.7, 2], [3.84, 1.2, 0.5], [3.88, 2.0, 1.5]]) { const c = gl.clone(); c.position.set(x, 1.08, z); c.rotation.y = r; g.add(c); }
    const bucket = new THREE.MeshStandardMaterial({color: '#dcdce2', metalness: 1, roughness: 0.15}), bottle = new THREE.MeshPhysicalMaterial({color: '#0f3a1c', roughness: 0.1, clearcoat: 1}), foil = new THREE.MeshStandardMaterial({color: '#d4af37', metalness: 1, roughness: 0.3});
    const champ = (x, y, z) => { M(new THREE.CylinderGeometry(0.1, 0.08, 0.2, 24, 1, true), bucket, x, y + 0.1, z); M(new THREE.CylinderGeometry(0.08, 0.08, 0.01, 24), new THREE.MeshPhysicalMaterial({color: '#e8f4ff', roughness: 0.05, transmission: 0.3, transparent: true, opacity: 0.8}), x, y + 0.16, z, false);
      const b = M(new THREE.CylinderGeometry(0.035, 0.038, 0.26, 16), bottle, x + 0.02, y + 0.22, z); b.rotation.z = -0.25; const n = M(new THREE.CylinderGeometry(0.014, 0.03, 0.1, 12), foil, 0, 0.17, 0, false, b); void n; };
    champ(3.86, 1.08, -0.5); CLUB.champ = champ;
    // the booth tables get a bottle on ice and two glasses each
    for (const z of [-0.9, 1.9]) { champ(x0 + 1.55, 0.565, z - 0.1); for (const dz of [0.1, 0.2]) { const c = gl.clone(); c.position.set(x0 + 1.72 - dz * 0.4, 0.565, z + dz); g.add(c); } } }
  // signs: VIP in neon over the booths, a green exit sign by the door
  { const sign = (txt, font, col, glow, w, h) => { const t = cvTex(512, 128, (x, cw, ch) => { x.clearRect(0, 0, cw, ch); x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = glow; x.shadowBlur = 24; x.fillStyle = col; x.fillText(txt, cw / 2, ch / 2); x.shadowBlur = 0; x.fillText(txt, cw / 2, ch / 2); }, 1, 1); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      return new THREE.MeshBasicMaterial({map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false}); };
    const v = M(new THREE.PlaneGeometry(1.4, 0.35), sign('VIP', '700 96px Georgia, serif', '#ffd6a0', '#ffb35c'), x0 + 0.03, 2.35, 0.5, false); v.rotation.y = Math.PI / 2; CLUB.vip = v;
    const ex = M(new THREE.PlaneGeometry(0.5, 0.13), sign('EXIT', '700 90px Arial, sans-serif', '#4dff7a', '#20c050'), x0 + 0.03, 2.4, z1 - 0.6, false); ex.rotation.y = Math.PI / 2; }
  // a low haze rolling round the stage and the dance floor, catching the light
  { const N = PERF.on ? 30 : 60, pos = new Float32Array(N * 3), soft = cvTex(64, 64, (x, w, h) => { const gr = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, w, h); }, 1, 1);
    soft.wrapS = soft.wrapT = THREE.ClampToEdgeWrapping; const ph = [];
    for (let i = 0; i < N; i++) { const a = bRnd() * TAU, r = 0.6 + bRnd() * 2.6; ph.push([a, r, bRnd() * TAU]); pos[3 * i] = POLE.x + Math.cos(a) * r; pos[3 * i + 1] = 0.1 + bRnd() * 0.35; pos[3 * i + 2] = POLE.z + 1 + Math.sin(a) * r; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const hz = new THREE.Points(geo, new THREE.PointsMaterial({map: soft, size: 1.6, sizeAttenuation: true, color: '#8a78b0', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, fog: false}));
    hz.frustumCulled = false; hz.userData.ph = ph; g.add(hz); CLUB.haze = hz; }
  // the follow spot on her, from the front of the ceiling; it is the one that casts her shadow
  { const f = new THREE.SpotLight('#fff1e2', 0, 14, 0.2, 0.7, 1.1); f.position.set(0.6, H - 0.1, 3.4); f.castShadow = true; f.shadow.mapSize.set(PERF.on ? 512 : 1024, PERF.on ? 512 : 1024); f.shadow.bias = -0.0004; f.shadow.normalBias = 0.02; f.shadow.camera.near = 0.5; f.shadow.camera.far = 12;
    g.add(f); g.add(f.target); CLUB.follow = f; }
  // the mirror ball over the stage, and the dots of light it scatters round the room
  { const ball = M(new THREE.IcosahedronGeometry(0.22, 3), new THREE.MeshStandardMaterial({color: '#ffffff', metalness: 1, roughness: 0.05, flatShading: true, envMapIntensity: 2.2}), px + 0.9, H - 0.55, pz + 1.2, false);
    M(new THREE.CylinderGeometry(0.005, 0.005, 0.33, 6), blackMetal, px + 0.9, H - 0.165, pz + 1.2, false); CLUB.ball = ball;
    const N = PERF.on ? 70 : 140, sp = new THREE.InstancedMesh(new THREE.CircleGeometry(0.03, 10), new THREE.MeshBasicMaterial({color: '#ffffff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false}), N);
    sp.userData.d = []; for (let i = 0; i < N; i++) { const y = -0.15 - bRnd() * 0.75, r = Math.sqrt(1 - y * y), a = bRnd() * TAU; sp.userData.d.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
    sp.frustumCulled = false; g.add(sp); CLUB.sparks = sp; }
  // the environment the chrome, the floor and her skin reflect: a dark room with neon strips and warm bar light
  { const es = new THREE.Scene(); es.background = new THREE.Color('#050307');
    const box = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 8), new THREE.MeshBasicMaterial({color: '#0b0810', side: THREE.BackSide})); box.position.y = 2; es.add(box);
    const strip = (c, x, y, z, w, h, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({color: c})); m.position.set(x, y, z); es.add(m); };
    strip('#ff3fb4', -4.9, 2.6, -1, 0.05, 0.12, 5); strip('#39d5ff', 0, 3.4, -3.9, 6, 0.1, 0.05); strip('#ffb35c', 4.9, 1.8, 0, 0.05, 1.2, 5); strip('#c27aff', 0, 3.9, 0, 2, 0.05, 2); strip('#ffffff', 0.6, 3.9, 3.4, 0.4, 0.05, 0.4);
    CLUB.env = pm.fromScene(es, 0.03).texture; }
  CLUB.spots = {stage: [px, pz + SR + 0.45], onstage: [px, pz + 0.55], floor: [0, 1.45], bar: CLUB.stools, booths: CLUB.booths, dj: CLUB.spots_dj};
}
// how each light mode sets the room: the moving heads (colours and how they sweep), the follow spot, the floor
const CLUBMODES = {
  show: {follow: 12, mover: 34, sweep: 1, beam: 0.17, tiles: 1, ball: 1, key: 0.18, rim: 1.1, amb: 0.16, kc: '#ff6fd0', rc: '#39d5ff', fc: '#4a2a7a', exp: 1.05, neon: 1},
  lounge: {follow: 9, mover: 14, sweep: 0.15, beam: 0.08, tiles: 0.35, ball: 0.4, key: 0.35, rim: 0.7, amb: 0.22, kc: '#ffb070', rc: '#ff8a4a', fc: '#5a3420', exp: 1.0, neon: 0.8, warm: true},
  spot: {follow: 20, mover: 0, sweep: 0, beam: 0, tiles: 0, ball: 0.15, key: 0.05, rim: 0.35, amb: 0.04, kc: '#ffffff', rc: '#8fa3ff', fc: '#1a1a2a', exp: 1.0, neon: 0.35},
  neon: {follow: 7, mover: 30, sweep: 0.3, beam: 0.2, tiles: 0.8, ball: 0.6, key: 0.2, rim: 1.5, amb: 0.12, kc: '#ff3fb4', rc: '#39d5ff', fc: '#3a1a6a', exp: 1.05, neon: 1.2, duo: true}};
const _cc = new THREE.Color(), _cv = new THREE.Vector3(), _cv2 = new THREE.Vector3(), _cy = new THREE.Vector3(0, 1, 0);
function clubLights() {
  // the studio lights are turned right down and coloured for the room; the room's own lights do the work
  const md = CLUBMODES[CLUB.mode];
  key.color.set(md.kc); key.intensity = md.key; key.castShadow = false;
  rim.color.set(md.rc); rim.intensity = md.rim; fill.color.set(md.fc); fill.intensity = md.amb;
  renderer.toneMappingExposure = md.exp * CLUB.exp;
  if (typeof STU !== 'undefined') STU.fillBase = fill.intensity;
}
function setClub(on) {
  if (on && poolOn()) setPool(false);
  if (on && BED.on) setBed(false);
  if (on && !CLUB.built) buildClub();
  if (!on && (ACT.cur || ACT.at || ACT.q.length)) actCancel();
  if (!on && GUEST.scene === 'club') removeGuest();
  ROOT.x = 0; ROOT.z = on ? 1.6 : 0; ACT.yaw = 0;
  CLUB.on = on; if (CLUB.grp) CLUB.grp.visible = on; localStorage.setItem('bc_club', on ? '1' : '0');
  document.querySelectorAll('.clubonly').forEach(e => e.hidden = !on);
  if (on) { CLUB.envOld ??= scene.environment; scene.environment = CLUB.env; clubLights(); applyTheme(); controls.target.set(0, 1.1, -0.6); camera.position.set(1.6, 1.75, 4.6); controls.update(); }
  else { if (CLUB.envOld && !WASH.on) scene.environment = CLUB.envOld; applyLight(false); }
  if ($('clubtog')) $('clubtog').checked = on;
}
function stepClub(dt) {
  if (!CLUB.on || !CLUB.built) return;
  const md = CLUBMODES[CLUB.mode], u = SK ? SK.pelvis.u : 1, beat = 0.5 + 0.5 * Math.sin(time * TAU * 2.05), slow = time * 0.35;
  const her = SK ? _cv.copy(bonesObj.chest.getWorldPosition(_cv)) : _cv.set(ROOT.x, 1.2, ROOT.z);
  // the follow spot keeps her lit wherever she goes, and the hair is lit from it
  const F = CLUB.follow; F.intensity = md.follow; F.target.position.lerp(her, Math.min(1, dt * 4)); F.color.set(md.warm ? '#ffd6a8' : '#fff1e2');
  _cv2.copy(F.position).sub(her).normalize(); hairU.uL.value.copy(_cv2); hairU.uKc.value.copy(F.color).multiplyScalar(0.5 + md.follow / 20);
  // the moving heads: each sweeps the stage and the floor, its colour turning through the hues (or a fixed pair)
  CLUB.movers.forEach((m, i) => {
    if (!m.sp.visible) return;
    const ph = slow * (0.8 + 0.25 * i) + i * 1.7, sw = md.sweep;
    const tx = POLE.x + Math.sin(ph) * 2.2 * sw + (1 - sw) * (i % 2 ? 0.5 : -0.5), tz = POLE.z + 1.2 + Math.cos(ph * 1.3) * 1.6 * sw;
    m.sp.target.position.set(tx, 0, tz);
    if (md.duo) _cc.set(i % 2 ? '#39d5ff' : '#ff3fb4'); else if (md.warm) _cc.setHSL(0.07 + 0.03 * Math.sin(ph), 0.85, 0.55); else _cc.setHSL((time * 0.05 + i * 0.25) % 1, 0.95, 0.55);
    m.sp.color.copy(_cc); m.sp.intensity = md.mover * (md.warm ? 1 : 0.75 + 0.25 * beat);
    // the beam: a soft cone from the head to where it lands
    _cv2.set(tx, 0, tz).sub(m.sp.position); const L = _cv2.length(); m.cone.position.copy(m.sp.position);
    m.cone.quaternion.setFromUnitVectors(_down, _cv2.normalize()); m.cone.scale.set(L * 0.33, L, L * 0.33);
    m.cone.material.color.copy(_cc); m.cone.material.opacity = md.beam * (0.8 + 0.2 * beat); m.cone.visible = md.beam > 0;
    m.head.lookAt(tx, 0, tz);
  });
  // the stage rings and the bar light breathe with the beat
  CLUB.ring.material.color.set(md.duo ? '#ff3fb4' : md.warm ? '#ff9a3a' : _cc.setHSL((time * 0.08) % 1, 1, 0.55).getStyle()); CLUB.ring2.material.color.set(md.duo ? '#39d5ff' : md.warm ? '#ff7a2a' : _cc.setHSL((time * 0.08 + 0.5) % 1, 1, 0.55).getStyle());
  if (CLUB.mode === 'spot') { CLUB.ring.material.color.set('#2a2a34'); CLUB.ring2.material.color.set('#1c1c24'); }
  CLUB.neon.material.opacity = Math.min(1, md.neon * (0.92 + 0.08 * Math.sin(time * 31) * Math.sin(time * 7))); CLUB.neonL.intensity = 1.6 * md.neon;
  CLUB.barL.intensity = md.warm ? 4 : 2.6;
  for (const p of CLUB.plat || []) p.rotation.y -= dt * 3.5;
  if (CLUB.djled) CLUB.djled.material.color.copy(_cc.setHSL((time * 0.1) % 1, 1, 0.3 + 0.25 * beat));
  // lasers fan and sweep in the show modes; the ceiling strips drift; the video wall plays; the haze rolls
  { const on = md.beam > 0.1 && CLUB.mode !== 'lounge';
    CLUB.lasers.forEach((m, i) => { m.visible = on; if (!on) return; const a = (i - 3.5) * 0.16 + 0.5 * Math.sin(time * 0.7 + (i % 2) * 1.4), e = 0.42 + 0.12 * Math.sin(time * 0.45 + i * 0.6);
      _cv2.set(Math.sin(a) * Math.cos(e), -Math.sin(e), Math.cos(a) * Math.cos(e)); m.quaternion.setFromUnitVectors(_cy, _cv2); m.scale.set(1, 3.3 / Math.sin(e), 1); m.material.opacity = 0.45 + 0.35 * beat; });
    CLUB.ceilLED.color.copy(md.duo ? _cc.set(Math.sin(time * 0.8) > 0 ? '#ff3fb4' : '#39d5ff') : md.warm ? _cc.set('#ff9a3a') : _cc.setHSL((time * 0.04) % 1, 1, 0.5)).multiplyScalar(CLUB.mode === 'spot' ? 0.15 : 0.55 + 0.25 * beat);
    const V = CLUB.vw; V.t += dt; if (V.t > 0.07) { V.t = 0; const x = V.ctx, w = 256, h = 128, hu = (time * 25) % 360;
      const gr = x.createLinearGradient(0, 0, w, h); gr.addColorStop(0, `hsl(${hu},90%,${md.warm ? 18 : 22}%)`); gr.addColorStop(1, `hsl(${(hu + 120) % 360},90%,14%)`); x.fillStyle = gr; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 24; i++) { const v = 0.15 + 0.85 * Math.abs(Math.sin(time * (2.1 + i * 0.13) + i * 1.7)) * (0.6 + 0.4 * beat); x.fillStyle = `hsl(${(hu + i * 9) % 360},100%,60%)`; x.fillRect(8 + i * 10, h - 10 - v * (h - 30), 7, v * (h - 30)); }
      x.fillStyle = 'rgba(255,255,255,0.85)'; x.font = 'italic 600 22px Georgia, serif'; x.textAlign = 'center'; x.fillText('Velvet', w / 2, 24); V.tx.needsUpdate = true; }
    const hz = CLUB.haze, hp = hz.geometry.attributes.position, ph = hz.userData.ph;
    for (let i = 0; i < ph.length; i++) { const [a, r, q] = ph[i], aa = a + time * 0.03 * (1 + (i % 3) * 0.3); hp.array[3 * i] = POLE.x + Math.cos(aa) * r; hp.array[3 * i + 2] = POLE.z + 1 + Math.sin(aa) * r * 0.8; hp.array[3 * i + 1] = 0.15 + 0.12 * Math.sin(time * 0.3 + q); }
    hp.needsUpdate = true; hz.material.color.copy(_cc.setHSL(md.warm ? 0.07 : (time * 0.05) % 1, 0.5, 0.45)); hz.material.opacity = CLUB.mode === 'spot' ? 0.03 : 0.07; }
  // the dance floor tiles: a travelling colour wave in time with the music
  const T = CLUB.tiles, [nx, nz] = T.userData.n;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const w = 0.5 + 0.5 * Math.sin(time * 3 - i * 0.9 + j * 1.3), k = md.tiles * (0.12 + 0.48 * w * w);
    if (md.duo) _cc.set((i + j) % 2 ? '#39d5ff' : '#ff3fb4'); else if (md.warm) _cc.setHSL(0.07, 0.9, 0.5); else _cc.setHSL((time * 0.06 + i * 0.07 + j * 0.11) % 1, 1, 0.5);
    T.setColorAt(i * nz + j, _cc.multiplyScalar(k));
  }
  T.instanceColor.needsUpdate = true;
  // the glitter curtain shimmers as it sways
  const C = CLUB.curtain, B = C.userData.base;
  for (let i = 0; i < B.length; i++) { const [x, z, p] = B[i]; _fm.compose(_fv.set(x, 0, z), _fq2.setFromEuler(new THREE.Euler(0.02 * Math.sin(time * 0.9 + p), 0.5 * Math.sin(time * 0.6 + p * 3), 0)), _fs.set(1, 1, 1)); C.setMatrixAt(i, _fm); }
  C.instanceMatrix.needsUpdate = true;
  // the mirror ball turns; its dots of light sweep round the walls, floor and ceiling
  const ball = CLUB.ball; ball.rotation.y += dt * 0.35; const S = CLUB.sparks, Dd = S.userData.d, a = ball.rotation.y, ca = Math.cos(a), sa = Math.sin(a), bp = ball.position;
  S.material.opacity = 0.85 * md.ball; S.visible = md.ball > 0.05;
  for (let i = 0; i < Dd.length; i++) { const [dx, dy, dz] = Dd[i], x = dx * ca - dz * sa, z = dx * sa + dz * ca;
    let t = Infinity; if (x > 1e-4) t = Math.min(t, (5 - 0.01 - bp.x) / x); if (x < -1e-4) t = Math.min(t, (-5 + 0.01 - bp.x) / x); if (z > 1e-4) t = Math.min(t, (4 - bp.z) / z); if (z < -1e-4) t = Math.min(t, (-4 + 0.01 - bp.z) / z); if (dy < -1e-4) t = Math.min(t, (0.003 - bp.y) / dy);
    _fv.set(bp.x + x * t, bp.y + dy * t, bp.z + z * t); _cv2.set(-x, -dy, -z); _fq2.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _cv2.normalize()); _fm.compose(_fv, _fq2, _fs.setScalar(0.6 + 0.6 * Math.min(1, t / 4))); S.setMatrixAt(i, _fm); }
  S.instanceMatrix.needsUpdate = true;
  clubLights();
}
// the club's actions: the pole on the stage, the dance floor, a bar stool, the booths
function clubGo(name) {
  if (!CLUB.on || !SK) return;
  if (world) exitPhysics();
  const S = CLUB.spots, q = [], [sx, sz] = S.stage, [ox, oz] = S.onstage;
  // first get down from or out of wherever she is
  if (ACT.at === 'pole' || ACT.at === 'stage') {
    const keepOn = POLEM.has(name) || name === 'poleroutine' || name === 'stagedance';
    if (ACT.at === 'pole' && POLEM.has(name)) { ACT.q = [{fn: () => playMotion(name)}]; ACT.cur = null; return; }
    if (ACT.at === 'pole' && name === 'poleroutine') { ACT.q = routineSteps(); ACT.cur = null; return; }
    if (!keepOn) q.push({fn: () => { ACT.at = 'stage'; POLE.m = null; }}, {play: 'idle', t: 0.4}, {walk: [ox, oz]}, {face: 0}, {move: [sx, sz], t: 1.0, motion: 'walk', fy: 0, at: null});
  }
  if (['barlean', 'dj', 'floor'].includes(ACT.at)) ACT.at = null;
  if (ACT.at === 'stool') q.push({move: [ACT.from[0], ACT.from[1]], t: 1.0, motion: 'idle', seat: 0, at: null});
  if (ACT.at === 'booth') q.push({move: [ACT.from[0], ACT.from[1]], t: 1.0, motion: 'idle', seat: 0, at: null});
  if (ACT.at === 'boothlie') q.push({play: 'still', t: 0.4}, {move: [ACT.from[0], ACT.from[1]], t: 1.2, motion: 'still', fy: 0, at: null});
  const onStage = ACT.at === 'stage' || ACT.at === 'pole', up = onStage ? [] : [{walk: [sx, sz]}, {face: Math.PI}, {move: [ox, oz], t: 1.0, motion: 'walk', fy: STAGE_H, at: 'stage'}];
  const toPole = m => [...up, {walk: [POLE.x, POLE.z + 0.5]}, {face: -Math.PI / 2}, {fn: () => poleStart(m)}];
  const stool = i => { const [x, z] = S.bar[i]; return [{walk: [x - 0.6, z]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [x - 0.6, z]; }}, {move: [x, z], t: 1.1, motion: 'sit', seat: 1, seatY: 0.76, at: 'stool'}, {play: 'sit'}]; };
  const booth = (i, lie) => { const [x, z] = S.booths[i]; return lie
    ? [{walk: [x + 0.9, z + 0.4]}, {face: -Math.PI / 2}, {fn: () => { ACT.from = [x + 0.9, z + 0.4]; }}, {move: [x + 0.05, z + 0.3], t: 1.5, motion: 'sofalounge', fy: 0.42, at: 'boothlie'}, {play: 'sofalounge'}]
    : [{walk: [x + 0.9, z]}, {face: Math.PI / 2}, {fn: () => { ACT.from = [x + 0.9, z]; }}, {move: [x + 0.18, z], t: 1.1, motion: 'sit', seat: 1, seatY: 0.44, at: 'booth'}, {play: 'sit'}]; };
  const dance = m => [{walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; }}, {play: m}];
  // sitting side by side with her friend in the first VIP booth, for a pair move
  const boothPair = mot => { const [x, z] = S.booths[0], m = [x + 0.18, z + 0.25]; return [...guestSteps('club', [x + 0.18, z - 0.25], Math.PI / 2, 0.44), {walk: [x + 0.9, z + 0.25]}, {face: Math.PI / 2}, {fn: () => { ACT.from = [x + 0.9, z + 0.25]; }},
    {move: m, t: 1.1, motion: 'sit', seat: 1, seatY: 0.44, at: 'booth'}, {play: 'sit', t: 0.8}, {fn: () => kissSet(GUEST.C, m, [0, 1], mot, 'booth')}, {play: mot}]; };
  // in front of one of the dancers' podiums, facing her, cheering and clapping along
  const cheerAt = () => { const P0 = choose(CREW_POLES), dx = -P0.x, dz = 0.6 - P0.z, l = Math.hypot(dx, dz) || 1, x = P0.x + dx / l * 1.35, z = P0.z + dz / l * 1.35;
    return [{walk: [x, z]}, {face: Math.atan2(P0.x - x, P0.z - z)}, {fn: () => { ACT.at = 'floor'; }}, {play: 'cheer', t: 7}, {play: 'stepclap', t: 7}, {play: 'cheer'}]; };
  const MIX = ['shuffle', 'hipsway', 'ravejump', 'slowwine', 'salsa', 'shimmy', 'droplow', 'vogue', 'bodyroll', 'stepclap', 'twerk'];
  const mix = () => { const r = []; for (let k = 0; k < 3; k++) for (const m of MIX) r.push({fn: () => playMotion(m)}, {wait: 8}); return r; };
  let P;
  if (POLEM.has(name)) P = toPole(name);
  else if (name === 'poleroutine') P = [...toPole('polewalk'), ...routineSteps()];
  else P = {
    stagedance: [...up, {walk: [ox, oz + 0.15]}, {face: 0}, {play: 'bodyroll'}],
    shuffle: dance('shuffle'), ravejump: dance('ravejump'), shimmy: dance('shimmy'), slowwine: dance('slowwine'), salsa: dance('salsa'), droplow: dance('droplow'), vogue: dance('vogue'),
    ushare: [{walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; camHug(true, 'ushare'); camSfx('ushare', [[0.8, 'say:Try this.'], [3.6, 'giggle'], [5.5, 'clink'], [5.7, 'say:Cheers, {pet}!']]); }}, {play: 'ushare'}],
    ushoulders: [{walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; camHug(true, 'ushoulders'); camSfx('ushoulders', [[1, 'giggle'], [6, "wh:Don't let go."]]); }}, {play: 'ushoulders'}],
    utug: [{walk: [S.floor[0], S.floor[1] + 1.6]}, {face: 0}, {fn: () => { camHug(true, 'utug'); camSfx('utug', [[0.5, 'say:Come on, dance with me!'], [2.2, 'laugh']]); }}, {play: 'utug', t: 3.2}, {fn: () => camHug(false)},
      {walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; camHug(true, 'uclub'); }}, {play: 'uclub'}],
    uphoto: [{walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; camHug(true, 'uphoto'); camSfx('uphoto', [[1.5, 'shutter'], [3.1, 'shutter'], [3.9, 'kiss'], [4.7, 'shutter'], [5.4, 'laugh'], [6.3, 'shutter']]); }}, {play: 'uphoto', t: 7.2}, {fn: () => camHug(false)}, {play: 'idle'}],
    uspot: [{walk: [0, 0.2]}, {face: 0}, {fn: () => { ACT.at = 'floor'; camHug(true, 'uspot'); camSfx('uspot', [[3.2, 'wh:Come here.'], [9, 'giggle']]); }}, {play: 'uspot'}],
    uclubwh: [{walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; camHug(true, 'uclubwh'); camSfx('uclubwh', [[1.2, "wh:I can't stop looking at you, {pet}."], [4.8, 'laugh']]); }}, {play: 'uclubwh', t: 6.2},
      {fn: () => camHug(true, 'uclub')}, {play: 'uclub'}],
    ulast: [{walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; camHug(true, 'ulast'); camSfx('ulast', [[1.5, 'wh:Last dance, {pet}.'], [6, 'heart'], [20, 'love'], [3, 'hum'], [10, 'hum'], [17, 'hum'], [24, 'sigh'], [28, 'hum'], [35, 'hum'], [42, 'hum']]); }}, {play: 'ulast'}],
    uclub: [{walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; camHug(true, 'uclub'); camSfx('uclub', [[1, 'say:Dance with me, {pet}!'], [8.3, 'giggle']]); }}, {play: 'uclub'}],
    toast: dance('toast'), selfie: dance('selfie'), twirl: dance('twirl'), cheer: dance('cheer'), dancemix: [{walk: S.floor}, {face: 0}, {fn: () => { ACT.at = 'floor'; }}, ...mix()],
    stagekiss: [...up, {walk: [ox, oz + 0.75]}, {face: 0}, {play: 'blowkiss'}],
    stagehype: [...up, {walk: [ox, oz + 0.75]}, {face: 0}, {play: 'stagehype'}],
    stagestrut: [...up, {walk: [-0.8, -1.0]}, {face: 0.3}, {play: 'pose', t: 6.4}, {walk: [0.8, -1.0]}, {face: -0.3}, {play: 'pose', t: 6.4}, {walk: [ox, oz + 0.75]}, {face: 0}, {play: 'blowkiss'}],
    mirrorball: [{walk: [0.9, 0.35]}, {face: 0}, {fn: () => { ACT.at = 'floor'; }}, {play: 'mirrorball'}],
    neonpose: [{walk: [-1.6, 0.2]}, {walk: [-1.65, -3.5]}, {walk: [-3.6, -3.5]}, {face: 0}, {fn: () => { ACT.at = 'floor'; }}, {play: 'neonpose', t: 9.6}, {play: 'selfie'}],
    fanself: [{walk: [2.9, -2.3]}, {face: -Math.PI / 2}, {move: [3.44, -2.3], t: 0.9, motion: 'idle', at: 'barlean'}, {play: 'fanself'}],
    boothsip: [...booth(1, false).slice(0, -1), {play: 'boothsip'}],
    cheerdancers: cheerAt(), 
    barlean: [{walk: [2.9, -2.3]}, {face: -Math.PI / 2}, {move: [3.44, -2.3], t: 0.9, motion: 'idle', at: 'barlean'}, {play: 'barlean'}],
    stoolsip: [...stool(1).slice(0, -1), {play: 'stoolsip'}],
    dj: [{walk: [-1.6, 0.2]}, {walk: [-1.65, -3.4]}, {walk: [S.dj[0], S.dj[1]]}, {face: 0}, {fn: () => { ACT.at = 'dj'; }}, {play: 'djdeck'}],
    twerk: dance('twerk'), bodyroll: dance('bodyroll'), hipsway: dance('hipsway'), stepclap: dance('stepclap'), singalong: dance('singalong'),
    stool: stool(2), stool2: stool(4), booth: booth(1, false), boothlie: booth(1, true),
    kiss: boothPair('sitkiss'), tickle: boothPair('tickle'), whisper: boothPair('whisper'),
    slowdance: [...guestSteps('club', [0, 1.24], 0, 0, 'idle'), {walk: [0, 1.66]}, {face: Math.PI}, {fn: () => { ACT.at = 'floor'; }}, {play: 'idle', t: 0.4}, {fn: () => kissSet(GUEST.C, [0, 1.66], null, 'slowdance', 'floor')}, {play: 'slowdance'}],
    hugselfie: [...guestSteps('club', [0.21, 1.45], 0, 0, 'idle'), {walk: [-0.21, 1.45]}, {face: 0}, {fn: () => { ACT.at = 'floor'; }}, {play: 'idle', t: 0.4}, {fn: () => kissSet(GUEST.C, [-0.21, 1.45], null, 'hugselfie', 'floor')}, {play: 'hugselfie'}],
    centre: [{walk: [0, 2.4]}, {face: 0}, {play: 'idle', t: 0.1}]}[name];
  if (!P) return;
  ACT.q = q.concat(P); ACT.cur = null;
}
function initClub() {
  $('clubtog')?.addEventListener('change', e => setClub(e.target.checked));
  $('clubacts')?.addEventListener('click', e => {
    const b = e.target.closest('[data-club]'); if (b) clubGo(b.dataset.club);
    const l = e.target.closest('[data-clublight]'); if (l) { CLUB.mode = l.dataset.clublight; for (const x of $('clubacts').querySelectorAll('[data-clublight]')) x.classList.toggle('on', x === l); }
  });
  $('clubexp')?.addEventListener('input', e => { CLUB.exp = +e.target.value; $('clubexp-o').textContent = Math.round(CLUB.exp * 100) + '%'; });
  for (const id of ['bedtog']) $(id)?.addEventListener('change', e => { if (e.target.checked && CLUB.on) setClub(false); });
  if (localStorage.getItem('bc_club') === '1' && localStorage.getItem('bc_bed') !== '1') setClub(true);
}

// ---- dancers on the side poles: random women, each built once as a snapshot of a random look (body shape, skin,
// eyes, hair, makeup; base layer off) and given a skeleton of her own. Each dances the pole routines on her own clock,
// gliding from one move to the next, her hair riding her head on a damped spring (it trails, swings and sags).
const CREW = {list: [], busy: false, on: localStorage.getItem('bc_crew') !== '0', tried: false};
const CREW_POLES = [{x: 2.25, z: -2.95, face: -0.6}, {x: -2.45, z: -0.85, face: 0.9}, {x: -3.0, z: 3.2, face: 1.45}], CREW_H = 0.42;
// the dancers' figures: one hourglass, one curvy, one plus size, each with one of the beautiful faces and her makeup done
const CREW_BODY = {
  Hourglass: {mWeight: 0.46, mMuscle: 0.55, mProp: 1, cup: 0.74, firm: 0.78, waist: -0.35, belly: -0.4, hips: 0.25, glutes: 0.45, thighs: 0.1, shape: 'neat-hourglass', shapeAmt: 0.85, sagBust: 0.12, sagGlute: 0.1, sagBelly: 0.1, thighGap: 0.55},
  Curvy: {mWeight: 0.64, mMuscle: 0.45, cup: 0.85, firm: 0.55, waist: -0.25, belly: -0.1, hips: 0.55, glutes: 0.65, thighs: 0.35, shape: 'full-hourglass', shapeAmt: 0.8, sagBust: 0.2, sagGlute: 0.15, thighGap: 0.3},
  Ideal: {mWeight: 0.5, mMuscle: 0.6, mProp: 1, cup: 0.7, firm: 0.8, waist: -0.4, belly: -0.45, hips: 0.22, glutes: 0.42, thighs: 0.0, shape: 'neat-hourglass', shapeAmt: 0.75, sagBust: 0.1, sagGlute: 0.08, thighGap: 0.6},
  'Plus size': {mWeight: 0.9, mMuscle: 0.38, cup: 0.95, firm: 0.42, waist: -0.1, belly: 0.15, hips: 0.6, glutes: 0.6, thighs: 0.5, shape: 'full-hourglass', shapeAmt: 0.6, sagBust: 0.35, sagBelly: 0.25, sagGlute: 0.2, thighGap: 0.1}};
const CREW_FACE = ['Most beautiful', 'Classic beauty', 'Model', 'Sweet beauty'], CREW_MK = ['soft', 'glam', 'cat', 'bronze', 'rose'];
function crewLook(body, face) {
  const keys = new Set([...Object.values(PRESETS), ...Object.values(CREW_BODY)].flatMap(Object.keys)), B = CREW_BODY[body];
  for (const k of keys) S.p[k] = B[k] ?? MHB.MH_P[k];
  for (const k of keys) if (typeof S.p[k] === 'number' && !['mProp'].includes(k)) S.p[k] += gauss() * 0.03;
  S.p.mHeight = 0.38 + Math.random() * 0.3;
  for (const k of FACE_KEYS()) S.p[k] = MHB.MH_P[k];
  S.p.face = 'none'; S.p.faceAmt = MHB.MH_P.faceAmt; Object.assign(S.p, FACE_PRESETS[face]);
  for (const k of FACE_KEYS()) if (typeof S.p[k] === 'number') S.p[k] = clampF(S.p[k] + gauss() * 0.05);
  S.p.faceAge = Math.max(-0.2, S.p.faceAge ?? 0);
  Object.assign(S.p, MK_LOOKS[choose(CREW_MK)]);
  S.p.browStyle = choose(['natural', 'arched', 'angled', 'lifted']); S.p.browThick = 0.9 + Math.random() * 0.25; S.p.browDark = 0.9 + Math.random() * 0.4;
  S.p.skPore = 0.4; S.p.skFrk = 0;
}
const nFrames = n => new Promise(r => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
function cloneU() {
  const o = {};
  for (const k in U) { const v = U[k].value; o[k] = {value: v && typeof v.clone === 'function' && !v.isTexture ? v.clone() : v}; }
  if (o.uSel) o.uSel.value = -1; if (o.uHitK) o.uHitK.value = 0; o.uJigL?.value.set(0, 0, 0); o.uJigR?.value.set(0, 0, 0); if (o.uPaint) o.uPaint.value = null;
  o.uTime = U.uTime; if (U.uWet) o.uWet = {value: 0}; if (o.uLaugh) o.uLaugh.value = 0; if (o.uPout) o.uPout.value = 0; if (o.uYawn) o.uYawn.value = 0;
  return o;
}
function crewHairMat(src) {
  const u = src.uniforms, m = new THREE.ShaderMaterial({
    uniforms: {...hairU, uColor: {value: u.uColor.value.clone()}, uW: {value: u.uW.value}, uShade: {value: u.uShade.value}, uMinA: {value: u.uMinA.value}},
    vertexShader: src.vertexShader.replace('vec3 p = position;', 'vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;').replace('normalize(aTan + vec3(1e-7))', 'normalize(mat3(modelMatrix) * aTan + vec3(1e-7))'),
    fragmentShader: src.fragmentShader});
  for (const k of ['alphaToCoverage', 'side', 'transparent', 'depthWrite', 'depthTest', 'blending']) m[k] = src[k];
  return m;
}
// copy the main figure, as she looks right now, onto a skeleton of its own
function crewSnapshot() {
  rig.updateMatrixWorld(true);
  const g = new THREE.Group(), list = [], bones = {}, RQc = {}, RPc = {};
  for (const n of A.BONES) { const b = new THREE.Bone(); g.add(b); bones[n] = b; list.push(b); RQc[n] = RQ[n].clone(); RPc[n] = RP[n].clone(); }
  const sk = new THREE.Skeleton(list, skel.boneInverses.map(m => m.clone()));
  const src = bodyMesh.geometry, geo = new THREE.BufferGeometry();
  for (const k in src.attributes) geo.setAttribute(k, src.attributes[k].clone());
  geo.setIndex(src.index.clone()); geo.boundingSphere = src.boundingSphere?.clone() ?? null; geo.attributes.jig?.array.fill(0);
  const Uc = cloneU(), mat = skinMat(true, Uc);
  for (const k of ['roughness', 'clearcoat', 'clearcoatRoughness', 'sheen', 'sheenRoughness', 'specularIntensity', 'envMapIntensity']) mat[k] = matSk[k];
  mat.color.copy(matSk.color); mat.sheenColor.copy(matSk.sheenColor);
  const mesh = new THREE.SkinnedMesh(geo, mat); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); mesh.bind(sk, new THREE.Matrix4());
  const mats = [mat], geos = [geo];
  const eyeM = eyeMat.clone(); eyeM.map = eyeTexture(S.p.eyes); mats.push(eyeM);
  for (const e of eyes) { const c = e.clone(true); c.traverse(x => { if (x.material === eyeMat) x.material = eyeM; }); bones.head.add(c); }
  // brows and lashes, from the world into the frame of the bone each grows from
  const inv = new THREE.Matrix4(), rot = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const s of strands) {
    const n = s.a.bone, bo = bonesObj[n]; if (!bo || !s.line.visible) continue;
    inv.copy(bo.matrixWorld).invert(); rot.setFromMatrix4(inv);
    const sg = s.line.geometry, hg = new THREE.BufferGeometry();
    for (const k in sg.attributes) hg.setAttribute(k, sg.attributes[k].clone());
    hg.setIndex(sg.index.clone());
    const P = hg.attributes.position.array, T = hg.attributes.aTan.array;
    for (let i = 0; i < P.length; i += 3) {
      v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(inv); P[i] = v.x; P[i + 1] = v.y; P[i + 2] = v.z;
      v.set(T[i], T[i + 1], T[i + 2]).applyMatrix3(rot); T[i] = v.x; T[i + 1] = v.y; T[i + 2] = v.z;
    }
    const hm = crewHairMat(s.mat), m = new THREE.Mesh(hg, hm); m.frustumCulled = false; bones[n].add(m); mats.push(hm); geos.push(hg);
  }
  // her braid: the same shell over the scalp, bound to this skeleton, and a braid of her own in her hair colour
  let braid = null;
  if (BRAID.cap && BRAID.main) {
    const sg = BRAID.cap.geometry, cg = new THREE.BufferGeometry(), cm = capMaterial(), hc = new THREE.Color(S.p.hair);
    for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) cg.setAttribute(k, geo.attributes[k]);
    for (const k of ['cw', 'cd', 'hp']) cg.setAttribute(k, sg.attributes[k].clone()); cg.setIndex(sg.index.clone()); cg.setDrawRange(0, sg.drawRange.count);
    cm.color.copy(hc);
    const cap = new THREE.SkinnedMesh(cg, cm); cap.frustumCulled = false; cap.receiveShadow = true; g.add(cap); cap.bind(sk, new THREE.Matrix4());
    braid = new Braid(bones, g, BRAID.path, BRAID.hw, hc); braid.len = braidLenM(S.p.braidLen);
    mats.push(cm, braid.mat); geos.push(cg, braid.mesh.geometry);
  }
  const D = {}, Pp = {}, D0 = {}; for (const n of A.BONES) { D[n] = new THREE.Quaternion(); Pp[n] = new THREE.Vector3(); D0[n] = new THREE.Quaternion(); }
  return {g, bones, mesh, mats, geos, RQ: RQc, RP: RPc, u: SK.pelvis.u, D, P: Pp, D0, braid, U: Uc};
}
function removeCrew() {
  for (const C of CREW.list) { C.g.parent?.remove(C.g); for (const m of C.mats) { if (m.map && m.map !== eyeMat.map) m.map.dispose?.(); m.dispose(); } for (const g of C.geos) g.dispose(); }
  CREW.list = [];
}
// build the dancers: the main figure briefly takes on each random look, then is put back as she was
async function crewLooks(n, bodies, dress, msg, look) {
  CREW.busy = true; syncCrew();
  const keep = JSON.stringify(S), ld = $('loading'), txt = ld.textContent, mot = G.motion, out = [];
  ld.textContent = msg; ld.hidden = false; rig.visible = false; if (typeof hairRoot !== 'undefined' && hairRoot) hairRoot.visible = false;
  try {
    const faces = [...CREW_FACE].sort(() => Math.random() - 0.5);
    for (let i = 0; i < n; i++) {
      const s = JSON.parse(keep); S = s;
      if (look) { look(i); dress(); }
      else { randomizeS(); crewLook(bodies[i % bodies.length], faces[i % faces.length]); dress();
        S.p.braidLen = 0.2 + Math.random() * 0.75; }
      eyeMat.map.dispose(); eyeMat.map = eyeTexture(S.p.eyes); eyeMat.needsUpdate = true;
      G.motion = 'still'; paint(); requestLive(); requestBuild();
      // let her hair fall and settle for a moment, however fast or slow the device draws
      { const t0 = time; let k = 0; while ((time - t0 < 0.9 || k < 14) && k < 90) { await nFrames(1); k++; } }
      const C = crewSnapshot(); if (look && C.U.uPaint) C.U.uPaint.value = U.uPaint.value; C.body = look ? 'copy' : bodies[i % bodies.length]; C.s = look ? 1 : 0.97 + Math.random() * 0.06; C.g.scale.setScalar(C.s); C.ht = performance.now(); out.push(C);
    }
  } catch (e) { console.error(e); showHint?.('Could not bring them in.', 2500); for (const C of out) { for (const m of C.mats) m.dispose(); for (const g of C.geos) g.dispose(); } out.length = 0; }
  S = JSON.parse(keep); eyeMat.map.dispose(); eyeMat.map = eyeTexture(S.p.eyes); eyeMat.needsUpdate = true;
  G.motion = mot; paint(); syncBodyTab(); syncStyle(); requestLive(); requestBuild();
  await nFrames(3);
  rig.visible = true; if (typeof hairRoot !== 'undefined' && hairRoot) hairRoot.visible = true;
  ld.textContent = txt; ld.hidden = true; CREW.busy = false; syncCrew();
  return out;
}
async function buildCrew() {
  if (CREW.busy || (typeof PCREW !== 'undefined' && PCREW.busy) || !bodyMesh || !CLUB.built) return;
  CREW.tried = true; removeCrew();
  const bodies = ['Hourglass', 'Curvy', 'Plus size'].sort(() => Math.random() - 0.5);
  const L = await crewLooks(CREW_POLES.length, bodies, () => { S.p.base = 'none'; S.p.top = 'none'; S.p.bottom = 'none'; }, 'Bringing her look-alike dancers in…', dupLooks(CREW_POLES.length));
  L.forEach((C, i) => {
    C.pole = CREW_POLES[i];
    C.order = [...POLEM].sort(() => Math.random() - 0.5); C.k = 0; C.m = C.order[0]; C.t0 = time - Math.random() * 3; C.prev = null; C.dur = 10 + Math.random() * 4;
    C.ang = Math.random() * TAU; C.base = null; C.r = 0.2 * C.u; C.f = 0;
    CLUB.grp.add(C.g); CREW.list.push(C);
  });
}
const _wq = new THREE.Quaternion(), _wq2 = new THREE.Quaternion(), _we = new THREE.Euler(), _wv = new THREE.Vector3(), _wl = new THREE.Quaternion();
// one sample of a move on the dancer's own clock (moves time themselves from MSTART, so it is set for her and put back)
function crewSample(k, t0) { const keep = MSTART[k]; MSTART[k] = t0; let p = null; try { p = MOTIONS[k](time); } catch (e) {} MSTART[k] = keep; return p; }
function crewRot(C, p, D) {
  const r = p?.r || {};
  for (const n of A.BONES) {
    const par = A.PARENT[n], e = r[n];
    if (e) _wq.setFromEuler(_we.set(e[0], e[1], e[2], 'YXZ')); else _wq.identity();
    if (/^f\d\d_/.test(n)) { _wq2.setFromEuler(_we.set(-(n[1] === '1' ? 0.2 : 0.55), 0, 0)); _wq.copy(C.RQ[n]).multiply(_wq2).multiply(_wq2.copy(C.RQ[n]).invert()); }
    if (!par) D[n].setFromAxisAngle(_Y, p?.yaw || 0).multiply(_wq); else D[n].copy(D[par]).multiply(_wq);
  }
}
// a dancer's (or swimmer's) body posed from a move, gliding from the last one: rotations down the chain, then
// positions; for lying and inverted moves the whole body turns about the hips. Returns how high the move lifts her.
function crewFK(C, p, q, bl) {
  const D = C.D, P = C.P, u = C.u; crewRot(C, p, D);
  let air = p.air || 0, tilt = p.tilt || 0, roll = p.roll || 0; const off = [...(p.off || [0, 0, 0])];
  if (q && bl < 1) {
    crewRot(C, q, C.D0); for (const n of A.BONES) D[n].copy(C.D0[n]).slerp(_wq.copy(D[n]), bl);
    air = (q.air || 0) + (air - (q.air || 0)) * bl; tilt = (q.tilt || 0) + (tilt - (q.tilt || 0)) * bl; roll = (q.roll || 0) + (roll - (q.roll || 0)) * bl;
    for (let k = 0; k < 3; k++) off[k] = (q.off?.[k] || 0) + (off[k] - (q.off?.[k] || 0)) * bl;
  }
  P.pelvis.copy(C.RP.pelvis).add(_wv.set(off[0] * u, off[1] * u, off[2] * u));
  for (const n of A.BONES) { const par = A.PARENT[n]; if (par) P[n].copy(C.RP[n]).sub(C.RP[par]).applyQuaternion(D[par]).add(P[par]); }
  if (Math.abs(tilt) + Math.abs(roll) > 1e-4) {
    _wl.setFromAxisAngle(_Z, roll).multiply(_wq2.setFromAxisAngle(_X, tilt)); const pc = _wv.copy(P.pelvis);
    for (const n of A.BONES) { P[n].sub(pc).applyQuaternion(_wl).add(pc); D[n].premultiply(_wl); }
  }
  return air;
}
function stepCrew(dt) {
  if (CLUB.on && CREW.on && !CREW.list.length && !CREW.busy && !CREW.tried && bodyMesh && !first && strands.length && performance.now() > (CREW.at ??= performance.now() + 2500) && !ACT.cur && !ACT.q.length) buildCrew();
  for (const C of CREW.list) C.g.visible = CLUB.on && CREW.on;
  if (!CLUB.on || !CREW.on) return;
  for (const C of CREW.list) {
    if (time - C.t0 > C.dur) { C.prev = {m: C.m, t0: C.t0}; C.k = (C.k + 1) % C.order.length; C.m = C.order[C.k]; C.t0 = time; C.dur = 10 + Math.random() * 4; C.base = null; }
    const p = crewSample(C.m, C.t0); if (!p) continue;
    const D = C.D, P = C.P, u = C.u, bl = C.prev ? s3(Math.min(1, (time - C.t0) / 0.9)) : 1;
    const q = bl < 1 ? crewSample(C.prev.m, C.prev.t0) : null; if (bl >= 1) C.prev = null;
    const air = crewFK(C, p, q, bl);
    // rest the lowest point on the podium (or hold it up off the floor while she climbs)
    let low = Infinity; for (const n of A.MAIN_BONES) low = Math.min(low, P[n].y - (n.startsWith('foot') ? 0.065 : n === 'head' ? 0.1 : 0.05) * u);
    const lift = air * u - low; for (const n of A.BONES) P[n].y += lift;
    // round the pole
    if (p.pole) {
      if (C.base === null) C.base = C.ang - p.pole[0];
      C.ang = C.base + p.pole[0]; const k = Math.min(1, dt * 5);
      C.r += (p.pole[1] * u - C.r) * k; C.f += wrapA(p.pole[2] - C.f) * k;
    }
    const yaw = C.ang + Math.PI + C.f;
    C.g.position.set(C.pole.x + C.r * C.s * Math.sin(C.ang), CREW_H, C.pole.z + C.r * C.s * Math.cos(C.ang)); C.g.rotation.set(0, yaw, 0);
    for (const n of A.BONES) { const b = C.bones[n]; b.position.copy(P[n]); b.quaternion.copy(D[n]).multiply(C.RQ[n]); }
    crewHair(C);
  }
}
// a copy's braid swings with her own moves
function crewHair(C) {
  const now = performance.now(), dt = Math.min(0.05, Math.max(0.001, (now - (C.ht ?? now)) / 1000)); C.ht = now;
  if (!C.braid || !C.g.visible) return;
  C.g.updateMatrixWorld(true);
  const w = G.wind * 4, wind = [w * (0.8 + 0.3 * Math.sin(time * 1.1)), 0, w * 0.3 * Math.cos(time * 0.8)];
  C.braid.update(dt, hairColliders(C.bones), wind, C.bones);
}
function syncCrew() {
  if ($('crewon')) $('crewon').checked = CREW.on;
  if ($('crewnew')) $('crewnew').disabled = CREW.busy;
}
function initCrew() {
  $('crewon')?.addEventListener('change', e => { CREW.on = e.target.checked; localStorage.setItem('bc_crew', CREW.on ? '1' : '0'); if (CREW.on && !CREW.list.length) CREW.tried = false; syncCrew(); });
  $('crewnew')?.addEventListener('click', () => { if (!CLUB.on) return; CREW.on = true; localStorage.setItem('bc_crew', '1'); if (ACT.cur || ACT.q.length || ACT.at) actCancel(); buildCrew(); });
  syncCrew();
}

// ---------------- the swimming pool ----------------
// An open-air pool on a sunny day: a tiled pool with lane ropes, starting blocks and a springboard, a stone deck
// with loungers and umbrellas, palms, a pool house, a bright sky. She can dive, jump and swim in it (the strokes
// carry her through the water), race, sunbathe, sit with her feet in the water, and other women are about too.
const POOL = {on: false, built: false, grp: null, env: null, sky: null, envOld: null, wy: -0.15, X0: -2.4, X1: 2.4, Z0: -5.0, Z1: 3.0, D: 2.2,
  water: null, caus: [], sp: null, rings: null, board: null, bend: 0, prev: {}, race: null, blk: null, follow: true};
const MREF = {b: 0, h0: 0.95};
const WATERM = new Set(['splashwar', 'swimfree', 'swimbreast', 'swimback', 'tread', 'floatback', 'splashplay', 'wallhang', 'racewin', 'dive', 'boarddive', 'cannonball', 'pencil', 'ladderout']);
function poolOn() { try { return POOL.on; } catch { return false; } }
const inPool = (x, z, m = 0) => x > POOL.X0 + m && x < POOL.X1 - m && z > POOL.Z0 + m && z < POOL.Z1 - m;
// one arm of the front crawl through its cycle: [raise, out to the side, elbow bend, wrist]
// the kiss on the edge, through its 11 s cycle: k turned to each other, L lips together, S the smile after
const kissK = lt => Math.min(1, lt / 1.3) * kf(lt % 11, [[0, 0.35], [1.3, 1], [5.3, 1], [6.5, 0.35], [11, 0.35]]);
const kissL = lt => kf(lt % 11, [[0.9, 0], [1.3, 1], [5.1, 1], [5.5, 0]]) * Math.min(1, lt / 1.3);
// the arm round her shoulders (up through the kiss and the smile after), and her friend's hand to her cheek (only while their lips meet)
const kissA = lt => Math.min(1, lt / 1.3) * kf(lt % 11, [[0, 0], [1.3, 1], [9.4, 1], [11, 0]]);
const kissH = lt => Math.min(1, lt / 1.3) * kf(lt % 11, [[0.4, 0], [1.4, 1], [5.1, 1], [6.3, 0]]);
const kissS = lt => kf(lt % 11, [[5.3, 0], [6.2, 1], [10, 1], [11, 0]]);
const lerp3 = (a = [0, 0, 0], b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const KISS = {C: null, dy: 0, mot: 'edgekiss', at: 'edge', ax: [0, 1], p0: [0, 0]};
function crawlArm(c) {
  if (c < 0.5) { const s = c / 0.5; return [kf(s, [[0, -3.05], [0.25, -2.6], [0.6, -1.4], [1, 0.3]]), 0.05, kf(s, [[0, -0.1], [0.3, -0.75], [0.6, -1.1], [0.9, -0.35], [1, -0.15]])]; }
  const s = (c - 0.5) / 0.5;
  return [kf(s, [[0, 0.3], [0.3, -0.5], [0.6, -1.7], [1, -3.05]]), kf(s, [[0, 0.05], [0.3, 0.75], [0.6, 0.9], [1, 0.05]]), kf(s, [[0, -0.15], [0.3, -1.7], [0.6, -1.6], [0.88, -0.4], [1, -0.1]])];
}
// one arm of the backstroke: swung up straight over the water, then pulled through beside her under it
function backArm(c) {
  if (c < 0.5) { const s = c / 0.5; return [-3.05 * s3(s), 0.08, -0.05]; }
  const s = (c - 0.5) / 0.5;
  return [kf(s, [[0, -3.05], [0.35, -2.3], [0.7, -1.0], [1, 0]]), kf(s, [[0, 0.1], [0.3, 1.0], [0.65, 1.25], [1, 0.08]]), kf(s, [[0, 0], [0.4, -1.3], [0.75, -1.0], [1, 0]])];
}
// the flutter kick: straight-ish legs beating from the hip, knees softening on the up beat, toes pointed
function kickR(k, a) {
  const l = Math.sin(k), r = Math.sin(k + Math.PI);
  return {thigh_L: [-0.06 + a * l, 0, 0.03], shin_L: [0.18 + 0.3 * Math.max(0, Math.sin(k + 0.9)), 0, 0], foot_L: [0.95, 0, 0],
    thigh_R: [-0.06 + a * r, 0, -0.03], shin_R: [0.18 + 0.3 * Math.max(0, Math.sin(k + 0.9 + Math.PI)), 0, 0], foot_R: [0.95, 0, 0]};
}
// treading water: the eggbeater kick (each leg circling in turn) and the hands sculling
function treadR(lt) {
  const e = lt * TAU / 1.1, sc = Math.sin(lt * TAU / 1.3), s = Math.sin(lt * 0.25);
  return {abdomen: [-0.04, 0, 0], chest: [-0.04, 0, 0], neck: [-0.08, 0, 0], head: [-0.06 + 0.05 * Math.sin(lt * 0.4), 0.45 * s, 0],
    thigh_L: [-1.05 + 0.25 * Math.sin(e), 0.3, 0.55 + 0.1 * Math.cos(e)], shin_L: [1.5 + 0.35 * Math.cos(e), 0, 0], foot_L: [-0.3, 0, 0],
    thigh_R: [-1.05 + 0.25 * Math.sin(e + Math.PI), -0.3, -0.55 - 0.1 * Math.cos(e + Math.PI)], shin_R: [1.5 + 0.35 * Math.cos(e + Math.PI), 0, 0], foot_R: [-0.3, 0, 0],
    upperArm_L: [-0.55, 0.35 * sc, 1.15], forearm_L: [-0.75, 0, 0], hand_L: [0, 0, 0.3 * sc], upperArm_R: [-0.55, -0.35 * sc, -1.15], forearm_R: [-0.75, 0, 0], hand_R: [0, 0, -0.3 * sc]};
}
// tiny seeded noise for textures
function pnoise(x, y, s = 1) { const n = Math.sin(x * 12.9898 * s + y * 78.233) * 43758.5453; return n - Math.floor(n); }
function causticTex(n = 256, pts = 28, seed = 1) {
  // bright lacing where the waves focus the sun: the edges between cells of a tiling Voronoi pattern
  const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), im = x.createImageData(n, n);
  const P = []; for (let i = 0; i < pts; i++) P.push([pnoise(i, seed, 1.3) * n, pnoise(seed, i, 2.7) * n]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let d1 = 1e9, d2 = 1e9;
    for (const [px, py] of P) for (let ox = -n; ox <= n; ox += n) for (let oy = -n; oy <= n; oy += n) {
      const dx = i - px - ox, dy = j - py - oy; if (Math.abs(dx) > n * 0.35 || Math.abs(dy) > n * 0.35) continue;
      const d = dx * dx + dy * dy; if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    const e = Math.sqrt(d2) - Math.sqrt(d1), v = Math.pow(Math.max(0, 1 - e / 5), 2.2) * 255, o = 4 * (j * n + i);
    im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = 255;
  }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
// the sky, as an equirectangular picture: blue overhead fading to a pale haze at the horizon, soft clouds, the
// sun where the key light comes from, and a green-grey ground below the horizon
function poolSkyTex(sun) {
  const W = 2048, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H / 2); g.addColorStop(0, '#2f6fca'); g.addColorStop(0.55, '#7fb2e6'); g.addColorStop(0.92, '#cfe4f4'); g.addColorStop(1, '#e8f1f6');
  x.fillStyle = g; x.fillRect(0, 0, W, H / 2);
  const gg = x.createLinearGradient(0, H / 2, 0, H); gg.addColorStop(0, '#b9c8b4'); gg.addColorStop(0.15, '#7d9474'); gg.addColorStop(1, '#4c5f45');
  x.fillStyle = gg; x.fillRect(0, H / 2, W, H / 2);
  for (let i = 0; i < 70; i++) { // clouds: clusters of soft white puffs, flatter and smaller toward the horizon
    const cx = pnoise(i, 3) * W, cy = H * (0.18 + 0.27 * Math.pow(pnoise(i, 7), 0.7)), sc = 0.4 + 0.9 * (1 - (cy / H - 0.18) / 0.3);
    for (let k = 0; k < 9; k++) { const px = cx + (pnoise(i, k + 11) - 0.5) * 150 * sc, py = cy + (pnoise(k, i + 5) - 0.5) * 24 * sc, r = (22 + 40 * pnoise(i + k, 9)) * sc;
      const rg = x.createRadialGradient(px, py, 0, px, py, r); rg.addColorStop(0, 'rgba(255,255,255,0.55)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = rg; x.fillRect(px - r, py - r * 0.6, 2 * r, 1.2 * r); }
  }
  const u = Math.atan2(sun[2], sun[0]) / TAU + 0.5, v = Math.asin(sun[1]) / Math.PI + 0.5, sx = u * W, sy = (1 - v) * H;
  const sg = x.createRadialGradient(sx, sy, 0, sx, sy, 220); sg.addColorStop(0, 'rgba(255,255,250,1)'); sg.addColorStop(0.06, 'rgba(255,250,235,0.95)'); sg.addColorStop(0.2, 'rgba(255,240,210,0.35)'); sg.addColorStop(1, 'rgba(255,240,210,0)');
  x.fillStyle = sg; x.fillRect(sx - 220, sy - 220, 440, 440);
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const SUN = {k: dirOf(32, 54), r: dirOf(205, 28)};
function buildPool() {
  const g = new THREE.Group(); POOL.grp = g; POOL.built = true; scene.add(g); g.visible = false;
  const {X0, X1, Z0, Z1, D, wy} = POOL, PW = X1 - X0, PL = Z1 - Z0;
  const M = (geo, mat, x, y, z, sh = true, p = g) => wMesh(geo, mat, x, y, z, p, sh);
  const RB = (w, h, d, r, mat, x, y, z, p = g) => M(new RoundedBoxGeometry(w, h, d, 3, r), mat, x, y, z, true, p);
  const chrome = new THREE.MeshStandardMaterial({color: '#f2f3f5', metalness: 1, roughness: 0.1, envMapIntensity: 1.4});
  const alu = new THREE.MeshStandardMaterial({color: '#e9ecee', metalness: 0.6, roughness: 0.35});
  // the deck: big pale limestone pavers with fine joints and a little speckle, round a hole for the pool
  const stone = cvTex(1024, 1024, (x, w, h) => {
    x.fillStyle = '#cbbfa8'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const t = 0.94 + pnoise(i, j, 3) * 0.1; x.fillStyle = `rgb(${223 * t | 0},${213 * t | 0},${194 * t | 0})`; x.fillRect(i * 256 + 2, j * 256 + 2, 252, 252); }
    for (let k = 0; k < 26000; k++) { const px = pnoise(k, 1, 1.7) * w, py = pnoise(k, 2, 2.3) * h, v = pnoise(k, 3); x.fillStyle = v > 0.5 ? 'rgba(255,255,250,0.25)' : 'rgba(120,105,85,0.18)'; x.fillRect(px, py, 1 + v * 2, 1 + v * 2); }
  });
  stone.repeat.set(1 / 2.4, 1 / 2.4);
  const deckM = new THREE.MeshStandardMaterial({map: stone, roughness: 0.82});
  { const S = new THREE.Shape(); S.moveTo(-7.6, -8.6); S.lineTo(7.6, -8.6); S.lineTo(7.6, 8.6); S.lineTo(-7.6, 8.6); S.closePath();
    const h = new THREE.Path(); h.moveTo(X0 - 0.3, Z0 - 0.3); h.lineTo(X0 - 0.3, Z1 + 0.3); h.lineTo(X1 + 0.3, Z1 + 0.3); h.lineTo(X1 + 0.3, Z0 - 0.3); h.closePath(); S.holes.push(h);
    const geo = new THREE.ShapeGeometry(S); geo.rotateX(Math.PI / 2); const P = geo.attributes.position.array, UV = geo.attributes.uv.array;
    for (let i = 0; i < UV.length / 2; i++) { UV[2 * i] = P[3 * i]; UV[2 * i + 1] = P[3 * i + 2]; }
    const m = M(geo, deckM, 0, 0, 0, false); m.material.side = THREE.DoubleSide; }
  // the coping: a rounded stone lip round the pool, a little proud of the deck and overhanging the water
  const copeM = new THREE.MeshStandardMaterial({color: '#efe8dc', roughness: 0.6});
  RB(PW + 0.6, 0.06, 0.32, 0.025, copeM, 0, -0.025, Z1 + 0.13); RB(PW + 0.6, 0.06, 0.32, 0.025, copeM, 0, -0.025, Z0 - 0.13);
  RB(0.32, 0.06, PL + 0.04, 0.025, copeM, X1 + 0.13, -0.025, (Z0 + Z1) / 2); RB(0.32, 0.06, PL + 0.04, 0.025, copeM, X0 - 0.13, -0.025, (Z0 + Z1) / 2);
  // the shell: small glass mosaic tiles in mixed aquas, a band of deep blue at the waterline, lane lines on the floor
  const mosaic = cvTex(512, 512, (x, w, h) => { x.fillStyle = '#e4f3f6'; x.fillRect(0, 0, w, h); const n = 16, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = pnoise(i, j, 5.1); x.fillStyle = v < 0.3 ? '#8fd0e4' : v < 0.65 ? '#a8dcec' : v < 0.9 ? '#c4e8f2' : '#6fbfd9'; x.fillRect(i * s + 1.5, j * s + 1.5, s - 3, s - 3); } });
  const band = cvTex(512, 64, (x, w, h) => { x.fillStyle = '#d8eef2'; x.fillRect(0, 0, w, h); const s = 32; for (let i = 0; i < w / s; i++) for (let j = 0; j < 2; j++) { x.fillStyle = pnoise(i, j, 2) < 0.5 ? '#1f5e8e' : '#2a74a6'; x.fillRect(i * s + 1.5, j * s + 1.5, s - 3, s - 3); } });
  const caus = [causticTex(256, 26, 1), causticTex(256, 22, 7)];
  const shellM = (rx, ry) => { const t = mosaic.clone(); t.needsUpdate = true; t.repeat.set(rx, ry); const c = caus[0].clone(); c.needsUpdate = true; c.repeat.set(rx / 3, ry / 3); POOL.caus.push(c);
    return new THREE.MeshStandardMaterial({map: t, roughness: 0.25, emissive: '#bff3ff', emissiveMap: c, emissiveIntensity: 0.55}); };
  const wall = (w, mat, x, z, ry) => { const m = M(new THREE.PlaneGeometry(w, D), mat, x, -D / 2, z, false); m.rotation.y = ry; return m; };
  wall(PW, shellM(PW / 0.4, D / 0.4), 0, Z0, 0); wall(PW, shellM(PW / 0.4, D / 0.4), 0, Z1, Math.PI); wall(PL, shellM(PL / 0.4, D / 0.4), X0, (Z0 + Z1) / 2, Math.PI / 2); wall(PL, shellM(PL / 0.4, D / 0.4), X1, (Z0 + Z1) / 2, -Math.PI / 2);
  { const bm = (w) => { const t = band.clone(); t.needsUpdate = true; t.repeat.set(w / 0.5, 1); return new THREE.MeshStandardMaterial({map: t, roughness: 0.2}); };
    const B = (w, x, z, ry) => { const m = M(new THREE.PlaneGeometry(w, 0.0625 * 2), bm(w), x, -0.09, z, false); m.rotation.y = ry; };
    B(PW, 0, Z0 + 0.002, 0); B(PW, 0, Z1 - 0.002, Math.PI); B(PL, X0 + 0.002, (Z0 + Z1) / 2, Math.PI / 2); B(PL, X1 - 0.002, (Z0 + Z1) / 2, -Math.PI / 2); }
  const flo = M(new THREE.PlaneGeometry(PW, PL), shellM(PW / 0.4, PL / 0.4), 0, -D, (Z0 + Z1) / 2, false); flo.rotation.x = -Math.PI / 2;
  const laneM = new THREE.MeshStandardMaterial({color: '#173f73', roughness: 0.3});
  for (const lx of [-1.8, -0.6, 0.6, 1.8]) { const l = M(new THREE.PlaneGeometry(0.22, PL - 2.0), laneM, lx, -D + 0.004, (Z0 + Z1) / 2, false); l.rotation.x = -Math.PI / 2;
    for (const ez of [Z0 + 1.0, Z1 - 1.0]) { const tb = M(new THREE.PlaneGeometry(0.9, 0.22), laneM, lx, -D + 0.004, ez, false); tb.rotation.x = -Math.PI / 2; } }
  // a second sheet of caustics drifting the other way over the floor: where the two cross, the light dances
  { const c = caus[1]; c.repeat.set(PW / 1.3, PL / 1.3); POOL.caus.push(c);
    const m = M(new THREE.PlaneGeometry(PW, PL), new THREE.MeshBasicMaterial({map: c, color: '#9fe6ff', transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false}), 0, -D + 0.01, (Z0 + Z1) / 2, false); m.rotation.x = -Math.PI / 2; }
  // underwater lights in the side walls
  for (const z of [-3.2, -0.6, 2.0]) for (const [x, ry] of [[X0 + 0.003, Math.PI / 2], [X1 - 0.003, -Math.PI / 2]]) { const l = M(new THREE.CircleGeometry(0.11, 24), new THREE.MeshBasicMaterial({color: '#e8fbff'}), x, -0.75, z, false); l.rotation.y = ry; }
  // the water: a clear tinted surface with moving ripples that catch the sky and the sun
  { const rp = rippleTex(); rp.repeat.set(PW / 1.6, PL / 1.6);
    const mat = new THREE.MeshPhysicalMaterial({color: '#3fb3d2', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.52, normalMap: rp, normalScale: new THREE.Vector2(0.45, 0.45), envMapIntensity: 1.1, depthWrite: false, clearcoat: 0.6, clearcoatRoughness: 0.05});
    const w = M(new THREE.PlaneGeometry(PW, PL, 1, 1), mat, 0, wy, (Z0 + Z1) / 2, false); w.rotation.x = -Math.PI / 2; w.receiveShadow = false; w.renderOrder = 2; POOL.water = w; POOL.rip = rp;
    // the deep: a faint blue haze below the surface, so the floor reads as metres down
    const hz = M(new THREE.PlaneGeometry(PW, PL), new THREE.MeshBasicMaterial({color: '#1d7fa6', transparent: true, opacity: 0.22, depthWrite: false}), 0, -D * 0.55, (Z0 + Z1) / 2, false); hz.rotation.x = -Math.PI / 2; hz.renderOrder = 1; }
  // lane ropes: strings of floats, red at the ends, blue and white along the middle
  { const N = 2 * Math.floor(PL / 0.11), R = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({color: '#ffffff', roughness: 0.4}), N);
    let i = 0; const c = new THREE.Color();
    for (const lx of [-1.2, 0]) for (let k = 0; k < N / 2; k++) { const z = Z0 + 0.06 + k * 0.11, end = z < Z0 + 1.5 || z > Z1 - 1.5; _fm.compose(_fv.set(lx, wy + 0.012, z), _fq2.identity(), _fs.set(1, 1, 1)); R.setMatrixAt(i, _fm);
      R.setColorAt(i, c.set(end ? (k % 2 ? '#d42a2a' : '#ffffff') : (k % 3 === 0 ? '#ffffff' : '#1f63c4'))); i++; }
    g.add(R); POOL.ropes = R; }
  // starting blocks for lanes 1 to 3 at the near end: a pedestal, a sloping non-slip top, the lane number
  { const top = new THREE.MeshStandardMaterial({color: '#2f8fd6', roughness: 0.85}), body = new THREE.MeshStandardMaterial({color: '#f4f6f8', roughness: 0.4});
    POOL.blocks = [];
    for (const [i, lx] of [-1.8, -0.6, 0.6].entries()) {
      RB(0.46, 0.3, 0.36, 0.03, body, lx, 0.15, Z1 + 0.34);
      const t = RB(0.52, 0.05, 0.56, 0.015, top, lx, 0.36, Z1 + 0.28); t.rotation.x = -0.12;
      const num = cvTex(128, 128, (x, w, h) => { x.fillStyle = '#f4f6f8'; x.fillRect(0, 0, w, h); x.fillStyle = '#1b3f73'; x.font = 'bold 96px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(i + 1), w / 2, h / 2 + 6); });
      const n = M(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshStandardMaterial({map: num, roughness: 0.4}), lx, 0.17, Z1 + 0.162, false); n.rotation.y = Math.PI;
      M(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), chrome, lx - 0.2, 0.5, Z1 + 0.5); M(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), chrome, lx + 0.2, 0.5, Z1 + 0.5);
      POOL.blocks.push([lx, Z1 + 0.3]);
    } }
  // the springboard at the far end over the deep: a concrete stand, steps up to it, a fulcrum, a long white board
  { const bx = 1.8, conc = new THREE.MeshStandardMaterial({color: '#e2ddd4', roughness: 0.75});
    RB(0.7, 0.42, 1.0, 0.03, conc, bx, 0.21, -6.45); RB(0.7, 0.17, 0.3, 0.02, conc, bx, 0.085, -7.4); RB(0.7, 0.34, 0.3, 0.02, conc, bx, 0.17, -7.1);
    for (const sx of [-0.38, 0.38]) { const crv = new THREE.CatmullRomCurve3([new THREE.Vector3(bx + sx, 0, -7.45), new THREE.Vector3(bx + sx, 0.9, -7.35), new THREE.Vector3(bx + sx, 1.25, -6.8), new THREE.Vector3(bx + sx, 1.05, -6.1), new THREE.Vector3(bx + sx, 0.42, -5.95)]);
      M(new THREE.TubeGeometry(crv, 40, 0.022, 10), chrome, 0, 0, 0); }
    M(new THREE.CylinderGeometry(0.06, 0.06, 0.62, 16).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({color: '#c9a64a', metalness: 0.7, roughness: 0.3}), bx, 0.46, -5.65);
    const pv = new THREE.Group(); pv.position.set(bx, 0.48, -6.75); g.add(pv);
    const bm = new THREE.MeshStandardMaterial({color: '#f7f7f4', roughness: 0.45}), grit = cvTex(256, 1024, (x, w, h) => { x.fillStyle = '#c7b48a'; x.fillRect(0, 0, w, h); for (let k = 0; k < 9000; k++) { x.fillStyle = pnoise(k, 4) > 0.5 ? '#a8956c' : '#dacaa3'; x.fillRect(pnoise(k, 5) * w, pnoise(k, 6) * h, 2, 2); } });
    RB(0.5, 0.05, 2.75, 0.02, bm, 0, 0, 1.375, pv);
    const t = M(new THREE.PlaneGeometry(0.44, 2.6), new THREE.MeshStandardMaterial({map: grit, roughness: 0.95}), 0, 0.026, 1.375, false, pv); t.rotation.x = -Math.PI / 2;
    POOL.board = pv; POOL.boardTip = [bx, -4.25]; }
  // the ladder down the right-hand side: two chrome rails bent over the coping, treads down into the water
  { const lz = -1.0, lx = X1;
    for (const dz of [-0.24, 0.24]) { const crv = new THREE.CatmullRomCurve3([new THREE.Vector3(lx + 0.42, 0, lz + dz), new THREE.Vector3(lx + 0.4, 0.62, lz + dz), new THREE.Vector3(lx + 0.22, 0.86, lz + dz), new THREE.Vector3(lx - 0.02, 0.6, lz + dz), new THREE.Vector3(lx - 0.07, 0.0, lz + dz), new THREE.Vector3(lx - 0.08, -1.3, lz + dz)]);
      M(new THREE.TubeGeometry(crv, 50, 0.021, 10), chrome, 0, 0, 0); }
    for (const y of [-0.35, -0.65, -0.95]) RB(0.12, 0.025, 0.46, 0.008, chrome, lx - 0.08, y, lz);
    POOL.ladder = [lx, lz]; }
  // loungers: a white aluminium frame, a thick cushion with the back raised a little, a rolled towel on some
  const cush = cvTex(256, 256, (x, w, h) => { x.fillStyle = '#f5f2ea'; x.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#f5f2ea' : '#e5efee'; x.fillRect(i * 32, 0, 32, h); } });
  const cushM = new THREE.MeshStandardMaterial({map: cush, roughness: 0.92}), towelM = c => new THREE.MeshStandardMaterial({color: c, roughness: 1});
  POOL.loungers = [];
  const lounger = (x, z, dir, towel) => {
    // dir: which way the head end points along x. The cushion's flat top is at 0.36; the back hinges up 11 degrees.
    const L = new THREE.Group(); L.position.set(x, 0, z); if (dir < 0) L.rotation.y = Math.PI; g.add(L);
    for (const sz of [-0.31, 0.31]) { RB(1.9, 0.045, 0.04, 0.012, alu, 0, 0.27, sz, L); for (const sx of [-0.85, 0.85]) M(new THREE.CylinderGeometry(0.018, 0.018, 0.27, 8), alu, sx, 0.135, sz, true, L); }
    for (let k = 0; k < 9; k++) RB(0.1, 0.02, 0.62, 0.006, alu, -0.85 + k * 0.13, 0.29, 0, L);
    RB(1.15, 0.07, 0.64, 0.03, cushM, -0.37, 0.325, 0, L);
    const bk = new THREE.Group(); bk.position.set(0.2, 0.29, 0); bk.rotation.z = 0.19; L.add(bk);
    RB(0.78, 0.07, 0.64, 0.03, cushM, 0.39, 0.035, 0, bk); RB(0.75, 0.02, 0.6, 0.006, alu, 0.38, -0.012, 0, bk);
    RB(0.34, 0.09, 0.5, 0.04, cushM, 0.66, 0.11, 0, bk);
    if (towel) { const tw = M(new THREE.CylinderGeometry(0.075, 0.075, 0.55, 16).rotateX(Math.PI / 2), towelM(towel), -0.82, 0.43, 0, true, L); tw.rotation.y = 0; }
    POOL.loungers.push({x, z, dir, hinge: x + dir * 0.2});
    return L;
  };
  lounger(4.3, -2.6, 1, '#e98a6a'); lounger(4.3, -0.4, 1, null); lounger(4.3, 1.8, 1, '#5fb4c9'); lounger(-4.3, -1.2, -1, '#f0c65a'); lounger(-4.3, 1.0, -1, null);
  // umbrellas: a wooden pole in a weighted base, a striped canvas canopy with a scalloped valance
  const canopy = cvTex(1024, 128, (x, w, h) => { for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? '#f6f3ea' : '#2c8fa3'; x.fillRect(i * w / 16, 0, w / 16 + 1, h); } }, 1, 1);
  const umbrella = (x, z) => {
    M(new THREE.CylinderGeometry(0.22, 0.25, 0.08, 24), new THREE.MeshStandardMaterial({color: '#6c6f72', roughness: 0.7}), x, 0.04, z);
    M(new THREE.CylinderGeometry(0.025, 0.028, 2.45, 10), new THREE.MeshStandardMaterial({color: '#a57a4c', roughness: 0.6}), x, 1.22, z);
    const c = M(new THREE.ConeGeometry(1.45, 0.48, 16, 1, true), new THREE.MeshStandardMaterial({map: canopy, roughness: 0.95, side: THREE.DoubleSide}), x, 2.28, z); c.castShadow = true;
    const v = M(new THREE.CylinderGeometry(1.45, 1.45, 0.14, 16, 1, true), new THREE.MeshStandardMaterial({map: canopy, roughness: 0.95, side: THREE.DoubleSide}), x, 1.98, z); v.castShadow = true;
    M(new THREE.SphereGeometry(0.04, 12, 8), new THREE.MeshStandardMaterial({color: '#a57a4c'}), x, 2.55, z);
  };
  umbrella(5.75, 0.7); umbrella(5.75, -1.5); umbrella(-5.75, -0.1);
  // side tables with a drink, a pile of rolled towels
  const glass = new THREE.MeshPhysicalMaterial({color: '#ffffff', roughness: 0.05, transmission: 0.0, transparent: true, opacity: 0.35}), juice = new THREE.MeshStandardMaterial({color: '#ff9a3c', roughness: 0.3});
  for (const [x, z] of [[4.95, 0.7], [4.95, -1.5], [-4.95, -0.1]]) {
    M(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 28), new THREE.MeshStandardMaterial({color: '#f4f4f1', roughness: 0.4}), x, 0.5, z); M(new THREE.CylinderGeometry(0.03, 0.05, 0.5, 10), alu, x, 0.25, z);
    M(new THREE.CylinderGeometry(0.035, 0.03, 0.14, 16), glass, x + 0.06, 0.585, z, false); M(new THREE.CylinderGeometry(0.03, 0.026, 0.1, 16), juice, x + 0.06, 0.565, z, false);
  }
  for (let k = 0; k < 6; k++) M(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 16).rotateZ(Math.PI / 2), towelM(['#f6f3ea', '#2c8fa3', '#f6f3ea', '#e98a6a', '#f6f3ea', '#2c8fa3'][k]), -6.4, 0.08 + 0.16 * Math.floor(k / 3), -6.9 + (k % 3) * 0.17);
  // palms: a curved ringed trunk, a crown of drooping fronds, a few coconuts
  const bark = cvTex(128, 512, (x, w, h) => { x.fillStyle = '#8b7356'; x.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(60,45,30,0.55)'; x.fillRect(0, i * 13, w, 3); x.fillStyle = 'rgba(190,170,140,0.35)'; x.fillRect(0, i * 13 + 4, w, 4); } }, 1, 3);
  const leaf = cvTex(128, 512, (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = '#2f5a24'; x.lineWidth = 4; x.beginPath(); x.moveTo(w / 2, 0); x.lineTo(w / 2, h); x.stroke();
    for (let i = 4; i < 64; i++) { const y = i * 8, L = (w / 2 - 4) * Math.sin(Math.PI * i / 66); x.strokeStyle = i % 2 ? '#3f7a2c' : '#4c8a33'; x.lineWidth = 5; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(w / 2, y); x.quadraticCurveTo(w / 2 + s * L * 0.6, y + 6, w / 2 + s * L, y + 22); x.stroke(); } } });
  const leafM = new THREE.MeshStandardMaterial({map: leaf, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75}), barkM = new THREE.MeshStandardMaterial({map: bark, roughness: 0.95});
  const palm = (x, z, h, lean) => {
    const pts = [new THREE.Vector3(x, 0, z), new THREE.Vector3(x + lean[0] * 0.3, h * 0.4, z + lean[1] * 0.3), new THREE.Vector3(x + lean[0] * 0.8, h * 0.8, z + lean[1] * 0.8), new THREE.Vector3(x + lean[0], h, z + lean[1])];
    const crv = new THREE.CatmullRomCurve3(pts), tr = M(new THREE.TubeGeometry(crv, 24, 0.13, 10), barkM, 0, 0, 0); tr.castShadow = true;
    const top = pts[3]; M(new THREE.SphereGeometry(0.2, 12, 10), barkM, top.x, top.y, top.z);
    for (let k = 0; k < 3; k++) M(new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshStandardMaterial({color: '#5a4a2a', roughness: 0.8}), top.x + Math.cos(k * 2.1) * 0.14, top.y - 0.15, top.z + Math.sin(k * 2.1) * 0.14);
    for (let k = 0; k < 11; k++) {
      const geo = new THREE.PlaneGeometry(0.62, 2.5, 1, 10); geo.translate(0, 1.25, 0); const P = geo.attributes.position.array;
      for (let i = 0; i < P.length; i += 3) { const s = P[i + 1] / 2.5; P[i + 2] = -Math.pow(s, 1.8) * 1.15 * (0.85 + 0.3 * pnoise(k, 1)); P[i] *= 1 - 0.2 * s; }
      geo.computeVertexNormals(); const f = new THREE.Mesh(geo, leafM); f.castShadow = true; f.position.copy(top);
      f.rotation.set(0, k * TAU / 11 + pnoise(k, 2) * 0.3, 0, 'YXZ'); f.rotateX(-1.0 - 0.35 * pnoise(k, 3)); g.add(f);
    }
  };
  palm(-6.4, -7.6, 5.2, [0.5, 0.3]); palm(6.6, -7.2, 4.6, [-0.6, 0.4]); palm(6.7, 6.2, 5.0, [-0.4, -0.5]); palm(-6.6, 5.4, 4.4, [0.6, -0.2]);
  // hedges along the sides, in planters
  const hedge = cvTex(512, 256, (x, w, h) => { x.fillStyle = '#3b5f2c'; x.fillRect(0, 0, w, h); for (let k = 0; k < 9000; k++) { const v = pnoise(k, 8); x.fillStyle = v > 0.66 ? '#5b8a3c' : v > 0.33 ? '#2c4a20' : '#47723a'; const r = 2 + pnoise(k, 9) * 5; x.beginPath(); x.arc(pnoise(k, 10) * w, pnoise(k, 11) * h, r, 0, TAU); x.fill(); } }, 4, 1);
  const hedgeM = new THREE.MeshStandardMaterial({map: hedge, roughness: 1}), planter = new THREE.MeshStandardMaterial({color: '#d8d1c4', roughness: 0.8});
  for (const sx of [-1, 1]) { RB(0.7, 0.45, 15.5, 0.05, planter, sx * 7.95, 0.225, 0); RB(0.62, 0.9, 15.3, 0.25, hedgeM, sx * 7.95, 0.85, 0); }
  // the pool house at the back: white rendered walls, tall glass doors, a slatted timber pergola, wall lamps
  { const wallM = new THREE.MeshStandardMaterial({color: '#f3efe7', roughness: 0.9}), glassM = new THREE.MeshPhysicalMaterial({color: '#2b3e48', roughness: 0.04, metalness: 0.3, envMapIntensity: 1.6, clearcoat: 1}), wood = new THREE.MeshStandardMaterial({color: '#8a5e3b', roughness: 0.6}), frameM = new THREE.MeshStandardMaterial({color: '#2a2a2c', metalness: 0.5, roughness: 0.4});
    RB(15.4, 3.2, 0.5, 0.04, wallM, 0, 1.6, -9.0);
    for (const dx of [-3.0, -1.0, 1.0, 3.0]) { M(new THREE.PlaneGeometry(1.9, 2.45), glassM, dx, 1.25, -8.74, false); RB(1.98, 0.05, 0.04, 0.01, frameM, dx, 2.5, -8.73); RB(0.05, 2.5, 0.04, 0.01, frameM, dx - 0.97, 1.25, -8.73); }
    RB(0.05, 2.5, 0.04, 0.01, frameM, 3.97, 1.25, -8.73);
    for (let k = 0; k < 22; k++) RB(0.07, 0.14, 1.9, 0.01, wood, -5.25 + k * 0.5, 3.0, -8.0); RB(11, 0.18, 0.12, 0.01, wood, 0, 2.86, -7.08);
    for (const px of [-5.3, 5.3]) RB(0.14, 2.9, 0.14, 0.01, wood, px, 1.45, -7.1);
    for (const lx of [-4.8, 4.8]) { RB(0.14, 0.22, 0.1, 0.02, frameM, lx, 2.1, -8.7); M(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({color: '#fff2d6'}), lx, 2.05, -8.62, false); }
    for (const [px, pz] of [[-5.9, -8.3], [5.9, -8.3], [-4.0, -8.3], [4.0, -8.3]]) { M(new THREE.CylinderGeometry(0.28, 0.22, 0.55, 20), planter, px, 0.275, pz); RB(0.62, 0.75, 0.62, 0.28, hedgeM, px, 0.85, pz); } }
  // the grass round the deck, distant trees on the horizon (hazed by the fog), the sky
  { const grass = cvTex(512, 512, (x, w, h) => { x.fillStyle = '#5f8a3e'; x.fillRect(0, 0, w, h); for (let k = 0; k < 20000; k++) { x.fillStyle = pnoise(k, 12) > 0.5 ? 'rgba(120,160,80,0.5)' : 'rgba(50,80,30,0.5)'; x.fillRect(pnoise(k, 13) * w, pnoise(k, 14) * h, 1, 3); } }, 40, 40);
    const GS = new THREE.Shape(); GS.absarc(0, 0, 80, 0, TAU, false); const gh = new THREE.Path(); gh.moveTo(-7.6, -8.6); gh.lineTo(-7.6, 8.6); gh.lineTo(7.6, 8.6); gh.lineTo(7.6, -8.6); gh.closePath(); GS.holes.push(gh);
    const gg = new THREE.ShapeGeometry(GS, 48); gg.rotateX(Math.PI / 2); { const P = gg.attributes.position.array, UV = gg.attributes.uv.array; for (let i = 0; i < UV.length / 2; i++) { UV[2 * i] = P[3 * i] / 2; UV[2 * i + 1] = P[3 * i + 2] / 2; } }
    grass.repeat.set(1, 1); const gr = M(gg, new THREE.MeshStandardMaterial({map: grass, roughness: 1, side: THREE.DoubleSide}), 0, -0.02, 0, false);
    const tr = cvTex(2048, 256, (x, w, h) => { x.clearRect(0, 0, w, h); for (let k = 0; k < 260; k++) { const px = pnoise(k, 15) * w, r = 14 + pnoise(k, 16) * 34, py = h - r * (0.6 + pnoise(k, 17)); x.fillStyle = pnoise(k, 18) > 0.5 ? '#46663a' : '#365630'; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill(); x.fillRect(px - r, py, 2 * r, h - py); } }, 3, 1);
    const ring = M(new THREE.CylinderGeometry(42, 42, 9, 64, 1, true), new THREE.MeshBasicMaterial({map: tr, transparent: true, alphaTest: 0.3, side: THREE.BackSide}), 0, 4.0, 0, false); ring.castShadow = false; }
  // splashes: drops thrown up wherever something breaks the surface, falling back under gravity; rings spreading
  { const N = PERF.on ? 260 : 520, pos = new Float32Array(N * 3).fill(-50), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dot = cvTex(64, 64, (x, w) => { const rg = x.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.5, 'rgba(240,250,255,0.6)'); rg.addColorStop(1, 'rgba(240,250,255,0)'); x.fillStyle = rg; x.fillRect(0, 0, 64, 64); });
    const P = new THREE.Points(geo, new THREE.PointsMaterial({map: dot, size: 0.045, transparent: true, opacity: 0.9, depthWrite: false, color: '#f4fbff'})); P.frustumCulled = false; P.renderOrder = 3; g.add(P);
    POOL.sp = {P, pos, vel: new Float32Array(N * 3), life: new Float32Array(N), n: N, i: 0};
    const ringT = cvTex(128, 128, (x, w) => { const rg = x.createRadialGradient(64, 64, 30, 64, 64, 64); rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(0.7, 'rgba(255,255,255,0.7)'); rg.addColorStop(0.85, 'rgba(255,255,255,0.25)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = rg; x.fillRect(0, 0, 128, 128); });
    const RN = 28, RI = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({map: ringT, transparent: true, depthWrite: false, opacity: 0.55}), RN);
    RI.frustumCulled = false; RI.renderOrder = 3; g.add(RI); POOL.rings = {I: RI, d: Array.from({length: RN}, () => ({x: 0, z: 0, t: 99, s: 1})), i: 0};
    for (let k = 0; k < RN; k++) { _fm.compose(_fv.set(0, -50, 0), _fq2.identity(), _fs.set(0.001, 0.001, 0.001)); RI.setMatrixAt(k, _fm); } }
  POOL.sky = poolSkyTex(SUN.k); POOL.env = pm.fromEquirectangular(POOL.sky).texture;
  // the solid parts she walks round: the pool itself, the blocks, loungers, tables, umbrellas, the board stand, palms
  POOL.blk = [[X0, X1, Z0, Z1], [-2.1, 0.9, Z1, Z1 + 0.6], [1.45, 2.15, -7.6, -5.95], ...POOL.loungers.map(l => [l.x - 0.95, l.x + 0.95, l.z - 0.34, l.z + 0.34]),
    [4.7, 5.2, 0.45, 0.95], [4.7, 5.2, -1.75, -1.25], [-5.2, -4.7, -0.35, 0.15], [5.65, 5.85, 0.6, 0.8], [5.65, 5.85, -1.6, -1.4], [-5.85, -5.65, -0.2, 0], [-6.7, -6.1, -7.1, -6.4]];
}
function poolLights() {
  // the sun as the key light (high, warm, sharp shadows), blue skylight from above, a bright bounce off the deck
  LDIR.k = SUN.k; LDIR.r = SUN.r; hairU.uL.value.set(...LDIR.k); hairU.uL2.value.set(...LDIR.r);
  key.color.set('#fff3e0'); key.intensity = 3.3; key.castShadow = true; rim.color.set('#cfe2ff'); rim.intensity = 0.7;
  fill.color.set('#cfe6ff'); fill.groundColor?.set('#d8c8a8'); fill.intensity = 1.05; renderer.toneMappingExposure = 1.0;
  hairU.uKc.value.copy(key.color).multiplyScalar(3.3 / 2.6); hairU.uRc.value.copy(rim.color).multiplyScalar(0.7 / 1.5); hairU.uAmb.value = 1.9;
  if (typeof STU !== 'undefined') STU.fillBase = fill.intensity;
}
function setPool(on) {
  if (on && BED.on) setBed(false);
  if (on && clubOn()) setClub(false);
  if (on && !POOL.built) buildPool();
  if (!on && (ACT.cur || ACT.at || ACT.q.length)) { POOL.on = false; actCancel(); }
  ROOT.x = on ? 1.0 : 0; ROOT.z = on ? 4.6 : 0; ACT.yaw = 0; ACT.fy = 0; ACT.at = null; AUTOW.on = false;
  fol.x = ROOT.x; fol.z = ROOT.z; fol.vx = fol.vz = 0;
  POOL.on = on; if (POOL.grp) POOL.grp.visible = on; localStorage.setItem('bc_pool', on ? '1' : '0');
  document.querySelectorAll('.poolonly').forEach(e => e.hidden = !on);
  Object.assign(key.shadow.camera, on ? {left: -4.5, right: 4.5, top: 4.5, bottom: -4.5, near: 0.3, far: 18} : {left: -2, right: 2, top: 2.6, bottom: -1, near: 0.5, far: 12}); key.shadow.camera.updateProjectionMatrix();
  key.shadow.radius = on ? 2 : 1; key.shadow.normalBias = on ? 0.025 : 0.015;
  if (on) { POOL.envOld ??= scene.environment; scene.environment = POOL.env; poolLights(); applyTheme(); controls.target.set(1.0, 0.9, 3.4); camera.position.set(3.6, 2.2, 8.6); controls.update(); }
  else { if (POOL.envOld) scene.environment = POOL.envOld; POOL.race = null; WET.k = 0; fill.groundColor.set('#6a5a50'); applyLight(false); }
  if ($('pooltog')) $('pooltog').checked = on;
}
// splashes: a burst of drops at (x, z) on the surface, s from a flick of the fingers (0.2) to a cannonball (2)
function splashAt(x, z, s, n) {
  const S = POOL.sp; if (!S) return; n = Math.min(S.n / 2, n ?? Math.round(10 + 70 * s));
  for (let k = 0; k < n; k++) { const i = S.i = (S.i + 1) % S.n, a = Math.random() * TAU, r = Math.random() * 0.12 * (0.5 + s), up = (0.9 + Math.random() * 2.2) * Math.sqrt(s + 0.1), out = (0.2 + Math.random() * 0.9) * (0.4 + 0.6 * s);
    S.pos[3 * i] = x + Math.cos(a) * r; S.pos[3 * i + 1] = POOL.wy + 0.01; S.pos[3 * i + 2] = z + Math.sin(a) * r;
    S.vel[3 * i] = Math.cos(a) * out; S.vel[3 * i + 1] = up; S.vel[3 * i + 2] = Math.sin(a) * out; S.life[i] = 1.6; }
  const R = POOL.rings, d = R.d[R.i = (R.i + 1) % R.d.length]; d.x = x; d.z = z; d.t = 0; d.s = 0.5 + 0.8 * s;
  if (s > 0.35) SFX.splash?.(s);
}
const _pw = new THREE.Vector3(), PSPL = ['hand_L', 'hand_R', 'foot_L', 'foot_R', 'head', 'pelvis'];
// whatever crosses the surface fast enough throws up a splash: hands slapping or stroking, kicking feet, a body
// going in; a foot or hand moving fast right at the surface sprays a little too
function surfaceHits(key, get, dt) {
  const prev = POOL.prev[key] ??= {};
  for (const n of PSPL) {
    const p = get(n); if (!p) continue; const q = prev[n]; prev[n] = [p.x, p.y, p.z];
    if (!q || dt <= 0 || !inPool(p.x, p.z, 0.05)) continue;
    const vy = (p.y - q[1]) / dt, sp = Math.hypot(p.x - q[0], p.z - q[2]) / dt, wy = POOL.wy;
    if (q[1] > wy && p.y <= wy && vy < -0.6) splashAt(p.x, p.z, Math.min(2, (n === 'pelvis' ? 0.35 : 0.08) * -vy + (n === 'pelvis' ? 0.3 : 0)));
    else if (q[1] < wy && p.y >= wy && vy > 0.8 && n.startsWith('hand')) splashAt(p.x, p.z, 0.12, 6);
    else if (Math.abs(p.y - wy) < 0.07 && (Math.abs(vy) > 1.1 || (n.startsWith('foot') && sp > 2.2)) && Math.random() < dt * 10) splashAt(p.x, p.z, 0.1, 4);
  }
}
function stepPool(dt) {
  if (!POOL.on || !POOL.built) return;
  // the water moving: ripples drifting, the two layers of caustics sliding across each other
  POOL.rip.offset.set(time * 0.018, time * 0.011);
  POOL.caus.forEach((c, i) => c.offset.set(time * (i % 2 ? -0.021 : 0.017), time * (i % 2 ? 0.013 : -0.019)));
  // the springboard flexes under her as she bounces and springs off it
  { let b = 0; if (G.motion === 'boarddive') { const lt = time - (MSTART.boarddive ?? 0); b = kf(lt, [[0.25, 0], [0.4, 0.5], [0.55, -0.15], [0.75, 0], [1.0, 1], [1.2, -0.4], [1.4, 0.2], [1.7, -0.08], [2.0, 0]]) * (W.boarddive ?? 0); }
    else if (ACT.at === 'board' && Math.hypot(ROOT.x - POOL.boardTip[0], ROOT.z - POOL.boardTip[1]) < 0.6) b = 0.12;
    POOL.bend += (b - POOL.bend) * Math.min(1, dt * 20); POOL.board.rotation.x = POOL.bend * 0.085; }
  // in the water her skin is wet through; out of it, it dries slowly in the sun
  if (bonesObj.pelvis) { bonesObj.pelvis.getWorldPosition(_pw); if (inPool(_pw.x, _pw.z) && _pw.y < POOL.wy + 0.25) WET.k = 1; }
  // in the water, a move that can't be done in it turns to treading water
  if (ACT.at === 'water' && !ACT.cur && !ACT.q.length && !WATERM.has(G.motion) && !kSwim && !CREW.busy && !PCREW.busy) actMotion('tread');
  // splashes: from her, and from the other swimmers
  if (bonesObj.pelvis && dt > 0) surfaceHits('me', n => bonesObj[n] ? bonesObj[n].getWorldPosition(_pw) : null, dt);
  for (const C of PCREW.list) if (C.role.k === 'swim' && C.g.visible) surfaceHits(C, n => { C.bones[n].getWorldPosition(_pw); return _pw; }, dt);
  const S = POOL.sp; let any = false; const h = Math.min(dt, 0.05);
  for (let i = 0; i < S.n; i++) { if (S.life[i] <= 0) continue; any = true; S.life[i] -= h; S.vel[3 * i + 1] -= 9.8 * h;
    S.pos[3 * i] += S.vel[3 * i] * h; S.pos[3 * i + 1] += S.vel[3 * i + 1] * h; S.pos[3 * i + 2] += S.vel[3 * i + 2] * h;
    if ((S.pos[3 * i + 1] < POOL.wy && S.vel[3 * i + 1] < 0) || S.life[i] <= 0) { S.life[i] = 0; S.pos[3 * i + 1] = -50; } }
  if (any || S.was) S.P.geometry.attributes.position.needsUpdate = true; S.was = any;
  const R = POOL.rings;
  R.d.forEach((d, k) => { if (d.t > 2.2) return; d.t += h; const s = (0.25 + d.t * 0.9) * d.s, f = Math.max(0, 1 - d.t / 2.2);
    _fm.compose(_fv.set(d.x, POOL.wy + 0.004, d.z), _fq2.identity(), _fs.set(s * (0.3 + f), 1, s * (0.3 + f))); R.I.setMatrixAt(k, _fm); });
  R.I.instanceMatrix.needsUpdate = true; R.I.material.opacity = 0.5;
  stepRace(dt);

}
// ---- routes round the deck: she walks round the pool, never across it
function deckPath(ax, az, bx, bz) {
  const R = [POOL.X0 - 0.65, POOL.X1 + 0.65, POOL.Z0 - 0.55, POOL.Z1 + 0.95], O = [[POOL.X0 - 0.32, POOL.X1 + 0.32, POOL.Z0 - 0.32, POOL.Z1 + 0.32], [-2.15, 0.95, POOL.Z1, POOL.Z1 + 0.65], [1.4, 2.2, -7.6, -5.9]];
  const hits = (x0, z0, x1, z1) => { for (let k = 0; k <= 24; k++) { const f = k / 24, x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f; for (const o of O) if (x > o[0] && x < o[1] && z > o[2] && z < o[3]) return true; } return false; };
  if (!hits(ax, az, bx, bz)) return [[bx, bz]];
  const C = [[R[0], R[2]], [R[1], R[2]], [R[1], R[3]], [R[0], R[3]]], d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let best = null, bl = 1e9;
  for (const c of C) if (!hits(ax, az, c[0], c[1]) && !hits(c[0], c[1], bx, bz)) { const l = d([ax, az], c) + d(c, [bx, bz]); if (l < bl) { bl = l; best = [c]; } }
  if (!best) for (const c of C) for (const e of C) if (c !== e && !hits(ax, az, c[0], c[1]) && !hits(c[0], c[1], e[0], e[1]) && !hits(e[0], e[1], bx, bz)) { const l = d([ax, az], c) + d(c, e) + d(e, [bx, bz]); if (l < bl) { bl = l; best = [c, e]; } }
  return [...(best || []), [bx, bz]].map(p => p);
}
// walk steps to a spot on the deck, planned from wherever she will be when they start
const walkTo = (x, z) => ({fn: () => { ACT.q.unshift(...deckPath(ROOT.x, ROOT.z, x, z).map(p => ({walk: p}))); }});
const LANE4 = 1.8, LADDER_IN = () => [POOL.X1 - 0.42, POOL.ladder[1]];
// getting out of whatever she's in, back to standing on the deck (or still in the water when the next thing is in it)
function poolLeave(water) {
  const q = [], from = ACT.from;
  if (ACT.at === 'water' && !water) q.push({swim: LADDER_IN(), m: 'swimbreast', v: 0.75}, {face: Math.PI / 2}, {move: [POOL.X1 + 0.48, POOL.ladder[1]], t: 3.6, motion: 'ladderout', fy: 0, at: null, ease: k => kf(k, [[0, 0], [0.55, 0.08], [0.85, 0.7], [1, 1]])}, {play: 'idle', t: 0.2});
  if (ACT.at === 'lounger') q.push({play: 'still', t: 0.3}, {move: from, t: 1.4, motion: 'idle', fy: 0, at: null});
  if (ACT.at === 'seat') q.push({move: from, t: 1.0, motion: 'idle', seat: 0, at: null});
  if (ACT.at === 'edge' && !water) q.push({move: from, t: 1.1, motion: 'idle', at: null});
  if (ACT.at === 'block') q.push({move: [ROOT.x, POOL.Z1 + 0.95], t: 0.9, motion: 'walk', fy: 0, at: null});
  if (ACT.at === 'board') q.push({walk: [POOL.boardTip[0], -6.55]}, {face: Math.PI}, {move: [POOL.boardTip[0], -7.75], t: 1.2, motion: 'walk', fy: 0, at: null});
  if (['deck'].includes(ACT.at)) ACT.at = null;
  return q;
}
// into the water: sit down on the edge and slide in (from the edge, just slide in)
function enterWater(z = 2.0) {
  if (ACT.at === 'water') return [];
  const x = POOL.X1, inS = [{move: [x - 0.45, ACT.at === 'edge' ? ROOT.z : z], t: 1.3, motion: 'tread', fy: POOL.wy, at: 'water'}];
  if (ACT.at === 'edge') return inS;
  return [walkTo(x + 0.45, z), {face: -Math.PI / 2}, {fn: () => { ACT.from = [x + 0.45, z]; }}, {move: [x + 0.12, z], t: 1.0, motion: 'pooledge', at: 'edge'}, {play: 'pooledge', t: 0.8}, ...inS];
}
// a jump or dive from the edge of lane 4 at the near end, out toward the deep
function edgeJump(m, dist, T, ease) {
  const x = LANE4, z0 = POOL.Z1 + 0.14;
  return [walkTo(x, POOL.Z1 + 0.75), {face: Math.PI}, {move: [x, z0], t: 0.6, motion: 'idle'}, {play: 'idle', t: 0.25},
    {move: [x, z0 - dist], t: T, motion: m, ease, at: 'air'}, {fn: () => { ACT.fy = POOL.wy; ACT.at = 'water'; }}];
}
const DIVE_E = k => kf(k * 3.3, [[0, 0], [0.8, 0], [0.9, 0.12], [1.5, 1.7], [1.9, 2.3], [2.4, 2.75], [3.3, 3.1]]) / 3.1;
const JUMP_E = T => k => kf(k * T, [[0, 0], [0.5, 0], [0.7, 0.25], [1.15, 0.85], [1.5, 1], [T, 1]]);
function poolGo(name) {
  if (!POOL.on || !SK) return;
  if (world) exitPhysics();
  if (POOL.race && name !== 'race') POOL.race = null;
  const W_ = new Set(['umoon', 'uwallwh', 'upiggy', 'udip', 'ufloat', 'uswimto', 'freestyle', 'breast', 'back', 'tread', 'float', 'splash', 'wallhang', 'climbout', 'getin', 'splashwar']);
  const water = W_.has(name), q = poolLeave(water);
  const laps = (m, v, n = 2) => { const r = [{swim: [LANE4, POOL.Z1 - 0.7], m, v}]; for (let k = 0; k < n; k++) r.push({swim: [LANE4, POOL.Z0 + 0.7], m, v}, {swim: [LANE4, POOL.Z1 - 0.7], m, v}); return [...r, {play: 'tread'}]; };
  const L = POOL.loungers[1], lz = L.z, side = [L.x + 0.1, lz + 0.74];
  const P = {
    getin: [...enterWater(), {play: 'tread'}],
    freestyle: [...enterWater(), ...laps('swimfree', 1.1)],
    breast: [...enterWater(), ...laps('swimbreast', 0.8)],
    back: [...enterWater(), ...laps('swimback', 0.9)],
    tread: [...enterWater(), {play: 'tread'}],
    float: [...enterWater(), {play: 'floatback'}],
    splash: [...enterWater(), {play: 'splashplay'}],
    wallhang: [...enterWater(), {swim: [POOL.X1 - 0.36, 1.2], m: 'swimbreast', v: 0.7}, {face: Math.PI / 2}, {play: 'wallhang'}],
    climbout: ACT.at === 'water' ? [] : [{fn: () => showHint('She is not in the pool', 1500)}],
    dive: [...edgeJump('dive', 3.1, 3.3, DIVE_E), {swim: [LANE4, -1.4], m: 'swimfree', v: 1.0}, {play: 'tread'}],
    cannonball: [...edgeJump('cannonball', 1.0, 3.0, JUMP_E(3.0)), {play: 'tread'}],
    pencil: [...edgeJump('pencil', 0.8, 3.0, JUMP_E(3.0)), {play: 'tread'}],
    board: [walkTo(POOL.X1 + 0.65, -7.75), {walk: [POOL.boardTip[0], -7.75]}, {face: 0}, {move: [POOL.boardTip[0], -6.55], t: 1.4, motion: 'walk', fy: 0.5, at: 'board'}, {walk: POOL.boardTip}, {face: 0}, {play: 'idle', t: 0.6},
      {move: [POOL.boardTip[0], POOL.boardTip[1] + 3.4], t: 3.8, motion: 'boarddive', at: 'air', ease: k => kf(k * 3.8, [[0, 0], [1.0, 0], [1.45, 0.5], [2.05, 1.3], [3.0, 2.6], [3.8, 3.4]]) / 3.4},
      {fn: () => { ACT.fy = POOL.wy; ACT.at = 'water'; }}, {swim: [LANE4, 0.6], m: 'swimbreast', v: 0.8}, {play: 'tread'}],
    sunback: [walkTo(side[0], side[1]), {face: -Math.PI / 2}, {fn: () => { ACT.from = side.slice(); }}, {move: [L.hinge - 0.12, lz], t: 1.6, motion: 'sunback', fy: 0.36, at: 'lounger'}, {play: 'sunback'}],
    sunfront: [walkTo(side[0], side[1]), {face: Math.PI / 2}, {fn: () => { ACT.from = side.slice(); }}, {move: [L.hinge - 0.1, lz], t: 1.6, motion: 'sunfront', fy: 0.36, at: 'lounger'}, {play: 'sunfront'}],
    sip: [walkTo(L.x - 0.35, lz + 0.8), {face: 0}, {fn: () => { ACT.from = [L.x - 0.35, lz + 0.8]; }}, {move: [L.x - 0.35, lz + 0.12], t: 1.1, motion: 'sit', seat: 1, seatY: 0.36, at: 'seat'}, {play: 'boothsip'}],
    edge: [walkTo(POOL.X1 + 0.45, 1.2), {face: -Math.PI / 2}, {fn: () => { ACT.from = [POOL.X1 + 0.45, 1.2]; }}, {move: [POOL.X1 + 0.12, 1.2], t: 1.1, motion: 'pooledge', at: 'edge'}, {play: 'pooledge'}],
    sunscreen: [walkTo(POOL.X1 + 0.5, 0.35), {face: 0}, {play: 'lotion'}],
    selfie: [walkTo(0.2, 4.9), {face: 0}, {play: 'selfie'}],
    beachball: [walkTo(-1.2, 5.1), {face: 0}, {play: 'beachball'}],
    race: raceSteps(),
    kiss: kissSteps(),
    splashwar: name === 'splashwar' ? splashWarSteps() : null,
    pushin: name === 'pushin' ? pushSteps() : null,
    umoon: [...enterWater(), {swim: [0.4, 0.8], m: 'swimbreast', v: 0.7}, {face: 0}, {play: 'tread', t: 0.6}, {fn: () => { camHug(true, 'umoon'); camSfx('umoon', [[2, 'wh:Look at all the stars.'], [7, 'love']]); }}, {play: 'umoon'}],
    uwallwh: [...enterWater(), {swim: [POOL.X1 - 0.36, 1.2], m: 'swimbreast', v: 0.7}, {face: Math.PI / 2}, {play: 'wallhang', t: 0.5}, {fn: () => { camHug(true, 'uwallwh'); camSfx('uwallwh', [[1.5, 'wh:Come closer. I have a secret.'], [4.5, 'giggle']]); }}, {play: 'uwallwh'}],
    utowel: [walkTo(POOL.X1 + 0.7, 1.4), {face: Math.PI / 2}, {fn: () => { camHug(true, 'utowel'); camSfx('utowel', [[0.6, 'say:You are shivering!'], [3, 'giggle'], [5, 'wh:Better?']]); }}, {play: 'utowel'}],
    ulotion2: [walkTo(POOL.X1 + 0.7, 0.35), {face: 0}, {fn: () => { camHug(true, 'ulotion2'); camSfx('ulotion2', [[0.6, "say:Hold still, or you'll burn."], [2.5, 'hum'], [8, 'hum']]); }}, {play: 'ulotion2'}],
    uedge: [walkTo(POOL.X1 + 0.45, 1.2), {face: -Math.PI / 2}, {fn: () => { ACT.from = [POOL.X1 + 0.45, 1.2]; }}, {move: [POOL.X1 + 0.12, 1.2], t: 1.1, motion: 'pooledge', at: 'edge'}, {play: 'pooledge', t: 0.4},
      {fn: () => { camHug(true, 'uedge'); camSfx('uedge', [[1.5, 'wh:Look at that sky.'], [5, 'sigh'], [12, 'wh:I could stay here forever.']]); }}, {play: 'uedge'}],
    upiggy: [...enterWater(), {swim: [0.4, POOL.Z0 + 1.2], m: 'swimbreast', v: 0.7}, {face: 0}, {play: 'tread', t: 0.5}, {fn: () => { camHug(true, 'upiggy'); camSfx('upiggy', [[0.8, 'say:Giddy up!'], [3, 'laugh'], [7, 'giggle']]); }}, {play: 'upiggy'}],
    udip: [...enterWater(), {swim: [0.4, 0.4], m: 'swimbreast', v: 0.7}, {face: 0}, {play: 'tread', t: 0.5}, {fn: () => { camHug(true, 'udip'); camSfx('udip', [[0.4, 'say:Hold your breath!'], [2.2, 'splash'], [5.7, 'splash'], [6.2, 'laugh']]); }}, {play: 'udip'}],
    ufloat: [...enterWater(), {swim: [0.4, 0.8], m: 'swimbreast', v: 0.7}, {face: 0}, {play: 'tread', t: 0.6}, {fn: () => { camHug(true, 'ufloat'); camSfx('ufloat', [[2, "wh:Don't let go."], [6, 'giggle']]); }}, {play: 'ufloat'}],
    uswimto: [...enterWater(), {swim: [-1.2, 0.6], m: 'swimbreast', v: 0.7}, {face: Math.PI / 2}, {play: 'tread', t: 0.5}, {fn: () => { camHug(true, 'uswimto'); camSfx('uswimto', [[1, 'laugh'], [7.4, 'giggle']]); }}, {play: 'uswimto'}],
    centre: [walkTo(1.0, 4.6), {face: 0}, {play: 'idle', t: 0.1}]}[name];
  if (name === 'climbout' && ACT.at === 'water') { ACT.q = q.concat(poolLeave(false)); ACT.cur = null; return; }
  if (!P) return;
  ACT.q = q.concat(P); ACT.cur = null; AUTOW.on = false;
}
// ---- the race: two lengths, against the women swimming laps, from the blocks
// ---- the kiss: she sits down on the edge beside the woman sitting there with her feet in the water
function kissSteps() {
  const C = PCREW.list.find(c => c.role.k === 'edge');
  if (!C || !PCREW.on) return [{fn: () => showHint('Turn on the other swimmers and sunbathers first', 2200)}];
  const x = C.x, z = C.z + 0.5;
  return [walkTo(x - 0.33, z), {face: Math.PI / 2}, {fn: () => { ACT.from = [x - 0.33, z]; }}, {move: [x, z], t: 1.1, motion: 'pooledge', at: 'edge'}, {play: 'pooledge', t: 0.8},
    {fn: () => kissSet(C, [x, z], [0, 1], 'edgekiss', 'edge')}, {play: 'edgekiss'}];
}
// ---- a splash war: she swims over to one of the women doing laps, who stops and turns to face her
function splashWarSteps() {
  const C = PCREW.list.find(c => c.role.k === 'swim' && c.role.lane > 0) || PCREW.list.find(c => c.role.k === 'swim');
  if (!C || !PCREW.on) return [{fn: () => showHint(PERF.on ? 'Turn off Performance mode to have swimmers in the pool' : 'Turn on the other swimmers and sunbathers first', 2400)}];
  const z = Math.max(POOL.Z0 + 1.3, Math.min(POOL.Z1 - 1.3, C.z)), x = C.x + 1.3 < POOL.X1 - 0.45 ? C.x + 1.3 : C.x - 1.3;
  C.hold = {t: time, yaw: Math.atan2(x - C.x, 0)}; C.z = z;
  return [...enterWater(), {swim: [x, z], m: 'swimbreast', v: 0.8}, {face: Math.atan2(C.x - x, 0)}, {play: 'tread', t: 0.6},
    {fn: () => { C.hold.t = time; kissSet(C, [x, z], null, 'splashwar', 'water'); }}, {play: 'splashwar'}];
}
// ---- push her in: she creeps up behind the woman sitting on the edge and gives her a gentle push into the water
function pushSteps() {
  const C = PCREW.list.find(c => c.role.k === 'edge');
  if (!C || !PCREW.on) return [{fn: () => showHint('Turn on the other swimmers and sunbathers first', 2200)}];
  const x = C.x - Math.sin(C.yaw) * 0.5, z = C.z - Math.cos(C.yaw) * 0.5;
  return [walkTo(x - Math.sin(C.yaw) * 0.45, z - Math.cos(C.yaw) * 0.45), {face: C.yaw}, {move: [x, z], t: 0.9, motion: 'walk'}, {play: 'idle', t: 0.4},
    {fn: () => kissSet(C, [x, z], null, 'pushin', null, {b: C.b})}, {play: 'pushin'}];
}
function raceSteps() {
  const lx = -0.6, bz = POOL.Z1 + 0.3, V = 1.4;
  return [walkTo(lx, POOL.Z1 + 0.95), {face: Math.PI}, {move: [lx, bz], t: 0.9, motion: 'walk', fy: 0.38, at: 'block'}, {play: 'idle', t: 0.3},
    {fn: () => { POOL.race = {st: 'call', t0: time, fin: [], me: null}; showHint('Swimmers to the start…', 1800); }},
    {until: () => !POOL.race || POOL.race.st !== 'call' || PCREW.list.filter(C => C.role.k === 'swim').every(C => C.rs === 'wait') || time - POOL.race.t0 > 14},
    {fn: () => { if (!POOL.race) return; POOL.race.st = 'marks'; POOL.race.go = time + 2.2; showHint('Take your marks…', 1800); SFX.beep?.(660, 0.15); }},
    {wait: 2.2}, {fn: () => { if (POOL.race) { POOL.race.st = 'go'; POOL.race.go = time; } showHint('GO!', 900); SFX.beep?.(990, 0.35); }},
    {move: [lx, bz - 3.1], t: 3.3, motion: 'dive', ease: DIVE_E, at: 'air'}, {fn: () => { ACT.fy = POOL.wy; ACT.at = 'water'; }},
    {swim: [lx, POOL.Z0 + 0.55], m: 'swimfree', v: V}, {swim: [lx, POOL.Z1 - 0.5], m: 'swimfree', v: V},
    {fn: () => raceFinish('me')}, {fn: () => { const r = POOL.race; ACT.q.unshift({play: r && r.fin[0] === 'me' ? 'racewin' : 'tread', t: 5}, {play: 'tread'}); }}];
}
function raceFinish(who) {
  const r = POOL.race; if (!r || r.fin.includes(who)) return; r.fin.push(who);
  if (who === 'me') { const p = r.fin.length, n = 1 + PCREW.list.filter(C => C.role.k === 'swim').length; r.me = p;
    showHint(p === 1 ? 'She won the race!' : `She came ${['', 'first', 'second', 'third', 'fourth'][p]} of ${n}`, 3000); if (p === 1) SFX.revive?.(); }
}
function stepRace(dt) {
  const r = POOL.race; if (!r) return;
  if (r.st === 'go' && r.fin.length > PCREW.list.filter(C => C.role.k === 'swim').length && time - r.go > 4) { r.st = 'done'; r.end = time; }
  if (r.st === 'done' && time - r.end > 6) { POOL.race = null; for (const C of PCREW.list) if (C.role.k === 'swim') C.rs = null; }
}
// ---- swimming with the keys: in the water W swims forward (breaststroke, crawl with Shift), A and D turn,
// letting go treads water; Space splashes; E swims over to the ladder and climbs out
let kSwim = false;
function swimKeys(dt, f, t) {
  const u = SK.pelvis.u;
  if (f || t) { ACT.q = []; ACT.cur = null; AUTOW.on = false; }
  if (t) ACT.yaw += t * 1.3 * dt;
  const want = f > 0 ? (KEYS.shift ? 1.2 : 0.8) * u : 0;
  kSpd += Math.max(-1.5 * u * dt, Math.min(1.2 * u * dt, want - kSpd)); if (kSpd < 0) kSpd = 0;
  if (kSpd > 0.02 * u) { const m = 0.42; ROOT.x = Math.max(POOL.X0 + m, Math.min(POOL.X1 - m, ROOT.x + Math.sin(ACT.yaw) * kSpd * dt)); ROOT.z = Math.max(POOL.Z0 + m, Math.min(POOL.Z1 - m, ROOT.z + Math.cos(ACT.yaw) * kSpd * dt));
    actMotion(KEYS.shift ? 'swimfree' : 'swimbreast'); kSwim = true; }
  else if (kSwim) { kSwim = false; kSpd = 0; actMotion('tread'); }
  else if (t && !ACT.cur && !['tread', 'floatback', 'splashplay'].includes(G.motion)) actMotion('tread');
}
function initPool() {
  $('pooltog')?.addEventListener('change', e => setPool(e.target.checked));
  $('poolacts')?.addEventListener('click', e => { const b = e.target.closest('[data-pool]'); if (b) poolGo(b.dataset.pool); });
  $('poolcrew')?.addEventListener('change', e => { PCREW.on = e.target.checked; localStorage.setItem('bc_pcrew', PCREW.on ? '1' : '0'); if (PCREW.on && !PCREW.list.length) PCREW.tried = false; });
  $('poolcrewnew')?.addEventListener('click', () => { if (!POOL.on) return; PCREW.on = true; if ($('poolcrew')) $('poolcrew').checked = true; localStorage.setItem('bc_pcrew', '1'); buildPoolCrew(); });
  if ($('poolcrew')) $('poolcrew').checked = PCREW.on;
  for (const id of ['bedtog', 'clubtog']) $(id)?.addEventListener('change', e => { if (e.target.checked && POOL.on) setPool(false); });
  if (localStorage.getItem('bc_pool') === '1' && !['bc_bed', 'bc_club'].some(k => localStorage.getItem(k) === '1')) setPool(true);
}

// ---- the other women at the pool: one sunbathing, one sitting on the edge with her feet in, two swimming laps
// (and racing her when she asks). Built the same way as the dancers, in swimwear, curvy and hourglass figures.
const PCREW = {list: [], busy: false, on: localStorage.getItem('bc_pcrew') !== '0', tried: false};
const PCREW_BODY = ['Curvy', 'Ideal', 'Curvy', 'Ideal'];
function poolRoles() {
  const L = POOL.loungers, A = [
    {k: 'lounge', m: 'sunback', x: L[3].hinge + 0.12, z: L[3].z, yaw: Math.PI / 2, b: 0.36},
    {k: 'edge', m: 'pooledge', x: POOL.X0 - 0.12, z: -2.6, yaw: Math.PI / 2, b: 0},
    {k: 'swim', lane: -1.8, m: 'swimbreast', v: 0.72},
    {k: 'swim', lane: 0.6, m: 'swimfree', v: 1.0}];
  return PERF.on ? A.slice(0, 2) : A;
}
// copies of her: the same body, height, hair style, make-up and drawing on the skin (the Draw layer is one texture,
// shared); only the skin tone, the hair colour and the shape of the face are different for each
function dupLooks(n) {
  const sk = [...SWATCH.skin].filter(c => c !== S.p.skin).sort(() => Math.random() - 0.5), hc = [...SWATCH.hair].filter(c => c !== S.p.hair).sort(() => Math.random() - 0.5);
  const fc = [...CREW_FACE, 'Soft', 'Sharp', 'Elfin', 'Doll-like', 'Fresh-faced', 'Full lips'].filter(f => FACE_PRESETS[f]).sort(() => Math.random() - 0.5);
  return i => {
    S.p.skin = sk[i % sk.length]; S.p.hair = hc[i % hc.length]; S.p.braidLen = 0.2 + Math.random() * 0.75;
    for (const k of FACE_KEYS()) S.p[k] = MHB.MH_P[k];
    S.p.face = 'none'; S.p.faceAmt = MHB.MH_P.faceAmt; Object.assign(S.p, FACE_PRESETS[fc[i % fc.length]]);
    for (const k of FACE_KEYS()) if (typeof S.p[k] === 'number') S.p[k] = clampF(S.p[k] + gauss() * 0.05);
    S.p.faceAge = Math.max(-0.2, S.p.faceAge ?? 0);
  };
}
async function buildPoolCrew() {
  if (CREW.busy || PCREW.busy || !bodyMesh || !POOL.built) return;
  PCREW.busy = true; PCREW.tried = true;
  for (const C of PCREW.list) { C.g.parent?.remove(C.g); for (const m of C.mats) m.dispose(); for (const g of C.geos) g.dispose(); } PCREW.list = [];
  // base layer off for everyone at the pool, except the friend on the edge who sits and kisses her (she keeps a swimsuit on)
  const roles = poolRoles(); let ri = 0;
  const looks = await crewLooks(roles.length, [...PCREW_BODY], () => { S.p.base = roles[ri++]?.k === 'edge' ? choose(['bikini', 'swim', 'sport']) : 'none'; S.p.top = 'none'; S.p.bottom = 'none'; }, 'Her look-alikes are coming to the pool…', dupLooks(roles.length));
  looks.forEach((C, i) => {
    const R = roles[i]; C.role = R; C.m = R.m; C.t0 = time - Math.random() * 20; C.prev = null;
    if (R.k === 'swim') { C.x = R.lane; C.z = POOL.Z0 + 1 + Math.random() * (POOL.Z1 - POOL.Z0 - 2); C.dir = Math.random() < 0.5 ? 1 : -1; C.yaw = C.dir > 0 ? 0 : Math.PI; C.v = R.v * (0.92 + Math.random() * 0.16); C.turn = 0; if (C.U?.uWet) C.U.uWet.value = 1; }
    else { C.x = R.x; C.z = R.z; C.yaw = R.yaw; }
    POOL.grp.add(C.g); PCREW.list.push(C);
  });
  PCREW.busy = false;
}
function stepPoolCrew(dt) {
  if (POOL.on && PCREW.on && !PCREW.list.length && !PCREW.busy && !CREW.busy && !PCREW.tried && bodyMesh && !first && strands.length && performance.now() > (PCREW.at ??= performance.now() + 2500) && !ACT.cur && !ACT.q.length && !ACT.at) buildPoolCrew();
  for (const C of PCREW.list) C.g.visible = POOL.on && PCREW.on;
  if (!POOL.on || !PCREW.on) return;
  const r = POOL.race;
  for (const C of PCREW.list) {
    const u = C.u;
    if (C.role.k === 'swim' && C.hold && KISS.C !== C && time - C.hold.t > 45) C.hold = null;
    if (C.role.k === 'swim' && C.hold) {
      // stopped to play with her: treading water where she is, turned toward her
      if (KISS.C !== C && C.m !== 'tread') { C.prev = {m: C.m, t0: C.t0}; C.m = 'tread'; C.t0 = time; }
      C.yaw += wrapA(C.hold.yaw - C.yaw) * Math.min(1, dt * 3); C.b = POOL.wy;
    } else if (C.role.k === 'swim') {
      // laps up and down the lane, turning at each wall; called to the start for a race, then racing
      let v = C.v, want = C.role.m, goal = C.dir > 0 ? POOL.Z1 - 0.75 : POOL.Z0 + 0.75;
      if (r && (r.st === 'call' || r.st === 'marks') && C.rs !== 'wait') { C.rs = 'go2'; if (C.dir < 0) { C.dir = 1; C.turn = 1; } goal = POOL.Z1 - 0.6; if (C.z > goal - 0.05 && !C.turn) { C.rs = 'wait'; C.turn = C.dir > 0 ? 1 : 0; C.dir = -1; } }
      if (C.rs === 'wait') { want = 'tread'; v = 0; if (r && r.st === 'go' && time - r.go > 0.35 + Math.random() * 0.1) { C.rs = 'race'; C.v = 1.02 + Math.random() * 0.23; C.leg = 0; C.t0 = time; } }
      if (C.rs === 'race') { want = 'swimfree'; v = C.v * 1.1; goal = C.dir > 0 ? POOL.Z1 - 0.5 : POOL.Z0 + 0.55;
        if (C.leg === 1 && C.dir > 0 && C.z >= goal - 0.02) { raceFinish(C); C.rs = 'fin'; } }
      if (C.rs === 'fin') { want = 'tread'; v = 0; if (!r) C.rs = null; }
      if (want !== C.m) { C.prev = {m: C.m, t0: C.t0}; C.m = want; C.t0 = time; }
      if (C.turn > 0) { C.turn = Math.max(0, C.turn - dt / 1.2); v *= 0.25; }
      else if (v > 0 && (C.dir > 0 ? C.z >= goal : C.z <= goal)) { C.dir = -C.dir; C.turn = 1; if (C.rs === 'race') C.leg = (C.leg || 0) + 1; }
      C.z += C.dir * v * dt; C.z = Math.max(POOL.Z0 + 0.5, Math.min(POOL.Z1 - 0.45, C.z));
      const want_y = C.dir > 0 ? 0 : Math.PI; C.yaw += wrapA(want_y - C.yaw) * Math.min(1, dt * (C.turn > 0 ? 2.6 : 4));
      C.b = POOL.wy;
    } else C.b = C.role.b;
    if (KISS.C === C) { pairStep(C, C.role.m); if (KISS.C !== C) C.hold = null; }
    const p = crewSample(C.m, C.t0, C); if (!p) continue;
    const bl = C.prev ? s3(Math.min(1, (time - C.t0) / 0.8)) : 1, q = bl < 1 ? crewSample(C.prev.m, C.prev.t0, C) : null; if (bl >= 1) C.prev = null;
    crewFK(C, p, q, bl);
    // where she sits: hips held in the water (or on the edge) for a move that says so, otherwise resting on the lounger
    const P = C.P;
    if (p.sw !== undefined) { const sw = q && q.sw !== undefined ? q.sw + (p.sw - q.sw) * bl : p.sw, d = sw * u - P.pelvis.y; for (const n of A.BONES) P[n].y += d; }
    else { let low = Infinity; for (const n of A.MAIN_BONES) low = Math.min(low, P[n].y - (n.startsWith('foot') ? 0.065 : n === 'head' ? 0.1 : 0.05) * u); for (const n of A.BONES) P[n].y -= low; }
    C.g.position.set(C.x, C.b, C.z); C.g.rotation.set(0, C.yaw, 0);
    for (const n of A.BONES) { const b = C.bones[n]; b.position.copy(P[n]); b.quaternion.copy(C.D[n]).multiply(C.RQ[n]); }
    crewHair(C);
  }
}

// ---------------- playing together: pair moves with her look-alike friend ----------------
function mixInto(r, k, tg) { if (k <= 0) return r; for (const n in tg) r[n] = lerp3(r[n], tg[n], Math.min(1, k)); return r; }
// the same pose seen in a mirror: left and right swapped
function mirrorP(p) {
  const r = {}; for (const n in p.r) { const v = p.r[n], m = n.endsWith('_L') ? n.slice(0, -2) + '_R' : n.endsWith('_R') ? n.slice(0, -2) + '_L' : n; r[m] = [v[0], -v[1], -v[2]]; }
  p.r = r; if (p.off) p.off = [-p.off[0], p.off[1], p.off[2]]; if (p.roll) p.roll = -p.roll; if (p.yaw) p.yaw = -p.yaw; return p;
}
// a tickle fight, sitting side by side (s 1: the other one is on her left): six seconds tickling her, leaning in
// with both hands at her side and fingers going, then six being tickled, squirming away with elbows clamped in
// and knees coming up, helpless with laughter
function tickleP(lt, s) {
  const c = lt % 12, me = kf(c, [[0, 0], [0.6, 1], [5.4, 1], [6, 0], [12, 0]]), her = kf(c, [[0, 0], [6, 0], [6.6, 1], [11.4, 1], [12, 0]]), st = Math.min(1, lt / 0.6);
  const w = Math.sin(lt * 26), bo = Math.abs(Math.sin(lt * 11)), p = MOTIONS.sitpair(time), r = p.r;
  const TK = {ab: [0.15, 0.35, -0.28], ch: [0.12, 0.55, -0.17], L: [-0.3, 0, -0.4], fL: -1.3, R: [-0.6, 0, 1.05], fR: -0.4};
  mixInto(r, me * st, {abdomen: TK.ab, chest: TK.ch, neck: [0.05, 0.2, 0], head: [0.1, 0.35, -0.1],
    upperArm_L: [TK.L[0], TK.L[1], TK.L[2] + 0.05 * w], forearm_L: [TK.fL + 0.12 * w, 0, 0], hand_L: [0.2 + 0.2 * w, 0, 0],
    upperArm_R: [TK.R[0], TK.R[1], TK.R[2] - 0.05 * w], forearm_R: [TK.fR - 0.12 * w, 0, 0], hand_R: [0.2 - 0.2 * w, 0, 0]});
  mixInto(r, her * st, {abdomen: [0.15 + 0.06 * bo, -0.15, 0.18], chest: [0.12 + 0.05 * bo, -0.2, 0.12], neck: [0.1, 0, 0], head: [-0.15 - 0.1 * bo, -0.4, 0.15],
    upperArm_L: [-0.35, 0, 0.05], forearm_L: [-2.0, 0, 0], hand_L: [0.4, 0, 0], upperArm_R: [-0.5, 0, -0.02], forearm_R: [-2.1, 0, 0], hand_R: [0.4, 0, 0],
    thigh_L: [-1.75 - 0.15 * bo, 0, 0.12], thigh_R: [-1.75 - 0.15 * Math.abs(Math.sin(lt * 11 + 1.5)), 0, -0.05], shin_L: [1.7, 0, 0], shin_R: [1.7, 0, 0]});
  p.laugh = 0.35 + 0.6 * Math.max(me * 0.7, her); p.br = p.br * (1 - her) + 0.5 * bo * her; if (s < 0) p.sw = 0.12;
  return s > 0 ? p : mirrorP(p);
}
// whisper and giggle, sitting side by side (the other one on her left): leaning in to whisper in her ear behind a
// cupped hand, then both of them giggling, fingertips over their mouths, and settling back
const whisperK = lt => Math.min(1, lt) * kf(lt % 10, [[0, 0], [1, 1], [3.6, 1], [4.3, 0], [10, 0]]);
function whisperP(lt, s, me) {
  const c = lt % 10, kw = whisperK(lt), kg = kf(c, [[3.6, 0], [4.1, 1], [7.2, 1], [7.9, 0]]), bo = Math.abs(Math.sin(lt * 15)) * kg, p = MOTIONS.sitpair(time), r = p.r;
  if (me) mixInto(r, kw, {abdomen: [0.05, 0.15, -0.1], chest: [0.05, 0.3, -0.12], neck: [0, 0.35, -0.1], head: [0.05, 0.7, 0.05],
    upperArm_L: [-1.2, 0, 0.4], forearm_L: [-2.3, 0, 0], hand_L: [0.2, 0, 0]});
  else mixInto(r, kw, {neck: [0, 0.1, 0], head: [0.02, 0.15, 0.12]});
  mixInto(r, kg, {abdomen: [0.12 + 0.04 * bo, -0.1, 0.06], chest: [0.1 + 0.05 * bo, -0.15, 0.05], head: [0.12 + 0.06 * bo, me ? 0.35 : -0.35, 0.1],
    upperArm_R: [-1.25, 0, 0.45], forearm_R: [-2.3 + 0.06 * bo, 0, 0], hand_R: [0.25, 0, 0]});
  p.laugh = 0.25 + (me ? 0.6 : 0.75) * kg; p.br = p.br * (1 - kg) + 0.4 * bo; if (!me) p.sw = 0.12;
  return s > 0 ? p : mirrorP(p);
}
// a slow dance, face to face: swaying from foot to foot, her hands on her friend's waist, her friend's arms round
// her neck, heads resting to one side; then a twirl under her raised hand, and a dip, and swaying again
function slowP(lt, lead) {
  const c = lt % 24, sw = Math.sin(lt * TAU / 4), st = Math.min(1, lt / 1.2), p = MOTIONS.idle(time), r = p.r;
  const tw = kf(c, [[15.4, 0], [16.1, 1], [18.9, 1], [19.5, 0]]), dip = kf(c, [[19.8, 0], [20.9, 1], [22.6, 1], [23.7, 0]]), hold = st * (1 - tw) * (1 - dip);
  const legs = {thigh_L: [-0.04, 0, 0.05 + 0.04 * sw], thigh_R: [-0.04, 0, -0.05 + 0.04 * sw], shin_L: [0.12 + 0.1 * Math.max(0, -sw), 0, 0], shin_R: [0.12 + 0.1 * Math.max(0, sw), 0, 0]};
  if (lead) {
    mixInto(r, st, legs);
    mixInto(r, hold, {pelvis: [0, 0, 0.04 * sw], chest: [0.04, 0, -0.02 * sw], neck: [0.05, 0.3, 0.1], head: [0.08, 0.35, 0.15],
      upperArm_L: [-0.6, -0.5, 0], forearm_L: [-0.2, 0, 0], hand_L: [0.1, 0, 0], upperArm_R: [-0.6, 0.5, 0], forearm_R: [-0.2, 0, 0], hand_R: [0.1, 0, 0]});
    mixInto(r, tw, {upperArm_R: [-2.75, 0, -0.1], forearm_R: [-0.45, 0, 0], upperArm_L: [-0.2, 0, 0.2], forearm_L: [-0.3, 0, 0], head: [0.15, 0, 0]});
    mixInto(r, dip, {abdomen: [0.28, 0, 0], chest: [0.2, 0, 0], head: [0.25, 0, 0], upperArm_L: [-0.95, 0, 0.3], forearm_L: [-0.5, 0, 0], upperArm_R: [-0.9, 0, -0.65], forearm_R: [-0.3, 0, 0],
      thigh_L: [-0.35, 0, 0.08], shin_L: [0.6, 0, 0], thigh_R: [0.15, 0, -0.08], shin_R: [0.2, 0, 0]});
    p.off = [0.035 * sw * (1 - tw), 0, 0];
  } else {
    mixInto(r, st, legs);
    mixInto(r, hold, {pelvis: [0, 0, -0.04 * sw], chest: [0.04, 0, 0.02 * sw], neck: [0.05, 0.3, 0.1], head: [0.08, 0.35, 0.15],
      upperArm_L: [-1.3, -0.6, -0.5], forearm_L: [-0.7, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-1.3, 0.6, 0.5], forearm_R: [-0.7, 0, 0], hand_R: [0.2, 0, 0]});
    mixInto(r, tw, {upperArm_L: [-2.8, 0, 0.1], forearm_L: [-0.4, 0, 0], upperArm_R: [-0.3, 0, -1.0], forearm_R: [-0.2, 0, 0], thigh_R: [-0.2, 0, 0], shin_R: [0.5, 0, 0], foot_R: [0.6, 0, 0]});
    mixInto(r, dip, {abdomen: [-0.3, 0, 0], chest: [-0.35, 0, 0], neck: [-0.25, 0, 0], head: [-0.35, 0, 0], upperArm_L: [-1.8, 0, -0.1], forearm_L: [-1.1, 0, 0], upperArm_R: [-0.4, 0, -1.1], forearm_R: [-0.2, 0, 0],
      thigh_L: [-0.35, 0, 0.06], shin_L: [0.7, 0, 0], thigh_R: [-0.6, 0, -0.06], shin_R: [0.05, 0, 0], foot_R: [0.5, 0, 0]});
    p.off = [-0.035 * sw * (1 - tw), 0, 0]; p.yaw = TAU * s3(Math.max(0, Math.min(1, (c - 16.1) / 2.8)));
  }
  p.laugh = 0.25 + 0.3 * (tw + dip); p.gnd = 1; return p;
}
// a hug and a selfie, side by side (the other one on her left): an arm round each other's waist, heads together,
// her phone held up in front; smiling, then a peace sign from her friend, then laughing at the shot
function hugSP(lt, me) {
  const c = lt % 12, st = Math.min(1, lt / 0.9), pc = kf(c, [[4, 0], [4.5, 1], [7.6, 1], [8.1, 0]]), lg = kf(c, [[8.1, 0], [8.6, 1], [11.4, 1], [12, 0]]), bo = Math.abs(Math.sin(lt * 13)) * lg;
  const p = MOTIONS.idle(time), r = p.r;
  mixInto(r, st, {pelvis: [0, 0, -0.05], chest: [0.02 + 0.04 * bo, 0.08, -0.04], neck: [0.02, 0.1, -0.1], head: [0.05 + 0.05 * bo, 0.12, -0.22 + 0.15 * lg],
    upperArm_L: [0.6, 0.4, 0.6], forearm_L: [-0.9, 0, 0], hand_L: [0.2, 0, 0], thigh_R: [-0.1, 0, -0.04], shin_R: [0.25, 0, 0]});
  if (me) mixInto(r, st, {upperArm_R: [-1.25, 0, -0.15], forearm_R: [-1.4, 0, 0], hand_R: [0.3, 0, 0]});
  else mixInto(r, st * pc, {upperArm_R: [-1.25, 0, 0.28], forearm_R: [-2.2, 0, 0], hand_R: [0.1, 0, 0]});
  p.laugh = 0.35 + 0.55 * lg; p.br = p.br * (1 - lg) + 0.4 * bo; return p;
}
// a splash war in the pool, facing each other: four seconds of her sweeping the water at her friend with one arm and
// then the other, four of shielding her face, turned half away, laughing, while her friend splashes back
function splashP(lt) {
  const c = lt % 8, att = c < 4, a = att ? c : c - 4, f = a % 1, sd = Math.floor(a) % 2, r = treadR(lt);
  const e = att ? kf(f, [[0, 0], [0.3, 0], [0.5, 1], [0.72, 1], [1, 0]]) : 0, d = att ? 0 : kf(a, [[0, 0], [0.35, 1], [3.6, 1], [4, 0]]);
  const sweep = (k, L) => L ? {upperArm_L: [0.15 - 1.4 * k, 0, 1.25 - 0.9 * k], forearm_L: [-0.25, 0, 0], hand_L: [0.1, 0, 0]} : {upperArm_R: [0.15 - 1.4 * k, 0, -1.25 + 0.9 * k], forearm_R: [-0.25, 0, 0], hand_R: [0.1, 0, 0]};
  if (att) { mixInto(r, Math.min(1, a * 3), sweep(sd ? e : 0, true)); mixInto(r, Math.min(1, a * 3), sweep(sd ? 0 : e, false)); mixInto(r, e, {chest: [0.12, sd ? -0.2 : 0.2, 0]}); }
  mixInto(r, d, {chest: [0.05, 0.35, 0], neck: [0, 0.35, 0], head: [0.1, 0.6, 0.1], upperArm_R: [-2.1, 0, 0.45], forearm_R: [-2.0, 0, 0], hand_R: [0.2, 0, 0]});
  return {br: 0.6 * Math.sin(lt * 3), gnd: 1, sw: -0.52 + 0.02 * Math.sin(lt * TAU / 0.55), tilt: 0.12, off: [0, 0, 0], r, laugh: 0.4 + 0.5 * Math.max(d, e)};
}
// movie night on the sofa: watching side by side; after a while her friend's head comes to rest on her shoulder and
// hers leans on it; they laugh at the film together, then sit up again (me 1: her, on the right of her friend)
const movieK = lt => Math.min(1, lt / 2) * kf(lt % 24, [[0, 0], [7, 0], [8.4, 1], [16, 1], [17.4, 0], [24, 0]]);
function movieP(lt, me) {
  const p = MOTIONS.sitpair(time + (me ? 0 : 2)), k = movieK(lt), la = kf(lt % 24, [[0, 0], [18, 0], [18.4, 1], [21, 1], [21.6, 0], [24, 0]]), bo = Math.abs(Math.sin(lt * 13));
  mixInto(p.r, 1, {abdomen: [-0.1, 0, 0], chest: [-0.05, 0, 0]});
  if (me) mixInto(p.r, k, {neck: [0.02, 0, -0.12], head: [0.04, 0.05, -0.22]});
  else mixInto(p.r, k, {abdomen: [-0.05, 0, 0.12], chest: [-0.02, 0.05, 0.16], neck: [0.05, 0.1, 0.25], head: [0.08, 0.15, 0.3]});
  mixInto(p.r, la, {abdomen: [0.08 + 0.05 * bo, 0, 0], head: [0.12, me ? -0.2 : 0.2, 0]});
  p.laugh = 0.15 + 0.75 * la; p.br = p.br * (1 - la) + 0.3 * bo * la; if (!me) p.sw = 0.12;
  return p;
}
// the piggyback rider's pose, and the carrier's arms hooked back under her knees
const PIGR = {pelvis: [0.1, 0, 0], abdomen: [0.2, 0, 0], chest: [0.15, 0, 0], neck: [-0.15, 0, 0], head: [-0.1, 0.3, 0.12],
  thigh_L: [-1.35, 0, 0.6], thigh_R: [-1.35, 0, -0.6], shin_L: [1.45, 0, 0], shin_R: [1.45, 0, 0], foot_L: [0.4, 0, 0], foot_R: [0.4, 0, 0],
  upperArm_L: [-1.1, 0, -0.75], upperArm_R: [-1.1, 0, 0.75], forearm_L: [-2.1, 0, 0], forearm_R: [-2.1, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0]};
const PIGA = {upperArm_L: [0.3, 0, 0.22], upperArm_R: [0.3, 0, -0.22], forearm_L: [-0.45, 0, 0], forearm_R: [-0.45, 0, 0], hand_L: [0.2, 0, 0], hand_R: [0.2, 0, 0]};
const PIG = {back: 0.24, up: 0.1};
// the back rub: kneeling tall, leaning in over the bed; the pump, the shoulders, the middle of the back, the arms
const BRUB = {pump: {pelvis: [0.1, 0, 0], abdomen: [0.1, 0, 0], chest: [0.05, 0, 0], head: [0.35, 0, 0], upperArm_L: [-0.55, 0, -0.05], forearm_L: [-1.5, 0, 0], hand_L: [0.2, 0, 0], upperArm_R: [-0.62, 0, 0.05], forearm_R: [-1.25, 0, 0]},
  sh: {pelvis: [0.4, 0, 0], abdomen: [0.25, -0.2, 0], chest: [0.15, -0.15, 0], head: [0.1, -0.2, 0], upperArm_L: [-1.4, 0, -0.4], upperArm_R: [-1.4, 0, 0.4], forearm_L: [-0.2, 0, 0], forearm_R: [-0.2, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0]},
  mid: {pelvis: [0.4, 0, 0], abdomen: [0.3, 0, 0], chest: [0.2, 0, 0], head: [0.1, 0, 0], upperArm_L: [-1.35, 0, -0.4], upperArm_R: [-1.35, 0, 0.4], forearm_L: [-0.2, 0, 0], forearm_R: [-0.2, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0]},
  arm: {pelvis: [0.4, 0, 0], abdomen: [0.25, 0.1, 0], chest: [0.15, 0.08, 0], head: [0.1, 0.1, 0], upperArm_L: [-1.3, 0, -0.4], upperArm_R: [-1.3, 0, 0.4], forearm_L: [-0.25, 0, 0], forearm_R: [-0.25, 0, 0], hand_L: [-0.3, 0, 0], hand_R: [-0.3, 0, 0]}};
// kneeling sitting back on her heels
const SEIZA = {pelvis: [0.05, 0, 0], abdomen: [0.08, 0, 0], chest: [0.02, 0, 0], thigh_L: [-1.4, 0, 0.12], thigh_R: [-1.4, 0, -0.12], shin_L: [2.85, 0, 0], shin_R: [2.85, 0, 0], foot_L: [1.0, 0, 0], foot_R: [1.0, 0, 0]};
// arm wrestling across the low table, kneeling (s 1: her; -1: her friend, the other way round): right hands
// clasped, elbows down, a long shaking struggle, then one forces the other's hand down to the table, a cheer, a
// laugh, and again; they win by turns. The pin swings each forearm sideways about its elbow, which stays on the
// table; W shapes the winner's arm (upper arm x, y, z, forearm swing, elbow bend) so it meets the loser's hand
const ARMW = {lean: [0.1, 0.25, 0.15], up: [-1.8, -0.3, 0.97], fa: -1.58, rot: 1, tw: 0, fz: 1, pin: 1.2, W: [0.06, -0.07, -0.35, 0.87, 1.24], L: [0.14, 0, -0.3], fL: -1.52};
function armP(lt, s) {
  const c = lt % 12, rnd = Math.floor(lt / 12), win = rnd % 2 ? -1 : 1, g = kf(c, [[0, 0], [0.8, 1], [11.2, 1], [11.8, 0]]);
  const str = 0.22 * Math.sin(lt * 1.7) * Math.sin(lt * 0.63 + 1) + 0.05 * Math.sin(lt * 17), push = kf(c, [[0, 0], [7.6, 0], [8.6, 1], [10.6, 1], [11.4, 0], [12, 0]]);
  const th = (str * (1 - push) + ARMW.pin * win * push) * g, iwin = win * s > 0, cheer = kf(c, [[0, 0], [8.7, 0], [9.1, 1], [10.5, 1], [11, 0], [12, 0]]) * (iwin ? 1 : 0), bo = Math.abs(Math.sin(lt * 15));
  const A = ARMW, a = th * s * A.rot, p = Math.max(0, a) / A.pin, wn = A.W;
  const r = {...SEIZA, pelvis: [SEIZA.pelvis[0] + A.lean[0], 0, 0], abdomen: [A.lean[1], 0.1 * a, 0], chest: [A.lean[2], 0.08 * a, 0], neck: [-0.2, 0, 0], head: [-0.15, 0, 0],
    upperArm_R: [A.up[0] + wn[0] * p, A.up[1] + A.tw * a + wn[1] * p, A.up[2] + wn[2] * p], forearm_R: [A.fa + wn[4] * p, 0, A.fz * a * (a > 0 ? wn[3] : 1)], hand_R: [0.1, 0, 0],
    upperArm_L: [A.L[0] - 1.6 * cheer, 0, A.L[2] + 0.2 * cheer], forearm_L: [A.fL + 0.6 * cheer, 0, 0], hand_L: [0.1, 0, 0]};
  const la = (push > 0.5 ? 0.9 : 0.25 + 0.2 * Math.abs(str) * 4) * g;
  return {br: 0.3 * bo * push, flr: 1, gnd: 1, off: [0, 0, 0], laugh: Math.min(1, la), grip: [cheer, 1], r};
}
// chatting lying side by side in bed before sleeping: on their backs, heads turned to each other, a hand waving as
// she talks, giggling now and then (s 1: her, her friend on her right; -1: her friend)
function chatP(lt, s) {
  const p = MOTIONS.lie(time + (s > 0 ? 0 : 3)), g = kf(lt % 11, [[0, 0], [6.5, 0], [7, 1], [9, 1], [9.6, 0], [11, 0]]), tk = Math.max(0, Math.sin(lt * 0.9)), bo = Math.abs(Math.sin(lt * 14));
  Object.assign(p.r, {neck: [0.12, -0.2, 0], head: [0.18, -0.85, 0], thigh_L: [-0.75, 0, 0.06], shin_L: [1.4, 0, 0], foot_L: [-0.2, 0, 0], thigh_R: [-0.2, 0, -0.04], shin_R: [0.35, 0, 0],
    upperArm_L: [-0.5 - 0.7 * tk, 0, 0.35], forearm_L: [-1.4 + 0.3 * Math.sin(lt * 3), 0, 0], hand_L: [0.2, 0, 0]});
  p.r.abdomen = [0.04 * bo * g, 0, 0]; p.laugh = 0.2 + 0.7 * g; p.br = p.br * (1 - g) + 0.5 * bo * g;
  return s > 0 ? p : mirrorP(p);
}
// ---- with you (the camera): poses and timings shared by the moves where she treats the camera as her partner
const NECK_ARMS = {upperArm_L: [-1.7, 0, -0.3], upperArm_R: [-1.7, 0, 0.3], forearm_L: [-1.4, 0, 0], forearm_R: [-1.4, 0, 0], hand_L: [0.25, 0, 0], hand_R: [0.25, 0, 0]};
const UWH = {lean: -1, turn: 1}; // which way her lean and turn of the head go, toward you at her side
const UFACE = {ua: sd => [-1.95, 0, -0.4 * sd], fa: -0.3}; // measured so her hands meet your cheeks
function uForeK(lt) { return kf(lt, [[0, 0], [1.2, 0], [2.6, 1], [7.2, 1], [8.0, 0]]); }
function uPullK(lt) { return kf(lt, [[0, 0], [2.4, 0], [3.1, 1], [5.0, 1], [5.5, 0]]); }
function uMornK(lt) { return kf(lt, [[0, 0], [9.5, 0], [10.3, 1], [11.8, 1], [12.5, 0]]); }
function uDanceRot(lt) { return 0.16 * lt; }
// timings shared by the moves above and their cameras
function uEskPk(lt) { return kf(lt, [[4.6, 0], [5.0, 1], [5.4, 1], [5.7, 0]]); }
function uBrowK(lt) { return kf(lt, [[0, 0], [1.4, 0], [2.4, 1], [7.2, 1], [8, 0]]); }
function uCountK(lt) { const K = {a: kf(lt, [[1.1, 0], [1.5, 1], [1.9, 1], [2.2, 0]]), b: kf(lt, [[2.4, 0], [2.8, 1], [3.2, 1], [3.5, 0]]), c: kf(lt, [[3.7, 0], [4.0, 1], [4.4, 1], [4.7, 0]]), d: kf(lt, [[4.9, 0], [5.3, 1], [5.7, 1], [6.0, 0]]), e: kf(lt, [[6.2, 0], [6.6, 1], [6.9, 1], [7.2, 0]])};
  K.m = Math.max(K.a, K.b, K.c, K.d, K.e); return K; }
function uJumpK(lt) { return kf(lt, [[0.6, 0], [0.95, 1], [5.6, 1], [6.3, 0]]); }
function uJumpSpin(lt) { return TAU * (s3((lt - 1.6) / 3.2) % 1); }
function uConfK(lt) { return kf(lt, [[3.9, 0], [4.7, 1], [8.6, 1], [9.2, 0]]); }
function uRainH(lt) { return kf(lt, [[1.2, 0], [3.6, 1]]); }
function uTuckK(lt) { return kf(lt, [[3.6, 0], [4.6, 1], [5.6, 1], [6.4, 0]]); }
function uDipK(lt) { return kf(lt, [[1.9, 0], [2.5, 1], [5.2, 1], [5.8, 0]]); }
function uDipKs(lt) { return kf(lt, [[3.0, 0], [3.4, 1], [4.0, 1], [4.4, 0]]); }
function uTeaseK(lt) { return kf(lt, [[0.8, 0], [2.2, 1], [2.8, 1], [3.2, 0]]); }
function uNoseK(lt) { return kf(lt, [[2.4, 0], [3.2, 1], [3.9, 1], [4.4, 0]]); }
function uSlowK(lt) { return kf(lt, [[0.8, 0], [2.6, 1], [5.6, 1], [6.6, 0]]); }
function uAlmostK(lt) { return kf(lt, [[0.4, 0], [1.8, 0.85], [4.4, 0.88], [5.2, 0.3], [6.2, 0.3], [7.2, 1], [9, 1], [9.8, 0]]); }
function uWakeK(lt) { return kf(lt, [[1.3, 0], [1.7, 1], [2.0, 0], [2.9, 0], [3.3, 1], [3.6, 0], [4.5, 0], [4.9, 1], [5.2, 0], [6.0, 0], [6.4, 1], [6.7, 0], [8.2, 0], [8.8, 1], [9.6, 1], [10, 0]]); }
function uThumbK(lt) { return kf(lt, [[4.2, 0], [4.9, 1], [6.6, 1], [7.2, 0]]); }
function uJawK(lt) { return kf(lt, [[1.4, 0], [1.6, 1], [1.8, 0], [2.2, 0], [2.4, 1], [2.6, 0], [3.0, 0], [3.2, 1], [3.4, 0], [3.8, 0], [4.0, 1], [4.2, 0]]); }
function uHairK(lt) { return kf(lt, [[0.6, 0], [1.8, 1], [9, 1], [9.8, 0]]); }
function uSleepK(lt) { return kf(lt, [[1.4, 0], [2.2, 1], [4.0, 1], [4.6, 0.3], [9, 0.55]]); }
function uOneK(lt) { return kf(lt, [[0.3, 0], [0.9, 1], [1.8, 1], [2.2, 0], [4.4, 0], [4.9, 1], [5.8, 1], [6.2, 0], [7.9, 0], [8.3, 1], [8.9, 1], [9.2, 0]]); }
function uOneTurn(lt) { return kf(lt, [[2.2, 0], [3.0, 1], [3.6, 1], [4.3, 0], [6.3, 0], [7.0, 1], [7.4, 1], [7.9, 0]]); }
function uLidK(lt) { return kf(lt, [[2.0, 0], [2.4, 1], [2.8, 0], [3.4, 0], [3.8, 1], [4.2, 0]]); }
function uLastRot(lt) { const a = 0.12 * lt; return Math.atan2(Math.sin(a), Math.cos(a)); }
function lerpR3(r, n, v, k) { const a = r[n] ?? [0, 0, 0]; r[n] = [a[0] + (v[0] - a[0]) * k, a[1] + (v[1] - a[1]) * k, a[2] + (v[2] - a[2]) * k]; }
function lerpR(r, q, k) { if (k <= 0) return; for (const n in q) lerpR3(r, n, q[n], k); }
function camSfx(mot, list) { for (const [t, k] of list) setTimeout(() => { if (!mot || G.motion === mot) cue(k); }, t * 1000); }
// a cue: 'say:...' a spoken line, 'wh:...' a whispered one, giggle / laugh / sigh her voice, anything else a sound
function cue(k) {
  if (k.startsWith('say:')) VOICE.say(k.slice(4)); else if (k.startsWith('wh:')) VOICE.say(k.slice(3), true);
  else if (k === 'giggle' || k === 'laugh' || k === 'sigh' || k === 'hum') { if (VOICE.on) SFX[k](); } else if (k === 'splash') SFX.splash?.(0.5); else if (k === 'love') { if (VOICE.on && Math.random() < 0.4) VOICE.say('I love you.', true); } else if (k === 'heart') SFX.heartbeat(); else SFX[k]?.();
}
// ---- her voice: short lines spoken by the browser's own speech (a soft female voice where the system has one;
// whispers slower, higher and quieter, with breath under them) and synthesised giggles, laughs and sighs. It
// follows the sound switch and the volume, and has its own switch.
const PETS = ['babe', 'handsome', 'you']; // what she calls you, one picked at random each time
const VOICE = {on: localStorage.getItem('bc_voice') !== '0', v: null,
  pick() {
    const vs = window.speechSynthesis?.getVoices?.() ?? [], en = vs.filter(v => /^en/i.test(v.lang)); if (!en.length) return null;
    for (const n of ['Ava', 'Zoe', 'Allison', 'Samantha', 'Serena', 'Karen', 'Moira', 'Tessa', 'Fiona', 'Victoria', 'Google UK English Female', 'Microsoft Aria', 'Microsoft Jenny', 'Microsoft Zira', 'Google US English']) {
      const v = en.find(v => v.name.includes(n) && /premium|enhanced|natural/i.test(v.name)) ?? en.find(v => v.name.includes(n)); if (v) return v; }
    return en.find(v => /female|woman/i.test(v.name)) ?? en[0];
  },
  say(text, wh) {
    if (!this.on || !SFX.on) return;
    text = text.replace(/(my )?\{pet\}/gi, (m, my) => { const L = my ? PETS.slice(0, 2) : PETS; return (my ?? '') + L[Math.random() * L.length | 0]; }); // never 'my you'
    const key = (wh ? 'wh:' : 'say:') + text, ac = SFX.ac;
    if (ac && !HER.fail) { if (HER.buf) { if (HER.play(ac, key, wh)) return; } else { const t0 = performance.now(); HER.load(ac).then(() => { if (performance.now() - t0 < 2500 && !HER.play(ac, key, wh)) this.sys(text, wh); }); return; } }
    this.sys(text, wh);
  },
  sys(text, wh) { // the browser's own speech, for a line not in the recordings
    if (!window.speechSynthesis) return;
    this.v ??= this.pick(); const s = new SpeechSynthesisUtterance(text); if (this.v) s.voice = this.v;
    s.rate = wh ? 0.8 : 0.95; s.pitch = wh ? 1.35 : 1.15; s.volume = Math.min(1, SFX.vol * (wh ? 0.6 : 1.2));
    speechSynthesis.cancel(); speechSynthesis.speak(s); if (wh) SFX.whisper();
  }};
window.speechSynthesis?.addEventListener?.('voiceschanged', () => { VOICE.v = null; });
// her recorded voice: every line in one file (voice/her.mp3), made by tools/record-voice.mjs with Kokoro's soft 'Nicole' voice
const HER = {buf: null, cues: null, busy: null, fail: false, src: null,
  load(ac) {
    return this.busy ??= Promise.all([fetch('voice/her.json').then(r => r.json()), fetch('voice/her.mp3').then(r => r.arrayBuffer()).then(b => ac.decodeAudioData(b))])
      .then(([c, b]) => { this.cues = c; this.buf = b; }).catch(() => { this.fail = true; });
  },
  play(ac, key, wh) {
    const c = this.cues?.[key]; if (!c || !SFX.out) return false;
    try { this.src?.stop(); } catch (e) {} window.speechSynthesis?.cancel();
    const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = this.buf; g.gain.value = wh ? 0.7 : 1.1;
    s.connect(g); g.connect(SFX.out); s.start(0, c[0], c[1]); this.src = s; this.end = ac.currentTime + c[1]; if (wh) SFX.whisper(); return true;
  }};
addEventListener('pointerdown', () => { if (VOICE.on && SFX.on) { const ac = SFX.ac; if (ac) HER.load(ac); } }, {once: true});
// flirty talk: while it is on she keeps talking to you, a line every 7 to 13 seconds (never the same one twice in a
// row of eight), a giggle now and then; quiet while she is already saying something in a move
const TALK = ["wh:You look really good today.", "wh:Come closer. I don't bite. Much.", "say:Are you staring at me again?", "wh:I like it when you look at me like that.",
  "wh:You make me blush.", "say:Stop smiling like that. It's distracting.", "wh:I've been thinking about you all day.", "wh:Your voice is my favourite sound.",
  "wh:Stay a little longer.", "say:You're trouble, you know that?", "wh:I could get used to this.", "wh:Do you have any idea what you do to me?",
  "wh:Hold me closer.", "say:Is it warm in here, or is it just you?", "wh:I missed you. A lot.", "wh:Kiss me before I change my mind.",
  "say:Careful. I might fall for you.", "wh:You're all I can think about.", "wh:Just you and me tonight.", "wh:I love the way you hold me.",
  "say:Don't look at me like that. Okay, maybe do.", "wh:You smell so good.", "wh:Come here, {pet}.", "wh:I want you all to myself.",
  "say:You're cute when you're shy.", "wh:Goodnight can wait.", "wh:You make my heart race.", "wh:Lie with me a while.",
  "say:I saw that look.", "wh:Closer. Closer. Perfect."];
const TALKS = {on: false, next: 0, recent: []};
function stepTalk() {
  if (!TALKS.on || !VOICE.on || !SFX.on || time < TALKS.next) return;
  if (HER.end && SFX.ac && HER.end > SFX.ac.currentTime - 1.5) { TALKS.next = time + 2; return; } // she is mid-line: wait
  TALKS.next = time + 7 + Math.random() * 6;
  let k; do k = TALK[Math.random() * TALK.length | 0]; while (TALKS.recent.includes(k));
  TALKS.recent.push(k); if (TALKS.recent.length > 8) TALKS.recent.shift();
  cue(k); if (Math.random() < 0.35) setTimeout(() => { if (TALKS.on) cue('giggle'); }, 2600);
}
{ const c = $('talktog'); if (c) { c.checked = TALKS.on = localStorage.getItem('bc_talk') === '1';
  c.addEventListener('change', () => { TALKS.on = c.checked; localStorage.setItem('bc_talk', c.checked ? '1' : '0'); TALKS.next = time + 0.8;
    if (c.checked && !VOICE.on) { const v = $('voicetog'); if (v && !v.checked) v.click(); } }); } }
{ const c = $('voicetog'); if (c) { c.checked = VOICE.on; c.addEventListener('change', () => { VOICE.on = c.checked; localStorage.setItem('bc_voice', c.checked ? '1' : '0'); if (!c.checked) { window.speechSynthesis?.cancel(); try { HER.src?.stop(); } catch (e) {} } else cue('giggle'); }); } }
// another motion's pose as if it had started at t0, and two poses blended (for moves made of others)
function subM(name, t0, t) { const s0 = MSTART[name]; MSTART[name] = t0; const p = MOTIONS[name](t); if (s0 === undefined) delete MSTART[name]; else MSTART[name] = s0; return p; }
function blendPose(a, b, k) {
  if (k <= 0) return a; if (k >= 1) return b;
  const o = {...a, ...b}, r = {};
  for (const key of ['br', 'sw', 'tilt', 'roll', 'yaw', 'laugh', 'pout', 'yawn']) if (a[key] !== undefined || b[key] !== undefined) o[key] = (a[key] ?? 0) * (1 - k) + (b[key] ?? 0) * k;
  for (const n of new Set([...Object.keys(a.r), ...Object.keys(b.r)])) { const x = a.r[n] ?? [0, 0, 0], y = b.r[n] ?? [0, 0, 0]; r[n] = [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k]; }
  o.r = r; o.off = [0, 1, 2].map(i => (a.off?.[i] ?? 0) * (1 - k) + (b.off?.[i] ?? 0) * k); return o;
}
// ---- what goes on round the moves with you: the pillow flying at you, the screen dark while your eyes are
// covered or still shut, star lights on the bedroom ceiling, her splashes and her swim over to you in the pool
const USWIM = 1.1;
const UFX = {pil: null, p0: null, stars: null, sw: null, beat: -1};
function stepUFx(dt) {
  if (!SK) return;
  const u = SK.pelvis.u, lt = m => time - (MSTART[m] ?? time), on = m => G.motion === m && (W[m] ?? 0) > 0.3;
  // the pillow: out of her hands at 1.72 s, at you 0.45 s later
  const pl = on('upillow') ? lt('upillow') : -1;
  if (pl > 1.72 && pl < 2.17 && bonesObj.hand_R) {
    const g = UFX.pil ??= (() => { const c = propMesh('pillow').clone(); scene.add(c); return c; })();
    if (!UFX.p0) UFX.p0 = bonesObj.hand_R.getWorldPosition(new THREE.Vector3());
    const k = (pl - 1.72) / 0.45; g.visible = true; g.scale.setScalar(u);
    g.position.lerpVectors(UFX.p0, camera.position, k * 0.92); g.position.y += 0.15 * u * Math.sin(Math.PI * k); g.rotation.set(k * 2.5, k * 1.2, 0);
  } else if (UFX.pil?.visible) { UFX.pil.visible = false; if (pl >= 2.17) { CAMH.kick = 1; SFX.puff(); } }
  if (pl < 1.72) UFX.p0 = null;
  // the screen going dark: her hands over your eyes, or your eyes opening as she wakes you
  let lid = 0;
  if (on('ublind')) lid = kf(lt('ublind'), [[0.3, 0], [0.7, 0.96], [3.6, 0.96], [4.0, 0]]);
  if (on('ueyelids')) lid = Math.max(lid, kf(lt('ueyelids'), [[1.2, 0], [1.6, 0.97], [4.6, 0.97], [5.1, 0]]));
  if (on('ukissawake')) lid = Math.max(lid, kf(lt('ukissawake'), [[0, 1], [1.2, 1], [1.5, 0.5], [1.7, 0.95], [3.0, 0.95], [3.3, 0.45], [3.5, 0.9], [4.6, 0.8], [5.0, 0.25], [5.3, 0.5], [6.0, 0]]));
  if (on('ufallasleep')) lid = Math.max(lid, 0.55 * kf(lt('ufallasleep'), [[6, 0], [10, 1]])); // the room dims as she drifts off
  if (on('ucheekdance')) lid = Math.max(lid, 0.5 * kf(lt('ucheekdance'), [[0, 0], [1.5, 1]]));
  if (on('uwake')) lid = Math.max(lid, kf(lt('uwake'), [[0, 1], [1.3, 1], [1.8, 0.35], [2.0, 0.85], [2.5, 0.1], [2.7, 0.45], [3.1, 0]]));
  const el = $('eyelid'); if (el && el._v !== lid) { el._v = lid; el.style.opacity = lid.toFixed(3); }
  // star lights on the bedroom ceiling
  const sk = BED.on && BED.grp ? (W.ustars ?? 0) : 0;
  if (sk > 0.01 && !UFX.stars) {
    const n = 420, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[3 * i] = -2.8 + Math.random() * 5.6; pos[3 * i + 1] = 2.885; pos[3 * i + 2] = -2.3 + Math.random() * 4.8; }
    const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    UFX.stars = new THREE.Points(gm, new THREE.PointsMaterial({color: '#cfe0ff', size: 0.035, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending})); BED.grp.add(UFX.stars);
  }
  if (UFX.stars) { UFX.stars.visible = sk > 0.01; UFX.stars.material.opacity = Math.min(1, sk) * (0.75 + 0.25 * Math.sin(time * 1.7)); }
  // the pool: splashes thrown your way on each slap, then the swim over to you
  if (G.motion === 'uswimto' && poolOn()) {
    const l = lt('uswimto'), f = s3(Math.min(1, Math.max(0, (l - 4.3) / 2.6))), fx = Math.sin(ACT.yaw), fz = Math.cos(ACT.yaw);
    if (l < 4.3 || !UFX.sw) UFX.sw = [ROOT.x, ROOT.z]; else { ROOT.x = UFX.sw[0] + fx * USWIM * u * f; ROOT.z = UFX.sw[1] + fz * USWIM * u * f; }
    if (l < 4) { const b = Math.floor(l / 0.45); if (b !== UFX.beat && l % 0.45 > 0.22) { UFX.beat = b; splashAt(ROOT.x + fx * 0.45 * u, ROOT.z + fz * 0.45 * u, 0.5, 40); SFX.splash?.(0.5); } }
  } else UFX.sw = null;
  // carried across the pool, or dancing her way over to you: she moves forward while the move plays
  let mv = false;
  for (const [m, a, b, d0, sc] of UMOVE) if (on(m)) {
    mv = true; const dist = sc ? d0 * u : d0, l = lt(m), f = s3((l - a) / (b - a)), fx = Math.sin(ACT.yaw), fz = Math.cos(ACT.yaw);
    if (l < a || UFX.mv?.m !== m) UFX.mv = {m, x: ROOT.x, z: ROOT.z}; else { ROOT.x = UFX.mv.x + fx * dist * f; ROOT.z = UFX.mv.z + fz * dist * f; }
  }
  if (!mv) UFX.mv = null;
  // breakfast on a tray in front of her on the bed
  const tr = BED.on && (W.utray ?? 0) > 0.3;
  if (tr && !UFX.tray) UFX.tray = makeTray();
  if (UFX.tray) { UFX.tray.visible = tr; if (tr) { UFX.tray.position.set(ROOT.x + Math.sin(ACT.yaw) * 0.42 * u, ACT.fy + 0.005, ROOT.z + Math.cos(ACT.yaw) * 0.42 * u); UFX.tray.rotation.y = ACT.yaw; UFX.tray.scale.setScalar(u); } }
  // the hairbrush going down her braid, stroke after stroke
  if (on('uhairbrush') && bonesObj.head) {
    const hb = UFX.hb ??= (() => { const c = propMesh('hairbrush').clone(); scene.add(c); return c; })();
    const l = lt('uhairbrush'), k = (l % 2.4) / 2.4, dn = k < 0.75 ? k / 0.75 : 1 - (k - 0.75) / 0.25, away = k < 0.75 ? 0 : Math.sin(Math.PI * (k - 0.75) / 0.25), fx = Math.sin(ACT.yaw), fz = Math.cos(ACT.yaw), bk = (0.11 + 0.12 * away) * u;
    bonesObj.head.getWorldPosition(_uv); hb.visible = true; hb.scale.setScalar(u); hb.rotation.set(0, ACT.yaw, 0);
    hb.position.set(_uv.x - fx * bk, _uv.y + (0.02 - 0.55 * dn - 0.115) * u, _uv.z - fz * bk);
  } else if (UFX.hb) UFX.hb.visible = false;
  // the blanket fort: a duvet held up over the two of you, glowing warm from the lamp outside
  const fo = BED.on ? (W.ufort ?? 0) : 0;
  if (fo > 0.3 && bonesObj.head && bonesObj.foot_L) {
    const d = UFX.fort ??= (() => { const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 32, 1, true, -Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({color: '#f3dccb', roughness: 0.95, side: THREE.DoubleSide, emissive: '#7a4a32', emissiveIntensity: 0.4})); scene.add(m); return m; })();
    bonesObj.head.getWorldPosition(_uv); bonesObj.foot_L.getWorldPosition(_uw);
    _ux.subVectors(_uw, _uv).setY(0); const L = Math.max(0.6 * u, _ux.length()); _ux.normalize();
    _uy.copy(CAMH.cp).sub(_uv).setY(0); const toC = Math.min(0.35 * u, _uy.length() * 0.5); _uy.normalize();
    _uz.crossVectors(_ux, _UP); _um.makeBasis(_uz, _ux, _UP); d.quaternion.setFromRotationMatrix(_um);
    d.scale.set(0.62 * u, L * 1.5 + 0.5 * u, 0.62 * u); d.position.set(_uv.x + _ux.x * L * 0.45 + _uy.x * toC, ACT.fy, _uv.z + _ux.z * L * 0.45 + _uy.z * toC); d.visible = true;
  } else if (UFX.fort) UFX.fort.visible = false;
  // the blanket round the two of you at the window: round her shoulders and back, open at the front
  const wb = BED.on ? (W.uwindow ?? 0) * kf(lt('uwindow'), [[0, 0], [1, 1]]) : 0;
  if (wb > 0.05 && bonesObj.chest) {
    const m = UFX.wrap ??= (() => { const g = new THREE.CylinderGeometry(0.25, 0.3, 0.8, 28, 1, true, 0.42 * Math.PI, 1.16 * Math.PI);
      const b = new THREE.Mesh(g, new THREE.MeshStandardMaterial({color: '#d9c7ad', roughness: 1, side: THREE.DoubleSide})); b.castShadow = true; scene.add(b); return b; })();
    bonesObj.chest.getWorldPosition(_uv); m.position.set(_uv.x, _uv.y - 0.06 * u, _uv.z); m.rotation.set(0, ACT.yaw + Math.PI, 0); m.scale.set(1.2 * u, u * wb, 1.0 * u); m.visible = true;
  } else if (UFX.wrap) UFX.wrap.visible = false;
  // the blanket over the two of you on the sofa, from her chest down past her knees
  const bk = BED.on ? (W.ublanket ?? 0) * kf(lt('ublanket'), [[0.6, 0], [1.6, 1]]) : 0;
  if (bk > 0.05 && bonesObj.chest && bonesObj.shin_L) {
    const m = UFX.blk ??= (() => { const g = new THREE.BoxGeometry(1, 1, 1, 6, 1, 6), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); P.setY(i, P.getY(i) - 0.9 * (x * x + z * z)); } g.computeVertexNormals();
      const b = new THREE.Mesh(g, new THREE.MeshStandardMaterial({color: '#c98f86', roughness: 1})); b.castShadow = true; scene.add(b); return b; })();
    bonesObj.chest.getWorldPosition(_uv); bonesObj.shin_L.getWorldPosition(_uw);
    m.position.set((_uv.x + _uw.x) / 2, Math.max(_uv.y, _uw.y) + 0.02 * u, (_uv.z + _uw.z) / 2); m.rotation.set(0, ACT.yaw, 0);
    m.scale.set(1.05 * u * bk, 0.05 * u, Math.max(0.5 * u, Math.hypot(_uv.x - _uw.x, _uv.z - _uw.z) + 0.25 * u)); m.visible = true;
  } else if (UFX.blk) UFX.blk.visible = false;
  // the window misted up with rain running down it, and the heart her fingertip draws in it
  const fw = BED.on && BED.fogWin ? (W.urain ?? 0) : 0;
  if (BED.fogWin) BED.fogWin.visible = fw > 0.02;
  if (fw > 0.02) {
    const l = on('urain') ? lt('urain') : 99;
    if ((l < 1.25 || !UFX.hc) && bonesObj.hand_R) { bonesObj.hand_R.getWorldPosition(_uv); BED.fogWin.worldToLocal(_uv); const {w, h} = BED.fogWin.userData; UFX.hc = [Math.min(215, Math.max(40, (_uv.x / w + 0.5) * 256)), Math.min(215, Math.max(40, (0.5 - _uv.y / h) * 256))]; }
    if (time - (UFX.ft ?? 0) > 0.06) {
      UFX.ft = time; const x = BED.fogC.getContext('2d');
      x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, 256, 256); x.fillStyle = 'rgba(226,234,240,0.6)'; x.fillRect(0, 0, 256, 256);
      x.globalCompositeOperation = 'destination-out'; x.lineCap = 'round';
      for (let i = 0; i < 46; i++) { const px = (i * 97.3) % 256, sp = 30 + (i * 37) % 50, y = ((time * sp + i * 61) % 300) - 30;
        x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(px, y - 20); x.lineTo(px + 1, y); x.stroke(); x.fillStyle = 'rgba(0,0,0,0.85)'; x.beginPath(); x.arc(px + 1, y, 2.2, 0, TAU); x.fill(); }
      const hk = uRainH(Math.min(l, 9));
      if (hk > 0 && UFX.hc) { x.lineWidth = 7; x.strokeStyle = '#000'; x.beginPath(); const n = Math.ceil(64 * hk);
        for (let i = 0; i <= n; i++) { const a = i / 64 * TAU, hx = 16 * Math.sin(a) ** 3, hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a), px = UFX.hc[0] + hx * 1.7, py = UFX.hc[1] - hy * 1.7; i ? x.lineTo(px, py) : x.moveTo(px, py); }
        x.stroke(); }
      BED.fogWin.material.map.needsUpdate = true;
    }
    BED.fogWin.material.opacity = Math.min(1, fw);
  } else if (!on('urain')) UFX.hc = null;
  // bubbles from her lips under the water
  if (on('udip') && bonesObj.head) { const l = lt('udip');
    if (((l > 2.6 && l < 3.0) || (l > 4.4 && l < 5.0)) && time - (UFX.bt ?? 0) > 0.05) {
      UFX.bt = time; UFX.bub ??= []; let b = UFX.bub.find(b => !b.visible);
      if (!b && UFX.bub.length < 28) { b = new THREE.Mesh(UFX.bubG ??= new THREE.SphereGeometry(1, 10, 8), UFX.bubM ??= new THREE.MeshStandardMaterial({color: '#ffffff', transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.2})); scene.add(b); UFX.bub.push(b); }
      if (b) { bonesObj.head.getWorldPosition(_uv); b.position.set(_uv.x + Math.sin(ACT.yaw) * 0.1 * u + (Math.random() - 0.5) * 0.03 * u, _uv.y - 0.04 * u, _uv.z + Math.cos(ACT.yaw) * 0.1 * u + (Math.random() - 0.5) * 0.03 * u); b.scale.setScalar((0.006 + Math.random() * 0.012) * u); b.userData.t = time; b.visible = true; } } }
  if (UFX.bub) for (const b of UFX.bub) if (b.visible) { b.position.y += dt * 0.45 * u; b.position.x += Math.sin(time * 9 + b.id) * 0.002 * u; if (b.position.y > POOL.wy || time - b.userData.t > 3) b.visible = false; }
  // a sunset over the pool while you sit on the edge together
  const sun = on('uedge') && poolOn();
  if (sun && !UFX.sun) { UFX.sun = 1; key.color.set('#ff9a5c'); key.intensity = 2.3; rim.color.set('#ff86a8'); rim.intensity = 0.9; fill.color.set('#ffb48c'); fill.intensity = 0.65; renderer.toneMappingExposure = 0.85;
    hairU.uKc.value.copy(key.color).multiplyScalar(2.3 / 2.6); hairU.uRc.value.copy(rim.color).multiplyScalar(0.9 / 1.5); hairU.uAmb.value = 1.2; }
  else if (!sun && UFX.sun) { UFX.sun = 0; if (poolOn()) poolLights(); }
  // the photo booth's flash
  let fl = 0; if (on('uphoto')) { const l = lt('uphoto'); for (const s0 of [1.5, 3.1, 4.7, 6.3]) fl = Math.max(fl, kf(l, [[s0, 0], [s0 + 0.03, 0.85], [s0 + 0.4, 0]])); }
  const fe = $('flashfx'); if (fe && fe._v !== fl) { fe._v = fl; fe.style.opacity = fl.toFixed(3); }
  // a moonlit night over the pool: blue moonlight, a dark sky full of stars
  const moon = on('umoon') && poolOn();
  if (moon && !UFX.moon) {
    UFX.moon = 1; key.color.set('#a9bcff'); key.intensity = 0.8; rim.color.set('#7f95d8'); rim.intensity = 0.6; fill.color.set('#22305a'); fill.intensity = 0.4; renderer.toneMappingExposure = 0.6;
    hairU.uKc.value.copy(key.color).multiplyScalar(0.8 / 2.6); hairU.uRc.value.copy(rim.color).multiplyScalar(0.6 / 1.5); hairU.uAmb.value = 0.6;
    scene.background = new THREE.Color('#0a1024'); scene.fog = new THREE.Fog('#0a1024', 30, 95); UFX.envM = scene.environment; scene.environment = null;
    if (!UFX.pst) { const n = 700, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = Math.random() * TAU, e = 0.15 + Math.random() * 1.3, Rr = 60; pos[3 * i] = Rr * Math.cos(e) * Math.cos(a); pos[3 * i + 1] = Rr * Math.sin(e); pos[3 * i + 2] = Rr * Math.cos(e) * Math.sin(a); }
      const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.BufferAttribute(pos, 3)); UFX.pst = new THREE.Points(gm, new THREE.PointsMaterial({color: '#e6ecff', size: 2, sizeAttenuation: false, fog: false, depthWrite: false})); scene.add(UFX.pst); }
    UFX.pst.visible = true;
  } else if (!moon && UFX.moon) { UFX.moon = 0; if (UFX.pst) UFX.pst.visible = false; if (UFX.envM && poolOn()) scene.environment = UFX.envM; UFX.envM = null; applyTheme(); if (poolOn()) poolLights(); }
  // the lights turned down in the club for the last dance
  const dim = on('ulast') && clubOn();
  if (dim && !UFX.dim) { UFX.dim = {e: CLUB.exp}; CLUB.exp *= 0.5; clubLights(); }
  else if (!dim && UFX.dim) { CLUB.exp = UFX.dim.e; UFX.dim = null; if (clubOn()) clubLights(); }
}
const UMOVE = [['usocks', 0.3, 2.2, 1.0, 1], ['upiggy', 1.5, 9.5, 3.6], ['uspot', 5.0, 8.0, 2.0, 1]]; // how far, in metres (or in her heights, scaled with her)
const _uv = new THREE.Vector3(), _uw = new THREE.Vector3(), _ux = new THREE.Vector3(), _uy = new THREE.Vector3(), _uz = new THREE.Vector3(), _um = new THREE.Matrix4(), _UP = new THREE.Vector3(0, 1, 0);
// breakfast: a wooden tray with a croissant and strawberries on a plate, a cup of coffee and a glass of juice
function makeTray() {
  const g = new THREE.Group(), PM = (c, o = {}) => new THREE.MeshPhysicalMaterial({color: c, roughness: 0.35, clearcoat: 0.5, ...o}), wd = PM('#b8875a', {roughness: 0.5});
  const b = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.022, 0.3, 3, 0.008), wd); b.position.y = 0.011; g.add(b);
  for (const sd of [-1, 1]) { const h = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.045, 0.012, 2, 0.005), wd); h.position.set(0, 0.03, sd * 0.144); g.add(h); }
  const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.07, 0.012, 32), PM('#fbfaf6')); pl.position.set(-0.07, 0.028, 0); g.add(pl);
  const cr = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.017, 10, 20, Math.PI * 1.2), PM('#d79a4a', {roughness: 0.6, clearcoat: 0.3})); cr.rotation.x = -Math.PI / 2; cr.position.set(-0.09, 0.045, 0.01); g.add(cr);
  for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.013, 14, 10), PM('#d1182f', {clearcoat: 0.8})); s.scale.set(1, 1.3, 1); s.position.set(-0.03 + i * 0.012, 0.045, -0.045 + i * 0.02); g.add(s); }
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.075, 24), PM('#fbfaf6')); cup.position.set(0.13, 0.06, -0.05); g.add(cup);
  const cof = new THREE.Mesh(new THREE.CircleGeometry(0.032, 24), PM('#4a2c1a', {roughness: 0.2})); cof.rotation.x = -Math.PI / 2; cof.position.set(0.13, 0.094, -0.05); g.add(cof);
  const jc = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.09, 20), PM('#ffb03a', {transparent: true, opacity: 0.85})); jc.position.set(0.13, 0.067, 0.06); g.add(jc);
  g.traverse(m => { if (m.isMesh) m.castShadow = true; }); scene.add(g); return g;
}
// where the camera goes for each of them, after her head: d in front, s to her right, h above, ty to move what
// it looks at, rot to turn round her with her; head: in front of her face whichever way she lies, rolled up to
// 'up' of the way with her
const CAMF = {
  ualmost: lt => ({d: 0.72 - 0.4 * uAlmostK(lt), h: 0.03}),
  ukissawake: lt => ({head: 1, d: 0.5 - 0.24 * uWakeK(lt), up: 0.6}),
  uthumb: lt => ({d: 0.46 - 0.14 * uThumbK(lt), s: 0.03, h: 0.03}),
  ujaw: lt => { const a = kf(lt, [[0, 0], [1, 1], [5.8, 1], [6.6, 0]]); return {d: 0.7 - 0.3 * a, s: 0.16 * (1 - a), h: 0.03}; },
  uhairkiss: lt => ({d: 0.72 - 0.38 * uHairK(lt), h: 0.03}),
  ufallasleep: lt => ({head: 1, d: 0.5 - 0.22 * uSleepK(lt), up: 0.6}),
  ustay: lt => ({d: kf(lt, [[0, 0.7], [1.4, 1.1], [2.6, 1.1], [3.6, 0.7]]), s: 0.16 * kf(lt, [[3, 0], [4, 1]]), h: 0.03, ty: -0.12 * kf(lt, [[0.8, 0], [1.5, 1], [2.8, 1], [3.5, 0]])}),
  uonemore: lt => ({d: 0.72 - 0.38 * uOneK(lt), h: 0.03}),
  ueyelids: lt => ({d: 0.5 - 0.2 * Math.min(1, uLidK(lt) + kf(lt, [[5.6, 0], [6.1, 1], [7.4, 1], [7.9, 0]])), h: 0.03}),
  ucheekdance: lt => ({d: 0.45, s: -0.1, h: 0.03, rot: 0.12 * lt}),
  uwindow: () => ({d: -0.6, s: 0.25, h: 0.12, ty: -0.08}),
  uceiling: () => ({head: 1, d: 0.42, h: 0.12, s: -0.2, up: 0.5, fix: 1}),
  umassage: lt => ({d: -0.75, h: 0.75 - 0.015 * Math.max(0, Math.sin(lt * TAU / 1.6)) ** 2, ty: -0.25, rot: -Math.PI / 2}),
  umassage2: lt => { const a = kf(lt, [[10, 0], [12, 1]]); return {head: 1, d: 0.5 + 0.05 * a, h: 0.25 - 0.35 * a, s: 0.25 * a, up: 0.5}; },
  unose: lt => ({d: 0.62 - 0.3 * uNoseK(lt), s: 0.03, h: 0.03}),
  uhandkiss: () => ({d: 0.9, h: 0.06, ty: -0.24}),
  uslowkiss: lt => ({d: 0.72 - 0.38 * uSlowK(lt), h: 0.03}),
  usleepyhug: () => ({d: 0.7, s: 0.16, h: 0.02}),
  usqueeze: () => ({d: 0.68, s: 0.16, h: 0.03}),
  ucoat: () => ({d: 0.62, s: 0.1, h: 0.05, ty: -0.05}),
  uspoon: () => ({head: 1, d: 0.12, h: -0.12, s: -0.55, up: 0, fix: 1}),
  ulapcurl: () => ({d: 0.36, s: 0.46, h: 0.0}),
  uchest: () => ({head: 1, d: 0.42, h: -0.04, up: 0.4, fix: 1}),
  ublanket: () => ({d: 0.34, s: 0.46, h: 0.0}),
  uhairplay: () => ({d: 0.22, h: -0.42, still: 1}),
  utangle: () => ({head: 1, d: 0.32, h: 0.02, up: 0.6, fix: 1}),
  uwakecuddle: () => ({head: 1, d: 0.34, h: 0.06, up: 0.5, fix: 1}),
  ucheek: () => ({d: 0.5, s: 0.04, h: 0.03}),
  ufixhair: () => ({d: 0.55, s: 0.04, h: 0.04, ty: 0.02}),
  utease: lt => { const a = kf(lt, [[0, 0], [0.8, 1]]); return {d: 0.7 - 0.36 * uTeaseK(lt), s: 0.12 * (1 - a), h: 0.02}; },
  uflutter: lt => { const a = kf(lt, [[0, 0], [1, 1], [4.6, 1], [5.4, 0]]); return {d: 0.7 - 0.3 * a, s: 0.16 * (1 - a), h: 0.03}; },
  ubighug: () => ({d: 0.72, s: 0.16, h: 0.02}),
  uname: () => ({d: 0.8, s: 0.04, h: 0.04, ty: -0.14}),
  upinky: () => ({d: 1.05, ty: -0.04, h: 0.02}),
  usway: () => ({d: 0.85, h: 0.03, ty: -0.03}),
  ureadto: () => ({head: 1, d: 0.45, h: 0.3, up: 1, fix: 1}),
  upillowtalk: () => ({head: 1, d: 0.5, h: -0.02, up: 0.6}),
  ucoffee: () => ({d: 0.2, s: 0.55, h: 0.05, ty: -0.1}),
  umirror2: () => ({d: -1.1, s: 0.38, h: 0.28, ty: -0.12}),
  umovie: () => ({d: 0.34, s: 0.46, h: 0.0}),
  usocks: () => ({d: 2.1, h: 0.02, still: 1}),
  uwrestle: () => ({d: 0.45, h: -0.55, still: 1}),
  umoon: () => ({d: -0.2, s: 0.8, h: 0.2, wmin: 0.14}),
  uwallwh: () => ({d: 0.05, s: 0.5, h: 0.04, wmin: 0.14}),
  utowel: () => ({d: 0.78, ty: 0.03}),
  ulotion2: () => ({d: 0.32, s: 0.42, h: 0.05, ty: -0.06}),
  ushare: () => ({d: 0.95, ty: -0.1}),
  ushoulders: () => ({d: 0.55, h: 0.04, ty: -0.06}),
  utug: () => ({d: 0.85, h: 0.03, ty: -0.1}),
  uphoto: () => ({d: 0.95, s: 0.25, h: 0, ty: -0.1}),
  ueskimo: lt => { const a = kf(lt, [[0, 0], [1.1, 1], [6.2, 1], [7, 0]]); return {d: 0.7 - 0.36 * a - 0.05 * uEskPk(lt), s: 0.12 * (1 - a), h: 0.02}; },
  uhands: () => ({d: 0.34, s: 0.5, h: 0.08, ty: -0.08}),
  uhairtuck: () => ({d: 0.75, s: 0.04, h: 0.03, ty: -0.06}),
  ubrow: lt => { const b = uBrowK(lt); return {d: 0.7 - 0.4 * b, s: 0.14 * (1 - b), h: 0.02 - 0.06 * b, ty: -0.07 * b}; },
  ucount: lt => { const K = uCountK(lt), a = kf(lt, [[0, 0], [0.9, 1], [7.4, 1], [8.0, 0]]); return {d: 0.7 - 0.12 * a - 0.24 * K.m, s: 0.12 * (1 - a) + 0.08 * (K.a - K.b), h: 0.02 - 0.06 * K.d}; },
  ujump: lt => { const up = uJumpK(lt); return {d: 0.66, s: 0.1 * (1 - up), h: 0.06, rot: uJumpSpin(lt)}; },
  uconfess: lt => { const hd = uConfK(lt); return {d: 0.72 - 0.3 * hd, h: 0.05 + 0.1 * hd, ty: -0.06 - 0.06 * hd}; },
  unote: () => ({d: 0.95, s: 0.04, h: 0.02, ty: -0.2}),
  utray: () => ({d: 0.75, h: -0.05, ty: -0.08}),
  uhairbrush: () => ({d: -0.55, s: 0.1, h: 0.1, ty: -0.2}),
  ufort: () => ({head: 1, d: 0.5, h: 0.02, up: 0.6}),
  urain: lt => { const lb = kf(lt, [[4.4, 0], [5.4, 1]]); return {d: -0.8 + 0.2 * lb, s: 0.22, h: 0.14 - 0.04 * lb, ty: -0.1}; },
  utuckin: () => ({d: 0.55, h: -0.45, still: 1}),
  uedge: () => ({d: 0.4, s: 0.5, h: 0.08, ty: -0.08}),
  upiggy: () => ({d: 0.36, s: 0.5, h: 0.05, wmin: 0.14}),
  udip: lt => { const dp = uDipK(lt); return {d: 0.5 - 0.2 * uDipKs(lt), h: 0.02, wmin: dp > 0.02 ? 0 : 0.14}; },
  uspot: () => ({d: 2.6, h: 0.02, still: 1}),
  uclubwh: lt => CAMF.uwhisper(lt),
  ulast: lt => ({d: 0.48, h: 0.1, ty: -0.12, rot: uLastRot(lt)}),
  hug: () => ({d: 0.72, s: 0.16, h: 0.02}),
  camkiss: lt => { const k = camKissK(lt); return {d: 0.72 - 0.4 * k, s: 0.16 * (1 - k), h: 0.02, ty: -0.04 * k}; },
  uforehead: lt => { const k = uForeK(lt); return {d: 0.72 - 0.5 * k, s: 0.16 * (1 - k), h: 0.02 + 0.03 * k}; },
  uwhisper: lt => { const a = kf(lt, [[0, 0], [1, 1], [4.4, 1], [5.2, 0]]); return {d: 0.7 - 0.26 * a, s: 0.16 * (1 - a), h: 0.03}; },
  uface: lt => { const b = kf(lt, [[3.8, 0], [4.2, 1], [4.5, 1], [4.9, 0]]); return {d: 0.42 - 0.1 * b, s: 0.03, h: 0.03}; },
  ushoulder: () => ({d: 0.24, s: 0.36, h: 0.06}),
  udance: lt => { const c = lt % 32, dip = kf(c, [[16.5, 0], [18, 1], [20.5, 1], [22, 0]]);
    return {d: kf(c, [[0, 0.42], [8, 0.42], [9, 0.8], [14.5, 0.8], [15.5, 0.42], [16.5, 0.42], [18, 0.16], [20.5, 0.16], [22, 0.42], [22.5, 0.3], [26.5, 0.3], [27, 0.42], [28, 0.42], [28.6, 0.28], [29.6, 0.28], [30.2, 0.42]]),
      s: 0.06 * Math.sin(lt * 1.3), h: 0.03 + 0.35 * dip, rot: uDanceRot(lt)}; },
  upull: lt => { const pl = s3((lt - 1.2) / 1.0), k = uPullK(lt); return {d: 0.95 - 0.45 * pl - 0.18 * k, s: 0.1 * (1 - pl), h: 0.02, ty: -0.04 * k}; },
  ubedlie: () => ({head: 1, d: 0.55, h: 0, up: 0.6}),
  ubedmorning: lt => ({head: 1, d: 0.55 - 0.18 * uMornK(lt), h: 0, up: 0.6}),
  ubednight: () => ({head: 1, d: 0.6, h: 0.02, up: 0.6}),
  usofa: () => ({d: 0.34, s: 0.46, h: 0.0}),
  uwaist: () => ({d: 0.75, s: 0.04, h: 0.08, ty: -0.12}),
  ubackhug: () => ({d: 0.24, s: 0.4, h: 0.03}),
  utiptoe: lt => { const k = camKissK(lt); return {d: 0.72 - 0.4 * k, s: 0.16 * (1 - k), h: 0.1 - 0.05 * k, ty: -0.04 * k}; },
  ucollar: () => ({d: 0.8, s: 0.05, h: 0.05, ty: -0.14}),
  unuzzle: () => ({d: 0.42, s: 0.12, h: 0.06}),
  uheart: () => ({d: 0.85, s: 0.05, h: 0.05, ty: -0.16}),
  upillow: lt => ({d: 1.0 - 0.28 * kf(lt, [[4.6, 0], [5.4, 1], [10, 1], [10.8, 0]]), s: 0.12, h: 0.02}),
  utickle: lt => ({d: 1.0, h: 0.05, ty: -0.22, shake: 0.006 * kf(lt, [[0.6, 0], [1, 1], [5.4, 1], [5.8, 0]])}),
  uspin: () => ({d: 2.5, h: -0.1, ty: -0.48}),
  usteal: lt => ({d: 0.62 - 0.32 * kf(lt, [[0, 0], [0.35, 1], [0.8, 1], [1.1, 0]]), h: 0.03}),
  ublind: () => ({d: 0.45, h: 0.04}),
  utreat: () => ({d: 0.75, s: 0.04, h: 0.05, ty: -0.08}),
  ulap: () => ({head: 1, d: 0.5, h: 0.24, up: 0.9, fix: 1}),
  ustars: () => ({head: 1, d: 0.12, s: 0.5, h: 0.02, tf: 0.16, up: 1, fix: 1}),
  udoze: () => ({head: 1, d: 0.42, h: 0.12, wy: 0.38, up: 0.3, fix: 1}),
  uwake: lt => ({head: 1, d: 0.5 - 0.22 * kf(lt, [[1.6, 0], [2.2, 1], [2.6, 1], [3.0, 0], [3.8, 0], [4.4, 1], [4.8, 1], [5.2, 0], [6.0, 0], [6.6, 1], [7.0, 1], [7.4, 0]]), up: 0.6}),
  ufloat: () => ({d: -0.2, s: 0.8, h: 0.2, wmin: 0.14}),
  uswimto: lt => ({d: 1.75 - USWIM * s3(Math.min(1, Math.max(0, (lt - 4.3) / 2.6))), h: 0.1, wmin: 0.14}),
  uclub: lt => { const c = lt % 16, nk = kf(c, [[7.4, 0], [8.2, 1], [14.6, 1], [15.4, 0]]); return {d: 0.62 - 0.2 * nk, h: 0.04 + 0.012 * Math.sin(lt * TAU * 2)}; },
};
// the kiss for the camera: how far in she leans, over time
function camKissK(lt) { return kf(lt, [[0, 0], [1.8, 0], [2.6, 1], [4.4, 1], [5.0, 0.15], [6.3, 0.15], [6.8, 1], [7.8, 1], [8.4, 0]]); }
// lying face to face on their sides: she (s > 0) traces a fingertip slowly up and down her friend's arm; her
// friend lies with that arm resting along her side, smiling, eyes now and then closing
const LIE_TOP = {arm: 'L'};
function lieTogetherP(lt, s) {
  const p = MOTIONS.sleepside(time + (s > 0 ? 0 : 2.7)), tr = 0.5 - 0.5 * Math.cos(lt * TAU / 7);
  p.yawn = 0; p.laugh = 0.3 + 0.3 * Math.max(0, Math.sin(lt * 0.7 + (s > 0 ? 0 : 2))) ** 4;
  Object.assign(p.r, {neck: [0.08, 0, 0], head: [0.1, 0, 0.08], thigh_L: [-0.8, 0, 0], shin_L: [1.15, 0, 0], thigh_R: [-0.6, 0, 0], shin_R: [0.95, 0, 0]});
  const top = LIE_TOP.arm;
  // her fingertip along her friend's arm, shoulder to elbow to forearm and back (measured so it stays on her skin)
  if (s > 0) Object.assign(p.r, {['upperArm_' + top]: [kf(tr, [[0, -1.0], [0.55, -0.6], [1, -0.4]]), 0, kf(tr, [[0, -0.3], [0.55, -0.3], [1, 0]])], ['forearm_' + top]: [-1.2, 0, 0], ['hand_' + top]: [0.15, 0, 0]});
  else Object.assign(p.r, {['upperArm_' + top]: [-0.55, 0, 0], ['forearm_' + top]: [-0.9, 0, 0], ['hand_' + top]: [0.1, 0, 0]});
  return p;
}
// the piggyback, managed from her friend's side: up onto her back, carried round, let down (or let down at once if
// anything else is started meanwhile)
const PIGGY = {C: null, ph: null, t0: 0, k: 0, x0: 0, z0: 0, x1: undefined, z1: undefined};
const _pg = new THREE.Vector3();
function piggyStart() { const C = GUEST.C; if (!C) return; Object.assign(PIGGY, {C, ph: 'up', t0: time, k: 0, x0: C.x, z0: C.z, x1: undefined}); guestSet(C, 'piggy2'); ACT.at = 'piggy'; }
function piggyEnd() { const C = PIGGY.C; if (!C || PIGGY.ph === 'down') return; PIGGY.ph = 'down'; PIGGY.t0 = time; PIGGY.x1 = undefined; guestSet(C, 'piggyoff2'); }
function piggyPlace(C, P) {
  if (!SK || !bonesObj.pelvis) return;
  if (PIGGY.ph !== 'down' && ACT.at !== 'piggy') piggyEnd();
  const lt = time - PIGGY.t0, u = SK.pelvis.u, cl = v => Math.min(1, Math.max(0, v));
  const e = PIGGY.ph === 'up' ? s3(cl((lt - 0.3) / 0.6)) : PIGGY.ph === 'down' ? 1 - s3(cl((lt - 0.15) / 0.8)) : 1;
  if (PIGGY.ph === 'up' && lt > 0.9) PIGGY.ph = 'ride';
  PIGGY.k = e;
  const mp = bonesObj.pelvis.getWorldPosition(_pg), fx = Math.sin(ACT.yaw), fz = Math.cos(ACT.yaw);
  const tx = mp.x - fx * PIG.back * u, tz = mp.z - fz * PIG.back * u, ty = mp.y + PIG.up * u;
  if (PIGGY.ph === 'down' && PIGGY.x1 === undefined) { PIGGY.x1 = tx - fx * 0.3 * u; PIGGY.z1 = tz - fz * 0.3 * u; }
  const gx = PIGGY.ph === 'down' ? PIGGY.x1 : PIGGY.x0, gz = PIGGY.ph === 'down' ? PIGGY.z1 : PIGGY.z0;
  C.x = gx + (tx - gx) * e; C.z = gz + (tz - gz) * e; if (e > 0.02) C.yaw = ACT.yaw;
  C.b = e * (ty - P.pelvis.y * C.s);
  if (PIGGY.ph === 'down' && lt > 1.1) { PIGGY.C = null; PIGGY.k = 0; C.b = 0; C.idle = 'idle'; guestSet(C, 'idle'); }
}
const PAIR2 = {lietogether: 'lietogether2', movienight: 'movienight2', backrub: 'backrub2', armwrestle: 'armwrestle2', bedchat: 'bedchat2', sleepover: 'sleepover2', edgekiss: 'edgekiss2', sitkiss: 'sitkiss2', tickle: 'tickle2', whisper: 'whisper2', hairplay: 'hairplay2', slowdance: 'slowdance2', hugselfie: 'hugselfie2', splashwar: 'splashwar2', pushin: 'pushin2'};
// moves where she eases along the seat toward her friend until their heads just meet, and how close
const PAIRGAP = {movienight: lt => 0.17 + 0.3 * (1 - movieK(lt)), edgekiss: lt => 0.155 + 0.2 * (1 - kissK(lt)), sitkiss: lt => 0.155 + 0.2 * (1 - kissK(lt)), whisper: lt => 0.17 + 0.3 * (1 - whisperK(lt))};
// the friend's side: her half of the move while it plays, back to what she was doing once it stops
function pairStep(C, idleM) {
  if (KISS.C !== C) return;
  const want = PAIR2[KISS.mot];
  if (G.motion === KISS.mot && ACT.at === KISS.at) { if (C.m !== want) { C.prev = {m: C.m, t0: C.t0}; C.m = want; C.t0 = MSTART[KISS.mot] ?? time; } }
  else if (G.motion !== KISS.pre || ACT.at !== KISS.at) { if (C.m === want) { C.prev = {m: C.m, t0: C.t0}; C.m = idleM; C.t0 = time; } KISS.C = null; }
}

// ---------------- a kiss, and the other pair moves, with a friend (pool edge, club booth, bedroom sofa) ----------------
function kissSet(C, p0, ax, mot, at, extra) { Object.assign(KISS, {C, p0, ax, mot, at, dy: 0, beat: -1, pre: G.motion, b: 0}, extra || {}); }
// her side, each frame: easing along the seat toward her friend so that their heads just meet (and never pass
// through each other), and the splashes the pool moves throw up
function stepPair(dt) {
  if (!KISS.C || G.motion !== KISS.mot || ACT.at !== KISS.at || !bonesObj.head) return;
  const C = KISS.C, lt = time - (MSTART[KISS.mot] ?? time), gapF = PAIRGAP[KISS.mot];
  if (gapF && KISS.ax && (W[KISS.mot] ?? 0) > 0.6) {
    const mh = bonesObj.head.getWorldPosition(_pw).clone(), ph = C.bones.head.getWorldPosition(new THREE.Vector3());
    KISS.dy += (ph.y - mh.y - KISS.dy) * Math.min(1, dt * 3);
    const [ax, az] = KISS.ax, err = (mh.x - ph.x) * ax + (mh.z - ph.z) * az - gapF(lt);
    const d0 = (ROOT.x - KISS.p0[0]) * ax + (ROOT.z - KISS.p0[1]) * az, d = Math.max(-0.15, Math.min(0.2, d0 - Math.max(-0.3 * dt, Math.min(0.3 * dt, err * dt * 4))));
    ROOT.x = KISS.p0[0] + ax * d; ROOT.z = KISS.p0[1] + az * d;
  }
  if (KISS.mot === 'splashwar' && poolOn()) {
    // a splash at each sweep: from whoever is splashing, thrown toward the other
    const c = lt % 8, mine = c < 4, a = mine ? c : c - 4, b = Math.floor(lt);
    if (a % 1 > 0.5 && KISS.beat !== b) {
      KISS.beat = b; const me = bonesObj.pelvis.getWorldPosition(_pw).clone(), her = C.bones.pelvis.getWorldPosition(new THREE.Vector3()), [o, t] = mine ? [me, her] : [her, me];
      splashAt(o.x + (t.x - o.x) * 0.35, o.z + (t.z - o.z) * 0.35, 0.55, 45);
    }
  }
  if (KISS.mot === 'pushin' && poolOn() && lt > 2.05 && KISS.beat < 0) {
    KISS.beat = 1; splashAt(C.x + Math.sin(C.yaw) * 0.6, C.z + Math.cos(C.yaw) * 0.6, 0.95); if (C.U?.uWet) C.U.uWet.value = 1;
  }
}
// the friend who comes and sits with her in the club or the bedroom (in a bikini or swimsuit)
const GUEST = {C: null, scene: null, busy: false, fail: false};
function removeGuest() {
  const C = GUEST.C; if (!C) return; if (KISS.C === C) KISS.C = null;
  C.g.parent?.remove(C.g); for (const m of C.mats) m.dispose(); for (const g of C.geos) g.dispose(); GUEST.C = null; GUEST.scene = null;
}
async function buildGuest(where, at, yaw, b, m = 'guestsit') {
  GUEST.busy = true; GUEST.fail = false; removeGuest();
  const L = await crewLooks(1, [choose(['Curvy', 'Hourglass', 'Ideal'])], () => { S.p.base = choose(['bikini', 'swim', 'sport']); S.p.top = 'none'; S.p.bottom = 'none'; }, 'Her look-alike friend is coming over…', dupLooks(1));
  const C = L[0], here = where === 'club' ? clubOn() : BED.on;
  if (!C || !here) { if (C) { for (const mt of C.mats) mt.dispose(); for (const g of C.geos) g.dispose(); } GUEST.fail = !C; GUEST.busy = false; return; }
  Object.assign(C, {x: at[0], z: at[1], yaw, b, m, idle: m, t0: time, prev: null, pw: null});
  scene.add(C.g); GUEST.C = C; GUEST.scene = where; GUEST.busy = false;
}
// the first steps of a pair route: her friend gets into place first (brought in if she is not there yet, or walking
// over from wherever she is), taking up the pose m there
function guestSteps(scene, at, yaw, b, m = 'guestsit') {
  return [{fn: () => { const C = GUEST.C; if (C && GUEST.scene === scene) { if (C.x !== at[0] || C.z !== at[1] || C.idle !== m) C.go = {at, yaw, b, m}; } else removeGuest(); }},
    {until: () => {
      const C = GUEST.C; if (C) return !C.go;
      if (GUEST.fail) { GUEST.fail = false; ACT.q = []; showHint('Her friend could not come over.', 2200); return true; }
      if (!GUEST.busy && !CREW.busy && !PCREW.busy) buildGuest(scene, at, yaw, b, m);
      return false;
    }}];
}
const guestSet = (C, m) => { if (C.m === m) return; C.prev = {m: C.m, t0: C.t0}; C.m = m; C.t0 = time; };
function stepGuest(dt) {
  const C = GUEST.C; if (!C) return;
  const on = GUEST.scene === 'club' ? clubOn() : BED.on; C.g.visible = on; if (!on) return;
  // walking over to a new spot: up off the seat, across, a turn, and into the new pose there
  const G_ = C.go;
  if (G_) {
    if (!G_.ph) { G_.ph = 1; G_.t = time; if (C.b > 0.05 || C.idle === 'floorsit') { guestSet(C, 'idle'); C.b = 0; } else G_.t -= 1; }
    else if (G_.ph === 1 && time - G_.t > 0.8) { G_.ph = 2; guestSet(C, 'walk'); }
    else if (G_.ph === 2) {
      const dx = G_.at[0] - C.x, dz = G_.at[1] - C.z, d = Math.hypot(dx, dz);
      if (d < 0.02) { C.x = G_.at[0]; C.z = G_.at[1]; G_.ph = 3; G_.t = time; guestSet(C, 'idle'); }
      else { const st = Math.min(d, 0.75 * dt); C.x += dx / d * st; C.z += dz / d * st; C.yaw += wrapA(Math.atan2(dx, dz) - C.yaw) * Math.min(1, dt * 6); }
    } else if (G_.ph === 3) {
      C.yaw += wrapA(G_.yaw - C.yaw) * Math.min(1, dt * 5);
      if (time - G_.t > 0.6) { C.yaw = G_.yaw; C.b = G_.b; C.idle = G_.m; guestSet(C, G_.m); C.go = null; }
    }
  } else pairStep(C, C.idle);
  const p = crewSample(C.m, C.t0); if (!p) return;
  const bl = C.prev ? s3(Math.min(1, (time - C.t0) / 0.8)) : 1, q = bl < 1 ? crewSample(C.prev.m, C.prev.t0) : null; if (bl >= 1) C.prev = null;
  // a lying move turns her about the hips first and then round on the spot (the group's yaw), as it does for her: turned
  // first, the lie would roll her onto her side
  const tl = p.tilt || p.roll || (q && (q.tilt || q.roll)), py = p.yaw, qy = q?.yaw;
  if (tl) { p.yaw = 0; if (q) q.yaw = 0; } crewFK(C, p, q, bl); if (tl) { p.yaw = py; if (q) q.yaw = qy; }
  // sitting (hips held on the seat) or standing / on the floor (lowest point resting on it); the height eased so
  // that getting up or sitting down never jumps
  const P = C.P, u = C.u;
  if (p.sw !== undefined) { const sw = q && q.sw !== undefined ? q.sw + (p.sw - q.sw) * bl : p.sw, d = sw * u - P.pelvis.y; for (const n of A.BONES) P[n].y += d; }
  else { let low = Infinity; for (const n of A.MAIN_BONES) low = Math.min(low, P[n].y - (n.startsWith('foot') ? 0.065 : n === 'head' ? 0.1 : 0.05) * u); for (const n of A.BONES) P[n].y -= low; }
  if (PIGGY.C === C) piggyPlace(C, P);
  const T = C.b + P.pelvis.y * C.s; C.pw = C.pw == null || PIGGY.C === C ? T : C.pw + (T - C.pw) * Math.min(1, dt * 6); const sh = (C.pw - T) / C.s; for (const n of A.BONES) P[n].y += sh;
  const yw = (q ? (q.yaw || 0) + ((p.yaw || 0) - (q.yaw || 0)) * bl : p.yaw || 0);
  C.g.position.set(C.x, C.b, C.z); C.g.rotation.set(0, C.yaw + yw, 0);
  for (const n of A.BONES) { const bn = C.bones[n]; bn.position.copy(P[n]); bn.quaternion.copy(C.D[n]).multiply(C.RQ[n]); }
  crewHair(C);
}

// ---------------- each frame, and setup ----------------
function stepStudio(dt) {
  stepBed(dt);
  stepClub(dt);
  stepCrew(dt);
  stepPoolCrew(dt);
  stepGuest(dt);
  stepPole(dt);
  stepKeys(dt);
  if (!WASH.on && (ACT.cur || ACT.q.length)) stepAct(dt);
  stepFog(dt); stepLipstick(); stepCamHug(dt); stepTilt(dt);
  stepProps(); stepUFx(dt); stepTalk();
  if (SUB.mesh) { subSync(); SUB.mesh.visible = true; bodyMesh.visible = false; }
  stepToys(dt);
  stepWash(dt);
  stepPool(dt);
  stepPair(dt);
  const ey = MR?.eye?.L; if (ey) U.uEye.value.set(Math.abs(ey.c[0]), ey.c[1], ey.c[2], ey.r);
}
function initStudio() {
  for (const k in {...MKD, ...SKD}) if (S.p[k] === undefined) S.p[k] = {...MKD, ...SKD}[k];
  buildPoseTab(); buildStyleTab(); buildCastTab(); initWash(); initBed(); initClub(); initCrew(); initPool(); initPOV();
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
