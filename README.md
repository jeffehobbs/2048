# 2048

A small, dependency-free 2048 game that installs as a PWA and plays fully offline.
Play it at **https://jeffehobbs.github.io/2048/**, or open `index.html` locally — no build step.

## Controls

- **Keyboard:** arrow keys or WASD
- **Touch:** swipe anywhere on the board (the page never scrolls while you swipe)
- **Undo:** up to 20 moves back
- **New Game:** reset the board (best score is kept in `localStorage`)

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
- Win / game over are shown as an overlay on the board instead of a browser alert.

## Layout

- One centered column: score header, square board (up to 520px), actions below.
- Mobile (≤600px): tighter gaps and type so everything fits the viewport without scrolling.