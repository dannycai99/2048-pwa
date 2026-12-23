// Register the service worker so the game is installable and playable offline (PWA)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(function (err) {
    console.warn('SW registration failed:', err);
  });
}

// Create (or rebuild) the 2D game at the selected board size. mode_manager
// calls this when the size changes; the first call happens on the next frame.
window.createGameManager = function (size) {
  window.gameManager = new GameManager(size, KeyboardInputManager, HTMLActuator, LocalStorageManager);
  return window.gameManager;
};

// Wait till the browser is ready to render the game (avoids glitches)
window.requestAnimationFrame(function () {
  window.createGameManager(window.BoardSize ? window.BoardSize.size : 4);
});
