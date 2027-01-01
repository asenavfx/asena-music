"use strict";
/* Asena Music · views */

/* ================= navigation ================= */
let view = "listen";
function go(name) {
  if (name === "chat") { // phones: chat is its own screen
    document.body.classList.add("m-chat"); unread = 0; updateUnread();
    $$(".mobile-tabs .nav-btn").forEach((b) => b.setAttribute("aria-current", b.dataset.go === "chat" ? "page" : "false"));
    setTimeout(() => ($("chatLog").scrollTop = $("chatLog").scrollHeight), 30);
    return;
  }
  document.body.classList.remove("m-chat");
  view = name;
  $$(".view").forEach((v) => v.classList.toggle("on", v.dataset.view === name));
  $$("[data-go]").forEach((b) => b.classList.contains("nav-btn") && b.setAttribute("aria-current", b.dataset.go === name ? "page" : "false"));
  if (name === "discover") loadDiscover();
  if (name === "library") renderLibrary();
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) { e.preventDefault(); go(b.dataset.go); } });

let sideTab = "queue";
function setSideTab(name) {
  sideTab = name;
  $$("#sideTabs .tab").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === name));
  $$(".q-panel .pane").forEach((p) => p.classList.toggle("on", p.dataset.pane === name));
}
$("sideTabs").onclick = (e) => { const b = e.target.closest("[data-tab]"); if (b) setSideTab(b.dataset.tab); };
function setLyr(show) { document.body.classList.toggle("no-lyr", !show); store.set("am-lyr", show ? "1" : "0"); $("lyricsBtn").classList.toggle("on", show); if (show) setTimeout(() => scrollLyric(true), 50); }
$("lyricsBtn").onclick = () => { go("listen"); setLyr(document.body.classList.contains("no-lyr")); };
$("lyrHide").onclick = () => setLyr(false);
setLyr(store.get("am-lyr", "1") === "1");
$("chatToggle").onclick = () => {
  if (innerWidth <= 900) return go(document.body.classList.contains("m-chat") ? view : "chat");
  document.body.classList.toggle("chat-closed"); store.set("am-chat", document.body.classList.contains("chat-closed") ? "0" : "1");
  if (!document.body.classList.contains("chat-closed")) { unread = 0; updateUnread(); }
};
$("chatClose").onclick = () => $("chatToggle").click();
if (store.get("am-chat", "1") === "0") document.body.classList.add("chat-closed");

