import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fail, ffmpeg, probe, readJson } from "../lib/home.mjs";
import { newVersion } from "../lib/project.mjs";
import { even, sdr, videoInfo } from "../lib/video.mjs";
import { plain, readWords, spaced, wordsFile, wordsJson } from "../lib/words.mjs";
import { pyJson } from "./align.mjs";

export const help = `recut <video>                                tighten a talking-head take: pauses, fillers and repeated sentences out
  1. Without --render: reads the transcript and writes <name>.cuts.json, a list of kept and dropped parts with reasons.
     Read it and set "keep" where it is wrong, move the edges of a kept row, or add a row of your own to take something out:
     { "keep": false, "from": 12.4, "to": 15.1 }. The cuts it proposes fall only where the sound is quiet. --again makes
     the list anew.
  2. --render          joins the kept parts into <name>_cut_v001.mp4 (exact frames, no clicks, one loudness) and writes
                       the transcript of the new film, so "captions" works on it at once.
  --pause 0.5          shorter pauses stay (seconds)      --keep 0.2   what is left of a longer one
  --punch 1.08         every other part a little closer, so that the jumps look meant
  --crop 9:16 --center 0.5     a tall picture out of a wide one, 1080 wide. --center: where the person stands in it, 0 left, 1 right
  --xml --edl          the cut as a timeline for Premiere, Resolve or Final Cut instead of a finished file. It holds the
                       whole picture: --crop and --punch are for --render      --crf 17`;
export const options = { render: false, pause: .5, keep: .2, punch: 1, crop: "", center: .5, xml: false, edl: false, crf: 17, again: false };

const FILLERS = new Set("เอ่อ อ่า อ้า เออ เอ้อ อืม อือ um uh uhm umm erm er hmm mm ah".split(" "));
const bare = s => s.toLowerCase().replace(/[\s\p{P}]/gu, "");

export async function main({ pos: [video], o }) {
  if (!video) fail("name the video: studio recut talk.mp4");
  const info = videoInfo(video), base = path.join(path.dirname(video), path.parse(video).name), file = base + ".cuts.json";
  if (!info.picture || !info.sound) fail(`${video} has no ${info.picture ? "sound" : "picture"}`);
  info.seconds = Math.min(info.seconds, info.end);                              // sound that goes on after the last picture has nothing to stand under
  if (!(o.render || o.xml || o.edl)) return propose(video, info, file, o);
  if (!fs.existsSync(file)) fail(`no ${file}: run  studio recut "${video}"  first and read what it proposes`);
  const fps = info.fps || 30, last = Math.floor(info.seconds * fps + 1e-6), { ranges, both } = keptFrames(readJson(file).segments ?? [], fps, last);
  if (!ranges.length) fail("nothing is kept");
  if (both.length) console.warn(`marked as kept and as cut, so it stays: ${both.map(([a, b]) => `${(a / fps).toFixed(2)}-${(b / fps).toFixed(2)}`).join(", ")} s`);
  if (o.xml || o.edl) {
    if (o.crop || o.punch > 1) console.warn(`the timeline holds the whole ${info.width}x${info.height} picture: --crop and --punch are for --render. For a tall timeline make the take tall first ("Another shape" in references/footage.md)`);
    if (!info.steady) console.warn(`${path.basename(video)} has a wandering frame rate: editors drift on such files. Make a steady copy first: ffmpeg -i in.mp4 -vf fps=${+fps.toFixed(3)} -crf 14 -c:a copy steady.mp4`);
    if (o.xml) { fs.writeFileSync(base + "_cut.xml", toXml(video, info, fps, last, ranges)); console.log(base + "_cut.xml"); }
    if (o.edl) { if (ranges.length > 999) fail("an EDL holds 999 cuts at most: use --xml"); fs.writeFileSync(base + "_cut.edl", toEdl(video, fps, ranges)); console.log(base + "_cut.edl"); }
  }
  if (o.render) render(video, info, base, fps, ranges, o);
  else console.log(`${ranges.length} parts, ${(ranges.reduce((n, [a, b]) => n + b - a, 0) / fps).toFixed(2)} s from ${info.seconds.toFixed(2)} s`);
}

