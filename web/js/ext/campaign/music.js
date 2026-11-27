// A placeholder score until Nick's tracks arrive, synthesised with Web Audio as a 16-bit console would have played
// it: Mega Drive-style FM. The guitar is a stack of two-modulator FM voices (root, fifth, octave) with the modulation
// index slammed for grind, then soft-clipped, crushed to a 9-bit DAC and low-passed like the console's output filter;
// palm mutes snap the brightness shut. Tuned to E-flat. The riff is original: a mid-tempo, heavy chugging groove on
// the open low E-flat with syncopated accents, a flat-five and a chromatic run home (in the spirit of early-90s
// arena metal, no melody or riff lifted from an existing song). FM bass doubles the root; FM kick and snare, noise
// hats, a crash on each phrase.
//
//   const m = createMusic()        m.start({fadeIn: 3})   m.stop({fadeOut: 2})   m.setLevel(0..1, secs)
//   m.muted / m.setMuted(bool)     m.needsGesture: true while the browser blocks audio until a click or key
//
// Browsers start audio only after a user gesture: start() resumes on the first click or key if it has to.

const BPM = 100;
const STEP = 60 / BPM / 4; // a sixteenth
const EB2 = 77.78; // the low string, tuned down a half step
const NOTE = (semis) => EB2 * 2 ** (semis / 12);

// Four bars of sixteenths. p = palm-muted chug on the open E-flat, a = accented open chug, o<n> = open power chord
// n semitones up (let ring), - = rest.
const RIFF = [
  ["p", "-", "p", "p", "a", "-", "-", "p", "p", "-", "o3", "-", "o5", "-", "o6", "-"],
  ["p", "-", "p", "p", "a", "-", "-", "p", "p", "p", "o1", "-", "a", "-", "-", "-"],
  ["p", "-", "p", "p", "a", "-", "-", "p", "p", "-", "o3", "-", "o5", "-", "o6", "o5"],
  ["p", "p", "p", "p", "p", "p", "p", "p", "o7", "-", "o6", "-", "o5", "-", "o3", "o1"],
];
const INTRO_BARS = 2;
const MUTE_KEY = "ausciv.music-muted";
// The real score (Gemini Lyria tracks Nick picked): one song per part of the game, looped (Nick: "each level should
// only have one song"). The synth riff below is only the fallback if a file will not load.
import { createFx } from "./fx.js";

const TRACKS = {
  // The campaign map, the menus and the cutscenes: Vault Chase take 2 (Nick's pick), one song, not takes in turn.
  map: [{ src: "assets/music/vault-chase-take2.mp3", start: 0 }],
  intro: [{ src: "assets/music/vault-chase-violas-take1.mp3", start: 0 }], // the cold open's dive and the prologue (black-ridge retired: Nick)
  battle: [{ src: "assets/music/iron-march.mp3", start: 16 }], // Mission 1
  core: [{ src: "assets/music/neon-foundry.mp3", start: 0 }], // the ending
  twist: [{ src: "assets/music/vault-chase-take2.mp3", start: 0 }], // the prologue's victory cutscene: the cutscene score from its top
};
const SFX_KEY = "ausciv.sfx-muted";
// The mix: effects sit under the score (Nick: the effects were drowning the music). sfx = the FM blips, shots and
// build sounds; fx = explosions (applied after their limiter); cine = the cold open's strike; voice = the radio.
const MIX = { sfx: 0.5, fx: 0.6, cine: 0.85, voice: 0.95 };

