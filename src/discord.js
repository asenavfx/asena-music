// Discord "Listening to Asena Music" status, using Discord's local connection (no extra packages).
// Needs a Discord Application ID (free, made once at discord.com/developers/applications).
const net = require("net");

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2 };

class DiscordPresence {
  constructor(onState) {
    this.onState = onState || (() => {});
    this.sock = null; this.ready = false; this.clientId = ""; this.pending = null; this.retry = null; this.buf = Buffer.alloc(0);
    this.state = "off";
  }
  set(state) { if (state !== this.state) { this.state = state; this.onState(state); } }

  configure(clientId, enabled) {
    clientId = enabled ? String(clientId || "") : "";
    if (clientId === this.clientId) return;
    this.clientId = clientId;
    this.close();
    if (clientId) this.connect(0);
    else this.set("off");
  }

  connect(i) {
    clearTimeout(this.retry);
    if (!this.clientId) return;
    if (i > 9) { this.set("no-discord"); this.retry = setTimeout(() => this.connect(0), 20000); return; }
    const pipe = process.platform === "win32" ? `\\\\?\\pipe\\discord-ipc-${i}` : `${process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || "/tmp"}/discord-ipc-${i}`;
    const s = net.createConnection(pipe);
    s.once("error", () => { s.destroy(); this.connect(i + 1); });
    s.once("connect", () => {
      s.removeAllListeners("error");
      this.sock = s; this.buf = Buffer.alloc(0);
      this.send(OP.HANDSHAKE, { v: 1, client_id: this.clientId });
      s.on("data", (d) => this.onData(d));
      s.on("error", () => {});
      s.on("close", () => {
        const was = this.sock === s;
        this.sock = null; this.ready = false;
        if (was && this.clientId) { this.set("reconnecting"); this.retry = setTimeout(() => this.connect(0), 8000); }
      });
    });
  }

  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0), len = this.buf.readInt32LE(4);
      if (this.buf.length < 8 + len) break;
      let msg = {}; try { msg = JSON.parse(this.buf.slice(8, 8 + len).toString()); } catch {}
      this.buf = this.buf.slice(8 + len);
      if (op === OP.CLOSE) { this.set(msg.code === 4000 ? "bad-id" : "error"); this.clientId = ""; this.close(); return; }
      if (msg.evt === "READY") { this.ready = true; this.set("on"); if (this.pending !== null) this.update(this.pending); }
      else if (msg.evt === "ERROR") this.set("error");
    }
  }

  send(op, payload) {
    if (!this.sock) return;
    const body = Buffer.from(JSON.stringify(payload));
    const head = Buffer.alloc(8); head.writeInt32LE(op, 0); head.writeInt32LE(body.length, 4);
    this.sock.write(Buffer.concat([head, body]));
  }

  // info: { title, author, thumb, duration, position, playing, url, link, roomName } or null to clear
  update(info) {
    this.pending = info;
    if (!this.ready) return;
    let activity = null;
    if (info && info.playing) {
      const now = Date.now();
      activity = {
        type: 2, // "Listening to"
        details: String(info.title || "Unknown song").slice(0, 120).padEnd(2, " "),
        state: String(info.author ? `by ${info.author}` : info.roomName || "Asena Music").slice(0, 120).padEnd(2, " "),
        assets: {
          large_image: /^https:\/\//.test(info.thumb || "") ? info.thumb : "logo",
          large_text: info.roomName || "Asena Music",
        },
        instance: false,
      };
      if (info.duration > 0) activity.timestamps = { start: Math.round(now - info.position * 1000), end: Math.round(now + (info.duration - info.position) * 1000) };
      else activity.timestamps = { start: Math.round(now - info.position * 1000) };
      const buttons = [];
      if (info.link) buttons.push({ label: "Listen along", url: info.link });
      if (info.url) buttons.push({ label: "Open song", url: info.url });
      if (buttons.length) activity.buttons = buttons.slice(0, 2);
    }
    this.send(OP.FRAME, { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity }, nonce: String(Math.random()) });
  }

  close() {
    clearTimeout(this.retry);
    if (this.sock) { try { this.sock.end(); this.sock.destroy(); } catch {} }
    this.sock = null; this.ready = false;
  }
}

module.exports = { DiscordPresence };
