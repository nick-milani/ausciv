// Keyboard & mouse cheat-sheet.
import { icon } from "../ui/icon.js";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const MOD = isMac ? "⌘" : "Ctrl";

const ROWS = [
  ["Move", [
    [["Drag", "←↑→↓", "WASD"], "Pan the map"],
    [["Scroll", "+", "–"], "Zoom in and out"],
    [["Double-click"], "Zoom in on a spot"],
    [["Two fingers"], "Pinch to zoom, drag to pan (touch)"],
    [["Minimap"], "Click or drag to jump"],
  ]],
  ["Explore", [
    [["Click city"], "Open the city screen"],
    [["Click land"], "Open that state"],
    [["/", `${MOD} K`], "Search cities and states"],
    [["H"], "Hologram command layer on or off"],
    [["P"], "90s colour palette on or off"],
  ]],
  ["Battle", [
    [["Click"], "Select a unit (Shift adds or removes)"],
    [["Drag"], "Scroll the battle map (or right-drag)"],
    [["Shift", "Drag"], "Box-select units"],
    [["Right-click"], "Move here (on an enemy: go to it)"],
    [[`${MOD} 1–9`, "1–9"], "Set / select a control group (twice: centre)"],
    [["E", "T", "R", "G"], "Army · Attack · Defend base · Stop"],
    [["H", "Home"], "Jump to your base"],
    [["Space"], "Jump to the last alert"],
    [["Q", "Double-click"], "Select every unit of that type on screen"],
    [[`${MOD} A`], "Select all your units on screen"],
    [["X"], "Scatter"],
    [["B", "Double-click"], "Deploy the mobile camp"],
    [["C"], "Send the selected haul crawlers back to harvesting"],
    [["V"], "Repair the selected buildings"],
    [["U"], "Unload a barge onto the nearest beach"],
    [["F"], "Game speed: 1×, 2×, 4×"],
    [["O"], "Objectives: fold to an icon, or open"],
    [["Shift 1–9", "Alt 1–9"], "Add to a group · centre on a group"],
    [["F1–F4", `${MOD} F1–F4`], "Jump to · save a camera view"],
    [["Tab"], "Next build tab (Shift: previous)"],
    [["Delete ×2"], "Sell the selected building"],
    [["Pause", "Esc"], "Pause · the menu"],
    [["Sidebar"], "Click an icon to build, READY to place, right-click to cancel"],
    [["Right-click enemy"], "Attack it (lobbyists capture buildings)"],
  ]],
  ["Panels", [
    [["?"], "This help"],
    [["Esc"], "Close help, search, then the panel"],
  ]],
];

// On a touch screen (a phone or tablet) the help is about fingers, not keys and mice.
const TOUCH_ROWS = [
  ["Touch", [
    [["Drag"], "Move around the map"],
    [["Pinch"], "Zoom in and out"],
    [["Tap"], "Select a unit or a building"],
    [["Tap the ground"], "Move what you have selected"],
    [["Tap an enemy"], "Attack it (a lobbyist buys a building instead)"],
    [["Hold", "Drag"], "Draw a box to select several units"],
    [["Double-tap"], "Select every unit of that type; deploy the mobile camp"],
  ]],
  ["Battle", [
    [["Build"], "Open the build drawer: tap an icon, then READY, then the spot"],
    [["Army"], "Select all your fighters"],
    [["Attack"], "Send them in: they pick their own targets"],
    [["Defend base"], "Bring them home"],
    [["Objectives"], "Tap to show or hide the mission's goals"],
    [["☰"], "The menu: save, load, restart, the campaign map"],
  ]],
  ["Map", [
    [["Tap a city"], "Open the city screen"],
    [["Tap a marker"], "Open that mission's briefing"],
  ]],
];
const touchScreen = () => { try { return matchMedia("(pointer: coarse)").matches; } catch { return false; } };

export function initHelp() {
  const modal = document.getElementById("help");
  if (!modal) return { open() {}, close() {}, get isOpen() { return false; } };
  const card = modal.querySelector(".help-card");
  let restore = null;
  card.innerHTML = `
    <button class="icon-btn help-close" data-close aria-label="Close help">${icon("close", "✕", { size: 13 })}</button>
    <h2 id="help-title">${icon("help", "?", { size: 22 })}<span>Controls</span></h2>
    <div class="help-cols">${(touchScreen() ? TOUCH_ROWS : ROWS).map(([title, rows]) => `
      <section><h3>${title}</h3>${rows.map(([keys, what]) => `
        <div class="help-row"><span class="keys">${keys.map((k) => `<kbd>${k}</kbd>`).join("")}</span><span>${what}</span></div>`).join("")}
      </section>`).join("")}</div>
    <p class="help-foot">The link in the address bar always reopens this exact view.
      Source code: <a href="ausciv-source.zip" download>ausciv-source.zip</a> (MIT; run it with uv, see its README).
      Map engine forked from <a href="https://karpathy.ai/usaciv" target="_blank" rel="noopener">usaciv</a> by Andrej Karpathy, MIT licence.</p>`;

  const close = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    if (restore && document.contains(restore)) restore.focus();
    restore = null;
  };
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest("[data-close]")) close();
  });
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault(); // the only focusable control is the close button
    card.querySelector("[data-close]").focus();
  });

  return {
    open() {
      if (!modal.hidden) return;
      restore = document.activeElement;
      modal.hidden = false;
      card.querySelector("[data-close]").focus();
    },
    close,
    toggle() { modal.hidden ? this.open() : close(); },
    get isOpen() { return !modal.hidden; },
  };
}
