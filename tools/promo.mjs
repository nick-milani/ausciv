// The AUSCIV RMX promo: capture the game frame by frame, headless, then cut the trailer in the browser.
//
//   node tools/promo.mjs capture                 # every take → out/promo/takes/<take>/00000.jpg … (30 fps)
//   node tools/promo.mjs capture --only coldopen,portland
//   node tools/promo.mjs cut                     # the edit → out/promo/ausciv-rmx.mp4 (1920×1080; and
//                                                #   ausciv-rmx-vertical.mp4, 1080×1920, untested)
//   node tools/promo.mjs cut --draft             # a quick, small draft (960×540, every other frame)
//   node tools/promo.mjs cut --only landscape    # or vertical
//   node tools/promo.mjs sheet --take beasts --every 24        # a contact sheet of a take's frames
//   node tools/promo.mjs stills --every 1.5      # stills of the cut → out/promo/stills/, and sheet-cut.jpg
//                                                # (headless Chrome can't decode H.264: review the cut this way)
//
// Capture: the page runs on a virtual clock (tools/promo/vclock.js), so every frame is exact whatever the machine's
// speed; the takes (tools/promo/takes.mjs) script the game: hashes, clicks, the camera, AI on both sides. Cut: a
// headless page (tools/promo/editor.html) lays the takes out per tools/promo/edit.mjs, draws the captions and cards,
// encodes H.264 + AAC with WebCodecs and writes the MP4 with usaciv's muxer (web/dev/trailer/mp4.js). The music is
// one of the game's own songs (web/assets/music). Nothing to install beyond tools/ (cd tools && npm install).
// Local only: tools/ is never shipped.
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rm, readdir } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { TAKES } from "./promo/takes.mjs";

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const WEB = join(ROOT, "web");
const OUT = join(ROOT, "out", "promo");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const FPS = 30;
const DPR = 2; // capture at 2× (3840×2160) and downsample in the edit: supersampled, and crops stay sharp
const CLEAN = `#topbar, .battle-sidebar, .battle-hud, .battle-mission, .battle-callout, .battle-radio, .battle-demo, .battle-restore,
  #minimap-wrap, #btn-minimap, #lens-area, #toast, .toast, .cs-skip { display: none !important; }`;
const W = 1920, H = 1080;

/** Serves web/ at /, tools/promo/ at /__promo/ and out/promo/ at /__out/; POST /__out/<path> writes a file there. */
function serve() {
  const mounts = [["/__promo/", join(ROOT, "tools", "promo")], ["/__out/", OUT], ["/", WEB]];
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const [pre, dir] = mounts.find(([p]) => path.startsWith(p));
    const rel = path.slice(pre.length);
    const file = normalize(join(dir, rel.endsWith("/") || rel === "" ? rel + "index.html" : rel));
    if (file !== dir && !file.startsWith(dir + sep)) return res.writeHead(403).end();
    if (req.method === "POST" && pre === "/__out/") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      await mkdir(resolve(file, ".."), { recursive: true });
      await writeFile(file, Buffer.concat(chunks));
      return res.writeHead(200).end("ok");
    }
    let body;
    try { body = await readFile(file); } catch { return res.writeHead(404).end(); }
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-store" }).end(body);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

