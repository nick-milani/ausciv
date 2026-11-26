// Fog of war, drawn over the battle map (spec "Period look": a pure black shroud with ragged edges).
//   unexplored → black shroud; explored but not seen now → dimmed; visible → clear.
// Two cached canvases at FPX px per cell, rebuilt only when the simulation's fog changes (5 a second): each cleared
// cell is punched out as a jittered blob (seeded per cell), so the shroud edge is lumpy and rocky, not a grid.

const FPX = 6;

function hash2(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createFog(grid) {
  const { W, H, ox, oy } = grid;
  const shroud = document.createElement("canvas");
  const dim = document.createElement("canvas");
  for (const c of [shroud, dim]) { c.width = W * FPX; c.height = H * FPX; }
  let version = -1, exploredSum = -1;
  const sum = (m) => { let n = 0; for (let i = 0; i < m.length; i++) if (m[i]) n += i + 1; return n; };

  // Punch out the cells where `mask` is set: interior cells as squares, cells on the edge as jittered blobs.
  function carve(cv, mask, fill) {
    const g = cv.getContext("2d");
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, cv.width, cv.height);
    g.fillStyle = fill;
    g.fillRect(0, 0, cv.width, cv.height);
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    for (let y = 0; y < H; y++) {
      let run = -1; // interior cells in a row go out as one rectangle
      const flush = (x) => { if (run >= 0) g.fillRect(run * FPX - 1, y * FPX - 1, (x - run) * FPX + 2, FPX + 2); run = -1; };
      for (let x = 0; x < W; x++) {
        if (!mask[y * W + x]) { flush(x); continue; }
        let inner = true;
        for (let dy = -1; dy <= 1 && inner; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < W && ny < H && !mask[ny * W + nx]) { inner = false; break; }
          }
        }
        if (inner) {
          if (run < 0) run = x;
          continue;
        }
        flush(x);
        // Edge cell: an irregular blob, larger than the cell, so the boundary looks broken and rocky.
        const cx = (x + 0.5) * FPX, cy = (y + 0.5) * FPX;
        g.beginPath();
        const n = 9;
        for (let k = 0; k <= n; k++) {
          const a = (k / n) * Math.PI * 2;
          const rr = FPX * (0.55 + hash2(x * 31 + k, y * 17 + k, 5) * 0.45);
          const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
          k ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.fill();
      }
      flush(W);
    }
    g.globalCompositeOperation = "source-over";
  }

  function update(f, ver) {
    if (ver === version) return;
    version = ver;
    const es = sum(f.explored); // the explored area only grows, and slowly: rebuild the shroud only when it changed
    if (es !== exploredSum) { exploredSum = es; carve(shroud, f.explored, "#000"); }
    carve(dim, f.visible, "rgba(0,0,0,0.42)");
  }

  /** Draw over the battle map (world units, km). */
  function draw(ctx, f, ver, { dimmed = true } = {}) {
    update(f, ver);
    ctx.imageSmoothingEnabled = true;
    if (dimmed) ctx.drawImage(dim, ox, oy, W, H);
    ctx.drawImage(shroud, ox, oy, W, H);
  }

  /** The shroud (opaque where unexplored), current for fog `f` at version `ver`: the dive masks the battle map with it. */
  function shroudFor(f, ver) { update(f, ver); return shroud; }

  return { draw, shroudFor, invalidate: () => { version = -1; exploredSum = -1; } };
}
