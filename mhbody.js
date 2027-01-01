// mhbody.js — the realistic body. MakeHuman's base mesh (CC0, makehumancommunity.org) shaped by its female targets
// in real time, then re-posed onto the app's rig: the same 22 bones and rest frames the motions, physics and soft
// tissue were written for. Everything here is plain math on typed arrays (no three.js), so it also runs in tests.
import {MAIN_BONES, SOFT_BONES, BONES, PARENT, skeleton as refSkeleton, DEFAULT_P as REF_P} from './anatomy.js';

export async function loadMH(base) {
  const [hdr, buf] = await Promise.all([fetch(base + 'body.json').then(r => r.json()), fetch(base + 'body.bin').then(r => r.arrayBuffer())]);
  return fromData(hdr, buf);
}
export function fromData(hdr, buf) {
  const nv = hdr.nv, M = {hdr, nv, nBody: hdr.nBody};
  M.base = new Float32Array(buf, hdr.pos, nv * 3);
  M.idx = new Uint16Array(buf, hdr.idx, hdr.nTri * 3);
  const sk = new Uint8Array(buf, hdr.skin, nv * 8);
  M.si = new Uint8Array(nv * 4); M.sw = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) for (let k = 0; k < 4; k++) { M.si[4 * v + k] = sk[8 * v + k]; M.sw[4 * v + k] = sk[8 * v + 4 + k] / 255; }
  const lp = new Uint8Array(buf, hdr.lip, nv); M.lip = new Float32Array(nv); for (let v = 0; v < nv; v++) M.lip[v] = lp[v] / 255;
  M.boneNames = hdr.bones;                        // our bone per skin index (19: the main bones and the two breasts)
  const e = new Uint16Array(buf, hdr.eye, hdr.eyeTri[0] + hdr.eyeTri[1]);
  M.eyeL = e.subarray(0, hdr.eyeTri[0]); M.eyeR = e.subarray(hdr.eyeTri[0]);
  M.T = {};
  for (const t of hdr.targets) {
    const o = hdr.tgt + t.off;
    M.T[t.name] = {n: t.n, i: new Uint16Array(buf, o, t.n), d: new Int16Array(buf, o + 2 * t.n, 3 * t.n), sc: t.sc};
  }
  M.J = {};
  for (const [k, v] of Object.entries(hdr.joints)) M.J[k] = Uint32Array.from(v);
  M.pos = new Float32Array(nv * 3);
  return M;
}

// ---------------- parameters ----------------
// Macro sliders run 0..1 with 0.5 the average young woman; the rest are -1..1 with 0 unchanged.
export const MH_P = {
  mHeight: 0.5, mWeight: 0.5, mMuscle: 0.5, mProp: 0.5, cup: 0.5, firm: 0.5,
  shoulders: 0, bust: 0, underbust: 0, bustGap: 0, bustLift: 0, bustProj: 0, bustFull: 0,
  waist: 0, hips: 0, hipWidth: 0, glutes: 0, belly: 0, torsoLen: 0, waistHip: 0, vshape: 0,
  thighs: 0, calves: 0, knees: 0, ankles: 0, armFull: 0, wrists: 0, upperLeg: 0, lowerLeg: 0, upperArm: 0, lowerArm: 0,
  neckLen: 0, neckW: 0, hands: 0, feet: 0, fingers: 0, thighGap: 0.5,
  shape: 'none', shapeAmt: 0.6, face: 'none', faceAmt: 0.6,
  headW: 0, headL: 0, headD: 0, faceFat: 0, foreH: 0, temples: 0, browY: 0, browAngle: 0,
  eyeSize: 0, eyeY: 0, eyeGap: 0, eyeOpen: 0, eyeTilt: 0, eyeBags: 0, eyeFold: 0,
  noseSize: 0, noseW: 0, noseL: 0, noseProj: 0, noseY: 0, noseTip: 0, noseBridge: 0, nostrils: 0, noseTipW: 0,
  mouthW: 0, mouthY: 0, upperLip: 0, lowerLip: 0, cupid: 0, smile: 0, dimples: 0,
  chinH: 0, chinW: 0, chinProj: 0, jawline: 0, jawDrop: 0, cheekBones: 0, cheekFull: 0, cheekInner: 0, earSize: 0, earAngle: 0,
  torsoW: 0, torsoD: 0, torsoH: 0, torsoFwd: 0, backW: 0, pecs: 0, chestFront: 0, absTone: 0, navelY: 0, navelD: 0, hipD: 0, hipH: 0, hipY: 0, pelvisTilt: 0, waistLine: 0, legValgus: 0, lidUpper: 0, lidLower: 0, eyeInner: 0, eyeDepth: 0, foldAngle: 0, foldShape: 0, browDepth: 0, noseCurve: 0, noseGreek: 0, noseBase: 0, septum: 0, nostrilW: 0, nostrilAngle: 0, bridgeW: 0, noseMidW: 0, upperLipH: 0, lowerLipH: 0, upperLipW: 0, lowerLipW: 0, cupidW: 0, philtrum: 0, mouthFwd: 0, laughLines: 0, lipCenterUp: 0, lipCenterLow: 0, chinCleft: 0, underbite: 0, cheekY: 0, foreSlope: 0, earLobe: 0, earFlap: 0, earY: 0, faceAge: 0, doubleChin: 0,
  bustRound: 0, bustLower: 0, bustSide: 0, bustAngle: 0, cleavage: 0, gluteLift: 0, gluteRound: 0, gluteWidth: 0, gluteLower: 0, hipDips: 0, loveHandles: 0, saddle: 0,
  bustWidth: 0, bustTear: 0, bustTilt: 0, bustDrop: 0, gluteUpper: 0, gluteGap: 0, hipRound: 0, hipHigh: 0, hipFlare: 0,
  soft: 0.6, bncBust: 0.5, bncGlute: 0.5, bncBelly: 0.5, bncThigh: 0.5, sagBust: 0.3, sagGlute: 0.3, sagBelly: 0.3};
