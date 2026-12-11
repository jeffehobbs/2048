(() => {
  'use strict';

  const SIZE = 4;
  const WIN_VALUE = 2048;
  const SLIDE_MS = 130; // keep in sync with --slide in CSS
  const HISTORY_LIMIT = 20;

  const boardEl = document.getElementById('board');
  const scoreEl = document.getElementById('score');
  const bestEl = document.getElementById('best');
  const floatEl = document.getElementById('score-float');
  const overlayEl = document.getElementById('overlay');
  const overlayTitleEl = document.getElementById('overlay-title');
  const overlayBtnEl = document.getElementById('overlay-btn');
  const overlayCancelEl = document.getElementById('overlay-cancel');
  const newGameBtn = document.getElementById('new-game');
  const undoBtn = document.getElementById('undo');
  const soundBtn = document.getElementById('sound-toggle');
  const hapticsBtn = document.getElementById('haptics-toggle');


  const VECTORS = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };

  let board = [];          // SIZE x SIZE of tile | null; tile = {id, value, r, c}
  let score = 0;
  let best = parseInt(localStorage.getItem('2048-best') || '0', 10);
  let tileSeq = 0;
  let history = [];
  let generation = 0;      // invalidates pending timeouts after rebuilds
  let won = false;
  let demoActive = false;   // attract mode: the demo AI plays behind the carousel
  let tilesLayer = null;
  const tileEls = new Map(); // tile id -> element

  /* ---------- board setup ---------- */

  function buildBoard() {
    boardEl.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (let i = 0; i < SIZE * SIZE; i++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      grid.appendChild(cell);
    }
    tilesLayer = document.createElement('div');
    tilesLayer.className = 'tiles';
    boardEl.appendChild(grid);
    boardEl.appendChild(tilesLayer);
  }

  const inBounds = (r, c) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;
  const allTiles = () => board.flat().filter(Boolean);
  const randomValue = () => (Math.random() < 0.9 ? 2 : 4);

  function randomEmpty() {
    const empty = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (!board[r][c]) empty.push({ r, c });
      }
    }
    return empty.length ? empty[Math.floor(Math.random() * empty.length)] : null;
  }

  // Grid position -> CSS. Column c sits at c * (cell + gap); with
  // cell = (100% - 3*gap) / 4 that simplifies to c * (100% + gap) / 4.
  function setPos(el, r, c) {
    el.style.left = `calc(${c} * (100% + var(--grid-gap)) / 4)`;
    el.style.top = `calc(${r} * (100% + var(--grid-gap)) / 4)`;
  }

  function createTileEl(id, value, r, c) {
    const el = document.createElement('div');
    el.className = 'tile';
    el.dataset.value = value;
    el.textContent = value;
    setPos(el, r, c);
    tilesLayer.appendChild(el);
    tileEls.set(id, el);
    return el;
  }

  /* ---------- sound (synthesized with Web Audio, no audio files) ---------- */

  let audioCtx = null;
  let soundOn = localStorage.getItem('2048-sound') !== 'off';

  // AudioContexts may only start inside a user gesture; every play* call
  // happens on one (keydown / click / touchend), so lazy creation is safe.
  function ensureAudio() {
    if (demoActive) return null; // attract demo stays silent (also avoids pre-gesture AudioContext warnings)
    if (!soundOn) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      audioCtx = new AC();
      // iOS Safari keeps the audio hardware idle until a gesture plays
      // through it: kick it awake with a 1-sample silent buffer while we
      // are still inside the gesture, otherwise the first sounds stay muted
      const kick = audioCtx.createBufferSource();
      kick.buffer = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
      kick.connect(audioCtx.destination);
      kick.start(0);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    declarePlaybackSession();
    return audioCtx;
  }

  // iOS routes Web Audio through the ringer ("ambient") session, so the
  // hardware mute switch silences it while <audio>/<video> keep playing.
  // Safari 16.4+ lets the page declare a playback session instead (WebKit
  // bug 237322); on older iOS a looping silent media element keeps the page
  // on the media channel. The playback session is exclusive, so other audio
  // (music, podcasts) pauses while the game makes sound.
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let playbackDeclared = false;

  function silentWavUri() {
    const rate = 8000, samples = rate / 2; // 0.5s of silence (zero-filled)
    const buf = new ArrayBuffer(44 + samples * 2);
    const v = new DataView(buf);
    const tag = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    tag(0, 'RIFF'); v.setUint32(4, 36 + samples * 2, true); tag(8, 'WAVE');
    tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    tag(36, 'data'); v.setUint32(40, samples * 2, true);
    const u8 = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < u8.length; i += 8192) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
    }
    return 'data:audio/wav;base64,' + btoa(bin);
  }

  function declarePlaybackSession() {
    if (playbackDeclared) return;
    if ('audioSession' in navigator) {
      navigator.audioSession.type = 'playback';
      playbackDeclared = true;
      return;
    }
    if (!isIOS) return;
    playbackDeclared = true;
    const el = document.createElement('audio');
    el.src = silentWavUri();
    el.loop = true;
    el.setAttribute('playsinline', '');
    document.body.appendChild(el); // keep a live reference; audio renders nothing
    el.play().catch(() => {});
  }

  // iOS can leave the context suspended (or re-suspend it) even after the
  // kick, so nudge it on every gesture until it reports running; that way
  // the very first swipe makes sound and no toggle round-trip is needed
  function pokeAudio() {
    const ctx = ensureAudio();
    if (ctx && ctx.state !== 'running') ctx.resume();
  }
  ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'].forEach(evt =>
    window.addEventListener(evt, pokeAudio, { capture: true, passive: true }));

  // board slide: brief band-passed noise whoosh, quiet
  function playSlide() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime;
    const dur = 0.12;
    const src = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const p = i / d.length;
      d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * p); // fade in/out envelope
    }
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(700, t);
    filter.frequency.exponentialRampToValueAtTime(260, t + dur);
    const gain = ctx.createGain();
    gain.gain.value = 0.04;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
  }

  // merge snap: soft low thock whose pitch rises a little with the result
  function playMerge(value) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = 160 + Math.log2(Math.max(value, 4) / 2) * 20;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base * 1.5, t);
    osc.frequency.exponentialRampToValueAtTime(base, t + 0.08);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.1, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  function renderSoundBtn() {
    soundBtn.textContent = soundOn ? 'Sound On' : 'Sound Off';
    soundBtn.setAttribute('aria-pressed', String(soundOn));
  }

  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    localStorage.setItem('2048-sound', soundOn ? 'on' : 'off');
    renderSoundBtn();
    if (soundOn) ensureAudio();
  });

  // haptics: short buzz when tiles combine, longer for bigger results.
  // Vibration API is Android/Chrome-only; on unsupported devices (e.g. iOS)
  // the toggle stays hidden and this is a no-op.
  const canVibrate = typeof navigator.vibrate === 'function';
  let hapticsOn = localStorage.getItem('2048-haptics') !== 'off';

  function vibrateMerge(value) {
    if (!canVibrate || !hapticsOn || demoActive) return;
    const step = Math.log2(Math.max(value, 4)) - 1; // 4 -> 1, 8 -> 2, ...
    navigator.vibrate(Math.min(12 + step * 5, 45));
  }

  function renderHapticsBtn() {
    hapticsBtn.hidden = !canVibrate;
    hapticsBtn.textContent = hapticsOn ? 'Vibrate On' : 'Vibrate Off';
    hapticsBtn.setAttribute('aria-pressed', String(hapticsOn));
  }

  hapticsBtn.addEventListener('click', () => {
    hapticsOn = !hapticsOn;
    localStorage.setItem('2048-haptics', hapticsOn ? 'on' : 'off');
    renderHapticsBtn();
    if (hapticsOn) navigator.vibrate(10); // confirm the new setting
  });

  function spawnTile(r, c, value, animate) {
    const tile = { id: ++tileSeq, value, r, c };
    board[r][c] = tile;
    const el = createTileEl(tile.id, value, r, c);
    if (animate) {
      el.classList.add('spawn');
      const gen = generation;
      setTimeout(() => {
        if (generation === gen) el.classList.remove('spawn');
      }, 400);
    }
    return tile;
  }

  function spawnRandom(animate = true) {
    const spot = randomEmpty();
    if (!spot) return null;
    return spawnTile(spot.r, spot.c, randomValue(), animate);
  }

  /* ---------- score / overlay ---------- */

  function renderScores() {
    scoreEl.textContent = score;
    if (!demoActive && score > best) {
      best = score;
      localStorage.setItem('2048-best', String(best));
    }
    bestEl.textContent = best;
  }

  function showScoreFloat(gained) {
    floatEl.textContent = `+${gained}`;
    floatEl.classList.remove('show');
    void floatEl.offsetWidth;
    floatEl.classList.add('show');
  }

  let overlayState = null; // 'win' | 'over' | 'confirm' | null

  function showOverlay(title, btnLabel, onBtn, cancel) {
    overlayTitleEl.textContent = title;
    overlayBtnEl.textContent = btnLabel;
    overlayBtnEl.onclick = onBtn;
    if (cancel) {
      overlayCancelEl.textContent = cancel.label;
      overlayCancelEl.onclick = cancel.action;
      overlayCancelEl.classList.remove('hidden');
    } else {
      overlayCancelEl.classList.add('hidden');
    }
    overlayEl.classList.remove('hidden');
  }

  function showWin() {
    overlayState = 'win';
    showOverlay('You win! 🎉', 'Keep going', hideOverlay);
  }

  function showGameOver() {
    overlayState = 'over';
    showOverlay('Game Over', 'Try Again', newGame);
    if (window.HighScores) HighScores.check('2048', score);
  }

  function hideOverlay() {
    overlayState = null;
    overlayEl.classList.add('hidden');
  }

  /* ---------- game flow ---------- */

  function clearTiles() {
    tileEls.forEach(el => el.remove());
    tileEls.clear();
  }

  function newGame() {
    generation++;
    board = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    score = 0;
    history = [];
    won = false;
    clearTiles();
    hideOverlay();
    spawnRandom();
    spawnRandom();
    renderScores();
  }

  function pushHistory() {
    history.push({
      tiles: allTiles().map(t => ({ id: t.id, value: t.value, r: t.r, c: t.c })),
      score,
      merges: [], // filled in by move() so undo can replay merges in reverse
    });
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  // Undo replays the last move backwards: surviving tiles slide back to their
  // pre-move cells, absorbed tiles pop in at the merge cell and slide home,
  // merged results revert their number with a pop, stray spawns shrink away.
  function undo() {
    const snap = history.pop();
    if (!snap) return;
    generation++;
    const gen = generation;
    hideOverlay();
    playSlide();

    const snapIds = new Set(snap.tiles.map(t => t.id));

    // 1. anything on the board that isn't in the snapshot shrinks away
    for (const [id, el] of [...tileEls]) {
      if (snapIds.has(id)) continue;
      el.classList.add('absorbing');
      setTimeout(() => {
        if (generation !== gen) return;
        el.remove();
        tileEls.delete(id);
      }, SLIDE_MS + 20);
    }

    // 2. rebuild the model from the snapshot
    board = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    for (const s of snap.tiles) {
      board[s.r][s.c] = { id: s.id, value: s.value, r: s.r, c: s.c };
    }

    // 3. slide every surviving tile back to where it came from
    for (const s of snap.tiles) {
      const el = tileEls.get(s.id);
      if (el) {
        el.classList.remove('absorbing', 'pop', 'spawn');
        setPos(el, s.r, s.c);
        if (el.dataset.value !== String(s.value)) {
          // undoing a merge: the doubled number reverts once the tiles separate
          setTimeout(() => {
            if (generation !== gen) return;
            el.dataset.value = s.value;
            el.textContent = s.value;
            el.classList.add('pop');
            setTimeout(() => {
              if (generation === gen) el.classList.remove('pop');
            }, 300);
          }, SLIDE_MS);
        }
      } else {
        // 4. an absorbed tile: pop in at the cell it merged into, then slide home
        const m = snap.merges.find(mm => mm.source === s.id);
        const fresh = createTileEl(s.id, s.value, m ? m.r : s.r, m ? m.c : s.c);
        fresh.classList.add('spawn');
        setTimeout(() => {
          if (generation === gen) fresh.classList.remove('spawn');
        }, 400);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (generation === gen) setPos(fresh, s.r, s.c);
        }));
      }
    }

    score = snap.score;
    renderScores();
  }

  function canMove() {
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const t = board[r][c];
        if (!t) return true;
        if (c < SIZE - 1 && board[r][c + 1] && board[r][c + 1].value === t.value) return true;
        if (r < SIZE - 1 && board[r + 1][c] && board[r + 1][c].value === t.value) return true;
      }
    }
    return false;
  }

  function move(dir) {
    if (introOpen()) return; // first-visit modal blocks play until dismissed
    const [dr, dc] = VECTORS[dir];
    const rows = [...Array(SIZE).keys()];
    const cols = [...Array(SIZE).keys()];
    if (dr === 1) rows.reverse();
    if (dc === 1) cols.reverse();

    pushHistory(); // snapshot BEFORE mutating; popped again if nothing moved

    const merges = []; // {target, source}: source slides into target, then both become target.value
    let moved = false;
    let gained = 0;

    for (const t of allTiles()) t.mergedThisTurn = false;

    for (const r of rows) {
      for (const c of cols) {
        const tile = board[r][c];
        if (!tile) continue;

        // slide as far as possible in the move direction
        let nr = r, nc = c;
        while (inBounds(nr + dr, nc + dc) && !board[nr + dr][nc + dc]) {
          nr += dr;
          nc += dc;
        }
        const tr = nr + dr, tc = nc + dc;
        const target = inBounds(tr, tc) ? board[tr][tc] : null;

        if (target && target.value === tile.value && !target.mergedThisTurn) {
          // merge: tile is absorbed by target
          board[r][c] = null;
          target.value *= 2;
          target.mergedThisTurn = true;
          gained += target.value;
          merges.push({ target, source: tile });
          moved = true;
        } else if (nr !== r || nc !== c) {
          board[r][c] = null;
          tile.r = nr;
          tile.c = nc;
          board[nr][nc] = tile;
          moved = true;
        }
      }
    }

    if (!moved) {
      history.pop();
      return;
    }

    history[history.length - 1].merges =
      merges.map(m => ({ source: m.source.id, r: m.target.r, c: m.target.c }));

    score += gained;
    playSlide();

    // 1. every surviving tile slides to its new cell (CSS transition on left/top)
    for (const tile of allTiles()) {
      const el = tileEls.get(tile.id);
      if (el) setPos(el, tile.r, tile.c);
    }

    const gen = generation;

    merges.forEach(({ target, source }, i) => {
      // 2. absorbed tile slides onto the merge cell, shrinks, then disappears
      const el = tileEls.get(source.id);
      if (el) {
        setPos(el, target.r, target.c);
        el.classList.add('absorbing');
        setTimeout(() => {
          if (generation !== gen) return;
          el.remove();
          tileEls.delete(source.id);
        }, SLIDE_MS + 20);
      }
      // 3. once the tiles meet, the result shows its new number and pops;
      //    simultaneous merges thock in sequence so they stay distinguishable
      const tEl = tileEls.get(target.id);
      if (tEl) {
        setTimeout(() => {
          if (generation !== gen) return;
          playMerge(target.value);
          vibrateMerge(target.value);
          tEl.dataset.value = target.value;
          tEl.textContent = target.value;
          tEl.classList.remove('pop');
          void tEl.offsetWidth;
          tEl.classList.add('pop');
          setTimeout(() => {
            if (generation === gen) tEl.classList.remove('pop');
          }, 300);
        }, SLIDE_MS + i * 45);
      }
    });

    if (gained > 0) showScoreFloat(gained);
    renderScores();
    spawnRandom(); // .spawn animation delays it until the slide is done


    // 4. check end states once animations have settled
    setTimeout(() => {
      if (generation !== gen) return;
      if (demoActive) {
        if (!canMove()) newGame(); // silent demo restart; no overlay, no HighScores.check
        return;
      }
      if (!won && allTiles().some(t => t.value >= WIN_VALUE)) {
        won = true;
        showWin();
      } else if (!canMove()) {
        showGameOver();
      }
    }, SLIDE_MS + 80);
  }

  /* ---------- input ---------- */

  window.addEventListener('keydown', e => {
    const map = {
      ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
      w: 'up', s: 'down', a: 'left', d: 'right',
      W: 'up', S: 'down', A: 'left', D: 'right'
    };
    const dir = map[e.key];
    if (!dir) return;
    e.preventDefault();
    move(dir);
  });


  // New Game asks for confirmation; Cancel puts back whatever was on screen
  newGameBtn.addEventListener('click', () => {
    const prev = overlayState;
    overlayState = 'confirm';
    showOverlay(
      'Are you sure?',
      'New Game',
      newGame,
      {
        label: 'Cancel',
        action: () => {
          if (prev === 'over') showGameOver();
          else if (prev === 'win') showWin();
          else hideOverlay();
        },
      }
    );
  });
  undoBtn.addEventListener('click', undo);

  // Swipe on the board. touch-action:none on .board keeps the page from scrolling.
  const SWIPE_MIN = 24;
  let touchX = null, touchY = null;

  boardEl.addEventListener('touchstart', e => {
    const t = e.touches[0];
    touchX = t.clientX;
    touchY = t.clientY;
  }, { passive: true });

  boardEl.addEventListener('touchend', e => {
    if (touchX === null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchX;
    const dy = t.clientY - touchY;
    touchX = touchY = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN) return;
    if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
    else move(dy > 0 ? 'down' : 'up');
  });

  /* ---------- first-visit intro modal ---------- */

  const introEl = document.getElementById('intro');
  const introCloseBtn = document.getElementById('intro-close');
  const INTRO_KEY = '2048-intro-seen';

  const introOpen = () => !introEl.classList.contains('hidden');

  function closeIntro() {
    introEl.classList.add('hidden');
    localStorage.setItem(INTRO_KEY, '1');
  }

  if (!localStorage.getItem(INTRO_KEY)) introEl.classList.remove('hidden');
  introCloseBtn.addEventListener('click', closeIntro);
  introEl.addEventListener('click', e => { if (e.target === introEl) closeIntro(); });
  window.addEventListener('keydown', e => {
    if (introOpen() && e.key === 'Escape') closeIntro();
  });

  /* ---------- start ---------- */

  buildBoard();
  bestEl.textContent = best;
  renderSoundBtn();
  renderHapticsBtn();
  newGame();

  /* ---------- PWA: full offline support ---------- */

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  /* ---------- attract mode: sequential screens (title → scores → rules → demo) ---------- */

  let demoTimer = null;
  let offAttract = null;
  let attractLive = false;

  // Snake-weighted board heuristic: rewards big tiles toward the top-left
  // corner and keeps cells open. Good enough to play an attract demo.
  const W_SNAKE = [
    [15, 14, 13, 12],
    [8, 9, 10, 11],
    [7, 6, 5, 4],
    [0, 1, 2, 3],
  ];

  function gridFromBoard() {
    const g = [];
    for (let r = 0; r < SIZE; r++) {
      const row = [];
      for (let c = 0; c < SIZE; c++) row.push(board[r][c] ? board[r][c].value : 0);
      g.push(row);
    }
    return g;
  }

  // Pure simulation of move(dir) on a number grid — no DOM, no game state.
  function simMove(g, dir) {
    const horizontal = dir === 'left' || dir === 'right';
    const reverse = dir === 'right' || dir === 'down';
    const out = [];
    for (let r = 0; r < SIZE; r++) out.push(new Array(SIZE).fill(0));
    let gained = 0;
    let moved = false;
    for (let i = 0; i < SIZE; i++) {
      // collect this row/column's values in move order
      const line = [];
      for (let j = 0; j < SIZE; j++) {
        const r = horizontal ? i : j;
        const c = horizontal ? j : i;
        if (g[r][c]) line.push(g[r][c]);
      }
      if (reverse) line.reverse();
      // merge pass: adjacent equals combine once
      const merged = [];
      for (let k = 0; k < line.length; k++) {
        if (k + 1 < line.length && line[k] === line[k + 1]) {
          merged.push(line[k] * 2);
          gained += line[k] * 2;
          k++;
        } else {
          merged.push(line[k]);
        }
      }
      // write back from the edge the tiles move toward
      for (let pos = 0; pos < SIZE; pos++) {
        const k = reverse ? SIZE - 1 - pos : pos;
        const r = horizontal ? i : k;
        const c = horizontal ? k : i;
        out[r][c] = pos < merged.length ? merged[pos] : 0;
        if (out[r][c] !== (g[r][c] || 0)) moved = true;
      }
    }
    return { g: out, gained: gained, moved: moved };
  }

  function evalGrid(g) {
    let weight = 0;
    let empty = 0;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const v = g[r][c];
        if (!v) { empty++; continue; }
        weight += v * W_SNAKE[r][c];
      }
    }
    return weight + empty * 4000;
  }

  function demoThink() {
    if (!demoActive || introOpen() || overlayState) return;
    try {
      const g = gridFromBoard();
      let bestDir = null;
      let bestScore = -Infinity;
      const dirs = ['down', 'left', 'right', 'up'];
      for (let d = 0; d < dirs.length; d++) {
        const sim = simMove(g, dirs[d]);
        if (!sim.moved) continue;
        const s = sim.gained * 10 + evalGrid(sim.g);
        if (s > bestScore) { bestScore = s; bestDir = dirs[d]; }
      }
      if (bestDir) move(bestDir); // the real move — board, score and animations all behave normally
    } catch (err) {
      /* the demo must never break the page */
    }
  }

  // Start a fresh demo game. The demo only runs while the 'demo' screen is up.
  function demoStart() {
    if (demoActive) return;
    demoActive = true;
    newGame();
    // The attract cycle has its own instructions screen; a first-visit intro
    // modal would sit over the demo and freeze it (demoThink waits it out).
    if (introOpen()) closeIntro();
    if (!demoTimer) demoTimer = setInterval(demoThink, 620);
  }

  function demoStop() {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    if (!demoActive) return;
    demoActive = false;
  }

  function onAttractScreen(name) {
    if (name === 'demo') demoStart();
    else demoStop(); // title / scores / rules — the demo is not on screen
  }

  function startAttract() {
    if (attractLive || !window.HighScores) return;
    attractLive = true;
    HighScores.attract('2048', {
      rules: [
        'GOAL: MERGE TILES UNTIL YOU REACH 2048',
        'SAME NUMBERS COMBINE INTO THEIR SUM',
        'A NEW TILE APPEARS AFTER EVERY MOVE',
        'ARROW KEYS / WASD — OR SWIPE THE BOARD',
        'THE GAME ENDS WHEN NOTHING CAN MOVE',
      ],
      tagline: 'SLIDE. MERGE. CONQUER.',
      prompt: 'PRESS AN ARROW OR SWIPE',
      host: '.board-wrap', // attract screens draw inside the board box, not the viewport
      noTitle: true, // 2048 cycle is scores → demo only: no title, no instructions
      noRules: true,
      onScreen: onAttractScreen,
    });
    offAttract = HighScores.onFirstInput(endAttract);
  }

  function endAttract() {
    if (!attractLive) return;
    attractLive = false;
    if (offAttract) { offAttract(); offAttract = null; }
    HighScores.attractStop();
    demoStop();
    newGame(); // a fresh board for the player
  }

  startAttract();
})();
