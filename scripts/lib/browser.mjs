// Open a seekable page (window.seek(t), window.DURATION) in headless Chrome and photograph exact moments of it.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fail, HOME, resolvePackage, STUDIO } from "./home.mjs";
import { serve } from "./server.mjs";

// Not here on purpose: FREE. With it an open page that does nothing keeps 2.6 processor cores busy, so four browsers bring the
// whole computer to a stop, and a picture takes as long as without it. Only a page that draws into a canvas (direct.mjs) is
// held up by the beat of the screen, 17 ms a frame against 6, and that is one browser, which is never idle.
const FLAGS = ["--force-color-profile=srgb", "--font-render-hinting=none", "--disable-lcd-text", "--hide-scrollbars", "--mute-audio",
  "--disable-partial-raster",                                                   // redraw a changed tile whole: pixels must not depend on the frame before
  "--run-all-compositor-stages-before-draw", "--disable-checker-imaging",       // never photograph half-decoded images; also twice as fast (52 -> 22 ms)
  "--autoplay-policy=no-user-gesture-required"];
const FREE = ["--disable-frame-rate-limit", "--disable-gpu-vsync"];
const GPU = { win32: ["--use-gl=angle", "--use-angle=d3d11"], darwin: ["--use-gl=angle", "--use-angle=metal"], linux: ["--use-gl=angle", "--use-angle=gl-egl"] };

let chromium;
async function playwright() {
  if (chromium) return chromium;
  const at = resolvePackage("playwright-core");
  if (!at) fail(`playwright-core is not installed: run  ${STUDIO} setup`);
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(HOME, "browsers");
  const mod = await import(pathToFileURL(at).href);
  return chromium = mod.chromium ?? mod.default.chromium;
}

// Always the headless shell that "studio setup" downloads: the same Chromium draws the same pixels on every machine.
// The installed Chrome is not a fallback on purpose. huashu-motion reports that on Windows a full Chrome with a fresh
// profile tries a blank password about 40 s after it starts; a pool of browsers would then reach the 10 failed sign-ins
// in 10 minutes that lock a Windows 11 account. (One launch here did not show it; the shell has no such code to run.)
//
// ownFrames: the shell draws a frame when it is told to, and hands over the picture of that frame. It takes half the time
// of a screenshot, and four browsers no longer wait for each other. Not on a Mac, where Chromium cannot do it, and not for a
// page with another scale or without a background. Such a browser draws nothing by itself: an ordinary page would hang in it.
export async function launch({ gpu = false, ownFrames = false, free = false } = {}) {
  const chrome = await playwright();
  ownFrames &&= !gpu && process.platform !== "darwin" && !process.env.VIDEO_STUDIO_BROWSER;
  const args = [...FLAGS, ...(free ? FREE : []), ...(ownFrames ? ["--enable-begin-frame-control"] : []), ...(gpu ? ["--ignore-gpu-blocklist", "--enable-gpu-rasterization", ...(GPU[process.platform] ?? [])] : ["--disable-gpu"])];
  const executablePath = process.env.VIDEO_STUDIO_BROWSER || undefined;
  try {
    // Nobody waits long for a browser to close, there is nothing in it to save (see the end of studio.mjs).
    const browser = await chrome.launch({ executablePath, args }), close = browser.close.bind(browser);
    return Object.assign(browser, { ownFrames, close: () => Promise.race([close().catch(() => { }), new Promise(r => setTimeout(r, 1000))]) });
  } catch (e) { fail(`the browser did not start (${e.message.split("\n")[0]}). Run  ${STUDIO} setup`); }
}

// A page that draws only when told. Playwright cannot ask for one, so the browser is asked directly, in a context of ours.
async function quietPage(context, width, height) {
  const blank = await context.newPage(), { targetInfo } = await (await context.newCDPSession(blank)).send("Target.getTargetInfo");
  const coming = context.waitForEvent("page"), root = await context.browser().newBrowserCDPSession();
  await root.send("Target.createTarget", { url: "about:blank", width, height, browserContextId: targetInfo.browserContextId, enableBeginFrameControl: true });
  const page = await coming;
  await Promise.all([blank.close(), root.detach()]);
  return page;
}

// The time of a frame lies a minute back. Chromium holds back a frame that is "now", and a picture then takes 1.5 times
// as long (measured with four browsers: 32 ms against 22).
const drawFrame = cdp => screenshot => cdp.send("HeadlessExperimental.beginFrame", { frameTimeTicks: Number(process.hrtime.bigint()) / 1e6 - 60000, ...(screenshot && { screenshot }) });

