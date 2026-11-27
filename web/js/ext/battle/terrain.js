// Battle terrain in usaciv's hand, made meaner (dev/style.html): one continuous ground per theatre, no grid, painted
// into cached tiles in two passes:
//   1. a soft raster base from the 1 km battle grid: ground colour blended between cell centres (bilinear), broad
//      mottling, a faint grain, hillshade from the real elevation (light from the north-west), turquoise lagoons,
//      white beaches, rock outcrops shaded by their own slope;
//   2. vector glyphs drawn with 2D paths at the tile's own resolution, so close zoom stays crisp: dry creek lines,
//      rock outcrops with hard lit / shaded edges and a dark outline, a white surf line, gibber stones, spinifex
//      hummocks (a ring of spiky blades lit upper-left over a soft shadow) and a few dead trees.
// Every glyph is anchored on a world-space lattice (hash2 of world km), so tiles and LODs agree at their borders: a
// tile draws each glyph whose anchor lies within the tile plus a margin, and the canvas clips it.
// Tiles are rendered lazily as the camera finds them. The close LODs (96 and 192 px per km) use smaller tiles and an
// LRU cap, since a whole map at 96 px per km alone would be ~450 MB of canvases.

// px per cell. The camera picks the first that is at least its own scale ÷ 1.5; past 64 px per km (close zoom, where
// the vector glyphs matter most) at least its scale × 1.33, so a retina screen still gets ~1.5 tile px per css px.
export const LODS = [8, 32, 96, 192];
const TILES = [16, 16, 8, 4]; // cells per tile side, per LOD (the close LODs use small tiles: 768 px square)
const RASTER = [8, 24, 32, 32]; // px per cell of the raster base, per LOD (upscaled smoothly under the vector pass)
const WARM_LODS = 2; // warm() paints every tile of LODs 0 and 1 (what the cold open's dive passes through)
// Close-LOD tiles kept (768 px square, ~2.4 MB each); the least recently drawn go first. Phones and tablets keep fewer:
// iOS Safari caps the memory all of a page's canvases may use, and a canvas past the cap comes back blank (the map
// underneath showed through the battle as a blue block).
const TOUCH = (() => { try { return matchMedia("(pointer: coarse)").matches; } catch { return false; } })();
const CLOSE_CAP = TOUCH ? 24 : 64;
/** Give a canvas's memory back at once (Safari frees it on a zero size, not when the canvas is merely dropped). */
const release = (cv) => { if (cv) { cv.width = 0; cv.height = 0; } };

// Desert theatre (the Pilbara).
const DESERT = {
  plain: [178, 88, 44], plain2: [196, 108, 56], scrub: [150, 116, 60], creek: [214, 176, 124], flat: [214, 196, 160],
  shore: [250, 244, 228], rough: [142, 74, 40], rock: [112, 60, 36], rockLit: [212, 142, 92], rockDark: [52, 28, 18],
  deep: [18, 92, 140], shallow: [54, 206, 206], lagoon: [120, 236, 226], foam: [248, 255, 252], sand: [252, 246, 230],
  stone: "#5a2e1c", stoneShine: "rgba(255,206,164,.4)", tuft: ["rgba(92,84,34,.85)", "#8a7a34", "#d0bc60"], trees: "dead",
};
// Temperate coast theatre (Portland): green grazing land, coastal heath, grey basalt, white beaches and turquoise bays
// inside the capes, deep Southern Ocean blue beyond. Always summer, but a cooler one.
const COAST = {
  plain: [92, 142, 58], plain2: [118, 162, 70], scrub: [62, 98, 52], creek: [96, 150, 120], flat: [128, 140, 92],
  shore: [246, 242, 226], rough: [104, 110, 82], rock: [88, 88, 86], rockLit: [176, 176, 166], rockDark: [36, 38, 40],
  deep: [12, 58, 112], shallow: [40, 150, 170], lagoon: [96, 206, 210], foam: [248, 255, 252], sand: [250, 246, 234],
  stone: "#4a4a46", stoneShine: "rgba(230,230,220,.45)", tuft: ["rgba(48,78,36,.85)", "#3e6a30", "#9cc864"], trees: "green",
};

// Tropics theatre (the Top End): red laterite under lush green, dark mangroves on the mudflats, tea-tree creeks, a
// warm turquoise harbour; the vector pass draws round tropical crowns (the coast's tree style) and dark tufts.
const TROPICS = {
  plain: [150, 96, 52], plain2: [120, 132, 58], scrub: [48, 112, 48], creek: [70, 120, 96], flat: [44, 78, 46],
  shore: [244, 236, 214], rough: [132, 84, 50], rock: [120, 66, 42], rockLit: [214, 150, 104], rockDark: [52, 28, 18],
  deep: [16, 96, 130], shallow: [46, 190, 180], lagoon: [110, 228, 210], foam: [248, 255, 252], sand: [248, 238, 212],
  stone: "#5a2e1c", stoneShine: "rgba(255,206,164,.4)", tuft: ["rgba(30,70,30,.85)", "#2e6a2a", "#8ccc5a"], trees: "green",
};

