// The mixer, the music and the Thai reader. Skipped where "studio setup" has not been run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { SKILL, venvPython } from "../scripts/lib/home.mjs";

const py = venvPython(), skip = !py && "the Python tools are not installed", env = { ...process.env, PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1" };
const run = (...args) => spawnSync(process.execPath, [path.join(SKILL, "scripts", "studio.mjs"), ...args], { encoding: "utf8", env });

test("meters, limiter, music, Thai", { skip }, () => {
  const r = spawnSync(py, [path.join(import.meta.dirname, "sound_checks.py")], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

// 16 bit stereo, 48 kHz
function wav(file, seconds, at) {
  const n = Math.round(seconds * 48000), b = Buffer.alloc(44 + n * 4);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(192000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (const c of [0, 2]) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, at(i / 48000))) * 32767), 44 + i * 4 + c);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, b);
}

test("subtitles that did not come from here are not written over", { skip: spawnSync("ffprobe", ["-version"]).error && "ffmpeg is not installed" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio_srt_")), talk = path.join(dir, "talk.wav"), srt = path.join(dir, "talk.srt");
  try {
    wav(talk, 3, t => .1 * Math.sin(t * 3000));
    fs.writeFileSync(path.join(dir, "talk.words.json"), JSON.stringify({ lang: "en", seconds: 3, lines: [{ start: .2, end: 2, words: [["Hello", .2, .6], ["there.", .7, 2]] }] }));
    fs.writeFileSync(srt, "my own"); assert.equal(run("captions", talk).status, 1); assert.equal(fs.readFileSync(srt, "utf8"), "my own");
    fs.rmSync(srt); for (let i = 0; i < 2; i++) assert.equal(run("captions", talk).status, 0);
    fs.appendFileSync(srt, "a correction"); assert.equal(run("captions", talk).status, 1); assert.equal(run("captions", talk, "--again").status, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a mix puts every sound on its moment", { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio_mix_"));
  try {
    wav(path.join(dir, "audio/sfx/click.wav"), .5, t => t > .2 && t < .23 ? .5 * Math.sin(t * 6283 * 2) : 0);                 // 0.2 s of nothing first
    wav(path.join(dir, "audio/sfx/whoosh.wav"), 1, t => .4 * Math.sin(t * 6283 * .4 + 40 * Math.sin(t * 997)) * Math.exp(-(((t - .6) / .12) ** 2)));
    fs.writeFileSync(path.join(dir, "timeline.json"), JSON.stringify({ duration: 4, marks: { hit: 1 }, sfx: [{ id: "click", at: "hit" }, { id: "whoosh", at: "hit + 1.5", align: "peak" }] }));
    const r = run("mix", dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const info = JSON.parse(fs.readFileSync(path.join(dir, "build/mix.json"), "utf8"));
    assert.ok(Math.abs(info.loudness + 14) < .5 || info.true_peak > -1.8, `${info.loudness} LUFS, ${info.true_peak} dBTP`);
    assert.ok(info.true_peak <= -1.4);
    const raw = fs.readFileSync(path.join(dir, "build/mix.wav")), at = raw.indexOf("data") + 8, bytes = raw.readUInt16LE(34) / 8, frames = (raw.length - at) / bytes / 2;
    assert.equal(Math.round(frames), 4 * 48000);
    const level = i => { const p = at + i * bytes * 2; return Math.abs(bytes === 3 ? raw.readIntLE(p, 3) / 8388608 : bytes === 2 ? raw.readInt16LE(p) / 32768 : raw.readFloatLE(p)); };
    let first = 0; while (level(first) < .02) first++;
    assert.ok(Math.abs(first / 48000 - 1) < .006, `the click is heard at ${(first / 48000).toFixed(4)} s`);
    let sum = 0, weight = 0; for (let i = 2 * 48000; i < 3 * 48000; i++) { const e = level(i) ** 2; sum += e * i; weight += e; }
    assert.ok(Math.abs(sum / weight / 48000 - 2.5) < .03, `the middle of the whoosh is at ${(sum / weight / 48000).toFixed(3)} s`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a mix says what cannot be heard", { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio_mix_")), film = t => fs.writeFileSync(path.join(dir, "timeline.json"), JSON.stringify(t));
  try {
    for (const [name, seconds] of [["voice/a", 2], ["voice/b", 2], ["sfx/click", .3]]) wav(path.join(dir, "audio", name + ".wav"), seconds, t => .3 * Math.sin(t * 2000) * (Math.sin(t * 20) > -.5));
    wav(path.join(dir, "audio/music/song.wav"), 12, t => (t < 6 ? .5 : .05) * Math.sin(t * 1400));                                   // loud first, quiet where it is used
    film({ duration: 5, voice: { lines: [{ id: "a", at: 0, text: "one" }, { id: "b", at: 4, text: "two" }] }, sfx: [{ id: "click", at: -2 }],
      music: { file: "audio/music/song.wav", skip: 6 }, beds: [{ file: "audio/music/song.wav", skip: 30, at: 0 }] });
    const r = run("mix", dir), said = r.stdout + r.stderr;
    assert.match(said, /line "b" ends 1\.0 s after the film/); assert.match(said, /effect "click" is not heard/); assert.match(said, /"skip" leaves nothing/); assert.doesNotMatch(said, /Traceback/);
    const info = JSON.parse(fs.readFileSync(path.join(dir, "build/mix.json"), "utf8")), music = info.placed.find(p => p.track === "music");
    assert.equal(info.seconds, 5); assert.ok(music.gain > -4, `the music is set by the part that is heard: ${music.gain} dB`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
