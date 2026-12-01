'use strict';
// ---------- the world: one land, grown from a seed ----------
// The land is grown in stages (genWorld): its height, the sea round it, the lakes that fill its hollows and the rivers that drain it,
// how wet and how wooded each place is, and from all of those what covers the ground there (its material). Then the trees, boulders
// and fallen trunks are set out. Everything follows from the seed alone: the same seed grows the same world.

// What covers the ground: its material. They are numbered in the order they are laid when the ground is painted (terrain.js): each
// is laid over those before it, so where two meet it is the later one's ragged edge that lies over the earlier.
const MAT = { DEEP: 0, WATER: 1, SAND: 2, MUD: 3, DIRT: 4, DRY: 5, GRASS: 6, HEATH: 7, FOREST: 8, SCREE: 9, ROCK: 10, SNOW: 11 };
const MAT_N = 12;
const MAT_NAMES = ['Deep water', 'Shallow water', 'Sand', 'Marsh', 'Bare earth', 'Dry grass', 'Grass', 'Heath', 'Woodland', 'Scree', 'Rock', 'Snow'];
// what water a cell holds (world.water)
const WATER = { NONE: 0, SEA: 1, LAKE: 2, RIVER: 3 };
const WATER_NAMES = ['', 'Sea', 'Lake', 'River'];
// the kinds of tree (world.trees.kind)
const TREE = { OAK: 0, BIRCH: 1, PINE: 2 };

const world = {
  seed: 1,
  h: null,      // Float32: the height of the ground. Below 0 lies under the sea; the highest peaks come to about 1
  fill: null,   // Float32: the height with every hollow filled to its brim. Where it stands above h, a lake lies
  sea: null,    // Uint8: 1 for the sea (water below 0 that reaches the edge of the map)
  water: null,  // Uint8: WATER
  river: null,  // Float32 0..1: how much of a cell a river covers (it thins out over its banks)
  flow: null,   // Float32: how many cells of land drain through a cell
  seaD: null,   // Uint8: how far a cell is from the sea, in cells (255 for 255 or more)
  wetD: null,   // Float32: how far from any water (sea, lake or river)
  moist: null,  // Float32 0..1: how wet the ground is
  wood: null,   // Float32 0..1: how wooded
  slope: null,  // Float32: how steep (0 flat; mountain sides about 0.5 to 1, cliffs more)
  mat: null,    // Uint8: MAT
  block: null,  // Uint8: 1 where something stands that cannot be walked through (a tree's trunk, a boulder)
  trees: null,  // { n, x, y, r, kind, v, start }: start indexes them by square of TB cells (see treesIn)
  stones: null, // boulders and fallen trunks: { list, start }, indexed the same way (see stonesIn)
  snowF: null, snowK: null, // where lying snow comes first and last (see drawSnowGround)
  ready: false
};

// ----- reading the world -----
function inW(x, y) { return x >= 0 && y >= 0 && x < WS && y < WS; }
function cellOf(x, y) { return (y | 0) * WS + (x | 0); }
function matAt(x, y) { return inW(x, y) ? world.mat[cellOf(x, y)] : MAT.DEEP; }
function waterAt(x, y) { return inW(x, y) ? world.water[cellOf(x, y)] : WATER.SEA; }
// can something walk here? Not in deep water, nor through a trunk or a boulder. (Shallow water can be waded.)
function passable(x, y) { if (!inW(x, y)) return false; const i = cellOf(x, y); return world.mat[i] !== MAT.DEEP && !world.block[i]; }
// the height of the ground at a point, read smoothly between the cells
function heightAt(x, y) { return bilin(world.h, x, y); }
function bilin(A, x, y) {
  let ax = x - 0.5, ay = y - 0.5; if (ax < 0) ax = 0; else if (ax > WS - 1.001) ax = WS - 1.001; if (ay < 0) ay = 0; else if (ay > WS - 1.001) ay = WS - 1.001;
  const xi = ax | 0, yi = ay | 0, tx = ax - xi, ty = ay - yi, k = yi * WS + xi;
  return A[k] * (1 - tx) * (1 - ty) + A[k + 1] * tx * (1 - ty) + A[k + WS] * (1 - tx) * ty + A[k + WS + 1] * tx * ty;
}

