// The promo's editor: lays the captured takes out per edit.mjs, draws the captions and the cards, mixes the song,
// and encodes the MP4 (H.264 + AAC with WebCodecs, muxed by usaciv's web/dev/trailer/mp4.js). Run headless by
// tools/promo.mjs cut; window.renderPromo({format, draft, takes, file}) → {seconds, bytes, width, height}.
import { muxMp4 } from "/dev/trailer/mp4.js";
import { EDIT } from "./edit.mjs";

const FPS = 30, SR = 48000, AAC_FRAME = 1024;
const COND = '"Avenir Next Condensed", "DIN Alternate", Bahnschrift, "Arial Narrow", sans-serif';
const SANS = '-apple-system, "Helvetica Neue", system-ui, sans-serif';
const C = { cyan: "#36e0ff", magenta: "#ff4fd8", ochre: "#f0a640", navy: "rgba(8,16,34,0.78)", turq: "#2fe0c4", red: "#ff3b3b", gold: "#f2c14e" };

const clamp01 = (t) => Math.max(0, Math.min(1, t));
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
/** 0 → 1 over [a, a + fin], 1 → 0 over [b - fout, b]. */
const win = (t, a, b, fin = 0.3, fout = 0.3) => Math.min(smooth((t - a) / fin), smooth((b - t) / fout));
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// --- the timeline -------------------------------------------------------------------------------------------------
/** Lay the clips end to end: each clip starts where the last ended, minus the incoming transition's overlap. */
function layout(edit) {
  let t = 0;
  const clips = edit.clips.map((c0, i) => {
    const c = c0.beats != null ? { ...c0, dur: c0.beats * edit.beat } : c0; // cut on the beat
    const ov = i === 0 ? 0 : (c.trans === "fade" ? c.fade ?? 0.4 : 0);
    const t0 = Math.max(0, t - ov);
    t = t0 + c.dur;
    return { ...c, t0, t1: t, i };
  });
  return { clips, duration: t };
}

// --- frames -------------------------------------------------------------------------------------------------------
const cache = new Map(); // "take/n" → ImageBitmap
async function frameOf(take, n, takes) {
  n = Math.max(0, Math.min((takes[take] || 1) - 1, n));
  const key = `${take}/${n}`;
  if (cache.has(key)) return cache.get(key);
  const res = await fetch(`/__out/takes/${take}/${String(n).padStart(5, "0")}.jpg`);
  if (!res.ok) throw new Error(`missing frame ${key}`);
  const bmp = await createImageBitmap(await res.blob());
  cache.set(key, bmp);
  if (cache.size > 90) { const [k, b] = cache.entries().next().value; b.close(); cache.delete(k); }
  return bmp;
}

/** Draw one clip's frame at its local time u into ctx (W×H), with its crop / push-in and its look. `crop` [x, y, w]
 *  is a 16:9 window of the take in 1920-wide units (e.g. a cutscene's picture without its frame and subtitles). */
async function drawClip(ctx, W, H, c, u, takes, vertical) {
  const n = Math.round((c.from + u * (c.speed || 1)) * FPS);
  const img = await frameOf(c.take, n, takes);
  const k0 = img.width / 1920; // takes are captured at 2× (3840 wide)
  const [cx0, cy0, cw0] = c.crop || [0, 0, 1920];
  const ch0 = cw0 * 9 / 16;
  const k = c.dur > 0 ? u / c.dur : 0;
  const z = (c.zoom || 1) * (1 + (c.push || 0) * (0.35 * k + 0.65 * smooth(k))); // never parked: a steady push
  const fx = c.focus ? c.focus[0] : 0.5, fy = c.focus ? c.focus[1] : 0.5;
  let sw = cw0 / z, sh = ch0 / z;
  if (vertical) { sw = sh * (W / H); }
  const sx = cx0 + Math.max(0, Math.min(cw0 - sw, fx * cw0 - sw / 2)), sy = cy0 + Math.max(0, Math.min(ch0 - sh, fy * ch0 - sh / 2));
  ctx.drawImage(img, sx * k0, sy * k0, sw * k0, sh * k0, 0, 0, W, H);
}

