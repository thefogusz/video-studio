import { launch, openFilm, reportProblems, seek, serveProject } from "../lib/browser.mjs";
import { seekCheck } from "../lib/encode.mjs";
import { fail } from "../lib/home.mjs";
import { frameSize, openProject, readTime } from "../lib/project.mjs";

export const help = `qa [project | page]                           scan the layout of every frame for the usual mistakes
  DOUBLE   an element shows, disappears and shows again within 0.6 s (a reused element that was never hidden)
  OVERLAP  other text or a logo (img[data-qa-logo]) runs into the captions
  SAFE     text under the buttons and captions of TikTok, Reels and Shorts (9:16) or on the very edge (other sizes)
  CUT      text runs out of the frame        SMALL  text too small for a phone
  ORDER    a frame that depends on more than its time: a clock, a counter, random numbers. "render" would refuse the film
  and as hints: SHORT text that leaves before it can be read, JUMP something that pops on or off without a cut (needs --fps 24 or more)
  --fps 10 (use 30 before the final render)  --from s2 --to s3  --cap "#cap"  --min 34 (px at 1080 wide)  --nosafe
  --root "#stage"  --size 1920x1080   for a page without timeline.json
  Mark decoration that may sit anywhere with data-qa-ignore. Exit code 1 when something in capitals above the hints is found.`;
export const options = { fps: 10, from: "", to: "", cap: "#cap", root: "#stage", min: 34, nosafe: false, size: "" };

// top, bottom, left, right as shares of the frame: the largest of what TikTok, Reels and Shorts cover
const PHONE = [.14, .35, .06, .14], EDGE = [.04, .04, .04, .04];

