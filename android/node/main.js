// Asena Music on Android: your own room, the same server as the PC app. NodeRunner.java starts this with the
// app's data folder; the page to open (your room, as its host) goes to host-url.txt.
const fs = require("fs"), path = require("path");
const data = process.argv[2], out = path.join(data, "host-url.txt");
process.on("uncaughtException", (e) => { try { fs.appendFileSync(path.join(data, "errors.txt"), new Date().toISOString() + " " + (e && e.stack || e) + "\n"); } catch {} });
require("./src/server.js").start({ port: 25300, share: true, dataDir: data, log: () => {} })
  .then((s) => fs.writeFileSync(out, s.hostUrl), (e) => fs.writeFileSync(out, "ERR " + e.message));
