// Faction names in story text, each in its side's colour (matching the emblems): Core Zero red (the villain, with a
// faint glitch), the Deep Seam magenta, the Iron Compact gold, the Collective turquoise. Pass HTML that is already
// escaped; only text between tags is touched (never attributes such as aria-label or alt).
const NAMES = [
  [/Core Zero/g, "villain"],
  [/\bDeep Seam\b/g, "f-deepseam"],
  [/\b(?:Iron )?Compact\b/g, "f-compact"],
  [/\bCollective\b/g, "f-collective"],
];
export function villain(html) {
  return String(html).split(/(<[^>]*>)/).map((part, k) => {
    if (k % 2) return part; // a tag
    for (const [re, cls] of NAMES) part = part.replace(re, (m) => `<b class="${cls}">${m}</b>`);
    return part;
  }).join("");
}
export const factionNames = villain;
