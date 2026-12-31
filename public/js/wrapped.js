"use strict";
/* Asena Music · Wrapped (week / month / year, you or the whole room) + YouTube history import */

const WR = { kind: "month", scope: "me", data: null, i: 0, timer: null, paused: false, el: null, raf: 0 };
const SLIDE_MS = 6500;
// slides take their colours from the look you picked: same background, a little more of the accent each time
const TINTS = [6, 14, 9, 18, 7, 12, 16, 8, 11];
const hourLabel = (h) => (h === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? h + " am" : h - 12 + " pm");
const img = (u) => (u ? `/api/img?u=${encodeURIComponent(u)}` : "/brand/icon.png");

async function openWrapped(kind, scope) {
  if (kind) WR.kind = kind; if (scope) WR.scope = scope;
  closeWrapped();
  const el = document.createElement("div");
  el.className = "wrapped";
  el.innerHTML = `<div class="wr-top"><div class="wr-bars"></div>
      <div class="wr-tools">
        <div class="seg wr-seg">${[["week", "Week"], ["month", "Month"], ["year", "Year"]].map(([k, n]) => `<button data-wk="${k}" class="${WR.kind === k ? "on" : ""}">${n}</button>`).join("")}</div>
        <div class="seg wr-seg">${[["me", "You"], ["room", "Room"]].map(([k, n]) => `<button data-ws="${k}" class="${WR.scope === k ? "on" : ""}">${n}</button>`).join("")}</div>
        <button class="ib wr-x" aria-label="Close">${icon("x")}</button></div></div>
    <div class="wr-stage"><div class="wr-load"><div class="chalk-line"></div>Counting your plays</div></div>
    <button class="wr-nav prev" aria-label="Previous"></button><button class="wr-nav next" aria-label="Next"></button>`;
  document.body.appendChild(el);
  WR.el = el;
  el.querySelector(".wr-x").onclick = closeWrapped;
  el.querySelector(".prev").onclick = () => go2(WR.i - 1);
  el.querySelector(".next").onclick = () => go2(WR.i + 1);
  el.querySelectorAll("[data-wk]").forEach((b) => (b.onclick = () => openWrapped(b.dataset.wk)));
  el.querySelectorAll("[data-ws]").forEach((b) => (b.onclick = () => openWrapped(null, b.dataset.ws)));
  el.addEventListener("pointerdown", (e) => { if (e.target.closest(".wr-nav")) { WR.paused = true; WR.el.classList.add("paused"); } });
  el.addEventListener("pointerup", () => { WR.paused = false; WR.el?.classList.remove("paused"); });
  const d = await api(`/api/wrapped?kind=${WR.kind}&scope=${WR.scope}`);
  if (WR.el !== el) return;
  WR.data = d;
  buildSlides();
}
function closeWrapped() { clearTimeout(WR.timer); cancelAnimationFrame(WR.raf); WR.el?.remove(); WR.el = null; }
document.addEventListener("keydown", (e) => {
  if (!WR.el) return;
  if (e.key === "Escape") closeWrapped();
  else if (e.key === "ArrowRight") go2(WR.i + 1);
  else if (e.key === "ArrowLeft") go2(WR.i - 1);
  else if (e.key === " ") { e.preventDefault(); e.stopPropagation(); WR.paused = !WR.paused; WR.el.classList.toggle("paused", WR.paused); if (!WR.paused) schedule(); }
}, true);

