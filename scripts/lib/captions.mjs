// Group timed words into caption cues. Breaks fall where a reader would pause: at the script's own spaces and
// punctuation and at real silences, never inside a word, never leaving a dangling "ที่" / "of" at the end.
import { words as splitText } from "../../assets/film/lib/thai.js";
import { charTime } from "../../assets/film/lib/timeline.js";

const list = s => s.split(" ");
const DANGLING = new Set(list("ที่ ซึ่ง อัน และ หรือ แต่ ของ ใน บน ใต้ จาก ถึง กับ แก่ ต่อ เพื่อ โดย การ ความ เป็น คือ จะ ได้ ไม่ ถ้า หาก แม้ เมื่อ ตอน เพราะ ให้ ทำให้ ทั้ง อย่าง ต้อง ควร อาจ กำลัง เคย อยาก จึง ก็ มี ยิ่ง ตั้งแต่ ระหว่าง เหมือน ที่จะ อย่า เพิ่ง จน พอ ลอง ใช้ สี สิ่ง ทำความ แล้ว แล้วก็ " +
  "a an the of in on at to for with and or but that which is are was were be not if when my your his her its our their this these"));
const CLINGING = new Set(list("ว่า กว่า ก็ นั้น นี้ นั่น นี่ ด้วย เลย ไหม มั้ย หรอก แหละ ล่ะ นะ ครับ ค่ะ คะ จ้ะ นะครับ นะคะ มาก"));       // should not open a cue
// In Thai that runs on without spaces these are the only hints: words a new phrase begins with, and words that close a sentence.
const OPENING = new Set(list("แต่ และ หรือ เพราะ เพราะว่า เพราะฉะนั้น ดังนั้น ถ้า หาก แม้ แม้ว่า เมื่อ ซึ่ง เพื่อ โดย จึง จากนั้น หลังจาก ตั้งแต่ ส่วน แล้ว แล้วก็ อย่า ห้าม ทำไม วันนี้ ตอนนี้ สวัสดี"));
const LEANING = new Set(list("การ ความ ที่ ที่จะ ใน บน จาก กับ ให้ ทำให้ เป็น คือ ต้อง จะ ไม่ ถึง ประมาณ ภายใน เหมือน ใช้ ลอง"));
const CLOSING = new Set(list("ครับ ค่ะ คะ จ้ะ นะครับ นะคะ"));
const GLUE = /^(ๆ|ฯ|[!?…,.;:%)\]”’"]+|[\p{Extended_Pictographic}\u{fe0f}\u{200d}\u{1f3fb}-\u{1f3ff}]+)$/u;                                    // stays with the word before it
const UNIT = new Set(list("บาท ปี เดือน สัปดาห์ วัน ชั่วโมง นาที วินาที คน ครั้ง เปอร์เซ็นต์ ตัว อัน เรื่อง ใบ ชิ้น ดวง หลัง เล่ม คัน ข้อ อย่าง แบบ เท่า องศา กิโลเมตร เมตร เซนติเมตร กิโลกรัม กรัม สิบ ร้อย พัน หมื่น แสน ล้าน"));
const COUNT = /(\p{N}|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|ร้อย|พัน|หมื่น|แสน|ล้าน|กี่|หลาย|ครึ่ง)$/u;      // and a unit with its number