/* ================= listen ================= */
let lastKey = null;
function renderListen() {
  const t = S.current;
  $("roomName").textContent = S.settings.roomName; $("tagline").textContent = S.settings.tagline || "";
  $("screenEmpty").hidden = !!t || S.loading;
  $("screenLoading").hidden = !S.loading;
  $("emptyHint").textContent = can() ? "Find a song in Discover, or paste a link there." : "Waiting for the host to put something on.";
  $("npTitle").textContent = t ? t.title : S.loading ? "Finding the song…" : "Nothing playing";
  $("npSub").innerHTML = t ? `${srcTag(t)}<span>${artistLink(t, artistOf(t) || t.author)}${t.album ? ` · ${t.albumId ? `<a href="#" class="artist-link" data-album="${t.albumId}">${esc(t.album)}</a>` : esc(t.album)}` : ""}${t.year ? " · " + esc(t.year) : ""}${t.addedBy ? ` · added by ${esc(t.addedBy)}` : ""}</span>` : `<span>${S.queue.length ? S.queue.length + " songs waiting" : "Queue is empty"}</span>`;
  $("npGenre").textContent = t?.genre || ""; $("npGenre").hidden = !t?.genre;
  $("barTitle").textContent = t ? t.title : "Nothing playing";
  $("barSub").innerHTML = t ? artistLink(t, artistOf(t) || t.author) : esc(S.settings.roomName);
  const liked = S.likes.mine || S.likes.saved;
  $("likeBtn").classList.toggle("on", !!S.likes.mine); $("likeBtn").style.visibility = t ? "" : "hidden";
  $("likeBtn").title = liked ? `Liked${S.likes.count > 1 ? ` by ${S.likes.count}` : ""} · saved to Liked songs` : "Like (saves to Liked songs)";
  setIcon($("playIcon"), S.playing ? "pause" : "play");
  $("playBtn").setAttribute("aria-label", S.playing ? "Pause" : "Play");
  $("repeatBtn").classList.toggle("on", S.settings.repeat !== "off");
  $("repeatTag").textContent = S.settings.repeat === "one" ? "1" : "";
  $("seek").classList.toggle("can", can());
  $("voteBtn").hidden = !S.settings.voteSkip || !t || can(); // the host and DJs just press skip
  $("voteBtn").classList.toggle("on", S.votes.mine);
  $("voteCount").textContent = `${S.votes.count}/${S.votes.need}`;
  document.title = t ? `${S.playing ? "▶" : "❚❚"} ${t.title} · ${S.settings.roomName}` : S.settings.roomName;

  const key = t ? t.uid + ":" + t.source + ":" + (t.thumb || "") + (t.art || "") : null;
  if (key !== lastKey) {
    const same = lastKey && t && lastKey.startsWith(t.uid + ":");
    lastKey = key;
    const art = thumbOf(t);
    $("barArt").src = art;
    if (t) {
      const hi = t.art ? t.art : t.source === "yt" && !/spotifycdn|scdn|mzstatic/.test(t.thumb || "") ? `https://i.ytimg.com/vi/${t.id}/maxresdefault.jpg` : art;
      const square = /spotifycdn|scdn|sndcdn|mzstatic/.test(art);
      document.documentElement.style.setProperty("--art-ratio", square ? "1/1" : "16/9");
      const img = $("posterArt");
      img.onerror = () => { img.onerror = null; img.src = art; };
      img.src = hi; $("posterBlur").src = art;
      if (!same) { img.classList.remove("swap"); void img.offsetWidth; img.classList.add("swap"); }
      songColor(art); if (!same) { loadLyrics(t); } mediaSession(t);
    } else {
      $("lyrics").innerHTML = `<div class="empty-note"><b>Lyrics</b>They show up here when a song plays.</div>`; $("lyTools").innerHTML = ""; $("stageLyric").innerHTML = "";
      LY = { key: null, lines: [], idx: -2 };
    }
  }
  if (S.lyricSync !== renderListen._ls) { renderListen._ls = S.lyricSync; LY.idx = -2; renderLyTools(); }

  // queue
  const q = S.queue;
  $("qCount").textContent = q.length ? q.length : "";
  $("queueInfo").textContent = q.length ? `${q.length} song${q.length > 1 ? "s" : ""} · ${fmt(q.reduce((a, x) => a + (x.duration || 0), 0))}` : "";
  $("queueEmpty").hidden = q.length > 0;
  keyed($("queueList"), q.slice(0, 300), (x) => x.uid, (x, i) => {
    const acts = can() ? `<button class="ib sm" data-qa="playNow" data-u="${x.uid}" title="Play now" aria-label="Play now">${icon("play")}</button>${i > 0 ? `<button class="ib sm" data-qa="playNext" data-u="${x.uid}" title="Play next" aria-label="Play next">${icon("next2")}</button>` : ""}<button class="ib sm" data-qa="remove" data-u="${x.uid}" title="Remove" aria-label="Remove">${icon("x")}</button>` : "";
    const shown = { ...x, extra: [x.source === "pending" ? "finding" : "", x.addedBy || "", txLabel(x)].filter(Boolean).join(" · ") };
    return trackRow(shown, i, (can() ? `<button class="ib sm" data-tx="${x.uid}" title="Transition: where it starts, ends and fades" aria-label="Transition">${icon("radio")}</button>` : "") + (acts || " "));
  }, { attrs: () => ({ draggable: can() ? "true" : null }) });

  // history
  $("historyEmpty").hidden = S.history.length > 0;
  keyed($("historyList"), S.history, (x) => x.uid + (x.playedAt || ""), (x) => trackRow(x, null));

  // requests
  const r = S.requests;
  $("reqTab").hidden = !(can() || S.settings.requests);
  $("reqBadge").hidden = !(can() && r.length); $("reqBadge").textContent = r.length;
  $("reqDot").hidden = !(can() && r.length); $("reqDot").textContent = r.length;
  $("reqInfo").textContent = can() ? "From listeners. Add the ones you like." : "Waiting for the host or a DJ";
  $("reqEmpty").hidden = r.length > 0;
  $("reqEmptyText").textContent = can() ? "Listeners can ask for songs; they show up here." : "Find a song in Discover and press the hand to request it.";
  keyed($("reqList"), r, (x) => x.uid, (x) => trackRow({ ...x.track, extra: `${x.by} asked` }, null,
    can() ? `<button class="btn sm primary" data-rq="approve" data-u="${x.uid}">${icon("plus")}Add</button><button class="ib sm" data-rq="approveNext" data-u="${x.uid}" title="Play next" aria-label="Play next">${icon("next2")}</button><button class="ib sm" data-rq="reject" data-u="${x.uid}" title="Decline" aria-label="Decline">${icon("x")}</button>` : `<span class="tag wait">waiting</span>`));
}
$("queueList").addEventListener("click", (e) => {
  const x = e.target.closest("[data-tx]"); if (x) { const t = S.queue.find((q) => q.uid === x.dataset.tx); if (t) openPoints(t); return; }
  const b = e.target.closest("[data-qa]"); if (b) send({ type: b.dataset.qa, uid: b.dataset.u });
});
// how a song hands over to the next one, in words: "0:30–2:45 · fades 6 s"
function txLabel(t) {
  const f = t.fade != null ? t.fade : S.settings.fx?.xfade || 0, parts = [];
  if (t.start || t.end) parts.push(`${fmt(t.start || 0)}–${t.end ? fmt(t.end) : "end"}`);
  if (f) parts.push(`fades ${f} s`);
  if (t.pair) parts.push("⇄ " + t.pair);
  return parts.join(" · ");
}
// edit a song's transition: start point, end point, how long it fades into the next song
function openPoints(t) {
  const sec = (v) => { v = String(v || "").trim(); if (!v) return ""; const m = v.split(":").map(Number); return m.length > 1 ? m[0] * 60 + (m[1] || 0) : +v; };
  const ov = document.createElement("div"); ov.className = "overlay";
  ov.innerHTML = `<form class="modal" style="max-width:440px"><h2 style="font-size:1.3rem">Transition</h2><p class="muted" style="margin:0;font-size:.84rem">${esc(t.title)}</p>
    <div class="look-grid">
      <label>Start at (m:ss)<input class="input" name="start" placeholder="0:00" value="${t.start ? fmt(t.start) : ""}"></label>
      <label>End at (m:ss)<input class="input" name="end" placeholder="${t.duration ? fmt(t.duration) : "the end"}" value="${t.end ? fmt(t.end) : ""}"></label>
      <label style="grid-column:1/-1">Fade into the next song (seconds)<input class="input" name="fade" type="number" min="0" max="20" placeholder="room default (${S.settings.fx?.xfade || 0} s)" value="${t.fade != null ? t.fade : ""}"></label>
    </div>
    <p class="muted" style="margin:0;font-size:.78rem">At the end point the next song starts fading in while this one fades out. Leave a box empty for the normal start, the real end, or the room's crossfade.</p>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn ghost" data-x>Cancel</button><button class="btn primary">Save</button></div></form>`;
  ov.onclick = (e) => { if (e.target === ov || e.target.closest("[data-x]")) ov.remove(); };
  ov.querySelector("form").onsubmit = (e) => {
    e.preventDefault(); const f = e.target;
    send({ type: "points", uid: t.uid, start: sec(f.start.value), end: sec(f.end.value), fade: f.fade.value === "" ? "" : +f.fade.value });
    ov.remove(); toast("Transition saved");
  };
  document.body.appendChild(ov);
}
$("reqList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rq]"); if (!b) return;
  const a = b.dataset.rq;
  send({ type: a === "reject" ? "reject" : "approve", uid: b.dataset.u, mode: a === "approveNext" ? "next" : undefined });
});
// drag to reorder (host/DJ)
let dragUid = null;
$("queueList").addEventListener("dragstart", (e) => { const r = e.target.closest(".row"); if (!r) return; dragUid = r.dataset.key; r.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
$("queueList").addEventListener("dragend", () => { $$(".dragging,.drop").forEach((x) => x.classList.remove("dragging", "drop")); dragUid = null; });
$("queueList").addEventListener("dragover", (e) => { if (!dragUid) return; e.preventDefault(); $$("#queueList .drop").forEach((x) => x.classList.remove("drop")); const r = e.target.closest(".row"); if (r && r.dataset.key !== dragUid) r.classList.add("drop"); });
$("queueList").addEventListener("drop", (e) => {
  e.preventDefault(); if (!dragUid) return;
  const r = e.target.closest(".row"), keys = S.queue.map((t) => t.uid).filter((k) => k !== dragUid);
  let to = r ? keys.indexOf(r.dataset.key) : keys.length; if (to < 0) to = keys.length;
  send({ type: "move", uid: dragUid, to });
});
$("clearBtn").onclick = async () => S.queue.length && (await askConfirm("Clear the whole queue?", `${S.queue.length} song${S.queue.length > 1 ? "s" : ""} will be removed.`, "Clear")) && send({ type: "clear" });
$("clearQueueBtn2").onclick = $("clearBtn").onclick;
$("saveQueueBtn").onclick = async () => {
  const list = [S.current, ...S.queue].filter(Boolean); if (!list.length) return toast("Nothing to save yet");
  const n = await ask("Save queue as a playlist", new Date().toLocaleDateString([], { month: "short", day: "numeric" }) + " session", "Save");
  if (n) send({ type: "plCreate", name: n, tracks: list });
};
$("npMore").setAttribute("data-pop-anchor", "");
$("npMore").onclick = (e) => S?.current && trackMenu(e.currentTarget, S.current);
$("likeBtn").onclick = () => { send({ type: "like" }); if (!S.likes.mine) floatEmoji("❤️"); };
$("voteBtn").onclick = () => send({ type: "voteskip" });
const guard = (fn) => () => { if (!can()) return toast("Only the host or a DJ controls the music"); fn(); };
$("playBtn").onclick = guard(() => send({ type: S.playing ? "pause" : "play" }));
$("nextBtn").onclick = guard(() => send({ type: "skip" }));
$("prevBtn").onclick = guard(() => send({ type: "prev" }));
$("shuffleBtn").onclick = guard(() => send({ type: "shuffle" }));
$("repeatBtn").onclick = guard(() => { const o = ["off", "all", "one"], nx = o[(o.indexOf(S.settings.repeat) + 1) % 3]; send({ type: "repeat", mode: nx }); toast({ off: "Repeat off", all: "Repeating the queue", one: "Repeating this song" }[nx]); });

/* ================= discover ================= */
let source = "yt", disco = { loaded: false, trend: "youtube", trending: null };
$("sourceSeg").onclick = (e) => {
  const b = e.target.closest("[data-src]"); if (!b) return;
  source = b.dataset.src; $$("#sourceSeg button").forEach((x) => x.classList.toggle("on", x === b));
  const q = $("q").value.trim();
  if (q && !/^https?:|spotify:/.test(q)) return $("searchForm").requestSubmit();
  // empty search box: show something from that source right away
  if (!q) { if (source === "yt") return discoverHome(); runSearch(source === "sc" ? "trending" : source === "ia" ? "electronic" : "new music this week", source, { label: source === "sc" ? "Popular on SoundCloud" : source === "ia" ? "Free to save (Creative Commons)" : "New on YouTube" }); }
};
// pages inside Discover (search, artist, album, genre) with a Back button
const dStack = [];
function showSearch(label, page) {
  if (page && !page.replay) { if ($("searchOut").hidden) dStack.length = 0; dStack.push(page); }
  $("discoverHome").hidden = true; $("searchOut").hidden = false; $("searchLabel").textContent = label;
  $("artistTop").innerHTML = ""; $("artistMore").innerHTML = ""; $("collection").innerHTML = "";
  $("main").scrollTo?.({ top: 0 });
}
function discoverHome() { dStack.length = 0; $("discoverHome").hidden = false; $("searchOut").hidden = true; $$("#genres .genre").forEach((g) => g.classList.remove("on")); }
$("searchBack").onclick = () => {
  dStack.pop();
  const prev = dStack[dStack.length - 1];
  if (!prev) { $("q").value = ""; return discoverHome(); }
  prev({ replay: true });
};
const skel = (n) => '<div class="skel"></div>'.repeat(n);
$("searchForm").onsubmit = (e) => { e.preventDefault(); const q = $("q").value.trim(); if (q) runSearch(q, source); };
async function runSearch(q, src, opt = {}) {
  showSearch(opt.label || (/^https?:|spotify:/.test(q) ? "From your link" : `Results for "${q}"${src === "ytall" ? " · all of YouTube" : ""}`), opt.replay ? opt : (o = {}) => runSearch(q, src, { ...o, label: opt.label }));
  $("results").innerHTML = skel(6);
  let data;
  try { data = await (await authed(`/api/search?q=${encodeURIComponent(q)}&source=${src === "ytall" ? "yt&all=1" : src}`)).json(); } catch { data = { error: "Couldn't reach the server" }; }
  if (data.error) { $("results").innerHTML = `<div class="empty-note"><b>Hmm</b>${esc(data.error)}</div>`; return; }
  const tracks = data.tracks || [];
  showTracks(tracks, data.kind === "collection" ? { title: data.title, kind: /spotify.*album/.test(q) ? "Spotify album" : /spotify/.test(q) ? "Spotify playlist" : /[?&]list=RD/.test(q) ? "YouTube Mix" : "YouTube playlist" } : null);
  // searched an artist's name? put a link to their page on top
  if (data.kind !== "collection" && !/^https?:|spotify:/.test(q) && tracks.length) {
    const nq = q.toLowerCase().replace(/\s+/g, "");
    const hit = tracks.slice(0, 6).map(artistOf).find((a) => a && a.toLowerCase().replace(/\s+/g, "") === nq);
    if (hit) $("artistTop").innerHTML = `<button class="artist-pill" data-artist="${esc(hit)}"><img src="${esc(thumbOf(tracks.find((t) => artistOf(t) === hit)))}" alt=""><span><small>Artist</small><b>${esc(hit)}</b></span>${icon("next")}</button>`;
  }
}
// AI mix: a sentence in, 15 songs out (picked on the relay, found on YouTube here)
$("aiForm").onsubmit = (e) => { e.preventDefault(); const q = $("aiQ").value.trim(); if (q) aiMix(q); };
async function aiMix(q, opt = {}) {
  showSearch(`AI mix: "${q}"`, opt.replay ? opt : (o = {}) => aiMix(q, o));
  $("results").innerHTML = skel(6);
  let data;
  try { data = await (await authed(`/api/ai-mix?q=${encodeURIComponent(q)}`)).json(); } catch { data = { error: "Couldn't reach the server" }; }
  if (data.error) { $("results").innerHTML = `<div class="empty-note"><b>Hmm</b>${esc(data.error)}</div>`; return; }
  showTracks(data.tracks || [], { title: q, kind: "AI mix" });
}
$("q").addEventListener("paste", () => setTimeout(() => { if (/^(https?:|spotify:)/.test($("q").value.trim())) $("searchForm").requestSubmit(); }, 0));
let shown = [];
function showTracks(tracks, coll) {
  shown = tracks;
  $("collection").innerHTML = coll ? collectionCard(coll.title, coll.kind, tracks, coll.cover) : "";
  $("results").innerHTML = tracks.length ? tracks.map((t, i) => `<div class="row enter" style="animation-delay:${Math.min(i, 12) * 25}ms">${trackRow(t, coll ? i : null)}</div>`).join("") : `<div class="empty-note"><b>Nothing found</b>Try other words, or switch to All YouTube.</div>`;
}
function collectionCard(title, kind, tracks, coverIn, sub) {
  const cover = coverIn || tracks.find((t) => t.thumb)?.thumb;
  const total = tracks.reduce((a, t) => a + (t.duration || 0), 0);
  return `<div class="collection"><div class="cover">${cover ? `<img src="${esc(cover)}" alt="">` : ""}</div>
    <div class="meta"><span class="kind">${esc(kind)}</span><div class="name">${esc(title)}</div><span class="muted" style="font-size:.85rem">${sub ? sub + " · " : ""}${tracks.length} songs${total ? " · " + fmt(total) : ""}</span>
    <div class="acts">${can()
      ? `<button class="btn primary" data-coll="now">${icon("play")}Play all</button><button class="btn" data-coll="end">${icon("queue")}Add to queue</button><button class="btn" data-coll="shuffle">${icon("shuffle")}Shuffle in</button><button class="btn" data-coll="save" data-title="${esc(title)}">${icon("save")}Save to Library</button>`
      : `<span class="muted" style="font-size:.85rem">The host or a DJ can add the whole thing. You can request songs one by one.</span>`}</div></div></div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-coll]"); if (!b) return;
  const list = b.closest("#libDetail") ? libTracks : shown;
  let tracks = [...list];
  const what = b.dataset.coll;
  if (what === "save") { send({ type: "plCreate", name: b.dataset.title || "Imported", tracks }); return; }
  if (what === "shuffle") tracks.sort(() => Math.random() - 0.5);
  send({ type: "add", tracks, mode: what === "now" ? "now" : "end", from: b.closest(".collection")?.querySelector(".name")?.textContent });
  toast(`Adding ${tracks.length} songs`);
});

/* square cards for shelves (Spotify-style rows) */
function trackCard(t) {
  const k = reg(t);
  const act = can() ? `<button class="play" data-ta="now" data-k="${k}" title="Play now for everyone" aria-label="Play now">${icon("play")}</button>`
    : S?.settings.requests ? `<button class="play" data-ta="request" data-k="${k}" title="Request" aria-label="Request">${icon("hand")}</button>` : "";
  return `<div class="card tcard"><div class="cover">${`<img src="${esc(thumbOf(t))}" alt="" loading="lazy">`}${act}<button class="more" data-tm="${k}" data-pop-anchor aria-label="More options">${icon("more")}</button></div>
    <div class="t" title="${esc(t.title)}">${esc(t.title)}</div><div class="s">${artistLink(t, artistOf(t) || t.author)}</div></div>`;
}
const shelf = (tracks) => tracks.map(trackCard).join("");

async function loadDiscover(force) {
  if (!disco.loaded) {
    disco.loaded = true;
    const g = await authed("/api/discover?kind=genres").then((r) => r.ok && r.json()).catch(() => null);
    if (!g) { disco.loaded = false; return; } // not let in yet, or offline: try again next time
    const hues = ["#ff5c8a", "#ffb547", "#5ce1e6", "#8b5cf6", "#38d39f", "#ff7a45", "#c86bfa", "#4da3ff", "#f25f5c", "#9be15d"];
    $("genres").innerHTML = g.map((x, i) => `<button class="genre" data-genre="${x.key}" style="--g:${hues[i % hues.length]}">${esc(x.name)}</button>`).join("");
    loadTrending();
  }
  if (force || !disco.fy) { loadForYou(); loadHome(); if (!txPage.length) loadTransitions(); }
  const t = S?.current;
  if (t?.source === "yt" && disco.moreFor !== t.id) {
    disco.moreFor = t.id;
    $("moreLikeSec").hidden = false; $("moreLikeTitle").textContent = `Because you're hearing ${t.title.slice(0, 40)}`;
    $("moreLike").innerHTML = skel(5);
    const r = await (await authed(`/api/discover?kind=more&id=${t.id}&a=${encodeURIComponent(t.author || "")}`)).json().catch(() => ({ tracks: [] }));
    $("moreLike").innerHTML = shelf((r.tracks || []).slice(0, 14));
  }
}
async function loadForYou() {
  disco.fy = true;
  $("forYou").innerHTML = skel(6);
  const r = await (await authed("/api/discover?kind=foryou", { headers: { "x-token": S?.you?.token || "" } })).json().catch(() => ({ tracks: [] }));
  if (!r.tracks?.length) { $("forYou").innerHTML = `<div class="empty-note" style="grid-column:1/-1"><b>Play a few songs first</b>For you learns from what you play and like, then mixes in new artists.</div>`; return; }
  $("forYou").innerHTML = r.tracks.slice(0, 12).map((x) => `<div class="row">${trackRow(x, null)}</div>`).join("");
}
// your artists + "More Rap" / "Because you played X" shelves
async function loadHome() {
  const r = await (await authed("/api/discover?kind=home", { headers: { "x-token": S?.you?.token || "" } })).json().catch(() => ({ shelves: [] }));
  const A = r.artists || [];
  $("myArtists").hidden = A.length < 2;
  $("myArtists").innerHTML = A.length ? `<span class="muted">Your artists</span>` + A.map((a) => `<button class="chip-artist ${a.followed ? "followed" : ""}" data-artist="${esc(a.name)}">${a.thumb ? `<img src="${esc(a.thumb)}" alt="">` : `<i>${esc(a.name[0] || "")}</i>`}${esc(a.name)}</button>`).join("") : "";
  const rel = r.releases || [];
  $("releases").hidden = !rel.length;
  $("releasesShelf").innerHTML = rel.map((al) => `<button class="card tcard" data-album="${al.id}"><div class="cover"><img src="${esc(al.art)}" alt="" loading="lazy"><span class="badge-new">${esc(al.kind)}</span></div><div class="t">${esc(al.name)}</div><div class="s">${esc(al.artist)} · ${new Date(al.date).toLocaleDateString([], { month: "short", day: "numeric" })}</div></button>`).join("");
  $("shelves").innerHTML = (r.shelves || []).filter((s) => s.tracks.length).map((s) => `<div class="section">
    <div class="section-head"><div><h2 class="h2">${esc(s.title)}</h2><span class="muted" style="font-size:.8rem">${esc(s.sub || "")}</span></div>
    ${s.artist ? `<button class="btn sm ghost" data-artist="${esc(s.artist)}">${esc(s.artist)}${icon("next")}</button>` : s.genre ? `<button class="btn sm ghost" data-genre-go="${esc(s.genre)}">All of it${icon("next")}</button>` : ""}</div>
    <div class="shelf">${shelf(s.tracks)}</div></div>`).join("");
}
$("fyRefresh").onclick = () => { loadForYou(); loadHome(); };
// Best transitions: pairs of songs people say flow into each other. Playing one queues A (fading into B over the
// crossfade its curator recommends) then B.
let txPage = [];
async function loadTransitions() {
  $("txPairs").innerHTML = skel(3);
  const r = await (await authed("/api/discover?kind=transitions")).json().catch(() => ({ pairs: [] }));
  txPage = r.pairs || [];
  $("txSec").hidden = !txPage.length;
  $("txSub").textContent = `${r.total || txPage.length} song pairs that flow into each other, picked by people online. Plays A, then fades into B.`;
  $("txPairs").innerHTML = txPage.map((p, i) => `<div class="tx-card">
    <button class="tx-covers" data-txp="${i}" title="Play this transition" aria-label="Play ${esc(p.a.title)} into ${esc(p.b.title)}"><img src="${esc(thumbOf(p.a))}" alt="" loading="lazy"><img src="${esc(thumbOf(p.b))}" alt="" loading="lazy"><span class="play">${icon("play")}</span></button>
    <div class="tx-meta"><div class="t">${esc(p.a.title)} <span class="arr">→</span> ${esc(p.b.title)}</div><div class="s">${esc(p.a.author)}${p.b.author !== p.a.author ? " → " + esc(p.b.author) : ""}</div>
    <div class="s">${p.fade > 1 ? p.fade + " s crossfade" : "seamless"} · ${esc(p.from)}${p.saves > 600 ? " · " + Math.round(p.saves / 100) / 10 + "k saves" : ""}</div></div></div>`).join("");
  $("txLists").innerHTML = (r.lists || []).length ? `<span class="muted">Whole transition playlists:</span>` + r.lists.map((l) => `<button class="chip-artist" data-txl="${l.id}">${esc(l.name)} <small>${l.count}</small></button>`).join("") : "";
}
const txTracks = (p) => [{ ...p.a, fade: p.fade, pair: p.b.title }, { ...p.b }];
$("txPairs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-txp]"); if (!b) return;
  const p = txPage[+b.dataset.txp]; if (!p) return;
  if (!can()) { send({ type: "request", track: p.a }); return toast("Request sent"); }
  send({ type: "add", tracks: txTracks(p), mode: "now", from: "Best transitions" });
  toast(`Playing ${p.a.title}, then it fades into ${p.b.title}`);
});
$("txMix").onclick = () => {
  if (!can()) return toast("Only the host or a DJ can do that");
  const list = [...txPage].sort(() => Math.random() - 0.5).slice(0, 10).flatMap(txTracks);
  send({ type: "add", tracks: list, mode: "end", from: "Best transitions" }); toast("10 transitions added to the queue");
};
$("txMore").onclick = loadTransitions;
$("txLists").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-txl]"); if (!b) return;
  if (!can()) return toast("Only the host or a DJ can do that");
  const r = await (await authed("/api/discover?kind=transitionList&id=" + b.dataset.txl)).json().catch(() => ({}));
  if (!r.tracks || !r.tracks.length) return toast("Couldn't load that playlist");
  send({ type: "add", tracks: r.tracks.map((t) => ({ ...t, fade: r.fade })), mode: "end", from: r.name });
  toast(`${r.tracks.length} songs added, each fading into the next`);
});
async function loadTrending() {
  $("trending").innerHTML = skel(6);
  if (!disco.trending || !(disco.trending[disco.trend] || []).length) disco.trending = await (await authed("/api/discover?kind=trending")).json().catch(() => ({}));
  const list = disco.trending[disco.trend] || [];
  $("trending").innerHTML = list.slice(0, 20).map((x, i) => `<div class="row">${trackRow(x, i)}</div>`).join("") || `<div class="empty-note">Couldn't load the charts right now.</div>`;
}
$("trendSeg").onclick = (e) => { const b = e.target.closest("[data-t]"); if (!b) return; disco.trend = b.dataset.t; $$("#trendSeg button").forEach((x) => x.classList.toggle("on", x === b)); loadTrending(); };
async function openGenre(key, name, opt = {}) {
  go("discover");
  showSearch(name || "Genre", opt.replay ? opt : (o = {}) => openGenre(key, name, o));
  $("results").innerHTML = skel(6);
  const r = await (await authed("/api/discover?kind=genre&g=" + key)).json().catch(() => ({ error: "Couldn't load that genre" }));
  if (r.error) { $("results").innerHTML = `<div class="empty-note">${esc(r.error)}</div>`; return; }
  $("searchLabel").textContent = r.title;
  showTracks(r.tracks, { title: r.title, kind: "Genre · Spotify picks" });
}
$("genres").onclick = (e) => { const b = e.target.closest("[data-genre]"); if (b) openGenre(b.dataset.genre, b.textContent); };
document.addEventListener("click", (e) => { const b = e.target.closest("[data-genre-go]"); if (b) openGenre(b.dataset.genreGo); });
async function moreLike(t, opt = {}) {
  go("discover"); showSearch(`More like ${t.title}`, opt.replay ? opt : (o = {}) => moreLike(t, o));
  $("results").innerHTML = skel(6);
  const r = await (await authed(`/api/discover?kind=more&id=${t.id}&a=${encodeURIComponent(t.author || "")}`)).json().catch(() => ({ tracks: [] }));
  showTracks(r.tracks || [], { title: `Radio: ${t.title}`, kind: "YouTube mix, at most two songs per artist" });
}

