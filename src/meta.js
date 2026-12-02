// Song details (album cover, album, genre, year), artist pages, albums, and a fallback for
// YouTube videos that refuse to play outside youtube.com.
// Covers and albums come from the free iTunes Search API (no key). Results are cached on disk.
const fs = require("fs");
const path = require("path");
const yts = require("./youtube");
const src = require("./sources");

const TEMPO = /\b(slowed|reverb|sped\s*up|speed\s*up|nightcore|daycore|8d|bass\s*boosted|super\s*slowed|ultra\s*slowed|pitched)\b/i;
const cleanArtist = (a) => String(a || "").replace(/^official\s+/i, "").replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").replace(/\s*(official|music|records)$/i, "").replace(/\s+/g, " ").trim();
function cleanTitle(t, artist) {
  let s = String(t || "")
    .replace(/[([【][^)\]】]*(official|video|audio|lyric|lyrics|visuali[sz]er|mv|m\/v|hd|4k|remaster(ed)?|explicit|clean|prod\.?|slowed|reverb|sped|nightcore|8d|tiktok|extended)[^)\]】]*[)\]】]/gi, " ")
    .replace(/\b(official (music )?(video|audio)|lyrics?|lyric video|visuali[sz]er)\b/gi, " ")
    .replace(/\s*[|｜].*$/, " ")
    .replace(/\s(ft\.?|feat\.?|featuring)\s.*$/i, " ")
    .replace(/["“”]/g, "");
  const a = cleanArtist(artist);
  // "Artist - Song" → "Song"
  const dash = s.split(/\s[-–—]\s/);
  if (dash.length > 1) {
    if (a && dash[0].toLowerCase().includes(a.toLowerCase().slice(0, 6))) s = dash.slice(1).join(" - ");
    else if (!a || /topic$/i.test(artist || "")) s = dash.slice(1).join(" - ");
  }
  return s.replace(TEMPO, " ").replace(/\s+/g, " ").trim();
}
// "Artist - Song" titles from non-artist channels: the real artist is before the dash
function guessArtist(title, author) {
  const a = cleanArtist(author);
  const dash = String(title || "").split(/\s[-–—]\s/);
  if (dash.length > 1 && !dash[0].toLowerCase().includes(a.toLowerCase().slice(0, 6))) return dash[0].replace(/\s(ft\.?|feat\.?|x|&|,).*$/i, "").trim();
  return a;
}
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");
const big = (u) => String(u || "").replace(/\/\d+x\d+bb\./, "/600x600bb.");

async function itunes(params) {
  const qs = new URLSearchParams({ media: "music", country: "US", ...params }).toString();
  const url = params.id ? `https://itunes.apple.com/lookup?${qs}` : `https://itunes.apple.com/search?${qs}`;
  return (await src.get(url, "json", 9000, 2)).results || [];
}

function createMeta(dataDir) {
  const file = path.join(dataDir, "meta.json");
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  let saveT;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => {
    const keys = Object.keys(cache); if (keys.length > 4000) for (const k of keys.slice(0, keys.length - 3000)) delete cache[k];
    fs.writeFile(file, JSON.stringify(cache), () => {});
  }, 3000); };
  const inflight = new Map();

  // { art, album, artist, genre, year } or null
  async function info(t) {
    if (!t || !t.title) return null;
    const key = t.source === "yt" && t.id ? "yt:" + t.id : "q:" + norm(t.author) + "|" + norm(t.title);
    if (key in cache) return cache[key];
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      const title = cleanTitle(t.title, t.author), artist = guessArtist(t.title, t.author);
      if (!title) return null;
      let res = await itunes({ term: `${artist} ${title}`.slice(0, 120), entity: "song", limit: "8" }).catch(() => null);
      if (res === null) return undefined; // network trouble: don't cache
      const nt = norm(title), na = norm(artist);
      const score = (r) => {
        const rt = norm(r.trackName), ra = norm(r.artistName);
        let s = 0;
        if (rt === nt) s += 3; else if (rt.startsWith(nt) || nt.startsWith(rt)) s += 2; else if (rt.includes(nt) || nt.includes(rt)) s += 1; else return -1;
        if (ra === na) s += 3; else if (ra.includes(na) || na.includes(ra)) s += 2; else if (!na) s += 0; else s -= 1;
        if (t.duration && r.trackTimeMillis && Math.abs(r.trackTimeMillis / 1000 - t.duration) < 8) s += 1;
        if (/live|karaoke|instrumental/i.test(r.collectionName || "") && !/live|karaoke|instrumental/i.test(t.title)) s -= 1;
        return s;
      };
      const best = res.map((r) => ({ r, s: score(r) })).filter((x) => x.s >= 3).sort((a, b) => b.s - a.s)[0];
      const out = best ? {
        art: big(best.r.artworkUrl100), album: (best.r.collectionName || "").replace(/ - (Single|EP)$/, ""), single: / - Single$/.test(best.r.collectionName || ""),
        artist: best.r.artistName, genre: best.r.primaryGenreName || "", year: (best.r.releaseDate || "").slice(0, 4),
        albumId: best.r.collectionId || null, artistId: best.r.artistId || null,
        song: best.r.trackName || "", len: Math.round((best.r.trackTimeMillis || 0) / 1000), // the real song name and length (for lyrics)
      } : null;
      return out;
    })().then((v) => { inflight.delete(key); if (v !== undefined) { cache[key] = v; save(); } return v || null; }, () => { inflight.delete(key); return null; });
    inflight.set(key, p);
    return p;
  }

  const artistCache = new Map();
  // Artist page: picture, popular songs (YouTube, playable right away), albums (iTunes), similar artists
  async function artist(nameIn) {
    const name = cleanArtist(nameIn).slice(0, 80);
    if (!name) throw new Error("No artist");
    const hit = artistCache.get(norm(name)); if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.v;
    const na = norm(name);
    const [yr, albums] = await Promise.all([
      yts(name + " songs").catch(() => ({ videos: [], channels: [] })),
      itunes({ term: name, entity: "album", attribute: "artistTerm", limit: "40" }).catch(() => []),
    ]);
    const ch = (yr.channels || []).find((c) => norm(cleanArtist(c.name)) === na) || (yr.channels || [])[0];
    const mine = (v) => { const a = norm(cleanArtist(v.author?.name)); return a === na || a.includes(na) || norm(v.title).startsWith(na); };
    let vids = (yr.videos || []).filter((v) => v.seconds >= 60 && v.seconds <= 720 && mine(v));
    if (vids.length < 6) { const more = await yts(name).catch(() => ({ videos: [] })); vids = vids.concat((more.videos || []).filter((v) => v.seconds >= 60 && v.seconds <= 720 && mine(v))); }
    const seen = new Set();
    const popular = vids.filter((v) => { const k = norm(cleanTitle(v.title, v.author?.name)); if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 12)
      .map((v) => ({ source: "yt", id: v.videoId, title: v.title, author: v.author?.name || name, duration: v.seconds, thumb: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`, views: v.views || 0 }));
    const albumSeen = new Set();
    const alb = albums.filter((a) => norm(a.artistName) === na || norm(a.artistName).includes(na))
      .filter((a) => { const k = norm(a.collectionName.replace(/\(.*?\)|- (Single|EP)$/g, "")); if (albumSeen.has(k)) return false; albumSeen.add(k); return true; })
      .sort((a, b) => (b.trackCount > 3) - (a.trackCount > 3) || String(b.releaseDate).localeCompare(String(a.releaseDate)))
      .slice(0, 40).map((a) => ({ id: a.collectionId, name: a.collectionName.replace(/ - (Single|EP)$/, ""), kind: / - Single$/.test(a.collectionName) ? "Single" : / - EP$/.test(a.collectionName) ? "EP" : "Album", year: (a.releaseDate || "").slice(0, 4), art: big(a.artworkUrl100), count: a.trackCount }));
    // similar artists: other artists in a YouTube mix started from their top song
    let similar = [];
    if (popular[0]) {
      const mix = await src.recommend([popular[0]], new Set(popular.map((p) => p.id)), 30).catch(() => []);
      const m = new Map();
      for (const t of mix) { const a = cleanArtist(guessArtist(t.title, t.author)); const k = norm(a); if (!k || k === na || m.has(k)) continue; m.set(k, { name: a, thumb: t.thumb }); }
      similar = [...m.values()].slice(0, 10);
    }
    const genre = albums.find((a) => norm(a.artistName) === na)?.primaryGenreName || "";
    const v = { name: ch && norm(cleanArtist(ch.name)) === na ? cleanArtist(ch.name) : name, image: ch?.image || ch?.thumbnail || popular[0]?.thumb || "", subs: ch?.subCountLabel || "", genre, popular, albums: alb, similar };
    if (similar.length || !popular[0]) artistCache.set(norm(name), { at: Date.now(), v }); // a failed mix shouldn't stick for 6 hours
    if (artistCache.size > 500) artistCache.delete(artistCache.keys().next().value);
    return v;
  }

  // Album: its songs, with the album cover; found on YouTube when someone plays them
  async function album(id) {
    if (!/^\d{3,15}$/.test(String(id))) throw new Error("Unknown album");
    const res = await itunes({ id: String(id), entity: "song", limit: "100" });
    const a = res.find((r) => r.wrapperType === "collection");
    if (!a) throw new Error("Couldn't open that album");
    const tracks = res.filter((r) => r.wrapperType === "track").sort((x, y) => (x.discNumber - y.discNumber) || (x.trackNumber - y.trackNumber))
      .map((r) => ({ source: "pending", q: `${r.artistName} ${r.trackName}`, title: r.trackName, author: r.artistName, duration: Math.round((r.trackTimeMillis || 0) / 1000), thumb: big(r.artworkUrl100 || a.artworkUrl100) }));
    return { title: a.collectionName.replace(/ - (Single|EP)$/, ""), artist: a.artistName, year: (a.releaseDate || "").slice(0, 4), art: big(a.artworkUrl100), genre: a.primaryGenreName || "", tracks };
  }

  // Can this video play inside other sites? (YouTube says no with 401/403 on oEmbed when the uploader blocked it)
  const embedCache = new Map();
  async function embeddable(id) {
    if (embedCache.has(id)) return embedCache.get(id);
    let ok = true;
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`, { signal: ctl.signal }).finally(() => clearTimeout(tm));
      ok = r.status !== 401 && r.status !== 403;
    } catch {}
    embedCache.set(id, ok);
    return ok;
  }

  // Another upload of the same song that plays outside youtube.com (official audio, Topic channel, lyric video)
  async function alternate(t, tried) {
    const title = cleanTitle(t.title, t.author), artist = guessArtist(t.title, t.author);
    const nt = norm(title).slice(0, 18);
    const tempo = (TEMPO.exec(t.title) || [])[0];
    const qs = [`${artist} ${title} ${tempo || "audio"}`, `${artist} ${title} lyrics`, `${artist} ${title}`];
    const seen = new Set(tried);
    for (const q of qs) {
      const res = await src.ytSearch(q, 12, true).catch(() => []);
      const cands = res.filter((r) => !seen.has(r.id) && norm(r.title).includes(nt) && (!t.duration || !r.duration || Math.abs(r.duration - t.duration) < Math.max(25, t.duration * 0.12)) && (!!tempo === TEMPO.test(r.title)))
        .sort((a, b) => (/- Topic$/i.test(b.author) - /- Topic$/i.test(a.author)) || (/audio/i.test(b.title) - /audio/i.test(a.title)));
      for (const c of cands.slice(0, 4)) { seen.add(c.id); if (await embeddable(c.id)) return c; }
    }
    return null;
  }

  // newest albums & singles from a list of artists (last ~6 months), newest first
  const relCache = new Map();
  async function newReleases(names) {
    const since = Date.now() - 180 * 864e5;
    const out = [];
    const list = names.slice(0, 12);
    for (let i = 0; i < list.length; i += 4) {
      await Promise.all(list.slice(i, i + 4).map(async (name) => {
        const k = norm(name), hit = relCache.get(k);
        let albums = hit && Date.now() - hit.at < 6 * 3600e3 ? hit.v : null;
        if (!albums) {
          albums = (await itunes({ term: name, entity: "album", attribute: "artistTerm", limit: "50" }).catch(() => []))
            .filter((a) => norm(a.artistName) === k || norm(a.artistName).includes(k))
            .map((a) => ({ id: a.collectionId, name: a.collectionName.replace(/ - (Single|EP)$/, ""), kind: / - Single$/.test(a.collectionName) ? "Single" : / - EP$/.test(a.collectionName) ? "EP" : "Album", artist: a.artistName, art: big(a.artworkUrl100), date: Date.parse(a.releaseDate) || 0 }));
          relCache.set(k, { at: Date.now(), v: albums });
        }
        out.push(...albums.filter((a) => a.date >= since));
      }));
    }
    const seen = new Set();
    return out.sort((a, b) => b.date - a.date).filter((a) => { const kk = norm(a.artist + a.name); if (seen.has(kk)) return false; seen.add(kk); return true; }).slice(0, 16);
  }

  return { info, artist, album, alternate, embeddable, newReleases, cleanArtist, guessArtist };
}

// map an iTunes genre to the Discover genre shelves
function genreKey(g) {
  g = String(g || "").toLowerCase();
  if (!g) return null;
  const map = [[/hip-hop|rap|drill|trap/, "rap"], [/phonk/, "phonk"], [/r&b|soul/, "rnb"], [/electronic|dance|house|techno|edm|dubstep/, "edm"],
    [/alternative|indie/, "indie"], [/metal/, "metal"], [/rock/, "rock"], [/latin|reggaeton|urbano|mexicana/, "latin"], [/afro|african/, "afro"],
    [/k-pop|korean/, "kpop"], [/bollywood|indian|hindi|punjabi/, "desi"], [/anime|j-pop|japan/, "anime"], [/jazz/, "jazz"], [/classical|piano|instrumental/, "piano"],
    [/soundtrack|video game/, "gaming"], [/lo-fi|lofi|chill/, "lofi"], [/pop/, "hits"]];
  for (const [re, k] of map) if (re.test(g)) return k;
  return null;
}

module.exports = { createMeta, genreKey, cleanTitle, cleanArtist };
