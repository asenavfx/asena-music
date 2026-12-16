// The app's side of the Asena relay (vps/relay.js): keeps one WebSocket open to the relay and
// carries friends' requests and WebSockets to the local room server. Reconnects by itself.
"use strict";
const http = require("http"), crypto = require("crypto"), fs = require("fs"), path = require("path");
const WebSocket = require("ws");

const RELAY = process.env.ASENA_RELAY || "https://music.asenatools.com";
// the same server under a name that needs no DNS record (used until/if music.asenatools.com doesn't answer)
const FALLBACK = "https://" + require("./config").RELAY_HOST;
let picked = null, pickedAt = 0, picking = null;
/** the relay address that answers right now (checked at most every 10 minutes) */
function pickBase(force) {
  if (process.env.ASENA_RELAY) return Promise.resolve(process.env.ASENA_RELAY);
  if (!force && picked && Date.now() - pickedAt < 10 * 60e3) return Promise.resolve(picked);
  if (picking) return picking;
  picking = (async () => {
    for (const b of [RELAY, FALLBACK]) {
      try { const r = await fetch(b + "/_status", { signal: AbortSignal.timeout(6000) }); if (r.ok) { picked = b; pickedAt = Date.now(); return b; } } catch {}
    }
    return picked || RELAY;
  })().finally(() => { picking = null; });
  return picking;
}

function createRelay({ dataDir, getCode, log = () => {}, onChange = () => {} }) {
  const file = path.join(dataDir, "relay.json");
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  if (!cfg.token) { cfg.token = crypto.randomBytes(24).toString("hex"); fs.writeFileSync(file, JSON.stringify(cfg)); }

  let ws = null, port = 0, wanted = false, state = "off", retry = 0, timer = null, base = RELAY;
  const local = new Map(); // id -> { ws, queue }
  const set = (s) => { if (s !== state) { state = s; onChange(s); } };
  const code = () => String(getCode() || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  const link = () => `${base}/r/${code()}`;

  async function connect() {
    clearTimeout(timer);
    if (!wanted || ws) return;
    set(state === "on" ? "reconnecting" : "connecting");
    base = await pickBase(retry > 2);
    if (!wanted || ws) return;
    const url = base.replace(/^http/, "ws") + `/_host?v=1&code=${code()}&token=${cfg.token}`;
    const w = new WebSocket(url, { handshakeTimeout: 10000, perMessageDeflate: { threshold: 512 } });
    ws = w;
    let alive = true;
    const beat = setInterval(() => { if (!alive) return w.terminate(); alive = false; try { w.ping(); } catch {} }, 25e3);
    w.on("pong", () => { alive = true; });
    w.on("open", () => { retry = 0; set("on"); log("Relay link ready: " + link()); });
    w.on("message", (raw) => { let m; try { m = JSON.parse(raw); } catch { return; } handle(w, m); });
    w.on("unexpected-response", (_req, res) => { log("Relay refused: " + res.statusCode); if (res.statusCode === 403) set("taken"); });
    w.on("error", (e) => { if (state !== "taken") log("Relay: " + e.message); });
    w.on("close", (closeCode) => {
      clearInterval(beat);
      // another copy of this room (a second window, or an old copy still running) took the link over: let it have it
      // instead of both grabbing it back every few seconds, which kept the room dropping for friends
      if (ws === w) ws = null;
      for (const [, l] of local) try { l.ws && l.ws.close(); } catch {}
      local.clear();
      if (!wanted) return set("off");
      if (state !== "taken") set("error");
      const wait = closeCode === 4000 ? 600e3 : Math.min(60e3, 2000 * Math.pow(1.6, retry++));
      timer = setTimeout(connect, wait);
    });
  }

  const reply = (w, m) => { try { w.readyState === 1 && w.send(JSON.stringify(m)); } catch {} };

  function handle(w, m) {
    if (m.t === "req") {
      const body = m.b ? Buffer.from(m.b, "base64") : null;
      const h = { ...m.h, host: `127.0.0.1:${port}` };
      if (body) h["content-length"] = body.length;
      const r = http.request({ host: "127.0.0.1", port, method: m.m, path: m.p, headers: h }, (res) => {
        const out = []; res.on("data", (c) => out.push(c));
        res.on("end", () => reply(w, { t: "res", id: m.id, s: res.statusCode, h: res.headers, b: Buffer.concat(out).toString("base64") }));
      });
      r.on("error", () => reply(w, { t: "res", id: m.id, s: 502, h: {}, b: "" }));
      r.setTimeout(28000, () => r.destroy());
      r.end(body || undefined);
    } else if (m.t === "wso") {
      const headers = { ...m.h }; delete headers.host; delete headers.cookie;
      const lw = new WebSocket(`ws://127.0.0.1:${port}${m.p}`, { headers: { "x-forwarded-for": headers["x-forwarded-for"] || "", "user-agent": headers["user-agent"] || "", origin: `http://127.0.0.1:${port}` } });
      const entry = { ws: lw, queue: [] };
      local.set(m.id, entry);
      lw.on("open", () => { for (const q of entry.queue) lw.send(q.d, { binary: q.bin }); entry.queue = []; });
      lw.on("message", (d, bin) => reply(w, { t: "wsm", id: m.id, d: bin ? Buffer.from(d).toString("base64") : d.toString(), bin: !!bin }));
      lw.on("close", () => { if (local.delete(m.id)) reply(w, { t: "wsc", id: m.id }); });
      lw.on("error", () => { if (local.delete(m.id)) reply(w, { t: "wsx", id: m.id }); });
    } else if (m.t === "wsm") {
      const l = local.get(m.id); if (!l) return;
      const d = m.bin ? Buffer.from(m.d, "base64") : m.d;
      if (l.ws.readyState === 1) l.ws.send(d, { binary: !!m.bin }); else l.queue.push({ d, bin: !!m.bin });
    } else if (m.t === "wsc") {
      const l = local.get(m.id); local.delete(m.id);
      try { l && l.ws.close(); } catch {}
    }
  }

  return {
    get state() { return state; },
    link,
    start(p) { port = p; wanted = true; connect(); },
    stop() { wanted = false; clearTimeout(timer); try { ws && ws.close(); } catch {} ws = null; set("off"); },
    restart() { try { ws && ws.terminate(); } catch {} },
    /** resolves true once connected, false after `ms` */
    ready(ms = 8000) { return new Promise((ok) => { if (state === "on") return ok(true); const t0 = Date.now(); const i = setInterval(() => { if (state === "on" || state === "taken" || Date.now() - t0 > ms) { clearInterval(i); ok(state === "on"); } }, 200); }); },
  };
}
module.exports = { createRelay, RELAY, pickBase };
