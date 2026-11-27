// The battle grid: 1 km cells over a mission window (web/data/tactical/<id>.json). No DOM, so it runs in Node too.
//
//   createGrid(map) → {W, H, ox, oy, size, ground, elev, cost, passable(i), cellAt(x, y), center(i), costAt(i),
//                      nearestPassable(i), inBounds(cx, cy)}
//   withCost(grid, cost) → the same grid with its own cost table (a movement layer: amphibious, naval)
// World coordinates are strategic-map km: cell i = (cx, cy) covers [ox + cx, ox + cx + 1) × [oy + cy, oy + cy + 1).

export function createGrid(map) {
  const W = map.width, H = map.height, size = W * H;
  const [ox, oy] = map.origin;
  const ground = Uint8Array.from(map.ground);
  const elev = Int16Array.from(map.elev);
  const costOf = new Map(map.tables.ground.map((g) => [g.id, g.cost]));
  const cost = new Float32Array(size);
  for (let i = 0; i < size; i++) cost[i] = costOf.get(ground[i]) ?? 0;

  const passable = (i) => i >= 0 && i < size && cost[i] > 0;
  const inBounds = (cx, cy) => cx >= 0 && cy >= 0 && cx < W && cy < H;
  const nearestPassable = (i, max = 40) => nearest(W, H, passable, i, max);
  const cellAt = (x, y) => {
    const cx = Math.floor(x - ox), cy = Math.floor(y - oy);
    return inBounds(cx, cy) ? cy * W + cx : -1;
  };
  const center = (i) => [ox + (i % W) + 0.5, oy + Math.floor(i / W) + 0.5];

  return {
    W, H, ox, oy, size, ground, elev, cost, tables: map.tables, id: map.id, theatre: map.theatre,
    passable, inBounds, cellAt, center, nearestPassable, costAt: (i) => (i >= 0 && i < size ? cost[i] : 0),
  };
}

/** The same grid seen by another kind of mover: its own cost table (0 = impassable), passability and nearest cell. */
export function withCost(grid, cost) {
  const passable = (i) => i >= 0 && i < grid.size && cost[i] > 0;
  return {
    ...grid, cost, passable,
    nearestPassable: (i, max = 40) => nearest(grid.W, grid.H, passable, i, max),
    costAt: (i) => (i >= 0 && i < grid.size ? cost[i] : 0),
  };
}

/** The nearest passable cell to i (breadth-first, 4-neighbour), or -1 if there is none within `max` steps. */
function nearest(W, H, passable, i, max) {
  if (passable(i)) return i;
  if (i < 0) return -1;
  const inBounds = (cx, cy) => cx >= 0 && cy >= 0 && cx < W && cy < H;
  const seen = new Set([i]);
  let ring = [i];
  for (let step = 0; step < max && ring.length; step++) {
    const next = [];
    for (const k of ring) {
      const cx = k % W, cy = (k / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!inBounds(cx + dx, cy + dy)) continue;
        const j = (cy + dy) * W + cx + dx;
        if (seen.has(j)) continue;
        if (passable(j)) return j;
        seen.add(j);
        next.push(j);
      }
    }
    ring = next;
  }
  return -1;
}
