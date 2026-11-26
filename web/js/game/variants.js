// Story variants by the side the player chose (save.side: "good" | "bad"). Scenario text can carry a sibling key with a
// "_bad" suffix ("ending_bad" next to "ending", "winText_bad" next to "winText"); for the bad side it replaces the plain
// key. Pure and DOM-free: returns a copy without any "_bad" keys, so nothing downstream ever sees them.

const SUFFIX = "_bad";

/** A deep copy of `obj` with each `k_bad` folded into `k` when side is "bad" (and dropped either way). */
export function withSide(obj, side) {
  if (Array.isArray(obj)) return obj.map((v) => withSide(v, side));
  if (!obj || typeof obj !== "object") return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (!k.endsWith(SUFFIX)) out[k] = withSide(v, side);
  if (side === "bad") for (const [k, v] of Object.entries(obj)) if (k.endsWith(SUFFIX)) out[k.slice(0, -SUFFIX.length)] = withSide(v, side);
  return out;
}
