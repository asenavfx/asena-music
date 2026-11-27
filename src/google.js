// Connect YouTube by scanning a QR code (Google's "sign in on another device" flow, like YouTube on a TV).
// Needs Asena Music registered once in Google Cloud: an OAuth client of type "TVs and Limited Input devices"
// with the YouTube Data API turned on. The token only allows reading (youtube.readonly) and stays on this PC.
const fs = require("fs");
const path = require("path");

const SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

function createGoogle({ dataDir, log = () => {} }) {
  const file = path.join(dataDir, "google.json");
  let st = (() => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } })();
  const save = () => fs.writeFile(file, JSON.stringify(st), () => {});
  let pending = null; // current device sign-in

  async function post(url, form) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, ...j };
  }

  async function accessToken() {
    if (st.access_token && st.expiry > Date.now() + 60e3) return st.access_token;
    if (!st.refresh_token) throw new Error("Not connected");
    const j = await post("https://oauth2.googleapis.com/token", { client_id: st.clientId, client_secret: st.clientSecret, refresh_token: st.refresh_token, grant_type: "refresh_token" });
    if (!j.access_token) { if (j.error === "invalid_grant") { delete st.refresh_token; save(); } throw new Error(j.error_description || j.error || "Couldn't refresh the Google sign-in"); }
    st.access_token = j.access_token; st.expiry = Date.now() + (j.expires_in || 3600) * 1000; save();
    return st.access_token;
  }

  // step 1: get a code to show (as QR + text); step 2: poll until approved
  async function startDevice(onDone) {
    if (!st.clientId || !st.clientSecret) throw new Error("Set up Google first");
    const j = await post("https://oauth2.googleapis.com/device/code", { client_id: st.clientId, scope: SCOPE });
    if (!j.device_code) throw new Error(j.error === "invalid_client" ? "Google doesn't recognise that Client ID. Check you copied it fully and that its type is TVs and Limited Input devices." : j.error === "invalid_scope" ? "This client type can't read YouTube. Make a new OAuth client of type TVs and Limited Input devices." : j.error_description || j.error || "Google didn't give a sign-in code");
    const my = pending = { code: j.user_code, url: j.verification_url || "https://www.google.com/device", expires: Date.now() + j.expires_in * 1000 };
    let every = (j.interval || 5) * 1000;
    const poll = async () => {
      if (pending !== my) return;
      if (Date.now() > my.expires) { pending = null; return onDone(new Error("The code expired, try again")); }
      const t = await post("https://oauth2.googleapis.com/token", { client_id: st.clientId, client_secret: st.clientSecret, device_code: j.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }).catch(() => ({ error: "network" }));
      if (t.access_token) {
        st.access_token = t.access_token; st.refresh_token = t.refresh_token || st.refresh_token; st.expiry = Date.now() + (t.expires_in || 3600) * 1000; save();
        pending = null; return onDone(null);
      }
      if (t.error === "slow_down") every += 5000;
      if (t.error === "access_denied") { pending = null; return onDone(new Error("You said no on Google's page")); }
      if (t.error && !["authorization_pending", "slow_down", "network"].includes(t.error)) { pending = null; return onDone(new Error(t.error_description || t.error)); }
      setTimeout(poll, every);
    };
    setTimeout(poll, every);
    return my;
  }

  // ---- reading your music ----
  const rows = (data) => {
    const out = [];
    const walk = (o) => {
      if (!o || typeof o !== "object") return;
      const r = o.musicResponsiveListItemRenderer;
      if (r) {
        const id = r.playlistItemData?.videoId || (JSON.stringify(r).match(/"videoId":"([\w-]{11})"/) || [])[1];
        const cols = (r.flexColumns || []).map((c) => (c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map((x) => x.text).join(""));
        if (id) out.push({ id, title: cols[0] || "", author: String(cols[1] || "").split(" • ")[0] });
        return;
      }
      for (const k in o) walk(o[k]);
    };
    walk(data); return out;
  };
  // YouTube Music's own lists (history, liked music), read with your token
  async function ytm(browseId) {
    const tok = await accessToken();
    const r = await fetch("https://music.youtube.com/youtubei/v1/browse?prettyPrint=false", {
      method: "POST",
      headers: { authorization: "Bearer " + tok, "content-type": "application/json", "user-agent": UA, origin: "https://music.youtube.com", "x-origin": "https://music.youtube.com" },
      body: JSON.stringify({ context: { client: { clientName: "WEB_REMIX", clientVersion: "1.20241106.01.00", hl: "en" } }, browseId }),
    });
    if (!r.ok) throw new Error("YouTube Music said " + r.status);
    return rows(await r.json());
  }
  // official API backup: videos you liked, only YouTube's "Music" category (10)
  async function likedMusic() {
    const out = [];
    let page = "";
    for (let i = 0; i < 6; i++) {
      const tok = await accessToken();
      const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?myRating=like&part=snippet&maxResults=50${page ? "&pageToken=" + page : ""}`, { headers: { authorization: "Bearer " + tok } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message || "YouTube API said " + r.status);
      for (const v of j.items || []) if (v.snippet?.categoryId === "10") out.push({ id: v.id, title: v.snippet.title, author: (v.snippet.channelTitle || "").replace(/\s*-\s*Topic$/i, "") });
      page = j.nextPageToken; if (!page) break;
    }
    return out;
  }

  async function readTaste() {
    const [history, liked, likedVids] = await Promise.all([
      ytm("FEmusic_history").catch((e) => { log("ytm history: " + e.message); return []; }),
      ytm("VLLM").catch(() => []),
      likedMusic().catch((e) => { log("liked: " + e.message); return []; }),
    ]);
    if (!history.length && !liked.length && !likedVids.length) throw new Error("Connected, but YouTube didn't return any music yet");
    const map = new Map(), now = Date.now();
    history.forEach((t, i) => { const m = map.get(t.id) || { ...t, count: 0, last: now - i * 3600e3 }; m.count++; map.set(t.id, m); });
    [...liked, ...likedVids].forEach((t, i) => { const m = map.get(t.id) || { ...t, count: 0, last: now - (i + 50) * 6 * 3600e3 }; m.count += 3; map.set(t.id, m); });
    return { items: [...map.values()].sort((a, b) => b.count - a.count || b.last - a.last).slice(0, 400), history: history.length, liked: new Set([...liked, ...likedVids].map((x) => x.id)).size };
  }

  return {
    status: () => ({ setup: !!(st.clientId && st.clientSecret), connected: !!st.refresh_token, pending: pending && { code: pending.code, url: pending.url, expires: pending.expires } }),
    setClient(id, secret) {
      id = String(id || "").trim(); secret = String(secret || "").trim();
      if (!id && !secret) { pending = null; st = {}; save(); return "CLEARED"; }
      if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return "That Client ID should end with .apps.googleusercontent.com";
      if (secret.length < 10) return "Paste the Client secret too";
      st = { clientId: id, clientSecret: secret }; save(); return null;
    },
    startDevice, readTaste,
    cancel() { pending = null; },
    disconnect() {
      if (st.refresh_token) post("https://oauth2.googleapis.com/revoke", { token: st.refresh_token }).catch(() => {});
      delete st.refresh_token; delete st.access_token; save();
    },
  };
}

module.exports = { createGoogle };
