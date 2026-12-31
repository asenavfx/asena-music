// Asena Music desktop app: runs the room server, opens the host window, shows Discord status.
const { app, BrowserWindow, shell, Menu, dialog, powerSaveBlocker, ipcMain, Notification, session } = require("electron");
const path = require("path");
const { start } = require("../src/server");
const { RELAY_HOST, RELAY_HOST_RE } = require("../src/config");
// pages that may use your profile, friend list and Discord status: your own room and rooms on Asena's relay
const RELAY_ORIGINS = ["https://music.asenatools.com", "https://" + RELAY_HOST];
const trusted = (e) => { try { const o = new URL(e.senderFrame.url).origin; return RELAY_ORIGINS.includes(o) || (!!srv && o === new URL(srv.localUrl).origin); } catch { return false; } };

app.setName("Asena Music");
app.setAppUserModelId("app.asena.music"); // Windows notifications show as "Asena Music"
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
if (!app.requestSingleInstanceLock()) app.quit();

// asena-music:// links (from the website or a friend's room in a browser) open here
//   asena-music://join?url=<room link>   asena-music://join?u=<username>   asena-music://join?c=<ID>
const SCHEME = "asena-music";
if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME); // the installer registers it too; dev runs never take it over
let pendingLink = (process.argv.find((a) => a.startsWith(SCHEME + "://")) || null);

let win, srv;

