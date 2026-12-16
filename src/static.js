// The app's own files (public/), ready to send: read once, compressed, and named by their content.
// index.html links them as /js/x.js?v=<hash>, so browsers and the relay can keep a file for good and
// friends don't pull everything through the host's home connection each time they join.
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib"), crypto = require("crypto");
const MIME = { ".webmanifest": "application/manifest+json", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
const PACK = new Set([".html", ".js", ".css", ".svg", ".json", ".webmanifest", ".bin"]);

function createStatic(root) {
  const busy = new Set(), files = new Map(); // "/js/core.js" -> { body, gz, hash, type }
  function load(p) {
    const file = path.normalize(path.join(root, p));
    if (!file.startsWith(root + path.sep)) return null;
    let st; try { st = fs.statSync(file); } catch { return null; }
    if (!st.isFile()) return null;
    const old = files.get(p);
    if (old && old.m === st.mtimeMs && p !== "/index.html") return old;
    let body = fs.readFileSync(file);
    // links to other app files inside pages, styles and scripts get their fingerprint too
    if (/\.(html|css|js)$/.test(p) && !p.startsWith("/vendor/three")) {
      busy.add(p);
      body = Buffer.from(body.toString().replace(/(["'])(\/(?:js|css|brand|fonts|vendor|models)\/[\w./-]+\.\w+)\1/g, (all, c, u) => { const f = !busy.has(u) && load(u); return f ? `${c}${u}?v=${f.hash}${c}` : all; }));
      busy.delete(p);
    }
    const hash = crypto.createHash("sha256").update(body).digest("hex").slice(0, 16);
    if (old && old.hash === hash) return old;
    const ext = path.extname(file);
    const f = { m: st.mtimeMs, body, gz: PACK.has(ext) ? zlib.gzipSync(body, { level: 9 }) : null, hash, type: MIME[ext] || "application/octet-stream" };
    files.set(p, f);
    return f;
  }
  function send(req, res, f, v) {
    const h = { "content-type": f.type, etag: `"${f.hash}"`, "cache-control": v === f.hash ? "public, max-age=31536000, immutable" : "no-cache" };
    if (f.gz) h.vary = "accept-encoding";
    if (req.headers["if-none-match"] === h.etag) { res.writeHead(304, h); return res.end(); }
    const gz = f.gz && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    if (gz) h["content-encoding"] = "gzip";
    const b = gz ? f.gz : f.body; h["content-length"] = b.length;
    res.writeHead(200, h); res.end(b);
  }
  return { load, send };
}
module.exports = { createStatic, MIME };
