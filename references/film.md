# The film: its clock, its page, its motion

Read this when you build the picture of a film made from nothing. The story comes first (`direction.md`).

```
my-film/
  timeline.json     the clock: voice lines, marks, shots, sounds, music, captions
  film.html         the stage: one <section class="shot" id="s1"> per shot, and #cap
  film.css          the look; imports fonts/
  film.js           the motion, hung on names from timeline.json
  lib/              the runtime (film.js, timeline.js, thai.js, gsap.min.js); leave it alone
  fonts/ img/ audio/{voice,sfx,music}/
  build/            made by the tools: never edit
  work/ out/        stills and checks; finished films, film_v001.mp4, film_v002.mp4 ...
```

## timeline.json

```json
{
  "title": "ทำไมเข็มนาฬิกาหมุนไปทางขวา", "size": [1080, 1920], "fps": 30, "lang": "th",
  "voice": { "start": 0.3, "gap": 0.3, "lines": [
    { "id": "ask", "text": "ทำไมเข็มนาฬิกาทั่วโลก ต้องหมุนไปทางขวา" },
    { "id": "sun", "text": "ก่อนมีนาฬิกา คนดูเวลาจากเงาของไม้", "gap": 0.5 },
    { "id": "south", "text": "แต่ที่ซีกโลกใต้|เงาหมุนกลับด้าน", "caption": false } ] },
  "words": ["โบลิเวีย"],
  "marks": { "right": "ask:ขวา", "flip": "south:กลับด้าน - 2f" },
  "shots": [ { "id": "s1", "at": 0 }, { "id": "s2", "at": "sun - 0.1" }, { "id": "s3", "at": "south - 0.1" } ],
  "tail": 1.6,
  "sfx":  [ { "id": "turn", "at": "flip", "align": "peak", "make": "a slow heavy whoosh" } ],
  "beds": [ { "id": "desert", "from": "s2", "to": "s2", "make": "a light dry wind over sand dunes" } ],
  "music": [ { "id": "theme", "score": { "mood": "curious", "end": "south.end + 0.3" } } ],
  "captions": { "mode": "phrase" },
  "mix": { "music": -28 }
}
```

| Field | Meaning |
|---|---|
| `voice.lines[]` | `text`, `gap` before it (seconds after the last word of the line before), or a fixed `at`; `gain` in dB; `file` when it is not `audio/voice/<id>.wav`; `"caption": false` when the picture already shows its words |
| `[[Steam\|สตีม]]` in a text | shown \| spoken |
| `\|` alone in a text | a caption must break here |
| `words` | names that must stay whole, in the captions and wherever `splitWords` and `keepWords` are used |
| `marks` | your own names for moments; they snap to whole frames |
| `shots[]` | `id` and `at`; a shot lasts until the next one starts |
| `tail` or `duration` | seconds after the last word, or the whole length (needed when there is no voice) |
| `captions` | `mode` phrase, pop or none; `max` characters a cue |

**A time** is a number of seconds or an expression, with spaces around the sign:

| Write | Means |
|---|---|
| `"hook"` `"hook.end"` `"hook.mid"` | start, end or middle of a line, a shot or a mark |
| `"hook:เงา"` `"hook:เงา#2"` | the moment that word starts in the line; its second occurrence |
| `"s2 - 3f"` `"hook.end + 0.4"` | frames, seconds |
| `"end - 1.2"` | counted from the end of the film |

`studio timeline my-film` prints them all and names the mistake when one cannot be read. Every command that takes a time
(`stills`, `render --from`, ...) reads the same expressions.

## film.js

```js
import { captions, ease, openFilm, prog, splitWords, spring } from "./lib/film.js";

const film = await openFilm(), { tl, at } = film, $ = s => document.querySelector(s);

// GSAP, on the film's paused timeline: position = a named time
tl.from(splitWords($("#s2 h1")), { y: 60, opacity: 0, duration: .45, ease: "power3.out", stagger: .06 }, at("sun"));

// or a plain function of t: anything that moves all the time or follows a formula
film.onFrame(t => {
  const turn = prog(t, at("flip"), at("flip") + .5, ease.move);                // 0 to 1 between two times
  $("#dial").style.transform = `rotateY(${turn * 180}deg) scale(${1 + .06 * spring(t - at("right"), { damping: .5 })})`;
});

film.blur("flip", "flip + 0.4");                                               // real motion blur, only here
captions(film, $("#cap"));
film.start();                                                                  // last line, always
```

