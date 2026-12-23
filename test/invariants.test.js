/* Property/invariant regression tests for the 2D logic and the 3D save
   validator. Run from the repo root:  node test/invariants.test.js
   Every case here encodes a bug that was actually found by fuzzing
   (corrupted saves crashing boot, a poisoned best score, an empty-board
   soft-lock, keepPlaying shadowing its own method, fractional lane/hearts
   slipping through the 3D save check). Keep it that way: new bugs found
   by fuzzing get a case here before they get a fix. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) throw new Error('FAIL: ' + msg);
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- load the real 2D sources into a vm sandbox ----------
const mem = new Map();
const memStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); }
};
function FakeInput() { this.handlers = {}; }
FakeInput.prototype.on = function (ev, cb) { this.handlers[ev] = cb; };
FakeInput.prototype.resetEvents = function () { this.handlers = {}; };
function FakeActuator() {}
FakeActuator.prototype.actuate = function () {};
FakeActuator.prototype.continueGame = function () {};

let seedStream = mulberry32(1);
const sandbox = {};
sandbox.window = sandbox;
sandbox.localStorage = memStorage;
sandbox.__seededRandom = () => seedStream();
vm.createContext(sandbox);
for (const f of ['tile.js', 'grid.js', 'local_storage_manager.js', 'game_manager.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), sandbox, { filename: f });
}
vm.runInContext('Math.random = __seededRandom;', sandbox);
const { GameManager, LocalStorageManager } = sandbox;
const newManager = (size) => new GameManager(size, FakeInput, FakeActuator, LocalStorageManager);

function isPow2(v) { return Number.isInteger(v) && v >= 2 && Number.isInteger(Math.log2(v)); }
function boardStats(gm) {
  let sum = 0, count = 0;
  for (let x = 0; x < gm.size; x++) for (let y = 0; y < gm.size; y++) {
    const t = gm.grid.cells[x][y];
    if (!t) continue;
    count++; sum += t.value;
    ok(isPow2(t.value), `tile value ${t.value} at ${x},${y} is a power of two >= 2`);
    ok(t.x === x && t.y === y, `tile position matches its cell (${x},${y})`);
  }
  return { sum, count };
}

// ---------- 1. seeded random games obey the core invariants ----------
for (let g = 0; g < 120; g++) {
  const size = g % 3 === 0 ? 8 : 4;
  seedStream = mulberry32(g * 2654435761 >>> 0);
  const moveRng = mulberry32((g ^ 0x9e3779b9) >>> 0);
  mem.clear();
  const gm = newManager(size);
  ok(boardStats(gm).count === 2, `game ${g}: fresh board has 2 tiles`);
  let prev = boardStats(gm);
  for (let m = 0; m < 3000 && !gm.over; m++) {
    const prevScore = gm.score;
    if (gm.won && !gm._keepPlaying) gm.keepPlaying();
    gm.move((moveRng() * 4) | 0);
    const now = boardStats(gm);
    const dSum = now.sum - prev.sum;
    ok(dSum === 0 || dSum === 2 || dSum === 4,
       `game ${g} move ${m}: merges conserve sum, only a 2/4 spawn adds (delta ${dSum})`);
    ok(gm.score >= prevScore, `game ${g} move ${m}: score never decreases`);
    ok((gm.score - prevScore) % 2 === 0, `game ${g} move ${m}: score delta is even`);
    ok(Number.isInteger(gm.score) && gm.score >= 0, `game ${g} move ${m}: score is a non-negative integer`);
    if (gm.over) ok(!gm.movesAvailable(), `game ${g}: over implies no moves available`);
    prev = now;
  }
}

// ---------- 2. corrupted saves never crash boot and never soft-lock ----------
function craftedState(size, tiles, score) {
  const cells = [];
  for (let x = 0; x < size; x++) { cells[x] = []; for (let y = 0; y < size; y++) cells[x][y] = null; }
  for (const t of tiles) cells[t.x][t.y] = { position: { x: t.x, y: t.y }, value: t.value };
  return JSON.stringify({ grid: { size, cells }, score, over: false, won: false, keepPlaying: false });
}
const corruptPayloads = [
  'not json',
  '{"grid":{"size":4}}',
  '{"grid":{"size":4,"cells":[[null]]},"score":0}',
  craftedState(4, [], 0),                                                     // empty board
  craftedState(4, [{ x: 0, y: 0, value: 3 }], 0),                            // non-pow2 tile
  craftedState(4, [{ x: 0, y: 0, value: 2 }], -50),                          // negative score
  '{"grid":{"size":4,"cells":[[null,null,null,null],[null,null,null,null],[null,null,null,null],[null,null,null,null]]},"score":"abc","over":false,"won":false,"keepPlaying":false}',
  '{"grid":{"size":4,"cells":[[null,null,null,null],[null,null,null,null],[null,null,null,null],[null,null,null,null]]},"score":10,"over":"yes","won":false,"keepPlaying":false}',
  '12345',
  'null'
];
for (const payload of corruptPayloads) {
  mem.clear();
  memStorage.setItem('gameState', payload);
  seedStream = mulberry32(42);
  let gm = null;
  try { gm = newManager(4); } catch (e) { ok(false, `corrupt save must not throw: ${payload.slice(0, 40)}... (${e.message})`); }
  ok(gm.score === 0 && boardStats(gm).count === 2,
     `corrupt save starts a fresh playable board: ${payload.slice(0, 40)}`);
}

// a *valid* save still restores exactly
mem.clear();
memStorage.setItem('gameState', craftedState(4, [{ x: 1, y: 2, value: 8 }, { x: 3, y: 0, value: 4 }], 132));
seedStream = mulberry32(3);
{
  const gm = newManager(4);
  ok(gm.score === 132 && boardStats(gm).count === 2, 'valid save restores score and tiles');
}

// ---------- 3. best score: poison-proof, legacy migration intact ----------
mem.clear();
memStorage.setItem('2048.bestScore.4', 'abc');
{
  const gm = newManager(4);
  ok(gm.storageManager.getBestScore() === 0, 'poisoned best "abc" reads as 0');
  gm.score = 500; gm.actuate();
  ok(gm.storageManager.getBestScore() === 500, 'best recovers and records new scores after poisoning');
}
mem.clear();
memStorage.setItem('bestScore', '777');
{
  const gm = newManager(4);
  ok(gm.storageManager.getBestScore() === 777, 'legacy bestScore migrates to the 4x4 key');
  ok(memStorage.getItem('2048.bestScore.4') === '777', 'migration writes the new key');
}

// ---------- 4. keepPlaying: callable repeatedly, resumes a won game ----------
function winScenario(size, pairValue, winTile) {
  mem.clear();
  memStorage.setItem('gameState', craftedState(size,
    [{ x: 0, y: 0, value: pairValue }, { x: 1, y: 0, value: pairValue }], 0));
  seedStream = mulberry32(9);
  const gm = newManager(size);
  ok(gm.winTile === winTile, `${size}x${size} win tile is ${winTile}`);
  gm.move(3); // left: merge the pair
  ok(gm.won === true, `${size}x${size}: merging two ${pairValue} wins`);
  ok(gm.isGameTerminated() === true, `${size}x${size}: won game is terminated until keep-playing`);
  const scoreAtWin = gm.score;
  gm.move(1);
  ok(gm.score === scoreAtWin, `${size}x${size}: moves are ignored while terminated`);
  gm.keepPlaying();
  gm.keepPlaying(); // used to throw: the flag shadowed the method
  ok(typeof gm.keepPlaying === 'function', 'keepPlaying remains callable after first use');
  ok(gm.isGameTerminated() === false, `${size}x${size}: keep-playing resumes the game`);
}
winScenario(4, 1024, 2048);
winScenario(8, 2048, 4096);

// ---------- 5. 3D save validator (pure function exported for Node) ----------
const track = require(path.join(__dirname, '..', 'js', 'track_game.js'));
ok(typeof track.validateTrackState === 'function', 'track_game exports validateTrackState');
const V = track.validateTrackState;
const base = { score: 100, best: 250, hearts: 2, value: 16, lane: 1, won: false, keepPlaying: false, over: false };
ok(V(base) && V(base).lane === 1 && V(base).best === 250, 'valid track state passes unchanged');
ok(V({ ...base, lane: 1.5 }) === null, 'fractional lane rejected');
ok(V({ ...base, lane: 3 }) === null, 'out-of-range lane rejected');
ok(V({ ...base, hearts: 2.5 }) === null, 'fractional hearts rejected');
ok(V({ ...base, hearts: 4 }) === null, 'hearts > 3 rejected');
ok(V({ ...base, score: -1 }) === null, 'negative score rejected');
ok(V({ ...base, score: NaN }) === null, 'NaN score rejected');
ok(V({ ...base, value: 3 }) === null, 'non-power-of-two value rejected');
ok(V({ ...base, value: 2.5 }) === null, 'fractional value rejected');
ok(V({ ...base, value: 4294967296 }) !== null, 'value 2^32 passes (no int32 wrap)');
ok(V({ ...base, best: 'abc' }).best === 100, 'poisoned best falls back to score, save survives');
ok(V({ ...base, best: -5 }).best === 100, 'negative best falls back to score');
ok(V(null) === null && V('x') === null && V(undefined) === null, 'non-objects rejected');

console.log(`invariants.test.js: all ${checks} checks passed`);
