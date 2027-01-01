"use strict";
/* Asena Music · core: helpers, icons, connection, shared UI pieces */

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
const initials = (n) => String(n || "?").trim().split(/\s+/).map((w) => [...w][0] || "").join("").slice(0, 2);
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  json: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
};
const COLORS = ["#ff5c8a", "#ffb547", "#5ce1e6", "#8b5cf6", "#38d39f", "#ff7a45", "#c86bfa", "#4da3ff", "#f25f5c", "#9be15d"];
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ---------------- icons (24px line set) ---------------- */
const P = {
  settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  userplus: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M19 8v6M16 11h6"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3a9 9 0 0 1 9 9"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  library: '<path d="M4 4v16"/><path d="M8 4v16"/><path d="m12 4.5 4 15"/><path d="M17 4h3v16h-3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.9 0-.6-.3-1-.6-1.4-.3-.4-.6-.8-.6-1.4 0-1.1.9-2 2-2H17a4 4 0 0 0 4-4c0-4-4-7.3-9-7.3z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7.2" r="1.2"/><circle cx="15" cy="7.8" r="1.2"/>',
  share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.3 10.8 7.4-4.4"/><path d="m8.3 13.2 7.4 4.4"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/>',
  next: '<path d="M6 5v14l10-7z" fill="currentColor" stroke="none"/><path d="M18.5 5v14"/>',
  prev: '<path d="M18 5v14L8 12z" fill="currentColor" stroke="none"/><path d="M5.5 5v14"/>',
  shuffle: '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="m4 4 5 5"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  vol: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
  volLow: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
  mute: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.8-3.6L3 10"/><path d="M3 4v6h6"/><path d="M4 13a8 8 0 0 0 14.8 3.6L21 14"/><path d="M21 20v-6h-6"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><path d="M8 21v-7h8v7"/>',
  x: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><circle cx="9" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/>',
  gif: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 10H8.2a1.2 1.2 0 0 0-1.2 1.2v1.6A1.2 1.2 0 0 0 8.2 14H10v-2H9"/><path d="M13 10v4"/><path d="M16 14v-4h2"/><path d="M16 12h1.6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/>',
  send: '<path d="m4 12 16-8-6 16-2.5-6.5z"/><path d="m11.5 13.5 3-3"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  video: '<rect x="2.5" y="6" width="13.5" height="12" rx="2"/><path d="m16 10.5 5.5-3.5v10L16 13.5"/>',
  videoOff: '<path d="M10.7 6H14a2 2 0 0 1 2 2v3.3l1 1 4.5-3.3v10"/><path d="M16 16a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1"/><path d="m2 2 20 20"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  expand: '<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  queue: '<path d="M4 6h12"/><path d="M4 12h12"/><path d="M4 18h8"/><path d="m16 15 5 3-5 3z" fill="currentColor"/>',
  next2: '<path d="M4 6h10"/><path d="M4 12h10"/><path d="M4 18h6"/><path d="M18 9v10"/><path d="m15 12 3-3 3 3"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8"/><path d="M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-3 0-4.5-1.5-6-4l-1.5-2.7a1.5 1.5 0 0 1 2.6-1.5L8 13"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  reply: '<path d="M10 8 4 13l6 5"/><path d="M4 13h10a6 6 0 0 1 6 6"/>',
  eq: '<path d="M4 20v-6M4 10V4M12 20v-8M12 8V4M20 20v-4M20 12V4"/><path d="M1.5 14h5M9.5 8h5M17.5 16h5"/>',
  spark: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="m12 8 1.4 2.6L16 12l-2.6 1.4L12 16l-1.4-2.6L8 12l2.6-1.4z" fill="currentColor"/>',
};
function icon(name, cls = "") { return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`; }
function setIcon(el, name) { if (el._i === name) return; el._i = name; el.setAttribute("viewBox", "0 0 24 24"); el.setAttribute("fill", "none"); el.setAttribute("stroke", "currentColor"); el.setAttribute("stroke-width", "1.9"); el.setAttribute("stroke-linecap", "round"); el.setAttribute("stroke-linejoin", "round"); el.setAttribute("aria-hidden", "true"); el.innerHTML = P[name] || ""; }
function hydrateIcons(root = document) { for (const el of root.querySelectorAll("svg[data-i]")) setIcon(el, el.dataset.i); }

/* ---------------- toasts ---------------- */
// "just now", "5 minutes ago", "yesterday", "3 days ago", or a date
function ago(ts) {
  if (!ts) return "a while ago";
  const s = Math.max(0, (Date.now() - ts) / 1000), n = (v, w) => Math.floor(v) + " " + w + (Math.floor(v) === 1 ? "" : "s") + " ago";
  if (s < 60) return "just now";
  if (s < 3600) return n(s / 60, "minute");
  if (s < 86400) return n(s / 3600, "hour");
  if (s < 172800) return "yesterday";
  if (s < 7 * 86400) return n(s / 86400, "day");
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function toast(text, ms = 2600, onClick) {
  const el = document.createElement("div");
  el.className = "toast"; el.textContent = text;
  if (onClick) { el.classList.add("click"); el.onclick = () => { onClick(); el.remove(); }; }
  $("toasts").appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 320); }, ms);
  while ($("toasts").children.length > 3) $("toasts").firstChild.remove();
}

/* ---------------- identity ---------------- */
const params = new URLSearchParams(location.search);
if (params.get("host")) { store.set("am-host", params.get("host")); history.replaceState(null, "", location.pathname + location.hash); }
const hostKey = store.get("am-host", "");
const phoneRoom = !!(window.AsenaApp && hostKey && location.hostname === "localhost"); // your own room, inside the Android app
let cid = store.get("am-cid", "");
// private: only ever sent to the room server, which shows everyone a hash of it instead
if (!cid) { cid = "c" + [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join(""); store.set("am-cid", cid); }
let myName = store.get("am-name", "");
let myColor = store.get("am-color", COLORS[Math.floor(Math.random() * COLORS.length)]);
let myAvatar = store.get("am-avatar", "");
// visiting from the desktop app: always your account photo (never a leftover from another room on this address)
if (store.get("am-carried") === "1") myAvatar = store.get("am-avatar-url", "");
const isDesktop = /Electron/.test(navigator.userAgent);

/* ---------------- connection ---------------- */
let ws, S = null, joined = false, offset = 0, bestRtt = Infinity;
const serverNow = () => Date.now() + offset;
const send = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
const can = () => !!S?.you?.control;
const handlers = {}; // type -> fn
const on = (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); };

function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host);
  const w = ws; setTimeout(() => { if (w.readyState === 0) w.close(); }, 20000); // hung: onclose tries again
  ws.onopen = () => { bestRtt = Infinity; pingBurst(); if (joined) hello(); };
  ws.onclose = () => { setSync("bad", "reconnecting"); setTimeout(connect, 1200); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "pong") {
      const rtt = Date.now() - m.t;
      if (rtt <= bestRtt) { bestRtt = rtt; offset = m.serverTime + rtt / 2 - Date.now(); }
      return;
    }
    if (m.type === "toast") {
      return toast(m.text, m.ms || 2600, m.go ? () => go(m.go) : null);
    }
    (handlers[m.type] || []).forEach((fn) => fn(m));
  };
}
function pingBurst() { for (let i = 0; i < 6; i++) setTimeout(() => send({ type: "ping", t: Date.now() }), i * 250); }
setInterval(() => { bestRtt = Infinity; pingBurst(); }, 25000);
const hello = () => send({ type: "hello", name: myName, color: myColor, avatar: myAvatar, cid, hostKey, fid: store.get("am-fid", ""), handle: store.get("am-handle", ""), look: store.json("am-dancer", null) });
const expectedPos = () => !S ? 0 : S.playing && !S.starting ? S.position + (serverNow() - S.serverTime) / 1000 * (S.current?.source === "sc" ? 1 : S.settings?.fx?.speed || 1) : S.position;
function setSync(cls, text) { const el = $("sync"); if (!el) return; el.className = "sync " + cls; $("syncText").textContent = text; }

// fetch with this tab's room token (the server answers /api/* only for people in the room)
const authed = (path, opts = {}) => fetch(path, { ...opts, headers: { ...(opts.headers || {}), "x-token": S?.you?.token || "" } });
async function api(path, opts = {}) {
  const r = await authed(path, opts);
  return r.json().catch(() => ({ error: "The server didn't answer properly, try again" }));
}

/* ---------------- avatars ---------------- */
function avatar(p, cls = "", title) {
  const t = title ? ` title="${esc(title)}"` : "";
  return p.avatar ? `<div class="av ${cls}" style="background:${p.color}"${t}><img src="${esc(p.avatar)}" alt="" loading="lazy"></div>`
                  : `<div class="av ${cls}" style="background:${p.color}"${t}>${esc(initials(p.name))}</div>`;
}
let pendingAvatar = null, myAvatarPreview = "";
// crop to a square, shrink to 256px, upload, remember
async function pickAvatar(file) {
  if (!/^image\//.test(file?.type || "")) { toast("Pick a picture"); return null; }
  const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = URL.createObjectURL(file); });
  if (!img) { toast("Couldn't read that picture"); return null; }
  const s = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement("canvas"); c.width = c.height = 256;
  c.getContext("2d").drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 256, 256);
  const blob = await new Promise((ok) => c.toBlob(ok, "image/webp", 0.9)) || await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9));
  if (!S?.you?.token) { pendingAvatar = blob; myAvatarPreview = c.toDataURL(); return "pending"; }
  return uploadAvatar(blob);
}
async function uploadAvatar(blob) {
  const r = await api("/api/upload?kind=avatar", { method: "POST", body: blob, headers: { "content-type": blob.type } });
  if (r.error) { toast(r.error); return null; }
  myAvatar = r.url; store.set("am-avatar", myAvatar); send({ type: "avatar", url: myAvatar });
  return myAvatar;
}
function clearAvatar() { myAvatar = ""; store.set("am-avatar", ""); send({ type: "avatar", url: "" }); }

/* ---------------- popovers + menus ---------------- */
let openPop = null;
function closePop() { if (openPop) { openPop.remove(); openPop._onClose?.(); openPop = null; } }
function popover(anchor, el, { align = "end", above = false } = {}) {
  closePop();
  el.classList.add("pop");
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  let left = align === "start" ? r.left : r.right - w;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = above || r.bottom + h + 8 > innerHeight ? r.top - h - 8 : r.bottom + 8;
  top = Math.max(8, top);
  Object.assign(el.style, { left: left + "px", top: top + "px" });
  openPop = el;
  return el;
}
document.addEventListener("pointerdown", (e) => { if (openPop && !openPop.contains(e.target) && !e.target.closest("[data-pop-anchor]")) closePop(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePop(); });
function menu(anchor, items) {
  const el = document.createElement("div");
  el.className = "menu";
  el.innerHTML = items.map((it, i) => it === "-" ? "<hr>" : it.label && !it.run ? `<div class="label">${esc(it.label)}</div>` : `<button data-mi="${i}">${it.icon ? icon(it.icon) : ""}${esc(it.text)}</button>`).join("");
  el.onclick = (e) => { const b = e.target.closest("[data-mi]"); if (!b) return; const it = items[b.dataset.mi]; closePop(); it.run(); };
  popover(anchor, el);
  el.querySelector("button")?.focus();
}
function ask(title, value, okText = "Save") {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "overlay";
    ov.innerHTML = `<form class="modal"><h2 style="font-size:1.4rem">${esc(title)}</h2><input class="input" maxlength="80"><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn ghost">Cancel</button><button class="btn primary">${esc(okText)}</button></div></form>`;
    const input = ov.querySelector("input"); input.value = value || "";
    const done = (v) => { ov.remove(); resolve(v); };
    ov.querySelector("form").onsubmit = (e) => { e.preventDefault(); done(input.value.trim() || null); };
    ov.querySelector(".ghost").onclick = () => done(null);
    ov.onclick = (e) => { if (e.target === ov) done(null); };
    document.body.appendChild(ov); setTimeout(() => input.select(), 30);
  });
}
async function copy(text, msg = "Copied") {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
  toast(msg);
}

