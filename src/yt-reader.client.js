(async () => {
  /* Asena Music bookmark: runs on music.youtube.com in your own browser when you click it.
     Reads your YouTube Music history + liked songs and hands them to Asena Music on this PC (localhost). */
  const PORT = "__PORT__", KEY = "__KEY__";
  const say = (t) => { let b = document.getElementById("asena-say"); if (!b) { b = document.createElement("div"); b.id = "asena-say"; b.style.cssText = "position:fixed;z-index:99999;left:50%;top:18px;transform:translateX(-50%);max-width:80vw;background:#0b0b0a;color:#ece8df;border:1px solid #444;padding:12px 18px;border-radius:10px;font:600 14px Segoe UI,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)"; document.body.appendChild(b); } b.textContent = t; };
  if (location.hostname !== "music.youtube.com") { if (confirm("Asena Music: this works on YouTube Music. Open music.youtube.com now? Then click the bookmark again.")) location.href = "https://music.youtube.com/"; return; }
  const w = window.open("http://localhost:" + PORT + "/yt-import#wait", "asena-import");
  const fail = (msg) => { say("Asena Music: " + msg); if (w) w.location.href = "http://localhost:" + PORT + "/yt-import#err=" + encodeURIComponent(msg); };
  say("Asena Music: reading your music…");
  try {
    const rows = (d) => {
      const out = [];
      const walk = (o) => {
        if (!o || typeof o !== "object") return;
        const r = o.musicResponsiveListItemRenderer;
        if (r) {
          const id = (r.playlistItemData && r.playlistItemData.videoId) || (JSON.stringify(r).match(/"videoId":"([\w-]{11})"/) || [])[1];
          const cols = (r.flexColumns || []).map((c) => (((c.musicResponsiveListItemFlexColumnRenderer || {}).text || {}).runs || []).map((x) => x.text).join(""));
          if (id) out.push({ id, title: cols[0] || "", author: String(cols[1] || "").split(" • ")[0] });
          return;
        }
        for (const k in o) walk(o[k]);
      };
      walk(d); return out;
    };
    const uniq = (a) => { const s = new Set(); return a.filter((x) => !s.has(x.id) && s.add(x.id)); };
    const notes = [];

    // 1) load the History and Liked music pages the way YouTube Music itself does (uses the account/channel you're on)
    const unesc = (s) => s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[\s\S])/g, (m, c) => c[0] === "x" || c[0] === "u" ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === "n" ? "\n" : c === "t" ? "\t" : c);
    const fromPage = async (path) => {
      const r = await fetch(path, { credentials: "include" });
      const html = await r.text();
      const out = [], re = /data:\s*'((?:[^'\\]|\\[\s\S])*)'/g;
      let m;
      while ((m = re.exec(html))) { try { out.push(...rows(JSON.parse(unesc(m[1])))); } catch (e) {} }
      notes.push(path + " " + r.status + " " + out.length);
      return out;
    };
    let history = await fromPage("/history");
    let liked = await fromPage("/playlist?list=LM");

    // 2) fallback: YouTube Music's own API, signed the way the site signs it (incl. channel / brand account id)
    if (history.length < 5 || liked.length < 5) {
      const cfg = (window.ytcfg && (ytcfg.data_ || {})) || {};
      const cookie = (n) => (document.cookie.match(new RegExp("(?:^|; )" + n + "=([^;]+)")) || [])[1];
      const sid = cookie("SAPISID") || cookie("__Secure-3PAPISID"), sid1 = cookie("__Secure-1PAPISID"), sid3 = cookie("__Secure-3PAPISID");
      if (sid && cfg.INNERTUBE_CONTEXT) {
        const ts = Math.floor(Date.now() / 1000), origin = "https://music.youtube.com";
        const h = async (v) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(ts + " " + v + " " + origin)))].map((b) => b.toString(16).padStart(2, "0")).join("");
        let auth = "SAPISIDHASH " + ts + "_" + (await h(sid));
        if (sid1) auth += " SAPISID1PHASH " + ts + "_" + (await h(sid1));
        if (sid3) auth += " SAPISID3PHASH " + ts + "_" + (await h(sid3));
        const headers = { "content-type": "application/json", authorization: auth, "x-origin": origin, "x-goog-authuser": String(cfg.SESSION_INDEX || 0), "x-youtube-client-name": "67", "x-youtube-client-version": String(cfg.INNERTUBE_CLIENT_VERSION || "") };
        if (cfg.DELEGATED_SESSION_ID) headers["x-goog-pageid"] = cfg.DELEGATED_SESSION_ID;
        if (cfg.VISITOR_DATA) headers["x-goog-visitor-id"] = cfg.VISITOR_DATA;
        const post = async (q, body) => { const r = await fetch("/youtubei/v1/browse?prettyPrint=false" + q, { method: "POST", credentials: "include", headers, body: JSON.stringify({ context: cfg.INNERTUBE_CONTEXT, ...body }) }); notes.push("api " + r.status); return r.ok ? r.json() : {}; };
        const tok = (d) => (JSON.stringify(d).match(/"continuation":"([^"]+)"/) || [])[1];
        const collect = async (id, pages) => { let d = await post("", { browseId: id }), all = rows(d); for (let i = 1; i < pages; i++) { const t = tok(d); if (!t) break; d = await post("&ctoken=" + t + "&continuation=" + t + "&type=next", {}); const m2 = rows(d); if (!m2.length) break; all = all.concat(m2); } return all; };
        if (history.length < 5) history = history.concat(await collect("FEmusic_history", 3));
        if (liked.length < 5) liked = liked.concat(await collect("VLLM", 4));
      } else notes.push(sid ? "no page config" : "not signed in");
    }
    history = uniq(history); liked = uniq(liked);

    if (!history.length && !liked.length) {
      const signedIn = !!((window.ytcfg && ytcfg.data_ && ytcfg.data_.LOGGED_IN));
      return fail(signedIn ? "YouTube Music didn't share any history or likes (" + notes.join(", ") + "). Is YouTube Music history turned on for this account?" : "sign in to YouTube Music first (top right), then click the bookmark again.");
    }
    const slim = (a) => a.slice(0, 300).map((x) => [x.id, x.title.slice(0, 90), x.author.slice(0, 60)]);
    say("Asena Music: sending " + history.length + " + " + liked.length + " songs…");
    const url = "http://localhost:" + PORT + "/yt-import#k=" + KEY + "&d=" + encodeURIComponent(JSON.stringify({ h: slim(history), l: slim(liked) }));
    if (w) { w.location.href = url; say("Asena Music: done, " + history.length + " from your history and " + liked.length + " liked songs are in."); }
    else say("Asena Music: allow pop-ups for music.youtube.com (icon in the address bar), then click the bookmark again.");
  } catch (e) { fail("something went wrong (" + e.message + ")"); }
})()
