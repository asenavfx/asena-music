// Puts everything for asenatools.com into dist/upload-to-asenatools/, laid out like public_html:
//   index.html, asena-mask/, relight/ -> the other pages (see make-pages.js)
//   asena-music/...       -> the Asena Music site, downloads, phone page and update files
// Run after `npm run dist` (it runs this for you) and `bash android/build.sh`.
const fs = require("fs"), path = require("path");
const QR = require("qrcode");
const root = path.join(__dirname, "..");
const { version } = require(path.join(root, "package.json"));
const dist = path.join(root, "dist"), up = path.join(dist, "upload-to-asenatools"), out = path.join(up, "asena-music");
const SITE = "https://asenatools.com/asena-music/";

(async () => {
  // only the new release goes in here
  if (fs.existsSync(out)) fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const copy = (from, to) => { fs.copyFileSync(from, path.join(out, to || path.basename(from))); console.log("  asena-music/" + (to || path.basename(from))); };
  const mb = (f) => fs.existsSync(f) ? (fs.statSync(f).size / 1048576).toFixed(f.endsWith(".apk") ? 1 : 0) : "?";

  const setup = path.join(dist, `Asena-Music-Setup-${version}.exe`), portable = path.join(dist, `Asena-Music-Portable-${version}.exe`), apk = path.join(dist, "Asena-Music.apk");
  // a new link for every build, so no phone or CDN serves the old APK from its cache
  const apkUrl = "Asena-Music.apk" + (fs.existsSync(apk) ? "?v=" + require("crypto").createHash("sha256").update(fs.readFileSync(apk)).digest("hex").slice(0, 8) : "");
  const qr = await QR.toString(SITE + apkUrl, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0a0a0c", light: "#ffffff" } });
  const page = fs.readFileSync(path.join(__dirname, "site", "index.html"), "utf8")
    .replace(/__VERSION__/g, version).replace(/__SETUP_MB__/g, mb(setup)).replace(/__PORT_MB__/g, mb(portable))
    .replace(/href="Asena-Music\.apk"/g, `href="${apkUrl}"`).replace(/__APK_MB__/g, mb(apk)).replace("__QR__", qr.replace(/<\?xml[^>]*>/, ""));
  fs.writeFileSync(path.join(out, "index.html"), page);
  console.log("  asena-music/index.html");
  for (const f of ["join.html", "app.html", "logo.svg", "icon.png"]) copy(path.join(__dirname, "site", f));

  // stable names, so the page never needs editing for a new version
  copy(portable, "Asena-Music-Portable.exe");
  if (fs.existsSync(apk)) copy(apk); else console.log("  (no Asena-Music.apk yet: run bash android/build.sh)");
  // what the app's updater reads: latest.yml points at the versioned installer (+ blockmap for small, partial downloads)
  copy(setup);
  // no .blockmap on purpose: without it every app downloads the update in one go (fast) instead of in hundreds of slow pieces
  copy(path.join(dist, "latest.yml"));
  fs.writeFileSync(path.join(out, "version.json"), JSON.stringify({ version, date: new Date().toISOString().slice(0, 10) }));
  console.log("  asena-music/version.json");

  require("./make-pages.js");
  console.log("Ready: " + up);
})();