/* ---------------- keyed list: new rows wipe in, removed rows fade ---------------- */
function keyed(container, items, key, html, opts = {}) {
  const old = new Map();
  for (const el of container.children) if (el.dataset.key && !el.classList.contains("leave")) old.set(el.dataset.key, el);
  let prev = null;
  items.forEach((it, i) => {
    const k = key(it), h = html(it, i);
    let el = old.get(k);
    if (el) { old.delete(k); if (el._h !== h) { el.innerHTML = h; el._h = h; } }
    else {
      el = document.createElement("div");
      el.className = "row enter " + (opts.cls || "");
      el.dataset.key = k; el.innerHTML = h; el._h = h;
      el.style.animationDelay = Math.min(i, 10) * 30 + "ms";
      el.addEventListener("animationend", () => { el.classList.remove("enter"); el.style.animationDelay = ""; }, { once: true });
    }
    if (opts.attrs) for (const [a, v] of Object.entries(opts.attrs(it, i))) v === null ? el.removeAttribute(a) : el.setAttribute(a, v);
    if (opts.classes) for (const [c, v] of Object.entries(opts.classes(it, i))) el.classList.toggle(c, !!v);
    const want = prev ? prev.nextSibling : container.firstChild;
    if (want !== el) container.insertBefore(el, want);
    prev = el;
  });
  for (const el of old.values()) { el.classList.add("leave"); setTimeout(() => el.remove(), 200); }
}

