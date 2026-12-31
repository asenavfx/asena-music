// Asena Music server: one room, everyone in sync.
// Roles: host (full control) · dj (controls music) · listener (listen, chat, react, request, vote-skip)
const http = require("http");
// some networks time out on IPv6 for YouTube/Spotify/ntfy: try IPv4 first
require("dns").setDefaultResultOrder("ipv4first");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const QRCode = require("qrcode");
const src = require("./sources");
const { DiscordPresence } = require("./discord");
const { createStats } = require("./stats");
const { createFriends } = require("./friends");
const { createStatic, MIME } = require("./static");
const { createGoogle } = require("./google");
const ytb = require("./ytbridge");
const { createMeta, genreKey } = require("./meta");
const { createRelay } = require("./relay");
const { RELAY_HOST_RE } = require("./config");
const yts = require("./youtube");
const lyricsync = require("./lyricsync");

/**
 * Line the lyrics up with this video using its captions. ly: lrclib result (or null), cap: the video's captions
 * (or null), dur: the video's length. Lyrics timed here have duration = video length and aligned = true, so the
 * player uses them as they are (no speed/offset guessing).
 */
function timeToVideo(ly, cap, dur) {
  if (!cap || !cap.words.length) return ly;
  const aligned = (synced, via) => ({ ...(ly || {}), synced, duration: dur, songLen: dur, tempoHint: null, aligned: true, via });
  if (ly && ly.synced) {
    const rows = ly.synced.split("\n").map((l) => l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/)).filter(Boolean);
    const times = lyricsync.fitSynced(rows.map((m) => +m[1] * 60 + +m[2]), rows.map((m) => m[3]), cap.words);
    return times ? aligned(lyricsync.lrc(times, rows.map((m) => m[3])), "lrclib.net, timed to this video") : ly;
  }
  if (ly && ly.plain) {
    const lines = ly.plain.split("\n").map((x) => x.trim()).filter(Boolean);
    const times = lyricsync.alignLines(lines, cap.words);
    return times ? aligned(lyricsync.lrc(times, lines), "lrclib.net, timed to this video") : ly;
  }
  // no lyrics anywhere: the video's own captions are the lyrics (auto captions only if they caught enough words)
  if (cap.kind === "manual" || cap.words.length >= 40) {
    return { synced: lyricsync.lrc(cap.lines.map((l) => l.t), cap.lines.map((l) => l.text)), plain: null, title: "", artist: "",
      duration: dur, songLen: dur, tempoHint: null, aligned: true, via: cap.kind === "manual" ? "YouTube subtitles" : "YouTube auto captions" };
  }
  return ly;
}

// one bad message or a failed lookup must never take the whole room down
process.on("uncaughtException", (e) => console.error("uncaught:", e && e.stack || e));
process.on("unhandledRejection", (e) => console.error("unhandled rejection:", e && e.stack || e));
// ids that come from clients and become object keys: safe characters, and never "__proto__", "constructor", ...
const safeId = (v) => typeof v === "string" && /^[\w-]{6,40}$/.test(v) && !(v in Object.prototype);
const dict = (o) => Object.assign(Object.create(null), o && typeof o === "object" ? o : {});

const PUBLIC = path.join(__dirname, "..", "public");
const APP_VERSION = (() => { try { return require("../package.json").version; } catch { return ""; } })();
const uid = () => crypto.randomBytes(6).toString("hex");
const COLORS = ["#ff5c8a", "#ffb547", "#5ce1e6", "#8b5cf6", "#38d39f", "#ff7a45", "#c86bfa", "#4da3ff", "#f25f5c", "#9be15d"];
const IMG_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