async function boot() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 420, minHeight: 600,
    backgroundColor: "#0b0b0a", title: "Asena Music", show: false,
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: true, spellcheck: false, preload: path.join(__dirname, "preload.js") },
  });
  // your profile, for friends' rooms (see preload.js)
  ipcMain.on("am-profile", (e) => { try { e.returnValue = srv && trusted(e) ? srv.profile() : null; } catch { e.returnValue = null; } });
  // from a friend's room page: what's playing there (Discord status), your friends list, "Add friend"
  ipcMain.on("am-visit-np", (e, d) => { try { srv && trusted(e) && srv.visitNowPlaying(d); } catch {} });
  ipcMain.on("am-friend-codes", (e) => { try { e.returnValue = srv && trusted(e) ? srv.friendCodes() : []; } catch { e.returnValue = []; } });
  let adds = [];
  // your friends while you're in a friend's room: only from the app window, never removing anyone, rate-limited
  let homeCalls = [];
  ipcMain.handle("am-home-friends", async (e, type, a) => {
    if (!win || e.sender !== win.webContents || !srv || !trusted(e)) return { error: "Not ready yet" };
    homeCalls = homeCalls.filter((t) => Date.now() - t < 60e3);
    if (homeCalls.length > 60) return { error: "Slow down a little" };
    homeCalls.push(Date.now());
    try { return await srv.friendsHome(String(type), a && typeof a === "object" ? a : {}); } catch { return { error: "Couldn't reach your friends right now" }; }
  });
  // "Download" on a free song: ask where once, then always save there
  ipcMain.handle("am-save", async (e, url, name, other) => {
    if (!trusted(e) || !win) return "Not available here";
    if (!require("../src/sources").IA_URL.test(url)) return "Only free songs can be downloaded";
    const fs = require("fs"), cfg = path.join(app.getPath("userData"), "downloads.json");
    let dir = ""; try { dir = JSON.parse(fs.readFileSync(cfg, "utf8")).dir || ""; } catch {}
    if (other || !dir || !fs.existsSync(dir)) {
      const r = await dialog.showOpenDialog(win, { title: "Where should songs be saved?", defaultPath: dir || app.getPath("music"), properties: ["openDirectory", "createDirectory"] });
      if (r.canceled || !r.filePaths[0]) return "Download cancelled";
      dir = r.filePaths[0]; fs.writeFileSync(cfg, JSON.stringify({ dir }));
    }
    const base = String(name).replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").trim().replace(/\.mp3$/i, "").slice(0, 120) || "song";
    let file = path.join(dir, base + ".mp3");
    for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${base} (${n}).mp3`);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error();
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    } catch { return "Couldn't download that song"; }
    return "Saved to " + dir;
  });
  ipcMain.handle("am-add-friend", async (e, to) => {
    if (!trusted(e)) return "Not available here";
    adds = adds.filter((t) => Date.now() - t < 60e3);
    if (adds.length >= 10) return "Slow down a little";
    adds.push(Date.now());
    try { return srv ? await srv.friendRequest(to) : "Not ready yet"; } catch { return "Couldn't send that request"; }
  });
  // coming back to the window always gives the page the keyboard again (Windows sometimes leaves text boxes deaf)
  win.on("focus", () => { if (!win.webContents.isFocused()) win.webContents.focus(); });
  win.loadFile(path.join(__dirname, "splash.html"));
  win.once("ready-to-show", () => win.show());

  try {
    srv = await start({
      port: 3000, share: true, desktop: true, openPath: (p) => shell.openPath(p),
      dataDir: app.getPath("userData"),
      log: (m) => console.log(m),
      onInstallUpdate: () => installUpdate(),
      // friend requests / accepts: a Windows notification when the window is in the background or in a friend's room
      onNotify: (text, where) => {
        try {
          const home = win && win.webContents.getURL().startsWith(`http://localhost:${srv ? srv.port : 3000}`);
          if (win && win.isFocused() && home) return; // the in-app pop-up already shows it
          const n = new Notification({ title: "Asena Music", body: text, icon: path.join(__dirname, "icon.png") });
          n.on("click", () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); if (where === "friends" && !home) win.loadURL(srv.hostUrl); });
          n.show();
        } catch {}
      },
    });
  } catch (e) {
    dialog.showErrorBox("Asena Music", "Couldn't start the music server:\n" + e.message);
    return app.quit();
  }
  // Visuals: a hidden analyzer window listens to this app window's own sound (the song playing in it, the same
  // way a browser shares "this tab's audio") and turns it into numbers (808s, kicks, build-ups, drops, the
  // waveform). It never touches Windows sound devices, so it works on any setup and never hears other apps.
  // Only that window may capture; room pages (yours or a friend's) only ever get the numbers.
  let analyzer = null, audioUsers = 0, audioIdle = null;
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    if (!analyzer || analyzer.isDestroyed() || req.frame !== analyzer.webContents.mainFrame) return cb({});
    if (!win || win.isDestroyed()) return cb({});
    cb({ video: win.webContents.mainFrame, audio: win.webContents.mainFrame }); // the picture part is dropped right away
  });
  const startAudio = () => {
    clearTimeout(audioIdle);
    if (analyzer && !analyzer.isDestroyed()) { if (fx) analyzer.webContents.send("fx", fx); return analyzer.webContents.send("start"); }
    analyzer = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } });
    analyzer.loadFile(path.join(__dirname, "analyzer.html")).then(() => { if (fx) analyzer.webContents.send("fx", fx); analyzer.webContents.send("start"); }).catch(() => {});
  };
  // closing the main window quits the app: the hidden analyzer must not keep it running in the background
  win.on("closed", () => { win = null; clearTimeout(audioIdle); if (analyzer && !analyzer.isDestroyed()) analyzer.destroy(); analyzer = null; shutdown(); app.quit(); });
  ipcMain.on("am-audio", (_e, d) => { if (visWant && win && !win.isDestroyed()) win.webContents.send("am-audio", d); });
  ipcMain.on("am-audio-state", (_e, d) => { if (win && !win.isDestroyed()) win.webContents.send("am-audio-state", d); });
  // the analyzer runs while visuals are on, or while the room has sound effects on (bass, EQ, reverb)
  let visWant = false, fxWant = false, fx = null;
  const wantAudio = () => {
    const on = visWant || fxWant;
    if (on) { audioUsers = 1; if (fxWant || !win.isMinimized()) startAudio(); }
    else if (audioUsers) { audioUsers = 0; clearTimeout(audioIdle); if (analyzer && !analyzer.isDestroyed()) analyzer.webContents.send("stop"); audioIdle = setTimeout(() => { if (!audioUsers && analyzer && !analyzer.isDestroyed()) { analyzer.destroy(); analyzer = null; } }, 2000); }
  };
  ipcMain.on("am-audio-want", (_e, on) => { visWant = !!on; wantAudio(); });
  // the room's sound: "slowed" pitch (inside YouTube's player) and bass / EQ / reverb (in the analyzer's sound path)
  const applyPitch = () => {
    if (!win || win.isDestroyed()) return;
    const keep = !(fx && fx.pitch && fx.speed !== 1);
    for (const f of win.webContents.mainFrame.framesInSubtree) if (/^https:\/\/www\.youtube(-nocookie)?\.com\/embed\//.test(f.url)) f.executeJavaScript(`document.querySelectorAll("video").forEach((v) => { v.preservesPitch = ${keep}; })`).catch(() => {});
  };
  ipcMain.on("am-fx", (e, d) => {
    if (!win || e.sender !== win.webContents || !d || typeof d !== "object") return;
    const n = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));
    fx = { speed: n(d.speed, 0.5, 1.5) || 1, pitch: !!d.pitch, bass: n(d.bass, -12, 12), mid: n(d.mid, -12, 12), treble: n(d.treble, -12, 12), reverb: n(d.reverb, 0, 100) };
    applyPitch(); setTimeout(applyPitch, 1500); // again once a new song's video exists
    fxWant = !!(fx.bass || fx.mid || fx.treble || fx.reverb);
    wantAudio();
    if (analyzer && !analyzer.isDestroyed()) analyzer.webContents.send("fx", fx);
  });
  // minimized or hidden: stop listening (while it listens, Chromium keeps drawing the window as if it were on screen)
  const pauseAudio = () => { if (analyzer && !analyzer.isDestroyed() && !(fxWant && audioUsers)) analyzer.webContents.send("stop"); };
  const resumeAudio = () => { if (audioUsers && !win.isMinimized() && win.isVisible()) startAudio(); };
  win.on("minimize", pauseAudio); win.on("hide", pauseAudio);
  win.on("restore", resumeAudio); win.on("show", resumeAudio);
  // leaving a page: stop listening until the next page asks again
  win.webContents.on("did-start-navigation", (_e, _u, inPlace, main) => { if (main && !inPlace) { audioUsers = 0; if (analyzer && !analyzer.isDestroyed()) analyzer.webContents.send("stop"); } });
  win.loadURL(srv.hostUrl);
  srv.refreshNowPlaying();
  setTimeout(checkUpdates, 8000);
  setInterval(checkUpdates, 4 * 3600e3);

  // keep the music going when the window is minimized
  powerSaveBlocker.start("prevent-app-suspension");

  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  // friends' rooms (their public link or a local-network address) open inside the app; anything else in the browser
  const isRoom = (url) => { try { const u = new URL(url); return u.hostname.endsWith(".trycloudflare.com") || u.hostname === "music.asenatools.com" || u.hostname === RELAY_HOST || (u.hostname === "asenatools.com" && u.pathname.startsWith("/asena-music/join")) || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|26\.|100\.)/.test(u.hostname); } catch { return false; } };
  const isHome = (url) => url.startsWith(`http://localhost:${srv.port}`);
  win.webContents.on("will-navigate", (e, url) => {
    if (isHome(url) || isRoom(url)) return;
    e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url);
  });
  // a friend's room that can't be reached at all would stay a blank (black) page: come home and say why
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (!isMain || code === -3 || isHome(url) || !isRoom(url)) return; // -3: replaced by another navigation
    win.loadURL(srv.hostUrl);
    win.webContents.once("did-finish-load", () => win.webContents.executeJavaScript(`setTimeout(() => typeof toast === "function" && toast("Couldn't reach that room. Check your internet, or ask your friend to reopen Asena Music", 7000), 1500)`).catch(() => {}));
  });
  // while visiting a friend, show a way back
  win.webContents.on("did-navigate", (_e, url) => { if (isHome(url) || !isRoom(url)) { try { srv.visitNowPlaying(null); } catch {} } });
  win.webContents.on("did-finish-load", () => {
    const url = win.webContents.getURL();
    if (!url.startsWith("http") || isHome(url)) return;
    win.webContents.executeJavaScript(`(() => { if (document.getElementById("am-home")) return;
      const b = document.createElement("button"); b.id = "am-home"; b.textContent = "← Back to my room (Ctrl+H)";
      b.style.cssText = "position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:9999;padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.3);background:#0b0b0a;color:#ece8df;font:600 13px Segoe UI,sans-serif;cursor:pointer";
      b.onclick = () => { location.href = "${srv.localUrl}/"; }; document.body.appendChild(b); })()`).catch(() => {});
  });
  if (pendingLink) { openLink(pendingLink); pendingLink = null; }
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F12" && !app.isPackaged) win.webContents.toggleDevTools();
    if (input.key === "F5") win.reload();
    if (input.control && input.key.toLowerCase() === "h") { e.preventDefault(); win.loadURL(srv.hostUrl); }
  });
}

