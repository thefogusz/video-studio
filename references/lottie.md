# Lottie: an animation file for an app or a website

For a small file that scales and can react to a user, or that somebody will open in After Effects. When a video is
wanted, make a film (`film.md`).

## The file

```json
{ "v": "5.7.0", "fr": 30, "ip": 0, "op": 90, "w": 512, "h": 512, "nm": "pulse", "assets": [],
  "layers": [{
    "ddd": 0, "ind": 1, "ty": 4, "nm": "dot", "ip": 0, "op": 90, "st": 0, "sr": 1,
    "ks": {
      "o": { "a": 0, "k": 100 }, "r": { "a": 0, "k": 0 }, "p": { "a": 0, "k": [256, 256, 0] }, "a": { "a": 0, "k": [0, 0, 0] },
      "s": { "a": 1, "k": [
        { "t": 0,  "s": [60, 60, 100],   "o": { "x": [0.33], "y": [0] }, "i": { "x": [0.67], "y": [1] } },
        { "t": 45, "s": [100, 100, 100], "o": { "x": [0.33], "y": [0] }, "i": { "x": [0.67], "y": [1] } },
        { "t": 90, "s": [60, 60, 100] } ] }
    },
    "shapes": [{ "ty": "gr", "nm": "circle", "it": [
      { "ty": "el", "p": { "a": 0, "k": [0, 0] }, "s": { "a": 0, "k": [200, 200] } },
      { "ty": "fl", "c": { "a": 0, "k": [0.98, 0.36, 0.25, 1] }, "o": { "a": 0, "k": 100 } },
      { "ty": "tr", "p": { "a": 0, "k": [0, 0] }, "a": { "a": 0, "k": [0, 0] }, "s": { "a": 0, "k": [100, 100] }, "r": { "a": 0, "k": 0 }, "o": { "a": 0, "k": 100 } }] }]
  }] }
```

- `fr` frames a second, `ip` and `op` first and last frame. Layer `ty`: 4 shape, 0 composition, 1 solid, 2 picture, 3 null,
  5 text. Turn text into shapes: fonts do not travel.
- `ks`: `o` opacity, `r` rotation, `p` place, `a` anchor, `s` scale in percent. `"a": 1` means it has keys.
- Easing: `o` leaves this key, `i` arrives at the next. 0.33/0 to 0.67/1 is a soft start and stop.
- Colours are 0 to 1. Shapes: `el`, `rc`, `sh` path, `fl` fill, `st` stroke, `tm` trim (a line that draws itself), `gr` group,
  whose last item is its own transform `tr`.

## Making one

1. List the movement: what, which property, from frame, to frame, easing.
2. Write a small script that builds the JSON. By hand it goes wrong.
3. Look at it as a film. Put `lottie.min.js` (lottie-web 5.13.0, MIT, from npm) beside this page:

```html
<!doctype html><body style="margin:0"><div id="stage" style="width:512px;height:512px"></div>
<script src="lottie.min.js"></script>
<script type="module">
  const data = await (await fetch("pulse.json")).json(), box = document.querySelector("#stage");
  const anim = lottie.loadAnimation({ container: box, renderer: "svg", loop: false, autoplay: false, animationData: data });
  window.DURATION = anim.totalFrames / anim.frameRate;
  window.seek = t => anim.goToAndStop(Math.min(t * anim.frameRate, anim.totalFrames - .01), true);   // at the very end it draws nothing
</script>
```

   `studio stills page.html --every 0.3 --size 512x512` to look at it, `studio render page.html out/pulse.mp4 --size
   512x512` for a video, with `--alpha` a transparent `.mov` or `.webm`.
4. Try it in the player it is meant for. Every player leaves something out, often effects, expressions and some masks.

Few layers, no pictures, no expressions, under 100 KB. An elaborate illustration is better made in After Effects and
exported with Bodymovin.