// --- looks: glitch, vignette, captions, cards ---------------------------------------------------------------------
function vignette(ctx, W, H, a) {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** A digital tear: slices of the frame shoved sideways, the channels split, a few bright bars. */
function glitch(ctx, W, H, amt, seed) {
  if (amt <= 0) return;
  const cv = ctx.canvas;
  const bands = 7 + Math.floor(hash(seed) * 6);
  for (let b = 0; b < bands; b++) {
    const y = Math.floor(hash(seed + b * 3.1) * H), h = Math.floor((0.01 + hash(seed + b * 7.7) * 0.07) * H);
    const dx = Math.round((hash(seed + b * 1.3) - 0.5) * W * 0.12 * amt);
    ctx.drawImage(cv, 0, y, W, h, dx, y, W, h);
  }
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = 0.35 * amt;
  ctx.drawImage(cv, Math.round(10 * amt * (W / 1920)), 0);
  ctx.fillStyle = `rgba(255,79,216,${0.18 * amt})`;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  ctx.fillStyle = `rgba(54,224,255,${0.5 * amt})`;
  for (let b = 0; b < 3; b++) ctx.fillRect(0, hash(seed + 40 + b) * H, W, 2 + hash(seed + 50 + b) * 6);
}

function scanlines(ctx, W, H, a) {
  ctx.fillStyle = `rgba(0,0,0,${a})`;
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 2);
}

/** Text with a hard shadow, letter-spaced (canvas letterSpacing). */
function text(ctx, s, x, y, { font, color = "#fff", spacing = 0, align = "left", shadow = true, alpha = 1 }) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = font;
  ctx.letterSpacing = `${spacing}px`;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  if (shadow) { ctx.shadowColor = "rgba(0,0,0,0.85)"; ctx.shadowBlur = 14; ctx.shadowOffsetY = 2; }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  ctx.restore();
}

/** The lower-third, cinematic: a soft scrim from the bottom, a kicker after a short rule, the title, one line. */
function caption(ctx, W, H, cap, a, p, vertical) {
  if (a <= 0) return;
  const s = W / 1920 * (vertical ? 1.9 : 1);
  const x = vertical ? 56 * s / 1.9 : 96 * s, base = vertical ? H * 0.74 : H - (cap.sub ? 128 : 96) * s;
  ctx.save();
  ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(0, H * 0.55, 0, H);
  g.addColorStop(0, "rgba(2,6,14,0)"); g.addColorStop(1, "rgba(2,6,14,0.72)");
  ctx.fillStyle = g;
  ctx.fillRect(0, H * 0.55, W, H * 0.45);
  const rise = (1 - easeOut(p)) * 18 * s;
  const acc = cap.accent || C.cyan;
  ctx.fillStyle = acc;
  ctx.fillRect(x, base - 112 * s + rise - 9 * s, 46 * s * easeOut(p * 1.5), 3 * s);
  text(ctx, cap.kicker.toUpperCase(), x + 62 * s, base - 112 * s + rise, { font: `700 ${26 * s}px ${COND}`, color: acc, spacing: 7 * s, shadow: false });
  text(ctx, cap.title, x - 3 * s, base - 30 * s + rise, { font: `700 ${78 * s}px ${COND}`, spacing: 1 * s });
  if (cap.sub) text(ctx, cap.sub, x, base + 22 * s + rise, { font: `500 ${30 * s}px ${SANS}`, color: "rgba(232,241,255,0.9)" });
  ctx.restore();
}

