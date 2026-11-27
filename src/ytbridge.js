// One-click YouTube connect, using the browser you're already signed in to.
// A bookmark ("Asena ⇢ YouTube") runs on music.youtube.com in YOUR browser, asks YouTube Music for your history and
// liked songs (the same lists you see there), then opens http://localhost:<port>/yt-import with the list in the
// address (after the #, so it never leaves your PC) and that page hands it to Asena Music.
const crypto = require("crypto");

// runs on music.youtube.com (as part of the bookmark); the code lives in yt-reader.client.js
const fs = require("fs"), path = require("path");
function reader(port, key) {
  return fs.readFileSync(path.join(__dirname, "yt-reader.client.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")          // block comments
    .split("\n").filter((l) => !/^\s*\/\//.test(l)).map((l) => l.trim()).filter(Boolean).join("\n") // line comments, indentation
    .replace("__PORT__", String(port)).replace("__KEY__", key);
}

const bookmarklet = (port, key) => "javascript:" + encodeURIComponent(reader(port, key));

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<link rel="icon" href="/brand/icon.png"><style>
html,body{margin:0;background:#0b0b0a;color:#ece8df;font:16px/1.55 "Segoe UI",system-ui,sans-serif}
main{max-width:640px;margin:0 auto;padding:56px 24px}
h1{font-size:2.2rem;letter-spacing:-.03em;margin:0 0 6px} p{color:#a9a49a} b{color:#ece8df}
ol{padding-left:22px;display:grid;gap:14px;margin:28px 0} li::marker{color:#8f8b82;font-weight:700}
.bm{display:inline-flex;align-items:center;gap:10px;padding:14px 22px;border-radius:12px;background:#ece8df;color:#0b0b0a;font-weight:800;text-decoration:none;cursor:grab;box-shadow:0 10px 30px -10px #000;margin:8px 0}
.bm img{width:28px;height:28px;border-radius:7px}
.note{font-size:.88rem;color:#8f8b82;border-top:1px solid #2a2a27;padding-top:16px;margin-top:30px}
.ok{font-size:1.2rem;color:#9ee6a8}
a{color:#ece8df}
</style></head><body><main>${body}</main></body></html>`;

function connectPage(port, key) {
  return page("Connect YouTube · Asena Music", `
  <img src="/brand/icon.png" alt="" width="64" height="64" style="border-radius:16px">
  <h1>Connect YouTube</h1>
  <p>Two steps, once. Afterwards one click updates it.</p>
  <ol>
    <li><b>Drag this button to your bookmarks bar</b> (no bookmarks bar? press Ctrl+Shift+B).<br>
      <a class="bm" href="${bookmarklet(port, key)}" onclick="alert('Drag it to your bookmarks bar instead of clicking it here.');return false;"><img src="/brand/icon.png" alt="">Asena ⇢ YouTube</a></li>
    <li><b>Open <a href="https://music.youtube.com/" target="_blank" rel="noopener">music.youtube.com</a></b> (signed in) and <b>click the Asena ⇢ YouTube bookmark.</b><br>
      It reads your YouTube Music history and liked songs and sends them to Asena Music. Allow the pop-up if your browser asks.</li>
  </ol>
  <p class="note">The bookmark only runs when you click it, only reads (history and likes), and only sends the list to Asena Music on this PC (localhost:${port}). Your login never leaves your browser. Click it again any time to refresh.</p>`);
}

function importPage() {
  return page("Asena Music", `<h1>Asena Music</h1><p id="msg">Saving your music…</p>
  <script>
  async function run() {
    if (!/k=/.test(location.hash)) return;
    const p = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname); // don't keep the list in the address bar
    const msg = document.getElementById("msg");
    try {
      const r = await fetch("/api/yt-import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ k: p.get("k"), d: JSON.parse(p.get("d") || "{}") }) });
      const j = await r.json();
      if (j.error) { msg.textContent = j.error; return; }
      msg.innerHTML = '<span class="ok">Done.</span> Asena Music now knows ' + j.songs + ' songs you play on YouTube. You can close this tab.';
      setTimeout(() => window.close(), 2500);
    } catch (e) { msg.textContent = "Couldn't reach Asena Music. Is it running?"; }
  }
  if (location.hash === '#wait') document.getElementById('msg').textContent = 'Reading your YouTube Music… keep this tab open.';
  addEventListener('hashchange', () => { const e = new URLSearchParams(location.hash.slice(1)).get('err'); if (e) document.getElementById('msg').textContent = 'Asena Music: ' + e; });
  addEventListener('hashchange', run); run();
  </script>`);
}

// turn the lists into a taste list (history counts once per play, liked songs count extra)
function toTaste(d) {
  const map = new Map(), now = Date.now();
  const add = (rows, w, step) => (Array.isArray(rows) ? rows : []).forEach((r, i) => {
    const [id, title, author] = Array.isArray(r) ? r : [];
    if (!/^[\w-]{11}$/.test(id || "")) return;
    const m = map.get(id) || { id, title: String(title || ""), author: String(author || ""), count: 0, last: now - i * step };
    m.count += w; map.set(id, m);
  });
  add(d.h, 1, 3600e3); add(d.l, 3, 6 * 3600e3);
  return { items: [...map.values()].sort((a, b) => b.count - a.count || b.last - a.last), history: (d.h || []).length, liked: (d.l || []).length };
}

const newKey = () => crypto.randomBytes(12).toString("hex");
module.exports = { connectPage, importPage, toTaste, newKey, bookmarklet };