const BI = (dec, inc) => ({dec, inc});
const EASED = {bustGap: 1.05, bustLift: 1.05, bustProj: 1.3};
const LR = (dir, dec, inc) => BI([`${dir}/l-${dec}`, `${dir}/r-${dec}`], [`${dir}/l-${inc}`, `${dir}/r-${inc}`]);
const MODS = {
  shoulders: BI('measure/measure-shoulder-dist-decr', 'measure/measure-shoulder-dist-incr'),
  bust: BI('measure/measure-bust-circ-decr', 'measure/measure-bust-circ-incr'),
  underbust: BI('measure/measure-underbust-circ-decr', 'measure/measure-underbust-circ-incr'),
  bustGap: BI('breast/breast-dist-decr', 'breast/breast-dist-incr'),
  bustLift: BI('breast/breast-trans-down', 'breast/breast-trans-up'),
  bustProj: BI('breast/breast-point-decr', 'breast/breast-point-incr'),
  bustFull: BI('breast/breast-volume-vert-down', 'breast/breast-volume-vert-up'),
  waist: BI('measure/measure-waist-circ-decr', 'measure/measure-waist-circ-incr'),
  hips: BI('measure/measure-hips-circ-decr', 'measure/measure-hips-circ-incr'),
  hipWidth: BI('hip/hip-scale-horiz-decr', 'hip/hip-scale-horiz-incr'),
  glutes: BI('buttocks/buttocks-volume-decr', 'buttocks/buttocks-volume-incr'),
  belly: BI('stomach/stomach-pregnant-decr', 'stomach/stomach-pregnant-incr'),
  torsoLen: BI('measure/measure-napetowaist-dist-decr', 'measure/measure-napetowaist-dist-incr'),
  waistHip: BI('measure/measure-waisttohip-dist-decr', 'measure/measure-waisttohip-dist-incr'),
  vshape: BI('torso/torso-vshape-decr', 'torso/torso-vshape-incr'),
  thighs: BI('measure/measure-thigh-circ-decr', 'measure/measure-thigh-circ-incr'),
  calves: BI('measure/measure-calf-circ-decr', 'measure/measure-calf-circ-incr'),
  knees: BI('measure/measure-knee-circ-decr', 'measure/measure-knee-circ-incr'),
  ankles: BI('measure/measure-ankle-circ-decr', 'measure/measure-ankle-circ-incr'),
  armFull: BI('measure/measure-upperarm-circ-decr', 'measure/measure-upperarm-circ-incr'),
  wrists: BI('measure/measure-wrist-circ-decr', 'measure/measure-wrist-circ-incr'),
  upperLeg: BI('measure/measure-upperleg-height-decr', 'measure/measure-upperleg-height-incr'),
  lowerLeg: BI('measure/measure-lowerleg-height-decr', 'measure/measure-lowerleg-height-incr'),
  upperArm: BI('measure/measure-upperarm-length-decr', 'measure/measure-upperarm-length-incr'),
  lowerArm: BI('measure/measure-lowerarm-length-decr', 'measure/measure-lowerarm-length-incr'),
  neckLen: BI('measure/measure-neck-height-decr', 'measure/measure-neck-height-incr'),
  neckW: BI('measure/measure-neck-circ-decr', 'measure/measure-neck-circ-incr'),
  hands: BI(['armslegs/l-hand-scale-decr', 'armslegs/r-hand-scale-decr'], ['armslegs/l-hand-scale-incr', 'armslegs/r-hand-scale-incr']),
  feet: BI(['armslegs/l-foot-scale-decr', 'armslegs/r-foot-scale-decr'], ['armslegs/l-foot-scale-incr', 'armslegs/r-foot-scale-incr']),
  fingers: BI(['armslegs/l-hand-fingers-length-decr', 'armslegs/r-hand-fingers-length-decr'], ['armslegs/l-hand-fingers-length-incr', 'armslegs/r-hand-fingers-length-incr']),
  headW: BI('head/head-scale-horiz-decr', 'head/head-scale-horiz-incr'), headL: BI('head/head-scale-vert-decr', 'head/head-scale-vert-incr'),
  headD: BI('head/head-scale-depth-decr', 'head/head-scale-depth-incr'), faceFat: BI('head/head-fat-decr', 'head/head-fat-incr'),
  foreH: BI('forehead/forehead-scale-vert-decr', 'forehead/forehead-scale-vert-incr'), temples: BI('forehead/forehead-temple-decr', 'forehead/forehead-temple-incr'),
  browY: BI('eyebrows/eyebrows-trans-down', 'eyebrows/eyebrows-trans-up'), browAngle: BI('eyebrows/eyebrows-angle-down', 'eyebrows/eyebrows-angle-up'),
  eyeSize: LR('eyes', 'eye-scale-decr', 'eye-scale-incr'), eyeY: LR('eyes', 'eye-trans-down', 'eye-trans-up'), eyeGap: LR('eyes', 'eye-trans-in', 'eye-trans-out'),
  eyeOpen: LR('eyes', 'eye-height2-decr', 'eye-height2-incr'), eyeTilt: LR('eyes', 'eye-corner2-down', 'eye-corner2-up'),
  eyeBags: LR('eyes', 'eye-bag-decr', 'eye-bag-incr'), eyeFold: LR('eyes', 'eye-epicanthus-out', 'eye-epicanthus-in'),
  noseSize: BI('nose/nose-volume-decr', 'nose/nose-volume-incr'), noseW: BI('nose/nose-scale-horiz-decr', 'nose/nose-scale-horiz-incr'),
  noseL: BI('nose/nose-scale-vert-decr', 'nose/nose-scale-vert-incr'), noseProj: BI('nose/nose-scale-depth-decr', 'nose/nose-scale-depth-incr'),
  noseY: BI('nose/nose-trans-down', 'nose/nose-trans-up'), noseTip: BI('nose/nose-point-down', 'nose/nose-point-up'),
  noseBridge: BI('nose/nose-hump-decr', 'nose/nose-hump-incr'), nostrils: BI('nose/nose-flaring-decr', 'nose/nose-flaring-incr'),
  noseTipW: BI('nose/nose-point-width-decr', 'nose/nose-point-width-incr'),
  mouthW: BI('mouth/mouth-scale-horiz-decr', 'mouth/mouth-scale-horiz-incr'), mouthY: BI('mouth/mouth-trans-down', 'mouth/mouth-trans-up'),
  upperLip: BI('mouth/mouth-upperlip-volume-decr', 'mouth/mouth-upperlip-volume-incr'), lowerLip: BI('mouth/mouth-lowerlip-volume-decr', 'mouth/mouth-lowerlip-volume-incr'),
  cupid: BI('mouth/mouth-cupidsbow-decr', 'mouth/mouth-cupidsbow-incr'), smile: BI('mouth/mouth-angles-down', 'mouth/mouth-angles-up'),
  dimples: BI('mouth/mouth-dimples-out', 'mouth/mouth-dimples-in'),
  chinH: BI('chin/chin-height-decr', 'chin/chin-height-incr'), chinW: BI('chin/chin-width-decr', 'chin/chin-width-incr'),
  chinProj: BI('chin/chin-prominent-decr', 'chin/chin-prominent-incr'), jawline: BI('chin/chin-bones-decr', 'chin/chin-bones-incr'),
  jawDrop: BI('chin/chin-jaw-drop-decr', 'chin/chin-jaw-drop-incr'),
  cheekBones: LR('cheek', 'cheek-bones-decr', 'cheek-bones-incr'), cheekFull: LR('cheek', 'cheek-volume-decr', 'cheek-volume-incr'),
  cheekInner: LR('cheek', 'cheek-inner-decr', 'cheek-inner-incr'), earSize: LR('ears', 'ear-scale-decr', 'ear-scale-incr'),
  earAngle: LR('ears', 'ear-wing-decr', 'ear-wing-incr'),
  torsoW: BI('torso/torso-scale-horiz-decr', 'torso/torso-scale-horiz-incr'),
  torsoD: BI('torso/torso-scale-depth-decr', 'torso/torso-scale-depth-incr'),
  torsoH: BI('torso/torso-scale-vert-decr', 'torso/torso-scale-vert-incr'),
  torsoFwd: BI('torso/torso-trans-backward', 'torso/torso-trans-forward'),
  backW: BI('torso/torso-muscle-dorsi-decr', 'torso/torso-muscle-dorsi-incr'),
  pecs: BI('torso/torso-muscle-pectoral-decr', 'torso/torso-muscle-pectoral-incr'),
  chestFront: BI('measure/measure-frontchest-dist-decr', 'measure/measure-frontchest-dist-incr'),
  absTone: BI('stomach/stomach-tone-decr', 'stomach/stomach-tone-incr'),
  navelY: BI('stomach/stomach-navel-down', 'stomach/stomach-navel-up'),
  navelD: BI('stomach/stomach-navel-out', 'stomach/stomach-navel-in'),
  hipD: BI('hip/hip-scale-depth-decr', 'hip/hip-scale-depth-incr'),
  hipH: BI('hip/hip-scale-vert-decr', 'hip/hip-scale-vert-incr'),
  hipY: BI('hip/hip-trans-down', 'hip/hip-trans-up'),
  pelvisTilt: BI('hip/hip-trans-backward', 'hip/hip-trans-forward'),
  waistLine: BI('hip/hip-waist-down', 'hip/hip-waist-up'),
  legValgus: LR('armslegs', 'leg-valgus-decr', 'leg-valgus-incr'),
  lidUpper: LR('eyes', 'eye-height1-decr', 'eye-height1-incr'),
  lidLower: LR('eyes', 'eye-height3-decr', 'eye-height3-incr'),
  eyeInner: LR('eyes', 'eye-corner1-down', 'eye-corner1-up'),
  eyeDepth: LR('eyes', 'eye-push1-in', 'eye-push1-out'),
  foldAngle: LR('eyes', 'eye-eyefold-angle-down', 'eye-eyefold-angle-up'),
  foldShape: LR('eyes', 'eye-eyefold-concave', 'eye-eyefold-convex'),
  browDepth: BI('eyebrows/eyebrows-trans-backward', 'eyebrows/eyebrows-trans-forward'),
  noseCurve: BI('nose/nose-curve-concave', 'nose/nose-curve-convex'),
  noseGreek: BI('nose/nose-greek-decr', 'nose/nose-greek-incr'),
  noseBase: BI('nose/nose-base-down', 'nose/nose-base-up'),
  septum: BI('nose/nose-septumangle-decr', 'nose/nose-septumangle-incr'),
  nostrilW: BI('nose/nose-nostrils-width-decr', 'nose/nose-nostrils-width-incr'),
  nostrilAngle: BI('nose/nose-nostrils-angle-down', 'nose/nose-nostrils-angle-up'),
  bridgeW: BI('nose/nose-width1-decr', 'nose/nose-width1-incr'),
  noseMidW: BI('nose/nose-width2-decr', 'nose/nose-width2-incr'),
  upperLipH: BI('mouth/mouth-upperlip-height-decr', 'mouth/mouth-upperlip-height-incr'),
  lowerLipH: BI('mouth/mouth-lowerlip-height-decr', 'mouth/mouth-lowerlip-height-incr'),
  upperLipW: BI('mouth/mouth-upperlip-width-decr', 'mouth/mouth-upperlip-width-incr'),
  lowerLipW: BI('mouth/mouth-lowerlip-width-decr', 'mouth/mouth-lowerlip-width-incr'),
  cupidW: BI('mouth/mouth-cupidsbow-width-decr', 'mouth/mouth-cupidsbow-width-incr'),
  philtrum: BI('mouth/mouth-philtrum-volume-decr', 'mouth/mouth-philtrum-volume-incr'),
  mouthFwd: BI('mouth/mouth-trans-backward', 'mouth/mouth-trans-forward'),
  laughLines: BI('mouth/mouth-laugh-lines-in', 'mouth/mouth-laugh-lines-out'),
  lipCenterUp: BI('mouth/mouth-upperlip-middle-down', 'mouth/mouth-upperlip-middle-up'),
  lipCenterLow: BI('mouth/mouth-lowerlip-middle-down', 'mouth/mouth-lowerlip-middle-up'),
  chinCleft: BI('chin/chin-cleft-decr', 'chin/chin-cleft-incr'),
  underbite: BI('chin/chin-prognathism-decr', 'chin/chin-prognathism-incr'),
  cheekY: LR('cheek', 'cheek-trans-down', 'cheek-trans-up'),
  foreSlope: BI('forehead/forehead-trans-backward', 'forehead/forehead-trans-forward'),
  earLobe: LR('ears', 'ear-lobe-decr', 'ear-lobe-incr'),
  earFlap: LR('ears', 'ear-flap-decr', 'ear-flap-incr'),
  earY: LR('ears', 'ear-trans-down', 'ear-trans-up'),
  faceAge: BI('head/head-age-decr', 'head/head-age-incr'),
  doubleChin: BI('neck/neck-double-decr', 'neck/neck-double-incr')};
