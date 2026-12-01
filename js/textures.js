'use strict';
// ---------- the pictures the ground is laid from ----------
// Each material has a small square picture, a tile TC cells across, that repeats without a seam; the living ground (grass, dry grass,
// heath, marsh, woodland floor) has one for each season. They are painted point by point once, when the world loads, and shrunk for
// the farther views. The ground itself (terrain.js) is then laid from them by the graphics card, which takes next to no time: that is
// what makes this world quick to paint, where worldtest2 worked out every pixel of the ground, at the price of the ground repeating
// itself a little (which the shading, the drift of colour and the things lying about break up).
// Small pictures of things that lie on the ground (pebbles, tufts, flowers, ferns, reeds, bushes, leaves...) and of the trees as seen
// from above are made here too, each in its season's colours.
// A tile is TC cells across. It is painted first at 32 pixels a cell (enough for all but the nearest views, and a quarter of the work),
// when the world loads; the full 64 pixels a cell for the nearest views is painted after, in the background (texPrepare), and until it
// is ready the nearest views are laid at 32 (see TRN.draw). Things on the ground and trees are drawn at TPX.
const TC = 4, TPX = 64;
let _tpx = 32; // (the resolution of the tile being painted: its edges are softened over one of its own pixels)
const SEASONAL = [0, 0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 0]; // (by MAT: which materials change with the season)
const TIERS = [16, 32, 64];                            // the scales the ground is laid at, in pixels a cell (see terrain.js)
const Tex = {
  tile: [],   // tile[mat][season] = { 16: canvas, 32: canvas, 64: canvas, mean: [r, g, b] }
  spr: {},    // spr[name] = [ { 64: canvas, 32:, 16:, s: size in cells }, ... variants ]
  tree: [],   // tree[kind][season][variant] = canvas (TREE_PX pixels a cell, for a tree of radius 1), and treeSnow[variant]
  treeSnow: [], blossom: [],
  ready: false
};

// ----- painting helpers (positions in cells within the tile, 0..TC) -----
const _c = { r: 0, g: 0, b: 0 };
function cset(r, g, b) { _c.r = r; _c.g = g; _c.b = b; }
function cmix(r, g, b, k) { _c.r += (r - _c.r) * k; _c.g += (g - _c.g) * k; _c.b += (b - _c.b) * k; }
function cmul(k) { _c.r *= k; _c.g *= k; _c.b *= k; }
function tcov(d) { const v = d * _tpx + 0.5; return v <= 0 ? 0 : v >= 1 ? 1 : v; } // one pixel of softening at an edge (d: how far inside, in cells)
// periodic noise on the tile: f waves a cell (TC * f must be whole), and the same in octaves
function tn(x, y, f, s) { return tileNoise(x * f, y * f, TC * f, s); }
function tf(x, y, f, oct, s) { let a = 0, amp = 0.5, n = 0; for (let i = 0; i < oct; i++) { a += tn(x, y, f, s + i * 17) * amp; n += amp; amp *= 0.5; f *= 2; } return a / n; }
// a square of a grid n squares across the tile, hashed so that the tile wraps
function wh(i, j, n, s) { return hashI(((i % n) + n) % n, ((j % n) + n) % n, s); }
// strokes (blades, straw, sedge, twigs): in each square g cells across, with chance p, a tapering stroke len long, wid wide at its
// foot, lying at a0 give or take spread. Gives in _st the topmost over the point: coverage c, which one h (0..1), how far along u
const _st = { c: 0, h: 0, u: 0 };
function tStrokes(x, y, g, s, p, len, wid, a0, spread) {
  const n = Math.round(TC / g), gx = Math.floor(x / g), gy = Math.floor(y / g); let best = -1; _st.c = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = gx + i, cy = gy + j, h = wh(cx, cy, n, s); if (h >= p) continue; const z = h / p; if (z <= best) continue;
    const L = len * (0.6 + 0.4 * wh(cx, cy, n, s + 1)), mx = (cx + wh(cx, cy, n, s + 2)) * g, my = (cy + wh(cx, cy, n, s + 3)) * g, dx = x - mx, dy = y - my;
    if (dx > L + wid || -dx > L + wid || dy > L + wid || -dy > L + wid) continue;
    const a = a0 + (wh(cx, cy, n, s + 4) - 0.5) * 2 * spread, ca = Math.cos(a), sa = Math.sin(a), t = (dx * ca + dy * sa) / L; if (t < -0.15 || t > 1.1) continue;
    const q = -dx * sa + dy * ca, tc = t < 0 ? 0 : t > 1 ? 1 : t, hw = wid * 0.5 * (1 - 0.75 * tc), ex = (t - tc) * L, c = tcov(hw - Math.sqrt(q * q + ex * ex));
    if (c <= 0) continue; best = z; _st.c = c; _st.h = z; _st.u = tc;
  }
}
// round or long things (pebbles, grains, leaves, specks): radius r0..r1 (more small than large), stretched ell times along a turn of
// their own. Gives in _dt the topmost: coverage c, which one h, offset from its middle dx, dy, radius r, how far out k (0..1)
const _dt = { c: 0, h: 0, dx: 0, dy: 0, r: 0, k: 0 };
function tDots(x, y, g, s, p, r0, r1, ell) {
  const n = Math.round(TC / g), gx = Math.floor(x / g), gy = Math.floor(y / g); let best = -1; _dt.c = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = gx + i, cy = gy + j, h = wh(cx, cy, n, s); if (h >= p) continue; const z = h / p; if (z <= best) continue;
    const q = wh(cx, cy, n, s + 3), r = r0 + (r1 - r0) * q * q, dx = x - (cx + 0.1 + 0.8 * wh(cx, cy, n, s + 1)) * g, dy = y - (cy + 0.1 + 0.8 * wh(cx, cy, n, s + 2)) * g, R = r * (ell || 1) + 0.02;
    if (dx > R || -dx > R || dy > R || -dy > R) continue;
    let d; if (ell > 1) { const a = wh(cx, cy, n, s + 4) * PI, ca = Math.cos(a), sa = Math.sin(a), u = (dx * ca + dy * sa) / ell, v = -dx * sa + dy * ca; d = Math.sqrt(u * u + v * v); } else d = Math.sqrt(dx * dx + dy * dy);
    const c = tcov(r - d); if (c <= 0) continue;
    best = z; _dt.c = c; _dt.h = z; _dt.dx = dx; _dt.dy = dy; _dt.r = r; _dt.k = d / r;
  }
}
// cells (Voronoi) on the wrapped grid: f1, f2 the distances to the nearest two points, h the nearest's hash, dx, dy the offset from it
const _tv = { f1: 0, f2: 0, h: 0, dx: 0, dy: 0 };
function tVor(x, y, g, s, jit) {
  const n = Math.round(TC / g), gx = Math.floor(x / g), gy = Math.floor(y / g); let f1 = 1e9, f2 = 1e9, h1 = 0, ddx = 0, ddy = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = gx + i, cy = gy + j, dx = x - (cx + 0.5 + (wh(cx, cy, n, s) - 0.5) * jit) * g, dy = y - (cy + 0.5 + (wh(cx, cy, n, s + 1) - 0.5) * jit) * g, d = dx * dx + dy * dy;
    if (d < f1) { f2 = f1; f1 = d; h1 = wh(cx, cy, n, s + 2); ddx = dx; ddy = dy; } else if (d < f2) f2 = d;
  }
  _tv.f1 = Math.sqrt(f1); _tv.f2 = Math.sqrt(f2); _tv.h = h1; _tv.dx = ddx; _tv.dy = ddy;
}
// a dome lit from the upper left: how much brighter (over 1) or darker it is at dx, dy from the middle of a thing of radius r
function tdome(dx, dy, r, k, s) { return 1 + (-(dx + dy) / (r * 1.414)) * s * (0.4 + 0.6 * k) - 0.2 * s * k * k * k; }

