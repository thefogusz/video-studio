// The film runtime. It loads build/timeline.json, shows each shot in its own range and puts the whole page at any
// moment you ask for:  window.seek(t).  Everything on screen must be a function of t, never of the frame before.
//
//   const film = await openFilm();
//   film.tl.from("#title", { y: 80, opacity: 0, duration: .5, ease: "power3.out" }, film.at("hook:เงา"));
//   film.onFrame(t => { sun.style.transform = `rotate(${t * 6}deg)`; });
//   film.start();
import { glue, unglue, words } from "./thai.js";
import { charTime, reader } from "./timeline.js";

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;

// cubic-bezier as a function, for eases that match CSS
export function bezier(x1, y1, x2, y2) {
  const f = (a, b, u) => ((1 - 3 * b + 3 * a) * u + (3 * b - 6 * a)) * u * u + 3 * a * u;
  return x => {
    if (x <= 0 || x >= 1) return clamp(x);
    let lo = 0, hi = 1, u = x;
    for (let i = 0; i < 24; i++) { const d = f(x1, x2, u) - x; if (Math.abs(d) < 1e-6) break; if (d > 0) hi = u; else lo = u; u = (lo + hi) / 2; }
    return f(y1, y2, u);
  };
}
export const ease = {
  linear: x => x,
  enter: bezier(.16, 1, .3, 1),        // things arriving: fast, then a long settle
  exit: bezier(.7, 0, .84, 0),         // things leaving: at half to three quarters of the time they took to enter
  move: bezier(.65, 0, .35, 1),        // from one resting place to another
  drop: x => x * x,                    // gravity
};
// Progress of t through [a, b] as 0..1
export const prog = (t, a, b, e = ease.linear) => e(clamp((t - a) / (b - a)));
// 0 -> 1 -> 0: up during [a, a+rise], down during [b-fall, b]
export const pulse = (t, a, b, rise = .2, fall = .2, e = ease.move) => Math.min(prog(t, a, a + rise, e), 1 - prog(t, b - fall, b, e));
// A spring from 0 to 1, t seconds after its start. damping 1: no overshoot (text, interface), .8: a product or card,
// .5: a character or toy. settle: seconds until it rests. Closed form, so any t can be asked for in any order.
export function spring(t, { damping = 1, settle = .6 } = {}) {
  if (t <= 0) return 0;
  let gap;
  if (damping >= 1) { const w = 6.6 / settle; gap = (1 + w * t) * Math.exp(-w * t); }
  else { const w = 4.6 / (damping * settle), d = w * Math.sqrt(1 - damping * damping); gap = Math.exp(-damping * w * t) * (Math.cos(d * t) + damping * w / d * Math.sin(d * t)); }
  return 1 - gap;
}
// Seeded randomness: the same film on every run. const r = random(7); r() ...
export const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x ^= x + Math.imul(x ^ x >>> 7, 61 | x); return ((x ^ x >>> 14) >>> 0) / 4294967296; };
const hash = (n, seed) => random(n * 7919 + seed * 104729 | 0)();
// Smooth wandering between -1 and 1: hand-held drift, flicker, breathing
export function noise(x, seed = 1) { const i = Math.floor(x), f = x - i, k = f * f * (3 - 2 * f); return lerp(hash(i, seed), hash(i + 1, seed), k) * 2 - 1; }
// Hold a moving value for whole steps: 12 a second looks like cut paper or stop motion
export const stepped = (t, perSecond = 12) => Math.floor(t * perSecond + 1e-6) / perSecond;

