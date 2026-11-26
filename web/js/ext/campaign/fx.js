// Battle destruction sounds, full fidelity: layered explosions with a room echo, vehicles bursting, buildings
// collapsing, soldiers going down. Pure Web Audio on whatever context it is given, so tools/fx-clips.mjs can render the
// same sounds offline (an OfflineAudioContext in headless Chrome) to listen to and measure.
//
//   const fx = createFx(ctx, out)       out: where the sound goes (music.js: a limiter, then the speakers)
//   fx.load("assets/sfx/")              the recorded CC0 explosions (web/assets/sfx/CREDITS.md); until they arrive (or if
//                                       they fail) everything is synthesised
//   fx.play(kind, t, {v, pan})          kind: "vehicle" | "drone" | "building" | "infantry" | "blast"
//                                       v: 0..1 (nearness: far = quieter, darker, wetter); pan: -1..1
//
// Every call is varied (pitch, timing, debris), so a big fight never sounds like one sample on repeat.
// A blast is four layers: the crack (a few ms of bright noise), the fireball roar (noise through a lowpass sweeping
// down, a little overdrive), the thump (a sine dropping into the sub) and the debris (pings, pebbles, fire crackle).
// A shared convolver gives the valley echo.

export function createFx(ctx, out) {
  const sr = ctx.sampleRate;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // White noise, two seconds, and a brown (darker) noise for rumbles.
  const white = ctx.createBuffer(1, sr * 2, sr);
  const brown = ctx.createBuffer(1, sr * 2, sr);
  {
    const w = white.getChannelData(0), b = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < w.length; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * w[i]) / 1.02;
      b[i] = last * 3.5;
    }
  }
  // The echo: 2.4 s of decaying stereo noise, darker as it fades (an open valley with a cliff or two).
  const verb = ctx.createConvolver();
  {
    const n = Math.floor(sr * 2.4), ir = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, k = Math.min(0.95, 0.2 + t * 0.5); // lowpass coefficient rises: the tail darkens
        lp += (1 - k) * ((Math.random() * 2 - 1) - lp);
        const slap = Math.abs(t - (c ? 0.19 : 0.23)) < 0.012 ? 2.2 : 1; // a cliff slapback
        d[i] = lp * Math.exp(-t * 2.6) * slap * (t < 0.008 ? t / 0.008 : 1);
      }
    }
    verb.buffer = ir;
  }
  const wet = ctx.createGain();
  wet.gain.value = 0.55;
  verb.connect(wet).connect(out);
  const grit = ctx.createWaveShaper();
  {
    const c = new Float32Array(2048);
    for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = Math.tanh(x * 2.5) / Math.tanh(2.5); }
    grit.curve = c;
  }

  /** A voice chain per event: lowpass for distance → pan → dry out + echo send. Returns the input node. */
  function chain(t, { v = 1, pan = 0, dur = 3 } = {}) {
    const inp = ctx.createGain(), lp = ctx.createBiquadFilter(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const dry = ctx.createGain(), send = ctx.createGain();
    lp.type = "lowpass";
    lp.frequency.value = 900 + v * v * 17000; // far away: the highs are gone
    lp.Q.value = 0.5;
    dry.gain.value = 0.25 + 0.75 * v;
    send.gain.value = (0.35 + 0.4 * (1 - v)) * (ready() ? 0.45 : 1); // far: more echo; the recordings carry their own air
    inp.connect(lp);
    let x = lp;
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); lp.connect(p); x = p; }
    x.connect(dry).connect(out);
    x.connect(send).connect(verb);
    setTimeout(() => { try { inp.disconnect(); } catch { /* gone */ } }, (t - ctx.currentTime + dur + 3) * 1000);
    return inp;
  }

  function noise(t, dest, { buf = white, dur, gain, type = "lowpass", f0, f1 = f0, q = 0.7, attack = 0.002, rate = 1, curve = 3 }) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    // A curved decay: holds a little, then falls away (curve > 1 holds longer).
    g.gain.setTargetAtTime(0.0001, t + attack + dur / (curve * 3), dur / curve);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + attack + dur * 1.6 + 0.05);
    return g;
  }
  function tone(t, dest, { f0, f1 = f0, dur, gain, type = "sine", attack = 0.002 }) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(15, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + attack + dur + 0.05);
  }
  /** A piece of metal hitting the ground: inharmonic partials, a short knock. */
  function ping(t, dest, f, gain, dur = 0.25) {
    for (const [r, k] of [[1, 1], [2.32, 0.6], [4.25, 0.35], [6.8, 0.2]]) tone(t, dest, { f0: f * r, dur: dur / Math.sqrt(r), gain: gain * k, type: "sine", attack: 0.001 });
    noise(t, dest, { dur: 0.012, gain: gain * 0.9, type: "highpass", f0: 3000 });
  }
  /** Fire crackle: sparse bright pops over `dur`. */
  function crackle(t, dest, dur, gain, n) {
    for (let i = 0; i < n; i++) {
      const at = t + Math.pow(Math.random(), 1.6) * dur;
      noise(at, dest, { dur: rnd(0.004, 0.018), gain: gain * rnd(0.3, 1), type: "bandpass", f0: rnd(1800, 6000), q: 1.5 });
    }
  }

  /** The core blast. size ~0.5 (a grenade) .. 2 (a building's fuel store). */
  function blast(t, dest, size = 1) {
    const s = size * rnd(0.9, 1.1), pitch = rnd(0.85, 1.15) / Math.sqrt(size);
    // Crack: the shock front.
    noise(t, dest, { dur: 0.018 + 0.01 * s, gain: 0.9, type: "highpass", f0: 1200 });
    tone(t, dest, { f0: 900 * pitch, f1: 120, dur: 0.03, gain: 0.4, type: "triangle" });
    // Fireball roar: bright to dark, through the grit.
    const roar = ctx.createGain();
    roar.connect(grit).connect(dest);
    noise(t, roar, { dur: 0.5 + 0.5 * s, gain: 0.85, type: "lowpass", f0: 7000 * pitch, f1: 260 * pitch, attack: 0.006, curve: 2.2 });
    noise(t + 0.01, roar, { buf: brown, dur: 0.9 + 0.8 * s, gain: 0.9, type: "lowpass", f0: 1400 * pitch, f1: 90, attack: 0.02, curve: 1.6 });
    // Thump: the chest hit.
    tone(t, dest, { f0: 110 * pitch, f1: 32, dur: 0.35 + 0.35 * s, gain: 0.95, attack: 0.004 });
    tone(t, dest, { f0: 220 * pitch, f1: 70, dur: 0.1, gain: 0.45, type: "triangle", attack: 0.002 });
    // Debris: pebbles and grit raining back down, then the fire.
    for (let i = 0, n = Math.round(6 + 8 * s); i < n; i++) {
      noise(t + rnd(0.15, 0.6 + 0.6 * s), dest, { dur: rnd(0.008, 0.03), gain: rnd(0.05, 0.16), type: "bandpass", f0: rnd(1500, 5000), q: 2 });
    }
    crackle(t + 0.25, dest, 0.8 + 0.8 * s, 0.12, Math.round(10 * s));
  }

  // Recorded explosions (CC0, web/assets/sfx): the crack of the blast, the bodies (a vehicle's fireball, a building's
  // stores going up), a stone collapse, and distant booms. Layered with the synth thump and debris above.
  const S = { crack: [], chunky: null, ship: null, wall: null, far: [] };
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  function smp(t, dest, buf, { rate = 1, gain = 1, offset = 0 } = {}) {
    if (!buf) return;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf;
    s.playbackRate.value = rate;
    g.gain.value = gain;
    s.connect(g).connect(dest);
    s.start(t, offset);
  }
  const ready = () => S.chunky && S.crack.length;

  const KINDS = {
    blast: (t, d) => blast(t, d, 1),
    // A vehicle: the blast, the fuel tank going up a beat later (a soft "whoomph"), metal chunks landing.
    vehicle(t, d) {
      blast(t, d, 1);
      noise(t + 0.09, d, { buf: brown, dur: 0.9, gain: 0.6, type: "lowpass", f0: 500, f1: 120, attack: 0.12, curve: 1.5 });
      for (let i = 0; i < 4; i++) ping(t + rnd(0.35, 1.3), d, rnd(180, 520), rnd(0.05, 0.12), rnd(0.15, 0.35));
      tone(t + 0.4, d, { f0: rnd(500, 700), f1: rnd(150, 250), dur: 0.5, gain: 0.04, type: "sawtooth" }); // a wheel off
    },
    // A drone: a small pop, an electrical fizz, the rotor winding down, the plastic shell hitting the dirt.
    drone(t, d) {
      blast(t, d, 0.45);
      noise(t, d, { dur: 0.35, gain: 0.25, type: "bandpass", f0: 5000, f1: 2000, q: 4 });
      tone(t, d, { f0: 320, f1: 60, dur: 0.7, gain: 0.12, type: "sawtooth" });
      noise(t + rnd(0.5, 0.7), d, { dur: 0.05, gain: 0.25, type: "bandpass", f0: 900, q: 1.2 });
    },
    // A building: a big blast, two more as the stores go up, then the frame comes down: a long rumble, steel groaning,
    // sheet metal and glass raining, dust.
    building(t, d) {
      blast(t, d, 1.6);
      blast(t + rnd(0.3, 0.45), d, 0.8);
      blast(t + rnd(0.7, 0.95), d, 1.0);
      noise(t + 0.6, d, { buf: brown, dur: 2.6, gain: 0.8, type: "lowpass", f0: 300, f1: 60, attack: 0.5, curve: 1.3 });
      KINDS.groan(t, d);
      for (let i = 0; i < 9; i++) ping(t + rnd(1.0, 2.6), d, rnd(150, 900), rnd(0.04, 0.1), rnd(0.2, 0.6)); // sheet metal
      for (let i = 0; i < 14; i++) noise(t + rnd(1.1, 2.4), d, { dur: rnd(0.01, 0.04), gain: rnd(0.04, 0.12), type: "highpass", f0: rnd(4000, 8000) }); // glass
      noise(t + 1.5, d, { dur: 2.2, gain: 0.12, type: "bandpass", f0: 2500, f1: 1200, attack: 0.6, curve: 1.2 }); // dust
      crackle(t + 1.0, d, 3, 0.1, 30);
    },
    // The steel frame groaning as it folds (a building's collapse).
    groan(t, d) {
      for (const [a, f] of [[0.9, 70], [1.4, 52]]) {
        const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(f * rnd(0.9, 1.1), t + a);
        o.frequency.exponentialRampToValueAtTime(f * 0.6, t + a + 1.2);
        lfo.frequency.value = rnd(5, 9); lg.gain.value = f * 0.08;
        lfo.connect(lg).connect(o.frequency);
        bp.type = "bandpass"; bp.frequency.value = f * 5; bp.Q.value = 3;
        g.gain.setValueAtTime(0.0001, t + a);
        g.gain.exponentialRampToValueAtTime(0.16, t + a + 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + a + 1.3);
        o.connect(bp).connect(g).connect(d);
        for (const x of [o, lfo]) { x.start(t + a); x.stop(t + a + 1.4); }
      }
    },
    // A soldier going down: a body hitting the dirt, kit rattling. (The yelp is a voice line, played separately.)
    infantry(t, d) {
      tone(t, d, { f0: 140, f1: 55, dur: 0.12, gain: 0.5, attack: 0.003 });
      noise(t, d, { dur: 0.09, gain: 0.35, type: "lowpass", f0: 900, attack: 0.004 });
      for (let i = 0; i < 3; i++) noise(t + rnd(0.02, 0.16), d, { dur: rnd(0.008, 0.02), gain: rnd(0.06, 0.14), type: "bandpass", f0: rnd(2000, 4000), q: 3 });
      ping(t + rnd(0.15, 0.3), d, rnd(700, 1100), 0.05, 0.12); // a helmet bouncing
    },
  };
  // Overall levels (the layers add up hot): a vehicle peaks near -6 dBFS up close, a building a little more.
  const LOUD = { blast: 0.55, vehicle: 0.55, drone: 0.45, building: 0.5, infantry: 1.5 };
  const LOUD_REC = { blast: 0.72, vehicle: 0.78, drone: 1.35, building: 0.62, infantry: 1.5 }; // with the recordings
  // With the recordings: far away, a distant boom; close up, crack + body + the synth sub and debris.
  const thump = (t, d, f = 100, gain = 0.6, dur = 0.5) => tone(t, d, { f0: f * rnd(0.9, 1.1), f1: 30, dur, gain, attack: 0.004 });
  const debris = (t, d, n, metal = 0) => {
    for (let i = 0; i < n; i++) noise(t + rnd(0.2, 1.0), d, { dur: rnd(0.008, 0.03), gain: rnd(0.04, 0.1), type: "bandpass", f0: rnd(1500, 5000), q: 2 });
    for (let i = 0; i < metal; i++) ping(t + rnd(0.4, 1.4), d, rnd(180, 600), rnd(0.03, 0.07), rnd(0.15, 0.35));
  };
  const far = (t, d, rate = 1) => smp(t, d, pick(S.far), { rate: rate * rnd(0.9, 1.1), gain: 0.9 });
  const SAMPLED = {
    blast(t, d, v) {
      if (v < 0.35) return far(t, d);
      smp(t, d, pick(S.crack), { rate: rnd(0.85, 1.1), gain: 0.7 });
      smp(t, d, S.chunky, { rate: rnd(0.9, 1.15), gain: 0.8 });
      thump(t, d);
    },
    vehicle(t, d, v) {
      if (v < 0.35) { far(t, d); return; }
      smp(t, d, pick(S.crack), { rate: rnd(0.85, 1.1), gain: 0.75 });
      smp(t + rnd(0, 0.03), d, S.chunky, { rate: rnd(0.85, 1.15), gain: 0.85 });
      thump(t, d, 100, 0.6);
      debris(t, d, 6, 3);
    },
    drone(t, d, v) {
      if (v < 0.35) { far(t, d, 1.4); return; }
      smp(t, d, pick(S.crack), { rate: rnd(1.3, 1.6), gain: 0.55 });
      noise(t, d, { dur: 0.35, gain: 0.18, type: "bandpass", f0: 5000, f1: 2000, q: 4 }); // the fizz
      tone(t, d, { f0: 320, f1: 60, dur: 0.7, gain: 0.08, type: "sawtooth" }); // rotor winding down
      noise(t + rnd(0.5, 0.7), d, { dur: 0.05, gain: 0.2, type: "bandpass", f0: 900, q: 1.2 }); // the shell lands
    },
    building(t, d, v) {
      if (v < 0.3) { far(t, d, 0.85); smp(t + 0.5, d, pick(S.far), { rate: 0.75, gain: 0.7 }); return; }
      smp(t, d, pick(S.crack), { rate: rnd(0.75, 0.9), gain: 0.8 });
      smp(t + 0.02, d, S.ship, { rate: rnd(0.92, 1.05), gain: 0.95 });
      smp(t + rnd(0.35, 0.5), d, S.chunky, { rate: rnd(0.75, 0.85), gain: 0.6 });
      smp(t + rnd(1.0, 1.2), d, S.wall, { rate: rnd(0.8, 0.95), gain: 0.65 }); // the frame comes down
      thump(t, d, 80, 0.7, 0.8);
      KINDS.groan(t, d);
      for (let i = 0; i < 6; i++) ping(t + rnd(1.2, 2.8), d, rnd(150, 900), rnd(0.03, 0.07), rnd(0.2, 0.6));
    },
  };
  const DUR = { blast: 3.6, vehicle: 3.6, drone: 1.5, building: 6, infantry: 0.8 };

  return {
    kinds: Object.keys(KINDS).filter((k) => k !== "groan"),
    /** Load the recordings from `base` (a URL prefix); resolves when they are in (a missing file just stays synth). */
    load(base) {
      const get = (n) => fetch(`${base}${n}.m4a`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? ctx.decodeAudioData(b) : null)).catch(() => null);
      return Promise.all([
        Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((k) => get(`crack-${k}`))).then((l) => { S.crack = l.filter(Boolean); }),
        get("body-chunky").then((b) => { S.chunky = b; }), get("body-ship").then((b) => { S.ship = b; }),
        get("collapse-wall").then((b) => { S.wall = b; }),
        Promise.all([get("far-1"), get("far-2")]).then((l) => { S.far = l.filter(Boolean); }),
      ]);
    },
    get sampled() { return !!ready(); },
    play(kind, t = ctx.currentTime + 0.005, { v = 1, pan = 0 } = {}) {
      if (!KINDS[kind]) return;
      const g = ctx.createGain();
      g.gain.value = (ready() && SAMPLED[kind] ? LOUD_REC : LOUD)[kind] * (0.5 + 0.5 * v);
      g.connect(chain(t, { v, pan, dur: DUR[kind] }));
      if (ready() && SAMPLED[kind]) SAMPLED[kind](t, g, v);
      else KINDS[kind](t, g);
    },
  };
}