/** The director's handle on one page: virtual-time steps, recording, clicks and page code. */
function director(page, cdp, base, take) {
  const dir = join(OUT, "takes", take);
  let shot = 0, rec = null;
  const d = {
    base,
    page,
    /** Open the game at a hash (or none) on a fresh virtual clock; waits for the loading screen to go. */
    async open(hash = "", { storage, clean = true } = {}) {
      await page.goto(base + "__promo/blank.html");
      await page.evaluate((s) => {
        localStorage.clear(); sessionStorage.clear();
        localStorage.setItem("ausciv.res2", "2"); // full resolution (2×): never step the canvas down
        for (const [k, v] of Object.entries(s || {})) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
      }, storage);
      await page.goto(base + (hash ? "#" + hash : ""), { waitUntil: "load" });
      await d.until(() => !document.getElementById("loading") && window.__app, { max: 900 });
      await page.evaluate(() => { window.__app.setPixelRatioCap?.(2); window.__app.setPixelRatioCap = () => {}; }); // pinned at 2×
      // Clean plates (like usaciv's trailer): none of the game's chrome, just the picture.
      if (clean) await page.addStyleTag({ content: CLEAN });
    },
    /** Move virtual time on by ms in frames of 1/30 s (or `frame` ms), without recording. */
    async wait(ms, { frame = 1000 / FPS } = {}) {
      for (let t = 0; t < ms - 1e-6; t += frame) {
        await page.evaluate((f) => window.__vt.step(f), Math.min(frame, ms - t));
        if (rec) await snap();
      }
    },
    /** Step until a page condition holds (fn runs in the page); fails after `max` frames. */
    async until(fn, { max = 600, frame = 1000 / FPS, arg } = {}) {
      for (let k = 0; k < max; k++) {
        if (await page.evaluate(fn, arg).catch(() => false)) return k;
        await page.evaluate((f) => window.__vt?.step(f), frame).catch(() => {});
        if (rec) await snap();
      }
      throw new Error(`${take}: timed out waiting for ${fn}`);
    },
    /** Record `sec` seconds; `each(i, t)` runs in Node before every frame (camera moves and the like); `frame` ms of
     *  game time a frame (more than 1000/30 is fast motion). */
    async record(sec, each, { frame = 1000 / FPS } = {}) {
      await mkdir(dir, { recursive: true });
      const n = Math.round(sec * FPS);
      for (let i = 0; i < n; i++) {
        if (each) await each(i, i / FPS);
        await page.evaluate((f) => window.__vt.step(f), frame);
        await snap();
      }
    },
    /** Record everything from now until stop() (clicks, waits and untils included). */
    async start() { await mkdir(dir, { recursive: true }); rec = true; },
    stop() { rec = null; },
    eval: (fn, arg) => page.evaluate(fn, arg),
    /** Click an element (waits for it to exist). */
    async click(sel) {
      await d.until((s) => !!document.querySelector(s), { arg: sel });
      await page.evaluate((s) => document.querySelector(s).click(), sel);
      await page.evaluate(() => window.__vt.yieldTask());
    },
    /** Serve a changed copy of a scenario to this take only: fn(json) → json (the game's files are untouched). */
    async scenario(id, fn) {
      await page.route(`**/data/scenarios/${id}.json`, async (route) => {
        const json = JSON.parse(await readFile(join(WEB, "data", "scenarios", `${id}.json`), "utf8"));
        await route.fulfill({ contentType: "application/json", body: JSON.stringify(fn(json)) });
      });
    },
    get frames() { return shot; },
  };
  async function snap() {
    const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92, optimizeForSpeed: true });
    await writeFile(join(dir, String(shot++).padStart(5, "0") + ".jpg"), Buffer.from(data, "base64"));
  }
  return d;
}

