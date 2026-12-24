// Command-line options. spec: { name: default }. A boolean default makes a flag; anything else takes a value and
// is read as a number when its default is one. An unknown option is an error, so a typo never passes silently.
import { fail } from "./home.mjs";

export function parse(argv, spec = {}) {
  const pos = [], o = Object.fromEntries(Object.entries(spec).map(([k, d]) => [k, d]));
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { pos.push(a); continue; }
    const eq = a.indexOf("="), key = a.slice(2, eq < 0 ? undefined : eq);
    if (!(key in spec)) fail(`unknown option --${key}. Known: ${Object.keys(spec).map(k => "--" + k).join(" ") || "none"}`);
    if (typeof spec[key] === "boolean") { o[key] = eq < 0 ? true : a.slice(eq + 1) !== "false"; continue; }
    const v = eq < 0 ? argv[++i] : a.slice(eq + 1);
    if (v === undefined) fail(`--${key} needs a value`);
    if (typeof spec[key] === "number") { if (!Number.isFinite(+v)) fail(`--${key} needs a number, got "${v}"`); o[key] = +v; } else o[key] = v;
  }
  return { pos, o };
}
