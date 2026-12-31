// Turns whatever someone types or pastes into playable tracks.
// YouTube (search, video, playlist) · Spotify (track, album, playlist) · SoundCloud (search, track)
const yts = require("./youtube");

const UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36", "accept-language": "en-US,en" };

async function get(url, type = "text", ms = 12000, tries = 2) {
  for (let i = 0; ; i++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { headers: UA, signal: ctl.signal });
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
      return type === "json" ? await r.json() : await r.text();
    } catch (e) {
      // one retry for network hiccups (not for 404s)
      if (i + 1 >= tries || (e.status && e.status < 500 && e.status !== 429)) {
        const host = (() => { try { return new URL(url).hostname.replace(/^www\.|^open\.|^api\./, ""); } catch { return "the site"; } })();
        if (e.status === 404) throw new Error("That link doesn't exist or is private");
        throw new Error(`Couldn't reach ${host} right now. Try again in a moment.`);
      }
      await new Promise((r) => setTimeout(r, 700));
    } finally { clearTimeout(t); }
  }
}

const decode = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

// "4:09" -> 249
function toSec(v) {
  if (typeof v === "number") return v;
  if (!v) return 0;
  return String(v).split(":").reduce((a, n) => a * 60 + (Number(n) || 0), 0);
}

const yt = (id, title, author, duration, thumb) => ({
  source: "yt", id, title: decode(title) || "YouTube video", author: decode(author) || "",
  duration: toSec(duration), thumb: thumb || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
});

// A track we know the name of but haven't found on YouTube yet (Spotify songs).
const pending = (title, author, duration, thumb, spId) => ({
  source: "pending", q: `${author} ${title}`.trim(), title: decode(title), author: decode(author),
  duration: toSec(duration), thumb: thumb || "", ...(spId ? { spId } : {}),
});

// ---------- YouTube ----------
function ytVideoId(s) {
  const m = String(s).match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/);
  return m ? m[1] : null;
}
function ytListId(s) {
  const m = String(s).match(/[?&]list=([\w-]+)/);
  return m ? m[1] : null;
}

const NOT_MUSIC = /\b(gameplay|walkthrough|let'?s play|tutorial|how to|review|unboxing|vlog|podcast|reaction|reacts?|interview|episode|trailer|highlights|full match|news|explained|minecraft|fortnite|roblox|gta|valorant|speedrun|asmr|documentary|stream vod)\b/i;
const MUSIC_HINT = /\b(official (music )?(video|audio)|lyrics?|audio|slowed|reverb|sped up|nightcore|remix|edit|ft\.|feat\.|prod\.|instrumental|beat|cover|acoustic|live session|visualizer|mv)\b/i;
async function ytSearch(q, n = 15, musicOnly = true) {
  const r = await yts(q);
  let vids = r.videos;
  if (musicOnly) {
    vids = vids.filter((v) => v.seconds >= 45 && v.seconds <= 900 && !NOT_MUSIC.test(v.title))
      .sort((a, b) => (MUSIC_HINT.test(b.title) || /- Topic$|VEVO$/i.test(b.author?.name || "")) - (MUSIC_HINT.test(a.title) || /- Topic$|VEVO$/i.test(a.author?.name || "")));
  }
  return vids.slice(0, n).map((v) => yt(v.videoId, v.title, v.author?.name, v.seconds, v.thumbnail));
}

async function ytVideo(id) {
  try {
    const v = await yts({ videoId: id });
    return yt(id, v.title, v.author?.name, v.seconds, v.thumbnail);
  } catch {
    try {
      const o = await get(`https://www.youtube.com/oembed?format=json&url=https://youtu.be/${id}`, "json");
      return yt(id, o.title, o.author_name);
    } catch { return yt(id); }
  }
}

async function ytPlaylist(listId) {
  const html = await get(`https://www.youtube.com/playlist?list=${listId}`);
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!m) throw new Error("Couldn't read that YouTube playlist (is it private?)");
  const data = JSON.parse(m[1]);
  const out = [];
  const walk = (o) => {
    if (!o || typeof o !== "object") return;
    if (o.playlistVideoRenderer) { // older page format
      const v = o.playlistVideoRenderer;
      if (v.videoId) out.push(yt(v.videoId, v.title?.runs?.[0]?.text, v.shortBylineText?.runs?.[0]?.text, v.lengthText?.simpleText));
      return;
    }
    if (o.lockupViewModel) { // current page format
      const l = o.lockupViewModel;
      if (l.contentType === "LOCKUP_CONTENT_TYPE_VIDEO" && l.contentId) {
        const md = l.metadata?.lockupMetadataViewModel;
        const parts = JSON.stringify(md?.metadata || {}).match(/"content":"([^"]+)"/);
        const dur = JSON.stringify(l.contentImage || {}).match(/"text":"(\d+(?::\d+)+)"/);
        out.push(yt(l.contentId, md?.title?.content, parts?.[1], dur?.[1]));
      }
      return;
    }
    for (const k in o) walk(o[k]);
  };
  walk(data);
  const title = data.metadata?.playlistMetadataRenderer?.title || "YouTube playlist";
  if (!out.length) throw new Error("That YouTube playlist looks empty or private");
  return { title, tracks: out };
}

