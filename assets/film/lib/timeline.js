// One clock for picture, captions and sound.
//
// timeline.json names every moment once ("the shadow line", "the word เงา", "two frames after the cut") and this
// module turns those names into seconds. Node builds build/timeline.json with it, the page and the mixer read the
// result, so a retimed voice take moves everything that hangs off it. Pure JS: it runs in Node and in the browser.
//
// A time is a number (seconds) or an expression:
//   "hook"            start of voice line / shot / mark "hook"     "hook.end"  "hook.mid"
//   "hook:เงา"         the moment the word starts in that line     "hook:เงา#2" its second occurrence
//   "hook.end + 0.4"  offset in seconds                            "s2 - 3f"   offset in frames
//   "end - 1.2"       "end" is the end of the film, unless you gave that name to something yourself
const EXPR = /^\s*([\p{L}\p{M}\p{N}_-]+)(?:\.(start|end|mid))?(?::(.+?)(?:#(\d+))?)?(?:\s+([+-])\s*(\d*\.?\d+)\s*(f)?)?\s*$/u;

// [[GameSlash|เกมสแลช]] shows "GameSlash" and is spoken "เกมสแลช".
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}\u{200d}\u{1f3fb}-\u{1f3ff}]/gu;   // shown, not spoken: a computer voice says "face with tears of joy"
const MARKUP = /\[\[([^|\]]+)\|([^\]]+)\]\]/g, BAR = /(\[\[[^\]]*\]\]|\|)/;
// A bar on its own, "one thing|and another", is where a caption has to break. It is neither shown nor spoken.
export const unbar = text => text.split(BAR).filter(p => p !== "|").join("");
export const shown = text => unbar(text).replace(MARKUP, "$1");
export const spoken = text => unbar(text).replace(MARKUP, "$2").replace(EMOJI, "");
function bars(text) {                                                           // their places in the shown text
  const out = [];
  let at = 0;
  for (const p of text.split(BAR)) if (p === "|") out.push(at); else at += shown(p).length;
  return out;
}

export function makeAt(get, fps) {
  return function at(expr) {
    if (typeof expr === "number") return expr;
    const m = EXPR.exec(String(expr));
    if (!m) {
      if (Number.isFinite(+expr) && String(expr).trim()) return +expr;
      throw new Error(`cannot read the time "${expr}" (write offsets with spaces: "hook.end + 0.4")`);
    }
    const [, name, edge = "start", word, nth = "1", sign, amount, inFrames] = m;
    if (/^\d+$/.test(name) && !word) return at(+name + (sign ? (sign === "-" ? -1 : 1) * amount / (inFrames ? fps : 1) : 0));
    const item = get(name);
    let t;
    if (word) {
      if (!item.chars) throw new Error(`"${name}" is not a voice line, so it has no word "${word}"`);
      let i = -1;
      for (let k = 0; k < +nth; k++) { i = item.text.indexOf(word, i + 1); if (i < 0) break; }
      if (i < 0) throw new Error(`the line "${name}" does not contain "${word}"${+nth > 1 ? ` ${nth} times` : ""}`);
      t = charTime(item, i);
    } else t = edge === "mid" ? (item.start + item.end) / 2 : item[edge];
    return sign ? t + (sign === "-" ? -1 : 1) * amount / (inFrames ? fps : 1) : t;
  };
}

// chars: [[from, to, start, end], ...] character spans of the shown text with their absolute times
export function charTime(line, i) {
  let last = line.start;
  for (const [a, b, s, e] of line.chars) {
    if (i < a) return s;
    if (i < b) return s + (e - s) * (i - a) / (b - a);
    last = e;
  }
  return last;
}

// Speaking pace when there is no recording yet, in characters per second without spaces.
// Thai: 11.5-15 measured on three voices (233-306 syllables a minute).
const PACE = { th: 13, ja: 7, zh: 4.5, ko: 7 };

function guess(text, lang) {
  const n = text.replace(/[\s\p{P}]/gu, "").length, stops = (text.match(/[.!?…,;:]|\s/gu) || []).length;
  const pace = PACE[(lang || "en").slice(0, 2)] ?? 14.5;
  return Math.max(.4, n / pace + (lang?.startsWith("th") ? stops * .12 : 0));
}

