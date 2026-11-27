// Run without the desktop app:  node server.js        (local only)
//                               node server.js --share (adds a public link)
const QRCode = require("qrcode");
const { start } = require("./src/server");

const share = process.argv.includes("--share");
let printed = false;

start({
  port: process.env.PORT || 3000,
  share,
  onLinks: async (links) => {
    if (links.public && !printed) {
      printed = true;
      console.log(`\n  Anywhere:     ${links.public}\n`);
      console.log(await QRCode.toString(links.public, { type: "terminal", small: true }));
    }
  },
}).then(async (s) => {
  console.log(`\n  Asena Music is running`);
  console.log(`  Host (you):   ${s.hostUrl}   <- open this one yourself, keep it private`);
  for (const u of s.links.lan) console.log(`  Same network: ${u}`);
  if (!share) console.log(`\n  Want a link for friends anywhere? Run:  node server.js --share`);
  else console.log(`\n  Opening a public link...`);

  const { exec } = require("child_process");
  if (process.platform === "win32" && !process.argv.includes("--no-open")) exec(`start "" "${s.hostUrl}"`);
  process.on("SIGINT", () => { s.stop(); process.exit(); });
});