// ----- the materials -----
// (x, y: the point in the tile, in cells; s: the season, 0 spring .. 3 winter. Each leaves its colour in _c)
function pxDeep(x, y) {
  const sw = tf(x, y, 0.25, 3, 11), r = tn(x + sw * 2, y, 0.75, 12);
  cset(28, 60, 88); cmul(0.9 + 0.2 * sw); const band = Math.abs(r - 0.5); if (band < 0.06) cmix(60, 98, 124, (0.06 - band) * 5);
}
function pxWater(x, y) {
  const sw = tf(x, y, 0.5, 3, 21); cset(58, 108, 116); cmul(0.92 + 0.16 * sw);
  // soft light lines where the ripples cross (the sky in them), and the bed showing through in places
  const a = Math.abs(tn(x + sw, y, 1, 22) - 0.5), b = Math.abs(tn(x, y + sw, 1.25, 23) - 0.5);
  if (a < 0.05) cmix(120, 164, 170, (0.05 - a) * 6); if (b < 0.04) cmix(110, 156, 162, (0.04 - b) * 6);
  const bed = tf(x, y, 0.75, 2, 24); if (bed > 0.6) cmix(84, 112, 96, (bed - 0.6) * 1.2);
}
function pxSand(x, y) {
  const d = tf(x, y, 0.5, 3, 31); cset(214, 196, 150); cmul(0.93 + 0.12 * d);
  cmul(1 + 0.035 * Math.sin((x * 0.55 + y) * 9 + tn(x, y, 0.5, 32) * 5)); // wind ripples
  tDots(x, y, 0.05, 33, 0.55, 0.007, 0.013, 0); if (_dt.c > 0) cmul(1 + (_dt.h < 0.5 ? -0.12 : 0.1) * _dt.c);
  tDots(x, y, 0.5, 34, 0.25, 0.02, 0.04, 1.4); if (_dt.c > 0) cmix(240, 232, 220, _dt.c * 0.8); // bits of shell
  const wet = tf(x, y, 0.25, 2, 35); if (wet > 0.62) cmul(1 - (wet - 0.62) * 0.8);
}
function pxDirt(x, y) {
  const d = tf(x, y, 0.5, 3, 41); cset(120, 94, 66); cmul(0.86 + 0.26 * d); cmul(0.94 + 0.1 * tn(x, y, 4, 42));
  tVor(x, y, 0.8, 43, 0.9); { const e = (_tv.f2 - _tv.f1) * 0.5; if (e < 0.012) cmul(1 - 0.28 * (0.012 - e) / 0.012); }
  tDots(x, y, 0.16, 44, 0.4, 0.02, 0.05, 0); if (_dt.c > 0) { const k = tdome(_dt.dx, _dt.dy, _dt.r, _dt.k, 0.4) * (0.85 + 0.3 * _dt.h); cmix(132 * k, 120 * k, 104 * k, _dt.c); }
  tStrokes(x, y, 0.25, 45, 0.18, 0.14, 0.022, tn(x, y, 0.5, 46) * 6, 1.2); if (_st.c > 0) cmix(104, 116, 60, _st.c * 0.8);
}
function pxScree(x, y) {
  tVor(x, y, 0.16, 51, 0.95);
  const e = (_tv.f2 - _tv.f1) * 0.5, h = _tv.h, g0 = 96 + h * 70;
  cset(g0 * (1 + (h - 0.5) * 0.08), g0 * 0.98, g0 * (0.94 - (h - 0.5) * 0.06));
  cmul(tdome(_tv.dx, _tv.dy, 0.09, sstep(0, 0.09, _tv.f1), 0.45));
  if (e < 0.014) { const k = 1 - 0.55 * sstep(0.014, 0, e); cmul(k); }
  cmul(0.92 + 0.12 * tn(x, y, 6, 52));
}
function pxRock(x, y) {
  const d = tf(x, y, 0.5, 3, 61); cset(124, 120, 112); cmul(0.84 + 0.3 * d); cmul(0.95 + 0.08 * tn(x, y, 5, 62));
  // broad plates split by dark joints, each plate lit along its upper left edge
  tVor(x + (tn(x, y, 1, 63) - 0.5) * 0.3, y + (tn(x, y, 1, 64) - 0.5) * 0.3, 1, 65, 0.9);
  { const e = (_tv.f2 - _tv.f1) * 0.5; cmul(0.94 + 0.12 * _tv.h); if (e < 0.05) cmul(1 + 0.07 * (_tv.dx + _tv.dy < 0 ? 1 : -1) * (1 - e / 0.05)); if (e < 0.013) cmul(1 - 0.5 * (1 - e / 0.013)); }
  tVor(x, y, 0.4, 66, 0.95); { const e = (_tv.f2 - _tv.f1) * 0.5; if (e < 0.006 && tn(x, y, 0.5, 67) > 0.45) cmul(0.75); }
  // lichen, in two colours
  tDots(x, y, 0.4, 68, 0.3, 0.04, 0.12, 0); if (_dt.c > 0 && tn(x, y, 3, 69) > 0.4) { if (_dt.h < 0.6) cmix(172, 176, 120, _dt.c * 0.55); else cmix(196, 150, 70, _dt.c * 0.5); }
}
function pxSnow(x, y) {
  const d = tf(x, y, 0.5, 3, 71); cset(236, 241, 248);
  if (d < 0.5) cmix(196, 212, 236, (0.5 - d) * 1.3); // blue in the hollows
  cmul(1 + 0.025 * Math.sin((x - y * 0.6) * 7 + tn(x, y, 0.5, 72) * 6));
  tDots(x, y, 0.08, 73, 0.12, 0.006, 0.01, 0); if (_dt.c > 0) cmix(255, 255, 255, _dt.c);
}
// grass: a short turf of blades lying in soft swirls, darker and lighter in patches
const GRASS_C = [[96, 140, 54], [78, 116, 46], [112, 110, 58], [100, 98, 70]], GRASS_T = [[150, 188, 82], [128, 156, 70], [158, 140, 76], [134, 126, 96]];
function pxGrass(x, y, s) {
  const B = GRASS_C[s], T = GRASS_T[s], d = tf(x, y, 0.5, 3, 81), cl = tn(x, y, 2, 82);
  cset(B[0], B[1], B[2]); cmul(0.8 + 0.32 * d); cmul(0.9 + 0.16 * cl);
  const a0 = tn(x, y, 0.25, 83) * 7 + tn(x, y, 1, 84) * 1.5;
  tStrokes(x, y, 0.07, 85, 0.9, 0.16, 0.026, a0, 0.5); if (_st.c > 0) { const k = 0.66 + 0.5 * _st.u; cmix(B[0] * k * 0.95, B[1] * k, B[2] * k * 0.9, _st.c); }
  tStrokes(x + 0.03, y + 0.02, 0.09, 86, 0.75, 0.19, 0.026, a0 + 0.4, 0.45);
  if (_st.c > 0) { const k = 0.75 + 0.35 * _st.u, dry = s === 1 && _st.h > 0.8 ? 1 : 0; cmix((dry ? 196 : T[0]) * k, (dry ? 170 : T[1]) * k, (dry ? 100 : T[2]) * k, _st.c * 0.9); }
  if (d < 0.38) { tDots(x, y, 0.1, 87, 0.5, 0.012, 0.024, 0); if (_dt.c > 0) cmix(92, 76, 54, _dt.c * (0.38 - d) * 4); } // earth showing in the thin patches
}
// dry grass: straw-coloured tussocks on pale earth
const DRY_E = [[160, 140, 98], [174, 150, 104], [164, 138, 98], [150, 134, 108]], DRY_T = [[150, 156, 84], [206, 182, 112], [186, 156, 100], [164, 150, 120]];
function pxDry(x, y, s) {
  const E = DRY_E[s], T = DRY_T[s], d = tf(x, y, 0.5, 3, 91), tm = sstep(0.38, 0.62, tf(x, y, 0.75, 2, 92));
  cset(E[0], E[1], E[2]); cmul(0.88 + 0.2 * d); cmul(0.95 + 0.08 * tn(x, y, 4, 93));
  tDots(x, y, 0.12, 94, 0.35, 0.014, 0.03, 0); if (_dt.c > 0) cmul(1 + (_dt.h < 0.5 ? -0.16 : 0.1) * _dt.c);
  const a0 = tn(x, y, 0.5, 95) * 6;
  cmul(1 - 0.12 * tm);
  tStrokes(x, y, 0.1, 96, 0.85 * tm + 0.1, 0.26, 0.022, a0, 1.6); if (_st.c > 0) { const k = 0.7 + 0.4 * _st.u; cmix(T[0] * k, T[1] * k, T[2] * k, _st.c); }
}
// woodland floor: dark humus under fallen leaves, moss in patches, twigs
const LEAF_S = [
  [[96, 70, 44], [80, 62, 40], [110, 86, 52], [70, 84, 44]],     // spring: last year's leaves, dark, and new green
  [[86, 66, 42], [74, 58, 38], [100, 80, 50], [64, 80, 42]],     // summer
  [[196, 112, 40], [214, 168, 56], [170, 72, 36], [150, 96, 44]], // autumn: fresh fallen, bright
  [[90, 66, 46], [76, 60, 44], [104, 80, 58], [82, 70, 52]]      // winter: sodden, dark
];
function pxForest(x, y, s) {
  const d = tf(x, y, 0.5, 3, 101), mo = sstep(0.52, 0.68, tf(x, y, 0.5, 3, 102)) * (s === 2 ? 0.4 : 1);
  cset(56, 44, 32); cmul(0.82 + 0.3 * d);
  if (mo > 0) { tVor(x, y, 0.05, 103, 1); const k = tdome(_tv.dx, _tv.dy, 0.03, sstep(0, 0.035, _tv.f1), 0.35) * (0.85 + 0.2 * _tv.h); cmix((s === 3 ? 70 : 64) * k, (s === 3 ? 80 : s === 0 ? 106 : 92) * k, 40 * k, mo); }
  const L = LEAF_S[s], lp = (s === 2 ? 0.95 : 0.8) - mo * 0.55;
  for (let layer = 0; layer < 2; layer++) {
    tDots(x + layer * 0.07, y + layer * 0.05, 0.085, 104 + layer * 7, lp, 0.026, 0.045, 1.6);
    if (_dt.c > 0) { const P = L[(_dt.h * 4) | 0], k = (0.78 + 0.3 * (1 - _dt.k)) * (layer ? 1 : 0.82); cmix(P[0] * k, P[1] * k, P[2] * k, _dt.c); }
  }
  tStrokes(x, y, 0.5, 106, 0.35, 0.45, 0.022, 0, 3.2); if (_st.c > 0) cmix(84, 70, 56, _st.c * 0.9); // twigs
  if (s === 0) { tDots(x, y, 0.2, 107, 0.25, 0.012, 0.018, 0); if (_dt.c > 0) cmix(110, 160, 70, _dt.c); } // new shoots
}
// heath: low cushions of heather and ling, purple in bloom at the end of summer
const HEATH_C = [[80, 92, 52], [74, 84, 50], [112, 82, 58], [72, 60, 46]], HEATH_B = [null, [150, 92, 150], [128, 84, 96], null];
function pxHeath(x, y, s) {
  const C = HEATH_C[s], B = HEATH_B[s], d = tf(x, y, 0.5, 3, 111), cl = tf(x, y, 1.25, 2, 112);
  cset(58, 50, 38); cmul(0.85 + 0.25 * d);
  // the shrubs: a close tangle of short twiggy strokes, thicker in clumps, lit on top
  const a0 = tn(x, y, 0.5, 113) * 6, dens = 0.45 + 0.5 * sstep(0.35, 0.6, cl);
  tStrokes(x, y, 0.06, 114, dens, 0.11, 0.024, a0, 3.2); if (_st.c > 0) { const k = (0.72 + 0.4 * _st.u) * (0.85 + 0.3 * cl); cmix(C[0] * k, C[1] * k, C[2] * k, _st.c); }
  tStrokes(x + 0.03, y + 0.02, 0.07, 115, dens * 0.8, 0.09, 0.022, a0 + 1, 3.2); if (_st.c > 0) { const k = (0.85 + 0.4 * _st.u) * (0.9 + 0.3 * cl); cmix(C[0] * k * 1.1, C[1] * k * 1.1, C[2] * k, _st.c); }
  // in bloom: specks of purple over the clumps (late summer), fading to rust in autumn
  if (B) { tDots(x, y, 0.045, 116, 0.75 * sstep(0.4, 0.65, cl), 0.007, 0.013, 0); if (_dt.c > 0) { const k = 0.85 + 0.3 * _dt.h; cmix(B[0] * k, B[1] * k, B[2] * k, _dt.c); } }
}
// marsh: black wet mud, pools of standing water, sedge
const SEDGE = [[92, 120, 52], [84, 112, 48], [150, 130, 76], [128, 114, 84]];
function pxMud(x, y, s) {
  const d = tf(x, y, 0.5, 3, 121), pool = tf(x, y, 0.75, 2, 122), w = sstep(0.6, 0.63, pool);
  cset(64, 58, 42); cmul(0.85 + 0.25 * d);
  { const sh = tn(x, y, 1.5, 123); if (sh > 0.62) cmix(104, 104, 92, (sh - 0.62) * 0.8); } // the wet shine
  if (w > 0) { const sky = tn(x, y, 0.5, 124); cmix(56 + sky * 40, 70 + sky * 44, 72 + sky * 50, w); }
  const C = SEDGE[s];
  tStrokes(x, y, 0.09, 125, 0.8 * (1 - w), 0.3, 0.024, tn(x, y, 0.5, 126) * 6, 1.4); if (_st.c > 0) { const k = 0.65 + 0.45 * _st.u; cmix(C[0] * k, C[1] * k, C[2] * k, _st.c); }
}
const PX = [pxDeep, pxWater, pxSand, pxMud, pxDirt, pxDry, pxGrass, pxHeath, pxForest, pxScree, pxRock, pxSnow];

