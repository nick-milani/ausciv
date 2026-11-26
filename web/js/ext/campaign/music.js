// A placeholder score, synthesised with Web Audio until Nick's tracks arrive (spec "Audio": industrial metal at a
// march, 120–130 BPM, the weight in the riffs, not the speed). An original riff: drop-D palm-muted chugs and power-chord
// stabs on a double-tracked, heavily distorted guitar, bass doubling the root, a kick that follows the chugs, snare on
// 2 and 4, a siren under the intro. Nothing is sampled or lifted from an existing song.
//
//   const m = createMusic()        m.start({fadeIn: 3})   m.stop({fadeOut: 2})   m.setLevel(0..1, secs)
//   m.muted / m.setMuted(bool)     m.needsGesture: true while the browser blocks audio until a click or key
//
// Browsers start audio only after a user gesture: start() resumes on the first click or key if it has to.

const BPM = 124;
const STEP = 60 / BPM / 4; // a sixteenth
const D2 = 73.42; // drop D
const NOTE = (semis) => D2 * 2 ** (semis / 12);

// Two bars of sixteenths. c = palm-muted chug on D, o<n> = open power chord n semitones up, - = rest.
const RIFF = [
  ["c", "c", "c", "-", "c", "c", "c", "-", "c", "c", "-", "c", "-", "c", "o5", "-"],
  ["c", "c", "c", "-", "c", "c", "c", "-", "c", "c", "-", "c", "o7", "-", "o5", "o3"],
  ["c", "c", "c", "-", "c", "c", "c", "-", "c", "c", "-", "c", "-", "c", "o5", "-"],
  ["o1", "-", "-", "o1", "-", "-", "o3", "-", "o5", "-", "c", "c", "c", "c", "c", "c"],
];
const MUTE_KEY = "ausciv.muted";