/* artist page: picture, popular songs, albums & singles, similar artists */
const following = (name) => (S?.you?.follows || []).some((f) => f.toLowerCase() === String(name).toLowerCase());
const followBtn = (name, image) => `<button class="btn follow ${following(name) ? "on" : ""}" data-follow="${esc(name)}" data-img="${esc(image || "")}">${following(name) ? icon("check") + "Following" : icon("plus") + "Follow"}</button>`;
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-follow]"); if (!b) return;
  const on = !following(b.dataset.follow);
  send({ type: "follow", name: b.dataset.follow, image: b.dataset.img, on });
  b.classList.toggle("on", on); b.innerHTML = on ? icon("check") + "Following" : icon("plus") + "Follow";
});
// an artist's releases, shown right under their name so albums are one click away
const albumShelf = (title, list) => list.length ? `<div class="section" style="margin-top:22px"><div class="section-head"><h2 class="h2">${title}</h2></div><div class="shelf">${list.map((al) => `<button class="card tcard" data-album="${al.id}"><div class="cover"><img src="${esc(al.art)}" alt="" loading="lazy"></div><div class="t">${esc(al.name)}</div><div class="s">${esc(al.year)} · ${esc(al.kind)}</div></button>`).join("")}</div></div>` : "";
async function openArtist(name, opt = {}) {
  if (!name) return;
  go("discover"); showSearch("Artist", opt.replay ? opt : (o = {}) => openArtist(name, o));
  $("artistTop").innerHTML = `<div class="artist-head"><div class="pic skel"></div><div><small>Artist</small><h1 class="h1">${esc(name)}</h1></div></div>`;
  $("results").innerHTML = skel(6);
  const a = await (await authed("/api/artist?name=" + encodeURIComponent(name))).json().catch(() => ({ error: "Couldn't load that artist" }));
  if (a.error) { $("results").innerHTML = `<div class="empty-note"><b>Hmm</b>${esc(a.error)}</div>`; return; }
  shown = a.popular;
  const k = reg(a.popular[0] || {});
  $("artistTop").innerHTML = `<div class="artist-head">${a.image ? `<img class="pic" src="${esc(a.image)}" alt="">` : `<div class="pic"></div>`}
    <div style="min-width:0"><small>Artist${a.genre ? " · " + esc(a.genre) : ""}</small><h1 class="h1">${esc(a.name)}</h1><span class="muted" style="font-size:.85rem">${a.subs ? esc(a.subs) + " · " : ""}${a.popular.length} popular songs${a.albums.length ? " · " + a.albums.length + " releases" : ""}</span>
    <div class="acts">${followBtn(a.name, a.image)}${can() ? `<button class="btn primary" data-coll="now">${icon("play")}Play popular</button><button class="btn" data-coll="shuffle">${icon("shuffle")}Shuffle in</button>` : ""}${a.popular[0] ? `<button class="btn" data-radio="${k}">${icon("radio")}Artist radio</button>` : ""}</div></div></div>
    ${albumShelf("Albums", a.albums.filter((al) => al.kind === "Album"))}${albumShelf("Singles & EPs", a.albums.filter((al) => al.kind !== "Album"))}
    <div class="section-head" style="margin-top:22px"><h2 class="h2">Popular</h2></div>`;
  $("results").innerHTML = a.popular.map((t, i) => `<div class="row">${trackRow(t, i)}</div>`).join("") || `<div class="empty-note">No songs found on YouTube.</div>`;
  $("artistMore").innerHTML = (a.similar.length ? `<div class="section"><div class="section-head"><h2 class="h2">Fans also like</h2></div><div class="chips-row">${a.similar.map((s) => `<button class="chip-artist" data-artist="${esc(s.name)}"><img src="${esc(s.thumb)}" alt="">${esc(s.name)}</button>`).join("")}</div></div>` : "");
}
document.addEventListener("click", (e) => {
  const r = e.target.closest("[data-radio]"); if (r) { const t = T.get(r.dataset.radio); if (t) moreLike(t); return; }
  const al = e.target.closest("[data-album]"); if (al) { e.preventDefault(); openAlbum(al.dataset.album); }
});
async function openAlbum(id, opt = {}) {
  go("discover"); showSearch("Album", opt.replay ? opt : (o = {}) => openAlbum(id, o));
  $("results").innerHTML = skel(8);
  const r = await (await authed("/api/album?id=" + encodeURIComponent(id))).json().catch(() => ({ error: "Couldn't open that album" }));
  if (r.error) { $("results").innerHTML = `<div class="empty-note">${esc(r.error)}</div>`; return; }
  showTracks(r.tracks, { title: r.title, kind: (r.genre ? r.genre + " · " : "") + "Album", cover: r.art });
  $("collection").querySelector(".muted").insertAdjacentHTML("afterbegin", `<a href="#" class="artist-link" data-artist="${esc(r.artist)}">${esc(r.artist)}</a> · ${esc(r.year)} · `);
}

