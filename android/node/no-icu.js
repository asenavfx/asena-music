// Node for Android has no Unicode tables: one \p{...} in a regex is a syntax error that stops the whole server.
// Rewrites \p{...} in the staged copy of the server to plain character ranges. node no-icu.js <folder>
const fs = require("fs"), path = require("path");
const cache = {};
function ranges(name) {
  if (cache[name]) return cache[name];
  const re = new RegExp(`\\p{${name}}`, "u"), h = (c) => `\\u{${c.toString(16)}}`; let out = "", from = -1;
  for (let c = 0; c <= 0x110000; c++) {
    const on = c < 0x110000 && (c < 0xd800 || c > 0xdfff) && re.test(String.fromCodePoint(c));
    if (on && from < 0) from = c;
    if (!on && from >= 0) { out += from === c - 1 ? h(from) : `${h(from)}-${h(c - 1)}`; from = -1; }
  }
  return (cache[name] = out);
}
// inside [...] the ranges go in as they are; on its own \p{X} becomes [ranges]
const fix = (s) => s.replace(/\[(?:\\.|[^\]\\\n])*\\p\{\w+\}(?:\\.|[^\]\\\n])*\]/g, (cls) => cls.replace(/\\p\{(\w+)\}/g, (_, n) => ranges(n)))
  .replace(/\\p\{(\w+)\}/g, (_, n) => `[${ranges(n)}]`);
if (require.main === module) for (const f of fs.readdirSync(process.argv[2], { recursive: true }).filter((f) => f.endsWith(".js"))) {
  const p = path.join(process.argv[2], f), s = fs.readFileSync(p, "utf8");
  if (/\\p\{/i.test(s)) { const r = fix(s); if (/\\p\{/i.test(r)) throw new Error("still has \\p{}: " + f); fs.writeFileSync(p, r); console.log("no-icu:", f); }
} else {
  const same = (a, list) => { const b = eval(fix(a.toString())); for (const s of list) if (s.replace(a, "") !== s.replace(b, "")) throw new Error("differs on " + s); };
  same(/[^\p{L}\p{N}]+/gu, ["Beyoncé - Déjà Vu (2006)", "অর্ণব ১২", "米津玄師!", "a_b-c d"]);
  same(/^(\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f)+$/u, ["🔥", "❤️", "👩‍💻", "👍🏽", "abc", "🇧🇩"]);
}
