import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch } from "../lib/browser.mjs";
import { HOME, resolvePackage, run, SKILL, STUDIO, venvPython, WIN } from "../lib/home.mjs";
import { BOB, CINETIC, findCodex, NODE, THAI } from "../lib/tools.mjs";

export const help = `doctor                                       what is installed, what is missing, how to add it`;
export const options = {};

export async function main() {
  const rows = [];
  let broken = false;
  const row = (ok, name, detail, fix, need = true) => { rows.push([ok ? "ok" : need ? "MISSING" : "-", name, ok ? detail : `${detail ? detail + ". " : ""}${fix}`]); if (!ok && need) broken = true; };

  row(+process.versions.node.split(".")[0] >= 20, "node", process.versions.node, "version 20.11 or newer is needed");
  const ff = run("ffmpeg", ["-hide_banner", "-version"]), version = /version (\S+)/.exec(ff.out)?.[1];
  const listed = run("ffmpeg", ["-hide_banner", "-encoders"]).out + run("ffmpeg", ["-hide_banner", "-filters"]).out;
  const lacks = ["libx264", "libvpx-vp9", "prores_ks", " ass ", "loudnorm", "zscale"].filter(x => !listed.includes(x)).map(x => x.trim());
  const number = /^n?(\d+)\.(\d+)/.exec(version ?? ""), old = !!number && number[1] * 100 + +number[2] < 501;         // a build from the day's source has no number
  row(ff.ok && !old && !lacks.length, "ffmpeg", version ?? "", old ? "5.1 or newer is needed: https://ffmpeg.org/download.html has builds for every system" : ff.ok ? `this build lacks ${lacks.join(", ")}: install a full build` : "winget install Gyan.FFmpeg | brew install ffmpeg | apt install ffmpeg");
  for (const [name, want] of Object.entries(NODE)) {
    const at = resolvePackage(`${name}/package.json`), have = at && JSON.parse(fs.readFileSync(at, "utf8")).version;
    row(!!have, name, have ? have + (have === want ? "" : ` (tested with ${want})`) : "", `${STUDIO} setup`);
  }
  let browser = "";
  if (resolvePackage("playwright-core")) try { const b = await launch(); browser = b.version(); await b.close(); } catch { /* reported below */ }
  row(!!browser, "headless browser", browser, `${STUDIO} setup`);
  const py = venvPython(), pip = py ? JSON.parse(run(py, ["-m", "pip", "list", "--format", "json", "--disable-pip-version-check"]).out || "[]") : [];
  const has = n => pip.find(p => p.name.toLowerCase() === n)?.version, there = (...names) => names.filter(has).map(n => `${n} ${has(n)}`).join(", ");
  row(!!(has("numpy") && has("scipy")), "python tools", there("numpy", "scipy"), `${STUDIO} setup`);
  row(!!has("earshot"), "sound effects (earshot)", has("earshot"), `${STUDIO} setup`);

  const model = Object.entries(THAI.files).every(([f, [, size]]) => fs.existsSync(path.join(THAI.dir, f)) && fs.statSync(path.join(THAI.dir, f)).size === size);
  const thai = model && !!has("pythainlp");
  row(thai, "Thai word times", thai && "OpenThai2.1 ASR Edge", `${STUDIO} setup --thai`, false);
  row(!!has("faster-whisper"), "other languages", there("faster-whisper"), `${STUDIO} setup --whisper`, false);
  const bob = fs.existsSync(BOB.file), cinetic = fs.existsSync(CINETIC.skill) && !!has("skia-python");
  row(bob, "3D (Bob)", bob && BOB.version, `${STUDIO} setup --3d`, false);
  row(cinetic, "Cinetic", cinetic && CINETIC.skill, `${STUDIO} setup --cinetic`, false);
  const codex = findCodex();
  row(!!codex, "Codex (more sounds)", codex ? run(codex, ["--version"]).out.trim() : "", "optional: the Codex app with its Sound plugin, signed in with ChatGPT", false);
  const voices = WIN ? run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(SKILL, "scripts", "win", "voice.ps1"), "-List"]).out : process.platform === "darwin" ? run("say", ["-v", "?"]).out : "";
  const thaiVoice = voices.split(/\r?\n/).find(v => /th[-_]TH/.test(v));
  row(!!thaiVoice, "Thai scratch voice", thaiVoice?.replace(/\s+/g, " ").trim().slice(0, 50), WIN ? "Windows Settings > Time & language > Speech > Add voices > Thai" : `${STUDIO} setup --edge`, false);

  const free = fs.existsSync(HOME) ? fs.statfsSync(HOME) : null;
  for (const r of rows) console.log(`${r[0].padEnd(8)} ${r[1].padEnd(22)} ${r[2]}`);
  console.log(`\ntools: ${HOME}${free ? ` (${(free.bavail * free.bsize / 1e9).toFixed(0)} GB free)` : ""}, ${os.availableParallelism()} threads, ${(os.freemem() / 1e9).toFixed(1)} of ${(os.totalmem() / 1e9).toFixed(0)} GB memory free`);
  return !broken;
}