const NUMBER = /^((?!(1\d|20)\d\d$)\p{N}[\p{N}.,]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(thir|four|fif|six|seven|eigh|nine)teen|(twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|million|billion)$/iu;      // not a year
const THAI = /[\u0e00-\u0e7f]/;

// Words of a line as { text, start, end, space } with absolute times. line.timed: words that have their own times
// (a transcript). Without an alignment the platform's own dictionary splits the text (coarser: run "studio align"
// for the real thing). names: words that must stay whole.
export function lineWords(line, lang, names = []) {
  let raw = line.timed;
  if (!raw) {
    let spans = line.words;
    if (!spans) {
      spans = [];
      let at = 0;
      for (const w of splitText(line.text, lang, names)) { if (w.trim()) spans.push([at, at + w.length]); at += w.length; }
    }
    raw = spans.map(([a, b], i) => ({ text: line.text.slice(a, b), start: charTime(line, a), end: i + 1 < spans.length ? charTime(line, b) : line.end, last: charTime(line, b - 1), space: i > 0 && spans[i - 1][1] !== a, bar: i > 0 && !!line.breaks?.some(x => x > spans[i - 1][0] && x <= a) }));
  }
  const words = [];
  for (const w of raw) {
    const prev = words.at(-1);
    if (prev && !w.bar && (GLUE.test(w.text) || (UNIT.has(w.text) && COUNT.test(prev.text)) || (!w.space && /^[\p{P}\p{M}]+$/u.test(w.text)))) { prev.text += (w.space ? " " : "") + w.text; prev.end = Math.max(prev.end, w.last ?? w.end); prev.counted ||= UNIT.has(w.text); continue; }
    words.push({ text: w.text, start: w.start, end: w.end, space: !!prev && w.space, bar: w.bar });
  }
  words.forEach((w, i) => { w.end = Math.min(words[i + 1]?.start ?? Infinity, w.end); });
  return words;
}

const width = ws => ws.reduce((n, w, i) => n + [...w.text].filter(c => !/\p{M}/u.test(c)).length + (i && w.space ? 1 : 0), 0);   // Thai marks take no room

// Best set of breaks by dynamic programming over a cost: length near the target, breaks at spaces and pauses.
function group(words, max, thai) {
  const n = words.length, best = [0, ...Array(n).fill(Infinity)], from = Array(n + 1).fill(0);
  const clings = k => CLINGING.has(words[k]?.text) || (words[k]?.text === "แล้ว" && (k + 1 >= n || words[k + 1].space || CLINGING.has(words[k + 1].text)));
  // Did the writer end a phrase before word k? In Thai a space says so, except the one before a number and those around a foreign word.
  const whole = k => words[k].bar || (words[k].space && (!thai || (/[\u0e00-\u0e7f\p{N}]$/u.test(words[k - 1].text) && THAI.test(words[k].text[0]))));
  const closed = k => CLOSING.has(words[k].text) && k + 1 < n && !clings(k + 1);
  // How much word k looks like the beginning of a phrase. "ที่" after a unit only counts: อย่างที่สอง, ครั้งที่ 3.
  const opens = k => clings(k) || (words[k].text === "ที่" && UNIT.has(words[k - 1]?.text)) ? 0 : OPENING.has(words[k].text) ? .5 : LEANING.has(words[k].text) ? .2 : 0;
  // A place between words k - 1 and k where a phrase ends for certain
  const seam = k => closed(k - 1) || opens(k) > .4 || (thai ? whole(k) : /\p{P}$/u.test(words[k - 1].text));
  for (let j = 1; j <= n; j++) for (let i = j - 1; i >= 0; i--) {
    const part = words.slice(i, j), len = width(part);
    if ((len > max && j - i > 1) || part[1]?.bar) break;                        // a bar in the script always breaks
    const next = words[j], last = words[j - 1];
    let cost = ((max - len) / max) ** 2 * 1.2 + .35;
    // A space in Thai is where the writer ended a phrase: a cue that holds one should hold whole phrases.
    if (thai && ((i && !whole(i)) || (next && !whole(j)))) for (let k = i + 1; k < j; k++) cost += whole(k) ? .4 : 0;
    if (i && !part[0].space && clings(i)) cost += 1.2;
    if (i) cost -= opens(i);
    if (j - i > 1) cost += (i && seam(i + 1) ? .5 : 0) + (next && seam(j - 1) ? .5 : 0);     // one word cut off from its phrase
    for (let k = i + 1; k < j; k++) cost += (opens(k) > .4 ? .3 : 0) + (closed(k - 1) ? .5 : 0);
    if (next) {
      const pause = next.start - last.end;
      if (!whole(j) && !/[\p{P}]$/u.test(last.text)) cost += .55;
      if (/[.!?…]$/u.test(last.text) || closed(j - 1)) cost -= .5;
      cost -= Math.min(.6, Math.max(0, pause - .12) * 1.6);
      if (last.counted || last.text === "ว่า") cost -= .3;                        // เจ็ดนาที / พบว่า
      else if (UNIT.has(last.text)) cost += .4;                                  // what follows says which one: ตัวสุดท้าย, ครั้งแรก
      if ((DANGLING.has(last.text.toLowerCase()) || OPENING.has(last.text)) && !(thai && whole(j)) && !next.bar && !clings(j - 1) && !(last.text === "ได้" && opens(j) > .4)) cost += 1.1;
      if (thai ? /^\p{N}/u.test(last.text) && !next.space && !last.counted : NUMBER.test(last.text)) cost += .8;
    }
    if (last.end - part[0].start < .5) cost += .5;
    for (let k = i + 1; k < j; k++) if (words[k].start - words[k - 1].end > .45) cost += .9;   // a cue should not sit through a silence
    if (best[i] + cost < best[j]) { best[j] = best[i] + cost; from[j] = i; }
  }
  const out = [];
  for (let j = n; j > 0; j = from[j]) out.unshift(words.slice(from[j], j));
  return out;
}

// Pop captions: one to three short words at a time. A group grows until it has been up long enough to be read.
function pops(words, max) {
  const out = [];
  for (const w of words) {
    const g = out.at(-1), last = g?.at(-1);
    const more = g && !w.bar && width([...g, w]) <= max && w.start - last.end < .25 && !/[.!?…]$/u.test(last.text) &&
      (last.end - g[0].start < .35 || w.end - w.start < .16 || DANGLING.has(last.text.toLowerCase()) || CLINGING.has(w.text));
    if (more) g.push(w); else out.push([w]);
  }
  return out;
}

// options: { mode: "phrase" | "pop" | "none", max: characters per cue, hold: seconds kept after the last word }
// A line with "caption": false (its words are already in the picture) stays in the .srt but is not drawn.
export function makeCues(timeline) {
  const o = { mode: "phrase", hold: .2, ...timeline.captions };
  if (o.mode === "none") return [];
  const thai = timeline.lang.startsWith("th"), max = o.max ?? (o.mode === "pop" ? (thai ? 10 : 12) : (thai ? 20 : 26));
  const cues = [];
  for (const line of timeline.lines) {
    const words = lineWords(line, timeline.lang, timeline.words);
    if (!words.length) continue;
    for (const g of o.mode === "pop" ? pops(words, max) : group(words, max, thai))
      cues.push({ line: line.id, ...(line.caption === false && { hidden: true }), start: g[0].start, end: g.at(-1).end, text: g.map((w, i) => (i && w.space ? " " : "") + w.text).join(""),
        words: g.map((w, i) => ({ text: w.text, space: !!i && w.space, start: w.start, end: w.end })) });
  }
  cues.forEach((c, i) => { const next = cues[i + 1]?.start ?? timeline.duration; c.end = Math.min(next, next - c.end < .35 ? next : c.end + o.hold); });
  return cues;
}

const stamp = (t, sep) => { const ms = Math.max(0, Math.round(t * 1000)), p = (n, l = 2) => String(n).padStart(l, "0"); return `${p(ms / 36e5 | 0)}:${p((ms / 6e4 | 0) % 60)}:${p((ms / 1e3 | 0) % 60)}${sep}${p(ms % 1000, 3)}`; };
export const toSrt = cues => cues.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${c.text}\n`).join("\n");
export const toVtt = cues => "WEBVTT\n\n" + cues.map(c => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${c.text}\n`).join("\n");