/* ---------------- tracks: shared row + actions ---------------- */
const thumbOf = (t) => t?.art || t?.thumb || (t?.source === "yt" ? `https://i.ytimg.com/vi/${t.id}/mqdefault.jpg` : "/brand/icon.png");
function srcTag(t) {
  if (!t) return "";
  if (t.source === "sc") return `<span class="src sc">SoundCloud</span>`;
  if (t.source === "ia") return `<span class="src sc">Free</span>`;
  if (t.source === "pending") return /mzstatic/.test(t.thumb || "") ? "" : `<span class="src sp">Spotify</span>`;
  return `<span class="src yt">YouTube</span>`;
}
// a temporary registry so buttons can reference track objects
// Song buttons point at songs by a short key. The same song always gets the same key: lists re-render several
// times a second, and fresh keys each time pushed older songs (Discover's) out, so their buttons stopped working.
const T = new Map(), TK = new Map(); let tSeq = 0;
function reg(t) {
  const id = (t.uid || [t.source, t.id || t.url || t.q || t.title].join(":")) + "|" + (t.extra || "");
  let k = TK.get(id);
  if (!k) { k = "t" + (++tSeq); TK.set(id, k); if (TK.size > 5000) { const [oid, ok] = TK.entries().next().value; TK.delete(oid); T.delete(ok); } }
  T.set(k, t);
  return k;
}

