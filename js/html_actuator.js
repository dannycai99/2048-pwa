function HTMLActuator() {
  this.gameContainer    = document.querySelector(".game-container");
  this.gridContainer    = document.querySelector(".grid-container");
  this.tileContainer    = document.querySelector(".tile-container");
  this.scoreContainer   = document.querySelector(".score-container");
  this.bestContainer    = document.querySelector(".best-container");
  this.messageContainer = document.querySelector(".game-message");

  this.score = 0;
  this.size = 4;
  this.gap = 15;
  this.pitch = 0;

  var self = this;
  window.addEventListener('resize', function () {
    if (document.body.classList.contains('mode-3d')) return;
    self.relayout();
  });
}

HTMLActuator.prototype.computeMetrics = function (size) {
  var style = window.getComputedStyle(this.gameContainer);
  this.gap = window.innerWidth <= 520 ? 10 : 15;
  // Board inset: the container padding on desktop. On mobile the CSS sets
  // padding: 0 and uses --gap as the inset instead, so fall back to the
  // gap when padding is 0. Without this the grid layer sat at 0,0 while
  // the tile layer sat at gap,gap -- every tile shifted by one gap.
  var padL = parseFloat(style.paddingLeft) || 0;
  var padR = parseFloat(style.paddingRight) || 0;
  var padT = parseFloat(style.paddingTop) || 0;
  var padB = parseFloat(style.paddingBottom) || 0;
  if (!padL) padL = this.gap;
  if (!padR) padR = this.gap;
  if (!padT) padT = this.gap;
  if (!padB) padB = this.gap;
  var innerWidth = this.gameContainer.clientWidth - padL - padR;
  this.pitch = Math.max(1, (innerWidth - this.gap * (size - 1)) / size);
  this.pad = { left: padL, top: padT, right: padR, bottom: padB };
};

HTMLActuator.prototype.layoutGrid = function (size) {
  // Both layers must share the exact same origin, or tiles drift off the
  // background cells (tile positions are transforms from this origin).
  this.gridContainer.style.top = this.pad.top + 'px';
  this.gridContainer.style.left = this.pad.left + 'px';
  this.gridContainer.style.right = this.pad.right + 'px';
  this.gridContainer.style.bottom = this.pad.bottom + 'px';
  this.tileContainer.style.top = this.pad.top + 'px';
  this.tileContainer.style.left = this.pad.left + 'px';
  this.tileContainer.style.right = this.pad.right + 'px';
  this.tileContainer.style.bottom = this.pad.bottom + 'px';
  this.clearContainer(this.gridContainer);
  for (var y = 0; y < size; y++) {
    var row = document.createElement('div');
    row.className = 'grid-row';
    row.style.marginBottom = y < size - 1 ? this.gap + 'px' : '0px';
    for (var x = 0; x < size; x++) {
      var cell = document.createElement('div');
      cell.className = 'grid-cell';
      cell.style.width = this.pitch + 'px';
      cell.style.height = this.pitch + 'px';
      cell.style.marginRight = x < size - 1 ? this.gap + 'px' : '0px';
      row.appendChild(cell);
    }
    this.gridContainer.appendChild(row);
  }
};

HTMLActuator.prototype.placeTile = function (wrapper, pos) {
  wrapper.style.width = this.pitch + 'px';
  wrapper.style.height = this.pitch + 'px';
  wrapper.style.transform =
    'translate(' + (pos.x * (this.pitch + this.gap)) + 'px, ' +
    (pos.y * (this.pitch + this.gap)) + 'px)';
  var inner = wrapper.firstChild;
  if (inner) {
    var value = parseInt(wrapper.getAttribute('data-value'), 10) || 0;
    inner.style.fontSize = Math.max(10, this.pitch * (value >= 1000 ? 0.42 : 0.5)) + 'px';
    inner.style.lineHeight = this.pitch + 'px';
  }
};

