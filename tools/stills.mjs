// Cutscene stills with Gemini (Google's image model): reads the shot lists in web/data/scenarios/*.json, makes one
// reference portrait per recurring character, then every shot, passing that character's portrait in with the prompt so
// faces and costumes stay the same from shot to shot. Every prompt ends with the look in web/data/cutscene-style.json. Images land in web/assets/cutscenes/ and each shot's "image"
// field is filled in, so the cutscene player picks them up (it falls back to the code-drawn placeholders).
//
//   node tools/stills.mjs                     # whatever is missing
//   node tools/stills.mjs --only twist        # one cutscene (twist | briefing | ending), or a cast name (HARROW)
//   node tools/stills.mjs --force             # redo even the ones that exist (with --only, just those)
//   node tools/stills.mjs --recast            # redo the character portraits too
//   node tools/stills.mjs --cast-only         # just the character portraits (check them before the shots)
//   node tools/stills.mjs --dry               # list what it would make, no calls
//   node tools/stills.mjs --heads             # the talking-head frames for the in-game cards (--only HARROW)
//   node tools/stills.mjs --edit assets/cutscenes/twist-5.jpg "the sign reads X"   # one change to an existing still
//
// The key: GEMINI_API_KEY in the environment or in ausciv/.env (gitignored). It is never printed. The model: the
// newest Gemini image model the key can use (GEMINI_IMAGE_MODEL to pin one).

import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "web");
const SCEN = join(WEB, "data", "scenarios");
const OUT = "assets/cutscenes"; // under web/
const API = "https://generativelanguage.googleapis.com/v1beta";
// The first four name their stills <cutscene>-<n>; every later campaign mission (data/campaigns.json) names them
// <scenario id>_<cutscene>-<n>, so two missions' "outro" scenes never share a file.
const LEGACY = ["prologue.json", "mission1.json", "ending.json", "ds-mission1.json"];
const CAMPAIGNS = JSON.parse(readFileSync(join(WEB, "data", "campaigns.json"), "utf8"));
const FILES = [...LEGACY, ...["collective", "deepseam"].flatMap((k) => CAMPAIGNS[k].missions.filter((m) => m.id).map((m) => `${m.id}.json`))]
  .filter((f, k, a) => a.indexOf(f) === k);
const LOOK = JSON.parse(readFileSync(join(WEB, "data", "cutscene-style.json"), "utf8")); // the look of every still

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;

function apiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  try {
    const env = readFileSync(join(ROOT, ".env"), "utf8");
    const m = env.match(/^\s*GEMINI_API_KEY\s*=\s*["']?([^"'\s]+)/m);
    if (m) return m[1];
  } catch { /* no .env */ }
  return null;
}

async function call(path, body, key) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(`${API}/${path}`, {
      method: body ? "POST" : "GET",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 4000 * (attempt + 1))); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${r.status} ${j.error?.message || r.statusText}`);
    return j;
  }
  throw new Error("gave up after retries (rate limit or server errors)");
}

async function pickModel(key) {
  if (process.env.GEMINI_IMAGE_MODEL) return process.env.GEMINI_IMAGE_MODEL;
  const { models = [] } = await call("models?pageSize=200", null, key);
  const names = models.filter((m) => /image/i.test(m.name) && /gemini/i.test(m.name) && (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""));
  const pref = ["gemini-3-pro-image", "gemini-2.5-flash-image"];
  for (const p of pref) { const hit = names.find((n) => n === p) || names.find((n) => n.startsWith(p)); if (hit) return hit; } // stable before preview
  if (names.length) return names.sort().reverse()[0];
  throw new Error("this key has no Gemini image model (set GEMINI_IMAGE_MODEL)");
}

// A {collective}, {deepseam} or {compact} in a shot prompt becomes that faction's fixed wardrobe (cutscene-style.json
// "factions"), so every crowd and crew of a side dresses the same from still to still.
const wardrobe = (prompt) => prompt.replace(/\{(\w+)\}/g, (m, k) => (LOOK.factions?.[k] ? `(${LOOK.factions[k]})` : m));

async function generate(model, key, prompt, refs = [], { aspect = "16:9", edit = null } = {}) {
  const parts = [];
  if (edit) {
    // An edit of an existing frame: same picture, one change (talking-head frames).
    parts.push({ inline_data: { mime_type: /\.jpe?g$/i.test(edit) ? "image/jpeg" : "image/png", data: readFileSync(join(WEB, edit)).toString("base64") } });
    parts.push({ text: `Edit this exact image. Change only this: ${prompt}. Keep everything else identical: the framing, pose, head position, lighting, background, costume and colours, so the two images can be flipped between like frames of a video.` });
    return image(await call(`models/${model}:generateContent`, {
      contents: [{ role: "user", parts }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: aspect } },
    }, key));
  }
  for (const ref of refs) {
    parts.push({ inline_data: { mime_type: "image/png", data: readFileSync(join(WEB, ref.path)).toString("base64") } });
    parts.push({ text: `Reference image above: ${ref.name}. Keep this exact character in the new image: the same face, skin tone, hair, build and costume.` });
  }
  parts.push({ text: `${wardrobe(prompt)}\n\n${LOOK.style}\n\n${LOOK.setting_rule} ${LOOK.rules}` });
  const res = await call(`models/${model}:generateContent`, {
    contents: [{ role: "user", parts }],
    generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: aspect } },
  }, key);
  return image(res);
}

function image(res) {
  const img = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData || p.inline_data);
  const data = img?.inlineData?.data || img?.inline_data?.data;
  if (!data) throw new Error(`no image returned (${res.candidates?.[0]?.finishReason || res.promptFeedback?.blockReason || "unknown"})`);
  return Buffer.from(data, "base64");
}

async function main() {
  const key = apiKey();
  if (!key && !flag("--dry")) {
    console.error("No Gemini key: add GEMINI_API_KEY=... to ausciv/.env (gitignored) or export it, then run this again.");
    process.exit(2);
  }
  const model = flag("--dry") ? "(dry run)" : await pickModel(key);
  console.log(`model: ${model}`);
  mkdirSync(join(WEB, OUT, "cast"), { recursive: true });
  const docs = FILES.map((f) => ({ f, d: JSON.parse(readFileSync(join(SCEN, f), "utf8")) }));

  // --edit <path under web/> "<change>": the same still with one change (a renamed sign, say). The picture is written
  // back in place; a .jpg is re-encoded by macOS sips.
  if (flag("--edit")) {
    const rel = args[args.indexOf("--edit") + 1], change = args[args.indexOf("--edit") + 2];
    if (!rel || !change) { console.error('usage: --edit <path under web/> "<change>"'); process.exit(2); }
    const png = await generate(model, key, change, [], { edit: rel });
    const dest = join(WEB, rel);
    if (/\.jpe?g$/i.test(rel)) {
      const tmp = dest.replace(/\.jpe?g$/i, ".edit.png");
      writeFileSync(tmp, png);
      execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "88", tmp, "--out", dest], { stdio: "ignore" });
      unlinkSync(tmp);
    } else writeFileSync(dest, png);
    console.log(`edited ${rel}`);
    return;
  }

  // 0. --heads: the talking-head frames for the in-game cards (web/assets/heads/<name>-<frame>.png).
  if (flag("--heads")) {
    const H = LOOK.heads;
    mkdirSync(join(WEB, "assets", "heads"), { recursive: true });
    const castRefs = {};
    for (const { d } of docs) for (const [name, c] of Object.entries(d.cast || {})) if (c.ref) castRefs[name] = { name: c.description.split(":")[0], path: c.ref };
    for (const [name, h] of Object.entries(H.chars)) {
      if (only && only !== name) continue;
      const base = `assets/heads/${name.toLowerCase()}-base.png`;
      const have = (pth) => existsSync(join(WEB, pth)) || existsSync(join(WEB, pth.replace(/\.png$/, ".jpg")));
      if ((!have(base) || flag("--force")) && !existsSync(join(WEB, base))) {
        if (have(base) && !flag("--force")) continue;
        console.log(`head  ${name} base`);
        if (!flag("--dry")) writeFileSync(join(WEB, base), await generate(model, key, h.prompt, h.cast && castRefs[h.cast] ? [castRefs[h.cast]] : [], { aspect: "1:1" }));
      }
      const edits = h.cast ? H.edits : H.core_edits;
      for (const [fr, change] of Object.entries(edits)) {
        const path = `assets/heads/${name.toLowerCase()}-${fr}.png`;
        if (have(path) && !flag("--force")) continue;
        console.log(`head  ${name} ${fr}`);
        if (!flag("--dry")) writeFileSync(join(WEB, path), await generate(model, key, change.replace(/\bthe (mouth|eyes|eyebrows)/, `${h.who} $1`), [], { aspect: "1:1", edit: base }));
      }
    }
    return console.log("heads done");
  }

  // 1. The cast: one reference portrait per character, shared by every scenario.
  const cast = {};
  for (const { d } of docs) for (const [name, c] of Object.entries(d.cast || {})) cast[name] ??= c;
  for (const [name, c] of Object.entries(cast)) {
    const path = `${OUT}/cast/${name.toLowerCase()}.png`;
    const want = flag("--recast") || (only === name) || !existsSync(join(WEB, path));
    if (want) {
      console.log(`cast  ${name}`);
      if (!flag("--dry")) writeFileSync(join(WEB, path), await generate(model, key, c.ref_prompt));
    }
    c.ref = path;
  }
  for (const { d } of docs) for (const name of Object.keys(d.cast || {})) d.cast[name].ref = cast[name].ref;
  if (flag("--cast-only")) {
    if (!flag("--dry")) for (const { f, d } of docs) writeFileSync(join(SCEN, f), JSON.stringify(d, null, 2) + "\n");
    return console.log("cast done");
  }

  // 2. The shots.
  let made = 0, failed = 0;
  for (const { f, d } of docs) {
    for (const [id, scene] of Object.entries(d.cutscenes || {})) {
      if (only && only !== id && !cast[only]) continue;
      for (const [k, s] of scene.shots.entries()) {
        if (s.generate === false || !s.prompt) continue;
        if (only && cast[only] && s.cast !== only) continue;
        // Made as PNG; the site ships them as JPEG (sips -s format jpeg), and either counts as done.
        const stem = LEGACY.includes(f) ? id : `${d.id}_${id}`;
        const jpg = `${OUT}/${stem}-${k + 1}.jpg`, path = `${OUT}/${stem}-${k + 1}.png`;
        if (existsSync(join(WEB, jpg)) && !flag("--force")) { s.image = jpg; continue; }
        s.image = path;
        if (existsSync(join(WEB, path)) && !flag("--force")) continue;
        console.log(`shot  ${id} ${k + 1}/${scene.shots.length}${s.cast ? ` (with ${s.cast})` : ""}`);
        if (flag("--dry")) continue;
        try {
          const refs = s.cast && cast[s.cast] ? [{ name: cast[s.cast].description.split(":")[0], path: cast[s.cast].ref }] : [];
          writeFileSync(join(WEB, path), await generate(model, key, s.prompt, refs));
          made++;
        } catch (e) {
          failed++;
          s.image = existsSync(join(WEB, path)) ? path : null;
          console.log(`      failed: ${e.message}`);
        }
      }
    }
    if (!flag("--dry")) writeFileSync(join(SCEN, f), JSON.stringify(d, null, 2) + "\n");
  }
  console.log(`\nstills: ${made} made, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => { console.error(`stills: ${e.message}`); process.exit(1); });
