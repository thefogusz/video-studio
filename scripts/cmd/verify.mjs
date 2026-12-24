import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { spoken, unbar } from "../../assets/film/lib/timeline.js";
import { fail, ffmpeg, probe, readJson } from "../lib/home.mjs";
import { audible, filmFile, filmOf, openProject, standIns } from "../lib/project.mjs";
import { endOf, videoInfo } from "../lib/video.mjs";
import { canHear, models, pyJson } from "./align.mjs";

export const help = `verify [project] [film.mp4]                   measure a finished file: picture, sound, timing, and is the voice understood
  Without a file it takes the newest one in out/. Any video can be checked: verify clip.mp4
  Picture: decodes clean, frame count and rate, colour tags, black or frozen stretches, single-frame flashes, first frame.
  Sound: loudness, true peak, drop-outs, same length as the picture, in step with the project's mix. Voice: each line is
  transcribed from the finished mix and compared with the script (needs "setup --thai" or "--whisper"; --no-listen skips it).
  --target -14   loudness to expect (LUFS)      Exit code 1 when something FAILs; warn is for you to look at.`;
export const options = { target: NaN, "no-listen": false };

export async function main({ pos, o }) {
  const files = pos.filter(p => /\.(mp4|mov|webm|mkv|m4v)$/i.test(p)), place = pos.find(p => !files.includes(p)) ?? (files.length ? filmOf(files[0]) : ".");
  const project = place ? openProject(place) : null, t = project?.timeline, out = project && path.join(project.dir, "out");
  const file = files[0] ? path.relative(process.cwd(), filmFile(project, files[0])) : (fs.existsSync(out) ? fs.readdirSync(out).filter(f => /^film.*\.(mp4|mov|webm)$/i.test(f)).map(f => path.join(out, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] : null);
  if (!file) fail(`no finished film in ${out}: render first`);
  const rows = [], say = (level, what, detail) => rows.push([level, what, detail]);
  const { seconds, rate, fps: ordinary, width, height } = videoInfo(file);
  const info = probe(file, "stream=index,codec_type,codec_name,pix_fmt,width,height,avg_frame_rate,color_space,color_transfer,color_primaries,color_range,sample_rate,channels,start_time,duration:stream_tags=DURATION:stream_disposition=attached_pic:format=size");
  const v = info.streams.find(s => s.codec_type === "video" && !s.disposition?.attached_pic), a = info.streams.find(s => s.codec_type === "audio");
  if (!v) fail(`${file} has no picture`);
  const fps = rate || ordinary, vertical = height > width;

  say("ok", "file", `${v.width}x${v.height}, ${+fps.toFixed(3)} fps, ${seconds.toFixed(2)} s, ${v.codec_name} ${v.pix_fmt}, ${(info.format.size / 1e6).toFixed(1)} MB (${(info.format.size * 8 / seconds / 1e6).toFixed(1)} Mbit/s)`);
  if (/\.mp4$/i.test(file) && v.pix_fmt !== "yuv420p") say("warn", "pixel format", `${v.pix_fmt}: many phones and browsers only play yuv420p`);
  if (v.width % 2 || v.height % 2) say("FAIL", "size", "both sides must be even");
  const tags = [v.color_space, v.color_transfer, v.color_primaries, v.color_range];
  if (/2084|b67/.test(v.color_transfer ?? "")) say("warn", "colour", `HDR (${v.color_transfer}): most apps show it washed out unless it is converted`);
  else say(tags[0] === "bt709" && tags[3] === "tv" ? "ok" : "warn", "colour", tags[0] === "bt709" && tags[3] === "tv" ? "BT.709, limited range, tagged" : `tags are ${tags.map(x => x ?? "none").join("/")}: players may shift the colours`);
  if (/\.(mp4|mov|m4v)$/i.test(file) && !startsFast(file)) say("warn", "start", "the index is at the end of the file, so it cannot play while loading: ffmpeg -i in.mp4 -c copy -movflags +faststart out.mp4");

  // Every frame's time
  const pts = probe(file, "packet=pts_time", ["-select_streams", "v:0"]).packets.map(p => +p.pts_time).filter(Number.isFinite).sort((x, y) => x - y), step = 1 / fps;
  const uneven = pts.filter((x, i) => i && Math.abs(x - pts[i - 1] - step) > step * .25).length;
  if (t && Math.abs(fps - t.fps) < .01) { const want = Math.round(t.duration * t.fps); say(pts.length === want ? "ok" : "FAIL", "frames", pts.length === want ? `${want}, as in the timeline` : `${pts.length}, the timeline has ${want}`); }
  if (uneven) say("warn", "timing", `${uneven} frames are not evenly spaced: motion may stutter`);

  const m = await measure(file, !!a, vertical), base = path.basename(file);
  say(m.errors.length ? "FAIL" : "ok", "decoding", m.errors.length ? `${m.errors.length} errors, first: ${m.errors[0]}` : "no errors");
  const list = (x, f) => x.slice(0, 6).map(f).join(", ") + (x.length > 6 ? ` and ${x.length - 6} more` : "");
  if (m.black.length) say("warn", "black", list(m.black, b => `${b[0].toFixed(2)}-${b[1].toFixed(2)} s`));
  if (m.frozen.length) say("warn", "standing still", list(m.frozen, b => `${b[0].toFixed(2)}-${b[1].toFixed(2)} s`));
  if (m.flashes.length) say("warn", "one-frame flash", list(m.flashes, n => `${(n / fps).toFixed(2)} s (frame ${n})`) + ": a frame unlike both its neighbours");
  if (m.flat) say("warn", "first frame", "it is one flat colour, and that is what a feed may show before the film plays");
  if (!m.black.length && !m.frozen.length && !m.flashes.length && !m.flat) say("ok", "picture", "no black, frozen or stray frames");

  const loud = t && audible(t).length;
  if (!a) say(loud ? "FAIL" : "warn", "sound", loud ? "the timeline has sound, the file has none" : "none");
  else {
    const target = Number.isNaN(o.target) ? t?.mix?.target ?? -14 : o.target, off = m.lufs - target;
    say(Math.abs(off) <= 1 ? "ok" : Math.abs(off) <= 2.5 || !project ? "warn" : "FAIL", "loudness", `${m.lufs} LUFS (aim ${target})`);
    say(m.peak <= -1 ? "ok" : m.peak <= 0 ? "warn" : "FAIL", "true peak", `${m.peak} dBTP${m.peak > -1 ? ": above -1 it can distort once an app encodes it again" : ""}`);
    const gap = Math.abs(endOf(file, a) - endOf(file, v)), late = Math.abs(a.start_time - v.start_time);
    say(gap <= .05 && late <= .03 ? "ok" : "warn", "same length", `sound and picture end ${(gap * 1000).toFixed(0)} ms apart, start ${(late * 1000).toFixed(0)} ms apart`);
    const mix = project && path.join(project.dir, "build", "mix.wav"), mixed = mix && fs.existsSync(mix);
    const planned = m.silences.length && mixed ? silences(ffmpeg(["-hide_banner", "-nostats", "-i", mix, "-af", QUIET, "-f", "null", "-"]).err) : [];
    const holes = m.silences.filter(([from, d]) => !planned.some(([p, n]) => from > p - .04 && from + d < p + n + .04)), show = s => `${s[0].toFixed(2)} s (${(s[1] * 1000).toFixed(0)} ms)`;
    if (holes.length) say("warn", "drop-outs", list(holes, show) + ": digital silence in the middle of sound");
    else if (m.silences.length) say("ok", "drop-outs", `none of its own; silent where the mix is: ${list(m.silences, show)}`);
    if (mixed) {
      const { late, alike } = lateness(file, mix), ms = Math.abs(late);
      if (alike < .6) say("warn", "in step", "this is not the sound of the project's latest mix, so its timing was not checked");
      else say(ms <= 10 ? "ok" : ms <= 40 ? "warn" : "FAIL", "in step", ms <= 10 ? `the sound is where the timeline puts it (${late} ms)` : `the sound is ${ms} ms too ${late > 0 ? "late" : "early"}`);
    }
    const lines = t?.lines.filter(l => l.file) ?? [];
    if (!t) say("-", "voice", "not compared: this file belongs to no project, so there is no script to compare it with");
    const stand = project && standIns(project.dir), robot = lines.filter(l => stand.has(l.id));
    if (robot.length) say("warn", "stand-in voice", `${robot.length === lines.length ? "every line is" : `${robot.map(l => l.id).join(", ")}:`} spoken by the computer: a draft until a real voice is in audio/voice/`);
    if (lines.length && !o["no-listen"]) {
      if (!canHear(t.lang)) say("-", "voice", "not checked: the speech recogniser is not installed");
      else {
        const src = readJson(project.timelineFile).voice.lines, heard = pyJson("align.py", { ...models(t.lang), listen: path.resolve(file), lines: lines.map(l => ({ id: l.id, from: l.start, to: l.end, text: unbar(src.find(x => x.id === l.id).text) })) });
        const all = Object.values(heard).reduce((n, h) => n + h.match, 0) / lines.length, poor = lines.filter(l => heard[l.id].match < .75);
        say(poor.some(l => heard[l.id].match < .35) ? "FAIL" : poor.length ? "warn" : "ok", "voice", `${(all * 100).toFixed(0)}% of the script is understood in the finished mix`);
        for (const l of poor) say("", "", `${l.id}: script "${spoken(src.find(x => x.id === l.id).text)}", heard "${heard[l.id].heard}"`);
      }
    }
  }
  console.log(base);
  for (const [level, what, detail] of rows) console.log(`  ${level.padEnd(5)} ${what.padEnd(16)} ${detail}`);
  console.log(`Numbers do not see everything: look at  stills "${path.relative(process.cwd(), file) || file}"  and watch it once.`);
  return !rows.some(r => r[0] === "FAIL");
}

const QUIET = "silencedetect=n=-80dB:d=0.02", silences = log => [...log.matchAll(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)].map(m => [m[1] - m[2], +m[2]]);

// One pass over the file: black and frozen stretches, a tiny grey copy of every frame for flashes, loudness, silences.
function measure(file, sound, vertical) {
  const w = vertical ? 36 : 64, h = vertical ? 64 : 36, size = w * h;
  return new Promise((ok, no) => {
    const ff = spawn("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:v:0", "-vf", `blackdetect=d=0.1:pix_th=0.04:pic_th=0.998,freezedetect=n=-60dB:d=1,scale=${w}:${h}:flags=area,format=gray`, "-fps_mode", "passthrough", "-f", "rawvideo", "-",
      ...(sound ? ["-map", "0:a:0", "-af", `${QUIET},ebur128=peak=true:framelog=quiet`, "-f", "null", process.platform === "win32" ? "NUL" : "/dev/null"] : [])], { windowsHide: true });
    let err = "", rest = Buffer.alloc(0), n = 0, a = null, b = null, flat = false;
    const flashes = [], change = (x, y) => { let d = 0; for (let i = 0; i < size; i++) d += Math.abs(x[i] - y[i]); return d / size; };
    ff.stderr.on("data", d => { err += d; });
    ff.stdout.on("data", d => {
      rest = Buffer.concat([rest, d]);
      while (rest.length >= size) {
        const c = rest.subarray(0, size); rest = rest.subarray(size);
        if (!n) { let lo = 255, hi = 0; for (const x of c) { lo = Math.min(lo, x); hi = Math.max(hi, x); } flat = hi - lo < 6; }
        if (a && change(a, b) > 12 && change(b, c) > 12 && change(a, c) < Math.min(change(a, b), change(b, c)) * .35) flashes.push(n - 1);
        a = b; b = Buffer.from(c); n++;
      }
    });
    ff.on("error", e => no(e.code === "ENOENT" ? new Error("ffmpeg is not on PATH") : e));
    ff.on("close", code => {
      const pairs = (s, e) => { const from = [...err.matchAll(s)].map(m => +m[1]), to = [...err.matchAll(e)].map(m => +m[1]); return from.map((x, i) => [x, to[i] ?? Infinity]); };
      const length = +(/Duration: (\d+):(\d+):([\d.]+)/.exec(err)?.slice(1).reduce((n, x) => n * 60 + +x, 0) ?? 0), end = x => x.map(([p, q]) => [p, Math.min(q, length)]);
      ok({ black: [...err.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(m => [+m[1], +m[2]]), frozen: end(pairs(/freeze_start: ([\d.]+)/g, /freeze_end: ([\d.]+)/g)), flashes, flat,
        lufs: +(/Integrated loudness:\s+I:\s+(-?[\d.]+)/.exec(err)?.[1] ?? NaN), peak: +(/True peak:\s+Peak:\s+(-?[\d.]+|-inf)/.exec(err)?.[1] ?? NaN),
        silences: silences(err).filter(([from, d]) => from > .3 && from + d < length - .3 && d < 1),
        errors: err.split(/\r?\n/).filter(l => /^\[(h264|hevc|aac|vp9|prores|opus|mov|matroska|in#)[^\]]*\].*(error|invalid|corrupt|missing|concealing)/i.test(l) || /^Error/.test(l)).concat(code ? [`ffmpeg stopped with code ${code}`] : []) });
    });
  });
}

// How many milliseconds the file's sound comes after the same sound in the mix, and how alike the two are (1: the same).
function lateness(file, mix) {
  const level = f => {                                                          // loudness of every millisecond
    const { stdout: raw } = spawnSync("ffmpeg", ["-v", "error", "-i", f, "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-t", "120", "-f", "s16le", "-"], { maxBuffer: 1 << 28, windowsHide: true });
    const x = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1), out = new Float64Array(x.length >> 3);
    for (let i = 0; i < out.length; i++) { let n = 0; for (let k = 0; k < 8; k++) n += Math.abs(x[i * 8 + k]); out[i] = n; }
    const mean = out.reduce((n, v) => n + v, 0) / (out.length || 1);
    return out.map(v => v - mean);
  };
  const a = level(mix), b = level(file), n = Math.min(a.length, b.length), power = x => Math.sqrt(x.subarray(0, n).reduce((s, v) => s + v * v, 0));
  let late = 0, best = -Infinity;
  for (let d = -1000; d <= 1000; d++) { let s = 0; for (let i = Math.max(0, -d), to = Math.min(n, n - d); i < to; i++) s += a[i] * b[i + d]; if (s > best) { best = s; late = d; } }
  return { late, alike: best / (power(a) * power(b) || 1) };
}

// In a fast-starting MP4 the index (moov) comes before the data (mdat).
function startsFast(file) {
  const fd = fs.openSync(file, "r"), head = Buffer.alloc(16), { size } = fs.fstatSync(fd);
  try {
    for (let at = 0; at < size;) {
      fs.readSync(fd, head, 0, 16, at);
      const kind = head.toString("latin1", 4, 8);
      if (kind === "moov") return true;
      if (kind === "mdat") return false;
      const n = head.readUInt32BE(0);
      at += n === 1 ? Number(head.readBigUInt64BE(8)) : n || size;
    }
    return true;
  } finally { fs.closeSync(fd); }
}
