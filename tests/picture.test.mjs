// Real pictures from the real browser. Skipped where "studio setup" has not been run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { launch, openFilm, serveProject, shoot } from "../scripts/lib/browser.mjs";
import { HOME, SKILL } from "../scripts/lib/home.mjs";
import { openProject } from "../scripts/lib/project.mjs";

const there = fs.existsSync(path.join(HOME, "browsers")) && !spawnSync("ffmpeg", ["-version"]).error, skip = !there && "the browser or ffmpeg is not installed";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio_picture_")), env = { ...process.env, PYTHONUTF8: "1" };
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const studio = (...args) => spawnSync(process.execPath, [path.join(SKILL, "scripts", "studio.mjs"), ...args], { encoding: "utf8", env, cwd: SKILL });      // a browser that is still closing would hold a folder it was started in
const page = (name, html) => { fs.mkdirSync(path.join(dir, name), { recursive: true }); fs.writeFileSync(path.join(dir, name, "film.html"), `<!doctype html><meta charset="utf-8"><body style="margin:0;overflow:hidden">${html}`); return path.join(dir, name); };
const pixels = (file, w, h) => { const r = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=in_color_matrix=bt709:in_range=tv,format=rgb24,scale=${w}:${h}:flags=area`, "-fps_mode", "passthrough", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 }); return r.stdout; };

// Frame n is a plain grey of 8 n, beside three colours.
const COUNT = `<div id=stage style="width:320px;height:240px;position:relative"><i id=g style="position:absolute;inset:0 0 120px 0"></i>
  ${["#c04040", "#3060c0", "#f0c020", "#ffffff"].map((c, i) => `<i style="position:absolute;top:120px;height:120px;left:${i * 80}px;width:80px;background:${c}"></i>`).join("")}</div>
  <script>window.DURATION = 1; window.seek = t => { const n = Math.round(t * 30) * 8; g.style.background = "rgb(" + [n, n, n] + ")"; };</script>`;

test("every frame arrives once, in order, in its own colours", { skip }, () => {
  const r = studio("render", page("count", COUNT), path.join(dir, "count.mp4"), "--size", "320x240", "--workers", "2");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const raw = pixels(path.join(dir, "count_v001.mp4"), 4, 2), size = 4 * 2 * 3;
  assert.equal(raw.length / size, 30);
  for (let n = 0; n < 30; n++) assert.ok(Math.abs(raw[n * size + 4] - n * 8) <= 3, `frame ${n} has grey ${raw[n * size + 4]}`);
  [[192, 64, 64], [48, 96, 192], [240, 192, 32], [255, 255, 255]].forEach((c, i) => c.forEach((v, k) => assert.ok(Math.abs(raw[12 + i * 3 + k] - v) <= 4, `colour ${i}: ${[...raw.subarray(12 + i * 3, 15 + i * 3)]}`)));
});

test("a draft of a size whose half is odd", { skip }, () => {
  const r = studio("render", page("odd", COUNT.replace("width:320px;height:240px", "width:320px;height:250px")), path.join(dir, "odd.mp4"), "--size", "320x250", "--draft", "--to", "0.2");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", path.join(dir, "odd_v001.mp4")], { encoding: "utf8" }).stdout.trim(), "160,124");
  assert.equal(studio("render", path.join(dir, "odd"), path.join(dir, "odd.mp4"), "--size", "320x250", "--scale", "0.5").status, 1);
});

test("text cut into words keeps its lines and its bold parts", { skip }, async () => {
  const film = page("words", '<p>BIG<br>NEWS for <b>all</b>, (really) now!</p><p>เข็มนาฬิกา</p>'), js = path.join(SKILL, "assets", "film", "lib");
  for (const f of ["film.js", "thai.js", "timeline.js"]) fs.copyFileSync(path.join(js, f), path.join(film, f));
  const server = await serveProject(openProject(film)), browser = await launch();
  try {
    const p = await browser.newPage(); await p.goto(server.url);
    const got = await p.evaluate(async () => { const { splitWords } = await import("/film.js"); return [...document.querySelectorAll("p")].map((e, i) => ({ words: splitWords(e, { lang: i ? "th" : "en" }).map(w => w.textContent), text: e.textContent, lines: e.querySelectorAll("br").length, bold: e.querySelector("b")?.textContent })); });
    assert.deepEqual(got[0], { words: ["BIG", "NEWS", "for", "all", ",", "(really)", "now!"], text: "BIGNEWS for all, (really) now!", lines: 1, bold: "all" });
    assert.deepEqual(got[1].words, ["เข็ม", "นาฬิกา"]);
  } finally { await browser.close(); await server.close(); }
});

test("a part put into an earlier render leaves the other frames as they were", { skip }, () => {
  const html = path.join(dir, "count", "film.html"), old = path.join(dir, "count_v001.mp4"), sums = f => spawnSync("ffmpeg", ["-v", "error", "-i", f, "-map", "0:v", "-f", "framemd5", "-"], { encoding: "utf8" }).stdout.split("\n").filter(l => l && l[0] !== "#").map(l => l.split(",").at(-1).trim());
  fs.writeFileSync(html, fs.readFileSync(html, "utf8").replace("window.DURATION = 1", "window.DURATION = 4"));
  assert.equal(studio("render", path.join(dir, "count"), path.join(dir, "long.mp4"), "--size", "320x240").status, 0);
  fs.writeFileSync(html, fs.readFileSync(html, "utf8").replace("#c04040", "#40c040"));
  const r = studio("render", path.join(dir, "count"), "--from", "2.2", "--to", "2.6", "--into", path.join(dir, "long_v001.mp4"), "--size", "320x240");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const a = sums(path.join(dir, "long_v001.mp4")), b = sums(path.join(dir, "long_v002.mp4"));
  assert.equal(b.length, 120); assert.ok(fs.existsSync(old));
  assert.deepEqual(b.slice(0, 60), a.slice(0, 60)); assert.notDeepEqual(b.slice(60, 120), a.slice(60, 120));
});

// The commands an author looks with, each on a new project and on the film made from it
test("a new project can be looked at, checked and rendered straight away", { skip }, () => {
  const film = path.join(dir, "fresh"), ok = (...args) => { const r = studio(...args); assert.equal(r.status, 0, `${args.join(" ")}\n${r.stdout}${r.stderr}`); return r.stdout; };
  ok("new", film, "--size", "360x640", "--lang", "en");
  fs.writeFileSync(path.join(film, "notes.json"), JSON.stringify([{ t: 1, x: .5, y: .5, shot: "s1", text: "smaller", done: false }]));
  ok("render", film, path.join(film, "out", "a.mp4"), "--from", "0", "--to", "0.5");
  for (const args of [["stills", film], ["stills", film, "s2", "--phone"], ["stills", film, "--notes"], ["stills", film, "--around", "turn"], ["stills", path.join(film, "out", "a_v001.mp4")]]) assert.match(ok(...args), /(shots|notes|moments|s2|around_[\d.]+)(_phone)?\.png/);
  const sheet = spawnSync("ffmpeg", ["-v", "error", "-i", path.join(film, "work", "stills", "shots.png"), "-vf", "crop=1:1:20:20", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]).stdout;
  [20, 22, 28].forEach((v, k) => assert.ok(Math.abs(sheet[k] - v) <= 3, `the film's #14161c is ${[...sheet]} on the sheet`));
  assert.match(ok("timeline", film), /say hook/);
  ok("qa", film, "--fps", "2");
  ok("new", path.join(dir, "wide"), "--size", "640x360", "--lang", "en"); ok("qa", path.join(dir, "wide"), "--fps", "1");
  assert.match(ok("events", film), /s2|turn/);
  const page = path.join(dir, "alone.html"), png = (fs.writeFileSync(page, "<body><script>window.DURATION = 1; window.seek = () => {}</script>"), ok("stills", page, "0.5", "--full", "--size", "640x360").trim());
  assert.deepEqual([16, 20].map(k => fs.readFileSync(png).readUInt32BE(k)), [640, 360], "a page without a timeline has the size it is given");
});