export function createMusic() {
  let ctx = null, master = null, bus = null, gtr = null, noise = null, sfxBus = null, sfxGain = null;
  const LEVEL = 0.55; // the score's normal level (the battle sits it lower; setLevel() puts it back)
  let timer = 0, nextTime = 0, step = 0, playing = false, level = LEVEL, held = false; // held: the game is paused
  // On unless the player muted it with the ♪ button.
  let muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === "1"; } catch { /* fine */ }
  let track = "map", trackNode = null, trackGain = null, synth = false;
  const trackBufs = new Map(); // src → Promise<AudioBuffer|null>
  const songs = new Set(); // every song source started and not yet stopped: a new song stops all the others
  const turn = {}; // which of each part's tracks plays next (a part not yet played starts at its first)
  // Sound effects and voices have their own switch, on unless the player turned them off.
  let sfxMuted = false;
  try { sfxMuted = localStorage.getItem(SFX_KEY) === "1"; } catch { /* fine */ }
  let gestureWait = null;
  let voiceBus = null, voiceOn = null, voiceHeld = false, cineBus = null;
  let fx = null, fxOut = null; // battle destruction sounds (fx.js): full fidelity, their own limiter
  const voiceBuffers = new Map(); // url → Promise<AudioBuffer|null>

  function shaper(fn, n = 4096) {
    const w = ctx.createWaveShaper();
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = fn((i / (n - 1)) * 2 - 1);
    w.curve = c;
    return w;
  }

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    // The console's output: a 9-bit DAC (stepped) and a low-pass, after everything.
    const dac = shaper((x) => Math.round(x * 256) / 256);
    const outLp = ctx.createBiquadFilter();
    outLp.type = "lowpass";
    outLp.frequency.value = 6500;
    bus = ctx.createGain();
    bus.gain.value = 0.75;
    bus.connect(comp).connect(dac).connect(outLp).connect(master).connect(ctx.destination);
    // Sound effects: their own level and mute, through the same 9-bit DAC and filter (one console, one sound).
    sfxGain = ctx.createGain();
    sfxGain.gain.value = sfxMuted ? 0 : MIX.sfx;
    sfxBus = ctx.createGain();
    sfxBus.connect(sfxGain).connect(dac);
    // Cinematic effects (the cold open's strike): full fidelity, straight out through a limiter, not the 9-bit DAC.
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6; lim.ratio.value = 12; lim.attack.value = 0.002;
    cineBus = ctx.createGain();
    cineBus.gain.value = sfxMuted ? 0 : MIX.cine;
    cineBus.connect(lim).connect(ctx.destination);
    // Destruction (fx.js): explosions need their crack and air, so not the 9-bit DAC either: a limiter, then a soft
    // clip so a pile-up of blasts saturates instead of clipping.
    const fxLim = ctx.createDynamicsCompressor();
    fxLim.threshold.value = -10; fxLim.knee.value = 4; fxLim.ratio.value = 20; fxLim.attack.value = 0.001; fxLim.release.value = 0.2;
    fxOut = ctx.createGain();
    fxOut.gain.value = sfxMuted ? 0 : 1;
    const fxLevel = ctx.createGain(); // after the limiter, so turning it down lowers the big blasts too
    fxLevel.gain.value = MIX.fx;
    fxOut.connect(fxLim).connect(shaper((x) => Math.tanh(x * 1.2) / Math.tanh(1.2))).connect(fxLevel).connect(ctx.destination);
    fx = createFx(ctx, fxOut);
    fx.load("assets/sfx/"); // the recorded explosions (synth until they arrive)
    // Voices: a field radio. Band-limited to 300 Hz–3.2 kHz, lightly overdriven, a touch of hiss; straight out (not
    // through the 9-bit DAC: words must stay clear).
    const vhp = ctx.createBiquadFilter(); vhp.type = "highpass"; vhp.frequency.value = 300;
    const vlp = ctx.createBiquadFilter(); vlp.type = "lowpass"; vlp.frequency.value = 3200;
    const vdrive = shaper((x) => Math.tanh(x * 2.2) / Math.tanh(2.2));
    voiceBus = ctx.createGain();
    voiceBus.gain.value = sfxMuted ? 0 : MIX.voice;
    voiceBus.connect(vhp).connect(vdrive).connect(vlp).connect(ctx.destination);
    // The guitar channel: FM voices → drive (soft clip) → a cab-ish band-limit → the bus.
    gtr = ctx.createGain();
    gtr.gain.value = 0.9;
    const drive = shaper((x) => Math.tanh(x * 6));
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 90;
    const cab = ctx.createBiquadFilter();
    cab.type = "lowpass";
    cab.frequency.value = 3800;
    cab.Q.value = 1.1;
    const level = ctx.createGain();
    level.gain.value = 0.34;
    gtr.connect(drive).connect(hp).connect(cab).connect(level).connect(bus);
    // PSG-style noise (a short looping buffer) for the hats, snare and crash.
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  /** One FM voice: carrier sine, two modulators (1:1 for the grind, 3:1 for the bite); index envelope = brightness. */
  function fmVoice(t, freq, dur, { index = 5, decayTo = 1.5, gain = 0.25, out = gtr, palm = false } = {}) {
    const car = ctx.createOscillator(), m1 = ctx.createOscillator(), m2 = ctx.createOscillator();
    const i1 = ctx.createGain(), i2 = ctx.createGain(), env = ctx.createGain();
    car.frequency.value = freq;
    m1.frequency.value = freq;
    m2.frequency.value = freq * 3;
    const tail = palm ? 0.05 : dur * 0.6;
    i1.gain.setValueAtTime(freq * index, t);
    i1.gain.exponentialRampToValueAtTime(freq * (palm ? 0.4 : decayTo), t + tail + 0.01);
    i2.gain.setValueAtTime(freq * index * 0.35, t);
    i2.gain.exponentialRampToValueAtTime(freq * 0.05, t + tail * 0.7 + 0.01);
    m1.connect(i1).connect(car.frequency);
    m2.connect(i2).connect(car.frequency);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.003);
    env.gain.exponentialRampToValueAtTime(gain * (palm ? 0.15 : 0.6), t + (palm ? 0.07 : dur * 0.5));
    env.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    car.connect(env).connect(out);
    for (const o of [car, m1, m2]) { o.start(t); o.stop(t + dur + 0.02); }
  }

  function chord(t, semis, dur, palm) {
    const f = NOTE(semis);
    fmVoice(t, f, dur, { palm, index: palm ? 4 : 6 });
    fmVoice(t, f * 1.4983, dur, { palm, index: palm ? 3 : 5, gain: 0.2 }); // the fifth
    if (!palm) fmVoice(t, f * 2, dur, { index: 4, gain: 0.12 });
    // FM bass, an octave down, punchy.
    fmVoice(t, f / 2, palm ? STEP * 0.9 : dur, { index: 2, decayTo: 0.6, gain: 0.3, out: bus, palm });
  }

  function kick(t, v = 1) {
    const o = ctx.createOscillator(), m = ctx.createOscillator(), mi = ctx.createGain(), g = ctx.createGain();
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.11);
    m.frequency.value = 80;
    mi.gain.setValueAtTime(400, t);
    mi.gain.exponentialRampToValueAtTime(1, t + 0.05);
    m.connect(mi).connect(o.frequency);
    g.gain.setValueAtTime(0.9 * v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    o.connect(g).connect(bus);
    for (const x of [o, m]) { x.start(t); x.stop(t + 0.28); }
  }
  function noiseHit(t, { freq, type = "highpass", dur, gain, rate = 1 }) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise;
    s.playbackRate.value = rate; // < 1 = the PSG's coarser noise
    f.type = type;
    f.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(bus);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }
  function snare(t) {
    noiseHit(t, { freq: 1500, type: "bandpass", dur: 0.2, gain: 0.75, rate: 0.5 });
    fmVoice(t, 190, 0.12, { index: 3, decayTo: 0.5, gain: 0.3, out: bus });
  }
  const hat = (t, open = false) => noiseHit(t, { freq: 7000, dur: open ? 0.22 : 0.045, gain: 0.14, rate: 0.7 });
  const crash = (t) => noiseHit(t, { freq: 4000, dur: 1.8, gain: 0.32, rate: 0.6 });

  // Bars 0–1: a held E-flat chord ringing out over a tom-ish build; then the riff, looped.
  function schedule(i, t) {
    const bar = Math.floor(i / 16), s = i % 16;
    if (bar < INTRO_BARS) {
      if (i === 0) { chord(t, 0, 16 * STEP * 1.95, false); crash(t); kick(t); }
      if (bar === 1 && s >= 8) { snare(t); if (s % 2 === 0) kick(t, 0.8); }
      return;
    }
    const r = bar - INTRO_BARS, row = RIFF[r % RIFF.length], ev = row[s];
    if (ev === "p") { chord(t, 0, STEP * 0.95, true); kick(t, 0.85); }
    else if (ev === "a") { chord(t, 0, STEP * 2.8, false); kick(t); }
    else if (ev[0] === "o") { chord(t, +ev.slice(1), STEP * 1.9, false); kick(t, 0.9); }
    if (s === 4 || s === 12) snare(t);
    if (s % 2 === 0) hat(t, s === 14);
    if (s === 0 && r % 4 === 0) crash(t);
  }

  // Seamless loop points per track (tools/loops.mjs → web/data/music-loops.json): the buffer is cut at loopEnd with
  // its last 0.12 s crossfaded (equal power) into the audio just before loopStart, then looped sample-accurately, so
  // there is no audible top or end.
  const loops = fetch("data/music-loops.json").then((r) => (r.ok ? r.json() : null)).then((j) => j?.tracks || {}).catch(() => ({}));
  const seamless = (buf, L) => {
    const sr = buf.sampleRate, a = Math.round(L.loopStart * sr), b = Math.min(buf.length, Math.round(L.loopEnd * sr));
    const X = Math.round(0.12 * sr);
    if (!(a > X && b - a > sr * 4)) return { buf, loop: null };
    const out = ctx.createBuffer(buf.numberOfChannels, b, sr);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const x = buf.getChannelData(c), y = out.getChannelData(c);
      y.set(x.subarray(0, b));
      for (let i = 0; i < X; i++) {
        const t = ((i + 0.5) / X) * (Math.PI / 2);
        y[b - X + i] = x[b - X + i] * Math.cos(t) + x[a - X + i] * Math.sin(t);
      }
    }
    return { buf: out, loop: [a / sr, b / sr] };
  };
  const loadTrack = (src) => {
    if (!trackBufs.has(src)) {
      trackBufs.set(src, Promise.all([fetch(src).then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? ctx.decodeAudioData(b) : null)).catch(() => null), loops])
        .then(([buf, L]) => (buf ? (L[src] ? seamless(buf, L[src]) : { buf, loop: null }) : null)));
    }
    return trackBufs.get(src);
  };
  /** Crossfade to part `name`'s song and loop it seamlessly for as long as the part lasts (a part with several takes,
   * the map, plays the next take each time it comes back). Falls back to the synth riff if the file will not load. */
  async function playTrack(name, fade = 2) {
    const list = TRACKS[name] || TRACKS.intro, k = turn[name] || 0, T = list[k % list.length];
    turn[name] = k + 1;
    const got = await loadTrack(T.src);
    if (!playing || name !== track) return;
    if (!got) { startSynth(); return; }
    const { buf, loop } = got;
    const now = ctx.currentTime;
    if (trackNode) {
      const old = trackNode, og = trackGain;
      og.gain.cancelScheduledValues(now); og.gain.setValueAtTime(og.gain.value, now); og.gain.linearRampToValueAtTime(0, now + fade);
      setTimeout(() => { try { old.stop(); } catch { /* done */ } }, fade * 1000 + 100);
    }
    // Never two songs: anything else still sounding (a fade whose stop was skipped, a race) goes now, except the one
    // fading out just above.
    for (const s of songs) if (s !== trackNode) { try { s.stop(); } catch { /* done */ } songs.delete(s); }
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    songs.add(src);
    src.addEventListener("ended", () => songs.delete(src));
    const from = Math.min(T.start, buf.duration - 1);
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1, now + fade);
    src.connect(g).connect(master);
    if (loop) {
      src.loop = true;
      src.loopStart = loop[0];
      src.loopEnd = loop[1];
      src.start(now, from);
    } else {
      // No loop points: crossfade into the part's next take near the end.
      src.start(now, from);
      const next = setTimeout(() => { if (playing && track === name && trackNode === src) playTrack(name, 2); }, Math.max(1, buf.duration - from - 2) * 1000);
      src.onended = () => clearTimeout(next);
    }
    trackNode = src;
    trackGain = g;
  }
  function startSynth() {
    if (synth) return;
    synth = true;
    step = 0;
    nextTime = ctx.currentTime + 0.05;
    clearInterval(timer);
    timer = setInterval(() => { if (ctx.state === "running" && synth) tick(); }, 25);
  }

  function tick() {
    while (nextTime < ctx.currentTime + 0.12) {
      schedule(step, nextTime);
      const last = INTRO_BARS * 16 + RIFF.length * 16 - 1;
      step = step >= last ? INTRO_BARS * 16 : step + 1; // loop the riff, not the intro
      nextTime += STEP;
    }
  }

  function applyGain(secs = 0.3) {
    if (!ctx) return;
    const g = master.gain, now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(playing && !muted && !held ? level : 0, now + secs);
  }

  function waitForGesture(fadeIn) {
    if (gestureWait) return;
    gestureWait = () => {
      window.removeEventListener("pointerdown", gestureWait, true);
      window.removeEventListener("keydown", gestureWait, true);
      gestureWait = null;
      ctx.resume().then(() => { nextTime = ctx.currentTime + 0.05; applyGain(fadeIn); if (!trackNode && !synth) playTrack(track, fadeIn); api.onchange?.(); });
    };
    window.addEventListener("pointerdown", gestureWait, true);
    window.addEventListener("keydown", gestureWait, true);
  }

  // --- sound effects (FM and noise, Mega Drive style); called by the battle for what is on screen ---------------------
  let sfxCount = 0, sfxWindow = 0;
  function sweep(t, f0, f1, dur, { type = "square", gain = 0.2, index = 0, out = sfxBus } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (index) {
      const m = ctx.createOscillator(), mi = ctx.createGain();
      m.frequency.value = f0 * 1.5;
      mi.gain.value = f0 * index;
      m.connect(mi).connect(o.frequency);
      m.start(t); m.stop(t + dur + 0.02);
    }
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function hiss(t, { freq = 2000, type = "bandpass", dur = 0.1, gain = 0.3, rate = 1, to = null, out = sfxBus }) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise;
    s.playbackRate.value = rate;
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }
  /** A struck piece of steel: inharmonic partials with a fast decay. */
  function clank(t, f, gain = 0.15, dur = 0.25) {
    for (const [r, k] of [[1, 1], [2.76, 0.5], [5.4, 0.25]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "triangle";
      o.frequency.value = f * r;
      g.gain.setValueAtTime(gain * k, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dur / r ** 0.3);
      o.connect(g).connect(sfxBus);
      o.start(t); o.stop(t + dur + 0.02);
    }
    hiss(t, { freq: 4000, dur: 0.02, gain: gain * 0.8 });
  }
  // --- the cold open's strike (cinematic, full fidelity) -----------------------------------------------------------------
  function bell(t, f, dur, gain) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(cineBus);
    o.start(t); o.stop(t + dur + 0.05);
  }
  const CINE = {
    // A targeting lock: beeps that quicken and rise, then one held tone.
    lockon(t) {
      let at = t, gap = 0.24;
      for (let k = 0; k < 8; k++) {
        const f = 900 + k * 90;
        sweep(at, f, f, 0.06, { type: "square", gain: 0.16, out: cineBus });
        at += gap; gap *= 0.8;
      }
      sweep(at, 1700, 1700, 0.45, { type: "square", gain: 0.18, out: cineBus });
    },
    // A slow, heavy heartbeat under the lock.
    heartbeat(t) { for (const d of [0, 0.22, 0.9, 1.12]) sweep(t + d, 70, 38, 0.16, { type: "sine", gain: d % 0.9 ? 0.5 : 0.7, out: cineBus }); },
    // The strike: a sub-bass drop, the blast, a crunch, a metallic ring, falling debris.
    impact(t) {
      sweep(t, 72, 16, 3.2, { type: "sine", gain: 1.0, out: cineBus });
      sweep(t, 140, 30, 1.1, { type: "sawtooth", gain: 0.45, index: 6, out: cineBus });
      hiss(t, { freq: 7000, to: 70, type: "lowpass", dur: 3.0, gain: 1.0, rate: 0.35, out: cineBus });
      hiss(t, { freq: 2500, type: "highpass", dur: 0.25, gain: 0.9, rate: 1, out: cineBus });
      bell(t + 0.05, 523, 3.0, 0.07); bell(t + 0.05, 739, 2.6, 0.05); bell(t + 0.05, 1244, 1.8, 0.03);
      for (let k = 0; k < 26; k++) {
        const d = 0.4 + Math.random() * 2.6;
        hiss(t + d, { freq: 800 + Math.random() * 3000, dur: 0.03 + Math.random() * 0.08, gain: 0.25 * (1 - d / 3.2), rate: 0.6, out: cineBus });
      }
    },
    // The electromagnetic pulse: static crackles and a mains buzz.
    emp(t) {
      for (let k = 0; k < 16; k++) hiss(t + Math.random() * 1.4, { freq: 3000 + Math.random() * 4000, type: "highpass", dur: 0.02 + Math.random() * 0.06, gain: 0.35, rate: 1, out: cineBus });
      sweep(t, 50, 50, 1.0, { type: "square", gain: 0.12, out: cineBus });
    },
    // An air-raid siren: two long rises and falls.
    siren(t) {
      const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = "triangle";
      lp.type = "lowpass"; lp.frequency.value = 2200;
      const f = o.frequency;
      f.setValueAtTime(260, t);
      for (let k = 0; k < 2; k++) { f.linearRampToValueAtTime(720, t + k * 3.4 + 1.6); f.linearRampToValueAtTime(260, t + k * 3.4 + 3.4); }
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.2, t + 0.8);
      g.gain.setValueAtTime(0.2, t + 5.6);
      g.gain.linearRampToValueAtTime(0, t + 6.8);
      o.connect(lp).connect(g).connect(cineBus);
      o.start(t); o.stop(t + 7);
    },
  };

  const SFX = {
    bullet: (t, v) => { // a crack and a thump: a rifle shot
      hiss(t, { freq: 1800, type: "highpass", dur: 0.07, gain: 0.45 * v, rate: 0.9 });
      sweep(t, 420, 60, 0.07, { type: "square", gain: 0.22 * v });
    },
    mg: (t, v) => { for (let k = 0; k < 3; k++) { hiss(t + k * 0.06, { freq: 1500, type: "highpass", dur: 0.05, gain: 0.35 * v, rate: 0.8 }); sweep(t + k * 0.06, 300, 60, 0.05, { type: "square", gain: 0.16 * v }); } },
    shell: (t, v) => { sweep(t, 180, 50, 0.16, { type: "sine", gain: 0.5 * v, index: 2 }); hiss(t, { freq: 900, dur: 0.12, gain: 0.25 * v, rate: 0.5 }); },
    rocket: (t, v) => hiss(t, { freq: 600, to: 3000, dur: 0.3, gain: 0.25 * v, rate: 0.7 }),
    missile: (t, v) => hiss(t, { freq: 800, to: 3500, dur: 0.28, gain: 0.22 * v, rate: 0.7 }),
    flame: (t, v) => hiss(t, { freq: 500, type: "lowpass", dur: 0.25, gain: 0.3 * v, rate: 0.4 }),
    boom: (t, v) => { sweep(t, 120, 30, 0.6, { type: "sine", gain: 0.7 * v, index: 3 }); hiss(t, { freq: 1200, to: 150, type: "lowpass", dur: 0.7, gain: 0.5 * v, rate: 0.35 }); },
    bigboom: (t, v) => { sweep(t, 90, 22, 1.2, { type: "sine", gain: 0.9 * v, index: 4 }); hiss(t, { freq: 1500, to: 100, type: "lowpass", dur: 1.4, gain: 0.6 * v, rate: 0.3 }); },
    hit: (t, v) => hiss(t, { freq: 3500, dur: 0.03, gain: 0.12 * v, rate: 0.8 }),
    // A beast's bite: a snap of teeth and a growl.
    bite: (t, v) => {
      hiss(t, { freq: 3000, type: "bandpass", dur: 0.035, gain: 0.4 * v, rate: 1.2 }); // the snap
      sweep(t + 0.01, 220, 90, 0.18, { type: "sawtooth", gain: 0.12 * v, index: 2.5 }); // the growl
    },
    // The SharkTank's head laser: a charging whine into a sizzling zap.
    laser: (t, v) => {
      sweep(t, 600, 2400, 0.08, { type: "sine", gain: 0.12 * v });
      sweep(t + 0.08, 1800, 500, 0.25, { type: "square", gain: 0.14 * v, index: 1.5 });
      hiss(t + 0.08, { freq: 4000, type: "highpass", dur: 0.22, gain: 0.25 * v, rate: 1 });
    },
    // A beast going down: a cartoon yelp (a squeak bending down) and a soft flump.
    critter: (t, v) => {
      sweep(t, 1400, 520, 0.22, { type: "triangle", gain: 0.16 * v, index: 1.2 });
      sweep(t + 0.2, 110, 50, 0.2, { type: "sine", gain: 0.4 * v, index: 2 });
    },
    // Run over by a big vehicle: a crunch, a wet low splat and a squelchy gurgle (cartoon, not gore).
    squish: (t, v) => {
      hiss(t, { freq: 2600, type: "bandpass", dur: 0.05, gain: 0.35 * v, rate: 1.1 }); // the crunch
      sweep(t + 0.02, 160, 45, 0.22, { type: "sine", gain: 0.6 * v, index: 3 }); // the splat
      hiss(t + 0.03, { freq: 900, to: 250, type: "lowpass", dur: 0.25, gain: 0.4 * v, rate: 0.4 }); // the squelch
      for (let k = 0; k < 3; k++) sweep(t + 0.12 + k * 0.06, 420 - k * 90, 180 - k * 40, 0.06, { type: "triangle", gain: 0.12 * v, index: 1.5 }); // gurgles
    },
    // The base runs short of power: a relay snaps, the generators' whine winds down to nothing under a dying mains hum,
    // and a few sparks crackle as the lights go out.
    powerdown: (t, v) => {
      hiss(t, { freq: 3200, type: "highpass", dur: 0.05, gain: 0.32 * v, rate: 1 }); // the relay
      sweep(t, 70, 55, 0.12, { type: "square", gain: 0.22 * v }); // its clunk
      sweep(t + 0.05, 900, 40, 1.9, { type: "sawtooth", gain: 0.13 * v, index: 0.8 }); // the whine winding down
      sweep(t + 0.05, 450, 30, 2.0, { type: "square", gain: 0.06 * v });
      sweep(t + 0.05, 110, 24, 2.2, { type: "sine", gain: 0.38 * v, index: 1.5 }); // the hum dying
      hiss(t + 0.1, { freq: 1200, to: 120, type: "lowpass", dur: 1.6, gain: 0.18 * v, rate: 0.35 }); // the rush draining away
      for (let k = 0; k < 6; k++) hiss(t + 0.3 + Math.random() * 1.5, { freq: 3500 + Math.random() * 3000, type: "highpass", dur: 0.015 + Math.random() * 0.03, gain: 0.16 * v, rate: 1 });
    },
    ready: (t) => [523, 659, 784].forEach((f, k) => sweep(t + k * 0.07, f, f, 0.09, { gain: 0.12, index: 0.5 })),
    unit: (t) => [659, 880].forEach((f, k) => sweep(t + k * 0.08, f, f, 0.08, { gain: 0.11, index: 0.5 })),
    place: (t) => { sweep(t, 220, 110, 0.15, { type: "square", gain: 0.15 }); hiss(t, { freq: 700, dur: 0.1, gain: 0.15, rate: 0.5 }); },
    // A building going up (its 1.6 s rise in scaffolding): a hydraulic hiss, rivet-gun bursts, steel clanks, a welding
    // fizz, then the structure locks down with a heavy thunk and a chime.
    construct: (t, v) => {
      sweep(t, 70, 55, 0.35, { type: "sine", gain: 0.5 * v, index: 2 }); // the pad slams down
      hiss(t, { freq: 400, type: "lowpass", dur: 0.3, gain: 0.35 * v, rate: 0.4 });
      hiss(t + 0.08, { freq: 2200, to: 900, type: "bandpass", dur: 0.5, gain: 0.25 * v, rate: 0.6 }); // hydraulics
      for (const [b0, n] of [[0.25, 7], [0.75, 5], [1.15, 6]]) { // rivet guns
        for (let k = 0; k < n; k++) hiss(t + b0 + k * 0.035, { freq: 3200, type: "bandpass", dur: 0.018, gain: 0.32 * v, rate: 1.2 });
      }
      [[0.45, 330], [0.62, 247], [0.95, 392], [1.32, 294]].forEach(([d, f]) => clank(t + d, f * (0.95 + Math.random() * 0.1), 0.13 * v));
      for (let k = 0; k < 10; k++) hiss(t + 0.5 + Math.random() * 0.9, { freq: 6000 + Math.random() * 3000, type: "highpass", dur: 0.015 + Math.random() * 0.03, gain: 0.12 * v }); // weld sparks
      sweep(t + 0.3, 180, 420, 1.1, { type: "sawtooth", gain: 0.05 * v }); // the crane winding up
      sweep(t + 1.6, 95, 40, 0.4, { type: "sine", gain: 0.6 * v, index: 3 }); // locked down
      clank(t + 1.6, 196, 0.18 * v, 0.5);
      [784, 1047].forEach((f, k) => sweep(t + 1.75 + k * 0.09, f, f, 0.12, { gain: 0.08 * v, index: 0.5 }));
    },
    // A building sold: power-down whine, the crane winding down, bolts popping, the frame folding with a groan and a
    // rumble of dust, then the till.
    deconstruct: (t, v) => {
      sweep(t, 900, 60, 0.7, { type: "sawtooth", gain: 0.08 * v, index: 1 }); // power down
      sweep(t + 0.1, 420, 150, 1.0, { type: "sawtooth", gain: 0.05 * v }); // the crane winding down
      for (let k = 0; k < 6; k++) hiss(t + 0.2 + k * 0.09 + Math.random() * 0.03, { freq: 2800, type: "bandpass", dur: 0.03, gain: 0.3 * v, rate: 1.1 }); // bolts out
      sweep(t + 0.55, 140, 85, 0.6, { type: "triangle", gain: 0.12 * v, index: 4 }); // the frame groans
      [[0.6, 262], [0.8, 349], [0.98, 220], [1.12, 294]].forEach(([d, f]) => clank(t + d, f * (0.95 + Math.random() * 0.1), 0.12 * v, 0.3));
      sweep(t + 1.0, 110, 30, 0.9, { type: "sine", gain: 0.55 * v, index: 3 }); // it folds into the pad
      hiss(t + 1.0, { freq: 1200, to: 120, type: "lowpass", dur: 1.0, gain: 0.4 * v, rate: 0.35 }); // dust
      // The till: a bell and the drawer.
      hiss(t + 1.75, { freq: 2500, dur: 0.05, gain: 0.2 * v });
      [1319, 1760].forEach((f, k) => sweep(t + 1.8 + k * 0.07, f, f * 0.995, 0.35, { type: "triangle", gain: 0.1 * v }));
    },
    alarm: (t) => { for (let k = 0; k < 4; k++) sweep(t + k * 0.22, k % 2 ? 620 : 880, k % 2 ? 620 : 880, 0.2, { gain: 0.14, index: 1 }); },
    zap: (t, v) => sweep(t, 2400, 120, 0.45, { type: "sawtooth", gain: 0.3 * v, index: 2 }),
    surge: (t) => sweep(t, 200, 1600, 0.6, { type: "square", gain: 0.2, index: 1.5 }),
    select: (t) => sweep(t, 1200, 1200, 0.04, { gain: 0.08 }),
    order: (t) => sweep(t, 900, 1300, 0.06, { gain: 0.09 }),
  };

  const api = {
    onchange: null,
    /** Play a sound effect now (v = volume 0..1). At most ~14 effects per 100 ms, so a big fight does not clip. */
    sfx(kind, v = 1) {
      if (!ctx || ctx.state !== "running" || sfxMuted || !SFX[kind]) return;
      const now = ctx.currentTime;
      if (now - sfxWindow > 0.1) { sfxWindow = now; sfxCount = 0; }
      if (++sfxCount > 14) return;
      SFX[kind](now + 0.005, Math.min(1, Math.max(0.05, v)));
    },
    /** Something destroyed (fx.js): kind "vehicle" | "drone" | "building" | "infantry" | "blast"; v = nearness 0..1,
     * pan -1..1. Shares the effects' rate cap. */
    destroy(kind, { v = 1, pan = 0 } = {}) {
      if (!ctx || ctx.state !== "running" || sfxMuted || !fx) return;
      const now = ctx.currentTime;
      if (now - sfxWindow > 0.1) { sfxWindow = now; sfxCount = 0; }
      if ((sfxCount += 2) > 14) return;
      fx.play(kind, now + 0.005, { v: Math.min(1, Math.max(0.05, v)), pan });
    },
    /** A cinematic effect (the cold open's strike: lockon, heartbeat, impact, emp, siren), full fidelity. */
    cine(kind) {
      if (!ctx || ctx.state !== "running" || sfxMuted || !CINE[kind]) return;
      CINE[kind](ctx.currentTime + 0.01);
    },
    /** Play a voice line (a short clip) over the field radio: a squelch, the words, a click. One at a time: a new line
     * waits for the one talking unless `cut` (then it takes over). */
    voice(url, { cut = false, hold = false } = {}) {
      if (!ctx || ctx.state !== "running" || sfxMuted || !url) return;
      if (voiceOn && (!cut || voiceHeld) && !hold) return; // a held line (a mission's rally) is never cut by a bark
      if (!voiceBuffers.has(url)) {
        voiceBuffers.set(url, fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? ctx.decodeAudioData(b) : null)).catch(() => null));
      }
      voiceBuffers.get(url).then((buf) => {
        if (!buf || sfxMuted) return;
        try { voiceOn?.stop(); } catch { /* done */ }
        const now = ctx.currentTime;
        hiss(now, { freq: 2500, dur: 0.06, gain: 0.18 }); // squelch open
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(voiceBus);
        src.start(now + 0.05);
        voiceOn = src;
        voiceHeld = hold;
        src.onended = () => { if (voiceOn === src) { voiceOn = null; voiceHeld = false; } hiss(ctx.currentTime, { freq: 3000, dur: 0.04, gain: 0.12 }); };
      });
    },
    /** Warm the voice cache (decode a list of clips ahead of time). */
    preloadVoices(urls) {
      if (!ctx) return;
      for (const url of urls) if (!voiceBuffers.has(url)) voiceBuffers.set(url, fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? ctx.decodeAudioData(b) : null)).catch(() => null));
    },
    /** A voice line is on the radio. */
    get voiceBusy() { return !!voiceOn; },
    get sfxMuted() { return sfxMuted; },
    setSfxMuted(m) {
      sfxMuted = !!m;
      try { localStorage.setItem(SFX_KEY, sfxMuted ? "1" : "0"); } catch { /* fine */ }
      if (sfxGain) sfxGain.gain.value = sfxMuted ? 0 : MIX.sfx;
      if (voiceBus) voiceBus.gain.value = sfxMuted ? 0 : MIX.voice;
      if (cineBus) cineBus.gain.value = sfxMuted ? 0 : MIX.cine;
      if (fxOut) fxOut.gain.value = sfxMuted ? 0 : 1;
      if (!sfxMuted && ctx && ctx.state !== "running") ctx.resume().catch(() => {});
      api.onchange?.();
    },
    /** Make sure the audio is built (needs a gesture to actually sound). */
    ensure() { if (!ctx) build(); if (ctx.state !== "running") ctx.resume().catch(() => {}); },
    /** Build the audio graph ahead of time, silent (suspended until a gesture): building it costs ~130 ms, a hitch
     *  if it waits for the first click or scroll. */
    prepare() { if (!ctx) build(); },
    get playing() { return playing; },
    get muted() { return muted; },
    get needsGesture() { return !!ctx && ctx.state !== "running"; },
    start({ fadeIn = 3 } = {}) {
      if (playing) return;
      if (!ctx) build();
      playing = true;
      playTrack(track, 0.5);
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
      setTimeout(() => {
        if (playing) return;
        clearInterval(timer);
        synth = false;
        try { trackNode?.stop(); } catch { /* done */ }
        trackNode = null;
      }, fadeOut * 1000 + 50);
      api.onchange?.();
    },
    setLevel(v = LEVEL, secs = 1) { level = v; applyGain(secs); },
    /** Hold the score silent while the game is paused (the player's mute setting is untouched). */
    setHeld(on, secs = 0.4) { if (held !== !!on) { held = !!on; applyGain(secs); } },
    get held() { return held; },
    /** Start a part's song again from its top, fading in from silence (the intro does this every time it plays). */
    restart(name = track, { fadeIn = 3 } = {}) {
      if (!TRACKS[name]) return;
      if (!ctx) build();
      track = name;
      turn[name] = 0;
      synth = false;
      clearInterval(timer);
      for (const s of songs) { try { s.stop(); } catch { /* done */ } }
      songs.clear();
      trackNode = null;
      playing = true;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(0, now);
      playTrack(name, 0.05);
      if (ctx.state !== "running") {
        ctx.resume().catch(() => {});
        if (ctx.state !== "running") waitForGesture(fadeIn);
      }
      applyGain(fadeIn);
      api.onchange?.();
    },
    /** A level's own song ({src, start}: from the scenario's "music"), from its top, looping for the whole level. */
    playLevel(m) {
      if (!m?.src) return;
      const name = `level:${m.src}`;
      TRACKS[name] = [{ src: m.src, start: m.start || 0 }];
      api.restart(name, { fadeIn: 1.5 });
    },
    /** Kill the score like a tape machine losing power: the pitch sinks to nothing over `secs`. */
    tapeStop(secs = 0.8) {
      if (!ctx || !trackNode) return;
      const now = ctx.currentTime, src = trackNode, g = trackGain;
      src.playbackRate.cancelScheduledValues(now);
      src.playbackRate.setValueAtTime(src.playbackRate.value, now);
      src.playbackRate.exponentialRampToValueAtTime(0.06, now + secs);
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0, now + secs);
      trackNode = null;
      setTimeout(() => { try { src.stop(); } catch { /* done */ } }, secs * 1000 + 50);
    },
    /** Switch the score: "intro" (menus, the cold open, the prologue), "battle" (the missions), "core" (the ending). */
    setTrack(name) {
      if (!TRACKS[name] || name === track) return;
      track = name;
      if (playing && ctx) { synth = false; clearInterval(timer); playTrack(name, 2.5); }
    },
    get track() { return track; },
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
