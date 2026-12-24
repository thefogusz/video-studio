import fs from "node:fs";
import path from "node:path";
import { fail } from "../lib/home.mjs";
import { videoInfo } from "../lib/video.mjs";
import { lineText, wordsFile, wordsJson } from "../lib/words.mjs";
import { models, pyJson } from "./align.mjs";

export const help = `transcribe <video or audio>                  write down what is said, with the time of every word
  Writes <name>.words.json next to the file: one word a row, so names and typos are easy to correct. "captions" and
  "recut" read it. Everything runs on this computer.
  --lang th     th uses OpenThai2.1 ASR Edge ("setup --thai"), other codes faster-whisper ("setup --whisper"), which is
                slower: allow a few minutes. "auto" lets Whisper find out the language
  --whisper small | medium | large-v3     --words "GameSlash,สตีม"  names to keep whole     --again   replace the file
  Neither model is perfect with names and numbers: read the text before it goes on screen.`;
export const options = { lang: "th", whisper: "small", words: "", again: false };

export async function main({ pos: [file], o }) {
  if (!file) fail("name the file: studio transcribe talk.mp4");
  if (!videoInfo(file).sound) fail(`${file} has no sound`);
  const out = wordsFile(file);
  if (fs.existsSync(out) && !o.again) fail(`${out} exists and may hold corrections: --again replaces it`);
  const w = pyJson("transcribe.py", { ...models(o.lang), audio: path.resolve(file), whisper: o.whisper, words: o.words.split(",").filter(Boolean) });
  if (!w.lines.length) fail(`no speech was recognised in ${file}`);
  fs.writeFileSync(out, wordsJson(w));
  for (const l of w.lines) console.log(`${l.start.toFixed(2).padStart(7)}-${l.end.toFixed(2).padEnd(7)} ${lineText(l)}`);
  if (w.unclear.length) console.log(`sound without a recognised word: ${w.unclear.map(([a, b]) => `${a}-${b}`).join(", ")} s`);
  console.log(`${out}  (${w.lines.reduce((n, l) => n + l.words.length, 0)} words, ${w.lang})`);
}
