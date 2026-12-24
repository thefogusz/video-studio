---
name: video-studio
description: >-
  Use when the user wants to make, direct, edit, cut, caption, animate, voice,
  score, render or check a video, even if they name no tool: narrated
  Reels/Shorts/TikToks, story films, explainers, ads, motion graphics, kinetic
  type, logo reveals, talking-head recuts, silence removal, subtitles (Thai
  included), 9:16 reformatting, sound effects, music or voice-over for a film,
  small 3D props, moving illustrations (2.5D parallax), storyboards, shot
  lists, checking a finished file, or a handoff to Premiere, Resolve, Final
  Cut or After Effects. Thai triggers: ทำวิดีโอ, ทำคลิป, คลิปสั้น,
  คลิปเล่าเรื่อง, ตัดต่อ, ตัดคลิป, ต่อคลิป, ตัดช่วงเงียบ, ทำซับ, ใส่ซับ, แอนิเมชัน,
  โมชันกราฟิก, ตัวหนังสือวิ่ง, เรนเดอร์, กำกับ, อาร์ตไดเรกชัน, สตอรี่บอร์ด, ช็อตลิสต์,
  ซาวด์, เอฟเฟกต์เสียง, เพลงประกอบ, เสียงพากย์, พารัลแลกซ์, ภาพวาดขยับ, ฮุก,
  ปกคลิป, แคปชันโพสต์.
---

# Video Studio

A film is a folder with one clock. `timeline.json` names every moment once; the picture (a web page), the captions,
the effects and the music all read their times from it, so a new voice take moves everything. The page can be put at
any moment, so every frame can be looked at before it is rendered.

`studio` below stands for `node "<folder of this file>/scripts/studio.mjs"`. `studio help <command>` prints a
command's options: read it before the first use of that command. The files in `references/` are the craft.

## First use on a machine

`studio doctor` lists what is there, what is missing and the command that adds it. It needs Node 20.11+, Python 3.11+
and a full ffmpeg build. `studio setup` puts the rest into `~/.video-studio`: 770 MB, `--thai` 370 MB more, `--all`
1.5 GB. Tell the user the size and the place, and wait for a yes before running it. `VIDEO_STUDIO_HOME` moves it to
another drive.

## Pick the route

| The user wants | Do | Read |
|---|---|---|
| A film from nothing: narrated Reel, story, explainer, ad, kinetic type, logo | "Make a film" below | `direction.md`, then `film.md` |
| Their footage tightened, trimmed, joined, made vertical, sped up | "Cut footage" below | `footage.md` |
| Subtitles on a finished video | `transcribe`, `captions` | `captions.md` |
| A script read aloud, a take cut into lines | `voice`, `align` | `voiceover.md` |
| Anything with Thai text or speech | | `thai.md` |
| Effects, ambience, music, a mix | `sfx`, `score`, `mix` | `sound.md` |
| A small 3D object (instead of Blender) | `3d` | `3d.md` |
| Launch-film type, shader transitions (instead of After Effects) | `cinetic` | `cinetic.md` |
| Paintings, photos or generated stills that move | a film | `parallax-2.5d.md` |
| The pictures themselves generated | | `ai-images.md` |
| A React template with many variants | Remotion | `remotion.md` |
| An animation file for an app or a site | Lottie | `lottie.md` |
| Equations, graphs, algorithms | Manim | `manim.md` |
| To finish in Premiere, Resolve, Final Cut, After Effects | `recut --xml`, stems, `--alpha` | `nle-handoff.md` |
| A file checked, a cover, post text, a clean-up | `verify` | `delivery.md` |
| A ready style for narrated story Reels (offer it, never impose it) | | `preset-narrated-reel.md` |

A plain trim, resize or join needs only `footage.md`: skip direction. Mixed jobs go in this order: direction, voice,
picture, cut, sound, captions, final check. Every cut moves what comes after it.

## Make a film

1. **Story.** `direction.md`: one idea, the last line, the script, a shot list. When it is the user's story or brand,
   show the script and one still of the look before building the rest.
2. **Folder.** `studio new my-film --lang th --size 1080x1920 --fps 30`. Write the script into `voice.lines` in
   `timeline.json`: one thought a line, each with an `id`.
3. **Voice.** `studio voice my-film` speaks the lines with the computer's own voice and finds the time of every word.
   It is a stand-in for timing. The real take goes to `audio/voice/<id>.wav`, or `--take one-long-file.wav`.
4. **Clock.** Hang `shots` and `marks` on words: `"at": "hook:เงา - 0.1"`. `studio timeline my-film --captions` prints
   every time and every caption: fix bad caption breaks here, with a `|` in the line.
5. **Picture.** `studio font "Prompt:wght@500;800" my-film`, then `film.html`, `film.css`, `film.js` (`film.md`).
6. **Look.** `studio stills my-film`, and open the sheet it names. `--around "hook:เงา"` shows a move frame by frame,
   `--phone` what a phone shows. Fix and look again until nothing on the sheet needs an excuse.
