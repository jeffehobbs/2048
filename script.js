(() => {
  const boardEl = document.getElementById('board');
  const scoreEl = document.getElementById('score');
  const bestEl = document.getElementById('best');
  const newGameBtn = document.getElementById('new-game');
  const undoBtn = document.getElementById('undo');
  const controls = document.querySelectorAll('.controls button');

  const SIZE = 4;
  let board = [];
  let score = 0;
  let history = [];
  let newTilePos = null;

  // load best score from localStorage on start
  bestEl.textContent = localStorage.getItem('2048-best') || 0;

  function initBoard() {
    board = Array.from({length: SIZE}, () => Array(SIZE).fill(0));
    score = 0;
    history = [];
    newTilePos = null;
    addRandomTile();
    addRandomTile();
    render();
    updateScore();
  }

  function cloneBoard(b) {
    return b.map(row => row.slice());
  }

  function addRandomTile() {
    const empty = [];
    for (let r=0; r<SIZE; r++) {
      for (let c=0; c<SIZE; c++) {
        if (board[r][c] === 0) empty.push({r,c});
      }
    }
    if (!empty.length) return null;
    const {r,c} = empty[Math.floor(Math.random()*empty.length)];
    board[r][c] = Math.random() < 0.9 ? 2 : 4;
    return {r,c};
  }

  function render() {
    boardEl.innerHTML = '';
    const mergedSet = new Set((window._mergedCells || []).map(p => `${p.r},${p.c}`));
    window._mergedCells = [];
    const isNewTile = (r,c) => newTilePos && newTilePos.r === r && newTilePos.c === c;
    for (let r=0; r<SIZE; r++) {
      for (let c=0; c<SIZE; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        const v = board[r][c];
        if (v) {
          const tile = document.createElement('div');
          tile.className = 'tile';
          if (isNewTile(r,c) || mergedSet.has(`${r},${c}`)) tile.classList.add('new');
          if (mergedSet.has(`${r},${c}`)) tile.classList.add('merged');
          tile.dataset.value = v;
          tile.textContent = v;
          cell.appendChild(tile);
          setTimeout(()=> {
            tile.classList.remove('new');
            tile.classList.remove('merged');
          }, 250);
        }
        boardEl.appendChild(cell);
      }
    }
    newTilePos = null;
  }

  function updateScore() {
    scoreEl.textContent = score;
    const best = Math.max(parseInt(localStorage.getItem('2048-best')||'0',10), score);
    if (score > parseInt(localStorage.getItem('2048-best')||'0',10)) {
      localStorage.setItem('2048-best', score);
    }
    bestEl.textContent = localStorage.getItem('2048-best') || 0;
  }

  function rotateBoard(board, times=1) {
    let b = board.map(r => r.slice());
    for (let t=0; t<times%4; t++) {
      const n = Array.from({length: SIZE}, () => Array(SIZE).fill(0));
      for (let r=0; r<SIZE; r++) {
        for (let c=0; c<SIZE; c++) {
          n[c][SIZE-1-r] = b[r][c];
        }
      }
      b = n;
    }
    return b;
  }

  function moveLeft(board, mergedCells) {
    let moved = false;
    let addedScore = 0;
    for (let r=0; r<SIZE; r++) {
      const row = board[r].filter(v => v!==0);
      const newRow = [];
      for (let i=0; i<row.length; i++) {
        if (i+1 < row.length && row[i] === row[i+1]) {
          const merged = row[i]*2;
          newRow.push(merged);
          addedScore += merged;
          moved = true;
          if (mergedCells) mergedCells.push({r, c: newRow.length - 1});
          i++;
        } else {
          newRow.push(row[i]);
        }
      }
      while (newRow.length < SIZE) newRow.push(0);
      for (let c=0; c<SIZE; c++) {
        if (board[r][c] !== newRow[c]) moved = true;
        board[r][c] = newRow[c];
      }
    }
    score += addedScore;
    return moved;
  }

  function move(dir) {
    // save history
    history.push({board: cloneBoard(board), score});
    if (history.length > 20) history.shift();

    let b = board;
    let rotated = 0;
    if (dir === 'up') rotated = 1;
    else if (dir === 'right') rotated = 2;
    else if (dir === 'down') rotated = 3;

    if (rotated) {
      b = rotateBoard(board, rotated);
    }
    const mergedCells = [];
    const moved = moveLeft(b, mergedCells);
    if (rotated) {
      // rotate merged cells back counter-clockwise
      for (let i=0; i<rotated; i++) {
        mergedCells.forEach(p => {
          const nr = SIZE - 1 - p.c;
          const nc = p.r;
          p.r = nr;
          p.c = nc;
        });
      }
      board = rotateBoard(b, (4 - rotated)%4);
    } else {
      board = b;
    }
    // store merged cells for render
    window._mergedCells = mergedCells;

    if (moved) {
      newTilePos = addRandomTile();
      render();
      updateScore();
      // score pop
      document.querySelectorAll('.score-box').forEach(box => {
        box.classList.remove('updated');
        void box.offsetWidth;
        box.classList.add('updated');
      });
      checkGameState();
    } else {
      // revert history push if no move
      history.pop();
    }
  }

  function checkGameState() {
    const flat = board.flat();
    if (flat.includes(2048)) {
      // win
      setTimeout(()=> alert('You Win! Keep going?'), 10);
    }
    if (!flat.includes(0) && !canMove()) {
      setTimeout(()=> alert('Game Over!'), 10);
    }
  }

  function canMove() {
    for (let r=0; r<SIZE; r++) {
      for (let c=0; c<SIZE; c++) {
        if (board[r][c] === 0) return true;
        if (c < SIZE-1 && board[r][c] === board[r][c+1]) return true;
        if (r < SIZE-1 && board[r][c] === board[r+1][c]) return true;
      }
    }
    return false;
  }

  function undo() {
    if (!history.length) return;
    const prev = history.pop();
    board = prev.board;
    score = prev.score;
    render();
    updateScore();
  }

  // input
  window.addEventListener('keydown', e => {
    const k = e.key;
    if (['ArrowUp','w','W'].includes(k)) { e.preventDefault(); move('up'); }
    else if (['ArrowDown','s','S'].includes(k)) { e.preventDefault(); move('down'); }
    else if (['ArrowLeft','a','A'].includes(k)) { e.preventDefault(); move('left'); }
    else if (['ArrowRight','d','D'].includes(k)) { e.preventDefault(); move('right'); }
    else if (k === 'r' || k === 'R') initBoard();
  });

  controls.forEach(btn => {
    btn.addEventListener('click', () => move(btn.dataset.dir));
  });

  newGameBtn.addEventListener('click', initBoard);
  undoBtn.addEventListener('click', undo);

  // mobile swipe controls
  let touchStartX = null;
  let touchStartY = null;
  const touchThreshold = 30;
  const boardContainer = boardEl.parentElement;
  boardContainer.addEventListener('touchstart', e => {
    const t = e.touches[0];
    touchStartX = t.clientX;
    touchStartY = t.clientY;
  }, {passive:true});
  boardContainer.addEventListener('touchend', e => {
    if (touchStartX === null || touchStartY === null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    if (Math.abs(dx) < touchThreshold && Math.abs(dy) < touchThreshold) {
      touchStartX = touchStartY = null;
      return;
    }
    e.preventDefault();
    if (Math.abs(dx) > Math.abs(dy)) {
      move(dx > 0 ? 'right' : 'left');
    } else {
      move(dy > 0 ? 'down' : 'up');
    }
    touchStartX = touchStartY = null;
  }, {passive:false});

  // init
  initBoard();
})();
