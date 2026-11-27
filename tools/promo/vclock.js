// A virtual clock for frame-exact capture (injected before any page script by tools/promo.mjs).
//
// The page's time stands still between steps: performance.now, Date.now, requestAnimationFrame, setTimeout,
// setInterval and requestIdleCallback all run on virtual time, and window.__vt.step(ms) moves it on: timers fall due
// in order, then one animation frame runs. CSS animations and transitions (the Web Animations the page has) are paused
// and seeked to virtual time on every step, so the DOM's cards, glitches and fades keep pace with the canvas too.
// Network loads, image decodes and promises still run in real time, between steps.
(() => {
  const realNow = performance.now.bind(performance);
  const realDateNow = Date.now;
  const date0 = realDateNow();
  const mc = new MessageChannel(), waiting = [];
  mc.port1.onmessage = () => waiting.shift()?.();
  const yieldTask = () => new Promise((r) => { waiting.push(r); mc.port2.postMessage(0); }); // a real macrotask turn
  const V = { t: realNow(), timers: [], seq: 1, raf: [], rafSeq: 1, anims: new WeakMap(), frames: 0 };
  performance.now = () => V.t;
  Date.now = () => date0 + V.t;

  const add = (fn, ms, args, every) => {
    const id = V.seq++;
    V.timers.push({ id, due: V.t + Math.max(0, +ms || 0), fn, args, every: every ? Math.max(1, +ms || 0) : 0 });
    return id;
  };
  const clear = (id) => { const k = V.timers.findIndex((t) => t.id === id); if (k >= 0) V.timers.splice(k, 1); };
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, args, false);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, args, true);
  window.clearTimeout = clear;
  window.clearInterval = clear;
  window.requestIdleCallback = (fn) => add(() => fn({ didTimeout: false, timeRemaining: () => 8 }), 1, [], false);
  window.cancelIdleCallback = clear;
  window.requestAnimationFrame = (fn) => { const id = V.rafSeq++; V.raf.push({ id, fn }); return id; };
  window.cancelAnimationFrame = (id) => { const k = V.raf.findIndex((r) => r.id === id); if (k >= 0) V.raf.splice(k, 1); };

  const run = (fn, args) => {
    try { typeof fn === "function" ? fn(...(args || [])) : (0, eval)(String(fn)); }
    catch (e) { console.error(e); }
  };

  /** Pause every Web Animation and set it to where virtual time says it is. */
  function seekAnimations() {
    if (!document.getAnimations) return;
    for (const a of document.getAnimations()) {
      let born = V.anims.get(a);
      if (born == null) {
        born = V.t - (a.currentTime || 0);
        V.anims.set(a, born);
        try { a.pause(); } catch { /* finished or idle */ }
      }
      try { a.currentTime = (V.t - born) * (a.playbackRate || 1); } catch { /* fine */ }
    }
  }

  /** Move time on by ms: due timers fire in order (an interval may fire several times), then one frame. */
  async function step(ms) {
    const end = V.t + ms;
    for (let n = 0; n < 20000; n++) { // a runaway zero-delay loop can't hang the step
      let next = null;
      for (const t of V.timers) if (t.due <= end && (!next || t.due < next.due || (t.due === next.due && t.id < next.id))) next = t;
      if (!next) break;
      V.t = Math.max(V.t, next.due);
      if (next.every) next.due += next.every; else clear(next.id);
      run(next.fn, next.args);
      await yieldTask(); // let promise chains (await sleep) run between timers
    }
    V.t = end;
    const q = V.raf;
    V.raf = [];
    for (const r of q) run(r.fn, [V.t]);
    seekAnimations();
    V.frames++;
    await yieldTask();
  }

  window.__vt = { step, yieldTask, get t() { return V.t; }, get frames() { return V.frames; }, realNow };
})();