export async function main({ pos: [target = "."], o }) {
  const project = openProject(target), [W, H] = frameSize(project, o.size);
  const z = H > W * 1.5 ? PHONE : EDGE, zone = o.nosafe ? null : { top: z[0] * H, bottom: (1 - z[1]) * H, left: z[2] * W, right: (1 - z[3]) * W };
  const server = await serveProject(project), browser = await launch(), found = new Map(), series = [], read = new Map();
  let names, samples = 0, order;
  const note = (kind, i, t) => { const k = kind + " " + i; if (!found.has(k)) found.set(k, { kind, i, ts: [] }); found.get(k).ts.push(t); };
  try {
    // In a second browser meanwhile
    order = launch({ ownFrames: true }).then(async b => { try { return await seekCheck(await openFilm(b, server.url, { width: W, height: H }), project.timeline?.shots); } finally { await b.close(); } });
    order.catch(() => { });
    const film = await openFilm(browser, server.url, { width: W, height: H }), from = o.from ? readTime(project, o.from) : 0, to = Math.min(o.to ? readTime(project, o.to) : film.duration, film.duration - 1e-3);
    names = await film.page.evaluate(([rootSel, capSel]) => {
      const root = document.querySelector(rootSel) ?? document.body;
      const els = [...root.querySelectorAll("*")].filter(e => e.id || e.className || [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
      window.__qa = { root, els };
      return els.map(e => { const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(" ").trim(); return { own, text: (e.textContent ?? "").trim(), cap: !!e.closest(capSel),
        name: (e.id ? "#" + e.id : `${e.parentElement?.closest("[id]") ? "#" + e.parentElement.closest("[id]").id + " " : ""}${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : ""}`) + (own ? ` "${own.slice(0, 24)}"` : "") }; });
    }, [o.root, o.cap]);
    names.forEach(() => series.push([]));
    for (let f = Math.round(from * o.fps); f <= Math.floor(to * o.fps); f++, samples++) {
      const t = f / o.fps;
      await seek(film, t);
      const r = await film.page.evaluate(([capSel, zone, W, H, min]) => {
        const { root, els } = window.__qa, seen = new Map();
        // opacity through all parents, once per element and frame
        const vis = e => { if (!e || e === root.parentElement) return 1; if (!seen.has(e)) { const c = getComputedStyle(e); seen.set(e, c.display === "none" ? 0 : +c.opacity * vis(e.parentElement)); } return seen.get(e); };
        const shown = e => getComputedStyle(e).visibility === "hidden" ? 0 : vis(e);
        const inFrame = b => b.width > 1 && b.height > 1 && b.right > 0 && b.left < W && b.bottom > 0 && b.top < H;
        const rects = e => { const g = document.createRange(), out = []; for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim()) { g.selectNodeContents(n); out.push(...g.getClientRects()); } return out.filter(inFrame); };
        const hit = (x, y) => x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1;
        // a line box is taller than its letters: compare the middle 70 %
        const ink = b => ({ left: b.left, right: b.right, top: b.top + b.height * .15, bottom: b.bottom - b.height * .15 });
        const cap = document.querySelector(capSel), capInk = cap && shown(cap) > .3 ? [...cap.querySelectorAll("*"), cap].flatMap(rects).map(ink) : [];
        const ops = [], bad = [];
        els.forEach((e, i) => {
          const v = inFrame(e.getBoundingClientRect()) ? +shown(e).toFixed(3) : 0;
          ops.push(v);
          if (v < .3 || e.closest("[data-qa-ignore]") || cap?.contains(e)) return;
          const boxes = rects(e).map(ink);
          if (!boxes.length) { if (e.matches("img[data-qa-logo]") && capInk.some(c => hit(c, e.getBoundingClientRect()))) bad.push(["OVERLAP", i]); return; }
          if (capInk.some(c => boxes.some(b => hit(b, c)))) bad.push(["OVERLAP", i]);
          if (boxes.some(b => b.left < -2 || b.right > W + 2 || b.top < -2 || b.bottom > H + 2)) bad.push(["CUT", i]);
          else if (zone && boxes.some(b => b.top < zone.top || b.bottom > zone.bottom || b.left < zone.left || b.right > zone.right)) bad.push(["SAFE", i]);
          const box = e.getBoundingClientRect(), scale = e.offsetHeight ? Math.hypot(...new DOMMatrix(getComputedStyle(e).transform === "none" ? "" : getComputedStyle(e).transform).toFloat64Array().slice(0, 2)) : 1;
          if (box.width && parseFloat(getComputedStyle(e).fontSize) * scale * 1080 / Math.min(W, H) < min) bad.push(["SMALL", i]);
        });
        if (zone && capInk.some(b => b.top < zone.top || b.bottom > zone.bottom || b.left < zone.left || b.right > zone.right)) bad.push(["SAFE", -1]);
        return { ops, bad };
      }, [o.cap, zone, W, H, o.min]);
      r.ops.forEach((v, i) => series[i].push([t, v]));
      r.bad.forEach(([kind, i]) => note(kind, i, t));
    }
    reportProblems(film.problems, { strict: false });
    order = await order;
  } finally { await Promise.resolve(order).catch(() => { }); await browser.close(); await server.close(); }
  if (!samples) fail("nothing to scan in that range");

  const cuts = project.timeline?.shots.flatMap(s => [s.start, s.end]) ?? [], onCut = t => cuts.some(c => c > t - 1.01 / o.fps && c <= t + 1e-6);
  const fails = order.map(x => `ORDER    ${x}`), hints = [], say = i => i < 0 ? "the captions" : names[i].name;
  // A group of words that share a problem is one line in the report.
  for (const kind of ["OVERLAP", "CUT", "SAFE", "SMALL"]) {
    const same = [...found.values()].filter(f => f.kind === kind && f.ts.length > 1).sort((a, b) => a.ts[0] - b.ts[0]);
    for (const f of same.slice(0, 12)) fails.push(`${kind.padEnd(8)} ${say(f.i)}: ${f.ts[0].toFixed(2)}-${f.ts.at(-1).toFixed(2)} s`);
    if (same.length > 12) fails.push(`${kind.padEnd(8)} and ${same.length - 12} more`);
  }
  series.forEach((s, i) => {
    let since = null, seen = -1e9, armed = false, jumps = 0;
    s.forEach(([t, v], k) => {
      const before = s[k - 1]?.[1] ?? 0;
      if (k && o.fps >= 24 && !names[i].cap && !onCut(t) && Math.abs(v - before) > .5 && ++jumps === 1) hints.push([t, "JUMP", say(i)]);
      if (before > .4) { seen = s[k - 1][0]; armed = true; }
      if (armed && v < .05 && t - seen <= .25) { armed = false; const back = s.slice(k, k + Math.max(1, Math.round(.6 * o.fps))).find(x => x[1] > .4); if (back && names[i].text) fails.push(`DOUBLE   ${say(i)}: out at ${t.toFixed(2)}, back at ${back[0].toFixed(2)} s`); }
      if (v > .6 && since === null) since = t;
      if (since !== null && (v <= .6 || k === s.length - 1)) { const n = [...names[i].own].filter(c => !/[\p{M}\p{Cf}\s]/u.test(c)).length, need = .4 + n / 15; if (n > 3 && t - since < need * .85 && k < s.length - 1) hints.push([since, `SHORT    ${say(i)}: readable for ${(t - since).toFixed(1)} s, needs about ${need.toFixed(1)}`, ""]); since = null; }
    });
  });
  console.log(`${samples} moments at ${o.fps} fps, ${names.length} elements, ${W}x${H}${zone && z === PHONE ? ", phone zones" : ""}`);
  hints.sort((a, b) => a[0] - b[0]);
  for (const [, text] of hints.filter(x => x[1] !== "JUMP").slice(0, 15)) console.log("hint  " + text);
  const jumps = hints.filter(x => x[1] === "JUMP");
  const groups = [...new Set(jumps.map(x => x[2]))].map(name => [name, jumps.filter(x => x[2] === name)]);      // forty stars of one sky are one line
  if (jumps.length) console.log(`hint  JUMP     these pop on or off within one frame, away from a cut: ${groups.slice(0, 8).map(([name, all]) => `${name}${all.length > 1 ? ` x${all.length}` : ""} at ${all[0][0].toFixed(2)}`).join(", ")}${groups.length > 8 ? ` and ${groups.length - 8} more` : ""}`);
  console.log(fails.length ? fails.join("\n") : "no DOUBLE, OVERLAP, SAFE, CUT, SMALL or ORDER");
  return !fails.length;
}
