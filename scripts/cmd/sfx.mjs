import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fail, readJson, run, SKILL, venvPython, WIN } from "../lib/home.mjs";
import { openProject, soundBook } from "../lib/project.mjs";
import { findCodex } from "../lib/tools.mjs";
import { pyJson } from "./align.mjs";

export const help = `sfx [project]                                 make the sounds timeline.json describes
  "sfx":  [{ "id": "stick", "at": "hook:ปัก", "make": "a wooden stick thrust into dry sand" }]
  "beds": [{ "id": "desert", "from": 0, "to": "s3", "make": "a light dry wind over sand dunes" }]
  earshot makes them by default: offline, free, 922 designs of real things, interface and film sounds. Its answer says
  when it only has something near. For anything else add "with": "codex": the Sound plugin of the Codex app makes any
  sound you can describe. It draws on your ChatGPT plan's limits and takes some minutes, so run it in the background.
  --offline    earshot stands in for the Codex entries for now; the next run without it makes them properly
  Words in English, the thing first, one thing for each sound: of "a breeze with birds" only one is made.
  More fields: "length" (s; takes of one design differ, a whoosh may come out 0.4 or 2.8 s long), "design", "seed"
  --search "wooden door"   the designs earshot has for these words, to put into "design"
  --only a,b   just these     --again   another take of them (needs --only)     --with codex   for entries that do not say
  A file you put at audio/sfx/<id>.wav yourself is never replaced. audio/sounds.json records where each sound came from.`;
export const options = { only: "", again: false, with: "earshot", offline: false, search: "" };

const hash = x => createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 12);

const earshot = () => {
  const exe = path.join(path.dirname(venvPython() ?? "x"), WIN ? "earshot.exe" : "earshot");
  return fs.existsSync(exe) ? exe : fail(`earshot is not installed: run  node "${path.join(SKILL, "scripts", "studio.mjs")}" setup`);
};

