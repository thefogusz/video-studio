// Turn page moments into a video file: a pool of browsers photographs frames, one ffmpeg encodes them in order.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, moving, openFilm, shoot } from "./browser.mjs";
import { fail } from "./home.mjs";

// A browser paints full-range sRGB; HD video is limited-range BT.709. The matrix must be converted AND the file
// tagged. ffmpeg's default does neither: greens and reds shift by up to 40 levels in a player.
const TAGS = "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv";
const INPUT = { png: "", jpeg: "in_color_matrix=bt601:in_range=pc:" };        // JPEG is BT.601 full range by definition
const colours = (format, pix) => `scale=${INPUT[format]}out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=${pix},${TAGS}`;

export function encoderArgs(file, { fps, crf = 16, preset = "medium", alpha = false, format = "png", crop }) {
  const ext = path.extname(file).toLowerCase(), convert = (format, pix) => (crop ? `crop=${crop.join(":")}:0:0,` : "") + colours(format, pix);
  if (ext === ".mov") return ["-vf", convert(format, alpha ? "yuva444p10le" : "yuv422p10le"), "-c:v", "prores_ks", "-profile:v", alpha ? "4444" : "hq", "-vendor", "apl0"];
  if (ext === ".webm") return ["-vf", convert(format, alpha ? "yuva420p" : "yuv420p"), "-c:v", "libvpx-vp9", "-crf", String(crf + 8), "-b:v", "0", "-row-mt", "1", "-cpu-used", "2"];
  if (alpha) fail(`${ext} has no transparency: use .mov (ProRes 4444) or .webm (VP9)`);
  if (ext !== ".mp4") fail(`cannot render to "${ext}": use .mp4, .mov or .webm`);
  // A key frame at least every 2 s, closed GOPs: "render --into" can then replace a few seconds without touching the rest.
  // Six threads: left to itself x264 takes 24 on 16 cores and 1.3 GB instead of 0.65, to be 0.3 s faster in 2, and the
  // browsers are slower than that anyway. A fixed number also gives the same file on every computer.
  return ["-vf", convert(format, "yuv420p"), "-c:v", "libx264", "-crf", String(crf), "-preset", preset, "-threads", "6", "-g", String(Math.round(fps * 2)), "-flags", "+cgop", "-movflags", "+faststart"];
}

// Many browsers are not faster: the encoder needs the other cores. On 16 free threads one took 60 ms a frame, two 23, four 17.
// Each one also needs up to half a gigabyte and the encoder 0.7; the rest of the computer keeps 1.5 GB. Without that
// room Windows starts to swap, and then everything on the computer stands still, not only the render.
// A Mac counts its file cache as used and always seems full: there, half of its memory has to be a good enough guess.
const room = () => process.platform === "darwin" ? os.totalmem() / 2 : os.freemem();
export const defaultWorkers = () => Math.max(1, Math.min(4, os.availableParallelism() >> 2, Math.floor((room() - 2.2e9) / 5e8)));

async function limit(promise, ms, what) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`${what} took longer than ${ms / 1000} s`)), ms); })]); }
  finally { clearTimeout(timer); }
}

// Average several moments of one frame into one picture: real motion blur.
function average(shots, format) {
  return new Promise((ok, no) => {
    const n = shots.length, png = format === "png";
    const ff = spawn("ffmpeg", ["-v", "error", "-f", "image2pipe", "-c:v", png ? "png" : "mjpeg", "-i", "-", "-vf", `tmix=frames=${n},select='eq(n\\,${n - 1})'`, "-frames:v", "1",
      ...(png ? ["-c:v", "png", "-compression_level", "1", "-pix_fmt", "rgba"] : ["-c:v", "mjpeg", "-q:v", "1", "-pix_fmt", "yuvj420p"]), "-f", "image2pipe", "-"], { windowsHide: true });
    const out = []; let err = "";
    ff.stdout.on("data", d => out.push(d)); ff.stderr.on("data", d => { err += d; });
    ff.on("error", no); ff.stdin.on("error", () => { });
    ff.on("close", code => code === 0 && out.length ? ok(Buffer.concat(out)) : no(new Error(`motion blur failed: ${err.trim()}`)));
    ff.stdin.end(Buffer.concat(shots));
  });
}