export const FACES = [['none', 'Natural'], ['oval', 'Oval'], ['round', 'Round'], ['square', 'Square'], ['diamond', 'Diamond'], ['triangular', 'Triangle'],
  ['invertedtriangular', 'Heart'], ['rectangular', 'Long']];
export const SHAPES = [['none', 'Natural'], ['neat-hourglass', 'Hourglass'], ['full-hourglass', 'Full hourglass'], ['triangle', 'Pear'], ['apple', 'Apple'],
  ['rectangle', 'Straight'], ['invert-triangle', 'Inverted triangle'], ['diamond', 'Diamond'], ['lean-column', 'Lean column']];

// MakeHuman's own macro blending: muscle and weight each pick between their min, average and max targets.
const tri = x => x < 0.5 ? {min: 1 - x / 0.5, average: x / 0.5, max: 0} : {min: 0, average: 1 - (x - 0.5) / 0.5, max: (x - 0.5) / 0.5};
const cl = (x, a, b) => Math.min(b, Math.max(a, x));
export function targetWeights(P) {
  const out = new Map(), add = (n, w) => { if (Math.abs(w) > 1e-4) out.set(n, (out.get(n) || 0) + w); };
  const mu = tri(cl(P.mMuscle, 0, 1)), we = tri(cl(P.mWeight, 0, 1)), cu = tri(cl(P.cup, 0, 1)), fi = tri(cl(P.firm, 0, 1));
  const h = cl(P.mHeight, 0, 1), pr = cl(P.mProp, 0, 1);
  add('macrodetails/caucasian-female-young', 1);
  for (const [m, wm] of Object.entries(mu)) for (const [w, ww] of Object.entries(we)) {
    const k = wm * ww; if (k < 1e-4) continue;
    const mw = `female-young-${m}muscle-${w}weight`;
    add(`macrodetails/universal-${mw}`, k);
    if (h < 0.5) add(`macrodetails/height/${mw}-minheight`, k * (1 - h / 0.5)); else add(`macrodetails/height/${mw}-maxheight`, k * (h - 0.5) / 0.5);
    if (pr > 0.5) add(`macrodetails/proportions/${mw}-idealproportions`, k * (pr - 0.5) / 0.5);
    else add(`macrodetails/proportions/${mw}-uncommonproportions`, k * (0.5 - pr) / 0.5);
    for (const [c, wc] of Object.entries(cu)) for (const [f, wf] of Object.entries(fi)) {
      if (c === 'average' && f === 'average') continue;
      add(`breast/${mw}-${c}cup-${f}firmness`, k * wc * wf);
    }
    // past the largest cup: carry on along the same change
    if (P.cup > 1) for (const [f, wf] of Object.entries(fi)) add(`breast/${mw}-maxcup-${f}firmness`, k * wf * cl((P.cup - 1) * 2, 0, 1));
  }
  for (const [k, m] of Object.entries(MODS)) {
    const v = cl(P[k] ?? 0, -2, 2); if (!v) continue;
    // spacing, height and projection fold the body when pushed past their targets: full effect to 0.7, easing to a limit after
    const a = Math.abs(v), q = EASED[k] && a > 0.7 ? 0.7 + (EASED[k] - 0.7) * (1 - Math.exp(-(a - 0.7) / (EASED[k] - 0.7))) : a;
    for (const n of [].concat(v < 0 ? m.dec : m.inc)) add(n, q);
  }
  // resting sag: heavier, lower-hanging tissue (the springs add more as she moves)
  add('breast/breast-volume-vert-down', 0.5 * cl((P.sagBust ?? 0.3) - 0.3, -0.3, 0.7));
  add('breast/breast-trans-down', 0.35 * cl((P.sagBust ?? 0.3) - 0.3, -0.3, 0.7));
  if (P.shape && P.shape !== 'none') add(`bodyshapes/bodyshapes-elvs-fem-${P.shape}`, cl(P.shapeAmt ?? 0.6, 0, 1));
  if (P.face && P.face !== 'none') add(`head/head-${P.face}`, cl(P.faceAmt ?? 0.6, 0, 1));
  return out;
}
export function morph(M, P) {
  const pos = M.pos; pos.set(M.base);
  for (const [n, w] of targetWeights(P)) {
    const t = M.T[n]; if (!t) continue;
    const s = t.sc * w, I = t.i, D = t.d;
    for (let k = 0; k < t.n; k++) { const o = 3 * I[k], d = 3 * k; pos[o] += D[d] * s; pos[o + 1] += D[d + 1] * s; pos[o + 2] += D[d + 2] * s; }
  }
  return pos;
}
export function joint(M, pos, name) {
  const v = M.J[name]; let x = 0, y = 0, z = 0;
  for (const i of v) { x += pos[3 * i]; y += pos[3 * i + 1]; z += pos[3 * i + 2]; }
  return [x / v.length, y / v.length, z / v.length];
}
export const bonePt = (M, pos, bone, end) => joint(M, pos, M.hdr.boneJ[bone][end === 'tail' ? 1 : 0]);

