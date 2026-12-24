import fs from "node:fs";
import path from "node:path";
import { fail, ffmpeg } from "../lib/home.mjs";
import { openProject, projectOf } from "../lib/project.mjs";
import { sdr, videoInfo } from "../lib/video.mjs";

export const help = `frames <clip.mp4> [project]                   footage as numbered pictures, to draw on in the film
  A browser cannot step a <video> exactly, so the film plays footage as pictures: film.sequence(img, {...}).
  --from 3 --to 8.5   part of the clip, in seconds      --name ID      --fps N --width N (as the film)
  Its sound goes to audio/sfx/<name>.wav. HDR phone footage is converted to normal colours.`;
export const options = { from: 0, to: 0, name: "", fps: 0, width: 0 };

export async function main({ pos: [clip, target], o }) {
  if (!clip) fail("name the clip: studio frames clip.mp4 my-film");
  const info = videoInfo(clip), { dir, timeline: t } = openProject(target ?? projectOf(clip)), name = (o.name || path.parse(clip).name).replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "_");
  if (!info.picture) fail(`${clip} has no picture`);
  const fps = o.fps || t?.fps || Math.round(info.fps), width = Math.min(o.width || t?.size[0] || 1080, info.width), to = o.to || info.seconds, out = path.join(dir, "img", name), ext = info.alpha ? "webp" : "jpg";
  if (!(to > o.from)) fail("--to must be after --from");
  if (fs.existsSync(out) && fs.readdirSync(out).length) fail(`${out} is not empty: choose another --name or move it away`);
  fs.mkdirSync(out, { recursive: true });
  let r = ffmpeg(["-y", "-v", "error", "-ss", String(o.from), "-to", String(to), "-i", clip, "-map", "0:v:0", "-vf", `${sdr(info)}fps=${fps},scale=${width}:-2:flags=lanczos`, ...(info.alpha ? ["-c:v", "libwebp", "-q:v", "90"] : ["-q:v", "2"]), path.join(out.replaceAll("%", "%%"), `%04d.${ext}`)]);
  if (!r.ok) fail(`could not read ${clip}: ${r.err.trim()}`);
  const count = fs.readdirSync(out).length;
  console.log(`${count} pictures in ${out} (${(count / fps).toFixed(2)} s at ${fps} fps)\nfilm.html:  <img id="${name}" src="img/${name}/0001.${ext}">\nfilm.js:    film.sequence(document.getElementById("${name}"), { pattern: "img/${name}/%04d.${ext}", count: ${count}, fps: ${fps}, start: "${t?.shots[0]?.id ?? 0}" });`);
  if (info.sound) {
    const wav = path.join(dir, "audio", "sfx", name + ".wav");
    if (fs.existsSync(wav)) { console.log(`${wav} is there already, kept`); return; }
    fs.mkdirSync(path.dirname(wav), { recursive: true });
    r = ffmpeg(["-y", "-v", "error", "-ss", String(o.from), "-to", String(to), "-i", clip, "-map", "0:a:0", "-ar", "48000", wav]);
    if (r.ok) console.log(`timeline.json, for its own sound:  "sfx": [{ "id": "${name}", "at": "${t?.shots[0]?.id ?? 0}", "align": "start", "vary": false }]`);
  }
}
