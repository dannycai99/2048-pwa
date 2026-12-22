/* 2D/3D board-style toggle. Pure presentation: the game state is untouched,
   so switching modes mid-game keeps the board exactly as it was. The choice
   is persisted in localStorage and restored on the next load. */
(function () {
  'use strict';

  var STORAGE_KEY = '2048.boardMode';
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.mode-option'));
  if (!buttons.length) return;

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

  var saved = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    /* storage unavailable — default to 2D */
  }
  apply(saved === '3d' ? '3d' : '2d');
})();