// ---------------- re-posing onto the app's rig ----------------
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]};
// 3x3 matrices as lists of columns (like sdf.js): R[0] is where local x goes
const I3 = () => [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const mv = (R, v) => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];
const mm = (A, B) => B.map(c => mv(A, c));
// the shortest rotation taking direction a onto direction b
function arc(a, b) {
  a = V.norm(a); b = V.norm(b);
  const c = V.dot(a, b), k = V.cross(a, b), s = Math.hypot(...k);
  if (s < 1e-9) return I3();
  const n = V.mul(k, 1 / s), t = Math.atan2(s, c), C = Math.cos(t), S = Math.sin(t), U = 1 - C, [x, y, z] = n;
  return [[C + x * x * U, y * x * U + z * S, z * x * U - y * S], [x * y * U - z * S, C + y * y * U, z * y * U + x * S], [x * z * U + y * S, y * z * U - x * S, C + z * z * U]];
}
const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return [[c, 0, -s], [0, 1, 0], [s, 0, c]]; };
const rotZ = a => { const c = Math.cos(a), s = Math.sin(a); return [[c, s, 0], [-s, c, 0], [0, 0, 1]]; };

// Each of our bones runs between two MakeHuman joints. 'align' bones are turned to the app's rest direction
// (arms hang closer to the body, elbows nearly straight, legs together); the rest keep MakeHuman's own posture.
const SEG = {
  pelvis: ['hips', 'spine04'], abdomen: ['spine04', 'spine02'], chest: ['spine02', 'neck01'], neck: ['neck01', 'head'], head: ['head', 'headTop'],
  upperArm: ['upperarm01', 'lowerarm01', 'align'], forearm: ['lowerarm01', 'wrist', 'align'], hand: ['wrist', 'finger3-3:tail'],
  thigh: ['upperleg01', 'lowerleg01', 'align'], shin: ['lowerleg01', 'foot', 'align'], foot: ['foot', 'ground', 'align']};
const REF = refSkeleton(REF_P);

