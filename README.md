# video-studio

A skill for **Claude Code** and **Codex** that makes and edits video on your own computer: story, voice, picture, sound,
captions, checks. Films are written as code, so every frame can be looked at, repaired and rendered again.

It makes narrated Reels and Shorts, story films, explainers, ads, kinetic type, logo reveals and moving illustrations
from nothing. It also cuts talking heads, captions footage, reframes to 9:16 and checks finished files. Thai works
throughout: speech, word breaks, captions, fonts.

## How it works

```
 timeline.json ── one clock: voice lines, words, shots, sounds, music, all by name
      │
      ├─ voice, align ....... when is every word spoken (Thai and other languages, offline)
      ├─ film.html/.js ...... the picture, hung on those names; GSAP, canvas, SVG, WebGL
      ├─ 3d, cinetic ........ ray-traced props (Bob), motion graphics (Cinetic), as pictures in the film
      ├─ sfx, score, mix .... effects from words (earshot or Codex), music composed in code, a measured mix
      │
      ├─ preview, stills, qa, events ....... look at it, scan it, before rendering
      └─ render ── out/film_v001.mp4 ── verify ... the finished file, measured
```

Give it a new voice take and every shot, caption and sound moves along. Change one scene and only that part is rendered
again; the other frames stay as they were, bit for bit.

## Install

```
npx skills add thefogusz/video-studio -g -a claude-code codex
```

or clone it into `~/.claude/skills/video-studio` (Claude Code) or `~/.codex/skills/video-studio` (Codex).

It needs **Node 20.11 or newer**, **Python 3.11 or newer** and a full build of **ffmpeg 5.1 or newer** (Windows:
`winget install Gyan.FFmpeg`, macOS: `brew install ffmpeg`, Linux: your package manager). Then, once per computer:

```
node scripts/studio.mjs doctor          what is there, what is missing
node scripts/studio.mjs setup --thai    1.1 GB, into ~/.video-studio
```

| Option of `setup` | Adds | Size |
|---|---|---|
| (always) | Chromium, GSAP, the mixer, sound effects | 770 MB |
| `--thai` | Thai speech recognition, Thai words | 370 MB |
| `--whisper` | speech recognition for other languages | 220 MB and a model |
| `--3d` | Bob: small 3D things from a text file | 1 MB |
| `--cinetic` | Cinetic: motion graphics without After Effects | 165 MB |
| `--all` | all of these | 1.5 GB |

Nothing goes on PATH, and `VIDEO_STUDIO_HOME` moves the folder to another drive. Your agent asks before it installs.

## Use

Say what you want: "make a 20 second vertical explainer about why clocks turn right", "ตัดช่วงเงียบในคลิปนี้แล้วใส่ซับไทย".
The agent reads `SKILL.md` and drives these commands. You can run them too, `studio` being `node scripts/studio.mjs`:

| | |
|---|---|
| `new` `font` | start a film; bring its fonts into the project |
| `voice` `align` `timeline` | speak a stand-in or cut a real take; time every word; print every moment and caption |
| `preview` | play it in the browser, click to leave notes |
| `stills` `qa` `events` | pictures of any moment; text in the way, under app buttons, too small; which sound belongs to what |
| `sfx` `score` `mix` | effects and ambience from words, music that lands on the film's moments, the mix and its stems |
| `render` `verify` | the finished file, or only a part of it; its picture, sound, timing and speech measured |
| `transcribe` `captions` `recut` | footage: what is said, subtitles, pauses and fillers out, vertical, timelines for editors |
| `frames` `3d` `cinetic` | footage, 3D and motion graphics as pictures in a film |

`studio help <command>` explains one. Recordings and subtitles of your own are not written over unless you ask for it, and
every finished film gets the next version number.

## What it costs

Everything above runs on your computer for nothing. Three things do not, and the agent asks first: paid services (voices,
stock, generated pictures), sounds and pictures from Codex (they count towards your ChatGPT plan), and online voices
(they send your script to a company).

## Layout

```
SKILL.md                what the agent reads first: routes, steps, rules
references/             the craft, one file per subject, read when needed
scripts/studio.mjs      the one entry; scripts/cmd one file per command, scripts/lib shared parts
scripts/py, scripts/win the mixer, music, speech recognition; Windows voices
assets/film             the start of every film and its runtime
tests/                  node --test
agents/openai.yaml      name and first prompt for Codex
CREDITS.md              tools, licences, sources
```

## Coming from version 1

A page with `window.seek(t)` and `window.DURATION` still works: `studio render page.html out/film.mp4 --size 1080x1920`.
The loose scripts became commands:

| Version 1 | Now |
|---|---|
| `render_html.mjs`, `render_fast.mjs` | `render` |
| `splice.py` | `render --from --to --into` |
| `stills.mjs` | `stills` |
| `qa_scan.mjs` | `qa` |
| `extract_events.mjs`, `check_sfx.py` | `events`, which knows the film's sounds from `timeline.json` |
| `thai_words.py` | part of `transcribe` and `captions` |

## Tested, and not

By running it, on Windows 11 with Node 25, Python 3.11 and ffmpeg 9, in December 2026:

- Whole films from an empty folder to a measured MP4, in Thai (21 s, 1080×1920) and in English: voice, captions, effects,
  music composed in code, two recordings made by Codex, a change to one scene of a finished film.
- Footage: talking takes cut, made vertical, captioned; files with uneven frames, HDR, without sound, with sound that
  starts late, WebM from a screen recorder, odd sizes; timelines for editors.
- Narration read in one go, up to 30 lines, cut into its lines, with lines missing, broken off and said twice.
- Every command, `setup --all` into an empty folder, and the examples in the guides, Remotion and Manim among them. Thai
  names for every folder, the one with the tools too.
- Colours of the finished file at most 2 of 255 away from the page. Loudness within 0.05 LU of ffmpeg's own meter. Half of
  the words timed to within 28 to 41 ms in Thai, on three synthetic voices, and 42 to 49 ms in English, on one.
- `render --gpu` with an NVIDIA RTX 2070 SUPER: text (Thai too), filters, blend modes, masks, SVG, canvases, WebGL, 3D
  transforms and iframes held against photographs, and all 3214 frames of a film in WebGL against the same film rendered
  the usual way: 0.4 of 255 apart on average.
- Agents that had never seen it made a film and a recut with `SKILL.md` and the guides it names.

Not tested: macOS and Linux; graphics cards by AMD and Intel (`render --gpu` compares before it starts, and goes the usual
way where the card cannot); ffmpeg older than 9; the timelines opened in Premiere, Resolve or Final Cut; real people
(every take was a synthetic voice) and noisy rooms; paid voices. How anything sounds has been measured, not judged by a
listener.

`npm test` runs the checks that stay: about a minute and a half, without the picture and sound part where `setup` has not
been run.

## Licence

MIT. Tools and sources: `CREDITS.md`.
