// render --gpu: the graphics card draws the page and encodes the film. On a computer whose card cannot, every film below is
// photographed instead, which picture.test.mjs looks at, so these tests are skipped.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { COUNT, dir, page, pixels, skip as missing, studio, sums } from "./pages.mjs";

const SIZE = ["--size", "320x240"], BY_CARD = /drawn and encoded by the graphics card/;
const first = missing ? null : studio("render", page("count", COUNT), path.join(dir, "count.mp4"), ...SIZE, "--gpu");
const skip = missing || (/no graphics card that encodes/.test(first.stderr) && "no graphics card that encodes");
const ok = r => { assert.equal(r.status, 0, r.stdout + r.stderr); return r; };
const card = r => { assert.match(ok(r).stdout, BY_CARD, r.stderr); return r; };
// How far apart two films are at most: as pictures of 40 x 30, so that every value is the mean brightness of 8 x 8 pixels. Not
// their colours, which lie half a pixel apart: ffmpeg puts one between two pixels, the card on the first, where H.264 has it.
const grey = f => { const x = pixels(path.join(dir, f), 40, 30); return Array.from({ length: x.length / 3 }, (_, i) => .2126 * x[i * 3] + .7152 * x[i * 3 + 1] + .0722 * x[i * 3 + 2]); };
const alike = (a, b, limit = 6) => { const [x, y] = [grey(a), grey(b)], most = x.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0); assert.equal(x.length, y.length); assert.ok(most <= limit, `${a} and ${b} are ${most.toFixed(1)} of 255 apart`); };

test("the card draws and encodes every frame once, in order, in its own colours", { skip }, () => {
  card(first);
  const raw = pixels(path.join(dir, "count_v001.mp4"), 4, 2), size = 4 * 2 * 3;
  assert.equal(raw.length / size, 30);
  for (let n = 0; n < 30; n++) assert.ok(Math.abs(raw[n * size + 4] - n * 8) <= 3, `frame ${n} has grey ${raw[n * size + 4]}`);
  [[192, 64, 64], [48, 96, 192], [240, 192, 32], [255, 255, 255]].forEach((c, i) => c.forEach((v, k) => assert.ok(Math.abs(raw[12 + i * 3 + k] - v) <= 4, `colour ${i}: ${[...raw.subarray(12 + i * 3, 15 + i * 3)]}`)));
});

// A canvas inside the page and an animation whose time the film sets both went wrong at first.
const MIXED = `<style>@keyframes slide { to { transform: translateX(200px) } } @keyframes fade { from { opacity: 0 } }</style><div id=stage style="width:320px;height:240px;position:relative;overflow:hidden;background:linear-gradient(#223,#546)">
  <h1 style="position:absolute;left:12px;top:4px;margin:0;font:800 34px sans-serif;color:#fd5;text-shadow:0 2px 6px #000">Words</h1><i style="position:absolute;left:20px;top:70px;width:50px;height:50px;background:#e45;animation:slide 1s linear both"></i>
  <i style="position:absolute;left:250px;top:20px;width:50px;height:50px;background:#4e8;filter:blur(3px);animation:fade 1s linear both"></i><canvas id=flat width=90 height=60 style="position:absolute;left:30px;top:150px"></canvas><canvas id=deep width=90 height=60 style="position:absolute;left:200px;top:150px;mix-blend-mode:screen"></canvas></div>
  <script>const two = flat.getContext("2d"), gl = deep.getContext("webgl"), moves = document.getAnimations(); moves.forEach(a => a.pause()); window.DURATION = 1;
  window.seek = t => { for (const a of moves) a.currentTime = t * 1000; two.fillStyle = "hsl(" + t * 360 + " 80% 50%)"; two.fillRect(0, 0, 90, 60); two.fillStyle = "#000"; two.fillRect(t * 60, 10, 20, 40); gl.clearColor(t, .5, 1 - t, 1); gl.clear(gl.COLOR_BUFFER_BIT); };</script>`;

