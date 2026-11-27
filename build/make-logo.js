// Renders build/logo.svg into every icon the app, website and phone app use:
//   electron build/make-logo.js            -> writes the PNGs
//   electron build/make-logo.js <preview>  -> also writes a preview sheet
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const svg = fs.readFileSync(path.join(__dirname, "logo.svg"), "utf8");
const uri = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");

async function shot(win, html, w, h) {
  win.setContentSize(w, h);
  await win.loadURL("data:text/html;base64," + Buffer.from(`<body style="margin:0;background:transparent;overflow:hidden">${html}</body>`).toString("base64"));
  await new Promise((r) => setTimeout(r, 400));
  return (await win.webContents.capturePage({ x: 0, y: 0, width: w, height: h })).resize({ width: w, height: h, quality: "best" });
}
const img = (s, extra = "") => `<img src="${uri}" style="width:${s}px;height:${s}px;display:block;${extra}">`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, backgroundColor: "#00000000", useContentSize: true });
  const big = (await shot(win, img(1024), 1024, 1024)).toPNG();
  const icon = (await shot(win, img(512), 512, 512)).toPNG();
  for (const out of ["build/icon.png", "electron/icon.png", "public/brand/icon.png", "build/site/icon.png"]) fs.writeFileSync(path.join(root, out), icon);
  fs.writeFileSync(path.join(root, "build/icon-1024.png"), big);
  fs.copyFileSync(path.join(__dirname, "logo.svg"), path.join(root, "public/brand/logo.svg"));
  fs.copyFileSync(path.join(__dirname, "logo.svg"), path.join(root, "build/site/logo.svg"));
  // Android: full-bleed foreground (no rounded square; the launcher crops it) on the same dark colour
  const fg = svg.replace(/<rect width="512" height="512" rx="114"[^>]*\/>/, "").replace('viewBox="0 0 512 512"', 'viewBox="-128 -128 768 768"');
  fs.writeFileSync(path.join(root, "build/logo-foreground.svg"), fg);
  const fgUri = "data:image/svg+xml;base64," + Buffer.from(fg).toString("base64");
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    const dir = path.join(root, "android/res/mipmap-" + d); fs.mkdirSync(dir, { recursive: true });
    const a = Math.round(48 * k), f = Math.round(108 * k);
    fs.writeFileSync(path.join(dir, "ic_launcher.png"), (await shot(win, img(a), a, a)).toPNG());
    fs.writeFileSync(path.join(dir, "ic_launcher_fg.png"), (await shot(win, `<img src="${fgUri}" style="width:${f}px;height:${f}px;display:block">`, f, f)).toPNG());
  }
  if (process.argv.length > 2 && process.argv[process.argv.length - 1].endsWith(".png")) {
    const sheet = `<div style="background:#2a2a2e;width:900px;height:420px;display:flex;gap:30px;align-items:end;padding:30px;box-sizing:border-box">${img(300)}${img(128)}${img(64)}${img(32)}${img(16)}<div style="background:#f3f3f3;padding:20px;display:flex;gap:16px;align-items:end">${img(64)}${img(32)}</div></div>`;
    fs.writeFileSync(process.argv[process.argv.length - 1], (await shot(win, sheet, 900, 420)).toPNG());
  }
  app.quit();
});
