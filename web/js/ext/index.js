// Extension loader. Each entry is a folder under web/js/ext/ whose index.js exports install(app) (sync or async).
// `app` is the API object built in main.js (also window.__app). A missing folder is fine: it is reported with
// console.info and skipped, so an extension can be left out without breaking the app. A failing install() is logged
// as an error and does not stop the others. Modules are fetched in parallel and installed in list order.
// AUSCIV M0: the City View and Advisors were removed. layers/ (roads, rail, ports, forts, wonders, trade routes) is
// kept for its art and the dev gallery, but not installed: its US data files are gone. The game's own extension
// is added here from M2. hologram/: the cyan command layer over the map (H).
// retro/: the mid-90s digitised look, a 256-colour ramp palette at full resolution (P); installed after the
// hologram so it quantises the finished map. battle/: battle mode, the RTS on a mission's 1 km battle map (#battle=m2-test).
// campaign/: the M5 flow (cold open, cutscenes, campaign map, briefing, menu, ending); after battle/, which it drives.
const MODULES = ["./hologram/index.js", "./retro/index.js", "./battle/index.js", "./campaign/index.js"];

export async function installExtensions(app, list = MODULES) {
  const loads = list.map((spec) => import(spec).then((m) => ({ m }), (err) => ({ err })));
  const installed = [];
  for (let k = 0; k < list.length; k++) {
    const spec = list[k];
    const { m, err } = await loads[k];
    if (err) {
      console.info(`extension ${spec} not loaded (${err.message || err})`);
      continue;
    }
    if (typeof m.install !== "function") {
      console.info(`extension ${spec} has no install(app); skipped`);
      continue;
    }
    try {
      await m.install(app);
      installed.push(spec);
    } catch (e) {
      console.error(`extension ${spec} failed to install`, e);
    }
  }
  app.extensions = installed;
  app.emit?.("extensions", installed);
  return installed;
}