// ----- what covers the ground -----
// The material at a place, from what the place is like there: its height h, how deep a lake stands over it (lk), how much of it a
// river covers (rv), how far it is from the sea (sd), how wet (m), wooded (wd) and steep (sl) it is, and two small noises (n1, n2,
// each -0.5..0.5) that fray every boundary, so that no line between two grounds is a contour. The ground painter asks this for points
// between the cells too (reading the fields smoothly), so the painted edges wander inside the cells.
function classify(h, lk, rv, sd, m, wd, sl, n1, n2) {
  if (h < 0 || lk > LAKE_D) { const dp = Math.max(-h, lk); return dp > 0.045 + n1 * 0.02 ? MAT.DEEP : MAT.WATER; }
  if (rv > 0.5) return MAT.WATER;
  // the shore: a strip of sand along the sea, wider where the land is low; mud or sand at the brims of lakes and on river bends
  if (sd < 3.5 + n2 * 5 && h < 0.03 + n1 * 0.02) return MAT.SAND;
  if (lk > 0.0016 || rv > 0.36) return n2 > -0.08 ? MAT.SAND : MAT.MUD;
  // high ground: snow on the peaks (bare rock where it is too steep to hold), rock and scree below them
  const snow = 0.74 + n1 * 0.07, rock = 0.6 + n2 * 0.07, scree = 0.49 + n1 * 0.06;
  if (h > snow) return sl > 1.5 + n2 ? MAT.ROCK : MAT.SNOW;
  if (sl > 1.05 + n2 * 0.4) return h > 0.08 ? MAT.ROCK : MAT.SCREE; // (cliffs)
  if (h > rock) return sl > 0.5 + n1 * 0.2 ? MAT.ROCK : MAT.SCREE;
  if (h > scree) return sl > 0.55 + n2 * 0.3 ? MAT.SCREE : wd > 0.62 + n1 * 0.1 ? MAT.FOREST : MAT.HEATH;
  // the lowland
  if (m > 0.91 + n2 * 0.08 && sl < 0.16 && h < 0.24) return MAT.MUD;
  if (wd > 0.55 + n1 * 0.1) return MAT.FOREST;
  if (h > 0.3 + n2 * 0.06 && m > 0.4) return MAT.HEATH;
  if (m < 0.27 + n1 * 0.08) return m < 0.13 + n2 * 0.06 ? MAT.DIRT : MAT.DRY;
  return MAT.GRASS;
}
// the two fraying noises, at a point
let _n1 = 0, _n2 = 0;
function fray(x, y, S) { _n1 = vnoise(x / 6.5, y / 6.5, S + 50) * 0.7 + vnoise(x / 2.1, y / 2.1, S + 52) * 0.3 - 0.5; _n2 = vnoise(x / 19, y / 19, S + 51) - 0.5; }
// the material at any point, cells or between them: what the ground painter uses (terrain.js)
function matAtPoint(x, y) {
  const W = world, S = W.seed; fray(x, y, S);
  return classify(bilin(W.h, x, y), bilin(W.fill, x, y) - bilin(W.h, x, y), bilin(W.river, x, y), bilinU8(W.seaD, x, y), bilin(W.moist, x, y), bilin(W.wood, x, y), bilin(W.slope, x, y), _n1, _n2);
}
function bilinU8(A, x, y) { return bilin(A, x, y); }

// ----- the height of the land -----
// ridged noise: sharp crests where smooth noise crosses its middle, each octave weighted by the last, so the ridges branch
function ridged(x, y, oct, s) {
  let a = 0, amp = 0.5, f = 1, n = 0, w = 1;
  for (let i = 0; i < oct; i++) { let v = 1 - Math.abs(vnoise(x * f, y * f, s + i * 31) * 2 - 1); v *= v; v *= w; w = clamp(v * 1.7, 0, 1); a += v * amp; n += amp; amp *= 0.5; f *= 2.03; }
  return a / n;
}
// The broad shape of the land (before the sea is set): a swell of noise read in bent ground, held down towards the edges of the map
function continent(x, y, S) {
  const bx = x + (vnoise(x / 190, y / 190, S + 3) - 0.5) * 90, by = y + (vnoise(x / 190 + 9, y / 190, S + 4) - 0.5) * 90;
  // (held down by a round bowl, itself bent by a slow noise so the coast is no circle, and hard down at the very edge of the map)
  const nx = x / WS - 0.5, ny = y / WS - 0.5, r = Math.sqrt(nx * nx + ny * ny) * 2 + (vnoise(x / 160, y / 160, S + 8) - 0.5) * 0.4, edge = Math.max(Math.abs(nx), Math.abs(ny)) * 2;
  return fbm(bx / 330, by / 330, 5, S + 1) - 0.95 * r * r - 1.5 * sstep(0.86, 1, edge);
}
// hills and mountains, added to the land above the coast (c: how far above the sea line the broad shape stands there)
function relief(x, y, c, S) {
  const inland = sstep(0, 0.09, c);
  const bx = x + (vnoise(x / 120, y / 120, S + 13) - 0.5) * 50, by = y + (vnoise(x / 120 + 5, y / 120, S + 14) - 0.5) * 50;
  const hills = (fbm(bx / 105, by / 105, 4, S + 5) - 0.47) * 0.17;
  // ranges: long belts where a slow noise is high, and in them ridged peaks
  const belt = sstep(0.52 - MOUNTAINS * 0.04, 0.66 - MOUNTAINS * 0.03, fbm(bx / 430 + 13, by / 430, 3, S + 6));
  const peaks = belt > 0 ? Math.pow(ridged(bx / 150, by / 150, 5, S + 7), 1.5) * belt : 0;
  return c * 0.85 + inland * (0.06 + hills + peaks * 1.05);
}

