import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, openFilm, reportProblems, serveProject } from "../lib/browser.mjs";
import { CARD, direct } from "../lib/direct.mjs";
import { defaultWorkers, renderFrames, seekCheck } from "../lib/encode.mjs";
import { fail, ffmpeg, probe } from "../lib/home.mjs";
import { audible, filmFile, frameSize, newVersion, openProject, readTime, warnTimeline } from "../lib/project.mjs";

export const help = `render [project | page.html] [film.mp4]         picture + sound to a finished file
  Without a name: out/film.mp4 in the project; a plain name goes there too. The name gets a version (film_v001.mp4,
  film_v002.mp4 ...); nothing is overwritten.
  --from T --to T      part of the film. T is seconds or a timeline time: s2, hook.end, "hook:เงา + 0.2"
  --into film_v001.mp4   the earlier render to repair: only --from/--to is drawn again, every other frame is copied, and
                       the result is the next version (the part grows to the nearest key frames, at most 2 s a side)
  --draft              half size, fast encode: for checking motion
  --blur auto|0|N      motion blur: where the film asks for it (default), nowhere, or N moments in every frame; --shutter 0.5
  --alpha              no background (that of #stage is left out), to .mov (ProRes 4444) or .webm
  --size 1080x1920 --fps 30 --scale 2 (4K from the same page)
  --gpu                draw and encode on the graphics card: one browser is then faster than four without it. A few moments
                       are compared with photographs first; where they differ, or without such a card, it says why and
                       photographs every frame
  --format png|jpeg    photographs, also with --gpu; jpeg is about twice as fast for photo or grain-heavy frames
  --crf 16 --preset medium --workers N (the last two only for photographs) --no-audio --audio FILE --lax`;

export const options = { from: "", to: "", into: "", draft: false, blur: "auto", shutter: .5, alpha: false, size: "", fps: 0, scale: 1, format: "",
  crf: 16, preset: "medium", workers: 0, gpu: false, "no-audio": false, audio: "", lax: false };

const time = (project, expr, fallback) => expr === "" ? fallback : readTime(project, expr);

