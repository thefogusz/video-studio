// The transcript that lies next to a video: talk.mp4 -> talk.words.json. Made by "transcribe", corrected by hand,
// read by "captions" and "recut".
import fs from "node:fs";
import path from "node:path";
import { readJson } from "./home.mjs";

export const wordsFile = video => path.join(path.dirname(video), path.parse(video).name + ".words.json");

export const readWords = video => fs.existsSync(wordsFile(video)) ? readJson(wordsFile(video)) : null;

// One word a row, so that a correction is one short edit.
export const wordsJson = w => `{ "lang": ${JSON.stringify(w.lang)}, "seconds": ${w.seconds},\n "unclear": ${JSON.stringify(w.unclear ?? [])},\n "lines": [\n${w.lines.map(l => `  { "start": ${l.start}, "end": ${l.end}, "words": [\n${l.words.map(x => "    " + JSON.stringify(x)).join(",\n")} ] }`).join(",\n")}\n ] }\n`;

// A word written "|ก่อน" starts a new caption.
const bar = w => w[0][0] === "|";
export const plain = w => w[0].replace(/^\|/, "");
const thaiChar = /[\u0e00-\u0e7f]/;
// Do two neighbouring words need a space? In Thai only at a pause, or next to a foreign word.
export const spaced = (a, b) => bar(b) || thaiChar.test(a[0].at(-1)) && thaiChar.test(b[0][0]) ? b[1] - a[2] >= .25 : true;
export const lineText = l => l.words.map((w, i) => (i && spaced(l.words[i - 1], w) ? " " : "") + plain(w)).join("");

// The transcript in the form the caption maker reads
export const asTimeline = (w, captions) => ({ lang: w.lang, duration: w.seconds, captions, lines: w.lines.map((l, i) => ({ id: `l${i + 1}`, start: l.start, end: l.end, text: lineText(l),
  timed: l.words.map((x, k) => ({ text: plain(x), start: x[1], end: x[2], space: k > 0 && spaced(l.words[k - 1], x), bar: k > 0 && bar(x) })) })) });