function buildSlides() {
  const d = WR.data, me = d.scope === "me";
  const who = me ? "You" : "The room";
  const s = [];
  if (d.error) s.push(`<h2 class="wr-big">Hmm</h2><p>${esc(d.error)}</p>`);
  else if (d.empty) s.push(`<p class="wr-kicker">${esc(d.label)}</p><h2 class="wr-big">Nothing yet</h2><p>Play a few songs ${me ? "" : "together "}and come back. Every song counts once it plays for 15 seconds.</p>`);
  else {
    s.push(`<img class="wr-logo" src="/brand/icon.png" alt=""><p class="wr-kicker">Asena Music Wrapped</p><h2 class="wr-big wr-wipe">${esc(d.label)}</h2><p class="wr-delay">${me ? "Here's what you had on repeat." : "Here's what the whole room played."}</p>`);
    s.push(`<p class="wr-kicker">${who} listened for</p><h2 class="wr-huge"><span data-count="${d.minutes}">0</span></h2><p class="wr-unit">minutes</p><p class="wr-delay">That's ${d.plays} plays, about ${Math.max(1, Math.round(d.minutes / 60))} hour${Math.round(d.minutes / 60) === 1 ? "" : "s"}.</p>`);
    s.push(`<p class="wr-kicker">It all started with</p><img class="wr-cover" src="${img(d.firstSong.thumb)}" alt=""><h2 class="wr-mid wr-wipe">${esc(d.firstSong.title)}</h2><p>${esc(d.firstSong.author)}</p>`);
    const a = d.topArtists[0];
    s.push(`<p class="wr-kicker">${me ? "Your" : "The room's"} top artist</p><img class="wr-cover round" src="${img(a.thumb)}" alt=""><h2 class="wr-big wr-wipe">${esc(a.name)}</h2><p class="wr-delay">${Math.round(a.secs / 60)} minutes · ${a.plays} plays</p>
      <ol class="wr-list small">${d.topArtists.slice(1).map((x, i) => `<li style="--i:${i}"><b>${i + 2}</b>${esc(x.name)}<span>${Math.round(x.secs / 60)} min</span></li>`).join("")}</ol>`);
    s.push(`<p class="wr-kicker">${me ? "Your" : "The room's"} top songs</p><ol class="wr-list">${d.topSongs.map((x, i) => `<li style="--i:${i}"><b>${i + 1}</b><img src="${img(x.thumb)}" alt=""><div><strong>${esc(x.title)}</strong><em>${esc(x.author)}</em></div><span>${x.plays}×</span></li>`).join("")}</ol>`);
    s.push(`<p class="wr-kicker">The numbers</p><div class="wr-stats">
      <div><b data-count="${d.songs}">0</b><span>different songs</span></div>
      <div><b data-count="${d.artists}">0</b><span>artists</span></div>
      <div><b data-count="${d.newArtists}">0</b><span>new to ${me ? "you" : "the room"}</span></div>
      <div><b data-count="${d.slowedShare}">0</b><span>% slowed, sped up or reverb</span></div></div>`);
    s.push(`<p class="wr-kicker">Peak listening</p><h2 class="wr-big wr-wipe">${esc(d.topDay)}s</h2><p class="wr-delay">around ${hourLabel(d.topHour)}</p><div class="wr-clock" style="--h:${d.topHour}"><i></i></div>`);
    if (me && d.listenedWith.length) s.push(`<p class="wr-kicker">You listened most with</p><ol class="wr-list small">${d.listenedWith.map((x, i) => `<li style="--i:${i}"><b>${i + 1}</b>${esc(x.name)}<span>${x.mins} min together</span></li>`).join("")}</ol>`);
    if (!me && d.listeners.length) s.push(`<p class="wr-kicker">Most dedicated listeners</p><ol class="wr-list small">${d.listeners.map((x, i) => `<li style="--i:${i}"><b>${i + 1}</b>${esc(x.name)}<span>${Math.round(x.secs / 60)} min</span></li>`).join("")}</ol>${d.djs.length ? `<p class="wr-delay">Top DJ: <b>${esc(d.djs[0].name)}</b>, ${d.djs[0].plays} songs added</p>` : ""}`);
    s.push(`<p class="wr-kicker">${me ? "You are" : "This room is"}</p><h2 class="wr-big wr-wipe">${esc(d.persona.name)}</h2><p class="wr-delay">${esc(d.persona.line)}</p>`);
    s.push(`<div class="wr-card" id="wrCard">${summaryHtml(d)}</div><div class="wr-actions"><button class="btn primary" id="wrSave">${icon("save")}Save image</button><button class="btn" id="wrAgain">${icon("refresh")}Watch again</button></div>`);
  }
  WR.slides = s;
  WR.el.querySelector(".wr-bars").innerHTML = s.map(() => "<i><b></b></i>").join("");
  go2(0);
}
function summaryHtml(d) {
  return `<div class="wr-card-top"><img src="${img(d.topArtists[0].thumb)}" alt=""><div><p class="wr-kicker">${esc(d.label)} · ${d.scope === "me" ? esc(S?.you?.name || "") : esc(S?.settings.roomName || "Room")}</p><h3>${esc(d.persona.name)}</h3></div></div>
    <div class="wr-card-cols"><div><p class="wr-kicker">Top artists</p><ol>${d.topArtists.map((x) => `<li>${esc(x.name)}</li>`).join("")}</ol></div>
    <div><p class="wr-kicker">Top songs</p><ol>${d.topSongs.map((x) => `<li>${esc(x.title)}</li>`).join("")}</ol></div></div>
    <div class="wr-card-cols"><div><p class="wr-kicker">Minutes</p><b>${d.minutes.toLocaleString()}</b></div><div><p class="wr-kicker">Songs</p><b>${d.songs}</b></div></div>
    <p class="wr-brand">Asena Music</p>`;
}

