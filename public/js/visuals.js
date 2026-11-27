// Asena Music · visuals (only loaded when you turn one on)
//   scope    an oscilloscope: the left/right waveform drawn as glowing light, like oscilloscope music
//   tunnel   rings of the frequency spectrum flying at you
//   galaxy   a spiral galaxy that the 808s push and the drops blow apart
//   dancers  one 3D dancer per person in the room, wearing their face or a mask, dancing Mixamo moves
// What drives them is the sound, not a tempo guess: 808/sub level, kick / snare / hi-hat hits, quiet parts,
// build-ups and drops. In the desktop app that comes from the app's own sound analyzer (the song playing in the
// app window, turned into numbers). In a browser or on a phone: a stand-in that follows the song's position.
// Your pictures and GIFs float on top of any of them ("stickers").
import * as THREE from "three";
import { OrbitControls } from "/vendor/addons/OrbitControls.js";

let c3 = document.getElementById("vis3d"); const c2 = document.getElementById("vis2d"), layer = document.getElementById("visStickers");
let mode = "off", raf = 0, last = 0, renderer = null, scene = null, camera = null, controls = null, world = null;

/* ================= the sound ================= */
const F = { live: false, sub: 0, kick: 0, low: 0, mid: 0, high: 0, air: 0, level: 0, kickHit: 0, snareHit: 0, hatHit: 0, quiet: 0, build: 0, drop: 0, wl: new Int8Array(128), wr: new Int8Array(128), bands: new Uint8Array(48), at: 0 };
let liveState = "off";
if (window.asenaAudio) {
  asenaAudio.on((d) => { Object.assign(F, d); F.at = performance.now(); F.live = true; });
  asenaAudio.onState((d) => { liveState = d.live ? "live" : "denied"; });
}
const GENRE_BPM = [[/hip.?hop|rap|trap/i, 92], [/r&b|soul/i, 96], [/latin|reggaet/i, 96], [/k-?pop/i, 120], [/dance|electronic|edm|house|techno/i, 126], [/metal|punk/i, 150],
  [/rock|alternative|indie/i, 120], [/country|folk/i, 108], [/jazz|blues/i, 100], [/classical|ambient|soundtrack/i, 80], [/pop/i, 116]];
const bpmFor = () => { const g = (S && S.current && S.current.genre) || ""; for (const [re, b] of GENRE_BPM) if (re.test(g)) return b; return 112; };
let fake = { beat: -1 };
// a stand-in when the real sound isn't available (browser, phone, or before the analyzer answers)
function stand(now) {
  if (F.live && now - F.at < 500) return;
  F.live = false;
  const playing = !!(S && S.playing && S.current), pos = typeof expectedPos === "function" ? expectedPos() : now / 1000;
  const bpm = bpmFor(), beats = pos * bpm / 60, ph = beats % 1, b = Math.floor(beats);
  if (playing && b !== fake.beat) { fake.beat = b; F.kickHit = 1; if (b % 2) F.snareHit = 1; }
  if (playing && Math.floor(beats * 2) % 2 !== Math.floor((beats - 0.05) * 2) % 2) F.hatHit = 0.8;
  const k = 0.88; F.kickHit *= k; F.snareHit *= k; F.hatHit *= 0.8;
  const p = playing ? 1 : 0.04;
  F.sub = p * (0.35 + 0.4 * F.kickHit); F.kick = p * (0.3 + 0.5 * F.kickHit); F.mid = p * (0.35 + 0.1 * Math.sin(now / 700)); F.high = p * (0.25 + 0.2 * F.hatHit); F.air = p * 0.2;
  F.level = p * (0.45 + 0.25 * F.kickHit); F.quiet = playing ? 0 : 1; F.build = 0; F.drop *= 0.97;
  for (let i = 0; i < 128; i++) {
    const t = now / 1000 + i / 128 * 0.02;
    F.wl[i] = p * 90 * (Math.sin(t * 2 * Math.PI * 110) * (0.4 + F.kickHit * 0.5) + 0.3 * Math.sin(t * 2 * Math.PI * 330 + 1));
    F.wr[i] = p * 90 * (Math.sin(t * 2 * Math.PI * 110 + 0.6 + Math.sin(now / 900)) * (0.4 + F.kickHit * 0.5) + 0.3 * Math.sin(t * 2 * Math.PI * 220));
  }
  for (let i = 0; i < 48; i++) F.bands[i] = p * 255 * Math.max(0, Math.min(1, (1 - i / 60) * (0.35 + 0.35 * Math.sin(i * 0.7 + now / 300)) + (i < 10 ? F.kickHit * 0.5 : F.hatHit * 0.15)));
}