/** A full-screen card: the logo (AUSCIV + RMX), lines under it. */
function card(ctx, W, H, cd, a, k, vertical) {
  if (a <= 0) return;
  const s = (vertical ? W / 1080 : W / 1920);
  ctx.save();
  ctx.globalAlpha = a * (cd.dim ?? 0.72);
  ctx.fillStyle = "#03060d";
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  vignette(ctx, W, H, 0.8 * a);
  ctx.save();
  ctx.globalAlpha = a;
  const cy = H / 2 + (cd.y || 0) * s;
  // the game's logo (style.css .tc-max): Impact, skewed, a sunset gradient with a dark stroke and glow; RMX stamped
  const big = (vertical ? 180 : 200) * s * (0.94 + 0.06 * easeOut(k));
  const IMPACT = 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif';
  ctx.font = `900 ${big}px ${IMPACT}`;
  ctx.letterSpacing = `${0.07 * big}px`;
  const ww = ctx.measureText("AUSCIV").width;
  const rs = big * 0.26;
  ctx.font = `900 ${rs}px ${IMPACT}`;
  ctx.letterSpacing = `${0.18 * rs}px`;
  const rw = ctx.measureText("RMX").width;
  const total = ww + 30 * s + rw;
  const lx = W / 2 - total / 2;
  ctx.save();
  ctx.translate(lx, cy);
  ctx.transform(1, 0, Math.tan(-9 * Math.PI / 180), 1, 0, 0);
  ctx.font = `900 ${big}px ${IMPACT}`;
  ctx.letterSpacing = `${0.07 * big}px`;
  const grad = ctx.createLinearGradient(0, -big * 0.8, 0, 0);
  for (const [o, c] of [[0, "#fffbe0"], [0.32, "#ffd866"], [0.58, "#ff9a30"], [0.82, "#d2541a"], [1, "#8a2a0a"]]) grad.addColorStop(o, c);
  ctx.shadowColor = "rgba(255,130,40,0.6)"; ctx.shadowBlur = 22 * s;
  ctx.fillStyle = "#000"; ctx.fillText("AUSCIV", 5 * s, 5 * s);
  ctx.shadowBlur = 0;
  ctx.fillStyle = grad; ctx.fillText("AUSCIV", 0, 0);
  ctx.lineWidth = 2 * s; ctx.strokeStyle = "#2a0e04"; ctx.strokeText("AUSCIV", 0, 0);
  ctx.restore();
  ctx.save();
  ctx.translate(lx + ww + 30 * s, cy - big * 0.62);
  ctx.rotate(-9 * Math.PI / 180);
  ctx.fillStyle = "rgba(40,12,4,0.7)"; ctx.strokeStyle = "#c2410c"; ctx.lineWidth = 4 * s;
  ctx.fillRect(-10 * s, -rs * 0.95, rw + 20 * s, rs * 1.25); ctx.strokeRect(-10 * s, -rs * 0.95, rw + 20 * s, rs * 1.25);
  text(ctx, "RMX", 0, 0, { font: `900 ${rs}px ${IMPACT}`, color: "#ff6a3a", spacing: 0.18 * rs, shadow: false });
  ctx.restore();
  let y = cy + 78 * s;
  for (const [i, line] of (cd.lines || []).entries()) {
    const la = smooth((k - 0.25 - i * 0.18) / 0.35);
    const fs = (line.size || 38) * s * (vertical ? 1.15 : 1);
    if (vertical && line.wrap) {
      // vertical: break long lines at " · "
      for (const part of line.text.split(" · ")) {
        text(ctx, part, W / 2, y, { font: `${line.weight || 500} ${fs}px ${line.cond ? COND : SANS}`, color: line.color || "#e8f1ff", align: "center", spacing: line.spacing ? line.spacing * s : 0, alpha: la });
        y += fs * 1.35;
      }
      y += fs * 0.3;
      continue;
    }
    text(ctx, line.text, W / 2, y, { font: `${line.weight || 500} ${fs}px ${line.cond ? COND : SANS}`, color: line.color || "#e8f1ff", align: "center", spacing: line.spacing ? line.spacing * s : 0, alpha: la });
    y += fs * 1.6;
  }
  ctx.restore();
}

