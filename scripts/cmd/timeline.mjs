import { openProject, warnTimeline } from "../lib/project.mjs";
import { fail } from "../lib/home.mjs";

export const help = `timeline [project]                            resolve timeline.json and print every time
  Writes build/timeline.json (what the page and the mixer read) and build/captions.srt / .vtt.
  --captions   print the caption cues as well`;
export const options = { captions: false };

export async function main({ pos: [target = "."], o }) {
  const t = openProject(target).timeline;
  if (!t) fail("no timeline.json here");
  const rows = [...t.shots.map(s => [s.start, 0, `shot  ${s.id}`, `${(s.end - s.start).toFixed(2)} s`]), ...t.lines.map(l => [l.start, 1, `  say ${l.id}`, `${(l.end - l.start).toFixed(2)} s${l.aligned ? "" : l.file ? " (not aligned)" : " (estimate)"}  ${l.text}`]),
    ...Object.entries(t.names).filter(([k, v]) => v.start === v.end && !t.shots.some(s => s.id === k)).map(([k, v]) => [v.start, 2, `  mark ${k}`, ""]), ...t.sfx.map(c => [c.t, 3, `  sfx ${c.id}`, c.file ?? ""])];
  for (const [at, , name, info] of rows.sort((a, b) => a[0] - b[0] || a[1] - b[1])) console.log(`${at.toFixed(2).padStart(7)}  ${name.padEnd(18)} ${info}`);
  console.log(`${t.duration.toFixed(2).padStart(7)}  end     ${Math.round(t.duration * t.fps)} frames, ${t.size.join("x")} at ${t.fps} fps`);
  if (o.captions) for (const c of t.cues) console.log(`${c.start.toFixed(2)}-${c.end.toFixed(2)}  ${c.text}`);
  warnTimeline(t);
}