// paint one tile (material m in season s) at res pixels a cell: all at once (paintTile), or some rows at a time (tileJob, tileRows).
// At 32 it gives the 32 and (shrunk) 16 pictures and the mean colour; at 64, the 64 picture
function tileJob(m, s, res) { const n = TC * res, c = mk(n, n), g = c.getContext('2d'); return { m, s, res, n, c, g, img: g.createImageData(n, n), y: 0, sr: 0, sg: 0, sb: 0 }; }
function tileRows(J, rows) {
  const d = J.img.data, f = PX[J.m], n = J.n, y1 = Math.min(n, J.y + rows), keep = _tpx; _tpx = J.res;
  for (let py = J.y, p = J.y * n * 4; py < y1; py++) for (let px = 0; px < n; px++, p += 4) {
    f((px + 0.5) / J.res, (py + 0.5) / J.res, J.s);
    d[p] = _c.r; d[p + 1] = _c.g; d[p + 2] = _c.b; d[p + 3] = 255; J.sr += d[p]; J.sg += d[p + 1]; J.sb += d[p + 2];
  }
  _tpx = keep; J.y = y1; if (J.y < n) return null;
  J.g.putImageData(J.img, 0, 0);
  if (J.res === 64) return { 64: J.c };
  const out = { 32: J.c, mean: [J.sr / (n * n), J.sg / (n * n), J.sb / (n * n)] }, q = mk(TC * 16, TC * 16), qg = q.getContext('2d');
  qg.imageSmoothingQuality = 'high'; qg.drawImage(J.c, 0, 0, TC * 16, TC * 16); out[16] = q;
  return out;
}
function paintTile(m, s, res) { const J = tileJob(m, s, res); let out = null; while (!out) out = tileRows(J, J.n); return out; }
// the tile of material m in season s (its 32 and 16 pictures made the first time it is asked for; its 64 picture, if painted yet)
function tileOf(m, s) {
  if (!SEASONAL[m]) s = 0;
  const T = Tex.tile[m] || (Tex.tile[m] = []); return T[s] || (T[s] = paintTile(m, s, 32));
}
// are the 64 pictures ready of every tile the ground needs now (this season's, and the next one's as the living ground turns to it)?
function tilesHi(ss) {
  for (let m = 0; m < MAT_N; m++) { if (!tileOf(m, ss.s)[64]) return false; if (SEASONAL[m] && ss.f > 0 && !tileOf(m, ss.n)[64]) return false; }
  return true;
}