let names = [];                                                                 // "words" of timeline.json
export async function openFilm({ stage = "#stage", timeline = "build/timeline.json" } = {}) {
  window.FILM_READY = false;
  const data = typeof timeline === "string" ? await (async () => {
    const r = await fetch(timeline);
    if (!r.ok) throw new Error(`no ${timeline}: run "studio timeline" or open the film with "studio preview"`);
    return r.json();
  })() : timeline;
  const root = document.querySelector(stage), [W, H] = data.size, at = reader(data), eps = 1e-6;
  Object.assign(root.style, { position: "relative", width: W + "px", height: H + "px", overflow: "hidden" });
  names = data.words ?? [];
  keepWords(root, data.lang);
  void root.offsetHeight;                                                       // lay the page out, so that it asks for its fonts:
  await document.fonts.ready;                                                   // whatever measures text after openFilm() measures the real font
  const gsap = window.gsap;
  gsap?.config({ force3D: false });                                            // 3D layers are for live playback; here they only cost time
  const tl = gsap?.timeline({ paused: true });
  const frames = [], waits = [], blur = [];

  // A shot is on screen from its start to the next shot's start. data-lead / data-trail (seconds) keep it longer on
  // either side, for a transition that shows both. visibility, not display: hidden shots still have a layout to measure.
  const shots = data.shots.map(s => {
    const el = document.getElementById(s.id);
    return el && { ...s, el, from: s.start - +(el.dataset.lead ?? 0), to: s.end + +(el.dataset.trail ?? 0) };
  }).filter(Boolean);

  function draw(t) {
    for (const s of shots) s.el.style.visibility = t >= s.from - eps && (t < s.to - eps || s.to >= data.duration - eps) ? "visible" : "hidden";
    tl?.time(t, false);
    for (const a of cssAnimations) a.currentTime = t * 1000;
    waits.length = 0;
    for (const f of frames) { const r = f(t); if (r instanceof Promise) waits.push(r); }
    if (waits.length) return Promise.all(waits);
  }
  let cssAnimations = [];

  const film = {
    data, root, W, H, at, tl, duration: data.duration, fps: data.fps,
    shot: id => { const s = data.shots.find(s => s.id === id); if (!s) throw new Error(`no shot "${id}"`); return s; },
    line: id => { const l = data.lines.find(l => l.id === id); if (!l) throw new Error(`no voice line "${id}"`); return l; },
    // the moment the i-th character of a line is spoken
    charAt: (id, i) => charTime(film.line(id), i),
    onFrame(fn) { frames.push(fn); return film; },
    // Ask the renderer for real motion blur (several moments per frame) in a fast stretch. Slow stretches stay cheap.
    blur(from, to, samples = 8) { blur.push([at(from), at(to), samples]); return film; },

    // Play numbered pictures (a Bob or Blender render, frames cut from footage) on an <img>.
    // pattern "img/lamp/%04d.webp"; the first file is number `first`. loop: true | false (holds the last picture)
    // frame: t => 0..count-1 plays them your own way: slower, backwards, eased, held
    sequence(img, { pattern, count, fps = data.fps, start = 0, first = 1, loop = false, frame }) {
      const t0 = at(start), url = n => pattern.replace(/%0?(\d*)d/, (_, w) => String(n).padStart(+w || 1, "0"));
      let shown = "";
      frames.push(t => {
        let i = Math.floor((frame ? frame(t) : (t - t0) * fps) + 1e-4);
        i = loop ? (i % count + count) % count : clamp(i, 0, count - 1);
        const src = url(i + first);
        if (src === shown) return;
        shown = src; img.src = src;
        return img.decode().catch(() => { throw new Error(`cannot show ${src}`); });
      });
      return film;
    },

    start() {
      cssAnimations = document.getAnimations({ subtree: true });              // CSS and Web Animations follow the film clock too
      for (const a of cssAnimations) a.pause();
      window.DURATION = data.duration;
      window.BLUR = blur;
      window.seek = t => draw(clamp(t, 0, data.duration));
      fit();
      // HyperFrames opens the same page: https://github.com/heygen-com/hyperframes
      Object.assign(root.dataset, { compositionId: "main", start: "0", duration: String(data.duration), width: String(W), height: String(H) });
      if (tl) { tl.to({}, { duration: .001 }, data.duration - .001); (window.__timelines ??= {}).main = tl; }
      addEventListener("hf-seek", e => { const r = draw(e.detail.time); if (r) e.detail.waitUntil?.(r); });
      const r = draw(0);
      (r ?? Promise.resolve()).then(() => { window.FILM_READY = true; });
      return film;
    },
  };
  // In a small window (preview) the stage is scaled to fit; in the renderer the window is the stage.
  function fit() { const k = Math.min(innerWidth / W, innerHeight / H); root.style.transformOrigin = "0 0"; root.style.transform = k < .999 ? `scale(${k})` : ""; document.documentElement.style.overflow = k < .999 ? "hidden" : ""; }
  addEventListener("resize", fit);
  return film;
}

