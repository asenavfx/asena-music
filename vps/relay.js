// Asena Music relay (runs on the VPS behind Caddy, which does HTTPS).
// A host's app keeps one WebSocket open to /_host. Friends open https://music.asenatools.com/r/<CODE>
// and every request / WebSocket they make is carried over that one connection to the host's PC.
// Friends only ever see this server's address, never the host's IP.
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto"), zlib = require("zlib");
const { WebSocketServer } = require("ws");
const { createSocial } = require("./social");

const PORT = +process.env.PORT || 8080;
const DATA = process.env.DATA || "/var/lib/asena-relay";
const SITE = "https://asenatools.com/asena-music/";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".bin": "application/octet-stream" };
const MAX_BODY = 30 << 20, MAX_SOCKETS = 300, REQ_TIMEOUT = 30e3;
fs.mkdirSync(DATA, { recursive: true });
const HOSTS_FILE = path.join(DATA, "hosts.json");
let owners = {}; try { owners = JSON.parse(fs.readFileSync(HOSTS_FILE, "utf8")); } catch {}
const saveOwners = () => fs.writeFile(HOSTS_FILE, JSON.stringify(owners), () => {});
const sha = (s) => crypto.createHash("sha256").update(Buffer.isBuffer(s) ? s : String(s)).digest("hex");
const norm = (c) => String(c || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
const log = (...a) => console.log(new Date().toISOString(), ...a);
// RELAY_HOST: the backup name of this server (keep in step with src/config.js; set ASENA_RELAY_HOST to change it)
const RELAY_HOST = process.env.ASENA_RELAY_HOST || "187-127-210-187.sslip.io";
const social = createSocial({ dataDir: DATA, hosts: (process.env.HOSTS || "music.asenatools.com," + RELAY_HOST).split(","), log });
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { social.flush(); process.exit(0); });

/** code -> { ws, pending: Map(id -> {res, timer}), sockets: Map(id -> friendWs), since, name } */
const rooms = new Map();
let nextId = 1;
const downAt = new Map(); // code -> when its host dropped
function waitRoom(code, ms) {
  const t = downAt.get(code);
  if (rooms.get(code) || !t || Date.now() - t > 120e3) return Promise.resolve(rooms.get(code) || null);
  return new Promise((ok) => { const t0 = Date.now(); const i = setInterval(() => { const r = rooms.get(code); if (r || Date.now() - t0 > ms) { clearInterval(i); ok(r || null); } }, 200); });
}
// Official copies of the app's files (put in app/ next to this file by setup), found by the hash in /js/x.js?v=<hash>. The hash is
// the file's content, so a match is exactly what the host would send: no trip to the host's PC, whatever its upload speed.
const APP = path.join(__dirname, "app"), official = new Map(); // "/js/x.js?v=hash" -> { b, gz, type }
(function scan(dir, rel) {
  let list = []; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch {}
  for (const e of list) {
    if (e.isDirectory()) { scan(path.join(dir, e.name), rel + "/" + e.name); continue; }
    const b = fs.readFileSync(path.join(dir, e.name)), type = TYPES[path.extname(e.name)]; if (!type) continue;
    // folders are app/<version>/js/x.js: several versions side by side, as not everyone updates at once
    const p = rel.replace(/^\/[^/]+/, "") + "/" + e.name, hash = sha(b).slice(0, 16);
    official.set(p + "?v=" + hash, { b, gz: /text|svg|json|octet/.test(type) ? zlib.gzipSync(b, { level: 9 }) : null, type });
  }
})(APP, "");
function fromOfficial(req, p, res) {
  const f = official.get(p); if (!f) return false;
  const gz = f.gz && /\bgzip\b/.test(req.headers["accept-encoding"] || ""), b = gz ? f.gz : f.b;
  res.writeHead(200, { "content-type": f.type, "cache-control": "public, max-age=31536000, immutable", vary: "accept-encoding", ...(gz ? { "content-encoding": "gzip" } : {}), "content-length": b.length });
  res.end(b); return true;
}
// the app's static files, per room: served when the host can't answer right now, and for fingerprinted files always
const STATIC = /^\/(?:$|index\.html$|(?:js|css|vendor|fonts|models|brand|icons|img)\/|sw\.js$|manifest)/;
const files = new Map(); // code -> { at, size, map: Map(path -> {s, h, b}) }
function keep(code, path, m, body) {
  if (m.s !== 200 || body.length > 3 << 20 || !STATIC.test(path.split("?")[0])) return;
  let f = files.get(code); if (!f) files.set(code, (f = { at: 0, size: 0, map: new Map() }));
  const old = f.map.get(path); if (old) f.size -= old.b.length;
  if (f.size + body.length > 16 << 20) return; // shortcut: 16 MB per room, plenty for the app's files
  f.map.set(path, { s: 200, h: cleanHeaders(m.h), b: body }); f.size += body.length; f.at = Date.now();
}
function fromKept(code, path, res, req) {
  const k = files.get(code) && files.get(code).map.get(path);
  if (!k || res.headersSent || (k.h["content-encoding"] && !/\bgzip\b/.test(req.headers["accept-encoding"] || ""))) return false;
  try { res.writeHead(200, { ...k.h, "content-length": k.b.length, "x-asena-kept": "1" }); res.end(k.b); } catch {}
  return true;
}
setInterval(() => { for (const [c, f] of files) if (Date.now() - f.at > 7 * 86400e3) files.delete(c); for (const [c, t] of downAt) if (Date.now() - t > 600e3) downAt.delete(c); }, 3600e3);

const HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer", "host", "content-length", "sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions", "sec-websocket-accept"]);
const cleanHeaders = (h) => { const o = {}; for (const [k, v] of Object.entries(h || {})) if (!HOP.has(k.toLowerCase())) o[k] = v; return o; };
const clientIp = (req) => String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();

// which room does this request belong to?  /r/CODE/... wins, then the am-room cookie
function route(req) {
  const u = req.url || "/";
  const m = u.match(/^\/r\/([0-9A-Za-z-]{16,24})(\/.*)?$/);
  if (m) return { code: norm(m[1]), path: m[2] || "/", explicit: true, bare: !m[2] || m[2] === "/" };
  const c = /(?:^|;\s*)am-room=([0-9A-Z]{16})/.exec(req.headers.cookie || "");
  return c ? { code: c[1], path: u, explicit: false } : null;
}

function offlinePage(res, code) {
  res.writeHead(503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "10" });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Room offline · Asena Music</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0c;color:#f5f5f7;font:16px/1.5 system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}h1{font-size:26px;margin:14px 0 6px}p{color:#9c9ca8;margin:0 0 6px}a{color:#a99bff}img{width:80px;height:80px;border-radius:18px}</style>
<div><img src="${SITE}icon.png" alt=""><h1>This room isn't open right now</h1><p>The host's Asena Music isn't running. This page checks again every 10 seconds.</p><p><a href="${SITE}">About Asena Music</a></p></div>
<script>setTimeout(()=>location.reload(),10000)</script>`);
}

function retryPage(res, code) {
  res.writeHead(code, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "4" });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connecting · Asena Music</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0c;color:#f5f5f7;font:16px/1.5 system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}h1{font-size:24px;margin:14px 0 6px}p{color:#9c9ca8;margin:0}</style>
<div><img src="${SITE}icon.png" alt="" width="64" height="64"><h1>Connecting to the room…</h1><p>The host's app is slow to answer. Trying again in a few seconds.</p></div>
<script>setTimeout(()=>location.reload(),4000)</script>`);
}
const wantsPage = (req) => req.method === "GET" && /text\/html/.test(req.headers.accept || "");

const server = http.createServer((req, res) => {
  if (req.url === "/_status") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size, sockets: [...rooms.values()].reduce((n, r) => n + r.sockets.size, 0), up: Math.round(process.uptime()) }));
  }
  if (req.url.startsWith("/_s/")) return social.handle(req, res, clientIp(req)).catch((e) => { if (!res.headersSent) { res.writeHead(e.code === 413 ? 413 : 400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: e.code === 413 ? "TOO_BIG" : "BAD_REQUEST" })); } });
  if (req.url === "/robots.txt") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("User-agent: *\nDisallow: /\n"); }
  const r = route(req);
  if (!r) { res.writeHead(302, { location: SITE }); return res.end(); }
  // entering a room: remember it (so the app's own /api, /js ... paths work) and continue at /
  if (r.bare) {
    res.writeHead(302, { location: "/", "set-cookie": `am-room=${r.code}; Path=/; Max-Age=2592000; Secure; SameSite=Lax`, "cache-control": "no-store" });
    return res.end();
  }
  const chunks = []; let size = 0, tooBig = false;
  req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { tooBig = true; req.destroy(); } else chunks.push(c); });
  req.on("end", async () => {
    if (tooBig) return;
    if (req.method === "GET" && /\?v=[0-9a-f]{16}$/.test(r.path) && (fromOfficial(req, r.path, res) || fromKept(r.code, r.path, res, req))) return;
    // a short blip: the app's own files come from the copy kept here right away; everything else waits for the host
    if (!rooms.get(r.code) && req.method === "GET" && Date.now() - (downAt.get(r.code) || 0) < 120e3 && fromKept(r.code, r.path, res, req)) return;
    const room = rooms.get(r.code) || (await waitRoom(r.code, 15e3));
    if (!room) {
      if (/^\/(api|u|ws)\b/.test(r.path) || req.headers.accept === "application/json") { res.writeHead(503, { "content-type": "application/json" }); return res.end('{"error":"ROOM_OFFLINE"}'); }
      if (wantsPage(req)) return offlinePage(res, r.code);
      res.writeHead(503); return res.end();
    }
    const id = nextId++;
    const page = wantsPage(req);
    const get = req.method === "GET";
    const timer = setTimeout(() => { room.pending.delete(id); if (res.headersSent || (get && fromKept(r.code, r.path, res, req))) return; if (page) return retryPage(res, 504); res.writeHead(504); res.end(); }, page ? 15e3 : REQ_TIMEOUT);
    room.pending.set(id, { req, res, timer, page, code: r.code, path: get ? r.path : null });
    const headers = cleanHeaders(req.headers); headers["x-forwarded-for"] = clientIp(req); headers["x-asena-relay"] = "1";
    send(room, { t: "req", id, m: req.method, p: r.path, h: headers, b: size ? Buffer.concat(chunks).toString("base64") : "" });
  });
  res.on("close", () => { /* client gave up; the host's answer is dropped when it arrives */ });
});

