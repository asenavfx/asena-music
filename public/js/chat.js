"use strict";
/* Asena Music · chat: text, pictures, GIFs, emoji, reactions, replies */

let unread = 0, replyTo = null, pending = null; // pending = { blob, url, w, h } picture waiting to send
let myPid = ""; // my public id in this room (the server shows everyone a hash of the private am-cid)
const chatOpen = () => !document.body.classList.contains("chat-closed") && (innerWidth > 900 || document.body.classList.contains("m-chat"));
const linkify = (s) => s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
const onlyEmoji = (s) => /^(\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s){1,12}$/u.test(s) && /\p{Extended_Pictographic}/u.test(s);

function msgHtml(m) {
  const role = m.role === "host" ? '<span class="role host">Host</span>' : m.role === "dj" ? '<span class="role dj">DJ</span>' : "";
  const media = m.media ? `<button class="media" data-zoom="${esc(m.media.url)}" aria-label="Open picture"><img src="${esc(m.media.url)}" alt="${m.media.kind === "gif" ? "GIF" : "Picture"} from ${esc(m.name)}" loading="lazy" ${m.media.w && m.media.h ? `width="${m.media.w}" height="${m.media.h}"` : ""}></button>` : "";
  return `${avatar(m)}
    <div class="who" style="color:${m.color}">${esc(m.name)} ${role}<time>${new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time></div>
    <div>${m.reply ? `<div class="quote">↪ ${esc(m.reply.name)}: ${esc(m.reply.text)}</div>` : ""}
      ${m.text ? `<div class="text ${onlyEmoji(m.text) ? "big" : ""}">${linkify(esc(m.text))}</div>` : ""}${media}
      <div class="rx">${rxHtml(m)}</div></div>
    <div class="tools"><button data-qr="❤️" aria-label="React heart">❤️</button><button data-qr="😂" aria-label="React laugh">😂</button><button data-qr="🔥" aria-label="React fire">🔥</button><button data-qr="💀" aria-label="React skull">💀</button>
      <button data-rxpick aria-label="More reactions" data-pop-anchor>${icon("smile")}</button><button data-reply aria-label="Reply">${icon("reply")}</button></div>`;
}
function rxHtml(m) {
  return Object.entries(m.reactions || {}).map(([e, who]) => `<button data-qr="${esc(e)}" class="${who.includes(myPid) ? "mine" : ""}" title="${who.length}">${esc(e)} ${who.length}</button>`).join("");
}
const chatMsgs = new Map();
function addChat(m, quiet) {
  const log = $("chatLog");
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
  const el = document.createElement("div");
  el.dataset.id = m.id;
  if (m.system) { el.className = "msg sys"; el.textContent = m.text; }
  else {
    chatMsgs.set(m.id, m);
    const prev = log.lastElementChild;
    const cont = prev && prev.dataset.cid === m.cid && !prev.classList.contains("sys") && m.ts - Number(prev.dataset.ts) < 5 * 60e3 && !m.reply;
    el.className = "msg" + (cont ? " cont" : "") + (quiet ? "" : " enter");
    el.dataset.cid = m.cid; el.dataset.ts = m.ts;
    el.innerHTML = msgHtml(m);
    if (!quiet && m.text && onlyEmoji(m.text) && [...m.text.trim()].length <= 6) floatEmoji(m.text.trim(), m.name, m.color);
  }
  log.appendChild(el);
  while (log.children.length > 200) log.firstChild.remove();
  if (near || m.cid === myPid || quiet) log.scrollTop = log.scrollHeight;
  if (!quiet && !m.system && m.cid !== myPid && !chatOpen()) { unread++; updateUnread(); }
}
function updateUnread() { $("chatDotM").hidden = !unread; $("chatDotM").textContent = unread; $("chatToggle").classList.toggle("on", !!unread); }
on("chatlog", (m) => { myPid = m.you || myPid; $("chatLog").innerHTML = ""; chatMsgs.clear(); m.msgs.forEach((x) => addChat(x, true)); });
on("chat", (m) => addChat(m.msg));
on("chatReact", (m) => {
  const msg = chatMsgs.get(m.id); if (!msg) return;
  msg.reactions = m.reactions;
  const el = $("chatLog").querySelector(`[data-id="${m.id}"] .rx`); if (el) el.innerHTML = rxHtml(msg);
});
let typingTimer;
on("typing", (m) => { $("typing").textContent = `${m.name} is typing…`; clearTimeout(typingTimer); typingTimer = setTimeout(() => ($("typing").textContent = ""), 2500); });