| From the runtime | |
|---|---|
| `film.at("hook:เงา + 2f")` | seconds |
| `film.shot(id)`, `film.line(id)`, `film.charAt(line, i)` | `{ start, end }`; the moment character i is spoken (typing along with the voice) |
| `film.onFrame(t => ...)` | called for every frame, in any order. May return a promise |
| `film.sequence(img, { pattern, count, fps, start, loop, frame })` | numbered pictures on an `<img>`: 3D renders, footage. `frame: t => n` plays them your way |
| `film.blur(from, to, samples)` | motion blur made of several real moments |
| `prog(t, a, b, ease)`, `pulse(t, a, b)`, `spring(t, { damping, settle })`, `stepped(t, 12)` | 0 to 1; 0 to 1 to 0; a spring in closed form; held on 12 pictures a second (paper, stop motion) |
| `ease.enter / exit / move / drop`, `bezier(...)` | the curves below |
| `noise(t, seed)` | wanders between -1 and 1, the same way on every run: drift, flicker, breathing |
| `const r = random(7); r()` | chance: each call gives the next number from 0 to 1, the same row on every run. Draw them once at the start, never inside `onFrame` |
| `clamp(x, a, b)`, `lerp(a, b, k)` | keep within limits; mix two numbers |
| `splitWords(el, { keep })`, `fitText(el)`, `keepWords(el)` | words as spans (Thai by dictionary); shrink to fit; protect Thai text you add later |
| `<section class="shot" data-lead=".3" data-trail=".3">` | keeps a shot on screen before and after its own time, for a transition that shows both |

Canvas, SVG and WebGL work: draw them inside `onFrame` from `t`. CSS animations that are there when the film starts are
stepped with the film clock; transitions, and animations that a class switches on later, are not, and `render` names them.

A `<section class="shot">` is on screen during its shot. A film may also be one world with a camera: no sections, one
wrapper around the layers, and the camera moved between the names in time, `prog(t, at("s2") - .4, at("s2") + .4, ease.move)`.

## Where things may stand (1080 x 1920)

TikTok, Reels and Shorts together cover the top 14 %, the bottom 35 %, 6 % on the left and 14 % on the right. Text
lives inside x 65 to 928, y 270 to 1248. Pictures fill the whole frame. `qa` checks text; `preview` shows the zones (S).

- One place to read. Titles and captions that take turns in one spot beat a title at the top, a picture in the middle
  and captions below: the eye should not travel. Say it once: a line whose words are the title gets `"caption": false`.
- Sizes at 1080 wide: title 84 to 140 px, caption 62 to 96 px, nothing under 34 px. Then `stills --phone`.
- Thai: `line-height` 1.45 or more, no `letter-spacing`, font of its own in the project (`thai.md`).
- The first frame is what a feed shows before the film plays: a full picture, never an empty stage.

## Motion

| | |
|---|---|
| Things arriving | `ease.enter` (.16, 1, .3, 1), 0.3 to 0.6 s |
| Things leaving | `ease.exit` (.7, 0, .84, 0), about two thirds of the time they took to arrive |
| From one place to another | `ease.move` (.65, 0, .35, 1) |
| How long | grows with the square root of the distance: 0.3 s for 200 px, 0.6 s for 800 px |
| A row of things | 0.04 to 0.12 s apart, under 0.5 s in all |
| Overshoot | none for a calm or costly look, 5 to 10 % for "done!", 15 to 25 % for toys. `back.out(0.9)` 3 %, `(1.17)` 5 %, `(1.7)` 10 %, `(2.17)` 15 %. Springs: `damping` 1 text, .8 cards, .5 characters |
| Wind-up | 0.1 to 0.2 s the other way before a big move |
| To be read | 0.3 s a word plus 0.5 s |
| On a word | the change starts 0 to 3 frames before the word, never after it. A reveal stays hidden until its word |
| After a punch line | 0.8 to 1.5 s with nothing new |