async function genWorld(seed, onProg) {
  const S = world.seed = seed | 0, N = WS2, W = world;
  world.ready = false;
  // 1. the broad shape, at half the resolution, and the sea line set so that LAND of the map is land
  const CW = WS >> 1, C = new Float32Array(CW * CW);
  for (let v = 0; v < CW; v++) { for (let u = 0; u < CW; u++) C[v * CW + u] = continent(u * 2 + 1, v * 2 + 1, S); if ((v & 63) === 63) await onProg(0.02 + 0.08 * v / CW, 'Raising the land'); }
  let lineV; { const s = Float32Array.from(C).sort(); lineV = s[Math.floor((1 - LAND) * s.length)]; }
  for (let i = 0; i < C.length; i++) C[i] -= lineV;
  // 2. hills and mountains on the land (at half resolution), then the whole at full resolution with a fine roughness over it
  const RL = new Float32Array(CW * CW);
  for (let v = 0; v < CW; v++) { for (let u = 0; u < CW; u++) { const c = C[v * CW + u]; RL[v * CW + u] = c > 0 ? relief(u * 2 + 1, v * 2 + 1, c, S) : c * 1.6; } if ((v & 63) === 63) await onProg(0.1 + 0.15 * v / CW, 'Raising the mountains'); }
  const H = W.h = new Float32Array(N);
  for (let y = 0; y < WS; y++) {
    const fv = clamp((y - 0.5) / 2, 0, CW - 1.001), v0 = fv | 0, ty = fv - v0;
    for (let x = 0; x < WS; x++) {
      const fu = clamp((x - 0.5) / 2, 0, CW - 1.001), u0 = fu | 0, tx = fu - u0, k = v0 * CW + u0;
      const e = RL[k] * (1 - tx) * (1 - ty) + RL[k + 1] * tx * (1 - ty) + RL[k + CW] * (1 - tx) * ty + RL[k + CW + 1] * tx * ty;
      H[y * WS + x] = e + (vnoise(x / 9, y / 9, S + 9) - 0.5) * 0.014 * (e > 0 ? 1 : 0.3) + (vnoise(x / 3.2, y / 3.2, S + 10) - 0.5) * 0.004;
    }
    if ((y & 127) === 127) await onProg(0.25 + 0.05 * y / WS, 'Raising the mountains');
  }
  // the land's heights are spread the same way whatever the seed: over half of it lowland, a fifth hills, a few hundredths mountain
  // and the highest hundredth above the snow line. (Each land cell's height is set by how much of the land lies lower: so the order
  // of heights, and with it every hollow and ridge, is kept.)
  { let mx = 0; for (let i = 0; i < N; i++) if (H[i] > mx) mx = H[i];
    const NB = 4096, hist = new Uint32Array(NB); let n = 0; for (let i = 0; i < N; i++) if (H[i] > 0) { hist[Math.min(NB - 1, (H[i] / mx * NB) | 0)]++; n++; }
    const cdf = new Float32Array(NB + 1); for (let b = 0, s = 0; b < NB; b++) { cdf[b] = s / n; s += hist[b]; } cdf[NB] = 1;
    const P = [0, 0.55, 0.8, 0.92, 0.97, 0.99, 1], Hh = [0, 0.14, 0.28, 0.44, 0.6, 0.76, 1];
    for (let i = 0; i < N; i++) { if (H[i] <= 0) continue; const f = H[i] / mx * NB, b = Math.min(NB - 1, f | 0), p = cdf[b] + (cdf[b + 1] - cdf[b]) * (f - b);
      let k = 1; while (k < P.length - 1 && p > P[k]) k++; H[i] = Math.max(1e-4, Hh[k - 1] + (Hh[k] - Hh[k - 1]) * (p - P[k - 1]) / (P[k] - P[k - 1])); } }
  // 3. the sea: the water below 0 that reaches the edge of the map (water below 0 that does not is a lake bed, and fills as one)
  const SEA = W.sea = new Uint8Array(N);
  { const st = new Int32Array(N); let sp = 0;
    for (let k = 0; k < WS; k++) for (const i of [k, (WS - 1) * WS + k, k * WS, k * WS + WS - 1]) if (H[i] < 0 && !SEA[i]) { SEA[i] = 1; st[sp++] = i; }
    while (sp) { const i = st[--sp], x = i % WS, y = (i / WS) | 0;
      if (x > 0 && !SEA[i - 1] && H[i - 1] < 0) { SEA[i - 1] = 1; st[sp++] = i - 1; } if (x < WS - 1 && !SEA[i + 1] && H[i + 1] < 0) { SEA[i + 1] = 1; st[sp++] = i + 1; }
      if (y > 0 && !SEA[i - WS] && H[i - WS] < 0) { SEA[i - WS] = 1; st[sp++] = i - WS; } if (y < WS - 1 && !SEA[i + WS] && H[i + WS] < 0) { SEA[i + WS] = 1; st[sp++] = i + WS; } } }
  await onProg(0.31, 'Filling the lakes');
  // 4. lakes and rivers. Every hollow is filled to the brim it would spill over (a priority flood, from the sea up): FILL. Then
  // each cell drains to its lowest neighbour on the filled land (a lake's floor drains across it to where it spills), and the land
  // drained through each cell is added up, from the heights down to the sea: where enough has gathered, a river runs.
  // (The flood works in whole steps of height, a hundred-thousandth each: the cells waiting at each step are kept in a list of their
  // own, and the steps are taken lowest first. A cell reached from a lower one is raised at least a step above it, so that water
  // always has somewhere lower to run, across the flat floor of a lake too. Only the sea's coast is begun from: the open sea itself
  // needs nothing.)
  const F = W.fill = Float32Array.from(H), order = new Int32Array(N); let on = 0;
  { const QH = 1e5; let lo = 0, hi = 0; for (let i = 0; i < N; i++) { if (H[i] < lo) lo = H[i]; if (H[i] > hi) hi = H[i]; }
    const LV = Math.ceil((hi - lo) * QH) + 60000, head = new Int32Array(LV + 1).fill(-1), nxt = new Int32Array(N), seen = new Uint8Array(N);
    const lev = i => Math.round((H[i] - lo) * QH), push = (i, l) => { if (l > LV) l = LV; nxt[i] = head[l]; head[l] = i; F[i] = lo + l / QH; };
    for (let i = 0; i < N; i++) {
      if (SEA[i]) { seen[i] = 1; const x = i % WS, y = (i / WS) | 0; if ((x > 0 && !SEA[i - 1]) || (x < WS - 1 && !SEA[i + 1]) || (y > 0 && !SEA[i - WS]) || (y < WS - 1 && !SEA[i + WS])) push(i, lev(i)); }
      else { const x = i % WS, y = (i / WS) | 0; if (x === 0 || y === 0 || x === WS - 1 || y === WS - 1) { seen[i] = 1; push(i, lev(i)); } }
    }
    for (let cur = 0; cur <= LV; cur++) {
      for (let c = head[cur]; c >= 0; c = head[cur]) {
        head[cur] = nxt[c]; order[on++] = c; const x = c % WS, y = (c / WS) | 0;
        for (let d = 0; d < 8; d++) { const nx = x + DX8[d], ny = y + DY8[d]; if (nx < 0 || ny < 0 || nx >= WS || ny >= WS) continue; const n = ny * WS + nx; if (seen[n]) continue; seen[n] = 1; push(n, Math.max(lev(n), cur + 1)); }
      }
    } }
  const flow = W.flow = new Float32Array(N), recv = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (SEA[i]) continue; const x = i % WS, y = (i / WS) | 0; let best = -1, bd = 0;
    for (let d = 0; d < 8; d++) { const nx = x + DX8[d], ny = y + DY8[d]; if (nx < 0 || ny < 0 || nx >= WS || ny >= WS) continue; const n = ny * WS + nx, dr = (F[i] - F[n]) / (d < 4 ? 1 : 1.4142); if (dr > bd) { bd = dr; best = n; } }
    recv[i] = best; flow[i] = 1;
  }
  for (let k = on - 1; k >= 0; k--) { const c = order[k], r = recv[c]; if (r >= 0) flow[r] += flow[c]; }
  await onProg(0.45, 'Running the rivers');
  // the rivers: a cell with RIVER_T cells of land above it carries one, wider the more land it drains. Each is laid as a round of its
  // width about the cell (so the river is soft at its banks), and its bed is cut a little into the land.
  const RV = W.river = new Float32Array(N), WA = W.water = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (SEA[i] || flow[i] < RIVER_T || F[i] - H[i] > LAKE_D) continue;
    const w = Math.min(6.5, 1.2 + 1.1 * Math.sqrt(flow[i] / RIVER_T - 1)), rr = w / 2, R = Math.ceil(rr + 1), x = i % WS, y = (i / WS) | 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= WS || ny >= WS) continue; const v = clamp(rr + 0.5 - Math.sqrt(dx * dx + dy * dy), 0, 1), n = ny * WS + nx; if (v > RV[n]) RV[n] = v; }
  }
  for (let i = 0; i < N; i++) {
    if (SEA[i]) WA[i] = WATER.SEA; else if (F[i] - H[i] > LAKE_D) WA[i] = WATER.LAKE; else if (RV[i] > 0.5) WA[i] = WATER.RIVER;
    if (RV[i] > 0 && !SEA[i]) H[i] -= 0.012 * RV[i];
  }
  await onProg(0.5, 'Wetting the land');
  // 5. how far each cell is from the sea, and from any water (two sweeps over the map, the near neighbours each way)
  const SD = W.seaD = new Uint8Array(N), DW = W.wetD = new Float32Array(N);
  { const D = new Float32Array(N); for (let i = 0; i < N; i++) D[i] = SEA[i] ? 0 : 1e6; chamfer(D); for (let i = 0; i < N; i++) SD[i] = Math.min(255, D[i]);
    for (let i = 0; i < N; i++) DW[i] = WA[i] ? 0 : 1e6; chamfer(DW); }
  // 6. how wet and how wooded the ground is, and how steep
  const MO = W.moist = new Float32Array(N), WD = W.wood = new Float32Array(N), SL = W.slope = new Float32Array(N);
  // (the slow noises of wetness and woodedness are read at half the resolution, and between those points smoothly)
  const NM = new Float32Array(CW * CW), NW = new Float32Array(CW * CW);
  for (let v = 0; v < CW; v++) for (let u = 0; u < CW; u++) { const x = u * 2 + 1, y = v * 2 + 1; NM[v * CW + u] = fbm(x / 230, y / 230, 3, S + 30); NW[v * CW + u] = fbm(x / 130, y / 130, 4, S + 40); }
  for (let y = 0; y < WS; y++) {
    const fv = clamp((y - 0.5) / 2, 0, CW - 1.001), v0 = fv | 0, ty = fv - v0;
    for (let x = 0; x < WS; x++) {
      const i = y * WS + x, h = H[i], d = DW[i], fu = clamp((x - 0.5) / 2, 0, CW - 1.001), u0 = fu | 0, tx = fu - u0, k = v0 * CW + u0;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const nm = NM[k] * w00 + NM[k + 1] * w10 + NM[k + CW] * w01 + NM[k + CW + 1] * w11, nw = NW[k] * w00 + NW[k + 1] * w10 + NW[k + CW] * w01 + NW[k + CW + 1] * w11;
      const m = 0.3 + (nm - 0.5) * 1.25 + 0.42 * Math.exp(-d / 14) + 0.2 * Math.exp(-d / 60) - 0.3 * Math.max(0, h - 0.35);
      MO[i] = clamp(m, 0, 1);
      WD[i] = clamp((nw - 0.5) * 3.4 + 0.5 + (MO[i] - 0.45) * 1.1 - sstep(0.5, 0.7, h) * 1.2 + (TREES - 1) * 0.3, 0, 1);
      const gx = (H[x < WS - 1 ? i + 1 : i] - H[x > 0 ? i - 1 : i]) * 0.5, gy = (H[y < WS - 1 ? i + WS : i] - H[y > 0 ? i - WS : i]) * 0.5;
      SL[i] = Math.sqrt(gx * gx + gy * gy) * 46;
    }
    if ((y & 127) === 127) await onProg(0.5 + 0.12 * y / WS, 'Wetting the land');
  }
  // 7. what covers the ground in each cell
  const MT = W.mat = new Uint8Array(N);
  for (let y = 0; y < WS; y++) {
    for (let x = 0; x < WS; x++) { const i = y * WS + x; fray(x + 0.5, y + 0.5, S); MT[i] = classify(H[i], F[i] - H[i], RV[i], SD[i], MO[i], WD[i], SL[i], _n1, _n2); }
    if ((y & 127) === 127) await onProg(0.62 + 0.1 * y / WS, 'Laying the ground');
  }
  // 8. trees, boulders and fallen trunks
  W.block = new Uint8Array(N);
  plantTrees(S); setStones(S);
  await onProg(0.8, 'Planting the woods');
  // (9. where lying snow comes first and where last is worked out after the world is shown, a little at a time: see snowMarks)
  world.ready = true;
}
// distances over the map, in cells (a chamfer sweep: down and right, then up and left, each cell taking the nearest of its
// neighbours' distances plus the step to them)
function chamfer(D) {
  const Q = 1.4142;
  for (let y = 0; y < WS; y++) for (let x = 0; x < WS; x++) { const i = y * WS + x; let d = D[i];
    if (x > 0 && D[i - 1] + 1 < d) d = D[i - 1] + 1; if (y > 0) { if (D[i - WS] + 1 < d) d = D[i - WS] + 1; if (x > 0 && D[i - WS - 1] + Q < d) d = D[i - WS - 1] + Q; if (x < WS - 1 && D[i - WS + 1] + Q < d) d = D[i - WS + 1] + Q; } D[i] = d; }
  for (let y = WS - 1; y >= 0; y--) for (let x = WS - 1; x >= 0; x--) { const i = y * WS + x; let d = D[i];
    if (x < WS - 1 && D[i + 1] + 1 < d) d = D[i + 1] + 1; if (y < WS - 1) { if (D[i + WS] + 1 < d) d = D[i + WS] + 1; if (x < WS - 1 && D[i + WS + 1] + Q < d) d = D[i + WS + 1] + Q; if (x > 0 && D[i + WS - 1] + Q < d) d = D[i + WS - 1] + Q; } D[i] = d; }
}

