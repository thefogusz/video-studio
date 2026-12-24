import fs from "node:fs";
import path from "node:path";
import { fail } from "../lib/home.mjs";
import { openProject } from "../lib/project.mjs";

export const help = `font "Prompt:wght@400;700" [project]          bring a Google Font into the project
  Downloads the font files to fonts/ and imports them in film.css, so the film looks the same on every machine and
  renders offline. The name and weights are written as on fonts.google.com; "Family:ital,wght@0,400;1,700" for italics.
  --subsets thai,latin   which scripts (default: Latin and the script of the film's language)
  For a font of your own: put it in fonts/ and write the @font-face yourself. Check that its licence allows video.`;
export const options = { subsets: "" };

const SCRIPT = { th: ["thai"], ja: ["japanese"], ko: ["korean"], ru: ["cyrillic"], uk: ["cyrillic"], el: ["greek"], vi: ["vietnamese"], ar: ["arabic"], he: ["hebrew"], hi: ["devanagari"], lo: ["lao"], km: ["khmer"], my: ["myanmar"] };

export async function main({ pos: [spec, target = "."], o }) {
  if (!spec) fail('name the font: studio font "Prompt:wght@400;700"');
  const { dir, timeline: t } = openProject(target), family = spec.split(":")[0].trim(), file = family.toLowerCase().replace(/\s+/g, "-");
  const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(spec).replaceAll("%20", "+").replaceAll("%3A", ":").replaceAll("%40", "@").replaceAll("%3B", ";").replaceAll("%2C", ",")}&display=block`;
  // Google sends woff2 cut into scripts only to browsers it knows.
  const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" } }).catch(e => fail(`could not reach Google Fonts: ${e.cause?.message ?? e.message}`));
  if (!r.ok) fail(`Google Fonts does not know "${spec}" (HTTP ${r.status}). Check the family's spelling and that it has these weights`);
  const want = o.subsets ? o.subsets.split(",") : ["latin", "latin-ext", ...(SCRIPT[t?.lang?.slice(0, 2)] ?? [])], css = await r.text();
  const faces = [...css.matchAll(/(?:\/\*\s*([\w-]+|\[\d+\])\s*\*\/\s*)?(@font-face\s*\{[^}]*\})/g)].map(m => ({ subset: m[1] ?? "all", css: m[2] }));
  const cjk = faces.some(f => /^\[/.test(f.subset)), keep = faces.filter(f => f.subset === "all" || /^\[/.test(f.subset) || want.includes(f.subset));
  if (!keep.length) fail(`"${family}" has no ${want.join(" or ")}. It has: ${[...new Set(faces.map(f => f.subset))].join(", ")}`);
  const missing = want.filter(s => s !== "latin-ext" && !cjk && !keep.some(f => f.subset === s));
  const folder = path.join(dir, "fonts"), saved = new Map(), out = [];
  fs.mkdirSync(folder, { recursive: true });
  for (const f of keep) {
    const src = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/.exec(f.css)?.[1];
    if (!src) fail("Google Fonts answered in a form this command does not know");
    if (!saved.has(src)) {
      const get = (name, d) => new RegExp(`${name}:\\s*([^;]+);`).exec(f.css)?.[1].trim().replace(/\s+/g, "-") ?? d, name = `${file}-${get("font-weight", "400")}${get("font-style") === "italic" ? "-italic" : ""}-${f.subset.replace(/\W/g, "")}.woff2`;
      const x = await fetch(src);
      if (!x.ok) fail(`${src}: HTTP ${x.status}`);
      fs.writeFileSync(path.join(folder, name), Buffer.from(await x.arrayBuffer()));
      saved.set(src, name);
    }
    out.push(f.css.replace(src, saved.get(src)));
  }
  // Weights fetched on an earlier run stay.
  const sheet = path.join(folder, file + ".css"), faceOf = css => ["font-style", "font-weight", "unicode-range"].map(p => new RegExp(`${p}:\\s*([^;]+);`).exec(css)?.[1].trim() ?? "").join("|"), now = out.map(faceOf);
  const earlier = fs.existsSync(sheet) ? (fs.readFileSync(sheet, "utf8").match(/@font-face\s*\{[^}]*\}/g) ?? []).filter(css => !now.includes(faceOf(css))) : [];
  fs.writeFileSync(sheet, `/* ${family}, from https://fonts.google.com/specimen/${family.replace(/\s+/g, "+")} (its licence is on that page) */\n${[...earlier, ...out].join("\n")}\n`);
  const main = path.join(dir, "film.css"), line = `@import "fonts/${file}.css";`;
  if (fs.existsSync(main) && !fs.readFileSync(main, "utf8").includes(line)) fs.writeFileSync(main, `${line}\n${fs.readFileSync(main, "utf8")}`);
  console.log(`${family}: ${saved.size} files in ${folder} (${[...new Set(keep.map(f => f.subset))].slice(0, 6).join(", ")})${fs.existsSync(main) ? ", imported in film.css" : ""}\nuse it:  font-family: "${family}"`);
  if (missing.length) console.warn(`"${family}" has no ${missing.join(", ")} letters: another font will fill in for them`);
}