HTMLActuator.prototype.relayout = function () {
  if (!this.pitch) return;
  this.computeMetrics(this.size);
  this.layoutGrid(this.size);
  var tiles = this.tileContainer.children;
  for (var i = 0; i < tiles.length; i++) {
    var w = tiles[i];
    this.placeTile(w, { x: parseInt(w.getAttribute('data-x'), 10) || 0,
                        y: parseInt(w.getAttribute('data-y'), 10) || 0 });
  }
};

HTMLActuator.prototype.actuate = function (grid, metadata) {
  var self = this;
  this.size = grid.size;

  window.requestAnimationFrame(function () {
    self.computeMetrics(grid.size);
    self.layoutGrid(grid.size);
    self.clearContainer(self.tileContainer);

    grid.cells.forEach(function (column) {
      column.forEach(function (cell) {
        if (cell) {
          self.addTile(cell);
        }
      });
    });

    self.updateScore(metadata.score);
    self.updateBestScore(metadata.bestScore);

    if (metadata.terminated) {
      if (metadata.over) {
        self.message(false); // You lose
      } else if (metadata.won) {
        self.message(true); // You win!
      }
    }
  });
};

// Continues the game (both restart and keep playing)
HTMLActuator.prototype.continueGame = function () {
  this.clearMessage();
};

HTMLActuator.prototype.clearContainer = function (container) {
  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }
};

HTMLActuator.prototype.addTile = function (tile) {
  var self = this;

  var wrapper   = document.createElement("div");
  var inner     = document.createElement("div");
  var position  = tile.previousPosition || { x: tile.x, y: tile.y };

  var classes = ["tile", "tile-" + tile.value];

  if (tile.value > 2048) classes.push("tile-super");

  this.applyClasses(wrapper, classes);
  wrapper.setAttribute('data-x', position.x);
  wrapper.setAttribute('data-y', position.y);
  wrapper.setAttribute('data-value', tile.value);
  this.placeTile(wrapper, position);

  inner.classList.add("tile-inner");
  inner.textContent = tile.value;

  if (tile.previousPosition) {
    // Make sure that the tile gets rendered in the previous position first
    window.requestAnimationFrame(function () {
      wrapper.setAttribute('data-x', tile.x);
      wrapper.setAttribute('data-y', tile.y);
      self.placeTile(wrapper, { x: tile.x, y: tile.y });
    });
  } else if (tile.mergedFrom) {
    classes.push("tile-merged");
    this.applyClasses(wrapper, classes);

    // Render the tiles that merged
    tile.mergedFrom.forEach(function (merged) {
      self.addTile(merged);
    });
  } else {
    classes.push("tile-new");
    this.applyClasses(wrapper, classes);
  }

  // Add the inner part of the tile to the wrapper
  wrapper.appendChild(inner);
  this.placeTile(wrapper, position); // now inner exists; set its font size

  // Put the tile on the board
  this.tileContainer.appendChild(wrapper);
};

HTMLActuator.prototype.applyClasses = function (element, classes) {
  element.setAttribute("class", classes.join(" "));
};

HTMLActuator.prototype.updateScore = function (score) {
  this.clearContainer(this.scoreContainer);

  var difference = score - this.score;
  this.score = score;

  this.scoreContainer.textContent = this.score;

  if (difference > 0) {
    var addition = document.createElement("div");
    addition.classList.add("score-addition");
    addition.textContent = "+" + difference;

    this.scoreContainer.appendChild(addition);
  }
};

HTMLActuator.prototype.updateBestScore = function (bestScore) {
  this.bestContainer.textContent = bestScore;
};

HTMLActuator.prototype.message = function (won) {
  var type    = won ? "game-won" : "game-over";
  var message = won ? "You win!" : "Game over!";

  this.messageContainer.classList.add(type);
  this.messageContainer.getElementsByTagName("p")[0].textContent = message;
};

HTMLActuator.prototype.clearMessage = function () {
  // IE only takes one value to remove at a time.
  this.messageContainer.classList.remove("game-won");
  this.messageContainer.classList.remove("game-over");
};
