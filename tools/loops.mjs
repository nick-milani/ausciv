// Seamless loop points for the score: finds, in each track, a loop [loopStart, loopEnd] (seconds) after the intro and
// before the outro where the music at loopEnd sounds like the music at loopStart, so a jump from one to the other is
// not heard. web/js/ext/campaign/music.js reads web/data/music-loops.json, bakes a short equal-power crossfade into the
// buffer just before loopEnd and loops it sample-accurately.
//
//   node tools/loops.mjs            # every track in web/assets/music
//   node tools/loops.mjs --seams    # also write out/loops/<track>-seam.wav: 6 s up to loopEnd, then on from loopStart
//
// Decodes with macOS afconvert (22.05 kHz mono), then: band-energy features per 23 ms frame, the beat period from the
// onset autocorrelation, the outro (where the level falls away), then the pair (a, b) whose 8 s of features before
// each match best, with b - a a whole number of beats; b is refined to the sample by waveform correlation.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MUSIC = join(ROOT, "web", "assets", "music");
const OUT = join(ROOT, "web", "data", "music-loops.json");
const SR = 22050, HOP = 512;
const seams = process.argv.includes("--seams");
// Where each track starts playing (the game skips a slow opening on some): the loop never goes back before it.
const STARTS = { "black-ridge.mp3": 16, "iron-march.mp3": 16, "deep-water.mp3": 46 }; // deep-water: past its 40-44 s break

function decode(file) {
  const tmp = join(tmpdir(), `ausciv-loop-${process.pid}.wav`);
  execFileSync("afconvert", ["-f", "WAVE", "-d", `LEI16@${SR}`, "-c", "1", file, tmp]);
  const b = readFileSync(tmp);
  rmSync(tmp);
  let p = 12;
  while (p < b.length - 8) {
    const id = b.toString("ascii", p, p + 4), n = b.readUInt32LE(p + 4);
    if (id === "data") {
      const x = new Float32Array(Math.floor(n / 2));
      for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(p + 8 + i * 2) / 32768;
      return x;
    }
    p += 8 + n + (n & 1);
  }
  throw new Error("no data chunk");
}

/** Log energy in four bands per frame (cascaded one-pole splits at ~200 Hz, ~900 Hz, ~3 kHz). */
function features(x) {
  const cut = (f) => 1 - Math.exp((-2 * Math.PI * f) / SR);
  const k1 = cut(200), k2 = cut(900), k3 = cut(3000);
  let l1 = 0, l2 = 0, l3 = 0;
  const nF = Math.floor(x.length / HOP), F = [new Float32Array(nF), new Float32Array(nF), new Float32Array(nF), new Float32Array(nF)];
  const acc = [0, 0, 0, 0];
  for (let i = 0, f = 0; f < nF; i++) {
    const s = x[i];
    l1 += k1 * (s - l1); l2 += k2 * (s - l2); l3 += k3 * (s - l3);
    const b = [l1, l2 - l1, l3 - l2, s - l3];
    for (let j = 0; j < 4; j++) acc[j] += b[j] * b[j];
    if ((i + 1) % HOP === 0) {
      for (let j = 0; j < 4; j++) { F[j][f] = Math.log(1e-7 + acc[j] / HOP); acc[j] = 0; }
      f++;
    }
  }
  return F;
}

function beatFrames(F) {
  const n = F[0].length, on = new Float32Array(n);
  for (let f = 1; f < n; f++) { let d = 0; for (let j = 0; j < 4; j++) d += Math.max(0, F[j][f] - F[j][f - 1]); on[f] = d; }
  const fps = SR / HOP;
  let best = 0, bestLag = Math.round(fps / 2);
  for (let lag = Math.round((fps * 60) / 190); lag <= Math.round((fps * 60) / 60); lag++) {
    let s = 0;
    for (let f = lag; f < n; f++) s += on[f] * on[f - lag];
    s /= n - lag;
    if (s > best) { best = s; bestLag = lag; }
  }
  // Refine to a fraction of a frame (parabolic peak).
  const ac = (lag) => { let s = 0; for (let f = lag; f < n; f++) s += on[f] * on[f - lag]; return s / (n - lag); };
  const y0 = ac(bestLag - 1), y1 = best, y2 = ac(bestLag + 1);
  const d = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
  return bestLag + (Math.abs(d) < 1 ? d : 0);
}