export function build(M, P) {
  const pos = morph(M, P), side = n => n.endsWith('_L') ? 'L' : n.endsWith('_R') ? 'R' : '';
  const pt = (name, s) => {
    if (name === 'hips') return V.lerp(bonePt(M, pos, 'upperleg01.L'), bonePt(M, pos, 'upperleg01.R'), 0.5).map((v, i) => i === 0 ? 0 : v);
    if (name === 'headTop') return bonePt(M, pos, 'head', 'tail');
    if (name === 'ground') { const f = bonePt(M, pos, 'foot.' + s); return [f[0], f[1] - 0.07, f[2]]; }
    const [b, e] = name.split(':');
    return bonePt(M, pos, b.match(/^(upperarm|lowerarm|wrist|finger|upperleg|lowerleg|foot)/) ? b + '.' + s : b, e);
  };
  // MakeHuman joints, then each bone's world rotation (Q) and new head position (H) down the hierarchy
  const J0 = {}, J1 = {}, Q = {}, H0 = {}, H1 = {};
  const gap = 0.02 + 0.075 * cl(P.thighGap ?? 0.5, 0, 1);
  for (const n of MAIN_BONES) {
    const t = n.split('_')[0], s = side(n), sg = SEG[t];
    J0[n] = pt(sg[0], s); J1[n] = pt(sg[1], s);
    const par = PARENT[n] || (t === 'upperArm' ? 'chest' : t === 'thigh' ? 'pelvis' : null);
    const Qp = par ? Q[par] : I3();
    H0[n] = J0[n];
    H1[n] = par ? V.add(H1[par], mv(Qp, V.sub(J0[n], H0[par]))) : J0[n];
    if (sg[2] === 'align') {
      let want = REF[n].R[1];
      if (t === 'thigh') want = mv(rotZ((s === 'L' ? 1 : -1) * (gap - 0.02)), want);
      if (t === 'foot') want = [0, -1, 0];
      Q[n] = mm(arc(mv(Qp, V.sub(J1[n], J0[n])), want), Qp);
    } else Q[n] = Qp;
  }
  // re-pose: linear blend skinning with MakeHuman's weights (fingers ride the hand, toes the foot)
  const nb = M.nBody, out = new Float32Array(nb * 3), bi = M.boneNames.map(n => n.startsWith('breast') ? 'chest' : n);
  const bQ = bi.map(n => Q[n]), bH0 = bi.map(n => H0[n]), bH1 = bi.map(n => H1[n]);
  for (let v = 0; v < nb; v++) {
    const p = [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]]; let x = 0, y = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = M.sw[4 * v + k]; if (!w) continue;
      const b = M.si[4 * v + k], r = mv(bQ[b], V.sub(p, bH0[b]));
      x += w * (r[0] + bH1[b][0]); y += w * (r[1] + bH1[b][1]); z += w * (r[2] + bH1[b][2]);
    }
    out[3 * v] = x; out[3 * v + 1] = y; out[3 * v + 2] = z;
  }
  let ymin = Infinity, ymax = -Infinity;
  for (let v = 0; v < nb; v++) { ymin = Math.min(ymin, out[3 * v + 1]); ymax = Math.max(ymax, out[3 * v + 1]); }
  for (let v = 0; v < nb; v++) out[3 * v + 1] -= ymin;
  smoothApex(M, out);
  smoothCrotch(M, out);
  const lift = p => [p[0], p[1] - ymin, p[2]], height = ymax - ymin, s = height / 1.66;
  // the skeleton in the app's format: reference frames turned (shortest way) onto the re-posed bones
  const SK = {};
  for (const n of MAIN_BONES) {
    const t = n.split('_')[0], d = mv(Q[n], V.sub(J1[n], J0[n])), L = Math.hypot(...d), ref = REF[n];
    const R = t === 'pelvis' ? ref.R : mm(arc(ref.R[1], d), ref.R);
    const u = t === 'head' ? s * 0.95 : t === 'hand' ? s * 0.9 : t === 'foot' ? s * 0.92 : s;
    SK[n] = {...ref, R, t: lift(H1[n]), u, len: t === 'foot' ? H1[n][1] - ymin : L, g: 1};
  }
  // eyes: the centre and radius of MakeHuman's eyeball helpers (they ride the head, which is not re-posed)
  const eye = {};
  for (const [k, tri] of [['L', M.eyeL], ['R', M.eyeR]]) {
    const vs = [...new Set(tri)]; let c = [0, 0, 0];
    for (const i of vs) c = V.add(c, [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]);
    c = V.mul(c, 1 / vs.length);
    let r = 0; for (const i of vs) r += Math.hypot(pos[3 * i] - c[0], pos[3 * i + 1] - c[1], pos[3 * i + 2] - c[2]);
    eye[k] = {c: lift(mv(Q.head, V.sub(c, H0.head)).map((x, i) => x + H1.head[i])), r: r / vs.length};
  }
  // soft-tissue bones: breasts toward the front of the breast, glutes and belly at their fullest point
  const brL = V.lerp(bonePt(M, pos, 'breast.L'), bonePt(M, pos, 'breast.L', 'tail'), 0.72), brR = V.lerp(bonePt(M, pos, 'breast.R'), bonePt(M, pos, 'breast.R', 'tail'), 0.72);
  const toNew = (p, par) => lift(V.add(H1[par], mv(Q[par], V.sub(p, H0[par]))));
  SK.breast_L = {...REF.breast_L, R: SK.chest.R, t: toNew(brL, 'chest'), u: s, len: 0.06 * s, g: 1};
  SK.breast_R = {...REF.breast_R, R: SK.chest.R, t: toNew(brR, 'chest'), u: s, len: 0.06 * s, g: 1};
  const pv = SK.pelvis.t, ab = SK.abdomen.t;
  for (const [n, d] of [['glute_L', 1], ['glute_R', -1]]) {
    let zb = Infinity;
    for (let v = 0; v < nb; v++) { const x = out[3 * v] * d, y = out[3 * v + 1] - pv[1]; if (x > 0.03 && x < 0.12 && y > -0.08 && y < 0.02) zb = Math.min(zb, out[3 * v + 2]); }
    SK[n] = {...REF[n], R: SK.pelvis.R, t: [d * 0.07 * s, pv[1] - 0.03 * s, zb + 0.06 * s], u: s, len: 0.06 * s, g: 1};
  }
  let zf = -Infinity;
  for (let v = 0; v < nb; v++) { const x = out[3 * v], y = out[3 * v + 1] - ab[1]; if (Math.abs(x) < 0.04 && y > -0.06 && y < 0.04) zf = Math.max(zf, out[3 * v + 2]); }
  SK.belly = {...REF.belly, R: SK.abdomen.R, t: [0, ab[1] - 0.015 * s, zf - 0.06 * s], u: s, len: 0.05 * s, g: 1};
  const tip = {L: toNew(bonePt(M, pos, 'breast.L', 'tail'), 'chest'), R: toNew(bonePt(M, pos, 'breast.R', 'tail'), 'chest')};
  // finger bones, from MakeHuman's finger joints carried with the hand. Each one's y runs down its phalanx and its x is
  // the curl axis, so a positive turn about x bends the finger toward the palm; z (about the palm normal) spreads it.
  const fj = {};
  for (const sd of ['L', 'R']) {
    const J = (b, e) => toNew(bonePt(M, pos, b + '.' + sd, e), 'hand_' + sd);
    const kl = V.sub(J('finger5-1'), J('finger2-1')), dm = V.sub(J('finger3-3', 'tail'), J('finger3-1'));
    const pn = V.mul(V.norm(V.cross(kl, dm)), sd === 'L' ? -1 : 1); // palm normal, out of the palm
    fj[sd] = [];
    for (let f = 1; f <= 5; f++) {
      const ch = [];
      for (let j = 1; j <= 3; j++) {
        const h = J(`finger${f}-${j}`), tl = J(`finger${f}-${j}`, 'tail'), y = V.norm(V.sub(tl, h));
        const x = V.norm(V.cross(y, pn)), z = V.cross(x, y);
        SK[`f${f}${j}_${sd}`] = {R: [x, y, z], t: h, u: s, len: Math.hypot(...V.sub(tl, h)), g: 1};
        ch.push([h, tl]);
      }
      fj[sd].push(ch);
    }
  }
  sculpt(M, out, P, SK, tip, s);
  return {pos: out, SK, eye, height, ymin, s, tip, fj};
}

