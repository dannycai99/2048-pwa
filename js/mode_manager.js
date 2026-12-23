/* 2D/3D mode toggle plus 2D board-size selection (4x4 / 8x8).
   The 2D game state is untouched by mode switches; switching size rebuilds
   the GameManager and starts a fresh board. Choices persist in localStorage. */
(function () {
  'use strict';

  var STORAGE_KEY = '2048.boardMode';
  var SIZE_KEY = '2048.boardSize';
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.mode-option'));
  var sizeButtons = Array.prototype.slice.call(document.querySelectorAll('.size-option'));
  if (!buttons.length) return;

  function readSize() {
    try {
      var saved = localStorage.getItem(SIZE_KEY);
      return saved === '8' ? 8 : 4;
    } catch (e) {
      return 4;
    }
  }

  var currentSize = readSize();

  window.BoardSize = {
    size: currentSize,
    set: function (size) {
      if (size === currentSize) return;
      currentSize = size;
      this.size = size;
      try { localStorage.setItem(SIZE_KEY, String(size)); } catch (e) {}
      refreshSizeButtons();
      if (window.createGameManager) window.createGameManager(size);
    }
  };

  function refreshSizeButtons() {
    sizeButtons.forEach(function (btn) {
      var active = parseInt(btn.getAttribute('data-size'), 10) === currentSize;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function apply(mode) {
    var is3d = mode === '3d';
    document.body.classList.toggle('mode-3d', is3d);
    buttons.forEach(function (btn) {
      var active = btn.getAttribute('data-mode') === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch (e) {
      /* private browsing / storage disabled — toggle still works for this session */
    }
    if (window.TrackGame) window.TrackGame.setEnabled(is3d);
  }

  buttons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      apply(btn.getAttribute('data-mode'));
    });
  });

  sizeButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      window.BoardSize.set(parseInt(btn.getAttribute('data-size'), 10));
    });
  });

  var saved = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    /* storage unavailable — default to 2D */
  }
  refreshSizeButtons();
  apply(saved === '3d' ? '3d' : '2d');
})();