// Run something in the page. In a page that draws only when told, whatever waits for a frame (requestAnimationFrame,
// img.decode()) needs one while it runs.
async function act(film, fn, arg) {
  const run = film.page.evaluate(fn, arg);
  if (film.beat) {
    let over = false;
    run.catch(() => { }).finally(() => { over = true; });
    for (let wait = 4; !over; wait = Math.min(50, wait * 2)) {
      await Promise.race([run.catch(() => { }), new Promise(r => setTimeout(r, wait))]);
      if (!over) await film.beat();
    }
  }
  return run;
}

export async function openFilm(browser, url, { width = 1080, height = 1920, scale = 1, alpha = false, timeout = 45000 } = {}) {
  const quiet = browser.ownFrames, look = { reducedMotion: "no-preference", colorScheme: "light" };
  if (quiet && (scale !== 1 || alpha)) throw new Error("a browser with ownFrames takes no scale and no alpha");
  const context = await browser.newContext(quiet ? { viewport: null, ...look } : { viewport: { width, height }, deviceScaleFactor: 1, ...look });
  const page = quiet ? await quietPage(context, width, height) : await context.newPage(), cdp = await context.newCDPSession(page), problems = [];
  const film = { page, cdp, problems, width, height, scale, beat: quiet ? drawFrame(cdp) : null };
  const note = p => { if (!problems.includes(p)) problems.push(p); };
  page.on("pageerror", e => note(`script error: ${e.message}`));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) note(`console: ${m.text()}`); });
  page.on("requestfailed", r => note(`could not load ${r.url()} (${r.failure()?.errorText})`));
  page.on("response", r => { if (r.status() >= 400 && !/favicon\.ico$/.test(r.url())) note(`${r.status()} ${r.url()}`); });
  page.setDefaultTimeout(timeout);
  await page.goto(url, { waitUntil: "load" });
  const until = Date.now() + timeout, ready = () => page.evaluate(() => typeof window.seek === "function" && window.FILM_READY !== false);
  while (!await ready() && Date.now() < until) { await film.beat?.(); await new Promise(r => setTimeout(r, 15)); }
  if (!await ready()) fail(`${url} never became ready${problems.length ? ":\n  " + problems.join("\n  ") : ": it must expose window.seek(t) and window.DURATION"}`);
  // will-change keeps the first picture of a text and stretches it: letters are soft after a zoom. A transition runs on the
  // wall clock: it is switched off here, and moving() names those a film sets off.
  await page.addStyleTag({ content: "* { will-change: auto !important } html:not([data-studio-live]) :is(*, *::before, *::after) { transition: none !important } [data-studio-out], [data-studio-out] *, [data-studio-away], [data-studio-away] * { visibility: hidden !important }" + (alpha ? " html, body, #stage { background: none !important }" : "") });
  await act(film, async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => i.decode().catch(() => { }))); });
  // Chrome skips redrawing a scaled text whose place changed by less than it cares about, so what is left on screen
  // depends on the frame before: text edges then flicker between frames from different browsers. In a page that draws only
  // when told, everything is taken away after each picture, and the next one starts from nothing (see shoot). Taken away
  // means visibility, not opacity: a stage at opacity 0 keeps its layers, and shapes with a CSS filter then came out
  // different by up to 36 of 255 along their edges.
  // Elsewhere a clip that comes and goes on the stage (it never cuts anything) makes it redraw everything. A page without
  // #stage gets it on <body>, unless it blends layers with the page background, which this would change.
  if (quiet) await page.evaluate(() => {
    const stage = document.querySelector("#stage") ?? document.body;
    window.__away = on => stage.toggleAttribute("data-studio-away", on);
  });
  else await page.evaluate(() => {
    const own = document.querySelector("#stage"), stage = own ?? document.body;
    if (getComputedStyle(stage).clipPath !== "none") return;
    if (!own && [...document.querySelectorAll("body *")].some(e => getComputedStyle(e).mixBlendMode !== "normal")) return;
    stage.style.isolation = "isolate";
    window.__redraw = () => { stage.style.clipPath = stage.style.clipPath ? "" : "inset(-9999px)"; };
  });
  // What is invisible (opacity 0) still counts when Chrome cuts the page into layers, and edges come out a little different
  // with every cut. Browsers that left such a thing in different places then disagree about what stands still, and it
  // flickers in the film. For the picture it is taken out altogether.
  await page.evaluate(() => {
    window.__clear = () => {
      const change = [], visit = parent => {
        for (const e of parent.children) {
          const out = getComputedStyle(e).opacity === "0";
          if (out !== e.hasAttribute("data-studio-out")) change.push([e, out]);
          if (!out) visit(e);
        }
      };
      visit(document.body);
      for (const [e, out] of change) e.toggleAttribute("data-studio-out", out);
    };
  });
  // Google's fonts come in pieces (Thai, Latin, ...), and the browser fetches a piece when a text first needs it: the first
  // caption with a space or a digit in it. Without waiting, that frame has no text. Asking for the layout starts the fetch.
  await page.evaluate(() => {
    window.__goto = async t => {
      const r = window.seek(t);
      if (r instanceof Promise) await r;                                        // only a real Promise: a paused GSAP timeline is a thenable that never resolves
      void document.documentElement.offsetHeight;
      if (document.fonts.status === "loading") await document.fonts.ready;
    };
  });
  const { duration, blur } = await page.evaluate(() => ({ duration: window.DURATION, blur: window.BLUR ?? [] }));
  if (alpha) await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  if (quiet) takeAway(film);
  return Object.assign(film, { duration, blur });
}

