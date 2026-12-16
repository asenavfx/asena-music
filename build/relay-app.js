// Writes the app's files exactly as the app sends them into dist/relay-app/<version>/, for the relay (see vps/setup.sh).
// Run for every release, and copy them to the server BEFORE publishing it.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, ".."), pub = path.join(root, "public");
const out = path.join(root, "dist", "relay-app"), dir = path.join(out, require(path.join(root, "package.json")).version);
const files = require("../src/static").createStatic(pub);
fs.rmSync(out, { recursive: true, force: true });
let n = 0;
for (const f of fs.readdirSync(pub, { recursive: true })) {
  const p = "/" + f.replace(/\\/g, "/");
  if (!/^\/(js|css|brand|fonts|vendor|models)\//.test(p)) continue;
  const x = files.load(p); if (!x) continue;
  fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), x.body); n++;
}
console.log(n + " files in " + dir);