// The moments that become the frame at t: one, or for motion blur several across the open shutter (0.5 = half the frame,
// film-like). samples null: only where the page asks for it (window.BLUR = [[from, to, samples], ...]).
export function instants(t, fps, { samples, shutter }, asked) {
  const n = samples ?? Math.max(1, ...asked.filter(([a, b]) => t >= a && t <= b).map(r => r[2]));
  return Array.from({ length: n }, (_, k) => t + shutter * k / n / fps);
}

// Render frames [first, last) of the page to file. Frame n shows the time n / fps. blur: { samples, shutter }, as above
export async function renderFrames(url, file, o) {
  const { fps, first, last, width, height, scale = 1, workers = defaultWorkers(), format = "png", alpha = false, gpu = false, blur = { samples: null, shutter: .5 }, onProgress } = o;
  const total = last - first, pool = Math.min(workers, total);
  if (alpha && format !== "png") fail("transparent output needs --format png");
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const ff = spawn("ffmpeg", ["-y", "-v", "error", "-threads", "4", "-f", "image2pipe", "-framerate", String(fps), "-c:v", format === "png" ? "png" : "mjpeg", "-i", "-",
    ...encoderArgs(file, { ...o, format, alpha }), "-r", String(fps), file], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
  let ffErr = "", ended = false;
  ff.stderr.on("data", d => { ffErr += d; });
  const ffDone = new Promise((ok, no) => {
    ff.on("error", e => no(e.code === "ENOENT" ? new Error("ffmpeg is not on PATH") : e));
    ff.on("close", code => code === 0 ? ok() : no(new Error(`ffmpeg failed: ${ffErr.trim() || "exit " + code}`)));
  });
  ffDone.catch(() => { });
  ff.stdin.on("error", () => { });                                              // the real reason is in ffErr

  const ready = new Map(), waiting = [], films = new Set(), problems = new Set();
  let next = 0, written = 0, flushing = false, stop = false;
  const wake = () => { while (waiting.length) waiting.pop()(); };
  async function flush() {                                                      // frames finish out of order; ffmpeg gets them in order
    if (flushing) return;
    flushing = true;
    while (ready.has(written) && !stop) {
      if (!ff.stdin.write(ready.get(written))) await Promise.race([once(ff.stdin, "drain"), ffDone]);
      ready.delete(written++);
      onProgress?.(written, total);
      wake();
    }
    flushing = false;
  }
  async function open() {
    const browser = await launch({ gpu, ownFrames: scale === 1 && !alpha });
    const film = { browser, ...await limit(openFilm(browser, url, { width, height, scale, alpha }), 120000, "opening the film") };
    films.add(film);
    return film;
  }
  const close = async film => { films.delete(film); film.problems.forEach(p => problems.add(p)); await film.browser.close(); };
  async function worker() {
    let film = await open();
    while (!stop) {
      const i = next++;
      if (i >= total) break;
      while (i - written > pool * 4 && !stop) await new Promise(r => waiting.push(r));     // do not pile up frames in memory
      const n = first + i, t = n / fps, take = async () => {
        const shots = [];
        for (const moment of instants(t, fps, blur, film.blur)) shots.push(await shoot(film, moment, { format }));
        return shots.length > 1 ? average(shots, format) : shots[0];
      };
      let shot;
      try { shot = await limit(take(), 120000, `frame ${n}`); }                     // seconds on a busy computer, never minutes
      catch (e) {                                                               // one retry in a fresh browser, then give up loudly
        if (stop) return;
        console.warn(`frame ${n} (${t.toFixed(2)} s): ${e.message.split("\n")[0]}; retrying in a new browser`);
        await close(film);
        film = await open();
        try { shot = await limit(take(), 240000, `frame ${n}`); }
        catch (again) { fail(`frame ${n} (${t.toFixed(2)} s) failed twice: ${again.message.split("\n")[0]}. ${(os.freemem() / 1e9).toFixed(1)} GB of memory is free: close other programs, or render with --workers 1`); }
      }
      ready.set(i, shot);
      await flush();
    }
    await close(film);
  }
  try {
    await Promise.race([Promise.all(Array.from({ length: pool }, worker)), ffDone.then(() => { if (!ended) throw new Error("ffmpeg stopped early"); })]);
    ended = true;
    ff.stdin.end();
    await ffDone;
  } catch (e) {
    stop = true; ended = true; wake(); ff.kill();
    await Promise.all([...films].map(close));
    await new Promise(r => { if (ff.exitCode !== null || ff.signalCode) r(); else ff.once("close", r); setTimeout(r, 3000).unref(); });
    fs.rmSync(file, { force: true });
    throw e;
  }
  return { frames: total, by: `${pool} browser${pool > 1 ? "s" : ""}`, problems: [...problems] };
}

// How two PNG shots differ: the largest difference of a colour value (0 to 255), how many pixels differ, and where.
export function shotDifference(a, b, width) {
  const none = { most: 0, count: 0, box: null };
  if (a.equals(b)) return none;
  const [x, y] = [a, b].map(png => spawnSync("ffmpeg", ["-v", "error", "-f", "image2pipe", "-c:v", "png", "-i", "-", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { input: png, maxBuffer: 1 << 28, windowsHide: true }).stdout);
  let most = 0, count = 0, x0 = Infinity, y0 = Infinity, x1 = 0, y1 = 0;
  for (let i = 0; i < x.length; i += 3) {
    const d = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]));
    if (d <= 2) continue;
    const n = i / 3, px = n % width, py = (n - px) / width;
    most = Math.max(most, d); count++;
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  return count ? { most, count, box: [x0, y0, x1, y1] } : none;
}