// ---------------- updates ----------------
// Installed copy: electron-updater reads https://asenatools.com/asena-music/latest.yml, downloads the new
// version in the background (only the changed parts), and the app shows "Restart to update".
// Portable copy: can't replace itself, so it just says a new version is out and links to the website.
const SITE = "https://asenatools.com/asena-music/";
let updater = null, updateState = null;
const setUpdate = (u) => { updateState = u; try { srv && srv.setUpdate(u); } catch {} };
const newer = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdates() {
  if (!app.isPackaged) return;
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    try {
      const r = await fetch(SITE + "version.json?t=" + Date.now(), { signal: AbortSignal.timeout(10000) });
      const v = (await r.json()).version;
      if (v && newer(v, app.getVersion())) setUpdate({ state: "available", version: v, url: SITE });
    } catch {}
    return;
  }
  try {
    if (!updater) {
      updater = require("electron-updater").autoUpdater;
      updater.autoDownload = true; updater.autoInstallOnAppQuit = true;
      // one straight download: the "only the changed parts" mode makes hundreds of small requests, and through
      // the website's CDN each one can take seconds to start, so updates crawled at 1-2%
      updater.disableDifferentialDownload = true;
      updater.on("update-available", (i) => setUpdate({ state: "downloading", version: i.version, percent: 0 }));
      updater.on("download-progress", (p) => updateState && setUpdate({ ...updateState, percent: Math.round(p.percent) }));
      updater.on("update-downloaded", (i) => setUpdate({ state: "ready", version: i.version }));
      updater.on("error", (e) => { console.log("update: " + (e && e.message)); if (updateState && updateState.state === "downloading") setUpdate(null); });
    }
    await updater.checkForUpdates();
  } catch (e) { console.log("update check: " + e.message); }
}
function installUpdate() {
  if (updateState && updateState.state === "ready" && updater) { shutdown(); updater.quitAndInstall(true, true); }
  else if (updateState && updateState.url) shell.openExternal(updateState.url);
}

