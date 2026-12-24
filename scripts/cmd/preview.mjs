import fs from "node:fs";
import path from "node:path";
import { fail, readJson, SKILL, writeWhole } from "../lib/home.mjs";
import { audible, openProject, warnTimeline } from "../lib/project.mjs";
import { serve } from "../lib/server.mjs";

export const help = `preview [project]                             watch, scrub and leave notes in a browser
  Plays with sound, steps by frame (arrow keys), shows what the app's own buttons cover (S), reloads when a file changes.
  A click on the picture saves a note to notes.json: read it, fix it, set "done": true. "stills --notes" photographs them.
  --port N      --no-mix   without sound      (it runs until it is stopped)`;
export const options = { port: 0, "no-mix": false };

const readNotes = file => fs.existsSync(file) ? readJson(file) : [];

export async function main({ pos: [target = "."], o }) {
  const first = openProject(target), { dir, page } = first, notes = path.join(dir, "notes.json");
  if (!page) fail(`no film.html in ${dir}`);
  if (!first.timelineFile) fail(`no timeline.json in ${dir}: "studio new" makes one`);
  let version = 1, state = {}, timer, busy = Promise.resolve();
  const build = () => busy = busy.then(async () => {
    let timeline, audio = null, error;
    try {
      const project = openProject(dir);
      timeline = project.timeline;
      if (!o["no-mix"] && audible(timeline).length) {
        const { mixProject } = await import("./mix.mjs");
        audio = "/" + path.relative(dir, await mixProject(project, { quiet: true })).replace(/\\/g, "/");
      }
    } catch (e) { error = e.message; console.error(error); }
    state = timeline ? { timeline, audio, error } : { ...state, error };          // a timeline that cannot be read leaves the last one on screen
    version++;
  });
  await build();
  warnTimeline(state.timeline);
  const json = (res, data, status = 200) => res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(data));
  if (o.port) process.env.STUDIO_PORT = String(o.port);
  const server = await serve(dir, {
    "/": (_, res) => res.writeHead(200, { "content-type": "text/html" }).end(fs.readFileSync(path.join(SKILL, "assets", "preview.html"))),
    "/__version": (_, res) => res.writeHead(200, { "cache-control": "no-store" }).end(String(version)),
    "/__state": (_, res) => {
      let all = [], { error } = state;
      try { all = readNotes(notes); } catch (e) { error ??= e.message; }
      json(res, { version, page: "/" + encodeURI(page), notes: all, ...state, error });
    },
    "/build/timeline.json": (_, res) => json(res, state.timeline),
    "/__note": (req, res) => {
      // Only this preview page may write: another site open in the browser must not leave instructions in notes.json.
      const own = [server.url, server.url.replace("127.0.0.1", "localhost")];
      if (req.method !== "POST" || !own.includes(req.headers.origin) || req.headers["content-type"] !== "application/json") return res.writeHead(403).end();
      let body = "";
      req.on("data", d => { body += d; if (body.length > 1e4) req.destroy(); });
      req.on("end", () => {
        try {
          const { t, x, y, text, shot } = JSON.parse(body), all = [...readNotes(notes), { t: +t, x: +x, y: +y, shot: String(shot ?? ""), text: String(text).slice(0, 2000), done: false }];
          writeWhole(notes, JSON.stringify(all, null, 1));
          json(res, all);
        } catch (e) { json(res, { error: e.message }, 500); }                    // above all a notes.json with a typing mistake: nothing is written over it
      });
    },
  });
  const ignored = /^(build|out|work|notes\.json|node_modules|\.git)([\\/]|$)|\.part$/;
  fs.watch(dir, { recursive: true }, (_, file) => { if (file && ignored.test(file)) return; clearTimeout(timer); timer = setTimeout(build, 300); });
  console.log(`preview: ${server.url}`);
  await new Promise(() => { });
}
