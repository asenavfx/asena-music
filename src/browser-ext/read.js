// Reads your YouTube Music History and Liked music pages (the same pages you see) into simple song lists.
// Shared by the background worker and the YouTube Music tab.
var AsenaRead = (() => {
  const rows = (d) => {
    const out = [];
    const walk = (o) => {
      if (!o || typeof o !== "object") return;
      const r = o.musicResponsiveListItemRenderer;
      if (r) {
        const id = (r.playlistItemData && r.playlistItemData.videoId) || (JSON.stringify(r).match(/"videoId":"([\w-]{11})"/) || [])[1];
        const cols = (r.flexColumns || []).map((c) => (((c.musicResponsiveListItemFlexColumnRenderer || {}).text || {}).runs || []).map((x) => x.text).join(""));
        if (id) out.push([id, String(cols[0] || "").slice(0, 90), String(cols[1] || "").split(" • ")[0].slice(0, 60)]);
        return;
      }
      for (const k in o) walk(o[k]);
    };
    walk(d);
    return out;
  };
  // the page embeds its data as escaped strings: initialData.push({ ..., data: '\x7b...' })
  const unesc = (s) => s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[\s\S])/g, (m, c) => (c[0] === "x" || c[0] === "u" ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === "n" ? "\n" : c === "t" ? "\t" : c));
  async function page(url) {
    const r = await fetch(url, { credentials: "include" });
    const html = await r.text();
    const out = [], re = /data:\s*'((?:[^'\\]|\\[\s\S])*)'/g;
    let m;
    while ((m = re.exec(html))) { try { out.push(...rows(JSON.parse(unesc(m[1])))); } catch (e) {} }
    const seen = new Set();
    return { list: out.filter((x) => !seen.has(x[0]) && seen.add(x[0])), signedIn: /"LOGGED_IN":true/.test(html), status: r.status };
  }
  async function lists(base) {
    const [h, l] = await Promise.all([page(base + "/history"), page(base + "/playlist?list=LM")]);
    return { h: h.list.slice(0, 300), l: l.list.slice(0, 300), signedIn: h.signedIn || l.signedIn };
  }
  return { lists };
})();