/* ================= library ================= */
let libOpen = null, libTracks = [];
function mosaic(covers) {
  const c = covers.slice(0, 4);
  if (!c.length) return `<div class="cover liked"><b>♪</b></div>`;
  if (c.length < 4) return `<div class="cover"><img src="${esc(c[0])}" alt=""></div>`;
  return `<div class="cover"><div class="mosaic">${c.map((u) => `<img src="${esc(u)}" alt="">`).join("")}</div></div>`;
}
function renderLibrary() {
  if (!S) return;
  if (libOpen) return openPlaylist(libOpen, true);
  $("libHome").hidden = false; $("libDetail").hidden = true;
  const cards = [`<button class="card" data-pl="liked"><div class="cover liked"><b>♥</b><span class="play">${icon("play")}</span></div><div class="t">Liked songs</div><div class="s">${S.likedCount} songs · liked by anyone in the room</div></button>`];
  for (const p of S.playlists) cards.push(`<button class="card" data-pl="${p.id}">${mosaic(p.covers)}<div class="t">${esc(p.name)}</div><div class="s">${p.count} songs${p.by ? " · " + esc(p.by) : ""}</div></button>`);
  if (can()) cards.push(`<button class="card" id="newPlCard"><div class="cover newpl">${icon("plus")}</div><div class="t">New playlist</div><div class="s">Start empty, add from anywhere</div></button>`);
  const html = cards.join("");
  if ($("plGrid")._h !== html) { $("plGrid").innerHTML = html; $("plGrid")._h = html; }
}
$("plGrid").onclick = (e) => {
  if (e.target.closest("#newPlCard")) return $("newPlBtn").click();
  const c = e.target.closest("[data-pl]"); if (c) openPlaylist(c.dataset.pl);
};
$("newPlBtn").onclick = async () => { const n = await ask("New playlist", "", "Create"); if (n) send({ type: "plCreate", name: n }); };
$("importBtn").onclick = () => openImport();
// Import from anywhere: a playlist link (YouTube, Spotify, SoundCloud), a list of songs, or a CSV export
// (Exportify, TuneMyMusic, Soundiiz, Apple Music) — songs are found on YouTube when they play.
function parseSongList(text) {
  const rows = text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!rows.length) return [];
  const splitCsv = (l) => { const out = []; let cur = "", q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === "," || ch === "\t" || ch === ";") { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
  const head = splitCsv(rows[0]).map((h) => h.toLowerCase());
  const ti = head.findIndex((h) => /^(track|song)( name)?$|^title$|^name$|track name/.test(h)), ai = head.findIndex((h) => /artist/.test(h));
  const dur = head.findIndex((h) => /duration|length|time/.test(h));
  const tracks = [];
  if (ti >= 0 && ai >= 0) { // a CSV export with a header row
    for (const l of rows.slice(1)) { const c = splitCsv(l); const title = c[ti], author = (c[ai] || "").split(/[,;]\s*/)[0]; if (!title) continue;
      let d = Number(c[dur]) || 0; if (d > 10000) d = Math.round(d / 1000); tracks.push({ source: "pending", q: `${author} ${title}`.trim(), title, author, duration: d, thumb: "" }); }
    return tracks;
  }
  for (let l of rows) { // "Artist - Song", "Song by Artist", "1. Artist – Song"
    l = l.replace(/^\d+[.)]\s*/, "").replace(/\s+\d{1,2}:\d{2}$/, "");
    let title = l, author = "";
    const dash = l.split(/\s[-–—]\s/);
    if (dash.length > 1) { author = dash[0]; title = dash.slice(1).join(" - "); }
    else { const by = l.match(/^(.*)\sby\s(.*)$/i); if (by) { title = by[1]; author = by[2]; } }
    tracks.push({ source: "pending", q: `${author} ${title}`.trim(), title: title.trim(), author: author.trim(), duration: 0, thumb: "" });
  }
  return tracks.slice(0, 1000);
}
function openImport() {
  const ov = document.createElement("div"); ov.className = "overlay";
  ov.innerHTML = `<form class="modal import-modal"><button type="button" class="ib x" aria-label="Close">${icon("x")}</button><h2>Import a playlist</h2>
    <p>Bring your music from anywhere. Paste one of these:</p>
    <ul class="muted import-list"><li>A <b>YouTube</b>, <b>YouTube Mix</b>, <b>Spotify</b> or <b>SoundCloud</b> playlist or album link</li>
      <li>A list of songs, one per line: <code>Artist - Song</code></li>
      <li>A CSV file from <b>Apple Music, Deezer, Tidal, Amazon</b> etc. (export it with <a href="https://www.tunemymusic.com/transfer" target="_blank" rel="noopener">TuneMyMusic</a> or <a href="https://exportify.net" target="_blank" rel="noopener">Exportify</a>)</li></ul>
    <textarea class="input" rows="7" placeholder="https://open.spotify.com/playlist/…&#10;or&#10;Drake - Nonstop&#10;Joji - Glimpse of Us"></textarea>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><label class="btn sm">${icon("save")}Choose a CSV or text file<input type="file" accept=".csv,.txt,.tsv,text/*" hidden></label><span class="muted fname" style="font-size:.8rem"></span></div>
    <label class="field">Playlist name<input class="input pname" maxlength="60" placeholder="Imported"></label>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn ghost cancel">Cancel</button><button class="btn primary">${icon("plus")}Import</button></div></form>`;
  const close = () => ov.remove();
  ov.onclick = (e) => { if (e.target === ov || e.target.closest(".x,.cancel")) close(); };
  const ta = ov.querySelector("textarea"), nm = ov.querySelector(".pname");
  ov.querySelector("input[type=file]").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; ta.value = await f.text(); ov.querySelector(".fname").textContent = f.name; if (!nm.value) nm.value = f.name.replace(/\.\w+$/, ""); };
  ov.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const text = ta.value.trim(); if (!text) return toast("Paste something first");
    const btn = ov.querySelector("button.primary"); btn.disabled = true; btn.textContent = "Reading…";
    let tracks = [], title = nm.value.trim();
    if (/^(https?:|spotify:)\S+$/.test(text)) {
      const d = await (await authed(`/api/search?q=${encodeURIComponent(text)}`)).json().catch(() => ({ error: "Couldn't read it" }));
      if (d.error) { btn.disabled = false; btn.textContent = "Import"; return toast(d.error); }
      tracks = d.tracks || []; title = title || d.title;
    } else tracks = parseSongList(text);
    if (!tracks.length) { btn.disabled = false; btn.textContent = "Import"; return toast("Couldn't find any songs in that"); }
    send({ type: "plCreate", name: title || "Imported", tracks }); close();
  };
  document.body.appendChild(ov); setTimeout(() => ta.focus(), 50);
}
on("plCreated", (m) => { if (view === "library") openPlaylist(m.id); });
async function openPlaylist(id, refresh) {
  libOpen = id;
  $("libHome").hidden = true; $("libDetail").hidden = false;
  const r = await api("/api/playlist?id=" + encodeURIComponent(id));
  if (r.error) { libOpen = null; $("libDetail").innerHTML = ""; toast(r.error); return renderLibrary(); }
  libTracks = r.tracks;
  const isLiked = id === "liked", ctl = can();
  const total = r.tracks.reduce((a, t) => a + (t.duration || 0), 0);
  const head = `<button class="btn sm ghost" id="libBack" style="margin-bottom:14px">← Library</button>
    <div class="collection"><div class="cover">${r.tracks[0] ? `<img src="${esc(thumbOf(r.tracks[0]))}" alt="">` : ""}</div>
      <div class="meta"><span class="kind">${isLiked ? "Built in" : "Playlist"}${r.by ? " · made by " + esc(r.by) : ""}</span><div class="name">${esc(r.name)}</div>
      <span class="muted" style="font-size:.85rem">${r.tracks.length} song${r.tracks.length === 1 ? "" : "s"}${total ? " · " + fmt(total) : ""}</span>
      <div class="acts">${ctl && r.tracks.length ? `<button class="btn primary" data-plplay="replace">${icon("play")}Play</button><button class="btn" data-plplay="shuffle">${icon("shuffle")}Shuffle</button><button class="btn" data-plplay="end">${icon("queue")}Add to queue</button>` : ""}
        <button class="btn" id="plShare">${icon("share")}Share</button>
        ${ctl && !isLiked ? `<button class="btn ghost" id="plRename">${icon("edit")}Rename</button><button class="btn ghost danger" id="plDel">${icon("trash")}Delete</button>` : ""}</div></div></div>
    ${ctl && !isLiked ? `<form class="searchbar" id="plAddForm" style="margin:6px 0 10px"><div class="wrap">${icon("plus")}<input class="input" placeholder="Add songs: search or paste a link" aria-label="Add songs to this playlist"></div></form><div class="list acts-on" id="plAddResults"></div>` : ""}`;
  if (!refresh || !$("libDetail").querySelector("#plTracks")) $("libDetail").innerHTML = head + `<div class="list" id="plTracks"></div>`;
  else { const keep = $("libDetail").querySelector("#plAddResults")?.innerHTML; const val = $("libDetail").querySelector("#plAddForm input")?.value; $("libDetail").innerHTML = head + `<div class="list" id="plTracks"></div>`; if (keep) { $("plAddResults").innerHTML = keep; $("libDetail").querySelector("#plAddForm input").value = val; } }
  keyed($("plTracks"), r.tracks, (t) => t.uid, (t, i) => trackRow(t, i, ctl ? `${quickActs(reg(t))}<button class="ib sm" data-plrm="${t.uid}" title="Remove from playlist" aria-label="Remove">${icon("x")}</button>` : ""));
  if (!r.tracks.length) $("plTracks").innerHTML = `<div class="empty-note"><b>Empty playlist</b>${ctl ? "Search above, or use the ⋯ menu on any song." : ""}</div>`;
  const d = $("libDetail");
  d.querySelector("#libBack").onclick = () => { libOpen = null; history.replaceState(null, "", location.pathname); renderLibrary(); };
  d.querySelectorAll("[data-plplay]").forEach((b) => b.onclick = () => { const k = b.dataset.plplay; send({ type: "plPlay", id, mode: k === "end" ? "end" : "replace", shuffle: k === "shuffle" }); toast(k === "end" ? "Added to queue" : "Playing"); });
  d.querySelector("#plShare").onclick = () => copy(`${bestLink()}/#pl=${id}`, "Playlist link copied. Friends who open it land on this playlist.");
  d.querySelector("#plRename")?.addEventListener("click", async () => { const n = await ask("Rename playlist", r.name); if (n) send({ type: "plRename", id, name: n }); });
  d.querySelector("#plDel")?.addEventListener("click", async () => { if (await askConfirm(`Delete "${r.name}"?`, "This playlist will be gone for everyone in the room.", "Delete")) { send({ type: "plDelete", id }); libOpen = null; renderLibrary(); } });
  $("plTracks").onclick = (e) => { const b = e.target.closest("[data-plrm]"); if (b) send(isLiked ? { type: "unlike", uid: b.dataset.plrm } : { type: "plRemove", id, uid: b.dataset.plrm }); };
  d.querySelector("#plAddForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = e.target.querySelector("input").value.trim(); if (!q) return;
    $("plAddResults").innerHTML = '<div class="skel"></div>'.repeat(3);
    const res = await (await authed(`/api/search?q=${encodeURIComponent(q)}&source=${source}`)).json().catch(() => ({ error: "Search failed" }));
    if (res.error) { $("plAddResults").innerHTML = `<div class="empty-note">${esc(res.error)}</div>`; return; }
    if (res.kind === "collection") { send({ type: "plAdd", id, tracks: res.tracks }); $("plAddResults").innerHTML = ""; e.target.reset(); return; }
    $("plAddResults").innerHTML = res.tracks.slice(0, 8).map((t) => `<div class="row">${trackRow(t, null, `<button class="btn sm primary" data-pladd="${reg(t)}">${icon("plus")}Add</button>`)}</div>`).join("") + `<button class="btn sm ghost" id="plAddDone" style="margin:6px 0 16px">Done adding</button>`;
    $("plAddDone").onclick = () => { $("plAddResults").innerHTML = ""; e.target.reset(); };
  });
  d.querySelector("#plAddResults")?.addEventListener("click", (e) => { const b = e.target.closest("[data-pladd]"); if (!b) return; send({ type: "plAdd", id, track: T.get(b.dataset.pladd) }); setIcon(b.querySelector("svg"), "check"); });
}