// Shrink a text box's font until its content fits its width (and height, when it has one)
export function fitText(el, { min = 20 } = {}) {
  let size = parseFloat(getComputedStyle(el).fontSize);
  while (size > min && (el.scrollWidth > el.clientWidth + 1 || (el.clientHeight && el.scrollHeight > el.clientHeight + 1))) el.style.fontSize = (size -= Math.max(1, size * .04)) + "px";
  return size;
}

// Keep the browser from breaking a line inside a Thai word (thai.js knows which it gets wrong). openFilm() does it for
// the text that is in the page; call it again for text you add later.
export function keepWords(root, lang = "th", keep = names) {
  if (!lang.startsWith("th")) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
  while (walk.nextNode()) if (/[\u0e00-\u0e7f]/.test(walk.currentNode.data) && !walk.currentNode.parentElement.closest("svg, script, style, textarea")) nodes.push(walk.currentNode);
  for (const n of nodes) { const text = glue(unglue(n.data), lang, keep); if (text !== n.data) n.data = text; }
}

// Split text into word spans for staggered type. Thai has no spaces: it is split by dictionary, never by letter, which
// would tear vowels and tone marks off their consonants. keep: names that must stay whole ("words" in timeline.json).
export function splitWords(el, { lang = document.documentElement.lang || "th", keep = names } = {}) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [], out = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);                         // a <br> or a coloured <b> between them stays what it is
  for (const node of nodes) {
    const box = document.createDocumentFragment();
    let last = null, open = "";                                                 // punctuation moves with its word: a bracket with the one after it, a comma with the one before
    const put = text => {
      const span = document.createElement("span");
      span.textContent = open + text; span.style.display = "inline-block"; span.style.whiteSpace = "nowrap"; span.className = "word";
      open = ""; box.append(span); out.push(span);
      return span;
    };
    for (const word of words(unglue(node.data), lang, keep)) {
      if (!word.trim()) { if (open) put(""); box.append(word); last = null; }
      else if (!/^[\p{P}\p{M}]+$/u.test(word)) last = put(word);
      else if (last) last.append(word); else open += word;
    }
    if (open) put("");
    node.replaceWith(box);
  }
  return out;
}

// Captions from the timeline's cues. Style them in CSS:  .cap (one cue)  .cap .w (a word)  .on (being spoken)  .past
export function captions(film, el, { pop = .12, onCue } = {}) {
  let shown = -1;
  film.onFrame(t => {
    const cues = film.data.cues, i = cues.findIndex(c => !c.hidden && t >= c.start - 1e-6 && t < c.end - 1e-6);
    if (i !== shown) {
      shown = i;
      el.textContent = "";
      if (i >= 0) {
        const box = document.createElement("div");
        box.className = "cap";
        for (const w of cues[i].words) { if (w.space) box.append(" "); const s = document.createElement("span"); s.className = "w"; s.textContent = w.text; box.append(s); }
        el.append(box);
        onCue?.(cues[i], box);
      }
    }
    if (i < 0) return;
    const c = cues[i], box = el.firstChild, k = pop ? spring(t - c.start + 1 / film.fps, { damping: .75, settle: pop * 3 }) : 1;
    box.style.transform = `scale(${lerp(.86, 1, k)})`;
    [...box.querySelectorAll(".w")].forEach((s, j) => { const w = c.words[j], next = c.words[j + 1]; s.classList.toggle("on", t >= w.start - 1e-6 && t < (next?.start ?? c.end)); s.classList.toggle("past", !!next && t >= next.start); });
  });
}
