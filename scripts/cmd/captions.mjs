import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeCues, toAss, toSrt, toVtt } from "../lib/captions.mjs";
import { fail, ffmpeg } from "../lib/home.mjs";
import { newVersion } from "../lib/project.mjs";
import { even, sdr, videoInfo } from "../lib/video.mjs";
import { asTimeline, readWords } from "../lib/words.mjs";

export const help = `captions <video>                             captions for footage: .srt, .vtt, or burned into the picture
  Reads <name>.words.json ("transcribe" makes it) and prints every cue. Read them first: correct the words in that file,
  and put a bar in front of a word that should start a new cue, "|word". Then add --burn.
  --burn               also writes <name>_sub_v001.mp4 with the captions in the picture
  --mode phrase|pop    whole phrases with the spoken word coloured, or one to three words at a time
  --max 20             characters a cue: 20 for Thai, 26 for others; on a wide picture 32 and 42
  --font "Noto Sans Thai"   an installed font, or --font-file my.ttf
  --px 130             height of a row; the letters are a little under half of it. Without it the longest row fits the frame
  --y 1090             centre of the text      --color #ffffff --accent #ffd54a      --crf 18
  --again              write over an .srt that did not come from here, or was changed since
  (A film made with this studio draws its own captions from timeline.json. This command is for everything else.)`;
export const options = { burn: false, mode: "phrase", font: "", "font-file": "", px: 0, y: 0, color: "#ffffff", accent: "#ffd54a", max: 0, crf: 18, again: false };

export async function main({ pos: [video], o }) {
  if (!video) fail("name the video: studio captions talk.mp4");
  const info = videoInfo(video), words = readWords(video);
  if (!words) fail(`no transcript next to ${video}: run  studio transcribe "${video}"`);
  if (!["phrase", "pop"].includes(o.mode)) fail("--mode is phrase or pop");
  if (o["font-file"] && !o.font) fail('--font-file also needs --font "the family name inside the file"');
  if (o["font-file"] && !fs.statSync(o["font-file"], { throwIfNoEntry: false })?.isFile()) fail(`--font-file: there is no font file at ${o["font-file"]}`);
  const thai = words.lang.startsWith("th"), max = o.max || (o.mode === "phrase" && info.width > info.height ? (thai ? 32 : 42) : 0);
  const cues = makeCues(asTimeline({ ...words, seconds: info.seconds }, { mode: o.mode, ...(max && { max }) })), base = path.join(path.dirname(video), path.parse(video).name);
  // The .vtt names the .srt it was written with, so that someone's own subtitles are known from ours.
  const print = x => createHash("sha1").update(x).digest("hex").slice(0, 12), srt = toSrt(cues), read = ext => fs.existsSync(base + ext) ? fs.readFileSync(base + ext, "utf8") : null;
  const old = read(".srt"), ours = /^WEBVTT made by video-studio with \.srt (\w+)/.exec(read(".vtt") ?? "")?.[1];
  const foreign = !o.again && ((old !== null && old !== srt && print(old) !== ours) || (read(".vtt") !== null && !ours));
  if (foreign && !o.burn) fail(`${base}.srt or .vtt did not come from here, or was changed by hand: it is not written over. Corrections belong into ${base}.words.json; --again writes over it`);
  if (!foreign) {
    fs.writeFileSync(base + ".srt", srt);
    fs.writeFileSync(base + ".vtt", toVtt(cues).replace("WEBVTT", `WEBVTT made by video-studio with .srt ${print(srt)}`));
  }
  if (!o.burn) for (const c of cues.slice(0, 80)) console.log(`${c.start.toFixed(2).padStart(7)}  ${c.text}`);
  if (!o.burn && cues.length > 80) console.log("    ...  the rest is in the .srt");
  console.log(`${cues.length} cues${foreign ? ` from ${path.basename(base)}.words.json. The .srt and .vtt there did not come from here and stay as they are` : `: ${base}.srt, ${path.basename(base)}.vtt`}`);
  if (!o.burn) return;
  if (!info.picture) fail(`${video} has no picture`);
  // libass reads fonts from a folder and needs a plain path: work inside a folder of our own.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio_sub_")), version = newVersion(base + "_sub.mp4");
  try {
    const font = o.font || "Noto Sans Thai";
    fs.mkdirSync(path.join(tmp, "fonts"));
    if (o["font-file"]) fs.copyFileSync(o["font-file"], path.join(tmp, "fonts", path.basename(o["font-file"])));
    fs.writeFileSync(path.join(tmp, "c.ass"), toAss(cues, { size: [info.width, info.height], font, color: o.color, accent: o.accent, pop: o.mode === "pop", ...(o.px && { px: o.px }), ...(o.y && { y: o.y }) }));
    const r = ffmpeg(["-y", "-v", "verbose", "-i", path.resolve(video), "-map", "0:v:0", "-map", "0:a:0?", "-vf", `${sdr(info)}${even(info)}ass=c.ass:fontsdir=fonts,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv`,
      "-c:v", "libx264", "-crf", String(o.crf), "-preset", "medium", ...(info.codec === "aac" ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "256k"]), "-movflags", "+faststart", version.at("film.mp4")], { cwd: tmp });
    if (!r.ok) fail(`could not burn the captions: ${r.err.trim().split("\n").slice(-4).join("\n")}`);
    // libass takes another font without a word when it cannot find this one, and then Thai may be boxes.
    const used = [...r.err.matchAll(/fontselect: \(([^,]+), \d+, \d+\) -> ([^,]+),/g)].map(m => [m[1], m[2]]), wrong = used.find(([want, got]) => want === font && !got.toLowerCase().replace(/[^a-z0-9]/g, "").includes(font.toLowerCase().replace(/[^a-z0-9]/g, "")));
    if (wrong) console.warn(`the font "${font}" was not found: "${wrong[1]}" was used. Name an installed font with --font, or give --font-file`);
    console.log(version.done("film.mp4"));
  } finally { version.drop(); fs.rmSync(tmp, { recursive: true, force: true }); }
}
