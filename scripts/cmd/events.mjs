import fs from "node:fs";
import path from "node:path";
import { launch, openFilm, reportProblems, seek, serveProject } from "../lib/browser.mjs";
import { frameSize, openProject, readTime } from "../lib/project.mjs";

export const help = `events [project | page]                       list what happens on screen, and check the sounds against it
  Reads the page itself, frame by frame: cuts, things that appear or vanish, moves (start, fastest moment, stop) and
  lines being drawn. That is where sounds belong: a hit on a stop, a whoosh on the fastest moment, nothing elsewhere.
  Effects in timeline.json are then checked: ORPHAN has no picture event within 0.1 s ("offscreen": true allows it),
  and hints say when effects crowd the voice or music drowns the place. All events go to work/events.json.
  --watch "[id], .word, h1, img"   what to follow (default: ids, split words, headings, paragraphs, pictures)
  --skip "#cap"   layers to ignore (dust, fog, anything that always moves)
  --from s2 --to s3   list only this part      --sounds   no list, only the check of the effects
  --speed 4   px per frame that count as moving (at 1080 wide, 30 fps)      --all   print small moves too
  --shot ".shot"   what a shot looks like in the page      --size 1920x1080   for a page without timeline.json`;
export const options = { watch: "[id], .word, h1, h2, h3, p, img", skip: "#cap", shot: ".shot", speed: 4, all: false, from: "", to: "", sounds: false, size: "" };

