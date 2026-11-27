// Listening log + Wrapped (week / month / year) + personal taste.
// Every song that finishes or gets skipped is written once per person who was in the room, to plays.jsonl.
const fs = require("fs");
const path = require("path");

const TEMPO = /slowed|reverb|sped\s*up|speed\s*up|nightcore|daycore|super\s*slowed/i;
const cleanArtist = (a) => String(a || "").replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").replace(/\s*(official|music)$/i, "").trim() || "Unknown artist";

function createStats(dataDir) {
  const file = path.join(dataDir, "plays.jsonl");
  const tasteDir = path.join(dataDir, "taste");
  fs.mkdirSync(tasteDir, { recursive: true });
  let plays = [];
  try {
    plays = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch {}

  function record(track, listeners, secs) {
    if (!track || secs < 15) return;
    const ts = Date.now();
    const rows = listeners.map((p) => ({
      ts, c: p.cid, n: p.name, k: track.source === "sc" ? "sc:" + track.url : "yt:" + track.id, id: track.id || null,
      t: track.title, a: track.author, th: track.thumb || "", d: track.duration || 0,
      s: Math.round(Math.min(secs, track.duration || secs, Math.max(0, (ts - p.joinedAt) / 1000))), by: track.addedBy || "", g: track.genre || "",
    })).filter((r) => r.s >= 15);
    if (!rows.length) return;
    plays.push(...rows);
    fs.appendFile(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", () => {});
  }

  function range(kind) {
    const now = new Date();
    let from;
    if (kind === "week") { from = new Date(now); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - ((from.getDay() + 6) % 7)); }
    else if (kind === "month") from = new Date(now.getFullYear(), now.getMonth(), 1);
    else from = new Date(now.getFullYear(), 0, 1);
    const label = kind === "week" ? `Week of ${from.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
      : kind === "month" ? from.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : String(from.getFullYear());
    return { from: from.getTime(), to: now.getTime(), label };
  }

  function topBy(rows, keyFn, n, extra) {
    const m = new Map();
    for (const r of rows) {
      const k = keyFn(r); if (!k) continue;
      const e = m.get(k) || { key: k, plays: 0, secs: 0, ...extra(r) };
      e.plays++; e.secs += r.s; m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.secs - a.secs || b.plays - a.plays).slice(0, n);
  }

  function wrapped({ kind = "month", cid, scope = "me" }) {
    const { from, to, label } = range(kind);
    const all = plays.filter((r) => r.ts >= from && r.ts <= to);
    const rows = scope === "room" ? all : all.filter((r) => r.c === cid);
    // room view counts each song once (not once per listener)
    const uniq = scope === "room" ? [...new Map(rows.map((r) => [r.ts + r.k, r])).values()] : rows;
    if (!uniq.length) return { kind, label, scope, empty: true };

    const secs = uniq.reduce((a, r) => a + r.s, 0);
    const topSongs = topBy(uniq, (r) => r.k, 5, (r) => ({ title: r.t, author: cleanArtist(r.a), thumb: r.th, id: r.id }));
    const topArtists = topBy(uniq, (r) => cleanArtist(r.a).toLowerCase(), 5, (r) => ({ name: cleanArtist(r.a), thumb: r.th }));
    const artists = new Set(uniq.map((r) => cleanArtist(r.a).toLowerCase()));
    const songs = new Set(uniq.map((r) => r.k));

    const hours = new Array(24).fill(0), days = new Array(7).fill(0);
    for (const r of uniq) { const d = new Date(r.ts); hours[d.getHours()] += r.s; days[d.getDay()] += r.s; }
    const topHour = hours.indexOf(Math.max(...hours));
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const topDay = dayNames[days.indexOf(Math.max(...days))];
    const night = hours.slice(0, 5).reduce((a, b) => a + b, 0) + hours[23];
    const slowed = uniq.filter((r) => TEMPO.test(r.t)).length;

    // artists heard for the first time in this period
    const before = new Set(plays.filter((r) => r.ts < from && (scope === "room" || r.c === cid)).map((r) => cleanArtist(r.a).toLowerCase()));
    const newArtists = [...artists].filter((a) => !before.has(a)).length;

    // who you listened with (same song, same moment)
    const byTs = new Map();
    for (const r of all) { const k = r.ts + r.k; (byTs.get(k) || byTs.set(k, []).get(k)).push(r); }
    const mates = new Map();
    for (const r of rows) for (const o of byTs.get(r.ts + r.k) || []) if (o.c !== r.c && scope === "me") mates.set(o.n, (mates.get(o.n) || 0) + o.s);
    const listenedWith = [...mates.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, s]) => ({ name, mins: Math.round(s / 60) }));

    const djs = topBy(uniq.filter((r) => r.by && r.by !== "Autoplay"), (r) => r.by, 3, (r) => ({ name: r.by }));
    const listeners = scope === "room" ? topBy(all, (r) => r.c, 3, (r) => ({ name: r.n })).map(({ key, ...x }) => x) : []; // key is a private id

    const share = (x) => x / uniq.length;
    let persona = { name: "The Regular", line: "You keep the room running. Steady taste, no skipping around." };
    if (share(slowed) > 0.3) persona = { name: "The Slowed Specialist", line: "If it isn't slowed with reverb, does it even count?" };
    else if (night / Math.max(1, secs) > 0.35) persona = { name: "The Night Owl", line: "Most of your listening happens after midnight." };
    else if (topArtists[0] && topArtists[0].secs / secs > 0.3) persona = { name: "The Loyal Fan", line: `${topArtists[0].name} basically lives here now.` };
    else if (artists.size / uniq.length > 0.6) persona = { name: "The Explorer", line: "New artist almost every song. You don't repeat yourself." };
    else if (secs / 60 > (kind === "week" ? 600 : kind === "month" ? 2400 : 20000)) persona = { name: "The Marathoner", line: "The music basically never stops for you." };

    return {
      kind, label, scope, empty: false,
      minutes: Math.round(secs / 60), plays: uniq.length, songs: songs.size, artists: artists.size, newArtists,
      topSongs, topArtists, topHour, topDay, slowedShare: Math.round(share(slowed) * 100),
      listenedWith, djs, listeners, persona,
      firstSong: (() => { const f = uniq.reduce((a, r) => (r.ts < a.ts ? r : a)); return { title: f.t, author: cleanArtist(f.a), thumb: f.th }; })(),
    };
  }

  // ---- personal taste (from imported YouTube history + what you play here) ----
  const tasteFile = (cid) => path.join(tasteDir, String(cid).replace(/[^\w-]/g, "") + ".json");
  function saveTaste(cid, items) {
    const clean = items.filter((x) => /^[\w-]{11}$/.test(x.id)).slice(0, 400).map((x) => ({ id: x.id, title: String(x.title || "").slice(0, 200), author: String(x.author || "").slice(0, 120), count: Math.max(1, Number(x.count) || 1), last: Number(x.last) || 0 }));
    fs.writeFileSync(tasteFile(cid), JSON.stringify({ updated: Date.now(), items: clean }));
    return clean.length;
  }
  function loadTaste(cid) { try { return JSON.parse(fs.readFileSync(tasteFile(cid), "utf8")); } catch { return null; } }

  // seeds for "For you": your own plays (recent + repeated), your imported history, weighted at random
  function seedsFor(cid, extra = []) {
    const pool = new Map();
    const add = (t, w) => { if (!t?.id || !/^[\w-]{11}$/.test(t.id)) return; const e = pool.get(t.id) || { source: "yt", id: t.id, author: t.author || t.a || "", title: t.title || t.t || "", w: 0 }; e.w += w; pool.set(t.id, e); };
    const now = Date.now();
    for (const r of plays) if (r.c === cid && r.id) add(r, 1 + 3 * Math.exp(-(now - r.ts) / (14 * 864e5)));
    const taste = loadTaste(cid);
    if (taste) for (const x of taste.items) add(x, Math.log2(1 + x.count) * (x.last ? 1 + Math.exp(-(now - x.last) / (60 * 864e5)) : 1));
    for (const t of extra) add(t, 2);
    // weighted random pick so "New picks" changes each time
    return [...pool.values()].map((e) => ({ ...e, r: Math.pow(Math.random(), 1 / e.w) })).sort((a, b) => b.r - a.r).slice(0, 12);
  }
  // what someone's been into lately: genres (from song details) and artists, each with a song to start from
  function recentTaste(cid) {
    const now = Date.now(), genres = new Map(), artists = new Map();
    for (const r of plays) {
      if (r.c !== cid || now - r.ts > 45 * 864e5) continue;
      const w = r.s * (1 + 2 * Math.exp(-(now - r.ts) / (7 * 864e5)));
      if (r.g) genres.set(r.g, (genres.get(r.g) || 0) + w);
      const a = cleanArtist(r.a); if (a === "Unknown artist") continue;
      const ak = a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
      const e = artists.get(ak) || { name: a, w: 0, seed: null };
      if (a.split(" ").length > e.name.split(" ").length) e.name = a;
      e.w += w; if (r.id) e.seed = { source: "yt", id: r.id, title: r.t, author: r.a, thumb: r.th }; artists.set(ak, e);
    }
    return { genres: [...genres].sort((a, b) => b[1] - a[1]).map(([g]) => g), artists: [...artists.values()].filter((a) => a.seed).sort((a, b) => b.w - a.w) };
  }
  const heardIds = (cid) => new Set(plays.filter((r) => r.c === cid && r.id).slice(-300).map((r) => r.id));

  return { record, recentTaste, wrapped, saveTaste, loadTaste, seedsFor, heardIds, hasTaste: (cid) => !!loadTaste(cid) };
}

module.exports = { createStats };
