'use strict';
// ---------- laying the ground ----------
// The ground is drawn from pieces PC cells square, each laid once into a picture of its own and kept. A piece is laid at one of three
// scales (TIERS: 16, 32 or 64 pixels a cell), the one that suits the camera's zoom, and from the same recipe at each.
// Laying a piece (compose), all of it the graphics card's work but the first and third steps, which are small:
//  1. what covers the ground is read on a fine grid over the piece (MR points a cell, matAtPoint in world.js): so the edges between
//     grounds wander inside the cells.
//  2. the materials present are laid one over another, lowest first (MAT's order), each from its tile (textures.js) through a mask
//     of where that material or any later one lies. So no gap opens between two grounds, and each one's soft ragged edge lies over
//     the one before. In the living ground, as one season gives way to the next, the next season's tile is laid over its own.
//  3. the light and shade of the land (lit from the upper left, steeper is stronger), the depth of the water, and a slow drift of
//     colour over everything, from a small picture two points a cell, laid over in 'soft-light'.
//  4. the things that lie about: boulders and fallen trunks (world.stones), and on a grid half a cell apart, tufts, flowers, pebbles,
//     ferns, reeds, bushes, leaves, mushrooms and shells, by the ground and the season.
// A piece takes a few milliseconds to lay, so the page does it itself, a few each frame (tick), the nearest the middle of the screen
// first. Until a piece is laid at the scale wanted, the same piece at another scale stands in for it, or failing that the picture of
// the whole world at a pixel a cell (the overview, which is also the map).
const PC = 8, PN = WS / PC, MRG = 2;
const CANOPY = [[82, 116, 52], [52, 80, 40], [160, 106, 44], [78, 72, 60]]; // woodland seen from above, by season (for the overview)
const TRN = {
  maps: new Map(), queue: new Map(), view: null, pxKept: 0, BUDGET: 28e6,
  pats: new Map(), mk: {}, tmp: {}, sk: -1, ov: null, ovCtx: null, ovSk: -1, ovJob: null, kb: null, ready: false,
  key(px, py, P) { return (P * 1024 + py) * 1024 + px; },
  async init(onProg) {
    this.kb = new Uint8Array(64 * 64 * 4);
    this.ov = mk(WS, WS); this.ovCtx = this.ov.getContext('2d');
    this.sk = seasonKey(); this.buildOverview(true);
    await onProg(0.96, 'Laying the ground');
    this.ready = true;
  },
  // the pattern of material m's tile at scale P, for season s (the tile's own origin set at a piece's corner, past its margin)
  pattern(m, s, P) {
    if (!SEASONAL[m]) s = 0;
    const k = (m * 4 + s) * 128 + P; let p = this.pats.get(k);
    if (!p) { p = this.ctx0().createPattern(tileOf(m, s)[P], 'repeat'); p.setTransform(new DOMMatrix([1, 0, 0, 1, MRG, MRG])); this.pats.set(k, p); }
    return p;
  },
  ctx0() { return this._c0 || (this._c0 = mk(2, 2).getContext('2d')); },
  // a working canvas of n pixels square (one for each size)
  temp(n) { let t = this.tmp[n]; if (!t) { const c = mk(n, n); t = this.tmp[n] = { c, g: c.getContext('2d') }; } return t; },
  maskOf(mw) { let t = this.mk[mw]; if (!t) { const c = mk(mw, mw), g = c.getContext('2d'), img = g.createImageData(mw, mw); for (let i = 0; i < img.data.length; i += 4) img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; t = this.mk[mw] = { c, g, img }; } return t; },
  compose(px, py, P) {
    const W = world, S = W.seed, n = PC * P + 2 * MRG, x0 = px * PC, y0 = py * PC, cv = mk(n, n), g = cv.getContext('2d');
    const ss = seasonState();
    // 1. what covers the ground, MR points a cell over the piece and a cell round it
    const MR = P >= 64 ? 6 : 4, mw = (PC + 2) * MR, K = this.kb; let present = 0;
    for (let j = 0; j < mw; j++) { const y = y0 - 1 + (j + 0.5) / MR; for (let i = 0; i < mw; i++) { const m = matAtPoint(x0 - 1 + (i + 0.5) / MR, y); K[j * mw + i] = m; present |= 1 << m; } }
    // 2. the materials, lowest first
    const M = this.maskOf(mw), md = M.img.data, T = this.temp(n); let first = true;
    for (let m = 0; m < MAT_N; m++) {
      if (!(present & (1 << m))) continue;
      const pa = this.pattern(m, ss.s, P), pb = SEASONAL[m] && ss.f > 0 ? this.pattern(m, ss.n, P) : null;
      const lay = (gg) => { gg.fillStyle = pa; gg.fillRect(0, 0, n, n); if (pb) { gg.globalAlpha = ss.f; gg.fillStyle = pb; gg.fillRect(0, 0, n, n); gg.globalAlpha = 1; } };
      if (first) { lay(g); first = false; continue; }
      for (let q = 0, p = 3, e = mw * mw; q < e; q++, p += 4) md[p] = K[q] >= m ? 255 : 0;
      M.g.putImageData(M.img, 0, 0);
      const tg = T.g; tg.globalCompositeOperation = 'source-over'; tg.clearRect(0, 0, n, n); lay(tg);
      tg.globalCompositeOperation = 'destination-in'; tg.imageSmoothingEnabled = true; tg.drawImage(M.c, 0, 0, mw, mw, MRG - P, MRG - P, (PC + 2) * P, (PC + 2) * P);
      tg.globalCompositeOperation = 'source-over';
      g.drawImage(T.c, 0, 0);
    }
    // 3. light and shade, water depth, and the drift of colour
    { const SR = 2, sw = (PC + 2) * SR, sh = this.maskOf(sw), d = sh.img.data, H = W.h, FL = W.fill;
      for (let j = 0, p = 0; j < sw; j++) for (let i = 0; i < sw; i++, p += 4) {
        const x = x0 - 1 + (i + 0.5) / SR, y = y0 - 1 + (j + 0.5) / SR, h = bilin(H, x, y), lk = bilin(FL, x, y) - h;
        let v;
        if (h < 0 || lk > LAKE_D) v = 128 - clamp(Math.max(-h, lk) * 900, 0, 46); // the water darkens as it deepens
        else { const gx = bilin(H, x + 0.6, y) - bilin(H, x - 0.6, y), gy = bilin(H, x, y + 0.6) - bilin(H, x, y - 0.6); v = 128 + clamp((gx + gy) * 1900, -70, 64) + h * 10; }
        const dr = vnoise(x / 23, y / 23, S + 60) - 0.5, hu = vnoise(x / 61, y / 61, S + 61) - 0.5;
        v += dr * 26;
        d[p] = clamp(v + hu * 22, 0, 255); d[p + 1] = clamp(v + hu * 6, 0, 255); d[p + 2] = clamp(v - hu * 20, 0, 255); d[p + 3] = 255;
      }
      sh.g.putImageData(sh.img, 0, 0);
      g.globalCompositeOperation = 'soft-light'; g.imageSmoothingEnabled = true; g.drawImage(sh.c, 0, 0, sw, sw, MRG - P, MRG - P, (PC + 2) * P, (PC + 2) * P); g.globalCompositeOperation = 'source-over';
    }
    // 4. the things lying about
    g.setTransform(P, 0, 0, P, MRG - x0 * P, MRG - y0 * P);
    this.stones(g, x0, y0, P);
    this.decals(g, x0, y0, P, ss);
    g.setTransform(1, 0, 0, 1, 0, 0);
    return cv;
  },
  stones(g, x0, y0, P) {
    const T = world.stones, B = Tex.spr.boulder;
    eachIn(T, x0 - 4, y0 - 4, x0 + PC + 4, y0 + PC + 4, k => {
      const x = T.x[k], y = T.y[k], r = T.r[k];
      if (T.kind[k] === 0) { if (x + r * 1.3 < x0 - 0.2 || x - r * 1.3 > x0 + PC + 0.2 || y + r * 1.3 < y0 - 0.2 || y - r * 1.3 > y0 + PC + 0.2) return;
        const sp = B[T.v[k]], s = sp.s * r, a = T.a[k], ca = Math.cos(a), sa = Math.sin(a);
        g.setTransform(P * ca, P * sa, -P * sa, P * ca, MRG + (x - x0) * P, MRG + (y - y0) * P); g.drawImage(sp[P], -s / 2, -s / 2, s, s);
        g.setTransform(P, 0, 0, P, MRG - x0 * P, MRG - y0 * P); return; }
      // a fallen trunk: rounded across its width, grey-brown bark, the shade along its lower side, a pale cut end
      const L = r, w = T.w[k], a = T.a[k], ca = Math.cos(a), sa = Math.sin(a);
      if (x + L < x0 - 1 || x - L > x0 + PC + 1 || y + L < y0 - 1 || y - L > y0 + PC + 1) return;
      g.setTransform(P * ca, P * sa, -P * sa, P * ca, MRG + (x - x0) * P, MRG + (y - y0) * P);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(0.08, 0.1, L / 2 + 0.05, w * 0.62, 0, 0, TAU); g.fill();
      const gr = g.createLinearGradient(0, -w / 2, 0, w / 2); gr.addColorStop(0, 'rgb(128,112,92)'); gr.addColorStop(0.45, 'rgb(104,88,70)'); gr.addColorStop(1, 'rgb(62,52,42)');
      g.fillStyle = gr; g.beginPath(); g.roundRect(-L / 2, -w / 2, L, w, w / 2); g.fill();
      g.strokeStyle = 'rgba(52,42,34,0.5)'; g.lineWidth = 0.025; g.beginPath(); for (let q = 0; q < 4; q++) { const yy = (q / 3 - 0.5) * w * 0.6; g.moveTo(-L / 2 + w * 0.4, yy); g.lineTo(L / 2 - w * 0.4, yy + (q & 1 ? 0.02 : -0.02)); } g.stroke();
      g.fillStyle = 'rgb(170,142,104)'; g.beginPath(); g.ellipse(L / 2 - w * 0.15, 0, w * 0.18, w * 0.46, 0, 0, TAU); g.fill();
      g.setTransform(P, 0, 0, P, MRG - x0 * P, MRG - y0 * P);
    });
  },
  // what lies about on each ground, by season: on a grid of points DG cells apart, a thing with a chance of its own
  decals(g, x0, y0, P, ss) {
    const W = world, S = W.seed, SP = Tex.spr, s = ss.s, DG = 0.5, M = W.mat;
    const gx0 = Math.floor((x0 - 1) / DG), gx1 = Math.ceil((x0 + PC + 1) / DG), gy0 = Math.floor((y0 - 1) / DG), gy1 = Math.ceil((y0 + PC + 1) / DG);
    for (let gy = gy0; gy < gy1; gy++) for (let gx = gx0; gx < gx1; gx++) {
      const x = (gx + 0.15 + 0.7 * hashI(gx, gy, S + 401)) * DG, y = (gy + 0.15 + 0.7 * hashI(gx, gy, S + 402)) * DG;
      if (!inW(x, y)) continue;
      const i = cellOf(x, y), m = M[i], q = hashI(gx, gy, S + 403), v = hashI(gx, gy, S + 404);
      let list = null, idx = 0, sc = 1;
      switch (m) {
        case MAT.GRASS:
          if (q < 0.07) { list = SP.tuft; idx = s * 3 + ((v * 3) | 0); sc = 0.75 + v * 0.4; }
          else if (q < 0.07 + [0.11, 0.07, 0.012, 0][s]) { list = SP.flower; const T = [[0, 1, 4, 0], [2, 3, 0, 1, 5], [5, 0], [0]][s]; idx = T[(v * T.length) | 0] * 2 + ((v * 7) & 1); sc = 0.8 + v * 0.4; }
          else if (q < 0.2 && q > 0.185) { list = SP.pebble; idx = (v * 6) | 0; sc = 0.8 + v * 0.6; }
          else if (q > 0.993) { list = SP.bush; idx = s * 3 + ((v * 3) | 0); sc = 0.7 + v * 0.5; }
          else if (s === 2 && q > 0.94 && W.wood[i] > 0.35) { list = SP.leaves; idx = (v * 4) | 0; sc = 0.8 + v * 0.3; }
          break;
        case MAT.DRY:
          if (q < 0.1) { list = SP.dryTuft; idx = (v * 4) | 0; sc = 0.7 + v * 0.5; }
          else if (q < 0.15) { list = SP.pebble; idx = (v * 6) | 0; sc = 0.8 + v * 0.7; }
          else if (s === 1 && q < 0.17) { list = SP.flower; idx = 2 + ((v * 7) & 1); sc = 0.7; }
          else if (q > 0.995) { list = SP.bush; idx = s * 3 + ((v * 3) | 0); sc = 0.6 + v * 0.4; }
          break;
        case MAT.HEATH:
          if (q < 0.025) { list = SP.bush; idx = s * 3 + ((v * 3) | 0); sc = 0.6 + v * 0.5; }
          else if (q < 0.06) { list = SP.pebble; idx = (v * 6) | 0; sc = 0.8 + v * 0.8; }
          else if (q < 0.09) { list = SP.tuft; idx = s * 3 + ((v * 3) | 0); sc = 0.7; }
          break;
        case MAT.FOREST:
          if (q < [0.1, 0.13, 0.08, 0.03][s]) { list = SP.fern; idx = s * 3 + ((v * 3) | 0); sc = 0.7 + v * 0.45; }
          else if (s === 2 && q < 0.13) { list = SP.mushroom; idx = (v * 4) | 0; sc = 0.8 + v * 0.4; }
          else if (s === 2 && q < 0.2) { list = SP.leaves; idx = (v * 4) | 0; sc = 0.9 + v * 0.3; }
          else if (s === 0 && q < 0.17) { list = SP.flower; idx = (v * 7) & 1; sc = 0.6 + v * 0.3; }
          else if (q > 0.985) { list = SP.bush; idx = s * 3 + ((v * 3) | 0); sc = 0.6 + v * 0.4; }
          break;
        case MAT.MUD:
          if (q < 0.2) { list = SP.reed; idx = s * 3 + ((v * 3) | 0); sc = 0.7 + v * 0.45; }
          else if (q < 0.26) { list = SP.tuft; idx = s * 3 + ((v * 3) | 0); sc = 0.8; }
          break;
        case MAT.SAND:
          if (W.seaD[i] > 12) { if (q < 0.1) { list = SP.reed; idx = s * 3 + ((v * 3) | 0); sc = 0.6 + v * 0.4; } else if (q < 0.14) { list = SP.pebble; idx = (v * 6) | 0; sc = 0.7 + v * 0.5; } }
          else if (q < 0.02) { list = SP.shell; idx = (v * 3) | 0; sc = 0.8 + v * 0.5; }
          else if (q < 0.035) { list = SP.pebble; idx = (v * 6) | 0; sc = 0.6 + v * 0.5; }
          else if (q > 0.996) { list = SP.drift; idx = (v * 2) | 0; }
          break;
        case MAT.DIRT:
          if (q < 0.1) { list = SP.pebble; idx = (v * 6) | 0; sc = 0.8 + v * 0.7; }
          else if (q < 0.13) { list = SP.dryTuft; idx = (v * 4) | 0; sc = 0.6; }
          break;
        case MAT.SCREE:
          if (q < 0.08) { list = SP.pebble; idx = (v * 6) | 0; sc = 1 + v; }
          break;
      }
      if (!list) continue;
      const sp = list[idx], sz = sp.s * sc, a = hashI(gx, gy, S + 405) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      if (x + sz < x0 - 0.1 || x - sz > x0 + PC + 0.1 || y + sz < y0 - 0.1 || y - sz > y0 + PC + 0.1) continue;
      g.setTransform(P * ca, P * sa, -P * sa, P * ca, MRG + (x - x0) * P, MRG + (y - y0) * P); g.drawImage(sp[P], -sz / 2, -sz / 2, sz, sz);
    }
    g.setTransform(P, 0, 0, P, MRG - x0 * P, MRG - y0 * P);
  },
  // ----- the whole world at a pixel a cell: the stand-in, and the map -----
  // made a band of rows at a time (ovStep), from the tiles' mean colours for the season, with the land's light and shade
  buildOverview(now) {
    this.ovJob = { y: 0, img: this.ovJob && this.ovJob.img || this.ovCtx.createImageData(WS, WS), sk: this.sk };
    if (now) while (this.ovJob) this.ovStep(WS);
  },
  ovStep(rows) {
    const J = this.ovJob; if (!J) return; const W = world, ss = seasonState(), d = J.img.data, cols = [];
    for (let m = 0; m < MAT_N; m++) { const a = tileOf(m, ss.s).mean, b = SEASONAL[m] && ss.f > 0 ? tileOf(m, ss.n).mean : a; cols.push([lerp(a[0], b[0], ss.f), lerp(a[1], b[1], ss.f), lerp(a[2], b[2], ss.f)]); }
    // (woodland is seen from above as its crowns, in the season's colour)
    { const a = CANOPY[ss.s], b = CANOPY[ss.n]; cols[MAT.FOREST] = [lerp(a[0], b[0], ss.f), lerp(a[1], b[1], ss.f), lerp(a[2], b[2], ss.f)]; }
    const H = W.h, y1 = Math.min(WS, J.y + rows);
    for (let y = J.y; y < y1; y++) for (let x = 0, i = y * WS, p = i * 4; x < WS; x++, i++, p += 4) {
      const c = cols[W.mat[i]], h = H[i]; let k;
      if (W.water[i]) k = 1 - clamp(Math.max(-h, W.fill[i] - h) * 4, 0, 0.36);
      else { const gx = H[x < WS - 1 ? i + 1 : i] - H[x > 0 ? i - 1 : i], gy = H[y < WS - 1 ? i + WS : i] - H[y > 0 ? i - WS : i]; k = 1 + clamp((gx + gy) * 7, -0.45, 0.4); }
      d[p] = c[0] * k; d[p + 1] = c[1] * k; d[p + 2] = c[2] * k; d[p + 3] = 255;
    }
    J.y = y1; if (J.y >= WS) { this.ovCtx.putImageData(J.img, 0, 0); this.ovSk = J.sk; this.ovJob = null; }
  },
  // ----- what to lay, and drawing -----
  want(px, py, P, pr) {
    const k = this.key(px, py, P), j = this.queue.get(k);
    if (j) { if (pr < j.pr) j.pr = pr; } else this.queue.set(k, { k, px, py, P, pr });
  },
  draw(ctx, v, z) {
    let P = tierFor(z); const sk = seasonKey(), now = performance.now();
    if (P === 64 && !tilesHi(seasonState())) P = 32; // (the nearest views wait for the tiles' 64 pictures: see texPrepare)
    if (sk !== this.sk) { this.sk = sk; this.buildOverview(false); }
    const x0 = clamp(Math.floor(v.x0), 0, WS), y0 = clamp(Math.floor(v.y0), 0, WS), x1 = clamp(Math.ceil(v.x1), 0, WS), y1 = clamp(Math.ceil(v.y1), 0, WS);
    if (x1 <= x0 || y1 <= y0) return;
    // the overview under it all (it shows only where no piece has a picture yet)
    ctx.imageSmoothingEnabled = true; ctx.drawImage(this.ov, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    const c0 = (x0 / PC) | 0, c1 = Math.min(PN - 1, ((x1 - 1) / PC) | 0), r0 = (y0 / PC) | 0, r1 = Math.min(PN - 1, ((y1 - 1) / PC) | 0), mx = (v.x0 + v.x1) / 2 / PC, my = (v.y0 + v.y1) / 2 / PC;
    this.view = { c0, c1, r0, r1, P };
    for (const [k, j] of this.queue) if (j.P !== P || j.px < c0 - 1 || j.px > c1 + 1 || j.py < r0 - 1 || j.py > r1 + 1) this.queue.delete(k);
    for (let py = r0; py <= r1; py++) for (let px = c0; px <= c1; px++) {
      const d2 = dist2(px + 0.5, py + 0.5, mx, my); let e = this.maps.get(this.key(px, py, P));
      if (!e || e.sk !== sk) this.want(px, py, P, (e ? 1e5 : 0) + d2);
      if (!e) for (const Q of P === 16 ? [32, 64] : P === 32 ? [64, 16] : [32, 16]) { e = this.maps.get(this.key(px, py, Q)); if (e) break; }
      if (!e) continue;
      e.last = G.frame; const m = MRG / e.P, X = px * PC - m, Y = py * PC - m, Z = PC + 2 * m;
      if (e.prev && now - e.fade < 900) { ctx.drawImage(e.prev, X, Y, Z, Z); ctx.globalAlpha = (now - e.fade) / 900; ctx.drawImage(e.cv, X, Y, Z, Z); ctx.globalAlpha = 1; }
      else { e.prev = null; ctx.drawImage(e.cv, X, Y, Z, Z); }
    }
    // and the ring just beyond the screen, after those in view
    for (let py = r0 - 1; py <= r1 + 1; py++) for (let px = c0 - 1; px <= c1 + 1; px++) {
      if (py >= r0 && py <= r1 && px >= c0 && px <= c1) { px = c1; continue; }
      if (px < 0 || py < 0 || px >= PN || py >= PN) continue;
      const e = this.maps.get(this.key(px, py, P)); if (!e || e.sk !== sk) this.want(px, py, P, 2e5 + (e ? 1e5 : 0) + dist2(px + 0.5, py + 0.5, mx, my));
    }
  },
  // lay pieces for as long as the frame can spare (ms), the most wanted first; let go of the longest unseen past the budget
  tick(ms) {
    const t0 = performance.now(), sk = this.sk;
    if (this.ovJob) this.ovStep(48);
    while (this.queue.size && performance.now() - t0 < ms) {
      let j = null; for (const q of this.queue.values()) if (!j || q.pr < j.pr) j = q;
      this.queue.delete(j.k); const old = this.maps.get(j.k);
      if (old && old.sk === sk) continue;
      const cv = this.compose(j.px, j.py, j.P), e = { cv, P: j.P, sk, last: G.frame, prev: old ? old.cv : null, fade: performance.now() };
      if (old) this.pxKept -= old.cv.width * old.cv.height;
      this.maps.set(j.k, e); this.pxKept += cv.width * cv.height;
    }
    if (this.pxKept > this.BUDGET) {
      const all = [...this.maps.entries()].sort((a, b) => a[1].last - b[1].last);
      for (const [k, e] of all) { if (this.pxKept <= this.BUDGET * 0.85 || e.last >= G.frame - 2) break; this.maps.delete(k); this.pxKept -= e.cv.width * e.cv.height; }
    }
    if (!this.queue.size && performance.now() - t0 < ms) texPrepare(env.season, ms - (performance.now() - t0));
  },
  // lay every piece the camera will see when it starts, while the page is still loading
  async warm(x, y, z, onProg) {
    let P = tierFor(z); if (P === 64 && !tilesHi(seasonState())) P = 32;
    const hw = R.w / 2 / z + PC, hh = R.h / 2 / z + PC;
    for (let py = Math.max(0, ((y - hh) / PC) | 0); py <= Math.min(PN - 1, ((y + hh) / PC) | 0); py++)
      for (let px = Math.max(0, ((x - hw) / PC) | 0); px <= Math.min(PN - 1, ((x + hw) / PC) | 0); px++) this.want(px, py, P, dist2(px, py, x / PC, y / PC));
    const n = this.queue.size;
    while (this.queue.size) { this.tick(40); await onProg(0.96 + 0.04 * (1 - this.queue.size / n), 'Laying the ground'); }
  }
};
// the scale to lay the ground at, for the camera's zoom z (device pixels a cell)
function tierFor(z) { return z <= 20 ? 16 : z <= 40 ? 32 : 64; }
// where the year is, for the ground: the season s, the next one n, and how far the living ground has turned towards it (f: it turns
// over the last third of each season, in five steps, so that the pieces are laid again only five times a season)
function seasonState() { const f = Math.round(sstep(0.66, 1, env.seasonF) * 4) / 4; return { s: env.season, n: (env.season + 1) % 4, f }; }
function seasonKey() { const ss = seasonState(); return ss.s * 8 + ss.f * 4; }