/* ================= look & feel settings ================= */
const THEMES = { phosphor: [150, 0.95], neon: [275, 0.9], ice: [195, 0.85], sunset: [12, 0.95], rainbow: [-1, 0.9] };
const theme = () => THEMES[store.get("am-vis-theme", "phosphor")] || THEMES.phosphor;
const hue = (now, shift = 0) => { const [h] = theme(); return ((h < 0 ? now / 40 : h + shift) % 360 + 360) % 360; };

/* ================= stickers: your pictures / GIFs floating on top ================= */
let stickers = [];
async function loadStickers() {
  layer.innerHTML = ""; stickers = [];
  for (const s of await stickerList()) {
    const img = document.createElement("img"); img.src = s.blob ? URL.createObjectURL(s.blob) : s.url; img.alt = "";
    layer.appendChild(img);
    stickers.push({ img, seed: Math.random() * 100, spin: (Math.random() - 0.5) * 0.6 });
  }
  layer.hidden = !stickers.length || mode === "off";
}
function moveStickers(now) {
  if (!stickers.length) return;
  const W = layer.clientWidth, H = layer.clientHeight;
  stickers.forEach((s, i) => {
    const t = now / 1000 + s.seed, n = stickers.length;
    const x = W * (0.5 + 0.36 * Math.sin(t * 0.21 + i * 6.28 / n)), y = H * (0.5 + 0.32 * Math.sin(t * 0.33 + i * 2.1));
    const sc = 1 + F.kickHit * 0.22 + F.drop * 0.4 + F.sub * 0.15, r = Math.sin(t * s.spin) * 18 + F.snareHit * 8 * (i % 2 ? 1 : -1);
    const w = s.img.offsetWidth || 120, h = s.img.offsetHeight || 120;
    s.img.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px) rotate(${r}deg) scale(${sc})`;
    s.img.style.opacity = 0.75 + F.level * 0.25;
  });
}
// stickers live in this browser (IndexedDB), up to 8, each up to 3 MB
const db = () => new Promise((ok, no) => { const r = indexedDB.open("asena-vis", 1); r.onupgradeneeded = () => r.result.createObjectStore("stickers", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function stickerList() { try { const d = await db(); return await new Promise((ok) => { const q = d.transaction("stickers").objectStore("stickers").getAll(); q.onsuccess = () => ok(q.result || []); q.onerror = () => ok([]); }); } catch { return []; } }
export async function addSticker(fileOrUrl) {
  const list = await stickerList();
  if (list.length >= 8) return "You can have 8 at a time. Clear them first.";
  if (fileOrUrl instanceof Blob && fileOrUrl.size > 3 * 1048576) return "That one's over 3 MB";
  const d = await db();
  await new Promise((ok) => { const tx = d.transaction("stickers", "readwrite"); tx.objectStore("stickers").put({ id: Date.now() + Math.random(), ...(fileOrUrl instanceof Blob ? { blob: fileOrUrl } : { url: String(fileOrUrl) }) }); tx.oncomplete = ok; tx.onerror = ok; });
  await loadStickers(); return null;
}
export async function clearStickers() { try { const d = await db(); await new Promise((ok) => { const tx = d.transaction("stickers", "readwrite"); tx.objectStore("stickers").clear(); tx.oncomplete = ok; }); } catch {} await loadStickers(); }

/* ================= scope: an oscilloscope ================= */
function makeScope() {
  const x = c2.getContext("2d");
  let rot = 0;
  return {
    tick(now) {
      const W = c2.clientWidth, H = c2.clientHeight, d = Math.min(1.25, devicePixelRatio || 1);
      if (c2.width !== Math.round(W * d)) { c2.width = Math.round(W * d); c2.height = Math.round(H * d); x.fillStyle = "#050507"; x.fillRect(0, 0, c2.width, c2.height); }
      x.setTransform(d, 0, 0, d, 0, 0);
      // phosphor afterglow: fade the last frames instead of clearing
      x.globalCompositeOperation = "source-over";
      x.fillStyle = `rgba(4,4,7,${0.2 + F.quiet * 0.25 - F.drop * 0.12})`; x.fillRect(0, 0, W, H);
      const cx = W / 2, cy = H / 2, R = Math.min(W, H) * (0.36 + F.kickHit * 0.05 + F.drop * 0.08);
      // how stereo is it? wide sound draws as an XY figure, mono as a waveform ring
      let side = 0, mid = 0; for (let i = 0; i < 128; i++) { side += Math.abs(F.wl[i] - F.wr[i]); mid += Math.abs(F.wl[i] + F.wr[i]); }
      const xy = Math.min(1, side / (mid + 1) * 3);
      rot += 0.002 + F.snareHit * 0.01 + F.build * 0.02;
      const h = hue(now, F.build * 40 + F.drop * 120), pts = [];
      for (let i = 0; i < 128; i++) {
        const l = F.wl[i] / 127, r = F.wr[i] / 127, a = i / 128 * Math.PI * 2 + rot;
        // XY (Lissajous), rotated 45° so the middle of the stereo field points up
        const px = (l - r) * 0.72, py = -(l + r) * 0.72;
        // waveform ring
        const rad = 0.62 + (l + r) * 0.28 * (1 + F.kickHit * 0.6);
        const qx = Math.cos(a) * rad, qy = Math.sin(a) * rad;
        pts.push([cx + R * (px * xy + qx * (1 - xy)), cy + R * (py * xy + qy * (1 - xy))]);
      }
      x.globalCompositeOperation = "lighter";
      const glow = (w, a, light) => { x.beginPath(); pts.forEach(([u, v], i) => (i ? x.lineTo(u, v) : x.moveTo(u, v))); if (xy < 0.5) x.closePath(); x.strokeStyle = `hsla(${h},100%,${light}%,${a})`; x.lineWidth = w; x.lineJoin = "round"; x.stroke(); };
      glow(14 + F.sub * 18, 0.05 + F.level * 0.05, 55); glow(5 + F.kickHit * 4, 0.22, 60); glow(1.6, 0.95, 85 + F.drop * 15);
      // the spectrum as a faint mirrored horizon
      x.beginPath();
      for (let i = 0; i < 48; i++) { const v = F.bands[i] / 255, px = W * i / 47; x.moveTo(px, H - 4); x.lineTo(px, H - 4 - v * H * 0.22); }
      x.strokeStyle = `hsla(${(h + 40) % 360},90%,60%,0.25)`; x.lineWidth = Math.max(2, W / 120); x.stroke();
      // hi-hat sparkle
      if (F.hatHit > 0.6) for (let k = 0; k < 6; k++) { x.fillStyle = `hsla(${h},100%,90%,${F.hatHit * 0.6})`; const [u, v] = pts[(Math.random() * 128) | 0]; x.fillRect(u - 1.5, v - 1.5, 3, 3); }
      if (F.drop > 0.85) { x.fillStyle = `hsla(${h},100%,80%,${(F.drop - 0.85) * 1.2})`; x.fillRect(0, 0, W, H); }
    },
  };
}

/* ================= tunnel: spectrum rings flying at you ================= */
function makeTunnel() {
  const RINGS = 70, P = 48, rings = [], gap = 0.55;
  const group = new THREE.Group(); scene.add(group);
  for (let k = 0; k < RINGS; k++) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P * 3), 3));
    const line = new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    const dots = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.09, color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    line.add(dots);
    line.position.z = -k * gap; group.add(line); rings.push({ line, dots, v: new Float32Array(48) });
  }
  const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: 1500 * 3 }, (_, i) => i % 3 === 2 ? -Math.random() * 40 : (Math.random() - 0.5) * 30), 3)),
    new THREE.PointsMaterial({ size: 0.05, color: 0xffffff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(stars);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending }));
  core.position.z = -RINGS * gap * 0.75; scene.add(core);
  camera.position.set(0, 0, 2); camera.lookAt(0, 0, -10); scene.fog = new THREE.FogExp2(0x050507, 0.028);
  const setRing = (r) => { const pos = r.line.geometry.attributes.position; for (let i = 0; i < P; i++) { const a = i / P * Math.PI * 2, v = (F.bands[i] || 0) / 255; r.v[i] = v; const rad = 2.4 + v * 1.8; pos.array[i * 3] = Math.cos(a) * rad; pos.array[i * 3 + 1] = Math.sin(a) * rad; pos.array[i * 3 + 2] = 0; } pos.needsUpdate = true; };
  rings.forEach((r) => setRing(r));
  return {
    tick(now, dt) {
      const speed = (0.6 + F.level * 2 + F.drop * 6 + F.build * 2) * dt * 4;
      for (const r of rings) {
        r.line.position.z += speed;
        if (r.line.position.z > 2) { r.line.position.z -= RINGS * gap; setRing(r); }
        const depth = 1 - Math.min(1, -r.line.position.z / (RINGS * gap));
        r.line.material.color.setHSL(hue(now, -r.line.position.z * 4 + F.build * 60) / 360, 0.9, 0.45 + depth * 0.3 + F.drop * 0.2);
        r.line.material.opacity = 0.15 + depth * 0.85;
        r.dots.material.color.copy(r.line.material.color); r.dots.material.opacity = 0.2 + depth * 0.8; r.dots.material.size = 0.06 + F.hatHit * 0.06 + F.drop * 0.08;
        r.line.rotation.z += 0.002 + F.snareHit * 0.004;
      }
      const sp = stars.geometry.attributes.position;
      for (let i = 2; i < sp.array.length; i += 3) { sp.array[i] += speed * 1.5; if (sp.array[i] > 2) sp.array[i] -= 42; }
      sp.needsUpdate = true;
      core.scale.setScalar(1 + F.sub * 1.4 + F.drop * 2); core.rotation.x += 0.01; core.rotation.y += 0.013 + F.kickHit * 0.05;
      core.material.color.setHSL(hue(now, 60) / 360, 1, 0.6);
      camera.position.x = Math.sin(now / 1700) * 0.3 + (Math.random() - 0.5) * F.kickHit * 0.08;
      camera.position.y = Math.cos(now / 2100) * 0.25 + (Math.random() - 0.5) * F.kickHit * 0.08;
      camera.rotation.z = Math.sin(now / 5000) * 0.2;
    },
  };
}

/* ================= galaxy: particles in a spiral, pushed by the low end ================= */
function makeGalaxy() {
  const N = 9000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), P = [];
  for (let i = 0; i < N; i++) {
    const arm = i % 4, r = Math.pow(Math.random(), 0.6) * 4 + 0.15, a = arm / 4 * Math.PI * 2 + r * 1.3 + (Math.random() - 0.5) * 0.5;
    P.push({ r, a, y: (Math.random() - 0.5) * 0.25 * (1 - r / 4.5), base: r, w: 0.9 + Math.random() * 0.2 });
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.035, vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const pts = new THREE.Points(geo, mat); scene.add(pts);
  const glowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); sun.scale.setScalar(0.9); scene.add(sun);
  camera.position.set(0, 3.2, 5.2); camera.lookAt(0, 0, 0);
  const c = new THREE.Color();
  return {
    tick(now, dt) {
      const spin = (0.15 + F.level * 0.5 + F.build * 1.2 + F.drop * 2) * dt;
      const push = 1 + F.kickHit * 0.05 + F.sub * 0.06 + F.drop * 0.9 - F.build * 0.25;
      for (let i = 0; i < N; i++) {
        const p = P[i];
        p.a += spin / Math.sqrt(p.r + 0.3) * p.w;
        const target = p.base * push; p.r += (target - p.r) * 0.08;
        pos[i * 3] = Math.cos(p.a) * p.r; pos[i * 3 + 1] = p.y * (1 + F.snareHit * 2); pos[i * 3 + 2] = Math.sin(p.a) * p.r;
        if (i % 3 === (now | 0) % 3) { c.setHSL(hue(now, p.base * 25 + F.build * 50) / 360, 0.85, 0.45 + (1 - p.base / 4.2) * 0.35 + F.drop * 0.2); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
      mat.size = 0.03 + F.sub * 0.03 + F.drop * 0.04;
      sun.scale.setScalar(0.7 + F.kickHit * 0.6 + F.sub * 0.5 + F.drop * 2); sun.material.color.setHSL(hue(now, 30) / 360, 1, 0.75);
      pts.rotation.x = Math.sin(now / 6000) * 0.25;
    },
  };
}

/* ================= dancers: one per person, wearing their face ================= */
let DANCES = null;
async function loadDances() {
  if (DANCES) return DANCES;
  const [meta, bin] = await Promise.all([fetch("/models/dances.json").then((r) => r.json()), fetch("/models/dances.bin").then((r) => r.arrayBuffer())]);
  const clips = meta.clips.map((c) => {
    const times = Float32Array.from({ length: c.frames }, (_, i) => Math.min(c.duration, i / c.fps));
    const tracks = c.tracks.map((t) => {
      if (t.kind === "q") { const s = new Int16Array(bin, t.at, c.frames * 4); return new THREE.QuaternionKeyframeTrack(t.bone + ".quaternion", times, Float32Array.from(s, (v) => v / 32767)); }
      return new THREE.VectorKeyframeTrack(t.bone + ".position", times, new Float32Array(bin, t.at, c.frames * 3));
    });
    return new THREE.AnimationClip(c.name, c.duration, tracks);
  });
  DANCES = { rest: meta.rest, clips };
  return DANCES;
}
const DEFAULT_LOOK = { build: 1, height: 1, head: 1, skin: "#c68e6a", shirt: "#8b5cf6", pants: "#22222c", shoes: "#f2f2f2", mask: "photo" };
// body parts: [from bone, to bone (or "+<bone>" to extend past it), radius at start, radius at end, material]
const PARTS = [
  ["Hips", "Spine", 0.13, 0.112, "pants", "belly"], ["Spine", "Spine1", 0.13, 0.135, "shirt", "belly"], ["Spine1", "Spine2", 0.135, 0.15, "shirt", "chest"], ["Spine2", "Neck", 0.15, 0.075, "shirt", "chest"],
  ["Neck", "Head", 0.055, 0.06, "skin"],
  ["LeftShoulder", "LeftArm", 0.07, 0.065, "shirt", "arm"], ["RightShoulder", "RightArm", 0.07, 0.065, "shirt", "arm"],
  ["LeftArm", "LeftForeArm", 0.058, 0.045, "shirt", "arm"], ["RightArm", "RightForeArm", 0.058, 0.045, "shirt", "arm"],
  ["LeftForeArm", "LeftHand", 0.043, 0.034, "skin", "arm"], ["RightForeArm", "RightHand", 0.043, 0.034, "skin", "arm"],
  ["LeftHand", "LeftHandMiddle2", 0.04, 0.03, "skin"], ["RightHand", "RightHandMiddle2", 0.04, 0.03, "skin"],
  ["Hips", "LeftUpLeg", 0.12, 0.09, "pants", "leg"], ["Hips", "RightUpLeg", 0.12, 0.09, "pants", "leg"],
  ["LeftUpLeg", "LeftLeg", 0.085, 0.06, "pants", "leg"], ["RightUpLeg", "RightLeg", 0.085, 0.06, "pants", "leg"],
  ["LeftLeg", "LeftFoot", 0.058, 0.045, "pants", "leg"], ["RightLeg", "RightFoot", 0.058, 0.045, "pants", "leg"],
  ["LeftFoot", "LeftToeBase", 0.05, 0.045, "shoes"], ["RightFoot", "RightToeBase", 0.05, 0.045, "shoes"],
  ["LeftToeBase", "LeftToe_End", 0.045, 0.035, "shoes"], ["RightToeBase", "RightToe_End", 0.045, 0.035, "shoes"],
];
const MATS = ["skin", "shirt", "pants", "shoes"];
function buildRig(look, person) {
  const D = DANCES, L = { ...DEFAULT_LOOK, ...(look || {}) };
  const root = new THREE.Group(), byName = {}, bones = [];
  for (const r of D.rest) { const b = new THREE.Bone(); b.name = r.name; b.position.fromArray(r.p); b.quaternion.fromArray(r.q); byName[r.name] = b; bones.push(b); }
  for (const r of D.rest) (r.parent ? byName[r.parent] : root).add(byName[r.name]);
  root.updateMatrixWorld(true);
  const wp = (n) => new THREE.Vector3().setFromMatrixPosition(byName[n].matrixWorld);
  const idx = (n) => bones.indexOf(byName[n]);
  // a smooth body: tapered capsules along the bones, skinned so the joints bend softly
  const shape = { belly: L.build * (0.85 + (L.build - 1) * 0.8), chest: L.build, arm: 0.85 + L.build * 0.15, leg: 0.8 + L.build * 0.2 };
  const geos = { skin: [], shirt: [], pants: [], shoes: [] };
  for (const [a, b, r0, r1, mat, kind] of PARTS) {
    if (!byName[a] || !byName[b]) continue;
    const k = kind ? shape[kind] : 1, A = wp(a), B = wp(b), len = A.distanceTo(B);
    if (len < 0.01) continue;
    const g = new THREE.CylinderGeometry(r1 * k, r0 * k, len, 14, 5, true);
    const cap0 = new THREE.SphereGeometry(r0 * k, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); cap0.translate(0, -len / 2, 0);
    const cap1 = new THREE.SphereGeometry(r1 * k, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); cap1.translate(0, len / 2, 0);
    const part = mergeGeos([g, cap0, cap1]);
    part.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
    part.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    // weights: mostly the bone the segment hangs from, blended into the next bone near the far joint
    const ia = idx(a), ib = idx(b), parent = byName[a].parent && byName[a].parent.isBone ? idx(byName[a].parent.name) : ia;
    const n = part.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), v = new THREE.Vector3(), AB = B.clone().sub(A);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(part.attributes.position, i);
      const t = THREE.MathUtils.clamp(v.clone().sub(A).dot(AB) / (len * len), -0.3, 1.3);
      const wB = ib !== ia && !/Toe_End|Middle2|Neck|Head$/.test(b) ? THREE.MathUtils.smoothstep(t, 0.72, 1.12) * 0.5 : 0;
      const wP = parent !== ia ? (1 - THREE.MathUtils.smoothstep(t, -0.2, 0.25)) * 0.35 : 0;
      si.set([ia, ib, parent, 0], i * 4); sw.set([1 - wB - wP, wB, wP, 0], i * 4);
    }
    part.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4)); part.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
    geos[mat].push(part);
  }
  const groups = MATS.map((m) => (geos[m].length ? mergeGeos(geos[m]) : null));
  const body = mergeGeos(groups.filter(Boolean), true);
  const mats = MATS.filter((m, i) => groups[i]).map((m) => new THREE.MeshStandardMaterial({ color: new THREE.Color(L[m]), roughness: m === "shoes" ? 0.4 : 0.7, metalness: 0 }));
  const skel = new THREE.Skeleton(bones);
  const mesh = new THREE.SkinnedMesh(body, mats); mesh.frustumCulled = false;
  root.add(mesh); mesh.bind(skel);
  // the head and the face/mask ride on the head bone
  const head = makeHead(L, person); byName.Head.add(head);
  root.scale.setScalar(L.height * (L.head > 1.2 ? 0.92 : 1));
  return { root, byName, mixer: new THREE.AnimationMixer(root), head };
}
function mergeGeos(list, groups) {
  const out = new THREE.BufferGeometry(), attrs = {}, idx = []; let off = 0, start = 0;
  const names = Object.keys(list[0].attributes);
  for (const n of names) attrs[n] = [];
  list.forEach((g, gi) => {
    const gg = g.index ? g : g;
    for (const n of names) attrs[n].push(gg.attributes[n].array);
    const ix = gg.index ? gg.index.array : Array.from({ length: gg.attributes.position.count }, (_, i) => i);
    for (const i of ix) idx.push(i + off);
    if (groups) { out.addGroup(start, ix.length, gi); start += ix.length; }
    off += gg.attributes.position.count;
  });
  for (const n of names) { const A = attrs[n], T = A[0].constructor, s = A.reduce((x, a) => x + a.length, 0), arr = new T(s); let o = 0; for (const a of A) { arr.set(a, o); o += a.length; } out.setAttribute(n, new THREE.BufferAttribute(arr, list[0].attributes[n].itemSize)); }
  out.setIndex(idx); out.computeVertexNormals();
  return out;
}
const texCache = new Map();
function photoTexture(url, fallbackColor, name) {
  const key = url || "none:" + name;
  if (texCache.has(key)) return texCache.get(key);
  const tex = new THREE.CanvasTexture(document.createElement("canvas")); tex.colorSpace = THREE.SRGBColorSpace;
  const draw = (img) => {
    const c = document.createElement("canvas"); c.width = c.height = 512; const x = c.getContext("2d");
    if (img) { const s = Math.min(img.width, img.height); x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 512, 512); }
    else { // no photo: a friendly cartoon face
      x.fillStyle = fallbackColor; x.fillRect(0, 0, 512, 512); x.fillStyle = "#15151b";
      for (const ex of [180, 332]) { x.beginPath(); x.ellipse(ex, 230, 26, 38, 0, 0, 7); x.fill(); }
      x.strokeStyle = "#15151b"; x.lineWidth = 22; x.lineCap = "round"; x.beginPath(); x.arc(256, 300, 90, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
    }
    tex.image = c; tex.needsUpdate = true;
  };
  draw(null);
  if (url) { const img = new Image(); img.crossOrigin = "anonymous"; img.onload = () => draw(img); img.src = url; }
  texCache.set(key, tex);
  return tex;
}
function makeHead(L, person) {
  const g = new THREE.Group(), R = 0.11 * L.head, skin = new THREE.MeshStandardMaterial({ color: new THREE.Color(L.skin), roughness: 0.65 });
  g.position.set(0, 0.085 * L.head, 0.012);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 24), skin); ball.scale.set(1, 1.12, 1.02); g.add(ball);
  // the front of the head: one solid curved picture (no hole), facing forward (+Z)
  const front = (r, map, color) => {
    const geo = new THREE.SphereGeometry(r, 40, 30, Math.PI / 2 - Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.12, Math.PI * 0.7);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: map || null, color: color || 0xffffff, roughness: 0.55, side: THREE.FrontSide }));
    m.scale.set(-1, 1.12, 1.02); // un-mirror the picture
    return m;
  };
  const photo = person && person.avatar;
  if (L.mask === "photo") g.add(front(R * 1.015, photoTexture(photo, L.skin, person && person.name)));
  else if (L.mask === "clown") {
    g.add(front(R * 1.02, null, 0xffffff));
    const red = new THREE.MeshStandardMaterial({ color: 0xe0202a, roughness: 0.3 }), blk = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const nose = new THREE.Mesh(new THREE.SphereGeometry(R * 0.26, 20, 16), red); nose.position.set(0, -0.005, R * 1.08); g.add(nose);
    const smile = new THREE.Mesh(new THREE.TorusGeometry(R * 0.42, R * 0.07, 10, 30, Math.PI), red); smile.rotation.z = Math.PI; smile.position.set(0, -R * 0.32, R * 0.9); g.add(smile);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(R * 0.11, 12, 10), blk); eye.position.set(s * R * 0.36, R * 0.2, R * 0.95); g.add(eye);
      const star = new THREE.Mesh(new THREE.TorusGeometry(R * 0.15, R * 0.03, 6, 5), new THREE.MeshStandardMaterial({ color: 0x2a6cff })); star.position.set(s * R * 0.36, R * 0.2, R * 0.97); g.add(star);
      for (let k = 0; k < 3; k++) { const puff = new THREE.Mesh(new THREE.SphereGeometry(R * 0.32, 14, 12), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL((k * 0.33 + (s > 0 ? 0.1 : 0)) % 1, 0.9, 0.55), roughness: 0.9 })); puff.position.set(s * R * (0.95 + k * 0.08), R * (0.35 - k * 0.38), -R * 0.1); g.add(puff); }
    }
    const hat = new THREE.Mesh(new THREE.ConeGeometry(R * 0.45, R * 1.1, 20), new THREE.MeshStandardMaterial({ color: 0xffd23f })); hat.position.set(0, R * 1.55, 0); hat.rotation.z = 0.25; g.add(hat);
  } else if (L.mask === "robot") {
    ball.visible = false;
    const box = new THREE.Mesh(new THREE.BoxGeometry(R * 2, R * 2.1, R * 2), new THREE.MeshStandardMaterial({ color: 0xb8bcc8, metalness: 0.8, roughness: 0.3 })); g.add(box);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(R * 1.6, R * 0.42, R * 0.1), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(L.shirt), emissiveIntensity: 1.6 })); visor.position.set(0, R * 0.2, R * 1.02); visor.name = "visor"; g.add(visor);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.04, R * 0.04, R * 0.8), box.material); ant.position.y = R * 1.4; g.add(ant);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(R * 0.13, 12, 10), new THREE.MeshStandardMaterial({ color: 0xff3355, emissive: 0xff3355, emissiveIntensity: 1 })); tip.position.y = R * 1.85; tip.name = "tip"; g.add(tip);
  } else {
    for (const s of [-1, 1]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(R * 0.11, 12, 10), new THREE.MeshStandardMaterial({ color: 0x15151b })); eye.position.set(s * R * 0.35, R * 0.15, R * 0.93); g.add(eye); }
  }
  return g;
}
function nameTag(text) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 128; const x = c.getContext("2d");
  x.fillStyle = "rgba(255,255,255,.92)"; x.beginPath(); x.roundRect(16, 20, 480, 88, 44); x.fill();
  x.fillStyle = "#101016"; x.font = "800 54px system-ui"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(String(text || "").slice(0, 16), 256, 66);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); s.scale.set(0.8, 0.2, 1);
  return s;
}
function makeDancers() {
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshStandardMaterial({ color: 0x0e0e14, roughness: 0.85, metalness: 0.1 })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const grid = new THREE.GridHelper(18, 36, 0xffffff, 0xffffff); grid.material.transparent = true; grid.material.opacity = 0.08; grid.material.blending = THREE.AdditiveBlending; scene.add(grid);
  scene.add(new THREE.HemisphereLight(0xbfc8ff, 0x1a1020, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2, 5, 4); scene.add(key);
  const spots = [-1, 1].map((s) => { const l = new THREE.PointLight(0xffffff, 8, 12); l.position.set(s * 3, 3, 1.5); scene.add(l); return l; });
  scene.fog = new THREE.Fog(0x0b0b0e, 8, 22);
  const crowd = new Map(); // cid -> { rig, tag, sig, clip, action, slot }
  let lastDrop = 0, swapAt = 0, ready = false;
  loadDances().then(() => { ready = true; }).catch(() => {});
  camera.position.set(0, 1.5, 4.6);
  controls.target.set(0, 1.0, 0); controls.update();
  const who = () => {
    if (!S || !S.people) return [];
    const show = store.get("am-vis-who", "everyone"), me = S.you && S.you.cid;
    return S.people.filter((p) => show === "everyone" || (show === "me" ? p.cid === me : p.cid !== me)).slice(0, 12);
  };
  const play = (d, name, fade) => {
    const clip = DANCES.clips.find((c) => c.name === name) || DANCES.clips[0];
    const a = d.rig.mixer.clipAction(clip); a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.time = Math.random() * clip.duration;
    if (d.action && fade) d.action.crossFadeTo(a, fade, false); a.play(); d.action = a; d.clip = clip.name;
  };
  return {
    tick(now, dt) {
      if (!ready) return;
      const people = who(), ids = new Set(people.map((p) => p.cid));
      // leave / join / change of look
      for (const [cid, d] of crowd) if (!ids.has(cid)) { scene.remove(d.rig.root); scene.remove(d.tag); crowd.delete(cid); }
      people.forEach((p, i) => {
        const sig = JSON.stringify([p.look, p.avatar, p.name]);
        let d = crowd.get(p.cid);
        if (!d || d.sig !== sig) {
          if (d) { scene.remove(d.rig.root); scene.remove(d.tag); }
          const rig = buildRig(p.look, p), tag = nameTag(p.name);
          d = { rig, tag, sig, action: null, clip: null, fresh: true }; crowd.set(p.cid, d); scene.add(rig.root, tag);
          play(d, DANCES.clips[(i + Math.floor(now / 1000)) % DANCES.clips.length].name, 0);
        }
        // a row (two rows when it's busy), 1.4 m apart so nobody bumps into anyone
        const n = people.length, perRow = Math.min(n, 5), row = Math.floor(i / perRow), col = i % perRow, inRow = Math.min(perRow, n - row * perRow);
        const x = (col - (inRow - 1) / 2) * 1.4 + (row % 2 ? 0.7 : 0), z = -row * 1.6;
        if (d.fresh) { d.rig.root.position.set(x, 0, z); d.fresh = false; } // new: straight to their spot
        else d.rig.root.position.lerp(new THREE.Vector3(x, 0, z), Math.min(1, dt * 4)); // someone left: the rest close up smoothly
        d.tag.position.set(d.rig.root.position.x, 2.2 * (d.rig.root.scale.x), z);
      });
      // the music drives the dancing: speed follows the energy, a drop makes everyone switch moves at once
      const speed = 0.8 + F.level * 0.45 + F.drop * 0.25 - F.quiet * 0.35;
      const dropNow = F.drop > 0.95 && now - lastDrop > 4000;
      if (dropNow) lastDrop = now;
      if (dropNow || now > swapAt) {
        swapAt = now + 16000 + Math.random() * 8000;
        let k = Math.floor(Math.random() * DANCES.clips.length);
        for (const d of crowd.values()) { k = (k + 1) % DANCES.clips.length; if (DANCES.clips[k].name !== d.clip || dropNow) play(d, DANCES.clips[k].name, dropNow ? 0.25 : 0.8); }
      }
      for (const d of crowd.values()) {
        d.rig.mixer.timeScale = speed; d.rig.mixer.update(dt);
        const visor = d.rig.head.getObjectByName("visor"); if (visor) visor.material.emissiveIntensity = 0.8 + F.kickHit * 2;
      }
      const h = hue(now, F.build * 50) / 360;
      spots[0].color.setHSL(h, 0.9, 0.6); spots[1].color.setHSL((h + 0.5) % 1, 0.9, 0.6);
      spots.forEach((l) => (l.intensity = 4 + F.kickHit * 18 + F.drop * 40));
      grid.material.opacity = 0.05 + F.kickHit * 0.12 + F.drop * 0.3;
    },
    dispose() { for (const d of crowd.values()) d.rig.mixer.stopAllAction(); },
  };
}

/* ================= running it ================= */
function size(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return false;
  if (renderer && canvas === c3 && (c3._w !== w || c3._h !== h)) { c3._w = w; c3._h = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  return true;
}
function loop(now) {
  raf = requestAnimationFrame(loop);
  const idle = !(S && S.playing) && F.level < 0.02; // paused: slow down to 15 fps
  if (document.hidden || mode === "off" || now - last < (idle ? 66 : 15.5)) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  stand(now);
  moveStickers(now);
  if (mode === "scope") { if (size(c2)) world.tick(now, dt); return; }
  if (!size(c3)) return;
  controls && controls.update();
  world && world.tick(now, dt);
  renderer.render(scene, camera);
}
// free a scene's GPU memory (shapes, materials, pictures)
function freeScene() {
  if (world && world.dispose) world.dispose();
  world = null;
  if (scene) scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    for (const m of [].concat(o.material || [])) { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }
  });
  scene = null;
  for (const t of texCache.values()) t && t.dispose && t.dispose();
  texCache.clear();
}
function build() {
  freeScene();
  if (mode === "scope") { c2.width = 0; world = makeScope(); return; }
  if (!renderer) {
    const dpr = devicePixelRatio || 1; // smoothing edges on a high-DPI screen costs a lot and barely shows
    renderer = new THREE.WebGLRenderer({ canvas: c3, antialias: dpr < 1.5, alpha: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(1.25, dpr));
    renderer.setClearColor(0x07070a);
  }
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 80);
  // 3D viewport: left-drag to orbit, scroll to zoom, right-drag to move around
  if (controls) controls.dispose();
  controls = new OrbitControls(camera, c3);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.minDistance = 1; controls.maxDistance = 25;
  c3.oncontextmenu = (e) => e.preventDefault();
  world = mode === "tunnel" ? makeTunnel() : mode === "galaxy" ? makeGalaxy() : makeDancers();
  if (mode === "tunnel" || mode === "galaxy") controls.target.set(0, 0, mode === "tunnel" ? -10 : 0);
  controls.update();
  c3._w = 0;
}
export function set(m) {
  mode = m || "off";
  c3.hidden = mode === "off" || mode === "scope"; c2.hidden = mode !== "scope";
  layer.hidden = mode === "off" || !stickers.length;
  if (window.asenaAudio) asenaAudio.want(mode !== "off");
  if (mode === "off") {
    // off means off: stop drawing and hand back the graphics memory, not just pause
    cancelAnimationFrame(raf); raf = 0;
    freeScene();
    if (controls) { controls.dispose(); controls = null; }
    if (renderer) { renderer.dispose(); renderer.forceContextLoss(); renderer = null; const fresh = c3.cloneNode(false); c3.replaceWith(fresh); c3 = fresh; } // a released canvas can't be drawn on again
    c2.width = c2.height = 0;
    return;
  }
  build();
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
}
export const status = () => ({ live: F.live, state: liveState });
export const stickerCount = () => stickers.length;
export function refresh() { texCache.clear(); if (mode === "dancers") build(); }
loadStickers();
