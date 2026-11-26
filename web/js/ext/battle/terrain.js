// Battle terrain in the period look (spec "Period look"): one continuous, gritty ground per theatre, no grid. Painted
// per pixel into cached tiles from the 1 km battle grid:
//   * ground colour blended smoothly between cell centres (bilinear), with blotchy value noise and fine grain
//   * water and rock edges are ragged sub-cell shapes: a bilinear "wet" / "rock" field plus noise, thresholded
//   * hillshade from the real elevation (light from the north-west); rock gets a lit rim, water a bright foam edge
//   * scattered spinifex tufts and stones, seeded per sub-cell, so the ground reads as detail, not texture
// Tiles are TILE cells square at one of two resolutions (px per cell) and rendered lazily as the camera finds them.

const TILE = 16;
export const LODS = [8, 32]; // px per cell; the camera picks the first that is at least its own scale ÷ 1.5

// Desert theatre (the Pilbara). Colours are pre-palette: the 90s palette pass snaps them to the ramps.
const DESERT = {
  plain: [176, 92, 46], plain2: [196, 112, 58], scrub: [146, 118, 62], creek: [216, 182, 130], flat: [214, 196, 160],
  shore: [250, 244, 228], rough: [140, 76, 42], rock: [104, 58, 36], rockLit: [206, 140, 92], rockDark: [52, 28, 18],
  deep: [18, 92, 140], shallow: [54, 206, 206], lagoon: [120, 236, 226], foam: [248, 255, 252], sand: [252, 246, 230], tuft: [168, 156, 74], tuftDark: [92, 80, 34],
  stone: [70, 46, 34],
};

function hash2(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, s), b = hash2(x0 + 1, y0, s), c = hash2(x0, y0 + 1, s), d = hash2(x0 + 1, y0 + 1, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Per-cell fields the painter samples (Float32Array each, one value per cell). */
function fields(grid) {
  const { W, H, ground, elev } = grid;
  const f = (fn) => {
    const a = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) a[i] = fn(ground[i], i);
    return a;
  };
  // Distance (cells) from each cell to the nearest cell of the other kind, water ↔ land (4-neighbour BFS).
  const dist = new Float32Array(W * H).fill(99);
  let ring = [];
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i / W) | 0, wet = ground[i] <= 1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && (ground[ny * W + nx] <= 1) !== wet) { dist[i] = 0; ring.push(i); break; }
    }
  }
  for (let d = 1; ring.length && d < 12; d++) {
    const next = [];
    for (const i of ring) {
      const x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (dist[j] > d && (ground[j] <= 1) === (ground[i] <= 1)) { dist[j] = d; next.push(j); }
      }
    }
    ring = next;
  }
  return {
    coast: dist,
    wet: f((g) => (g <= 1 ? 1 : 0)),
    deep: f((g) => (g === 0 ? 1 : 0)),
    rock: f((g) => (g === 8 ? 1 : g === 7 ? 0.32 : 0)),
    creek: f((g) => (g === 6 ? 1 : 0)),
    flat: f((g) => (g === 3 ? 1 : 0)),
    shore: f((g) => (g === 2 ? 1 : 0)),
    scrub: f((g) => (g === 5 ? 1 : g === 7 ? 0.4 : 0)),
    rough: f((g) => (g === 7 ? 1 : 0)),
    elev: Float32Array.from(elev),
  };
}