// Alpine theatre (the Snowy): snow grass and snow gums, granite, snow on the high ground (above snowLine metres),
// glacier-blue dams.
const ALPINE = {
  plain: [112, 132, 82], plain2: [138, 150, 96], scrub: [66, 96, 60], creek: [120, 150, 160], flat: [150, 160, 120],
  shore: [226, 228, 220], rough: [130, 132, 118], rock: [132, 134, 136], rockLit: [236, 238, 240], rockDark: [60, 64, 70],
  deep: [24, 70, 110], shallow: [70, 150, 180], lagoon: [130, 200, 220], foam: [248, 255, 252], sand: [220, 224, 216],
  stone: "#6a6c70", stoneShine: "rgba(240,244,250,.6)", tuft: ["rgba(70,90,60,.85)", "#5e7a4a", "#c8d8a0"], trees: "green",
  snow: [246, 250, 255], snowLine: 1500,
};
// Nullarbor theatre: a treeless limestone plain, pale and endless, saltbush and bluebush in grey-green tufts, the
// Bight's cliffs dropping into the Southern Ocean.
const NULLARBOR = {
  plain: [204, 176, 128], plain2: [218, 192, 142], scrub: [150, 150, 112], creek: [190, 168, 128], flat: [226, 214, 182],
  shore: [246, 240, 224], rough: [184, 160, 120], rock: [210, 200, 178], rockLit: [246, 240, 226], rockDark: [120, 106, 86],
  deep: [12, 58, 112], shallow: [40, 150, 170], lagoon: [96, 206, 210], foam: [248, 255, 252], sand: [248, 242, 226],
  stone: "#9a8a70", stoneShine: "rgba(255,250,236,.5)", tuft: ["rgba(110,118,90,.85)", "#8a9474", "#cfd6b4"], trees: "none",
};

