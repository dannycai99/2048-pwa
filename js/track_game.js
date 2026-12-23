/* 3D track mode: a canvas-rendered perspective runner.
   The player cube sits at the bottom of a 3-lane track; numbered cubes come
   down the lanes toward the player. Swipe / arrow keys change lane.
   Same number  -> merge (value x2, score added).
   Different    -> lose a heart (3 hearts). Reach 2048 to win.
   Cube colors are the original 2048 palette; top/side faces are shaded
   variants of them. All rendering is plain 2D canvas with a pinhole
   projection, so it works everywhere without CSS 3D nesting. */
(function () {
  'use strict';

  /* ---- original 2048 palette: [face color, text color] ---- */
  var COLORS = {
    2: ['#eee4da', '#776e65'],
    4: ['#ede0c8', '#776e65'],
    8: ['#f2b179', '#f9f6f2'],
    16: ['#f59563', '#f9f6f2'],
    32: ['#f67c5f', '#f9f6f2'],
    64: ['#f65e3b', '#f9f6f2'],
    128: ['#edcf72', '#f9f6f2'],
    256: ['#edcc61', '#f9f6f2'],
    512: ['#edc850', '#f9f6f2'],
    1024: ['#edc53f', '#f9f6f2'],
    2048: ['#edc22e', '#f9f6f2']
  };
  var SUPER = ['#3c3a32', '#f9f6f2'];

  function palette(v) { return COLORS[v] || SUPER; }

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (amt >= 0) {
      r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt;
    } else {
      r *= (1 + amt); g *= (1 + amt); b *= (1 + amt);
    }
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
  }

  /* ---- seeded RNG for the daily challenge (pure, integer-only) ---- */
  function dailySeedString(date) {
    var m = date.getMonth() + 1;
    var d = date.getDate();
    return date.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
  }
  function seedFromString(str) {
    var hash = 2166136261;
    for (var i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { dailySeedString: dailySeedString, seedFromString: seedFromString, mulberry32: mulberry32, validateTrackState: validateTrackState };
  }
  if (typeof document === 'undefined') return;

  /* ---- world constants (world units) ---- */
  var LANE_W = 110;                 // lane center spacing
  var LANE_X = [-LANE_W, 0, LANE_W];
  var CUBE = 78;                    // cube edge length
  var TRACK_HALF = 190;             // track surface half-width
  var SPAWN_Z = 2600;               // spawn depth
  var HIT_Z = 170;                  // collision plane near the player
  var PLAYER_Z = 170;               // player cube depth (at the collision plane)
  var CAM_Y = 300;                  // camera height
  var CAM_Z = -430;                 // camera depth (behind the player)
  var FOCAL = 640;                  // focal length in px

  var canvas = document.getElementById('track-canvas');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  var container = canvas.parentNode;
  var msgEl = document.querySelector('.game-container .game-message');
  var scoreEl = document.querySelector('.score-container');
  var bestEl = document.querySelector('.best-container');
  var dailyBtn = document.getElementById('daily-button');
  var shareBtn = document.getElementById('share-button');
  var origHeader = null; // 2D header text, restored when leaving 3D mode

  var W = 0, H = 0, DPR = 1;

  var state = null;
  var enabled = false;
  var rafId = 0;
  var lastT = 0;

  var STORAGE_STATE = '2048.trackState';
  var STORAGE_BEST = '2048.trackBest';

  function freshState(best) {
    return {
      over: false, won: false, keepPlaying: false,
      score: 0, best: best || 0,
      hearts: 3, value: 2,
      lane: 1, playerX: LANE_X[1],
      enemies: [], spawnT: 0.8, elapsed: 0,
      shake: 0, grace: 0, effects: [],
      daily: false, dailyDate: null, rng: null
    };
  }

  function loadBest() {
    try { return parseInt(localStorage.getItem(STORAGE_BEST), 10) || 0; }
    catch (e) { return 0; }
  }
  function saveBest() {
    try { localStorage.setItem(STORAGE_BEST, String(state.best)); } catch (e) {}
  }
  var STORAGE_DAILY_BEST = '2048.dailyBest';
  function rand() { return state && state.rng ? state.rng() : Math.random(); }
  function loadDailyBest() {
    try {
      var raw = localStorage.getItem(STORAGE_DAILY_BEST);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s.date !== dailySeedString(new Date()) || typeof s.score !== 'number' ||
          typeof s.value !== 'number') return null;
      return s;
    } catch (e) { return null; }
  }
  function saveDailyBest(record) {
    try { localStorage.setItem(STORAGE_DAILY_BEST, JSON.stringify(record)); } catch (e) {}
  }
  function recordDailyBest() {
    if (!state || !state.daily || !state.dailyDate) return;
    var prev = null;
    try {
      var raw = localStorage.getItem(STORAGE_DAILY_BEST);
      if (raw) prev = JSON.parse(raw);
    } catch (e) { prev = null; }
    if (prev && prev.date === state.dailyDate &&
        (prev.score > state.score || (prev.score === state.score && prev.value >= state.value))) return;
    saveDailyBest({ date: state.dailyDate, score: state.score, value: state.value });
    refreshDailyButton();
  }
  function refreshDailyButton() {
    if (!dailyBtn) return;
    var rec = loadDailyBest();
    dailyBtn.textContent = rec ? 'Daily · Best ' + rec.score : 'Daily';
  }
  function saveState() {
    try {
      localStorage.setItem(STORAGE_STATE, JSON.stringify({
        score: state.score, best: state.best, hearts: state.hearts,
        value: state.value, lane: state.lane, won: state.won,
        keepPlaying: state.keepPlaying, over: state.over
      }));
    } catch (e) {}
    updateHeader();
  }

  /* Mirror the track score into the header's score boxes while 3D mode is
     active, so the DOM (and assistive tech) always shows the live game.
     captureHeader()/restoreHeader() stash the 2D header text around the
     3D session so switching back leaves the original board's scores. */
  function updateHeader() {
    if (!enabled || !state || !scoreEl || !bestEl) return;
    scoreEl.textContent = String(state.score);
    bestEl.textContent = String(state.best);
  }
  function captureHeader() {
    if (origHeader || !scoreEl || !bestEl) return;
    origHeader = { score: scoreEl.textContent, best: bestEl.textContent };
  }
  function restoreHeader() {
    if (origHeader && scoreEl && bestEl) {
      scoreEl.textContent = origHeader.score;
      bestEl.textContent = origHeader.best;
    }
    origHeader = null;
  }
  /* Pure validation of a saved track state (exported for Node tests).
     score/hearts/lane must be integers in range and value a power of two
     (checked by repeated doubling -- the old bitwise test wrapped at
     int32 and waved fractional values through). A damaged "best" alone
     does not kill the save: it falls back to the score. Returns a
     normalized copy, or null when the save is unrestorable. */
  function validateTrackState(s) {
    function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }
    function isPow2(v) {
      if (typeof v !== 'number' || v < 2 || !isFinite(v)) return false;
      var p = 2;
      while (p < v) p *= 2;
      return p === v;
    }
    if (!s || typeof s !== 'object') return null;
    if (!isInt(s.score) || s.score < 0) return null;
    if (!isInt(s.hearts) || s.hearts < 0 || s.hearts > 3) return null;
    if (!isInt(s.lane) || s.lane < 0 || s.lane > 2) return null;
    if (!isPow2(s.value)) return null;
    return {
      score: s.score,
      best: (isInt(s.best) && s.best >= 0) ? s.best : s.score,
      hearts: s.hearts, value: s.value, lane: s.lane,
      won: !!s.won, keepPlaying: !!s.keepPlaying, over: !!s.over
    };
  }
  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_STATE);
      if (!raw) return null;
      return validateTrackState(JSON.parse(raw));
    } catch (e) { return null; }
  }

  function resize() {
    var r = container.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    DPR = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  /* Pinhole projection: world (x right, y up, z depth) -> screen px. */
  function project(x, y, z) {
    var dz = Math.max(40, z - CAM_Z);
    var s = FOCAL / dz;
    return { x: W / 2 + x * s, y: H * 0.30 + (CAM_Y - y) * s, s: s };
  }

  function quad(a, b, c, d, fill) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  /* One extruded cube: ground shadow, visible side face, top face, front
     face with the number. Colors come from the original 2048 palette. */
  function drawCube(x, z, value, glow) {
    var h = CUBE / 2;
    var p = {
      ftl: project(x - h, CUBE, z - h), ftr: project(x + h, CUBE, z - h),
      fbl: project(x - h, 0, z - h),    fbr: project(x + h, 0, z - h),
      btl: project(x - h, CUBE, z + h), btr: project(x + h, CUBE, z + h),
      bbl: project(x - h, 0, z + h),    bbr: project(x + h, 0, z + h)
    };
    var col = palette(value);
    var front = col[0], top = shade(col[0], 0.25), side = shade(col[0], -0.30);

    // soft ground shadow
    var g = project(x, 0, z);
    ctx.beginPath();
    ctx.ellipse(g.x, g.y, h * 1.25 * g.s, h * 0.5 * g.s, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(120, 80, 100, 0.25)';
    ctx.fill();

    if (glow) {
      ctx.shadowColor = 'rgba(237, 194, 46, 0.9)';
      ctx.shadowBlur = 24;
    }

    // the side face turned toward the camera axis (camera x = 0)
    if (x > h + 1) quad(p.ftl, p.fbl, p.bbl, p.btl, side);
    else if (x < -h - 1) quad(p.ftr, p.fbr, p.bbr, p.btr, side);

    // top face
    quad(p.ftl, p.ftr, p.btr, p.btl, top);

    // front face
    quad(p.ftl, p.ftr, p.fbr, p.fbl, front);
    ctx.shadowBlur = 0;

    // light bevel along the top edge of the front face
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = Math.max(1, 2 * p.ftr.s);
    ctx.beginPath();
    ctx.moveTo(p.ftl.x, p.ftl.y);
    ctx.lineTo(p.ftr.x, p.ftr.y);
    ctx.stroke();

    // number, screen-aligned on the front face
    var fh = Math.abs(p.ftr.y - p.fbl.y);
    var size = Math.max(9, fh * 0.46);
    if (value >= 1000) size *= 0.7;
    ctx.font = 'bold ' + size.toFixed(1) + 'px "Clear Sans", "Helvetica Neue", Arial, sans-serif';
    ctx.fillStyle = col[1];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(value), (p.ftl.x + p.ftr.x) / 2, (p.ftl.y + p.fbl.y) / 2);
  }
  /* ---- scene rendering ---- */

  function drawScene() {
    // sky / backdrop
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#fef8ef');
    sky.addColorStop(0.55, '#fdeef2');
    sky.addColorStop(1, '#f7cede');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (state.shake > 0.1) {
      ctx.translate((Math.random() - 0.5) * state.shake,
                    (Math.random() - 0.5) * state.shake);
    }

    drawTrack();
    drawCubes();
    drawEffects();

    ctx.restore();
    drawHUD();
  }

  function drawTrack() {
    // track surface (pink)
    var nL = project(-TRACK_HALF - 70, 0, -220);
    var nR = project(TRACK_HALF + 70, 0, -220);
    var fR = project(TRACK_HALF + 70, 0, SPAWN_Z + 400);
    var fL = project(-TRACK_HALF - 70, 0, SPAWN_Z + 400);
    var grad = ctx.createLinearGradient(0, nL.y, 0, fL.y);
    grad.addColorStop(0, '#f2a5c4');
    grad.addColorStop(1, '#f8c6da');
    quad(nL, nR, fR, fL, grad);

    // lane divider dashes
    ctx.lineCap = 'round';
    var dividers = [-LANE_W / 2, LANE_W / 2];
    for (var d = 0; d < 2; d++) {
      var x = dividers[d];
      for (var z = -100; z < SPAWN_Z; z += 170) {
        var a = project(x, 2, z);
        var b = project(x, 2, z + 90);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = Math.max(1.5, 7 * a.s);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // white dashed merge line across the track at the collision plane
    for (var mx = -TRACK_HALF + 14; mx < TRACK_HALF - 14; mx += 60) {
      var a2 = project(mx, 2, HIT_Z);
      var b2 = project(mx + 34, 2, HIT_Z);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.lineWidth = Math.max(2, 9 * a2.s);
      ctx.beginPath();
      ctx.moveTo(a2.x, a2.y);
      ctx.lineTo(b2.x, b2.y);
      ctx.stroke();
    }

    // edge rails
    drawRail(-TRACK_HALF - 34);
    drawRail(TRACK_HALF + 34);

    // candy decorations floating over the rails
    var candyColors = ['#ff8fb3', '#ffffff', '#ffb547', '#8ed08b'];
    for (var i = 0; i < 8; i++) {
      var cz = 260 + i * 320;
      var cx = (i % 2 === 0 ? -1 : 1) * (TRACK_HALF + 34);
      var bob = Math.sin(state.elapsed * 2 + i) * 6;
      var p = project(cx, 34 + bob, cz);
      var r = 16 * p.s;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = candyColors[i % 4];
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x - r * 0.3, p.y - r * 0.3, r * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.fill();
    }
  }

  function drawRail(x) {
    var near = -220, far = SPAWN_Z + 400, hw = 16, hh = 26;
    var inner = x > 0 ? -hw : hw; // the face turned toward the camera axis
    // top face
    quad(project(x - hw, hh, near), project(x + hw, hh, near),
         project(x + hw, hh, far), project(x - hw, hh, far), '#e88ab0');
    // inner face
    quad(project(x + inner, hh, near), project(x + inner, hh, far),
         project(x + inner, 0, far), project(x + inner, 0, near), '#d76f9b');
  }

  function drawCubes() {
    var items = state.enemies.slice();
    items.push({ z: PLAYER_Z, x: state.playerX, value: state.value, player: true });
    items.sort(function (a, b) { return b.z - a.z; }); // farthest first
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      drawCube(it.x, it.z, it.value, !!it.player);
    }
  }

  function addEffect(kind, x, y, text) {
    state.effects.push({ kind: kind, x: x, y: y, text: text, t: 0 });
  }

  function drawEffects() {
    for (var i = 0; i < state.effects.length; i++) {
      var e = state.effects[i];
      var k = Math.min(1, e.t / 0.7);
      if (e.kind === 'merge') {
        ctx.beginPath();
        ctx.arc(e.x, e.y, 20 + 90 * k, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(237, 194, 46, ' + (1 - k).toFixed(3) + ')';
        ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.stroke();
        ctx.font = 'bold ' + (26 + 8 * k).toFixed(0) + 'px "Clear Sans", Arial, sans-serif';
        ctx.fillStyle = 'rgba(119, 110, 101, ' + (1 - k).toFixed(3) + ')';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(e.text, e.x, e.y - 40 - 50 * k);
      } else {
        ctx.fillStyle = 'rgba(246, 94, 59, ' + (0.35 * (1 - k)).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
      }
    }
  }

  function drawHeart(cx, cy, r, filled) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + r);
    ctx.bezierCurveTo(cx + r * 1.4, cy + r * 0.1, cx + r * 0.8, cy - r, cx, cy - r * 0.35);
    ctx.bezierCurveTo(cx - r * 0.8, cy - r, cx - r * 1.4, cy + r * 0.1, cx, cy + r);
    ctx.closePath();
    if (filled) {
      ctx.fillStyle = '#f65e3b';
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(119, 110, 101, 0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawHUD() {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 11px "Clear Sans", Arial, sans-serif';
    ctx.fillStyle = '#a39489';
    ctx.fillText('SCORE', 14, 22);
    ctx.fillText('BEST', 14, 46);
    ctx.fillText('VALUE', 14, 70);
    ctx.font = 'bold 18px "Clear Sans", Arial, sans-serif';
    ctx.fillStyle = '#776e65';
    ctx.fillText(String(state.score), 62, 23);
    ctx.fillText(String(state.best), 62, 47);
    ctx.fillText(String(state.value), 62, 71);
    if (state.daily && state.dailyDate) {
      ctx.font = 'bold 11px "Clear Sans", Arial, sans-serif';
      ctx.fillStyle = '#a39489';
      ctx.fillText('DAILY ' + state.dailyDate, 14, 94);
    }

    for (var i = 0; i < 3; i++) {
      drawHeart(W - 26 - i * 30, 26, 12, i < state.hearts);
    }
  }
  /* ---- game logic ---- */

  function spawnEnemy() {
    var lane = (rand() * 3) | 0;
    var level = Math.log2(Math.max(2, state.value)); // 1..11
    // Early game is forgiving; higher values get fewer exact matches and
    // more near-misses (player/2 or player*2), so progress is earned.
    var matchP = Math.max(0.45, 0.65 - (level - 1) * 0.02);
    var r = rand();
    var value;
    if (r < matchP) {
      value = state.value;
    } else if (r < matchP + 0.25) {
      value = state.value >= 4 ? state.value / 2 : 2; // near-miss below
    } else if (r < matchP + 0.45) {
      value = state.value * 2; // challenge above the player
    } else {
      var pool = [2, 4, 8, 16, 32, 64, 128];
      value = pool[(rand() * pool.length) | 0];
    }
    state.enemies.push({ lane: lane, x: LANE_X[lane], z: SPAWN_Z, value: value, done: false });
  }

  function resolveCollision(e) {
    if (e.value === state.value) {
      state.value *= 2;
      state.score += state.value;
      if (state.score > state.best) {
        state.best = state.score;
        saveBest();
      }
      var p = project(state.playerX, CUBE, HIT_Z);
      addEffect('merge', p.x, p.y, '+' + state.value);
      if (state.value >= 2048 && !state.won) {
        state.won = true;
        showMessage(true);
      }
    } else if (state.grace <= 0) {
      state.hearts -= 1;
      state.grace = 0.6;
      state.shake = 14;
      addEffect('hit', 0, 0, '');
      if (state.hearts <= 0) {
        state.over = true;
        recordDailyBest();
        showMessage(false);
      }
    }
    saveState();
  }

  function update(dt) {
    state.elapsed += dt;
    state.grace = Math.max(0, state.grace - dt);
    state.shake = Math.max(0, state.shake - dt * 30);

    // smooth lane movement
    var targetX = LANE_X[state.lane];
    state.playerX += (targetX - state.playerX) * Math.min(1, dt * 14);

    // effects always tick so flashes finish even after game over
    for (var j = state.effects.length - 1; j >= 0; j--) {
      state.effects[j].t += dt;
      if (state.effects[j].t > 0.7) state.effects.splice(j, 1);
    }

    var active = !state.over && !(state.won && !state.keepPlaying);
    if (!active) return;

    var speed = Math.min(1350, 460 + state.elapsed * 5 + state.score * 0.02);
    var interval = Math.max(0.7, 1.6 - state.elapsed * 0.008);

    state.spawnT -= dt;
    if (state.spawnT <= 0) {
      spawnEnemy();
      state.spawnT = interval;
    }

    for (var i = state.enemies.length - 1; i >= 0; i--) {
      var e = state.enemies[i];
      e.z -= speed * dt;
      // Hit only when the player cube actually overlaps the incoming cube,
      // not merely when the target lane matches during a lane transition.
      if (!e.done && Math.abs(state.playerX - e.x) <= CUBE * 0.65 && e.z <= HIT_Z) {
        e.done = true;
        resolveCollision(e);
        state.enemies.splice(i, 1);
        continue;
      }
      if (e.z < -260) state.enemies.splice(i, 1);
    }
  }

  function loop(t) {
    rafId = window.requestAnimationFrame(loop);
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
    lastT = t;
    if (!state) return;
    update(dt);
    drawScene();
  }

  /* ---- win / lose overlay (reuses the original .game-message markup) ---- */

  function showMessage(won) {
    if (!msgEl) return;
    msgEl.classList.remove('game-won');
    msgEl.classList.remove('game-over');
    msgEl.classList.add(won ? 'game-won' : 'game-over');
    msgEl.getElementsByTagName('p')[0].textContent = won ? 'You win!' : 'Game over!';
    msgEl.style.display = 'flex';
    msgEl.style.flexDirection = 'column';
    msgEl.style.alignItems = 'center';
    msgEl.style.justifyContent = 'center';
    var p = msgEl.getElementsByTagName('p')[0];
    p.style.marginTop = '0';
    var lower = msgEl.querySelector('.lower');
    if (lower) lower.style.marginTop = '16px';
    refreshShareButton();
  }

  function refreshShareButton() {
    if (!shareBtn) return;
    var show = !!(enabled && state && state.daily && state.over && loadDailyBest());
    shareBtn.style.display = show ? 'inline-block' : 'none';
  }
  function shareResult() {
    var rec = loadDailyBest();
    if (!rec) return;
    var text = '2048 3D Daily ' + rec.date + ' · Score ' + rec.score +
      ' · Max tile ' + rec.value + ' · ' + window.location.href;
    if (navigator.share && navigator.canShare && navigator.canShare({ text: text })) {
      navigator.share({ title: '2048 3D Daily', text: text }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        if (shareBtn) {
          shareBtn.textContent = 'Copied!';
          setTimeout(function () { if (shareBtn) shareBtn.textContent = 'Share result'; }, 2000);
        }
      }).catch(function () { window.prompt('Copy your result:', text); });
      return;
    }
    window.prompt('Copy your result:', text);
  }

  function clearMessage() {
    if (!msgEl) return;
    msgEl.classList.remove('game-won');
    msgEl.classList.remove('game-over');
    msgEl.style.display = '';
    msgEl.style.flexDirection = '';
    msgEl.style.alignItems = '';
    msgEl.style.justifyContent = '';
    var p = msgEl.getElementsByTagName('p')[0];
    p.style.marginTop = '';
    var lower = msgEl.querySelector('.lower');
    if (lower) lower.style.marginTop = '';
    refreshShareButton();
  }

  /* ---- lifecycle ---- */

  function start() {
    var saved = loadState();
    if (saved) {
      state = freshState(loadBest());
      state.score = saved.score;
      state.best = Math.max(saved.best || 0, saved.score);
      state.hearts = saved.hearts;
      state.value = saved.value;
      state.lane = saved.lane;
      state.playerX = LANE_X[state.lane];
      state.won = !!saved.won;
      state.keepPlaying = !!saved.keepPlaying;
      state.over = !!saved.over;
    } else {
      state = freshState(loadBest());
    }
    resize();
    lastT = 0;
    if (rafId) window.cancelAnimationFrame(rafId);
    rafId = window.requestAnimationFrame(loop);
    if (state.over) showMessage(false);
    else if (state.won && !state.keepPlaying) showMessage(true);
    else clearMessage();
    refreshDailyButton();
  }

  function stop() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (state) saveState();
    clearMessage();
  }

  function restart(keepDaily) {
    var best = state ? state.best : loadBest();
    var prevDailyDate = state && state.daily ? state.dailyDate : null;
    state = freshState(best);
    if (keepDaily && prevDailyDate) {
      state.daily = true;
      state.dailyDate = prevDailyDate;
      state.rng = mulberry32(seedFromString(prevDailyDate));
    }
    saveState();
    clearMessage();
    resize();
  }

  function startDaily() {
    var date = dailySeedString(new Date());
    var best = state ? state.best : loadBest();
    state = freshState(best);
    state.daily = true;
    state.dailyDate = date;
    state.rng = mulberry32(seedFromString(date));
    saveState();
    clearMessage();
    resize();
    refreshDailyButton();
  }

  function keepPlaying() {
    if (!state || !state.won) return;
    state.keepPlaying = true;
    clearMessage();
    saveState();
  }

  function laneChange(dir) {
    if (!state || state.over || (state.won && !state.keepPlaying)) return;
    var next = state.lane + dir;
    if (next < 0 || next > 2) return;
    state.lane = next;
    saveState();
  }

  /* ---- input: intercept only while 3D mode is active. Capture-phase
     listeners on document run before the original game's bubble-phase
     handlers, and stopPropagation keeps those handlers from double-firing. ---- */

  document.addEventListener('keydown', function (e) {
    if (!enabled || !state) return;
    var w = e.which;
    if (w === 37 || w === 65) {          // Left / A
      e.preventDefault(); e.stopPropagation(); laneChange(-1);
    } else if (w === 39 || w === 68) {   // Right / D
      e.preventDefault(); e.stopPropagation(); laneChange(1);
    } else if (w === 38 || w === 40 || w === 87 || w === 83 ||
               w === 75 || w === 74) {   // Up / Down / W / S / Vim — swallowed:
      e.preventDefault(); e.stopPropagation(); // the track has no vertical move,
    } else if (w === 82) {               // and the hidden 2D board must not run
      e.preventDefault(); e.stopPropagation(); restart(!!(state && state.daily));
    }
  }, true);

  function isControl(t) {
    return t && t.closest && t.closest('a, button');
  }

  var touchX = null, touchY = null, touchOnGame = false;

  document.addEventListener('touchstart', function (e) {
    if (!enabled) return;
    if (isControl(e.target)) return; // let buttons behave normally
    if (e.touches.length > 1) return;
    touchX = e.touches[0].clientX;
    touchY = e.touches[0].clientY;
    touchOnGame = container.contains(e.target);
    if (touchOnGame) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, { capture: true, passive: false });

  document.addEventListener('touchmove', function (e) {
    if (!enabled || !touchOnGame) return;
    e.preventDefault();
    e.stopPropagation();
  }, { capture: true, passive: false });

  document.addEventListener('touchend', function (e) {
    if (!enabled) return;
    if (isControl(e.target)) {
      // block the original game's touchend bindings; click still fires
      e.stopPropagation();
      touchOnGame = false;
      touchX = null;
      return;
    }
    if (!touchOnGame || touchX === null) return;
    var dx = e.changedTouches[0].clientX - touchX;
    var dy = e.changedTouches[0].clientY - touchY;
    touchX = null; touchY = null; touchOnGame = false;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 10) {
      e.preventDefault();
      e.stopPropagation();
      if (Math.abs(dx) >= Math.abs(dy)) laneChange(dx > 0 ? 1 : -1);
    }
  }, { capture: true, passive: false });

  document.addEventListener('click', function (e) {
    if (!enabled) return;
    var t = e.target && e.target.closest ? e.target.closest('a, button') : null;
    if (!t) return;
    if (t.id === 'share-button') {
      e.preventDefault();
      e.stopPropagation();
      shareResult();
    } else if (t.id === 'daily-button') {
      e.preventDefault();
      e.stopPropagation();
      startDaily();
    } else if (t.classList.contains('restart-button')) {
      e.preventDefault();
      e.stopPropagation();
      restart(false);
    } else if (t.classList.contains('retry-button')) {
      e.preventDefault();
      e.stopPropagation();
      restart(!!(state && state.daily));
    } else if (t.classList.contains('keep-playing-button')) {
      e.preventDefault();
      e.stopPropagation();
      keepPlaying();
    }
  }, true);

  window.addEventListener('resize', function () { if (enabled) resize(); });
  window.addEventListener('orientationchange', function () { if (enabled) resize(); });

  /* ---- public API (used by mode_manager.js) ---- */

  window.TrackGame = {
    setEnabled: function (on) {
      on = !!on;
      if (on === enabled) return;
      enabled = on;
      if (enabled) start();
      else {
        stop();
        restoreHeader();
      }
      if (enabled) {
        /* Sync header + overlay two frames out. The 2D game creates itself
           inside one rAF and writes its header in a second one, so one frame
           is not enough on a cold load: this callback must run after the 2D
           actuate() to capture the real 2D scores (not the page defaults),
           and to re-assert the track overlay when the 2D game was terminated
           (its actuate would otherwise re-show its own message over the
           canvas). */
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(function () {
            if (!enabled) return;
            captureHeader();
            updateHeader();
            if (state && state.over) showMessage(false);
            else if (state && state.won && !state.keepPlaying) showMessage(true);
            else clearMessage();
          });
        });
      }
    },
    restart: restart,
    keepPlaying: keepPlaying,
    isActive: function () { return enabled; },
    _state: function () { return state; },
    _spawn: function (lane, value, z) {
      if (!state) return;
      state.enemies.push({ lane: lane, x: LANE_X[lane], z: z, value: value, done: false });
    }
  };
})();