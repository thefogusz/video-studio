// A small static server for one project, on 127.0.0.1 only. Pages get real HTTP semantics (ES modules, fetch,
// fonts, video ranges) that file:// refuses, and a missing asset is a 404 the caller can report.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pipeline } from "node:stream";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf", ".mp4": "video/mp4",
  ".webm": "video/webm", ".mov": "video/quicktime", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg",
  ".glb": "model/gltf-binary", ".wasm": "application/wasm" };

// Sound goes out from memory: a player that is not playing leaves its answer half read, the file stays open that long, and
// Windows does not let the next mix replace it.
function send(file, start, end, res) {
  if (!/\.wav$/i.test(file)) return pipeline(fs.createReadStream(file, { start, end }), res, () => { });      // whoever asked has gone, or the file is locked: their loss only
  const part = Buffer.alloc(Math.max(0, end - start + 1)), fd = fs.openSync(file, "r");
  try { res.end(part.subarray(0, fs.readSync(fd, part, 0, part.length, start))); } finally { fs.closeSync(fd); }
}

// routes: { "/path": (req, res) => ... } answered before the files, e.g. the built timeline
export async function serve(root, routes = {}) {
  root = fs.realpathSync(root);
  // Whatever goes wrong with one request must not end the server.
  const safely = (res, work) => { try { work(); } catch { if (res.headersSent) res.destroy(); else res.writeHead(400).end(); } };
  const server = http.createServer((req, res) => safely(res, () => {
    let url;
    try { url = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400).end(); return; }
    // Only pages served from here may talk to it: a site open in the user's browser must not read the project.
    const host = (req.headers.host || "").replace(/:\d+$/, "");
    if (host !== "127.0.0.1" && host !== "localhost") { res.writeHead(403).end(); return; }
    if (routes[url]) return routes[url](req, res);
    const file = path.resolve(root, "." + url);
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.stat(file, (err, st) => safely(res, () => {
      if (err || !st.isFile()) { res.writeHead(404, { "content-type": "text/plain" }).end("not found: " + url); return; }
      const head = { "content-type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-cache", "accept-ranges": "bytes" };
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
      if (range && (range[1] || range[2])) {
        const start = range[1] ? +range[1] : Math.max(0, st.size - +range[2]);
        const end = range[1] && range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
        if (start > end) { res.writeHead(416, { "content-range": `bytes */${st.size}` }).end(); return; }
        res.writeHead(206, { ...head, "content-range": `bytes ${start}-${end}/${st.size}`, "content-length": end - start + 1 });
        send(file, start, end, res);
      } else {
        res.writeHead(200, { ...head, "content-length": st.size });
        if (req.method === "HEAD" || !st.size) res.end(); else send(file, 0, st.size - 1, res);
      }
    }));
  }));
  await new Promise((ok, no) => { server.once("error", no); server.listen(+(process.env.STUDIO_PORT || 0), "127.0.0.1", ok); });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); return new Promise(r => server.close(r)); } };
}