// Forest theatre (the south-west's jarrah country): dark green forest floor, granite tors, golden paddocks on the
// cleared flats, tea-coloured creeks; the vector pass draws tree crowns and granite boulders instead of spinifex and
// gibbers.
const FOREST = {
  plain: [62, 84, 44], plain2: [84, 104, 52], scrub: [34, 60, 34], creek: [118, 100, 64], flat: [176, 166, 88],
  shore: [250, 244, 228], rough: [92, 88, 62], rock: [124, 122, 114], rockLit: [214, 210, 198], rockDark: [48, 48, 44],
  deep: [18, 92, 140], shallow: [54, 206, 206], lagoon: [120, 236, 226], foam: [248, 255, 252], sand: [252, 246, 230],
  stone: "#5c5a54", stoneShine: "rgba(230,228,220,.45)", // granite boulders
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
// Ragged-edge noise for water and rock (world km). Smooth enough that the vector contours (sampled every 1/10 km)
// follow the raster's own edge.
const edgeNoise = (wx, wy) => (vnoise(wx * 3.2, wy * 3.2, 13) - 0.5) * 0.34 + (vnoise(wx * 6, wy * 6, 14) - 0.5) * 0.1;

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
  const { W, H, ox, oy, ground } = grid;
  const P = { coast: COAST, forest: FOREST, tropics: TROPICS, alpine: ALPINE, nullarbor: NULLARBOR }[grid.theatre] || DESERT;
  const forest = grid.theatre === "forest";
  const tiles = new Map(); // `${lod}:${tx}:${ty}` → canvas
  const TXY = TILES.map((t) => [Math.ceil(W / t), Math.ceil(H / t)]);
  const timing = { n: LODS.map(() => 0), ms: LODS.map(() => 0), max: LODS.map(() => 0) };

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
  const wetF = (u, v) => sample(F.wet, u, v) + edgeNoise(ox + u, oy + v);
  const rockF = (u, v) => sample(F.rock, u, v) + edgeNoise(ox + u, oy + v) * 1.3;
  const cellG = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? ground[y * W + x] : -1);
  // Open dry ground at (u, v) where small glyphs may stand: not water, beach, mud flat or rock.
  function open(u, v) {
    if (wetF(u, v) > 0.35 || rockF(u, v) > 0.42) return false;
    if (sample(F.coast, u, v) < 1.2 && sample(F.wet, u, v) + sample(F.shore, u, v) > 0.02) return false;
    return sample(F.flat, u, v) + sample(F.shore, u, v) < 0.4;
  }

  // ---- pass 1: the raster base ---------------------------------------------------------------------------------
  /** The raster base of a tile, rows y0..y1 of it (all of it by default) into img (made if not given). */
  function paintBase(R, TC, u0, v0, img = new ImageData(TC * R, TC * R), y0 = 0, y1 = TC * R) {
    const S = TC * R;
    const d = img.data;
    for (let py = y0; py < y1; py++) {
      const v = v0 + (py + 0.5) / R;
      for (let px = 0; px < S; px++) {
        const u = u0 + (px + 0.5) / R;
        const k = (py * S + px) * 4;
        const wx = ox + u, wy = oy + v; // world-anchored noise (map km): tiles and LODs agree
        // Broad, soft mottling (usaciv's red earth), and a faint grain that only takes the flatness off.
        const blot = vnoise(wx * 0.9, wy * 0.9, 11) * 0.5 + vnoise(wx * 2.6, wy * 2.6, 12) * 0.35 + vnoise(wx * 7, wy * 7, 19) * 0.15;
        const edge = edgeNoise(wx, wy);
        const grain = (hash2(Math.floor(wx * 64), Math.floor(wy * 64), 15) - 0.5) * 8;
        // Hillshade: elevation gradient (m per km) lit from the north-west.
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
          c = mixc(c, P.foam, Math.max(0, 1 - (wet - 0.5) / 0.06) * 0.6); // wash at the shore (the vector surf line sits on it)
        } else if (rock > 0.5) {
          // Rock outcrop: shaded by the hillshade and cracked; its edges get the vector pass's hard lit / dark rims.
          // Higher ground inside the outcrop is lighter, so the terraces of the vector pass read as steps up.
          const crack = vnoise(wx * 2.4, wy * 2.4, 17);
          c = mixc(P.rock, P.rockLit, Math.min(1, 0.12 + Math.max(0, shade) * 1.4 + crack * 0.18 + Math.min(0.35, (rock - 0.5) * 0.4)));
          c = mixc(c, P.rockDark, Math.min(1, Math.max(0, -shade) * 1.2));
          if (P.snowLine && sample(F.elev, u, v) > P.snowLine) c = mixc(c, P.snow, 0.7);
        } else {
          c = mixc(P.plain, P.plain2, blot);
          // Spinifex country and broken ground: soft ragged patches, not the cell blocks.
          const soft = (q) => Math.max(0, Math.min(1, (q + edge * 1.5 - 0.15) * 1.6));
          c = mixc(c, P.scrub, soft(sample(F.scrub, u, v)) * (0.45 + blot * 0.4));
          c = mixc(c, P.rough, soft(sample(F.rough, u, v)) * 0.55);
          // Tidal flats: salt crust with a ragged, soft edge (not the cell blocks), mottled pale.
          const flat = Math.max(0, Math.min(1, (sample(F.flat, u, v) + edge * 1.4 - 0.32) * 2.6));
          c = mixc(c, mixc(P.flat, [236, 226, 204], vnoise(wx * 4, wy * 4, 25) * 0.6), flat * 0.85);
          c = mixc(c, P.creek, Math.max(0, sample(F.creek, u, v) + edge * 0.8 - 0.25) * 1.1);
          c = mixc(c, P.shore, Math.max(0, Math.min(1, (sample(F.shore, u, v) + edge * 1.4 - 0.3) * 2.6)));
          if (P.snowLine) { const e = sample(F.elev, u, v); if (e > P.snowLine - 150) c = mixc(c, P.snow, Math.min(1, (e - P.snowLine + 150) / 300 + (blot - 0.5) * 0.3)); }
          c = shade >= 0 ? mixc(c, [255, 236, 200], shade * 0.5) : mixc(c, [30, 14, 8], -shade * 0.7);
          // A continuous white beach along every shoreline (about 300 m wide, ragged inland), unshaded.
          const beach = 0.75 - (sample(F.coast, u, v) + (0.5 - Math.min(0.5, wet))) - edge * 0.6;
          if (beach > 0) c = mixc(c, P.sand, Math.min(1, beach * 6));
          // Crags cast a soft shadow to the south-east onto the ground.
          const caster = sample(F.rock, u - 0.2, v - 0.2) + edgeNoise(wx - 0.2, wy - 0.2) * 1.3;
          if (caster > 0.5) c = mixc(c, [40, 18, 10], Math.min(0.42, (caster - 0.5) * 4));
        }
        d[k] = c[0] + grain;
        d[k + 1] = c[1] + grain * 0.85;
        d[k + 2] = c[2] + grain * 0.7;
        d[k + 3] = 255;
      }
    }
    return img;
  }

  // ---- pass 2: vector glyphs -----------------------------------------------------------------------------------
  // Marching squares over f = 0.5 on a world-anchored lattice (step h km), within [ua, ub] × [va, vb] (cells).
  // Calls seg(x0, y0, x1, y1, gx, gy) per segment, (gx, gy) = the unit gradient (pointing into f > 0.5).
  function contour(f, ua, va, ub, vb, h, seg) {
    const i0 = Math.floor(ua / h), j0 = Math.floor(va / h), n = Math.ceil(ub / h) - i0, m = Math.ceil(vb / h) - j0;
    const val = new Float32Array((n + 1) * (m + 1));
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) val[j * (n + 1) + i] = f((i0 + i) * h, (j0 + j) * h) - 0.5;
    const pts = [];
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        const a = val[j * (n + 1) + i], b = val[j * (n + 1) + i + 1], c = val[(j + 1) * (n + 1) + i + 1], d = val[(j + 1) * (n + 1) + i];
        const code = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0);
        if (code === 0 || code === 15) continue;
        const x = (i0 + i) * h, y = (j0 + j) * h;
        pts.length = 0;
        // Crossings on the four edges: top (a-b), right (b-c), bottom (d-c), left (a-d).
        if ((a > 0) !== (b > 0)) pts.push(x + (a / (a - b)) * h, y);
        if ((b > 0) !== (c > 0)) pts.push(x + h, y + (b / (b - c)) * h);
        if ((d > 0) !== (c > 0)) pts.push(x + (d / (d - c)) * h, y + h);
        if ((a > 0) !== (d > 0)) pts.push(x, y + (a / (a - d)) * h);
        let gx = (b - a + c - d), gy = (d - a + c - b);
        const gl = Math.hypot(gx, gy) || 1;
        gx /= gl;
        gy /= gl;
        seg(pts[0], pts[1], pts[2], pts[3], gx, gy);
        if (pts.length === 8) seg(pts[4], pts[5], pts[6], pts[7], gx, gy);
      }
    }
  }
  function anyIn(a, x0, y0, x1, y1, lo, hi) {
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) { const q = a[y * W + x]; if (q > lo && q < hi) return true; }
    }
    return false;
  }
  // Lattice anchors (world km, `L` per km) whose jittered point falls within the box; fn(u, v, sx, sy).
  function lattice(L, seed, ua, va, ub, vb, fn) {
    for (let sy = Math.floor((oy + va) * L); sy <= Math.floor((oy + vb) * L); sy++) {
      for (let sx = Math.floor((ox + ua) * L); sx <= Math.floor((ox + ub) * L); sx++) {
        const u = (sx + 0.15 + hash2(sx, sy, seed) * 0.7) / L - ox, v = (sy + 0.15 + hash2(sx, sy, seed + 1) * 0.7) / L - oy;
        if (u >= ua && u <= ub && v >= va && v <= vb) fn(u, v, sx, sy);
      }
    }
  }

  function paintGlyphs(g, PX, TC, u0, v0) {
    const px = 1 / PX; // one device pixel of this tile, in cells (km)
    const M = 0.8; // margin (km): the largest glyph reaches this far from its anchor
    const ua = u0 - M, va = v0 - M, ub = u0 + TC + M, vb = v0 + TC + M;
    const cx0 = Math.floor(ua), cy0 = Math.floor(va), cx1 = Math.ceil(ub), cy1 = Math.ceil(vb);
    g.setTransform(PX, 0, 0, PX, -u0 * PX, -v0 * PX);
    g.lineCap = "round";
    g.lineJoin = "round";

    // Dry creeks: a wavering line through every creek cell to its creek neighbours, dark bed with a pale sand line.
    if (anyIn(F.creek, cx0, cy0, cx1, cy1, 0.5, 2)) {
      const node = (x, y) => [x + 0.5 + (hash2(x + ox, y + oy, 31) - 0.5) * 0.45, y + 0.5 + (hash2(x + ox, y + oy, 32) - 0.5) * 0.45];
      const bed = new Path2D();
      for (let y = cy0; y <= cy1; y++) {
        for (let x = cx0; x <= cx1; x++) {
          if (cellG(x, y) !== 6) continue;
          for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
            if (cellG(x + dx, y + dy) !== 6) continue;
            if (dx && dy && (cellG(x + dx, y) === 6 || cellG(x, y + dy) === 6)) continue; // no triangles at corners
            const [ax, ay] = node(x, y), [bx, by] = node(x + dx, y + dy);
            const k = (hash2(x * 4 + dx + ox, y * 4 + dy + oy, 33) - 0.5) * 0.5;
            bed.moveTo(ax, ay);
            bed.quadraticCurveTo((ax + bx) / 2 - (by - ay) * k, (ay + by) / 2 + (bx - ax) * k, bx, by);
          }
        }
      }
      g.strokeStyle = "rgba(90,40,16,.32)";
      g.lineWidth = Math.max(3 * px, 0.2);
      g.stroke(bed);
      g.strokeStyle = "rgba(70,30,12,.45)";
      g.lineWidth = Math.max(1.6 * px, 0.08);
      g.stroke(bed);
      g.strokeStyle = "rgba(246,206,150,.5)";
      g.lineWidth = Math.max(0.9 * px, 0.03);
      g.stroke(bed);
    }

    // Rock outcrops: a shadow face on the south-east edges, a lit rim inside the north-west ones, a dark outline.
    if (anyIn(F.rock, cx0, cy0, cx1, cy1, 0.1, 2)) {
      const lit = new Path2D(), dark = new Path2D(), line = new Path2D();
      const inset = Math.max(1.2 * px, 0.03);
      contour(rockF, ua, va, ub, vb, 0.1, (x0, y0, x1, y1, gx, gy) => {
        line.moveTo(x0, y0);
        line.lineTo(x1, y1);
        const facing = (gx + gy) * Math.SQRT1_2; // > 0: the rock rises to the south-east, so this edge faces the light
        if (facing > 0.2) { lit.moveTo(x0 + gx * inset, y0 + gy * inset); lit.lineTo(x1 + gx * inset, y1 + gy * inset); }
        else if (facing < -0.2) { dark.moveTo(x0 + gx * inset, y0 + gy * inset); dark.lineTo(x1 + gx * inset, y1 + gy * inset); }
      });
      // Terraces (banded iron steps) higher up the outcrop: a dark riser line with a lit lip just above it.
      const step = new Path2D(), lip = new Path2D();
      for (const lvl of [0.32, 0.62]) {
        contour((u, v) => rockF(u, v) - lvl, ua, va, ub, vb, 0.1, (x0, y0, x1, y1, gx, gy) => {
          step.moveTo(x0, y0);
          step.lineTo(x1, y1);
          if (gx + gy > 0) { lip.moveTo(x0 + gx * inset, y0 + gy * inset); lip.lineTo(x1 + gx * inset, y1 + gy * inset); }
        });
      }
      g.strokeStyle = "rgba(40,16,6,.5)";
      g.lineWidth = Math.max(1.2 * px, 0.018);
      g.stroke(step);
      g.strokeStyle = "rgba(240,176,120,.45)";
      g.lineWidth = Math.max(1 * px, 0.014);
      g.stroke(lip);
      g.strokeStyle = "rgba(34,14,6,.55)";
      g.lineWidth = Math.max(3 * px, 0.08);
      g.stroke(dark);
      g.strokeStyle = "rgba(246,190,130,.8)";
      g.lineWidth = Math.max(1.3 * px, 0.03);
      g.stroke(lit);
      g.strokeStyle = "#2a1208";
      g.lineWidth = Math.max(1 * px, 0.014);
      g.stroke(line);
    }

    // The surf line: a bright line at the water's edge and a fainter wave line just offshore.
    if (anyIn(F.wet, cx0, cy0, cx1, cy1, 0.5, 2) && anyIn(F.wet, cx0, cy0, cx1, cy1, -1, 0.5)) {
      const surf = new Path2D(), wave = new Path2D();
      contour(wetF, ua, va, ub, vb, 0.1, (x0, y0, x1, y1) => { surf.moveTo(x0, y0); surf.lineTo(x1, y1); });
      contour((u, v) => wetF(u, v) - 0.14, ua, va, ub, vb, 0.1, (x0, y0, x1, y1) => { wave.moveTo(x0, y0); wave.lineTo(x1, y1); });
      g.strokeStyle = "rgba(255,255,255,.5)";
      g.lineWidth = Math.max(1 * px, 0.02);
      g.stroke(wave);
      g.strokeStyle = "rgba(255,255,252,.95)";
      g.lineWidth = Math.max(1.6 * px, 0.045);
      g.stroke(surf);
    }

    // Small glyphs only where they are at least a few pixels across.
    if (PX < 16) return;

    // Gibber stones: dark pebbles with a light highlight, thicker on broken ground.
    const stones = new Path2D(), shine = new Path2D();
    lattice(5, 41, ua, va, ub, vb, (u, v, sx, sy) => {
      const p = 0.16 + sample(F.rough, u, v) * 0.5 - sample(F.creek, u, v) * 0.1;
      if (hash2(sx, sy, 43) > p || !open(u, v)) return;
      const r = 0.018 + hash2(sx, sy, 44) * 0.03;
      stones.moveTo(u + r, v);
      stones.ellipse(u, v, r, r * 0.7, 0, 0, Math.PI * 2);
      shine.moveTo(u - r * 0.3 + r * 0.4, v - r * 0.3);
      shine.ellipse(u - r * 0.3, v - r * 0.3, r * 0.4, r * 0.25, 0, 0, Math.PI * 2);
    });
    g.fillStyle = P.stone;
    g.fill(stones);
    g.fillStyle = P.stoneShine;
    g.fill(shine);

    if (forest) { trees(g, px, ua, va, ub, vb); return; }

    // Spinifex hummocks: a soft shadow, a dark olive mound, a fan of blades (lit on the upper left, dark on the right).
    const shadow = new Path2D(), mound = new Path2D(), bladeLit = new Path2D(), bladeDark = new Path2D();
    const blades = PX >= 64 ? 11 : 7;
    lattice(3.2, 51, ua, va, ub, vb, (u, v, sx, sy) => {
      const p = 0.07 + sample(F.scrub, u, v) * 0.45 - sample(F.creek, u, v) * 0.2;
      if (hash2(sx, sy, 53) > p || !open(u, v)) return;
      const s = 0.09 + hash2(sx, sy, 54) * 0.11;
      shadow.moveTo(u + s * 0.3 + s * 1.1, v + s * 0.25);
      shadow.ellipse(u + s * 0.3, v + s * 0.25, s * 1.1, s * 0.48, 0, 0, Math.PI * 2);
      mound.moveTo(u + s * 0.7, v);
      mound.ellipse(u, v, s * 0.7, s * 0.32, 0, 0, Math.PI * 2);
      const tw = (hash2(sx, sy, 55) - 0.5) * 0.3;
      for (let j = 0; j < blades; j++) {
        const a = Math.PI * (1.04 + (j / (blades - 1)) * 0.92) + tw * Math.sin(j * 2.1);
        const len = s * (0.75 + hash2(sx * 13 + j, sy, 56) * 0.4);
        const path = j < blades * 0.45 ? bladeLit : bladeDark;
        path.moveTo(u + Math.cos(a) * s * 0.12, v);
        path.lineTo(u + Math.cos(a) * len, v + Math.sin(a) * len * 0.9);
      }
    });
    g.fillStyle = "rgba(30,14,6,.3)";
    g.fill(shadow);
    g.fillStyle = P.tuft[0];
    g.fill(mound);
    g.lineWidth = Math.max(1.1 * px, 0.008);
    g.strokeStyle = P.tuft[1];
    g.stroke(bladeDark);
    g.strokeStyle = P.tuft[2];
    g.stroke(bladeLit);
    if (P.trees === "green") { greenTrees(g, px, ua, va, ub, vb); return; }
    if (P.trees === "none") return; // the Nullarbor: not a tree for a thousand kilometres

    // Dead trees: bleached snags along the creeks, a rare one on the plain. A branch shadow falls to the lower right.
    const trunk = new Path2D(), tshadow = new Path2D();
    lattice(1.6, 61, ua, va, ub, vb, (u, v, sx, sy) => {
      const p = 0.01 + Math.max(0, sample(F.creek, u, v) - 0.3) * 0.5;
      if (hash2(sx, sy, 63) > p || !open(u, v)) return;
      const s = 0.2 + hash2(sx, sy, 64) * 0.14;
      const lean = (hash2(sx, sy, 65) - 0.5) * 0.3;
      const pts = [[u, v, u + lean * s, v - s]]; // trunk: base → top
      for (let b = 0; b < 4; b++) {
        const t = 0.45 + b * 0.15, side = b % 2 ? 1 : -1;
        const bx = u + lean * s * t, by = v - s * t;
        const len = s * (0.35 + hash2(sx, sy, 66 + b) * 0.3) * (1 - b * 0.12);
        pts.push([bx, by, bx + side * len, by - len * (0.5 + hash2(sx, sy, 70 + b) * 0.5)]);
      }
      for (const [x0, y0, x1, y1] of pts) {
        trunk.moveTo(x0, y0);
        trunk.lineTo(x1, y1);
        // Ground shadow: each point projected along the light (down-right), by its height above the base.
        tshadow.moveTo(x0 + (v - y0) * 0.9, v + (v - y0) * 0.35);
        tshadow.lineTo(x1 + (v - y1) * 0.9, v + (v - y1) * 0.35);
      }
    });
    g.strokeStyle = "rgba(30,12,4,.35)";
    g.lineWidth = Math.max(2 * px, 0.025);
    g.stroke(tshadow);
    g.strokeStyle = "#3a2418";
    g.lineWidth = Math.max(2.6 * px, 0.032);
    g.stroke(trunk);
    g.strokeStyle = "#e4dccb";
    g.lineWidth = Math.max(1.2 * px, 0.014);
    g.stroke(trunk);
  }

  /** The coast's trees: blue gums and windbreak pines in clumps, more along the creeks: a shadow, a trunk, a round crown. */
  function greenTrees(g, px, ua, va, ub, vb) {
    const shadow = new Path2D(), crown = new Path2D(), lit = new Path2D(), trunk = new Path2D();
    lattice(1.3, 71, ua, va, ub, vb, (u, v, sx, sy) => {
      const p = 0.05 + Math.max(0, sample(F.creek, u, v) - 0.2) * 0.6 + sample(F.scrub, u, v) * 0.12;
      if (hash2(sx, sy, 73) > p || !open(u, v)) return;
      const s = 0.12 + hash2(sx, sy, 74) * 0.12, top = v - s * 1.4;
      shadow.moveTo(u + s * 1.6, v + s * 0.2); shadow.ellipse(u + s * 0.8, v + s * 0.2, s * 0.9, s * 0.4, 0, 0, Math.PI * 2);
      trunk.moveTo(u, v); trunk.lineTo(u, top + s * 0.3);
      crown.moveTo(u + s * 0.75, top); crown.ellipse(u, top, s * 0.75, s * 0.6, 0, 0, Math.PI * 2);
      lit.moveTo(u - s * 0.15 + s * 0.4, top - s * 0.15); lit.ellipse(u - s * 0.15, top - s * 0.15, s * 0.4, s * 0.3, 0, 0, Math.PI * 2);
    });
    g.fillStyle = "rgba(10,24,8,.3)"; g.fill(shadow);
    g.strokeStyle = "#4a3424"; g.lineWidth = Math.max(2 * px, 0.025); g.stroke(trunk);
    g.fillStyle = "#2e5a2a"; g.fill(crown);
    g.fillStyle = "rgba(150,200,110,.55)"; g.fill(lit);
  }

  // Jarrah and marri crowns: a soft shadow to the lower right, a dark crown of three or four lobes, lit on the upper
  // left. Dense in the forest (the "scrub" ground), scattered over paddocks, none on rock, water or roads.
  function trees(g, px, ua, va, ub, vb) {
    const shadow = new Path2D(), crown = new Path2D(), lit = new Path2D(), trunk = new Path2D();
    lattice(1.25, 81, ua, va, ub, vb, (u, v, sx, sy) => {
      const p = 0.12 + sample(F.scrub, u, v) * 0.7 - sample(F.flat, u, v) * 0.1 - sample(F.creek, u, v) * 0.05;
      if (hash2(sx, sy, 83) > p || !open(u, v)) return;
      const r = 0.1 + hash2(sx, sy, 84) * 0.1;
      shadow.moveTo(u + r * 0.5 + r * 1.2, v + r * 0.35);
      shadow.ellipse(u + r * 0.5, v + r * 0.35, r * 1.2, r * 0.6, 0, 0, Math.PI * 2);
      trunk.moveTo(u, v);
      trunk.lineTo(u, v - r * 0.9);
      const n = 3 + Math.floor(hash2(sx, sy, 85) * 2);
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2 + hash2(sx, sy, 86) * 3, rr = r * (0.55 + hash2(sx * 7 + j, sy, 87) * 0.25);
        const cx = u + Math.cos(a) * r * 0.45, cy = v - r * 1.15 + Math.sin(a) * r * 0.3;
        crown.moveTo(cx + rr, cy);
        crown.ellipse(cx, cy, rr, rr * 0.82, 0, 0, Math.PI * 2);
        lit.moveTo(cx - rr * 0.25 + rr * 0.5, cy - rr * 0.3);
        lit.ellipse(cx - rr * 0.25, cy - rr * 0.3, rr * 0.5, rr * 0.38, 0, 0, Math.PI * 2);
      }
    });
    g.fillStyle = "rgba(10,20,8,.38)";
    g.fill(shadow);
    g.strokeStyle = "#3a2a1c";
    g.lineWidth = Math.max(1.6 * px, 0.02);
    g.stroke(trunk);
    g.fillStyle = "#24401f";
    g.fill(crown);
    g.fillStyle = "rgba(120,160,70,.55)";
    g.fill(lit);
    g.strokeStyle = "rgba(10,22,8,.6)";
    g.lineWidth = Math.max(0.8 * px, 0.01);
    g.stroke(crown);
  }

  let scratch = null; // the raster base before its smooth upscale (close LODs)
  function paintTile(lod, tx, ty) {
    return finishTile(lod, tx, ty, paintBase(RASTER[lod], TILES[lod], tx * TILES[lod], ty * TILES[lod]));
  }
  /** A tile painted a band of rows at a time: step(ms) paints for up to ms and returns the canvas once it is done. */
  function tileJob(lod, tx, ty) {
    const TC = TILES[lod], R = RASTER[lod], S = TC * R, img = new ImageData(S, S);
    let row = 0;
    return {
      step(ms) {
        const t0 = performance.now();
        while (row < S && performance.now() - t0 < ms) { const r1 = Math.min(S, row + 8); paintBase(R, TC, tx * TC, ty * TC, img, row, r1); row = r1; }
        return row < S ? null : finishTile(lod, tx, ty, img);
      },
    };
  }
  function finishTile(lod, tx, ty, img) {
    const t0 = performance.now();
    const PX = LODS[lod], TC = TILES[lod], R = RASTER[lod];
    const S = TC * PX;
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d");
    const u0 = tx * TC, v0 = ty * TC;
    if (R === PX) g.putImageData(img, 0, 0);
    else {
      if (!scratch || scratch.width !== img.width) { scratch = document.createElement("canvas"); scratch.width = scratch.height = img.width; }
      scratch.getContext("2d").putImageData(img, 0, 0);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.drawImage(scratch, 0, 0, S, S);
    }
    paintGlyphs(g, PX, TC, u0, v0);
    const ms = performance.now() - t0;
    timing.n[lod]++;
    timing.ms[lod] += ms;
    timing.max[lod] = Math.max(timing.max[lod], ms);
    return cv;
  }

  let close = 0; // close-LOD tiles in the cache
  function tile(lod, tx, ty, made = null) {
    const key = `${lod}:${tx}:${ty}`;
    let cv = tiles.get(key);
    if (cv) {
      if (lod >= WARM_LODS) { tiles.delete(key); tiles.set(key, cv); } // most recently used goes last
      return cv;
    }
    tiles.set(key, (cv = made || paintTile(lod, tx, ty)));
    if (lod >= WARM_LODS && ++close > CLOSE_CAP) {
      for (const k of tiles.keys()) {
        if (+k[0] >= WARM_LODS) { release(tiles.get(k)); tiles.delete(k); close--; break; }
      }
    }
    return cv;
  }

  /** Draw the visible part of the battle map into ctx (world units, km). `s` = css px per km.
   *  Never paints a missing tile mid-frame (a close tile costs 50-100 ms): its area is drawn from the nearest coarser
   *  tile that exists (LOD 0 is small and cheap if it must be painted), the tile is queued, painted between frames in
   *  short slices, and onPaint() (set by the battle) refreshes the view when it is in. */
  const pending = new Map(); // key → [lod, tx, ty]
  let pumping = 0, job = null, jobKey = "";
  function pump() {
    pumping = 0;
    const t0 = performance.now();
    let done = 0;
    while (performance.now() - t0 < 6) {
      if (!job) {
        const next = pending.entries().next().value;
        if (!next) break;
        const [key, [l, x, y]] = next;
        pending.delete(key);
        if (tiles.has(key)) continue;
        job = tileJob(l, x, y); jobKey = key; job.at = [l, x, y];
      }
      const cv = job.step(6 - (performance.now() - t0));
      if (cv) { tile(job.at[0], job.at[1], job.at[2], cv); job = null; done++; }
    }
    if (done) api.onPaint?.();
    if (pending.size || job) pumping = setTimeout(pump, 16);
  }
  function draw(ctx, vp, s) {
    let lod = LODS.findIndex((p) => p >= (s > 64 ? s * 1.33 : s / 1.5));
    if (lod === -1) lod = LODS.length - 1;
    const TC = TILES[lod], [TX, TY] = TXY[lod];
    const tx0 = Math.max(0, Math.floor((vp.x0 - ox) / TC)), tx1 = Math.min(TX - 1, Math.floor((vp.x1 - ox) / TC));
    const ty0 = Math.max(0, Math.floor((vp.y0 - oy) / TC)), ty1 = Math.min(TY - 1, Math.floor((vp.y1 - oy) / TC));
    ctx.imageSmoothingEnabled = true;
    const ready = [], cover = new Map(); // tiles to draw, and coarse stand-ins (drawn first, under them)
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = `${lod}:${tx}:${ty}`;
        const cv = tiles.get(key);
        if (cv) { if (lod >= WARM_LODS) { tiles.delete(key); tiles.set(key, cv); } ready.push([cv, tx, ty]); continue; }
        if (lod === 0) { ready.push([tile(0, tx, ty), tx, ty]); continue; } // the coarsest tiles are cheap: paint now
        pending.set(key, [lod, tx, ty]);
        // The nearest coarser tile that exists, else LOD 0 painted now.
        const cx = ox + (tx + 0.5) * TC, cy = oy + (ty + 0.5) * TC;
        for (let l = lod - 1; l >= 0; l--) {
          const C = TILES[l], x = Math.floor((cx - ox) / C), y = Math.floor((cy - oy) / C), k = `${l}:${x}:${y}`;
          const c = tiles.get(k) || (l === 0 ? tile(0, x, y) : null);
          if (c) { cover.set(k, [c, l, x, y]); break; }
        }
      }
    }
    for (const [c, l, x, y] of cover.values()) ctx.drawImage(c, ox + x * TILES[l], oy + y * TILES[l], TILES[l] + 0.02, TILES[l] + 0.02);
    // Tiles overlap by a hair so no seam shows between them.
    for (const [cv, tx, ty] of ready) ctx.drawImage(cv, ox + tx * TC, oy + ty * TC, TC + 0.02, TC + 0.02);
    if (pending.size && !pumping) pumping = setTimeout(pump, 0);
  }

  /** Paint missing tiles for up to `ms` of time (coarse LOD first); true once every tile of the warmed LODs exists.
   * The cold open warms the map before its dive, so no tile is painted mid-flight. The close LODs (LODS[2], [3]) are
   * only used past the dive's end zoom; they are painted lazily and kept in an LRU cache. */
  // A tile is painted in bands (tileJob), so one call never runs much past `ms` (a whole tile is 50-100 ms).
  let warmAt = 0, warmJob = null;
  const warmTotal = TXY.slice(0, WARM_LODS).reduce((n, [a, b]) => n + a * b, 0);
  function warm(ms = 8) {
    const t0 = performance.now();
    while (warmAt < warmTotal) {
      if (!warmJob) {
        let k = warmAt, lod = 0;
        while (k >= TXY[lod][0] * TXY[lod][1]) { k -= TXY[lod][0] * TXY[lod][1]; lod++; }
        const tx = k % TXY[lod][0], ty = Math.floor(k / TXY[lod][0]);
        if (tiles.has(`${lod}:${tx}:${ty}`)) { warmAt++; continue; }
        warmJob = tileJob(lod, tx, ty); warmJob.at = [lod, tx, ty];
      }
      const left = ms - (performance.now() - t0);
      if (left <= 0) break;
      const cv = warmJob.step(left);
      if (!cv) break;
      tile(warmJob.at[0], warmJob.at[1], warmJob.at[2], cv);
      warmJob = null;
      warmAt++;
    }
    return warmAt >= warmTotal;
  }

  /** Paint missing tiles around a view (a ring one view wide each side) at the LOD that zoom uses, for up to `ms`;
   *  true once they all exist. The battle calls it in idle moments so scrolling lands on painted tiles. */
  function warmAround(vp, s, ms = 4) {
    let lod = LODS.findIndex((p) => p >= (s > 64 ? s * 1.33 : s / 1.5));
    if (lod === -1) lod = LODS.length - 1;
    // Close LODs keep only CLOSE_CAP tiles: a thinner ring there, so warming never evicts what is on screen.
    const ring = lod >= WARM_LODS ? 0.35 : 1;
    const TC = TILES[lod], [TX, TY] = TXY[lod], w = (vp.x1 - vp.x0) * ring, h = (vp.y1 - vp.y0) * ring;
    const tx0 = Math.max(0, Math.floor((vp.x0 - w - ox) / TC)), tx1 = Math.min(TX - 1, Math.floor((vp.x1 + w - ox) / TC));
    const ty0 = Math.max(0, Math.floor((vp.y0 - h - oy) / TC)), ty1 = Math.min(TY - 1, Math.floor((vp.y1 + h - oy) / TC));
    let missing = 0;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = `${lod}:${tx}:${ty}`;
        if (!tiles.has(key)) { missing++; if (!pending.has(key)) pending.set(key, [lod, tx, ty]); }
      }
    }
    if (pending.size && !pumping) pumping = setTimeout(pump, 0); // painted between frames, in short slices
    return missing === 0;
  }

  /** Tile paint timings per LOD (ms): {lods, count, mean, max}. For the dev tools. */
  function timings() {
    return { lods: LODS, count: timing.n.slice(), mean: timing.ms.map((t, i) => +(t / (timing.n[i] || 1)).toFixed(1)), max: timing.max.map((t) => +t.toFixed(1)) };
  }

  /** The battle is over: every tile's memory goes back at once (iOS counts canvases until they are shrunk to nothing). */
  function dispose() { for (const cv of tiles.values()) release(cv); tiles.clear(); close = 0; release(scratch); scratch = null; }
  const api = { draw, tiles, warm, warmAround, timings, dispose, onPaint: null, bounds: { x0: ox, y0: oy, x1: ox + W, y1: oy + H } };
  return api;
}