// ----- trees -----
// On a jittered grid TREE_G cells apart, a tree stands with a chance that follows the ground: nearly always in woodland, now and
// then in the open (more of them near the edge of a wood), never on water, sand, rock or snow. Pines on high ground and here and there
// among the broadleaves, birches where it is wet, oaks (and their like) elsewhere. A tree's trunk blocks its cell.
// They are kept in flat arrays, ordered by square of TB cells, so that those in view are found at once (treesIn).
const TREE_G = 2.3, TB = 16, TBN = WS / TB;
function plantTrees(S) {
  const W = world, xs = [], ys = [], rs = [], ks = [], vs = [], n = Math.floor(WS / TREE_G);
  for (let gy = 0; gy < n; gy++) for (let gx = 0; gx < n; gx++) {
    const x = (gx + 0.05 + 0.9 * hashI(gx, gy, S + 201)) * TREE_G, y = (gy + 0.05 + 0.9 * hashI(gx, gy, S + 202)) * TREE_G, i = cellOf(x, y), m = W.mat[i];
    let p = 0;
    if (m === MAT.FOREST) p = 0.5 + 0.38 * vnoise(x / 11, y / 11, S + 208); else if (m === MAT.GRASS) p = 0.025 + 0.45 * sstep(0.3, 0.55, W.wood[i]); else if (m === MAT.HEATH) p = 0.03 + 0.3 * sstep(0.4, 0.62, W.wood[i]);
    else if (m === MAT.DRY) p = 0.008; else if (m === MAT.MUD) p = 0.05;
    p *= TREES; if (W.river[i] > 0.05 || hashI(gx, gy, S + 203) >= p) continue;
    const h = W.h[i], q = hashI(gx, gy, S + 204);
    const kind = h > 0.36 + (vnoise(x / 40, y / 40, S + 206) - 0.5) * 0.16 || (q < 0.12 && W.moist[i] < 0.6) ? TREE.PINE : W.moist[i] > 0.62 && q > 0.7 ? TREE.BIRCH : TREE.OAK;
    const s = hashI(gx, gy, S + 205), r = kind === TREE.PINE ? 1.05 + 0.75 * s : kind === TREE.BIRCH ? 1.15 + 0.7 * s : 1.45 + 1.25 * s;
    xs.push(x); ys.push(y); rs.push(m === MAT.FOREST ? r : r * 1.12); ks.push(kind); vs.push((hashI(gx, gy, S + 207) * 4) | 0);
    W.block[i] = 1;
  }
  const T = W.trees = indexed(xs, ys, { r: rs, kind: ks, v: vs }, Float32Array, { kind: Uint8Array, v: Uint8Array });
  return T;
}
// lay things out in flat arrays ordered by square of TB cells, with start[b] the first of square b (and start[b + 1] the end)
function indexed(xs, ys, extra, Arr, types) {
  const n = xs.length, cnt = new Int32Array(TBN * TBN + 1), sq = new Int32Array(n);
  for (let k = 0; k < n; k++) { sq[k] = ((ys[k] / TB) | 0) * TBN + ((xs[k] / TB) | 0); cnt[sq[k] + 1]++; }
  for (let b = 0; b < TBN * TBN; b++) cnt[b + 1] += cnt[b];
  const start = Int32Array.from(cnt), at = Int32Array.from(cnt), out = { n, x: new Arr(n), y: new Arr(n), start };
  for (const key in extra) out[key] = new ((types && types[key]) || Arr)(n);
  for (let k = 0; k < n; k++) { const j = at[sq[k]]++; out.x[j] = xs[k]; out.y[j] = ys[k]; for (const key in extra) out[key][j] = extra[key][k]; }
  return out;
}
// call f(index) for each thing of the indexed set T whose square lies in the rectangle x0..x1, y0..y1 (cells)
function eachIn(T, x0, y0, x1, y1, f) {
  const b0 = clamp(Math.floor(x0 / TB), 0, TBN - 1), b1 = clamp(Math.floor(x1 / TB), 0, TBN - 1), c0 = clamp(Math.floor(y0 / TB), 0, TBN - 1), c1 = clamp(Math.floor(y1 / TB), 0, TBN - 1);
  for (let by = c0; by <= c1; by++) for (let bx = b0; bx <= b1; bx++) { const b = by * TBN + bx; for (let k = T.start[b], e = T.start[b + 1]; k < e; k++) f(k); }
}