export function createTerrain(grid) {
  const F = fields(grid);
  const { W, H, ox, oy } = grid;
  const P = DESERT;
  const tiles = new Map(); // `${lod}:${tx}:${ty}` → canvas
  const TX = Math.ceil(W / TILE), TY = Math.ceil(H / TILE);

  // Bilinear sample of a field at cell-space (u, v) (cell centres at integer + 0.5).
  function sample(a, u, v) {
    const x = u - 0.5, y = v - 0.5;
    let i0 = Math.floor(x), j0 = Math.floor(y);
    const tx = x - i0, ty = y - j0;
    const ci = (i) => (i < 0 ? 0 : i >= W ? W - 1 : i), cj = (j) => (j < 0 ? 0 : j >= H ? H - 1 : j);
    const i1 = ci(i0 + 1), j1 = cj(j0 + 1);
    i0 = ci(i0);
    j0 = cj(j0);
    const top = a[j0 * W + i0] * (1 - tx) + a[j0 * W + i1] * tx;
    const bot = a[j1 * W + i0] * (1 - tx) + a[j1 * W + i1] * tx;
    return top * (1 - ty) + bot * ty;
  }
  const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  function paintTile(lod, tx, ty) {
    const PX = LODS[lod];
    const S = TILE * PX;
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d");
    const img = g.createImageData(S, S);
    const d = img.data;
    const u0 = tx * TILE, v0 = ty * TILE;
    for (let py = 0; py < S; py++) {
      const v = v0 + (py + 0.5) / PX;
      for (let px = 0; px < S; px++) {
        const u = u0 + (px + 0.5) / PX;
        const k = (py * S + px) * 4;
        // World-anchored noise (map km), so neighbouring tiles and both resolutions agree.
        const wx = ox + u, wy = oy + v;
        // Texture: mostly fine scales (C&C ground is gritty, not blotchy), a little broad variation.
        const blot = vnoise(wx * 0.9, wy * 0.9, 11) * 0.3 + vnoise(wx * 7, wy * 7, 12) * 0.35 + vnoise(wx * 23, wy * 23, 19) * 0.35;
        const edge = (vnoise(wx * 3.2, wy * 3.2, 13) - 0.5) * 0.34 + (vnoise(wx * 9, wy * 9, 14) - 0.5) * 0.14;
        // Per-pixel grit at the tile's own resolution (plus a second, coarser speckle), so it survives any zoom.
        const grain = (hash2(tx * TILE * PX + px, ty * TILE * PX + py, 15) - 0.5) * 30
          + (hash2(Math.floor(wx * 40), Math.floor(wy * 40), 20) - 0.5) * 22;
        // Hillshade: elevation gradient (m per km) lit from the north-west.
        const e = sample(F.elev, u, v);
        const ex = sample(F.elev, u + 0.35, v) - sample(F.elev, u - 0.35, v);
        const ey = sample(F.elev, u, v + 0.35) - sample(F.elev, u, v - 0.35);
        const shade = Math.max(-0.45, Math.min(0.45, (-ex - ey) * 0.006));
        let c;
        const wet = sample(F.wet, u, v) + edge;
        const rock = sample(F.rock, u, v) + edge * 1.3;
        if (wet > 0.5) {
          // Always summer: bright lagoon turquoise at the shore, through turquoise, to blue over ~4 km offshore.
          const off = Math.min(1, sample(F.coast, u, v) / 4 + (wet - 0.5) * 0.3); // 0 at the shoreline → 1 offshore
          c = mixc(P.lagoon, P.shallow, Math.min(1, off * 2));
          c = mixc(c, P.deep, Math.max(0, off - 0.45) * 1.8);
          c = mixc(c, P.lagoon, vnoise(wx * 2.2, wy * 2.2, 24) > 0.72 && off < 0.6 ? 0.35 : 0); // sand-bar patches
          c = mixc(c, P.foam, Math.max(0, 1 - (wet - 0.5) / 0.05) * 0.9); // a bright surf line at the shore
          const ripple = vnoise(wx * 6, wy * 14, 16);
          c = mixc(c, P.foam, ripple > 0.78 ? 0.12 : 0);
        } else if (rock > 0.5) {
          // Rock outcrop, lit from the north-west: the rock field's own gradient says which way each edge faces, so
          // north-west rims catch a hard highlight and south-east faces drop into shadow, like a raised crag.
          const rx = sample(F.rock, u + 0.12, v) - sample(F.rock, u - 0.12, v) + (vnoise(wx * 3.2 + 0.1, wy * 3.2, 13) - vnoise(wx * 3.2 - 0.1, wy * 3.2, 13)) * 0.6;
          const ry = sample(F.rock, u, v + 0.12) - sample(F.rock, u, v - 0.12) + (vnoise(wx * 3.2, wy * 3.2 + 0.1, 13) - vnoise(wx * 3.2, wy * 3.2 - 0.1, 13)) * 0.6;
          const facing = rx + ry; // > 0: the rock rises toward the south-east, so this edge faces the light
          const depth = Math.min(1, (rock - 0.5) / 0.35);
          const crack = vnoise(wx * 11, wy * 11, 17);
          c = mixc(P.rock, P.rockLit, Math.min(1, Math.max(0, shade) * 1.6 + crack * 0.3));
          c = mixc(c, P.rockDark, Math.max(0, -shade) * 1.4 + (crack < 0.25 ? 0.45 : 0));
          if (depth < 0.35) c = facing > 0 ? mixc(c, P.rockLit, 0.85 * (1 - depth / 0.35)) : mixc(c, P.rockDark, 0.8 * (1 - depth / 0.35));
        } else {
          c = mixc(P.plain, P.plain2, blot);
          c = mixc(c, P.scrub, Math.min(1, sample(F.scrub, u, v) * (0.55 + blot * 0.5)));
          c = mixc(c, P.rough, sample(F.rough, u, v) * 0.6);
          c = mixc(c, P.flat, sample(F.flat, u, v) * 0.9);
          c = mixc(c, P.creek, Math.max(0, sample(F.creek, u, v) + edge * 0.8 - 0.25) * 1.2);
          c = mixc(c, P.shore, Math.min(1, sample(F.shore, u, v) * 1.4));
          c = shade >= 0 ? mixc(c, [255, 236, 200], shade * 0.5) : mixc(c, [30, 14, 8], -shade * 0.7);
          // A continuous white beach along every shoreline (about 300 m wide, ragged inland), unshaded.
          const beach = 0.75 - (sample(F.coast, u, v) + (0.5 - Math.min(0.5, wet))) - edge * 0.6;
          if (beach > 0) c = mixc(c, P.sand, Math.min(1, beach * 6));
          // Crags cast a shadow to the south-east onto the ground.
          const caster = sample(F.rock, u - 0.18, v - 0.18) + (vnoise((wx - 0.18) * 3.2, (wy - 0.18) * 3.2, 13) - 0.5) * 0.44;
          if (caster > 0.5) c = mixc(c, [40, 18, 10], 0.45);
          // Detail at the close resolution: spinifex hummocks (a lit top, a dark base) and stones, on a sub-cell lattice.
          if (PX >= 16) {
            const L = 7; // lattice cells per km
            const sx = Math.floor(wx * L), sy = Math.floor(wy * L);
            const r = hash2(sx, sy, 18);
            const jx = (hash2(sx, sy, 21) - 0.5) * 0.5, jy = (hash2(sx, sy, 22) - 0.5) * 0.5;
            const fx = wx * L - sx - 0.5 - jx, fy = wy * L - sy - 0.5 - jy;
            const size = 0.07 + hash2(sx, sy, 23) * 0.08;
            const dd = fx * fx + fy * fy * 1.8;
            const scrub = sample(F.scrub, u, v) * 0.75 + 0.18 - sample(F.flat, u, v) - sample(F.shore, u, v);
            if (r < scrub * 0.6 && dd < size) c = mixc(P.tuft, P.tuftDark, fy > 0 || fx > 0.1 ? 0.75 : 0.05);
            else if (r < scrub * 0.6 && fx * fx + (fy - 0.18) ** 2 * 1.8 < size * 1.3) c = mixc(c, [40, 18, 10], 0.35); // its shadow
            else if (r > 0.975 && dd < 0.03) c = fx + fy < 0 ? [150, 110, 86] : P.stone;
          }
        }
        d[k] = Math.max(0, Math.min(255, c[0] + grain));
        d[k + 1] = Math.max(0, Math.min(255, c[1] + grain * 0.85));
        d[k + 2] = Math.max(0, Math.min(255, c[2] + grain * 0.7));
        d[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  function tile(lod, tx, ty) {
    const key = `${lod}:${tx}:${ty}`;
    let cv = tiles.get(key);
    if (!cv) tiles.set(key, (cv = paintTile(lod, tx, ty)));
    return cv;
  }

  /** Draw the visible part of the battle map into ctx (world units, km). `s` = css px per km. */
  function draw(ctx, vp, s) {
    const lod = LODS.findIndex((p) => p >= s / 1.5) === -1 ? LODS.length - 1 : LODS.findIndex((p) => p >= s / 1.5);
    const tx0 = Math.max(0, Math.floor((vp.x0 - ox) / TILE)), tx1 = Math.min(TX - 1, Math.floor((vp.x1 - ox) / TILE));
    const ty0 = Math.max(0, Math.floor((vp.y0 - oy) / TILE)), ty1 = Math.min(TY - 1, Math.floor((vp.y1 - oy) / TILE));
    ctx.imageSmoothingEnabled = true;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        // Tiles overlap by a hair so no seam shows between them.
        ctx.drawImage(tile(lod, tx, ty), ox + tx * TILE, oy + ty * TILE, TILE + 0.02, TILE + 0.02);
      }
    }
  }

  /** Paint missing tiles for up to `ms` of time (both LODs, the coarse one first); true once every tile exists.
   * The cold open warms the whole map before its dive, so no tile is painted mid-flight. */
  let warmAt = 0;
  function warm(ms = 8) {
    const t0 = performance.now();
    const n = TX * TY;
    while (warmAt < n * LODS.length) {
      const lod = Math.floor(warmAt / n), k = warmAt % n;
      tile(lod, k % TX, Math.floor(k / TX));
      warmAt++;
      if (performance.now() - t0 > ms) break;
    }
    return warmAt >= n * LODS.length;
  }

  return { draw, tiles, warm, bounds: { x0: ox, y0: oy, x1: ox + W, y1: oy + H } };
}