// Extra shaping MakeHuman has no targets for: bust roundness and fullness, its angle and cleavage, glute lift,
// projection, width and lower fullness, hip dips, love handles and outer thighs. Each is a smooth displacement
// (millimetres per slider step) masked to its region: the bust by its own skin weights, the rest by height and by how
// far out a vertex lies in its slice of the body (so arms, the front and the inner thighs are left alone).
export const SCULPT = ['bustRound', 'bustLower', 'bustSide', 'bustAngle', 'cleavage', 'gluteLift', 'gluteRound', 'gluteWidth', 'gluteLower', 'hipDips', 'loveHandles', 'saddle', 'bustWidth', 'bustTear', 'bustTilt', 'bustDrop', 'gluteUpper', 'gluteGap', 'hipRound', 'hipHigh', 'hipFlare'];
const sst = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function sculpt(M, out, P, SK, tip, u) {
  if (!SCULPT.some(k => P[k])) return;
  const nb = M.nBody, bn = M.boneNames, brI = {L: bn.indexOf('breast_L'), R: bn.indexOf('breast_R')};
  const armI = new Set(bn.map((n, i) => /upperArm|forearm|hand/.test(n) ? i : -1).filter(i => i >= 0));
  const v = k => P[k] || 0, pv = SK.pelvis.t, arm = new Float32Array(nb), half = new Float32Array(300);
  for (let i = 0; i < nb; i++) {
    for (let k = 0; k < 4; k++) if (armI.has(M.si[4 * i + k])) arm[i] += M.sw[4 * i + k];
    if (arm[i] < 0.05) { const b = Math.max(0, Math.min(299, Math.round(out[3 * i + 1] * 100))); half[b] = Math.max(half[b], Math.abs(out[3 * i])); }
  }
  const D = new Float32Array(nb * 3);
  for (let i = 0; i < nb; i++) {
    const x = out[3 * i], y = out[3 * i + 1], z = out[3 * i + 2], sg = x >= 0 ? 1 : -1, ax = Math.abs(x);
    let dx = 0, dy = 0, dz = 0;
    // bust
    for (const sd of ['L', 'R']) {
      let w = 0; for (let k = 0; k < 4; k++) if (M.si[4 * i + k] === brI[sd]) w += M.sw[4 * i + k];
      if (w < 0.01) continue;
      const c = SK['breast_' + sd].t, r = 0.07 * u, ry = y - c[1], cx = Math.abs(c[0]);
      const up = sst(-0.2 * r, 0.7 * r, ry), lo = 1 - sst(-0.7 * r, 0.2 * r, ry), front = sst(c[2] - 0.04 * u, c[2] + 0.02 * u, z);
      const outer = sst(0, 0.8 * r, ax - cx), inner = sst(0, 0.8 * r, cx - ax);
      dz += w * front * (v('bustRound') * 0.012 * up + v('bustLower') * 0.012 * lo + v('cleavage') * 0.006 * inner) * u;
      dy -= w * v('bustLower') * 0.004 * lo * u;
      dx += sg * w * (v('bustSide') * 0.01 * outer - v('cleavage') * 0.008 * inner) * u;
      const fwd = Math.max(0, z - (c[2] - 0.04 * u));
      dx += sg * w * v('bustWidth') * 0.26 * (ax - cx); // wider or narrower about its own middle
      dz += w * front * v('bustTear') * (0.01 * lo - 0.012 * up) * u; dy -= w * front * v('bustTear') * 0.004 * lo * u; // fuller below, a straighter slope above
      dy += w * v('bustTilt') * 0.22 * fwd; // pointing up or down
      dy -= w * front * v('bustDrop') * 0.016 * (0.35 + 0.65 * lo) * u; // longer, hanging lower
      dx += sg * w * front * v('bustAngle') * 0.3 * Math.max(0, z - (c[2] - 0.04 * u));
    }
    if (arm[i] < 0.3) {
      const keep = 1 - arm[i] / 0.3, H = half[Math.max(0, Math.min(299, Math.round(y * 100)))] || 1, outr = sst(0.72, 0.96, ax / H);
      // glutes: the back of the hips, around each glute's fullest point
      for (const [sd, d] of [['L', 1], ['R', -1]]) {
        if (x * d <= 0) continue;
        const c = SK['glute_' + sd].t, ex = x - c[0], ey = y - c[1], q = Math.exp(-(ex * ex + ey * ey) / (0.1 * u) ** 2);
        const back = sst(c[2] + 0.015 * u, c[2] - 0.04 * u, z), m = q * back * keep * (1 - sst(0.02 * u, 0.085 * u, ey)), lower = sst(0.03 * u, -0.07 * u, ey);
        dz -= m * (v('gluteRound') * 0.014 + v('gluteLower') * 0.012 * lower) * u;
        dy += m * v('gluteLift') * 0.012 * (0.4 + 0.6 * lower) * u;
        dx += d * m * v('gluteWidth') * 0.01 * u;
        const mu = q * back * keep * sst(-0.02 * u, 0.045 * u, ey) * (1 - sst(0.075 * u, 0.13 * u, ey)), nx = Math.exp(-((x * d) ** 2) / (0.035 * u) ** 2);
        dz -= mu * v('gluteUpper') * 0.02 * u; // the shelf above
        dz += q * back * keep * nx * sst(0.004 * u, 0.02 * u, x * d) * v('gluteGap') * 0.01 * u; dx += d * m * nx * v('gluteGap') * 0.004 * u;
      }
      // hip dips, love handles and outer thighs: the outer edge of the body at their heights
      const band = (y0, w) => Math.exp(-((y - y0) ** 2) / (w * w));
      { const n = k => { const q = v(k); return q < 0 ? 0.55 * q : q; }, sd = Math.min(1.15, (ax / (0.15 * u)) ** 2);
        dx += sg * sd * keep * (n('hipRound') * 0.016 * band(pv[1] - 0.03 * u, 0.1 * u) + n('hipHigh') * 0.014 * band(pv[1] + 0.075 * u, 0.06 * u) + n('hipFlare') * 0.016 * band(pv[1] - 0.075 * u, 0.08 * u)) * u; }
      dx += sg * outr * keep * (v('hipDips') * 0.012 * band(pv[1] + 0.0 * u, 0.045 * u) + v('loveHandles') * 0.012 * band(pv[1] + 0.14 * u, 0.04 * u) * sst(pv[2] + 0.06 * u, pv[2] - 0.02 * u, z)
        + v('saddle') * 0.014 * band(pv[1] - 0.12 * u, 0.06 * u)) * u;
    }
    D[3 * i] = dx; D[3 * i + 1] = dy; D[3 * i + 2] = dz;
  }
  for (let i = 0; i < nb * 3; i++) out[i] += D[i];
}

