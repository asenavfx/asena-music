// Renders the Asena Music art with Electron: electron build/make-icon.js
//  - public/brand/skull.png  : the Asena skull, mirrored the way it's used on Discord
//  - icon.png (app, build, web): skull + solid white headphones
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
// the untouched original from Asena Mask (kept in build/ so re-running never flips twice)
const SRC = path.join(__dirname, "skull-original.png");

const phones = `<svg viewBox="0 0 512 512" style="position:absolute;inset:0"><defs>
  <filter id="c"><feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3"/></filter></defs>
  <g filter="url(#c)">
    <path d="M150 292 C132 140 196 78 256 78 C316 78 380 140 362 292" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round"/>
    <rect x="118" y="250" width="66" height="112" rx="26" fill="#fff"/>
    <rect x="328" y="250" width="66" height="112" rx="26" fill="#fff"/>
    <rect x="134" y="270" width="12" height="72" rx="6" fill="#0b0b0a" opacity=".35"/>
    <rect x="366" y="270" width="12" height="72" rx="6" fill="#0b0b0a" opacity=".35"/>
  </g></svg>`;

async function render(win, html) {
  await win.loadURL("data:text/html;base64," + Buffer.from(html).toString("base64"));
  await new Promise((r) => setTimeout(r, 700));
  return (await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 })).resize({ width: 512, height: 512 }).toPNG();
}

app.whenReady().then(async () => {
  const skull = "data:image/png;base64," + fs.readFileSync(SRC).toString("base64");
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, backgroundColor: "#00000000", useContentSize: true });
  const page = (inner) => `<html><body style="margin:0;background:transparent"><div style="position:relative;width:512px;height:512px">${inner}</div></body></html>`;
  const mirrored = `<img src="${skull}" style="width:512px;height:512px;display:block;transform:scaleX(-1)">`;
  fs.writeFileSync(path.join(root, "public/brand/skull.png"), await render(win, page(mirrored)));
  const icon = await render(win, page(mirrored + phones));
  for (const out of ["build/icon.png", "electron/icon.png", "public/brand/icon.png"]) fs.writeFileSync(path.join(root, out), icon);
  app.quit();
});
