# Cinetic: motion graphics in place of After Effects

[Cinetic](https://github.com/Leonxlnx/cinetic) (MIT) draws with Skia from Python: kinetic type, glows, blurs, particles,
light, shape and layer transitions, real motion blur. No After Effects, no licence, no window. `studio setup --cinetic`
installs it.

| Take Cinetic | Take a film (`film.md`) |
|---|---|
| launch films, title sequences, logo reveals, showreels | narrated stories, explainers, anything with many words on screen |
| type as the picture, heavy effects, transitions that change one thing into another | pictures, footage, 3D, captions tied to a voice |
| one strong passage inside another film | the whole of it, with sound, preview and checks |

## Before the first line

`studio cinetic` prints where its own guide lies. Read that `SKILL.md` and, before a storyboard, `references/effects.md`;
then what the guide sends you to for the kind of film. Its tools: `studio cinetic fx_preview --sheet fx.png` shows every
effect on one sheet, `rhythm` and `tempo` listen to music, `review` looks at a finished file.

Its taste is strong: sans serif only, no heavy type, 1920×1080 at 60 frames. The user's brief comes first, then the
project's own style, then Cinetic's.

## With the studio's clock and sound

`studio timeline my-film` writes `build/timeline.json` with every time in seconds. Read it, and picture and sound share
one clock:

```python
# my-film/opening.py     studio cinetic opening.py "C:/Windows/Fonts/LeelaUIb.ttf" opening.mp4
import json, sys
import numpy as np, skia
import kinetic, lettering, stage

names = json.load(open("build/timeline.json", encoding="utf-8"))["names"]
at = lambda name: names[name]["start"]
W, H, FPS = 1080, 1920, 30
word = lettering.shape(sys.argv[1], "เงา หมุน กลับด้าน").place(120, W / 2, H / 2, align=.5, center_ink=True)
phrase = kinetic.Phrase(word)                                   # one group for every word between spaces
px = np.empty((H, W, 4), np.uint8); surface = skia.Surface(px)   # draws straight into numpy: 4 times faster than a snapshot
groups = [at("s5"), at("s5") + .3, at("flip")]

def scene(t, frame):
    canvas = surface.getCanvas(); canvas.clear(skia.Color(31, 42, 92))
    for g in phrase.read(t + at("s5"), groups, half=.05, offset=(0, 60)):
        g.draw(canvas, skia.Color(255, 246, 227))
    return px[..., 2::-1].copy()

stage.render(scene, sys.argv[2], at("s6") - at("s5"), W, H, FPS, samples=4)
```

- The whole film in Cinetic: render the picture, then lay the studio's mix under it:
  `ffmpeg -i picture.mp4 -i build/mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -movflags +faststart out/film_v001.mp4`,
  and `studio verify my-film`.
- One passage inside a film: `studio frames opening.mp4 my-film` turns it into pictures for `film.sequence`.

## Worth knowing

- Thai is drawn correctly (HarfBuzz). `kinetic` divides at spaces, so put them where the groups shall be. Give it a font
  file that has Thai.
- Colours are `skia.Color(r, g, b)`. Files come out as H.264, tagged BT.709.
- At 1080×1920 a frame took about 30 ms with one sample, 130 ms with four, on 16 threads.
- `stage.finish` mixes and measures a sound track of its own. Use either that or the studio's mix.
- An After Effects user who needs layers: `nle-handoff.md`.