// Skin weights in the app's bone order, with glute and belly springs blended in (computed once, on the first shape).
export function skinWeights(M, r) {
  const nb = M.nBody, si = new Uint16Array(nb * 4), sw = new Float32Array(nb * 4), map = M.boneNames.map(n => BONES.indexOf(n));
  const pos = r.pos, SK = r.SK, s = r.s, fingHosts = [['L', BONES.indexOf('hand_L')], ['R', BONES.indexOf('hand_R')]];
  const soft = [['glute_L', SK.glute_L.t, [0.085, 0.085, 0.075], 0.8, v => pos[3 * v + 2] < SK.glute_L.t[2] + 0.01],
    ['glute_R', SK.glute_R.t, [0.085, 0.085, 0.075], 0.8, v => pos[3 * v + 2] < SK.glute_R.t[2] + 0.01],
    ['belly', SK.belly.t, [0.12, 0.09, 0.08], 0.6, v => pos[3 * v + 2] > SK.belly.t[2]]];
  const all = new Array(nb);
  for (let v = 0; v < nb; v++) {
    const ws = []; all[v] = ws; for (let k = 0; k < 4; k++) if (M.sw[4 * v + k]) ws.push([map[M.si[4 * v + k]], M.sw[4 * v + k]]);
    for (const [n, c, rr, mx, ok] of soft) {
      if (!ok(v)) continue;
      const dx = (pos[3 * v] - c[0]) / (rr[0] * s), dy = (pos[3 * v + 1] - c[1]) / (rr[1] * s), dz = (pos[3 * v + 2] - c[2]) / (rr[2] * s), q = dx * dx + dy * dy + dz * dz;
      if (q >= 1) continue;
      // only skin the torso carries (no arms), and only part of a thigh's
      const host = ws.reduce((a, [b, w]) => a + (/pelvis|abdomen|thigh|chest/.test(BONES[b]) ? w : 0), 0);
      const w = mx * (1 - q) * (1 - q) * host; if (w < 0.01) continue;
      for (const e of ws) e[1] *= 1 - w;
      ws.push([BONES.indexOf(n), w]);
    }
    // the hand's share goes to the finger the vertex lies along, blended across each knuckle
    for (const [sd, hb] of fingHosts) {
      const e = ws.find(x => x[0] === hb); if (!e) continue;
      const p = [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]];
      let best = Infinity, bf = 0, bs = 0;
      r.fj[sd].forEach((ch, f) => {
        let acc = 0;
        ch.forEach(([a, b], j) => {
          const d = V.sub(b, a), L = Math.hypot(...d), tt = V.dot(V.sub(p, a), d) / (L * L), tc = Math.max(j ? 0 : -0.6, Math.min(j === 2 ? 1.3 : 1, tt));
          const dist = Math.hypot(...V.sub(p, V.add(a, V.mul(d, tc))));
          if (dist < best) { best = dist; bf = f; bs = acc + tc * L; }
          acc += L;
        });
      });
      const ch = r.fj[sd][bf], Ls = ch.map(([a, b]) => Math.hypot(...V.sub(b, a)));
      const at = [0, Ls[0], Ls[0] + Ls[1]], bw = [Ls[0] * (bf ? 0.28 : 0.45), Math.min(Ls[0], Ls[1]) * 0.3, Math.min(Ls[1], Ls[2]) * 0.32];
      const c = at.map((x, k) => { const q = Math.max(0, Math.min(1, (bs - x + bw[k]) / (2 * bw[k]))); return q * q * (3 - 2 * q); });
      const wh = e[1]; e[1] = wh * (1 - c[0]);
      for (let k = 0; k < 3; k++) { const w = wh * (c[k] - (c[k + 1] ?? 0)); if (w > 1e-4) ws.push([BONES.indexOf(`f${bf + 1}${k + 1}_${sd}`), w]); }
    }
  }
  // elbows and knees: MakeHuman hands a vertex from one bone to the next over a narrow band, so a bent joint
  // creased into a pinch. The weights round each of these joints are blurred over the mesh, spreading the bend
  // over a longer stretch of skin (the shader's dual-quaternion skinning then keeps its volume).
  const nbr = neighbours(M), J = [];
  for (const sd of ['L', 'R']) { J.push([SK['forearm_' + sd].t, 0.075 * s]); J.push([SK['shin_' + sd].t, 0.095 * s]); J.push([SK['upperArm_' + sd].t, 0.15 * s]); J.push([SK['thigh_' + sd].t, 0.14 * s]); }
  // finger joints: on the inside of a bent finger the nearest bone switches at once, which showed as a hard band
  for (const sd of ['L', 'R']) for (let f = 1; f <= 5; f++) for (const j of [2, 3]) if (SK[`f${f}${j}_${sd}`]) J.push([SK[`f${f}${j}_${sd}`].t, 0.019 * s]);
  const zone = [], fall = [];
  for (let v = 0; v < nb; v++) {
    let f = 0; for (const [c, R0] of J) { const d = Math.hypot(pos[3 * v] - c[0], pos[3 * v + 1] - c[1], pos[3 * v + 2] - c[2]); if (d < R0) { const q = 1 - d / R0; f = Math.max(f, q * q * (3 - 2 * q)); } }
    if (f > 0) { zone.push(v); fall.push(f); }
  }
  for (let it = 0; it < 14; it++) {
    const next = zone.map((v, i) => {
      const acc = new Map(), n = nbr[v];
      for (const j of n) for (const [b, w] of all[j]) acc.set(b, (acc.get(b) ?? 0) + w / n.length);
      const a = 0.65 * fall[i], out = new Map();
      for (const [b, w] of all[v]) out.set(b, (1 - a) * w);
      for (const [b, w] of acc) out.set(b, (out.get(b) ?? 0) + a * w);
      return [...out];
    });
    zone.forEach((v, i) => { all[v] = next[i]; });
  }
  // Skin the upper arm carries takes its torso share from the chest alone. With an arm overhead and the neck tipped
  // back the two are more than half a turn apart, and blending them took the long way round: a crease over the shoulder.
  const bC = BONES.indexOf('chest'), bArm = ['L', 'R'].map(sd => BONES.indexOf('upperArm_' + sd)), bFar = ['neck', 'head', 'abdomen', 'belly', 'pelvis'].map(n => BONES.indexOf(n));
  for (let v = 0; v < nb; v++) {
    const ws = all[v], a = ws.reduce((t, [b, w]) => t + (bArm.includes(b) ? w : 0), 0); if (a < 1e-4) continue;
    const q = Math.min(1, a / 0.06), k = q * q * (3 - 2 * q); let got = 0;
    for (const e of ws) if (bFar.includes(e[0])) { got += e[1] * k; e[1] *= 1 - k; }
    if (got) { const c = ws.find(e => e[0] === bC); if (c) c[1] += got; else ws.push([bC, got]); }
  }
  for (let v = 0; v < nb; v++) {
    const ws = all[v]; ws.sort((a, b) => b[1] - a[1]); const top = ws.slice(0, 4), tot = top.reduce((a, e) => a + e[1], 0) || 1;
    top.forEach(([b, w], k) => { si[4 * v + k] = b; sw[4 * v + k] = w / tot; });
  }
  return {si, sw};
}

// Smooth vertex normals of the body.
export function normals(M, pos, out) {
  const nb = M.nBody, I = M.idx, n = out || new Float32Array(nb * 3); n.fill(0);
  for (let t = 0; t < I.length; t += 3) {
    const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const o of [a, b, c]) { n[o] += x; n[o + 1] += y; n[o + 2] += z; }
  }
  for (let v = 0; v < nb; v++) { const l = Math.hypot(n[3 * v], n[3 * v + 1], n[3 * v + 2]) || 1; n[3 * v] /= l; n[3 * v + 1] /= l; n[3 * v + 2] /= l; }
  return n;
}

