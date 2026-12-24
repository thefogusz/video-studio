import fs from "node:fs";
import path from "node:path";
import { launch, openFilm, reportProblems, serveProject, shoot } from "../lib/browser.mjs";
import { fail, readJson, run } from "../lib/home.mjs";
import { filmFile, filmOf, frameSize, openProject, readTime } from "../lib/project.mjs";
import { videoInfo } from "../lib/video.mjs";

export const help = `stills [project | page | film.mp4] [times...]  pictures of exact moments, and a contact sheet to look at
  No times: one settled picture per shot, on a sheet. Times are seconds or timeline times: 3.2  s2  "hook:เงา + 0.2"
  --every 0.5          a sheet over the whole film (with --from --to: over a part)
  --around TIME        12 frames in a row around a moment: how a transition or a hit really moves
  --notes              the open notes from "preview", each with its marker
  --phone              cells as large as a phone shows them (360 px wide): can everything be read?
  --full               single pictures at full size instead of a sheet
  --size 1920x1080     for a page without timeline.json
  Files go to work/stills in the project, or next to a video that has none. A sheet is named after what it shows
  (shots.png, every_0.5.png, around_3.20.png, film_v001_shots.png), and only the same view again replaces it.`;
export const options = { every: 0, from: "", to: "", around: "", notes: false, phone: false, full: false, size: "" };

export async function main({ pos: [target = ".", ...times], o }) {
  const video = /\.(mp4|mov|webm|mkv|m4v)$/i.test(target);
  if (video) target = filmFile(null, target);
  const home = video ? filmOf(target) : target;
  const project = home ? openProject(home) : null, t = project?.timeline;
  const out = path.join(project?.dir ?? path.dirname(path.resolve(target)), "work", "stills");
  const info = video ? videoInfo(target) : null;
  if (info && !info.picture) fail(`${target} has no picture`);
  const [w, h] = video ? [info.width, info.height] : frameSize(project, o.size), fps = info ? (info.steady ? info.rate : info.fps) : t?.fps ?? 30;
  const at = x => readTime(project, x);
  const cell = o.full ? w : o.phone ? 360 : w > h ? 480 : 270, server = video ? null : await serveProject(project), browser = await launch();
  try {
    const film = video ? null : await openFilm(browser, server.url, { width: w, height: h, scale: cell / w }), duration = video ? info.end : film.duration;
    const shotAt = x => t?.shots.findLast(s => x >= s.start - 1e-6)?.id ?? "", list = [];
    if (o.notes) {
      const file = path.join(project?.dir ?? "", "notes.json"), open = fs.existsSync(file) ? readJson(file).filter(n => !n.done) : [];
      if (!open.length) { console.log("no open notes"); return; }
      for (const n of open) list.push({ t: n.t, label: n.text, mark: [n.x, n.y] });
    }
    for (const x of times) list.push({ t: at(x), label: Number.isFinite(+x) ? "" : x });
    if (o.around) { const mid = Math.round(at(o.around) * fps); for (let k = -4; k < 8; k++) list.push({ t: (mid + k) / fps, label: k ? `${k > 0 ? "+" : ""}${k}f` : o.around }); }
    if (o.every) for (let x = o.from ? at(o.from) : 0, end = o.to ? at(o.to) : duration; x < end - 1e-6; x += o.every) list.push({ t: x, label: "" });
    if (!list.length) for (const s of t?.shots ?? [...Array(12).keys()].map(i => ({ id: "", start: duration * i / 12, end: duration * (i + 1) / 12 }))) list.push({ t: s.start + (s.end - s.start) * .72, label: "" });
    const view = o.notes ? "notes" : o.around ? `around_${at(o.around).toFixed(2)}` : o.every ? `every_${o.every}${o.from || o.to ? `_from_${(o.from ? at(o.from) : 0).toFixed(2)}` : ""}` : times.length ? "moments" : "shots";
    const name = (video ? path.parse(target).name + "_" : "") + view + (o.phone ? "_phone" : "");
    fs.mkdirSync(out, { recursive: true });
    for (const f of fs.readdirSync(out)) if (f.replace(/(_p\d+)?\.png$/, "") === name) fs.rmSync(path.join(out, f));      // the pages of this view from last time

    for (const s of list) {
      s.t = Math.max(0, Math.min(duration - .5 / fps, s.t));
      if (film) s.png = await shoot(film, s.t);
      else {
        // The frame on screen at that moment (-ss takes the first one after its time), without the film's colour tags: a browser
        // would read BT.709 in a PNG as another gamma and draw the dark parts almost black.
        const r = run("ffmpeg", ["-v", "error", "-ss", Math.max(0, (Math.floor(s.t * fps + 1e-3) - .5) / fps).toFixed(4), "-i", target, "-frames:v", "1", "-vf", `scale=${cell}:-2:flags=bicubic+accurate_rnd+full_chroma_int,format=rgb24,setparams=color_primaries=unknown:color_trc=unknown:colorspace=unknown`, "-c:v", "png", "-f", "image2pipe", "-"], { encoding: "buffer" });
        if (!r.ok || !r.out.length) fail(`could not read ${target} at ${s.t.toFixed(2)} s`);
        s.png = r.out;
      }
      s.name = `${s.t.toFixed(2)} s  ${shotAt(s.t)}`;
    }
    if (film) reportProblems(film.problems, { strict: false });
    if (o.full) { for (const s of list) { const f = path.join(out, `${video ? path.parse(target).name + "_" : ""}${s.t.toFixed(2).padStart(7, "0")}.png`); fs.writeFileSync(f, s.png); console.log(f); } return; }

    // The sheet is a page of its own, so labels can be in any script.
    const cols = Math.max(1, Math.min(list.length, Math.floor(1700 / (cell + 8)))), rows = Math.max(1, Math.floor(2100 / (cell * h / w + 30))), page = await browser.newPage({ viewport: { width: cols * (cell + 8) + 8, height: 100 } });
    const esc = s => s.replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`);
    for (let i = 0, n = 1; i < list.length; i += cols * rows, n++) {
      const some = list.slice(i, i + cols * rows);
      await page.setContent(`<style>body{margin:0;padding:8px 0 0 8px;background:#1b1d22;color:#e8e8e8;font:13px/18px system-ui,"Leelawadee UI",sans-serif;display:flex;flex-wrap:wrap;gap:8px}figure{margin:0;width:${cell}px;position:relative}img{display:block;width:100%}figcaption{height:18px;overflow:hidden;white-space:nowrap}b{color:#ffd54a;font-weight:500}i{position:absolute;width:26px;height:26px;margin:-13px;border:3px solid #ffd54a;border-radius:50%;box-shadow:0 0 0 2px #000}</style>` +
        some.map(s => `<figure><img src="data:image/png;base64,${s.png.toString("base64")}">${s.mark?.[0] != null ? `<i style="left:${s.mark[0] * cell}px;top:${s.mark[1] * cell * h / w}px"></i>` : ""}<figcaption>${esc(s.name)} <b>${esc(s.label)}</b></figcaption></figure>`).join(""), { waitUntil: "load" });
      const f = path.join(out, `${name}${list.length > cols * rows ? "_p" + n : ""}.png`);
      await page.screenshot({ path: f, fullPage: true });
      console.log(`${f}  (${some.length} pictures, ${some[0].t.toFixed(2)}-${some.at(-1).t.toFixed(2)} s)`);
    }
  } finally { await browser.close(); await server?.close(); }
}
