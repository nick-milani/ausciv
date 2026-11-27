// Headless page check: serves web/ on a free local port, opens each page in headless Google Chrome (playwright-core,
// installed in tools/ only and never shipped) and fails on any console error, uncaught exception or failed request.
//
//   node tools/check-page.mjs                       # index.html and the art gallery
//   node tools/check-page.mjs index.html            # just these pages (paths under web/)
//   node tools/check-page.mjs --shots out/shots     # also save a screenshot of each page there
//
// Setup once: (cd tools && npm install). Uses the installed Google Chrome (channel "chrome"), so no browser download.
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const WEB = resolve(fileURLToPath(new URL("../web/", import.meta.url)));
const DEFAULT_PAGES = ["index.html", "index.html#battle=m2-test", "index.html#battle=m3-test", "index.html#battle=m4-test",
  "index.html#battle=mission1", "index.html#battle=ending", "index.html#battle=portland", "index.html#battle=ds-portland", "index.html#campaign=1", "index.html#cutscene=twist", "dev/art.html"];
const READY_TIMEOUT_MS = 30000;
const SETTLE_MS = 1500; // after the page says it is ready: lazy loads, extensions and the first frames
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".zip": "application/zip", ".ico": "image/x-icon",
};

function parseArgs(argv) {
  const pages = [];
  let shots = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--shots") shots = argv[++i];
    else pages.push(argv[i]);
  }
  return { pages: pages.length ? pages : DEFAULT_PAGES, shots };
}

function serve() {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = normalize(join(WEB, path.endsWith("/") ? path + "index.html" : path));
    if (file !== WEB && !file.startsWith(WEB + sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" }).end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

// A page is ready when its loading screen is gone (index.html) or, for pages without one, when it has loaded.
async function waitReady(page) {
  await page.waitForLoadState("load", { timeout: READY_TIMEOUT_MS });
  await page.waitForFunction(() => !document.getElementById("loading") || document.getElementById("loading").classList.contains("error"),
    null, { timeout: READY_TIMEOUT_MS });
  await page.waitForTimeout(SETTLE_MS);
}

async function checkPage(browser, base, path, shots) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`uncaught: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`request failed: ${r.url()} (${r.failure()?.errorText})`));
  page.on("response", (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  try {
    await page.goto(base + path, { waitUntil: "domcontentloaded", timeout: READY_TIMEOUT_MS });
    await waitReady(page);
    const loadError = await page.evaluate(() => document.getElementById("loading")?.textContent || "");
    if (loadError) problems.push(`loading screen shows an error: ${loadError}`);
  } catch (e) {
    problems.push(`did not become ready: ${e.message.split("\n")[0]}`);
  }
  if (shots) {
    await mkdir(shots, { recursive: true });
    const file = join(shots, path.replace(/[\/.]+/g, "-").replace(/-html$/, "") + ".png");
    await page.screenshot({ path: file }).catch(() => {});
    console.log(`  screenshot: ${file}`);
  }
  await page.close();
  return problems;
}

async function main() {
  const { pages, shots } = parseArgs(process.argv.slice(2));
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  let failed = 0;
  try {
    for (const path of pages) {
      const problems = await checkPage(browser, base, path, shots);
      console.log(`${problems.length ? "FAIL" : "PASS"}  ${path}`);
      for (const p of problems) console.log(`      ${p}`);
      if (problems.length) failed++;
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`\npage check: ${pages.length - failed} pass, ${failed} fail`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