// ----- small pictures of things on the ground -----
// Each is drawn once at TPX pixels a cell into a square of its own, centred, and shrunk for the farther views. rg: a seeded random.
function sprite(sizeCells, draw) {
  const n = Math.ceil(sizeCells * TPX), c = mk(n, n), g = c.getContext('2d'); g.translate(n / 2, n / 2); g.scale(TPX, TPX); draw(g);
  const out = { 64: c, s: sizeCells };
  let prev = c; for (const t of [32, 16]) { const m = Math.max(2, Math.ceil(sizeCells * t)), q = mk(m, m), qg = q.getContext('2d'); qg.imageSmoothingQuality = 'high'; qg.drawImage(prev, 0, 0, m, m); out[t] = q; prev = q; }
  return out;
}
const rgb = (c, k, a) => 'rgba(' + clamp(c[0] * (k || 1) | 0, 0, 255) + ',' + clamp(c[1] * (k || 1) | 0, 0, 255) + ',' + clamp(c[2] * (k || 1) | 0, 0, 255) + ',' + (a === undefined ? 1 : a) + ')';
// an uneven round outline: n points about a middle, radius r give or take wob
function blob(g, r, wob, n, rg) { g.beginPath(); for (let i = 0; i < n; i++) { const a = i / n * TAU, rr = r * (1 + (rg() - 0.5) * 2 * wob); if (i) g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); }
function makeSprites() {
  const S = Tex.spr, rg = mulberry32(9001);
  // pebbles: small, grey and brownish, lit from the upper left, with a soft shade to the lower right
  S.pebble = []; for (let v = 0; v < 6; v++) S.pebble.push(sprite(0.4, g => {
    const r = 0.12, c = [[128, 124, 116], [146, 138, 124], [110, 106, 100], [156, 150, 138], [132, 116, 98], [118, 120, 118]][v];
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.save(); g.translate(0.03, 0.035); blob(g, r, 0.15, 9, rg); g.fill(); g.restore();
    const gr = g.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r * 1.1); gr.addColorStop(0, rgb(c, 1.22)); gr.addColorStop(0.6, rgb(c)); gr.addColorStop(1, rgb(c, 0.7));
    g.fillStyle = gr; blob(g, r, 0.15, 9, rg); g.fill();
  }));
  // boulders: larger, faceted, cracked, with lichen; the shade is part of the picture
  S.boulder = []; for (let v = 0; v < 8; v++) S.boulder.push(sprite(2.4, g => {
    const r = 1, c = [[132, 128, 120], [118, 114, 108], [142, 136, 124], [124, 118, 106]][v & 3];
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.save(); g.translate(0.16, 0.2); blob(g, r * 1.02, 0.12, 11, rg); g.fill(); g.restore();
    const gr = g.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.1, 0, 0, r * 1.15); gr.addColorStop(0, rgb(c, 1.25)); gr.addColorStop(0.55, rgb(c, 1)); gr.addColorStop(1, rgb(c, 0.62));
    g.fillStyle = gr; blob(g, r, 0.14, 11, rg); g.fill();
    g.strokeStyle = 'rgba(40,38,36,0.45)'; g.lineWidth = 0.035; g.lineCap = 'round';
    for (let k = 0; k < 3; k++) { g.beginPath(); let a = rg() * TAU, px = Math.cos(a) * r * 0.2, py = Math.sin(a) * r * 0.2; g.moveTo(px, py); for (let q = 0; q < 3; q++) { a += (rg() - 0.5) * 1.2; px += Math.cos(a) * 0.25; py += Math.sin(a) * 0.25; g.lineTo(px, py); } g.stroke(); }
    for (let k = 0; k < 7; k++) { const a = rg() * TAU, d = rg() * 0.7, rr = 0.06 + rg() * 0.12; g.fillStyle = rg() < 0.6 ? 'rgba(172,176,118,0.6)' : 'rgba(200,150,70,0.5)'; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, rr, 0, TAU); g.fill(); }
  }));
  // tufts of longer grass, by season (and dry ones)
  const tuft = (cols, len) => g => { const n = 12 + ((rg() * 8) | 0); g.lineCap = 'round';
    for (let k = 0; k < n; k++) { const a = rg() * TAU, l = len * (0.5 + rg() * 0.5), c = cols[(rg() * cols.length) | 0], bend = (rg() - 0.5) * 0.5; g.strokeStyle = rgb(c, 0.8 + rg() * 0.4); g.lineWidth = 0.028;
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(Math.cos(a + bend) * l * 0.6, Math.sin(a + bend) * l * 0.6, Math.cos(a) * l, Math.sin(a) * l); g.stroke(); } };
  const TUFT = [[[118, 166, 66], [96, 140, 56]], [[96, 136, 52], [150, 150, 80]], [[150, 136, 72], [120, 112, 60]], [[140, 128, 98], [120, 110, 86]]];
  S.tuft = []; for (let s = 0; s < 4; s++) for (let v = 0; v < 3; v++) S.tuft.push(sprite(0.8, tuft(TUFT[s], 0.32)));
  S.dryTuft = []; for (let v = 0; v < 4; v++) S.dryTuft.push(sprite(0.9, tuft([[206, 182, 112], [184, 160, 98], [220, 200, 140]], 0.38)));
  // flowers: little clusters, each a few flowers of five petals and a heart
  const FL = [[[244, 244, 236], [236, 200, 60]], [[240, 210, 60], [210, 150, 40]], [[96, 130, 230], [240, 230, 160]], [[214, 52, 42], [40, 30, 30]], [[230, 150, 190], [240, 220, 120]], [[170, 110, 220], [240, 230, 150]]];
  S.flower = []; for (let t = 0; t < FL.length; t++) for (let v = 0; v < 2; v++) S.flower.push(sprite(0.7, g => {
    const n = 3 + ((rg() * 5) | 0), [pc, hc] = FL[t];
    for (let k = 0; k < n; k++) { const a = rg() * TAU, d = k ? 0.06 + rg() * 0.2 : 0, cx = Math.cos(a) * d, cy = Math.sin(a) * d, r = 0.035 + rg() * 0.02, tw = rg() * TAU;
      g.fillStyle = 'rgba(30,50,20,0.25)'; g.beginPath(); g.arc(cx + 0.012, cy + 0.015, r * 1.5, 0, TAU); g.fill();
      g.fillStyle = rgb(pc); for (let p = 0; p < 5; p++) { const pa = tw + p / 5 * TAU; g.beginPath(); g.arc(cx + Math.cos(pa) * r * 0.75, cy + Math.sin(pa) * r * 0.75, r * 0.62, 0, TAU); g.fill(); }
      g.fillStyle = rgb(hc); g.beginPath(); g.arc(cx, cy, r * 0.45, 0, TAU); g.fill(); }
  }));
  // reeds: a clump of long thin leaves leaning one way, brown heads on some in summer and autumn
  const REED = [[96, 140, 58], [86, 126, 50], [164, 144, 84], [150, 134, 100]];
  S.reed = []; for (let s = 0; s < 4; s++) for (let v = 0; v < 3; v++) S.reed.push(sprite(1.4, g => {
    const n = 10 + ((rg() * 8) | 0), lean = rg() * TAU; g.lineCap = 'round';
    for (let k = 0; k < n; k++) { const a = lean + (rg() - 0.5) * 1.4, l = 0.3 + rg() * 0.35, ox = (rg() - 0.5) * 0.12, oy = (rg() - 0.5) * 0.12; g.strokeStyle = rgb(REED[s], 0.75 + rg() * 0.45); g.lineWidth = 0.03;
      g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(a) * l, oy + Math.sin(a) * l); g.stroke();
      if ((s === 1 || s === 2) && rg() < 0.3) { g.strokeStyle = 'rgb(96,64,40)'; g.lineWidth = 0.06; g.beginPath(); g.moveTo(ox + Math.cos(a) * l * 0.8, oy + Math.sin(a) * l * 0.8); g.lineTo(ox + Math.cos(a) * l * 0.98, oy + Math.sin(a) * l * 0.98); g.stroke(); } }
  }));
  // ferns: fronds of small leaflets from a middle; brown in autumn
  const FERN = [[110, 158, 64], [76, 122, 50], [168, 112, 52], [120, 92, 60]];
  S.fern = []; for (let s = 0; s < 4; s++) for (let v = 0; v < 3; v++) S.fern.push(sprite(1.3, g => {
    const n = 4 + ((rg() * 4) | 0), a0 = rg() * TAU;
    for (let k = 0; k < n; k++) { const a = a0 + k / n * TAU + (rg() - 0.5) * 0.5, l = 0.38 + rg() * 0.2, c = FERN[s], ca = Math.cos(a), sa = Math.sin(a);
      g.strokeStyle = rgb(c, 0.7); g.lineWidth = 0.02; g.beginPath(); g.moveTo(0, 0); g.lineTo(ca * l, sa * l); g.stroke();
      for (let q = 1; q < 9; q++) { const t = q / 9, px = ca * l * t, py = sa * l * t, w = 0.09 * (1 - t * 0.8); g.fillStyle = rgb(c, 0.85 + 0.3 * (q & 1));
        for (const sd of [1, -1]) { g.beginPath(); g.ellipse(px - sa * w * 0.55 * sd, py + ca * w * 0.55 * sd, w * 0.55, 0.018, a + sd * 0.9, 0, TAU); g.fill(); } } }
  }));
  // bushes: a round mass of leafy lumps; in winter bare twigs; some flower in spring
  const BUSH = [[104, 150, 62], [66, 106, 46], [184, 104, 46], [0, 0, 0]];
  S.bush = []; for (let s = 0; s < 4; s++) for (let v = 0; v < 3; v++) S.bush.push(sprite(1.6, g => {
    if (s === 3) { g.strokeStyle = 'rgba(92,76,62,0.9)'; g.lineCap = 'round'; for (let k = 0; k < 9; k++) { const a = rg() * TAU, l = 0.3 + rg() * 0.3; g.lineWidth = 0.035; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.stroke(); } return; }
    let c = BUSH[s]; if (s === 2) c = [[184, 104, 46], [170, 60, 40], [196, 160, 60]][v];
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.arc(0.08, 0.1, 0.5, 0, TAU); g.fill();
    for (let k = 0; k < 9; k++) { const a = rg() * TAU, d = k ? 0.12 + rg() * 0.22 : 0, cx = Math.cos(a) * d, cy = Math.sin(a) * d, r = 0.16 + rg() * 0.1;
      const gr = g.createRadialGradient(cx - r * 0.4, cy - r * 0.4, r * 0.1, cx, cy, r); gr.addColorStop(0, rgb(c, 1.3)); gr.addColorStop(0.7, rgb(c)); gr.addColorStop(1, rgb(c, 0.6)); g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill(); }
    if (s === 0 && v === 2) for (let k = 0; k < 24; k++) { const a = rg() * TAU, d = rg() * 0.42; g.fillStyle = 'rgba(250,240,245,0.95)'; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, 0.025, 0, TAU); g.fill(); }
  }));
  // fallen leaves, a scatter of them (autumn)
  const LV = [[204, 112, 40], [220, 170, 56], [176, 70, 38], [160, 100, 46]];
  S.leaves = []; for (let v = 0; v < 4; v++) S.leaves.push(sprite(0.9, g => {
    for (let k = 0; k < 10; k++) { const a = rg() * TAU, d = rg() * 0.32, c = LV[(rg() * 4) | 0]; g.fillStyle = rgb(c, 0.85 + rg() * 0.3); g.beginPath(); g.ellipse(Math.cos(a) * d, Math.sin(a) * d, 0.05, 0.028, rg() * PI, 0, TAU); g.fill(); }
  }));
  // mushrooms: a few caps (autumn, in the woods)
  S.mushroom = []; for (let v = 0; v < 4; v++) S.mushroom.push(sprite(0.6, g => {
    const n = 1 + ((rg() * 3) | 0), red = v === 0;
    for (let k = 0; k < n; k++) { const a = rg() * TAU, d = k ? 0.08 + rg() * 0.1 : 0, cx = Math.cos(a) * d, cy = Math.sin(a) * d, r = 0.05 + rg() * 0.04, c = red ? [196, 50, 38] : [[150, 104, 66], [196, 170, 130], [120, 84, 56]][k % 3];
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.arc(cx + 0.015, cy + 0.02, r * 1.1, 0, TAU); g.fill();
      const gr = g.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r); gr.addColorStop(0, rgb(c, 1.25)); gr.addColorStop(1, rgb(c, 0.75)); g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
      if (red) { g.fillStyle = 'rgba(250,246,236,0.9)'; for (let q = 0; q < 5; q++) { const qa = rg() * TAU, qd = rg() * r * 0.7; g.beginPath(); g.arc(cx + Math.cos(qa) * qd, cy + Math.sin(qa) * qd, r * 0.13, 0, TAU); g.fill(); } } }
  }));
  // a shell or a bit of driftwood (beaches)
  S.shell = []; for (let v = 0; v < 3; v++) S.shell.push(sprite(0.3, g => { g.fillStyle = ['rgb(240,232,220)', 'rgb(226,200,176)', 'rgb(214,214,222)'][v]; g.beginPath(); g.ellipse(0, 0, 0.06, 0.045, rg() * PI, 0, TAU); g.fill(); g.strokeStyle = 'rgba(120,100,90,0.4)'; g.lineWidth = 0.008; g.stroke(); }));
  S.drift = []; for (let v = 0; v < 2; v++) S.drift.push(sprite(1.4, g => { g.rotate(rg() * PI); g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineCap = 'round'; g.lineWidth = 0.1; g.beginPath(); g.moveTo(-0.5, 0.04); g.lineTo(0.5, 0.06); g.stroke(); g.strokeStyle = 'rgb(176,164,148)'; g.lineWidth = 0.09; g.beginPath(); g.moveTo(-0.52, 0); g.lineTo(0.5, 0.02); g.moveTo(0.1, 0.01); g.lineTo(0.28, -0.14); g.stroke(); }));
}