// ---------- Spotify (no account needed: reads the public embed page) ----------
function spotifyRef(s) {
  const m = String(s).match(/open\.spotify\.com\/(?:intl-[\w-]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)/) ||
            String(s).match(/spotify:(track|album|playlist):([A-Za-z0-9]+)/);
  return m ? { kind: m[1], id: m[2] } : null;
}

async function spotify({ kind, id }) {
  const html = await get(`https://open.spotify.com/embed/${kind}/${id}`);
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s);
  if (!m) throw new Error("Couldn't read that Spotify link");
  const e = JSON.parse(m[1])?.props?.pageProps?.state?.data?.entity;
  if (!e) throw new Error("Spotify didn't return that " + kind);
  const cover = e.visualIdentity?.image?.at?.(-1)?.url || e.coverArt?.sources?.[0]?.url || "";
  if (kind === "track") {
    const artist = (e.artists || []).map((a) => a.name).join(", ") || e.subtitle || "";
    return { title: e.name, tracks: [pending(e.name || e.title, artist, Math.round((e.duration || 0) / 1000), cover)] };
  }
  const tracks = (e.trackList || []).filter((t) => t.isPlayable !== false)
    .map((t) => pending(t.title, t.subtitle, Math.round((t.duration || 0) / 1000), kind === "album" ? cover : "", String(t.uri || "").split(":").pop()));
  if (!tracks.length) throw new Error("That Spotify " + kind + " looks empty");
  return { title: e.name || "Spotify " + kind, tracks };
}

// A Spotify song's cover (playlists don't include them): Spotify's oEmbed, cached
const spArt = new Map();
function spotifyArt(id) {
  if (!/^[A-Za-z0-9]{10,30}$/.test(id || "")) return Promise.resolve("");
  if (!spArt.has(id)) spArt.set(id, get(`https://open.spotify.com/oembed?url=https://open.spotify.com/track/${id}`, "json", 8000, 1).then((o) => o.thumbnail_url || "").catch(() => { spArt.delete(id); return ""; }));
  return spArt.get(id);
}

// Find the best YouTube match for a Spotify song
async function resolvePending(t) {
  const results = await ytSearch(t.q + " audio", 6);
  if (!results.length) throw new Error("Not found on YouTube: " + t.q);
  // Prefer a result whose length is close to the real song length
  let best = results[0];
  if (t.duration) {
    const close = results.find((r) => r.duration && Math.abs(r.duration - t.duration) <= 8);
    if (close) best = close;
  }
  return { ...best, title: t.title || best.title, author: t.author || best.author, thumb: t.thumb || best.thumb };
}

// ---------- SoundCloud ----------
const isSoundCloud = (s) => /(^|\/\/|\.)soundcloud\.com\/|on\.soundcloud\.com\//.test(String(s));

