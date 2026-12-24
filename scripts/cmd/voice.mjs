import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { words } from "../../assets/film/lib/thai.js";
import { spoken, unbar } from "../../assets/film/lib/timeline.js";
import { fail, ffmpeg, python, readJson, run, SKILL, venvPython, WIN } from "../lib/home.mjs";
import { openProject, recording, standIns } from "../lib/project.mjs";
import { alignProject, models, pyJson } from "./align.mjs";

export const help = `voice [project]                               scratch narration, or cut a recorded take into lines
  Speaks every line that has no recording with this computer's own voice (Windows, macOS: offline, free), so timing and
  pictures can be judged before the real voice exists. Then it runs "align".
  A real recording always wins: save it as audio/voice/<line id>.wav (or .mp3) and it is never replaced.
  --take FILE     one recording of the whole script: finds each line in it and cuts it out. Of a line said more than once
                  the last good time counts. It names the lines it did not find, and what it did not use
  --rate 1.1      faster or slower      --voice NAME      --line ID   only this line
  --engine edge   Microsoft Edge's online voices ("setup --edge"; unofficial, the script is sent to Microsoft)
                  How a line was spoken is remembered: without these three it stays that way, and a new line follows the
                  others. Back to the usual: --rate 1, --voice usual, --engine windows (or say)
  --list          the voices this computer has      --no-align   only speak`;
export const options = { take: "", rate: 0, voice: "", line: "", engine: "", list: false, "no-align": false };

const EDGE = { th: "th-TH-NiwatNeural", en: "en-US-AndrewMultilingualNeural" };
const LOCALE = { th: "th-TH", en: "en-US", ja: "ja-JP", zh: "zh-CN", ko: "ko-KR" };
// "ช้า ๆ" is said "ช้าช้า". A computer voice that meets the sign at the end of a line reads out its name instead.
const twice = text => { const out = []; for (const w of words(text, "th")) { const m = /^(.*?)\s*ๆ$/u.exec(w), base = m && (m[1] || out.findLast(x => x.trim())); out.push(...(m ? (m[1] ? [base, base] : base ? [base] : []) : [w])); } return out.join(""); };
const say = line => { const text = spoken(line.text ?? ""); return text.includes("ๆ") ? twice(text) : text; };
const winVoice = args => run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(SKILL, "scripts", "win", "voice.ps1"), ...args]);

