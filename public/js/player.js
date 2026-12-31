"use strict";
/* Asena Music · players (YouTube + SoundCloud), sync, poster/video, volume, visualizer */

// a script that fails to load (bad connection) is tried again, so the room doesn't stay silent
function loadScript(src, ok) {
  const s = document.createElement("script"); s.src = src; s.onload = ok || null;
  s.onerror = () => { s.remove(); setTimeout(() => loadScript(src, ok), 4000); };
  document.head.appendChild(s);
}
function makeYT(elId) { return {
  p: null, ready: false, st: -1, mul: 1, el: elId, played: false,
  make() {
    this.p = new YT.Player(this.el, {
      playerVars: { controls: 0, disablekb: 1, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, fs: 0, origin: location.origin },
      events: {
        onReady: () => { this.ready = true; applyVolume(); if (this === YTP) applySync(true); else this.p.getIframe().classList.add("fading"); },
        onStateChange: (e) => {
          this.st = e.data; if (e.data === 1) this.played = true;
          if (this !== YTP) { if (preload && preload.P === this && e.data === 1 && !preload.ready) { this.p.pauseVideo(); this.p.seekTo(preload.start, true); preload.ready = true; } return; } if (e.data === 0) onEnded(); if (e.data === 1) $("tap").hidden = true; },
        onError: () => { if (this === YTP) onError(); },
      },
    });
  },
  init() {
    window.onYouTubeIframeAPIReady = () => this.make();
    loadScript("https://www.youtube.com/iframe_api");
  },
  load(t, at, play) { play ? this.p.loadVideoById({ videoId: t.id, startSeconds: at }) : this.p.cueVideoById({ videoId: t.id, startSeconds: at }); },
  play() { this.p?.playVideo(); }, pause() { this.p?.pauseVideo(); }, stop() { try { this.p?.stopVideo(); } catch {} },
  seek(s) { this.p?.seekTo(s, true); },
  time() { return this.p?.getCurrentTime?.() || 0; }, dur() { return this.p?.getDuration?.() || 0; },
  isPlaying() { return this.st === 1; }, isBusy() { return this.st === 3 || this.st === -1; },
  vol(v) { if (!this.ready) return; const x = Math.round(v * this.mul); this.p.setVolume(x); x === 0 ? this.p.mute() : this.p.unMute(); },
  rate(r) { if (this.ready && this.p.getPlaybackRate && this.p.getPlaybackRate() !== r) this.p.setPlaybackRate(r); },
}; }
let YTP = makeYT("ytPlayer"), YT2 = null;
const YTP_FIRST = YTP;
// the second player, made the first time a crossfade is wanted
function secondYT() {
  if (YT2 || !window.YT || !YT.Player) return;
  const d = document.createElement("div"); d.id = "ytPlayer2"; $("ytWrap").appendChild(d);
  YT2 = makeYT("ytPlayer2"); YT2.make();
}
// The next song loads early on the spare player (muted, paused at its start), so the switch is instant.
let preload = null;
const spare = () => (YTP === YT2 ? YTP_FIRST : YT2);
// A browser won't start a player that has never played while its tab is in the background: it waits until you come
// back. So only switch to the spare once it has really played; otherwise the player that's going takes the next song.
const spareWorks = () => { const P = spare(); return !!(P && P.ready && P.played); };
function dropPreload() { if (preload) { preload.P.stop(); preload = null; } }
function preloadNext() {
  const n = S.upNext, cur = S.current;
  if (!n || !cur || cur.source !== "yt" || !S.playing || active !== YTP || fading) return;
  const end = (cur.end && cur.end < (cur.duration || 1e9) ? cur.end : cur.duration || YTP.dur()) || 0;
  if (!end || (end - playerPos()) / roomSpeed() > 30) return; // load it in the last 30 seconds
  if (preload && preload.id === n.id) return;
  secondYT();
  const P = spare(); if (!P || !P.ready) return;
  preload = { id: n.id, start: n.start || 0, P, ready: false };
  P.mul = 0; P.vol(0); P.p.loadVideoById({ videoId: n.id, startSeconds: n.start || 0 });
}
// fade the song that's playing out while the next one fades in on the other player (equal-power curve); secs 0 = cut
let fading = null;
function crossTo(t, at, secs) {
  const old = YTP, nu = spare();
  YTP = nu; active = nu; nu.mul = secs ? 0 : 1; old.mul = 1;
  if (preload && preload.P === nu && preload.id === t.id) { nu.p.seekTo(at, true); nu.p.playVideo(); } // already buffered
  else nu.load(t, at, true);
  preload = null;
  nu.rate(roomSpeed());
  if (!secs) { old.stop(); old.p.getIframe().classList.add("fading"); nu.p.getIframe().classList.remove("fading"); loadedUid = t.uid; loadedAt = Date.now(); applyVolume(); return; }
  loadedUid = t.uid; loadedAt = Date.now();
  old.p.getIframe().classList.add("fading"); nu.p.getIframe().classList.remove("fading");
  const t0 = performance.now();
  clearInterval(fading);
  fading = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / (secs * 1000));
    nu.mul = Math.sin(k * Math.PI / 2); old.mul = Math.cos(k * Math.PI / 2); applyVolume();
    if (k >= 1) { clearInterval(fading); fading = null; old.stop(); old.mul = 1; }
  }, 80);
}
const roomSpeed = () => (S && S.settings && S.settings.fx && S.settings.fx.speed) || 1;

