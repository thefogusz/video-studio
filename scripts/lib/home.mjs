// Where things live: the skill folder, the per-machine tool folder, and the external programs.
//
// Tools (playwright-core, gsap, the Python venv, models, the bob binary) are installed ONCE per machine in
// ~/.video-studio (override with VIDEO_STUDIO_HOME, e.g. on a drive with more room), never in a project and
// never in the skill folder, which an update replaces.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const SKILL = path.resolve(import.meta.dirname, "..", "..");
export const STUDIO = `node "${path.join(SKILL, "scripts", "studio.mjs")}"`;                    // as someone would type it, also with a space in the path
export const HOME = path.resolve(process.env.VIDEO_STUDIO_HOME || path.join(os.homedir(), ".video-studio"));
export const WIN = process.platform === "win32";

export class StudioError extends Error {}
export const fail = message => { throw new StudioError(message); };

// Whoever sits at this computer comes first: everything started from here (browsers, ffmpeg, Python) inherits a lower
// priority. Not on Windows: there the work of a window that is not in front steps back by itself, onto the small cores, and
// with a lower priority on top it may get no turn at all while other programs are busy (435 ms a frame against 154).
export function stepBack() {
  if (!WIN) try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed here: carry on */ }
}

export const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// Everything temporary (browser profiles, half-made pictures and sounds) goes into a folder named after this process. A
// command that was stopped cannot clear up after itself, so the next one does. Returns the function that clears up.
export function ownTemp() {
  const all = path.join(HOME, "tmp"), own = path.join(all, String(process.pid)), clear = dir => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still in use: next time */ } };
  if (!fs.existsSync(HOME)) return () => { };
  try { fs.mkdirSync(own, { recursive: true }); } catch { return () => { }; }      // no writing there, in an agent's sandbox for example: the system's folder will do
  for (const pid of fs.readdirSync(all)) if (/^\d+$/.test(pid) && !alive(+pid)) clear(path.join(all, pid));
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = own;
  return () => clear(own);
}

// Look for a package in the tool folder, then in the skill folder. Never in the current one: a project may hold another
// version of playwright-core, and the browser of that version is not here.
export function resolvePackage(name) {
  for (const base of [HOME, SKILL]) {
    try { return createRequire(path.join(base, "index.js")).resolve(name); } catch { /* next place */ }
  }
  return null;
}

export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true, ...opts });
  return { ok: r.status === 0, code: r.status, out: r.stdout ?? "", err: r.stderr ?? "", error: r.error };
}

export function venvPython() {
  const p = path.join(HOME, "venv", WIN ? "Scripts/python.exe" : "bin/python");
  return fs.existsSync(p) ? p : null;
}

// A Python 3.11+ to create the venv with.
export function systemPython() {
  for (const [cmd, pre] of WIN ? [["py", ["-3"]], ["python", []]] : [["python3", []], ["python", []]]) {
    const r = run(cmd, [...pre, "-c", "import sys;print('%d.%d' % sys.version_info[:2]);print(sys.executable)"]);
    if (!r.ok) continue;
    const [version, exe] = r.out.trim().split(/\r?\n/);
    const [a, b] = version.split(".").map(Number);
    if (a === 3 && b >= 11) return { exe, version };
  }
  return null;
}

// Run one of scripts/py/*.py in the tool venv, streaming its output. UTF-8 mode: Thai text crashes the
// default Windows console code page.
export function python(script, args, { capture = false, optional = false } = {}) {
  const exe = venvPython();
  if (!exe) {
    if (optional) return { ok: false, out: "", err: "no venv" };
    fail(`the Python tools are not installed: run  ${STUDIO} setup`);
  }
  return run(exe, [path.join(SKILL, "scripts", "py", script), ...args.map(String)], {
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1", VIDEO_STUDIO_HOME: HOME, HF_HUB_DISABLE_SYMLINKS_WARNING: "1", HF_HUB_VERBOSITY: "error", HF_HUB_DISABLE_TELEMETRY: "1" },
  });
}

// JSON that a person may have edited: Notepad and PowerShell put a byte order mark in front of it.
export const readJson = file => { try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch (e) { fail(`${file} is not valid JSON: ${e.message}`); } };

// Try for some seconds. Windows refuses to rename a file while someone has it open, and a virus scanner opens every new one.
function insist(seconds, work) {
  for (const until = Date.now() + seconds * 1000; ;) {
    try { return work(); } catch (e) { if (Date.now() > until) throw e; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  }
}
export const rename = (from, to, seconds = 1) => insist(seconds, () => fs.renameSync(from, to));

// Write a file that another command may be reading right now (preview, qa and render often run side by side): the
// reader finds the old one or the new one, never half of it.
export function writeWhole(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return;
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, text);
  try { rename(part, file); } catch (e) { fs.rmSync(part, { force: true }); throw e; }
}

// Change a small JSON file that two commands may change at once ("score" while "sfx" waits for Codex): it is read again and
// written within a lock, so that neither loses what the other noted down.
export function changeJson(file, change) {
  const lock = file + ".lock", take = () => fs.closeSync(fs.openSync(lock, "wx"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try { insist(2, take); } catch (e) { if (e.code !== "EEXIST") throw e; }                // held for some milliseconds only: one that stays was left behind
  try {
    const all = fs.existsSync(file) ? readJson(file) : {}, before = JSON.stringify(all);
    change(all);
    if (JSON.stringify(all) !== before) writeWhole(file, JSON.stringify(all, null, 1));
  } finally { fs.rmSync(lock, { force: true }); }
}

export function ffmpeg(args, opts) {
  const r = run("ffmpeg", ["-hide_banner", "-nostdin", ...args], opts);
  if (r.error?.code === "ENOENT") fail("ffmpeg is not on PATH: winget install Gyan.FFmpeg | brew install ffmpeg | apt install ffmpeg");
  return r;
}

export function probe(file, entries, extra = []) {
  const r = run("ffprobe", ["-v", "error", ...extra, "-show_entries", entries, "-of", "json", file]);
  if (r.error?.code === "ENOENT") fail("ffprobe is not on PATH (it comes with ffmpeg)");
  if (!r.ok) fail(`ffprobe could not read ${file}: ${r.err.trim()}`);
  return JSON.parse(r.out);
}