// src: the parsed timeline.json. measured: { file: seconds }. align: { lineId: {in, out, chars, words, score} }.
export function build(src, { measured = {}, align = {} } = {}) {
  const fps = src.fps ?? 30, [w, h] = src.size ?? [1080, 1920], lang = src.lang ?? "en";
  const snap = t => Math.round(t * fps) / fps;
  const defs = new Map(), done = new Map(), busy = new Set();
  const define = (name, kind, fn) => {
    if (!name || !/^[\p{L}\p{M}\p{N}_-]+$/u.test(name)) throw new Error(`${kind} needs an id made of letters, digits, _ or -: got "${name}"`);
    if (/^\d+$/.test(name)) throw new Error(`${kind} "${name}": a name of digits only would be read as seconds. Call it "${kind[0]}${name}"`);
    if (defs.has(name)) throw new Error(`the name "${name}" is used twice (${defs.get(name).kind} and ${kind})`);
    defs.set(name, { kind, fn });
  };
  const get = name => {
    if (done.has(name)) return done.get(name);
    if (!defs.has(name)) throw new Error(`unknown name "${name}". Known: ${[...defs.keys()].join(", ") || "none"}`);
    if (busy.has(name)) throw new Error(`times go in a circle: ${[...busy, name].join(" -> ")}`);
    busy.add(name);
    const v = defs.get(name).fn();
    busy.delete(name); done.set(name, v);
    return v;
  };
  const at = makeAt(get, fps);

  const voice = src.voice ?? {}, lines = voice.lines ?? [], shots = src.shots ?? [];
  let estimated = false;
  lines.forEach((l, i) => define(l.id, "voice line", () => {
    const text = shown(l.text ?? ""), al = align[l.id], len = l.file ? measured[l.file] : undefined;
    // "in" and "out" are where speech starts and stops inside the file: gaps are what the ear hears, not file padding
    const head = al?.in ?? 0, tail = al?.out ?? len ?? guess(spoken(l.text ?? ""), lang);
    if (len === undefined) estimated = true;
    const start = l.at !== undefined ? at(l.at) : i ? get(lines[i - 1].id).end + (l.gap ?? voice.gap ?? .3) : voice.start ?? .3;
    const fileStart = start - head;
    const chars = al ? al.chars.map(([a, b, s, e]) => [a, b, fileStart + s, fileStart + e]) : [[0, Math.max(1, text.length), start, start + tail - head]];
    return { id: l.id, text, start, end: start + tail - head, file: l.file, fileStart, gain: l.gain ?? 0, chars, words: al?.words, score: al?.score, aligned: !!al, ...(l.text?.includes("|") && { breaks: bars(l.text) }), ...(l.caption === false && { caption: false }) };
  }));
  for (const [name, expr] of Object.entries(src.marks ?? {})) define(name, "mark", () => { const t = snap(at(expr)); return { start: t, end: t }; });
  shots.forEach((s, i) => define(s.id, "shot", () => {
    const start = snap(at(s.at ?? 0));
    const next = shots[i + 1];
    const end = next ? snap(at(next.at)) : length();
    if (end <= start) throw new Error(`shot "${s.id}" ends (${end.toFixed(2)} s) before it starts (${start.toFixed(2)} s)`);
    return { ...s, start, end };
  }));
  if (!defs.has("end")) define("end", "film", () => ({ start: length(), end: length() }));
  let total;
  const length = () => total ??= (() => {
    if (src.duration !== undefined) return snap(at(src.duration));
    if (!lines.length) throw new Error('timeline.json needs a "duration" when there are no voice lines');
    return Math.ceil((Math.max(...lines.map(l => get(l.id).end)) + (src.tail ?? 1)) * fps) / fps;
  })();

  const cue = (list, kind) => (list ?? []).flatMap((c, i) => [].concat(c.at ?? 0).map((t, k, all) =>
    ({ align: "onset", gain: 0, ...c, id: (c.id ?? `${kind}${i + 1}`) + (all.length > 1 ? `-${k + 1}` : ""), t: at(t) })));
  const span = b => ({ gain: 0, ...b, start: at(b.from ?? 0), end: b.to === undefined ? length() : defs.has(b.to) ? get(b.to).end : at(b.to) });
  // a score composed by the studio: its times are counted from the start of the music
  const tuned = (s, from) => ({ ...s, ...(s.sections && { sections: s.sections.map(x => ({ ...x, at: Math.max(0, at(x.at) - from) })) }), ...(s.end !== undefined && { end: at(s.end) - from }) });
  const out = {
    title: src.title ?? "", fps, size: [w, h], lang, words: src.words ?? [], duration: length(), estimated,
    lines: lines.map(l => get(l.id)), shots: shots.map(s => get(s.id)),
    sfx: cue(src.sfx, "sfx"), beds: (src.beds ?? []).map((b, i) => ({ id: `bed${i + 1}`, ...span(b) })),
    music: [].concat(src.music ?? []).map((m, i) => ({ id: `music${i + 1}`, ...span(m), ...(m.score && { score: tuned(m.score, at(m.from ?? 0)) }) })),
    mix: src.mix ?? {}, captions: src.captions ?? {}, names: {},
  };
  for (const name of defs.keys()) { const { start, end } = get(name); out.names[name] = { start, end }; }
  for (const c of [...out.sfx, ...out.shots]) if (c.t > out.duration || c.start >= out.duration) throw new Error(`"${c.id}" is after the end of the film (${out.duration.toFixed(2)} s)`);
  return out;
}

// at("hook:เงา + 2f") for a built timeline, in the page and on the command line
export function reader(t) {
  const lines = new Map(t.lines.map(l => [l.id, l]));
  return makeAt(name => {
    const item = lines.get(name) ?? t.names[name];
    if (!item) throw new Error(`unknown name "${name}". Known: ${Object.keys(t.names).join(", ")}`);
    return item;
  }, t.fps);
}
