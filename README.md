<p align="center"><img src="docs/banner.png" alt="Asena Music" width="100%"></p>

<p align="center">
<a href="https://github.com/asenavfx/asena-music/releases/latest"><img src="https://img.shields.io/github/v/release/asenavfx/asena-music?style=for-the-badge&color=8b5cf6" alt="Latest release"></a>
<a href="https://github.com/asenavfx/asena-music/releases"><img src="https://img.shields.io/github/downloads/asenavfx/asena-music/total?style=for-the-badge&color=d946ef" alt="Downloads"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-0ea5e9?style=for-the-badge" alt="GPL-3.0"></a>
<a href="https://www.instagram.com/asenavfx/"><img src="https://img.shields.io/badge/Instagram-@asenavfx-e1306c?style=for-the-badge&logo=instagram&logoColor=white" alt="Instagram"></a>
</p>

<p align="center"><a href="https://github.com/asenavfx/asena-music/releases/latest"><b>⬇ Download for Windows</b></a> · <a href="https://asenatools.com">asenatools.com</a> · <a href="https://www.instagram.com/asenavfx/">Instagram</a></p>

# Asena Music

A listening room. You host, friends open a link, everyone hears the same song at the same moment.
Free: YouTube, Spotify links (played through YouTube) and SoundCloud.

<p align="center"><img src="docs/room.jpg" alt="An Asena Music room" width="100%"></p>

<table><tr><td><img src="docs/discover.jpg" alt="Discover: one search for YouTube, Spotify and SoundCloud"><br><sub>Discover: one search for YouTube, Spotify and SoundCloud</sub></td><td><img src="docs/room-aero.jpg" alt="Frutiger Aero look"><br><sub>Six looks, including Frutiger Aero</sub></td></tr></table>

