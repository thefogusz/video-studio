// Find a project, measure its media, and build its timeline.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { build, reader, unbar } from "../../assets/film/lib/timeline.js";
import { makeCues, toSrt, toVtt } from "./captions.mjs";
import { alive, changeJson, fail, probe, readJson, rename, writeWhole } from "./home.mjs";

// target: a project folder, a page, or a timeline.json. A page without a timeline.json next to it is fine: any
// page that exposes window.seek(t) and window.DURATION can be rendered.
export function openProject(target = ".") {
  if (/^https?:/.test(target)) return { dir: process.cwd(), url: target, page: null, timeline: null };
  const full = path.resolve(target);
  if (!fs.existsSync(full)) fail(`not found: ${full}`);
  const isDir = fs.statSync(full).isDirectory(), dir = isDir ? full : path.dirname(full);
  let page = !isDir && /\.html?$/i.test(full) ? path.basename(full) : null;
  if (!page) page = ["film.html", "index.html"].find(f => fs.existsSync(path.join(dir, f))) ?? null;
  const file = path.join(dir, "timeline.json");
  return { dir, page, timelineFile: fs.existsSync(file) ? file : null, get timeline() { return this._t ??= this.timelineFile ? buildProject(dir) : null; } };
}

// The project a file lies in: the nearest folder above it with a timeline.json, else the current folder.
export function projectOf(file) {
  for (let d = path.dirname(path.resolve(file)); d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, "timeline.json"))) return d;
  return ".";
}

// The project a finished film came from (its out/ folder lies in there), or null for any other video.
export function filmOf(file) {
  const out = path.dirname(path.resolve(file)), dir = path.dirname(out);
  return path.basename(out) === "out" && fs.existsSync(path.join(dir, "timeline.json")) ? dir : null;
}

// A film named on the command line: seen from the current folder, from the project, or a plain name in its out/.
export function filmFile(project, file) {
  const found = [path.resolve(file), ...(project ? [path.join(project.dir, file), path.join(project.dir, "out", file)] : [])].find(f => fs.existsSync(f));
  return found ?? fail(`no such file: ${file}`);
}

// The size of the picture: --size, else the timeline's, else a vertical HD frame
export function frameSize(project, size = "") {
  if (!size) return project?.timeline?.size ?? [1080, 1920];
  const m = /^(\d+)x(\d+)$/.exec(size);
  return m ? [+m[1], +m[2]] : fail("--size looks like 1080x1920");
}

const print = f => createHash("sha1").update(fs.readFileSync(f)).digest("hex").slice(0, 12), SOUND = [".wav", ".mp3", ".m4a", ".flac", ".ogg"];
const made = (dir, folder) => { const f = path.join(dir, "audio", folder === "voice" ? "voice/.scratch.json" : "sounds.json"); return fs.existsSync(f) ? readJson(f) : {}; };

// Was this file made here, and does it still look the way it was left? If not, it is the user's own.
export function madeHere(dir, folder, id, file) {
  const m = made(dir, folder)[folder === "voice" ? id : `${folder}/${id}`];
  return !!m?.print && fs.existsSync(path.join(dir, file)) && m.print === print(path.join(dir, file));
}

// The file of a sound that lies under its own id. The user's own goes before one that was made here: hook.mp3 from a
// person counts, though hook.wav from the computer's voice is still there.
export function recording(dir, folder, id) {
  const all = SOUND.map(e => `audio/${folder}/${id}${e}`).filter(f => fs.existsSync(path.join(dir, f)));
  return (all.length > 1 && all.find(f => !madeHere(dir, folder, id, f))) || all[0];
}

// names: the "words" of timeline.json, which decide where a line falls into words
export const alignKey = (audio, text, names = []) => createHash("sha1").update(fs.readFileSync(audio)).update(["", text, ...names.filter(n => text.includes(n))].join("\0")).digest("hex").slice(0, 16);

