// The social card (web/og-image.png, 1200x630): the cold open's map from the real game, menus hidden, with the title.
//
//   node tools/og-image.mjs [page URL]      # default: the published game
//
// Uses playwright-core with the installed Google Chrome, like tools/check-page.mjs (setup: cd tools && npm install).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "og-image.png");
const URL_ = process.argv[2] || "https://nick-milani.github.io/ausciv/";
const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio"] });
// Wider than the card, then cut from the left: the map sits right of centre and leaves room for the title.
const page = await browser.newPage({ viewport: { width: 1640, height: 630 } });
await page.goto(URL_, { waitUntil: "load" });
await page.waitForSelector(".intro-target:not(.waiting)", { state: "attached", timeout: 30000 });
await page.waitForTimeout(2500);
await page.evaluate(() => {
  // Only the map and the red target stay; the target's rings are held mid-pulse so every run looks the same.
  const target = document.querySelector(".intro-target");
  const style = document.createElement("style");
  style.textContent = `body * { visibility: hidden !important; } canvas, .intro-target, .intro-target *, .og-card, .og-card * { visibility: visible !important; }
    #minimap canvas, .minimap canvas { visibility: hidden !important; } .intro-target * { animation: none !important; opacity: 1 !important; }
    .intro-target i { transform: scale(1.5); opacity: .5 !important; }`;
  document.head.append(style);
  for (const c of document.querySelectorAll("canvas")) if (c.getBoundingClientRect().width < 600) c.style.setProperty("visibility", "hidden", "important");
  if (!target) throw new Error("no red target on the page");
  const card = document.createElement("div");
  card.className = "og-card";
  card.innerHTML = `<div style="position:fixed;inset:0;z-index:99998;pointer-events:none;background:linear-gradient(90deg,rgba(5,12,28,.96) 0,rgba(5,12,28,.86) 330px,rgba(5,12,28,0) 600px)"></div>
  <div style="position:fixed;left:56px;top:168px;width:440px;z-index:99999;font-family:'Avenir Next Condensed','DIN Alternate','Arial Narrow',sans-serif;color:#eafcff">
    <div style="font-size:112px;font-weight:800;letter-spacing:4px;line-height:1;text-shadow:0 0 26px rgba(60,220,255,.55)">AUSCIV</div>
    <div style="font-size:33px;font-weight:700;letter-spacing:3.5px;color:#ff5fd0;margin-top:8px">COMMAND &amp; COMPUTE</div>
    <div style="width:84px;height:4px;background:#ff8a3c;margin:26px 0"></div>
    <div style="font-size:33px;font-weight:500;line-height:1.25">Build Australia's AI,<br>from dirt to data centres.</div>
    <div style="font-size:25px;font-weight:600;color:#7fe9ff;margin-top:22px">Play free in your browser</div>
  </div>`;
  document.body.append(card);
});
await page.screenshot({ path: OUT, clip: { x: 0, y: 0, width: 1200, height: 630 } });
await browser.close();
console.log("wrote", OUT);