/** A big centred line that slams in (the opening's "Looks like a map?" / "No. It's a war."). */
function shout(ctx, W, H, sh, u, vertical) {
  const a = win(u, sh.at || 0, sh.until ?? 99, 0.08, 0.15);
  if (a <= 0) return;
  const s = W / 1920 * (vertical ? 1.6 : 1);
  const k = clamp01((u - (sh.at || 0)) / 0.18);
  const size = (sh.size || 150) * s * (1.25 - 0.25 * easeOut(k));
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = `rgba(0,0,0,${(sh.dim ?? 0.35) * a})`;
  ctx.fillRect(0, 0, W, H);
  // "\n" breaks lines; each line after the first is `sub` × the size
  const lines = sh.text.split("\n"), lh = size * 1.15;
  let y = H / 2 + size * 0.33 - ((lines.length - 1) * lh) / 2;
  ctx.letterSpacing = `${2 * s}px`;
  ctx.textAlign = "center";
  ctx.fillStyle = sh.color || "#ffffff";
  // styles: "plain" usaciv's own title type (a gold serif: the bait); "logo" the game's Impact, skewed, in its sunset
  // gradient; default the condensed sans
  const face = sh.style === "plain" ? `400 %px "Palatino Linotype", Palatino, Georgia, serif`
    : sh.style === "logo" ? `900 %px Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif` : `800 %px ${COND}`;
  if (sh.style === "logo") {
    const gr = ctx.createLinearGradient(0, y - size * 0.8, 0, y);
    for (const [o, c] of [[0, "#fffbe0"], [0.32, "#ffd866"], [0.58, "#ff9a30"], [0.82, "#d2541a"], [1, "#8a2a0a"]]) gr.addColorStop(o, c);
    ctx.fillStyle = gr;
    ctx.translate(W / 2, 0); ctx.transform(1, 0, Math.tan(-9 * Math.PI / 180), 1, 0, 0); ctx.translate(-W / 2, 0);
  } else if (sh.style === "plain") {
    const gr = ctx.createLinearGradient(0, y - size * 0.8, 0, y);
    gr.addColorStop(0, "#f6e7c1"); gr.addColorStop(1, "#c9a45c");
    ctx.fillStyle = gr;
  }
  lines.forEach((line, i) => {
    const fs = i ? size * (sh.sub || 1) : size;
    ctx.font = face.replace("%", fs);
    ctx.shadowColor = sh.glow || (sh.style === "plain" ? "rgba(0,0,0,0.7)" : sh.style === "logo" ? "rgba(255,120,30,0.65)" : "rgba(54,224,255,0.8)");
    ctx.shadowBlur = 40 * s;
    ctx.fillText(line, W / 2, y);
    ctx.shadowBlur = 0;
    ctx.fillText(line, W / 2, y);
    y += lh;
  });
  ctx.restore();
}

/** A stat: a big number counting up, a label beside it, a line under it (lower left). */
function stat(ctx, W, H, st, u, dur, vertical) {
  const at = st.at ?? 0.05;
  const a = win(u, at, dur - 0.04, 0.15, 0.2);
  if (a <= 0) return;
  const s = W / 1920 * (vertical ? 1.9 : 1);
  const n = Math.round(st.n * easeOut((u - at) / 0.6));
  const x = 90 * s, y = vertical ? H * 0.78 : H - 150 * s;
  const slide = (1 - easeOut((u - at) / 0.35)) * -60 * s;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(slide, 0);
  const g = ctx.createLinearGradient(0, y - 230 * s, 0, y + 120 * s);
  g.addColorStop(0, "rgba(3,8,20,0)"); g.addColorStop(0.45, "rgba(3,8,20,0.55)"); g.addColorStop(1, "rgba(3,8,20,0.75)");
  ctx.fillStyle = g;
  ctx.fillRect(-slide, y - 230 * s, W * 0.75, 400 * s);
  ctx.font = `800 ${200 * s}px ${COND}`;
  ctx.letterSpacing = "0px";
  const nw = ctx.measureText(String(st.n)).width;
  text(ctx, String(n), x, y, { font: `800 ${200 * s}px ${COND}`, color: st.accent || C.cyan });
  text(ctx, st.label.toUpperCase(), x + nw + 28 * s, y - 18 * s, { font: `800 ${78 * s}px ${COND}`, spacing: 4 * s });
  if (st.sub) text(ctx, st.sub, x + 6 * s, y + 58 * s, { font: `500 ${34 * s}px ${SANS}`, color: "rgba(232,241,255,0.92)" });
  ctx.restore();
}