$("chatLog").addEventListener("click", (e) => {
  const msgEl = e.target.closest(".msg"); const id = msgEl?.dataset.id;
  const q = e.target.closest("[data-qr]"); if (q && id) return send({ type: "msgReact", id, emoji: q.dataset.qr });
  const pick = e.target.closest("[data-rxpick]"); if (pick && id) return emojiPicker(pick, (em) => send({ type: "msgReact", id, emoji: em }));
  if (e.target.closest("[data-reply]") && id) { const m = chatMsgs.get(id); replyTo = m; $("replyBar").hidden = false; $("replyBar").querySelector("span").textContent = `Replying to ${m.name}`; $("chatIn").focus(); return; }
  const z = e.target.closest("[data-zoom]"); if (z) { const lb = document.createElement("div"); lb.className = "lightbox"; lb.innerHTML = `<img src="${esc(z.dataset.zoom)}" alt="">`; lb.onclick = () => lb.remove(); document.body.appendChild(lb); }
});
$("replyCancel").onclick = () => { replyTo = null; $("replyBar").hidden = true; };

/* ---------- composer ---------- */
const chatIn = $("chatIn");
function grow() { chatIn.style.height = "auto"; chatIn.style.height = Math.min(120, chatIn.scrollHeight) + "px"; }
let typedAt = 0;
chatIn.addEventListener("input", () => { grow(); if (chatIn.value.trim() && Date.now() - typedAt > 1000) { typedAt = Date.now(); send({ type: "typing" }); } });
chatIn.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("composer").requestSubmit(); } });
$("composer").onsubmit = async (e) => {
  e.preventDefault();
  const text = chatIn.value.trim();
  if (!text && !pending) return;
  if (S && !S.settings.chat && !can()) return toast("The host turned chat off");
  let media = null;
  if (pending) {
    const p = pending; clearAttach();
    toast("Sending picture…", 1200);
    const r = await api("/api/upload", { method: "POST", body: p.blob, headers: { "content-type": p.blob.type } });
    if (r.error) return toast(r.error);
    media = { url: r.url, w: p.w, h: p.h };
  }
  send({ type: "chat", text, media, replyTo: replyTo?.id });
  chatIn.value = ""; grow(); replyTo = null; $("replyBar").hidden = true;
};

/* ---------- pictures: pick, paste, drop ---------- */
$("imgBtn").onclick = () => $("fileIn").click();
$("fileIn").onchange = (e) => { const f = e.target.files[0]; if (f) attachFile(f); e.target.value = ""; };
chatIn.addEventListener("paste", (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); attachFile(f); } });
const chatEl = $("chat");
chatEl.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); chatEl.classList.add("drop"); } });
chatEl.addEventListener("dragleave", (e) => { if (!chatEl.contains(e.relatedTarget)) chatEl.classList.remove("drop"); });
chatEl.addEventListener("drop", (e) => { e.preventDefault(); chatEl.classList.remove("drop"); const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/")); if (f) attachFile(f); });

async function attachFile(f) {
  if (S && !S.settings.images) return toast("The host turned pictures off");
  if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) return toast("Only png, jpg, webp or gif");
  let blob = f, w = 0, h = 0;
  const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = URL.createObjectURL(f); });
  if (!img) return toast("Couldn't read that picture");
  w = img.naturalWidth; h = img.naturalHeight;
  // shrink big photos before sending (gifs stay animated)
  if (f.type !== "image/gif" && (w > 1600 || h > 1600 || f.size > 1.5e6)) {
    const s = Math.min(1, 1600 / Math.max(w, h));
    const c = document.createElement("canvas"); c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    blob = await new Promise((ok) => c.toBlob(ok, "image/webp", 0.86)) || await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.86));
    w = c.width; h = c.height;
  }
  if (blob.size > 8 * 1024 * 1024) return toast("That picture is too big (8 MB max)");
  pending = { blob, w, h };
  $("attach").hidden = false;
  $("attach").innerHTML = `<div class="thumb"><img src="${img.src}" alt="Picture to send"><button type="button" aria-label="Remove picture">✕</button></div>`;
  $("attach").querySelector("button").onclick = clearAttach;
  chatIn.focus();
}
function clearAttach() { pending = null; $("attach").hidden = true; $("attach").innerHTML = ""; }

