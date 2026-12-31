// node build/upload.js [files...] : sends (just the named files, or) dist/upload-to-asenatools/asena-music to asenatools.com, latest.yml (auto-update) last.
// Needs URL, AK, RK from Hostinger's "generate upload URL". In 8 MB pieces: the server drops an upload
// that goes minutes without a finished request, which a whole installer on a slow line does.
const fs = require("fs"), path = require("path");
const dir = path.join(__dirname, "..", "dist", "upload-to-asenatools", "asena-music"), v = require("../package.json").version;
const { URL: base, AK, RK } = process.env, STEP = 8 << 20;
const head = { "X-Auth": AK, "X-Auth-Rest": RK, "Tus-Resumable": "1.0.0" };
async function up(name) {
  const b = fs.readFileSync(path.join(dir, name)), url = `${base}/asena-music/${name}?override=true`;
  const r = await fetch(url, { method: "POST", headers: { ...head, "Upload-Length": String(b.length), "Upload-Offset": "0" } });
  if (r.status !== 201) throw new Error(`${name}: create ${r.status}`);
  for (let at = 0; at < b.length; at += STEP) {
    const p = await fetch(url, { method: "PATCH", headers: { ...head, "Content-Type": "application/offset+octet-stream", "Upload-Offset": String(at) }, body: b.subarray(at, at + STEP) });
    if (p.status !== 204) throw new Error(`${name}: ${p.status} at ${at}`);
  }
  console.log("ok", name, b.length);
}
(async () => { const only = process.argv.slice(2); for (const f of only.length ? only : [`Asena-Music-Setup-${v}.exe`, "Asena-Music-Portable.exe", "Asena-Music.apk", "index.html", "version.json", "latest.yml"]) await up(f); })().catch((e) => { console.error(e.message); process.exit(1); });
