// Selection maths for the battle UI (pure functions, no DOM; tested in web/test/select.test.mjs).
//
//   boxSelect(entities, owner, x0, y0, x1, y1) → ids of `owner`'s units (not buildings) inside the box (any corner order)
//   pickUnit(entities, x, y, maxDist) → the unit nearest (x, y) within maxDist (km), or null
//   mergeSelection(current, ids, additive) → the new selection (shift-add toggles units already selected)
//   createGroups() → {set(n, ids), get(n, alive)}: control groups 1–9

export function boxSelect(entities, owner, x0, y0, x1, y1) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
  return entities.filter((e) => e.owner === owner && e.kind !== "building" && e.x + e.radius >= ax && e.x - e.radius <= bx
    && e.y + e.radius >= ay && e.y - e.radius <= by).map((e) => e.id);
}

export function pickUnit(entities, x, y, maxDist = 0.6) {
  let best = null, bd = Infinity;
  for (const e of entities) {
    const d = Math.hypot(e.x - x, e.y - y) - e.radius;
    if (d <= maxDist && d < bd) { bd = d; best = e; }
  }
  return best;
}

export function mergeSelection(current, ids, additive) {
  if (!additive) return [...ids];
  const out = new Set(current);
  if (ids.length === 1 && out.has(ids[0])) out.delete(ids[0]);
  else for (const id of ids) out.add(id);
  return [...out];
}

export function createGroups() {
  const groups = new Map();
  return {
    set(n, ids) { groups.set(n, [...ids]); },
    get(n, alive = null) {
      const ids = groups.get(n) || [];
      return alive ? ids.filter((id) => alive.has(id)) : [...ids];
    },
  };
}
