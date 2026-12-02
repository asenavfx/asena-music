"use strict";
/* Asena Music · lyrics
   lyricTime = (songTime - offset) * rate
   rate < 1 for slowed versions, > 1 for sped up. Worked out from the original song's length vs this upload's
   length when the title says slowed/sped up, or set by hand: tap the line you hear, twice, and it's locked in. */

let LY = { key: null, lines: [], plain: null, dur: 0, meta: null, idx: -2, calib: null };
const lyKey = (t) => t ? (t.source === "sc" ? "sc:" + t.url : "yt:" + t.id) : "";

async function loadLyrics(t) {
  const key = lyKey(t) + ":" + t.source;
  if (LY.key === key) return;
  LY = { key, lines: [], plain: null, dur: 0, meta: null, idx: -2, calib: null };
  $("lyrics").className = "lyrics";
  $("lyrics").innerHTML = '<div class="skel"></div>'.repeat(5);
  $("stageLyric").innerHTML = "";
  renderLyTools();
  if (t.source === "pending") return;
  let data = null;
  try { data = await (await authed(`/api/lyrics?title=${encodeURIComponent(t.title)}&artist=${encodeURIComponent(t.author || "")}&duration=${t.duration || 0}${t.source === "yt" ? "&id=" + encodeURIComponent(t.id) : ""}`)).json(); } catch {}
  if (LY.key !== key) return;
  if (!data || data.none) {
    $("lyrics").innerHTML = `<div class="empty-note"><b>No lyrics found</b>Instrumental, or not in the lyrics library yet.</div>`;
    renderLyTools(); return;
  }
  LY.meta = data; LY.dur = data.duration || 0;
  if (data.synced) {
    LY.lines = data.synced.split("\n").map((l) => { const m = l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/); return m ? { t: +m[1] * 60 + +m[2], text: m[3].trim() } : null; })
      .filter(Boolean).map((l) => ({ ...l, text: l.text || "♪" }));
    $("lyrics").innerHTML = LY.lines.map((l, i) => `<div class="ly" data-li="${i}"><span class="w">${esc(l.text)}</span></div>`).join("") +
      `<div class="ly-src">${data.artist ? `${esc(data.artist)}, ${esc(data.title)} · ` : ""}${esc(data.via || "lrclib.net")}</div>`;
  } else {
    // only unsynced lyrics: spread the lines over the song (longer lines get more time), so they still move along
    // and Tap to sync can fine-tune them like any synced lyrics
    const dur = data.songLen || data.duration || t.duration || 200, raw = String(data.plain || "").split("\n").map((x) => x.trim());
    const weight = raw.map((x) => (x ? Math.max(8, x.length) : 4)), sum = weight.reduce((a, b) => a + b, 0) || 1;
    let at = dur * 0.06;
    LY.lines = raw.map((x, i) => { const l = { t: at, text: x || "♪" }; at += (dur * 0.88) * weight[i] / sum; return l; }).filter((l, i) => raw[i]);
    LY.estimated = true;
    $("lyrics").innerHTML = LY.lines.map((l, i) => `<div class="ly" data-li="${i}"><span class="w">${esc(l.text)}</span></div>`).join("") +
      `<div class="ly-src">${esc(data.artist)}, ${esc(data.title)} · timing estimated · lrclib.net</div>`;
  }
  renderLyTools();
}