// Where to look before a long run: twice in every shot, or sixteen times across the film.
export const moments = (film, shots = []) => shots.length > 1 && shots.length <= 12 ? shots.flatMap(s => [.35, .9].map(k => s.start + (s.end - s.start) * k)) : Array.from({ length: 16 }, (_, i) => film.duration * (i + .37) / 16);

// A frame must depend on its time only. Reach the same moments from two directions and compare: random numbers, clocks and
// "remember the last frame" code show up here, before they flicker in the render. Gives back what is wrong, in words.
export async function seekCheck(film, shots) {
  const step = 1 / 30, bad = [], order = moments(film, shots);
  const own = (await moving(film, order)).map(x => `${x}, which runs on its own clock and not the film's: move it in film.onFrame`);
  const forward = [];
  for (const t of order) { await shoot(film, Math.max(0, t - step)); forward.push(await shoot(film, t)); }
  for (let i = order.length - 1; i >= 0; i--) {
    const { most, count, box } = shotDifference(forward[i], await shoot(film, order[i]), film.width);
    // A few pixels of an edge that differ a little are the browser's rounding, and nobody sees them.
    if (count > 40 || most > 24) bad.unshift(`the frame at ${order[i].toFixed(2)} s changes with the order of seeking: ${count} pixels between (${box[0]}, ${box[1]}) and (${box[2]}, ${box[3]}), by up to ${most} of 255`);
  }
  const more = bad.length > 3 ? ` (and ${bad.length - 3} more of ${order.length} moments)` : "";
  return [...own, ...bad.slice(0, 3), ...(bad.length && !own.length ? [`something there uses a clock, a counter, unseeded random numbers or what the last frame left behind${more}`] : [])];
}
