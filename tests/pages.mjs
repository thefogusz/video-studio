// What the tests with real pictures share: small pages, the command itself, and a way to read the film it made.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { HOME, SKILL } from "../scripts/lib/home.mjs";

const there = fs.existsSync(path.join(HOME, "browsers")) && !spawnSync("ffmpeg", ["-version"]).error;
export const skip = !there && "the browser or ffmpeg is not installed";
export const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio_picture_"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const env = { ...process.env, PYTHONUTF8: "1" };
export const studio = (...args) => spawnSync(process.execPath, [path.join(SKILL, "scripts", "studio.mjs"), ...args], { encoding: "utf8", env, cwd: SKILL });      // a browser that is still closing would hold a folder it was started in
export const page = (name, html) => { fs.mkdirSync(path.join(dir, name), { recursive: true }); fs.writeFileSync(path.join(dir, name, "film.html"), `<!doctype html><meta charset="utf-8"><body style="margin:0;overflow:hidden">${html}`); return path.join(dir, name); };
export const pixels = (file, w, h) => { const r = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=in_color_matrix=bt709:in_range=tv,format=rgb24,scale=${w}:${h}:flags=area`, "-fps_mode", "passthrough", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 }); return r.stdout; };
export const sums = file => spawnSync("ffmpeg", ["-v", "error", "-i", file, "-map", "0:v", "-f", "framemd5", "-"], { encoding: "utf8" }).stdout.split("\n").filter(l => l && l[0] !== "#").map(l => l.split(",").at(-1).trim());

// Frame n is a plain grey of 8 n, beside three colours.
export const COUNT = `<div id=stage style="width:320px;height:240px;position:relative"><i id=g style="position:absolute;inset:0 0 120px 0"></i>
  ${["#c04040", "#3060c0", "#f0c020", "#ffffff"].map((c, i) => `<i style="position:absolute;top:120px;height:120px;left:${i * 80}px;width:80px;background:${c}"></i>`).join("")}</div>
  <script>window.DURATION = 1; window.seek = t => { const n = Math.round(t * 30) * 8; g.style.background = "rgb(" + [n, n, n] + ")"; };</script>`;
