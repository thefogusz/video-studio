import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spoken, unbar } from "../../assets/film/lib/timeline.js";
import { fail, HOME, python, readJson, run, SKILL, venvPython, writeWhole } from "../lib/home.mjs";
import { alignKey, openProject } from "../lib/project.mjs";
import { THAI } from "../lib/tools.mjs";

export const help = `align [project]                               find when every word of the voice lines is spoken
  Writes audio/align.json. Only lines whose recording or text changed are done again (--all: every line).
  It also compares the recording with the script and says where they differ. Thai uses OpenThai2.1 ASR Edge
  ("setup --thai"), other languages faster-whisper ("setup --whisper"; --whisper medium for a bigger model).
  Names the dictionary does not know: list them in timeline.json, "words": ["เกมสแลช"], so captions never break them.
  Foreign words in a Thai line: write [[Steam|สตีม]], shown as the first, heard as the second.`;
export const options = { all: false, whisper: "small" };

export async function main({ pos: [target = "."], o }) {
  const project = openProject(target);
  if (!project.timelineFile) fail("no timeline.json here");
  return alignProject(project, o);
}

// Is the speech recogniser for this language installed?
export function canHear(lang) {
  if (lang.startsWith("th")) return fs.existsSync(path.join(THAI.dir, "ctc.onnx"));
  const py = venvPython();
  return !!py && run(py, ["-c", "import faster_whisper"]).ok;
}

export function models(lang) {
  const thai = lang.startsWith("th");
  if (thai && !fs.existsSync(path.join(THAI.dir, "ctc.onnx"))) fail(`the Thai model is not installed: run  node "${path.join(SKILL, "scripts", "studio.mjs")}" setup --thai`);
  return { model: THAI.dir, cache: path.join(HOME, "models", "whisper"), lang };
}

// Run align.py on a job and give back its answer.
export function pyJson(script, job) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_"));
  try {
    fs.writeFileSync(path.join(tmp, "job.json"), JSON.stringify(job));
    if (!python(script, [path.join(tmp, "job.json"), path.join(tmp, "out.json")]).ok) fail(`${script} did not finish`);
    return readJson(path.join(tmp, "out.json"));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

export function alignProject(project, { all = false, whisper = "small" } = {}) {
  const { dir } = project, src = readJson(project.timelineFile), t = project.timeline;
  const file = path.join(dir, "audio", "align.json"), there = () => fs.existsSync(file) ? readJson(file) : {}, old = all ? {} : there(), out = {}, todo = [];
  for (const l of t.lines.filter(l => l.file && !t.missing.includes(l.file))) {
    const text = unbar(src.voice.lines.find(x => x.id === l.id).text ?? ""), audio = path.resolve(dir, l.file), key = alignKey(audio, text, src.words);
    if (old[l.id]?.key === key) out[l.id] = old[l.id]; else todo.push({ id: l.id, audio, text, key });
  }
  if (!todo.length) { console.log(Object.keys(out).length ? "every recorded line is already aligned" : "no recorded lines to align"); return true; }
  const got = pyJson("align.py", { ...models(t.lang), whisper, words: src.words ?? [], lines: todo });
  let good = true;
  for (const l of todo) {
    const a = out[l.id] = { key: l.key, ...got[l.id] };
    console.log(`${l.id.padEnd(12)} ${a.in.toFixed(2)}-${a.out.toFixed(2)} s, ${a.words.length} words, match ${(a.score * 100).toFixed(0)}%`);
    if (a.foreign) console.log(`  ! no Thai reading for ${a.foreign.join(", ")}: its time is a guess. Write it as [[${a.foreign[0]}|...]]`);
    if (a.doubt) console.log(`  ! not heard: ${a.doubt.join(", ")}`);
    if (a.heard !== undefined) { good = false; console.log(`  ! the recording says something else\n    script: ${spoken(l.text)}\n    heard:  ${a.heard || "no words at all"}`); }
  }
  // Another command may have aligned other lines meanwhile: theirs stay.
  for (const [id, a] of Object.entries(there())) if (!(id in out) && t.lines.some(l => l.id === id)) out[id] = a;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, JSON.stringify(out));
  return good;
}