- One thing asks for attention at a time. When everything moves, nothing is seen; when nothing moves for 3 s, the
  viewer leaves. A slow push (3 % over the shot) keeps a still shot alive.
- Never a straight fade as the only idea. Things come from somewhere: from the sun, from behind the wall, out of the
  last shot.
- Shots connect. Carry one shape, colour or direction across the cut (a clock face that becomes the sundial), or cut
  hard on the word. Two or three kinds of transition in a film, not nine.
- A camera is a transform on a wrapper around the layers. Fastest move that can still be followed: about 2.5 frame
  widths a second.

## Things made elsewhere

| | |
|---|---|
| Footage | `studio frames clip.mp4 my-film --from 3 --to 8` then `film.sequence`. A browser cannot step a `<video>` exactly |
| 3D | `studio 3d lamp.pipe my-film` (`3d.md`) |
| Cinetic, Manim, Remotion | render a clip there, then `studio frames`; or keep the film page as the overlay: `studio render my-film --alpha` |
| Lottie | `lottie.md`; past its last frame it draws nothing, so hold the last one |
| HyperFrames | its renderer opens the same page: the runtime answers `hf-seek` |

Any other page renders too when it sets `window.DURATION` and `window.seek = t => ...`: `studio render page.html`.

## Traps

- **An element used twice** pops: `fromTo(..., { immediateRender: false })` leaves it visible from its first use. Put
  `tl.set(el, { opacity: 0 }, start)` before it. `qa` calls this DOUBLE.
- **State between frames** (`x += 1`, "if not yet shown") breaks when frames are drawn by several browsers. Work out
  everything from `t`.
- **`tl` returned from a function** hangs an `await`: a GSAP timeline is a thenable. Use braces.
- **A selector like `#s2 img`** also hits the overlay you add later. Give things ids.
- **Depth and feet:** what stands on the ground moves and scales with the ground, around its feet.
- **A light that goes out** darkens everything it lit, drawn marks included.
- **`clip-path` switched on and off** makes the browser redraw the whole frame, and one browser may draw it a frame
  late. Keep it on and animate its values.
- Text in SVG is not protected against breaks and does not wrap: place it line by line.

## Render and repair

```
studio render my-film --draft                      half size, to judge motion
studio render my-film                              out/film_v001.mp4: H.264 yuv420p, BT.709, AAC, -14 LUFS
studio render my-film --from s3 --to s4 --into film_v001.mp4     that part of film_v001 again, as film_v002
studio render my-film --alpha                      no background: ProRes 4444 .mov, or name a .webm
studio render my-film --scale 2                    4K from the same page
studio render my-film --gpu                        drawn and encoded by the graphics card (not with --alpha)
```

It opens the page first, checks that frames do not depend on the order of seeking, then draws with as many browsers as
the free memory allows, and encodes once. Until it is finished it works in a folder, `out/film_v002.part`; one that a
stopped render left behind is cleared by the next.

As a guide, on a desktop with 16 threads 641 frames of 1080 x 1920 took 23 s with two browsers and nothing else running,
and 65 s with three beside a game and other jobs. Windows 11 keeps the work of a window that is not in front on the small
cores, which about doubles the time. Motion blur multiplies the time of the stretch that uses it.

`--gpu` is faster with one browser than the usual way with four: with an RTX 2070 SUPER, 361 frames of type took 3.5 s
instead of 6.5, and 3214 frames of WebGL 2 min 45 s instead of 3 min 29 s, or 7 min 33 s where memory allowed only one.
The page is drawn into a canvas on the card, and the card's own encoder makes the film. First two moments of every shot,
or 16 across the film, are drawn both ways and compared. Where one differs, or the computer has no such card, `render`
says why and photographs every frame as usual. Known to differ: a box in 3D whose back is hidden, and `backdrop-filter`.
What shows only between those moments is not compared: look at the finished film, and if something is wrong there,
`--gpu --format png` takes photographs with the help of the card. The film looks the same, and its file came out a
quarter larger for type and a fifth smaller for film grain. An edge may lie half a pixel away from where `stills` shows
it. The page needs a `#stage`. A part goes `--into` a film by whoever encoded that film, with or without `--gpu`.
