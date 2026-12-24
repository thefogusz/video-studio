// The quick way to a film, for a computer with a graphics card: one page draws every moment into a canvas on the card, and
// the card's own encoder takes the picture from there. The usual way (encode.mjs) has the browser pack each picture as a
// PNG and the processor encode it, and that is where most of its time goes.
//
// Drawing a page into a canvas is Chrome's "HTML in canvas". It is new, and some things come out differently: a box turned
// in 3D shows its back although that should be hidden, for example. So the moments of the seek check are drawn both ways
// and compared before anything else. Whatever is wrong is thrown as an Error, and render takes photographs instead.
import { spawn } from "node:child_process";
import { moving, shoot } from "./browser.mjs";
import { instants, moments } from "./encode.mjs";

// Runs in the page: what is missing here, if anything?
async function lacking(how) {
  if (!document.querySelector("#stage")) return "the page has no #stage";
  if (!CanvasRenderingContext2D.prototype.drawElementImage || !Element.prototype.moveBefore) return "this browser cannot draw a page into a canvas";
  if (!window.VideoEncoder || !(await VideoEncoder.isConfigSupported(how)).supported) return `no graphics card that encodes ${how.width}x${how.height} was found`;
}

// Runs in the page. #stage moves into a canvas that may draw what is inside it, and window.__card does the rest.
function setUp({ how, width, height, scale, quantizer }) {
  const { width: W, height: H, framerate: fps } = how, stage = document.querySelector("#stage"), can = Object.assign(document.createElement("canvas"), { width: W, height: H }), c = can.getContext("2d", { alpha: false });
  can.setAttribute("content", "drawable");
  can.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px`;
  // The move starts every CSS animation anew. The film holds on to the ones it had, so those are kept, where they were.
  const had = new Map(document.getAnimations().map(a => [a, a.currentTime]));
  stage.before(can); can.moveBefore(stage, null); stage.setAttribute("drawable", "");
  for (const a of document.getAnimations()) if (!had.has(a)) a.cancel();
  for (const [a, time] of had) { a.pause(); a.currentTime = time; }
  if (window.__redraw) stage.style.clipPath = "";
  // A canvas inside loses its distance from the corner, unless something moves it: nothing at all is enough. (:where, so that
  // whatever the film says goes first.)
  document.head.append(Object.assign(document.createElement("style"), { textContent: ":where(#stage canvas) { translate: 0px }" }));

  const draw = async t => {
    await window.__goto(t); window.__clear();
    await new Promise((ok, no) => {
      can.onpaint = () => {
        can.onpaint = null;
        try {
          for (const colour of ["#fff", ...[document.documentElement, document.body].map(e => getComputedStyle(e).backgroundColor)]) { c.fillStyle = colour; c.fillRect(0, 0, W, H); }
          c.drawElementImage(stage, 0, 0, width * scale, height * scale); ok();
        } catch (e) { no(e); }
      };
      can.requestPaint();
    });
  };

  // The encoder wants NV12: brightness for every pixel, colour for every second one of every second row, BT.709 with a limited
  // range. Given the canvas itself it writes full-range sRGB, which players show too dark. So a shader makes the four bytes of
  // four pixels into one of its own. S: a row of bytes, a multiple of four.
  const S = Math.ceil(W / 4) * 4, size = S * H * 1.5, gl = new OffscreenCanvas(S / 4, H * 1.5).getContext("webgl2", { antialias: false, premultipliedAlpha: false });
  if (!gl?.getExtension("EXT_color_buffer_float")) throw new Error("the graphics card has no WebGL 2 with floating point pictures");
  const program = main => {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, "void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., 0, 1); }"], [gl.FRAGMENT_SHADER, `precision highp float; precision highp int; uniform highp sampler2D picture; uniform float part; out vec4 o; ${main}`]]) {
      const s = gl.createShader(type); gl.shaderSource(s, "#version 300 es\n" + text); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(p);
    return p;
  };
  const texture = () => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST); return x; };
  const encode = program(`const vec3 K = vec3(.2126, .7152, .0722);
    vec3 at(int x, int y) { return texelFetch(picture, ivec2(clamp(x, 0, ${W - 1}), y), 0).rgb; }
    float bright(int x, int y) { return (16. + 219. * dot(at(x, y), K)) / 255.; }
    vec2 colour(int x, int y) { vec3 c = (at(x - 1, y) + 2. * at(x, y) + at(x + 1, y) + at(x - 1, y + 1) + 2. * at(x, y + 1) + at(x + 1, y + 1)) / 8.; float b = dot(c, K); return (128. + 224. * vec2((c.b - b) / 1.8556, (c.r - b) / 1.5748)) / 255.; }
    void main() { int x = int(gl_FragCoord.x) * 4, y = int(gl_FragCoord.y), r = (y - ${H}) * 2; o = y < ${H} ? vec4(bright(x, y), bright(x + 1, y), bright(x + 2, y), bright(x + 3, y)) : vec4(colour(x, r), colour(x + 2, r)); }`);
  const add = program("void main() { o = texelFetch(picture, ivec2(gl_FragCoord.xy), 0) * part; }"), one = texture(), sum = texture(), shutter = gl.createFramebuffer();
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, W, H);
  gl.bindFramebuffer(gl.FRAMEBUFFER, shutter); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sum, 0);
  gl.bindVertexArray(gl.createVertexArray()); gl.blendFunc(gl.ONE, gl.ONE);
  const pass = (p, into, w, h) => { gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, into); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const take = () => { gl.bindTexture(gl.TEXTURE_2D, one); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, can); };

  // The bytes come back two frames later: asking for them at once would let the card stand still until they are there.
  const ring = [0, 1, 2].map(() => { const b = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ); return b; }), bytes = new Uint8Array(size);

  const fault = Promise.withResolvers();
  fault.promise.catch(() => { });
  stage.addEventListener("webglcontextlost", () => fault.reject(new Error("the film lost its WebGL picture")), true);

  // times: for every frame, the moments that become one picture.
  async function film(times) {
    let parts = [], done = 0, last = -1, told = 0, sent;
    const encoder = new VideoEncoder({ error: fault.reject, output: chunk => {
      if (chunk.timestamp <= last) fault.reject(new Error("the graphics card gives its frames out of order"));
      const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); parts.push(b); last = chunk.timestamp; done++;
    } });
    encoder.configure(how);
    const hand = async () => {                                                  // what is encoded so far goes to Node, one parcel at a time
      await sent; told = performance.now();
      const all = new Uint8Array(await new Blob(parts.splice(0)).arrayBuffer());
      sent = window.__took(all.toBase64(), done);
    };
    const out = i => {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, ring[i % 3]); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
      const f = new VideoFrame(bytes, { format: "NV12", codedWidth: W, codedHeight: H, layout: [{ offset: 0, stride: S }, { offset: S * H, stride: S }], timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps), colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } });
      encoder.encode(f, { keyFrame: i % Math.round(fps * 2) === 0, avc: { quantizer } });      // a key frame every 2 s, as in encoderArgs
      f.close();
    };
    for (let i = 0; i < times.length; i++) {
      const n = times[i].length;
      if (n > 1) { gl.bindFramebuffer(gl.FRAMEBUFFER, shutter); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(add); gl.uniform1f(gl.getUniformLocation(add, "part"), 1 / n); }
      for (const t of times[i]) {
        await draw(t); take();
        if (n > 1) { gl.enable(gl.BLEND); pass(add, shutter, W, H); gl.disable(gl.BLEND); }
      }
      if (n > 1) gl.bindTexture(gl.TEXTURE_2D, sum);
      pass(encode, null, S / 4, H * 1.5);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, ring[i % 3]); gl.readPixels(0, 0, S / 4, H * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.flush();
      if (i > 1) out(i - 2);
      do await Promise.race([fault.promise, encoder.encodeQueueSize > 3 ? new Promise(r => encoder.addEventListener("dequeue", r, { once: true })) : null]); while (encoder.encodeQueueSize > 3);
      if (performance.now() - told > 500) await hand();
    }
    for (let i = Math.max(0, times.length - 2); i < times.length; i++) out(i);
    await Promise.race([fault.promise, encoder.flush()]);
    await hand(); await sent; encoder.close();
  }

  // Are two pictures the same to the eye? Edges, gradients and a text that slowly grows differ by a few of 255 in some places.
  // More than a twentieth of all pixels, or 20 of 255 as the mean of any 8 x 8 (an edge that lies a third of a pixel further
  // does not reach that), is something that moved, is missing, or came by chance. Gives back where, or null.
  const difference = (a, b) => {
    const wide = Math.ceil(W / 8), squares = new Int32Array(wide * Math.ceil(H / 8) * 3);
    let count = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
      const p = a[i] - b[i], q = a[i + 1] - b[i + 1], r = a[i + 2] - b[i + 2], s = ((y >> 3) * wide + (x >> 3)) * 3;
      squares[s] += p; squares[s + 1] += q; squares[s + 2] += r;
      if (Math.max(Math.abs(p), Math.abs(q), Math.abs(r)) <= 2) continue;
      count++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return count > W * H / 20 || squares.some(s => Math.abs(s) > 20 * 64) ? `between (${x0}, ${y0}) and (${x1}, ${y1})` : null;
  };

  // Hold moment t against its photograph. Then go back to the moment before it: is that still what it was?
  // (The pixels come by way of WebGL. After getImageData Chrome draws this canvas with the processor from then on: 16 ms a frame, not 6.)
  let kept;
  const eye = gl.createFramebuffer();
  const look = async t => {
    await draw(t); take();
    gl.bindFramebuffer(gl.FRAMEBUFFER, eye); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, one, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const pixels = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  };
  async function trial({ t, photo, back }) {
    const p = new OffscreenCanvas(W, H).getContext("2d"); p.drawImage(await createImageBitmap(new Blob([Uint8Array.fromBase64(photo)])), 0, 0);
    const now = await look(t), result = { photo: difference(now, p.getImageData(0, 0, W, H).data), order: kept ? difference(await look(back), kept) : null };
    kept = now;
    return result;
  }
  window.__card = { film, trial };
}

// Take over a film that openFilm has just opened in a browser with the graphics card on. Gives back what render needs, or
// throws the reason why this film, on this computer, has to be photographed. The page cannot be used for anything else then.
export async function direct(film, shots, { width, height, size, scale, fps, crf, blur, onProgress }) {
  const { page } = film, order = moments(film, shots), at = t => `${t.toFixed(2)} s`;
  const ask = (what, x) => page.evaluate(what, x).catch(e => { throw new Error(e.message.split("\n")[0].replace(/^page\.evaluate: (\w*Error: )?/, "")); });
  const how = { codec: "avc1.640034", width: size[0], height: size[1], framerate: fps, bitrateMode: "quantizer", hardwareAcceleration: "prefer-hardware", latencyMode: "quality", avc: { format: "annexb" } };
  const [no] = [await ask(lacking, how), ...await moving(film, order)].filter(Boolean);
  if (no) throw new Error(no);
  const photos = [];
  for (const t of order) photos.push((await shoot(film, t)).toString("base64"));
  // 4 more than x264's crf looks the same: the pictures are 1 dB closer to the page for a film full of grain, 2 dB further
  // from it for plain type, which nobody sees at 57 dB. The file came out a quarter larger for type and
  // a fifth smaller for grain.
  await ask(setUp, { how, width, height, scale, quantizer: Math.min(51, crf + 4) });
  for (let i = 0; i <= order.length; i++) {
    const n = i % order.length, back = order[i - 1], wrong = await ask(x => window.__card.trial(x), { t: order[n], photo: photos[n], back });
    if (wrong.photo) throw new Error(`the picture at ${at(order[n])} differs when the card draws it, ${wrong.photo}`);
    if (wrong.order) throw new Error(`the frame at ${at(back)} changes with the order of seeking, ${wrong.order}`);
  }

  let took;
  await page.exposeBinding("__took", (_, data, done) => took(data, done));
  async function render(file, { first, last }) {
    const total = last - first, times = Array.from({ length: total }, (_, i) => instants((first + i) / fps, fps, blur, film.blur));
    // The card's frames have no times of their own: setts writes them, evenly.
    const ff = spawn("ffmpeg", ["-y", "-v", "error", "-f", "h264", "-framerate", String(fps), "-i", "-", "-c", "copy", "-bsf:v", `setts=pts=N/(${fps}*TB):dts=N/(${fps}*TB):duration=1/(${fps}*TB)`,
      "-video_track_timescale", "90000", "-metadata:s:v", `encoder=${CARD}`, "-movflags", "+faststart", file], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    let error = "", stalled, watch;
    ff.stderr.on("data", d => { error += d; }); ff.stdin.on("error", () => { });
    const written = new Promise((ok, no) => { ff.on("error", no); ff.on("close", code => code === 0 ? ok() : no(new Error(`ffmpeg failed: ${error.trim() || "exit " + code}`))); });
    written.catch(() => { });
    const quiet = new Promise((_, no) => { stalled = () => { clearTimeout(watch); watch = setTimeout(() => no(new Error("the graphics card gave no picture for 120 s")), 120000); }; });
    stalled();
    took = async (data, done) => { stalled(); onProgress?.(done, total); if (!ff.stdin.write(Buffer.from(data, "base64"))) await new Promise(r => ff.stdin.once("drain", r)); };
    try {
      await Promise.race([ask(times => window.__card.film(times), times), quiet, written.then(() => { throw new Error("ffmpeg stopped early"); })]);
      ff.stdin.end();
      await written;
    } catch (e) { ff.kill(); throw e; }
    finally { clearTimeout(watch); }
    return { frames: total, by: "drawn and encoded by the graphics card", problems: film.problems };
  }
  return { render };
}

// The name render leaves in the file, to know later who encoded it.
export const CARD = "graphics card";
