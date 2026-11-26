// Unit voice lines with Gemini text-to-speech: reads web/data/voices.json, speaks every line in its unit's voice and
// acting direction, and writes web/assets/voices/<unit>-<event>-<n>.m4a (AAC, via macOS afconvert) plus a manifest.
//
//   node tools/voices.mjs              # whatever is missing
//   node tools/voices.mjs --force      # redo all (with --only <unit>, just that unit)
//   node tools/voices.mjs --dry        # list, no calls
//
// The key: GEMINI_API_KEY in the environment or in ausciv/.env (gitignored); never printed.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "web");
const OUT = join(WEB, "assets", "voices");
const API = "https://generativelanguage.googleapis.com/v1beta";
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;

function apiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  try { return readFileSync(join(ROOT, ".env"), "utf8").match(/^\s*GEMINI_API_KEY\s*=\s*["']?([^"'\s]+)/m)?.[1] || null; } catch { return null; }
}

/** 16-bit little-endian mono PCM → a WAV file. */
function wav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function speak(key, model, voice, direction, line) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(`${API}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        // The acting direction as a bracketed tag (a spelled-out "Say it as ..." gets read aloud).
        contents: [{ role: "user", parts: [{ text: `[${direction}, short and punchy] ${line}` }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      }),
    });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 5000 * (attempt + 1))); continue; }
    const j = await r.json();
    if (!r.ok) throw new Error(`${r.status} ${j.error?.message || ""}`);
    const part = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
    if (!part) throw new Error(`no audio (${j.candidates?.[0]?.finishReason || "unknown"})`);
    const rate = +(/rate=(\d+)/.exec(part.inlineData.mimeType || "")?.[1] || 24000);
    const pcm = Buffer.from(part.inlineData.data, "base64");
    // An acknowledgement is a second or three; a long clip means the model read the direction aloud: ask again.
    if (pcm.length / 2 / rate > 4.5 && attempt < 4) continue;
    return wav(pcm, rate);
  }
  throw new Error("gave up after retries");
}

async function main() {
  const V = JSON.parse(readFileSync(join(WEB, "data", "voices.json"), "utf8"));
  const key = apiKey();
  if (!key && !flag("--dry")) { console.error("No Gemini key: add GEMINI_API_KEY=... to ausciv/.env"); process.exit(2); }
  mkdirSync(OUT, { recursive: true });
  const manifest = { version: 1, units: {} };
  let made = 0, failed = 0;
  for (const [unit, u] of Object.entries(V.units)) {
    manifest.units[unit] = {};
    let n = 0;
    for (const ev of ["select", "move", "attack", "death"]) {
      if (!u[ev]?.length) continue;
      manifest.units[unit][ev] = [];
      for (const [k, line] of (u[ev] || []).entries()) {
        const name = `${unit}-${ev}-${k + 1}.m4a`;
        const path = join(OUT, name);
        const voice = u.voices[n++ % u.voices.length];
        if (existsSync(path) && !(flag("--force") && (!only || only === unit))) { manifest.units[unit][ev].push(`assets/voices/${name}`); continue; }
        if (only && only !== unit) continue;
        console.log(`voice ${unit} ${ev} ${k + 1}: ${voice} "${line}"`);
        if (flag("--dry")) continue;
        try {
          const tmp = path.replace(/\.m4a$/, ".wav");
          const dir = ev === "death" ? `${u.direction}, cut down in battle: a short, comic, over-the-top cartoon death cry` : u.direction;
          writeFileSync(tmp, await speak(key, V.model, voice, dir, line));
          execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "64000", tmp, path]);
          rmSync(tmp);
          manifest.units[unit][ev].push(`assets/voices/${name}`);
          made++;
        } catch (e) {
          failed++;
          console.log(`      failed: ${e.message}`);
        }
      }
    }
  }
  // Faction announcers: one voice per faction, files announcer-<faction>-<event>-<n>.m4a.
  manifest.announcers = {};
  for (const [fac, u] of Object.entries(V.announcers || {})) {
    manifest.announcers[fac] = {};
    let n = 0;
    for (const ev of ["ready"]) {
      if (!u[ev]?.length) continue;
      manifest.announcers[fac][ev] = [];
      for (const [k, line] of u[ev].entries()) {
        const name = `announcer-${fac}-${ev}-${k + 1}.m4a`, path = join(OUT, name), voice = u.voices[n++ % u.voices.length];
        if (existsSync(path) && !(flag("--force") && (!only || only === fac))) { manifest.announcers[fac][ev].push(`assets/voices/${name}`); continue; }
        if (only && only !== fac) continue;
        console.log(`announcer ${fac} ${ev} ${k + 1}: ${voice} "${line}"`);
        if (flag("--dry")) continue;
        try {
          const tmp = path.replace(/\.m4a$/, ".wav");
          writeFileSync(tmp, await speak(key, V.model, voice, u.direction, line));
          execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "64000", tmp, path]);
          rmSync(tmp);
          manifest.announcers[fac][ev].push(`assets/voices/${name}`);
          made++;
        } catch (e) {
          failed++;
          console.log(`      failed: ${e.message}`);
        }
      }
    }
  }
  if (!flag("--dry")) writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
  console.log(`\nvoices: ${made} made, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}
main().catch((e) => { console.error(`voices: ${e.message}`); process.exit(1); });