function go2(i) {
  if (!WR.slides) return;
  if (i < 0) i = 0;
  if (i >= WR.slides.length) return; // stay on the summary
  WR.i = i;
  const tint = TINTS[i % TINTS.length];
  const bg = `color-mix(in srgb, var(--accent) ${tint}%, var(--bg))`, fg = "var(--accent)";
  const stage = WR.el.querySelector(".wr-stage");
  WR.el.style.setProperty("--wr-bg", bg); WR.el.style.setProperty("--wr-fg", fg);
  stage.innerHTML = `<section class="wr-slide">${WR.slides[i]}</section>`;
  WR.el.querySelectorAll(".wr-bars i").forEach((b, k) => { b.className = k < i ? "done" : k === i ? "on" : ""; });
  countUp(stage);
  stage.querySelector("#wrSave")?.addEventListener("click", saveCard);
  stage.querySelector("#wrAgain")?.addEventListener("click", () => go2(0));
  schedule();
}
function schedule() {
  clearTimeout(WR.timer);
  if (WR.i >= WR.slides.length - 1) return;
  const bar = WR.el.querySelector(".wr-bars i.on b");
  if (bar) { bar.style.animation = "none"; void bar.offsetWidth; bar.style.animation = `wrBar ${SLIDE_MS}ms linear forwards`; }
  WR.timer = setTimeout(function tick() { if (WR.paused) { WR.timer = setTimeout(tick, 200); return; } go2(WR.i + 1); }, SLIDE_MS);
}
function countUp(root) {
  cancelAnimationFrame(WR.raf);
  const els = [...root.querySelectorAll("[data-count]")]; if (!els.length) return;
  const t0 = performance.now(), dur = 1600;
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    for (const el of els) el.textContent = Math.round(e * Number(el.dataset.count)).toLocaleString();
    if (p < 1) WR.raf = requestAnimationFrame(step);
  };
  WR.raf = requestAnimationFrame(step);
}

