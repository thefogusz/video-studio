import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fail, STUDIO, venvPython } from "../lib/home.mjs";
import { CINETIC } from "../lib/tools.mjs";

export const help = `cinetic [tool | film.py] [arguments]          motion graphics, kinetic type and transitions with Cinetic
  Without arguments: where its guide is and which tools it has. Read that guide before making something with it.
  cinetic fx_preview --sheet fx.png      one of its tools
  cinetic film.py                        your own film: "import stage, fx, motion, kinetic" work in it
  (https://github.com/Leonxlnx/cinetic, installed by "setup --cinetic")`;
export const options = {};
export const raw = true;                                                        // its tools have options of their own

export async function main({ pos: [name, ...args] }) {
  const scripts = path.join(CINETIC.skill, "scripts"), py = venvPython();
  if (!fs.existsSync(scripts) || !py) fail(`Cinetic is not installed: run  ${STUDIO} setup --cinetic`);
  const tools = fs.readdirSync(scripts).filter(f => f.endsWith(".py")).map(f => f.slice(0, -3));
  if (!name) { console.log(`guide:       ${path.join(CINETIC.skill, "SKILL.md")}\nreferences:  ${path.join(CINETIC.skill, "references")}\ntools:       ${tools.join(", ")}\nrun a tool:  ${STUDIO} cinetic fx_preview --sheet fx.png\nyour film:   ${STUDIO} cinetic film.py`); return; }
  const file = tools.includes(name) ? path.join(scripts, name + ".py") : path.resolve(name);
  if (!fs.existsSync(file)) fail(`no such file or tool: ${name}. Tools: ${tools.join(", ")}`);
  const r = spawnSync(py, [file, ...args], { stdio: "inherit", windowsHide: true, env: { ...process.env, PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: [scripts, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) } });
  return r.status === 0;
}