function findLoop(x, startSec) {
  const F = features(x), n = F[0].length, fps = SR / HOP;
  // z-score each band so every band counts.
  for (const b of F) {
    let m = 0; for (const v of b) m += v; m /= n;
    let s = 0; for (const v of b) s += (v - m) ** 2; s = Math.sqrt(s / n) || 1;
    for (let i = 0; i < n; i++) b[i] = (b[i] - m) / s;
  }
  // Level per second; the outro starts where it falls below 55% of the track's median level and stays there.
  const lvl = [];
  for (let s = 0; s + SR <= x.length; s += SR / 2) { let e = 0; for (let i = s; i < s + SR; i++) e += x[i] * x[i]; lvl.push(Math.sqrt(e / SR)); }
  const med = [...lvl].sort((a, b) => a - b)[Math.floor(lvl.length / 2)];
  let endOk = lvl.length - 1;
  while (endOk > 0 && lvl[endOk] < 0.55 * med) endOk--;
  const endSec = Math.max(startSec + 10, endOk / 2 - 1.5);
  let headOk = Math.ceil(startSec * 2);
  while (headOk < lvl.length && lvl[headOk] < 0.55 * med) headOk++;

  const beat = beatFrames(F);
  const W = Math.round(8 * fps); // compare the 8 s before each point
  const aMin = Math.max(Math.round(headOk / 2 * fps), W, Math.round((startSec + 1) * fps));
  const bMax = Math.round(endSec * fps);
  const minLen = Math.max(Math.round(20 * fps), Math.round(0.45 * (bMax - aMin)));
  const dist = (a, b, step = 2) => {
    let s = 0, c = 0;
    for (let k = 1; k <= W; k += step) for (let j = 0; j < 4; j++) { s += (F[j][a - k] - F[j][b - k]) ** 2; c++; }
    // and the first second after a against the last second before... the moment of the jump: after b if there is room
    for (let k = 0; k < fps && b + k < n; k += step) for (let j = 0; j < 4; j++) { s += 2 * (F[j][a + k] - F[j][b + k]) ** 2; c += 2; }
    return s / c;
  };
  let best = null;
  for (let b = bMax; b >= aMin + minLen; b -= 2) {
    for (let a = aMin; a <= b - minLen; a += 2) {
      // b - a a whole number of beats (within a frame).
      const beats = (b - a) / beat, off = Math.abs(beats - Math.round(beats)) * beat;
      if (off > 1.5) continue;
      const d = dist(a, b, 3) - 0.02 * ((b - a) / (bMax - aMin)); // a longer loop wins a near tie
      if (!best || d < best.d) best = { a, b, d };
    }
  }
  if (!best) return null;
  // Refine at frame resolution.
  let ref = best;
  for (let a = best.a - 3; a <= best.a + 3; a++) for (let b = best.b - 3; b <= best.b + 3; b++) {
    if (a < aMin || b > bMax) continue;
    const d = dist(a, b, 1);
    if (d < (ref.dd ?? Infinity)) ref = { a, b, dd: d };
  }
  // To the sample: shift b by up to ±12 ms to best correlate the 40 ms of waveform before b with that before a.
  const A = ref.a * HOP, L = Math.round(0.04 * SR), R = Math.round(0.012 * SR);
  let bestB = ref.b * HOP, bestC = -Infinity;
  for (let s = -R; s <= R; s++) {
    const B = ref.b * HOP + s;
    let c = 0, ea = 0, eb = 0;
    for (let i = 1; i <= L; i++) { c += x[A - i] * x[B - i]; ea += x[A - i] ** 2; eb += x[B - i] ** 2; }
    c /= Math.sqrt(ea * eb) || 1;
    if (c > bestC) { bestC = c; bestB = B; }
  }
  return { loopStart: +(A / SR).toFixed(4), loopEnd: +(bestB / SR).toFixed(4), bpm: +((60 * fps) / beat).toFixed(1), match: +ref.dd.toFixed(3), phase: +bestC.toFixed(2), outro: +endSec.toFixed(1), length: +(x.length / SR).toFixed(1) };
}

function wav(x) {
  const pcm = Buffer.alloc(x.length * 2);
  for (let i = 0; i < x.length; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), i * 2);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const out = { version: 1, note: "Seamless loop points (seconds) per score track, made by tools/loops.mjs; music.js crossfades the last 0.12 s before loopEnd into the audio before loopStart and loops.", tracks: {} };
for (const f of readdirSync(MUSIC).filter((f) => /\.(mp3|m4a)$/.test(f)).sort()) {
  const x = decode(join(MUSIC, f));
  const r = findLoop(x, STARTS[f] || 0);
  if (!r) { console.log(`${f}: no loop found`); continue; }
  out.tracks[`assets/music/${f}`] = { loopStart: r.loopStart, loopEnd: r.loopEnd };
  console.log(`${f.padEnd(30)} ${r.length}s  loop ${r.loopStart}–${r.loopEnd}s (${(r.loopEnd - r.loopStart).toFixed(1)}s)  ${r.bpm} bpm  outro ${r.outro}s  match ${r.match}  phase ${r.phase}`);
  if (seams) {
    const dir = join(ROOT, "out", "loops");
    mkdirSync(dir, { recursive: true });
    const a = Math.round(r.loopStart * SR), b = Math.round(r.loopEnd * SR), Fx = Math.round(0.12 * SR);
    const pre = x.slice(b - 6 * SR, b);
    for (let i = 0; i < Fx; i++) { const t = (i + 0.5) / Fx; pre[pre.length - Fx + i] = pre[pre.length - Fx + i] * Math.cos(t * Math.PI / 2) + x[a - Fx + i] * Math.sin(t * Math.PI / 2); }
    const seam = new Float32Array(pre.length + 6 * SR);
    seam.set(pre); seam.set(x.slice(a, a + 6 * SR), pre.length);
    writeFileSync(join(dir, `${basename(f).replace(/\.\w+$/, "")}-seam.wav`), wav(seam));
  }
}
writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
console.log(`\nwrote ${OUT}`);
