# 2048

A small, dependency-free 2048 game that installs as a PWA and plays fully offline.
Play it at **https://jeffehobbs.github.io/2048/**, or open `index.html` locally — no build step.

## Controls

- **Keyboard:** arrow keys or WASD
- **Touch:** swipe anywhere on the board (the page never scrolls while you swipe)
- **Undo:** up to 20 moves back, with the pieces sliding home
- **Sound:** subtle synthesized effects (Web Audio, no audio files) — a soft whoosh while tiles slide and a soft thock when they snap together, pitched slightly higher for bigger merges. Toggle with the **Sound** button; the choice is saved. On iPhone the game sounds play through the hardware mute switch: Safari 16.4+ declares a `playback` audio session, older iOS loops a silent media element to stay on the media channel (lock-screen media controls may appear). The playback session is exclusive, so other audio pauses while the game sounds
- **New Game:** reset the board (best score is kept in `localStorage`)
- **First visit:** a "How to play" modal explains the goal, rules and controls; dismissing it (button, Esc or backdrop) saves the choice so it never interrupts again

## Install / offline

- Served as a PWA: `manifest.webmanifest` plus a service worker (`sw.js`) that precaches
  the whole app shell (HTML, CSS, JS, manifest, icons) on first load.
- After the first visit the game runs with **no network at all** — reload with the network
  off and it still loads and plays.
- Installable from the browser address bar / "Add to Home Screen"; icons include a
  maskable variant for Android and an apple-touch-icon for iOS.

## How the animations work

- Tiles are persistent DOM elements that **slide** between cells (130ms), so you can
  see where each piece moves.
- When two tiles merge, the absorbed tile **slides into the target and shrinks away**,
  then the result **pops with a glow** and shows its new number.
- New tiles **scale in** right after the slide finishes.
- Merges float a **+score** indicator over the score box.
- **Undo** replays the last move backwards: tiles slide back to where they came
  from, a merged pair pops apart again at the cell they met, and the tile that
  spawned on that move shrinks away.
- **Sound** is generated in code at play time (band-passed noise for slides, a
  short sine thock for merges), so it works offline and adds no assets; thocks
  for simultaneous merges fire 45ms apart so they stay audible as separate events.
- Win / game over are shown as an overlay on the board instead of a browser alert.

## Layout

- One centered column: score header, square board (up to 520px), actions below.
- Haptics: phones with the Vibration API (Android/Chrome) buzz when tiles combine — a short pulse, longer for bigger results. The "Vibrate" toggle hides itself on devices without vibration support (e.g. iOS).
- Mobile (≤600px): tighter gaps and type so everything fits the viewport without scrolling.