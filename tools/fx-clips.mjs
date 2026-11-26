// Renders the battle destruction sounds (web/js/ext/campaign/fx.js) offline in headless Chrome, writes them as WAV
// files to listen to, and prints loudness and brightness so a change can be checked without speakers.
//
//   node tools/fx-clips.mjs                 # out/fx/<kind>.wav (near) and <kind>-far.wav, plus a montage
//   node tools/fx-clips.mjs --synth         # the same with the synthesised fallback (no recordings)
//
// Setup once: (cd tools && npm install). Silent: nothing plays.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "out", "fx");
const SR = 44100;

function wav(L, R) {
  const n = L.length, pcm = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767))), i * 4);
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767))), i * 4 + 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage();
await page.route("http://fx.local/**", (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === "/fx.js") return route.fulfill({ contentType: "text/javascript", body: readFileSync(join(ROOT, "web/js/ext/campaign/fx.js")) });
  if (u.pathname.startsWith("/assets/sfx/")) { try { return route.fulfill({ body: readFileSync(join(ROOT, "web", u.pathname)) }); } catch { return route.fulfill({ status: 404, body: "" }); } }
  return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>fx</title>" });
});
await page.goto("http://fx.local/");
const synth = process.argv.includes("--synth"); // the synthesised fallback instead of the recordings
await page.evaluate((s) => { window.SAMPLED = !s; }, synth);
const clips = await page.evaluate(async (SR) => {
  const { createFx } = await import("/fx.js");
  async function render(plan, secs) {
    const ctx = new OfflineAudioContext(2, Math.ceil(SR * secs), SR);
    // As in music.js: a limiter, then out.
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6; lim.ratio.value = 12; lim.attack.value = 0.002;
    const bus = ctx.createGain();
    bus.gain.value = 0.9;
    bus.connect(lim).connect(ctx.destination);
    const fx = createFx(ctx, bus);
    if (window.SAMPLED) { await fx.load("/assets/sfx/"); if (!fx.sampled) throw new Error("recordings did not load"); }
    for (const [kind, t, o] of plan) fx.play(kind, t, o);
    const b = await ctx.startRendering();
    return [Array.from(b.getChannelData(0)), Array.from(b.getChannelData(1))];
  }
  const out = {};
  for (const [kind, secs] of [["infantry", 1.2], ["drone", 2], ["vehicle", 4], ["building", 6.5], ["blast", 4]]) {
    out[kind] = await render([[kind, 0.05, { v: 1 }]], secs);
    out[`${kind}-far`] = await render([[kind, 0.05, { v: 0.35, pan: 0.6 }]], secs);
  }
  // A firefight's worth: soldiers, a drone, two vehicles across the screen, then a building.
  out.montage = await render([["infantry", 0.1, { v: 0.9, pan: -0.4 }], ["infantry", 0.5, { v: 0.7, pan: 0.3 }],
    ["drone", 0.9, { v: 0.8, pan: 0.5 }], ["vehicle", 1.4, { v: 1, pan: -0.2 }], ["vehicle", 2.3, { v: 0.5, pan: 0.7 }],
    ["infantry", 2.6, { v: 1, pan: 0 }], ["building", 3.4, { v: 1, pan: 0.1 }]], 10);
  return out;
}, SR);
await browser.close();

mkdirSync(OUT, { recursive: true });
console.log("clip                 peak dBFS  rms dBFS  >6.5kHz share  length");
for (const [name, [L, R]] of Object.entries(clips)) {
  writeFileSync(join(OUT, `${name}.wav`), wav(L, R));
  let peak = 0, e = 0, hi = 0, prev = 0, hp = 0;
  const a = Math.exp((-2 * Math.PI * 6500) / SR);
  for (let i = 0; i < L.length; i++) {
    const x = (L[i] + R[i]) / 2;
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    e += x * x;
    hp = a * (hp + x - prev); prev = x; // one-pole highpass at 6.5 kHz
    hi += hp * hp;
  }
  const db = (v) => (20 * Math.log10(v + 1e-9)).toFixed(1);
  console.log(`${name.padEnd(20)} ${db(peak).padStart(9)} ${db(Math.sqrt(e / L.length)).padStart(9)} ${(hi / e * 100).toFixed(1).padStart(13)}%  ${(L.length / SR).toFixed(1)}s`);
}
console.log(`\nwrote ${OUT}`);