export function buildProject(dir) {
  const src = readJson(path.join(dir, "timeline.json")), out = path.join(dir, "build");
  fs.mkdirSync(out, { recursive: true });
  const cacheFile = path.join(out, "media.json"), cache = fs.existsSync(cacheFile) ? readJson(cacheFile) : {}, seen = {}, measured = {}, missing = [];
  // A recording or a made sound lies under its own id, so timeline.json need not name it.
  const lay = (list, folder) => { for (const x of list ?? []) if (!x.file && x.id) { const f = recording(dir, folder, x.id); if (f) x.file = f; } };
  if (src.music) src.music = [].concat(src.music);
  for (const [kind, list] of [["sfx", src.sfx], ["bed", src.beds], ["music", src.music]]) (list ?? []).forEach((x, i) => { x.id ??= `${kind}${i + 1}`; });
  lay(src.voice?.lines, "voice"); lay(src.sfx, "sfx"); lay(src.beds, "beds"); lay(src.music, "music");
  const files = [...(src.voice?.lines ?? []), ...(src.sfx ?? []), ...(src.beds ?? []), ...(src.music ?? [])].map(x => x.file).filter(Boolean);
  for (const f of new Set(files)) {
    const full = path.resolve(dir, f);
    if (!fs.existsSync(full)) { missing.push(f); continue; }
    const st = fs.statSync(full), key = `${st.size}-${Math.round(st.mtimeMs)}`;
    seen[f] = cache[f]?.key === key ? cache[f] : { key, seconds: +probe(full, "format=duration").format.duration };
    measured[f] = seen[f].seconds;
  }
  writeWhole(cacheFile, JSON.stringify(seen, null, 1));
  // An alignment counts only while its audio and its text are the ones on disk.
  const alignFile = path.join(dir, "audio", "align.json"), all = fs.existsSync(alignFile) ? readJson(alignFile) : {}, align = {}, stale = [];
  for (const l of src.voice?.lines ?? []) if (l.file && measured[l.file] !== undefined && all[l.id]) {
    if (all[l.id].key === alignKey(path.resolve(dir, l.file), unbar(l.text ?? ""), src.words)) align[l.id] = all[l.id]; else stale.push(l.id);
  }
  let t;
  try { t = build(src, { measured, align }); } catch (e) { fail(`timeline.json: ${e.message}`); }
  t.cues = makeCues(t);
  t.missing = missing; t.stale = stale;
  t.unaligned = t.lines.filter(l => l.file && !l.aligned).map(l => l.id);
  writeWhole(path.join(out, "timeline.json"), JSON.stringify(t, null, 1));
  if (t.cues.length) { writeWhole(path.join(out, "captions.srt"), toSrt(t.cues)); writeWhole(path.join(out, "captions.vtt"), toVtt(t.cues)); }
  return t;
}

// The lines the computer has spoken as a stand-in, in audio/voice/.scratch.json: what was spoken and how, and how the file looked.
export function standIns(dir) {
  const file = path.join(dir, "audio", "voice", ".scratch.json"), now = () => made(dir, "voice");
  return {
    has: id => { const f = recording(dir, "voice", id); return !!f && madeHere(dir, "voice", id, f); },
    fits: (id, key) => now()[id]?.key === key,
    how: id => now()[id]?.how,
    note(id, key, how) { changeJson(file, all => { all[id] = { key, print: print(path.join(dir, "audio", "voice", id + ".wav")), how }; }); },
    forget(id) { if (now()[id]) changeJson(file, all => { delete all[id]; }); },
  };
}

// audio/sounds.json records every sound that was made here: from what, with what, and how its file looked. A file that is
// not in there, or no longer looks like that, is the user's own and is never replaced.
export function soundBook(dir) {
  const file = path.join(dir, "audio", "sounds.json");
  return {
    made: made(dir, "sounds"),
    own(key) { const [folder, id] = key.split("/"), f = recording(dir, folder, id); return !!f && !madeHere(dir, folder, id, f); },
    // Sounds the film no longer uses: the record stays as long as the file does, marked, and goes with it.
    keep(used) {
      if (fs.existsSync(file)) changeJson(file, all => {
        for (const key of Object.keys(all)) {
          if (used.includes(key)) delete all[key].unused;
          else if (fs.existsSync(path.join(dir, "audio", key + ".wav"))) all[key].unused = true;
          else delete all[key];
        }
      });
    },
    note(key, f, entry) { changeJson(file, all => { all[key] = { ...entry, print: print(f), date: new Date().toISOString().slice(0, 10) }; }); },
  };
}