// Tape measurements (cm): the convex hull of a horizontal slice through the torso, as a tape would lie.
export function measure(M, pos, armW) {
  const I = M.idx, slice = y => {
    const pts = [];
    for (let t = 0; t < I.length; t += 3) {
      const ids = [I[t], I[t + 1], I[t + 2]];
      if (armW && ids.some(i => armW[i] > 0.3)) continue;
      for (let k = 0; k < 3; k++) {
        const a = ids[k], b = ids[(k + 1) % 3], ya = pos[3 * a + 1], yb = pos[3 * b + 1];
        if ((ya - y) * (yb - y) >= 0 || ya === yb) continue;
        const f = (y - ya) / (yb - ya);
        pts.push([pos[3 * a] + (pos[3 * b] - pos[3 * a]) * f, pos[3 * a + 2] + (pos[3 * b + 2] - pos[3 * a + 2]) * f]);
      }
    }
    if (pts.length < 3) return 0;
    pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), H = [];
    for (const p of pts) { while (H.length >= 2 && cr(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop(); H.push(p); }
    for (let i = pts.length - 2, t = H.length + 1; i >= 0; i--) { const p = pts[i]; while (H.length >= t && cr(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop(); H.push(p); }
    let L = 0; for (let i = 1; i < H.length; i++) L += Math.hypot(H[i][0] - H[i - 1][0], H[i][1] - H[i - 1][1]);
    return L * 100;
  };
  return slice;
}

// Nothing explicit: the breast apex is smoothed into a plain rounded curve (the clothing covers it as well).
function neighbours(M) {
  if (M.nbr) return M.nbr;
  const nb = M.nBody, sets = Array.from({length: nb}, () => new Set()), I = M.idx;
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const a = I[t + k], b = I[t + (k + 1) % 3]; sets[a].add(b); sets[b].add(a); }
  return (M.nbr = sets.map(x => Uint16Array.from(x)));
}
// Soften the groin crease (fitted clothing follows it): Laplacian smoothing within a few cm of the lowest midline point.
function smoothCrotch(M, pos) {
  const nbr = neighbours(M), nb = M.nBody;
  let lo = -1;
  for (let v = 0; v < nb; v++) {
    if (Math.abs(pos[3 * v]) > 0.004) continue;
    const y = pos[3 * v + 1]; if (y < 0.6) continue; // above the knees: the crotch, not the gap between the feet
    if (lo < 0 || y < pos[3 * lo + 1]) lo = v;
  }
  if (lo < 0) return;
  const c = [pos[3 * lo], pos[3 * lo + 1] + 0.02, pos[3 * lo + 2]], R0 = 0.06, list = [], wt = [];
  for (let v = 0; v < nb; v++) {
    const d = Math.hypot(pos[3 * v] - c[0], pos[3 * v + 1] - c[1], pos[3 * v + 2] - c[2]);
    if (d < R0) { list.push(v); const f = 1 - d / R0; wt.push(f * f * (3 - 2 * f)); }
  }
  // Taubin smoothing: alternate a shrinking and an inflating pass, so the area turns smooth and rounded instead
  // of caving in (plain smoothing flattened it into a dent that showed through fitted clothes)
  for (let it = 0; it < 24; it++) {
    const lam = it % 2 ? -0.53 : 0.5;
    const nw = list.map(v => { const n = nbr[v]; let x = 0, y = 0, z = 0; for (const j of n) { x += pos[3 * j]; y += pos[3 * j + 1]; z += pos[3 * j + 2]; } return [x / n.length, y / n.length, z / n.length]; });
    list.forEach((v, i) => { const w = lam * wt[i]; for (let k = 0; k < 3; k++) pos[3 * v + k] += (nw[i][k] - pos[3 * v + k]) * w; });
  }
}
function smoothApex(M, pos) {
  // only the few centimetres round the apex are rounded off, so the size and every slider's effect stay as set;
  // a light shrink-and-swell (Taubin) pass over the rest then takes out fine ripples without flattening anything
  const nbr = neighbours(M), nb = M.nBody, bi = [M.boneNames.indexOf('breast_L'), M.boneNames.indexOf('breast_R')];
  const relax = (list, wt, lam) => {
    const d = list.map(v => { const n = nbr[v]; let x = 0, y = 0, z = 0; for (const j of n) { x += pos[3 * j]; y += pos[3 * j + 1]; z += pos[3 * j + 2]; } const s = 1 / n.length; return [x * s - pos[3 * v], y * s - pos[3 * v + 1], z * s - pos[3 * v + 2]]; });
    list.forEach((v, i) => { for (let k = 0; k < 3; k++) pos[3 * v + k] += d[i][k] * lam * wt[i]; });
  };
  const wOf = (v, t) => { let w = 0; for (let k = 0; k < 4; k++) if (t.includes(M.si[4 * v + k])) w += M.sw[4 * v + k]; return w; };
  for (const b of bi) {
    let apex = -1;
    for (let v = 0; v < nb; v++) if (wOf(v, [b]) > 0.4 && (apex < 0 || pos[3 * v + 2] > pos[3 * apex + 2])) apex = v;
    if (apex < 0) continue;
    const c = [pos[3 * apex], pos[3 * apex + 1], pos[3 * apex + 2]], R0 = 0.05, list = [], wt = [];
    for (let v = 0; v < nb; v++) {
      const d = Math.hypot(pos[3 * v] - c[0], pos[3 * v + 1] - c[1], pos[3 * v + 2] - c[2]);
      if (d < R0) { list.push(v); const f = 1 - d / R0; wt.push(f * f * (3 - 2 * f)); }
    }
    for (let it = 0; it < 26; it++) relax(list, wt, 0.6);
  }
  if (!M.bustV) {
    const list = [], wt = [];
    for (let v = 0; v < nb; v++) { const q = Math.max(0, Math.min(1, (wOf(v, bi) - 0.15) / 0.55)); if (q > 0) { list.push(v); wt.push(q * q * (3 - 2 * q)); } }
    M.bustV = {list, wt};
  }
  // the fold where the bust meets the ribs: a soft fillet all the way round instead of a hard, jagged edge
  if (!M.bustE) {
    const on = new Float32Array(nb); for (let v = 0; v < nb; v++) on[v] = wOf(v, bi);
    for (let k = 0; k < 5; k++) { const o = on.slice(); for (let v = 0; v < nb; v++) { let t = 0; for (const j of nbr[v]) t += o[j]; on[v] = 0.4 * o[v] + 0.6 * t / nbr[v].length; } }
    const list = [], wt = []; for (let v = 0; v < nb; v++) { const q = 4 * on[v] * (1 - on[v]); if (q > 0.08) { list.push(v); wt.push(Math.min(1, 1.2 * q)); } }
    M.bustE = {list, wt};
  }
  // (it is only ever filled outwards, so the bust itself keeps its size and roundness)
  for (let it = 0; it < 10; it++) {
    const Nn = new Map(M.bustE.list.map(v => [v, [0, 0, 0]])), I = M.idx;
    M.bustE.tri ??= (() => { const t = []; for (let k = 0; k < I.length; k += 3) if (Nn.has(I[k]) || Nn.has(I[k + 1]) || Nn.has(I[k + 2])) t.push(k); return t; })();
    for (const k of M.bustE.tri) { const P = [0, 1, 2].map(q => { const v = 3 * I[k + q]; return [pos[v], pos[v + 1], pos[v + 2]]; }), c = V.cross(V.sub(P[1], P[0]), V.sub(P[2], P[0])); for (let q = 0; q < 3; q++) { const n = Nn.get(I[k + q]); if (n) { n[0] += c[0]; n[1] += c[1]; n[2] += c[2]; } } }
    const d = M.bustE.list.map(v => { const n = nbr[v], s = 1 / n.length; let x = 0, y = 0, z = 0; for (const j of n) { x += pos[3 * j]; y += pos[3 * j + 1]; z += pos[3 * j + 2]; } const l = [x * s - pos[3 * v], y * s - pos[3 * v + 1], z * s - pos[3 * v + 2]]; return V.dot(l, Nn.get(v)) > 0 ? l : null; });
    M.bustE.list.forEach((v, i) => { if (d[i]) for (let k = 0; k < 3; k++) pos[3 * v + k] += d[i][k] * 0.6 * M.bustE.wt[i]; });
  }
  for (let it = 0; it < 40; it++) relax(M.bustV.list, M.bustV.wt, it % 2 ? -0.52 : 0.5);
}
