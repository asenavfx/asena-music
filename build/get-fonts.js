// Downloads the latin woff2 files for the app's fonts into public/fonts and prints @font-face rules.
const fs = require("fs"), path = require("path");
const UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36" };
const fams = [
  ["Schibsted Grotesk", "wght@400..800"],
  ["Fredericka the Great", ""],
  ["Barlow Semi Condensed", "wght@400;500;600"],
  ["Unbounded", "wght@400..900"],
  ["Instrument Serif", ""],
];
(async () => {
  let css = "";
  for (const [fam, axes] of fams) {
    const url = `https://fonts.googleapis.com/css2?family=${fam.replace(/ /g, "+")}${axes ? ":" + axes : ""}&display=swap`;
    const txt = await (await fetch(url, { headers: UA })).text();
    // keep only the latin blocks
    const blocks = txt.split("/* ").filter((b) => b.startsWith("latin */"));
    for (const b of blocks) {
      const src = b.match(/url\((https:[^)]+\.woff2)\)/)[1];
      const weight = b.match(/font-weight: ([^;]+);/)[1];
      const file = `${fam.replace(/ /g, "")}-${weight.replace(/ /g, "_")}.woff2`;
      fs.writeFileSync(path.join("public/fonts", file), Buffer.from(await (await fetch(src)).arrayBuffer()));
      css += `@font-face { font-family: "${fam}"; font-style: normal; font-weight: ${weight}; font-display: swap; src: url("/fonts/${file}") format("woff2"); }\n`;
    }
  }
  fs.writeFileSync("public/fonts/fonts.css", css);
  console.log(css);
})();