// The frames to keep, as [from, to). Kept rows that touch are one stretch. A cut within a stretch comes out of it, and so does
// one somebody wrote (it has no "text"). A proposed cut that only reaches into a stretch does not: there somebody has moved
// the edge of a kept row, and wants what is on that side ("both").
export function keptFrames(segments, fps, last) {
  const frames = keep => segments.filter(s => !!s.keep === keep).map(s => [Math.max(0, Math.round(s.from * fps)), Math.min(last, Math.round(s.to * fps)), s.text === undefined]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let ranges = [];
  for (const [a, b] of frames(true)) { const prev = ranges.at(-1); if (prev && a <= prev[1]) prev[1] = Math.max(prev[1], b); else ranges.push([a, b]); }
  const both = [], cuts = [];
  for (const [a, b, own] of frames(false)) for (const [p, q] of ranges) {
    if (own || (a >= p && b <= q)) cuts.push([a, b]); else if (Math.min(b, q) - Math.max(a, p) > 1) both.push([Math.max(a, p), Math.min(b, q)]);
  }
  for (const [a, b] of cuts) ranges = ranges.flatMap(([p, q]) => b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]]);
  return { ranges: ranges.filter(([a, b]) => b - a >= 2), both };
}

function propose(video, info, file, o) {
  if (fs.existsSync(file) && !o.again) fail(`${file} exists and may hold your decisions: --again makes a new proposal`);
  const w = readWords(video);
  if (!w) fail(`no transcript next to ${video}: run  studio transcribe "${video}"  first`);
  const words = w.lines.flatMap((l, line) => l.words.map(x => ({ text: plain(x), from: x[1], to: x[2], line, raw: x }))), cuts = [], notes = [];
  if (!words.length) fail("the transcript is empty");
  const fillers = words.filter(x => FILLERS.has(bare(x.text)));
  const found = pyJson("recut.py", { audio: path.resolve(video), pause: o.pause, gaps: [[0, words[0].from], [words.at(-1).to, info.seconds]], words: fillers.map(x => [x.from, x.to]) });
  const [head, tail] = found.gaps, start = Math.min(head?.[1] ?? words[0].from, words[0].from) - .12, end = Math.max(tail?.[0] ?? words.at(-1).to, words.at(-1).to) + .35;
  if (start > .2) cuts.push({ from: 0, to: start, why: "before the first word" });
  if (info.seconds - end > .2) cuts.push({ from: end, to: info.seconds, why: "after the last word" });
  // Every long silence is a pause, also one the transcript has inside a word. A word it heard in the silence was only spoken softly, and stays.
  for (let [from, to] of found.silences) {
    const cutPause = b => { if (b - from >= o.pause && b > words[0].from && from < words.at(-1).to) cuts.push({ from: from + o.keep / 2, to: b - o.keep / 2, why: `pause of ${(b - from).toFixed(1)} s` }); };
    for (const x of words) if (x.from > from - .05 && x.to < to + .05) { cutPause(x.from - .05); from = x.to + .05; }
    cutPause(to);
  }
  fillers.forEach((x, i) => { const [a, b] = found.words[i]; if (a !== null && b !== null && b > a) cuts.push({ from: a, to: b, why: `filler "${x.text}"` }); else notes.push([x, `"${x.text}" at ${x.from.toFixed(2)} runs into its neighbour: kept`]); });
  // Said again: a phrase, or a few, followed by words that begin the same way. The last take is the one that was meant.
  const phrases = [];
  words.forEach((x, i) => { if (i && x.from - words[i - 1].to < .25) phrases.at(-1).push(x); else phrases.push([x]); });
  const key = list => bare(list.flat().filter(x => !FILLERS.has(bare(x.text))).map(x => x.text).join(""));
  for (let i = 0; i < phrases.length; i++) for (let j = i + 1; j < Math.min(phrases.length, i + 5); j++) {
    const first = key(phrases.slice(i, j)), second = key(phrases.slice(j)).slice(0, first.length);
    if (first.length < 6 || second.length < first.length * .8 || alike(first, second) < (first.length < 12 ? .9 : .78)) continue;
    cuts.push({ from: phrases[i][0].from - .05, to: phrases[j][0].from - .12, why: `said again at ${phrases[j][0].from.toFixed(1)} s` });
    i = j - 1;
    break;
  }
  cuts.sort((a, b) => a.from - b.from);
  const merged = [];
  for (const c of cuts) { const prev = merged.at(-1); if (prev && c.from <= prev.to + .12) { prev.to = Math.max(prev.to, c.to); if (!prev.why.includes(c.why)) prev.why += ", " + c.why; } else merged.push({ ...c }); }
  const segments = [], round = x => +x.toFixed(3), say = (a, b) => { const some = words.filter(x => (x.from + x.to) / 2 >= a && (x.from + x.to) / 2 < b); return some.map((x, i) => (i && (x.line !== some[i - 1].line || spaced(some[i - 1].raw, x.raw)) ? " " : "") + x.text).join(""); };
  let at = 0;
  const part = (keep, a, b, why) => { if (b - a > .01) segments.push({ keep, from: round(a), to: round(b), ...(why && { why }), text: say(a, b) }); };
  for (const c of merged) { part(true, at, c.from); part(false, Math.max(at, c.from), c.to, c.why); at = c.to; }
  part(true, at, info.seconds);
  fs.writeFileSync(file, `{ "source": ${JSON.stringify(path.basename(video))},\n "segments": [\n${segments.map(s => "  " + JSON.stringify(s)).join(",\n")}\n ] }\n`);
  for (const s of segments) console.log(`${s.keep ? "keep" : " cut"}  ${s.from.toFixed(2).padStart(7)}-${s.to.toFixed(2).padEnd(7)} ${s.why ? `[${s.why}] ` : ""}${s.text}`);
  for (const [x, n] of notes) if (!merged.some(c => x.from > c.from - .05 && x.to < c.to + .05)) console.log("  ! " + n);
  if (w.unclear?.length) console.log(`  ! sound without a recognised word, listen before you cut there: ${w.unclear.map(([a, b]) => `${a}-${b}`).join(", ")} s`);
  const kept = segments.filter(s => s.keep).reduce((n, s) => n + s.to - s.from, 0);
  console.log(`${file}\n${info.seconds.toFixed(1)} s becomes ${kept.toFixed(1)} s. Correct "keep" where it is wrong, then  studio recut "${video}" --render`);
}