// ----- boulders and fallen trunks -----
// Boulders lie thickest on scree and below the crags, now and then out on the grass and heath, a few on the beaches. Fallen trunks
// lie in the woods. Both are painted into the ground (terrain.js); a boulder of any size blocks the cell under its middle.
// kind: 0 a boulder (r: its radius), 1 a fallen trunk (r: its length, a: which way it lies, w: how thick)
function setStones(S) {
  const W = world, xs = [], ys = [], rs = [], ks = [], as = [], ws = [], vs = [], G = 5, n = Math.floor(WS / G);
  for (let gy = 0; gy < n; gy++) for (let gx = 0; gx < n; gx++) {
    const x = (gx + 0.1 + 0.8 * hashI(gx, gy, S + 301)) * G, y = (gy + 0.1 + 0.8 * hashI(gx, gy, S + 302)) * G, i = cellOf(x, y), m = W.mat[i], q = hashI(gx, gy, S + 303);
    if (W.water[i] || W.block[i]) continue;
    if (m === MAT.FOREST && q < 0.16) { xs.push(x); ys.push(y); ks.push(1); rs.push(2 + 3.2 * hashI(gx, gy, S + 304)); as.push(hashI(gx, gy, S + 305) * PI); ws.push(0.32 + 0.3 * hashI(gx, gy, S + 306)); vs.push((hashI(gx, gy, S + 307) * 4) | 0); continue; }
    const p = m === MAT.SCREE ? 0.5 : m === MAT.ROCK ? 0.22 : m === MAT.HEATH ? 0.1 : m === MAT.GRASS ? 0.03 + 0.2 * sstep(0.32, 0.5, W.h[i]) : m === MAT.DRY || m === MAT.DIRT ? 0.07 : m === MAT.SAND ? 0.025 : m === MAT.FOREST ? 0.04 : 0;
    if (q >= p) continue;
    const r = 0.3 + 0.9 * Math.pow(hashI(gx, gy, S + 304), 2.2);
    xs.push(x); ys.push(y); ks.push(0); rs.push(r); as.push(hashI(gx, gy, S + 305) * TAU); ws.push(0); vs.push((hashI(gx, gy, S + 307) * 8) | 0);
    if (r > 0.45) W.block[i] = 1;
  }
  W.stones = indexed(xs, ys, { r: rs, kind: ks, a: as, w: ws, v: vs }, Float32Array, { kind: Uint8Array, v: Uint8Array });
}