// summary card as a PNG (drawn on a canvas so it works everywhere)
async function saveCard() {
  const d = WR.data, W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  const css = getComputedStyle(document.documentElement), tok = (n, d) => css.getPropertyValue(n).trim() || d;
  const BG = tok("--bg", "#0b0b0a"), INK = tok("--ink", "#ece8df"), MUTED = tok("--muted", "#8f8b82"), ACC = getComputedStyle(WR.el).getPropertyValue("--wr-fg") && tok("--accent", "#ece8df");
  x.fillStyle = BG; x.fillRect(0, 0, W, H); x.fillStyle = ACC; x.globalAlpha = .14; x.beginPath(); x.arc(W, H, 900, 0, 7); x.fill(); x.globalAlpha = 1;
  const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = u; });
  const art = await load(img(d.topArtists[0].thumb)), logo = await load("/brand/icon.png");
  if (art) { const s = Math.min(art.width, art.height); x.drawImage(art, (art.width - s) / 2, (art.height - s) / 2, s, s, 80, 80, 420, 420); }
  const font = getComputedStyle(document.documentElement).getPropertyValue("--display").trim() || "sans-serif";
  x.fillStyle = ACC; x.font = "700 30px 'Schibsted Grotesk', sans-serif"; x.fillText(`${d.label.toUpperCase()} · ASENA MUSIC WRAPPED`, 540, 120);
  x.fillStyle = INK; x.font = `800 64px ${font}`;
  wrapText(x, d.persona.name, 540, 200, 460, 70);
  x.fillStyle = MUTED; x.font = "500 30px 'Schibsted Grotesk', sans-serif"; wrapText(x, d.persona.line, 540, 380, 460, 40);
  const col = (title, list, cx) => { x.fillStyle = MUTED; x.font = "700 28px 'Schibsted Grotesk', sans-serif"; x.fillText(title.toUpperCase(), cx, 600);
    x.fillStyle = INK; x.font = "600 36px 'Schibsted Grotesk', sans-serif"; list.forEach((t, i) => x.fillText(`${i + 1}  ${t.length > 22 ? t.slice(0, 21) + "…" : t}`, cx, 660 + i * 62)); };
  col("Top artists", d.topArtists.map((a) => a.name), 80); col("Top songs", d.topSongs.map((s) => s.title), 560);
  x.fillStyle = MUTED; x.font = "700 28px 'Schibsted Grotesk', sans-serif"; x.fillText("MINUTES", 80, 1040); x.fillText("SONGS", 560, 1040);
  x.fillStyle = INK; x.font = `800 110px ${font}`; x.fillText(d.minutes.toLocaleString(), 80, 1150); x.fillText(String(d.songs), 560, 1150);
  if (logo) x.drawImage(logo, 80, 1210, 80, 80);
  x.fillStyle = INK; x.font = "700 34px 'Schibsted Grotesk', sans-serif"; x.fillText("Asena Music", 180, 1262);
  const a = document.createElement("a"); a.download = `asena-wrapped-${d.kind}.png`; a.href = c.toDataURL("image/png"); a.click();
  toast("Saved your Wrapped card");
}
function wrapText(x, text, X, Y, maxW, lh) {
  const words = String(text).split(" "); let line = "", y = Y;
  for (const w of words) { const t = line ? line + " " + w : w; if (x.measureText(t).width > maxW && line) { x.fillText(line, X, y); line = w; y += lh; } else line = t; }
  x.fillText(line, X, y);
}