// open a friend's room from an asena-music:// link
function openLink(raw) {
  let u; try { u = new URL(raw); } catch { return; }
  if (u.hostname === "add") {
    const to = (u.searchParams.get("u") || u.searchParams.get("c") || "").replace(/[^\w.@-]/g, "").slice(0, 40);
    if (!to) return;
    if (!srv) { pendingLink = raw; return; }
    srv.friendRequest(to).then((msg) => { try { new Notification({ title: "Asena Music", body: msg + " (" + to + ")", icon: path.join(__dirname, "icon.png") }).show(); } catch {} });
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    return;
  }
  const q = u.searchParams, room = q.get("url");
  let target = null;
  if (room && new RegExp(`^https://([\\w-]+\\.trycloudflare\\.com|music\\.asenatools\\.com/r/[0-9A-Z]{16}|${RELAY_HOST_RE}/r/[0-9A-Z]{16})/?$`).test(room)) target = room;
  else if (q.get("u")) target = SITE + "join.html?app=1&u=" + encodeURIComponent(q.get("u").replace(/[^\w.]/g, ""));
  else if (q.get("c")) target = SITE + "join.html?app=1&c=" + encodeURIComponent(q.get("c").replace(/[^\w-]/g, ""));
  if (!target) return;
  if (!win || win.isDestroyed() || !srv) { pendingLink = raw; return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  win.loadURL(target);
}
app.on("second-instance", (_e, argv) => {
  const link = argv.find((a) => a.startsWith(SCHEME + "://"));
  if (link) openLink(link);
  else if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
});
app.on("open-url", (e, url) => { e.preventDefault(); openLink(url); });
app.whenReady().then(boot);
function shutdown() { try { srv && srv.stop(); } catch {} }
app.on("window-all-closed", () => { shutdown(); app.quit(); });
app.on("before-quit", shutdown);