/* ---------- timing ---------- */
// v2: lyrics timed to this video. Syncs saved against the old timing would push them off again, so they're kept apart.
function localSyncKey() { return "am-ly:" + lyKey(S?.current) + (LY.meta?.aligned ? ":v2" : ""); }
function autoSync() {
  const t = S?.current, vid = t?.duration || active?.dur() || 0;
  const tempoWord = LY.meta?.tempoHint || /slowed|sped\s*up|speed\s*up|nightcore|daycore|reverb/i.test(t?.title || "");
  if (LY.meta?.aligned) return { offset: 0, rate: 1, why: "timed to this video" }; // already matched to this upload's own words
  if (!LY.dur || !vid) return { offset: 0, rate: 1, why: "" };
  const ratio = LY.dur / vid;
  if (tempoWord) {
    const fast = /sped|speed|nightcore/i.test(t.title);
    // real edits run at ~70-95% (slowed) or ~105-140% (sped up). Outside that the upload is padded or looped,
    // so use the usual speed for that kind of edit and let Tap to sync fine-tune it.
    if (!fast && ratio >= 0.68 && ratio <= 0.97) return { offset: 0, rate: ratio, why: "slowed" };
    if (fast && ratio >= 1.04 && ratio <= 1.45) return { offset: 0, rate: ratio, why: "sped up" };
    return { offset: 0, rate: fast ? 1.25 : 0.85, why: fast ? "sped up, estimated" : "slowed, estimated" };
  }
  // a re-upload that's a few percent off in length is almost always pitched/sped; music videos with intros aren't
  if (!/official (music )?video|music video|\bm\/?v\b|live/i.test(t.title) && Math.abs(ratio - 1) > 0.05 && Math.abs(ratio - 1) < 0.3)
    return { offset: 0, rate: ratio, why: ratio < 1 ? "looks slowed" : "looks sped up" };
  return { offset: 0, rate: 1, why: "" };
}
function syncParams() {
  if (S?.lyricSync && (!LY.meta?.aligned || S.lyricSync.v === 2)) return { ...S.lyricSync, src: "room" };
  const local = store.json(localSyncKey(), null);
  if (local) return { ...local, src: "you" };
  return { ...autoSync(), src: "auto" };
}
function saveSync(offset, rate) {
  offset = Math.round(offset * 100) / 100; rate = Math.round(rate * 1000) / 1000;
  if (can()) send({ type: "lyricSync", offset, rate, ...(LY.meta?.aligned ? { v: 2 } : {}) });
  else store.set(localSyncKey(), JSON.stringify({ offset, rate }));
  LY.idx = -2; renderLyTools();
}
function resetSync() {
  if (can()) send({ type: "lyricSync", reset: true });
  try { localStorage.removeItem(localSyncKey()); } catch {}
  LY.idx = -2; renderLyTools();
}

function renderLyTools() {
  const el = $("lyTools");
  if (!LY.lines.length) { el.innerHTML = ""; return; }
  const p = syncParams();
  const speed = Math.abs(p.rate - 1) < 0.005 ? "normal speed" : Math.round(p.rate * 100) + "% speed";
  const t = S?.current, vid = t?.duration || active?.dur() || 0;
  const mv = p.src === "auto" && !p.why && /official (music )?video|music video|\bm\/?v\b/i.test(t?.title || "") && LY.dur && vid - LY.dur > 4;
  const label = p.src === "room" ? `Timing set by ${esc(p.by || "the host")}` : p.src === "you" ? "Your timing" : p.why ? `Auto: ${p.why}` : mv ? "Music video with an intro: timing may be early, use Tap to sync" : "Auto timing";
  el.className = "lyrics-tools" + (LY.calib ? " calibrating" : "");
  el.innerHTML = LY.calib
    ? `<span><b>Tap the line you hear right now.</b> ${LY.calib.first ? "Now tap one more line later in the song to lock the speed." : ""}</span><span class="gap"></span><button class="btn sm ghost" data-ly="done">Done</button>`
    : `<span>${label} · ${speed}${p.offset ? ` · ${p.offset > 0 ? "+" : ""}${p.offset.toFixed(1)}s` : ""}</span><span class="gap"></span>
       <button class="btn sm ghost" data-ly="early" title="Lyrics show earlier">−0.5s</button>
       <button class="btn sm ghost" data-ly="late" title="Lyrics show later">+0.5s</button>
       <button class="btn sm" data-ly="tap" title="Fix timing by tapping lines">Tap to sync</button>
       ${p.src !== "auto" ? `<button class="btn sm ghost" data-ly="reset">Reset</button>` : ""}`;
}
$("lyTools").onclick = (e) => {
  const b = e.target.closest("[data-ly]"); if (!b) return;
  const p = syncParams();
  switch (b.dataset.ly) {
    case "early": saveSync(p.offset - 0.5, p.rate); break;
    case "late": saveSync(p.offset + 0.5, p.rate); break;
    case "tap": LY.calib = { first: null }; renderLyTools(); toast("Tap the line being sung"); break;
    case "done": LY.calib = null; renderLyTools(); break;
    case "reset": resetSync(); break;
  }
};
$("lyrics").addEventListener("click", (e) => {
  const l = e.target.closest("[data-li]"); if (!l || !LY.lines.length) return;
  const line = LY.lines[+l.dataset.li], pos = playerPos(), p = syncParams();
  if (LY.calib) {
    if (!LY.calib.first) {
      // one tap: shift so this line starts now
      LY.calib.first = { pos, t: line.t };
      saveSync(pos - line.t / p.rate, p.rate);
      LY.calib = { first: { pos, t: line.t } }; renderLyTools();
    } else {
      // second tap: speed from the two points
      const a = LY.calib.first, dp = pos - a.pos, dt = line.t - a.t;
      if (dp > 2 && dt > 0) {
        const rate = Math.max(0.5, Math.min(2, dt / dp));
        saveSync(a.pos - a.t / rate, rate);
        toast(Math.abs(rate - 1) > 0.02 ? `Locked in: this version runs at ${Math.round(rate * 100)}% speed` : "Locked in");
      }
      LY.calib = null; renderLyTools();
    }
    return;
  }
  if (can()) send({ type: "seek", to: line.t / p.rate + p.offset }); // click a line to jump there
});

