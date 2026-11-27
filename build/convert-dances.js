// electron build/convert-dances.js  — converts the Mixamo FBX dances (see DANCES below) into public/models/dances.*
// Needs three.js 0.170's examples next to the page: build/three170/package (npm pack three@0.170.0, then untar).
const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const DANCES = (process.env.DANCES || "").split("|").filter(Boolean);
app.whenReady().then(() => {
  const win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, webSecurity: false } });
  process.env.DANCE_FILES = JSON.stringify(DANCES);
  process.env.DANCE_OUT = path.join(__dirname, "..", "public", "models");
  ipcMain.once("done", (_e, msg) => { console.log(msg); app.quit(); });
  win.webContents.on("console-message", (_e, level, msg) => { if (level >= 2) console.log("page:", msg); });
  win.loadFile(path.join(__dirname, "convert-dances.html"));
});
