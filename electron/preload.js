// Runs before every page in the app window.
// In a friend's room (not your own): fills in your name, colour, photo and friend ID, so you walk straight in,
// and gives the page a small bridge to your own app: what's playing (for your Discord status) and "Add friend".
const { ipcRenderer, contextBridge } = require("electron");
// the sound numbers for the visuals (808s, kicks, drops, waveform), from the app's own hidden analyzer
try {
  if (/^https?:$/.test(location.protocol)) contextBridge.exposeInMainWorld("asenaAudio", {
    want: (on) => ipcRenderer.send("am-audio-want", !!on),
    on: (cb) => { if (typeof cb !== "function") return; ipcRenderer.removeAllListeners("am-audio"); ipcRenderer.on("am-audio", (_e, d) => cb(d)); },
    // the room's sound settings, for the desktop app's own sound path (pitch, bass, EQ, reverb)
    fx: (f) => ipcRenderer.send("am-fx", f && typeof f === "object" ? { speed: +f.speed || 1, pitch: !!f.pitch, bass: +f.bass || 0, mid: +f.mid || 0, treble: +f.treble || 0, reverb: +f.reverb || 0 } : null),
    onState: (cb) => { if (typeof cb !== "function") return; ipcRenderer.removeAllListeners("am-audio-state"); ipcRenderer.on("am-audio-state", (_e, d) => cb(d)); },
  });
} catch (e) {}
// download a free song: to the folder you picked once (other: pick another one)
try { if (/^https?:$/.test(location.protocol)) contextBridge.exposeInMainWorld("asenaSave", (url, name, other) => ipcRenderer.invoke("am-save", String(url || "").slice(0, 600), String(name || "").slice(0, 140), !!other)); } catch (e) {}
try {
  if (/^https?:$/.test(location.protocol)) {
    const p = ipcRenderer.sendSync("am-profile");
    if (p && p.name && location.origin !== p.home) {
      const ls = window.localStorage;
      ls.setItem("am-name", p.name);
      if (p.color) ls.setItem("am-color", p.color);
      if (p.avatar) ls.setItem("am-carry-av", p.avatar); else ls.removeItem("am-carry-av");
      if (p.avatarUrl) ls.setItem("am-avatar-url", p.avatarUrl); else ls.removeItem("am-avatar-url");
      if (p.look) ls.setItem("am-dancer", JSON.stringify(p.look));
      if (p.fid) ls.setItem("am-fid", p.fid);
      if (p.handle) ls.setItem("am-handle", p.handle); else ls.removeItem("am-handle");
      ls.setItem("am-carried", "1");
      const str = (v, n) => String(v == null ? "" : v).slice(0, n);
      contextBridge.exposeInMainWorld("asenaDesktop", {
        myId: p.fid || "",
        // what's playing here, for your Discord status and what your friends see
        nowPlaying: (d) => ipcRenderer.send("am-visit-np", d && typeof d === "object" ? {
          title: str(d.title, 160), author: str(d.author, 100), thumb: str(d.thumb, 400), duration: +d.duration || 0, position: +d.position || 0,
          playing: !!d.playing, url: str(d.url, 300), link: str(d.link, 300), roomName: str(d.roomName, 60), listeners: +d.listeners || 0,
        } : null),
        addFriend: (to) => ipcRenderer.invoke("am-add-friend", str(to, 40)),
        // your own friends list, requests, search and "where is my friend's room", from your own app
        friends: (type, a) => ipcRenderer.invoke("am-home-friends", str(type, 20), a && typeof a === "object" ? { to: str(a.to, 40), code: str(a.code, 40), q: str(a.q, 60) } : {}),
        friendCodes: () => { try { return ipcRenderer.sendSync("am-friend-codes") || []; } catch (e) { return []; } },
      });
    }
  }
} catch (e) {}