const SCP = {
  w: null, ready: false, apiLoaded: false, playing: false, pos: 0, posAt: 0, d: 0, pendingLoad: null,
  init() {
    loadScript("https://w.soundcloud.com/player/api.js", () => { this.apiLoaded = true; if (this.pendingLoad) this.load(...this.pendingLoad); });
  },
  opts: "&visual=true&hide_related=true&show_comments=false&show_reposts=false&show_teaser=false&buying=false&sharing=false&download=false&single_active=false",
  load(t, at, play) {
    if (!this.apiLoaded) { this.pendingLoad = [t, at, play]; return; }
    const after = () => {
      this.ready = true;
      this.w.getDuration((ms) => { this.d = ms / 1000; if (S?.current?.uid === t.uid && !S.current.duration && this.d) send({ type: "duration", uid: t.uid, duration: this.d }); });
      if (at > 1) this.w.seekTo(at * 1000);
      play ? this.w.play() : this.w.pause();
      applyVolume();
    };
    if (!this.w) {
      const f = document.createElement("iframe");
      f.allow = "autoplay"; f.title = "SoundCloud player";
      f.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(t.url)}&auto_play=${play}${this.opts}`;
      $("scWrap").appendChild(f);
      this.w = SC.Widget(f);
      const E = SC.Widget.Events;
      this.w.bind(E.READY, after);
      this.w.bind(E.PLAY, () => { this.playing = true; $("tap").hidden = true; });
      this.w.bind(E.PAUSE, () => (this.playing = false));
      this.w.bind(E.FINISH, () => { this.playing = false; onEnded(); });
      this.w.bind(E.PLAY_PROGRESS, (e) => { this.pos = e.currentPosition / 1000; this.posAt = performance.now(); });
      this.w.bind(E.ERROR, () => onError());
    } else {
      this.ready = false; this.pos = at; this.posAt = performance.now();
      this.w.load(t.url, { auto_play: play, visual: true, hide_related: true, show_comments: false, show_reposts: false, show_teaser: false, buying: false, sharing: false, download: false, callback: after });
    }
  },
  play() { this.w?.play(); }, pause() { this.w?.pause(); }, stop() { this.w?.pause(); },
  seek(s) { this.w?.seekTo(s * 1000); this.pos = s; this.posAt = performance.now(); },
  time() { return this.playing ? this.pos + (performance.now() - this.posAt) / 1000 : this.pos; },
  dur() { return this.d; },
  isPlaying() { return this.playing; }, isBusy() { return !this.ready; },
  vol(v) { this.w?.setVolume(v); },
};

// free (Creative Commons) songs: a plain audio file
const AP = {
  a: null,
  el() {
    if (this.a) return this.a;
    const a = this.a = new Audio(); a.preload = "auto";
    a.onended = () => onEnded(); a.onerror = () => { if (a.getAttribute("src")) onError(); };
    a.onplaying = () => { $("tap").hidden = true; };
    applyVolume(); return a;
  },
  load(t, at, play) {
    const a = this.el(); a.src = t.url;
    a.addEventListener("loadedmetadata", () => { try { a.currentTime = at || 0; } catch {} }, { once: true });
    if (play) a.play().catch(() => {});
  },
  play() { this.a?.play().catch(() => {}); }, pause() { this.a?.pause(); }, stop() { this.a?.pause(); },
  seek(s) { if (this.a) this.a.currentTime = s; },
  time() { return this.a?.currentTime || 0; }, dur() { return this.a?.duration || 0; },
  isPlaying() { return !!this.a && !this.a.paused && this.a.readyState > 2; }, isBusy() { return !this.a || (!this.a.paused && this.a.readyState < 3); },
  vol(v) { if (this.a) this.a.volume = Math.max(0, Math.min(1, v / 100)); },
  rate(r) { if (this.a && this.a.playbackRate !== r) this.a.playbackRate = r; },
};

let active = null, loadedUid = null, loadedAt = 0, lastDrift = 0, stuckSince = 0, idleSince = 0, retried = null;
const onEnded = () => { if (S?.current && loadedUid === S.current.uid) send({ type: "ended", uid: S.current.uid, len: active?.dur() || 0 }); };
let startedSent = null;
const onError = () => { if (S?.current && loadedUid === S.current.uid) send({ type: "error", uid: S.current.uid }); };

function applySync(force) {
  if (!joined || !S) return;
  const t = S.current;
  if (!t || S.loading || t.source === "pending") { if (active && loadedUid) { active.stop(); loadedUid = null; } return; }
  const A = t.source === "sc" ? SCP : t.source === "ia" ? AP : YTP;
  if (A === YTP && !YTP.ready) return;
  if (active !== A) { active?.stop(); active = A; $("ytWrap").hidden = A !== YTP; $("scWrap").hidden = A !== SCP; }
  const want = expectedPos();
  if (A === YTP && (S.settings.fx?.xfade || t.fade != null || S.queue[0]?.fade != null || S.upNext)) secondYT();
  if (loadedUid !== t.uid) {
    // this song started by fading in: keep the last one going on the other player while it fades out
    const f = S.fade && S.fade.to === t.uid && Date.now() - (S.fade.at || 0) < 4000 + S.fade.secs * 1000 ? S.fade.secs : 0;
    if (f && A === YTP && active === YTP && YTP.isPlaying() && spareWorks() && S.playing) { crossTo(t, want, f); return; }
    // no crossfade, but the next song is already loaded on the spare player: switch to it at once
    if (A === YTP && active === YTP && preload && preload.id === t.id && preload.ready && S.playing && !fading) { crossTo(t, want, 0); return; }
    if (fading) { clearInterval(fading); fading = null; for (const P of [YTP_FIRST, YT2]) if (P && P !== YTP) { P.stop(); P.mul = 1; } YTP.mul = 1; applyVolume(); }
    dropPreload(); if (A === YTP) { YTP.mul = 1; applyVolume(); }
    loadedUid = t.uid; loadedAt = Date.now(); idleSince = 0; A.load(t, want, S.playing); if (A.rate) A.rate(roomSpeed()); return;
  }
  if (A.rate) A.rate(roomSpeed());
  // a new song: the room's clock waits for the first player to really start, so nobody skips the start to catch up
  if (S.starting && S.playing) {
    if (A.isPlaying()) { if (startedSent !== t.uid) { startedSent = t.uid; send({ type: "started", uid: t.uid, at: A.time() }); } }
    else if (!A.isBusy() && Date.now() - loadedAt > 1500) A.play();
    return;
  }
  if (Date.now() - loadedAt < 1500) return;
  const tol = A === SCP ? 2 : 1.3;
  if (S.playing) {
    if (!A.isPlaying() && !A.isBusy()) A.play();
    else if (!A.isPlaying()) {
      idleSince = idleSince || Date.now();
      const stuck = Date.now() - idleSince;
      if (A === YTP && YTP.st === -1 && stuck > 3000) A.play();
      if (stuck > (A === YTP && YTP.st === 3 ? 15000 : 9000) && retried !== t.uid) { retried = t.uid; loadedUid = null; idleSince = 0; return; } // load it once more
    }
    if (A.isPlaying()) idleSince = 0;
    lastDrift = A.isPlaying() ? A.time() - want : 0;
    if (A.isPlaying() && Math.abs(lastDrift) > tol) A.seek(want + (A === YTP ? 0.15 : 0.3));
  } else {
    idleSince = 0;
    if (A.isPlaying()) A.pause();
    if (force && Math.abs(A.time() - want) > 1) A.seek(want);
    lastDrift = 0;
  }
}
// the position everyone should hear right now, read from the real player when we can
function playerPos() {
  const t = S?.current;
  if (active && t && loadedUid === t.uid && active.isPlaying()) return active.time();
  return expectedPos();
}

/* ---------------- volume ---------------- */
let volume = Number(store.get("am-vol", 80)), muted = store.get("am-muted", "0") === "1";
function applyVolume() {
  const v = muted ? 0 : volume;
  YTP_FIRST.vol(v); if (YT2) YT2.vol(v); SCP.vol(v); AP.vol(v);
  $("vol").value = volume;
  $("vol").style.background = "";
  setIcon($("muteBtn").querySelector("svg"), muted || volume === 0 ? "mute" : volume < 40 ? "volLow" : "vol");
}
$("vol").oninput = (e) => { volume = +e.target.value; muted = false; store.set("am-vol", volume); store.set("am-muted", "0"); applyVolume(); };
$("muteBtn").onclick = () => { muted = !muted; store.set("am-muted", muted ? "1" : "0"); applyVolume(); toast(muted ? "Muted, just for you" : "Sound on"); };

/* ---------------- poster vs video (per person) ---------------- */
let showVideo = store.get("am-video", "0") === "1";
function applyVideoMode() {
  document.body.classList.toggle("novideo", !showVideo);
  setIcon($("videoBtn").querySelector("svg"), showVideo ? "video" : "videoOff");
  $("videoBtn").classList.toggle("on", showVideo);
  $("videoBtn").title = showVideo ? "Hide video (saves graphics)" : "Show video (uses more graphics)";
}
/* ---------------- visuals (loaded only when you pick one) ---------------- */
const VIS_NAMES = { off: "Off", scope: "Oscilloscope", tunnel: "Tunnel", galaxy: "Galaxy", dancers: "Dancers" };
let visMod = null, visMode = store.get("am-vis", "off");
if (!VIS_NAMES[visMode]) visMode = "off"; // older names (bars, orb, dancer)
async function setVis(m, quiet) {
  visMode = m; store.set("am-vis", m);
  document.body.classList.toggle("vis-on", m !== "off");
  $("visBtn").classList.toggle("on", m !== "off");
  if (m !== "off" && showVideo) { showVideo = false; store.set("am-video", "0"); applyVideoMode(); } // one or the other
  if (m === "off" && !visMod) return;
  try { visMod = visMod || (await import("/js/visuals.js")); visMod.set(m); }
  catch (e) { console.error(e); toast("Visuals need graphics acceleration"); return; }
  if (!quiet && m !== "off") setTimeout(() => { const st = visMod.status(); toast(st.live ? "Visuals react to the music itself: 808s, kicks, build-ups, drops" : window.asenaAudio ? "Visuals: listening…" : "Visuals follow the song (the desktop app hears the actual sound)"); }, 1500);
  if (!quiet && m === "dancers") setTimeout(() => toast("Drag to spin, scroll to zoom, right-drag to move"), 3200);
}
// The visuals panel: pick a visual, its colour, and (for dancers) who to show and your own dancer, all in one place.
// It stays open while you try things.
const VIS_ICONS = {
  off: '<circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/>',
  scope: '<path d="M2 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0 2 3 2 3"/>',
  tunnel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2"/>',
  galaxy: '<path d="M12 12c0-2 3-3 4.5-1.5S17 16 13 16.5 6 14 6.5 10 12 4 16 5"/><circle cx="12" cy="12" r="1.2"/>',
  dancers: '<circle cx="12" cy="4.5" r="2"/><path d="M12 7v7l-3 6M12 14l3 6M7 9l5 1 5-3"/>',
};
const VIS_THEMES = [["phosphor", "Phosphor", "#39ff9a"], ["neon", "Neon", "#b05cff"], ["ice", "Ice", "#5cd6ff"], ["sunset", "Sunset", "#ff6a3d"], ["rainbow", "Rainbow", "conic-gradient(#ff5c5c,#ffd23f,#39ff9a,#5cd6ff,#b05cff,#ff5c5c)"]];
function openVisPanel() {
  const el = document.createElement("div");
  el.className = "vis-panel";
  const render = async () => {
    const th = store.get("am-vis-theme", "phosphor"), who = store.get("am-vis-who", "everyone"), look = store.json("am-dancer", {});
    const st = visMod && visMode !== "off" ? visMod.status() : null;
    const how = !st ? "" : st.live ? "Reacting to the music: 808s, kicks, build-ups, drops" : window.asenaAudio ? "Listening…" : "Following the song (the desktop app hears the real sound)";
    const nStick = visMod ? await visMod.stickerCount() : 0;
    el.innerHTML = `
      <div class="vp-head"><b>Visuals</b>${how ? `<span class="vp-live ${st && st.live ? "on" : ""}">${esc(how)}</span>` : ""}</div>
      <div class="vp-tiles">${Object.keys(VIS_NAMES).map((m) => `<button class="vp-tile ${visMode === m ? "on" : ""}" data-vis="${m}" aria-pressed="${visMode === m}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${VIS_ICONS[m]}</svg><span>${VIS_NAMES[m]}</span></button>`).join("")}</div>
      ${visMode === "off" ? "" : `
      <div class="vp-row"><span class="vp-l">Colour</span><div class="vp-sw">${VIS_THEMES.map(([v, l, c]) => `<button class="${th === v ? "on" : ""}" data-theme="${v}" title="${l}" aria-label="${l}" style="background:${c}"></button>`).join("")}</div></div>`}
      ${visMode === "dancers" ? `
      <div class="vp-row"><span class="vp-l">Show</span><div class="seg">${[["everyone", "Everyone"], ["me", "Just me"], ["others", "Others"]].map(([v, l]) => `<button type="button" class="${who === v ? "on" : ""}" data-who="${v}">${l}</button>`).join("")}</div></div>
      <div class="vp-row"><span class="vp-l">My face</span><div class="seg">${[["photo", "Photo"], ["clown", "Clown"], ["robot", "Robot"], ["plain", "Plain"]].map(([v, l]) => `<button type="button" class="${(look.mask || "photo") === v ? "on" : ""}" data-mask="${v}">${l}</button>`).join("")}</div></div>
      <button class="btn sm vp-wide" data-look>${icon("edit")}Body &amp; colours of my dancer…</button>` : ""}
      <div class="vp-row vp-pics"><span class="vp-l">Pictures &amp; GIFs</span><div class="vp-btns"><button class="btn sm" data-pic>${icon("image")}Add</button><button class="btn sm" data-giphy>${icon("gif")}GIPHY</button>${nStick ? `<button class="btn sm ghost" data-clear title="Remove all">${icon("trash")}${nStick}</button>` : ""}</div></div>`;
  };
  el.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.vis) { await setVis(b.dataset.vis, true); }
    else if (b.dataset.theme) store.set("am-vis-theme", b.dataset.theme);
    else if (b.dataset.who) store.set("am-vis-who", b.dataset.who);
    else if (b.dataset.mask) { const L = store.json("am-dancer", {}); L.mask = b.dataset.mask; store.set("am-dancer", JSON.stringify(L)); send({ type: "look", look: L }); }
    else if ("look" in b.dataset) { closePop(); return openLook(); }
    else if ("pic" in b.dataset) { closePop(); return $("faceIn").click(); }
    else if ("giphy" in b.dataset) { closePop(); return pickGiphySticker(); }
    else if ("clear" in b.dataset) { visMod = visMod || (await import("/js/visuals.js")); await visMod.clearStickers(); toast("Pictures removed"); }
    await render(); place();
  };
  // keep it sitting just above the button as it grows or shrinks
  const place = () => { const r = $("visBtn").getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight; el.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + "px"; el.style.top = Math.max(8, r.top - h - 10) + "px"; };
  render().then(() => popover($("visBtn"), el, { above: true }));
  clearInterval(el._t); el._t = setInterval(() => { if (!el.isConnected) return clearInterval(el._t); const s = el.querySelector(".vp-live"); if (s && visMod) { const st = visMod.status(); s.classList.toggle("on", st.live); } }, 1000);
}
$("visBtn").onclick = () => (openPop && openPop.classList.contains("vis-panel") ? closePop() : openVisPanel());
$("faceIn").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  visMod = visMod || (await import("/js/visuals.js"));
  const err = await visMod.addSticker(f);
  toast(err || "Added. It floats over the visuals and moves with the music");
  if (!err && visMode === "off") setVis("scope", true);
};
async function pickGiphySticker() {
  const q = await ask("Search GIPHY", "", "Search"); if (!q) return;
  const r = await (await fetch("/api/gifs?q=" + encodeURIComponent(q), { headers: { "x-token": S?.you?.token || "" } })).json().catch(() => ({}));
  const list = (r.gifs || []).slice(0, 18);
  if (!list.length) return toast(r.error || "No GIFs for that");
  const ov = document.createElement("div"); ov.className = "overlay";
  ov.innerHTML = `<div class="modal" style="max-width:560px"><h2 style="font-size:1.3rem">Pick a GIF</h2><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-height:60vh;overflow:auto">${list.map((g, i) => `<button class="ib" data-g="${i}" style="width:100%;height:auto;padding:0;border-radius:10px;overflow:hidden"><img src="${esc(g.preview)}" alt="${esc(g.title || "")}" style="width:100%;display:block"></button>`).join("")}</div><div style="text-align:right;margin-top:10px"><button class="btn ghost" data-x>Close</button></div><div class="muted" style="font-size:.7rem;margin-top:6px">Powered by GIPHY</div></div>`;
  ov.onclick = async (e) => {
    if (e.target === ov || e.target.closest("[data-x]")) return ov.remove();
    const b = e.target.closest("[data-g]"); if (!b) return;
    ov.remove(); visMod = visMod || (await import("/js/visuals.js"));
    const err = await visMod.addSticker(list[+b.dataset.g].url); toast(err || "Added");
    if (!err && visMode === "off") setVis("scope", true);
  };
  document.body.appendChild(ov);
}
// your dancer: body, colours, mask. Saved here, sent to the room so everyone sees it, and it comes with you.
function openLook() {
  const L = { build: 1, height: 1, head: 1, skin: "#c68e6a", shirt: "#8b5cf6", pants: "#22222c", shoes: "#f2f2f2", mask: "photo", ...store.json("am-dancer", {}) };
  const ov = document.createElement("div"); ov.className = "overlay";
  const slider = (k, label, a, b) => `<label>${label}<input type="range" min="${a}" max="${b}" step="0.01" value="${L[k]}" data-k="${k}"></label>`;
  const color = (k, label) => `<label>${label}<input type="color" value="${L[k]}" data-k="${k}"></label>`;
  ov.innerHTML = `<form class="modal" style="max-width:460px"><h2 style="font-size:1.35rem">Your dancer</h2>
    <div class="look-grid">${slider("build", "Build (slim ↔ big)", 0.75, 1.7)}${slider("height", "Height", 0.8, 1.2)}${slider("head", "Head size", 0.85, 1.5)}<span></span>
      ${color("skin", "Skin")}${color("shirt", "Shirt")}${color("pants", "Pants")}${color("shoes", "Shoes")}</div>
    <div style="margin-top:12px"><div class="muted" style="font-size:.82rem;margin-bottom:6px">Face</div><div class="mask-pick">${[["photo", "My photo"], ["clown", "Clown"], ["robot", "Robot"], ["plain", "Plain"]].map(([v, l]) => `<button type="button" class="btn sm ${L.mask === v ? "on" : ""}" data-mask="${v}">${l}</button>`).join("")}</div></div>
    <p class="muted" style="font-size:.8rem;margin:10px 0 0">Everyone in the room sees your dancer, and it comes with you to friends' rooms.</p>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button type="button" class="btn ghost" data-x>Close</button><button class="btn primary">Save</button></div></form>`;
  const save = (close) => { store.set("am-dancer", JSON.stringify(L)); send({ type: "look", look: L }); if (close) ov.remove(); };
  const live = debounce(() => save(false), 250); // see it change while you drag
  ov.addEventListener("input", (e) => { const k = e.target.dataset.k; if (!k) return; L[k] = e.target.type === "range" ? +e.target.value : e.target.value; live(); });
  ov.onclick = (e) => {
    const m = e.target.closest("[data-mask]"); if (m) { L.mask = m.dataset.mask; ov.querySelectorAll("[data-mask]").forEach((b) => b.classList.toggle("on", b === m)); live(); }
    if (e.target === ov || e.target.closest("[data-x]")) ov.remove();
  };
  ov.querySelector("form").onsubmit = (e) => { e.preventDefault(); save(true); toast("Dancer saved"); };
  document.body.appendChild(ov);
  if (visMode !== "dancers") setVis("dancers", true);
}
visMode = "off"; // not restored on start: visuals (and their memory) only run once you pick one
$("videoBtn").onclick = () => { if (!showVideo && visMode !== "off") setVis("off", true); showVideo = !showVideo; store.set("am-video", showVideo ? "1" : "0"); applyVideoMode(); toast(showVideo ? "Video on" : "Video off: poster only, lighter on your PC"); };

/* ---------------- progress + seek ---------------- */
let seeking = false;
const curDur = () => S?.current?.duration || active?.dur() || 0;
function seekFrac(e) { const r = $("seek").getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); }
$("seek").addEventListener("pointermove", (e) => { const d = curDur(); if (!d) return; const f = seekFrac(e); $("tip").style.left = f * 100 + "%"; $("tip").textContent = fmt(f * d); if (seeking) paintProgress(f * d, d); });
$("seek").addEventListener("pointerdown", (e) => { if (!can() || !curDur()) return; seeking = true; $("seek").setPointerCapture(e.pointerId); paintProgress(seekFrac(e) * curDur(), curDur()); });
$("seek").addEventListener("pointerup", (e) => { if (!seeking) return; seeking = false; send({ type: "seek", to: seekFrac(e) * curDur() }); });
function paintProgress(pos, dur) {
  const f = dur ? Math.min(1, pos / dur) : 0;
  $("fill").style.width = f * 100 + "%"; $("knob").style.left = f * 100 + "%";
  $("tCur").textContent = fmt(pos); $("tDur").textContent = fmt(dur);
}

