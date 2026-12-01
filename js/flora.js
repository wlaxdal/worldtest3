'use strict';
// ---------- trees ----------
// The trees stand over the ground, so they are drawn each frame rather than laid into it: they sway in the wind, their shadows swing
// round with the sun, and as one season gives way to the next each tree turns in its own time (some early, some late), so that a wood
// changes colour over days and not all at once. Shadows are drawn first, with the ground (drawTreeShade), and the crowns after
// anything that walks on the land (drawTreeCrowns): a creature under the trees is under their leaves.
const _tv3 = { list: [] };
// the trees in view (with a margin for the widest crowns and shadows), found once a frame
function treesInView() {
  const T = world.trees, v = R.view, L = _tv3.list; L.length = 0; if (!T) return L;
  eachIn(T, v.x0 - 5, v.y0 - 5, v.x1 + 5, v.y1 + 5, k => { const x = T.x[k], y = T.y[k], r = T.r[k] * 1.4 + 1.5; if (x + r > v.x0 && x - r < v.x1 && y + r > v.y0 && y - r < v.y1) L.push(k); });
  return L;
}
function drawTreeShade(ctx) {
  const T = world.trees, L = _tv3.list, lt = env.light; if (!L.length || lt < 0.04) return;
  // the shade leans away from the sun: west in the morning, east in the evening, and always a little to the south
  const len = env.sun.len, ox = -env.sun.x * len * 0.75, oy = 0.35 + 0.25 * len, sp = R.spr.dark;
  ctx.globalAlpha = 0.42 * lt * (1 - 0.65 * env.cloud);
  for (const k of L) { const r = T.r[k] * (T.kind[k] === TREE.PINE ? 0.95 : 1.05), x = T.x[k] + ox * r, y = T.y[k] + oy * r; ctx.drawImage(sp, x - r * 1.1, y - r * 1.1, r * 2.2, r * 2.2); }
  ctx.globalAlpha = 1;
}
// The broadleaves' year, on the seasons' scale (0 the start of spring .. 4 the end of winter): bare until their buds break early in
// spring, deepening to summer's green at the end of spring, turning from late summer into autumn, and bare again as the leaves drop
// at the end of autumn. Each change runs over a span, and each tree makes it at its own point in the span (h, 0..1).
const TREE_YEAR = [[0.08, 0.42, 3, 0], [0.7, 1.05, 0, 1], [1.72, 2.3, 1, 2], [2.62, 3.02, 2, 3]];
function treeLook(yf, h) {
  let s = 3;
  for (const [a, b, from, to] of TREE_YEAR) { if (yf >= b) { s = to; continue; } if (yf >= a) s = h < (yf - a) / (b - a) ? to : from; break; }
  return s;
}
function drawTreeCrowns(ctx) {
  const T = world.trees, L = _tv3.list; if (!L.length) return;
  const t = G.time, ws = env.wind.s, wa = env.wind.a, wx = Math.cos(wa), wy = Math.sin(wa), yf = env.season + env.seasonF, s0 = env.season, S = world.seed;
  const snow = env.snowCover > SNOW_SHOWS ? Math.min(1, env.snowCover * 1.6) : 0, bl = s0 === 0 ? sstep(0.25, 0.35, env.seasonF) * (1 - sstep(0.5, 0.7, env.seasonF)) : 0;
  for (const k of L) {
    const kind = T.kind[k], v = T.v[k], r = T.r[k], h = hashI(k, 7, S + 211);
    // (pines keep their needles; their colour follows the season plainly)
    const s = kind === TREE.PINE ? s0 : treeLook(yf, h), img = Tex.tree[kind][s][v], sz = TREE_SZ * r;
    // the sway: slow and broad, with the gusts in it, more for the taller and the leafier
    const sw = (0.012 + 0.05 * ws) * r * (Math.sin(t * (0.9 + h * 0.5) + h * 40) * 0.7 + Math.sin(t * 2.3 + h * 17) * 0.3) * (s === 3 && kind !== TREE.PINE ? 0.5 : 1);
    const x = T.x[k] + wx * sw, y = T.y[k] + wy * sw;
    ctx.drawImage(img, x - sz / 2, y - sz / 2, sz, sz);
    // (one oak in twelve is a fruit tree, in blossom for a while in the middle of spring)
    if (bl > 0 && kind === TREE.OAK && s === 0 && h > 0.92) { ctx.globalAlpha = bl; ctx.drawImage(Tex.blossom[v], x - sz / 2, y - sz / 2, sz, sz); ctx.globalAlpha = 1; }
    if (snow > 0 && (kind === TREE.PINE || s === 3)) { ctx.globalAlpha = kind === TREE.PINE ? snow : snow * 0.45; ctx.drawImage(Tex.treeSnow[v], x - sz / 2, y - sz / 2, sz, sz); ctx.globalAlpha = 1; }
  }
}