export async function main({ pos: [target = "."], o }) {
  const project = openProject(target), t = project.timeline, [W, H] = frameSize(project, o.size), fps = t?.fps ?? 30;
  const server = await serveProject(project), browser = await launch();
  let events, duration;
  try {
    const film = await openFilm(browser, server.url, { width: W, height: H });
    duration = film.duration;
    events = await track(film, { ...o, fps, W, H, speed: o.speed * Math.min(W, H) / 1080 * 30 / fps, shots: t?.shots });
    reportProblems(film.problems, { strict: false });
  } finally { await browser.close(); await server.close(); }
  const file = path.join(project.dir, "work", "events.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ fps, duration, events }, null, 1));

  const from = o.from ? readTime(project, o.from) : 0, to = o.to ? readTime(project, o.to) : duration;
  const small = events.filter(e => e.kind === "move" && e.px < 40 * Math.min(W, H) / 1080), show = events.filter(e => !o.sounds && e.t >= from - 1e-6 && e.t < to && (o.all || !small.includes(e)));
  const place = x => { const s = t?.shots.findLast(s => x >= s.start - 1e-6); return s ? `${s.id} + ${(x - s.start).toFixed(2)}` : ""; };
  for (const e of show) {
    const many = e.count > 1 ? ` x${e.count}` : "", until = e.end !== undefined && e.end - e.t > 1.5 / fps ? `until ${e.end.toFixed(2)}` : "";
    const how = e.kind === "move" ? `${e.px} px, fastest at ${e.peak.toFixed(2)}${e.hard ? ", stops hard" : ""}` : "";
    console.log(`${e.t.toFixed(2).padStart(7)}  ${place(e.t).padEnd(14)} ${e.kind.padEnd(7)} ${e.id}${many}  ${[until, how].filter(Boolean).join(", ")}`);
  }
  console.log(`${events.length} events in ${duration.toFixed(2)} s${show.length < events.length ? `, ${show.length} shown${o.all || !small.length ? "" : ` (${small.length} small moves: --all)`}. All of them: ${path.relative(process.cwd(), file) || file}` : ""}`);
  return t?.sfx.length ? soundCheck(project, t, events) : undefined;
}

async function track(film, { watch, skip, shot, speed, fps, W, H, shots }) {
  const names = await film.page.evaluate(([watch, skip, shot]) => {
    const list = [...document.querySelectorAll(watch)].filter(e => !e.closest("defs") && !(skip && e.closest(skip)) && e.id !== "stage");
    window.__watch = list;
    return list.map(e => {
      const home = e.parentElement?.closest("[id]"), up = [];
      for (let p = e.parentElement; p; p = p.parentElement) if (list.includes(p)) up.push(list.indexOf(p));
      return { id: e.id ? "#" + e.id : `${home ? "#" + home.id + " " : ""}${e.matches(".word") ? "words" : e.localName}`, shot: e.matches(shot), up };
    });
  }, [watch, skip, shot]);
  const out = [], state = names.map(() => ({ o: 0, speed: 0 })), N = Math.floor(film.duration * fps);
  let top = null;
  const cut = (time, id) => out.push({ t: time, kind: "cut", id });
  for (let f = 0; f < N; f++) {
    const time = +(f / fps).toFixed(4);
    await seek(film, time);
    const now = await film.page.evaluate(([shot, W, H]) => {
      const seen = new Map(), vis = e => { if (!e || e === document.body) return 1; if (!seen.has(e)) { const c = getComputedStyle(e); seen.set(e, c.display === "none" ? 0 : +c.opacity * vis(e.parentElement)); } return seen.get(e); };
      // A wrapper without a size of its own is as large as what it holds
      const box = e => { const b = e.getBoundingClientRect(); if ((b.width && b.height) || !e.firstElementChild) return b; const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
      const rows = window.__watch.map(e => {
        const c = getComputedStyle(e), b = box(e), inside = b.width > 0 && b.right > 0 && b.left < W && b.bottom > 0 && b.top < H;
        const dash = e instanceof SVGGeometryElement && c.strokeDasharray !== "none" ? parseFloat(c.strokeDashoffset) || 0 : null;
        return [c.visibility === "hidden" || !(inside || dash !== null) ? 0 : vis(e), b.x + b.width / 2, b.y + b.height / 2, b.width, dash];
      });
      let on = null;
      for (const s of document.querySelectorAll(shot)) if (getComputedStyle(s).visibility !== "hidden" && vis(s) > .5) on = s.id || s.className;
      return { rows, on };
    }, [shot, W, H]);
    if (!shots && now.on !== top) { if (f && now.on) cut(time, now.on); top = now.on; }
    now.rows.forEach(([o, x, y, w, dash], i) => {
      const s = state[i], { id } = names[i];
      if (f && !names[i].shot) {
        if (s.o < .5 && o >= .5) out.push({ t: time, kind: "appear", id, i });
        if (s.o >= .5 && o < .5) out.push({ t: time, kind: "vanish", id, i });
      }
      const v = f && o > .05 && s.o > .05 ? Math.hypot(x - s.x, y - s.y) + Math.abs(w - s.w) / 2 : 0;
      if (v >= speed && !s.move) s.move = { t: +((f - 1) / fps).toFixed(4), kind: "move", id, i, peak: time, top: 0, px: 0 };
      if (s.move) {
        s.move.px += v;
        if (v > s.move.top) { s.move.top = v; s.move.peak = time; }
        if (v < speed || f === N - 1) { const { top: fast, ...e } = s.move; out.push({ ...e, end: time, px: Math.round(e.px), hard: s.speed > fast * .5 && fast > speed * 4 }); s.move = null; }
      }
      if (dash !== null && s.dash !== undefined && s.dash !== null) {
        const d = Math.abs(dash - s.dash);
        if (d > 1 && !s.draw) s.draw = { t: +((f - 1) / fps).toFixed(4), kind: "draw", id, i };
        if (s.draw && (d <= 1 || f === N - 1)) { out.push({ ...s.draw, end: time }); s.draw = null; }
      }
      Object.assign(s, { o, x, y, w, dash, speed: v });
    });
  }
  for (const s of shots?.slice(1) ?? []) cut(s.start, s.id);
  out.sort((a, b) => a.t - b.t);
  // What only follows its parent (a picture in a sliding card) is the parent's event.
  const follows = e => e.i !== undefined && out.some(p => names[e.i].up.includes(p.i) && p.kind === e.kind && Math.abs(p.t - e.t) < 1.5 / fps && (e.px === undefined || e.px < p.px * 1.3));
  // The words of one title, or ten dots of one group, are one event.
  const groups = [];
  // What comes or goes with a cut is the cut.
  const withCut = e => (e.kind === "appear" || e.kind === "vanish") && out.some(c => c.kind === "cut" && Math.abs(c.t - e.t) < .5 / fps);
  for (const e of out.filter(e => !follows(e) && !withCut(e))) {
    const g = groups.findLast(g => g.kind === e.kind && g.id === e.id && e.t - (g.last ?? g.t) <= .2 && e.kind !== "cut");
    if (!g) { groups.push({ ...e, count: 1 }); continue; }
    g.count++; g.last = e.t;
    if (e.end !== undefined || e.t > g.t) g.end = Math.max(g.end ?? g.t, e.end ?? e.t);
    if (e.px > g.px) { g.px = e.px; g.peak = e.peak; }
    g.hard ||= e.hard;
  }
  return groups.map(({ last, i, ...g }) => g);
}

// Effects against picture: what has no visible cause, what crowds the voice, where the music hides the place.
function soundCheck(project, t, events) {
  const times = events.flatMap(e => [e.t, e.end, e.peak]).filter(x => x !== undefined), spans = events.filter(e => e.end - e.t >= .3);
  let good = true;
  console.log("\nsounds:");
  for (const c of t.sfx) {
    const off = spans.some(s => c.t >= s.t && c.t <= s.end) ? 0 : Math.min(...times.map(x => Math.abs(x - c.t)));
    if (c.offscreen || off <= .1) continue;
    if (off > .25) good = false;
    console.log(`  ${off > .25 ? "ORPHAN" : "near  "} ${c.id} at ${c.t.toFixed(2)}: the nearest event is ${off.toFixed(2)} s away`);
  }
  const talk = t.lines.reduce((n, l) => n + l.end - l.start, 0), inside = t.sfx.filter(c => t.lines.some(l => c.t >= l.start && c.t <= l.end)).length;
  if (talk && inside / talk > .5) console.log(`  hint   ${inside} effects during ${talk.toFixed(0)} s of speech: more than one every 2 s fights the voice`);
  const mixFile = path.join(project.dir, "build", "mix.json");
  if (fs.existsSync(mixFile)) for (const [id, s] of Object.entries(JSON.parse(fs.readFileSync(mixFile, "utf8")).shots))
    if (s.beds > -60 && s.music > -60 && s.beds < s.music - 10) console.log(`  hint   ${id}: the place is ${(s.music - s.beds).toFixed(0)} dB under the music, so the sound may not feel like it belongs to the picture`);
  if (good) console.log(`  ${t.sfx.length} effects, each has its cause on screen`);
  return good;
}
