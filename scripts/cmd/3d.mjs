import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fail, ffmpeg, run, SKILL } from "../lib/home.mjs";
import { openProject, projectOf } from "../lib/project.mjs";
import { BOB } from "../lib/tools.mjs";

export const help = `3d <scene.pipe> [project]                     a small ray-traced 3D prop as pictures with a transparent background
  The scene is a text file for Bob (https://github.com/Bndrwe/bob). "3d spec" prints its language, "3d spec TOPIC" a part of it.
  It needs a line such as  render(size=(540,960), frames=48, fps=24, spp=48, transparent=true)  and moves with t (seconds).
  --look            one quick picture, to judge the shape and the light first
  --frames N --spp N --size 540x960 --fps N    instead of what the scene says      --name ID
  The pictures go to img/<name>/ for film.sequence(). A frame of 540x960 at 24 samples took 1.6 s on 16 threads.`;
export const options = { look: false, frames: 0, spp: 0, size: "", fps: 0, name: "" };

export async function main({ pos: [scene, target], o }) {
  if (!fs.existsSync(BOB.file)) fail(`Bob is not installed: run  node "${path.join(SKILL, "scripts", "studio.mjs")}" setup --3d`);
  if (scene === "spec") { const r = run(BOB.file, ["spec", ...(target ? [target] : [])]); console.log((r.out || r.err).trim()); return r.ok; }
  if (!scene || !fs.existsSync(scene)) fail(scene ? `no such file: ${scene}` : "name the scene: studio 3d lamp.pipe my-film");
  const { dir } = openProject(target ?? projectOf(scene)), name = o.name || path.parse(scene).name, text = fs.readFileSync(scene, "utf8"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_3d_"));
  try {
    const set = [...(o.size ? ["--size", o.size] : []), ...(o.fps ? ["--fps", String(o.fps)] : [])], t0 = Date.now();
    if (o.look) {
      const file = path.join(dir, "work", `${name}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      bob(["eval", "--strict", "--render", path.join(tmp, "a.png"), "--frames", "1", "--spp", String(o.spp || 24), ...set, scene]);
      fs.copyFileSync(path.join(tmp, fs.readdirSync(tmp).find(f => f.endsWith(".png"))), file);
      console.log(`${file}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      return;
    }
    if (!/\btransparent\s*=\s*true\b/.test(text)) console.warn("the scene does not say transparent=true: the prop will have a background");
    const out = path.join(dir, "img", name);
    if (fs.existsSync(out) && fs.readdirSync(out).length) fail(`${out} is not empty: choose another --name or move it away`);
    bob(["eval", "--strict", "--render", path.join(tmp, "f.png"), ...(o.frames ? ["--frames", String(o.frames)] : []), ...(o.spp ? ["--spp", String(o.spp)] : []), ...set, scene]);
    const pictures = fs.readdirSync(tmp).filter(f => /^f(_\d+)?\.png$/.test(f)).sort();
    if (!pictures.length) fail("Bob made no pictures");
    fs.mkdirSync(out, { recursive: true });
    pictures.forEach((f, i) => { const r = ffmpeg(["-y", "-v", "error", "-i", path.join(tmp, f), "-c:v", "libwebp", "-q:v", "92", path.join(out, String(i + 1).padStart(4, "0") + ".webp")]); if (!r.ok) fail(`could not convert ${f}: ${r.err.trim()}`); });
    const fps = o.fps || +(/\bfps\s*=\s*(\d+)/.exec(text)?.[1] ?? 24);
    console.log(`${pictures.length} pictures in ${out}  (${((Date.now() - t0) / 1000).toFixed(1)} s)\nfilm.html:  <img id="${name}" src="img/${name}/0001.webp">\nfilm.js:    film.sequence(document.getElementById("${name}"), { pattern: "img/${name}/%04d.webp", count: ${pictures.length}, fps: ${fps}, start: 0, loop: true });`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function bob(args) {
  const r = run(BOB.file, args);
  if (!r.ok) fail(`Bob: ${(r.err || r.out).trim().split("\n").slice(-8).join("\n")}`);
}