7. **Sound.** `studio events my-film` lists what happens on screen: that is where effects belong. Describe effects,
   beds and music in `timeline.json`, then `studio sfx my-film`, `studio score my-film` and `studio mix my-film`
   (`sound.md`).
8. **Scan.** `studio qa my-film --fps 30` and `studio events my-film --sounds`. Fix every line that starts with a word
   in capitals; read the hints.
9. **Show.** `studio preview my-film` (run it in the background) plays it with sound. The user clicks on the picture
   to leave notes in `notes.json`; `studio stills my-film --notes` photographs them.
10. **Render.** `studio render my-film --draft` to judge motion, then without `--draft`: `my-film/out/film_v001.mp4`.
    On a computer with a graphics card add `--gpu`: one browser is then faster than four without it. Where the
    card cannot, it says why and goes on.
    Late change: `studio render my-film --from s3 --to s4 --into film_v001.mp4` draws only that part again, copies
    every other frame from the film named, and writes the next version.
11. **Verify.** `studio verify my-film`, then look at `studio stills my-film/out/film_v001.mp4 --every 1`.
12. **Hand over** the file, the project folder, what was checked and what was not (`delivery.md`). With the computer's
    stand-in voice it is a draft, and `verify` says so: name the lines that still need a real voice.

## Cut footage

```
studio transcribe take.mp4 --lang th         writes take.words.json: correct names and typos in it
studio recut take.mp4                        writes take.cuts.json: what goes and why; set "keep" where it is wrong
studio recut take.mp4 --render --punch 1.08  take_cut_v001.mp4, with its own transcript; prints where the joins are
studio captions take_cut_v001.mp4            prints every caption: read them, mend words and breaks in the transcript
studio captions take_cut_v001.mp4 --burn     take_cut_v001_sub_v001.mp4
studio verify take_cut_v001_sub_v001.mp4
```

Show the user the dropped sentences before rendering when what was said matters.

## Rules on every route

- **Look, then report.** `qa`, `events` and `verify` say what can be measured. Open the pictures as well, and name what
  was checked, what was not, and what you could not judge.
- **Nobody has listened.** You cannot hear. Give the measurements, never a verdict on how it sounds, and ask the user
  to listen once before it is published.
- **A time has one home.** A number of seconds typed into `film.js` is a copy that will drift: name the moment in
  `timeline.json` and use `at("name")`.
- **A frame depends on t alone.** No `setTimeout`, `requestAnimationFrame`, `Date`, `Math.random()` or playing
  `<video>`. `render` tests this and stops when a frame changes with the order of seeking.
- **Originals are never changed, renders are never overwritten.** Work in the project folder; names get versions.
- **Proof-read.** Speech models get names, numbers and Thai spelling wrong. Read a transcript before it is on screen.
- **Stop only what you started.** Never end every `node` or `python` process.

## Ask first

Everything runs on this computer and is free, except:

| What | Why ask |
|---|---|
| `studio setup` | installs 0.8 to 1.5 GB |
| Paid services (voices, pictures, video, music, stock) | say the price for this size and this number of takes; one take first. `studio score` composes music for nothing |
| `"with": "codex"` in `timeline.json`, pictures made by Codex | uses up the limits of the user's ChatGPT plan |
| `voice --engine edge`, any online service | sends the user's words or files to that company |

## When something goes wrong

| You see | Do |
|---|---|
| `ORDER`, "changes with the order of seeking" | something at the place it names keeps count between frames or uses a clock or chance: make it a function of `t` |
| "moves by a CSS transition" | a transition runs on the wall clock: move the thing in `film.onFrame` or with `tl` |
| "alignment is out of date" | `studio align my-film` |
| "the recording says something else" | read both lines; if it is only a name, write `[[Steam\|สตีม]]`: shown, then spoken |
| "not found in the take" | the line is not in that recording: record it alone as `audio/voice/<id>.wav` |
| A caption breaks a name or a phrase | `"words": ["เกมสแลช"]` in `timeline.json`; a `\|` in the line forces a break |
| `ORPHAN` | a sound with nothing on screen: move it to an event or drop it. Off-screen on purpose: `"offscreen": true` |
| "earshot makes no ..." in the answer of `sfx` | describe the thing itself, take another `design`, or `"with": "codex"` |
| Letters change on another machine | the font is not in the project: `studio font` |
| Motion looks torn or steppy | `film.blur(from, to)` on the fast stretch; check with `stills --around` |
| Rendering is slow | `--gpu`, or without a graphics card `--format jpeg` for photos and grain. `--draft` while working, blur only where it is fast |
| "so the frames are photographed instead" | nothing is wrong with the film: it only takes longer. The line says what the card draws differently, and where |

Credits and licences of the tools and ideas: `CREDITS.md`.
