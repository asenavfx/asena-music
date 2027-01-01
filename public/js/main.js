"use strict";
/* Asena Music · startup */

hydrateIcons();
applyLook();
applyVideoMode();
applyVolume();

function renderUpdate() {
  const u = S?.app?.update, bar = $("updateBar");
  if (!u) { bar.hidden = true; return; }
  const html = u.state === "ready" ? `<span>${icon("spark")}<b>Asena Music ${esc(u.version)}</b> is ready.</span><button class="btn sm primary" id="updGo">Restart to update</button><button class="ib sm" id="updX" aria-label="Later">${icon("x")}</button>`
    : u.state === "downloading" ? `<span>${icon("refresh")}Downloading Asena Music ${esc(u.version)}… ${u.percent || 0}%</span>`
    : `<span>${icon("spark")}<b>Asena Music ${esc(u.version)}</b> is out.</span><button class="btn sm primary" id="updGo">Download</button><button class="ib sm" id="updX" aria-label="Later">${icon("x")}</button>`;
  if (bar._h !== html && !bar._closed) { bar.innerHTML = html; bar._h = html; bar.hidden = false; }
}
document.addEventListener("click", (e) => {
  if (e.target.closest("#updGo")) { send({ type: "installUpdate" }); toast(S?.app?.update?.state === "ready" ? "Restarting…" : "Opening the download page"); }
  if (e.target.closest("#updX")) { $("updateBar").hidden = true; $("updateBar")._closed = true; }
});
// the Android app shows what's playing in its notification (keeps playing with the screen off)
function appBridge() {
  const A = window.AsenaApp; if (!A || !S) return;
  const t = S.current, k = (t ? t.title + "|" + (t.author || "") : "") + "|" + !!S.playing;
  if (appBridge.k === k) return; appBridge.k = k;
  try { A.nowPlaying(t ? t.title : (S.settings.roomName || "Asena Music"), t ? (t.author || S.settings.roomName || "") : "Nothing playing yet", !!(S.playing && t)); } catch {}
}
// visiting a friend's room in the desktop app: tell your own app what's playing (your Discord status)
let roomLink = null;
function deskBridge(force) {
  const D = window.asenaDesktop; if (!D || !S || !joined) return;
  const t = S.current, k = (t ? t.uid || t.title : "") + "|" + !!S.playing;
  if (!force && deskBridge.k === k) return; deskBridge.k = k;
  try {
    D.nowPlaying(t ? { title: t.title, author: t.artist || t.author || "", thumb: t.art || thumbOf(t), duration: t.duration || 0, position: expectedPos(), playing: !!S.playing,
      url: t.source === "yt" ? "https://youtu.be/" + t.id : t.url || "", link: roomLink || "", roomName: S.settings.roomName || "a friend's room", listeners: (S.people || []).length } : { title: "", playing: false });
  } catch {}
}
setInterval(() => deskBridge(true), 15e3);
on("state", (m) => {
  S = m;
  if (S.you && S.you.name && S.you.name !== myName && (S.you.host || store.get("am-carried") === "1")) { myName = S.you.name; store.set("am-name", myName); }
  renderUpdate();
  appBridge();
  deskBridge();
  document.body.classList.toggle("playing", S.playing && !!S.current);
  renderListen();
  renderRoom();
  if (view === "library") renderLibrary();
  if (libOpen && view === "library") openPlaylist(libOpen, true);
  applySync(true);
  if (phoneRoom && !appBridge.home) { appBridge.home = true; go("discover"); } // your own room on the phone opens on search
  if (pendingPl) { const id = pendingPl; pendingPl = null; go("library"); openPlaylist(id); }
});
on("denied", (m) => {
  joined = false; ws.onclose = null;
  const ov = document.createElement("div"); ov.className = "overlay";
  ov.innerHTML = `<div class="modal" style="text-align:center"><h2>Door's shut</h2><p>${esc(m.reason)}</p><button class="btn primary" onclick="location.reload()">Try again</button></div>`;
  document.body.appendChild(ov);
});

/* shared playlist links: /#pl=<id> */
let pendingPl = (location.hash.match(/pl=([\w]+)/) || [])[1] || null;