function send(room, msg) { try { room.ws.send(JSON.stringify(msg)); } catch {} }

// ---------- WebSockets ----------
const deflate = { threshold: 512, zlibDeflateOptions: { level: 5 } };
const hostWss = new WebSocketServer({ noServer: true, maxPayload: 64 << 20, perMessageDeflate: deflate });
const friendWss = new WebSocketServer({ noServer: true, maxPayload: 8 << 20, perMessageDeflate: deflate });

server.on("upgrade", async (req, socket, head) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/_host") {
    const code = norm(u.searchParams.get("code")), token = u.searchParams.get("token") || "";
    if (code.length !== 16 || token.length < 20) return socket.destroy();
    const known = owners[code];
    if (known && known !== sha(token)) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); return socket.destroy(); }
    if (!known) { owners[code] = sha(token); saveOwners(); }
    return hostWss.handleUpgrade(req, socket, head, (ws) => hostConnected(ws, code, req));
  }
  const r = route(req);
  const room = r && (rooms.get(r.code) || (await waitRoom(r.code, 10e3)));
  if (!room || room.sockets.size >= MAX_SOCKETS || socket.destroyed) { try { socket.write("HTTP/1.1 503 Service Unavailable\r\n\r\n"); } catch {} return socket.destroy(); }
  friendWss.handleUpgrade(req, socket, head, (fws) => {
    const id = nextId++;
    room.sockets.set(id, fws);
    const headers = cleanHeaders(req.headers); headers["x-forwarded-for"] = clientIp(req); headers["x-asena-relay"] = "1";
    send(room, { t: "wso", id, p: r.path, h: headers });
    fws.on("message", (d, bin) => send(room, { t: "wsm", id, d: bin ? Buffer.from(d).toString("base64") : d.toString(), bin: !!bin }));
    fws.on("close", () => { if (room.sockets.delete(id)) send(room, { t: "wsc", id }); });
    fws.on("error", () => {});
  });
});

function hostConnected(ws, code, req) {
  const old = rooms.get(code);
  if (old) { try { old.ws.close(4000, "replaced"); } catch {} dropRoom(code, old); }
  const room = { ws, pending: new Map(), sockets: new Map(), since: Date.now(), alive: true };
  rooms.set(code, room); downAt.delete(code);
  log("host up", code, clientIp(req), "rooms:", rooms.size);
  ws.on("pong", () => { room.alive = true; });
  ws.on("message", (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === "res") {
      const p = room.pending.get(m.id); if (!p) return;
      room.pending.delete(m.id); clearTimeout(p.timer);
      if (p.res.headersSent || p.res.destroyed) return;
      const body = m.b ? Buffer.from(m.b, "base64") : Buffer.alloc(0);
      if (p.path) keep(p.code, p.path, m, body);
      const h = cleanHeaders(m.h); h["content-length"] = body.length;
      try { p.res.writeHead(m.s || 502, h); p.res.end(body); } catch {}
    } else if (m.t === "wsm") {
      const f = room.sockets.get(m.id); if (!f) return;
      try { f.send(m.bin ? Buffer.from(m.d, "base64") : m.d, { binary: !!m.bin }); } catch {}
    } else if (m.t === "wsc" || m.t === "wsx") {
      const f = room.sockets.get(m.id); room.sockets.delete(m.id);
      try { f && f.close(1000); } catch {}
    }
  });
  ws.on("close", (why) => { if (rooms.get(code) === room) { rooms.delete(code); dropRoom(code, room); log("host down", code, "code:", why, room.alive ? "" : "(no pong)", "rooms:", rooms.size); } });
  ws.on("error", () => {});
}
function dropRoom(code, room) {
  downAt.set(code, Date.now());
  for (const [, p] of room.pending) { clearTimeout(p.timer); try { if (!p.res.headersSent && !(p.path && fromKept(code, p.path, p.res, p.req))) { if (p.page) retryPage(p.res, 503); else { p.res.writeHead(503); p.res.end(); } } } catch {} }
  for (const [, f] of room.sockets) { try { f.close(1012, "host left"); } catch {} }
  room.pending.clear(); room.sockets.clear();
}
// drop hosts whose connection silently died (sleep, Wi-Fi change)
setInterval(() => { for (const [code, room] of rooms) { if (!room.alive) { try { room.ws.terminate(); } catch {} continue; } room.alive = false; try { room.ws.ping(); } catch {} } }, 20e3);

server.listen(PORT, "127.0.0.1", () => log("relay on", PORT));
