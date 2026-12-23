var assert = require('assert');
var path = require('path');
var mod = require(path.join(__dirname, '..', 'js', 'track_game.js'));

function seq(seedStr, n) {
  var rng = mod.mulberry32(mod.seedFromString(seedStr));
  var out = [];
  for (var i = 0; i < n; i++) out.push(rng());
  return out;
}

assert.strictEqual(mod.dailySeedString(new Date(2026, 11, 23)), '2026-12-23');
assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(mod.dailySeedString(new Date(2026, 0, 5))));
assert.deepStrictEqual(seq('2026-12-23', 10), seq('2026-12-23', 10));
assert.notDeepStrictEqual(seq('2026-12-23', 10), seq('2026-12-24', 10));
assert.ok(seq('2026-12-23', 10).every(function (v) { return v >= 0 && v < 1; }));
console.log('seed.test.js OK');