async function scTrack(url) {
  url = url.split("?")[0];
  const o = await get(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`, "json");
  // oEmbed title is "Track by Artist"
  const byIdx = o.title.lastIndexOf(" by ");
  const title = byIdx > 0 ? o.title.slice(0, byIdx) : o.title;
  return { source: "sc", id: url, url, title: decode(title), author: decode(o.author_name), duration: 0,
    thumb: o.thumbnail_url || "", };
}

async function scSearch(q, n = 10) {
  const html = await get(`https://soundcloud.com/search/sounds?q=${encodeURIComponent(q)}`);
  const links = [...html.matchAll(/<li><h2><a href="(\/[^"\/]+\/[^"\/]+)">(.*?)<\/a><\/h2><\/li>/g)]
    .map((m) => "https://soundcloud.com" + m[1]).filter((u) => !/\/sets\//.test(u)).slice(0, n);
  const out = await Promise.all(links.map((u) => scTrack(u).catch(() => null)));
  return out.filter(Boolean);
}

// Free music: Creative Commons albums from netlabels on the Internet Archive. These may be saved and shared
// (the licence travels with the track), unlike YouTube, Spotify or SoundCloud, so only these get a download button.
const IA_URL = /^https:\/\/archive\.org\/download\/[\w.-]+\/[^?#]+\.mp3$/;
async function iaSearch(q, n = 24) {
  const query = `collection:netlabels AND mediatype:audio AND licenseurl:*creativecommons* AND (${q.replace(/[^\p{L}\p{N} '-]/gu, " ").trim() || "music"})`;
  const r = await get(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl[]=identifier&fl[]=creator&fl[]=licenseurl&rows=8&output=json`, "json");
  const albums = await Promise.all((r.response?.docs || []).map(async (d) => {
    const m = await get(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}/files`, "json").catch(() => null);
    return (m?.result || []).filter((x) => x.format === "VBR MP3" && x.name).slice(0, 4).map((x) => ({
      source: "ia", id: `https://archive.org/download/${d.identifier}/${x.name.split("/").map(encodeURIComponent).join("/")}`,
      title: decode(x.title || x.name.replace(/\.mp3$/i, "").replace(/^\d+[\s.-]*/, "")), author: decode(x.artist || x.creator || [].concat(d.creator || "")[0] || ""),
      duration: Math.round(+x.length || 0), thumb: `https://archive.org/services/img/${d.identifier}`, license: String(d.licenseurl || ""),
    })).map((t) => ({ ...t, url: t.id })).filter((t) => IA_URL.test(t.url));
  }));
  return albums.flat().slice(0, n);
}

