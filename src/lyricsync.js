// Times lyrics to the actual video, using its captions (YouTube's auto captions time every word).
// The lyric words are matched to the caption words in order (longest common subsequence with fuzzy word
// matching), so a fast rap verse gets each line's real start instead of an even spread.
"use strict";

const norm = (w) => String(w).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
const tokens = (s) => String(s).split(/\s+/).map(norm).filter(Boolean);

function close(a, b) {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  // one typo / ASR slip ("gonna" vs "gona", "talkin" vs "talking")
  if (Math.abs(a.length - b.length) > 1) return a.startsWith(b) || b.startsWith(a) ? Math.min(a.length, b.length) >= 5 : false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** pairs [lyricWordIndex, captionWordIndex] matched in order */
function lcs(L, C) {
  const n = L.length, m = C.length;
  if (!n || !m || n * m > 6e6) return [];
  const dp = new Uint16Array((n + 1) * (m + 1)), W = m + 1;
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i * W + j] = close(L[i], C[j]) ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
  }
  const out = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (close(L[i], C[j]) && dp[i * W + j] === dp[(i + 1) * W + j + 1] + 1) { out.push([i, j]); i++; j++; }
    else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) i++; else j++;
  }
  return out;
}

/**
 * When does each lyric line start in this video?
 * lines: array of strings. words: [{ t, w }] from the captions.
 * Returns an array of seconds (one per line), or null when too little of it could be matched.
 */
function alignLines(lines, words) {
  const L = [], owner = [];
  lines.forEach((text, li) => { for (const w of tokens(text)) { L.push(w); owner.push(li); } });
  const C = words.map((x) => norm(x.w));
  const pairs = lcs(L, C);
  // a line is anchored when enough of its own words were heard
  const per = lines.map(() => []);
  for (const [i, j] of pairs) per[owner[i]].push({ i, t: words[j].t });
  const firstWord = []; { let k = 0; lines.forEach((text, li) => { firstWord[li] = k; k += tokens(text).length; }); }
  let anchors = [];
  per.forEach((hits, li) => {
    const n = tokens(lines[li]).length;
    if (!n || hits.length < Math.min(2, n) || hits.length / n < 0.34) return;
    // start of the line = its first heard word, minus a little for any words before it
    const h = hits[0];
    anchors.push({ li, t: Math.max(0, h.t - (h.i - firstWord[li]) * 0.25), w: firstWord[li] });
  });
  // keep only anchors that move forward in time (drop stray matches on a repeated chorus word)
  anchors = increasing(anchors);
  const sung = lines.filter((x) => tokens(x).length).length;
  if (anchors.length < 4 || anchors.length < sung * 0.4) return null;
  // fill the gaps by word position between anchors
  const span = anchors[anchors.length - 1], first = anchors[0];
  const spw = span.w > first.w ? (span.t - first.t) / (span.w - first.w) : 0.35; // seconds per word overall
  const at = new Array(lines.length);
  for (const a of anchors) at[a.li] = a.t;
  for (let li = 0; li < lines.length; li++) {
    if (at[li] != null) continue;
    const w = firstWord[li];
    const prev = [...anchors].reverse().find((a) => a.li < li), next = anchors.find((a) => a.li > li);
    if (prev && next) at[li] = prev.t + (next.t - prev.t) * (w - prev.w) / Math.max(1, next.w - prev.w);
    else if (prev) at[li] = prev.t + (w - prev.w) * spw;
    else at[li] = Math.max(0, next.t - (next.w - w) * spw);
  }
  return at.map((t) => Math.round(t * 100) / 100);
}

/** longest run of anchors with increasing time (patience-sorting LIS) */
function increasing(a) {
  const tails = [], prev = new Array(a.length);
  a.forEach((x, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (a[tails[mid]].t < x.t) lo = mid + 1; else hi = mid; }
    prev[i] = lo ? tails[lo - 1] : -1; tails[lo] = i;
  });
  const out = []; for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.unshift(a[i]);
  return out;
}

/**
 * Lyrics already timed to the original song (lrclib): find this video's offset and speed from the matched
 * lines, and move every line. Returns new times or null if the fit isn't solid.
 */
function fitSynced(syncedTimes, lines, words) {
  const aligned = alignLines(lines, words);
  if (!aligned) return null;
  let pts = syncedTimes.map((x, i) => [x, aligned[i]]);
  let fit = null;
  for (let round = 0; round < 3; round++) {
    const n = pts.length; if (n < 5) return null;
    const mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
    const sxx = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0), sxy = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
    const b = sxx ? sxy / sxx : 1, a = my - b * mx;
    fit = { a, b };
    pts = pts.filter((p) => Math.abs(a + b * p[0] - p[1]) < 1.5);
  }
  if (!fit || pts.length < Math.max(5, lines.length * 0.3) || fit.b < 0.6 || fit.b > 1.6) return null;
  return syncedTimes.map((x) => Math.max(0, Math.round((fit.a + fit.b * x) * 100) / 100));
}

const lrc = (times, lines) => times.map((t, i) => `[${String(Math.floor(t / 60)).padStart(2, "0")}:${(t % 60).toFixed(2).padStart(5, "0")}] ${lines[i]}`).join("\n");

module.exports = { alignLines, fitSynced, lrc, _internal: { close, lcs, increasing } };