// Share of characters two strings have in common, in order (longest common subsequence)
function alike(a, b) {
  let row = new Uint16Array(b.length + 1);
  for (let i = 0; i < a.length; i++) { const next = new Uint16Array(b.length + 1); for (let j = 0; j < b.length; j++) next[j + 1] = a[i] === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]); row = next; }
  return row[b.length] / Math.max(a.length, b.length);
}

function render(video, info, base, fps, ranges, o) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_cut_")), wav = path.join(tmp, "cut.wav"), rate = fps % 1 ? `${Math.round(fps) * 1000}/1001` : String(fps), version = newVersion(base + "_cut.mp4"), out = version.at("film.mp4"), total = ranges.reduce((n, [a, b]) => n + b - a, 0);
  try {
    const sound = pyJson("recut.py", { audio: path.resolve(video), out: wav, fps, ranges });
    let W = info.width - info.width % 2, H = info.height - info.height % 2;
    const chain = [];
    if (o.crop) {
      const m = /^(\d+):(\d+)$/.exec(o.crop);
      if (!m) fail("--crop looks like 9:16");
      const want = m[1] / m[2], even = x => Math.floor(x / 2) * 2, [w, h] = W / H > want ? [even(H * want), even(H)] : [even(W), even(W / want)];
      [W, H] = want < 1 ? [1080, even(1080 / want + .5)] : [even(1080 * want + .5), 1080];              // the sizes the platforms ask for
      chain.push(`crop=${w}:${h}:'clip(iw*${o.center}-${w / 2},0,iw-${w})':(ih-${h})/2,scale=${W}:${H}:flags=lanczos,setsar=1`);
      if (W / w > 1.5) console.warn(`the ${o.crop} part of the picture is only ${w}x${h}: enlarged ${(W / w).toFixed(1)} times it looks soft`);
    }
    let n = 0, close = false;
    const near = [];                                                             // a part too short to settle keeps the size of the one before
    ranges.forEach(([a, b], i) => { if (i && b - a >= 1.5 * fps) close = !close; if (close) near.push(`between(on,${n},${n + b - a - 1})`); n += b - a; });
    if (o.punch > 1 && near.length) chain.push(`zoompan=z='if(${near.join("+")},${o.punch},1)':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)*0.35':d=1:s=${W}x${H}:fps=${rate}`);
    const graph = `${sdr(info)}${even(info)}fps=${rate}:start_time=0,select='${ranges.map(([a, b]) => `between(n,${a},${b - 1})`).join("+")}',setpts=N/(${rate})/TB,${chain.map(c => c + ",").join("")}scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv`;
    fs.writeFileSync(path.join(tmp, "graph.txt"), `[0:v:0]${graph}[v]`);          // a long list of cuts does not fit on a Windows command line
    const args = f => ["-y", "-v", "error", "-i", path.resolve(video), "-i", wav, ...f, "-map", "[v]", "-map", "1:a", "-r", rate, "-c:v", "libx264", "-crf", String(o.crf), "-preset", "medium", "-c:a", "aac", "-b:a", "256k", "-t", String(total / fps), "-movflags", "+faststart", out];
    let r = ffmpeg(args(["-/filter_complex", "graph.txt"]), { cwd: tmp });
    if (!r.ok && /Unrecognized option|Option not found|not found/i.test(r.err)) r = ffmpeg(args(["-filter_complex_script", "graph.txt"]), { cwd: tmp });       // ffmpeg 6 and older
    if (!r.ok) fail(`the cut could not be rendered: ${r.err.trim().split("\n").slice(-4).join("\n")}`);
    const frames = +probe(out, "stream=nb_read_packets", ["-count_packets", "-select_streams", "v:0"]).streams[0].nb_read_packets;
    if (frames !== total) fail(`the cut came out with ${frames} frames instead of ${total} and was thrown away`);
    const film = version.done("film.mp4");
    // the transcript of the new film
    const w = readWords(video);
    if (w) {
      const lines = [];
      let at = 0, before = 0;
      for (const [a, b] of ranges) {
        for (const l of w.lines) {
          const words = l.words.filter(x => { const mid = (x[1] + x[2]) / 2 * fps; return mid >= a && mid < b; }).map(x => [x[0], +Math.max(at / fps, x[1] - (a - at) / fps).toFixed(3), +Math.min((at + b - a) / fps, x[2] - (a - at) / fps).toFixed(3)]);
          if (!words.length) continue;
          const prev = lines.at(-1);                                             // a line goes on over a small cut, so that captions do not break there
          if (prev?.of === l && a - before < fps) { prev.words.push(...words); prev.end = words.at(-1)[2]; } else lines.push({ of: l, start: words[0][1], end: words.at(-1)[2], words });
        }
        at += b - a; before = b;
      }
      fs.writeFileSync(wordsFile(film), wordsJson({ lang: w.lang, seconds: +(total / fps).toFixed(3), lines }));
    }
    console.log(`${film}\n${W}x${H}, ${ranges.length} parts, ${(total / fps).toFixed(2)} s from ${info.seconds.toFixed(2)} s, sound ${sound.before} -> ${sound.loudness} LUFS`);
    const joins = [];
    for (const [a, b] of ranges.slice(0, -1)) joins.push((joins.at(-1) ?? 0) + (b - a) / fps);
    if (joins.length) console.log(`joins at ${joins.slice(0, 20).map(x => x.toFixed(2)).join("  ")}${joins.length > 20 ? " ..." : ""} s: look at a few with  studio stills "${film}" --around ${joins[0].toFixed(2)}`);
  } finally { version.drop(); fs.rmSync(tmp, { recursive: true, force: true }); }
}

