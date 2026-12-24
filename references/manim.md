# Manim: equations, graphs, algorithms

For explaining mathematics, where one expression turns into the next. Manim Community Edition, Python.

```
python -m venv manim-env
manim-env/Scripts/pip install manim==0.22.1       (bin/ in place of Scripts/ on macOS and Linux)
manim-env/Scripts/manim -ql -r 540,960 scene.py Intro      quick look
manim-env/Scripts/manim -s -qh -r 1080,1920 scene.py Intro   last frame as a picture
manim-env/Scripts/manim -qh -r 1080,1920 --fps 30 scene.py Intro   final
```

The file is written to `media/videos/scene/...`. An environment of its own keeps it apart from the user's other Python.

**LaTeX:** `MathTex` and `Tex` need a LaTeX program (`latex --version`). Without one Manim stops with
`FileNotFoundError: [WinError 2]`. MiKTeX or TeX Live is a large install: ask first. Simple formulas do without:
`Text("a² + b² = c²")`.

```python
from manim import *

config.frame_width, config.frame_height = 9, 16            # a tall film needs a tall stage; leave out for 16:9

class Intro(Scene):
    def construct(self):
        title = Text("ทฤษฎีบทพีทาโกรัส", font="Noto Sans Thai", font_size=72).to_edge(UP, buff=2.6)
        tri = Polygon(ORIGIN, RIGHT * 5, UP * 3.4, color=YELLOW).move_to(ORIGIN)
        rule = Text("a² + b² = c²", font_size=80).next_to(tri, DOWN, buff=1)
        self.play(Write(title), run_time=1.2)
        self.play(Create(tri))
        self.play(FadeIn(rule, shift=UP * .3))
        self.wait(1)
        self.play(Indicate(rule[:2], color=BLUE))          # a²
        self.wait(2)
```

- One idea at a time. New things arrive while the old ones stay for context, then clear the stage on purpose.
- Transform, do not replace: `TransformMatchingTex` and `ReplacementTransform` show how one line becomes the next. That is
  the lesson.
- The same quantity keeps its colour in the text, the formula and the drawing.
- About 1 s a movement, 1 to 2 s of rest after a key point.
- One small class per beat, joined later (`footage.md`): quicker to change than one long scene.
- `-r` alone does not make a tall stage: without the `config` line everything sits small in a band across the middle.
- Thai goes into `Text` with a font that is installed. `Tex` and `MathTex` cannot write it. Boxes mean that the font name
  is wrong.

## With the studio

The voice first: `studio timeline my-film` gives the length of every line; set `run_time` and `wait` from it. Then use the
clip as a picture in a film (`studio frames Intro.mp4 my-film`), or lay the mix under it as `cinetic.md` shows.