export async function main({ pos: [target = ".", out], o }) {
  const project = openProject(target), t = project.timeline;
  warnTimeline(t);
  const fps = o.fps || t?.fps || 30, [width, height] = frameSize(project, o.size);
  if (t && fps !== t.fps) console.warn(`rendering at ${fps} fps; the timeline is snapped to ${t.fps}`);
  if (o.draft) { o.scale = o.scale === 1 ? .5 : o.scale; o.crf = Math.max(o.crf, 24); o.preset = "veryfast"; }
  const size = [width, height].map(x => o.draft ? Math.floor(x * o.scale / 2) * 2 : x * o.scale);        // half of 1350 is 675: a draft may lose a row
  if (size.some(x => x % 2)) fail(`the output would be ${size.join("x")}: both sides must be even`);
  if (o.audio && !fs.existsSync(o.audio)) fail(`no such audio file: ${path.resolve(o.audio)}`);
  // A plain name, or one in out/, belongs to the project, wherever the command was started.
  const place = f => path.isAbsolute(f) || !/^(out[\\/])?[^\\/]+$/.test(f) ? path.resolve(f) : path.join(project.dir, "out", path.basename(f));
  const base = o.into ? (fs.existsSync(place(o.into)) ? place(o.into) : filmFile(project, o.into)) : null;
  const wanted = out ? place(out) : base ? base.replace(/(_v\d+)?(\.\w+)$/, "$2") : path.join(project.dir, "out", (o.draft ? "draft" : "film") + (o.alpha ? ".mov" : ".mp4"));
  const settings = { width, height, size, crop: size[0] === width * o.scale && size[1] === height * o.scale ? null : size, scale: o.scale, fps, format: o.format === "jpg" ? "jpeg" : o.format || "png", alpha: o.alpha, gpu: o.gpu, crf: o.crf, preset: o.preset,
    workers: o.workers || defaultWorkers(), blur: { samples: o.blur === "auto" ? null : Math.max(1, +o.blur), shutter: o.shutter } };
  if (Number.isNaN(settings.blur.samples)) fail("--blur is auto, 0 or a number of moments per frame");
  if (!["png", "jpeg"].includes(settings.format)) fail("--format is png or jpeg");
  let shown = Date.now();
  settings.onProgress = (n, all) => { if (Date.now() - shown > 15000) { shown = Date.now(); console.log(`frame ${n}/${all}`); } };

  // Whoever encoded the earlier film encodes the new part: frames of two encoders do not go into one file.
  const card = base ? encoder(base) === CARD : o.gpu && !o.alpha && !o.format && path.extname(wanted) === ".mp4";
  if (base && o.gpu && !card) console.warn(`${path.basename(base)} was not encoded by the graphics card, so the new part is not either`);
  const instead = e => {
    const why = e.message.split("\n")[0];
    if (base) fail(`${path.basename(base)} was encoded by the graphics card, and the new part cannot be: ${why}. Render the whole film again`);
    console.warn(`--gpu: ${why}, so the frames are photographed instead`);
  };
  const t0 = Date.now(), version = newVersion(wanted), { file } = version, part = version.at("film" + path.extname(file));
  let server, browser, quick;
  try {
    server = await serveProject(project);
    // Look before the long run: does the page load clean, how long is it, does every frame depend on time only?
    browser = await launch({ gpu: o.gpu || card, ownFrames: !o.alpha, free: card });
    const open = scale => openFilm(browser, server.url, { width, height, scale, alpha: o.alpha });
    let film = await open(card ? o.scale : 1);
    const { duration } = film;
    if (!(duration > 0)) fail(`window.DURATION is ${duration}`);
    if (t && Math.abs(duration - t.duration) > 1.5 / fps) console.warn(`the page says ${duration} s, timeline.json says ${t.duration} s: rendering the page's length`);
    if (card) try { quick = await direct(film, t?.shots, settings); } catch (e) { instead(e); await film.page.context().close(); film = await open(1); }
    reportProblems([...film.problems, ...(quick ? [] : await seekCheck(film, t?.shots))], { strict: !o.lax });
    if (!quick) await browser.close();
    const draw = async (file, range) => {
      if (quick) try { return await quick.render(file, range); } catch (e) { instead(e); quick = null; await browser.close(); }
      return renderFrames(server.url, file, { ...settings, ...range });
    };

    const N = Math.round(duration * fps);
    let first = Math.round(time(project, o.from, 0) * fps), last = Math.min(N, Math.round(time(project, o.to, duration) * fps));
    if (!(last > first)) fail(`nothing to render between frame ${first} and ${last}`);

    const whole = first === 0 && last === N;
    // A preview may mix again while the pictures are drawn: this film gets a copy of the sound that belongs to them.
    const sound = o["no-audio"] || o.alpha ? null : o.audio ? path.resolve(o.audio) : t && audible(t).length ? await mixFor(project, version.at("sound.wav")) : null;
    let made;
    if (base) made = await splice(draw, base, part, first, last, N, settings, sound);
    else {
      const picture = sound ? version.at("picture" + path.extname(file)) : part;
      made = await draw(picture, { first, last });
      if (sound) mux(picture, sound, part, first / fps, (last - first) / fps);
    }
    if (made.problems.length) reportProblems(made.problems, { strict: false });
    check(part, base ? N : last - first, settings);
    version.done(path.basename(part));
    const s = (Date.now() - t0) / 1000;
    console.log(`${file}\n${made.frames} frames in ${s.toFixed(1)} s (${(s / made.frames * 1000).toFixed(0)} ms each, ${made.by})${sound ? ", with sound" : ", no sound"}${whole || base ? "" : `, part ${(first / fps).toFixed(2)}-${(last / fps).toFixed(2)} s`}`);
    return file;
  } finally { await browser?.close(); await server?.close(); version.drop(); }
}

const encoder = file => probe(file, "stream_tags=encoder", ["-select_streams", "v:0"]).streams[0]?.tags?.encoder;

async function mixFor(project, into) {
  const { mixProject } = await import("./mix.mjs");
  return mixProject(project, { into });
}