test("text, filters, blends, canvases and animations come out as in a photograph", { skip }, () => {
  const film = page("mixed", MIXED);
  card(studio("render", film, path.join(dir, "card.mp4"), ...SIZE, "--gpu")); ok(studio("render", film, path.join(dir, "photo.mp4"), ...SIZE));
  alike("card_v001.mp4", "photo_v001.mp4");
});

test("what a canvas draws differently is photographed, and the reason is told", { skip }, () => {
  const film = page("back", `<div id=stage style="width:320px;height:240px;background:#fff"><i id=card style="position:absolute;left:60px;top:20px;width:200px;height:200px;background:#c04040;backface-visibility:hidden"></i></div>
    <script>window.DURATION = 1; window.seek = t => { card.style.transform = "rotateY(" + (t < .5 ? 0 : 180) + "deg)"; };</script>`);
  const r = ok(studio("render", film, path.join(dir, "back.mp4"), ...SIZE, "--gpu"));
  assert.doesNotMatch(r.stdout, BY_CARD); assert.match(r.stderr, /--gpu: .*differs/);
  const raw = pixels(path.join(dir, "back_v001.mp4"), 1, 1); assert.ok(raw[1] < 200 && raw.at(-2) > 250, "the card shows its front, then nothing");
});

test("a page without #stage is photographed", { skip }, () => {
  const r = ok(studio("render", page("bare", COUNT.replace("id=stage ", "")), path.join(dir, "bare.mp4"), ...SIZE, "--gpu"));
  assert.doesNotMatch(r.stdout, BY_CARD); assert.match(r.stderr, /--gpu: .*#stage/);
});

test("whoever names a format gets photographs, with --gpu too", { skip }, () => {
  const r = ok(studio("render", page("asked", COUNT), path.join(dir, "asked.mp4"), ...SIZE, "--gpu", "--format", "png"));
  assert.doesNotMatch(r.stdout, BY_CARD); assert.equal(r.stderr, "");
});

test("motion blur is the same either way", { skip }, () => {
  const film = page("fast", `<div id=stage style="width:320px;height:240px;position:relative;overflow:hidden;background:#000"><i id=bar style="position:absolute;top:0;height:240px;width:24px;background:#fff"></i></div><script>window.DURATION = 1; window.BLUR = [[.3, .6, 6]]; window.seek = t => { bar.style.left = t * 900 % 300 + "px"; };</script>`);
  card(studio("render", film, path.join(dir, "fast-card.mp4"), ...SIZE, "--gpu")); ok(studio("render", film, path.join(dir, "fast-photo.mp4"), ...SIZE));
  alike("fast-card_v001.mp4", "fast-photo_v001.mp4");
  card(studio("render", film, path.join(dir, "all-card.mp4"), ...SIZE, "--gpu", "--blur", "5", "--to", ".3")); ok(studio("render", film, path.join(dir, "all-photo.mp4"), ...SIZE, "--blur", "5", "--to", ".3"));
  alike("all-card_v001.mp4", "all-photo_v001.mp4");
});

test("a draft, a larger size and a width that is no multiple of four", { skip }, () => {
  const film = page("sizes", MIXED.replace("width:320px;height:240px", "width:326px;height:250px")), shape = f => spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", path.join(dir, f)], { encoding: "utf8" }).stdout.trim();
  for (const [name, size, ...more] of [["draft", "162,124", "--draft"], ["double", "652,500", "--scale", "2"], ["same", "326,250"]]) {
    card(studio("render", film, path.join(dir, `${name}.mp4`), "--size", "326x250", "--gpu", ...more)); ok(studio("render", film, path.join(dir, `${name}-photo.mp4`), "--size", "326x250", ...more));
    assert.equal(shape(`${name}_v001.mp4`), size); alike(`${name}_v001.mp4`, `${name}-photo_v001.mp4`, name === "draft" ? 12 : 6);             // there a value is the mean of 4 x 4 pixels only
  }
});

test("a part goes into an earlier film by whatever encoded that film", { skip }, () => {
  const film = page("part", COUNT.replace("window.DURATION = 1", "window.DURATION = 5")), html = path.join(film, "film.html");
  card(studio("render", film, path.join(dir, "a.mp4"), ...SIZE, "--gpu")); ok(studio("render", film, path.join(dir, "b.mp4"), ...SIZE));
  fs.writeFileSync(html, fs.readFileSync(html, "utf8").replace("#c04040", "#40c040"));
  const put = (name, ...more) => ok(studio("render", film, "--from", "2.2", "--to", "2.6", "--into", path.join(dir, `${name}_v001.mp4`), ...SIZE, ...more));
  card(put("a")); assert.doesNotMatch(put("b", "--gpu").stdout, BY_CARD);
  for (const name of ["a", "b"]) {
    const [old, now] = [1, 2].map(v => sums(path.join(dir, `${name}_v00${v}.mp4`)));
    assert.equal(now.length, 150); assert.deepEqual(now.slice(0, 60), old.slice(0, 60)); assert.deepEqual(now.slice(120), old.slice(120));
    const red = pixels(path.join(dir, `${name}_v002.mp4`), 4, 2); assert.ok(red[60 * 24 + 12] < 90 && red[60 * 24 + 13] > 170, "the new frames are in the film");
  }
});

test("photographs do not go into a film the card encoded, and that is said before they are taken", { skip }, () => {
  const film = page("whole", COUNT), html = path.join(film, "film.html");
  card(studio("render", film, path.join(dir, "whole.mp4"), ...SIZE, "--gpu"));
  fs.writeFileSync(html, fs.readFileSync(html, "utf8").replace("id=stage", "id=scene"));
  const r = studio("render", film, "--from", ".2", "--to", ".4", "--into", path.join(dir, "whole_v001.mp4"), ...SIZE);
  assert.equal(r.status, 1); assert.match(r.stderr, /whole_v001\.mp4 .*graphics card.*#stage.*whole/); assert.doesNotMatch(r.stderr, /photographed instead/);
  assert.deepEqual(fs.readdirSync(dir).filter(f => /^whole_/.test(f)), ["whole_v001.mp4"]);
});

test("a page that keeps count between frames is stopped here too", { skip }, () => {
  const r = studio("render", page("state", `<div id=stage style="width:320px;height:240px;background:#fff"><i id=a style="position:absolute;top:0;height:99px;background:#000"></i></div><script>let n = 0; window.DURATION = 1; window.seek = () => { n += 9; a.style.width = n % 300 + "px"; };</script>`), ...SIZE, "--gpu");
  assert.equal(r.status, 1); assert.match(r.stderr, /changes with the order of seeking/);
});

// The page loses its WebGL picture after 250 moments: the card gets there, two browsers that share the 300 frames do not.
test("a film the card cannot finish is finished with photographs", { skip }, () => {
  const film = page("lost", `<div id=stage style="width:320px;height:240px;background:#000"><canvas id=c width=320 height=240></canvas></div><script>const gl = c.getContext("webgl"); let n = 0; window.DURATION = 10; window.seek = t => { if (++n === 250) gl.getExtension("WEBGL_lose_context").loseContext(); gl.clearColor(t / 10, .5, .5, 1); gl.clear(gl.COLOR_BUFFER_BIT); };</script>`);
  const r = ok(studio("render", film, path.join(dir, "lost.mp4"), ...SIZE, "--gpu", "--workers", "2"));
  assert.doesNotMatch(r.stdout, BY_CARD); assert.match(r.stderr, /--gpu: .*lost/);
  const raw = pixels(path.join(dir, "lost_v001.mp4"), 1, 1); assert.equal(raw.length, 900); assert.ok(raw.at(-3) > 240 && raw.at(-2) > 100, `the last frame is ${[...raw.subarray(-3)]}`);
});