// One command at a time for work that several may start: "preview" mixes again by itself whenever a file changes, also
// while you render. The lock names its owner, so that one left behind by a stopped command is not waited for. Its number may
// belong to another program by now: no such work takes a quarter of an hour, so an older lock is nobody's.
export async function alone(dir, name, work) {
  const lock = path.join(dir, "build", name + ".lock"), began = Date.now();
  for (let told = false; ;) {
    try { fs.writeFileSync(lock, String(process.pid), { flag: "wx" }); break; } catch (e) { if (!["EEXIST", "EPERM", "EACCES"].includes(e.code)) throw e; }
    let owner = 0, age = 0;
    try { owner = +fs.readFileSync(lock, "utf8"); age = Date.now() - fs.statSync(lock).mtimeMs; } catch { /* just released */ }
    if (owner && (!alive(owner) || age > 15 * 60e3)) { fs.rmSync(lock, { force: true }); continue; }
    if (!told && Date.now() - began > 5000) { told = true; console.warn(`waiting for another command (process ${owner}) that is at the ${name} of this film`); }
    await new Promise(r => setTimeout(r, 100));
  }
  try { return await work(); } finally { fs.rmSync(lock, { force: true }); }
}

// What can be heard: entries with a file that is there, and music that is composed on the way to the mix.
export const audible = t => [...t.lines, ...t.sfx, ...t.beds, ...t.music].filter(x => x.score || (x.file && !t.missing.includes(x.file)));

export function warnTimeline(t) {
  if (!t) return;
  if (t.missing.length) console.warn(`missing files: ${t.missing.join(", ")}`);
  const wanted = [...t.sfx, ...t.beds, ...t.music].filter(x => x.make && !x.file).map(x => x.id);
  if (wanted.length) console.warn(`described but not made yet: ${wanted.join(", ")}: run "studio sfx"`);
  if (t.stale.length) console.warn(`alignment is out of date for ${t.stale.join(", ")}: run "studio align"`);
  else if (t.unaligned.length) console.warn(`not aligned yet: ${t.unaligned.join(", ")}: caption times are estimates until "studio align"`);
  else if (t.estimated) console.warn("some voice lines have no recording: their times are estimates");
}

// out/film.mp4 -> out/film_v001.mp4, _v002 ...: a render never overwrites an earlier one. The number is taken by making the
// folder film_v001.part, and the work goes on in there: two renders at once get two numbers, and a film has its name only
// when it is whole. at("x.mp4") is a file in that folder, done("x.mp4") gives it the name, drop() throws the folder away.
export function newVersion(wanted) {
  const { dir, name, ext } = path.parse(wanted), folder = dir || ".", fixed = /_v\d+$/.test(name), clear = (f, tries) => fs.rmSync(f, { recursive: true, force: true, maxRetries: tries, retryDelay: 50 });
  if (fixed && fs.existsSync(wanted)) fail(`${wanted} exists: renders are never overwritten, use the next version number`);
  fs.mkdirSync(folder, { recursive: true });
  for (const f of fs.readdirSync(folder)) if (/_v\d+\.part$/.test(f)) {       // left behind by a command that was stopped
    const owner = path.join(folder, f, "owner");
    if (fs.existsSync(owner) && !alive(+fs.readFileSync(owner, "utf8"))) try { clear(path.join(folder, f), 0); } catch { /* its ffmpeg is still at it */ }
  }
  const version = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}_v(\\d+)`);
  for (let n = 0; ; n++) {
    if (!n) n = 1 + Math.max(0, ...fs.readdirSync(folder).map(f => +(version.exec(f)?.[1] ?? 0)));
    const file = fixed ? wanted : path.join(dir, `${name}_v${String(n).padStart(3, "0")}${ext}`), part = path.join(dir, path.parse(file).name + ".part");
    try { fs.mkdirSync(part); } catch (e) {
      if (e.code !== "EEXIST") throw e;
      if (fixed) fail(`another command is making ${wanted} right now, in ${part}`);
      continue;
    }
    fs.writeFileSync(path.join(part, "owner"), String(process.pid));
    if (fs.existsSync(file)) { clear(part, 9); if (fixed) fail(`${wanted} exists: renders are never overwritten, use the next version number`); continue; }      // finished by another render just now
    return { file, at: f => path.resolve(part, f), done(f) { rename(path.join(part, f), file, 10); this.drop(); return file; }, drop() { try { clear(part, 9); } catch { /* the next command does */ } } };
  }
}

// A time typed on the command line: a name from the timeline ("hook:เงา + 2f"), or seconds where there is none.
export function readTime(project, expr) {
  if (!project?.timeline && !Number.isFinite(+expr)) fail(`"${expr}" needs a timeline.json; without one, times are seconds`);
  try { return project?.timeline ? reader(project.timeline)(expr) : +expr; } catch (e) { fail(e.message); }
}