/* ================= Bring your YouTube taste (Google Takeout history) ================= */
function openTasteImport() {
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.innerHTML = `<div class="modal wide"><button class="ib x" aria-label="Close">${icon("x")}</button><h2>Bring your YouTube taste</h2>
    <p>YouTube doesn't let apps read your history directly, but Google lets you download it. Asena Music then reads the music out of it (YouTube Music plays, songs, edits, slowed versions), skips the rest, and uses it for <b>For you</b>.</p>
    <ol class="steps" style="font-size:.92rem;gap:8px">
      <li><a href="https://takeout.google.com/settings/takeout/custom/youtube" target="_blank" rel="noopener">Open Google Takeout for YouTube</a>.</li>
      <li>Click <b>All YouTube data included</b>, untick everything except <b>history</b>, OK.</li>
      <li>Click <b>Multiple formats</b> and set History to <b>JSON</b> (HTML works too).</li>
      <li>Next step, Create export. Google emails you a link in a few minutes. Download and unzip it.</li>
      <li>Pick <b>Takeout / YouTube and YouTube Music / history / watch-history.json</b> below.</li>
    </ol>
    <label class="btn primary" style="justify-self:start">${icon("image")}Choose watch-history file<input type="file" accept=".json,.html,application/json,text/html" hidden id="tasteIn"></label>
    <p id="tasteOut" class="muted" style="font-size:.88rem">${S?.you?.hasTaste ? "You already imported your history. Importing again replaces it." : "Your file is read on your computer; only the list of music videos is sent to the room."}</p></div>`;
  ov.onclick = (e) => { if (e.target === ov || e.target.closest(".x")) ov.remove(); };
  ov.querySelector("#tasteIn").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const out = ov.querySelector("#tasteOut");
    out.textContent = "Reading your history…";
    try {
      const items = parseHistory(await f.text());
      if (!items.length) { out.textContent = "No music found in that file. Is it watch-history from YouTube?"; return; }
      const r = await api("/api/taste", { method: "POST", body: JSON.stringify({ items }), headers: { "content-type": "application/json" } });
      if (r.error) { out.textContent = r.error; return; }
      out.innerHTML = `<b>Done.</b> Found ${items.length} songs you play on YouTube. For you now starts from them.`;
      if (can()) out.insertAdjacentHTML("beforeend", ` <button class="btn sm" id="tastePl">Make a playlist of your top 100</button>`);
      ov.querySelector("#tastePl")?.addEventListener("click", () => { send({ type: "plCreate", name: `${myName}'s YouTube favourites`, tracks: items.slice(0, 100).map((x) => ({ source: "yt", id: x.id, title: x.title, author: x.author })) }); ov.remove(); });
      disco.fy = false; loadForYou();
    } catch (err) { out.textContent = "Couldn't read that file: " + err.message; }
  };
  document.body.appendChild(ov);
}
// returns [{ id, title, author, count, last }] for music only, most played first
function parseHistory(text) {
  let entries = [];
  if (/^\s*[\[{]/.test(text)) {
    const j = JSON.parse(text);
    entries = (Array.isArray(j) ? j : []).map((e) => ({ url: e.titleUrl || "", title: String(e.title || "").replace(/^Watched\s+/, ""), author: e.subtitles?.[0]?.name || "", music: e.header === "YouTube Music", time: Date.parse(e.time) || 0 }));
  } else {
    const doc = new DOMParser().parseFromString(text, "text/html");
    for (const cell of doc.querySelectorAll(".content-cell")) {
      const a = cell.querySelectorAll("a"); if (!a[0]) continue;
      const box = cell.closest(".outer-cell");
      entries.push({ url: a[0].href, title: a[0].textContent, author: a[1]?.textContent || "", music: /YouTube Music/.test(box?.querySelector(".header-cell")?.textContent || ""), time: Date.parse(cell.textContent.split("\n").pop()) || 0 });
    }
  }
  const MUSIC = /\b(official (music )?(video|audio)|lyrics?|audio|slowed|reverb|sped up|nightcore|remix|edit|ft\.|feat\.|prod\.|instrumental|phonk|type beat|visualizer|\bmv\b)\b/i;
  const NOT = /\b(gameplay|walkthrough|tutorial|how to|review|vlog|podcast|reaction|episode|trailer|highlights|minecraft|fortnite|roblox|valorant|speedrun|asmr|#shorts)\b/i;
  const map = new Map();
  for (const e of entries) {
    const id = (e.url.match(/[?&]v=([\w-]{11})/) || [])[1]; if (!id) continue;
    const isMusic = e.music || /- Topic$|VEVO$/i.test(e.author) || (MUSIC.test(e.title) && !NOT.test(e.title));
    if (!isMusic) continue;
    const m = map.get(id) || { id, title: e.title, author: e.author.replace(/\s*-\s*Topic$/i, ""), count: 0, last: 0 };
    m.count++; m.last = Math.max(m.last, e.time); map.set(id, m);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.last - a.last).slice(0, 400);
}

document.addEventListener("click", (e) => { if (e.target.closest("[data-wrapped]")) openWrapped(); });
$("tasteBtn").onclick = openTasteImport;
// the Android app: the join page takes room codes and links too, and has "Back to my room"
if (window.AsenaApp) $("joinNote").innerHTML = 'Opens their room right here. Have a room code or link? <a href="https://asenatools.com/asena-music/app.html">Join with that</a>.';
$("joinFriend").onsubmit = (e) => {
  e.preventDefault();
  const u = e.target.querySelector("input").value.trim();
  if (u.length >= 2) joinFriend(u.startsWith("@") ? u : "@" + u);
};

/* Connect YouTube: scan a QR code with your phone (host) */
let ytModal = null, ytMode = "quick", ytOpenedAt = 0;
function renderYouTube() {
  const Y = S?.youtube;
  $("ytConnectBtn").hidden = !Y;
  if (!Y) { $("ytCardText").textContent = "Import your YouTube history file and For you starts from the music you actually play there."; return; }
  const when = Y.sync ? new Date(Y.sync.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  $("ytConnectBtn").disabled = Y.busy === "reading";
  $("ytConnectBtn").textContent = Y.busy === "reading" ? "Reading YouTube…" : Y.connected ? "Refresh from YouTube" : "Connect YouTube";
  $("ytCardText").innerHTML = Y.connected && Y.sync
    ? `<b>YouTube connected${Y.sync.via === "extension" ? " through your browser" : ""}.</b> For you uses ${Y.sync.songs} songs from your YouTube Music history and liked music (updated ${esc(when)}). ${Y.sync.via === "extension" ? "Your browser keeps it in sync by itself." : Y.sync.via === "browser" ? "Click your bookmark on YouTube Music to refresh." : "It refreshes by itself twice a day."} <a href="#" id="ytOff">Disconnect</a>`
    : "One click from the browser you're already signed in to, and For you starts from the music you play on YouTube: your YouTube Music history and liked songs. Only music, no gaming or other videos.";
  $("ytOff")?.addEventListener("click", async (e) => { e.preventDefault(); if (await askConfirm("Disconnect YouTube?", "Asena Music loses access to your YouTube account.", "Disconnect")) send({ type: "ytDisconnect" }); });
  if (ytModal) drawYtModal();
}
$("ytConnectBtn").onclick = () => {
  const Y = S.youtube;
  if (Y.connected && Y.sync?.via === "extension") return toast("Your browser keeps it in sync by itself. To sync right now, click the Asena icon in your browser's toolbar.");
  if (Y.connected && Y.sync?.via === "browser") { window.open("https://music.youtube.com/", "_blank"); return toast("Click your Asena ⇢ YouTube bookmark on YouTube Music to refresh"); }
  if (Y.connected) return send({ type: "ytConnect" }); // Google refresh
  ytMode = "quick"; openYtModal();
};
on("ytLink", (m) => { window.open(m.url, "_blank"); toast("Opened in your browser"); });
on("extSetup", () => toast("Folder opened. Now add it in your browser's extensions page."));
function openYtModal() {
  ytOpenedAt = Date.now();
  ytModal?.remove();
  ytModal = document.createElement("div");
  ytModal.className = "overlay";
  ytModal.onclick = (e) => { if (e.target === ytModal || e.target.closest(".x")) closeYtModal(); };
  document.body.appendChild(ytModal);
  drawYtModal();
}
function closeYtModal() { if (S?.youtube?.pending) send({ type: "ytCancel" }); ytModal?.remove(); ytModal = null; }
function drawYtModal() {
  const Y = S.youtube; if (!ytModal || !Y) return;
  let body;
  if (ytMode === "quick") {
    const done = Y.sync && Y.sync.at > ytOpenedAt;
    body = done
      ? `<h2>Connected</h2><p>Found ${Y.sync.history} songs in your YouTube Music history and ${Y.sync.liked} liked songs. For you now starts from them.</p>
         <p class="muted" style="font-size:.85rem">To refresh later, click the Asena ⇢ YouTube bookmark on YouTube Music again.</p><button class="btn primary" data-go="discover" onclick="closeYtModal()">See For you</button>`
      : `<h2>Connect YouTube</h2>
      <p>Connect the browser you're already signed in to YouTube in. After this it stays in sync by itself.</p>
      <ol class="steps" style="font-size:.95rem;gap:12px;margin:4px 0">
        <li><button class="btn primary" id="extGo">${icon("link")}Connect my browser</button><br><span class="muted" style="font-size:.85rem">A folder called <b>Asena Music Connect</b> opens.</span></li>
        <li>In Opera, open <b>opera://extensions</b> <button class="btn sm ghost" data-copy="opera://extensions">${icon("copy")}Copy</button> (Chrome: chrome://extensions). Turn on <b>Developer mode</b> (top right).</li>
        <li><b>Drag the Asena Music Connect folder</b> onto that page (or click <b>Load unpacked</b> and pick it).</li>
      </ol>
      <p class="muted" style="font-size:.85rem">${Y.ext && Y.ext.pairing ? '<span class="chalk-line" style="display:inline-block;width:40px;margin:0 8px 2px 0;vertical-align:middle"></span>Waiting for your browser… if it says "Open YouTube Music once", open music.youtube.com.' : "It reads only your YouTube Music history and likes, and sends them only to Asena Music on this PC."}</p>
      <details style="margin-top:6px"><summary class="muted" style="cursor:pointer;font-size:.85rem">Other ways to connect</summary>
      <p style="margin-top:10px">Bookmark instead of an extension (you click it on YouTube Music to sync):</p>
      <ol class="steps" style="font-size:.9rem;gap:8px;margin:4px 0">
        <li><button class="btn sm" id="ytQuick">${icon("external")}Open setup in my browser</button><br><span class="muted" style="font-size:.85rem">and drag the button on that page to your bookmarks bar.</span></li>
        <li>Open <b>music.youtube.com</b> and click the <b>Asena ⇢ YouTube</b> bookmark.</li>
      </ol>
      <p style="font-size:.8rem;margin-top:6px"><a href="#" id="ytAdvanced">Advanced: connect with a Google sign-in code instead</a></p></details>`;
  } else if (!Y.setup) {
    body = `<h2>Connect YouTube</h2>
      <p>Google only lets registered apps read YouTube, so Asena Music needs a free one-time registration. About 5 minutes, then it's just a scan.</p>
      <ol class="steps" style="font-size:.9rem;gap:7px">
        <li><a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">Create a Google Cloud project</a> named <b>Asena Music</b>.</li>
        <li><a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">Turn on YouTube Data API v3</a> (Enable).</li>
        <li><a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noopener">Set up the consent screen</a>: name <b>Asena Music</b>, your email, audience <b>External</b>. Under <b>Audience → Test users</b>, add your Gmail (and friends' who will connect).</li>
        <li><a href="https://console.cloud.google.com/auth/clients/create" target="_blank" rel="noopener">Create an OAuth client</a>: type <b>TVs and Limited Input devices</b>, name it Asena Music. Copy the Client ID and Client secret.</li>
      </ol>
      <form id="ytSetup" style="display:grid;gap:8px">
        <input class="input" name="id" placeholder="Client ID (…apps.googleusercontent.com)" autocomplete="off">
        <input class="input" name="secret" placeholder="Client secret" autocomplete="off">
        <button class="btn primary">Save and connect</button></form>`;
  } else if (Y.pending) {
    const left = Math.max(0, Math.round((Y.pending.expires - Date.now()) / 60000));
    body = `<h2>Scan to connect</h2>
      <p>Scan with your phone (signed in to the Google account you use for YouTube), type the code, tap <b>Allow</b>.</p>
      <div class="yt-scan"><div class="qr"><img src="/api/qr?u=${encodeURIComponent(Y.pending.url)}" alt="QR code for ${esc(Y.pending.url)}"></div>
        <div class="yt-code"><span class="muted">Your code</span><b>${esc(Y.pending.code)}</b><button class="btn sm" data-copy="${esc(Y.pending.code)}">${icon("copy")}Copy</button>
        <span class="muted" style="font-size:.82rem">Or on this PC: <a href="${esc(Y.pending.url)}" target="_blank" rel="noopener">${esc(Y.pending.url.replace(/^https?:\/\//, ""))}</a></span></div></div>
      <p class="muted" style="font-size:.85rem"><span class="chalk-line" style="display:inline-block;width:40px;margin:0 8px 2px 0;vertical-align:middle"></span>Waiting for you to allow it… code works for ${left} more minute${left === 1 ? "" : "s"}.</p>
      <p class="muted" style="font-size:.78rem">Google may say the app isn't verified: tap <b>Continue</b>, it's your own registration.</p>`;
  } else if (Y.busy === "reading") {
    body = `<h2>Reading your music</h2><p><span class="chalk-line" style="display:inline-block;width:60px;margin-right:8px;vertical-align:middle"></span>Getting your YouTube Music history and liked songs…</p>`;
  } else if (Y.connected && Y.sync) {
    body = `<h2>Connected</h2><p>Found ${Y.sync.history} songs in your YouTube Music history and ${Y.sync.liked} liked songs. For you now starts from them.</p><button class="btn primary" data-go="discover" onclick="closeYtModal()">See For you</button>`;
  } else {
    body = `<h2>Connect YouTube</h2>${Y.error ? `<p style="color:var(--danger)">${esc(Y.error)}</p>` : `<p>Getting a code from Google…</p>`}
      <div style="display:flex;gap:8px"><button class="btn primary" id="ytRetry">Try again</button><button class="btn ghost" id="ytReset">Change the Client ID</button></div>`;
  }
  const html = `<div class="modal wide"><button class="ib x" aria-label="Close">${icon("x")}</button>${body}</div>`;
  if (ytModal._h === html) return;
  const typing = ytModal.querySelector("input:focus");
  if (typing) return; // don't wipe what you're typing
  ytModal._h = html; ytModal.innerHTML = html;
  ytModal.querySelector("#ytQuick")?.addEventListener("click", () => send({ type: "ytLink" }));
  ytModal.querySelector("#extGo")?.addEventListener("click", () => send({ type: "extSetup" }));
  ytModal.querySelector("#ytAdvanced")?.addEventListener("click", (e) => { e.preventDefault(); ytMode = "google"; ytModal._h = ""; drawYtModal(); if (S.youtube.setup && !S.youtube.pending) send({ type: "ytConnect" }); });
  ytModal.querySelector("#ytSetup")?.addEventListener("submit", (e) => { e.preventDefault(); const f = e.target; send({ type: "ytSetup", clientId: f.id.value, clientSecret: f.secret.value }); setTimeout(() => S.youtube.setup && send({ type: "ytConnect" }), 700); });
  ytModal.querySelector("#ytRetry")?.addEventListener("click", () => send({ type: "ytConnect" }));
  ytModal.querySelector("#ytReset")?.addEventListener("click", () => send({ type: "ytSetup", clientId: "", clientSecret: "" }));
}
on("state", () => setTimeout(() => { renderYouTube(); if (S.youtube?.sync?.at && S.youtube.sync.at !== renderYouTube._at) { renderYouTube._at = S.youtube.sync.at; if (disco.loaded) { disco.fy = false; if (view === "discover") loadForYou(); } } }));
