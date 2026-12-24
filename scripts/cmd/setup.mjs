import fs from "node:fs";
import path from "node:path";
import { fail, HOME, run, SKILL, systemPython, venvPython, WIN } from "../lib/home.mjs";
import { BOB, CINETIC, download, NODE, requirements, THAI } from "../lib/tools.mjs";

export const help = `setup [--thai --3d --cinetic --whisper --edge]  install the tools once per machine
  Goes to ~/.video-studio (or VIDEO_STUDIO_HOME, for example on a drive with more room). Nothing is added to PATH.
  always      playwright-core + headless Chromium, gsap, numpy, scipy, earshot (sounds)   770 MB
  --thai      OpenThai2.1 ASR Edge + PyThaiNLP: Thai word times and transcripts            370 MB
  --3d        Bob ${BOB.version}: small ray-traced 3D props from a text file                       1 MB
  --cinetic   Cinetic: motion graphics, kinetic type, transitions                          165 MB
  --whisper   faster-whisper: word times and transcripts for other languages               220 MB, and a model on first use
  --edge      Microsoft Edge's online voices for scratch narration (unofficial; the text goes to Microsoft)
  --all       thai, 3d, cinetic and whisper: 1.5 GB, about 3 minutes`;
export const options = { thai: false, "3d": false, cinetic: false, whisper: false, edge: false, all: false };

const step = (name, fn) => { process.stdout.write(`${name} ... `); const t = Date.now(), r = fn(); return Promise.resolve(r).then(x => console.log(`${x === false ? "already there" : "ok"} (${((Date.now() - t) / 1000).toFixed(0)} s)`)); };
const must = (r, what) => { if (!r.ok) fail(`${what} failed:\n${(r.err || r.out).trim().split("\n").slice(-12).join("\n")}`); };

export async function main({ o }) {
  if (o.all) o.thai = o["3d"] = o.cinetic = o.whisper = true;
  fs.mkdirSync(HOME, { recursive: true });
  console.log(`tools go to ${HOME}`);
  const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(HOME, "browsers") };

  await step("node packages", () => {
    const have = n => { try { return JSON.parse(fs.readFileSync(path.join(HOME, "node_modules", n, "package.json"), "utf8")).version; } catch { return null; } };
    if (Object.entries(NODE).every(([n, v]) => have(n) === v)) return false;
    fs.writeFileSync(path.join(HOME, "package.json"), JSON.stringify({ name: "video-studio-tools", private: true, dependencies: NODE }, null, 1));
    must(npm(["install", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: HOME }), "npm install");
  });
  await step("headless Chromium", () => must(run(process.execPath, [path.join(HOME, "node_modules", "playwright-core", "cli.js"), "install", "chromium", "--only-shell"], { env }), "the browser download"));

  const sections = ["base", ...["thai", "whisper", "cinetic", "edge"].filter(k => o[k])];
  await step("python tools", () => {
    if (!venvPython()) {
      const py = systemPython();
      if (!py) fail("Python 3.11 or newer was not found: winget install Python.Python.3.12 | brew install python | apt install python3-venv");
      must(run(py.exe, ["-m", "venv", path.join(HOME, "venv")]), "creating the Python environment");
    }
    must(run(venvPython(), ["-m", "pip", "install", "--disable-pip-version-check", "-q", ...sections.flatMap(requirements)]), "pip install");
  });

  if (o.thai) await step("Thai speech model", async () => {
    let any = false;
    for (const [name, [base, size, sha]] of Object.entries(THAI.files)) any = await download(base + name, path.join(THAI.dir, name), sha, size) || any;
    return any;
  });
  if (o["3d"]) await step(`Bob ${BOB.version}`, async () => {
    if (!BOB.asset) fail(`Bob has no build for ${process.platform} ${process.arch}`);
    const any = await download(BOB.url + BOB.asset[0], BOB.file, BOB.asset[1]);
    if (!WIN) fs.chmodSync(BOB.file, 0o755);
    return any;
  });
  if (o.cinetic) await step("Cinetic", () => {
    const git = (...a) => run("git", ["-C", CINETIC.dir, ...a]);
    if (fs.existsSync(CINETIC.skill) && git("rev-parse", "HEAD").out.trim() === CINETIC.commit) return false;
    fs.mkdirSync(CINETIC.dir, { recursive: true });
    must(git("init", "-q"), "git init");
    must(git("fetch", "-q", "--depth", "1", CINETIC.repo, CINETIC.commit), "downloading Cinetic");
    must(git("-c", "advice.detachedHead=false", "checkout", "-q", "-f", CINETIC.commit), "unpacking Cinetic");
  });
  console.log(`done. Check with:  node "${path.join(SKILL, "scripts", "studio.mjs")}" doctor`);
}

// npm through node itself: npm.cmd and npm.ps1 are blocked or broken in too many Windows shells
function npm(args, opts) {
  const dir = path.dirname(process.execPath);
  const cli = [path.join(dir, "node_modules/npm/bin/npm-cli.js"), path.join(dir, "../lib/node_modules/npm/bin/npm-cli.js")].find(f => fs.existsSync(f));
  return cli ? run(process.execPath, [cli, ...args], opts) : run(WIN ? "npm.cmd" : "npm", args, { ...opts, shell: WIN });
}