/* ---------------- the room's sound: speed, pitch, bass / EQ / reverb, crossfade ---------------- */
let fxSent = "";
const FXD = { speed: 1, pitch: true, bass: 0, mid: 0, treble: 0, reverb: 0, xfade: 0 };
const fxNow = () => ({ ...FXD, ...((S && S.settings && S.settings.fx) || {}) });
const fxActive = () => { const f = fxNow(); return f.speed !== 1 || f.bass || f.mid || f.treble || f.reverb || f.xfade; };
const SPEEDS = [[0.8, "Slowed"], [0.9, "A bit slow"], [1, "Normal"], [1.1, "A bit fast"], [1.25, "Sped up"]];
function openFxPanel() {
  const el = document.createElement("div"); el.className = "vis-panel fx-panel";
  const sl = (k, label, min, max, step, fmtv) => `<label class="fx-sl"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" data-fx="${k}" ${can() ? "" : "disabled"}><b data-v="${k}"></b></label>`;
  el.innerHTML = `<div class="vp-head"><b>Sound</b><span class="vp-live">${can() ? "Changes it for everyone in the room" : "Only the host or a DJ can change this"}</span></div>
    <div class="vp-row"><span class="vp-l">Speed</span><div class="seg fx-speed">${SPEEDS.map(([v, l]) => `<button type="button" data-speed="${v}" ${can() ? "" : "disabled"}>${l}</button>`).join("")}</div></div>
    ${sl("speed", "Exact speed", 0.5, 1.5, 0.01)}
    <label class="toggle fx-pitch"><input type="checkbox" data-fx="pitch" ${can() ? "" : "disabled"}><i></i><span>Pitch follows speed<small>The classic "slowed" sound: slower and deeper. Off: same pitch, just slower. Desktop app.</small></span></label>
    <div class="fx-sub">Bass, EQ and reverb play in the desktop app (a browser or phone can't change YouTube's sound).</div>
    ${sl("bass", "Bass", -12, 12, 1)}${sl("mid", "Mids", -12, 12, 1)}${sl("treble", "Treble", -12, 12, 1)}${sl("reverb", "Reverb", 0, 100, 1)}
    ${sl("xfade", "Crossfade between songs", 0, 12, 1)}
    <div class="vp-btns" style="justify-content:space-between"><span class="muted" style="font-size:.74rem">Crossfade: the next song fades in while this one fades out.</span>${can() ? '<button class="btn sm ghost" data-reset>Reset</button>' : ""}</div>`;
  const fmt = { speed: (v) => "×" + (+v).toFixed(2), bass: (v) => (v > 0 ? "+" : "") + v + " dB", mid: (v) => (v > 0 ? "+" : "") + v + " dB", treble: (v) => (v > 0 ? "+" : "") + v + " dB", reverb: (v) => v + "%", xfade: (v) => (+v ? v + " s" : "off") };
  const paint = () => {
    const f = fxNow();
    el.querySelectorAll("input[data-fx]").forEach((i) => { const k = i.dataset.fx; if (i.type === "checkbox") i.checked = !!f[k]; else if (document.activeElement !== i) i.value = f[k]; const b = el.querySelector(`[data-v="${k}"]`); if (b) b.textContent = fmt[k](i.type === "checkbox" ? 0 : i.value); });
    el.querySelectorAll("[data-speed]").forEach((b) => b.classList.toggle("on", Math.abs(+b.dataset.speed - f.speed) < 0.005));
  };
  const push = debounce((k, v) => send({ type: "fx", fx: { [k]: v } }), 150);
  el.addEventListener("input", (e) => { const k = e.target.dataset.fx; if (!k) return; const v = e.target.type === "checkbox" ? e.target.checked : +e.target.value; const b = el.querySelector(`[data-v="${k}"]`); if (b) b.textContent = fmt[k](v); push(k, v); });
  el.onclick = (e) => {
    const s = e.target.closest("[data-speed]"); if (s) { send({ type: "fx", fx: { speed: +s.dataset.speed } }); return; }
    if (e.target.closest("[data-reset]")) send({ type: "fx", fx: { reset: true } });
  };
  paint(); popover($("fxBtn"), el, { above: true });
  const iv = setInterval(() => { if (!el.isConnected) return clearInterval(iv); paint(); }, 500);
}
$("fxBtn").onclick = () => (openPop && openPop.classList.contains("fx-panel") ? closePop() : openFxPanel());

