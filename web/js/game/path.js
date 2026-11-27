// Pathfinding on the battle grid: A* over 8 neighbours (no corner cutting), each step weighted by the terrain cost
// of the cells it crosses, then string-pulled into straight runs over open ground. No DOM.
//
//   findPath(grid, from, to) → [cell, ...] from `from` to `to` (inclusive), or null when unreachable
//   smoothPath(grid, cells) → [cell, ...] with the in-between cells of straight open runs dropped
//   lineOpen(grid, a, b, maxCost) → true when every cell on the line a→b is passable with cost <= maxCost

const SQRT2 = Math.SQRT2;
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2]];

// Scratch arrays, reused between searches (a generation stamp marks which entries are current).
let cap = 0, g = null, parent = null, stamp = null, closed = null, gen = 0;
function scratch(size) {
  if (cap < size) {
    cap = size;
    g = new Float64Array(size);
    parent = new Int32Array(size);
    stamp = new Uint32Array(size);
    closed = new Uint32Array(size);
    gen = 0;
  }
  gen++;
}

// Binary min-heap of cells keyed by f; ties break on the cell index, so every search is fully deterministic.
class Heap {
  constructor() { this.cells = []; this.keys = []; }
  get size() { return this.cells.length; }
  less(a, b) { const K = this.keys; return K[a] < K[b] || (K[a] === K[b] && this.cells[a] < this.cells[b]); }
  swap(a, b) {
    const C = this.cells, K = this.keys;
    [C[a], C[b]] = [C[b], C[a]];
    [K[a], K[b]] = [K[b], K[a]];
  }
  push(c, k) {
    this.cells.push(c);
    this.keys.push(k);
    let i = this.cells.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop() {
    const top = this.cells[0];
    const last = this.cells.length - 1;
    this.swap(0, last);
    this.cells.pop();
    this.keys.pop();
    let i = 0;
    const n = this.cells.length;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }
}

export function findPath(grid, from, to, { maxNodes = 200000 } = {}) {
  if (!grid.passable(from) || !grid.passable(to)) return null;
  if (from === to) return [from];
  const { W, cost } = grid;
  scratch(grid.size);
  const tx = to % W, ty = (to / W) | 0;
  const h = (c) => {
    const dx = Math.abs((c % W) - tx), dy = Math.abs(((c / W) | 0) - ty);
    return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
  };
  const open = new Heap();
  g[from] = 0;
  parent[from] = -1;
  stamp[from] = gen;
  open.push(from, h(from));
  let expanded = 0;
  while (open.size) {
    const c = open.pop();
    if (closed[c] === gen) continue;
    closed[c] = gen;
    if (c === to) break;
    if (++expanded > maxNodes) return null;
    const cx = c % W, cy = (c / W) | 0;
    for (const [dx, dy, len] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!grid.inBounds(nx, ny)) continue;
      const n = ny * W + nx;
      if (cost[n] <= 0 || closed[n] === gen) continue;
      if (dx && dy && (cost[cy * W + nx] <= 0 || cost[ny * W + cx] <= 0)) continue; // no squeezing past corners
      const ng = g[c] + len * (cost[c] + cost[n]) / 2;
      if (stamp[n] !== gen || ng < g[n]) {
        stamp[n] = gen;
        g[n] = ng;
        parent[n] = c;
        open.push(n, ng + h(n));
      }
    }
  }
  if (closed[to] !== gen) return null;
  const out = [];
  for (let c = to; c !== -1; c = parent[c]) out.push(c);
  return out.reverse();
}

/** True when every cell the segment a→b (cell centres) passes through is passable with cost <= maxCost. */
export function lineOpen(grid, a, b, maxCost = Infinity) {
  const { W } = grid;
  let x0 = a % W, y0 = (a / W) | 0;
  const x1 = b % W, y1 = (b / W) | 0;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    const c = y0 * W + x0, k = grid.cost[c];
    if (k <= 0 || k > maxCost) return false;
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    // Supercover: a diagonal step also checks the two cells it brushes, so a line never slips between rocks.
    if (e2 > -dy && e2 < dx) {
      if (grid.cost[y0 * W + x0 + sx] <= 0 || grid.cost[(y0 + sy) * W + x0] <= 0) return false;
    }
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
  }
}

/** Drop the cells of straight runs over ground no rougher than where the run starts (string pulling). */
export function smoothPath(grid, cells) {
  if (!cells || cells.length <= 2) return cells;
  const out = [cells[0]];
  let anchor = 0;
  for (let i = 2; i < cells.length; i++) {
    const limit = Math.max(grid.cost[cells[anchor]], 1.0) + 0.05;
    if (!lineOpen(grid, cells[anchor], cells[i], limit)) {
      out.push(cells[i - 1]);
      anchor = i - 1;
    }
  }
  out.push(cells[cells.length - 1]);
  return out;
}

/**
 * Connected regions of a grid's passable cells (4-neighbour flood fill: a path never cuts corners, so diagonal-only
 * contacts don't join regions). Int32Array of region ids, -1 where impassable. Computed once per grid object.
 */
const regionCache = new WeakMap();
export function regionsOf(grid) {
  let r = regionCache.get(grid);
  if (r) return r;
  const { W, H } = grid, n = W * H;
  r = new Int32Array(n).fill(-1);
  const stack = [];
  let id = 0;
  for (let s = 0; s < n; s++) {
    if (r[s] >= 0 || !grid.passable(s)) continue;
    r[s] = id; stack.push(s);
    while (stack.length) {
      const c = stack.pop(), x = c % W, y = (c - x) / W;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const k = ny * W + nx;
        if (r[k] < 0 && grid.passable(k)) { r[k] = id; stack.push(k); }
      }
    }
    id++;
  }
  regionCache.set(grid, r);
  return r;
}

/** The cell nearest `to` (by straight distance, within `max` cells) that lies in region `want`, or -1. */
export function nearestInRegion(grid, regions, to, want, max = 64) {
  const { W, H } = grid, tx = to % W, ty = (to - tx) / W;
  for (let rad = 1; rad <= max; rad++) {
    let best = -1, bd = Infinity;
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
      const x = tx + dx, y = ty + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = y * W + x;
      if (regions[k] === want && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = k; }
    }
    if (best >= 0) return best;
  }
  return -1;
}
