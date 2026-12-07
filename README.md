# 2048

A small, dependency-free 2048 game. Open `index.html` in a browser — no build step.

## Controls

- **Keyboard:** arrow keys or WASD
- **Touch:** swipe on the board, or use the on-screen D-pad
- **Undo:** up to 20 moves back
- **New Game:** reset the board (best score is kept in `localStorage`)

## How the animations work

- Tiles are persistent DOM elements that **slide** between cells (130ms), so you can
  see where each piece moves.
- When two tiles merge, the absorbed tile **slides into the target and shrinks away**,
  then the result **pops with a glow** and shows its new number.
- New tiles **scale in** right after the slide finishes.
- Merges float a **+score** indicator over the score box.
- Win / game over are shown as an overlay on the board instead of a browser alert.

## Layout

- Desktop (≥601px): D-pad and actions in a left column, 520px board on the right.
- Mobile (≤600px): everything stacked and sized to fit the viewport without scrolling;
  swiping on the board never scrolls the page.