/* ---------------- the one clock (4 Hz) ---------------- */
let tick = 0;
setInterval(() => {
  if (!S || !joined) return;
  if (tick++ % 2 === 0) applySync(false);
  const t = S.current, pos = playerPos(), dur = curDur();
  if (t && !t.duration && active?.dur() > 0 && loadedUid === t.uid && !t._durSent) { t._durSent = true; send({ type: "duration", uid: t.uid, duration: active.dur() }); }
  if (!seeking) paintProgress(t ? pos : 0, t ? dur : 0);
  lyricsTick(pos);
  if (window.asenaAudio && asenaAudio.fx && S.settings.fx) { const k = JSON.stringify(S.settings.fx) + (t ? t.uid : ""); if (k !== fxSent) { fxSent = k; asenaAudio.fx(S.settings.fx); } }
  $("fxBtn").classList.toggle("on", fxActive());
  if (tick % 4 === 0) preloadNext();
  const ok = active && active.isPlaying();
  if (S.playing && t && !S.loading && !ok) { if (!stuckSince) stuckSince = Date.now(); if (Date.now() - stuckSince > 3500) $("tap").hidden = false; }
  else { stuckSince = 0; $("tap").hidden = true; }
  if (!S.playing || !t) setSync("good", "in sync");
  else if (!ok) setSync("", "loading");
  else { const ms = Math.round(Math.abs(lastDrift) * 1000); setSync(ms < 700 ? "good" : "", ms < 700 ? `in sync · ${Math.round(bestRtt)} ms` : "catching up"); }
}, 250);
$("tapBtn").onclick = () => { active?.play(); applySync(true); };