test("a page that keeps count between frames is stopped before the long run", { skip }, () => {
  const r = studio("render", page("state", `<div id=stage style="width:320px;height:240px;background:#fff"><i id=a style="position:absolute;top:0;height:99px;background:#000"></i></div><script>let n = 0; window.DURATION = 1; window.seek = () => { n += 9; a.style.width = n % 300 + "px"; };</script>`), "--size", "320x240");
  assert.equal(r.status, 1); assert.match(r.stderr, /changes with the order of seeking/);
});

test("what runs on the wall clock is named, and a transition nobody sets off is no fault", { skip }, () => {
  const box = move => page(`clock${move ? 1 : 0}`, `<div id=stage style="width:320px;height:240px;background:#fff"><i id=box style="position:absolute;width:99px;height:99px;background:#000;transition:opacity .3s"></i></div><script>window.DURATION = 1; window.seek = t => { ${move ? "box.style.opacity = t > .5 ? 1 : .2" : ""} };</script>`);
  const r = studio("render", box(true), "--size", "320x240");
  assert.equal(r.status, 1); assert.match(r.stderr, /#box moves by a CSS transition \(opacity\)/);
  assert.equal(studio("render", box(false), path.join(dir, "still.mp4"), "--size", "320x240").status, 0);
});

// A shape with a CSS filter in a moving 3D layer: Chrome cut it into layers by what was there before, as long as the stage
// was only made transparent between two pictures.
test("a shadow is drawn the same from either side", { skip }, async () => {
  const project = openProject(page("shadow", `<div id=stage style="width:540px;height:960px;position:relative;overflow:hidden;background:#7fb4d8"><div id=cam style="position:absolute;inset:0"><svg id=kid viewBox="-270 -480 540 960" style="position:absolute;inset:0;width:100%;height:100%;filter:drop-shadow(-7px 8px 6px rgba(42,18,0,.5))">
    <path d="M0 -240c60 0 90 50 80 110l30 180c10 60 -20 110 -110 110s-120 -50 -110 -110l30 -180c-10 -60 20 -110 80 -110z" fill="#c8713a"/><circle cy="-280" r="70" fill="#3a2418"/><path d="M-60 -90L-150 20M60 -90L150 -30" stroke="#a85a2c" stroke-width="34" stroke-linecap="round"/></svg></div></div>
    <script>window.DURATION = 4; window.seek = t => { cam.style.transform = "perspective(1400px) translateZ(" + 20 * t + "px)"; kid.style.transform = "translate(" + -6 * t + "px," + -9 * t + "px) rotate(" + Math.sin(t * 2) * 4 + "deg)"; };</script>`));
  const server = await serveProject(project), b = await launch({ ownFrames: true }), times = [...Array(8)].map((_, i) => (i + .37) / 2), there = [];
  try {
    const film = await openFilm(b, server.url, { width: 540, height: 960 });
    for (const t of times) { await shoot(film, t - 1 / 30); there.push(await shoot(film, t)); }
    for (let i = times.length - 1; i >= 0; i--) assert.ok(there[i].equals(await shoot(film, times[i])), `the picture at ${times[i]} s depends on the one before it`);
  } finally { await b.close(); await server.close(); }
});

// Two browsers that come to a moment from different sides must draw it alike, or edges flicker in the film. Chrome keeps
// the picture of a text while its scale changes only a little: this page shows it as soon as the engine is careless.
test("a picture does not depend on the one before it, whichever way it is taken", { skip }, async () => {
  const numbers = [...Array(12)].map((_, i) => `<text x="${Math.sin((i + 1) * Math.PI / 6) * 300}" y="${-Math.cos((i + 1) * Math.PI / 6) * 300 + 30}" text-anchor="middle" font-size="84" font-weight="800">${i + 1}</text>`).join("");
  const project = openProject(page("dial", `<div id=stage style="width:1080px;height:1080px;position:relative;background:#0f3b40"><svg id=dial viewBox="-500 -500 1000 1000" style="position:absolute;inset:40px">
    <circle r="415" fill="#f08a4b"/><circle r="372" fill="#fff6e3"/>${numbers}<path id=arc d="M0 -455A455 455 0 0 1 455 0" fill="none" stroke="#fff" stroke-width="26"/></svg></div>
    <script>window.DURATION = 4; window.seek = t => { dial.style.transform = "perspective(2200px) rotateY(0deg) scale(" + (.9 + .03 * t) + ")"; arc.style.opacity = t < 2 ? 1 : 0; };</script>`));
  const server = await serveProject(project), times = [1.7, 2.1, 2.7, 3.3];
  const run = async (before, ownFrames) => { const b = await launch({ ownFrames }); try { const film = await openFilm(b, server.url, { width: 1080, height: 1080 }), out = [], arc = []; for (const t of times) { await shoot(film, before(t)); out.push(await shoot(film, t)); arc.push(await film.page.evaluate(() => document.querySelector("#arc").hasAttribute("data-studio-out"))); } return { out, arc }; } finally { await b.close(); } };
  try {
    const [a, b, c] = await Promise.all([run(t => t - 1.3, true), run(() => 3.9, true), run(t => t - 1.3, false)]);
    times.forEach((t, i) => assert.ok(a.out[i].equals(b.out[i]), `the picture at ${t} s depends on the one before it`));
    times.forEach((t, i) => assert.ok(a.out[i].equals(c.out[i]), `frames of our own and screenshots differ at ${t} s`));
    for (const x of [a, c]) assert.deepEqual(x.arc, [false, true, true, true], "what is invisible is taken out of the page, and comes back");
  } finally { await server.close(); }
});