// the artist behind a track: "Name - Topic" / "NameVEVO" channels, or "Artist - Song" titles on other channels
function artistOf(t) {
  if (!t) return "";
  if (t.artist) return t.artist;
  const a = String(t.author || "").replace(/^official\s+/i, "").replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").replace(/\s+(official|music|records)$/i, "").trim();
  const dash = String(t.title || "").split(/\s[-–—]\s/);
  if (t.source === "yt" && dash.length > 1 && a && !dash[0].toLowerCase().includes(a.toLowerCase().slice(0, 6)) && !/topic$/i.test(t.author || "")) return dash[0].replace(/(?:\s(?:ft\.?|feat\.?|x|&)\s|,).*$/i, "").trim();
  return a;
}
const artistLink = (t, text) => { const a = artistOf(t); return a ? `<a href="#" class="artist-link" data-artist="${esc(a)}">${esc(text ?? t.author ?? a)}</a>` : esc(text ?? t.author ?? ""); };
document.addEventListener("click", (e) => { const a = e.target.closest("[data-artist]"); if (a) { e.preventDefault(); e.stopPropagation(); openArtist(a.dataset.artist); } });
function trackRow(t, i, extra = "") {
  const k = reg(t);
  return `${i != null ? `<span class="idx">${i + 1}</span>` : ""}
    <img class="th ${t.art || /mzstatic/.test(t.thumb || "") || t.source === "sc" || t.source === "ia" || t.source === "pending" ? "sq" : ""}" src="${esc(thumbOf(t))}" alt="" loading="lazy">
    <div class="meta"><div class="t">${esc(t.title)}</div><div class="s">${srcTag(t)}<span>${artistLink(t)}${t.extra ? " · " + esc(t.extra) : ""}${t.duration ? " · " + fmt(t.duration) : ""}</span></div></div>
    <div class="acts">${extra || quickActs(k)}${t.source === "ia" ? `<button class="ib sm" data-save="${k}" title="Download" aria-label="Download">${icon("download")}</button>` : ""}<button class="ib sm" data-tm="${k}" data-pop-anchor title="More" aria-label="More options">${icon("more")}</button></div>`;
}
function quickActs(k) {
  if (can()) return `<button class="ib sm" data-ta="now" data-k="${k}" title="Play now for everyone" aria-label="Play now">${icon("play")}</button><button class="ib sm" data-ta="end" data-k="${k}" title="Add to queue" aria-label="Add to queue">${icon("plus")}</button>`;
  if (S?.settings.requests) return `<button class="ib sm" data-ta="request" data-k="${k}" title="Request this song" aria-label="Request">${icon("hand")}</button>`;
  return "";
}
function trackMenu(anchor, t) {
  const items = [];
  if (can()) {
    items.push({ text: "Play now", icon: "play", run: () => send({ type: "add", track: t, mode: "now" }) });
    items.push({ text: "Play next", icon: "next2", run: () => { send({ type: "add", track: t, mode: "next" }); toast("Playing next"); } });
    items.push({ text: "Add to queue", icon: "queue", run: () => { send({ type: "add", track: t, mode: "end" }); toast("Added to queue"); } });
    items.push("-", { label: "Add to playlist" });
    for (const p of (S?.playlists || []).slice(0, 8)) items.push({ text: p.name, icon: "library", run: () => send({ type: "plAdd", id: p.id, track: t }) });
    items.push({ text: "New playlist…", icon: "plus", run: async () => { const n = await ask("New playlist", "", "Create"); if (n) send({ type: "plCreate", name: n, tracks: [t] }); } });
    items.push("-");
  } else if (S?.settings.requests) {
    items.push({ text: "Request this song", icon: "hand", run: () => { send({ type: "request", track: t }); toast("Request sent"); } }, "-");
  }
  if (can() && t.uid && typeof openPoints === "function" && (S?.current?.uid === t.uid || S?.queue?.some((q) => q.uid === t.uid))) items.push({ text: "Transition (start, end, fade)…", icon: "radio", run: () => openPoints(S.current?.uid === t.uid ? S.current : S.queue.find((q) => q.uid === t.uid)) });
  if (artistOf(t)) items.push({ text: "Go to " + artistOf(t), icon: "users", run: () => openArtist(artistOf(t)) });
  if (t.albumId) items.push({ text: "Go to album", icon: "library", run: () => openAlbum(t.albumId) });
  if (t.source === "yt") items.push({ text: "More like this", icon: "radio", run: () => moreLike(t) });
  if (t.source === "ia") items.push({ text: "Download", icon: "download", run: () => saveSong(t) }, ...(window.asenaSave ? [{ text: "Download to another folder…", icon: "download", run: () => saveSong(t, true) }] : []));
  const url = t.source === "yt" ? `https://youtu.be/${t.id}` : t.source === "sc" || t.source === "ia" ? t.url : null;
  if (url) items.push({ text: "Copy song link", icon: "copy", run: () => copy(url, "Link copied") });
  menu(anchor, items);
}
// Download: only for free (Creative Commons) songs. The desktop app asks for a folder once, then saves there in one
// click; the phone app saves to Music/Asena Music; a browser opens the file to save it.
async function saveSong(t, other) {
  const name = `${artistOf(t) ? artistOf(t) + " - " : ""}${t.title}`.replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").trim().slice(0, 120) + ".mp3";
  try {
    if (window.AsenaApp && AsenaApp.download) return toast(AsenaApp.download(t.url, name));
    if (window.asenaSave) { toast("Downloading…"); return toast(await asenaSave(t.url, name, !!other), 4000); }
  } catch { return toast("Couldn't download that song"); }
  window.open(t.url, "_blank", "noopener");
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-save]"); if (!b) return; e.preventDefault(); e.stopPropagation(); const t = T.get(b.dataset.save); if (t) saveSong(t); }, true);
document.addEventListener("click", (e) => {
  // a song card: the whole picture plays it (the round button only shows on hover, and phones have no hover)
  let a = e.target.closest("[data-ta]");
  if (!a && !e.target.closest("[data-tm],[data-artist]")) { const cov = e.target.closest(".tcard .cover"); if (cov) a = cov.querySelector("[data-ta]"); }
  if (a) {
    const t = T.get(a.dataset.k); if (!t) return;
    const mode = a.dataset.ta;
    if (mode === "request") { send({ type: "request", track: t }); toast("Request sent"); }
    else { send({ type: "add", track: t, mode }); toast(mode === "now" ? (phoneRoom ? "Playing" : "Playing for everyone") : "Added to queue"); }
    setIcon(a.querySelector("svg"), "check");
    return;
  }
  const m = e.target.closest("[data-tm]");
  if (m) { const t = T.get(m.dataset.tm); if (t) trackMenu(m, t); return; }
  // phones, in a room with friends: tap anywhere on a song row for its menu (play, queue, playlist, artist…)
  if (innerWidth <= 700 && !e.target.closest("a,button,input,[draggable=true] .acts")) {
    const row = e.target.closest(".row"), more = row?.querySelector("[data-tm]");
    if (phoneRoom && row?.querySelector("[data-ta=now]")) return row.querySelector("[data-ta=now]").click(); // your own room: a tap plays it
    if (more) { const t = T.get(more.dataset.tm); if (t) trackMenu(more, t); }
  }
});
