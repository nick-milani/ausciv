function compactRaw(n) {
  if (n == null || Number.isNaN(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(a >= 1e13 ? 1 : 2) + "T";
  if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e11 ? 0 : 1) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
}

export const money = (n) => (n == null ? "–" : "$" + compact(n));
export const dollars = (n) => (n == null ? "–" : "$" + Math.round(n).toLocaleString("en-US"));
export const int = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
export const pct = (x, d = 1) => (x == null ? "–" : (x * 100).toFixed(d) + "%");

export function yieldValue(y, v) {
  return y.unit === "usd" ? money(v) : compact(v);
}

function popShortRaw(n) {
  if (n >= 1e7) return Math.round(n / 1e6) + "M";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  return Math.round(n / 1e3) + "K";
}

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// A value that rounds up to the next unit reads "1.0M", not "1000K" (e.g. 999,600 people). Moved here from the
// City View's fmt.js when AUSCIV removed that extension; every other value prints as before.
const UNITS = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
function rollover(n, fmt) {
  if (n == null || Number.isNaN(n)) return fmt(n);
  const s = fmt(n);
  const m = /^-?1000(?:\.0+)?([KMB])$/.exec(s);
  if (!m) return s;
  const i = UNITS.findIndex(([, u]) => u === m[1]);
  return fmt(Math.sign(n) * UNITS[i - 1][0]);
}
export const compact = (n) => rollover(n, compactRaw);
export const popShort = (n) => rollover(n, popShortRaw);

/** A touch screen (a phone or tablet): no mouse to hover or right-click with. */
export const isTouch = () => { try { return matchMedia("(pointer: coarse)").matches; } catch { return false; } };
/** Mouse words into touch words on a touch screen: "Right-click the tower" → "Tap the tower", "drag a box" → "hold, then
 *  drag a box". Text only: no markup is changed (the words sit between tags). */
export function forTouch(s) {
  if (!s || !isTouch()) return s;
  return s
    .replace(/\b[Ii]n the sidebar, /g, (m) => (m[0] === "I" ? "Open Build and " : "open Build and "))
    .replace(/\bright-click(ing)?\b/gi, (m) => (m[0] === "R" ? "Tap" : "tap") + (m.endsWith("ing") ? "ping" : ""))
    .replace(/\bdouble-click\b/gi, (m) => (m[0] === "D" ? "Double-tap" : "double-tap"))
    .replace(/\bclick(ing|s)?\b/gi, (m) => (m[0] === "C" ? "Tap" : "tap") + (m.endsWith("ing") ? "ping" : m.endsWith("s") ? "s" : ""))
    .replace(/\b([Dd])rag a box\b/g, (m, d) => `${d === "D" ? "Hold" : "hold"}, then drag a box`)
    .replace(/\bPress E\b/g, "Tap Army").replace(/\bpress E\b/g, "tap Army")
    .replace(/\bPress T\b/g, "Tap Attack").replace(/\bpress T\b/g, "tap Attack")
    .replace(/\bArmy \(E\)/g, "Army").replace(/\bAttack \(T\)/g, "Attack");
}