// Copy the picture, encode the sound, cut both to exactly the same length.
function mux(picture, audio, file, start, seconds) {
  const webm = file.endsWith(".webm");
  const r = ffmpeg(["-y", "-v", "error", "-i", picture, "-ss", String(start), "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", `apad=whole_dur=${seconds}`,
    ...(webm ? ["-c:a", "libopus", "-b:a", "160k"] : ["-c:a", "aac", "-b:a", "256k"]), "-ar", "48000", "-t", String(seconds), "-movflags", "+faststart", file]);
  if (!r.ok) fail(`could not add the sound: ${r.err.trim()}`);
}

function check(file, frames, { size: [width, height], fps }) {
  const s = probe(file, "stream=width,height,nb_read_packets,color_space,avg_frame_rate", ["-count_packets", "-select_streams", "v:0"]).streams[0];
  const wrong = [];
  if (+s.nb_read_packets !== frames) wrong.push(`${s.nb_read_packets} frames instead of ${frames}`);
  if (s.width !== width || s.height !== height) wrong.push(`size ${s.width}x${s.height}`);
  if (s.color_space !== "bt709") wrong.push(`colour matrix is ${s.color_space ?? "not tagged"}`);
  const [num, den] = s.avg_frame_rate.split("/").map(Number);
  if (Math.abs(num / den - fps) > .01) wrong.push(`${s.avg_frame_rate} fps`);
  if (wrong.length) fail(`the film came out wrong and was thrown away: ${wrong.join(", ")}`);
}

// Replace frames [first, last) of an earlier render. The range grows to the surrounding key frames, those groups are
// rendered again, and every other packet is copied, so untouched seconds lose no quality.
async function splice(draw, base, file, first, last, N, settings, audio) {
  const info = probe(base, "stream=width,height,avg_frame_rate,extradata_hash:packet=flags", ["-select_streams", "v:0", "-show_data_hash", "md5"]);
  const { width, height, extradata_hash } = info.streams[0], packets = info.packets;
  if (packets.length !== N) fail(`${base} has ${packets.length} frames, the film now has ${N}: its timing changed, so render it whole`);
  if (width !== settings.size[0] || height !== settings.size[1]) fail(`${base} is ${width}x${height}: render whole at the new size`);
  const keys = packets.flatMap((p, i) => p.flags.startsWith("K") ? [i] : []);
  const a = Math.max(...keys.filter(k => k <= first)), b = Math.min(...keys.filter(k => k >= last), N);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_splice_")), at = f => path.join(tmp, f);
  try {
    const cuts = [a, b].filter(k => k > 0 && k < N);
    let parts = [];
    if (cuts.length) {
      const r = ffmpeg(["-v", "error", "-i", base, "-map", "0:v", "-c", "copy", "-f", "segment", "-segment_frames", cuts.join(","), "-reset_timestamps", "1", at("old%d.mp4")]);
      if (!r.ok) fail(`could not split ${base}: ${r.err.trim()}`);
      parts = [a > 0 && at("old0.mp4"), at("new.mp4"), b < N && at(`old${cuts.length}.mp4`)].filter(Boolean);
    } else parts = [at("new.mp4")];
    const made = await draw(at("new.mp4"), { first: a, last: b });
    if (probe(at("new.mp4"), "stream=extradata_hash", ["-select_streams", "v:0", "-show_data_hash", "md5"]).streams[0].extradata_hash !== extradata_hash)
      fail(`${base} was encoded with other settings, so its frames cannot be joined with new ones: render whole`);
    fs.writeFileSync(at("list.txt"), parts.map(p => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
    const joined = at("joined.mp4");
    let r = ffmpeg(["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", at("list.txt"), "-c", "copy", "-movflags", "+faststart", joined]);
    if (!r.ok) fail(`could not join the parts: ${r.err.trim()}`);
    if (audio) mux(joined, audio, file, 0, N / settings.fps);
    else {
      r = ffmpeg(["-y", "-v", "error", "-i", joined, "-i", base, "-map", "0:v", "-map", "1:a?", "-c", "copy", "-movflags", "+faststart", file]);
      if (!r.ok) fail(`could not write ${file}: ${r.err.trim()}`);
    }
    return made;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
