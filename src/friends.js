// Friends, on Asena's own server (music.asenatools.com, see vps/social.js).
// Every install has a unique ID (16 characters) plus a secret key only it knows, and a unique @username.
// People find you by name, @username or ID; requests, friends lists and photos live on the server,
// so nothing gets lost when someone is offline. Only what's in `presence()` is ever sent.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { pickBase } = require("./relay");

const ALPHA = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // no 0/O/1/I
const newCode = () => [...crypto.randomBytes(16)].map((b) => ALPHA[b % 32]).join("").match(/.{4}/g).join("-");
const normCode = (s) => String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/[01IO]/g, "");
const pretty = (c) => normCode(c).match(/.{4}/g).join("-");
const ERRORS = {
  NOT_FOUND: "Nobody with that @username or ID",
  THATS_YOU: "That's you",
  HANDLE_TAKEN: "That username is taken",
  HANDLE_INVALID: "Usernames are 3 to 20 letters, numbers, dots or underscores",
  SLOW_DOWN: "Too many tries, wait a minute",
  NO_REQUEST: "That request is gone",
  NOT_AN_IMAGE: "That photo couldn't be used",
};

function createFriends({ dataDir, presence, onChange, onRequest = () => {}, onAccepted = () => {}, log = () => {} }) {
  const file = path.join(dataDir, "friends.json");
  let st = (() => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } })();
  if (!st.code) st.code = newCode();
  if (!st.key) st.key = crypto.randomBytes(24).toString("hex");
  if (st.share === undefined) st.share = true;
  if (st.findable === undefined) st.findable = true;
  const save = () => fs.writeFile(file, JSON.stringify(st, null, 1), () => {});
  save();

  let S = null, lastErr = null, ready = false, base = null;
  let knownIncoming = new Set(st.knownIncoming || []);

  async function api(method, p, body, raw, ms = 12000) {
    base = await pickBase();
    const headers = { "x-id": normCode(st.code), "x-key": st.key };
    if (body !== undefined && !raw) headers["content-type"] = "application/json";
    const r = await fetch(base + "/_s" + p, { method, headers, body: raw ? body : body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || "HTTP " + r.status); e.code = j.error; throw e; }
    return j;
  }
  const say = (e) => ERRORS[e.code] || (e.code === "NO_NAME" ? "Pick your name first" : "Couldn't reach Asena's friends server");

  function took(j) {
    if (!j || !j.me) return;
    const before = S ? new Set(S.friends.map((f) => f.id)) : null;
    S = j; ready = true; lastErr = null;
    // someone accepted (or you accepted someone): say so, with their name
    if (before) for (const f of j.friends || []) if (!before.has(f.id)) onAccepted(f.name, f.handle);
    // a toast for new friend requests
    for (const r of j.incoming || []) if (!knownIncoming.has(r.id)) { knownIncoming.add(r.id); if (st.knownIncoming) onRequest(r.name, r.handle); }
    st.knownIncoming = [...knownIncoming].slice(-200);
    onChange();
  }

  let helloing = null;
  async function hello() {
    const p = presence();
    const old = !st.migrated ? (st.friends || []).map((f) => normCode(f.code)).filter((c) => c.length === 16) : [];
    const j = await api("POST", "/hello", { name: p.name, color: p.color, findable: st.findable, share: st.share, migrate: old });
    if (!st.migrated) { st.migrated = true; st.oldFriends = st.friends; delete st.friends; delete st.requests; delete st.seen; save(); }
    took(j);
    await syncProfile(); await syncAvatar();
  }
  function ensure() {
    if (ready) return Promise.resolve();
    if (!presence().name) return Promise.reject(Object.assign(new Error("no name yet"), { code: "NO_NAME" }));
    return (helloing = helloing || hello().finally(() => { helloing = null; }));
  }

  // name / colour / switches / photo follow what you set in the app
  async function syncProfile() {
    if (!S) return;
    const p = presence(), m = S.me, patch = {};
    if (p.name && p.name !== m.name) patch.name = p.name;
    if (p.color && p.color !== m.color) patch.color = p.color;
    if (st.findable !== m.findable) patch.findable = st.findable;
    if (st.share !== m.share) patch.share = st.share;
    if (Object.keys(patch).length) took(await api("POST", "/profile", patch));
  }
  async function syncAvatar() {
    if (!S) return;
    const f = presence().avatarFile;
    let hash = null, buf = null;
    try { if (f) { buf = fs.readFileSync(f); hash = crypto.createHash("sha1").update(buf).digest("hex"); } } catch {}
    if (hash && (hash !== st.avHash || !S.me.avatar)) { took(await api("PUT", "/avatar", buf, true)); st.avHash = hash; save(); }
    else if (!hash && S.me.avatar) { took(await api("DELETE", "/avatar")); st.avHash = null; save(); }
  }

  let lastSig = "", lastPost = 0;
  async function sendPresence(force) {
    if (!S) return;
    if (!st.share) return;
    const p = presence();
    const body = { room: p.room, playing: p.playing, song: p.song, link: p.link, listeners: p.listeners };
    const sig = JSON.stringify({ ...body, listeners: 0 });
    if (!force && sig === lastSig && Date.now() - lastPost < 40e3) return;
    if (!force && Date.now() - lastPost < 4e3) return;
    lastSig = sig; lastPost = Date.now();
    await api("POST", "/presence", body);
  }

  async function tick() {
    try {
      await ensure();
      took(await api("GET", "/me"));
      await syncProfile();
      await sendPresence(false);
    } catch (e) { lastErr = e.code === "NO_NAME" ? null : say(e); if (e.code !== "NO_NAME") log("friends: " + e.message); if (e.code === "BAD_AUTH" || e.code === "NO_PROFILE") ready = false; onChange(); }
  }
  let timers = [];
  // the server answers /wait the moment something changes for you (a request, an accept, a friend going live)
  let rev = null, waiting = false, stopped = false;
  async function waitLoop() {
    if (waiting) return; waiting = true;
    while (!stopped) {
      try {
        if (!ready) { await new Promise((r) => setTimeout(r, 1000)); continue; }
        base = await pickBase();
        const r = await fetch(base + "/_s/wait?rev=" + (rev === null ? "" : rev), { headers: { "x-id": normCode(st.code), "x-key": st.key }, signal: AbortSignal.timeout(40000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
        const changed = rev === null || j.rev !== rev; // first answer: catch up on anything that happened while starting
        rev = j.rev;
        if (changed) await tick();
      } catch { await new Promise((r) => setTimeout(r, 5000)); }
    }
    waiting = false;
  }
  function startLoops() {
    stopped = false; waitLoop();
    stopLoops();
    tick().then(() => sendPresence(true)).catch(() => {});
    timers.push(setInterval(tick, 15e3));
  }
  function stopLoops() { timers.forEach(clearInterval); timers = []; }
  startLoops();

  const asFriend = (f) => ({ code: f.id, handle: f.handle, name: f.name, color: f.color, avatar: f.avatar, online: !!f.online, playing: !!f.playing, song: f.song || null, room: f.room || null, link: f.link || null, listeners: f.listeners || 0, seen: f.seen || 0 });
  const asPerson = (p) => ({ code: p.id, handle: p.handle, name: p.name, color: p.color, avatar: p.avatar, at: p.at || 0, rel: p.rel });
  // run an action on the server, refresh, and return an error message or null
  async function act(fn) {
    try { await ensure(); const j = await fn(); if (j && j.me && j.friends) took(j); else if (j && j.me && j.me.me) took(j.me); else took(await api("GET", "/me")); return null; }
    catch (e) { return say(e); }
  }

  return {
    get code() { return st.code; },
    state: () => ({
      code: pretty(st.code), handle: S?.me.handle || null, name: S?.me.name || null, avatar: S?.me.avatar || null, ready, share: st.share, findable: st.findable,
      friends: (S?.friends || []).map(asFriend), requests: (S?.incoming || []).map(asPerson), sent: (S?.sent || []).map(asPerson),
      online: S?.online || 0, error: lastErr,
    }),
    // AI helpers on the relay (the Anthropic key lives there): kind "queue" or "parse"
    async ai(kind, body) { await ensure(); return api("POST", "/ai/" + kind, body, false, kind === "queue" ? 35000 : 12000); },
    async search(q) {
      await ensure();
      const j = await api("GET", "/search?q=" + encodeURIComponent(String(q || "").slice(0, 40)));
      return j.people.map(asPerson);
    },
    async request(to) {
      let result = null;
      const err = await act(async () => { const j = await api("POST", "/request", { to: String(to || "").trim() }); result = j.result; return j.me; });
      return err ? { error: err } : { result };
    },
    // where is this person right now? (fresh from the server: their live room, or nothing)
    async roomOf(to) {
      const who = "@" + String(to || "").trim().replace(/^@/, "").slice(0, 40); // the server takes a @username or an ID after "@"
      const r = await api("GET", "/room/@" + encodeURIComponent(who.slice(1)));
      return { name: r.name, handle: r.handle, id: r.id, live: !!r.live, link: r.link || null, room: r.room || null };
    },
    accept: (id) => act(() => api("POST", "/accept", { id })),
    ignore: (id) => act(() => api("POST", "/decline", { id })),
    cancel: (id) => act(() => api("POST", "/cancel", { id })),
    remove: (id) => act(() => api("POST", "/remove", { id })),
    setHandle: (h) => act(() => api("POST", "/profile", { handle: String(h || "").trim() })),
    setShare(on) { st.share = !!on; save(); if (!on && S) api("POST", "/presence", { offline: true }).catch(() => {}); tick(); onChange(); },
    setFindable(on) { st.findable = !!on; save(); tick(); onChange(); },
    nudge() { syncProfile().then(syncAvatar).then(() => sendPresence(false)).catch(() => {}); },
    stop() { stopped = true; stopLoops(); if (S && st.share) api("POST", "/presence", { offline: true }).catch(() => {}); },
  };
}

module.exports = { createFriends, normCode };