/* ---------------- visualizer: 30 fps, only while visible and playing ---------------- */
const viz = $("viz"), vctx = viz.getContext("2d");
const BARS = 64, lv = new Float32Array(BARS), ph = Array.from({ length: BARS }, () => Math.random() * 6.28);
let energy = 0, lastFrame = 0, vizColor = "#ece8df";
function vizFrame(ts) {
  if (ts - lastFrame < 33) return requestAnimationFrame(vizFrame);
  lastFrame = ts;
  const off = document.hidden || document.body.classList.contains("lite") || document.body.classList.contains("no-viz");
  const on = !off && S?.playing && active?.isPlaying() && !muted;
  energy += ((on ? 1 : 0) - energy) * 0.08;
  // nothing to draw: check again in a moment instead of every screen refresh
  if (off || (energy < 0.01 && !on)) { if (viz._drawn) { vctx.clearRect(0, 0, viz.width, viz.height); viz._drawn = false; } return setTimeout(() => requestAnimationFrame(vizFrame), 400); }
  requestAnimationFrame(vizFrame);
  viz._drawn = true;
  const w = viz.clientWidth, h = viz.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (viz.width !== Math.round(w * dpr)) { viz.width = Math.round(w * dpr); viz.height = Math.round(h * dpr); }
  vctx.setTransform(dpr, 0, 0, dpr, 0, 0); vctx.clearRect(0, 0, w, h);
  const t = ts / 1000, beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 4)), 8);
  vctx.fillStyle = vizColor;
  const bw = w / BARS;
  for (let i = 0; i < BARS; i++) {
    const c = 1 - Math.abs(i / BARS - 0.5) * 1.3;
    const n = (Math.sin(t * 3.1 + ph[i]) + Math.sin(t * 5.3 + ph[i] * 2) + Math.sin(t * 1.4 + i * 0.4)) / 3;
    const target = energy * (0.15 + 0.5 * c * (0.5 + 0.5 * n) + 0.3 * beat * c) + 0.04;
    lv[i] += (target - lv[i]) * 0.3;
    const bh = Math.max(2, lv[i] * h);
    vctx.globalAlpha = 0.35 + 0.55 * lv[i];
    vctx.fillRect(i * bw + bw * 0.25, h - bh, bw * 0.5, bh);
  }
}
requestAnimationFrame(vizFrame);