export function createMusic() {
  let ctx = null, master = null, bus = null, noise = null, guitars = [];
  let timer = 0, nextTime = 0, step = 0, playing = false, level = 0.55;
  let muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === "1"; } catch { /* fine */ }
  let gestureWait = null;

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    bus = ctx.createGain();
    bus.gain.value = 0.8;
    bus.connect(comp).connect(master).connect(ctx.destination);
    // White noise for the snare, hats and crash.
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Two guitar rigs (double-tracked, panned hard left and right): drive → cab (band-limit and a mid scoop).
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) { const x = (i / 1024) - 1; curve[i] = Math.tanh(x * 28) * 0.9; }
    guitars = [-0.8, 0.8].map((pan) => {
      const input = ctx.createGain();
      input.gain.value = 1.4;
      const pre = ctx.createBiquadFilter();
      pre.type = "highpass";
      pre.frequency.value = 110;
      const shaper = ctx.createWaveShaper();
      shaper.curve = curve;
      shaper.oversample = "2x";
      const cab = ctx.createBiquadFilter();
      cab.type = "lowpass";
      cab.frequency.value = 3600;
      cab.Q.value = 0.9;
      const scoop = ctx.createBiquadFilter();
      scoop.type = "peaking";
      scoop.frequency.value = 650;
      scoop.gain.value = -6;
      const out = ctx.createGain();
      out.gain.value = 0.22;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      input.connect(pre).connect(shaper).connect(cab).connect(scoop).connect(out).connect(p).connect(bus);
      return { input, detune: pan < 0 ? -9 : 7 };
    });
  }

  function guitar(t, semis, dur, palm) {
    for (const g of guitars) {
      const env = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = palm ? 750 : 5000;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(palm ? 0.9 : 0.75, t + 0.004);
      env.gain.exponentialRampToValueAtTime(0.001, t + dur);
      env.connect(lp).connect(g.input);
      for (const [iv, amp] of [[0, 1], [7, 0.7], [12, 0.45]]) {
        if (palm && iv === 12) continue;
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = NOTE(semis + iv);
        o.detune.value = g.detune;
        const a = ctx.createGain();
        a.gain.value = amp * 0.3;
        o.connect(a).connect(env);
        o.start(t);
        o.stop(t + dur + 0.02);
      }
    }
    // Bass doubles the root an octave down.
    const b = ctx.createOscillator(), bg = ctx.createGain(), bl = ctx.createBiquadFilter();
    b.type = "sawtooth";
    b.frequency.value = NOTE(semis - 12);
    bl.type = "lowpass";
    bl.frequency.value = 380;
    bg.gain.setValueAtTime(0.32, t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.05);
    b.connect(bl).connect(bg).connect(bus);
    b.start(t);
    b.stop(t + dur + 0.08);
  }

  function kick(t, v = 1) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.95 * v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + 0.3);
  }
  function noiseHit(t, { freq, type = "highpass", dur, gain }) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise;
    f.type = type;
    f.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(bus);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }
  function snare(t) {
    noiseHit(t, { freq: 1800, type: "bandpass", dur: 0.22, gain: 0.7 });
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + 0.14);
  }
  const hat = (t, open = false) => noiseHit(t, { freq: 8000, dur: open ? 0.25 : 0.05, gain: 0.16 });
  const crash = (t) => noiseHit(t, { freq: 4500, dur: 1.6, gain: 0.35 });
  function siren(t, bars) {
    const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
    o.type = "triangle";
    o.frequency.value = 620;
    lfo.frequency.value = 0.45;
    lg.gain.value = 260;
    lfo.connect(lg).connect(o.frequency);
    const len = bars * 16 * STEP;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.06, t + 1);
    g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(g).connect(bus);
    o.start(t); lfo.start(t);
    o.stop(t + len); lfo.stop(t + len);
  }

  // Bars 0–1: the intro (a held chord swelling under the siren, then a snare roll); then the riff, looped.
  function schedule(i, t) {
    const bar = Math.floor(i / 16), s = i % 16;
    if (bar < 2) {
      if (i === 0) { guitar(t, 0, 16 * STEP * 1.9, false); siren(t, 6); crash(t); kick(t); }
      if (bar === 1 && s >= 8) snare(t + 0.0), s % 2 === 0 && kick(t, 0.7);
      return;
    }
    const r = bar - 2, row = RIFF[r % RIFF.length], ev = row[s];
    if (ev === "c") { guitar(t, 0, STEP * 0.9, true); kick(t, 0.9); }
    else if (ev[0] === "o") { guitar(t, +ev.slice(1), STEP * 1.9, false); kick(t); }
    if (s === 4 || s === 12) snare(t);
    if (s % 2 === 0) hat(t, s === 14);
    if (s === 0 && r % 4 === 0) crash(t);
  }

  function tick() {
    while (nextTime < ctx.currentTime + 0.12) {
      schedule(step, nextTime);
      step = step >= 2 * 16 + RIFF.length * 16 - 1 ? 2 * 16 : step + 1; // loop the riff, not the intro
      nextTime += STEP;
    }
  }

  function applyGain(secs = 0.3) {
    if (!ctx) return;
    const g = master.gain, now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(playing && !muted ? level : 0, now + secs);
  }

  function waitForGesture(fadeIn) {
    if (gestureWait) return;
    gestureWait = () => {
      window.removeEventListener("pointerdown", gestureWait, true);
      window.removeEventListener("keydown", gestureWait, true);
      gestureWait = null;
      ctx.resume().then(() => { nextTime = ctx.currentTime + 0.05; applyGain(fadeIn); api.onchange?.(); });
    };
    window.addEventListener("pointerdown", gestureWait, true);
    window.addEventListener("keydown", gestureWait, true);
  }

  const api = {
    onchange: null,
    get playing() { return playing; },
    get muted() { return muted; },
    get needsGesture() { return !!ctx && ctx.state !== "running"; },
    start({ fadeIn = 3 } = {}) {
      if (playing) return;
      if (!ctx) build();
      playing = true;
      step = 0;
      nextTime = ctx.currentTime + 0.05;
      clearInterval(timer);
      timer = setInterval(() => { if (ctx.state === "running") tick(); }, 25);
      if (ctx.state !== "running") {
        ctx.resume().catch(() => {});
        if (ctx.state !== "running") waitForGesture(fadeIn);
      }
      applyGain(fadeIn);
      api.onchange?.();
    },
    stop({ fadeOut = 1.5 } = {}) {
      if (!playing) return;
      playing = false;
      applyGain(fadeOut);
      setTimeout(() => { if (!playing) clearInterval(timer); }, fadeOut * 1000 + 50);
      api.onchange?.();
    },
    setLevel(v, secs = 1) { level = v; applyGain(secs); },
    setMuted(m) {
      muted = !!m;
      try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* fine */ }
      if (!muted && ctx && ctx.state !== "running") ctx.resume().catch(() => {});
      applyGain(0.3);
      api.onchange?.();
    },
  };
  return api;
}
