#!/usr/bin/env node
// video-studio: one command for the whole film. "node studio.mjs" lists the steps, "node studio.mjs help render" explains one.
import fs from "node:fs";
import path from "node:path";
import { parse } from "./lib/args.mjs";
import { ownTemp, stepBack, StudioError } from "./lib/home.mjs";

const STEPS = ["doctor", "setup", "new", "font", "voice", "align", "timeline", "preview", "stills", "qa", "events", "sfx", "score", "mix", "render", "verify", "transcribe", "captions", "recut", "frames", "3d", "cinetic"];
const dir = path.join(import.meta.dirname, "cmd"), load = name => import(`./cmd/${name}.mjs`);
const known = STEPS.filter(s => fs.existsSync(path.join(dir, s + ".mjs")));

const [name, ...rest] = process.argv.slice(2);
let clear = () => { };
try {
  if (!name || ["help", "-h", "--help"].includes(name)) {
    const one = rest[0];
    if (one && !known.includes(one)) throw new StudioError(`no command "${one}". Commands: ${known.join(", ")}`);
    if (one) console.log((await load(one)).help);
    else { console.log("node studio.mjs <command> [project] [options]\n"); for (const s of known) console.log("  " + (await load(s)).help.split("\n")[0]); console.log("\nnode studio.mjs help <command> shows the options."); }
  } else {
    if (!known.includes(name)) throw new StudioError(`no command "${name}". Commands: ${known.join(", ")}`);
    const cmd = await load(name);
    if (!["new", "timeline", "font"].includes(name)) {                           // these three are over before it would matter
      stepBack();
      process.on("exit", clear = ownTemp());
    }
    if (!cmd.raw && (rest.includes("--help") || rest.includes("-h"))) console.log(cmd.help);
    else {
      const result = await cmd.main(cmd.raw ? { pos: rest, o: {} } : parse(rest, cmd.options));
      if (result === false) process.exitCode = 1;
    }
  }
} catch (e) {
  console.error(e instanceof StudioError ? "studio: " + e.message : e);
  process.exitCode = 1;
}
// A browser may still be closing. It has been told to, and nobody waits for that: on a busy computer it has taken 20 s, and
// Playwright's way of ending it by force as long. (To leave at once would crash Node on Windows while a download closes.)
setTimeout(() => { process.removeAllListeners("exit"); clear(); process.exit(); }, 1000).unref();
