// Files and folders: nothing half written, nothing overwritten, nothing of the user's replaced.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { keptFrames } from "../scripts/cmd/recut.mjs";
import { parse } from "../scripts/lib/args.mjs";
import { changeJson, readJson, SKILL, writeWhole } from "../scripts/lib/home.mjs";
import { alone, filmFile, filmOf, frameSize, newVersion, openProject, recording, soundBook, standIns } from "../scripts/lib/project.mjs";
import { serve } from "../scripts/lib/server.mjs";
import { workingRate } from "../scripts/lib/video.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio_test_")), at = (...p) => path.join(dir, ...p);
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const put = (file, text = "") => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), text); return at(file); };

test("a file is replaced whole, and only when it changed", () => {
  const f = put("w/a.json", "old"), before = fs.statSync(f).mtimeMs;
  writeWhole(f, "old"); assert.equal(fs.statSync(f).mtimeMs, before);
  writeWhole(f, "new"); assert.equal(fs.readFileSync(f, "utf8"), "new");
  assert.deepEqual(fs.readdirSync(at("w")), ["a.json"]);
});

test("two commands that want the same work do it one after the other", async () => {
  fs.mkdirSync(at("build")); const log = [], job = n => alone(dir, "mix", async () => { log.push(`${n} in`); await new Promise(r => setTimeout(r, 60)); log.push(`${n} out`); });
  await Promise.all([job(1), job(2)]);
  assert.deepEqual(log.map(x => x.split(" ")[1]), ["in", "out", "in", "out"]);
  const gone = spawnSync(process.execPath, ["-e", ""]).pid;                     // a lock whose owner has died
  put("build/mix.lock", String(gone)); await job(3);
  put("build/mix.lock", String(process.ppid)); fs.utimesSync(at("build/mix.lock"), 1, 1); await job(4);      // an old one, whose number another program has now
  assert.ok(!fs.existsSync(at("build", "mix.lock")));
});

test("commands that note something down at the same time lose nothing", async () => {
  const file = at("n/audio/sounds.json"), code = `import("${new URL("../scripts/lib/home.mjs", import.meta.url)}").then(({ changeJson }) => { for (let i = 0; i < 12; i++) changeJson(process.argv[1], all => { all[process.argv[2] + i] = i; }); })`;
  await Promise.all(["a", "b", "c"].map(n => new Promise((ok, no) => spawn(process.execPath, ["-e", code, file, n], { stdio: "inherit" }).on("exit", c => c ? no(new Error("exit " + c)) : ok()))));
  assert.equal(Object.keys(readJson(file)).length, 36);
  assert.deepEqual(fs.readdirSync(at("n/audio")), ["sounds.json"]);
  put("n/audio/sounds.json.lock"); changeJson(file, all => { all.last = 1; }); assert.equal(readJson(file).last, 1);      // a lock left behind
});

test("JSON from an editor that puts a mark in front of it", () => {
  assert.deepEqual(readJson(put("bom.json", '\ufeff{ "a": 1 }')), { a: 1 });
  assert.throws(() => readJson(put("bad.json", "{ a")), /bad\.json is not valid JSON/);
});

test("a render gets the next number, and its name only when it is done", () => {
  const list = () => fs.readdirSync(at("out")).filter(f => !f.startsWith("draft")).sort(), film = at("out", "film.mp4");
  put("out/film_v001.mp4", "1"); put("out/film_v007.mp4", "7"); put("out/draft_v009.mp4");
  assert.throws(() => newVersion(at("out", "film_v001.mp4")), /never overwritten/);
  const a = newVersion(film), b = newVersion(film);                             // two renders at once
  assert.deepEqual([a, b].map(v => path.basename(v.file)), ["film_v008.mp4", "film_v009.mp4"]);
  assert.throws(() => newVersion(b.file), /right now/);
  fs.writeFileSync(a.at("x.mp4"), "8"); fs.writeFileSync(b.at("x.mp4"), "half");
  assert.deepEqual(list(), ["film_v001.mp4", "film_v007.mp4", "film_v008.part", "film_v009.part"]);
  a.done("x.mp4"); b.drop();
  assert.deepEqual(list(), ["film_v001.mp4", "film_v007.mp4", "film_v008.mp4"]); assert.equal(fs.readFileSync(a.file, "utf8"), "8");
  put("out/film_v020.part/owner", String(spawnSync(process.execPath, ["-e", ""]).pid));       // a render that was stopped
  newVersion(film).drop(); assert.deepEqual(list(), ["film_v001.mp4", "film_v007.mp4", "film_v008.mp4"]);
});