// --- one output frame ---------------------------------------------------------------------------------------------
async function drawFrame(ctx, W, H, tl, T, takes, vertical) {
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const on = tl.clips.filter((c) => T >= c.t0 && T < c.t1);
  for (const c of on) {
    const u = T - c.t0;
    ctx.save();
    if (c.trans === "fade" && c.i > 0) ctx.globalAlpha = smooth(u / (c.fade ?? 0.4));
    if (c.take) await drawClip(ctx, W, H, c, u, takes, vertical);
    ctx.restore();
  }
  for (const c of on) {
    const u = T - c.t0;
    if (c.scan) scanlines(ctx, W, H, c.scan);
    if (c.vignette) vignette(ctx, W, H, c.vignette);
    // glitch: into the clip (trans "glitch"), and anywhere the clip asks (c.glitches: [[t, len]])
    let g = 0;
    if (c.trans === "glitch" && u < 0.22) g = 1 - u / 0.22;
    if (c.t1 - T < 0.12 && tl.clips[c.i + 1]?.trans === "glitch") g = Math.max(g, 1 - (c.t1 - T) / 0.12);
    for (const [gt, gl] of c.glitches || []) if (u >= gt && u < gt + gl) g = Math.max(g, 0.8);
    if (g > 0) glitch(ctx, W, H, g, Math.floor(T * FPS));
    if (c.dip) { // through black at the clip's start and/or end
      const a = Math.max(c.dip.in ? 1 - u / c.dip.in : 0, c.dip.out ? 1 - (c.t1 - T) / c.dip.out : 0);
      if (a > 0) { ctx.fillStyle = `rgba(0,0,0,${clamp01(a)})`; ctx.fillRect(0, 0, W, H); }
    }
    if (c.card) card(ctx, W, H, c.card, win(u, c.card.at || 0, c.dur + 1, 0.45, 0.3), clamp01((u - (c.card.at || 0)) / 1.1), vertical);
    if (c.shout) for (const sh of [].concat(c.shout)) shout(ctx, W, H, sh, u, vertical);
    if (c.stat) stat(ctx, W, H, c.stat, u, c.dur, vertical);
    if (c.caption) {
      const at = c.caption.at ?? 0.25, until = c.caption.until ?? c.dur - 0.05;
      caption(ctx, W, H, c.caption, win(u, at, until, 0.3, 0.25), clamp01((u - at) / 0.6), vertical);
    }
  }
}

// --- audio --------------------------------------------------------------------------------------------------------
/** The song: decoded, cut at `start`, faded in and out, lowered to `gain`, trimmed to the video. */
async function mixAudio(duration) {
  const m = EDIT.music;
  const res = await fetch(`/${m.src}`);
  const ac = new OfflineAudioContext(2, Math.ceil(duration * SR), SR);
  const buf = await ac.decodeAudioData(await res.arrayBuffer());
  const src = ac.createBufferSource();
  src.buffer = buf;
  const g = ac.createGain();
  const fin = m.fadeIn ?? 0.05, fout = m.fadeOut ?? 1.5, gain = m.gain ?? 0.9;
  g.gain.setValueAtTime(0, 0);
  g.gain.linearRampToValueAtTime(gain, fin);
  g.gain.setValueAtTime(gain, Math.max(fin, duration - fout));
  g.gain.linearRampToValueAtTime(0, duration);
  src.connect(g).connect(ac.destination);
  src.start(0, m.start || 0);
  const out = await ac.startRendering();
  return [out.getChannelData(0), out.getChannelData(1)];
}