function start(opts = {}) {
  const dataDir = opts.dataDir || path.join(process.cwd(), "data");
  const upDir = path.join(dataDir, "uploads");
  const avDir = path.join(dataDir, "avatars");
  fs.mkdirSync(upDir, { recursive: true });
  fs.mkdirSync(avDir, { recursive: true });
  const AV_RE = /^\/u\/a\/[a-f0-9]{12}\.(png|jpg|webp|gif)$/;
  // your photo on your Asena account (the friends server): the same picture in every room
  // a dancer's look for the 3D visuals: body shape, colours, mask (anything else is dropped)
  const HEX = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || "") ? v.toLowerCase() : d);
  const num = (v, a, b, d) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, +v)) : d);
  const cleanLook = (l) => (l && typeof l === "object" ? { build: num(l.build, 0.75, 1.7, 1), height: num(l.height, 0.8, 1.2, 1), head: num(l.head, 0.85, 1.5, 1),
    skin: HEX(l.skin, "#c68e6a"), shirt: HEX(l.shirt, "#8b5cf6"), pants: HEX(l.pants, "#22222c"), shoes: HEX(l.shoes, "#f2f2f2"), mask: ["photo", "clown", "robot", "plain"].includes(l.mask) ? l.mask : "photo" } : null);
  const ACCOUNT_AV_RE = new RegExp(`^https://(music\\.asenatools\\.com|${RELAY_HOST_RE})/_s/a/[0-9A-Z]{16}\\?v=\\d{1,6}$`);
  const DB = path.join(dataDir, "room.json");
  const stats = createStats(dataDir);
  const meta = createMeta(dataDir);
  // Spotify gives no per-song covers: the album cover from Apple, else Spotify's own cover for that song (both cached)
  const fillArt = async (tracks) => {
    for (let i = 0; i < tracks.length; i += 6) await Promise.all(tracks.slice(i, i + 6).map(async (t) => {
      if (t.thumb) return;
      const inf = await meta.info(t).catch(() => null);
      const art = inf?.art || (t.spId ? await src.spotifyArt(t.spId) : "");
      if (art) { t.thumb = art; t.art = art; }
    }));
  };
  const log = opts.log || console.log;

  // old chat pictures are cleared after a week
  try { for (const f of fs.readdirSync(upDir)) { const p = path.join(upDir, f); if (Date.now() - fs.statSync(p).mtimeMs > 7 * 864e5) fs.unlinkSync(p); } } catch {}

  // ---------------- persistent state ----------------
  const saved = (() => { try { return JSON.parse(fs.readFileSync(DB, "utf8")); } catch { return {}; } })();
  const hostKey = saved.hostKey || crypto.randomBytes(16).toString("hex");
  // what everyone else sees of a guest: a hash of their private id (the private one is what roles and bans key on)
  const pubId = (cid) => crypto.createHash("sha256").update(hostKey + ":" + cid).digest("hex").slice(0, 12);
  const settings = Object.assign({
    roomName: "Asena Music", tagline: "Listening together", accent: "#8b5cf6",
    everyoneDJ: false, requests: true, voteSkip: true, voteRatio: 0.5,
    autoplay: true, audioVersions: true, repeat: "off", locked: false, chat: true, images: true, publicLink: !!opts.share,
    giphyKey: "", discordId: "", discord: true,
  }, saved.settings || {});
  const FX0 = { speed: 1, pitch: true, bass: 0, mid: 0, treble: 0, reverb: 0, xfade: 0 };
  settings.fx = { ...FX0, ...(settings.fx || {}) };
  const speedNow = () => (room.playing && room.current?.source !== "sc" ? settings.fx.speed || 1 : 1); // SoundCloud's player has no speed control
  const room = {
    current: saved.current || null,
    queue: saved.queue || [],
    history: saved.history || [],
    liked: saved.liked || [],          // the room's liked songs (a built-in playlist)
    playing: false,
    position: saved.position || 0,
    since: Date.now(),
    loading: false,
  };
  // playlists: { id: { id, name, tracks, by, updated } } (older saves were { name: tracks })
  // artists each person follows (cid -> [{ name, image, at }])
  const FOLLOWS = path.join(dataDir, "follows.json");
  const follows = dict((() => { try { return JSON.parse(fs.readFileSync(FOLLOWS, "utf8")); } catch { return {}; } })());
  let followsTimer;
  const saveFollows = () => { clearTimeout(followsTimer); followsTimer = setTimeout(() => fs.writeFile(FOLLOWS, JSON.stringify(follows), () => {}), 2000); };
  const playlists = Object.create(null);
  for (const [k, v] of Object.entries(saved.playlists || {})) {
    if (Array.isArray(v)) { const id = uid(); playlists[id] = { id, name: k, tracks: v.map((t) => ({ ...t, uid: uid() })), by: "", updated: Date.now() }; }
    else playlists[k] = v;
  }
  const lyricSync = dict(saved.lyricSync); // trackKey -> { offset, rate }
  const roles = dict(saved.roles);          // cid -> "dj"
  const requests = [];
  const chat = [];
  const banned = new Set(), bannedIps = new Set();
  let votes = new Set(), likes = new Set();
  const links = { lan: [], public: null, tunnel: "off" };
  // Connect YouTube: scan a QR code / enter a code on google.com/device, then read YouTube Music history + liked music
  const google = createGoogle({ dataDir, log });
  const ytState = { busy: false, error: null };
  async function ytRead(cid, quiet) {
    ytState.busy = "reading"; ytState.error = null; sync();
    try {
      const r = await google.readTaste();
      const n = stats.saveTaste(cid, r.items);
      settings.ytSync = { at: Date.now(), cid, history: r.history, liked: r.liked, songs: n };
      if (!quiet) notify(`YouTube connected: ${r.history} songs from your history, ${r.liked} liked songs`, isHost);
    } catch (e) { ytState.error = e.message; if (!quiet) notify("Couldn't read YouTube: " + e.message, isHost); }
    ytState.busy = false; sync();
  }
  async function ytConnect(cid) {
    if (ytState.busy) return;
    if (google.status().connected) return ytRead(cid);
    try {
      ytState.error = null;
      await google.startDevice((err) => { if (err) { ytState.error = err.message; sync(); } else ytRead(cid); });
    } catch (e) { ytState.error = e.message; }
    sync();
  }
  // refresh in the background twice a day so For you keeps up with what you play on YouTube
  setTimeout(() => { if (google.status().connected && settings.ytSync?.cid && Date.now() - (settings.ytSync.at || 0) > 12 * 3600e3) ytRead(settings.ytSync.cid, true); }, 20e3);
  let friendsTimer;
  // in the desktop app, while you're in a friend's room, their song is what you're listening to (Discord + friends)
  let visit = null;
  function visiting() { return visit && Date.now() - visit.ts < 45e3 ? visit : null; }
  const friends = createFriends({
    dataDir, log,
    // exactly what friends get to see (only while "Show me to friends" is on)
    onRequest: (name, handle) => { const text = `${name}${handle ? " (@" + handle + ")" : ""} sent you a friend request`; emit({ type: "toast", text: text + ". Tap to see it.", go: "room", ms: 9000 }, isHost); opts.onNotify && opts.onNotify(text, "friends"); },
    presence: () => (v => ({
      name: settings.hostName || null, color: settings.hostColor || null,
      avatarFile: settings.hostAvatar && AV_RE.test(settings.hostAvatar) ? path.join(avDir, path.basename(settings.hostAvatar)) : null,
      room: v ? v.roomName : settings.roomName, playing: v ? !!v.playing : !!(room.playing && room.current),
      song: v ? (v.title ? { title: v.title, author: v.author, thumb: /^https:/.test(v.thumb || "") ? v.thumb : null } : null) : room.current ? { title: room.current.title, author: room.current.author, thumb: room.current.thumb } : null,
      link: v ? v.link : links.public, listeners: v ? v.listeners || 0 : (() => { try { return new Set(listeners().map((c) => c.cid)).size; } catch { return 0; } })(), status: "online", // the room may not be set up yet on the first call
    }))(visiting()),
    onAccepted: (name, handle) => { const text = `You and ${name}${handle ? " (@" + handle + ")" : ""} are friends now`; emit({ type: "toast", text, go: "room", ms: 7000 }, isHost); opts.onNotify && opts.onNotify(text, "friends"); },
    onChange: () => { clearTimeout(friendsTimer); friendsTimer = setTimeout(() => { for (const [ws, c] of clients) if (c.joined && isHost(c) && ws.readyState === 1) ws.send(JSON.stringify(snapshotFor(c))); }, 200); },
  });

  let appUpdate = null; // set by the desktop app when a new version is out
  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const data = { hostKey, settings, current: room.current, position: nowPos(), queue: room.queue,
        history: room.history.slice(0, 100), liked: room.liked.slice(0, 500), playlists, roles, lyricSync };
      fs.writeFile(DB + ".tmp", JSON.stringify(data), (e) => { if (!e) fs.rename(DB + ".tmp", DB, () => {}); });
    }, 800);
  }
  if (!saved.hostKey) setTimeout(save, 0);

  // a new song's clock waits until a player has really started it (YouTube takes 1-3 s to load); otherwise every player
  // starts "behind" and jumps ahead to catch up, cutting off the first seconds of every song
  let starting = null; // { uid, timer }
  const nowPos = () => room.playing && !starting ? room.position + (Date.now() - room.since) / 1000 * speedNow() : room.position;
  function holdClock() {
    clearTimeout(starting && starting.timer);
    const c = room.current; if (!c || !room.playing) { starting = null; return; }
    starting = { uid: c.uid, timer: setTimeout(() => startClock(c.uid, room.position), 6000) }; // nobody reported in: go anyway
  }
  function startClock(u, at) {
    if (!starting || starting.uid !== u || room.current?.uid !== u) return;
    clearTimeout(starting.timer); starting = null;
    room.position = at; room.since = Date.now(); armEndTimer(); sync();
  }
  const trackKey = (t) => t ? (t.source === "sc" || t.source === "ia" ? t.source + ":" + t.url : "yt:" + t.id) : "";
  const cleanTrack = (t) => ({
    source: t.source, id: t.id, url: t.url, q: t.q, title: String(t.title || "").slice(0, 200),
    author: String(t.author || "").slice(0, 120), duration: Number(t.duration) || 0, thumb: String(t.thumb || "").slice(0, 500),
    ...(t.start > 0 ? { start: Math.min(3600, +t.start) } : {}), ...(t.end > 0 ? { end: Math.min(7200, +t.end) } : {}),
    ...(t.fade >= 0 && t.fade !== null && t.fade !== "" ? { fade: Math.min(20, +t.fade) } : {}), ...(t.pair ? { pair: String(t.pair).slice(0, 80) } : {}),
    ...(t.source === "ia" && /^https?:\/\/creativecommons\.org\//.test(t.license || "") ? { license: String(t.license).slice(0, 120) } : {}),
    ...(/^https:\/\/is\d-ssl\.mzstatic\.com\//.test(t.art || "") ? { art: t.art, album: String(t.album || "").slice(0, 120), genre: String(t.genre || "").slice(0, 40), year: String(t.year || "").slice(0, 4), artist: String(t.artist || "").slice(0, 120) } : {}),
  });
  const validTrack = (t) => (t.source === "yt" && /^[\w-]{11}$/.test(t.id)) || (t.source === "sc" && /^https:\/\/soundcloud\.com\//.test(t.url || "")) || (t.source === "ia" && src.IA_URL.test(t.url || "") && t.id === t.url) || (t.source === "pending" && t.q);

  // ---------------- clients ----------------
  const clients = new Map(); // ws -> { cid, name, color, role, joined, token }
  const listeners = () => [...clients.values()].filter((c) => c.joined);
  const uniqPeople = () => { const m = new Map(); for (const c of listeners()) if (!m.has(c.cid) || c.joinedAt < m.get(c.cid).joinedAt) m.set(c.cid, c); return [...m.values()]; };
  const byToken = (tok) => tok && [...clients.values()].find((c) => c.joined && c.token === tok);
  const roleOf = (c) => (c.role === "host" ? "host" : roles[c.cid] === "dj" ? "dj" : "listener");
  const canControl = (c) => c && (roleOf(c) !== "listener" || settings.everyoneDJ);
  const isHost = (c) => c && c.role === "host";
  const anyControl = () => listeners().some(canControl);
  // reactions: short emoji only (they become object keys and go into the page)
  const isEmoji = (e) => e.length <= 16 && /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f)+$/u.test(e);

  function publicSettings(c) {
    const s = { ...settings };
    s.hasGiphy = true; // Asena's server provides GIFs; an own key is optional
    delete s.ytImportKey; delete s.ytImportCid; delete s.extOrigin; delete s.extPairUntil;
    if (s.ytSync) { s.ytSync = { ...s.ytSync }; delete s.ytSync.cid; }
    if (!isHost(c)) { delete s.giphyKey; delete s.discordId; }
    return s;
  }

  function snapshotFor(c) {
    const seen = new Set();
    const people = listeners().filter((p) => !seen.has(p.cid) && seen.add(p.cid)).map((p) => ({ cid: p.pid, name: p.name, color: p.color, avatar: p.avatar || null, role: roleOf(p), fid: p.fid || null, handle: p.handle || null, look: p.look || null }));
    const need = Math.max(1, Math.ceil(people.length * settings.voteRatio));
    return {
      type: "state",
      serverTime: Date.now(),
      current: room.current, queue: room.queue, history: room.history.slice(0, 60),
      playing: room.playing, position: nowPos(), loading: room.loading, starting: !!starting,
      fade: room.fade && room.current && room.fade.to === room.current.uid ? room.fade : null,
      upNext: (() => { const n = room.queue[0] || (room.current && radioPick && radioPick.for === room.current.uid && radioPick.t) || null; return n && n.source === "yt" ? { id: n.id, start: n.start || 0 } : null; })(),
      settings: publicSettings(c),
      people,
      votes: { count: votes.size, need, mine: votes.has(c.cid) },
      likes: { count: likes.size, mine: likes.has(c.cid), saved: !!room.current && room.liked.some((t) => trackKey(t) === trackKey(room.current)) },
      requests: (canControl(c) ? requests : requests.filter((r) => r.cid === c.cid)).map(({ cid, ...r }) => r),
      playlists: Object.values(playlists).sort((a, b) => b.updated - a.updated).map((p) => ({ id: p.id, name: p.name, count: p.tracks.length, by: p.by, covers: p.tracks.slice(0, 4).map((t) => t.thumb).filter(Boolean) })),
      likedCount: room.liked.length,
      lyricSync: room.current ? lyricSync[trackKey(room.current)] || null : null,
      links: { public: links.public, lan: links.lan, tunnel: links.tunnel, via: links.via || null },
      app: { desktop: !!opts.desktop, discord: discordState, version: APP_VERSION, update: isHost(c) ? appUpdate : null },
      friends: isHost(c) ? friends.state() : null,
      youtube: isHost(c) ? { ...ytState, ...google.status(), connected: google.status().connected || !!settings.ytSync, sync: settings.ytSync || null, ext: { paired: !!settings.extOrigin, pairing: settings.extPairUntil > Date.now() } } : null,
      you: { follows: (follows[c.cid] || []).map((f) => f.name), hasTaste: stats.hasTaste(c.cid), cid: c.pid, name: c.name, color: c.color, avatar: c.avatar || null, role: roleOf(c), control: canControl(c), host: isHost(c), token: c.token },
    };
  }

  let syncQueued = false;
  function sync() {
    if (syncQueued) return;
    syncQueued = true;
    setImmediate(() => {
      syncQueued = false;
      for (const [ws, c] of clients) if (c.joined && ws.readyState === 1) ws.send(JSON.stringify(snapshotFor(c)));
      save();
      nowPlayingHook();
    });
  }
  function emit(msg, filter) {
    const data = JSON.stringify(msg);
    for (const [ws, c] of clients) if (c.joined && ws.readyState === 1 && (!filter || filter(c))) ws.send(data);
  }
  function pushChat(m) { chat.push(m); if (chat.length > 200) chat.shift(); emit({ type: "chat", msg: m }); }
  const system = (text) => pushChat({ id: uid(), system: true, text, ts: Date.now() });
  const notify = (text, filter) => emit({ type: "toast", text }, filter);

  // Discord / other listeners of "now playing" (desktop app)
  let lastHook = "";
  let discordState = "off";
  const discord = new DiscordPresence((st) => setDiscordState(st));
  setInterval(() => { if (visit && !visiting()) { visit = null; lastHook = ""; } nowPlayingHook(); }, 15e3).unref?.();
  function nowPlayingHook() {
    const t = room.current, v = visiting();
    const info = v ? (v.title && v.playing ? { title: v.title, author: v.author, thumb: v.thumb, album: "", duration: v.duration, position: v.position + (Date.now() - v.ts) / 1000, playing: true,
      url: v.url, link: v.link, listeners: 0, roomName: v.roomName } : null)
      : t && !room.loading ? { title: t.title, author: t.artist || t.author, thumb: t.art || t.thumb, album: t.album || "", duration: t.duration, position: nowPos(), playing: room.playing,
      url: t.source === "yt" ? `https://youtu.be/${t.id}` : t.url, link: links.public, listeners: listeners().length, roomName: settings.roomName } : null;
    // only push when the song, play state, a seek, or the link changes (Discord rate-limits updates)
    const startedAt = info ? Math.round((Date.now() - info.position * 1000) / 2000) : 0;
    const sig = JSON.stringify(info && { ...info, position: info.playing ? startedAt : Math.round(info.position), listeners: 0 }) + settings.discordId + settings.discord;
    if (sig === lastHook) return;
    lastHook = sig;
    discord.configure(settings.discordId, settings.discord);
    discord.update(info);
    friends.nudge();
    opts.onNowPlaying && opts.onNowPlaying(info);
  }
  function setDiscordState(s) { if (s !== discordState) { discordState = s; for (const [ws, c] of clients) if (c.joined && isHost(c) && ws.readyState === 1) ws.send(JSON.stringify(snapshotFor(c))); } }

  // ---------------- playback ----------------
  let playToken = 0, endTimer;

  // where the song hands over: its end point (or the real end), minus the crossfade
  const fadeOf = (c) => (c && c.fade != null ? c.fade : settings.fx.xfade) || 0;
  function armEndTimer() {
    clearTimeout(endTimer);
    const c = room.current;
    if (!c || !room.playing || !c.duration || starting) return;
    const end = c.end && c.end < c.duration ? c.end : c.duration, fade = fadeOf(c);
    const cut = fade > 0 || end < c.duration; // ends early on purpose: switch right on time (no 4 s grace)
    const left = (end - fade - nowPos()) / speedNow();
    endTimer = setTimeout(() => { if (room.current === c) { room.fade = fade > 0 ? { secs: fade, from: c.uid } : null; next(true); } }, Math.max(0, left + (cut ? 0 : 4)) * 1000);
  }

  async function playTrack(track, startAt = 0) {
    if (room.current && !room.loading && room.current.source !== "pending") stats.record(room.current, uniqPeople(), nowPos());
    const token = ++playToken;
    votes = new Set(); likes = new Set();
    clearTimeout(endTimer); clearTimeout(starting && starting.timer); starting = null;
    if (room.current && room.current !== track) {
      room.history.unshift({ ...room.current, playedAt: Date.now() });
      room.history = room.history.slice(0, 100);
    }
    if (!track) { room.current = null; room.playing = false; room.position = 0; room.loading = false; return sync(); }
    if (!startAt && track.start) startAt = track.start;
    room.current = track; room.position = startAt; room.since = Date.now();
    if (room.fade && !room.fade.to) room.fade = { ...room.fade, to: track.uid, at: Date.now() };
    if (track.source === "pending") {
      room.loading = true; room.playing = false; sync();
      try { Object.assign(track, await resolveTrack(track)); }
      catch { if (token === playToken) { notify(`Couldn't find "${track.title}", skipping`); return next(true); } }
      if (token !== playToken) return;
    }
    room.loading = false; room.playing = true; room.position = startAt; room.since = Date.now();
    holdClock(); armEndTimer(); sync(); prefetch();
    setTimeout(() => { if (room.current === track) prepRadio(); }, 8000);
    // album cover, album, genre, year (for the player, Discord, and genre-based picks)
    if (!track.album && !track.noInfo) meta.info(track).then((i) => {
      if (room.current !== track) return;
      if (!i) { track.noInfo = true; return; }
      Object.assign(track, { art: i.art, album: i.single ? "" : i.album, genre: i.genre, year: i.year, artist: i.artist, albumId: i.albumId, len: i.len || 0 });
      lastHook = ""; sync();
      // a music video with an intro/outro: switch to the song's audio upload right away, so lyrics line up
      audioVersion(track, i).then((alt) => {
        if (!alt || room.current !== track || nowPos() > 20) return;
        Object.assign(track, { id: alt.id, uid: uid(), duration: alt.duration || track.duration, alt: true, audioOf: track.id });
        room.position = 0; room.since = Date.now(); holdClock(); armEndTimer(); sync();
      }).catch(() => {});
    }).catch(() => {});
  }

  function next(auto = false) {
    const cur = room.current;
    if (!auto) room.fade = null; // skipping cuts straight to the next song
    if (auto && cur && settings.repeat === "one") return playTrack(cur, 0);
    if (cur && settings.repeat === "all") room.queue.push({ ...cur, uid: uid() });
    const nxt = room.queue.shift();
    setTimeout(preferAudio, 1500); // keep checking the next few songs ahead of time
    if (nxt) return playTrack(nxt);
    const seed = cur || room.history[0];
    // the song ended on its own: autoplay setting decides. You pressed skip: always something similar.
    if (seed && (!auto || settings.autoplay)) return radio(seed);
    return playTrack(null);
  }

  // the "similar song" for an empty queue is looked up while the current one plays, so skip is instant
  let radioPick = null;
  function prepRadio() {
    const cur = room.current;
    if (!cur || cur.source === "pending" || room.queue.length || (radioPick && radioPick.for === cur.uid)) return;
    const mine = { for: cur.uid, t: null };
    radioPick = mine;
    const avoid = new Set([cur.id, ...room.history.map((h) => h.id), ...room.queue.map((q) => q.id)]);
    src.related(cur, avoid).then((t) => { mine.t = t; sync(); }).catch(() => { if (radioPick === mine) radioPick = null; });
  }
  async function radio(seed) {
    const ready = radioPick && radioPick.for === seed.uid && radioPick.t;
    radioPick = null;
    if (ready) { system(`Up next: ${ready.title} (similar)`); return playTrack({ ...ready, uid: uid(), addedBy: "Autoplay" }); }
    room.loading = true; sync();
    try {
      const avoid = new Set([seed.id, ...room.history.map((h) => h.id)]);
      let t = await src.related(seed, avoid);
      if (!t) { const tr = await src.trending().catch(() => null); const pool = ((tr && tr.youtube) || []).filter((x) => !avoid.has(x.id)); t = pool[Math.floor(Math.random() * Math.min(15, pool.length))] || null; }
      if (t) { system(`Up next: ${t.title} (similar)`); return playTrack({ ...t, uid: uid(), addedBy: "Autoplay" }); }
    } catch {}
    room.loading = false;
    playTrack(null);
  }

  function prev() {
    if (nowPos() > 5 || !room.history.length) { room.position = 0; room.since = Date.now(); armEndTimer(); return sync(); }
    const last = room.history.shift();
    if (room.current) room.queue.unshift({ ...room.current });
    room.current = null;
    playTrack({ ...last, uid: uid() });
  }
  const trackEnded = (u) => { if (room.current && room.current.uid === u) next(true); };

  // ---------------- Spotify songs → YouTube, in the background ----------------
  const resolving = new Map();
  function resolveTrack(t) {
    if (t.source !== "pending") return Promise.resolve(t);
    if (!resolving.has(t.uid)) resolving.set(t.uid, src.resolvePending(t).finally(() => setTimeout(() => resolving.delete(t.uid), 1000)));
    return resolving.get(t.uid);
  }
  // Music videos often run a minute longer than the song (intro scenes), so synced lyrics drift. When a YouTube
  // upload is clearly longer than the real song, use the artist's official audio upload of it instead.
  // Room setting "audioVersions" (on by default). Live versions and slowed/sped-up edits are left alone.
  async function audioVersion(t, info) {
    if (settings.audioVersions === false || t.source !== "yt" || t.alt || t.audioChecked) return null;
    t.audioChecked = true;
    info = info || (await meta.info(t).catch(() => null));
    if (!info || !info.len || !t.duration || t.duration - info.len <= 6) return null;
    if (/slowed|sped\s*up|speed\s*up|nightcore|reverb|8d|\blive\b|concert|acoustic|remix/i.test(t.title)) return null;
    const alt = await meta.alternate({ ...t, title: `${info.artist} - ${info.song || t.title}`, duration: info.len }, [t.id]).catch(() => null);
    return alt && alt.duration && Math.abs(alt.duration - info.len) <= 4 ? alt : null;
  }
  let checkingAudio = false;
  async function preferAudio() {
    if (checkingAudio || settings.audioVersions === false) return;
    checkingAudio = true;
    try {
      for (const t of room.queue.slice(0, 4).filter((x) => x.source === "yt" && !x.audioChecked && !x.alt)) {
        const alt = await audioVersion(t);
        if (alt && room.queue.includes(t)) { Object.assign(t, { id: alt.id, duration: alt.duration || t.duration, alt: true, audioOf: t.id }); sync(); }
      }
    } finally { checkingAudio = false; }
  }
  let prefetching = false;
  async function prefetch() {
    if (prefetching) return;
    prefetching = true;
    try {
      for (let round = 0; round < 60; round++) {
        const todo = room.queue.slice(0, 25).filter((t) => t.source === "pending").slice(0, 3);
        if (!todo.length) break;
        await Promise.all(todo.map(async (t) => { try { Object.assign(t, await resolveTrack(t)); } catch { t.source = "failed"; } }));
        room.queue = room.queue.filter((t) => t.source !== "failed");
        sync();
      }
    } finally { prefetching = false; }
  }

  function addTracks(tracks, mode, by) {
    const items = tracks.slice(0, 500).map((t) => ({ ...cleanTrack(t), uid: uid(), addedBy: by })).filter(validTrack);
    if (!items.length) return 0;
    if (mode === "now") { const [first, ...rest] = items; room.queue.unshift(...rest); playTrack(first); }
    else if (mode === "next") room.queue.unshift(...items);
    else room.queue.push(...items);
    if (!room.current && !room.loading) next();
    sync(); prefetch(); preferAudio();
    return items.length;
  }

  // ---------------- public link: Asena relay (music.asenatools.com) first, Cloudflare as the backup ----------------
  const relay = createRelay({ dataDir, getCode: () => friends.code, log, onChange: () => relayChanged() });
  let relayLostTimer = null;
  async function startTunnel(port) {
    tunnelPort = port;
    if (settings.relay === false) return startCloudflare(port);
    if (links.via === "relay" && relay.state === "on") return;
    links.tunnel = "starting"; links.public = null; sync();
    relay.start(port);
    if (await relay.ready(9000)) return useRelay();
    if (!settings.publicLink) return;
    log("Relay not reachable right now, using a Cloudflare link meanwhile");
    startCloudflare(port);
  }
  function useRelay() {
    clearTimeout(relayLostTimer);
    if (tunnel) { const t = tunnel; tunnel = null; try { t.stop(); } catch {} }
    const was = links.public;
    links.public = relay.link(); links.tunnel = "on"; links.via = "relay";
    if (was !== links.public) { log(`Public link: ${links.public}`); lastHook = ""; }
    sync(); opts.onLinks && opts.onLinks(links);
  }
  function relayChanged() {
    if (!settings.publicLink || settings.relay === false) return;
    if (relay.state === "on") return useRelay();
    if (links.via !== "relay" || relayLostTimer) return;
    // the relay dropped: give it 30 seconds to come back, then switch to Cloudflare until it does
    relayLostTimer = setTimeout(() => {
      relayLostTimer = null;
      if (settings.publicLink && relay.state !== "on" && !tunnel) { links.public = null; links.tunnel = "starting"; links.via = null; sync(); startCloudflare(tunnelPort); }
    }, 30e3);
  }

  let tunnel = null;
  async function startCloudflare(port) {
    if (tunnel || process.platform === "android") return; // phones can't run cloudflared; the relay is the only link there
    tunnelPort = port;
    links.tunnel = "starting"; links.public = null; links.via = "cloudflare"; sync();
    try {
      const cf = require("cloudflared");
      const bin = path.join(dataDir, "bin", process.platform === "win32" ? "cloudflared.exe" : "cloudflared");
      if (!fs.existsSync(bin)) { log("Downloading Cloudflare tunnel (one time)..."); fs.mkdirSync(path.dirname(bin), { recursive: true }); await cf.install(bin); }
      cf.use(bin);
      // metrics on a known local port so we can ask cloudflared whether it's really connected (/ready)
      const metrics = 20300 + (port % 100);
      const t = new cf.Tunnel(["tunnel", "--no-autoupdate", "--protocol", "http2", "--edge-ip-version", "4", "--metrics", `127.0.0.1:${metrics}`, "--url", `http://127.0.0.1:${port}`]);
      tunnel = t; t.metrics = metrics;
      const url = await new Promise((ok, fail) => { t.once("url", ok); t.once("error", fail); t.once("exit", () => fail(new Error("tunnel exited"))); setTimeout(() => fail(new Error("timed out")), 40000); });
      // only hand out the link once Cloudflare actually has a live connection to us
      for (let i = 0; i < 30 && !(await tunnelReady(t)); i++) await new Promise((r) => setTimeout(r, 1000));
      if (tunnel !== t || (links.via === "relay" && relay.state === "on")) { try { t.stop(); } catch {} if (tunnel === t) tunnel = null; return; }
      links.public = url; links.tunnel = "on"; links.via = "cloudflare"; tunnelBad = 0;
      log(`Public link: ${url}`);
      t.once("exit", () => {
        if (tunnel !== t) return;
        tunnel = null; links.public = null; links.tunnel = "off"; sync();
        if (settings.publicLink && relay.state !== "on") { log("Public link dropped, restarting it"); setTimeout(() => settings.publicLink && relay.state !== "on" && startCloudflare(port), 3000); }
      });
    } catch (e) {
      log("Public link failed: " + e.message);
      try { tunnel && tunnel.stop(); } catch {}
      tunnel = null; links.tunnel = "error"; links.public = null;
    }
    lastHook = ""; sync();
    opts.onLinks && opts.onLinks(links);
  }
  // is cloudflared connected to Cloudflare right now? (its /ready says how many live connections it has)
  async function tunnelReady(t) {
    try { const r = await fetch(`http://127.0.0.1:${t.metrics}/ready`, { signal: AbortSignal.timeout(3000) }); const j = await r.json().catch(() => ({})); return r.ok && (j.readyConnections ?? 1) > 0; } catch { return false; }
  }
  // watchdog: after sleep, Wi-Fi changes or a VPN hiccup the tunnel can sit there "on" while friends get
  // Cloudflare's "Host error" page. Check every 20s; after ~1 minute of no connection, start a fresh one.
  let tunnelBad = 0, tunnelPort = 0;
  setInterval(async () => {
    if (!tunnel || links.tunnel !== "on") return;
    if (await tunnelReady(tunnel)) { tunnelBad = 0; return; }
    if (++tunnelBad < 3) return;
    log("Public link stopped working, making a new one");
    tunnelBad = 0;
    restartTunnel();
  }, 20e3).unref?.();
  function restartTunnel() {
    if (links.via === "relay") { relay.restart(); return; } // the relay link never changes; just reconnect
    const port = tunnelPort; const t = tunnel; tunnel = null;
    try { t && t.stop(); } catch {}
    links.public = null; links.tunnel = "off";
    if (settings.publicLink && port) startTunnel(port);
  }
  function stopTunnel() {
    relay.stop(); clearTimeout(relayLostTimer); relayLostTimer = null;
    try { tunnel && tunnel.stop(); } catch {}
    tunnel = null; links.public = null; links.tunnel = "off"; links.via = null; sync();
    opts.onLinks && opts.onLinks(links);
  }

  // ---------------- HTTP ----------------
  const files = createStatic(PUBLIC);
  const imgCache = new Map(), lyricCache = new Map(), discoverCache = new Map();
  const json = (res, obj, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  const cached = (map, key, ms, fn) => {
    const hit = map.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.p;
    const p = fn().catch((e) => { map.delete(key); throw e; });
    map.delete(key); map.set(key, { at: Date.now(), p });
    if (map.size > 500) map.delete(map.keys().next().value); // oldest first
    return p;
  };
  const uploads = new Map(); // cid -> { at, n } pictures sent this hour
  const tokenOk = (tok) => tok && [...clients.values()].some((c) => c.joined && c.token === tok);
  // fetch Discover's charts and new releases quietly after startup, so the page opens at once
  const warm = setTimeout(async () => {
    try {
      await cached(discoverCache, "trending", 3600e3, () => src.trending()).catch(() => null);
      const nmf = await cached(discoverCache, "nmf", 3 * 3600e3, () => src.lookup("https://open.spotify.com/playlist/37i9dQZF1DX4JAvHpjipBk")).catch(() => null);
      for (const t of ((nmf && nmf.tracks) || []).slice(0, 14)) await meta.info(t).catch(() => null);
    } catch {}
  }, 15000);
  warm.unref && warm.unref();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname, q = url.searchParams;
    try {
      if (/^\/api\/(search|lyrics|discover|artist|album|info|ai-mix)$/.test(p) && !tokenOk(req.headers["x-token"])) return json(res, { error: "Join the room first" }, 403);
      if (p === "/api/search") {
        try { const r = await src.lookup(q.get("q"), q.get("source"), q.get("all") !== "1"); if (r && r.tracks) await fillArt(r.tracks.slice(0, 50)); return json(res, r); }
        catch (e) { return json(res, { error: e.message || "Search failed" }); }
      }
      if (p === "/api/lyrics") {
        const vid = /^[\w-]{11}$/.test(q.get("id") || "") ? q.get("id") : "";
        const key = [q.get("title"), q.get("artist"), q.get("duration"), vid].join("|");
        const t = { title: q.get("title") || "", author: q.get("artist") || "", duration: Number(q.get("duration")) || 0 };
        const data = await cached(lyricCache, key, 6 * 3600e3, async () => {
          // the real song (name, artist, length) from the album lookup makes the match exact
          const [ly, cap] = await Promise.all([
            meta.info(t).catch(() => null).then((inf) => src.lyrics(t.title, t.author, t.duration, inf)).catch(() => null),
            vid ? yts.captions(vid).catch(() => null) : null,
          ]);
          // no lyrics under a messy YouTube title ("x - y [slowed] (lyrics)"): ask the AI for the real artist + song, try again
          let ly2 = ly;
          if (!ly && vid) {
            const n = await friends.ai("parse", { title: t.title, author: t.author }).catch(() => null);
            if (n && n.music && n.song && (n.song !== t.title || n.artist !== t.author)) ly2 = await src.lyrics(n.song, n.artist, 0, null).catch(() => null);
          }
          return timeToVideo(ly2, cap, t.duration);
        }).catch(() => null);
        return json(res, data || { none: true });
      }
      // "late night drive, dark trap" -> songs picked by AI, found on YouTube
      if (p === "/api/ai-mix") {
        const prompt = String(q.get("q") || "").trim().slice(0, 200);
        if (!prompt) return json(res, { error: "Say what kind of music you want" });
        try {
          const r = await friends.ai("queue", { prompt, n: 18 }); // a few spare: repeats and a 3rd song by one artist get dropped
          const found = await Promise.all((r.tracks || []).map((t) => src.resolvePending({ source: "pending", q: `${t.artist} ${t.title}`, title: t.title, author: t.artist, duration: 0 }).catch(() => null)));
          const seen = new Set(), per = {};
          const tracks = found.filter((t) => { if (!t || seen.has(t.id)) return false; seen.add(t.id); const k = String(t.author).toLowerCase(); per[k] = (per[k] || 0) + 1; return per[k] <= 2; }).slice(0, 15);
          return json(res, { kind: "collection", title: prompt, tracks });
        } catch (e) {
          return json(res, { error: { AI_OFF: "AI isn't set up on the server yet", AI_DAILY_LIMIT: "That's today's AI mixes used up. Try again tomorrow", SLOW_DOWN: "Slow down a little and try again", AI_REFUSED: "The AI won't make that one. Try other words" }[e.code] || "Couldn't make a mix right now" });
        }
      }
      if (p === "/api/discover") {
        const kind = q.get("kind");
        try {
          if (kind === "genres") return json(res, src.GENRES.map(([key, name]) => ({ key, name })));
          if (kind === "genre") { const r = await cached(discoverCache, "g:" + q.get("g"), 3600e3, () => src.genre(q.get("g"))); await fillArt(r.tracks.slice(0, 50)); return json(res, r); }
          if (kind === "trending") {
            const r = await cached(discoverCache, "trending", 3600e3, () => src.trending());
            if (!r.youtube.length || !r.spotify.length) discoverCache.delete("trending"); // don't keep an empty chart for an hour
            await fillArt(r.spotify);
            return json(res, r);
          }
          if (kind === "foryou") {
            const me = byToken(req.headers["x-token"]);
            const plSongs = Object.values(playlists).flatMap((pl) => pl.tracks.slice(0, 5));
            const roomSeeds = [...room.liked.slice(0, 6), room.current, ...room.history.slice(0, 10), ...plSongs].filter(Boolean).sort(() => Math.random() - 0.35);
            const mine = me ? stats.seedsFor(me.cid, room.liked.slice(0, 10)) : [];
            const seeds = mine.length >= 3 ? [...mine, ...roomSeeds.slice(0, 2)] : [...mine, ...roomSeeds];
            const avoid = new Set([...room.history.map((t) => t.id), ...room.queue.map((t) => t.id), room.current?.id, ...(me ? stats.heardIds(me.cid) : [])].filter(Boolean));
            const tracks = seeds.length ? await src.recommend(seeds, avoid, 30) : [];
            return json(res, { tracks, seeded: seeds.length > 0, personal: mine.length > 0 });
          }
          if (kind === "home") { // shelves made from what you've been playing: your genres, your artists
            const me = byToken(req.headers["x-token"]);
            const taste = me ? stats.recentTaste(me.cid) : { genres: [], artists: [] };
            const heard = me ? stats.heardIds(me.cid) : new Set();
            const shelves = [];
            const keys = [...new Set(taste.genres.map(genreKey).filter(Boolean))].slice(0, 2);
            const artists = taste.artists.slice(0, 3);
            const [gs, as] = await Promise.all([
              Promise.all(keys.map((k) => cached(discoverCache, "g:" + k, 3600e3, () => src.genre(k)).then((r) => ({ k, r })).catch(() => null))),
              Promise.all(artists.map((a) => cached(discoverCache, "ar:" + a.seed.id, 3600e3, () => src.recommend([a.seed], new Set([a.seed.id]), 14)).then((tracks) => ({ a, tracks })).catch(() => null))),
            ]);
            for (const x of gs) if (x) { x.tracks = x.r.tracks.slice().sort(() => Math.random() - 0.5).slice(0, 14); await fillArt(x.tracks); }
            for (const x of gs) if (x && x.r.tracks.length) shelves.push({ title: "More " + x.r.title, sub: "Because you play a lot of " + x.r.title, genre: x.k, tracks: x.tracks });
            for (const x of as) if (x && x.tracks.length) shelves.push({ title: "Because you played " + x.a.name, sub: "Similar artists, not the same one ten times", artist: x.a.name, tracks: x.tracks.filter((t) => !heard.has(t.id)).slice(0, 12) });
            // new music: this week's releases (Spotify New Music Friday) and new albums from artists you follow
            const fol = me ? (follows[me.cid] || []) : [];
            const [nmf, rel] = await Promise.all([
              cached(discoverCache, "nmf", 3 * 3600e3, () => src.lookup("https://open.spotify.com/playlist/37i9dQZF1DX4JAvHpjipBk")).catch(() => null),
              fol.length ? meta.newReleases(fol.map((f) => f.name)).catch(() => []) : [],
            ]);
            if (nmf && nmf.tracks?.length) {
              const nt = nmf.tracks.slice(0, 14);
              await fillArt(nt);
              shelves.unshift({ title: "New this week", sub: "Fresh releases, updated every Friday", tracks: nt, link: "https://open.spotify.com/playlist/37i9dQZF1DX4JAvHpjipBk" });
            }
            const yourArtists = [...fol.map((f) => ({ name: f.name, thumb: f.image, followed: true })), ...taste.artists.map((a) => ({ name: a.name, thumb: a.seed.thumb }))]
              .filter((a, i, arr) => arr.findIndex((b) => b.name.toLowerCase() === a.name.toLowerCase()) === i).slice(0, 12);
            return json(res, { shelves, releases: rel, artists: yourArtists });
          }
          if (kind === "transitions") {
            const all = await cached(discoverCache, "transitions", 12 * 3600e3, () => src.transitions());
            const w = (p) => Math.log10(10 + (p.saves || 0)) * Math.random(); // popular lists come up more, all get a turn
            const page = [...all.pairs].sort((x, y) => w(y) - w(x)).slice(0, 18).map((p) => ({ ...p, a: { ...p.a }, b: { ...p.b } }));
            await fillArt(page.flatMap((p) => [p.a, p.b]));
            return json(res, { pairs: page, total: all.pairs.length, lists: all.lists });
          }
          if (kind === "transitionList") {
            const all = await cached(discoverCache, "transitions", 12 * 3600e3, () => src.transitions());
            const l = all.lists.find((x) => x.id === q.get("id")); if (!l) return json(res, { error: "Unknown list" }, 404);
            const r = await cached(discoverCache, "tl:" + l.id, 12 * 3600e3, () => src.lookup("https://open.spotify.com/playlist/" + l.id));
            return json(res, { name: l.name, fade: l.fade, tracks: r.tracks });
          }
          if (kind === "more") { // "more like this one song"
            const tracks = await src.recommend([{ source: "yt", id: q.get("id"), author: q.get("a") || "" }], new Set(), 25);
            return json(res, { tracks });
          }
        } catch (e) { return json(res, { error: e.message }); }
        return json(res, { error: "unknown" }, 400);
      }
      // artist page, album, song details
      if (p === "/api/artist") {
        try { return json(res, await meta.artist(q.get("name") || "")); } catch (e) { return json(res, { error: e.message || "Couldn't load that artist" }); }
      }
      if (p === "/api/album") {
        try { return json(res, await cached(discoverCache, "al:" + q.get("id"), 6 * 3600e3, () => meta.album(q.get("id")))); } catch (e) { return json(res, { error: e.message || "Couldn't open that album" }); }
      }
      if (p === "/api/info") {
        const t = { source: q.get("id") ? "yt" : "q", id: q.get("id"), title: q.get("title") || "", author: q.get("author") || "", duration: Number(q.get("d")) || 0 };
        return json(res, (await meta.info(t).catch(() => null)) || { none: true });
      }
      // where a friend is listening right now (host): their live room link, looked up fresh
      if (p === "/api/friend-room") {
        const me = byToken(req.headers["x-token"]);
        if (!me || !isHost(me)) return json(res, { error: "Only the app owner can do that" }, 403);
        try { return json(res, await friends.roomOf(q.get("to") || "")); }
        catch (e) { return json(res, { error: e.code === "NOT_FOUND" ? "Nobody with that @username" : "Couldn't reach Asena's friends server" }); }
      }
      // find people by name (host: the app owner's friends)
      if (p === "/api/people") {
        const me = byToken(req.headers["x-token"]);
        if (!me || !isHost(me)) return json(res, { error: "Only the app owner can add friends" }, 403);
        try { return json(res, { people: await friends.search(q.get("q") || "") }); } catch { return json(res, { error: "Couldn't reach Asena's friends server" }); }
      }
      if (p === "/api/gifs") {
        if (!tokenOk(req.headers["x-token"])) return json(res, { error: "Join the room first" }, 403);
        try { return json(res, { gifs: await cached(discoverCache, "gif:" + (q.get("q") || ""), 600e3, () => src.gifs(q.get("q") || "", settings.giphyKey)) }); }
        catch (e) { return json(res, { error: e.message === "NO_KEY" ? "NO_KEY" : "GIF search failed" }); }
      }
      // one-click YouTube connect: the setup page (opened by the host), the page the bookmark sends to, and the receiver
      // browser connector (extension): hello, and receiving your YouTube Music lists
      if (p.startsWith("/api/ext/")) {
        const origin = req.headers.origin || "";
        const fromExt = /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
        const cors = fromExt ? { "access-control-allow-origin": origin, "access-control-allow-private-network": "true", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST" } : {};
        if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
        const send = (obj, code = 200) => { res.writeHead(code, { "content-type": "application/json", ...cors }); res.end(JSON.stringify(obj)); };
        if (!fromExt) return send({ error: "Only the Asena Music Connect extension can use this" }, 403);
        if (p === "/api/ext/hello") return send({ app: "asena-music", paired: settings.extOrigin === origin });
        if (p === "/api/ext/import" && req.method === "POST") {
          // first time: only while you're setting it up from the app (30 minutes); after that only this one extension
          if (settings.extOrigin !== origin) {
            if (!(settings.extPairUntil > Date.now())) return send({ error: "Open Asena Music → Discover → Connect YouTube → Connect my browser, then sync again." }, 403);
            settings.extOrigin = origin; settings.extPairUntil = 0;
          }
          const chunks = []; let size = 0;
          for await (const ch of req) { size += ch.length; if (size > 2 * 1024 * 1024) return send({ error: "Too big" }, 413); chunks.push(ch); }
          let body; try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { return send({ error: "Couldn't read that" }, 400); }
          const t = ytb.toTaste(body || {});
          if (!t.items.length) return send({ error: "No songs came through" });
          const n = stats.saveTaste(settings.ytImportCid, t.items);
          const first = !settings.ytSync || settings.ytSync.via !== "extension";
          settings.ytSync = { at: Date.now(), cid: settings.ytImportCid, history: t.history, liked: t.liked, songs: n, via: "extension" };
          if (first) notify(`Browser connected: ${t.history} songs from your YouTube Music history, ${t.liked} liked songs`, isHost);
          sync();
          return send({ songs: n });
        }
        return send({ error: "unknown" }, 404);
      }
      if (p === "/yt-connect") {
        if (!settings.ytImportKey || q.get("k") !== settings.ytImportKey) { res.writeHead(403, { "content-type": "text/plain" }); return res.end("Open this from Asena Music: Discover → Connect YouTube."); }
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        return res.end(ytb.connectPage(server.address().port, settings.ytImportKey));
      }
      if (p === "/yt-import") { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); return res.end(ytb.importPage()); }
      if (p === "/api/yt-import" && req.method === "POST") {
        const chunks = []; let size = 0;
        for await (const ch of req) { size += ch.length; if (size > 2 * 1024 * 1024) return json(res, { error: "Too big" }, 413); chunks.push(ch); }
        let body; try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { return json(res, { error: "Couldn't read that" }, 400); }
        if (!settings.ytImportKey || body.k !== settings.ytImportKey) return json(res, { error: "This bookmark is from an older setup. Make a new one: Asena Music → Discover → Connect YouTube." }, 403);
        const t = ytb.toTaste(body.d || {});
        if (!t.items.length) return json(res, { error: "No songs came through." });
        const n = stats.saveTaste(settings.ytImportCid, t.items);
        settings.ytSync = { at: Date.now(), cid: settings.ytImportCid, history: t.history, liked: t.liked, songs: n, via: "browser" };
        notify(`YouTube connected: ${t.history} songs from your history, ${t.liked} liked songs`, isHost);
        sync();
        return json(res, { songs: n });
      }
      if (p === "/api/wrapped") {
        const me = byToken(req.headers["x-token"]);
        if (!me) return json(res, { error: "Join the room first" }, 403);
        return json(res, stats.wrapped({ kind: q.get("kind") || "month", scope: q.get("scope") === "room" ? "room" : "me", cid: me.cid }));
      }
      if (p === "/api/taste" && req.method === "POST") {
        const me = byToken(req.headers["x-token"]);
        if (!me) return json(res, { error: "Join the room first" }, 403);
        const chunks = []; let size = 0;
        for await (const ch of req) { size += ch.length; if (size > 2 * 1024 * 1024) return json(res, { error: "Too big" }, 413); chunks.push(ch); }
        let items; try { items = JSON.parse(Buffer.concat(chunks).toString()).items; } catch { return json(res, { error: "Couldn't read that" }, 400); }
        const n = stats.saveTaste(me.cid, Array.isArray(items) ? items : []);
        sync();
        return json(res, { saved: n });
      }
      if (p === "/api/playlist") {
        if (!tokenOk(req.headers["x-token"])) return json(res, { error: "Join the room first" }, 403);
        const id = q.get("id");
        if (id === "liked") return json(res, { id, name: "Liked songs", by: "", tracks: room.liked });
        const pl = playlists[id];
        return pl ? json(res, pl) : json(res, { error: "That playlist doesn't exist anymore" }, 404);
      }
      if (p === "/api/upload" && req.method === "POST") {
        const me = byToken(req.headers["x-token"]);
        if (!me) return json(res, { error: "Join the room first" }, 403);
        const u = uploads.get(me.cid);
        if (u && Date.now() - u.at < 3600e3) { if (++u.n > 60) return json(res, { error: "That's a lot of pictures, try again later" }, 429); }
        else uploads.set(me.cid, { at: Date.now(), n: 1 });
        const isAv = q.get("kind") === "avatar";
        if (!settings.images && !isAv) return json(res, { error: "The host turned pictures off" }, 403);
        const ext = IMG_TYPES[(req.headers["content-type"] || "").split(";")[0]];
        if (!ext) return json(res, { error: "Only pictures (png, jpg, webp, gif)" }, 415);
        const chunks = []; let size = 0;
        for await (const ch of req) { size += ch.length; if (size > (isAv ? 2 : 8) * 1024 * 1024) return json(res, { error: "Picture is too big (8 MB max)" }, 413); chunks.push(ch); }
        const name = uid() + "." + ext;
        fs.writeFileSync(path.join(isAv ? avDir : upDir, name), Buffer.concat(chunks));
        return json(res, { url: (isAv ? "/u/a/" : "/u/") + name });
      }
      if (p.startsWith("/u/")) {
        const f = path.join(p.startsWith("/u/a/") ? avDir : upDir, path.basename(p));
        if (!fs.existsSync(f)) return json(res, {}, 404);
        res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream", "cache-control": "max-age=604800" });
        return fs.createReadStream(f).pipe(res);
      }
      if (p === "/api/img") {
        const u = q.get("u") || "";
        let host; try { const x = new URL(u); if (x.protocol !== "https:") throw 0; host = x.hostname; } catch { return json(res, {}, 400); }
        if (!/(^|\.)(archive\.org|ytimg\.com|sndcdn\.com|scdn\.co|spotifycdn\.com|mzstatic\.com)$/.test(host)) return json(res, {}, 403);
        if (!imgCache.has(u)) {
          const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
          const type = r.headers.get("content-type") || "image/jpeg";
          if (!r.ok || !/^image\//.test(type) || +(r.headers.get("content-length") || 0) > 5e6) return json(res, {}, 502);
          const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 5e6) return json(res, {}, 502);
          imgCache.set(u, { type, buf });
          if (imgCache.size > 200) imgCache.delete(imgCache.keys().next().value);
        }
        const img = imgCache.get(u);
        res.writeHead(200, { "content-type": img.type, "cache-control": "max-age=86400" });
        return res.end(img.buf);
      }
      if (p === "/api/qr") {
        const target = q.get("u") || links.public || links.lan[0] || "";
        const svg = await QRCode.toString(target, { type: "svg", margin: 1, color: { dark: "#0b0b0a", light: "#ffffff" } });
        res.writeHead(200, { "content-type": "image/svg+xml" });
        return res.end(svg);
      }
      const want = p === "/" ? "/index.html" : decodeURIComponent(p);
      const file = files.load(want);
      // a missing script or stylesheet is a 404, not the page again (that "worked" and left the room black)
      if (!file && path.extname(want)) return json(res, { error: "Not found" }, 404);
      files.send(req, res, file || files.load("/index.html"), q.get("v"));
    } catch (e) {
      json(res, { error: e.message }, 500);
    }
  });

  // ---------------- WebSocket ----------------
  const wss = new WebSocketServer({ server, maxPayload: 1024 * 1024 });
  wss.on("error", () => {}); // port-in-use errors are handled by the port fallback below
  const lastMsg = new WeakMap();
  const leaveTimers = new Map();
  const rate = (ws, kind, ms) => { const k = lastMsg.get(ws) || {}; const now = Date.now(); if (now - (k[kind] || 0) < ms) return false; k[kind] = now; lastMsg.set(ws, k); return true; };

  wss.on("connection", (ws, req) => {
    // the guest's address: through the relay / Cloudflare (a local connection) it's in the forwarded header; "" = this PC (never capped or banned)
    const ra = req.socket.remoteAddress || "";
    const ip = /^(::1|127\.|::ffff:127\.)/.test(ra) ? String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || "").split(",").pop().trim() : ra.replace(/^::ffff:/, "");
    if (ip && [...clients.values()].filter((x) => x.ip === ip).length >= 8) return ws.close(1008, "Too many connections");
    const c = { cid: uid(), name: "guest", color: COLORS[0], role: "listener", joined: false, token: crypto.randomBytes(12).toString("hex"), ip };
    c.pid = pubId(c.cid);
    clients.set(ws, c);
    ws.isAlive = true;
    ws.on("pong", () => (ws.isAlive = true));
    ws.send(JSON.stringify({ type: "preview", roomName: settings.roomName, tagline: settings.tagline, accent: settings.accent, link: links.public || null, hostNamed: !!settings.hostName,
      count: new Set(listeners().map((x) => x.cid)).size, current: room.current && { title: room.current.title, author: room.current.author, thumb: room.current.thumb, source: room.current.source, id: room.current.id } }));

    // flood control: 20 messages at once, 5 a second after that; extra ones are dropped, a real flood closes the socket
    const bucket = { n: 20, at: Date.now(), drops: 0, dropAt: 0 };
    ws.on("message", (raw) => {
      const now = Date.now();
      bucket.n = Math.min(20, bucket.n + (now - bucket.at) / 200); bucket.at = now;
      if (bucket.n < 1) { if (now - bucket.dropAt > 10e3) { bucket.drops = 0; bucket.dropAt = now; } if (++bucket.drops > 100) ws.terminate(); return; }
      bucket.n--;
      onMessage(raw).catch((e) => log("Bad message from " + c.name + ": " + (e && e.stack || e)));
    });
    const onMessage = async (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== "object") return;
      const ctl = canControl(c);
      const reply = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));

      if (m.type === "ping") return reply({ type: "pong", t: m.t, serverTime: Date.now() });

      if (m.type === "hello") {
        const host = m.hostKey && m.hostKey === hostKey;
        if (safeId(m.cid)) c.cid = m.cid;
        c.pid = pubId(c.cid);
        if (!host && (banned.has(c.cid) || (c.ip && bannedIps.has(c.ip)))) { reply({ type: "denied", reason: "You were removed from this room." }); return ws.close(); }
        if (settings.locked && !host && !roles[c.cid]) { reply({ type: "denied", reason: "The host has locked this room." }); return ws.close(); }
        c.name = String(m.name || "guest").replace(/\s+/g, " ").trim().slice(0, 24) || "guest";
        c.color = COLORS.includes(m.color) ? m.color : COLORS[Math.floor(Math.random() * COLORS.length)];
        c.role = host ? "host" : "listener";
        if (!c.joinedAt) c.joinedAt = Date.now();
        c.avatar = AV_RE.test(m.avatar || "") && fs.existsSync(path.join(avDir, path.basename(m.avatar))) ? m.avatar : ACCOUNT_AV_RE.test(m.avatar || "") ? m.avatar : null;
        c.look = cleanLook(m.look);
        if (host) {
          if (c.look) settings.hostLook = c.look; else if (settings.hostLook) c.look = settings.hostLook;
          // your account: the name/colour/photo you set once (Friends → Your name) win over whatever this window sent
          if (settings.hostName) c.name = settings.hostName; else settings.hostName = c.name;
          if (settings.hostColor && COLORS.includes(settings.hostColor)) c.color = settings.hostColor; else settings.hostColor = c.color;
          if (c.avatar) settings.hostAvatar = c.avatar;
          else if (settings.hostAvatar && AV_RE.test(settings.hostAvatar) && fs.existsSync(path.join(avDir, path.basename(settings.hostAvatar)))) c.avatar = settings.hostAvatar;
          friends.nudge();
        }
        { const nf = String(m.fid || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
          c.fid = host ? String(friends.code).replace(/-/g, "") : nf.length === 16 ? nf : null;
          c.handle = host ? friends.state().handle || null : /^[a-z0-9._]{3,20}$/.test(m.handle || "") ? m.handle : null; }
        if (m.hostKey && !host) reply({ type: "toast", text: "That host key is wrong, you joined as a listener" });
        const first = !c.joined;
        c.joined = true;
        // the room only went quiet because everyone left for a moment (a reload, a quick visit): carry on
        if (room.emptiedAt && Date.now() - room.emptiedAt < 15000 && room.current && !room.playing) { room.playing = true; room.since = Date.now(); armEndTimer(); }
        room.emptiedAt = 0;
        reply({ type: "chatlog", msgs: chat, you: c.pid });
        // reconnects within 30s (refresh, Wi-Fi blip) don't announce anything
        const back = leaveTimers.has(c.cid);
        if (back) { clearTimeout(leaveTimers.get(c.cid)); leaveTimers.delete(c.cid); }
        if (first && !back && ![...clients.values()].some((x) => x !== c && x.joined && x.cid === c.cid)) system(`${c.name} joined${host ? " (host)" : ""}`);
        return sync();
      }
      if (!c.joined) return;

      switch (m.type) {
        // ---- everyone ----
        case "chat": {
          if (!settings.chat && !ctl) return;
          if (!rate(ws, "chat", 200)) return;
          const text = String(m.text || "").trim().slice(0, 600);
          let media = null;
          if (m.media && typeof m.media.url === "string") {
            const u = m.media.url;
            const okImg = /^\/u\/[a-f0-9]{12}\.(png|jpg|webp|gif)$/.test(u) && settings.images;
            const okGif = /^https:\/\/media\d*\.giphy\.com\//.test(u);
            if (okImg || okGif) media = { kind: okGif ? "gif" : "image", url: u, w: Math.min(4000, Number(m.media.w) || 0), h: Math.min(4000, Number(m.media.h) || 0) };
          }
          if (!text && !media) return;
          const reply_to = m.replyTo && chat.find((x) => x.id === m.replyTo);
          return pushChat({ id: uid(), cid: c.pid, name: c.name, color: c.color, avatar: c.avatar || null, role: roleOf(c), text, media, ts: Date.now(), reactions: Object.create(null),
            reply: reply_to ? { id: reply_to.id, name: reply_to.name, text: (reply_to.text || (reply_to.media ? "picture" : "")).slice(0, 80) } : null });
        }
        case "msgReact": {
          const msg = chat.find((x) => x.id === m.id); if (!msg || msg.system) return;
          const e = String(m.emoji || ""); if (!isEmoji(e)) return;
          const had = Object.hasOwn(msg.reactions, e);
          if (!had && Object.keys(msg.reactions).length >= 20) return;
          const who = new Set(had ? msg.reactions[e] : []);
          who.has(c.pid) ? who.delete(c.pid) : who.add(c.pid);
          if (who.size) msg.reactions[e] = [...who]; else delete msg.reactions[e];
          return emit({ type: "chatReact", id: msg.id, reactions: msg.reactions });
        }
        case "typing":
          if (!rate(ws, "typing", 1500)) return;
          return emit({ type: "typing", cid: c.pid, name: c.name }, (x) => x.cid !== c.cid);
        case "react":
          if (!rate(ws, "react", 150) || typeof m.emoji !== "string" || !isEmoji(m.emoji)) return;
          return emit({ type: "react", emoji: m.emoji, name: c.name, color: c.color });
        case "like": {
          if (!room.current) return;
          const on = !likes.has(c.cid);
          on ? likes.add(c.cid) : likes.delete(c.cid);
          // anyone liking a song saves it to the room's Liked songs
          const k = trackKey(room.current);
          if (on && !room.liked.some((t) => trackKey(t) === k)) room.liked.unshift({ ...cleanTrack(room.current), uid: uid(), addedBy: c.name, likedAt: Date.now() });
          return sync();
        }
        case "voteskip": {
          if (!settings.voteSkip || !room.current) return;
          votes.has(c.cid) ? votes.delete(c.cid) : votes.add(c.cid);
          const need = Math.max(1, Math.ceil(new Set(listeners().map((x) => x.cid)).size * settings.voteRatio));
          if (votes.size >= need) { system(`Vote skip passed (${votes.size}/${need})`); return next(); }
          return sync();
        }
        case "follow": {
          const name = String(m.name || "").trim().slice(0, 80); if (!name) return;
          const list = follows[c.cid] = (follows[c.cid] || []).filter((f) => f.name.toLowerCase() !== name.toLowerCase());
          if (m.on) list.unshift({ name, image: /^https:\/\//.test(m.image || "") ? String(m.image).slice(0, 400) : "", at: Date.now() });
          follows[c.cid] = list.slice(0, 200); saveFollows();
          reply({ type: "toast", text: m.on ? `Following ${name}. New releases show up in Discover.` : `Unfollowed ${name}` });
          return sync();
        }
        case "avatar":
          c.avatar = AV_RE.test(m.url || "") || ACCOUNT_AV_RE.test(m.url || "") ? m.url : null;
          if (isHost(c)) { settings.hostAvatar = c.avatar; friends.nudge(); }
          return sync();
        case "look":
          c.look = cleanLook(m.look);
          if (isHost(c)) settings.hostLook = c.look;
          return sync();
        case "rename":
          c.name = String(m.name || "").trim().slice(0, 24) || c.name;
          if (isHost(c)) { settings.hostName = c.name; friends.nudge(); }
          return sync();
        case "request": {
          if (!m.track || !validTrack(m.track)) return;
          if (ctl) { addTracks([m.track], "end", c.name); return notify(`${c.name} added ${m.track.title}`); }
          if (!settings.requests) return reply({ type: "toast", text: "Requests are turned off" });
          if (requests.filter((r) => r.cid === c.cid).length >= 5) return reply({ type: "toast", text: "You already have 5 requests waiting" });
          requests.push({ uid: uid(), track: cleanTrack(m.track), by: c.name, cid: c.cid });
          notify(`${c.name} requested ${m.track.title}`, canControl);
          return sync();
        }
        case "error": {
          // the uploader blocked playing outside youtube.com (or it's age-restricted): find another upload of the same song
          const cur = room.current;
          if (!cur || cur.uid !== m.uid || cur.fixing || !(ctl || !anyControl())) return;
          if (cur.source !== "yt" || (cur.tried || []).length >= 3) { notify(`"${cur.title}" can't play here, skipping`); return trackEnded(m.uid); }
          cur.fixing = true; cur.tried = [...(cur.tried || []), cur.id];
          room.loading = true; room.playing = false; sync();
          const token = playToken;
          const alt = await meta.alternate(cur, cur.tried).catch(() => null);
          if (token !== playToken || room.current !== cur) return;
          cur.fixing = false;
          if (!alt) { room.loading = false; notify(`"${cur.title}" is blocked outside YouTube and no other version plays, skipping`); return next(true); }
          Object.assign(cur, { id: alt.id, uid: uid(), duration: alt.duration || cur.duration, alt: true });
          if (!/mzstatic/.test(cur.thumb || "")) cur.thumb = alt.thumb;
          system(`"${cur.title}" is blocked outside YouTube, so it's playing another upload of the same song`);
          room.loading = false; room.playing = true; room.position = 0; room.since = Date.now(); holdClock(); armEndTimer();
          return sync();
        }
        case "started": {
          // a player has really begun the new song: start the room's clock from where that player is
          const at = Number(m.at);
          if (starting && starting.uid === m.uid && Number.isFinite(at) && at >= room.position - 1 && at <= room.position + 6) startClock(m.uid, Math.max(room.position, at));
          return;
        }
        case "ended": {
          // only near the song's real end: by the room's clock, or by the video's own length (when the listed length
          // was wrong). A player that glitches mid-song used to skip it for everyone when that person was a DJ.
          const cur = room.current; if (!cur || cur.uid !== m.uid) return;
          const end = cur.end && cur.end < cur.duration ? cur.end : cur.duration;
          const real = Number(m.len) > 0 ? Math.min(end || Infinity, Number(m.len)) : end;
          if (real ? nowPos() >= real - 3 : (ctl || !anyControl())) trackEnded(m.uid);
          return;
        }
        case "duration":
          if ((ctl || !anyControl()) && room.current?.uid === m.uid && !room.current.duration && m.duration > 0) { room.current.duration = Math.round(m.duration); armEndTimer(); sync(); }
          return;
      }

      // ---- host & DJs ----
      if (!ctl) return reply({ type: "toast", text: "Only the host or a DJ can do that" });
      const findIdx = (u) => room.queue.findIndex((t) => t.uid === u);
      const pl = playlists[m.id];
      switch (m.type) {
        case "add": {
          const tracks = (Array.isArray(m.tracks) ? m.tracks : [m.track]).filter(Boolean);
          const n = addTracks(tracks, m.mode, c.name);
          if (n > 1) system(`${c.name} added ${n} songs${m.from ? ` from ${String(m.from).slice(0, 60)}` : ""}`);
          else if (n === 1 && m.mode !== "now") notify(`${c.name} queued ${tracks[0].title}`);
          return;
        }
        case "play":
          if (!room.current) return next();
          if (!room.playing && !room.loading) { room.position = nowPos(); room.since = Date.now(); room.playing = true; armEndTimer(); }
          return sync();
        case "pause": room.position = nowPos(); room.since = Date.now(); room.playing = false; clearTimeout(endTimer); clearTimeout(starting && starting.timer); starting = null; return sync();
        case "seek": clearTimeout(starting && starting.timer); starting = null; room.position = Math.max(0, Number(m.to) || 0); room.since = Date.now(); armEndTimer(); return sync();
        case "skip": return next();
        case "fx": {
          const f = m.fx || {}, num = (v, a, b) => Math.max(a, Math.min(b, Number(v)));
          room.position = nowPos(); room.since = Date.now(); // keep the clock right when the speed changes
          if (f.speed != null && isFinite(f.speed)) settings.fx.speed = Math.round(num(f.speed, 0.5, 1.5) * 100) / 100;
          if (typeof f.pitch === "boolean") settings.fx.pitch = f.pitch;
          for (const k of ["bass", "mid", "treble"]) if (f[k] != null && isFinite(f[k])) settings.fx[k] = Math.round(num(f[k], -12, 12));
          if (f.reverb != null && isFinite(f.reverb)) settings.fx.reverb = Math.round(num(f.reverb, 0, 100));
          if (f.xfade != null && isFinite(f.xfade)) settings.fx.xfade = Math.round(num(f.xfade, 0, 12));
          if (f.reset) settings.fx = { ...FX0, xfade: settings.fx.xfade };
          armEndTimer();
          return sync();
        }
        case "points": {
          const t = room.current && room.current.uid === m.uid ? room.current : room.queue.find((x) => x.uid === m.uid);
          if (!t) return;
          const sec = (v) => (v === null || v === "" || v === undefined ? undefined : Math.max(0, Math.min(7200, Number(v) || 0)));
          for (const k of ["start", "end"]) { const v = sec(m[k]); if (v) t[k] = v; else delete t[k]; }
          if (m.fade === null || m.fade === "" || m.fade === undefined) delete t.fade; else t.fade = Math.max(0, Math.min(20, Number(m.fade) || 0));
          if (t === room.current) armEndTimer();
          return sync();
        }
        case "prev": return prev();
        case "remove": { const i = findIdx(m.uid); if (i >= 0) room.queue.splice(i, 1); return sync(); }
        case "move": {
          const i = findIdx(m.uid); if (i < 0) return;
          const [t] = room.queue.splice(i, 1);
          room.queue.splice(Math.max(0, Math.min(Number(m.to) || 0, room.queue.length)), 0, t);
          return sync();
        }
        case "playNow": { const i = findIdx(m.uid); if (i < 0) return; const [t] = room.queue.splice(i, 1); return playTrack(t); }
        case "playNext": { const i = findIdx(m.uid); if (i < 0) return; const [t] = room.queue.splice(i, 1); room.queue.unshift(t); sync(); return prefetch(); }
        case "shuffle":
          for (let i = room.queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [room.queue[i], room.queue[j]] = [room.queue[j], room.queue[i]]; }
          system(`${c.name} shuffled the queue`); sync(); return prefetch();
        case "clear": room.queue = []; system(`${c.name} cleared the queue`); return sync();
        case "repeat": settings.repeat = ["off", "all", "one"].includes(m.mode) ? m.mode : "off"; return sync();
        case "replay": { const h = room.history.find((x) => x.uid === m.uid); if (h) addTracks([h], m.mode || "end", c.name); return; }
        case "approve": case "reject": {
          const i = requests.findIndex((r) => r.uid === m.uid); if (i < 0) return;
          const [r] = requests.splice(i, 1);
          if (m.type === "approve") { addTracks([r.track], m.mode || "end", r.by); notify(`Your request "${r.track.title}" was added`, (x) => x.cid === r.cid); }
          else notify(`Your request "${r.track.title}" was declined`, (x) => x.cid === r.cid);
          return sync();
        }
        case "lyricSync": {
          if (!room.current) return;
          const k = trackKey(room.current);
          if (m.reset) delete lyricSync[k];
          else lyricSync[k] = { offset: Math.max(-120, Math.min(120, Number(m.offset) || 0)), rate: Math.max(0.5, Math.min(2, Number(m.rate) || 1)), by: c.name, ...(m.v === 2 ? { v: 2 } : {}) };
          return sync();
        }
        // ---- playlists ----
        case "plCreate": {
          const id = uid();
          const tracks = (Array.isArray(m.tracks) ? m.tracks : []).slice(0, 1000).map((t) => ({ ...cleanTrack(t), uid: uid() })).filter(validTrack);
          playlists[id] = { id, name: String(m.name || "New playlist").trim().slice(0, 60) || "New playlist", tracks, by: c.name, updated: Date.now() };
          reply({ type: "plCreated", id });
          reply({ type: "toast", text: `Created "${playlists[id].name}"${tracks.length ? ` with ${tracks.length} songs` : ""}` });
          return sync();
        }
        case "plRename": if (pl) { pl.name = String(m.name || "").trim().slice(0, 60) || pl.name; pl.updated = Date.now(); } return sync();
        case "plDelete": delete playlists[m.id]; return sync();
        case "plAdd": {
          if (!pl) return;
          const tracks = (Array.isArray(m.tracks) ? m.tracks : [m.track]).filter(Boolean).map((t) => ({ ...cleanTrack(t), uid: uid() })).filter(validTrack);
          const have = new Set(pl.tracks.map(trackKey));
          const fresh = tracks.filter((t) => t.source === "pending" || !have.has(trackKey(t)));
          pl.tracks.push(...fresh); pl.updated = Date.now();
          reply({ type: "toast", text: fresh.length ? `Added to "${pl.name}"` : `Already in "${pl.name}"` });
          return sync();
        }
        case "plRemove": if (pl) { pl.tracks = pl.tracks.filter((t) => t.uid !== m.uid); pl.updated = Date.now(); } return sync();
        case "plMove": {
          if (!pl) return;
          const i = pl.tracks.findIndex((t) => t.uid === m.uid); if (i < 0) return;
          const [t] = pl.tracks.splice(i, 1); pl.tracks.splice(Math.max(0, Math.min(Number(m.to) || 0, pl.tracks.length)), 0, t);
          return sync();
        }
        case "plPlay": {
          const list = m.id === "liked" ? room.liked : pl?.tracks; if (!list?.length) return;
          let tracks = [...list];
          if (m.shuffle) tracks.sort(() => Math.random() - 0.5);
          if (m.mode === "replace") room.queue = [];
          addTracks(tracks, m.mode === "end" ? "end" : "now", c.name);
          return system(`${c.name} put on "${m.id === "liked" ? "Liked songs" : pl.name}"`);
        }
        case "unlike": room.liked = room.liked.filter((t) => t.uid !== m.uid); return sync();
      }

      // ---- host only ----
      if (!isHost(c)) return reply({ type: "toast", text: "Only the host can do that" });
      switch (m.type) {
        case "setRole": {
          // m.cid is the public id from the people list
          const target = [...clients.values()].find((x) => x.joined && x.pid === m.cid);
          if (!target) return;
          if (m.role === "dj") roles[target.cid] = "dj"; else delete roles[target.cid];
          system(m.role === "dj" ? `${target.name} is now a DJ` : `${target.name} is a listener again`);
          notify(m.role === "dj" ? "You're a DJ now, you can control the music" : "You're a listener now", (x) => x.cid === target.cid);
          return sync();
        }
        case "kick": {
          for (const [w, x] of clients) if (x.pid === m.cid && x.role !== "host") {
            if (m.ban) { banned.add(x.cid); if (x.ip) bannedIps.add(x.ip); }
            w.send(JSON.stringify({ type: "denied", reason: m.ban ? "You were removed from this room." : "The host removed you. You can rejoin." }));
            w.close(); system(`${x.name} was removed`);
          }
          return;
        }
        case "settings": {
          const s = m.patch || {};
          if (typeof s.roomName === "string") settings.roomName = s.roomName.slice(0, 40) || "Asena Music";
          if (typeof s.tagline === "string") settings.tagline = s.tagline.slice(0, 80);
          if (/^#[0-9a-f]{6}$/i.test(s.accent || "")) settings.accent = s.accent;
          for (const k of ["everyoneDJ", "requests", "voteSkip", "autoplay", "locked", "chat", "images", "discord", "audioVersions"]) if (typeof s[k] === "boolean") settings[k] = s[k];
          if (typeof s.voteRatio === "number") settings.voteRatio = Math.min(1, Math.max(0.1, s.voteRatio));
          if (typeof s.giphyKey === "string") { settings.giphyKey = s.giphyKey.trim().slice(0, 64); discoverCache.forEach((_, k) => k.startsWith("gif:") && discoverCache.delete(k)); }
          if (typeof s.discordId === "string") settings.discordId = s.discordId.replace(/\D/g, "").slice(0, 24);
          if (typeof s.publicLink === "boolean" && s.publicLink !== settings.publicLink) {
            settings.publicLink = s.publicLink;
            s.publicLink ? startTunnel(server.address().port) : stopTunnel();
          }
          lastHook = "";
          return sync();
        }
        case "clearChat": chat.length = 0; emit({ type: "chatlog", msgs: [] }); return;
        case "friendRemove": { const err = await friends.remove(m.code); return reply({ type: "toast", text: err || "Removed from friends" }); }
        case "friendRequest": { const r = await friends.request(m.to || m.code); return reply({ type: "toast", text: r.error || (r.result === "friends" ? "You're friends now" : "Friend request sent") }); }
        case "friendAccept": { const err = await friends.accept(m.code); return reply({ type: "toast", text: err || "You're friends now" }); }
        case "friendIgnore": { const err = await friends.ignore(m.code); if (err) reply({ type: "toast", text: err }); return; }
        case "friendCancel": { const err = await friends.cancel(m.code); return reply({ type: "toast", text: err || "Request cancelled" }); }
        case "friendHandle": { const err = await friends.setHandle(m.handle); return reply({ type: "toast", text: err || "Username saved" }); }
        case "friendFindable": friends.setFindable(!!m.on); return reply({ type: "toast", text: m.on ? "People can find you by name now" : "You're hidden from search" });
        case "installUpdate": if (opts.onInstallUpdate) opts.onInstallUpdate(); return;
        case "tunnelRestart": if (settings.publicLink) { tunnelPort = tunnelPort || server.address().port; restartTunnel(); } return reply({ type: "toast", text: "Making a fresh public link, about 10 seconds" });
        case "friendShare": friends.setShare(!!m.on); return reply({ type: "toast", text: m.on ? "Friends can now see you" : "You're hidden from friends" });
        case "ytSetup": { const err = google.setClient(m.clientId, m.clientSecret); reply({ type: "toast", text: err === "CLEARED" ? "Google setup cleared" : err || "Google set up. Now connect YouTube." }); return sync(); }
        case "ytConnect": ytConnect(c.cid); return;
        case "extSetup": {
          // put the connector somewhere easy to find, then allow pairing for 30 minutes
          const dir = path.join(dataDir, "Asena Music Connect");
          fs.mkdirSync(dir, { recursive: true });
          const srcDir = path.join(__dirname, "browser-ext");
          for (const f of fs.readdirSync(srcDir)) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(srcDir, f)));
          fs.writeFileSync(path.join(dir, "icon.png"), fs.readFileSync(path.join(__dirname, "..", "public", "brand", "icon.png")));
          settings.extPairUntil = Date.now() + 30 * 60e3; settings.ytImportCid = c.cid; save();
          if (opts.openPath) opts.openPath(dir); else if (process.platform === "win32") require("child_process").exec(`explorer "${dir}"`);
          reply({ type: "extSetup", path: dir });
          return sync();
        }
        case "ytLink":
          if (!settings.ytImportKey) settings.ytImportKey = ytb.newKey();
          settings.ytImportCid = c.cid; save();
          return reply({ type: "ytLink", url: `http://localhost:${server.address().port}/yt-connect?k=${settings.ytImportKey}` });
        case "ytCancel": google.cancel(); return sync();
        case "ytDisconnect": google.disconnect(); settings.ytSync = null; settings.ytImportKey = null; settings.extOrigin = null; reply({ type: "toast", text: "YouTube disconnected" }); return sync();
      }
    };

    ws.on("close", () => {
      const was = clients.get(ws);
      clients.delete(ws);
      if (was?.joined) {
        votes.delete(was.cid);
        if (![...clients.values()].some((x) => x.cid === was.cid)) {
          clearTimeout(leaveTimers.get(was.cid));
          leaveTimers.set(was.cid, setTimeout(() => { leaveTimers.delete(was.cid); if (![...clients.values()].some((x) => x.cid === was.cid)) system(`${was.name} left`); }, 30000));
        }
      }
      if (!listeners().length && room.playing) { room.position = nowPos(); room.playing = false; room.emptiedAt = Date.now(); clearTimeout(endTimer); save(); }
      sync();
    });
  });

  const beat = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
  }, 20000);

  function lanUrls(port) {
    const out = [];
    let nets = {}; try { nets = os.networkInterfaces(); } catch {} // Android doesn't let apps list them
    for (const [name, list] of Object.entries(nets))
      for (const i of list || []) if (i.family === "IPv4" && !i.internal) out.push({ name, url: `http://${i.address}:${port}` });
    const vpn = /vpn|radmin|hamachi|zerotier|tailscale|virtual|vethernet/i;
    return out.sort((a, b) => vpn.test(a.name) - vpn.test(b.name)).map((x) => x.url);
  }

  return new Promise((resolve, reject) => {
    const tryPort = (port, attempts) => {
      server.once("error", (e) => { if (e.code === "EADDRINUSE" && attempts > 0) tryPort(port + 1, attempts - 1); else reject(e); });
      server.listen(port, () => {
        const actual = server.address().port;
        links.lan = lanUrls(actual);
        if (room.queue.some((t) => t.source === "pending")) prefetch();
        if (settings.publicLink) startTunnel(actual);
        resolve({
          port: actual, hostKey,
          localUrl: `http://localhost:${actual}`,
          hostUrl: `http://localhost:${actual}/?host=${hostKey}`,
          links,
          setDiscordState,
          refreshNowPlaying: () => { lastHook = ""; nowPlayingHook(); },
          setUpdate: (u) => { appUpdate = u; sync(); },
          // the host's name, colour and picture, so the desktop app can bring them into friends' rooms
          profile: () => {
            let avatar = null;
            try { if (settings.hostAvatar && AV_RE.test(settings.hostAvatar)) { const f = path.join(avDir, path.basename(settings.hostAvatar)); const ext = path.extname(f).slice(1); avatar = "data:image/" + (ext === "jpg" ? "jpeg" : ext) + ";base64," + fs.readFileSync(f).toString("base64"); } } catch {}
            const f = friends.state();
            return { home: `http://localhost:${actual}`, name: settings.hostName || "", color: settings.hostColor || "", avatar, avatarUrl: f.avatar || "", look: settings.hostLook || null, fid: String(f.code || "").replace(/-/g, ""), handle: f.handle || "" };
          },
          // what's playing in the friend's room you're in (null when you leave it)
          visitNowPlaying: (d) => {
            const ok = d && typeof d === "object" && typeof d.title === "string";
            visit = ok ? { title: d.title.slice(0, 160), author: String(d.author || "").slice(0, 100), thumb: String(d.thumb || "").slice(0, 400), duration: Math.max(0, +d.duration || 0), position: Math.max(0, +d.position || 0),
              playing: !!d.playing, url: /^https:\/\//.test(d.url || "") ? d.url : null, link: /^https:\/\//.test(d.link || "") ? d.link : null, roomName: String(d.roomName || "a friend's room").slice(0, 60), listeners: +d.listeners || 0, ts: Date.now() } : null;
            lastHook = ""; nowPlayingHook();
          },
          friendsHome: async (type, a = {}) => {
            const say = async (p, ok) => ({ text: (await p) || ok });
            switch (type) {
              case "state": return friends.state();
              case "room": try { return await friends.roomOf(String(a.to || "")); } catch (e) { return { error: e.code === "NOT_FOUND" ? "Nobody with that @username" : "Couldn't reach Asena's friends server" }; }
              case "people": try { return { people: await friends.search(String(a.q || "")) }; } catch { return { error: "Couldn't search right now" }; }
              case "friendRequest": { const r = await friends.request(String(a.to || "")); return { text: r.error || (r.result === "friends" ? "You're friends now" : "Friend request sent") }; }
              case "friendAccept": return say(friends.accept(String(a.code || "")), "You're friends now");
              case "friendIgnore": return say(friends.ignore(String(a.code || "")), "Declined");
              case "friendCancel": return say(friends.cancel(String(a.code || "")), "Request cancelled");
            }
            return { error: "Not available here" };
          },
          friendRequest: async (to) => { const r = await friends.request(String(to || "")); return r.error || (r.result === "friends" ? "You're friends now" : "Friend request sent"); },
          friendCodes: () => friends.state().friends.map((x) => x.code.replace(/-/g, "")),
          stop: () => { friends.stop(); if (room.current && room.playing) stats.record(room.current, uniqPeople(), nowPos()); clearInterval(beat); try { discord.update(null); discord.close(); } catch {} stopTunnel(); save(); server.close(); },
        });
      });
    };
    tryPort(Number(opts.port) || 3000, 10);
  });
}

module.exports = { start, timeToVideo };