test("a finished film finds its project, another video does not", () => {
  put("p/timeline.json", "{}"); put("p/out/film_v001.mp4"); put("q/out/clip.mp4");
  assert.equal(filmOf(at("p", "out", "film_v001.mp4")), at("p"));
  assert.equal(filmOf(at("q", "out", "clip.mp4")), null);
  for (const name of ["film_v001.mp4", "out/film_v001.mp4", at("p", "out", "film_v001.mp4")]) assert.equal(filmFile({ dir: at("p") }, name), at("p", "out", "film_v001.mp4"));
  assert.throws(() => filmFile({ dir: at("p") }, "film_v002.mp4"), /no such file/);
});

test("a sound the user put there is theirs, also over one that was made here", () => {
  const f = put("s/audio/sfx/pop.wav", "made here"), book = soundBook(at("s"));
  assert.ok(book.own("sfx/pop"));
  book.note("sfx/pop", f, { want: "x" });
  assert.ok(!soundBook(at("s")).own("sfx/pop"));
  put("s/audio/sfx/pop.mp3", "the user's own, beside it");
  assert.ok(soundBook(at("s")).own("sfx/pop")); assert.equal(recording(at("s"), "sfx", "pop"), "audio/sfx/pop.mp3");
  fs.rmSync(at("s/audio/sfx/pop.mp3"));
  fs.writeFileSync(f, "the user's own"); assert.ok(soundBook(at("s")).own("sfx/pop"));
});

test("the record of a sound the film dropped stays as long as its file", () => {
  const f = put("k/audio/sfx/pop.wav", "made here"), book = soundBook(at("k")), saved = () => JSON.parse(fs.readFileSync(at("k/audio/sounds.json"), "utf8"));
  book.note("sfx/pop", f, { want: "x" });
  book.keep([]); assert.ok(saved()["sfx/pop"].unused);
  book.keep(["sfx/pop"]); assert.ok(!("unused" in saved()["sfx/pop"]));
  fs.rmSync(f); book.keep([]); assert.deepEqual(saved(), {});
});

// Saving the real take over the computer's is what anybody would do. It must never be spoken over again.
test("a real take is not mistaken for the computer's stand-in", () => {
  const f = put("v/audio/voice/hook.wav", "spoken by the computer");
  standIns(at("v")).note("hook", "text 1");
  assert.ok(standIns(at("v")).has("hook") && standIns(at("v")).fits("hook", "text 1") && !standIns(at("v")).fits("hook", "text 2"));
  const real = put("v/audio/voice/hook.mp3", "spoken by a person");
  assert.ok(!standIns(at("v")).has("hook")); assert.equal(recording(at("v"), "voice", "hook"), "audio/voice/hook.mp3");
  fs.rmSync(real); assert.ok(standIns(at("v")).has("hook"));
  fs.writeFileSync(f, "spoken by a person"); assert.ok(!standIns(at("v")).has("hook"));
});

test("a sound without a name gets the same one everywhere", () => {
  put("i/timeline.json", JSON.stringify({ duration: 3, sfx: [{ at: 1, make: "a pop" }], music: { score: { mood: "warm" } } }));
  const t = openProject(at("i")).timeline;
  assert.deepEqual([t.sfx[0].id, t.music[0].id], ["sfx1", "music1"]);
});