// ---------- the one function the server calls ----------
// Returns { kind: "results" | "collection", title?, tracks }
async function lookup(input, source = "yt", musicOnly = true) {
  const q = String(input || "").trim();
  if (!q) return { kind: "results", tracks: [] };

  const sp = spotifyRef(q);
  if (sp) {
    const r = await spotify(sp);
    return sp.kind === "track" ? { kind: "results", tracks: r.tracks } : { kind: "collection", ...r };
  }
  if (isSoundCloud(q)) {
    if (/\/sets\//.test(q)) throw new Error("SoundCloud playlists aren't supported yet — paste single tracks");
    return { kind: "results", tracks: [await scTrack(q)] };
  }
  const list = ytListId(q);
  if (list && /youtu/.test(q) && !/^RD/.test(list)) {
    return { kind: "collection", ...(await ytPlaylist(list)) };
  }
  // YouTube Mixes ("Mix - …", list=RD…): load the whole mix the way the watch page does
  if (list && /youtu/.test(q) && /^RD/.test(list)) {
    const seed = ytVideoId(q) || (/^RD[\w-]{11}$/.test(list) ? list.slice(2) : null);
    if (seed) {
      const mix = await ytMixList(seed, list).catch(() => null);
      if (mix && mix.tracks.length > 1) return { kind: "collection", ...mix };
    }
    const pl = await ytPlaylist(list).catch(() => null); // some mixes (album radios) open like playlists
    if (pl && pl.tracks.length) return { kind: "collection", ...pl };
    if (seed) return { kind: "results", tracks: [await ytVideo(seed)] };
    throw new Error("Couldn't open that Mix. Open it on YouTube and copy the link from the address bar while a song is playing.");
  }
  const vid = /youtu/.test(q) && ytVideoId(q);
  if (vid) return { kind: "results", tracks: [await ytVideo(vid)] };
  if (/^https?:\/\//.test(q)) throw new Error("That link isn't YouTube, Spotify or SoundCloud");

  if (source === "sc") return { kind: "results", tracks: await scSearch(q) };
  if (source === "ia") return { kind: "results", tracks: await iaSearch(q) };
  return { kind: "results", tracks: await ytSearch(q, 15, musicOnly) };
}

// YouTube's own "Mix" for a video: the same engine as YouTube's recommendations,
// spread across many artists instead of one artist ten times.
async function ytMix(videoId) {
  const html = await get(`https://www.youtube.com/watch?v=${videoId}&list=RD${videoId}`);
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!m) return [];
  const d = JSON.parse(m[1]);
  const items = d.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents || [];
  return items.map((i) => i.playlistPanelVideoRenderer).filter((v) => v && v.videoId && v.videoId !== videoId)
    .map((v) => yt(v.videoId, v.title?.simpleText, v.longBylineText?.runs?.[0]?.text, v.lengthText?.simpleText));
}

// A YouTube Mix by its list id, with the seed song first. YouTube shows a mix ~25 songs at a time,
// so ask again from the last song a couple of times to get the longer list you'd get by letting it play.
async function ytMixList(seed, listId) {
  const tracks = [], seen = new Set();
  let title = "YouTube Mix", from = seed, index = 1;
  for (let round = 0; round < 3; round++) {
    const html = await get(`https://www.youtube.com/watch?v=${from}&list=${listId}${round ? `&index=${index}` : ""}`);
    const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
    if (!m) break;
    const pl = JSON.parse(m[1]).contents?.twoColumnWatchNextResults?.playlist?.playlist;
    if (!pl) break;
    if (pl.title) title = pl.title;
    let added = 0;
    for (const i of pl.contents || []) {
      const v = i.playlistPanelVideoRenderer;
      if (!v?.videoId || seen.has(v.videoId)) continue;
      seen.add(v.videoId); added++;
      tracks.push(yt(v.videoId, v.title?.simpleText, v.longBylineText?.runs?.[0]?.text, v.lengthText?.simpleText));
    }
    if (!added || tracks.length >= 75) break;
    from = tracks[tracks.length - 1].id; index = tracks.length;
  }
  return { title, tracks };
}

const artistKey = (t) => String(t.author || "").toLowerCase().replace(/\s*-\s*topic$|vevo$|official|\s+/g, "");

// Recommendations from a set of seed tracks: mixes of a few seeds, at most 2 songs per artist,
// nothing already heard, only song-length videos.
async function recommend(seeds, avoidIds, n = 30) {
  const pool = seeds.filter((s) => s.source === "yt" && s.id);
  const picks = [];
  const seenArtists = new Set();
  for (const s of pool) { const k = artistKey(s); if (!seenArtists.has(k)) { seenArtists.add(k); picks.push(s); } if (picks.length >= 4) break; }
  const out = [], perArtist = new Map(), ids = new Set(avoidIds), seedArtists = new Set(picks.map(artistKey));
  pool.forEach((s) => ids.add(s.id));
  const take = (lists) => {
    // round-robin across the mixes so one seed doesn't dominate
    for (let i = 0; out.length < n && lists.some((l) => l[i]); i++) {
      for (const l of lists) {
        const t = l[i]; if (!t || ids.has(t.id)) continue;
        if (t.duration && (t.duration < 75 || t.duration > 600)) continue;
        const k = artistKey(t), c = perArtist.get(k) || 0;
        if (c >= 2) continue;
        perArtist.set(k, c + 1); ids.add(t.id); out.push(t);
        if (out.length >= n) break;
      }
    }
  };
  take(await Promise.all(picks.map((s) => ytMix(s.id).catch(() => []))));
  // a mix stuck on one artist: branch out through the new artists it surfaced
  if (out.length < n * 0.6) {
    const branch = out.filter((t) => !seedArtists.has(artistKey(t))).slice(0, 3);
    if (branch.length) take(await Promise.all(branch.map((s) => ytMix(s.id).catch(() => []))));
  }
  return out;
}

// "More like this" for autoplay radio
async function related(track, avoidIds) {
  if (track.source === "yt") {
    const recs = await recommend([track], avoidIds, 10).catch(() => []);
    if (recs.length) return recs[Math.floor(Math.random() * Math.min(4, recs.length))];
  }
  const results = await ytSearch(`${track.author || track.title} mix songs`, 20);
  return results.find((r) => !avoidIds.has(r.id) && r.duration > 60 && r.duration < 600) || null;
}

// Genres: Spotify's editorial playlists (the songs) played through YouTube
const GENRES = [
  ["hits", "Top hits", "37i9dQZF1DXcBWIGoYBM5M"], ["rap", "Rap", "37i9dQZF1DX0XUsuxWHRQd"], ["phonk", "Phonk", "37i9dQZF1DWWY64wDtewQt"],
  ["rnb", "R&B", "37i9dQZF1DX4SBhb3fqCJd"], ["lofi", "Lo-fi", "37i9dQZF1DWWQRwui0ExPn"], ["chill", "Chill", "37i9dQZF1DX4WYpdgoIcn6"],
  ["edm", "Electronic", "37i9dQZF1DX4dyzvuaRJ0n"], ["indie", "Indie", "37i9dQZF1DX2Nc3B70tvx0"], ["rock", "Rock classics", "37i9dQZF1DWXRqgorJj26U"],
  ["metal", "Metal", "37i9dQZF1DWTcqUzwhNmKv"], ["latin", "Latin", "37i9dQZF1DX10zKzsJ2jva"], ["afro", "Afro", "37i9dQZF1DWYkaDif7Ztbp"],
  ["kpop", "K-pop", "37i9dQZF1DX9tPFwDMOaN1"], ["desi", "Hindi", "37i9dQZF1DX0XUfTFmNBRM"], ["anime", "Anime", "37i9dQZF1DWT8aqnwgRt92"],
  ["gaming", "Gaming", "37i9dQZF1DWTyiBJ6yEqeu"], ["jazz", "Jazz", "37i9dQZF1DX0SM0LYsmbMT"], ["piano", "Piano", "37i9dQZF1DX4sWSpwq3LiO"],
  ["2000s", "2000s", "37i9dQZF1DX4o1oenSJRJd"],
];
async function genre(key) {
  const g = GENRES.find((x) => x[0] === key);
  if (!g) throw new Error("Unknown genre");
  const r = await spotify({ kind: "playlist", id: g[2] });
  return { title: g[1], tracks: r.tracks };
}
async function trending() {
  const [yt100, sp] = await Promise.all([
    ytPlaylist("PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i").catch(() => ({ tracks: [] })),
    spotify({ kind: "playlist", id: "37i9dQZF1DXcBWIGoYBM5M" }).catch(() => ({ tracks: [] })),
  ]);
  // YouTube sometimes serves a page without the list: try once more, then fall back to a search
  let ytTop = yt100.tracks;
  if (!ytTop.length) ytTop = (await ytPlaylist("PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i").catch(() => ({ tracks: [] }))).tracks;
  if (!ytTop.length) ytTop = await ytSearch("top songs this week official music video", 30).catch(() => []);
  return { youtube: ytTop.slice(0, 40), spotify: sp.tracks.slice(0, 40) };
}

// ---------- lyrics (lrclib.net, free) ----------
const TEMPO = /\b(slowed|reverb|sped\s*up|speed\s*up|nightcore|daycore|8d|bass\s*boosted|super\s*slowed|ultra\s*slowed|pitched)\b/i;
function cleanTitle(s) {
  return String(s || "")
    .replace(/\(.*?\)|\[.*?\]|【.*?】/g, "")
    .replace(/\b(official|music|lyric|lyrics|video|audio|hd|4k|visualizer|remaster(ed)?|slowed|reverb|sped\s*up|speed\s*up|nightcore|daycore|8d|bass\s*boosted|super|ultra|tiktok|version)\b/gi, "")
    .replace(/\s*[|•#].*$/, "").replace(/\s*[+&]\s*$/, "").replace(/\s+/g, " ").trim();
}
async function lyrics(title, artist, duration, info) {
  // A slowed / sped up upload is longer / shorter than the real song, so don't match on its length.
  const tempo = TEMPO.test(title);
  let t = cleanTitle(title), a = cleanTitle(artist).replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "");
  // YouTube titles are often "Artist - Song"
  if (t.includes(" - ")) { const [x, ...y] = t.split(" - "); a = x.trim(); t = y.join(" - ").trim(); }
  // the album lookup (Apple's catalogue) knows the real song name, artist and length: trust it first
  if (info && info.song) { t = cleanTitle(info.song) || t; a = info.artist || a; }
  const len = info && info.len ? info.len : 0; // the real song's length
  const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\b(feat|ft|featuring|with)\b.*$/, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const words = (s) => norm(s).split(" ").filter((w) => w.length > 1);
  const nt = norm(t), aw = words(a);
  // the same song (title) by the same artist (a shared name word), and about the right length
  const titleOk = (x) => { const n = norm(x.trackName); return n && nt && (n === nt || n.startsWith(nt) || nt.startsWith(n)); };
  const artistOk = (x) => { const w = words(x.artistName); return !aw.length || w.some((v) => aw.includes(v)) || norm(x.artistName).includes(norm(a)) || norm(a).includes(norm(x.artistName)); };
  const lenOk = (x) => !len || tempo || !x.duration || Math.abs(x.duration - len) <= 10;
  const base = "https://lrclib.net/api";
  const pick = (list) => {
    const ok = (Array.isArray(list) ? list : [list]).filter((x) => x && (x.syncedLyrics || x.plainLyrics) && !x.instrumental && titleOk(x) && artistOk(x) && lenOk(x));
    const ref = len || (tempo ? 0 : duration);
    ok.sort((p, q) => (p.syncedLyrics ? 0 : 60) + (ref ? Math.abs((p.duration || 0) - ref) : 0) - ((q.syncedLyrics ? 0 : 60) + (ref ? Math.abs((q.duration || 0) - ref) : 0)));
    return ok[0] || null;
  };
  const tries = [];
  if (len && a && t) tries.push(`${base}/get?artist_name=${encodeURIComponent(a)}&track_name=${encodeURIComponent(t)}${info.album ? "&album_name=" + encodeURIComponent(info.album) : ""}&duration=${len}`);
  tries.push(`${base}/search?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}`, `${base}/search?q=${encodeURIComponent(`${a} ${t}`)}`);
  let plainFallback = null;
  for (const url of tries) {
    try {
      const x = pick(await get(url, "json", 8000));
      if (!x) continue;
      const out = { synced: x.syncedLyrics || null, plain: x.plainLyrics || null, title: x.trackName, artist: x.artistName,
        duration: x.duration || 0, songLen: len || x.duration || 0, tempoHint: tempo ? (/sped|speed|nightcore|pitched/i.test(title) ? "fast" : "slow") : null };
      if (out.synced) return out;
      plainFallback = plainFallback || out; // keep looking for a synced version
    } catch {}
  }
  return plainFallback; // nothing that's surely this song: no lyrics beats the wrong lyrics
}

// ---------- GIFs (GIPHY) ----------
// Through Asena's server, which holds the GIPHY key for everyone. A host can still use their own key.
async function gifs(q, key) {
  if (!key) {
    const { pickBase } = require("./relay");
    const r = await fetch((await pickBase()) + "/_s/gifs?q=" + encodeURIComponent(q || ""), { signal: AbortSignal.timeout(10000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error === "SLOW_DOWN" ? "Too many GIF searches, wait a minute" : "GIFs are busy right now, try again soon");
    return j.gifs || [];
  }
  const base = "https://api.giphy.com/v1/gifs/";
  const url = q ? `${base}search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=24&rating=pg-13`
                : `${base}trending?api_key=${encodeURIComponent(key)}&limit=24&rating=pg-13`;
  const j = await get(url, "json", 8000);
  return (j.data || []).map((g) => {
    const s = g.images?.fixed_width || {}, o = g.images?.downsized_medium || g.images?.original || {};
    return { id: g.id, title: g.title, preview: s.webp || s.url, url: o.url, w: Number(o.width) || Number(s.width), h: Number(o.height) || Number(s.height) };
  }).filter((g) => g.preview && g.url);
}

// ---------- the best song transitions ----------
// Public Spotify playlists built as transitions (each song flows into the next, or every two songs are a pair),
// ranked by how many people saved them, with the crossfade their makers say to use. Plus album segues named in
// music press (Alternative Press, The Floor Mag) and forum threads. Each pair plays A, then fades into B.
const TRANSITION_LISTS = [
  { id: "5AtANzABt9rFhjDd2iR6aP", name: "Smooth Transitions", saves: 14076, pairs: true, fade: 6 },
  { id: "0EETr7jDadLz2xErSOU1Jg", name: "Seamless Hip Hop Transitions", saves: 4592, fade: 4 },
  { id: "36VaXyWmG3SFf7DcovN6Ff", name: "perfect transitions", saves: 1508, fade: 3 },
  { id: "6uquNsEg9iB4VTy1rWvMPn", name: "(Almost) Perfect Transitions Rock", saves: 1213, fade: 4 },
  { id: "1gJuPc4mmJtl7qkU5PYiA5", name: "24 Hours Of Transitions", saves: 1078, fade: 5 },
  { id: "0lty28D0tzUhMNuE7rQP6w", name: "Billie Eilish Transitions", saves: 739, fade: 2 },
  { id: "0OnSWvqzAYuwZjrp0nY5sv", name: "BEST SPOTIFY TRANSITIONS EVER", saves: 0, pairs: true, fade: 6 },
  { id: "3gFxzlN0p44pBjLTgr5hNR", name: "Perfect transitions", saves: 0, fade: 4 },
  { id: "39so6o4w4O7qgoI4zAGRln", name: "Perfect transitions: EDM & pop", saves: 0, fade: 6 },
  { id: "6ejj41LJgl4RoNNzUePWUa", name: "Best transitions ever (party mix)", saves: 0, fade: 6 },
  { id: "3Czb9XLSimvaZwLzenKHYj", name: "Best song transitions", saves: 0, fade: 3 },
  { id: "5nxzRzP4ebgeNkoC4FNY0j", name: "Rock/metal seamless transitions", saves: 93, fade: 1 },
  { id: "5sWvFNwrnmYV3W7D40OhrO", name: "Best song transitions on albums", saves: 0, pairs: true, fade: 1 },
  { id: "0YPvub6bVzaebblZBtucrI", name: "Seamless transitions within albums", saves: 0, sameArtist: true, fade: 1 },
  { id: "0cxQ1xgZHXsfsktk7i6nPi", name: "God tier BTS transitions", saves: 0, fade: 2 },
];
const PRESS_PAIRS = [ // [A title, A artist, B title, B artist, where it was named]
  ["Brain Damage", "Pink Floyd", "Eclipse", "Pink Floyd", "classic album segue"],
  ["Speak to Me", "Pink Floyd", "Breathe (In the Air)", "Pink Floyd", "classic album segue"],
  ["We Will Rock You", "Queen", "We Are the Champions", "Queen", "classic album segue"],
  ["Father Stretch My Hands Pt. 1", "Kanye West", "Pt. 2", "Kanye West", "classic album segue"],
  ["Sgt. Pepper's Lonely Hearts Club Band", "The Beatles", "With a Little Help From My Friends", "The Beatles", "classic album segue"],
  ["Golden Slumbers", "The Beatles", "Carry That Weight", "The Beatles", "classic album segue"],
  ["Tiny Vessels", "Death Cab for Cutie", "Transatlanticism", "Death Cab for Cutie", "Alternative Press"],
  ["Wastelands", "Linkin Park", "Until It's Gone", "Linkin Park", "Alternative Press"],
  ["Hey, Johnny Park!", "Foo Fighters", "My Poor Brain", "Foo Fighters", "Alternative Press"],
  ["Prayer of the Refugee", "Rise Against", "Drones", "Rise Against", "Alternative Press"],
  ["The Sunshine", "Manchester Orchestra", "The Grocery", "Manchester Orchestra", "Alternative Press"],
  ["Adam's Song", "blink-182", "All the Small Things", "blink-182", "Alternative Press"],
  ["The End.", "My Chemical Romance", "Dead!", "My Chemical Romance", "Alternative Press"],
  ["But It's Better If You Do", "Panic! At The Disco", "I Write Sins Not Tragedies", "Panic! At The Disco", "Alternative Press"],
  ["Holiday", "Green Day", "Boulevard of Broken Dreams", "Green Day", "Alternative Press"],
  ["Screwed", "Janelle Monáe", "Django Jane", "Janelle Monáe", "The Floor Mag"],
  ["Otis", "JAY-Z & Kanye West", "Gotta Have It", "JAY-Z & Kanye West", "The Floor Mag"],
  ["Wesley's Theory", "Kendrick Lamar", "For Free? (Interlude)", "Kendrick Lamar", "The Floor Mag"],
  ["We Find Love", "Daniel Caesar", "Blessed", "Daniel Caesar", "The Floor Mag"],
  ["Doves in the Wind", "SZA", "Drew Barrymore", "SZA", "The Floor Mag"],
  ["Parabol", "TOOL", "Parabola", "TOOL", "ResetEra"],
  ["Wings for Marie", "TOOL", "10,000 Days", "TOOL", "ResetEra"],
  ["With Arms Wide Open", "Creed", "Higher", "Creed", "ResetEra"],
  ["Only Girl (In the World)", "Rihanna", "Out of Touch", "Daryl Hall & John Oates", "r/spotify, 9 s crossfade"],
  ["Fat Lip", "Sum 41", "My Own Worst Enemy", "Lit", "r/hiphopheads"],
  ["All for You", "Janet Jackson", "Anticipating", "Britney Spears", "r/popheads"],
  ["One More Time", "Daft Punk", "Aerodynamic", "Daft Punk", "classic album segue"],
  ["Superhero (Heroes & Villains)", "Metro Boomin", "On Time", "Metro Boomin", "album segue"],
];
let transitionsCache = null;
async function transitions() {
  if (transitionsCache && Date.now() - transitionsCache.at < 12 * 3600e3) return transitionsCache.data;
  const pend = (title, author) => ({ source: "pending", q: `${author} ${title}`, title, author, duration: 0, thumb: "" });
  const pairs = [];
  const lists = await Promise.all(TRANSITION_LISTS.map((l) => spotify({ kind: "playlist", id: l.id }).then((r) => ({ l, tracks: r.tracks || [] })).catch(() => ({ l, tracks: [] }))));
  for (const { l, tracks } of lists) {
    const step = l.pairs ? 2 : 1;
    for (let i = 0; i + 1 < tracks.length; i += step) {
      const a = tracks[i], b = tracks[i + 1];
      if (l.sameArtist && a.author.split(",")[0] !== b.author.split(",")[0]) continue;
      pairs.push({ a, b, fade: l.fade, from: l.name, saves: l.saves });
    }
  }
  for (const [at, aa, bt, ba, from] of PRESS_PAIRS) pairs.push({ a: pend(at, aa), b: pend(bt, ba), fade: /9 s/.test(from) ? 9 : 1, from, saves: 500 });
  // the same pair from several lists: keep one
  const seen = new Set(), out = pairs.filter((p) => { const k = (p.a.title + "|" + p.b.title).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const data = { pairs: out, lists: lists.map(({ l, tracks }) => ({ id: l.id, name: l.name, saves: l.saves, fade: l.fade, count: tracks.length })).filter((l) => l.count) };
  if (out.length > PRESS_PAIRS.length) transitionsCache = { at: Date.now(), data };
  return data;
}

module.exports = { IA_URL, spotifyArt, transitions, lookup, resolvePending, related, lyrics, get, recommend, genre, trending, gifs, GENRES, ytSearch, ytMix, ytVideo };