// Not awaited here: it runs while the picture is on its way to the encoder.
function takeAway(film) {
  film.empty = film.page.evaluate(() => window.__away(true)).then(() => film.beat());
  film.empty.catch(() => { });                                                  // whoever takes the next picture hears of it
}

// What the film sets in motion that runs by itself: CSS transitions and animations, element.animate(). Paused ones whose time
// seek() sets are fine. Looks at each of the times, and a thirtieth of a second before it.
export async function moving(film, times) {
  await film.empty;
  const names = await act(film, async times => {
    const html = document.documentElement, found = new Set();
    window.__away?.(false);
    html.toggleAttribute("data-studio-live", true);
    for (const t of times.flatMap(t => [Math.max(0, t - 1 / 30), t])) {
      await window.__goto(t);
      for (const a of document.getAnimations()) {
        const e = a.effect?.target;
        if (a.playState !== "running" || !e?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const name = e.id ? "#" + e.id : `${e.parentElement?.closest("[id]") ? `#${e.parentElement.closest("[id]").id} ` : ""}${e.localName}${typeof e.className === "string" && e.className ? "." + e.className.split(" ")[0] : ""}`;
        found.add(`${name} moves by ${a.transitionProperty ? `a CSS transition (${a.transitionProperty})` : a.animationName ? `a CSS animation (${a.animationName})` : "element.animate()"}`);
      }
    }
    html.toggleAttribute("data-studio-live", false);
    return [...found];
  }, times);
  if (film.beat) takeAway(film);
  return names;
}

export const seek = (film, t) => act(film, t => window.__goto(t), t);

// scale goes through the screenshot's clip, which redraws text and vectors at the new size (2: real 4K detail, .5: a fast
// draft). The context's deviceScaleFactor does nothing in the headless shell: the picture stays 1x whatever it says.
export async function shoot(film, t, { format = "png", quality = 95 } = {}) {
  if (film.beat) {
    await film.empty;
    await act(film, async t => { await window.__goto(t); window.__away(false); window.__clear(); }, t);
    const { screenshotData } = await film.beat({ format, optimizeForSpeed: true, ...(format === "png" ? {} : { quality }) });
    if (!screenshotData) throw new Error("the browser drew nothing");
    takeAway(film);
    return Buffer.from(screenshotData, "base64");
  }
  await film.page.evaluate(async t => { await window.__goto(t); window.__clear(); window.__redraw?.(); await new Promise(requestAnimationFrame); }, t);
  const { width, height, scale } = film;
  const { data } = await film.cdp.send("Page.captureScreenshot", { format, optimizeForSpeed: true, ...(format === "png" ? {} : { quality }), ...(scale === 1 ? {} : { clip: { x: 0, y: 0, width, height, scale } }) });
  return Buffer.from(data, "base64");
}

// Serve the project and give back the page's address. extra: more routes for the server
export async function serveProject(project, extra = {}) {
  if (project.url) return { url: project.url, close: async () => { } };
  if (!project.page) fail(`no film.html or index.html in ${project.dir}`);
  const built = project.timeline ? JSON.stringify(project.timeline) : null;
  const server = await serve(project.dir, { "/build/timeline.json": (_, res) => { res.writeHead(built ? 200 : 404, { "content-type": "application/json" }).end(built ?? ""); }, ...extra });
  return { ...server, base: server.url, url: `${server.url}/${encodeURI(project.page)}` };
}

export function reportProblems(problems, { strict = true } = {}) {
  if (!problems.length) return;
  const text = "the page reported problems:\n  " + problems.join("\n  ");
  if (strict) fail(text + "\n(fix them, or add --lax to go on anyway)");
  console.warn(text);
}