const bytesOf = (d) => (d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)));
async function encodeAac(chs) {
  const out = [];
  let asc = null, err = null;
  const enc = new AudioEncoder({
    output(c, meta) {
      if (meta?.decoderConfig?.description && !asc) asc = bytesOf(meta.decoderConfig.description);
      const d = new Uint8Array(c.byteLength);
      c.copyTo(d);
      out.push(d);
    },
    error(e) { err = e; },
  });
  enc.configure({ codec: "mp4a.40.2", sampleRate: SR, numberOfChannels: 2, bitrate: 192000, bitrateMode: "constant" });
  const n = chs[0].length;
  for (let p = 0; p < n; p += AAC_FRAME) {
    const k = Math.min(AAC_FRAME, n - p);
    const b = new Float32Array(2 * k);
    b.set(chs[0].subarray(p, p + k), 0);
    b.set(chs[1].subarray(p, p + k), k);
    const ad = new AudioData({ format: "f32-planar", sampleRate: SR, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round((p / SR) * 1e6), data: b });
    enc.encode(ad);
    ad.close();
    if (err) throw err;
  }
  await enc.flush();
  enc.close();
  if (err) throw err;
  return { asc, chunks: out };
}

// --- render -------------------------------------------------------------------------------------------------------
window.renderPromo = async ({ format = "landscape", draft = false, takes, file }) => {
  const vertical = format === "vertical";
  const W = vertical ? (draft ? 540 : 1080) : draft ? 960 : 1920;
  const H = vertical ? (draft ? 960 : 1920) : draft ? 540 : 1080;
  const fps = draft ? 15 : FPS;
  const tl = layout(EDIT);
  const frames = Math.round(tl.duration * fps);
  const cv = new OffscreenCanvas(W, H);
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  let avcC = null, colorSpace = null, err = null;
  const samples = [];
  const enc = new VideoEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description && !avcC) { avcC = bytesOf(meta.decoderConfig.description); colorSpace = meta.decoderConfig.colorSpace || null; }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, duration: 1, key: chunk.type === "key" });
    },
    error(e) { err = e; },
  });
  enc.configure({ codec: W * H > 1920 * 1080 / 2 ? "avc1.640028" : "avc1.64001f", width: W, height: H, bitrate: draft ? 2.5e6 : 8e6, framerate: fps, avc: { format: "avc" }, latencyMode: "quality", bitrateMode: "variable" });
  for (let i = 0; i < frames; i++) {
    await drawFrame(ctx, W, H, tl, i / fps, takes, vertical);
    // from the pixels (a VideoFrame of the canvas itself comes out black in headless Chrome)
    const px = ctx.getImageData(0, 0, W, H).data;
    const vf = new VideoFrame(px, { format: "RGBA", codedWidth: W, codedHeight: H, timestamp: Math.round((i / fps) * 1e6), duration: Math.round(1e6 / fps) });
    enc.encode(vf, { keyFrame: i % (fps * 2) === 0 });
    vf.close();
    if (err) throw err;
    while (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 2));
    if (i % (fps * 5) === 0) console.log(`${format}: ${(i / fps).toFixed(0)} / ${tl.duration.toFixed(0)} s`);
  }
  await enc.flush();
  enc.close();
  if (err) throw err;
  const chs = await mixAudio(frames / fps);
  const { asc, chunks } = await encodeAac(chs);
  const bytes = muxMp4({
    width: W, height: H, timescale: fps, avcC, colorSpace, samples,
    audio: { sampleRate: SR, channels: 2, asc, skip: 2112, duration: chs[0].length, samples: chunks.map((data) => ({ data, duration: AAC_FRAME })) },
  });
  const r = await fetch(`/__out/${file}`, { method: "POST", body: bytes });
  if (!r.ok) throw new Error("could not save the MP4");
  return { seconds: frames / fps, bytes: bytes.length, width: W, height: H };
};

/** One frame of the cut as a JPEG data URL (for review stills: tools/promo.mjs stills). */
window.stillPromo = async ({ T, format = "landscape", takes }) => {
  const vertical = format === "vertical";
  const W = vertical ? 1080 : 1920, H = vertical ? 1920 : 1080;
  const cv = new OffscreenCanvas(W, H);
  await drawFrame(cv.getContext("2d"), W, H, layout(EDIT), T, takes, vertical);
  const blob = await cv.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return new Uint8Array(await blob.arrayBuffer());
};
window.promoLength = () => layout(EDIT).duration;
