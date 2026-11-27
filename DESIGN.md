# Asena Music — design notes

## Brief
Desktop app (Electron) + browser page for guests. A host runs a listening room, friends join by link.
Same family as Asena Cut and Asena Mask: the chalk skeleton mark, "looks" you can switch, named accent pairs.
Has to stay light: people run it while gaming.

## Concept card
- **Idea:** a blackboard that only gets colour from the music. The interface is chalk on black; the one colour
  on screen is pulled from the artwork of whatever is playing.
- **Metaphor:** a chalkboard in a practice room. Things are written, rubbed out, rewritten.
- **Signature:** the lyric line being sung is written in chalk letters, wiped in left to right over the exact
  length of that line (synced to the song's real speed, so slowed and sped up versions still line up).
- **Emotion:** the first 3 seconds feel quiet and hand-made, then the song's colour floods in.
- **Motion verb:** "write and wipe": reveals are horizontal wipes (clip-path), never bounces or fades from below.
- **Screenshot:** party mode, big poster on the left, one chalk lyric line half written across the board.

Three concepts considered:
1. Chalkboard + song colour (picked): anchored in the existing Asena chalk mark. Originality 4, fit 5, feasible 5, portable 2.
2. Mixtape cassette with J-card UI: nice but nostalgic cliché, not tied to Asena. 3/3/4/4.
3. Radio frequency dial for rooms: clever for multi-room, but this is one room. 3/2/3/3.

## System (default "Chalk" look)
| role | value |
|---|---|
| ground | `#0B0B0A` |
| board (panels) | `#131312` |
| ink (chalk) | `#ECE8DF` |
| muted | `#8F8B82` |
| line | `rgba(236,232,223,.11)` |
| accent | from the artwork (`--song`), fallback `#ECE8DF` |

- **Type:** Schibsted Grotesk (UI, 400 to 800, tabular figures for time) + Fredericka the Great (chalk
  display: wordmark, current lyric line, empty states). Retro look uses Barlow Semi Condensed in caps.
- **Shape:** 6px radius for controls, 10px for panels. Pills only for chips and avatars.
- **Motion:** one ease `cubic-bezier(.22,.8,.24,1)`; 160ms small, 320ms panels, 520ms view changes. Wipes for
  reveals. Under reduced motion everything is instant.

## Looks (per person, saved in their browser)
- **Chalk** (default): above.
- **Aurora**: Asena Mask classic, deep violet ground, accent gradient pairs (Violet, Ocean, Sunset, Emerald, Rose, Crimson, Ice, Mono).
- **Frutiger Aero**: glossy glass over a blue sea, bubbles, pill buttons.
- **Retro**: console menu, blue waves, flat outlined fields, condensed caps.
- **Studio**: flat grey editor panels, small corners, compact.
- **Daylight**: light paper version of Chalk.

## Performance rules
- Video is off by default: the poster shows instead and the YouTube player shrinks so it streams the
  smallest video. Turning video on is a per-person choice.
- "Lite mode" removes blur, the moving background and the visualizer. Auto-on when the window is hidden.
- One 4 Hz timer drives progress + lyrics; the visualizer draws at 30 fps only while visible and playing.

## Decisions
- Idle motion: the background slowly breathes with the song colour while playing; still when paused (decision: a paused board is still).
