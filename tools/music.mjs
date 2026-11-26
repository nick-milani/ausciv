// Music with Lyria (Google's music model, through the Gemini API): writes takes of a cue to web/assets/music/ for Nick
// to pick by ear. The key: GEMINI_API_KEY in the environment or ausciv/.env (never printed).
//
//   node tools/music.mjs <name> "<prompt>" [takes=2]     → web/assets/music/<name>-take1.<ext>, -take2 …
//   GEMINI_MUSIC_MODEL pins a model (default: the newest lyria-* the key can use).

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "web", "assets", "music");
const API = "https://generativelanguage.googleapis.com/v1beta";

function apiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  try { return readFileSync(join(ROOT, ".env"), "utf8").match(/^\s*GEMINI_API_KEY\s*=\s*["']?([^"'\s]+)/m)?.[1] || null; } catch { return null; }
}
async function call(path, body, key) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(`${API}/${path}`, { method: body ? "POST" : "GET", headers: { "x-goog-api-key": key, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 5000 * (attempt + 1))); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${r.status} ${j.error?.message || r.statusText}`);
    return j;
  }
  throw new Error("gave up after retries");
}
const EXT = { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/ogg": "ogg" };

const [name, prompt, takesArg] = process.argv.slice(2);
if (!name || !prompt) { console.error('usage: node tools/music.mjs <name> "<prompt>" [takes]'); process.exit(2); }
const key = apiKey();
if (!key) { console.error("No Gemini key (GEMINI_API_KEY in ausciv/.env)."); process.exit(2); }
let model = process.env.GEMINI_MUSIC_MODEL;
if (!model) {
  const { models = [] } = await call("models?pageSize=300", null, key);
  const names = models.filter((m) => /^models\/lyria/.test(m.name) && (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.slice(7));
  model = names.find((n) => !/preview|clip/.test(n)) || names.find((n) => /pro/.test(n)) || names[0];
}
console.log(`model: ${model}`);
mkdirSync(OUT, { recursive: true });
for (let k = 1; k <= (+takesArg || 2); k++) {
  const res = await call(`models/${model}:generateContent`, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ["AUDIO"] },
  }, key);
  const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData || p.inline_data);
  const data = part?.inlineData || part?.inline_data;
  if (!data) { console.log(`take ${k}: no audio (${res.candidates?.[0]?.finishReason || res.promptFeedback?.blockReason || "unknown"})`); continue; }
  const file = join(OUT, `${name}-take${k}.${EXT[data.mimeType || data.mime_type] || "bin"}`);
  writeFileSync(file, Buffer.from(data.data, "base64"));
  console.log(`take ${k}: ${file.replace(ROOT + "/", "")} (${(Buffer.byteLength(data.data, "base64") / 1e6).toFixed(1)} MB, ${data.mimeType || data.mime_type})`);
}