test("the project server answers this computer only, and only from its folder", async () => {
  put("web/film.html", "<p>hi"); put("secret.txt", "no");
  const s = await serve(at("web")), port = new URL(s.url).port;
  const { request } = await import("node:http"), ask = (p, headers = {}) => new Promise((ok, no) => request({ host: "127.0.0.1", port, path: p, headers }, r => { let b = ""; r.on("data", d => { b += d; }).on("end", () => ok({ status: r.statusCode, body: b, type: r.headers["content-type"] })); }).on("error", no).end());
  try {
    assert.deepEqual(await ask("/film.html"), { status: 200, body: "<p>hi", type: "text/html" });
    assert.equal((await ask("/film.html", { range: "bytes=3-3" })).body, "h");
    assert.equal((await ask("/none.png")).status, 404);
    for (const p of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/..%5csecret.txt"]) assert.notEqual((await ask(p)).body, "no", p);
    assert.equal((await ask("/film.html", { host: "evil.example" })).status, 403);
    assert.equal((await ask("/%00")).status, 400); assert.equal((await ask("/film.html")).status, 200);
  } finally { await s.close(); }
});

// A page that has not started to play leaves its answer half read. On Windows that kept mix.wav open, and no new mix could replace it.
test("a player that is waiting does not hold the sound", async () => {
  put("wait/build/mix.wav", Buffer.alloc(6e6)); put("wait/new.wav", "new");
  const s = await serve(at("wait")), { request } = await import("node:http");
  try {
    const answer = await new Promise((ok, no) => request(s.url + "/build/mix.wav", ok).on("error", no).end());
    answer.pause(); await new Promise(r => setTimeout(r, 100));
    fs.renameSync(at("wait/new.wav"), at("wait/build/mix.wav"));
    answer.destroy();
  } finally { await s.close(); }
});

test("notes with a typing mistake are not written over", async () => {
  put("m/film.html", "<p>hi"); put("m/timeline.json", '{ "duration": 2 }'); const broken = put("m/notes.json", '[{ "t": 1, "text": "mine" ');
  const p = spawn(process.execPath, [path.join(SKILL, "scripts", "studio.mjs"), "preview", at("m"), "--no-mix"], { stdio: ["ignore", "pipe", "inherit"] });
  try {
    const url = await new Promise((ok, no) => { p.stdout.on("data", d => { const m = /http\S+/.exec(d); if (m) ok(m[0]); }); p.on("exit", () => no(new Error("the preview ended"))); });
    const send = () => fetch(url + "/__note", { method: "POST", headers: { "content-type": "application/json", origin: url }, body: JSON.stringify({ t: 1, x: .5, y: .5, text: "new" }) });
    const no = await send();
    assert.equal(no.status, 500); assert.match((await no.json()).error, /notes\.json is not valid/); assert.match(fs.readFileSync(broken, "utf8"), /mine/);
    assert.match((await (await fetch(url + "/__state")).json()).error, /notes\.json is not valid/);
    fs.writeFileSync(broken, '[{ "t": 1, "text": "mine" }]');
    assert.equal((await send()).status, 200); assert.deepEqual(readJson(broken).map(n => n.text), ["mine", "new"]);
  } finally { p.kill(); }
});

test("which parts of a take are kept", () => {
  const row = (keep, from, to, text = "") => ({ keep, from, to, text }), kept = (...rows) => keptFrames(rows, 10, 100);
  assert.deepEqual(kept(row(true, 0, 3), row(false, 3, 5), row(true, 5, 20)).ranges, [[0, 30], [50, 100]]);
  assert.deepEqual(kept(row(true, 0, 3), row(true, 3, 5), row(true, 5, 8)).ranges, [[0, 80]]);               // brought back
  assert.deepEqual(kept(row(true, 0, 9), { keep: false, from: 4, to: 5 }).ranges, [[0, 40], [50, 90]]);      // a cut of one's own
  assert.deepEqual(kept(row(true, 0, 4), row(true, 6, 9), { keep: false, from: 3, to: 7 }).ranges, [[0, 30], [70, 90]]);
  const wider = kept(row(true, 0, 4.5), row(false, 4, 6), row(true, 6, 9));                                  // the edge of a kept row was moved
  assert.deepEqual(wider, { ranges: [[0, 45], [60, 90]], both: [[40, 45]] });
});

test("options: values, flags, and a typo that is not swallowed", () => {
  const spec = { fps: 0, name: "", draft: false };
  assert.deepEqual(parse(["my-film", "--fps", "24", "--name=x=y", "--draft"], spec), { pos: ["my-film"], o: { fps: 24, name: "x=y", draft: true } });
  assert.throws(() => parse(["--fsp", "24"], spec), /unknown option --fsp/);
  assert.throws(() => parse(["--fps", "fast"], spec), /needs a number/);
});

test("doctor on a computer without the tools names what to run, and nothing it does not know", () => {
  const studio = (...args) => spawnSync(process.execPath, [path.join(SKILL, "scripts", "studio.mjs"), ...args], { encoding: "utf8", env: { ...process.env, VIDEO_STUDIO_HOME: at("empty home") } }), r = studio("doctor");
  assert.equal(r.status, 1, r.stderr);
  assert.doesNotMatch(r.stdout, /undefined|null|NaN/);
  for (const [name, option] of [["python tools", ""], ["other languages", " --whisper"], ["3D \\(Bob\\)", " --3d"], ["Cinetic", " --cinetic"]])
    assert.match(r.stdout, new RegExp(`^(MISSING|-) +${name} +node ".*studio\\.mjs" setup${option}$`, "m"));
  assert.match(studio("new", at("no film")).stderr, /run {2}node ".*studio\.mjs" setup$/m);              // in quotes: the path can hold a space
});

test("the size of the picture", () => {
  assert.deepEqual(frameSize(null), [1080, 1920]);
  assert.deepEqual(frameSize({ timeline: { size: [1080, 1080] } }, ""), [1080, 1080]);
  assert.deepEqual(frameSize({ timeline: null }, "1920x1080"), [1920, 1080]);
  assert.throws(() => frameSize(null, "1920*1080"), /looks like 1080x1920/);
});

test("the frame rate to work at", () => {
  for (const [average, nominal, want] of [[30, 30, 30], [29.97, 30000 / 1001, 30000 / 1001], [29.4, 30, 30], [23.976, 24000 / 1001, 24000 / 1001], [27.1, 600, 25], [59.2, 60, 60]])
    assert.ok(Math.abs(workingRate(average, nominal) - want) < .001, `${average} / ${nominal} -> ${workingRate(average, nominal)}`);
});
