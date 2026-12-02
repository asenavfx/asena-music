// Asena Music friends service: profiles (unique @username + ID), photos, friend requests,
// friends lists and "what my friends are playing". Mounted by relay.js under /_s/.
// Every install has a 16-character ID and a secret key that only that install knows.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { createAI } = require("./ai");

const ALPHA = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const norm = (c) => String(c || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/[01IO]/g, "");
const okId = (c) => c.length === 16 && [...c].every((ch) => ALPHA.includes(ch));
const pretty = (c) => c.match(/.{4}/g).join("-");
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const cleanName = (s) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
const HANDLE_RE = /^[a-z0-9](?:[a-z0-9._]{1,18}[a-z0-9])$/; // 3-20, letters/numbers/._ , not starting/ending with . or _
const RESERVED = new Set(["asena", "asenamusic", "admin", "support", "help", "official", "music", "asenatools", "mod", "staff", "system", "root", "null", "undefined"]);
const okColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c.toLowerCase() : "#a99bff");
const ONLINE_MS = 100e3;

function createSocial({ dataDir, hosts = ["music.asenatools.com"], log = () => {} }) {
  let base = "https://" + hosts[0];
  const ai = createAI({ dataDir, log });
  const FILE = path.join(dataDir, "social.json"), AV = path.join(dataDir, "avatars");
  fs.mkdirSync(AV, { recursive: true });
  let db = { users: {}, handles: {}, friends: {}, requests: {} };
  try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, "utf8")) }; } catch {}
  // friends: { id: [ids] }   requests: { toId: { fromId: ts } }
  let saveT = null;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { const tmp = FILE + ".tmp"; fs.writeFile(tmp, JSON.stringify(db), (e) => { if (!e) fs.rename(tmp, FILE, () => {}); }); }, 1000); };
  const flush = () => { clearTimeout(saveT); try { fs.writeFileSync(FILE, JSON.stringify(db)); } catch {} };

  const friendsOf = (id) => db.friends[id] || [];
  const areFriends = (a, b) => friendsOf(a).includes(b);
  const link = (a, b) => { for (const [x, y] of [[a, b], [b, a]]) { const l = db.friends[x] || (db.friends[x] = []); if (!l.includes(y)) l.push(y); } };
  const unlink = (a, b) => { for (const [x, y] of [[a, b], [b, a]]) if (db.friends[x]) db.friends[x] = db.friends[x].filter((z) => z !== y); };
  const dropReq = (to, from) => { if (db.requests[to]) { delete db.requests[to][from]; if (!Object.keys(db.requests[to]).length) delete db.requests[to]; } };
  const live = (u) => !!(u && u.share && u.presence && Date.now() - u.presence.ts < ONLINE_MS);

  function avatarUrl(u) { return u.av ? `${base}/_s/a/${u.id}?v=${u.av}` : null; }
  // what anyone may see
  function card(u, me) {
    const c = { id: pretty(u.id), handle: u.handle, name: u.name, color: u.color, avatar: avatarUrl(u) };
    if (me) c.rel = areFriends(me.id, u.id) ? "friend" : db.requests[me.id]?.[u.id] ? "incoming" : db.requests[u.id]?.[me.id] ? "sent" : u.id === me.id ? "you" : "none";
    return c;
  }
  // what friends see
  function friendCard(u) {
    const on = live(u), p = on ? u.presence : null;
    return { ...card(u), online: on, playing: !!p?.playing && !!p?.song, song: p?.song || null, room: p?.room || null, link: p?.link || null, listeners: p?.listeners || 0, seen: u.seen || 0 };
  }

  function uniqueHandle(name) {
    let stem = String(name || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "").slice(0, 14);
    if (stem.length < 3) stem = "listener";
    for (let i = 0; i < 50; i++) { const h = stem + (i ? Math.floor(1000 + Math.random() * 9000) : ""); if (!db.handles[h] && !RESERVED.has(h) && HANDLE_RE.test(h)) return h; }
    return "listener" + crypto.randomBytes(3).toString("hex");
  }
  function setHandle(u, h) {
    h = String(h || "").toLowerCase().replace(/^@/, "").trim();
    if (h === u.handle) return null;
    if (!HANDLE_RE.test(h)) return "HANDLE_INVALID";
    if (RESERVED.has(h) || (db.handles[h] && db.handles[h] !== u.id)) return "HANDLE_TAKEN";
    if (u.handle) delete db.handles[u.handle];
    u.handle = h; db.handles[h] = u.id; return null;
  }

  // who is asking? (headers x-id + x-key)
  function auth(req) {
    const id = norm(req.headers["x-id"]), key = String(req.headers["x-key"] || "");
    if (!okId(id) || key.length < 24) return { err: "BAD_AUTH" };
    const u = db.users[id];
    if (!u) return { id, key, fresh: true };
    if (u.key !== sha(key)) return { err: "BAD_AUTH" };
    return { id, u };
  }
  function find(q) {
    const s = String(q || "").trim();
    if (s.startsWith("@") || /^[a-z0-9._]{3,20}$/i.test(s) && db.handles[s.toLowerCase()]) { const id = db.handles[s.replace(/^@/, "").toLowerCase()]; if (id) return db.users[id]; }
    const id = norm(s); if (okId(id) && db.users[id]) return db.users[id];
    return null;
  }

  // ---------- small per-IP limiter ----------
  const hits = new Map();
  setInterval(() => hits.clear(), 60e3).unref();
  const limited = (ip, kind, max) => { const k = ip + "|" + kind, n = (hits.get(k) || 0) + 1; hits.set(k, n); return n > max; };

  async function body(req, max = 64 << 10) {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error("TOO_BIG"), { code: 413 }); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" }); res.end(JSON.stringify(obj)); };

  // ---------- requests ----------
  async function handle(req, res, ip) {
    const h = String(req.headers.host || "").toLowerCase(); base = "https://" + (hosts.includes(h) ? h : hosts[0]);
    const u0 = new URL(req.url, "http://x"), p = u0.pathname.slice(3); // after "/_s"
    if (req.method === "OPTIONS") { res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type,x-id,x-key", "access-control-allow-methods": "GET,POST,PUT,DELETE" }); return res.end(); }
    if (limited(ip, "all", 240)) return json(res, 429, { error: "SLOW_DOWN" });

    // public: a profile photo
    let m = p.match(/^\/a\/([0-9A-Z]{16})$/);
    if (m && req.method === "GET") {
      const u = db.users[m[1]];
      if (!u || !u.av) { res.writeHead(404); return res.end(); }
      const f = path.join(AV, u.id + "." + u.avExt);
      return fs.readFile(f, (e, buf) => {
        if (e) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { "content-type": "image/" + (u.avExt === "jpg" ? "jpeg" : u.avExt), "cache-control": "public, max-age=604800, immutable", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" });
        res.end(buf);
      });
    }
    // public: a host's room (for the join page and the phone app). Only if they share it.
    m = p.replace(/%40/gi, "@").match(/^\/room\/(@?[0-9A-Za-z._-]{3,24})$/); // "@" may arrive encoded
    if (m && req.method === "GET") {
      const u = find(decodeURIComponent(m[1]));
      if (!u) return json(res, 404, { error: "NOT_FOUND" });
      const on = live(u);
      return json(res, 200, { ...card(u), live: on && !!u.presence.link, link: on ? u.presence.link || null : null, room: on ? u.presence.room || null : null, song: on ? u.presence.song || null : null, listeners: on ? u.presence.listeners || 0 : 0 });
    }
    if (p === "/stats" && req.method === "GET") return json(res, 200, { users: Object.keys(db.users).length, online: Object.values(db.users).filter(live).length });
    // GIF search for every Asena Music room, with the owner's GIPHY key (kept on this server only)
    if (p === "/gifs" && req.method === "GET") {
      if (limited(ip, "gifs", 40)) return json(res, 429, { error: "SLOW_DOWN" });
      const q = String(u0.searchParams.get("q") || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 50);
      try { return json(res, 200, { gifs: await gifSearch(q) }); }
      catch (e) { return json(res, 503, { error: e.message === "NO_KEY" ? "NO_KEY" : "GIFS_BUSY" }); }
    }

    // everything else needs your ID + key
    const a = auth(req);
    if (a.err) return json(res, 401, { error: a.err });
    let me = a.u;

    if (p === "/hello" && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString() || "{}");
      if (a.fresh) {
        if (limited(ip, "signup", 10)) return json(res, 429, { error: "SLOW_DOWN" });
        me = db.users[a.id] = { id: a.id, key: sha(a.key), name: cleanName(b.name) || "Listener", color: okColor(b.color), handle: null, av: 0, avExt: null, findable: b.findable !== false, share: b.share !== false, created: Date.now(), seen: Date.now(), presence: null };
        if (!b.handle || setHandle(me, b.handle)) { setHandle(me, uniqueHandle(me.name)); me.autoHandle = true; }
        // bring over friends from the old system: a request to each (mutual ones become friends right away)
        for (const old of (Array.isArray(b.migrate) ? b.migrate.slice(0, 200) : [])) { const id = norm(old); if (okId(id) && id !== me.id) request(me, id); }
        log("new profile", me.handle);
      }
      me.seen = Date.now(); save();
      return json(res, 200, mine(me));
    }
    if (!me) return json(res, 401, { error: "NO_PROFILE" });
    me.seen = Date.now();

    if (p.startsWith("/ai/") && req.method === "POST") {
      if (limited(ip, "ai", 30)) return json(res, 429, { error: "SLOW_DOWN" });
      const [code, out] = await ai.handle(p.slice(4), JSON.parse((await body(req)).toString() || "{}"), me);
      return json(res, code, out);
    }
    if (p === "/me" && req.method === "GET") return json(res, 200, mine(me));
    if (p === "/wait" && req.method === "GET") {
      const cur = () => revs.get(me.id) || 0, want = u0.searchParams.get("rev");
      if (want === null || want === "" || +want !== cur()) return json(res, 200, { rev: cur() });
      return new Promise((done) => {
        const prev = waiters.get(me.id); if (prev) prev(); // one wait per app
        const finish = () => { clearTimeout(t); if (waiters.get(me.id) === finish) waiters.delete(me.id); if (!res.writableEnded) json(res, 200, { rev: cur() }); done(); };
        const t = setTimeout(finish, 25e3);
        waiters.set(me.id, finish);
        req.on("close", () => { if (waiters.get(me.id) === finish) { waiters.delete(me.id); clearTimeout(t); done(); } });
      });
    }

    if (p === "/profile" && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString() || "{}");
      if (b.handle !== undefined) { const e = setHandle(me, b.handle); if (e) return json(res, 400, { error: e }); me.autoHandle = false; }
      if (b.name !== undefined && cleanName(b.name) && cleanName(b.name) !== me.name) {
        me.name = cleanName(b.name);
        bumpRelated(me.id);
      }
      if (b.color !== undefined) me.color = okColor(b.color);
      if (b.findable !== undefined) me.findable = !!b.findable;
      if (b.share !== undefined) { me.share = !!b.share; if (!me.share) me.presence = null; }
      save(); return json(res, 200, mine(me));
    }
    if (p === "/avatar" && req.method === "PUT") {
      const buf = await body(req, 600 << 10);
      const ext = buf[0] === 0x89 && buf[1] === 0x50 ? "png" : buf[0] === 0xff && buf[1] === 0xd8 ? "jpg" : buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP" ? "webp" : buf.slice(0, 3).toString() === "GIF" ? "gif" : null;
      if (!ext) return json(res, 400, { error: "NOT_AN_IMAGE" });
      if (me.avExt && me.avExt !== ext) fs.rm(path.join(AV, me.id + "." + me.avExt), () => {});
      fs.writeFileSync(path.join(AV, me.id + "." + ext), buf);
      me.avExt = ext; me.av = (me.av || 0) + 1; save(); bumpRelated(me.id);
      return json(res, 200, mine(me));
    }
    if (p === "/avatar" && req.method === "DELETE") {
      if (me.avExt) fs.rm(path.join(AV, me.id + "." + me.avExt), () => {});
      me.av = 0; me.avExt = null; save(); return json(res, 200, mine(me));
    }
    if (p === "/presence" && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString() || "{}");
      if (b.offline || !me.share) me.presence = null;
      else {
        const s = b.song && typeof b.song === "object" ? { title: String(b.song.title || "").slice(0, 160), author: String(b.song.author || "").slice(0, 100), thumb: /^https:\/\//.test(b.song.thumb || "") ? String(b.song.thumb).slice(0, 400) : null } : null;
        const lk = /^https:\/\/([\w-]+\.trycloudflare\.com|music\.asenatools\.com\/r\/[0-9A-Z]{16}|[\w-]+\.sslip\.io\/r\/[0-9A-Z]{16})\/?$/.test(b.link || "") ? b.link : null;
        const was = live(me) ? (me.presence.song?.title || "") + "|" + !!me.presence.link : null;
        me.presence = { room: cleanName(b.room) || null, song: s, playing: !!b.playing, link: lk, listeners: Math.max(0, Math.min(999, +b.listeners || 0)), ts: Date.now() };
        const now = (me.presence.song?.title || "") + "|" + !!me.presence.link;
        if (was !== now) bumpFriends(me.id); // came online, changed song, or opened a link
      }
      return json(res, 200, { ok: true });
    }
    if (p === "/search" && req.method === "GET") {
      if (limited(ip, "search", 40)) return json(res, 429, { error: "SLOW_DOWN" });
      const q = String(u0.searchParams.get("q") || "").trim().slice(0, 40);
      if (q.length < 2) return json(res, 200, { people: [] });
      const out = new Map();
      const exact = find(q); if (exact) out.set(exact.id, exact); // an exact @username or ID always finds them
      const nq = q.toLowerCase().replace(/^@/, "");
      for (const u of Object.values(db.users)) {
        if (out.size >= 25) break;
        if (!u.findable || out.has(u.id)) continue;
        if (u.name.toLowerCase().includes(nq) || (u.handle || "").startsWith(nq)) out.set(u.id, u);
      }
      const rank = (u) => (u.id === exact?.id ? 4 : 0) + ((u.handle || "") === nq ? 3 : 0) + (u.name.toLowerCase().startsWith(nq) ? 2 : 0) + (areFriends(me.id, u.id) ? 1 : 0);
      return json(res, 200, { people: [...out.values()].filter((u) => u.id !== me.id).sort((x, y) => rank(y) - rank(x) || (y.seen || 0) - (x.seen || 0)).slice(0, 20).map((u) => card(u, me)) });
    }
    const b = req.method === "POST" ? JSON.parse((await body(req)).toString() || "{}") : {};
    if (p === "/request") {
      if (limited(ip, "request", 30)) return json(res, 429, { error: "SLOW_DOWN" });
      const them = find(b.to);
      if (!them) return json(res, 404, { error: "NOT_FOUND" });
      if (them.id === me.id) return json(res, 400, { error: "THATS_YOU" });
      const r = request(me, them.id); save();
      return json(res, 200, { result: r, me: mine(me) });
    }
    if (p === "/accept") { const id = norm(b.id); if (!db.requests[me.id]?.[id]) return json(res, 404, { error: "NO_REQUEST" }); bump(me.id, id); dropReq(me.id, id); link(me.id, id); save(); return json(res, 200, mine(me)); }
    if (p === "/decline") { dropReq(me.id, norm(b.id)); bump(me.id, norm(b.id)); save(); return json(res, 200, mine(me)); }
    if (p === "/cancel") { dropReq(norm(b.id), me.id); bump(me.id, norm(b.id)); save(); return json(res, 200, mine(me)); }
    if (p === "/remove") { const id = norm(b.id); unlink(me.id, id); bump(me.id, id); dropReq(me.id, id); dropReq(id, me.id); save(); return json(res, 200, mine(me)); }
    return json(res, 404, { error: "NOT_FOUND" });
  }

  // GIPHY's free (beta) key allows about 100 searches an hour for everyone together, so every answer is
  // remembered: trending for 30 minutes, a search for 12 hours. If GIPHY says "too many", the last answer is reused.
  const gifCache = new Map();
  async function gifSearch(q) {
    const hit = gifCache.get(q), fresh = q ? 12 * 3600e3 : 30 * 60e3;
    if (hit && Date.now() - hit.at < fresh) return hit.list;
    const key = process.env.GIPHY_KEY;
    if (!key) throw new Error("NO_KEY");
    const b = "https://api.giphy.com/v1/gifs/";
    const url = q ? `${b}search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=24&rating=pg-13` : `${b}trending?api_key=${encodeURIComponent(key)}&limit=24&rating=pg-13`;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error("GIPHY " + r.status);
      const j = await r.json();
      const list = (j.data || []).map((g) => {
        const s = g.images?.fixed_width || {}, o = g.images?.downsized_medium || g.images?.original || {};
        return { id: g.id, title: g.title, preview: s.webp || s.url, url: o.url, w: Number(o.width) || Number(s.width), h: Number(o.height) || Number(s.height) };
      }).filter((g) => g.preview && g.url);
      gifCache.set(q, { at: Date.now(), list });
      if (gifCache.size > 3000) gifCache.delete(gifCache.keys().next().value);
      return list;
    } catch (e) {
      log("gifs: " + e.message);
      if (hit) return hit.list; // stale is better than nothing
      throw e;
    }
  }

  // "anything new for me?" — apps wait on /wait and get an answer the moment something changes for them
  const revs = new Map(), waiters = new Map();
  function bump(...ids) {
    for (const id of ids) {
      if (!id) continue;
      revs.set(id, (revs.get(id) || 0) + 1);
      const w = waiters.get(id); if (w) { waiters.delete(id); w(); }
    }
  }
  const bumpFriends = (id) => bump(...friendsOf(id));
  // friends + anyone with a request waiting either way (they show your name and photo too)
  const bumpRelated = (id) => bump(...friendsOf(id), ...Object.keys(db.requests[id] || {}), ...Object.keys(db.requests).filter((to) => db.requests[to][id]));

  function request(me, id) {
    if (!db.users[id]) return "unknown";
    bump(me.id, id);
    if (areFriends(me.id, id)) return "friends";
    if (db.requests[me.id]?.[id]) { dropReq(me.id, id); link(me.id, id); return "friends"; } // they asked first: that's a yes both ways
    (db.requests[id] || (db.requests[id] = {}))[me.id] = Date.now();
    return "sent";
  }
  function mine(me) {
    const inc = Object.entries(db.requests[me.id] || {}).map(([id, at]) => db.users[id] && { ...card(db.users[id]), at }).filter(Boolean).sort((a, b) => b.at - a.at);
    const sent = Object.entries(db.requests).filter(([, from]) => from[me.id]).map(([id]) => db.users[id] && { ...card(db.users[id]), at: db.requests[id][me.id] }).filter(Boolean);
    const friends = friendsOf(me.id).map((id) => db.users[id]).filter(Boolean).map(friendCard)
      .sort((a, b) => (b.online - a.online) || (b.playing - a.playing) || (b.seen - a.seen));
    return { me: { ...card(me), findable: me.findable, share: me.share }, friends, incoming: inc, sent, online: Object.values(db.users).filter(live).length };
  }

  return { handle, flush };
}
module.exports = { createSocial };