/* ---------- emoji picker (shared by composer + reactions) ---------- */
function emojiPicker(anchor, pick) {
  const recent = store.json("am-recent-emoji", []);
  const el = document.createElement("div");
  el.className = "emoji-pop";
  const cats = recent.length ? [{ icon: "🕘", name: "Recent", list: recent }, ...EMOJI_CATS] : EMOJI_CATS;
  el.innerHTML = `<div class="cats">${cats.map((c, i) => `<button type="button" data-cat="${i}" title="${c.name}" class="${i ? "" : "on"}">${c.icon}</button>`).join("")}</div>
    <div class="search"><input class="input" placeholder="Search emoji" aria-label="Search emoji"></div><div class="grid-e"></div>`;
  const grid = el.querySelector(".grid-e");
  const render = (q) => {
    if (q) {
      const ql = q.toLowerCase();
      const hits = EMOJI_CATS.flatMap((c) => c.list).filter((e, i, a) => a.indexOf(e) === i && (EMOJI_WORDS[e] || "").includes(ql));
      grid.innerHTML = hits.length ? hits.map((e) => `<button type="button">${e}</button>`).join("") : `<div class="lbl">No match</div>`;
    } else grid.innerHTML = cats.map((c, i) => `<div class="lbl" data-sec="${i}">${c.name}</div>${c.list.map((e) => `<button type="button">${e}</button>`).join("")}`).join("");
  };
  render("");
  el.querySelector(".search input").oninput = (e) => render(e.target.value.trim());
  el.querySelector(".cats").onclick = (e) => {
    const b = e.target.closest("[data-cat]"); if (!b) return;
    el.querySelectorAll(".cats button").forEach((x) => x.classList.toggle("on", x === b));
    el.querySelector(".search input").value = ""; render("");
    grid.querySelector(`[data-sec="${b.dataset.cat}"]`)?.scrollIntoView({ block: "start" });
  };
  grid.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const em = b.textContent;
    store.set("am-recent-emoji", JSON.stringify([em, ...recent.filter((x) => x !== em)].slice(0, 24)));
    pick(em);
  };
  popover(anchor, el, { above: true });
  setTimeout(() => el.querySelector(".search input").focus(), 30);
}
$("emojiBtn").onclick = (e) => emojiPicker(e.currentTarget, (em) => {
  const s = chatIn.selectionStart ?? chatIn.value.length;
  chatIn.value = chatIn.value.slice(0, s) + em + chatIn.value.slice(chatIn.selectionEnd ?? s);
  chatIn.selectionStart = chatIn.selectionEnd = s + em.length; grow();
});
$("emojiBtn").setAttribute("data-pop-anchor", "");

/* ---------- GIFs (GIPHY) ---------- */
$("gifBtn").setAttribute("data-pop-anchor", "");
$("gifBtn").onclick = (e) => {
  const el = document.createElement("div");
  el.className = "gif-pop";
  if (!S?.settings.hasGiphy) {
    el.innerHTML = `<div class="need"><b style="font-size:1.1rem">GIFs need a free GIPHY key</b>${S?.you.host
      ? `<span>Takes a minute: create a free key on GIPHY, then paste it in Room → Chat.</span><a class="btn primary" href="https://developers.giphy.com/dashboard/?create=true" target="_blank" rel="noopener">Get a free key</a><button class="btn" data-goroom>Paste it in Room</button>`
      : `<span>Ask the host to add one in Room settings.</span>`}</div>`;
    el.querySelector("[data-goroom]")?.addEventListener("click", () => { closePop(); go("room"); setTimeout(() => $("sGiphy").focus(), 300); });
    return popover(e.currentTarget, el, { above: true });
  }
  el.innerHTML = `<div class="search"><input class="input" placeholder="Search GIPHY" aria-label="Search GIFs"></div><div class="gifs"></div><div class="credit">Powered by GIPHY</div>`;
  const box = el.querySelector(".gifs");
  const load = debounce(async (q) => {
    box.innerHTML = '<div class="skel"></div>'.repeat(4);
    const r = await api("/api/gifs?q=" + encodeURIComponent(q));
    if (r.error) { box.innerHTML = `<div class="need">${r.error === "NO_KEY" ? "No GIPHY key set" : esc(r.error)}</div>`; return; }
    box._g = r.gifs;
    box.innerHTML = r.gifs.map((g, i) => `<button type="button" data-g="${i}" aria-label="${esc(g.title || "GIF")}"><img src="${esc(g.preview)}" alt="" loading="lazy"></button>`).join("") || `<div class="need">Nothing found</div>`;
  }, 300);
  el.querySelector("input").oninput = (ev) => load(ev.target.value.trim());
  box.onclick = (ev) => {
    const b = ev.target.closest("[data-g]"); if (!b) return;
    const g = box._g[b.dataset.g];
    send({ type: "chat", text: chatIn.value.trim(), media: { url: g.url, w: g.w, h: g.h }, replyTo: replyTo?.id });
    chatIn.value = ""; grow(); replyTo = null; $("replyBar").hidden = true; closePop();
  };
  popover(e.currentTarget, el, { above: true });
  load("");
  setTimeout(() => el.querySelector("input").focus(), 30);
};

/* ---------- floating reactions over the stage ---------- */
function floatEmoji(emoji, name, color) {
  const layer = $("floaters");
  if (!layer || layer.children.length > 30 || document.hidden) return;
  const el = document.createElement("div");
  el.className = "floater";
  el.style.left = 8 + Math.random() * 84 + "%";
  el.style.setProperty("--dx", Math.random() * 120 - 60 + "px");
  el.style.setProperty("--rot", Math.random() * 50 - 25 + "deg");
  el.style.setProperty("--dur", 2.4 + Math.random() * 1.2 + "s");
  el.innerHTML = `<span>${esc(emoji)}</span>${name ? `<small style="color:${color}">${esc(name)}</small>` : ""}`;
  layer.appendChild(el);
  el.addEventListener("animationend", () => el.remove());
}
on("react", (m) => floatEmoji(m.emoji, m.name, m.color));
$("reacts").onclick = (e) => { const b = e.target.closest("[data-e]"); if (b) send({ type: "react", emoji: b.dataset.e }); };
