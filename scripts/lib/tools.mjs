// The outside tools video-studio can use: exact versions, where they come from, and how to tell that they are there.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fail, HOME, run, SKILL, WIN } from "./home.mjs";

export const NODE = { "playwright-core": "1.66.1", gsap: "3.15.1" };

const HF = "https://huggingface.co/iapp/OpenThai2.1-ASR-Edge-20261205/resolve/3791e157165e9f72d1c7010858de5228203be860/onnx/";
export const THAI = { dir: path.join(HOME, "models", "openthai-asr-edge"), files: {
  "ctc.onnx": [HF, 117396914, "3b61b8990762649bc0a1fe91645f5d28238d7ca7f71d2eb9a823bd02c19b91e3"],
  "encoder.onnx": [HF, 115283854, "8a0ea0e3d1b840b69cbc2feeabbf00e11a7c15ca9acc5928b88788cdaa7917e1"],
  "decoder_joint.onnx": [HF, 25941828, "e6639872668e2707c9af28f59abca759940e5b5d308972df3fa077d25456c9e2"],
  "frontend.npz": [HF, 84342, "905b756e42cb3209653588a3f2a35e0f54e7382dfc37c81154526c905742020a"],
  "tokenizer.model": [HF, 41929, "c822212df292d1f21ed12733a45e5c6dc646e9cb566026f88f47ec7827b6f3a6"],
  "meta.json": [HF, 441, "22a041ce7206149c640053c78f77f450bf4eea01fe0b26c244e3e8d884fa143c"],
} };

const BOB_FILES = {
  "win32-x64": ["bob-windows-x86_64.exe", "926f51f31ba07fb42dbb9ef4cccaa80323bc0e91bfb5cbabfd94590b5611ae26"],
  "linux-x64": ["bob-linux-x86_64", "6f06ef63aec412fdbe7cf381b4dbfe95427f47051e67f36fe069ea12d1b300d8"],
  "darwin-arm64": ["bob-macos-arm64", "7ec6623ae6515b0e7ea1abaf584ede2e182fa41fb5cf9910aec3f364f41893df"],
  "darwin-x64": ["bob-macos-x86_64", "79780966f7efb8d4a2dab74179d3a3ffebe6e615e3ba909250f35f2a099d4b24"],
};
export const BOB = { version: "1.2.1", file: path.join(HOME, "bin", WIN ? "bob.exe" : "bob"), asset: BOB_FILES[`${process.platform}-${process.arch}`],
  url: "https://github.com/Bndrwe/bob/releases/download/v1.2.1/" };

export const CINETIC = { repo: "https://github.com/Leonxlnx/cinetic", commit: "3f7836b6b7b49f09c4b9768d8930b1ca8004164b", dir: path.join(HOME, "cinetic"),
  skill: path.join(HOME, "cinetic", "skills", "cinetic-studio") };

// The lines of one section of requirements.txt
export function requirements(section) {
  let on = false;
  const out = [];
  for (const line of fs.readFileSync(path.join(SKILL, "scripts", "py", "requirements.txt"), "utf8").split(/\r?\n/)) {
    const head = /^#\s*\[(\w+)\]/.exec(line);
    if (head) on = head[1] === section; else if (on && line.trim() && !line.startsWith("#")) out.push(line.trim());
  }
  return out;
}

// Download to file only if the bytes are the expected ones.
export async function download(url, file, sha256, size) {
  if (fs.existsSync(file) && (!size || fs.statSync(file).size === size) && await digest(file) === sha256) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = file + ".part", hash = createHash("sha256");
  let r;
  try { r = await fetch(url); } catch (e) { fail(`could not reach ${new URL(url).host}: ${e.cause?.message ?? e.message}`); }
  if (!r.ok) fail(`${url}: HTTP ${r.status}`);
  try {
    await pipeline(Readable.fromWeb(r.body), new Transform({ transform(c, _, next) { hash.update(c); next(null, c); } }), fs.createWriteStream(part));
    const got = hash.digest("hex");
    if (got !== sha256) fail(`${url} is not the expected file (sha256 ${got}): nothing was installed`);
    fs.renameSync(part, file);
  } finally { fs.rmSync(part, { force: true }); }
  return true;
}
const digest = async file => { const h = createHash("sha256"); for await (const c of fs.createReadStream(file)) h.update(c); return h.digest("hex"); };

// The Codex command line: on PATH, or inside the Windows Store app (its folder cannot be searched, so ask Windows).
export function findCodex() {
  const onPath = run(WIN ? "where" : "which", ["codex"]);
  if (onPath.ok) { const f = onPath.out.trim().split(/\r?\n/).find(x => !WIN || /\.exe$/i.test(x)); if (f) return f; }
  if (!WIN) return null;
  const r = run("powershell.exe", ["-NoProfile", "-Command", "(Get-AppxPackage OpenAI.Codex | Select-Object -First 1).InstallLocation"]);
  const exe = r.out.trim() && path.join(r.out.trim(), "app", "resources", "codex.exe");
  return exe && fs.existsSync(exe) ? exe : null;
}
