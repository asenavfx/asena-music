// Asena Music AI helpers on the relay: the Anthropic key stays on this server (ANTHROPIC_API_KEY in
// /etc/asena-relay.env), apps reach it through /_s/ai/* with their friend ID + key.
//   queue: "late night drive, dark trap" -> a list of real songs { title, artist }
//   parse: a messy YouTube title -> { artist, song } so lyrics and covers can be found
// Every call's token use is added to usage.json, so spending can be checked any time.
"use strict";
const fs = require("fs"), path = require("path");

const MODELS = { queue: process.env.AI_QUEUE_MODEL || "claude-haiku-5-5", parse: "claude-haiku-5-5" };
// $ per million tokens [input, output] (Haiku 5.5 up to 100K-token prompts; Sonnet 5.5)
const PRICE = { "claude-haiku-5-5": [0.10, 0.50], "claude-sonnet-5-5": [2, 10] };
// shortcut: daily caps are counted in memory and start over when the relay restarts; a Console spend limit is the real ceiling
const DAILY = { queue: { user: 60, all: 1500 }, parse: { user: 600, all: 15000 } };

function createAI({ dataDir, log = () => {} }) {
  let client = null;
  const api = () => {
    if (!process.env.ANTHROPIC_API_KEY) throw Object.assign(new Error("AI_OFF"), { status: 503 });
    if (!client) { const { Anthropic } = require("@anthropic-ai/sdk"); client = new Anthropic({ timeout: 30000, maxRetries: 1 }); }
    return client;
  };

  // ---------- usage, kept on disk ----------
  const FILE = path.join(dataDir, "ai-usage.json");
  let usage = {}; try { usage = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch {}
  let saveT = null;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => fs.writeFile(FILE, JSON.stringify(usage), () => {}), 2000); };
  function count(kind, model, u) {
    const day = new Date().toISOString().slice(0, 10), d = usage[day] || (usage[day] = {});
    const k = d[kind] || (d[kind] = { calls: 0, input: 0, output: 0, usd: 0 });
    const [pi, po] = PRICE[model] || [0, 0];
    k.calls++; k.input += u.input_tokens || 0; k.output += u.output_tokens || 0;
    k.usd = Math.round((k.usd + ((u.input_tokens || 0) * pi + (u.output_tokens || 0) * po) / 1e6) * 1e6) / 1e6;
    save();
  }

  // ---------- daily caps ----------
  let today = "", calls = new Map();
  function allowed(kind, id) {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== today) { today = day; calls = new Map(); }
    const u = kind + "|" + id, all = kind + "|*";
    if ((calls.get(u) || 0) >= DAILY[kind].user || (calls.get(all) || 0) >= DAILY[kind].all) return false;
    calls.set(u, (calls.get(u) || 0) + 1); calls.set(all, (calls.get(all) || 0) + 1);
    return true;
  }

  async function ask(kind, system, content, schema, maxTokens) {
    const model = MODELS[kind];
    const r = await api().messages.create({
      model, max_tokens: maxTokens, system,
      thinking: { type: "disabled" }, // it used up the token limit before answering, and made mixes slow
      messages: [{ role: "user", content }],
      output_config: { effort: "low", format: { type: "json_schema", schema } },
    });
    count(kind, model, r.usage || {});
    if (r.stop_reason !== "end_turn") throw Object.assign(new Error(r.stop_reason === "refusal" ? "AI_REFUSED" : "AI_CUT_OFF"), { status: 502 });
    const text = r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return JSON.parse(text);
  }

  const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

  async function queue(prompt, n) {
    n = Math.max(5, Math.min(25, n | 0 || 15));
    const out = await ask("queue",
      "You pick songs for a group listening session. Answer with real, released songs that exist on YouTube, " +
      "using each song's official title and main artist exactly as released. No made-up songs, no duplicates, " +
      "at most two songs by the same artist. Mix well-known and less obvious picks that fit the request.",
      `Request: ${prompt}\nPick ${n} songs.`,
      { type: "object", additionalProperties: false, required: ["tracks"], properties: {
        tracks: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "artist"],
          properties: { title: { type: "string" }, artist: { type: "string" } } } } } },
      4000);
    return (out.tracks || []).slice(0, n).map((t) => ({ title: clip(t.title, 120), artist: clip(t.artist, 80) })).filter((t) => t.title && t.artist);
  }

  const parsed = new Map(); // title|author -> answer (titles repeat a lot)
  async function parse(title, author) {
    const key = title + "|" + author;
    if (parsed.has(key)) return parsed.get(key);
    const out = await ask("parse",
      "You read YouTube video titles of songs. Give the song's main artist and the song's real title, without " +
      "extras like (Official Video), [Lyrics], slowed, sped up, remix tags, or featured artists. " +
      "If the video isn't a song, set music to false.",
      `Video title: ${title}\nChannel: ${author}`,
      { type: "object", additionalProperties: false, required: ["music", "artist", "song"], properties: {
        music: { type: "boolean" }, artist: { type: "string" }, song: { type: "string" } } },
      1000);
    const v = { music: !!out.music, artist: clip(out.artist, 80), song: clip(out.song, 120) };
    parsed.set(key, v); if (parsed.size > 20000) parsed.delete(parsed.keys().next().value);
    return v;
  }

  /** POST /_s/ai/<kind> from a signed-in app. Returns [status, body]. */
  async function handle(kind, b, me) {
    if (kind !== "queue" && kind !== "parse") return [404, { error: "NOT_FOUND" }];
    if (!process.env.ANTHROPIC_API_KEY) return [503, { error: "AI_OFF" }];
    if (!allowed(kind, me.id)) return [429, { error: "AI_DAILY_LIMIT" }];
    try {
      if (kind === "queue") {
        const prompt = clip(b.prompt, 200); if (!prompt) return [400, { error: "EMPTY" }];
        return [200, { tracks: await queue(prompt, b.n) }];
      }
      const title = clip(b.title, 200); if (!title) return [400, { error: "EMPTY" }];
      return [200, await parse(title, clip(b.author, 100))];
    } catch (e) {
      log("ai " + kind + ": " + (e.status || "") + " " + e.message);
      return [e.message === "AI_REFUSED" ? 422 : 502, { error: e.message.startsWith("AI_") ? e.message : "AI_BUSY" }];
    }
  }

  return { handle, usage: () => usage, _internal: { queue, parse } };
}
module.exports = { createAI };
