// Asena Music Connect: every few hours (and when you open YouTube Music), read your YouTube Music history + liked
// songs and hand them to Asena Music on this PC. Nothing is sent anywhere else.
importScripts("read.js");

const PORTS = [3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009, 3010];
const EVERY_MIN = 360;

async function findApp() {
  const { port } = await chrome.storage.local.get("port");
  for (const p of port ? [port, ...PORTS.filter((x) => x !== port)] : PORTS) {
    try {
      const r = await fetch(`http://localhost:${p}/api/ext/hello`, { method: "POST", signal: AbortSignal.timeout(1500) });
      const j = await r.json();
      if (j.app === "asena-music") { await chrome.storage.local.set({ port: p }); return { port: p, ...j }; }
    } catch (e) {}
  }
  return null;
}

async function status(patch) {
  await chrome.storage.local.set({ status: { at: Date.now(), ...patch } });
  chrome.action.setBadgeText({ text: patch.ok ? "" : "!" });
  chrome.action.setBadgeBackgroundColor({ color: "#ff5c5c" });
}

async function send(lists, from) {
  const app = await findApp();
  if (!app) return status({ ok: false, msg: "Asena Music isn't open. It syncs next time it is." });
  const r = await fetch(`http://localhost:${app.port}/api/ext/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ h: lists.h, l: lists.l, from }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) return status({ ok: false, msg: j.error || "Asena Music said no (" + r.status + ")" });
  return status({ ok: true, msg: `Synced ${lists.h.length} from history and ${lists.l.length} liked songs`, songs: j.songs });
}

let running = false;
async function sync(from) {
  if (running) return; running = true;
  try {
    const lists = await AsenaRead.lists("https://music.youtube.com");
    if (!lists.h.length && !lists.l.length) {
      // the browser may not share your YouTube login with the background; the YouTube Music tab will do it instead
      await status({ ok: false, msg: lists.signedIn ? "YouTube Music shared no history or likes yet." : "Open YouTube Music once (signed in) to finish connecting." });
      return;
    }
    await send(lists, from);
  } catch (e) { await status({ ok: false, msg: "Couldn't read YouTube Music: " + e.message }); }
  finally { running = false; }
}

chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create("sync", { periodInMinutes: EVERY_MIN }); sync("install"); });
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create("sync", { periodInMinutes: EVERY_MIN }); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "sync") sync("timer"); });

chrome.runtime.onMessage.addListener((m, _s, reply) => {
  (async () => {
    if (m.type === "syncNow") { await sync("button"); reply(await chrome.storage.local.get("status")); }
    else if (m.type === "visit") {
      // you opened YouTube Music: sync if it's been a while
      const { status: st } = await chrome.storage.local.get("status");
      reply({ due: !st || !st.ok || Date.now() - st.at > 60 * 60e3 });
    } else if (m.type === "lists") { await send(m.lists, "tab"); reply(await chrome.storage.local.get("status")); }
  })();
  return true;
});
