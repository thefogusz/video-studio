# 2.5D: making still pictures live

For films built from illustrations, paintings, photos or generated images: stories, history, mysteries, children's tales,
the world of a product. The page is a film as in `film.md`; this is what to put on it.

A slow zoom on stacked layers reads as a slow zoom. Stills come alive through movement inside the frame: light, air, a
small thing that moves on the word that names it, with its sound.

## 1. Layers first

- Ask for separate depths when the picture is made: something in front, the subject, the middle, the far background, air
  between them. A flat composition cannot be split well afterwards.
- Best to worst: (1) background and every layer made as pictures of their own, from one prompt and one reference, the
  subject on a plain ground; (2) an image editor asked for the background without the subject, and for the subject alone
  on flat grey; (3) a segmentation or depth model on the finished picture, then the hole filled.
- Lay every cut-out over its background and compare with the original: editors give layers back resized. If it does not
  fit, use the whole picture and move something else.
- Save them as `.webp` or `.png` with transparency, about 1.3 times their size on screen, so that a push stays sharp.

## 2. Physical sense

Viewers report these as faults, in any style:

- What stands on painted ground (people, cars, chairs) moves with that ground. Depth comes from things near the camera,
  fog and sky.
- Scale what touches the ground around its feet, or it slides.
- Movement follows the pose: someone walking away gets smaller and rises.
- Poles, walls, door frames and parked cars never bend. Cloth, paper corners, smoke and light may.
- A shadow is as strong as its owner is visible and its light is bright. When the lamp flickers, so does the shadow.
- A lamp that dies darkens the whole area it lit, most near itself. A black blob on the bulb does not.
- A painted beam of light flickers in place. It does not swing.
- What comes from under or behind something needs a clip at that edge.
- Smoke is thin threads from a source. Different people have different faces. Check hands, faces and tools in every shot.

## 3. One shot of 4 to 10 s

One camera move, other than the last shot's, with a slight hand-held drift; two or three things that move; one event of
light or air on a word; the sound of the place, beginning 0.3 to 0.5 s before the cut, and one or two real sounds.

```js
import { ease, noise, openFilm, prog, random } from "./lib/film.js";
const film = await openFilm(), { at } = film, $ = s => document.querySelector(s);
const s2 = at("s2"), s3 = at("s3"), rand = random(7);
const flakes = [...document.querySelectorAll("#s2 .snow")].map(e => ({ e, x: rand() * 1080, v: 90 + rand() * 80, y: rand() * 1920 }));

film.onFrame(t => {
  if (t < s2 || t > s3) return;
  const p = prog(t, s2, s3, ease.move), dx = 5 * noise(t * .25, 1), dy = 4 * noise(t * .22, 2);          // one move, a breathing hand
  for (const [id, depth] of [["#s2 .far", .15], ["#s2 .mid", .45], ["#s2 .who", 1], ["#s2 .near", 1.7]])
    $(id).style.transform = `translate(${(-60 * p + dx) * depth}px, ${dy * depth}px) scale(${1 + .03 * p * depth})`;
  const glow = 1 + .08 * noise(t * 7, 3);                                                                   // the lamp, and all that hangs on it
  $("#s2 .light").style.opacity = .7 * glow; $("#s2 .shadow").style.opacity = .5 * glow;
  for (const f of flakes) f.e.style.transform = `translate(${f.x + 20 * noise(t * .4, f.x)}px, ${(f.y + f.v * t) % 2000 - 40}px)`;
});
```

Every place is worked out from `t`. Nothing is added up from frame to frame, or the film cannot jump to a moment.

## 4. Numbers to start from (1080×1920)

| | | Its sound |
|---|---|---|
| Lamp flicker on everything it lights, from one noise | 5 to 9 a second, ±5 to 10 % | lamp hiss |
| Fog between the layers, faster in front; a gust triples it | 6 to 50 px/s | wind on the gust |
| Track, crane or orbit in place of a push | depths .15 / .45 / 1 / 1.7, subject 40 to 90 px, zoom 4 % at most | |
| Hand-held drift | 3 to 6 px, 0.15 to 0.3° | |
| Lantern or sign swinging from its hook | 2 to 5°, 1.6 to 2.4 s there and back | creak at each end |
| Rain, dust, embers, snow on two or three depths | | rain, room |
| Focus moving from one layer to another: a blurred copy fades in | 0.8 to 1.2 s, arriving on a word | |
| Breathing figure, scaled from the feet | height +0.6 to 1.2 %, every 3.5 to 4.5 s | |
| Cloth (`feDisplacementMap` under a mask) | 3 to 8 px | rustle |
| A shadow crossing a wall | 1 to 2 s | steps |
| Lightning: the lit picture for 2 to 4 frames | | thunder 0.3 to 1.5 s later |
| Door opening, a wedge of light | 25 to 40°, not smoothly | creak |
| Whip to the next shot | 1200 to 1600 px in 6 to 8 frames, `film.blur` | whoosh, loudest on the cut |
| Big reveal | silence for 0.4 to 1 s, then a shake of 18 to 30 px dying in 0.12 s | the hit on its frame |

At most three big hits and three whips in a film.

## 5. What changes with the kind of story

| | Camera | What moves | Light | Accents |
|---|---|---|---|---|
| Mystery, horror | slow, low, never quite still | fog, shadows, a figure that should not be there | one source, dies on bad news | one to three shocks, never on a real victim |
| History | measured tracks and cranes, maps | smoke, flags, crowds, ink | daylight, lamps of the time | stamps, pins, dates |
| Science | clean pushes to the detail | drawings growing, labels, particles that mean something | even | counters, highlights |
| Children | bouncy, overshoots | everything breathes | warm, bright | pops, cartoon sounds |
| Product | orbits, close-ups | its own moving parts, steam, a sweep of light | studio | one reveal, the logo |

Real depth, a turning object or a camera that travels round something is a job for `3d.md`.

## 6. Before rendering the whole film

`studio stills my-film --every 1.5`: in every shot something other than the camera has moved, and every face and tool is
right. `studio qa`: nothing doubled, nothing over the captions. `studio events`: every sound has its cause on screen; then
go the other way through the list and ask which movement would make a noise and has none.
