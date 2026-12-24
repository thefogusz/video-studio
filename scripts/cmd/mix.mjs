import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fail, python, readJson, SKILL } from "../lib/home.mjs";
import { alone, openProject, warnTimeline } from "../lib/project.mjs";
import { composeScores } from "./score.mjs";

export const help = `mix [project]                                 voice + effects + beds + music to build/mix.wav
  Voice lines get one loudness, effects land on their cue by attack, crest, start or end, beds and music step back
  under speech, and the whole is set to -14 LUFS with true peaks under -1.5 dB. "mix" in timeline.json changes levels.
  Also writes build/stems/*.wav (for an editor) and build/mix.json (what was placed where, and what looks wrong).
  "render" and "preview" run this themselves.   --force  mix again even if nothing changed`;
export const options = { force: false };

export async function main({ pos: [target = "."], o }) {
  const project = openProject(target);
  if (!project.timeline) fail("no timeline.json here");
  warnTimeline(project.timeline);
  console.log(await mixProject(project, { force: o.force }));
}

// Mix when something changed: the times, the levels, a sound file or the mixer itself. Returns the WAV, or a copy of it
// that a later mix does not touch ("into").
export const mixProject = (project, how) => alone(project.dir, "mix", () => mixNow(project, how));

// The sound of this very timeline: the file on disk may be another one by now, when timeline.json was saved meanwhile.
function mixNow(project, { force = false, quiet = false, into = "" } = {}) {
  composeScores(project, { quiet });                                            // the music follows the timeline
  const { dir, timeline: t } = project, out = path.join(dir, "build", "mix.wav"), keyFile = path.join(dir, "build", "mix.key");
  const hash = createHash("sha1").update(JSON.stringify([t.duration, t.lines, t.sfx, t.beds, t.music.map(({ file, ...m }) => [file, m]), t.mix]));
  for (const f of [...new Set([...t.lines, ...t.sfx, ...t.beds, ...t.music].map(x => x.file).filter(Boolean))].sort()) {
    const full = path.resolve(dir, f), st = fs.existsSync(full) ? fs.statSync(full) : null;
    hash.update(`${f}:${st?.size}:${st?.mtimeMs}`);
  }
  for (const f of ["mix.py", "common.py"]) hash.update(fs.readFileSync(path.join(SKILL, "scripts", "py", f)));
  const key = hash.digest("hex");
  const fresh = !force && fs.existsSync(out) && fs.existsSync(keyFile) && fs.readFileSync(keyFile, "utf8") === key;
  if (!fresh) {
    fs.rmSync(keyFile, { force: true });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_mix_")), film = path.join(tmp, "timeline.json");
    try {
      fs.writeFileSync(film, JSON.stringify(t));
      if (!python("mix.py", [dir, film], { capture: quiet }).ok) fail("the mix failed");
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    fs.writeFileSync(keyFile, key);
  } else if (!quiet) for (const p of readJson(path.join(dir, "build", "mix.json")).problems) console.log("  ! " + p);
  if (into) fs.copyFileSync(out, into);
  return into || out;
}