// ----- trees seen from above -----
// A tree is drawn once for each kind, season and variant, at TREE_PX pixels a cell for a tree of radius 1 (drawn larger or smaller to
// each tree's size). Oaks: a crown of leafy lumps; birches: lighter, finer, yellow in autumn; pines: layered whorls of needles, the
// same all year (with a sprite of snow to lay over them when snow lies). In winter the broadleaves are bare branches.
const TREE_PX = 96, TREE_SZ = 2.5; // (the picture is TREE_SZ cells across for a tree of radius 1, so the crown's lumps have room)
const OAK_C = [[[96, 134, 58], [104, 140, 62], [88, 126, 56], [100, 132, 66]], [[58, 90, 42], [52, 84, 40], [64, 94, 46], [56, 88, 48]], [[184, 118, 44], [196, 152, 58], [160, 72, 38], [146, 118, 52]], null];
const BIRCH_C = [[[124, 156, 74], [130, 160, 80], [118, 150, 70], [126, 152, 76]], [[86, 120, 58], [92, 124, 60], [80, 114, 56], [88, 118, 62]], [[214, 178, 66], [200, 164, 56], [190, 150, 60], [220, 186, 84]], null];
function treeCanvas(draw) { const n = Math.ceil(TREE_SZ * TREE_PX), c = mk(n, n), g = c.getContext('2d'); g.translate(n / 2, n / 2); g.scale(TREE_PX, TREE_PX); draw(g); return c; }
function crown(g, col, lumps, lr, spread, rg, dots) {
  // lumps from the outside in, each lit on its upper left; then a scatter of lighter and darker leaves; the edge is the lumps' own
  const L = [];
  for (let k = 0; k < lumps; k++) { const a = rg() * TAU, d = Math.sqrt(rg()) * spread, r = lr * (0.75 + rg() * 0.5); L.push([Math.cos(a) * d, Math.sin(a) * d, r, d]); }
  L.sort((p, q) => q[3] - p[3]);
  // (a dark mass under the lumps first, so the gaps between them read as depth in the crown)
  g.fillStyle = rgb(col, 0.45); for (const [cx, cy, r] of L) { g.beginPath(); g.arc(cx * 0.9, cy * 0.9, r * 0.92, 0, TAU); g.fill(); }
  for (const [cx, cy, r] of L) {
    const gr = g.createRadialGradient(cx - r * 0.38, cy - r * 0.38, r * 0.08, cx, cy, r);
    gr.addColorStop(0, rgb(col, 1.18)); gr.addColorStop(0.5, rgb(col, 0.98)); gr.addColorStop(1, rgb(col, 0.6));
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
  }
  for (let k = 0; k < dots; k++) { const a = rg() * TAU, d = Math.sqrt(rg()) * (spread + lr * 0.6), r = 0.02 + rg() * 0.025, lt = rg() < 0.45; g.fillStyle = rgb(col, lt ? 1.16 : 0.72, 0.55); g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, TAU); g.fill(); }
}
function branches(g, col, n, len, w, rg) {
  g.lineCap = 'round'; g.strokeStyle = col;
  const limb = (x, y, a, l, wd, depth) => { const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
    if (depth < 3) for (let k = 0; k < 2; k++) limb(x2, y2, a + (k ? 1 : -1) * (0.3 + rg() * 0.5), l * (0.55 + rg() * 0.2), wd * 0.62, depth + 1); };
  for (let k = 0; k < n; k++) limb(0, 0, k / n * TAU + rg() * 0.6, len * (0.7 + rg() * 0.3), w, 0);
  g.fillStyle = col; g.beginPath(); g.arc(0, 0, w * 1.4, 0, TAU); g.fill();
}
function makeTrees() {
  const rg = mulberry32(4242);
  for (let kind = 0; kind < 3; kind++) { Tex.tree[kind] = []; for (let s = 0; s < 4; s++) { Tex.tree[kind][s] = []; for (let v = 0; v < 4; v++) {
    Tex.tree[kind][s][v] = treeCanvas(g => {
      if (kind === TREE.PINE) {
        // whorls of needles, the outer darker and the inner lighter, each a star of spikes; a darker tip at the middle
        // (the whorls' edges are soft and uneven: many short tufts of needles, not a clean star)
        const base = s === 3 ? [44, 70, 56] : s === 0 ? [56, 96, 62] : [46, 82, 56], spikes = 17 + v * 2;
        for (let w = 0; w < 6; w++) { const R = 1.02 - w * 0.165, k = 0.66 + w * 0.11, tw = rg() * TAU;
          g.fillStyle = rgb(base, k); g.beginPath();
          for (let p = 0; p <= spikes * 2; p++) { const a = tw + p / (spikes * 2) * TAU, rr = (p & 1 ? R * 0.8 : R) * (0.88 + rg() * 0.24); if (p) g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
          g.closePath(); g.fill();
          for (let p = 0; p < spikes * 3; p++) { const a = rg() * TAU, d = R * (0.35 + rg() * 0.6); g.fillStyle = rgb(base, k * (rg() < 0.5 ? 1.25 : 0.8), 0.6); g.beginPath(); g.ellipse(Math.cos(a) * d, Math.sin(a) * d, 0.05, 0.018, a, 0, TAU); g.fill(); } }
        g.fillStyle = rgb(base, 0.55); g.beginPath(); g.arc(0, 0, 0.07, 0, TAU); g.fill();
        return;
      }
      if (s === 3) { branches(g, kind === TREE.BIRCH ? 'rgba(200,196,188,0.85)' : 'rgba(96,82,68,0.88)', 5 + (v & 1), kind === TREE.BIRCH ? 0.6 : 0.7, kind === TREE.BIRCH ? 0.05 : 0.08, rg); return; }
      const C = kind === TREE.OAK ? OAK_C[s] : BIRCH_C[s], col = C[v % C.length];
      if (kind === TREE.OAK) crown(g, col, 26, 0.36, 0.62, rg, 260); else crown(g, col, 34, 0.26, 0.64, rg, 340);
    });
  } } }
  // blossom, laid over the crown of a fruit tree here and there in spring (drawTreeCrowns)
  for (let v = 0; v < 4; v++) Tex.blossom[v] = treeCanvas(g => { for (let k = 0; k < 150; k++) { const a = rg() * TAU, d = Math.sqrt(rg()) * 0.8; g.fillStyle = v & 1 ? 'rgba(246,226,234,0.85)' : 'rgba(250,246,240,0.85)'; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, 0.022, 0, TAU); g.fill(); } });
  // snow lying on a pine: white along the outer whorls
  for (let v = 0; v < 4; v++) Tex.treeSnow[v] = treeCanvas(g => { for (let k = 0; k < 70; k++) { const a = rg() * TAU, d = 0.25 + rg() * 0.75, r = 0.05 + rg() * 0.08; g.fillStyle = 'rgba(244,248,252,' + (0.6 + rg() * 0.35) + ')'; g.beginPath(); g.ellipse(Math.cos(a) * d, Math.sin(a) * d, r * 1.6, r, a, 0, TAU); g.fill(); } });
}