/* ================= room ================= */
let roomBuilt = false;
const addedFids = new Set();
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-addf]"); if (!b) return;
  const fid = b.dataset.addf, name = b.dataset.addn; addedFids.add(fid);
  b.outerHTML = '<span class="tag">requested</span>';
  if (S?.you.host) send({ type: "friendRequest", to: fid });
  else if (window.asenaDesktop) toast((await window.asenaDesktop.addFriend(fid)) + " · " + name);
});
function renderRoom() {
  const host = S.you.host;
  $("roomNavLabel").textContent = host || homeF ? "Friends" : "People";
  $("roomViewTitle").textContent = host ? "Friends" : homeF ? "Friends & people" : "People";
  $$(".fr-only").forEach((x) => (x.hidden = !(host || homeF)));
  $("roomViewSub").textContent = host ? "Find people, add friends, jump into their rooms." : `${S.people.length} in the room`;
  $$(".host-only").forEach((x) => (x.hidden = !host));
  const stack = S.people.slice(0, 4).map((p) => avatar(p, "", p.name)).join("") + (S.people.length > 4 ? `<div class="av" style="background:var(--board-3);color:var(--ink)">+${S.people.length - 4}</div>` : "");
  for (const id of ["railStack", "chatStack", "roomStack"]) if ($(id)._h !== stack) { $(id).innerHTML = stack; $(id)._h = stack; }
  renderFriends();
  const order = { host: 0, dj: 1, listener: 2 };
  // people here who use Asena Music carry their friend ID: add them in one tap
  const myFid = host ? (S.friends?.code || "").replace(/-/g, "") : store.get("am-fid", "");
  const known = new Set(host || homeF ? [...(myFriends()?.friends || []), ...(myFriends()?.sent || [])].map((f) => f.code.replace(/-/g, ""))
    : window.asenaDesktop ? window.asenaDesktop.friendCodes() : []);
  const addBtn = (p) => !p.fid || p.fid === myFid || known.has(p.fid) || !(host || window.asenaDesktop) ? ""
    : addedFids.has(p.fid) ? '<span class="tag">requested</span>' : `<button class="btn sm" data-addf="${esc(p.fid)}" data-addn="${esc(p.name)}">${icon("userplus")}Add friend</button>`;
  keyed($("peopleList"), [...S.people].sort((a, b) => order[a.role] - order[b.role]), (p) => p.cid, (p) => `
    ${avatar(p)}
    <div class="meta"><div class="t">${esc(p.name)} ${p.cid === S.you.cid ? '<span class="tag">you</span>' : ""}</div><div class="s">${p.handle ? "@" + esc(p.handle) + " · " : ""}${p.role === "host" ? "Host" : p.role === "dj" ? "DJ, controls the music" : "Listener"}</div></div>
    ${addBtn(p) ? `<div class="acts show">${addBtn(p)}</div>` : ""}
    ${host && p.role !== "host" ? `<div class="acts show">${p.role === "dj" ? `<button class="btn sm" data-pr="listener" data-c="${p.cid}">Remove DJ</button>` : `<button class="btn sm primary" data-pr="dj" data-c="${p.cid}">Make DJ</button>`}<button class="ib sm" data-kick="${p.cid}" title="Remove from room" aria-label="Remove from room">${icon("x")}</button></div>` : ""}`, { cls: "person" });
  if (document.activeElement !== $("renameInput")) $("renameInput").value = S.you.name;
  const me = avatar({ ...S.you }, "big");
  if ($("myAv")._h !== me) { $("myAv").innerHTML = me; $("myAv")._h = me; }
  $("avRemove").hidden = !S.you.avatar;
  $("roleBadge").className = "role " + (S.you.role === "listener" ? "" : S.you.role); $("roleBadge").textContent = S.you.role === "host" ? "Host" : S.you.role === "dj" ? "DJ" : "";
  document.body.classList.toggle("locked", !can());
  $$(".ctl-only").forEach((x) => (x.hidden = !can()));
  if (!host) return;
  const s = S.settings;
  if (!roomBuilt) {
    roomBuilt = true;
    $$("[data-set]").forEach((el) => el.onchange = () => send({ type: "settings", patch: { [el.dataset.set]: el.checked } }));
    $("voteRatio").oninput = debounce((e) => send({ type: "settings", patch: { voteRatio: e.target.value / 100 } }), 200);
    $("sRoomName").oninput = debounce((e) => send({ type: "settings", patch: { roomName: e.target.value } }), 500);
    $("sTagline").oninput = debounce((e) => send({ type: "settings", patch: { tagline: e.target.value } }), 500);
    $("sGiphy").onchange = (e) => { send({ type: "settings", patch: { giphyKey: e.target.value } }); toast(e.target.value ? "GIPHY key saved" : "GIPHY key removed"); };
    $("sDiscord").onchange = (e) => { send({ type: "settings", patch: { discordId: e.target.value } }); toast("Connecting to Discord…"); };
    $("clearChatBtn").onclick = async () => (await askConfirm("Clear the chat for everyone?", "All messages are removed for everyone in the room.", "Clear")) && send({ type: "clearChat" });
  }
  $$("[data-set]").forEach((el) => (el.checked = !!s[el.dataset.set]));
  $("voteRatio").value = Math.round(s.voteRatio * 100); $("voteRatio").hidden = !s.voteSkip;
  $("ratioLabel").textContent = `Skips when ${Math.round(s.voteRatio * 100)}% of people vote`;
  for (const [id, k] of [["sRoomName", "roomName"], ["sTagline", "tagline"], ["sGiphy", "giphyKey"], ["sDiscord", "discordId"]]) if (document.activeElement !== $(id)) $(id).value = s[k] || "";
  const L = S.links;
  $("publicState").textContent = { off: "Friends outside your network can join", starting: "Starting, a few seconds", on: L.via === "relay" ? "On: through asenatools.com, your IP stays hidden" : "On (backup link): anyone with the link can join", error: "Couldn't start. Check your internet, then switch it off and on." }[L.tunnel] || "";
  const rows = (L.public ? [["Public", L.public]] : []).concat(L.lan.map((u, i) => [i ? "Network" : "Wi-Fi", u]));
  const lh = rows.map(([n, u]) => `<div class="link-row"><b>${n}</b><code>${esc(u)}</code><button class="ib sm" data-copy="${esc(u)}" title="Copy" aria-label="Copy link">${icon("copy")}</button></div>`).join("");
  if ($("linkList")._h !== lh) { $("linkList").innerHTML = lh; $("linkList")._h = lh; }
  const ds = { off: ["", s.discordId ? "Off" : "Not set up"], on: ["on", "Connected: showing on your profile"], reconnecting: ["warn", "Reconnecting…"], "no-discord": ["warn", "Discord isn't open on this PC"], "bad-id": ["bad", "That Application ID didn't work"], error: ["bad", "Discord refused the connection"] }[S.app.discord] || ["", S.app.discord];
  $("discordStatus").className = "status " + ds[0]; $("discordStatus").querySelector("span").textContent = ds[1];
}
document.addEventListener("click", (e) => {
  const c = e.target.closest("[data-copy]"); if (c) return copy(c.dataset.copy, "Link copied");
  const r = e.target.closest("[data-pr]"); if (r) return send({ type: "setRole", cid: r.dataset.c, role: r.dataset.pr });
  const k = e.target.closest("[data-kick]"); if (k) askConfirm("Remove this person from the room?", "They can join again with the link.", "Remove").then((y) => y && send({ type: "kick", cid: k.dataset.kick }));
});
$("renameInput").onchange = (e) => { const n = e.target.value.trim().slice(0, 24); if (!n) return; myName = n; store.set("am-name", n); send({ type: "rename", name: n }); toast("Name changed"); };