/* ---------------- join ---------------- */
on("preview", (p) => {
  if (joined) { roomLink = p.link || roomLink; return; } // reconnected: the door is gone already
  $("joinRoom").textContent = p.roomName; $("joinTag").textContent = p.tagline || "";
  $("joinCount").textContent = p.count ? `${p.count} ${p.count === 1 ? "person is" : "people are"} listening` : "You're the first one here";
  if (p.current) { $("joinNow").hidden = false; $("joinNow").innerHTML = `<img src="${esc(thumbOf(p.current))}" alt=""><div><div class="live">● Now playing</div><b>${esc(p.current.title)}</b><div class="muted">${esc(p.current.author || "")}</div></div>`; }
  roomLink = p.link || roomLink;
  const A = window.AsenaApp;
  if (isDesktop && hostKey && (myName || p.hostNamed)) return doJoin(); // your own room: your account, no door
  if (isDesktop && myName && store.get("am-carried") === "1") return doJoin(); // visiting a friend from the app: you're already you
  if (A && A.getName) { // the Android app remembers who you are
    let n = ""; try { n = A.getName() || ""; const col = A.getColor && A.getColor(); if (COLORS.includes(col)) { myColor = col; store.set("am-color", col); } } catch {}
    if (n) $("nameInput").value = n;
    if (n || phoneRoom) return doJoin(); // your own room: no door
    return;
  }
  if (myName && store.get("am-joined") === "1") return doJoin(); // this browser has joined before: no need to ask again
});
$("colorPick").innerHTML = COLORS.map((c) => `<button type="button" class="sw ${c === myColor ? "on" : ""}" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("");
$("colorPick").onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; myColor = b.dataset.c; store.set("am-color", myColor); $$("#colorPick .sw").forEach((x) => x.classList.toggle("on", x === b)); };
$("nameInput").value = myName;
function joinAvPreview() { if (!$("joinAv")) return; const src = myAvatarPreview || myAvatar; $("joinAv").innerHTML = src ? `<img src="${esc(src)}" alt="Your photo">` : "+"; }
joinAvPreview();
$("joinAv").onclick = () => $("joinAvIn").click();
$("joinAvIn").onchange = async (e) => { const f = e.target.files[0]; if (f) { await pickAvatar(f); joinAvPreview(); } };
$("joinForm").onsubmit = (e) => { e.preventDefault(); doJoin(); };
function doJoin() {
  myName = ($("nameInput").value.trim() || myName || "guest" + Math.floor(Math.random() * 999)).slice(0, 24);
  store.set("am-name", myName); store.set("am-joined", "1");
  try { window.AsenaApp?.setName?.(myName); window.AsenaApp?.setColor?.(myColor); } catch {}
  joined = true;
  $("joinOverlay").remove();
  hello();
  if (pendingAvatar) setTimeout(() => { const b = pendingAvatar; pendingAvatar = null; uploadAvatar(b); }, 900);
  else if (!myAvatar && store.get("am-carry-av", "")) // your photo from your own room
    setTimeout(() => fetch(store.get("am-carry-av")).then((r) => r.blob()).then((b) => uploadAvatar(b)).catch(() => {}), 900);
  applyVolume();
  try { new (window.AudioContext || window.webkitAudioContext)().resume(); } catch {}
}
setTimeout(() => $("nameInput")?.focus(), 200);

/* ---------------- keyboard ---------------- */
document.addEventListener("keydown", (e) => {
  if (!joined || e.target.closest("input,textarea,select") || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === " ") { e.preventDefault(); $("playBtn").click(); }
  else if (k === "m") $("muteBtn").click();
  else if (k === "l") $("lyricsBtn").click();
  else if (k === "v") $("videoBtn").click();
  else if (k === "/") { e.preventDefault(); go("discover"); $("q").focus(); }
  else if ((k === "arrowright" || k === "arrowleft") && can() && S?.current) send({ type: "seek", to: Math.max(0, expectedPos() + (k === "arrowright" ? 10 : -10)) });
  else if (k === "arrowup") { e.preventDefault(); volume = Math.min(100, volume + 5); store.set("am-vol", volume); applyVolume(); }
  else if (k === "arrowdown") { e.preventDefault(); volume = Math.max(0, volume - 5); store.set("am-vol", volume); applyVolume(); }
});


// phones: installable (Add to Home screen). Only on https (public link) or localhost.
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("/sw.js").catch(() => {});
YTP.init();
SCP.init();
connect();
window.amStarted = true; // index.html takes the "Connecting…" screen away