// make what the world needs to be shown: the tiles for this season and the next, the sprites and the trees (the other seasons' tiles
// are made as they come near: see Tex.prepare)
async function initTextures(season, onProg) {
  const todo = [];
  for (let m = 0; m < MAT_N; m++) { todo.push([m, season]); if (SEASONAL[m]) todo.push([m, (season + 1) % 4]); }
  for (let k = 0; k < todo.length; k++) { tileOf(todo[k][0], todo[k][1]); if ((k & 3) === 3) await onProg(0.82 + 0.1 * k / todo.length, 'Painting the ground'); }
  makeSprites(); makeTrees();
  Tex.ready = true;
}
// a few rows at a time, paint ahead of need (called from the frame with the time it can spare): first the next season's tiles, then
// the 64 pictures of this season's, then of the next's. Returns false when there is nothing left to do.
function texPrepare(season, ms) {
  const t0 = performance.now(), s = season, n = (season + 1) % 4;
  const want = () => {
    for (let m = 0; m < MAT_N; m++) if (SEASONAL[m] && !(Tex.tile[m] && Tex.tile[m][n])) return [m, n, 32];
    for (let m = 0; m < MAT_N; m++) { const ss = SEASONAL[m] ? s : 0; if (!tileOf(m, ss)[64]) return [m, ss, 64]; }
    for (let m = 0; m < MAT_N; m++) if (SEASONAL[m] && !tileOf(m, n)[64]) return [m, n, 64];
    return null;
  };
  while (performance.now() - t0 < ms) {
    let J = Tex.job;
    if (J) { const T = Tex.tile[J.m] && Tex.tile[J.m][J.s]; if ((J.res === 32 && T) || (J.res === 64 && T && T[64])) J = Tex.job = null; }
    if (!J) { const w = want(); if (!w) return false; J = Tex.job = tileJob(w[0], w[1], w[2]); }
    const out = tileRows(J, 4);
    if (out) { const T = Tex.tile[J.m] || (Tex.tile[J.m] = []); if (J.res === 32) T[J.s] = out; else if (T[J.s]) T[J.s][64] = out[64]; Tex.job = null; }
  }
  return true;
}