/* ================= looks ================= */
const LOOKS = [
  ["chalk", "Chalk", ["#0b0b0a", "#ece8df", "#8f8b82", "#ece8df"]],
  ["aurora", "Aurora", ["#0b0714", "#f3eeff", "#8b5cf6", "#d946ef"]],
  ["aero", "Frutiger Aero", ["#1692cc", "#ffffff", "#60d6ff", "#ffffff"]],
  ["retro", "Retro", ["#070b26", "#f6f8ff", "#96acff", "#ffffff"]],
  ["studio", "Studio", ["#1f1f1f", "#dcdcdc", "#2884e8", "#5ca8ff"]],
  ["daylight", "Daylight", ["#f1eee6", "#1b1a17", "#67635a", "#1b1a17"]],
];
const ACCENTS = { Violet: ["#8b5cf6", "#d946ef"], Ocean: ["#38bdf8", "#6366f1"], Sunset: ["#fb923c", "#f43f5e"], Emerald: ["#34d399", "#14b8a6"], Rose: ["#f472b6", "#a855f7"], Crimson: ["#ef4444", "#f97316"], Ice: ["#7dd3fc", "#c4b5fd"], Mono: ["#c8c8d2", "#78788c"] };
function applyLook() {
  const look = store.get("am-look", "chalk");
  document.documentElement.dataset.look = look;
  document.documentElement.dataset.size = store.get("am-size", "m");
  const font = store.get("am-font", ""); if (font) document.documentElement.dataset.font = font; else delete document.documentElement.dataset.font;
  const acc = ACCENTS[store.get("am-accent", "Violet")] || ACCENTS.Violet;
  document.documentElement.style.setProperty("--a1", acc[0]); document.documentElement.style.setProperty("--a2", acc[1]);
  document.body.classList.toggle("lite", store.get("am-lite", "0") === "1");
  document.body.classList.toggle("no-viz", store.get("am-viz", "1") === "0");
  document.body.classList.toggle("no-stage-lyrics", store.get("am-stagely", "1") === "0");
  if (look === "aero" && !$("bubbles").children.length) $("bubbles").innerHTML = Array.from({ length: 14 }, () => { const s = 12 + Math.random() * 60; return `<i style="left:${Math.random() * 100}%;width:${s}px;height:${s}px;animation-duration:${14 + Math.random() * 20}s;animation-delay:${-Math.random() * 30}s"></i>`; }).join("");
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  songColor(lastArt, true);
}
$("lookBtn").onclick = () => {
  const ov = document.createElement("div");
  ov.className = "overlay";
  const cur = store.get("am-look", "chalk");
  const tog = (key, def, label, small) => `<label class="toggle"><input type="checkbox" data-pref="${key}" ${store.get(key, def) === "1" ? "checked" : ""}><i></i><span>${label}<small>${small}</small></span></label>`;
  ov.innerHTML = `<div class="modal wide"><button class="ib x" aria-label="Close">${icon("x")}</button><h2>Looks</h2><p>Just for you. Everyone picks their own.</p>
    <div class="looks">${LOOKS.map(([k, n, c]) => `<button class="look ${k === cur ? "on" : ""}" data-look="${k}"><div class="pv" style="background:${c[0]}"><i style="background:${c[1]}"></i><i style="background:${c[2]}"></i><i style="background:linear-gradient(90deg,${c[2]},${c[3]})"></i></div><span>${n}</span></button>`).join("")}</div>
    <div class="field">Accent for Aurora<div class="swatches" style="justify-content:flex-start">${Object.entries(ACCENTS).map(([n, [a, b]]) => `<button class="sw ${store.get("am-accent", "Violet") === n ? "on" : ""}" data-acc="${n}" title="${n}" style="background:linear-gradient(135deg,${a},${b})"></button>`).join("")}</div></div>
    <div class="field">Headline font<div class="seg" style="justify-self:start;flex-wrap:wrap">${[["", "Look default"], ["grotesk", "Bold"], ["wide", "Wide"], ["serif", "Serif"], ["condensed", "Condensed"], ["chalk", "Chalk"]].map(([k, n]) => `<button data-font="${k}" class="${store.get("am-font", "") === k ? "on" : ""}" style="font-family:${{ grotesk: "Schibsted Grotesk", wide: "Unbounded", serif: "Instrument Serif", condensed: "Barlow Semi Condensed", chalk: "Fredericka the Great" }[k] || "inherit"}">${n}</button>`).join("")}</div></div>
    <div class="field">Size<div class="seg" style="justify-self:start">${[["s", "Compact"], ["m", "Normal"], ["l", "Large"]].map(([k, n]) => `<button data-size="${k}" class="${store.get("am-size", "m") === k ? "on" : ""}">${n}</button>`).join("")}</div></div>
    ${tog("am-lite", "0", "Lite mode", "No blur, no moving background, no visualizer. Best while gaming.")}
    ${tog("am-video", "0", "Show the video", "Off shows the poster and streams the smallest video.")}
    ${tog("am-viz", "1", "Visualizer", "The bars under the stage.")}
    ${tog("am-stagely", "1", "Lyrics on the stage", "The line being sung, over the poster or video.")}</div>`;
  ov.onclick = (e) => {
    if (e.target === ov || e.target.closest(".x")) return ov.remove();
    const l = e.target.closest("[data-look]"); if (l) { store.set("am-look", l.dataset.look); ov.querySelectorAll(".look").forEach((x) => x.classList.toggle("on", x === l)); applyLook(); }
    const a = e.target.closest("[data-acc]"); if (a) { store.set("am-accent", a.dataset.acc); ov.querySelectorAll("[data-acc]").forEach((x) => x.classList.toggle("on", x === a)); applyLook(); }
    const fb = e.target.closest("[data-font]"); if (fb && fb.closest(".seg")) { store.set("am-font", fb.dataset.font); ov.querySelectorAll(".seg [data-font]").forEach((x) => x.classList.toggle("on", x === fb)); applyLook(); }
    const s = e.target.closest("[data-size]"); if (s) { store.set("am-size", s.dataset.size); ov.querySelectorAll("[data-size]").forEach((x) => x.classList.toggle("on", x === s)); applyLook(); }
  };
  ov.onchange = (e) => { const p = e.target.dataset.pref; if (!p) return; store.set(p, e.target.checked ? "1" : "0"); if (p === "am-video") { showVideo = e.target.checked; applyVideoMode(); } applyLook(); };
  document.body.appendChild(ov);
};