Free and open source (GPL-3.0). Made by [Asenavfx](https://www.instagram.com/asenavfx/) · [asenatools.com](https://asenatools.com)

## Install (host)
Download the installer from the [Releases](../../releases) page and run it. It installs in a few seconds and adds a desktop shortcut.
Open Asena Music: your room starts and a public link is made automatically.
Click **Invite** and send the link or QR code. Friends open it in any browser, nothing to install.

No install? Double-click **Start Asena Music.bat** (needs Node.js). It prints a host link; open that one yourself.

## Roles
| | Host (you) | DJ | Listener |
|---|---|---|---|
| Play, pause, skip, seek, add songs, playlists | yes | yes | no, can **request** |
| Approve requests, set lyric timing for everyone | yes | yes | no |
| Make DJs, kick, room settings, Discord, GIPHY | yes | no | no |
| Own volume and mute, video on/off, looks, chat, reactions, likes, vote skip | yes | yes | yes |

## What's in it
- **Discover:** one search for YouTube and SoundCloud. Paste any YouTube video or playlist, Spotify song, album or playlist, or SoundCloud track. *For you* uses YouTube's own Mix engine seeded from what the room plays and likes, capped at two songs per artist. Genres come from Spotify's editorial playlists. Trending shows YouTube and Spotify charts.
- **Library:** the room's playlists. Make one, add songs by search or from any song's ⋯ menu, import a YouTube or Spotify playlist, share a link that opens it. Liked songs fills itself when anyone likes a song.
- **Lyrics:** synced lyrics with the current line written in chalk over its exact length. Slowed and sped up uploads are detected from the title and length. Off? Press **Tap to sync**, tap the line you hear, then tap a later one: offset and speed lock in, for everyone if you're the host.
- **Video off by default:** shows the poster and keeps the YouTube player tiny so it streams the smallest video. Toggle with the camera button or V.
- **Chat:** pictures (pick, paste or drag in), GIFs from GIPHY, an emoji picker, reactions on messages, replies, typing indicator, floating reactions over the stage.
- **Profile pictures:** add one on the join screen or in Room.
- **Fonts:** Looks → Headline font: Bold (default), Wide, Serif, Condensed, Chalk.
- **Looks:** Chalk, Aurora, Frutiger Aero, Retro, Studio, Daylight. Accent pairs, three sizes, Lite mode for gaming (no blur, no animation, no visualizer).
- **Discord status (desktop app):** "Listening to Asena Music" with song, artist, time bar and a Listen along button.

## Giving it to friends
- **dist/send-to-friends/Asena-Music-Setup-3.6.1.zip**: the full installer, works offline (80 MB).
- **dist/send-to-friends/Asena-Music-Web-Setup-3.6.1.exe**: a 0.7 MB installer that downloads the app from asenatools.com. It only works after you upload **dist/upload-to-asenatools/asena-music/asena-music-3.6.1-x64.nsis.7z** so it's reachable at https://asenatools.com/asena-music/asena-music-3.6.1-x64.nsis.7z
- **dist/Asena-Music-Portable-3.6.1.exe**: one exe, no install, just run it.
- Friends don't need any of these just to listen: your Invite link opens in any browser. In the app, Room → Join a friend's room opens someone else's room; Ctrl+H comes back.

## Friends
Sidebar → Friends. Everyone has a friend code. Paste a friend's code to add them; you see when they're online, what they're playing, and a Join button. Turn on **Show me to friends** so they can see you. Your status (name, room name, current song, room link) goes through the free ntfy.sh relay about once a minute; turn the switch off to stop. Your room needs **Public link** on for friends outside your network to join.

## Wrapped
Sidebar → Wrapped. This week, this month or this year, for you or the whole room: minutes, top artists and songs, new artists, peak day and hour, who you listened with, your listening personality, and a summary card you can save as an image. A song counts once it plays for 15 seconds.

## Your YouTube taste
Discover → **Connect YouTube** → **Connect my browser**. A folder called *Asena Music Connect* opens. In Opera go to opera://extensions (Chrome: chrome://extensions), turn on Developer mode, and drag the folder onto the page. That's it: the connector reads your YouTube Music history and liked songs and keeps Asena Music in sync by itself (every 6 hours and when you open YouTube Music). It only reads those two lists and only sends them to Asena Music on this PC. Click its icon in the toolbar to sync right now. Other ways (a bookmark, or a Google sign-in code) are under *Other ways to connect* in the same window.

## One-time setups (each about a minute)
- **GIFs:** developers.giphy.com, create a free API key, paste it in Room → Chat.
- **Discord status:** discord.com/developers/applications, New Application, name it *Asena Music*, copy the Application ID, paste it in Room → Discord status. Keep Discord open.

## Keyboard
Space play/pause · M mute · V video · L lyrics · F party mode · / search · ←/→ seek 10s · ↑/↓ volume

## Rebuild the installer
```
npm install
npm run dist
```

## New in 3.7

- **Your profile travels with you.** Open a friend's room from the desktop app and you walk straight in with your own name, colour and photo.
- **Find people by name.** Friends → Find people. Turn on "Let people find me by name" so others can find you. Adding someone sends them a friend request; they accept it in Friends.
- **Artist and album pages.** Click any artist name to see their picture, popular songs, albums and singles, and similar artists. Album pages play the whole album.
- **Album covers and song details.** The player shows the real album cover, album, year and genre (from Apple's free music catalog).
- **Blocked YouTube songs play anyway.** If an uploader blocks playing outside youtube.com, Asena Music finds another upload of the same song and plays that instead.
- **All YouTube search.** Discover → All YouTube searches everything (covers, live sets, edits, game soundtracks), not only music.
- **Recommendations by genre and artist.** Discover adds "More Rap"-style shelves for the genres you play most, and "Because you played …" shelves of similar artists.
- **Tidier navigation.** Room settings moved to their own Settings page; Wrapped lives in Library.

## New in 3.8

- **Public link fixed.** The app now waits until Cloudflare really has a connection before handing out the link, checks it every 20 seconds, and makes a fresh link by itself if it stops working (after sleep, Wi-Fi or VPN changes). Invite → **New link** forces a fresh one.
- **A link that never changes:** `https://asenatools.com/asena-music/join.html?c=YOUR-FRIEND-CODE` always forwards to your current room (needs "Show friends what I'm playing").
- **Website package:** `npm run dist` also builds `dist/upload-to-asenatools/asena-music/` with a download page, the join page and both installers.
- **Follow artists** and get their new albums and singles on Discover. **New this week** shelf (Spotify's New Music Friday).
- **Import playlists from anywhere:** links, a pasted list of songs, or a CSV export (Apple Music, Deezer, Tidal, Amazon via TuneMyMusic / Exportify).
- **Phones:** cleaner layout, tap a song for its menu, and "Add to Home Screen" works like an app.
- Fixed: the YouTube chart and the All YouTube / SoundCloud tabs could show nothing.

## Run from source

1. Install Node.js 20+, then `npm install`.
2. `npm start` for the desktop app, or `node server.js` for the room server alone.
3. Self-hosting the relay: set `ASENA_RELAY_HOST` (see `src/config.js` and `vps/setup.sh`). The Android app and `build/site/*.html` each have one `RELAY_HOST` line to change.

The dancing avatars use animation files converted from Mixamo, which are not included here. To get them, download your own Mixamo FBX dances and run `build/convert-dances.js`. Without them, everything else works and the dancers simply stay hidden.

## How playback works

Asena Music plays songs only through the official YouTube player and the SoundCloud widget. It does not download or rip audio. Spotify links are matched to the same song on YouTube.

## Licence

Free software under the [GNU GPL v3.0 or later](LICENSE). Fonts are under the SIL OFL. YouTube, Spotify, SoundCloud, Discord and GIPHY are trademarks of their owners; this project is not affiliated with them.
