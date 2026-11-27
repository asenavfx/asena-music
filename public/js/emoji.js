"use strict";
/* Emoji picker data: categories + search words for the common ones */
const EMOJI_CATS = [
  ["😀", "Smileys", "😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 🫠 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🫢 🫣 🤫 🤔 🫡 🤐 🤨 😐 😑 😶 🫥 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 😵‍💫 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 🫤 😟 🙁 😮 😯 😲 😳 🥺 🥹 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠️ 💩 🤡 👹 👺 👻 👽 👾 🤖"],
  ["👋", "People", "👋 🤚 🖐️ ✋ 🖖 🫱 🫲 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 🫵 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤲 🤝 🙏 💅 💪 🦾 🧠 👀 👁️ 👅 👄 🫦 🗣️ 🧍 🕺 💃 🧎 🏃 🙇 🤦 🤷 🙋 🙆 🙅 💁"],
  ["❤️", "Hearts", "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 🩷 🩵 🩶 💔 ❤️‍🔥 ❤️‍🩹 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💯 💢 💥 💫 💦 💨 🕳️ 💬 💭 💤 ✨ ⭐ 🌟 ⚡ 🔥 🌈 ☀️ 🌙 ❄️ 🎵 🎶"],
  ["🎧", "Music", "🎧 🎤 🎼 🎹 🥁 🪘 🎷 🎺 🪗 🎸 🪕 🎻 🪈 📻 🎙️ 🔊 🔉 🔈 🔇 📢 📣 🎚️ 🎛️ 💿 📀 🎬 🎮 🕹️ 🎲 🎯 🎳 🏆 🥇 🎉 🎊 🎈 🎁 🪩 🎆 🎇"],
  ["🐶", "Animals", "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐻‍❄️ 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐢 🐍 🦖 🦕 🐙 🦑 🦀 🐡 🐠 🐟 🐬 🐳 🦈 🐊 🐅 🐆 🦓 🦍 🐘 🦒 🐕 🐈 🐓 🦚 🦜 🦢 🐉"],
  ["🍕", "Food", "🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🌶️ 🌽 🥕 🧄 🥐 🍞 🧀 🥚 🍳 🥓 🥩 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🌮 🌯 🥗 🍝 🍜 🍣 🍱 🍤 🍙 🍚 🍦 🍩 🍪 🎂 🍰 🧁 🍫 🍬 🍭 🍿 ☕ 🍵 🧋 🥤 🍺 🍻 🥂 🍷 🍸 🍹 🧃 🧊"],
  ["⚽", "Activity", "⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🏒 🥊 🥋 ⛳ ⛸️ 🎿 🛹 🛼 🏋️ 🤸 🏄 🏊 🚴 🧗 🏁 🚗 🏎️ 🏍️ ✈️ 🚀 🛸 🌍 🗺️ 🏝️ 🏔️ 🌋 🏙️ 🌃 🌆 🎡 🎢"],
  ["💡", "Objects", "📱 💻 ⌨️ 🖥️ 🖱️ 💾 📷 📸 📹 🎥 📺 ⏰ ⌛ 💡 🔦 🕯️ 💸 💵 💰 💎 🔧 🔨 ⚙️ 🧲 💣 🔪 🗡️ 🛡️ 🔮 🧿 💊 💉 🧪 🌡️ 🧸 🪄 🎀 📦 ✉️ 📝 📌 📎 ✂️ 🔒 🔑 🗝️ 🚪 🪑 🛏️ 🚽 🛁 🧻 🚬 ⚰️ 🪦 🗿"],
  ["✅", "Symbols", "✅ ☑️ ✔️ ❌ ❎ ➕ ➖ ➗ ✖️ ♾️ ‼️ ⁉️ ❓ ❔ ❕ ❗ 〰️ 💲 ©️ ®️ ™️ 🔞 📵 🚫 ⛔ 🆗 🆒 🆕 🆓 🆙 🔝 🔙 🔜 🔛 🔚 ▶️ ⏸️ ⏯️ ⏹️ ⏺️ ⏭️ ⏮️ ⏩ ⏪ 🔀 🔁 🔂 🔃 ⬆️ ⬇️ ⬅️ ➡️ ↩️ ↪️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟥 🟧 🟨 🟩 🟦 🟪 ⬛ ⬜"],
].map(([icon, name, list]) => ({ icon, name, list: list.split(" ") }));

const EMOJI_WORDS = {
  "😀": "smile happy grin", "😂": "laugh lol cry joy", "🤣": "rofl laugh lmao", "😭": "cry sob sad", "😍": "love heart eyes", "🥰": "love hearts",
  "😎": "cool sunglasses", "🤔": "think hmm", "🙄": "eye roll", "😴": "sleep tired", "🤯": "mind blown wow", "😱": "scream shock", "😡": "angry mad",
  "🥺": "please puppy", "😏": "smirk", "😬": "grimace awkward", "🤡": "clown", "💀": "skull dead lol", "☠️": "skull dead", "👻": "ghost", "🤖": "robot",
  "👍": "thumbs up yes like", "👎": "thumbs down no", "👏": "clap", "🙌": "hands praise yay", "🙏": "pray please thanks", "💪": "strong muscle",
  "🤘": "rock metal", "✌️": "peace", "👀": "eyes look", "🕺": "dance", "💃": "dance", "🫶": "heart hands love", "🤝": "deal handshake",
  "❤️": "heart love red", "💔": "broken heart sad", "🔥": "fire lit hot", "✨": "sparkle magic", "💯": "hundred perfect", "⚡": "lightning", "🌈": "rainbow",
  "🎧": "headphones music", "🎤": "mic sing karaoke", "🎵": "music note", "🎶": "music notes", "🎸": "guitar", "🥁": "drum", "🎹": "piano", "🎉": "party tada",
  "🎊": "confetti party", "🪩": "disco ball party", "🏆": "trophy win", "🐐": "goat", "🐶": "dog", "🐱": "cat", "🐸": "frog", "🦋": "butterfly",
  "🍕": "pizza", "🍔": "burger", "🍿": "popcorn", "☕": "coffee", "🍻": "beer cheers", "🥂": "cheers champagne", "🎂": "cake birthday",
  "🚀": "rocket", "💎": "diamond", "💸": "money", "💰": "money bag", "🗿": "moai stone", "✅": "check yes", "❌": "x no wrong", "❓": "question",
};
