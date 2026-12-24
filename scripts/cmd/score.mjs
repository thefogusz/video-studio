import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fail, python, SKILL } from "../lib/home.mjs";
import { openProject, soundBook } from "../lib/project.mjs";

export const help = `score [project]                               compose the music in code, landing on the film's own moments
  timeline.json: "music": [{ "id": "theme", "score": { "mood": "curious", "end": "last.end + 0.3",
                   "sections": [{ "at": 0, "level": 1 }, { "at": "s2", "level": 3 }, { "at": "reveal - 0.5", "level": 0 }] } }]
  mood      curious, warm, tense, playful, drive, wonder
  level     0 stop, 1 pad, 2 + keys or strings, 3 + bass and light drums, 4 everything
  end       the last chord; it rings to the end of the film
  also      bpm, seed, last ("Dm9"), chords (["Dm9","F","C","G"], one a bar), melody (["A4 . . C5 . . E5 ."], one string a bar)
  Each section starts on a downbeat exactly at its time. "mix" and "render" compose again when a time moves.
  Music of your own at audio/music/<id>.wav is never replaced.`;
export const options = {};

export async function main({ pos: [target = "."] }) {
  const project = openProject(target);
  if (!project.timeline?.music.some(m => m.score)) fail('no "score" in the "music" of timeline.json: see  studio help score');
  if (!composeScores(project)) console.log("the music is up to date");
}

// Compose every score whose times or settings changed. True when something was written.
export function composeScores(project, { quiet = false } = {}) {
  let any = false;
  const book = soundBook(project.dir);
  for (const m of project.timeline.music.filter(m => m.score)) {
    const file = path.join(project.dir, "audio", "music", `${m.id}.wav`), name = `music/${m.id}`;
    const job = { seconds: m.end - m.start, score: m.score };
    const key = createHash("sha1").update(JSON.stringify(job)).update(fs.readFileSync(path.join(SKILL, "scripts", "py", "score.py"))).digest("hex");
    if (book.own(name)) { if (!quiet) console.log(`${name}: your own music is there, kept`); continue; }
    m.file ??= `audio/${name}.wav`;
    if (fs.existsSync(file) && book.made[name].want === key) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = path.join(os.tmpdir(), `studio_score_${process.pid}.json`);
    fs.writeFileSync(tmp, JSON.stringify(job));
    try { if (!python("score.py", [tmp, file], { capture: quiet }).ok) fail("the music could not be composed"); }
    finally { fs.rmSync(tmp, { force: true }); }
    book.note(name, file, { make: m.score, with: "score", want: key });
    any = true;
  }
  return any;
}