/* ---------- each tick ---------- */
function lyricsTick(pos) {
  if (!LY.lines.length) return;
  const p = syncParams();
  const lt = (pos - p.offset) * p.rate;
  let i = -1;
  for (let k = 0; k < LY.lines.length; k++) { if (LY.lines[k].t <= lt + 0.1) i = k; else break; }
  // is the singer still on this line, or is it a pause / instrumental before the next one?
  // a sung line lasts roughly 0.42s per word + 0.8s; a gap well past that is a break
  const cur = LY.lines[i], nx = LY.lines[i + 1];
  let pause = false;
  if (cur) {
    const words = cur.text === "♪" ? 0 : cur.text.split(/\s+/).length;
    const gap = (nx ? nx.t : cur.t + 6) - cur.t;
    const sung = Math.min(gap, words ? words * 0.42 + 0.8 : 0);
    pause = gap - sung > 3 && lt > cur.t + sung + 0.4;
  } else pause = LY.lines.length > 0 && lt > -1; // intro before the first line
  const state = i + (pause ? "p" : "");
  if (state === LY.idx) return;
  LY.idx = state;
  const els = $("lyrics").children;
  for (let k = 0; k < LY.lines.length; k++) {
    const el = els[k];
    el.classList.toggle("now", k === i && !pause); el.classList.toggle("past", k < i || (k === i && pause));
    el.classList.toggle("clickable", can() || !!LY.calib);
  }
  if (cur && !pause) {
    $("stageLyric").innerHTML = `<div class="now">${esc(cur.text)}</div>${nx ? `<div class="nx">${esc(nx.text)}</div>` : ""}`;
    scrollLyric(false);
  } else if (nx) {
    // break: show where we are, and what's coming
    $("stageLyric").innerHTML = `<div class="now dots" aria-label="Instrumental"><i></i><i></i><i></i></div><div class="nx">${esc(nx.text)}</div>`;
  } else $("stageLyric").innerHTML = "";
}
function scrollLyric(instant) {
  const el = $("lyrics").querySelector(".ly.now"); if (!el) return;
  const pane = el.closest(".pane"); if (!pane.classList.contains("on")) return;
  pane.scrollTo({ top: el.offsetTop - pane.clientHeight / 3, behavior: instant ? "auto" : "smooth" });
}