const ass = t => { const cs = Math.max(0, Math.round(t * 100)); return `${cs / 36e4 | 0}:${String((cs / 6e3 | 0) % 60).padStart(2, "0")}:${String((cs / 100 | 0) % 60).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`; };
const colour = hex => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex); if (!m) throw new Error(`colour must be #rrggbb: ${hex}`); return `&H00${m[3]}${m[2]}${m[1]}`.toUpperCase(); };

// Burn-in captions for footage. The word being spoken takes the accent colour; each word state is its own event,
// which renders Thai marks correctly (\k splits a run and can detach them).
export function toAss(cues, { size: [w, h], font = "Noto Sans Thai", px, color = "#ffffff", accent = "#ffd54a", y, pop = false, karaoke = true, bold = true } = {}) {
  // On a tall picture a longer cue takes two rows, so that the letters can be large enough for a phone.
  const vertical = h > w, rows = cues.map(({ words }) => {
    if (!vertical || pop || width(words) <= 14) return [words];
    for (let max = Math.ceil(width(words) * .55); ; max++) { const two = group(words, max, THAI.test(words.map(x => x.text).join(""))); if (two.length < 3) return two; }
  });
  // px is the height of a row as libass counts it. A character is about 0.4 of it wide: the longest row stays clear of the apps' buttons.
  const longest = Math.max(1, ...rows.flat().map(width)), fs = px ?? Math.round(w * Math.min(vertical ? (pop ? .155 : .125) : (pop ? .07 : .045), 1.8 / longest)), top = y ?? Math.round(h * (vertical ? .57 : .86));
  const lines = cues.flatMap((c, n) => {
    const second = rows[n].length > 1 ? rows[n][0].length : -1;
    const states = karaoke && c.words.length > 1 ? c.words.map((x, i) => [i ? x.start : c.start, c.words[i + 1]?.start ?? c.end, i]) : [[c.start, c.end, -1]];
    return states.filter(([a, b]) => b - a > .005).map(([a, b, on]) => `Dialogue: 0,${ass(a)},${ass(b)},Cap,,0,0,0,,{\\an5\\pos(${w / 2},${top})}` +
      c.words.map((x, i) => (i === second ? "\\N" : x.space ? " " : "") + (i === on ? `{\\1c${colour(accent)}&}${x.text}{\\1c${colour(color)}&}` : x.text)).join("").replace(/\n/g, "\\N"));
  });
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${w}\nPlayResY: ${h}\nWrapStyle: 2\nScaledBorderAndShadow: yes\nYCbCr Matrix: TV.709\n\n[V4+ Styles]\n` +
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n" +
    `Style: Cap,${font},${fs},${colour(color)},${colour(color)},&H00000000,&H80000000,${bold ? -1 : 0},0,0,0,100,100,0,0,1,${Math.round(fs * .07)},${Math.round(fs * .03)},5,40,40,40,1\n\n` +
    "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" + lines.join("\n") + "\n";
}