async function capture(only) {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
  const clock = await readFile(join(ROOT, "tools", "promo", "vclock.js"), "utf8");
  let failed = 0;
  try {
    for (const [name, take] of Object.entries(TAKES)) {
      if (only && !only.includes(name)) continue;
      const t0 = Date.now();
      await rm(join(OUT, "takes", name), { recursive: true, force: true });
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
      await ctx.addInitScript(clock);
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
      const cdp = await ctx.newCDPSession(page);
      const d = director(page, cdp, base, name);
      try {
        await take(d);
        console.log(`  ${name}: ${d.frames} frames (${(d.frames / FPS).toFixed(1)} s) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${name}: ${e.message}`);
        await page.screenshot({ path: join(OUT, `fail-${name}.png`) }).catch(() => {});
      }
      for (const e of errors.slice(0, 5)) console.log(`  ${name} page error: ${e}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  process.exitCode = failed ? 1 : 0;
}

async function cut({ draft, only }) {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  // the takes' frame counts, so the edit can check its in and out points
  const takes = {};
  for (const t of await readdir(join(OUT, "takes")).catch(() => [])) {
    takes[t] = (await readdir(join(OUT, "takes", t))).filter((f) => f.endsWith(".jpg")).length;
  }
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on("console", (m) => console.log(`  [editor] ${m.text()}`));
    page.on("pageerror", (e) => console.log(`  [editor] uncaught: ${e.message}`));
    await page.goto(base + "__promo/editor.html", { waitUntil: "load" });
    for (const format of ["landscape", "vertical"]) {
      if (only && only !== format) continue;
      const t0 = Date.now();
      const file = `ausciv-rmx${format === "vertical" ? "-vertical" : ""}${draft ? "-draft" : ""}.mp4`;
      const r = await page.evaluate((o) => window.renderPromo(o), { format, draft: !!draft, takes, file });
      console.log(`  out/promo/${file}: ${r.seconds.toFixed(1)} s, ${(r.bytes / 1e6).toFixed(1)} MB, ${r.width}×${r.height} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

/** A contact sheet of a take's frames → out/promo/sheet-<take>.jpg (to look at a take without playing it). */
async function sheet(take, every, from, n, list, part = 1) {
  const server = await serve();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`http://127.0.0.1:${server.address().port}/__promo/sheet.html?take=${take}&every=${every}&from=${from}&n=${n}${list ? `&list=${list}` : ""}`);
    await page.waitForFunction(() => window.done);
    const file = join(OUT, `sheet-${list ? `cut-${part}` : take}.jpg`);
    await page.locator("canvas").screenshot({ path: file, type: "jpeg", quality: 80 });
    console.log(`  ${file}`);
  } finally {
    await browser.close();
    server.close();
  }
}

/** Review stills of the cut, every `every` seconds → out/promo/stills/<t>.jpg. */
async function stills(every, format = "landscape") {
  const server = await serve();
  const takes = {};
  for (const t of await readdir(join(OUT, "takes")).catch(() => [])) takes[t] = (await readdir(join(OUT, "takes", t))).filter((f) => f.endsWith(".jpg")).length;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.log(`  [editor] uncaught: ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.address().port}/__promo/editor.html`, { waitUntil: "load" });
    await page.waitForFunction(() => window.promoLength);
    const len = await page.evaluate(() => window.promoLength());
    const dir = join(OUT, "stills");
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    for (let T = 0; T < len; T += every) {
      const bytes = await page.evaluate((o) => window.stillPromo(o).then((u) => Array.from(u)), { T, format, takes });
      await writeFile(join(dir, `${format}-${T.toFixed(1).padStart(5, "0")}.jpg`), Buffer.from(bytes));
    }
    console.log(`  ${dir}`);
    const names = (await readdir(dir)).sort().map((f) => `stills/${f}`);
    for (let k = 0; k < names.length; k += 36) await sheet(null, 0, 0, 0, names.slice(k, k + 36).join(","), k / 36 + 1);
  } finally {
    await browser.close();
    server.close();
  }
}

const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
await mkdir(OUT, { recursive: true });
if (args[0] === "capture") await capture(opt("--only")?.split(","));
else if (args[0] === "cut") await cut({ draft: args.includes("--draft"), only: opt("--only") });
else if (args[0] === "sheet") await sheet(opt("--take"), +(opt("--every") || 30), +(opt("--from") || 0), +(opt("--n") || 36), opt("--list"), opt("--part") || 1);
else if (args[0] === "stills") await stills(+(opt("--every") || 2), opt("--format") || "landscape");
else console.log("usage: node tools/promo.mjs capture [--only a,b] | cut [--draft] [--only landscape|vertical]");