// ----- lying snow -----
// Where snow lies first and where last: each cell has a mark, and snow lies wherever the mark is under the depth of snow there is
// (snowAt). The marks run in broad drifts, made of three waves of noise turned off the grid and read in bent ground, rounded off,
// and stretched over the range the depth runs. High ground has lower marks (snow comes there first and goes last). None on water.
// (It runs in the background once the world is shown, some rows at a time, since nothing needs it before the first snow; until it is
// done, snow does not lie. world.snowF is set only when it is complete.)
async function snowMarks(S) {
  const W = world, F = new Float32Array(WS2), B = new Float32Array(WS2), K = new Float32Array(WS2);
  const c1 = Math.cos(0.52), s1 = Math.sin(0.52), c2 = Math.cos(1.31), s2 = Math.sin(1.31), c3 = Math.cos(2.17), s3 = Math.sin(2.17);
  for (let y = 0, i = 0; y < WS; y++) {
    for (let x = 0; x < WS; x++, i++) {
      const wx = x + 22 * (vnoise(x / 47, y / 47, S + 74) - 0.5), wy = y + 22 * (vnoise(x / 47, y / 47, S + 75) - 0.5);
      F[i] = 0.56 * vnoise((wx * c1 - wy * s1) / 36, (wx * s1 + wy * c1) / 36, S + 71) + 0.3 * vnoise((wx * c2 - wy * s2) / 17, (wx * s2 + wy * c2) / 17, S + 72) + 0.14 * vnoise((wx * c3 - wy * s3) / 8.5, (wx * s3 + wy * c3) / 8.5, S + 73) - W.h[i] * 0.5;
    }
    if ((y & 31) === 31) await new Promise(r => setTimeout(r, 0));
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < WS; y++) { const o = y * WS; for (let x = 0; x < WS; x++) { const a = x > 1 ? x - 2 : 0, b = x < WS - 2 ? x + 2 : WS - 1; let s = 0; for (let k = a; k <= b; k++) s += F[o + k]; B[o + x] = s / (b - a + 1); } }
    for (let x = 0; x < WS; x++) for (let y = 0; y < WS; y++) { const a = y > 1 ? y - 2 : 0, b = y < WS - 2 ? y + 2 : WS - 1; let s = 0; for (let k = a; k <= b; k++) s += B[k * WS + x]; F[y * WS + x] = s / (b - a + 1); }
  }
  let lo = 1e9, hi = -1e9; for (let i = 0; i < WS2; i++) if (!W.water[i]) { if (F[i] < lo) lo = F[i]; if (F[i] > hi) hi = F[i]; }
  const k = 0.62 / Math.max(0.05, hi - lo);
  for (let i = 0; i < WS2; i++) F[i] = W.water[i] ? 9 : 0.19 + (F[i] - lo) * k;
  for (let y = 0, i = 0; y < WS; y++) for (let x = 0; x < WS; x++, i++) {
    const gx = (F[x < WS - 1 ? i + 1 : i] - F[x > 0 ? i - 1 : i]) * 0.5, gy = (F[y < WS - 1 ? i + WS : i] - F[y > 0 ? i - WS : i]) * 0.5;
    K[i] = 1 / clamp(Math.sqrt(gx * gx + gy * gy) * SNOW_EDGE, 0.008, 0.1);
  }
  if (W.seed === S) { W.snowK = K; W.snowF = F; }
}
// how much snow lies at a place, from none (0) to a full cover (1), for the depth of snow there is now (env.snowCover)
function snowAt(x, y) {
  const c = env.snowCover; if (!(c > SNOW_SHOWS) || !world.snowF || !inW(x, y)) return 0;
  const i = cellOf(x, y), a = (0.12 + 0.76 * c - world.snowF[i]) * world.snowK[i]; return a <= 0 ? 0 : a >= 1 ? 1 : a;
}
