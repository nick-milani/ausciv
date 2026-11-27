// The promo's cut: clips from the captured takes (out/promo/takes/<take>/), in order, with captions and cards.
//
//   take, from (s into the take), dur (s on screen) or beats (× EDIT.beat), speed (take seconds per screen second)
//   crop [x, y, w]: a 16:9 window of the take (1920-wide units), e.g. a cutscene's picture
//   trans: "cut" (default) | "fade" (crossfade, `fade` s) | "glitch" (a digital tear into the clip)
//   zoom: a steady crop-in (1.5 = the middle two thirds) · push: a slow push-in (0.1 = 10% by the clip's end) about `focus` [x, y] (0..1 of the frame)
//   caption {kicker, title, sub, accent, at, until}: the lower-third · card {lines, at}: the full-screen logo card
//   shout {text, at, until, size, sub, style: "plain" (usaciv's gold serif) | "logo" (the game's Impact) | default}
//   stat {n, label, sub, accent}: a big counting number (unused)
//   glitches: [[t, len]] extra tears · dip {in, out}: through black · scan / vignette: looks
//
// The cut, as a director's cut (cut 5): clean plates (no game UI), supersampled 2× takes, a hard cut on the beat
// everywhere except three story beats (the strike, the Foreman), cinematic lower-thirds, cutscenes cropped
// to the picture with a slow push; the logo lands once, on the end card. The song: Vault Chase (violas take 1) from 4.8 s, so its first big hit (6.27 s in
// the song) lands on the strike at 1.47 s; then 64 beats (16 bars) at 139.4 BPM, every cut on a beat.
// The numbers are the game's own counts (web/data: units.json types, techtree.json buildings, campaigns.json,
// tactical/ maps, scenario cutscenes); check them when the data changes.
const CUT = [205, 70, 1510]; // a cutscene's picture, without the player's frame and subtitles

export const EDIT = {
  music: { src: "assets/music/vault-chase-violas-take1.mp3", start: 4.8, gain: 0.95, fadeIn: 0.05, fadeOut: 1.6 },
  beat: 60 / 139.4,
  clips: [
    // The bait, in usaciv's own type: a plain map of Australia, a red target. Cut on the hit.
    { take: "coldopen", from: 4.3, dur: 1.47, push: 0.05, focus: [0.3, 0.36],
      shout: { text: "Looks like a map?", style: "plain", at: 0.12, until: 1.47, size: 120, dim: 0.25 } },
    // The strike, and the game's own logo type: "No. It's a war."
    { take: "coldopen", from: 9.4, beats: 4, speed: 1.15, trans: "glitch",
      shout: { text: "No. It's a war.", style: "logo", at: 0.43, until: 99, size: 190, dim: 0.3 } },
    // The dive, and the premise.
    { take: "coldopen", from: 17.3, beats: 6, speed: 1.45,
      shout: { text: "Australia, 2045.\nBuild the future here, or sell the dirt to a rogue AI.", at: 0.15, until: 99, size: 104, sub: 0.56 } },
    // Action and story, both sides, on the beat.
    { take: "warrig", from: 1.0, beats: 4,
      caption: { kicker: "Factions", title: "Four sides, one continent", sub: "The Collective · the Deep Seam · the Iron Compact · Core Zero", at: 0.1 } },
    { take: "brief", from: 9.0, beats: 3, crop: CUT, push: 0.07, focus: [0.55, 0.4] }, // Harrow: dirt → batteries
    { take: "beasts", from: 8.4, beats: 6,
      caption: { kicker: "Units", title: "18 units, five of them beasts", sub: "Good Boy™ dingoes · Battle Emus · Drop Bears · Croc-Dozers · SharkTank™", at: 0.1, accent: "#ff4fd8" } },
    { take: "dsbrief", from: 3.0, beats: 3, crop: CUT, push: 0.07, focus: [0.5, 0.55] }, // the Deep Seam's ore conveyor
    { take: "portland", from: 15.2, beats: 5,
      caption: { kicker: "Battle maps", title: "18 maps of real Australian terrain", sub: "Fight on land and at sea", at: 0.1 } },
    { take: "twist", from: 2.0, beats: 3, crop: CUT, push: 0.07, focus: [0.6, 0.4] }, // the Collective's party
    { take: "base", from: 7.0, beats: 5, speed: 2.5,
      caption: { kicker: "Build", title: "21 buildings", sub: "A tech tree from raw dirt to batteries", at: 0.1, accent: "#2fe0c4" } },
    { take: "dsbrief", from: 17.0, beats: 2, crop: CUT, push: 0.06 }, // the lease signing
    { take: "brief", from: 17.0, beats: 2, crop: CUT, push: 0.06, focus: [0.5, 0.45] }, // the smelter
    { take: "campaign", from: 0.5, beats: 4, push: 0.2, focus: [0.5, 0.55], zoom: 1.15,
      caption: { kicker: "Campaign", title: "20 missions, two sides", sub: "Pick one", at: 0.1 } },
    { take: "twist", from: 17.6, beats: 4, crop: CUT, push: 0.08, focus: [0.4, 0.45], trans: "glitch",
      caption: { kicker: "Story", title: "24 cutscenes", sub: "Both sides of the story", at: 0.2, accent: "#ff4fd8" } }, // the Foreman
    { take: "beasts", from: 12.0, beats: 2 },
    { take: "warrig", from: 6.0, beats: 3, push: 0.08, focus: [0.75, 0.5] }, // the Compact tower burns
    // The end card over the working base.
    { take: "base", from: 13.0, beats: 8,
      card: { at: 0.05, dim: 0.72, lines: [
        { text: "Pick a side.", size: 48, weight: 600, cond: true, spacing: 2 },
        { text: "A real-time strategy game · free in your browser", size: 30, color: "#36e0ff", wrap: true },
        { text: "Map engine forked from usaciv by Andrej Karpathy · MIT licence", size: 22, color: "rgba(220,230,250,0.7)", wrap: true },
      ] } },
  ],
};
