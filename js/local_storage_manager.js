window.fakeStorage = {
  _data: {},

  setItem: function (id, val) {
    return this._data[id] = String(val);
  },

  getItem: function (id) {
    return this._data.hasOwnProperty(id) ? this._data[id] : undefined;
  },

  removeItem: function (id) {
    return delete this._data[id];
  },

  clear: function () {
    return this._data = {};
  }
};

function LocalStorageManager(size) {
  this.size             = size || 4;
  this.bestScoreKey     = "2048.bestScore." + this.size;
  this.legacyBestKey    = "bestScore";
  this.gameStateKey     = "gameState";

  var supported = this.localStorageSupported();
  this.storage = supported ? window.localStorage : window.fakeStorage;
}

LocalStorageManager.prototype.localStorageSupported = function () {
  var testKey = "test";

  try {
    var storage = window.localStorage;
    storage.setItem(testKey, "1");
    storage.removeItem(testKey);
    return true;
  } catch (error) {
    return false;
  }
};

// Best score getters/setters, isolated per board size. The legacy
// "bestScore" key migrates into the 4x4 key on first read.
LocalStorageManager.prototype.getBestScore = function () {
  // Only a non-negative integer counts; anything else (e.g. a poisoned
  // "abc" left by a corrupted write) reads as 0 so it can never wedge
  // the comparison in actuate() or stick on screen forever.
  var value = parseInt(this.storage.getItem(this.bestScoreKey), 10);
  if (value >= 0) return value;
  if (this.size === 4) {
    var legacy = parseInt(this.storage.getItem(this.legacyBestKey), 10);
    if (legacy >= 0) {
      this.storage.setItem(this.bestScoreKey, String(legacy));
      return legacy;
    }
  }
  return 0;
};

LocalStorageManager.prototype.setBestScore = function (score) {
  this.storage.setItem(this.bestScoreKey, score);
};

// Game state getters/setters and clearing
LocalStorageManager.prototype.getGameState = function () {
  var stateJSON = this.storage.getItem(this.gameStateKey);
  if (!stateJSON) return null;
  try {
    return JSON.parse(stateJSON);
  } catch (error) {
    return null; // corrupted save: behave as if there were none
  }
};

LocalStorageManager.prototype.setGameState = function (gameState) {
  this.storage.setItem(this.gameStateKey, JSON.stringify(gameState));
};

LocalStorageManager.prototype.clearGameState = function () {
  this.storage.removeItem(this.gameStateKey);
};