const xml = s => String(s).replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`);

// Final Cut Pro 7 XML: Premiere, Resolve and Final Cut (through a converter) read it.
function toXml(video, info, fps, length, ranges) {
  const base = Math.round(fps), rate = `<rate><timebase>${base}</timebase><ntsc>${fps % 1 ? "TRUE" : "FALSE"}</ntsc></rate>`, name = xml(path.basename(video));
  const url = "file://localhost/" + path.resolve(video).replace(/\\/g, "/").replace(/^\//, "").split("/").map(encodeURIComponent).join("/");
  const shape = `<samplecharacteristics>${rate}<width>${info.width}</width><height>${info.height}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics>`;
  const source = `<file id="source"><name>${name}</name><pathurl>${xml(url)}</pathurl>${rate}<duration>${length}</duration><media><video>${shape}</video><audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>${info.channels}</channelcount></audio></media></file>`;
  const total = ranges.reduce((n, [a, b]) => n + b - a, 0), tracks = [["v", "video", 1], ["a", "audio", 1], ...(info.channels > 1 ? [["b", "audio", 2]] : [])];
  const items = (letter, kind, channel) => {
    let at = 0;
    return ranges.map(([a, b], i) => {
      const from = at; at += b - a;
      return `<clipitem id="${letter}${i + 1}"><name>${name}</name><enabled>TRUE</enabled><duration>${length}</duration>${rate}<start>${from}</start><end>${at}</end><in>${a}</in><out>${b}</out>${letter === "v" && !i ? source : '<file id="source"/>'}` +
        `${kind === "audio" ? `<sourcetrack><mediatype>audio</mediatype><trackindex>${channel}</trackindex></sourcetrack>` : ""}${tracks.map(([l, k, c]) => `<link><linkclipref>${l}${i + 1}</linkclipref><mediatype>${k}</mediatype><trackindex>${c}</trackindex><clipindex>${i + 1}</clipindex></link>`).join("")}</clipitem>`;
    }).join("\n");
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="5">\n<sequence id="cut"><name>${name} cut</name><duration>${total}</duration>${rate}<timecode>${rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>\n<media>\n<video><format>${shape}</format><track>\n${items("v", "video", 1)}\n</track></video>\n<audio><numOutputChannels>2</numOutputChannels>${tracks.slice(1).map(([l, k, c]) => `<track>\n${items(l, k, c)}\n</track>`).join("")}</audio>\n</media></sequence>\n</xmeml>\n`;
}

function toEdl(video, fps, ranges) {
  const base = Math.round(fps), p = x => String(x).padStart(2, "0"), tc = f => `${p(f / base / 3600 | 0)}:${p((f / base / 60 | 0) % 60)}:${p((f / base | 0) % 60)}:${p(f % base)}`;
  let at = 3600 * base;                                                         // programme time starts at 01:00:00:00, as editors expect
  return `TITLE: ${path.parse(video).name} cut\nFCM: NON-DROP FRAME\n\n${ranges.map(([a, b], i) => { const from = at; at += b - a; return `${String(i + 1).padStart(3, "0")}  AX       AA/V  C        ${tc(a)} ${tc(b)} ${tc(from)} ${tc(at)}\n* FROM CLIP NAME: ${path.basename(video)}`; }).join("\n")}\n`;
}
