// anatomy.js — female skeleton, proportions, sculpted volumes, soft-tissue bones, swimwear regions,
// and the attachable feature library. Shapes are authored in meters for a 1.66 m woman and scaled per bone.
import {add, sub, mul, dot, cross, norm, len, rot, rotT, mulR, I3, ap, placeItem, rng} from './sdf.js';
const PI = Math.PI;

export const MAIN_BONES = ['pelvis', 'abdomen', 'chest', 'neck', 'head', 'upperArm_L', 'forearm_L', 'hand_L', 'upperArm_R', 'forearm_R', 'hand_R', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R'];
export const SOFT_BONES = ['breast_L', 'breast_R', 'glute_L', 'glute_R', 'belly'];
// finger bones: f<finger><joint>_<side>, finger 1 the thumb (its metacarpal, then two phalanges), 2-5 index to little (three phalanges)
export const FINGER_BONES = [];
for (const s of ['L', 'R']) for (let f = 1; f <= 5; f++) for (let j = 1; j <= 3; j++) FINGER_BONES.push(`f${f}${j}_${s}`);
export const BONES = [...MAIN_BONES, ...SOFT_BONES, ...FINGER_BONES];
export const PARENT = {pelvis: null, abdomen: 'pelvis', chest: 'abdomen', neck: 'chest', head: 'neck', breast_L: 'chest', breast_R: 'chest', glute_L: 'pelvis', glute_R: 'pelvis', belly: 'abdomen'};
for (const s of ['L', 'R']) Object.assign(PARENT, {['upperArm_' + s]: 'chest', ['forearm_' + s]: 'upperArm_' + s, ['hand_' + s]: 'forearm_' + s, ['thigh_' + s]: 'pelvis', ['shin_' + s]: 'thigh_' + s, ['foot_' + s]: 'shin_' + s});
for (const n of FINGER_BONES) PARENT[n] = n[2] === '1' ? 'hand_' + n.slice(-1) : n.slice(0, 2) + (+n[2] - 1) + n.slice(3);
export const typeOf = n => n.split('_')[0];
export const isFinger = n => /^f\d\d_/.test(n);
// the bone a vertex counts as part of (for picking, sizing and physics): soft tissue its parent, a finger its hand
export const hostOf = n => SOFT_BONES.includes(n) ? PARENT[n] : isFinger(n) ? 'hand_' + n.slice(-1) : n;
export const isSoft = n => SOFT_BONES.includes(n);
export const groupOf = n => { const t = typeOf(n); return t === 'head' ? 'head' : (t === 'hand' || t === 'foot') ? n : 'body'; };
export const GROUPS = ['body', 'head', 'hand_L', 'hand_R', 'foot_L', 'foot_R'];
const NM = {pelvis: 'Pelvis', abdomen: 'Abdomen', chest: 'Chest', neck: 'Neck', head: 'Head', upperArm: 'upper arm', forearm: 'forearm', hand: 'hand', thigh: 'thigh', shin: 'lower leg', foot: 'foot', breast: 'breast', glute: 'glute', belly: 'Belly'};
export const boneLabel = n => { const [t, s] = n.split('_'); return s ? (s === 'L' ? 'Left ' : 'Right ') + NM[t] : NM[t]; };
export const mirrorBone = n => n.endsWith('_L') ? n.slice(0, -2) + '_R' : n.endsWith('_R') ? n.slice(0, -2) + '_L' : n;
export const SIZED = t => t === 'head' || t === 'hand' || t === 'foot';

export const DEFAULT_P = {
  height: 1.66, build: 1, muscle: 0.35, soft: 0.6,
  shoulders: 1, bust: 1, waist: 1, belly: 1, hips: 1, glutes: 1, torso: 1,
  armFull: 1, thighs: 1, calves: 1, arms: 1, legs: 1,
  head: 1, eyeSize: 1, noseSize: 1, lipSize: 1, jaw: 1, cheeks: 1, neck: 1,
  sagBust: 0.3, sagGlute: 0.3, sagBelly: 0.3, thighGap: 0.5, ribs: 1, bustGap: 1, bustLift: 1, bustProj: 1, flanks: 1, neckW: 1,
  faceW: 1, faceL: 1, chin: 1, eyeGap: 1, eyeY: 0, eyeTilt: 0, noseY: 0, noseProj: 1, mouthY: 0, browY: 0,
  skin: '#d9a98a', hair: '#3a2416', eyes: '#5a4a2e', cloth: '#1d1d22', topCol: '#ece7df', botCol: '#3b5a86',
  base: 'micro', top: 'none', bottom: 'none', seg: {}};

const rz = a => { const c = Math.cos(a), s = Math.sin(a); return [[c, s, 0], [-s, c, 0], [0, 0, 1]]; };
const rx = a => { const c = Math.cos(a), s = Math.sin(a); return [[1, 0, 0], [0, c, s], [0, -s, c]]; };
const ry = a => { const c = Math.cos(a), s = Math.sin(a); return [[c, 0, -s], [0, 1, 0], [s, 0, c]]; };
// how much a soft part hangs at rest (0 = lifted, 1 = heavy); older saves had one shared 'sag'
export const sagOf = (P, k) => P['sag' + k] ?? P.sag ?? 0.3;
export const breastC = (d, P) => { const sg = sagOf(P, 'Bust'), bs = Math.pow(P.bust, 0.8), pj = P.bustProj ?? 1;
  return [d * 0.056 * P.shoulders * (P.bustGap ?? 1), 0.128 - 0.012 * (P.bust - 1) - 0.016 * sg * bs + 0.08 * ((P.bustLift ?? 1) - 1),
    0.074 + 0.014 * (P.bust - 1) - 0.004 * sg + 0.024 * (pj - 1)]; };

// Rest pose: relaxed A-pose facing +z, feet on y = 0. Each bone's local y runs along its segment.
export function skeleton(P) {
  const s = P.height / 1.66, seg = P.seg || {}, sl = n => seg[n]?.len ?? 1, sg = n => seg[n]?.girth ?? 1;
  const base = {pelvis: .105, abdomen: .15 * P.torso, chest: .235 * P.torso, neck: .08 * P.neck, head: .21, upperArm: .275 * P.arms, forearm: .235 * P.arms,
    hand: .19, thigh: .42 * P.legs, shin: .4 * P.legs, foot: .075, breast: 0.06, glute: 0.06, belly: 0.05};
  const B = {}, tilt = 0.02, arm = 0.27 + 0.35 * Math.max(0, P.build - 1) + 0.3 * Math.max(0, P.hips - 1) + 0.15 * Math.max(0, (P.armFull ?? 1) - 1);
  for (const n of [...MAIN_BONES, ...SOFT_BONES]) {
    const t = typeOf(n), side = n.endsWith('_L') ? 1 : n.endsWith('_R') ? -1 : 0;
    const u = t === 'head' ? s * 0.95 * P.head * sl(n) : t === 'hand' ? s * 0.9 * sl(n) : t === 'foot' ? s * 0.92 * sl(n) : s;
    const L = base[t] * (SIZED(t) ? u : s * sl(n));
    const p = PARENT[n] && B[PARENT[n]];
    let at = [0, 0, 0], a = 0, b = 0;
    switch (t) {
      case 'abdomen': case 'chest': at = [0, p.len, 0]; break;
      case 'neck': at = [0, p.len, -0.006 * s]; b = 0.08; break;
      case 'head': at = [0, p.len, 0.004 * s]; b = -0.08; break;
      case 'upperArm': at = [side * 0.152 * s * P.shoulders, p.len - 0.04 * s, -0.012 * s]; a = -side * (PI - arm); break;
      case 'forearm': at = [0, p.len, 0]; b = 0.18; break;
      case 'hand': at = [0, p.len, 0]; b = 0.05; break;
      case 'thigh': at = [side * 0.09 * s * P.hips, 0.004 * s, 0]; a = -side * (PI - tilt); break;
      case 'shin': at = [0, p.len, 0]; break;
      case 'foot': at = [0, p.len, 0]; a = -side * tilt; break;
      case 'breast': at = mul(breastC(side, P), s); break;
      case 'glute': at = [side * 0.062 * s * P.hips, 0, -0.06 * s * P.glutes]; break;
      case 'belly': at = [0, 0.05 * s, 0.05 * s * P.build]; break;
    }
    const R = p ? mulR(p.R, mulR(rz(a), rx(b))) : I3(), T = p ? add(p.t, rot(p.R, at)) : [0, 0, 0];
    B[n] = {n, type: t, side, u, len: L, g: P.build * sg(n), R, t: T, o: side ? Math.sign(R[0][0] * side) || 1 : 1};
  }
  const sole = Math.min(B.foot_L.t[1] - B.foot_L.len, B.foot_R.t[1] - B.foot_R.len);
  for (const n in B) B[n].t[1] -= sole;
  return B;
}

const E = (c, r, k, ax, tint) => ({op: 'u', k, prim: ax ? {t: 'e', c, r, ax} : {t: 'e', c, r}, ...(tint ? {tint} : {})});
const C = (a, b, r1, r2, k) => ({op: 'u', k, prim: {t: 'c', a, b, r1, r2}});
const Sp = (c, r, k, tint) => ({op: 'u', k, prim: {t: 's', c, r}, ...(tint ? {tint} : {})});
const Bx = (c, h, rr, k) => ({op: 'u', k, prim: {t: 'b', c, h, rr}});
const cutE = (c, r, k) => ({op: 's', k, prim: {t: 'e', c, r}});
const on = (it, bone) => ({...it, bone});
const SIDES = [1, -1], SN = d => d > 0 ? 'L' : 'R';
const KNEE = [1.0, 0.9, 0.88], ELBOW = [1.0, 0.92, 0.9], BLUSH = [1.0, 0.9, 0.88];

// Torso and limb volumes in unit space; L is the segment length in that space, o the outward sign of local x.
// Blend radii grow with body size, so fuller figures stay smooth and rounded at every joint.
function limbItems(t, L, o, P, g) {
  const m = 0.88 + 0.24 * P.muscle, fat = Math.max(0, P.build - 1), gg = Math.sqrt(g), out = [];
  const sgB = sagOf(P, 'Bust'), sgG = sagOf(P, 'Glute'), sgT = sagOf(P, 'Belly'), rb = P.ribs ?? 1, fl = P.flanks ?? 1;
  const gap = (P.thighGap ?? 0.5) - 0.5, gx = gap * 0.024, gin = 1 - 0.4 * gap;
  const sw = P.shoulders, hw = P.hips, wa = P.waist, be = P.belly, gl = P.glutes, bu = P.bust, th = P.thighs, ca = P.calves, af = P.armFull;
  const kt = 0.045 * (1 + 0.8 * fat), kl = 0.034 * (1 + 0.6 * fat), tg = g * th, ag = g * af;
  switch (t) {
    case 'pelvis':
      out.push(E([0, 0.045, -0.008], [0.162 * hw * g, 0.1, 0.1 * g], kt));
      for (const d of SIDES) {
        out.push(E([d * 0.122 * hw, 0.0, -0.004], [0.062 * g * hw, 0.09, 0.075 * g], kt));
        const gy = -0.012 * sgG * gl;
        out.push(on(E([d * 0.062 * hw, gy, -0.056 * gl], [0.078 * hw * g * gl, 0.088 * gl, 0.072 * g * gl], 0.03 + 0.01 * fat), 'glute_' + SN(d)));
        out.push(on(E([d * 0.064 * hw, gy - 0.045 * gl, -0.05 * gl], [0.062 * hw * g * gl, 0.035 + 0.02 * sgG, 0.058 * g * gl], 0.026 + 0.01 * fat), 'glute_' + SN(d)));
      }
      out.push(on(E([0, 0.078 - 0.012 * sgT * be, 0.026 + 0.02 * fat], [0.112 * g, 0.068, 0.066 * g * be], kt), 'belly'));
      out.push(E([0, -0.03, 0.005], [0.058 * g * gin, 0.045, 0.054 * g], kt));
      break;
    case 'abdomen':
      out.push(E([0, 0.085, -0.006], [0.104 * wa * g, 0.115, 0.075 * g], kt));
      out.push(on(E([0, 0.05 - 0.015 * sgT * fat, 0.012 + 0.04 * fat], [0.09 * g * wa, 0.08, 0.054 * g * be * (1 + 0.6 * fat)], kt), 'belly'));
      for (const d of SIDES) out.push(E([d * 0.08 * wa * g * (0.9 + 0.1 * fl), 0.03, -0.008], [0.027 * g * (1 + fat) * fl, 0.06, 0.048 * g * Math.sqrt(fl)], kt));
      out.push(E([0, 0.06, -0.05], [0.07, 0.085, 0.035], kt));
      break;
    case 'chest': {
      // ribcage: full under the arms, narrowing to the waist below
      out.push(E([0, 0.13, -0.01], [0.122 * sw * g * rb, 0.14, 0.086 * g * Math.sqrt(rb)], kt));
      out.push(E([0, 0.045, -0.008], [0.1 * g * rb * (0.85 + 0.15 * sw), 0.07, 0.078 * g], kt));
      out.push(E([0, 0.198, -0.034], [0.108 * sw, 0.055, 0.058], kt));
      const bs = Math.pow(bu, 0.8);
      for (const d of SIDES) {
        out.push(C([d * 0.045, 0.238, -0.022], [d * 0.136 * sw, 0.206, -0.014], 0.029, 0.025, kt));
        out.push(C([d * 0.02, 0.222, 0.036], [d * 0.126 * sw, 0.216, 0.02], 0.012, 0.014, 0.024));
        out.push(E([d * 0.058 * sw, 0.15, -0.062], [0.048, 0.066, 0.03], kt));
        out.push(E([d * 0.088 * sw * g * rb, 0.125, -0.03], [0.042 * g * rb, 0.085, 0.05 * g], kt));
        const bc = breastC(d, P), bn = 'breast_' + SN(d);
        const pj = P.bustProj ?? 1;
        out.push(on(E(bc, [0.058 * bs, 0.054 * bs * (1 - 0.08 * sgB), 0.048 * bu * Math.pow(g, 0.4) * pj], 0.044, ry(d * 0.28)), bn));
        // lower pole: gives the natural teardrop shape that sag deepens
        out.push(on(E(add(bc, [d * 0.003, -0.016 * bs * (0.5 + sgB), -0.004]), [0.05 * bs, (0.034 + 0.012 * sgB) * bs, 0.042 * bu * Math.pow(g, 0.4) * pj], 0.036, ry(d * 0.28)), bn));
        out.push(E([d * 0.05 * sw, 0.162, 0.05], [0.052, 0.042, 0.034 * Math.sqrt(bu)], 0.036));
      }
      break;
    }
    case 'neck': {
      const gn = 0.88 + 0.12 * g;
      out.push(C([0, -0.03, 0], [0, L + 0.03, 0.012], 0.05 * gn * (P.neckW ?? 1), 0.042 * gn * (P.neckW ?? 1), 0.04));
      out.push(E([0, L * 0.4, 0.026], [0.024, 0.035, 0.02], 0.035));
      break;
    }
    case 'upperArm':
      out.push(E([o * 0.01, 0.034, 0], [0.045 * m * Math.sqrt(af), 0.072, 0.047 * m * Math.sqrt(af)], kl * 1.5));
      out.push(C([0, 0, 0], [0, L, 0], 0.035 * Math.sqrt(ag), 0.025 * gg, kl));
      out.push(E([0, L * 0.4, -0.015], [0.032 * ag, 0.1, 0.031 * ag], kl * 1.2));
      out.push(E([0, L * 0.5, 0.012], [0.026 * m, 0.08, 0.026 * m], kl * 1.2));
      out.push(Sp([0, L, -0.005], 0.025 * Math.pow(g, 0.3), kl, ELBOW));
      break;
    case 'forearm': {
      const wr = Math.pow(g, 0.3);
      out.push(...forearmCore(L, g, 1, kl));
      out.push(E([o * 0.006, 0.07, 0.005], [0.032 * gg * m, 0.075, 0.029 * gg * m], kl));
      break;
    }
    case 'thigh':
      // the core stays slim; fullness comes from muscle and fat masses, which blend smoothly into the hip
      // masses sit a little outward of the femur so a natural gap opens between the inner thighs
      out.push(C([o * (0.008 + gx), 0.01, 0], [0, L, 0], 0.06 * Math.sqrt(tg), 0.044 * gg, kl * 1.3));
      out.push(E([o * (0.024 + gx), 0.05, -0.004], [0.075 * tg, 0.11, 0.078 * tg], kt * 1.3));
      out.push(E([o * (0.008 + gx * 0.8), L * 0.4, 0.018], [0.06 * tg, 0.17, 0.062 * tg * m], kl * 1.3));
      out.push(E([o * 0.02, L * 0.22, -0.005], [0.068 * tg, 0.12, 0.066 * tg], kl * 1.3));
      out.push(E([-o * (0.008 - gx * 0.6), L * 0.36, 0], [0.042 * tg * gin, 0.13, 0.05 * tg], kl * 1.3));
      out.push(E([o * (0.008 + gx * 0.8), L * 0.42, -0.028], [0.054 * tg, 0.15, 0.05 * g], kl * 1.3));
      // lower thigh fills down into the knee so it reads as one tapering column, not a ball on a stick
      out.push(E([-o * 0.006, L * 0.72, 0.002], [0.046 * gg, 0.11, 0.045 * gg], kl * 1.5));
      out.push(Sp([0, L, 0.004], 0.034 * Math.pow(g, 0.3), kl * 1.6));
      out.push(E([0, L - 0.012, 0.034], [0.019, 0.021, 0.01], 0.02, null, KNEE));
      out.push(E([-o * 0.014, L - 0.06, -0.004], [0.026 * Math.sqrt(g), 0.05, 0.027 * Math.sqrt(g)], kl * 1.6));
      break;
    case 'shin': {
      const cg = Math.pow(g, 0.35);
      out.push(...shinCore(L, g, ca, 1.012, kl));
      out.push(E([0, L * 0.3, -0.032], [0.042 * ca * cg, 0.12, 0.046 * ca * cg * m], kl * 1.4));
      out.push(E([-o * 0.013, L * 0.33, -0.026], [0.04 * ca * cg, 0.11, 0.042 * ca * cg], kl * 1.4));
      out.push(E([o * 0.011, L * 0.27, -0.024], [0.035 * ca * cg, 0.1, 0.038 * ca * cg], kl * 1.4));
      break;
    }
  }
  return out;
}

export function headItems(P) {
  const out = [], k = 0.025, jw = P.jaw, ch = P.cheeks;
  out.push(E([0, 0.115, -0.01], [0.072, 0.088, 0.095], k));
  out.push(E([0, 0.132, 0.03], [0.064, 0.068, 0.064], 0.022));
  out.push(E([0, 0.075, 0.034], [0.06, 0.068, 0.062], 0.03));
  for (const d of SIDES) {
    out.push(C([d * 0.047 * jw, 0.064, -0.006], [d * 0.02 * jw, 0.016, 0.056], 0.017, 0.014, 0.03));
    out.push(E([d * 0.043, 0.083, 0.056], [0.023 * ch, 0.022 * ch, 0.024 * ch], 0.022, null, BLUSH));
    out.push(E([d * 0.049, 0.101, 0.058], [0.019, 0.011, 0.019], 0.015));
  }
  const cn = P.chin ?? 1;
  out.push(E([0, 0.013 - 0.03 * (cn - 1), 0.061 + 0.008 * (cn - 1)], [0.019 * jw, 0.016 * Math.sqrt(cn), 0.018], 0.02));
  out.push(E([0, 0.127, 0.077], [0.05, 0.009, 0.012], 0.015));
  out.push(E([0, 0.046, 0.074], [0.031, 0.028, 0.02], 0.02));
  const gn = 0.88 + 0.12 * (P.build ?? 1);
  // the top of the neck, a touch fuller than the body's own so it covers it; lower down it is laid onto the body's neck
  out.push(C([0, -0.075, -0.016], [0, 0.06, -0.022], 0.05 * gn * (P.neckW ?? 1), 0.05 * gn * (P.neckW ?? 1), 0.062));
  // soft tissue under the chin: the jaw flows into the throat in a curve instead of a shelf
  out.push(E([0, 0.01, 0.016], [0.04 * jw, 0.024, 0.036], 0.05));
  const W = faceWarp(P);
  return out.map(it => {
    const p = it.prim, wy = y => y < 0.1 ? (P.faceL ?? 1) : 1;
    if (p.t === 'e') return {...it, prim: {...p, c: W(p.c), r: [p.r[0] * (P.faceW ?? 1), p.r[1] * wy(p.c[1]), p.r[2]]}};
    if (p.t === 'c') return {...it, prim: {...p, a: W(p.a), b: W(p.b)}};
    if (p.t === 's') return {...it, prim: {...p, c: W(p.c)}};
    return it;
  });
}
// Face width scales the head sideways; face length stretches everything below the eye line. Facial features
// ride along through attFrame, so they stay seated on the surface.
export const faceWarp = P => { const fw = P.faceW ?? 1, fl = P.faceL ?? 1; return p => [p[0] * fw, p[1] < 0.1 ? 0.1 + (p[1] - 0.1) * fl : p[1], p[2]]; };

// The forearm's shape near the wrist. The hand is its own finer mesh, so it carries an exact copy of the last
// few centimetres of forearm; the body's copy is a hair thinner and hides inside it, leaving no seam.
function forearmCore(L, g, f, k) {
  const gg = Math.sqrt(g), wr = Math.pow(g, 0.3);
  return [C([0, 0, 0], [0, L, 0], 0.032 * gg * f, 0.02 * wr * f, k), E([0, L * 0.84, 0], [0.019 * wr * f, 0.05, 0.026 * wr * f], 0.024)];
}
// Same idea at the ankle: the foot mesh carries the end of the shin. The lower-shin mass keeps fuller legs
// tapering evenly into the ankle instead of pinching to a stick below a big calf.
function shinCore(L, g, ca, f, k) {
  const gg = Math.sqrt(g), an = Math.pow(g * ca, 0.3), lw = gg * Math.sqrt(ca);
  return [C([0, 0, 0], [0, L, 0], 0.044 * gg * f, 0.027 * an * f, k), E([0, L * 0.64, -0.008], [0.031 * lw * f, 0.13, 0.032 * lw * f], 0.05), Sp([0, L, 0], 0.027 * an * f, 0.022),
    C([0, 0.03, 0.026], [0, L * 0.85, 0.018], 0.02, 0.014, 0.022)];
}
function boneCopy(items, L, r, cut) {
  const tp = p => mul(sub(p, [0, L, 0]), r), out = [];
  for (const it of items) {
    const p = it.prim;
    if (p.t === 'c') {
      // keep only the part of the cone below the cut height
      const y0 = L - cut, ya = p.a[1], yb = p.b[1];
      if (yb < y0) continue;
      const q = ya < y0 ? (y0 - ya) / (yb - ya) : 0, a = add(p.a, mul(sub(p.b, p.a), q)), r1 = p.r1 + (p.r2 - p.r1) * q;
      out.push(C(tp(a), tp(p.b), r1 * r, p.r2 * r, it.k));
    }
    else if (p.t === 's') out.push(Sp(tp(p.c), p.r * r, it.k));
    else out.push(E(tp(p.c), mul(p.r, r), it.k));
  }
  return out;
}
const NAIL = [1.1, 0.92, 0.92];
function bend(d, t, a) {
  let pp = sub(t, mul(d, dot(t, d))); const l = len(pp);
  if (l < 1e-6) return d;
  pp = mul(pp, 1 / l);
  return norm(add(mul(d, Math.cos(a)), mul(pp, Math.sin(a))));
}
function nail(e, d, r, dors) {
  const up = norm(sub(dors, mul(d, dot(dors, d)))), x = cross(d, up);
  const c = add(add(e, mul(d, -0.0058)), mul(up, r * 0.78));
  return E(c, [r * 0.72, 0.0068, 0.0016], 0.0018, [x, d, up], NAIL);
}
function chain(p, d, Ls, r, curls, toward, dors) {
  const out = [];
  for (let i = 0; i < Ls.length; i++) {
    d = bend(d, toward, curls[i]);
    const e = add(p, mul(d, Ls[i])), r2 = r * (i === Ls.length - 1 ? 0.84 : 0.9);
    out.push(C(p, e, r, r2, i ? 0.0045 : 0.011));
    if (i === Ls.length - 1) out.push(nail(e, d, r2, dors));
    p = e; r = r2;
  }
  return out;
}
// Hand in hand-bone space: y toward the fingertips, palm facing the body's midline.
// g scales the wrist and palm thickness so the hand always meets a fuller forearm cleanly.
export function handItems(o, g = 1, fa = null) {
  const pm = -o, out = [], palm = [pm, 0, 0], dors = [-pm, 0, 0], wr = Math.pow(g, 0.3);
  if (fa) {
    // forearm copy, moved into hand space (wrist at the origin, scaled to hand units, unbent by the wrist angle)
    const B = rx(-0.05), tp = p => mul(rot(B, sub(p, [0, fa.L, 0])), fa.r);
    for (const it of forearmCore(fa.L, fa.g, 1, fa.k)) {
      const p = it.prim;
      if (p.t === 'c') { const t = 1 - 0.08 / fa.L, r1 = p.r1 + (p.r2 - p.r1) * t; out.push(C(tp([0, fa.L - 0.08, 0]), tp(p.b), r1 * fa.r, p.r2 * fa.r, it.k)); }
      else out.push(E(tp(p.c), mul(p.r, fa.r), it.k));
    }
  }
  const sw = Math.sqrt(wr);
  out.push(E([0, -0.006, 0], [0.0172 * wr, 0.034, 0.0245 * wr], 0.022));
  // palm: narrow at the wrist, widening to the knuckles, the back gently domed and the palm side fuller
  out.push(E([pm * 0.0015, 0.03, 0.001], [0.0135 * sw, 0.034, 0.027], 0.022));
  out.push(E([pm * 0.001, 0.066, 0.0005], [0.0118 * sw, 0.024, 0.0345], 0.018));
  out.push(E([pm * 0.009, 0.036, 0.021], [0.0115, 0.028, 0.016], 0.016)); // thumb mound
  out.push(E([pm * 0.0075, 0.048, -0.021], [0.0095, 0.032, 0.012], 0.016)); // outer palm edge
  out.push(E([pm * 0.004, 0.084, 0], [0.0072, 0.008, 0.032], 0.012)); // web between the finger bases
  const F = [[0.025, 0.09, [0.043, 0.026, 0.022], 0.0086, [0.2, 0.3, 0.18]], [0.008, 0.094, [0.047, 0.029, 0.023], 0.0086, [0.22, 0.33, 0.2]],
    [-0.0085, 0.091, [0.044, 0.027, 0.022], 0.0081, [0.26, 0.36, 0.2]], [-0.024, 0.083, [0.035, 0.021, 0.02], 0.0071, [0.3, 0.38, 0.22]]];
  for (const [z, y, Ls, r0, cu] of F) {
    out.push(Sp([-pm * 0.0035, y - 0.007, z], r0 * 1.02, 0.012));
    out.push(...chain([0, y - 0.012, z], norm([0, 1, z * 0.9]), Ls, r0 * 0.96, cu, palm, dors));
  }
  out.push(...chain([pm * 0.006, 0.028, 0.023], norm([pm * 0.28, 0.82, 0.5]), [0.035, 0.03, 0.026], 0.0115, [0.05, 0.1, 0.12], palm, norm([-pm * 0.5, 0, 1])));
  if (fa) out.push({op: 's', k: 0.012, prim: {t: 'p', o: [0, -0.06 * fa.r, 0], n: [0, 1, 0]}});
  return out;
}
// Foot in foot-bone space: origin at the ankle, y down to the sole (0.075), z toward the toes.
export function footItems(o, g = 1, sh = null) {
  const m = -o, out = [], up = [0, -1, 0], an = Math.pow(g, 0.3);
  if (sh) out.push(...boneCopy(shinCore(sh.L, sh.g, sh.ca, 1, sh.k), sh.L, sh.r, 0.1));
  out.push(E([0, 0.002, -0.002], [0.027 * an, 0.04, 0.03 * an], 0.02));
  out.push(Sp([m * 0.022, 0.018, -0.002], 0.012, 0.008));
  out.push(Sp([o * 0.024, 0.03, -0.008], 0.011, 0.008));
  out.push(E([0, 0.047, -0.031], [0.028, 0.029, 0.033], 0.012));
  out.push(E([m * 0.004, 0.046, 0.043], [0.034, 0.029, 0.072], 0.02));
  out.push(E([m * 0.004, 0.06, 0.108], [0.041, 0.016, 0.029], 0.015));
  out.push(E([o * 0.02, 0.062, 0.058], [0.016, 0.013, 0.062], 0.015));
  const T = [[m * 0.022, 0.124, 0.04, 0.0125], [m * 0.003, 0.126, 0.031, 0.0082], [o * 0.01, 0.122, 0.027, 0.0078], [o * 0.021, 0.116, 0.023, 0.0074], [o * 0.031, 0.106, 0.019, 0.007]];
  for (const [x, z, L, r] of T) {
    const a = [x, 0.061, z], e = [x * 1.04, 0.066, z + L];
    out.push(C(a, e, r, r * 0.92, 0.005));
    out.push(nail(e, norm(sub(e, a)), r * 0.92, up));
  }
  out.push({op: 's', k: 0.004, prim: {t: 'p', o: [0, 0.075, 0], n: [0, -1, 0]}});
  if (sh) out.push({op: 's', k: 0.012, prim: {t: 'p', o: [0, -0.07 * sh.r, 0], n: [0, 1, 0]}});
  return out;
}

export function boneItems(b, P) {
  switch (b.type) {
    case 'head': return headItems(P);
    case 'hand': {
      const f = b.n.replace('hand', 'forearm'), sg = P.seg?.[f] || {}, sh = P.seg?.[b.n] || {};
      const fa = {k: 0.034 * (1 + 0.6 * Math.max(0, P.build - 1)), L: 0.235 * P.arms * (sg.len ?? 1), g: P.build * (sg.girth ?? 1), r: 1 / (0.9 * (sh.len ?? 1))};
      return handItems(b.o, b.g, P.seg?.[f]?.off ? null : fa);
    }
    case 'foot': {
      const f = b.n.replace('foot', 'shin'), sg = P.seg?.[f] || {}, sf = P.seg?.[b.n] || {};
      const sh = {k: 0.034 * (1 + 0.6 * Math.max(0, P.build - 1)), L: 0.4 * P.legs * (sg.len ?? 1), g: P.build * (sg.girth ?? 1), ca: P.calves ?? 1, r: 1 / (0.92 * (sf.len ?? 1))};
      return footItems(b.o, b.g * (P.calves ?? 1), sg.off ? null : sh);
    }
    default: return limbItems(b.type, b.len / b.u, b.o, P, b.g);
  }
}

// ---------- surface anatomy ----------
// Small dents carved where the skin actually is (main.js finds the surface along each ray first):
// navel, the groove of the spine, lower-back dimples and the notch at the base of the throat.
// Each spec: a bone, a start point inside the body (bone units), a direction to search outward along,
// and the cut: radii (body units), how deep it sinks into the skin, and its blend.
export function surfaceDetails(P) {
  const mus = P.muscle ?? 0.35, fat = Math.max(0, P.build - 1), out = [];
  out.push({kind: 'dent', bone: 'abdomen', p: [0, 0.004, 0], dir: [0, 0, 1], r: [0.0055, 0.0085, 0.0075], depth: 0.0055 + 0.004 * fat, k: 0.009});
  out.push({kind: 'groove', pts: [['pelvis', [0, 0.06, 0]], ['abdomen', [0, 0.03, 0]], ['abdomen', [0, 0.11, 0]], ['chest', [0, 0.05, 0]], ['chest', [0, 0.13, 0]]],
    dir: [0, 0, -1], r: 0.013, depth: 0.0022 + 0.002 * mus, k: 0.024});
  for (const d of SIDES) out.push({kind: 'dent', bone: 'pelvis', p: [d * 0.03, 0.075, -0.02], dir: [d * 0.15, 0, -1], r: [0.008, 0.008, 0.008], depth: 0.0018 * (1 - 0.5 * fat), k: 0.012});
  out.push({kind: 'dent', bone: 'chest', p: [0, 0.232, 0], dir: [0, 0.25, 1], r: [0.011, 0.009, 0.011], depth: 0.0035, k: 0.012});
  if (mus > 0.45) out.push({kind: 'groove', pts: [['abdomen', [0, 0.035, 0]], ['abdomen', [0, 0.12, 0]], ['chest', [0, 0.03, 0]]], dir: [0, 0, 1], r: 0.006, depth: 0.0025 * (mus - 0.45) / 0.55 * (1 - 0.6 * fat), k: 0.014});
  return out;
}

// ---------- swimwear: a micro string bikini, drawn per pixel in the skin shader ----------
// Clothing is drawn per pixel; arms are told apart so garments on the torso never paint the arms hanging beside it.
export const armZone = t => t === 'upperArm' || t === 'forearm' ? 1 : 0;
export const bikiniParams = P => ({br: breastC(1, P), bs: Math.pow(P.bust, 0.8)});

// ---------- attachable features, authored in a frame where z points out of the skin ----------
function ear() {
  const out = [E([0.002, 0, 0.003], [0.011, 0.024, 0.006], 0.004), E([0.008, 0.001, 0.008], [0.017, 0.03, 0.0045], 0.004)];
  let prev = null;
  for (let i = 0; i <= 9; i++) {
    const a = 2.75 - i * (4.25 / 9), p = [0.008 + 0.0165 * Math.cos(a), 0.002 + 0.0285 * Math.sin(a), 0.0105];
    if (prev) out.push(C(prev, p, 0.0032, 0.0032, 0.002));
    prev = p;
  }
  out.push(cutE([0.004, -0.003, 0.0145], [0.0095, 0.0145, 0.0068], 0.004));
  out.push(C([0.014, 0.017, 0.0095], [0.011, -0.009, 0.0095], 0.0024, 0.0026, 0.003));
  out.push(E([0.006, -0.026, 0.0065], [0.009, 0.009, 0.004], 0.004));
  out.push(E([-0.006, -0.004, 0.009], [0.0038, 0.005, 0.0035], 0.003));
  return out;
}
function nose(v) {
  const out = [];
  if (v === 0) { out.push(C([0, 0.026, -0.004], [0, -0.006, 0.016], 0.0056, 0.0078, 0.004)); out.push(Sp([0, -0.011, 0.018], 0.0098, 0.006, [1, 0.94, 0.92])); }
  if (v === 1) { out.push(C([0, 0.024, -0.004], [0, -0.004, 0.012], 0.0054, 0.0076, 0.004)); out.push(Sp([0, -0.008, 0.0155], 0.0106, 0.006, [1, 0.94, 0.92])); }
  if (v === 2) {
    out.push(C([0, 0.027, -0.003], [0, 0.008, 0.012], 0.0058, 0.0074, 0.003));
    out.push(C([0, 0.008, 0.012], [0, -0.009, 0.02], 0.0074, 0.0072, 0.003));
    out.push(Sp([0, -0.014, 0.018], 0.009, 0.005, [1, 0.94, 0.92]));
  }
  for (const d of SIDES) out.push(E([d * 0.0098, -0.0142, 0.0062], [0.0068, 0.0062, 0.0074], 0.005));
  out.push(C([0, -0.016, 0.014], [0, -0.021, 0.006], 0.0042, 0.0038, 0.004));
  for (const d of SIDES) out.push(cutE([d * 0.0052, -0.02, 0.009], [0.0026, 0.0017, 0.004], 0.0015));
  return out;
}
function lips() {
  // upper lip: a fuller centre (the tubercle) under a Cupid's bow, thinning toward the corners
  const out = [E([0, 0.0056, 0.0036], [0.0085, 0.0048, 0.0062], 0.003)];
  for (const d of SIDES) {
    out.push(E([d * 0.0098, 0.0046, 0.0012], [0.0105, 0.0036, 0.0055], 0.0035, rz(d * 0.16)));
    out.push(E([d * 0.0048, 0.0084, 0.0044], [0.0062, 0.0026, 0.0042], 0.0025));
  }
  // lower lip: two soft lobes, fullest just either side of the middle, tapering into the corners
  for (const d of SIDES) out.push(E([d * 0.0058, -0.0068, 0.0026], [0.0105, 0.0066, 0.0068], 0.0035, rz(-d * 0.1)));
  out.push(cutE([0, -0.0003, 0.0095], [0.0202, 0.0011, 0.0095], 0.0015));
  for (const d of SIDES) out.push({op: 's', k: 0.0025, prim: {t: 's', c: [d * 0.019, 0, 0.003], r: 0.0024}});
  return out;
}
const RM = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];
const xf = (items, t) => items.map(i => placeItem(i, {R: RM, t, s: 1}));
const PD = {...DEFAULT_P};
const finger = () => chain([0, 0, -0.006], [0, 0, 1], [0.043, 0.027, 0.022], 0.0086, [0.15, 0.25, 0.15], [0, -1, 0], [0, 1, 0]);
const hand = () => xf(handItems(1), [0, 0, -0.006]);
const arm = () => [...xf(limbItems('upperArm', 0.275, 1, PD, 1), [0, 0, 0]), ...xf(limbItems('forearm', 0.235, 1, PD, 1), [0, 0, 0.275]), ...xf(handItems(1), [0, 0, 0.51])];
const leg = () => [...xf(limbItems('thigh', 0.42, 1, PD, 1), [0, 0, 0]), ...xf(limbItems('shin', 0.4, 1, PD, 1), [0, 0, 0.42]), ...xf(footItems(1).filter(i => i.op === 'u'), [0, 0, 0.82])];
export const LID = {r: 0.0139, th: 0.0017, w: 0.0145, up: [0.0046, 0.0072], lo: [-0.0074, -0.0062]};
function eyeItems() {
  const lid = (up, y0, yc) => ({op: 'u', k: 0.001, prim: {t: 'l', c: [0, 0, 0], r: LID.r, th: LID.th, up, y0, yc, w: LID.w, zc: 0.0035}});
  return [{op: 's', k: 0.003, prim: {t: 's', c: [0, 0, 0.003], r: 0.0145}},
    {op: 'u', k: 0.0025, tint: [0.93, 0.82, 0.8], kids: [lid(1, ...LID.up), lid(-1, ...LID.lo)]}];
}