/* ================= song colour ================= */
let lastArt = null;
function songColor(art, reapply) {
  if (!art || !/^https?:/.test(art)) { if (!reapply) document.documentElement.style.removeProperty("--song"); return; }
  lastArt = art;
  const img = new Image(); img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const c = document.createElement("canvas"); c.width = c.height = 24;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0, 24, 24);
      const d = x.getImageData(0, 0, 24, 24).data;
      let best = null, bestScore = -1;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2], max = Math.max(r, g, b), min = Math.min(r, g, b), sat = max ? (max - min) / max : 0, lum = max / 255;
        const score = sat * (lum > 0.25 ? 1 : 0.2) * (lum < 0.97 ? 1 : 0.3);
        if (score > bestScore) { bestScore = score; best = [r, g, b]; }
      }
      let [r, g, b] = best;
      const light = document.documentElement.dataset.look === "daylight";
      if (bestScore < 0.18) [r, g, b] = light ? [27, 26, 23] : [236, 232, 223]; // grey artwork: stay chalk
      // keep it readable on the board
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const lift = light ? 0 : Math.max(0, 0.62 - lum);
      const col = [r, g, b].map((v) => Math.round(v + (255 - v) * lift));
      const deep = [r, g, b].map((v) => Math.round(v * Math.min(1, 0.55 / Math.max(0.01, lum))));
      const root = document.documentElement.style;
      root.setProperty("--song", `rgb(${col.join(",")})`);
      root.setProperty("--song-deep", `rgb(${deep.join(",")})`);
      const l2 = (0.299 * col[0] + 0.587 * col[1] + 0.114 * col[2]) / 255;
      root.setProperty("--song-ink", l2 > 0.6 ? "#0b0b0a" : "#ffffff");
      vizColor = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || `rgb(${col.join(",")})`;
    } catch {}
  };
  img.src = "/api/img?u=" + encodeURIComponent(art);
}

