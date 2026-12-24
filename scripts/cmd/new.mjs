import fs from "node:fs";
import path from "node:path";
import { fail, resolvePackage, SKILL } from "../lib/home.mjs";
import { frameSize } from "../lib/project.mjs";

export const help = `new <folder>                                 start a film project
  --size 1080x1920 --fps 30 --lang th --title "..."`;
export const options = { size: "1080x1920", fps: 30, lang: "th", title: "" };

// The sample film is in Thai; for any other language it starts in English. The long lines come first: they hold the short ones.
const ENGLISH = [["ประโยคแรก ต้องมีเรื่องแปลกหนึ่งเรื่อง", "The first line holds one odd thing"], ["ประโยคต่อมา บอกว่าเรื่องนั้นเกิดขึ้นได้ยังไง", "The next line says how it came about"],
  ["ประโยคสุดท้าย ย้อนกลับไปหาประโยคแรก", "The last line goes back to the first"], ["hook:แปลก", "hook:odd"], ["เรื่องแปลก", "One odd thing"], ["เกิดขึ้นได้ยังไง", "How it came about"], ["ย้อนกลับ", "Back again"]];

// Not fs.cpSync: on Windows, Node 25 writes to a misspelt folder or ends without a word when the path holds Thai letters.
function copyFolder(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) (e.isDirectory() ? copyFolder : fs.copyFileSync)(path.join(from, e.name), path.join(to, e.name));
}

export async function main({ pos: [target], o }) {
  if (!target) fail("name the folder: studio new my-film");
  const dir = path.resolve(target), size = frameSize(null, o.size);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) fail(`${dir} is not empty`);
  const gsap = resolvePackage("gsap/dist/gsap.min.js");
  if (!gsap) fail(`gsap is not installed: run  node ${path.join(SKILL, "scripts", "studio.mjs")} setup`);
  copyFolder(path.join(SKILL, "assets", "film"), dir);
  fs.copyFileSync(gsap, path.join(dir, "lib", "gsap.min.js"));
  for (const d of ["audio/voice", "audio/sfx", "audio/beds", "audio/music", "fonts", "img"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, ".gitignore"), "build/\nout/\nwork/\n");
  const read = file => { let s = fs.readFileSync(file, "utf8"); if (!o.lang.startsWith("th")) for (const [a, b] of ENGLISH) s = s.replaceAll(a, b); return s; };
  const file = path.join(dir, "timeline.json"), t = JSON.parse(read(file));
  Object.assign(t, { title: o.title || path.basename(dir), size, fps: o.fps, lang: o.lang });
  fs.writeFileSync(file, JSON.stringify(t, null, 2) + "\n");
  // film.css is written for 1080x1920. Letters follow the short side; in a wide or square film the captions sit near the bottom.
  const [w, h] = t.size, k = Math.min(w, h) / 1080, wide = w >= h, css = path.join(dir, "film.css"), px = v => Math.round(v) + "px";
  if (o.size !== options.size) fs.writeFileSync(css, fs.readFileSync(css, "utf8").replace("132px", px(132 * k)).replace("62px", px(62 * k)).replace("560px", px(wide ? h * .27 : h * 560 / 1920)).replace("1060px", px(wide ? h * .78 : h * 1060 / 1920)));
  const page = path.join(dir, "film.html");
  fs.writeFileSync(page, read(page).replace('lang="th"', `lang="${o.lang}"`));
  console.log(`${dir}\n  timeline.json  every time in the film: voice lines, shots, marks, sounds\n  film.html .css .js  the picture\nnext: write the voice lines, then  studio voice "${target}"  and  studio preview "${target}"`);
}
