// Visual check: renders the strategic map at four zoom levels, a cutscene at two screen sizes and the art gallery,
// saves the screenshots, and fails if a render is blank (one flat colour), a cutscene frame leaves the 256-colour
// palette, or the page logs an error. Look at the images after art changes.
//
//   node tools/screenshots.mjs                 # → out/shots/*.png
//   node tools/screenshots.mjs --out some/dir
//
// Uses playwright-core with the installed Google Chrome, like tools/check-page.mjs (setup: cd tools && npm install).
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const WEB = resolve(fileURLToPath(new URL("../web/", import.meta.url)));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };

// Four zoom levels over the same spot (the Pilbara, mission 1), plus the national view. scale = px per km.
const VIEWS = [
  { name: "map-0-nation", scale: null },
  { name: "map-1-far", scale: 0.45 },
  { name: "map-2-mid", scale: 1.0 },
  { name: "map-3-near", scale: 2.2 },
  { name: "map-4-close", scale: 5.0 },
];
const FOCUS = [118.0, -21.6]; // lon, lat: the Hamersley Range

function serve() {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = normalize(join(WEB, path.endsWith("/") ? path + "index.html" : path));
    if (file !== WEB && !file.startsWith(WEB + sep)) return res.writeHead(403).end();
    try {
      res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" }).end(await readFile(file));
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

/** Not blank: the screenshot's canvas has more than a handful of distinct colours. */
async function distinctColours(page) {
  return page.evaluate(() => {
    const c = document.getElementById("map") || document.querySelector("canvas");
    if (!c) return 0;
    const g = c.getContext("2d");
    const { width: w, height: h } = c;
    const d = g.getImageData(0, 0, w, h).data;
    const seen = new Set();
    for (let k = 0; k < d.length && seen.size < 200; k += 4 * 997) seen.add((d[k] << 16) | (d[k + 1] << 8) | d[k + 2]);
    return seen.size;
  });
}

async function main() {
  const args = process.argv.slice(2);
  const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : "out/shots";
  await mkdir(out, { recursive: true });
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const problems = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on("console", (m) => { if (m.type() === "error") problems.push(`console error: ${m.text()}`); });
    page.on("pageerror", (e) => problems.push(`uncaught: ${e.message}`));
    // "#map": any hash skips the cold open (a bare link lands in the prologue's battle).
    await page.goto(base + "#map", { waitUntil: "load" });
    await page.waitForFunction(() => !document.getElementById("loading"), null, { timeout: 30000 });
    for (const v of VIEWS) {
      await page.evaluate(({ v, focus }) => {
        const a = window.__app;
        if (v.scale == null) return a.home();
        // Albers forward for the focus point, via the world's projection (the same maths as pipeline/core/geo.py).
        const p = a.w.raw.projection, al = p.albers, RAD = Math.PI / 180, RE = 6371.0088;
        const n = (Math.sin(al.lat1 * RAD) + Math.sin(al.lat2 * RAD)) / 2;
        const c = Math.cos(al.lat1 * RAD) ** 2 + 2 * n * Math.sin(al.lat1 * RAD);
        const rho0 = (RE * Math.sqrt(c - 2 * n * Math.sin(al.lat0 * RAD))) / n;
        const rho = (RE * Math.sqrt(c - 2 * n * Math.sin(focus[1] * RAD))) / n, th = n * (focus[0] - al.lon0) * RAD;
        const X = rho * Math.sin(th), Y = rho0 - rho * Math.cos(th);
        a.flyTo(X - p.min_x + p.margin, p.max_y - Y + p.margin, v.scale, 0);
      }, { v, focus: FOCUS });
      await page.waitForTimeout(2200);
      const file = join(out, `${v.name}.png`);
      await page.screenshot({ path: file });
      const colours = await distinctColours(page);
      if (colours < 20) problems.push(`${v.name}: looks blank (${colours} colours)`);
      console.log(`  ${file} (${colours >= 200 ? "200+" : colours} colours)`);
    }
    // The cutscene filter (M5) at two screen sizes: every frame must be a 320×200 image in at most 256 colours.
    for (const [name, vp] of [["cutscene-desktop", { width: 1280, height: 800 }], ["cutscene-phone", { width: 390, height: 844 }]]) {
      const cp = await browser.newPage({ viewport: vp });
      cp.on("pageerror", (e) => problems.push(`uncaught: ${e.message}`));
      await cp.goto(base + "#cutscene=twist", { waitUntil: "load" });
      await cp.waitForSelector(".cutscene canvas", { timeout: 30000 });
      await cp.waitForTimeout(2500);
      const file = join(out, `${name}.png`);
      await cp.screenshot({ path: file });
      const info = await cp.evaluate(() => {
        const c = document.querySelector(".cutscene canvas");
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        const seen = new Set();
        for (let i = 0; i < d.length; i += 4) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
        const r = c.getBoundingClientRect();
        return { w: c.width, h: c.height, colours: seen.size, shown: r.width > 200 && r.height > 100 };
      });
      if (info.w !== 320 || info.h !== 200) problems.push(`${name}: frame is ${info.w}×${info.h}, not 320×200`);
      if (info.colours > 256 || info.colours < 8) problems.push(`${name}: ${info.colours} colours (want 8–256)`);
      if (!info.shown) problems.push(`${name}: the cutscene screen is too small`);
      console.log(`  ${file} (${info.colours} colours)`);
      await cp.close();
    }
    await page.goto(base + "dev/art.html", { waitUntil: "load" });
    await page.waitForTimeout(5000);
    const file = join(out, "gallery.png");
    await page.screenshot({ path: file, fullPage: true });
    console.log(`  ${file}`);
  } finally {
    await browser.close();
    server.close();
  }
  for (const p of problems) console.log(`FAIL  ${p}`);
  console.log(`\nscreenshots: ${problems.length ? "FAIL" : "PASS"}`);
  process.exitCode = problems.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