/* ================= invite ================= */
function bestLink() {
  if (S?.links.public) return S.links.public;
  if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) return location.origin;
  return S?.links.lan[0] || location.origin;
}
document.addEventListener("click", (e) => { if (e.target.closest("[data-invite]")) openInvite(); });
const SITE = "https://asenatools.com/asena-music/";
function openInvite() {
  const F = S?.friends, ov = document.createElement("div");
  ov.className = "overlay";
  // a QR for phones: your Asena page (opens the Android app, or the room in a phone browser)
  const qrFor = (u) => `<div class="qr"><img src="/api/qr?u=${encodeURIComponent(u)}" alt="QR code"></div>`;
  if (F && S.you.host) {
    const open = S.settings.publicLink && F.share;
    const me = F.handle ? "@" + F.handle : F.code;
    ov.innerHTML = `<div class="modal invite-modal" style="text-align:center"><button class="ib x" aria-label="Close">${icon("x")}</button>
      <h2>Invite friends</h2>
      <div class="my-handle"><span class="muted">In Asena Music, friends find you as</span><b>${esc(me)}</b>
        <button class="btn sm" data-copy="${esc(me)}">${icon("copy")}Copy</button></div>
      <p style="font-size:.88rem;margin:0">They add you under <b>Friends</b>, then press <b>Join</b>, or type ${esc(me)} in <b>Join a friend</b>.</p>
      ${open ? qrFor(SITE + "join.html?u=" + encodeURIComponent(F.handle || F.code.replace(/-/g, ""))) + '<p class="muted" style="font-size:.8rem;margin:0">On a phone: scan to join with the Asena Music app.</p>'
        : `<button class="btn primary" id="openUp">${icon("userplus")}Let friends join my room</button><p class="muted" style="font-size:.8rem;margin:0">Turns on your room for friends and shows them when you're listening.</p>`}
    </div>`;
  } else {
    // a guest in someone's room: scan to bring a phone in
    ov.innerHTML = `<div class="modal invite-modal" style="text-align:center"><button class="ib x" aria-label="Close">${icon("x")}</button>
      <h2>Bring a phone in</h2>${qrFor(bestLink())}<p class="muted" style="font-size:.85rem;margin:0">Scan with a phone camera to join this room.</p></div>`;
  }
  ov.onclick = (e) => {
    if (e.target === ov || e.target.closest(".x")) return ov.remove();
    if (e.target.closest("#openUp")) { send({ type: "friendShare", on: true }); if (!S.settings.publicLink) send({ type: "settings", patch: { publicLink: true } }); ov.remove(); setTimeout(openInvite, 1500); }
  };
  document.body.appendChild(ov);
};

/* ================= media keys / lock screen ================= */
function mediaSession(t) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.author || "", album: S.settings.roomName, artwork: [{ src: thumbOf(t), sizes: "480x360" }] });
    const h = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
    h("play", () => can() && send({ type: "play" })); h("pause", () => can() && send({ type: "pause" }));
    h("nexttrack", () => can() && send({ type: "skip" })); h("previoustrack", () => can() && send({ type: "prev" }));
  } catch {}
}

/* profile picture in Room */
$("avChange").onclick = () => $("avIn").click();
$("avIn").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f && await pickAvatar(f)) toast("Photo updated"); };
$("avRemove").onclick = () => { clearAvatar(); toast("Photo removed"); };

/* ================= friends ================= */
const fAv = (p) => avatar({ name: p.name, color: p.color || "#8f8b82", avatar: p.avatar || null }, "");
const atH = (p) => (p.handle ? `<span class="h">@${esc(p.handle)}</span>` : "");
// In a friend's room (desktop app): your own friends come from your app, not from this room's server.
const HOME = window.asenaDesktop && window.asenaDesktop.friends;
let homeF = null;
async function homePull() {
  if (!HOME || !S || S.you?.host) return;
  const st = await HOME("state").catch(() => null);
  if (st && st.code && JSON.stringify(st) !== JSON.stringify(homeF)) { homeF = st; renderRoom(); }
}
if (HOME) { setTimeout(homePull, 1200); setInterval(homePull, 5000); }
const myFriends = () => S.friends || homeF;
// a friend action: over the room connection in your own room, through your app in someone else's
async function fr(type, data) {
  if (S.friends) return send({ type, ...data });
  if (!HOME) return;
  const r = await HOME(type, data).catch(() => ({ error: "Couldn't reach your app" }));
  if (r && (r.text || r.error)) toast(r.text || r.error);
  homePull();
}
function renderFriends() {
  const F = myFriends();
  if (!F) { $("friendsDot").hidden = true; return; }
  $("myCode").textContent = F.code;
  $("editHandle").hidden = !S.friends; // changing your username: from your own room
  $("myHandle").textContent = F.handle ? "@" + F.handle : F.error ? "Not connected yet" : "Setting up…";
  if (document.activeElement !== $("shareMe")) $("shareMe").checked = F.share;
  if (document.activeElement !== $("findMe")) $("findMe").checked = F.findable;
  const on = F.friends.filter((f) => f.online).length;
  const reqs = F.requests || [], sent = F.sent || [];
  $("friendsDot").hidden = !on && !reqs.length; $("friendsDot").textContent = reqs.length || on;
  $("globalOnline").textContent = F.online ? "· " + F.online + " on Asena Music now" : "";
  $("friendsErr").hidden = !F.error; $("friendsErr").textContent = F.error ? F.error + ". Trying again…" : "";
  // requests: people asking you, and people you asked
  $("reqBox").hidden = !reqs.length && !sent.length;
  const rh = reqs.map((r) => `<div class="row person">${fAv(r)}<div class="meta"><div class="t">${esc(r.name)}${atH(r)}</div><div class="s">wants to be friends · ${ago(r.at)}</div></div>
    <div class="acts show"><button class="btn sm primary" data-facc="${esc(r.code)}">Accept</button><button class="ib sm" data-fign="${esc(r.code)}" title="Decline" aria-label="Decline">${icon("x")}</button></div></div>`).join("");
  if ($("friendReqs")._h !== rh) { $("friendReqs").innerHTML = rh; $("friendReqs")._h = rh; }
  const sh = sent.map((r) => `<div class="row person">${fAv(r)}<div class="meta"><div class="t">${esc(r.name)}${atH(r)}</div><div class="s">request sent · waiting for them</div></div>
    <div class="acts show"><button class="btn sm ghost" data-fcan="${esc(r.code)}">Cancel</button></div></div>`).join("");
  if ($("sentReqs")._h !== sh) { $("sentReqs").innerHTML = sh; $("sentReqs")._h = sh; }
  // friends
  if (!F.friends.length) { $("friendList").innerHTML = '<div class="empty-note" style="padding:14px"><b>No friends yet</b>Search their name, @username or ID above.</div>'; return; }
  $("friendList").querySelector(".empty-note")?.remove();
  // a friend who's listening in your room already: no "Join" (you'd just leave your own room)
  const hereFids = new Set(S.people.map((p) => p.fid).filter(Boolean));
  const withYou = (f) => hereFids.has(f.code.replace(/-/g, "")) || (f.link && S.links.public && f.link.replace(/\/$/, "") === S.links.public.replace(/\/$/, ""));
  keyed($("friendList"), F.friends, (f) => f.code, (f) => `
    <div class="fav">${fAv(f)}<span class="dotc" title="${f.online ? "Online" : "Offline"}"></span></div>
    <div class="meta"><div class="t">${esc(f.name)}${atH(f)}</div>
      <div class="s">${withYou(f) ? "Listening in your room" : f.online ? (f.song && f.playing ? `<span class="song">${f.song.thumb ? `<img src="${esc(f.song.thumb)}" alt="">` : ""}${esc(f.song.title)}${f.song.author ? " · " + esc(f.song.author) : ""}</span>` : "Online") + (f.listeners > 1 ? ` · ${f.listeners} in room` : "") : f.seen ? "Last on " + ago(f.seen) : "Offline"}</div></div>
    <div class="acts show">${withYou(f) ? '<span class="tag">with you</span>' : f.online && f.link ? `<button class="btn sm primary" data-fjoin="${esc(f.code)}">Join</button>` : f.online ? '<span class="tag" title="They aren\'t hosting right now">not hosting</span>' : ""}
      <button class="ib sm" data-fmenu="${esc(f.code)}" data-pop-anchor title="More" aria-label="More options">${icon("more")}</button></div>`, { cls: "friend", classes: (f) => ({ online: f.online }) });
}
$("copyCode").onclick = () => S?.friends && copy(S.friends.code, "ID copied");
$("copyHandle").onclick = () => S?.friends?.handle && copy("@" + S.friends.handle, "Username copied");
$("editHandle").onclick = async () => {
  const h = await ask("Choose your username (3 to 20 letters, numbers, dots or underscores)", S?.friends?.handle || "", "Save");
  if (h != null && h.trim()) send({ type: "friendHandle", handle: h.trim().replace(/^@/, "") });
};
$("shareMe").onchange = (e) => send({ type: "friendShare", on: e.target.checked });
$("findMe").onchange = (e) => send({ type: "friendFindable", on: e.target.checked });
let lastPeople = [];
const relTag = (p, i) => p.rel === "friend" ? '<span class="tag">friends</span>' : p.rel === "sent" ? '<span class="tag">requested</span>'
  : p.rel === "incoming" ? `<button class="btn sm primary" data-pacc="${i}">Accept</button>` : `<button class="btn sm primary" data-padd="${i}">${icon("userplus")}Add</button>`;
$("peopleSearch").onsubmit = async (e) => {
  e.preventDefault();
  const q = e.target.querySelector("input").value.trim(); if (q.length < 2) return;
  $("peopleResults").innerHTML = skel(2);
  const r = !S.friends && HOME ? await HOME("people", { q }).catch(() => ({ error: "Couldn't search right now" }))
    : await (await authed("/api/people?q=" + encodeURIComponent(q), { headers: { "x-token": S?.you?.token || "" } })).json().catch(() => ({ error: "Couldn't search right now" }));
  if (r.error) { $("peopleResults").innerHTML = `<div class="empty-note" style="padding:10px">${esc(r.error)}</div>`; return; }
  lastPeople = r.people;
  $("peopleResults").innerHTML = r.people.length ? r.people.map((p, i) => `<div class="row person">${fAv(p)}<div class="meta"><div class="t">${esc(p.name)}</div><div class="s">${p.handle ? "@" + esc(p.handle) : esc(p.code)}</div></div>
    <div class="acts show">${relTag(p, i)}</div></div>`).join("")
    : `<div class="empty-note" style="padding:10px"><b>Nobody found</b>Check the spelling, or ask them for their @username or ID (Friends → Your username).</div>`;
};
$("peopleResults").addEventListener("click", (e) => {
  const a = e.target.closest("[data-pacc]");
  if (a) { const p = lastPeople[+a.dataset.pacc]; if (p) fr("friendAccept", { code: p.code }); a.outerHTML = '<span class="tag">friends</span>'; return; }
  const b = e.target.closest("[data-padd]"); if (!b) return;
  const p = lastPeople[+b.dataset.padd]; if (!p) return;
  fr("friendRequest", { to: p.code });
  b.outerHTML = `<span class="tag">requested</span>`;
});
$("friendReqs").addEventListener("click", (e) => {
  const a = e.target.closest("[data-facc]"); if (a) return fr("friendAccept", { code: a.dataset.facc });
  const i = e.target.closest("[data-fign]"); if (i) fr("friendIgnore", { code: i.dataset.fign });
});
$("sentReqs").addEventListener("click", (e) => {
  const c = e.target.closest("[data-fcan]"); if (c) fr("friendCancel", { code: c.dataset.fcan });
});
// Join a friend: ask the server where they are right now, then go there inside the app (never a browser).
// You're in one room at a time: if friends are listening in yours, you leave them first, on purpose.
let joiningFriend = false;
async function joinFriend(who, name) {
  if (joiningFriend) return;
  joiningFriend = true;
  try {
    const r = !S.friends && HOME ? await HOME("room", { to: who }).catch(() => ({ error: "Couldn't reach Asena's friends server" }))
      : await (await authed("/api/friend-room?to=" + encodeURIComponent(who), { headers: { "x-token": S?.you?.token || "" } })).json().catch(() => ({ error: "Couldn't reach Asena's friends server" }));
    const label = r.name || name || who;
    if (r.error) return toast(r.error);
    if (!r.live || !r.link) return toast(`${label} isn't hosting a room right now`);
    if (S.links.public && r.link.replace(/\/$/, "") === S.links.public.replace(/\/$/, "")) return toast(S.you.host ? `${label} is already in your room` : `You're already in ${label}'s room`);
    const others = S.people.filter((p) => p.cid !== S.you.cid);
    if (S.you.host && others.length) { // leaving a friend's room needs no warning; leaving your own does
      const names = others.slice(0, 3).map((p) => p.name).join(", ") + (others.length > 3 ? ` and ${others.length - 3} more` : "");
      if (!(await askConfirm(`Leave your room to join ${label}?`, `${names} ${others.length === 1 ? "is" : "are"} listening in your room. It keeps playing for them while you're away.`, "Leave and join"))) return;
    }
    toast(`Joining ${label}…`);
    location.href = r.link;
  } finally { setTimeout(() => { joiningFriend = false; }, 1500); }
}
// a small yes/no dialog in the app's own style
function askConfirm(title, text, yes) {
  return new Promise((done) => {
    const ov = document.createElement("div"); ov.className = "overlay";
    ov.innerHTML = `<div class="modal" style="text-align:center;max-width:420px"><h2>${esc(title)}</h2><p>${esc(text)}</p><div style="display:flex;gap:8px;justify-content:center"><button class="btn" data-no>Stay</button><button class="btn primary" data-yes>${esc(yes)}</button></div></div>`;
    ov.onclick = (e) => { const y = e.target.closest("[data-yes]"), n = e.target.closest("[data-no]") || e.target === ov; if (y || n) { ov.remove(); done(!!y); } };
    document.body.appendChild(ov);
  });
}
$("friendList").addEventListener("click", (e) => {
  const j = e.target.closest("[data-fjoin]"); if (j) { const f = myFriends().friends.find((x) => x.code === j.dataset.fjoin); joinFriend(f ? "@" + (f.handle || f.code) : j.dataset.fjoin, f?.name); return; }
  const m = e.target.closest("[data-fmenu]"); if (!m) return;
  const f = myFriends().friends.find((x) => x.code === m.dataset.fmenu); if (!f) return;
  menu(m, [
    ...(f.handle ? [{ text: "Copy @" + f.handle, icon: "copy", run: () => copy("@" + f.handle, "Username copied") }] : []),
    { text: "Copy their ID", icon: "copy", run: () => copy(f.code, "ID copied") },
    ...(S.friends ? ["-", { text: "Remove friend", icon: "trash", run: async () => (await askConfirm(`Remove ${f.name} from your friends?`, "You can add each other again later.", "Remove")) && send({ type: "friendRemove", code: f.code }) }] : []),
  ]);
});
