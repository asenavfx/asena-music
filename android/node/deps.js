// prints the node_modules folders the room server needs on the phone (ws, qrcode and what they depend on)
const fs = require("fs"), path = require("path"), seen = new Set();
const walk = (name, from) => {
  for (let d = from; ; d = path.dirname(d)) {
    const p = path.join(d, "node_modules", name);
    if (fs.existsSync(path.join(p, "package.json"))) {
      if (seen.has(p)) return; seen.add(p);
      const j = JSON.parse(fs.readFileSync(path.join(p, "package.json"), "utf8"));
      for (const n of Object.keys(j.dependencies || {})) walk(n, p);
      return;
    }
    if (d === path.dirname(d)) throw new Error("missing " + name);
  }
};
const root = path.join(__dirname, "..", "..");
for (const n of ["ws", "qrcode"]) walk(n, root);
console.log([...seen].map((p) => path.relative(root, p).replace(/\\/g, "/")).join("\n"));