export const LIB = {
  eye: {name: 'Eye', cat: 'Face', kind: 'eye', d: -0.0075, desc: 'Eyeball, lids and lashes'},
  ear: {name: 'Ear', cat: 'Face', kind: 'flesh', d: -0.002, k: 0.004, build: ear, desc: 'Helix, bowl and lobe'},
  nose: {name: 'Nose', cat: 'Face', kind: 'flesh', d: -0.004, k: 0.008, build: () => nose(0), desc: 'Straight bridge'},
  nose_button: {name: 'Button nose', cat: 'Face', kind: 'flesh', d: -0.004, k: 0.008, build: () => nose(1), desc: 'Short, upturned'},
  nose_hooked: {name: 'Aquiline nose', cat: 'Face', kind: 'flesh', d: -0.004, k: 0.008, build: () => nose(2), desc: 'Bridge with a bump'},
  lips: {name: 'Lips', cat: 'Face', kind: 'flesh', d: -0.005, k: 0.006, tint: [0.93, 0.7, 0.68], build: lips, desc: 'Upper and lower lip'},
  brow: {name: 'Eyebrow', cat: 'Face', kind: 'strand', d: 0, desc: 'Fine arched strands'},
  hair_long: {name: 'Long hair', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Past the shoulders'},
  hair_bob: {name: 'Bob', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Chin length'},
  hair_curly: {name: 'Curly hair', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Springy curls'},
  hair_waves: {name: 'Long waves', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Long, soft waves'},
  hair_curlylong: {name: 'Long curls', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Long spiral curls'},
  hair_pixie: {name: 'Pixie cut', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Short and swept back'},
  hair_xlong: {name: 'Very long', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Straight, to the waist'},
  hair_lob: {name: 'Long bob', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Shoulder length'},
  hair_layered: {name: 'Layered', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Long, cut in layers'},
  hair_bangs: {name: 'Long with bangs', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Fringe over the forehead'},
  hair_sweep: {name: 'Side swept', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Long, swept to one side'},
  hair_pony: {name: 'High ponytail', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Tied high at the back'},
  hair_ponylow: {name: 'Low ponytail', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Tied at the nape'},
  hair_bun: {name: 'Top bun', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Gathered into a bun'},
  hair_shag: {name: 'Wavy shag', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Choppy, tousled waves'},
  hair_afro: {name: 'Afro', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Full, rounded coils'},
  hair_spacebuns: {name: 'Space buns', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Two buns high on the head'},
  hair_pigtails: {name: 'Pigtails', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Two low ponytails'},
  hair_halfup: {name: 'Half up', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Top half tied back'},
  hair_sidepony: {name: 'Side ponytail', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Tied over one shoulder'},
  hair_messybun: {name: 'Messy bun', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Loose bun with stray strands'},
  hair_curtain: {name: 'Curtain bangs', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Long, parted fringe'},
  hair_slick: {name: 'Slicked back', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Combed straight back'},
  hair_wavylob: {name: 'Wavy lob', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Shoulder length, wavy'},
  hair_braid: {name: 'Braid', cat: 'Hair', kind: 'strand', scalp: true, desc: 'One braid down the back'},
  hair_twinbraids: {name: 'Twin braids', cat: 'Hair', kind: 'strand', scalp: true, desc: 'A braid over each shoulder'},
  hair_bobbangs: {name: 'Bob with bangs', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Chin length with a fringe'},
  hair_mermaid: {name: 'Mermaid waves', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Very long, loose waves'},
  hair_shortcurly: {name: 'Short curls', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Close, tight curls'},
  hair_spikes: {name: 'Spiky', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Short and standing up'},
  hair_buzz: {name: 'Buzz cut', cat: 'Hair', kind: 'strand', scalp: true, desc: 'Very short all over'},
  finger: {name: 'Finger', cat: 'Limbs', kind: 'flesh', d: -0.004, k: 0.006, build: finger, desc: 'Three joints and a nail'},
  hand: {name: 'Hand', cat: 'Limbs', kind: 'flesh', d: -0.008, k: 0.012, build: hand, desc: 'Palm, fingers, thumb'},
  arm: {name: 'Arm', cat: 'Limbs', kind: 'flesh', d: -0.025, k: 0.03, build: arm, desc: 'Full arm with hand'},
  leg: {name: 'Leg', cat: 'Limbs', kind: 'flesh', d: -0.035, k: 0.04, build: leg, desc: 'Full leg with foot'},
};
const built = {};
export function attItems(a) {
  const L = LIB[a.type];
  if (!L) return [];
  if (L.kind === 'eye') return eyeItems();
  if (L.kind !== 'flesh') return [];
  built[a.type] ??= L.build();
  return [{op: 'u', k: L.k, kids: built[a.type], ...(L.tint ? {tint: L.tint} : {})}];
}
const faceScale = (a, P) => a.bone !== 'head' ? 1 : a.type === 'eye' ? P.eyeSize : a.type.startsWith('nose') ? P.noseSize : a.type === 'lips' ? P.lipSize : 1;

// Frame of an attachment in its bone's space. On the body's right (x < 0) the frame is mirrored.
export function attFrame(a, b, P) {
  const u = b.u, n = norm(a.n);
  let ap0 = a.p, dd = a.d || 0, spin = a.spin || 0;
  if (a.bone === 'head' && P) {
    const q = faceWarp(P)(a.p), mm = 0.006;
    if (a.type === 'eye') { q[0] *= P.eyeGap ?? 1; q[1] += 0.6 * mm * (P.eyeY ?? 0); spin += 0.15 * (P.eyeTilt ?? 0); }
    else if (a.type === 'brow') { q[0] *= 1 + 0.8 * ((P.eyeGap ?? 1) - 1); q[1] += mm * ((P.browY ?? 0) + 0.5 * (P.eyeY ?? 0)); }
    else if (a.type.startsWith('nose')) { q[1] += mm * (P.noseY ?? 0); dd += 0.012 * ((P.noseProj ?? 1) - 1); }
    else if (a.type === 'lips') q[1] += mm * (P.mouthY ?? 0);
    ap0 = q;
  }
  let up = [0, 1, 0];
  if (Math.abs(dot(n, up)) > 0.92) up = [0, 0, 1];
  const y = norm(sub(up, mul(n, dot(n, up)))), x = cross(y, n);
  const c = Math.cos(spin), s = Math.sin(spin);
  const x2 = add(mul(x, c), mul(y, s)), y2 = add(mul(y, c), mul(x, -s)), flip = a.p[0] < -1e-4 ? -1 : 1;
  return {R: [mul(x2, flip), y2, n], t: add(mul(ap0, u), mul(n, dd * u)), s: (a.size || 1) * u * faceScale(a, P)};
}

export const DEFAULT_ATT = [
  {id: 1, type: 'eye', bone: 'head', p: [0.031, 0.106, 0.073], n: [0.15, 0, 1]},
  {id: 2, type: 'eye', bone: 'head', p: [-0.031, 0.106, 0.073], n: [-0.15, 0, 1]},
  {id: 3, type: 'ear', bone: 'head', p: [0.069, 0.098, -0.012], n: [1, 0, -0.12], size: 0.88},
  {id: 4, type: 'ear', bone: 'head', p: [-0.069, 0.098, -0.012], n: [-1, 0, -0.12], size: 0.88},
  {id: 5, type: 'nose', bone: 'head', p: [0, 0.09, 0.093], n: [0, 0, 1], size: 0.92},
  {id: 6, type: 'lips', bone: 'head', p: [0, 0.05, 0.092], n: [0, 0, 1], size: 0.9},
  {id: 7, type: 'brow', bone: 'head', p: [0.032, 0.126, 0.086], n: [0.22, 0.3, 1]},
  {id: 8, type: 'brow', bone: 'head', p: [-0.032, 0.126, 0.086], n: [-0.22, 0.3, 1]},
  {id: 9, type: 'hair_long', bone: 'head', p: [0, 0.2, 0], n: [0, 1, 0]},
].map(a => ({size: 1, spin: 0, d: 0, ...a}));

// ---------- hair strands ----------
export const STRANDS = {
  // stiff: [hold at the scalp, overall]; bend: how firmly each strand keeps its own shape, [root, tip]; curl: radius
  // of the curl (m) and curlStep its turn per point (radians: small for waves, large for tight curls)
  hair_long: {len: 0.36, n: 14, count: 9000, fall: 5, stiff: [0.5, 0.01], bend: [0.45, 0.06], flow: 'down', scalpTint: 1, collide: true},
  hair_bob: {len: 0.15, n: 9, count: 8000, fall: 4, stiff: [0.55, 0.04], bend: [0.55, 0.2], flow: 'down', scalpTint: 1, collide: true},
  hair_curly: {len: 0.2, n: 18, count: 6500, fall: 2, stiff: [0.55, 0.05], bend: [0.75, 0.6], flow: 'side', curl: 0.013, curlStep: 1.25, scalpTint: 1, collide: true},
  hair_waves: {len: 0.36, n: 18, count: 8500, fall: 5, stiff: [0.5, 0.01], bend: [0.5, 0.25], flow: 'down', curl: 0.011, curlStep: 0.75, scalpTint: 1, collide: true},
  hair_curlylong: {len: 0.32, n: 22, count: 7000, fall: 4, stiff: [0.5, 0.02], bend: [0.7, 0.5], flow: 'down', curl: 0.015, curlStep: 1.3, scalpTint: 1, collide: true},
  hair_pixie: {len: 0.045, n: 4, count: 11000, fall: 1.6, stiff: [0.8, 0.3], flow: 'back', scalpTint: 1, low: 1},
  hair_xlong: {len: 0.56, n: 18, count: 9000, fall: 5, stiff: [0.5, 0.01], bend: [0.45, 0.05], flow: 'down', scalpTint: 1, collide: true},
  hair_lob: {len: 0.22, n: 11, count: 8500, fall: 4, stiff: [0.55, 0.03], bend: [0.55, 0.16], flow: 'down', scalpTint: 1, collide: true},
  hair_layered: {len: 0.36, n: 14, count: 9000, fall: 5, stiff: [0.5, 0.01], bend: [0.5, 0.1], flow: 'down', lenVar: 0.42, scalpTint: 1, collide: true},
  hair_bangs: {len: 0.36, n: 14, count: 9500, fall: 5, stiff: [0.5, 0.01], bend: [0.45, 0.06], flow: 'bangs', bang: 0.042, scalpTint: 1, collide: true},
  hair_sweep: {len: 0.36, n: 14, count: 9000, fall: 5, stiff: [0.5, 0.01], bend: [0.5, 0.08], flow: 'sweep', scalpTint: 1, collide: true},
  hair_pony: {len: 0.42, n: 20, count: 7000, stiff: [0, 0], bend: [0.55, 0.1], flow: 'tie', tie: [0, 0.55, -0.83], tail: [0, -1, -0.35], pin: 6, scalpTint: 1, collide: true, low: 1},
  hair_ponylow: {len: 0.38, n: 19, count: 7000, stiff: [0, 0], bend: [0.5, 0.08], flow: 'tie', tie: [0, -0.4, -0.92], tail: [0, -1, -0.15], pin: 6, scalpTint: 1, collide: true, low: 1},
  hair_bun: {len: 0.3, n: 18, count: 6500, stiff: [0, 0], bend: [0.9, 0.9], flow: 'tie', tie: [0, 0.82, -0.57], bun: 0.03, path: 7, pin: 18, scalpTint: 1, low: 1},
  hair_shag: {len: 0.2, n: 14, count: 8000, fall: 3, stiff: [0.55, 0.05], bend: [0.65, 0.4], flow: 'down', lenVar: 0.35, curl: 0.009, curlStep: 0.95, scalpTint: 1, collide: true},
  hair_afro: {len: 0.1, n: 12, count: 7500, fall: 0.25, stiff: [0.9, 0.5], bend: [0.92, 0.85], flow: 'out', curl: 0.006, curlStep: 2.1, scalpTint: 1, collide: true, low: 1},
  hair_spacebuns: {len: 0.26, n: 18, count: 7000, stiff: [0, 0], bend: [0.9, 0.9], flow: 'tie', tie: [0.62, 0.72, -0.3], two: 1, bun: 0.024, path: 7, pin: 18, scalpTint: 1, low: 1},
  hair_pigtails: {len: 0.36, n: 19, count: 7000, stiff: [0, 0], bend: [0.5, 0.08], flow: 'tie', tie: [0.8, -0.1, -0.6], two: 1, tail: [0.25, -1, -0.1], pin: 6, scalpTint: 1, collide: true, low: 1},
  hair_halfup: {len: 0.36, n: 20, count: 9000, fall: 5, stiff: [0, 0], bend: [0.5, 0.08], flow: 'tie', tie: [0, 0.35, -0.94], tail: [0, -1, -0.3], half: 0.115, path: 4, pin: 4, scalpTint: 1, collide: true},
  hair_sidepony: {len: 0.4, n: 20, count: 7000, stiff: [0, 0], bend: [0.55, 0.1], flow: 'tie', tie: [0.75, -0.15, -0.65], tail: [0.4, -1, 0.15], pin: 6, scalpTint: 1, collide: true, low: 1},
  hair_messybun: {len: 0.3, n: 18, count: 6500, fall: 4, stiff: [0, 0], bend: [0.9, 0.9], flow: 'tie', tie: [0, 0.6, -0.8], bun: 0.034, path: 7, pin: 18, loose: 0.12, looseLen: 0.4, scalpTint: 1, collide: true, low: 1},
  hair_curtain: {len: 0.38, n: 14, count: 9000, fall: 5, stiff: [0.5, 0.01], bend: [0.45, 0.06], flow: 'curtain', scalpTint: 1, collide: true},
  hair_slick: {len: 0.3, n: 13, count: 9000, fall: 4, stiff: [0.6, 0.02], bend: [0.5, 0.08], flow: 'slick', scalpTint: 1, collide: true},
  hair_wavylob: {len: 0.24, n: 14, count: 8500, fall: 4, stiff: [0.55, 0.03], bend: [0.6, 0.3], flow: 'down', part: 2.2, curl: 0.01, curlStep: 0.8, scalpTint: 1, collide: true},
  hair_braid: {len: 0.42, n: 26, count: 6000, stiff: [0, 0], bend: [0.85, 0.7], flow: 'tie', tie: [0, -0.3, -0.95], tail: [0, -1, -0.2], braid: 3.2, pin: 6, scalpTint: 1, collide: true, low: 1},
  hair_twinbraids: {len: 0.36, n: 24, count: 6500, stiff: [0, 0], bend: [0.85, 0.7], flow: 'tie', tie: [0.85, -0.1, -0.45], two: 1, tail: [0.3, -1, 0.42], braid: 3, pin: 6, scalpTint: 1, collide: true, low: 1},
  hair_bobbangs: {len: 0.15, n: 9, count: 8500, fall: 4, stiff: [0.55, 0.04], bend: [0.55, 0.2], flow: 'bangs', bang: 0.04, scalpTint: 1, collide: true},
  hair_mermaid: {len: 0.58, n: 22, count: 8500, fall: 5, stiff: [0.5, 0.01], bend: [0.5, 0.25], flow: 'down', part: 1.5, curl: 0.013, curlStep: 0.6, scalpTint: 1, collide: true},
  hair_shortcurly: {len: 0.07, n: 10, count: 8000, fall: 0.8, stiff: [0.8, 0.4], bend: [0.9, 0.8], flow: 'out', curl: 0.005, curlStep: 1.9, scalpTint: 1, low: 1},
  hair_spikes: {len: 0.055, n: 5, count: 9000, fall: 0.15, stiff: [0.95, 0.85], bend: [0.95, 0.9], flow: 'spike', lenVar: 0.45, scalpTint: 1, low: 1},
  hair_buzz: {len: 0.011, n: 3, count: 14000, fall: 1.4, stiff: [1, 0.9], flow: 'back', w: 0.0005, scalpTint: 1, low: 1},
  brow: {len: 0.0075, n: 3, count: 300, fall: 1.8, stiff: [1, 0.9], flow: 'brow', scalpTint: 0.12, shade: 0.75},
  lash: {len: 0.008, n: 4, count: 0, fall: 0.9, stiff: [1, 0.85], flow: 'given', scalpTint: 0, color: '#120c0a'},
};
export const HEAD_COLL = [{c: [0, 0.115, -0.01], r: [0.075, 0.091, 0.098]}, {c: [0, 0.072, 0.034], r: [0.063, 0.072, 0.066]}];
export const chestColl = P => [
  {c: [0.14 * P.shoulders, 0.205, -0.01], r: [0.065, 0.07, 0.07]},
  {c: [-0.14 * P.shoulders, 0.205, -0.01], r: [0.065, 0.07, 0.07]},
  {c: [0, 0.12, -0.01], r: [0.135 * P.shoulders, 0.165, 0.095]}];

const HAIRLINE = [[-0.13, 0.02], [-0.1, 0.03], [-0.06, 0.08], [-0.03, 0.122], [0.02, 0.13], [0.05, 0.148], [0.1, 0.168], [0.14, 0.17]];
const HAIRLINE_LOW = [[-0.13, 0.015], [-0.1, 0.025], [-0.06, 0.06], [-0.03, 0.095], [0.02, 0.112], [0.05, 0.142], [0.1, 0.166], [0.14, 0.17]];
const lerpT = (T, x) => { if (x <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, b] = [T[i - 1], T[i]]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return T[T.length - 1][1]; };

// eyebrow shapes: half length (m), arch height, where the arch peaks (-1 inner to 1 tail), thickness at the inner end
// and at the tail, angular (a peaked arch) or round, and how steeply the hairs grow upward
const TAU = Math.PI * 2;
export const BROWS = {
  natural: {name: 'Natural', w: 0.023, h: 0.0042, pk: 0.25, ti: 0.0032, to: 0.0016, up: 0.22},
  arched: {name: 'High arch', w: 0.023, h: 0.0068, pk: 0.35, ti: 0.0028, to: 0.0013, up: 0.25},
  angled: {name: 'Soft angle', w: 0.023, h: 0.0056, pk: 0.4, ti: 0.003, to: 0.0014, up: 0.25, sharp: 1},
  straight: {name: 'Straight', w: 0.023, h: 0.0012, pk: 0, ti: 0.003, to: 0.0022, up: 0.15},
  rounded: {name: 'Rounded', w: 0.022, h: 0.0052, pk: 0, ti: 0.003, to: 0.0018, up: 0.2},
  bold: {name: 'Bold', w: 0.024, h: 0.0045, pk: 0.25, ti: 0.0046, to: 0.0028, up: 0.22},
  thin: {name: 'Thin', w: 0.022, h: 0.005, pk: 0.3, ti: 0.0017, to: 0.0009, up: 0.22},
  feathered: {name: 'Feathered', w: 0.023, h: 0.0045, pk: 0.25, ti: 0.0042, to: 0.0022, up: 0.75},
  short: {name: 'Short', w: 0.018, h: 0.004, pk: 0.2, ti: 0.0032, to: 0.002, up: 0.22},
  lifted: {name: 'Lifted tail', w: 0.023, h: 0.0035, pk: 0.75, ti: 0.003, to: 0.0016, up: 0.3, sharp: 1},
};
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function strandRegion(a) {
  if (a.type === 'brow') return (p, q) => {
    const B = BROWS[a.bs] || BROWS.natural, w = B.w * (a.bl ?? 1), ax = q[0] / w, h = B.h + (a.bh ?? 0) * 0.003;
    if (Math.abs(ax) > 1 || Math.abs(q[2]) > 0.015) return 0;
    const d = ax - B.pk, shape = B.sharp ? 1 - Math.abs(d) / (d > 0 ? 1.15 - B.pk : 1.3 + B.pk) : 1 - d * d / 1.6;
    const cy = h * shape - 0.0006, th = (B.ti + (B.to - B.ti) * Math.max(0, ax)) * (a.bt ?? 1) * (ax < -0.85 ? 0.75 : 1);
    return Math.abs(q[1] - cy) < th ? 1 : 0;
  };
  if (a.bone === 'head' && LIB[a.type]?.scalp) return p => {
    // tied-up and very short styles show the whole hairline, so it comes down round the ears and nape like a real one
    const low = STRANDS[a.type]?.low;
    if (Math.abs(p[0]) > 0.056 && p[1] < (low ? 0.112 : 0.13) && p[2] > -0.035 && p[2] < 0.028) return 0;
    const y0 = lerpT(low ? HAIRLINE_LOW : HAIRLINE, p[2]);
    return sstep(y0 - 0.003, y0 + 0.009, p[1]);
  };
  return (p, q) => Math.hypot(q[0], q[1], q[2]) < 0.035 ? 1 : 0;
}
function flowDir(type, p, n) {
  const sx = Math.sign(p[0]) || 1;
  switch (STRANDS[type].flow) {
    case 'back': return norm([sx * 0.1 + p[0] * 2, -0.45, -0.85]);
    case 'curtain':
    // falls through: the rest is long and straight
    case 'tie':
    case 'bangs':
    case 'down': {
      const pt = STRANDS[type].part ?? 1;
      return norm([Math.tanh(p[0] / 0.012) * 0.25 * pt + sx * pt * (1.5 * Math.max(0, p[2]) + 6 * Math.max(0, p[2] - 0.03)), -1, -0.12 - 7 * Math.max(0, p[2] - 0.01)]);
    }
    case 'side': return norm([sx * 0.45, -0.6, -0.35 - 5 * Math.max(0, p[2] - 0.02)]);
    case 'brow': return norm([sx, 0.22, -0.05]);
    case 'slick': return norm([p[0] * 2, -0.25 - 4 * Math.max(0, 0.02 - p[2]), -1]);
    case 'sweep': return norm([0.35 + Math.tanh(p[0] / 0.012) * 0.15 + 5 * Math.max(0, p[2]), -1, -0.12 - 6 * Math.max(0, p[2] - 0.01)]);
    case 'out': return norm(add(n, [0, 0.35, 0]));
    case 'spike': return norm(add(mul(n, 0.55), [0, 0.85, -0.15]));
  }
  return n;
}
function pushOut(q, cols) {
  for (const c of cols) {
    const d = [(q[0] - c.c[0]) / c.r[0], (q[1] - c.c[1]) / c.r[1], (q[2] - c.c[2]) / c.r[2]], l = len(d);
    if (l < 1 && l > 1e-9) q = [c.c[0] + d[0] / l * c.r[0], c.c[1] + d[1] / l * c.r[1], c.c[2] + d[2] / l * c.r[2]];
  }
  return q;
}
export function growStrands(type, roots, u, onHead, lenMul, seed, colsIn) {
  const S = STRANDS[type], N = S.n, cnt = roots.length, rest = new Float32Array(cnt * N * 3), sl = new Float32Array(cnt * (N - 1)), R = rng(seed);
  const cols = onHead && type !== 'lash' && type !== 'brow' ? (colsIn ? colsIn.map(c => ({c: c.c, r: mul(c.r, 1.03)})) : HEAD_COLL.map(c => ({c: mul(c.c, u), r: mul(c.r, u * 1.03)}))) : null;
  // tied styles: every strand runs over the scalp to one tie point (its first pin+1 points, held to the head), then
  // hangs from there as a tail, or coils into a bun
  // one tie, or two mirrored ones (buns, pigtails) where each half of the head goes to its own side
  const onEll = d => { const c = cols[0]; d = norm(d); return [c.c[0] + d[0] * c.r[0] * 1.02, c.c[1] + d[1] * c.r[1] * 1.02, c.c[2] + d[2] * c.r[2] * 1.02]; };
  const pinS = S.tie ? new Uint8Array(cnt) : null;
  const ties = S.tie && cols ? (S.two ? [onEll(S.tie), onEll([-S.tie[0], S.tie[1], S.tie[2]])] : [onEll(S.tie)]) : null;
  for (let i = 0; i < cnt; i++) {
    const {p, n} = roots[i], lv = S.lenVar ?? 0.25, ph = R() * 6.28;
    let L = S.len * u * lenMul * (1 - lv + 2 * lv * R()), f = roots[i].f || flowDir(type, p, n);
    const side = p[0] >= 0 ? 0 : 1;
    // half-up styles leave the lower hair loose; messy styles let a few strands slip out of the tie
    const loose = ties && ((S.half && p[1] < S.half * u) || (S.loose && p[1] < 0.125 * u && R() < S.loose));
    if (loose) { L *= S.looseLen ?? 1; f = flowDir(type, p, n); }
    const tieP = ties && !loose ? ties[S.two ? side : 0] : null;
    if (tieP) {
      pinS[i] = Math.min(S.pin, N - 1);
      const M = Math.min(S.path ?? S.pin, N - 1), o = [R() - 0.5, R() - 0.5, R() - 0.5];
      rest.set(p, i * N * 3);
      let prev = p;
      const put = (j, q) => { rest.set(q, (i * N + j) * 3); sl[i * (N - 1) + j - 1] = len(sub(q, prev)); prev = q; };
      const tgt = add(tieP, mul(o, 0.014 * u));
      for (let j = 1; j <= M; j++) { const t = j / M; let q = add(mul(p, 1 - t), mul(tgt, t)); q = pushOut(q, cols); put(j, add(q, mul(sub(q, cols[0].c), 0.012 * (1 - Math.abs(2 * t - 1))))); }
      if (S.bun) { // coil round a ball just outside the tie point
        const out = norm(sub(tieP, cols[0].c)), C = add(tieP, mul(out, S.bun * u * 0.9)), e1 = norm(cross(out, [1, 0, 0])), e2 = cross(out, e1), rr = S.bun * u * (0.55 + 0.45 * R());
        for (let j = M + 1; j < N; j++) { const a = ph + (j - M) * 0.9, z = Math.sin((j - M) * 0.5 + ph) * 0.6; put(j, add(C, add(add(mul(e1, Math.cos(a) * rr * Math.sqrt(1 - z * z)), mul(e2, Math.sin(a) * rr * Math.sqrt(1 - z * z))), mul(out, z * rr)))); }
      } else {
        const d = norm(S.two && side ? [-S.tail[0], S.tail[1], S.tail[2]] : S.tail), seg = L / (N - 1 - M);
        if (S.braid) { // three strands crossing over each other down the tail, ending in a small loose tuft
          const e1 = norm(cross(d, [1, 0, 0])), e2 = cross(d, e1), g = Math.floor(R() * 3) * 2.094, jx = (R() - 0.5) * 0.004 * u, jy = (R() - 0.5) * 0.004 * u;
          for (let j = M + 1; j < N; j++) {
            const t = (j - M) / (N - 1 - M), a = g + t * TAU * S.braid, rb = (t < 0.88 ? 0.011 * (1 - 0.35 * t) : 0.008 + 0.05 * (t - 0.88)) * u;
            put(j, add(add(tgt, mul(d, seg * (j - M))), add(add(mul(e1, Math.cos(a) * rb + jx), mul(e2, Math.sin(2 * a) * rb * 0.5 + jy)), mul(o, 0.006 * u))));
          }
        } else for (let j = M + 1; j < N; j++) { const t = (j - M) / (N - 1 - M); put(j, add(add(tgt, mul(d, seg * (j - M))), mul(o, (0.02 + 0.075 * Math.sin(Math.min(1, t * 1.4) * 1.57)) * u))); }
      }
      continue;
    }
    if (S.flow === 'curtain' && p[2] > 0.06 * u && Math.abs(p[0]) < 0.04 * u && p[1] > 0.1 * u) { // a parted fringe swept out to each side, ending at the cheekbones
      L = (0.09 + 0.6 * Math.max(0, 0.1 * u - p[2]) / u) * u * lenMul * (0.85 + 0.3 * R());
      f = norm([(Math.sign(p[0]) || 1) * 1.2, -0.85, 0.12]);
    }
    if (S.flow === 'bangs' && p[2] > 0.055 * u && Math.abs(p[0]) < 0.05 * u && p[1] > 0.1 * u) { // a fringe: short strands combed forward and down
      // roots further back need more length to reach the forehead; the fringe ends just above the brows
      L = (S.bang + 0.9 * Math.max(0, 0.1 * u - p[2]) / u) * u * lenMul * (0.9 + 0.2 * R());
      f = norm([p[0] * 3, -1, 0.3]);
    }
    const seg = L / (N - 1);
    const e1 = norm(cross(f, n)), e2 = cross(f, e1);
    // scalp hair leaves the skin almost flat, combed along the scalp in its flow direction (a little lift for volume),
    // and only turns to fall once it has left the skull; standing roots read as spikes at the crown
    const ft = sub(f, mul(n, dot(f, n))), lie = S.flow === 'out' || S.flow === 'spike' ? f : cols && len(ft) > 0.05 ? norm(add(norm(ft), mul(n, 0.1))) : n;
    rest.set(p, i * N * 3);
    let back = p, prev = p;
    for (let j = 1; j < N; j++) {
      const a = Math.min(1, S.fall * (cols ? 0.55 : 1) * j / (N - 1)), d = norm(add(mul(lie, 1 - a), mul(f, a)));
      back = add(back, mul(d, seg));
      if (cols) back = pushOut(back, cols);
      let q = back;
      if (S.curl) q = add(q, add(mul(e1, Math.cos(ph + j * (S.curlStep ?? 1.9)) * S.curl * u), mul(e2, Math.sin(ph + j * (S.curlStep ?? 1.9)) * S.curl * u)));
      rest.set(q, (i * N + j) * 3);
      sl[i * (N - 1) + j - 1] = len(sub(q, prev));
      prev = q;
    }
  }
  return {rest, sl, N, cnt, pinS};
}
// Eyelash roots along the lid margins, in bone space. F is the eye's frame (unit eye space -> bone space).
export function lashRoots(F, seed) {
  const R = rng(seed), out = [], Rr = LID.r + LID.th;
  const lid = (cnt, [y0, yc], sgn, flow) => {
    for (let i = 0; i < cnt; i++) {
      const t = -0.92 + 1.84 * (i + R() * 0.6) / cnt, x = t * LID.w, y = y0 - yc * t * t + sgn * 0.0004;
      const z = Math.sqrt(Math.max(0, Rr * Rr - x * x - y * y)), q = [x, y, z];
      out.push({p: ap(F, q), n: norm(rot(F.R, q)), f: norm(rot(F.R, flow(t)))});
    }
  };
  lid(75, LID.up, 1, t => [t * 0.45, 0.75, 1]);
  return out;
}

// Rigid-body shapes for the ragdoll, in bone space (meters). Soft-tissue bones have none.
export function physShape(b, P) {
  const u = b.u, L = b.len, g = b.g, sw = P.shoulders, hw = P.hips;
  switch (b.type) {
    case 'pelvis': return {c: [0, 0.04 * u, -0.012 * u], h: [0.15 * hw * g * u, 0.07 * u, 0.095 * g * u]};
    case 'abdomen': return {c: [0, L / 2, 0], h: [0.1 * P.waist * g * u, L * 0.47, 0.072 * g * u]};
    case 'chest': return {c: [0, 0.115 * u, -0.005 * u], h: [0.12 * sw * g * u, 0.115 * u, 0.085 * g * u]};
    case 'neck': return {c: [0, L / 2, 0], h: [0.035 * u, L / 2, 0.035 * u]};
    case 'head': return {c: [0, 0.1 * u, 0.012 * u], r: 0.095 * u};
    case 'upperArm': return {c: [0, L * 0.55, 0], h: [0.032 * u * g * P.armFull, L * 0.42, 0.032 * u * g * P.armFull]};
    case 'forearm': return {c: [0, L / 2, 0], h: [0.026 * u, L * 0.46, 0.026 * u]};
    case 'hand': return {c: [0, 0.08 * u, 0], h: [0.015 * u, 0.075 * u, 0.037 * u]};
    case 'thigh': return {c: [0, L * 0.52, 0], h: [0.062 * u * g * P.thighs, L * 0.44, 0.062 * u * g * P.thighs]};
    case 'shin': return {c: [0, L / 2, 0], h: [0.04 * u * P.calves, L * 0.46, 0.04 * u * P.calves]};
    case 'foot': return {c: [0, 0.044 * u, 0.046 * u], h: [0.035 * u, 0.026 * u, 0.1 * u]};
  }
  return null;
}
// cone (swing) and twist limits; knees and elbows also get one-way hinge limits in main.js
export const JOINT = {abdomen: [0.45, 0.3], chest: [0.35, 0.3], neck: [0.5, 0.5], head: [0.5, 0.7], upperArm: [2.8, 0.9], forearm: [2.55, 1.35], hand: [1.1, 0.4], thigh: [1.7, 0.45], shin: [2.5, 0.32], foot: [0.75, 0.25]};
// Soft-tissue springs: how far each can lag behind its parent (meters at 1.66 m) and how stiff it is relative to the others.
export const SOFT = {
  breast: {max: 0.032, k: 1, ax: [1.1, 0.75, 1.3], size: 'bust', grav: 1, sag: 'Bust'},
  glute: {max: 0.018, k: 1.35, ax: [1.2, 0.8, 1.1], size: 'glutes', grav: 0.7, sag: 'Glute'},
  belly: {max: 0.014, k: 1.7, ax: [1.2, 0.9, 1], size: 'belly', grav: 0.6, sag: 'Belly'}};

// Clothing. The base layer is always worn, but each half is hidden under a top or bottom put on over it.
export const WEAR = {
  base: [['micro', 'Micro bikini'], ['bikini', 'Bikini'], ['sport', 'Sports set'], ['swim', 'Swimsuit'], ['nano', 'Nano bikini'], ['none', 'No base layer']],
  top: [['none', 'None'], ['crop', 'Crop top'], ['tank', 'Tank top'], ['tee', 'T-shirt'], ['long', 'Long sleeve'], ['tube', 'Tube top'], ['halter', 'Halter top'], ['sportsbra', 'Sports bra'], ['offshoulder', 'Off-shoulder top'], ['dress_slip', 'Slip dress'], ['dress_maxi', 'Maxi dress'], ['corset', 'Corset top'], ['wrap', 'Wrap top'], ['bodycon', 'Bodycon dress'], ['bralette', 'Bralette'], ['hoodie', 'Hoodie'], ['blouse', 'Blouse'], ['cami', 'Camisole'], ['turtle', 'Turtleneck'], ['sundress', 'Sundress'], ['tiedshirt', 'Tied shirt'], ['gown', 'Flowing gown']],
  bottom: [['none', 'None'], ['shorts', 'Shorts'], ['leggings', 'Leggings'], ['jeans', 'Jeans'], ['skirt_mini', 'Mini skirt'], ['skirt_midi', 'Midi skirt'], ['skirt_long', 'Long skirt'], ['hotpants', 'Hot pants'], ['skirt_micro', 'Micro skirt'], ['capri', 'Capri pants'], ['bike', 'Bike shorts'], ['skirt_pleated', 'Pleated skirt'], ['skirt_pencil', 'Pencil skirt'], ['skirt_aline', 'A-line skirt'], ['skirt_tutu', 'Tulle skirt'], ['cargo', 'Track pants'], ['palazzo', 'Palazzo pants'], ['joggers', 'Joggers'], ['flares', 'Flared jeans'], ['skirt_wrap', 'Wrap skirt'], ['skirt_skater', 'Skater skirt']]};
export const wearId = (k, v) => Math.max(0, WEAR[k].findIndex(x => x[0] === v));