export async function main({ pos: [target = "."], o }) {
  const own = WIN ? "windows" : process.platform === "darwin" ? "say" : "edge", engine = o.engine || own;
  if (!["windows", "say", "edge"].includes(engine)) fail("--engine is windows, say or edge");
  if (o.list) { console.log((engine === "windows" ? winVoice(["-List"]).out : engine === "say" ? run("say", ["-v", "?"]).out : run(venvPython() ?? "python", ["-m", "edge_tts", "--list-voices"]).out).trim()); return; }
  const project = openProject(target), { dir } = project;
  if (!project.timelineFile) fail("no timeline.json here");
  const src = readJson(project.timelineFile), lang = src.lang ?? "en", folder = path.join(dir, "audio", "voice"), lines = src.voice?.lines ?? [];
  if (!lines.length) fail('timeline.json has no "voice" lines');
  if (o.line && !lines.some(l => l.id === o.line)) fail(`no voice line is called "${o.line}". There are: ${lines.map(l => l.id).join(", ")}`);
  fs.mkdirSync(folder, { recursive: true });
  const stand = standIns(dir), wav = id => path.join(folder, id + ".wav");
  let complete = true;

  if (o.take) {
    const take = path.resolve(o.take);
    if (!fs.existsSync(take)) fail(`no such file: ${take}`);
    const kept = lines.filter(l => recording(dir, "voice", l.id) && !stand.has(l.id)).map(l => l.id);
    if (kept.length) fail(`audio/voice already holds recordings for ${kept.join(", ")}: move them away first, they are not overwritten`);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_take_"));         // the stand-ins stay until every line of the take is found
    try {
      const r = pyJson("align.py", { ...models(lang), whisper: "small", take, out: tmp, lines: lines.filter(l => spoken(l.text ?? "").trim()).map(l => ({ id: l.id, text: unbar(l.text ?? "") })) });
      for (const [id, l] of Object.entries(r.lines)) {
        fs.copyFileSync(path.join(tmp, id + ".wav"), wav(id));
        stand.forget(id);
        console.log(`${id.padEnd(12)} ${l.from.toFixed(2)}-${l.to.toFixed(2)} s of the take${l.again ? " (said more than once: the last time counts)" : ""}`);
      }
      if (r.left.length) console.log(`not used: ${r.left.slice(0, 6).map(([a, b, s]) => `${a.toFixed(2)}-${b.toFixed(2)} s "${s.length > 40 ? s.slice(0, 40) + "…" : s}"`).join(", ")}${r.left.length > 6 ? ` and ${r.left.length - 6} more` : ""}`);
      if (r.missing.length) { complete = false; console.warn(`not found in the take: ${r.missing.join(", ")}. Record ${r.missing.length > 1 ? "them" : "it"} as audio/voice/<id>.wav; the lines that were found are in place`); }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  } else {
    // A line needs speaking when nothing is there, or when what is there came from here and its text or its voice changed.
    const before = l => { const h = stand.has(l.id) && stand.how(l.id); return h && [own, "edge"].includes(h.engine) ? h : null; };       // a voice of Windows is not on a Mac
    const known = lines.map(before).filter(Boolean).map(h => JSON.stringify(h)), often = x => known.filter(y => y === x).length;
    const others = known.length ? JSON.parse(known.reduce((a, b) => often(b) > often(a) ? b : a)) : { engine: own, voice: "", rate: 1 };
    const how = new Map(lines.map(l => {
      const was = before(l) ?? others, now = o.engine || was.engine;
      return [l, { engine: now, voice: o.voice === "usual" ? "" : o.voice || (now === was.engine ? was.voice : ""), rate: o.rate || was.rate }];
    }));
    const key = l => { const { engine, voice, rate } = how.get(l); return createHash("sha1").update([say(l), engine, voice, rate].join("|")).digest("hex").slice(0, 12); };
    const asked = lines.filter(l => (!o.line || l.id === o.line) && !l.file && spoken(l.text ?? "").trim()), todo = asked.filter(l => !recording(dir, "voice", l.id) || (stand.has(l.id) && !stand.fits(l.id, key(l))));
    if (!todo.length) console.log(o.line ? `${o.line}: ${stand.has(o.line) ? "is spoken this way already" : "your own recording is there, kept"}` : "every line has its recording");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_voice_"));
    try {
      const groups = {};                                                          // one run of the voice for all lines spoken the same way
      for (const l of todo) (groups[JSON.stringify(how.get(l))] ??= []).push(l);
      for (const [k, list] of Object.entries(groups)) {
        const { engine, voice, rate } = JSON.parse(k), jobs = list.map((l, i) => ({ text: say(l), out: path.join(tmp, `${i}.${engine === "say" ? "aiff" : engine === "edge" ? "mp3" : "wav"}`) }));
        const who = speak(engine, jobs, { lang, voice, rate, tmp });
        list.forEach((l, i) => {
          const r = ffmpeg(["-y", "-v", "error", "-i", jobs[i].out, "-ar", "48000", "-ac", "1", wav(l.id)]);
          if (!r.ok) fail(`the voice for "${l.id}" could not be read: ${r.err.trim()}`);
          stand.note(l.id, key(l), { engine, voice, rate });
        });
        console.log(`${list.map(l => l.id).join(", ")}: spoken by ${who}${rate === 1 ? "" : `, rate ${rate}`}`);
      }
      if (todo.length) console.log("This is a stand-in for timing: replace it with a real voice before publishing.");
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  if (o["no-align"]) return complete;
  return await alignProject(openProject(dir)) !== false && complete;
}

function speak(engine, jobs, { lang, voice, rate, tmp }) {
  const locale = LOCALE[lang.slice(0, 2)] ?? lang;
  if (engine === "windows") {
    const file = path.join(tmp, "jobs.json");
    fs.writeFileSync(file, JSON.stringify(jobs));
    const r = winVoice(["-Jobs", file, "-Lang", locale, "-Rate", String(rate), ...(voice ? ["-Voice", voice] : [])]);
    if (r.code === 3) fail(`Windows has no ${locale} voice: Settings > Time & language > Speech > Add voices, or use --engine edge`);
    if (!r.ok) fail(`the Windows voice failed: ${(r.err || r.out).trim()}`);
    return r.out.trim();
  }
  if (engine === "say") {
    const name = voice || run("say", ["-v", "?"]).out.split("\n").find(l => l.includes(locale.replace("-", "_")))?.split(/\s{2,}/)[0];
    if (!name) fail(`macOS has no ${locale} voice: System Settings > Accessibility > Spoken Content > System Voice > Manage Voices`);
    for (const j of jobs) { const r = run("say", ["-v", name, "-r", String(Math.round(175 * rate)), "-o", j.out, j.text]); if (!r.ok) fail(`say failed: ${r.err.trim()}`); }
    return name;
  }
  const name = voice || EDGE[lang.slice(0, 2)];
  if (!name) fail("--engine edge needs --voice for this language: see  voice --engine edge --list");
  const file = path.join(tmp, "jobs.json");
  fs.writeFileSync(file, JSON.stringify({ voice: name, rate: `${rate >= 1 ? "+" : ""}${Math.round((rate - 1) * 100)}%`, jobs }));
  if (!python("edge.py", [file]).ok) fail('Edge\'s voice service did not answer (is it installed? "setup --edge")');
  return `${name} (Microsoft Edge online)`;
}