export async function main({ pos: [target = "."], o }) {
  if (o.search) { const r = run(earshot(), ["sounds", "--search", o.search], { env: { ...process.env, PYTHONUTF8: "1" } }); if (!r.ok) fail(`earshot: ${(r.err || r.out).trim()}`); console.log(r.out.trim()); return; }
  const project = openProject(target), { dir } = project, t = project.timeline;
  if (!t) fail("no timeline.json here");
  if (o.again && !o.only) fail("--again needs --only id,id");
  const src = readJson(project.timelineFile), book = soundBook(dir), { made } = book;
  const only = o.only.split(",").filter(Boolean), todo = [], known = [];
  for (const [folder, list] of [["sfx", src.sfx], ["beds", src.beds], ["music", [].concat(src.music ?? [])]]) for (const e of list ?? []) {
    if (!e.make) continue;
    if (!e.id) fail(`a sound with "make" needs an "id": ${e.make}`);
    const key = `${folder}/${e.id}`, file = path.join(dir, "audio", folder, e.id + ".wav"), asked = e.with ?? (folder === "music" ? "codex" : o.with), how = o.offline ? "earshot" : asked;
    known.push(e.id);
    if (!["earshot", "codex"].includes(asked)) fail(`"with" is earshot or codex, not "${asked}"`);
    if (folder === "music" && asked !== "codex") fail('earshot makes no music: use a "score", or "with": "codex"');
    if (only.length && !only.includes(e.id)) continue;
    if (book.own(key)) { console.log(`${key}: your own recording is there, kept`); continue; }
    const wanted = by => hash([e.make, by, e.length, e.design, e.seed]), want = wanted(how), span = (folder === "beds" ? t.beds : t.music).find(b => b.id === e.id);
    if (fs.existsSync(file) && [want, wanted(asked)].includes(made[key].want) && !o.again) continue;
    if (folder === "music" && o.offline) { console.log(`${key}: only Codex can make it, left out`); continue; }
    todo.push({ key, file, folder, how, want, make: e.make, design: e.design, seed: (e.seed ?? 0) + (made[key]?.take ?? 0) + (o.again ? 1 : 0), take: (made[key]?.take ?? 0) + (o.again ? 1 : 0),
      length: e.length, seconds: e.length ?? (folder === "sfx" ? 2 : Math.min(folder === "music" ? 180 : 60, Math.max(8, Math.ceil(span.end - span.start) + 1))) });
  }
  book.keep(["sfx", "beds", "music"].flatMap(f => [].concat(src[f] ?? []).map(e => `${f}/${e.id}`)));
  const wrong = only.filter(id => !known.includes(id));
  if (wrong.length) fail(`no sound with "make" is called ${wrong.join(", ")}. There are: ${known.join(", ")}`);
  if (!todo.length) { console.log(known.length ? "every sound is made" : 'nothing to make: no "make" in "sfx" or "beds"'); return; }
  let good = true;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_sfx_"));
  try {
    for (const [how, make] of [["earshot", withEarshot], ["codex", withCodex]]) {
      const mine = todo.filter(x => x.how === how);
      if (!mine.length) continue;
      const results = make(mine, tmp);
      mine.forEach((x, i) => {
        const r = results[i];
        console.log(`${x.key.padEnd(18)} ${r.line}`);
        for (const n of r.notes ?? []) console.log("  ! " + n);
        if (!r.file) { good = false; return; }
        fs.mkdirSync(path.dirname(x.file), { recursive: true });
        fs.copyFileSync(r.file, x.file);
        book.note(x.key, x.file, { make: x.make, with: how, from: r.from, want: x.want, take: x.take });
      });
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return good;
}

function withEarshot(list, tmp) {
  const exe = earshot(), spec = path.join(tmp, "spec.json"), out = path.join(tmp, "earshot");
  fs.writeFileSync(spec, JSON.stringify({ sounds: list.map((x, i) => ({ name: `s${i}`, want: x.make, seed: x.seed, ...(x.design && { sound: x.design }), ...((x.length || x.folder === "beds") && { dur: x.length ?? Math.min(x.seconds, 30) }) })) }));
  const r = run(exe, ["make", "--spec", spec, "-o", out], { env: { ...process.env, PYTHONUTF8: "1" } });
  if (!r.ok) fail(`earshot: ${(r.err || r.out).trim().split("\n").slice(-3).join("\n")}`);
  const says = {};                                                              // its answer: one line per file, then indented remarks
  let on = null;
  for (const line of r.out.split(/\r?\n/)) { const m = /^s(\d+)\.wav: (.*)$/.exec(line); if (m) says[on = m[1]] = [m[2]]; else if (on && /^\s+\S/.test(line)) says[on].push(line.trim()); else on = null; }
  return list.map((x, i) => {
    const [first = "", ...rest] = says[i] ?? [], file = path.join(out, `s${i}.wav`);
    const notes = rest.filter(l => /makes no|nearest|a guess|not in this sound|not followed|not understood|not the .* asked|^same design as/.test(l)).map(l => l.replaceAll(/sound=<id>|--sound ID/g, '"design"').replaceAll(/\bs(\d+)\b/g, (m, n) => list[n]?.key ?? m));
    if (!/clean/.test(first)) notes.unshift("not clean: another \"seed\" may be");
    return { file: fs.existsSync(file) ? file : null, line: `earshot ${first.replace(/ \[.*$/, "")}`, notes, from: `earshot 1.0.0 ${first.split(" ")[0]}` };
  });
}

// One Codex run: all effects on one sheet (a sheet costs as much as a single sound), every bed as its own recording.
function withCodex(list, tmp) {
  const codex = findCodex();
  if (!codex) fail('Codex is not on this computer. Install the Codex app, sign in with ChatGPT and add its Sound plugin, or take "with": "codex" out');
  const work = path.join(tmp, "codex"), jobs = [], place = [];
  fs.mkdirSync(work);
  let sheet = null;
  list.forEach((x, i) => {
    if (x.folder !== "sfx") {
      const name = `${x.folder === "music" ? "music" : "bed"}${i + 1}`;
      jobs.push({ name, seconds: x.seconds, caption: { description: x.folder === "music" ? `${x.make}. Instrumental only.` : `${x.make}. Steady from start to end, wide stereo. No music, no voice.` } });
      place[i] = { name, kind: "bed" };
      return;
    }
    if (!sheet || sheet.seconds + x.seconds + 1.5 > 170) jobs.push(sheet = { name: `sheet${jobs.length + 1}`, seconds: .5, sections: [], caption: {} });
    const start = sheet.seconds, end = start + x.seconds;
    sheet.sections.push({ start, end, label: x.key.replace(/^sfx\//, "").replace(/[^\x20-\x7e]/g, "") || `sound ${i + 1}`, description: `At ${start} seconds: ${x.make}. Then silence.` });
    place[i] = { name: sheet.name, kind: "hit", from: start - .3, to: end + .8 };
    sheet.seconds = Math.round((end + 1) * 10) / 10;
  });
  for (const j of jobs.filter(j => j.sections)) j.caption.description = `A sound effects sheet for a film editor. ${j.sections.length} separate, isolated recordings, one after another, each close and clean, with complete silence between them. No music, no voice, no background noise.`;
  const prompt = `$audiogen:generate-audio

Use the Sound plugin to make the recordings below for a video edit. This is an unattended batch job: nobody can answer questions.

Rules:
- For each recording call \`generate_audio\` exactly once with exactly the JSON arguments given. No extra takes, no replacement if a take is imperfect.
- Save each original WAV in the current directory under exactly the file name given. Do not make MP3 copies, players or edited versions.
- Do not synthesise a sound in code, do not download sounds from anywhere else, and do not use any other generator. If Sound is missing, blocked or fails, report that status and go on.
- Do not read or change any other file on this computer.
- Your final message must be the JSON object the output schema describes, with one entry per recording in the same order.

${jobs.map(({ name, ...args }, i) => `${i + 1}. name "${name}", file "${name}.wav", arguments:\n${JSON.stringify(args)}`).join("\n")}
`;
  const clip = { type: "object", additionalProperties: false, required: ["name", "status", "file", "seconds", "detail"], properties: { name: { type: "string" }, status: { type: "string", enum: ["saved", "blocked", "failed", "skipped"] }, file: { type: ["string", "null"] }, seconds: { type: ["number", "null"] }, detail: { type: "string" } } };
  fs.writeFileSync(path.join(work, "schema.json"), JSON.stringify({ type: "object", additionalProperties: false, required: ["clips", "notes"], properties: { clips: { type: "array", items: clip }, notes: { type: "string" } } }));
  console.log(`asking Codex for ${jobs.length} recording${jobs.length > 1 ? "s" : ""} (${jobs.reduce((n, j) => n + j.seconds, 0).toFixed(0)} s of sound). This takes some minutes and uses your ChatGPT plan's limits.`);
  const final = path.join(work, "final.json");
  // workspace-write in an empty temporary folder, no network rights beyond the plugin, no questions: it can only leave files there
  const r = spawnSync(codex, ["-a", "never", "exec", "-C", work, "-s", "workspace-write", "--skip-git-repo-check", "-c", "model_reasoning_effort=medium", "-o", final, "--output-schema", path.join(work, "schema.json"), "-"],
    { input: prompt, encoding: "utf8", windowsHide: true, timeout: 15 * 60e3, maxBuffer: 1 << 28 });
  let answer = null;
  try { answer = JSON.parse(fs.readFileSync(final, "utf8")); } catch { /* it stopped before its report */ }
  const said = r.stderr || r.stdout || "no message", limit = /usage limit[\s\S]*?(try again [^\n]*?)\.?\s*(?:\n|$)/i.exec(said);
  if (!answer && /usage limit/i.test(said)) fail(`the ChatGPT plan's limit is reached; Codex says: ${limit?.[1] ?? "try again later"}. Until then  --offline  lets earshot stand in`);
  if (!answer) fail(`Codex did not finish${r.error?.code === "ETIMEDOUT" ? " within 15 minutes" : ""}: ${said.trim().split("\n").slice(-4).join("\n")}`);
  const status = Object.fromEntries(answer.clips.map(c => [c.name, c])), there = place.map(p => fs.existsSync(path.join(work, p.name + ".wav")));
  const cuts = place.map((p, i) => ({ file: path.join(work, p.name + ".wav"), out: path.join(tmp, `codex${i}.wav`), from: p.from ?? 0, to: p.to ?? null, kind: p.kind }));
  const levels = pyJson("sounds.py", cuts.filter((_, i) => there[i]));
  return place.map((p, i) => {
    if (!there[i]) return { file: null, line: `codex ${status[p.name]?.status ?? "failed"}`, notes: [status[p.name]?.detail ?? "no file came back"] };
    const l = levels.shift();
    return l.ok ? { file: cuts[i].out, line: `codex ${l.seconds} s, came at ${l.peak} dB`, from: "Codex Sound (OpenAI), generated" }
      : { file: null, line: "codex: this one came back silent", notes: ["run it again with --only, or describe it more plainly"] };
  });
}
