// Drop-in for the parts of yt-search we use. yt-search scrapes the HTML results page, which
// YouTube changed (lockupViewModel + oversized headers -> "Parse Error: Header overflow");
// the JSON API below still returns plain videoRenderer/channelRenderer objects.
const API = "https://www.youtube.com/youtubei/v1/";
const CLIENT = { clientName: "WEB", clientVersion: "2.20251120.01.00", hl: "en", gl: "US" };
const HEADERS = { "content-type": "application/json", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };

async function call(endpoint, body, ms = 12000) {
  const r = await fetch(API + endpoint + "?prettyPrint=false", {
    method: "POST", headers: HEADERS, signal: AbortSignal.timeout(ms),
    body: JSON.stringify({ context: { client: CLIENT }, ...body }),
  });
  if (!r.ok) throw new Error(`YouTube HTTP ${r.status}`);
  return r.json();
}

const text = (t) => t?.simpleText ?? (t?.runs || []).map((r) => r.text).join("") ?? "";
const toSeconds = (s) => (s || "").split(":").reduce((a, p) => a * 60 + (parseInt(p, 10) || 0), 0);
const bestThumb = (t) => { const l = t?.thumbnails || []; const u = l[l.length - 1]?.url || ""; return u.startsWith("//") ? "https:" + u : u; };

function collect(node, key, out = []) {
  if (Array.isArray(node)) for (const n of node) collect(n, key, out);
  else if (node && typeof node === "object") {
    for (const k in node) k === key ? out.push(node[k]) : collect(node[k], key, out);
  }
  return out;
}

async function search(q) {
  const j = await call("search", { query: String(q) });
  const videos = collect(j, "videoRenderer").filter((v) => v.videoId).map((v) => ({
    videoId: v.videoId,
    title: text(v.title),
    author: { name: text(v.ownerText || v.longBylineText) },
    seconds: toSeconds(v.lengthText?.simpleText),
    thumbnail: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
    views: parseInt(text(v.viewCountText).replace(/\D/g, ""), 10) || 0,
  }));
  const channels = collect(j, "channelRenderer").map((c) => ({
    name: text(c.title), image: bestThumb(c.thumbnail), subCountLabel: text(c.videoCountText || c.subscriberCountText),
  }));
  return { videos, channels };
}

async function video(id) {
  const d = (await call("player", { videoId: id })).videoDetails;
  if (!d) throw new Error("No video details");
  return { videoId: id, title: d.title, author: { name: d.author }, seconds: +d.lengthSeconds || 0, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
}

// The video's captions: the uploader's own subtitles if there are any, else YouTube's auto captions
// (those time every word). Only the Android player still hands caption files to a plain request.
const ANDROID = { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, hl: "en", gl: "US" };
async function captions(id) {
  const r = await fetch(API + "player?prettyPrint=false", {
    method: "POST", signal: AbortSignal.timeout(10000),
    headers: { "content-type": "application/json", "user-agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip" },
    body: JSON.stringify({ context: { client: ANDROID }, videoId: id }),
  });
  const list = (await r.json()).captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  const en = (c) => /^en/.test(c.languageCode);
  const pick = list.find((c) => c.kind !== "asr" && en(c)) || list.find((c) => c.kind !== "asr") || list.find((c) => c.kind === "asr");
  if (!pick) return null;
  const u = new URL(pick.baseUrl); u.searchParams.set("fmt", "json3");
  const j = await (await fetch(u, { signal: AbortSignal.timeout(10000) })).json();
  return parseCaptions(j, pick.kind === "asr" ? "asr" : "manual");
}

const NOISE = /^\[.*\]$|^♪+$/;
/** json3 -> { kind, lines: [{ t, text }], words: [{ t, w }] } (seconds) */
function parseCaptions(j, kind) {
  const lines = [], words = [];
  for (const e of j.events || []) {
    if (!e.segs) continue;
    const start = (e.tStartMs || 0) / 1000, dur = (e.dDurationMs || 0) / 1000;
    const text = e.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
    if (!text || NOISE.test(text)) continue;
    lines.push({ t: start, text: text.replace(/^♪\s*|\s*♪$/g, "") });
    if (kind === "asr") { // every seg is a word with its own offset
      for (const s of e.segs) { const w = (s.utf8 || "").trim(); if (w && !NOISE.test(w)) words.push({ t: start + (s.tOffsetMs || 0) / 1000, w }); }
    } else { // a subtitle line: spread its words over the time it's on screen
      const ws = text.split(" ");
      ws.forEach((w, i) => words.push({ t: start + (dur * 0.8 * i) / ws.length, w }));
    }
  }
  return { kind, lines, words };
}

// Same call shape as yt-search: yts("query") or yts({ videoId })
module.exports = (q) => (q && typeof q === "object" && q.videoId ? video(q.videoId) : search(q));
module.exports.captions = captions;
module.exports._internal = { toSeconds, text, parseCaptions };
