/**
 * Monsoon Abacus
 * Phase 4: Terrace-Sluice Abacus Design
 */

"use strict";

/* ==========================================================================
   Configuration & Constants
   ========================================================================== */

const GAME_CONFIG = Object.freeze({
  title: "Monsoon Abacus",
  // Consistent virtual coordinate system (16:9 aspect ratio)
  logicalWidth: 1280,
  logicalHeight: 720,
  maxDeltaTime: 0.05, // Clamp dt to 50ms to prevent simulation spikes
  loadingDurationMs: 600,
  raindropCount: 72,
  water: {
    safeThreshold: 60,
    warningThreshold: 75,
    overflowThreshold: 100,
    baseFillRate: 1.4,       // passive pressure / sec during gameplay
    unbalancedRate: 0.65,    // extra pressure / sec per unbalanced column
    actionSpike: 4,          // pressure added on an action when columns are unbalanced
  },
  colors: {
    skyTop: "#1f3c4a",
    skyMid: "#39616e",
    skyBottom: "#6d8f8e",
    horizon: "#233c2e",
    rain: "rgba(215, 238, 244, 0.24)",
    panelBg: "rgba(11, 24, 31, 0.84)",
    panelBorder: "rgba(110, 198, 217, 0.32)",
    accentRain: "#6ec6d9",
    accentBrass: "#d4a853",
    textPrimary: "#e8f1f2",
    textMuted: "#8fa9b3",
    buttonBg: "rgba(20, 44, 54, 0.9)",
    buttonHover: "rgba(38, 76, 92, 0.95)",
  },
});

const SCREENS = Object.freeze({
  LOADING: "loading",
  MAIN_MENU: "main_menu",
  LEVEL_SELECT: "level_select",
  INSTRUCTIONS: "instructions",
  GAMEPLAY: "gameplay",
  PAUSE: "pause",
  VICTORY: "victory",
  GAME_OVER: "game_over",
});

const SCREEN_LABELS = Object.freeze({
  [SCREENS.LOADING]: "Loading",
  [SCREENS.MAIN_MENU]: "Main Menu",
  [SCREENS.LEVEL_SELECT]: "Level Selection",
  [SCREENS.INSTRUCTIONS]: "Instructions",
  [SCREENS.GAMEPLAY]: "Gameplay",
  [SCREENS.PAUSE]: "Pause",
  [SCREENS.VICTORY]: "Victory",
  [SCREENS.GAME_OVER]: "Game Over",
});

/* ==========================================================================
   Screen State Manager
   ========================================================================== */

class ScreenManager {
  constructor(initialScreen = SCREENS.LOADING) {
    this.current = initialScreen;
    this.previous = null;
    this.listeners = new Set();
  }

  getScreen() {
    return this.current;
  }

  is(screen) {
    return this.current === screen;
  }

  /**
   * Transition to a new screen state.
   * @param {string} nextScreen - One of SCREENS values
   */
  setScreen(nextScreen) {
    if (!Object.values(SCREENS).includes(nextScreen)) {
      console.warn(`Monsoon Abacus: Unknown screen state "${nextScreen}"`);
      return;
    }
    if (this.current === nextScreen) return;

    this.previous = this.current;
    this.current = nextScreen;
    this.listeners.forEach((cb) => cb(nextScreen, this.previous));
  }

  onChange(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }
}

/* ==========================================================================
   Procedural Web Audio Sound System (Zero External Assets)
   ========================================================================== */

class SoundManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.rainSource = null;
    this.volume = 0.45;
    this.isMuted = false;
    this.isUnlocked = false;
    this.lastWarningTime = 0;
  }

  unlock() {
    if (this.isUnlocked) {
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.isUnlocked = true;
      this.startRainAmbience();
    } catch (_) {
      // Audio unavailable
    }
  }

  setVolume(val) {
    this.volume = Math.min(1, Math.max(0, val));
    if (this.masterGain && !this.isMuted) {
      this.masterGain.gain.value = this.volume;
    }
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.masterGain) {
      this.masterGain.gain.value = this.isMuted ? 0 : this.volume;
    }
    return this.isMuted;
  }

  startRainAmbience() {
    if (!this.ctx || this.rainSource) return;
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.12;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 650;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.22;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start();
    this.rainSource = noise;
  }

  playTone(freq, duration, type = "sine", volume = 0.18, slideTo = null) {
    if (!this.isUnlocked || this.isMuted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playBeadSlide() {
    this.playTone(320, 0.07, "triangle", 0.16, 180);
  }

  playTargetComplete() {
    this.playTone(523.25, 0.18, "sine", 0.18);
    setTimeout(() => this.playTone(659.25, 0.22, "sine", 0.16), 80);
  }

  playGravityRotate() {
    this.playTone(220, 0.32, "sine", 0.2, 110);
  }

  playWarning() {
    const now = performance.now();
    // Rate-limit warning sound so it never spams during continuous frames
    if (now - this.lastWarningTime < 2200) return;
    this.lastWarningTime = now;
    this.playTone(440, 0.14, "square", 0.06, 390);
  }

  playOverflow() {
    this.playTone(150, 0.55, "sawtooth", 0.14, 65);
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      setTimeout(() => this.playTone(n, 0.26, "sine", 0.18), i * 95);
    });
  }

  playFailure() {
    const notes = [329.63, 277.18, 220.0];
    notes.forEach((n, i) => {
      setTimeout(() => this.playTone(n, 0.28, "triangle", 0.16), i * 120);
    });
  }
}

/* ==========================================================================
   Bead Class (Individual Counter)
   ========================================================================== */

class Bead {
  /**
   * @param {Object} options
   */
  constructor({ id, columnIndex, rowIndex, value, x, y, radiusX, radiusY, fillColor, rimColor, isHeaven = false }) {
    this.id = id;
    this.columnIndex = columnIndex;
    this.rowIndex = rowIndex;
    this.value = value;
    this.isHeaven = isHeaven;

    // Independent position stored per bead
    this.x = x;
    this.y = y;
    this.targetY = y;
    this.minY = y - 24;
    this.maxY = y + 24;
    this.radiusX = radiusX;
    this.radiusY = radiusY;

    // Visual appearance & interaction state
    this.fillColor = fillColor;
    this.rimColor = rimColor;
    this.isSelected = false;
    this.isHovered = false;
    this.isDragging = false;
    this.feedbackColor = null;
    this.feedbackTimer = 0;
  }

  setTrackBounds(minY, maxY) {
    this.minY = Math.min(minY, maxY);
    this.maxY = Math.max(minY, maxY);
    this.y = Math.min(this.maxY, Math.max(this.minY, this.y));
    this.targetY = Math.min(this.maxY, Math.max(this.minY, this.targetY));
  }

  setTargetY(nextY) {
    const clamped = Math.min(this.maxY, Math.max(this.minY, nextY));
    const wasClamped = Math.abs(clamped - nextY) > 0.5;
    this.targetY = clamped;
    return !wasClamped;
  }

  flashFeedback(isValid) {
    this.feedbackColor = isValid ? "rgba(110, 224, 160, 0.9)" : "rgba(235, 110, 95, 0.95)";
    this.feedbackTimer = 0.25;
  }

  update(dt) {
    // Smooth exponential ease toward targetY when not directly dragged
    if (!this.isDragging) {
      const diff = this.targetY - this.y;
      if (Math.abs(diff) > 0.25) {
        this.y += diff * Math.min(1, dt * 16);
      } else {
        this.y = this.targetY;
      }
    }

    if (this.feedbackTimer > 0) {
      this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
      if (this.feedbackTimer === 0) {
        this.feedbackColor = null;
      }
    }
  }

  containsPoint(px, py) {
    const dx = (px - this.x) / this.radiusX;
    const dy = (py - this.y) / this.radiusY;
    return dx * dx + dy * dy <= 1.08;
  }

  draw(ctx) {
    ctx.save();

    // Selection, hover, or movement feedback halo
    if (this.feedbackColor || this.isSelected || this.isHovered) {
      ctx.beginPath();
      ctx.ellipse(this.x, this.y, this.radiusX + 5, this.radiusY + 5, 0, 0, Math.PI * 2);
      ctx.strokeStyle =
        this.feedbackColor ||
        (this.isSelected ? "#ffe082" : "rgba(110, 198, 217, 0.85)");
      ctx.lineWidth = this.isSelected || this.feedbackColor ? 3.5 : 2.25;
      ctx.stroke();
    }

    // Soft drop shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
    ctx.beginPath();
    ctx.ellipse(this.x, this.y + 4, this.radiusX, this.radiusY * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bead body with dimensional gradient
    const grad = ctx.createRadialGradient(
      this.x - this.radiusX * 0.3,
      this.y - this.radiusY * 0.35,
      2,
      this.x,
      this.y,
      this.radiusX * 1.15
    );
    grad.addColorStop(0, this.rimColor);
    grad.addColorStop(0.55, this.fillColor);
    grad.addColorStop(1, "#1e1a16");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(this.x, this.y, this.radiusX, this.radiusY, 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer contour
    ctx.strokeStyle = this.isSelected ? "#ffe082" : "rgba(255, 255, 255, 0.2)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Specular highlight
    ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
    ctx.beginPath();
    ctx.ellipse(this.x - this.radiusX * 0.28, this.y - this.radiusY * 0.32, this.radiusX * 0.32, this.radiusY * 0.22, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Clear numerical value label
    ctx.fillStyle = "#f9fbfc";
    ctx.font = `700 ${Math.round(this.radiusY * 0.9)}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(this.value), this.x, this.y + 1);

    ctx.restore();
  }
}

/* ==========================================================================
   Abacus Class (Terrace-Sluice Board)
   ========================================================================== */

class Abacus {
  /**
   * @param {number} logicalWidth
   * @param {number} logicalHeight
   * @param {Object} options
   */
  constructor(logicalWidth, logicalHeight, options = {}) {
    this.columns = options.columns || 5;
    this.earthRows = options.earthRows || 4;
    this.heavenRows = options.heavenRows || 1;
    this.columnTargets = options.targets || [6, 8, 4, 9, 5];
    this.columnTotals = new Array(this.columns).fill(0);

    // Layout metrics (computed responsively from canvas size)
    this.x = 0;
    this.y = 0;
    this.width = 0;
    this.height = 0;
    this.dividerY = 0;

    // Independent Bead instances
    this.beads = [];
    this.selectedBead = null;

    this.resize(logicalWidth, logicalHeight);
  }

  resize(logicalWidth, logicalHeight) {
    // Responsive sizing with comfortable margins
    this.width = Math.min(820, logicalWidth * 0.68);
    this.height = Math.min(410, logicalHeight * 0.58);
    this.x = (logicalWidth - this.width) / 2;
    this.y = (logicalHeight - this.height) / 2 + 24;
    this.dividerY = this.y + this.height * 0.3;

    this.buildBeads();
  }

  getColumnX(colIndex) {
    const innerPad = 68;
    const usableW = this.width - innerPad * 2;
    const step = this.columns > 1 ? usableW / (this.columns - 1) : 0;
    return this.x + innerPad + colIndex * step;
  }

  buildBeads() {
    const selectedId = this.selectedBead ? this.selectedBead.id : null;
    this.beads = [];

    const beadPalettes = [
      { fill: "#c96f43", rim: "#e89c72" }, // Terracotta
      { fill: "#3e8b7d", rim: "#72bfb0" }, // Celadon jade
      { fill: "#c4943a", rim: "#e8c474" }, // Brass amber
      { fill: "#4b7da8", rim: "#82b4de" }, // Monsoon blue
      { fill: "#8c5b6e", rim: "#c48fa3" }, // Plum wood
    ];

    const beadRx = Math.min(34, (this.width / this.columns) * 0.24);
    const beadRy = 18;
    const earthValues = [1, 1, 1, 1];

    for (let col = 0; col < this.columns; col++) {
      const cx = this.getColumnX(col);
      const palette = beadPalettes[col % beadPalettes.length];

      // Upper "Heaven" bead (value 5)
      const heavenMinY = this.y + 30;
      const heavenMaxY = this.dividerY - 29;
      const heavenY = heavenMinY + 2;
      const heavenBead = new Bead({
        id: `c${col}_h0`,
        columnIndex: col,
        rowIndex: 0,
        value: 5,
        x: cx,
        y: heavenY,
        radiusX: beadRx,
        radiusY: beadRy,
        fillColor: "#b8872f",
        rimColor: "#ebd086",
        isHeaven: true,
      });
      heavenBead.setTrackBounds(heavenMinY, heavenMaxY);
      if (heavenBead.id === selectedId) {
        heavenBead.isSelected = true;
        this.selectedBead = heavenBead;
      }
      this.beads.push(heavenBead);

      // Lower "Earth" beads (value 1 each)
      const earthTop = this.dividerY + 42;
      const earthBottom = this.y + this.height - 42;
      const spacing = this.earthRows > 1 ? (earthBottom - earthTop) / (this.earthRows - 1) : 0;

      for (let row = 0; row < this.earthRows; row++) {
        const by = earthTop + row * spacing;
        const bead = new Bead({
          id: `c${col}_e${row}`,
          columnIndex: col,
          rowIndex: row + 1,
          value: earthValues[row % earthValues.length],
          x: cx,
          y: by,
          radiusX: beadRx,
          radiusY: beadRy,
          fillColor: palette.fill,
          rimColor: palette.rim,
          isHeaven: false,
        });
        bead.setTrackBounds(this.dividerY + 30, this.y + this.height - 34);
        if (bead.id === selectedId) {
          bead.isSelected = true;
          this.selectedBead = bead;
        }
        this.beads.push(bead);
      }
    }
    this.recalculateColumnTotals();
  }

  /**
   * Calculate the authoritative sum for a single column using targetY
   * so mid-animation positions never cause inaccurate totals.
   */
  calculateColumnSum(colIndex) {
    let sum = 0;
    for (const bead of this.beads) {
      if (bead.columnIndex !== colIndex) continue;
      const mid = (bead.minY + bead.maxY) / 2;
      const isActive = bead.isHeaven ? bead.targetY >= mid : bead.targetY <= mid;
      if (isActive) {
        sum += bead.value;
      }
    }
    return sum;
  }

  recalculateColumnTotals() {
    for (let col = 0; col < this.columns; col++) {
      this.columnTotals[col] = this.calculateColumnSum(col);
    }
  }

  getColumnStatus(colIndex) {
    const sum = this.columnTotals[colIndex];
    const target = this.columnTargets[colIndex];
    if (sum === target) return "balanced";
    if (sum > target) return "over";
    return "incomplete";
  }

  getBalancedCount() {
    let count = 0;
    for (let col = 0; col < this.columns; col++) {
      if (this.getColumnStatus(col) === "balanced") count += 1;
    }
    return count;
  }

  /**
   * Independent dual-lane status for Level 2+ split-lane boards.
   * Lane A (index 0): columns 0..1
   * Lane B (index 1): columns 2..4
   */
  getLaneStatus(laneIndex) {
    const startCol = laneIndex === 0 ? 0 : 2;
    const endCol = laneIndex === 0 ? 1 : this.columns - 1;
    let sum = 0;
    let target = 0;
    let allColsBalanced = true;

    for (let col = startCol; col <= endCol; col++) {
      sum += this.columnTotals[col];
      target += this.columnTargets[col];
      if (this.getColumnStatus(col) !== "balanced") {
        allColsBalanced = false;
      }
    }
    return { sum, target, isBalanced: allColsBalanced };
  }

  areBothLanesBalanced() {
    return this.getLaneStatus(0).isBalanced && this.getLaneStatus(1).isBalanced;
  }

  areAllColumnsBalanced() {
    if (this.isSplitLane) {
      return this.areBothLanesBalanced();
    }
    return this.getBalancedCount() === this.columns;
  }

  /**
   * Apply the current gravity direction to all beads along their assigned
   * rails while enforcing non-overlapping collision spacing and track bounds.
   */
  applyGravity(direction) {
    const minSpacing = 18 * 2 + 2; // bead.radiusY * 2 + 2

    for (let col = 0; col < this.columns; col++) {
      for (const isHeaven of [true, false]) {
        const deck = this.beads
          .filter((b) => b.columnIndex === col && b.isHeaven === isHeaven)
          .sort((a, b) => a.targetY - b.targetY);

        if (deck.length === 0) continue;

        const minY = deck[0].minY;
        const maxY = deck[0].maxY;

        if (direction === "down") {
          // Pack beads toward the bottom of their deck
          for (let i = deck.length - 1; i >= 0; i--) {
            const target = i === deck.length - 1
              ? maxY
              : Math.min(maxY, deck[i + 1].targetY - minSpacing);
            deck[i].setTargetY(target);
            deck[i].flashFeedback(true);
          }
        } else if (direction === "up") {
          // Pack beads toward the top of their deck
          for (let i = 0; i < deck.length; i++) {
            const target = i === 0
              ? minY
              : Math.max(minY, deck[i - 1].targetY + minSpacing);
            deck[i].setTargetY(target);
            deck[i].flashFeedback(true);
          }
        } else {
          // Lateral gravity ("left" / "right"): gently settle toward deck midpoint
          const mid = (minY + maxY) / 2;
          const totalSpan = (deck.length - 1) * minSpacing;
          const startY = Math.max(minY, mid - totalSpan / 2);
          for (let i = 0; i < deck.length; i++) {
            deck[i].setTargetY(startY + i * minSpacing);
          }
        }
      }
    }

    this.recalculateColumnTotals();
  }

  update(dt) {
    for (const bead of this.beads) {
      bead.update(dt);
    }
  }

  selectBead(bead) {
    for (const b of this.beads) {
      b.isSelected = b === bead;
    }
    this.selectedBead = bead || null;
  }

  /**
   * Resolve bead-to-bead collisions and track boundaries inside a single
   * column/deck (O(k) where k is the number of beads in that deck).
   * Works consistently under any gravity direction because it checks actual
   * ordered track coordinates.
   */
  resolveColumnPosition(movingBead, desiredY) {
    let minAllowed = movingBead.minY;
    let maxAllowed = movingBead.maxY;
    const minSpacing = movingBead.radiusY * 2 + 2;

    for (const other of this.beads) {
      if (
        other === movingBead ||
        other.columnIndex !== movingBead.columnIndex ||
        other.isHeaven !== movingBead.isHeaven
      ) {
        continue;
      }

      if (other.targetY < movingBead.targetY) {
        minAllowed = Math.max(minAllowed, other.targetY + minSpacing);
      } else {
        maxAllowed = Math.min(maxAllowed, other.targetY - minSpacing);
      }
    }

    const clampedY = Math.min(maxAllowed, Math.max(minAllowed, desiredY));
    const blocked = Math.abs(clampedY - desiredY) > 0.5;
    return { y: clampedY, blocked };
  }

  moveSelectedBead(deltaY) {
    if (!this.selectedBead) {
      if (this.beads.length > 0) this.selectBead(this.beads[0]);
      return false;
    }
    const bead = this.selectedBead;
    // Guard against simultaneous mouse drag + keyboard movement
    if (bead.isDragging) return false;

    const { y: resolvedY, blocked } = this.resolveColumnPosition(
      bead,
      bead.targetY + deltaY
    );
    const moved = Math.abs(resolvedY - bead.targetY) > 0.5;
    bead.setTargetY(resolvedY);
    bead.flashFeedback(!blocked && moved);

    if (moved) {
      this.recalculateColumnTotals();
    }
    return moved;
  }

  cycleSelectedBead(step) {
    if (this.beads.length === 0) return;
    if (this.selectedBead && this.selectedBead.isDragging) return;
    if (!this.selectedBead) {
      this.selectBead(this.beads[0]);
      return;
    }
    const idx = this.beads.indexOf(this.selectedBead);
    const nextIdx = (idx + step + this.beads.length) % this.beads.length;
    this.selectBead(this.beads[nextIdx]);
  }

  handlePointerMove(px, py) {
    if (this.selectedBead && this.selectedBead.isDragging) {
      const bead = this.selectedBead;
      const { y: resolvedY, blocked } = this.resolveColumnPosition(bead, py);
      bead.setTargetY(resolvedY);
      bead.y = bead.targetY;
      if (blocked) {
        bead.flashFeedback(false);
      }
      this.recalculateColumnTotals();
      return true;
    }

    let anyHovered = false;
    for (const bead of this.beads) {
      const hit = bead.containsPoint(px, py);
      bead.isHovered = hit;
      if (hit) anyHovered = true;
    }
    return anyHovered;
  }

  handlePointerDown(px, py) {
    let hitBead = null;
    for (const bead of this.beads) {
      if (bead.containsPoint(px, py)) {
        hitBead = bead;
        break;
      }
    }

    if (hitBead) {
      this.selectBead(hitBead);
      hitBead.isDragging = true;
      hitBead.flashFeedback(true);
      return hitBead;
    }

    return null;
  }

  handlePointerUp() {
    if (this.selectedBead && this.selectedBead.isDragging) {
      const bead = this.selectedBead;
      bead.isDragging = false;
      this.recalculateColumnTotals();
      bead.flashFeedback(true);
      return bead;
    }
    return null;
  }

  draw(ctx) {
    const { x, y, width, height, dividerY } = this;

    ctx.save();

    // Soft ambient shadow behind board
    ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
    this.roundRect(ctx, x + 8, y + 12, width, height, 18);
    ctx.fill();

    // Inner recessed backboard (semi-opaque dark teak for crisp contrast over paddy scene)
    const boardGrad = ctx.createLinearGradient(x, y, x, y + height);
    boardGrad.addColorStop(0, "rgba(25, 38, 43, 0.92)");
    boardGrad.addColorStop(1, "rgba(15, 24, 29, 0.95)");
    ctx.fillStyle = boardGrad;
    this.roundRect(ctx, x, y, width, height, 16);
    ctx.fill();

    // Subtle horizontal bead track grooves
    ctx.strokeStyle = "rgba(110, 198, 217, 0.08)";
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 4; i++) {
      const trackY = dividerY + 18 + ((height - (dividerY - y) - 42) / 5) * i;
      ctx.beginPath();
      ctx.moveTo(x + 26, trackY);
      ctx.lineTo(x + width - 26, trackY);
      ctx.stroke();
    }

    // Subtle split-lane divider for Level 2+ complex sluice boards
    if (this.isSplitLane) {
      const splitX = (this.getColumnX(1) + this.getColumnX(2)) / 2;
      ctx.fillStyle = "rgba(110, 198, 217, 0.14)";
      ctx.fillRect(splitX - 6, y + 10, 12, height - 20);
      ctx.strokeStyle = "rgba(110, 198, 217, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(splitX, y + 10);
      ctx.lineTo(splitX, y + height - 10);
      ctx.stroke();

      // Independent lane headers with live dual-target progress
      const laneA = this.getLaneStatus(0);
      const laneB = this.getLaneStatus(1);
      const laneACenter = (this.getColumnX(0) + this.getColumnX(1)) / 2;
      const laneBCenter = (this.getColumnX(2) + this.getColumnX(4)) / 2;

      if (laneA.isBalanced) {
        ctx.fillStyle = "rgba(110, 224, 160, 0.08)";
        ctx.fillRect(x + 10, y + 10, splitX - (x + 14), height - 20);
      }
      if (laneB.isBalanced) {
        ctx.fillStyle = "rgba(110, 224, 160, 0.08)";
        ctx.fillRect(splitX + 4, y + 10, x + width - 10 - (splitX + 4), height - 20);
      }

      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = laneA.isBalanced ? "#6ee0a0" : "rgba(110, 198, 217, 0.92)";
      ctx.fillText(
        laneA.isBalanced
          ? `LANE A ✓ ${laneA.sum}/${laneA.target}`
          : `LANE A ${laneA.sum}/${laneA.target}`,
        laneACenter,
        y - 60
      );
      ctx.fillStyle = laneB.isBalanced ? "#6ee0a0" : "rgba(110, 198, 217, 0.92)";
      ctx.fillText(
        laneB.isBalanced
          ? `LANE B ✓ ${laneB.sum}/${laneB.target}`
          : `LANE B ${laneB.sum}/${laneB.target}`,
        laneBCenter,
        y - 60
      );
    }

    // Vertical brass-and-wood column rods + target indicators & status highlights
    for (let col = 0; col < this.columns; col++) {
      const cx = this.getColumnX(col);
      const status = this.getColumnStatus(col);
      const sum = this.columnTotals[col];
      const target = this.columnTargets[col];

      const statusColor =
        status === "balanced"
          ? "#6ee0a0"
          : status === "over"
          ? "#eb6e5f"
          : "#f2d68a";
      const badgeBorder =
        status === "balanced"
          ? "rgba(110, 224, 160, 0.9)"
          : status === "over"
          ? "rgba(235, 110, 95, 0.9)"
          : "rgba(212, 168, 83, 0.72)";

      // Subtle vertical column status tint behind the rod
      if (status === "balanced" || status === "over") {
        ctx.fillStyle =
          status === "balanced"
            ? "rgba(110, 224, 160, 0.1)"
            : "rgba(235, 110, 95, 0.1)";
        ctx.fillRect(cx - 28, y + 12, 56, height - 24);
      }

      // Column target badge above the frame
      const badgeW = 62;
      const badgeH = 30;
      const badgeX = cx - badgeW / 2;
      const badgeY = y - 42;
      ctx.fillStyle = "rgba(16, 36, 44, 0.94)";
      ctx.strokeStyle = badgeBorder;
      ctx.lineWidth = status === "balanced" ? 2.5 : 1.75;
      this.roundRect(ctx, badgeX, badgeY, badgeW, badgeH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = statusColor;
      ctx.font = '700 15px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`T:${target}`, cx, badgeY + badgeH / 2 + 1);

      // Vertical rod track
      const rodGrad = ctx.createLinearGradient(cx - 4, 0, cx + 4, 0);
      rodGrad.addColorStop(0, "#4a3822");
      rodGrad.addColorStop(0.5, status === "balanced" ? "#7ee0a8" : "#b99457");
      rodGrad.addColorStop(1, "#3b2c1a");
      ctx.fillStyle = rodGrad;
      ctx.fillRect(cx - 4, y + 14, 8, height - 28);

      // Current column sum / target readout below the frame
      ctx.fillStyle = statusColor;
      ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`${sum}/${target}`, cx, y + height + 18);
    }

    // Horizontal wooden divider rail (separating Heaven and Earth decks)
    const railGrad = ctx.createLinearGradient(0, dividerY - 9, 0, dividerY + 9);
    railGrad.addColorStop(0, "#8f653c");
    railGrad.addColorStop(0.5, "#694626");
    railGrad.addColorStop(1, "#3d2815");
    ctx.fillStyle = railGrad;
    ctx.fillRect(x + 12, dividerY - 9, width - 24, 18);

    // Subtle brass rivets along the horizontal rail
    ctx.fillStyle = "#d4a853";
    for (let col = 0; col < this.columns; col++) {
      const cx = this.getColumnX(col);
      ctx.beginPath();
      ctx.arc(cx, dividerY, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer wooden frame rails
    ctx.strokeStyle = "#7a5330";
    ctx.lineWidth = 14;
    this.roundRect(ctx, x, y, width, height, 16);
    ctx.stroke();

    ctx.strokeStyle = "rgba(212, 168, 83, 0.55)";
    ctx.lineWidth = 2;
    this.roundRect(ctx, x - 6, y - 6, width + 12, height + 12, 20);
    ctx.stroke();

    // Draw all individual beads
    for (const bead of this.beads) {
      bead.draw(ctx);
    }

    // Selected bead readout beneath the board
    if (this.selectedBead) {
      ctx.fillStyle = "rgba(255, 224, 130, 0.9)";
      ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = "center";
      ctx.fillText(
        `Selected: ${this.selectedBead.id} (col ${this.selectedBead.columnIndex + 1}, value ${this.selectedBead.value})`,
        x + width / 2,
        y + height + 40
      );
    }

    ctx.restore();
  }

  roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}

/* ==========================================================================
   Centralized Game State & Level Data
   ========================================================================== */

const TUTORIAL_STEPS = Object.freeze([
  {
    id: "welcome",
    title: "Terrace-Sluice Abacus",
    text: "Match each column sum to the gold target badge (T:value) above the rod.",
    highlightBeadId: null,
  },
  {
    id: "select",
    title: "Select a Bead",
    text: "Click the highlighted 5-bead in Column 1 (or press Arrow keys / Tab).",
    highlightBeadId: "c0_h0",
  },
  {
    id: "slide",
    title: "Slide Toward the Rail",
    text: "Drag the 5-bead down toward the center wooden rail (or press Down / S).",
    highlightBeadId: "c0_h0",
  },
  {
    id: "balance",
    title: "Balance Column 1",
    text: "Now slide a 1-bead up to hit 6/6. Green means balanced!",
    highlightBeadId: "c0_e0",
  },
]);
const GRAVITY_DIRECTIONS = Object.freeze(["down", "left", "up", "right"]);
const GRAVITY_SYMBOLS = Object.freeze({
  down: "↓",
  left: "←",
  up: "↑",
  right: "→",
});

const LEVEL_PRESETS = Object.freeze({
  1: { name: "Calm Hillside Sluices", targets: [6, 5, 4, 3, 5], ledgerCountdown: 12, ledgerTimeSeconds: 120, waterFillMultiplier: 0.6, gravityDirection: "down", gravityRotationEnabled: false, gravityActionsPerRotation: 5, totalObjectives: 5 },
  2: { name: "Monsoon Gravity Shift", targets: [7, 8, 9, 6, 8], ledgerCountdown: 9, ledgerTimeSeconds: 75, waterFillMultiplier: 1.1, gravityDirection: "down", gravityRotationEnabled: true, gravityActionsPerRotation: 5, totalObjectives: 5 },
  3: { name: "Upper Ridge Channels", targets: [5, 9, 7, 8, 6], ledgerCountdown: 8, ledgerTimeSeconds: 70, waterFillMultiplier: 1.15, gravityDirection: "up", gravityRotationEnabled: true, gravityActionsPerRotation: 5, totalObjectives: 5 },
  4: { name: "Floodgate Surge", targets: [8, 6, 9, 7, 5], ledgerCountdown: 8, ledgerTimeSeconds: 65, waterFillMultiplier: 1.25, gravityDirection: "up", gravityRotationEnabled: true, gravityActionsPerRotation: 5, totalObjectives: 5 },
  5: { name: "Terrace Cascade", targets: [9, 7, 8, 6, 9], ledgerCountdown: 7, ledgerTimeSeconds: 60, waterFillMultiplier: 1.35, gravityDirection: "down", gravityRotationEnabled: true, gravityActionsPerRotation: 5, totalObjectives: 5 },
  6: { name: "Cloudburst Ledger", targets: [8, 9, 7, 9, 8], ledgerCountdown: 6, ledgerTimeSeconds: 50, waterFillMultiplier: 1.5, gravityDirection: "up", gravityRotationEnabled: true, gravityActionsPerRotation: 5, totalObjectives: 5 },
});

class GameState {
  constructor() {
    this.isRunning = false;
    this.loadingProgress = 0;

    // Level & progression
    this.selectedLevel = 1;
    this.levelsUnlocked = Object.keys(LEVEL_PRESETS).length;
    this.score = 0;
    this.combo = 0;
    this.completedObjectives = 0;
    this.totalObjectives = 5;

    // Actions & ledger countdown timer
    this.playerActions = 0;
    this.ledgerCountdown = 10;
    this.ledgerTimeMax = 90;
    this.ledgerTimeRemaining = 90;
    this.isLedgerLocked = false;

    // Physics / environment state
    this.gravityDirection = "down"; // "down" | "left" | "up" | "right"
    this.gravityRotationEnabled = false;
    this.gravityActionsPerRotation = 5;
    this.gravityActionCounter = 0;
    this.gravityFlashTimer = 0;
    this.waterPressure = 0; // 0..100
    this.isOverflowing = false;

    // Abacus snapshot (single source of truth for bead state)
    this.targetColumnSums = [6, 8, 4, 9, 5];
    this.beadStates = [];

    // Status flags
    this.isVictory = false;
    this.isFailure = false;
    this.isPaused = false;
  }

  /**
   * Clamp a numeric value within [min, max].
   */
  static clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  /**
   * Initialize state for a specific level and sync with the abacus board.
   * @param {number} levelNumber
   * @param {Abacus|null} abacus
   */
  initLevel(levelNumber, abacus = null) {
    const safeLevel = GameState.clamp(
      Math.floor(levelNumber),
      1,
      this.levelsUnlocked
    );
    const preset = LEVEL_PRESETS[safeLevel] || LEVEL_PRESETS[1];

    this.selectedLevel = safeLevel;
    this.score = 0;
    this.combo = 0;
    this.completedObjectives = 0;
    this.totalObjectives = preset.totalObjectives;
    this.playerActions = 0;
    this.ledgerCountdown = preset.ledgerCountdown;
    this.ledgerTimeMax = preset.ledgerTimeSeconds;
    this.ledgerTimeRemaining = preset.ledgerTimeSeconds;
    this.isLedgerLocked = false;
    this.gravityDirection = preset.gravityDirection;
    this.gravityRotationEnabled = Boolean(preset.gravityRotationEnabled);
    this.gravityActionsPerRotation = preset.gravityActionsPerRotation || 5;
    this.gravityActionCounter = 0;
    this.gravityFlashTimer = 0;
    this.waterPressure = 0;
    this.isOverflowing = false;
    this.targetColumnSums = [...preset.targets];

    // Clear outcome flags consistently
    this.isVictory = false;
    this.isFailure = false;
    this.isPaused = false;

    if (abacus) {
      abacus.columnTargets = [...this.targetColumnSums];
      abacus.columnTotals = new Array(abacus.columns).fill(0);
      abacus.selectedBead = null;
      abacus.buildBeads();
      this.syncBeadsFromAbacus(abacus);
    }

    this.log("Level initialized", {
      level: this.selectedLevel,
      targets: this.targetColumnSums,
      gravity: this.gravityDirection,
      ledgerCountdown: this.ledgerCountdown,
    });
  }

  /**
   * Reset the current level cleanly.
   * @param {Abacus|null} abacus
   */
  resetLevel(abacus = null) {
    this.log("Resetting level", { level: this.selectedLevel });
    this.initLevel(this.selectedLevel, abacus);
  }

  /**
   * Mirror bead positions and values from the Abacus instance into GameState.
   * @param {Abacus} abacus
   */
  syncBeadsFromAbacus(abacus) {
    if (!abacus || !Array.isArray(abacus.beads)) return;
    this.beadStates = abacus.beads.map((b) => ({
      id: b.id,
      columnIndex: b.columnIndex,
      rowIndex: b.rowIndex,
      value: b.value,
      x: Math.round(b.x),
      y: Math.round(b.y),
      isHeaven: b.isHeaven,
    }));
  }

  setPaused(paused) {
    this.isPaused = Boolean(paused);
    this.log("Pause state changed", { isPaused: this.isPaused });
  }

  setWaterPressure(pressure) {
    this.waterPressure = GameState.clamp(pressure, 0, GAME_CONFIG.water.overflowThreshold);
    this.isOverflowing = this.waterPressure >= GAME_CONFIG.water.overflowThreshold;
  }

  addWaterPressure(amount) {
    const prev = this.waterPressure;
    this.setWaterPressure(prev + amount);
    if (prev < GAME_CONFIG.water.warningThreshold && this.waterPressure >= GAME_CONFIG.water.warningThreshold) {
      this.log("Water pressure warning", { waterPressure: Math.round(this.waterPressure) });
    }
    if (this.isOverflowing) {
      this.log("Irrigation channel overflow!", { level: this.selectedLevel });
    }
  }

  rotateGravityClockwise() {
    const idx = GRAVITY_DIRECTIONS.indexOf(this.gravityDirection);
    const nextIdx = (idx + 1) % GRAVITY_DIRECTIONS.length;
    this.gravityDirection = GRAVITY_DIRECTIONS[nextIdx];
    this.gravityFlashTimer = 0.6;
    this.log("Gravity rotated clockwise", {
      direction: this.gravityDirection,
      symbol: GRAVITY_SYMBOLS[this.gravityDirection],
    });
  }

  recordAction() {
    if (this.isVictory || this.isFailure || this.isPaused || this.isLedgerLocked) return;
    this.playerActions += 1;
    this.ledgerCountdown = Math.max(0, this.ledgerCountdown - 1);

    if (this.gravityRotationEnabled) {
      this.gravityActionCounter += 1;
      if (this.gravityActionCounter >= this.gravityActionsPerRotation) {
        this.gravityActionCounter = 0;
        this.rotateGravityClockwise();
      }
    }

    this.log("Action recorded", {
      playerActions: this.playerActions,
      ledgerCountdown: this.ledgerCountdown,
      gravityDirection: this.gravityDirection,
      gravityCounter: `${this.gravityActionCounter}/${this.gravityActionsPerRotation}`,
    });
  }

  lockLedger() {
    if (this.isLedgerLocked) return;
    this.isLedgerLocked = true;
    this.ledgerTimeRemaining = 0;
    this.log("Ledger locked", { level: this.selectedLevel });
  }

  markVictory() {
    if (this.isFailure) return;
    this.isVictory = true;
    this.isFailure = false;
    this.isPaused = false;
    this.log("Victory reached", { level: this.selectedLevel, score: this.score });
  }

  markFailure() {
    if (this.isVictory) return;
    this.isFailure = true;
    this.isVictory = false;
    this.isPaused = false;
    this.log("Failure reached", { level: this.selectedLevel, waterPressure: this.waterPressure });
  }

  log(event, detail = {}) {
    console.log(`[GameState] ${event}:`, detail);
  }
}

/* ==========================================================================
   Game Class
   ========================================================================== */

class Game {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");

    // Logical (virtual) coordinate dimensions
    this.logicalWidth = GAME_CONFIG.logicalWidth;
    this.logicalHeight = GAME_CONFIG.logicalHeight;

    // Display dimensions (in CSS pixels) and scale
    this.displayWidth = this.logicalWidth;
    this.displayHeight = this.logicalHeight;
    this.scale = 1;
    this.dpr = 1;

    // Loop timing
    this.rafId = null;
    this.lastTimestamp = 0;
    this.elapsedTime = 0;
    this.fps = 0;
    this.frameCount = 0;
    this.fpsTimer = 0;

    // ----------------------------------------------------------------------
    // Screen & Centralized Game State
    // ----------------------------------------------------------------------
    this.audio = new SoundManager();
    this.screens = new ScreenManager(SCREENS.LOADING);
    this.state = new GameState();

    // Sync GameState flags & audio cues whenever the active screen changes
    this.screens.onChange((nextScreen) => {
      this.state.setPaused(nextScreen === SCREENS.PAUSE);
      if (nextScreen === SCREENS.VICTORY) {
        this.state.markVictory();
        // Unlock next level upon victory
        if (this.state.selectedLevel >= this.state.levelsUnlocked && this.state.selectedLevel < 6) {
          this.state.levelsUnlocked = this.state.selectedLevel + 1;
        }
        this.audio.playVictory();
      } else if (nextScreen === SCREENS.GAME_OVER) {
        this.state.markFailure();
        if (this.state.isOverflowing) {
          this.audio.playOverflow();
        } else {
          this.audio.playFailure();
        }
      } else if (nextScreen === SCREENS.GAMEPLAY && (this.state.isVictory || this.state.isFailure)) {
        this.state.resetLevel(this.abacus);
      }
    });

    // Level 1 guided tutorial state
    this.tutorialStep = 0;
    this.tutorialComplete = false;

    // Background ambience & hillside paddy environment data
    this.raindrops = this.createRaindrops();
    this.clouds = this.createClouds();
    this.riceTufts = this.createRiceTufts();
    this.waterRipples = this.createWaterRipples();
    this.rocks = this.createRocks();
    this.particles = [];
    this.waterFlowOffset = 0;

    // Interactive UI buttons rebuilt per active screen (in logical coords)
    this.buttons = [];

    // Main terrace-sluice abacus board
    this.abacus = new Abacus(this.logicalWidth, this.logicalHeight, {
      targets: this.state.targetColumnSums,
    });
    this.state.syncBeadsFromAbacus(this.abacus);

    // ----------------------------------------------------------------------
    // Input State (in logical coordinates)
    // ----------------------------------------------------------------------
    this.input = {
      pointerX: -1,
      pointerY: -1,
      isPointerDown: false,
      keysPressed: new Set(),
    };

    // Bind handlers
    this.handleResize = this.handleResize.bind(this);
    this.handlePointerMove = this.handlePointerMove.bind(this);
    this.handlePointerDown = this.handlePointerDown.bind(this);
    this.handlePointerUp = this.handlePointerUp.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.loop = this.loop.bind(this);
  }

  /* ------------------------------------------------------------------------
     Initialization & Lifecycle
     ------------------------------------------------------------------------ */

  init() {
    this.handleResize();
    this.bindEvents();
    this.startLoadingSequence();
    this.startLoop();
  }

  bindEvents() {
    window.addEventListener("resize", this.handleResize);
    this.canvas.addEventListener("pointermove", this.handlePointerMove);
    this.canvas.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
  }

  destroy() {
    this.stopLoop();
    window.removeEventListener("resize", this.handleResize);
    this.canvas.removeEventListener("pointermove", this.handlePointerMove);
    this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
  }

  /**
   * Resize the canvas while preserving the exact logical aspect ratio
   * and preventing distortion on desktop and laptop screens.
   */
  handleResize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;

    const availableW = Math.max(1, parent.clientWidth);
    const availableH = Math.max(1, parent.clientHeight);
    const targetAspect = this.logicalWidth / this.logicalHeight;
    const containerAspect = availableW / availableH;

    let displayW;
    let displayH;
    if (containerAspect > targetAspect) {
      // Container is wider than 16:9 — fit to height (pillarbox)
      displayH = availableH;
      displayW = displayH * targetAspect;
    } else {
      // Container is taller than 16:9 — fit to width (letterbox)
      displayW = availableW;
      displayH = displayW / targetAspect;
    }

    this.displayWidth = Math.floor(displayW);
    this.displayHeight = Math.floor(displayH);
    this.scale = this.displayWidth / this.logicalWidth;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.max(1, Math.floor(this.displayWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.displayHeight * this.dpr));
    this.canvas.style.width = `${this.displayWidth}px`;
    this.canvas.style.height = `${this.displayHeight}px`;

    // Transform so all drawing uses logical (1280 x 720) coordinates
    const totalScale = this.scale * this.dpr;
    this.ctx.setTransform(totalScale, 0, 0, totalScale, 0, 0);

    if (this.abacus) {
      this.abacus.resize(this.logicalWidth, this.logicalHeight);
    }
  }

  /* ------------------------------------------------------------------------
     Screen State Helpers
     ------------------------------------------------------------------------ */

  /**
   * Switch screens cleanly via the ScreenManager.
   * @param {string} screen
   */
  setScreen(screen) {
    this.screens.setScreen(screen);
  }

  startLoadingSequence() {
    const loadingScreen = document.getElementById("loading-screen");
    const progressBar = document.getElementById("loading-bar-fill");
    const statusText = document.getElementById("loading-status");

    const startTime = performance.now();

    const stepLoading = (now) => {
      const progress = Math.min(
        1,
        (now - startTime) / GAME_CONFIG.loadingDurationMs
      );
      this.state.loadingProgress = progress;

      if (progressBar) {
        progressBar.style.width = `${Math.round(progress * 100)}%`;
      }

      if (progress < 1) {
        requestAnimationFrame(stepLoading);
      } else {
        if (statusText) statusText.textContent = "Ready";
        this.screens.setScreen(SCREENS.MAIN_MENU);
        if (loadingScreen) {
          loadingScreen.classList.add("hidden");
        }
      }
    };

    requestAnimationFrame(stepLoading);
  }

  /* ------------------------------------------------------------------------
     Background Ambience Setup
     ------------------------------------------------------------------------ */

  createRaindrops() {
    const drops = [];
    for (let i = 0; i < GAME_CONFIG.raindropCount; i++) {
      drops.push({
        x: Math.random() * this.logicalWidth,
        y: Math.random() * this.logicalHeight,
        length: 14 + Math.random() * 24,
        speed: 320 + Math.random() * 280,
        drift: -65 - Math.random() * 35,
      });
    }
    return drops;
  }

  createClouds() {
    return [
      { x: 120, y: 82, scale: 1.15, speed: 9, alpha: 0.36 },
      { x: 460, y: 62, scale: 1.45, speed: 6, alpha: 0.3 },
      { x: 860, y: 98, scale: 1.25, speed: 11, alpha: 0.34 },
      { x: 1180, y: 70, scale: 1.0, speed: 8, alpha: 0.28 },
      { x: 300, y: 148, scale: 0.95, speed: 14, alpha: 0.22 },
      { x: 980, y: 158, scale: 1.1, speed: 13, alpha: 0.2 },
    ];
  }

  createRiceTufts() {
    const tufts = [];
    // 4 stepped terrace bands (matching renderTerraces y positions)
    const bands = [
      { yMin: 344, yMax: 374, xStart: 40, xEnd: 1240, step: 44, size: 12 },
      { yMin: 422, yMax: 464, xStart: 30, xEnd: 1250, step: 42, size: 16 },
      { yMin: 512, yMax: 562, xStart: 20, xEnd: 1260, step: 46, size: 20 },
      { yMin: 616, yMax: 678, xStart: 15, xEnd: 1265, step: 50, size: 24 },
    ];

    for (const band of bands) {
      for (let x = band.xStart; x <= band.xEnd; x += band.step) {
        // Leave clear space where irrigation channels flow
        if (Math.abs(x - 245) < 38 || Math.abs(x - 1035) < 38 || Math.abs(x - 640) < 34) {
          continue;
        }
        const y = band.yMin + Math.random() * (band.yMax - band.yMin);
        tufts.push({
          x: x + (Math.random() - 0.5) * 14,
          y,
          height: band.size + Math.random() * 6,
          phase: Math.random() * Math.PI * 2,
          shade: Math.random() > 0.45 ? "#5b9a47" : "#49823a",
        });
      }
    }
    return tufts;
  }

  createWaterRipples() {
    const ripples = [];
    const terraceYs = [358, 442, 536, 646];
    for (let i = 0; i < 18; i++) {
      ripples.push({
        x: 60 + Math.random() * (this.logicalWidth - 120),
        y: terraceYs[i % terraceYs.length] + (Math.random() - 0.5) * 26,
        radius: 6 + Math.random() * 14,
        speed: 0.45 + Math.random() * 0.45,
        phase: Math.random(),
      });
    }
    return ripples;
  }

  createRocks() {
    return [
      { x: 192, y: 388, rx: 14, ry: 8 },
      { x: 298, y: 392, rx: 11, ry: 7 },
      { x: 985, y: 478, rx: 16, ry: 9 },
      { x: 1086, y: 482, rx: 12, ry: 7 },
      { x: 586, y: 584, rx: 15, ry: 9 },
      { x: 696, y: 588, rx: 13, ry: 7 },
      { x: 140, y: 582, rx: 18, ry: 9 },
      { x: 430, y: 478, rx: 13, ry: 7 },
      { x: 840, y: 690, rx: 17, ry: 9 },
      { x: 350, y: 692, rx: 15, ry: 8 },
      { x: 1175, y: 584, rx: 16, ry: 8 },
    ];
  }

  /* ------------------------------------------------------------------------
     Input Handling (Mapped to Logical Coordinates)
     ------------------------------------------------------------------------ */

  toLogicalCoords(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) / (this.scale || 1);
    const y = (clientY - rect.top) / (this.scale || 1);
    return { x, y };
  }

  handlePointerMove(event) {
    const pos = this.toLogicalCoords(event.clientX, event.clientY);
    this.input.pointerX = pos.x;
    this.input.pointerY = pos.y;

    const hoveringButton = this.buttons.some((btn) =>
      this.isPointInButton(pos.x, pos.y, btn)
    );
    const hoveringBead =
      this.screens.is(SCREENS.GAMEPLAY) && this.abacus
        ? this.abacus.handlePointerMove(pos.x, pos.y)
        : false;
    this.canvas.style.cursor = hoveringButton || hoveringBead ? "pointer" : "default";
  }

  handlePointerDown(event) {
    this.audio.unlock();
    const pos = this.toLogicalCoords(event.clientX, event.clientY);
    this.input.pointerX = pos.x;
    this.input.pointerY = pos.y;
    this.input.isPointerDown = true;

    for (const btn of this.buttons) {
      if (this.isPointInButton(pos.x, pos.y, btn)) {
        btn.onClick();
        return;
      }
    }

    if (
      this.screens.is(SCREENS.GAMEPLAY) &&
      !this.state.isLedgerLocked &&
      this.state.gravityFlashTimer <= 0.25 &&
      this.abacus
    ) {
      this.abacus.handlePointerDown(pos.x, pos.y);
    }
  }

  handlePointerUp() {
    this.input.isPointerDown = false;
    if (this.abacus) {
      const released = this.abacus.handlePointerUp();
      if (released) {
        this.audio.playBeadSlide();
        const prevDir = this.state.gravityDirection;
        this.state.syncBeadsFromAbacus(this.abacus);
        this.state.recordAction();
        if (this.state.gravityDirection !== prevDir) {
          this.abacus.applyGravity(this.state.gravityDirection);
          this.state.syncBeadsFromAbacus(this.abacus);
          this.audio.playGravityRotate();
          this.spawnParticles(this.logicalWidth / 2, this.logicalHeight / 2, "#ffe082", 16);
        } else if (this.abacus.getColumnStatus(released.columnIndex) === "balanced") {
          const cx = this.abacus.getColumnX(released.columnIndex);
          this.audio.playTargetComplete();
          this.spawnParticles(cx, this.abacus.y - 24, "#6ee0a0", 12);
        }
      }
    }
  }

  handleKeyDown(event) {
    this.input.keysPressed.add(event.code);

    // Quick keyboard screen-switching for navigation & verification
    const screen = this.screens.getScreen();
    if (event.code === "Escape" || event.code === "KeyP") {
      if (screen === SCREENS.GAMEPLAY) {
        this.setScreen(SCREENS.PAUSE);
      } else if (screen === SCREENS.PAUSE) {
        this.setScreen(SCREENS.GAMEPLAY);
      }
      return;
    }

    // Keyboard bead selection and sliding during active gameplay (unless locked or mid-rotation)
    if (
      screen === SCREENS.GAMEPLAY &&
      !this.state.isLedgerLocked &&
      this.state.gravityFlashTimer <= 0.25 &&
      this.abacus
    ) {
      const step = 28;
      if (event.code === "ArrowUp" || event.code === "KeyW") {
        event.preventDefault();
        if (this.abacus.moveSelectedBead(-step)) {
          const prevDir = this.state.gravityDirection;
          this.state.syncBeadsFromAbacus(this.abacus);
          this.state.recordAction();
          if (this.state.gravityDirection !== prevDir) {
            this.abacus.applyGravity(this.state.gravityDirection);
            this.state.syncBeadsFromAbacus(this.abacus);
          }
        }
      } else if (event.code === "ArrowDown" || event.code === "KeyS") {
        event.preventDefault();
        if (this.abacus.moveSelectedBead(step)) {
          const prevDir = this.state.gravityDirection;
          this.state.syncBeadsFromAbacus(this.abacus);
          this.state.recordAction();
          if (this.state.gravityDirection !== prevDir) {
            this.abacus.applyGravity(this.state.gravityDirection);
            this.state.syncBeadsFromAbacus(this.abacus);
          }
        }
      } else if (event.code === "ArrowRight" || event.code === "KeyD" || event.code === "Tab") {
        event.preventDefault();
        this.abacus.cycleSelectedBead(1);
      } else if (event.code === "ArrowLeft" || event.code === "KeyA") {
        event.preventDefault();
        this.abacus.cycleSelectedBead(-1);
      }
    }
  }

  handleKeyUp(event) {
    this.input.keysPressed.delete(event.code);
  }

  isPointInButton(x, y, btn) {
    return x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h;
  }

  /* ------------------------------------------------------------------------
     Gameplay / Update Logic
     ------------------------------------------------------------------------ */

  update(dt) {
    this.elapsedTime += dt;

    // FPS tracking
    this.frameCount += 1;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.frameCount / this.fpsTimer);
      this.frameCount = 0;
      this.fpsTimer = 0;
    }

    // Decay gravity rotation flash transition
    if (this.state.gravityFlashTimer > 0) {
      this.state.gravityFlashTimer = Math.max(0, this.state.gravityFlashTimer - dt);
    }

    // Pause rain animation while on the Pause screen
    if (!this.screens.is(SCREENS.PAUSE)) {
      this.updateBackground(dt);
      this.updateParticles(dt);
      if (this.abacus) {
        this.abacus.update(dt);
      }
    }

    // Ledger lock countdown & monsoon water pressure accumulation run ONLY during active gameplay
    if (this.screens.is(SCREENS.GAMEPLAY) && !this.state.isLedgerLocked) {
      this.state.ledgerTimeRemaining = Math.max(
        0,
        this.state.ledgerTimeRemaining - dt
      );

      // Accumulate runoff pressure faster when more columns remain unbalanced
      const preset = LEVEL_PRESETS[this.state.selectedLevel] || LEVEL_PRESETS[1];
      const balancedCols = this.abacus ? this.abacus.getBalancedCount() : 0;
      const totalCols = this.abacus ? this.abacus.columns : 5;
      this.state.completedObjectives = balancedCols;
      const unbalancedCols = totalCols - balancedCols;
      const fillMult = preset.waterFillMultiplier || 1;
      const fillRate =
        (GAME_CONFIG.water.baseFillRate +
          unbalancedCols * GAME_CONFIG.water.unbalancedRate) *
        fillMult;
      this.state.addWaterPressure(fillRate * dt);

      if (this.abacus && this.abacus.areAllColumnsBalanced()) {
        // Award completion score and transition immediately to Victory
        const timeBonus = Math.round(this.state.ledgerTimeRemaining * 5);
        const pressureBonus = Math.round(
          (GAME_CONFIG.water.overflowThreshold - this.state.waterPressure) * 3
        );
        this.state.score = 500 + timeBonus + pressureBonus;
        this.setScreen(SCREENS.VICTORY);
      } else if (this.state.isOverflowing) {
        this.state.lockLedger();
        this.setScreen(SCREENS.GAME_OVER);
      } else if (this.state.ledgerTimeRemaining <= 0) {
        this.state.lockLedger();
        this.setScreen(SCREENS.GAME_OVER);
      }
    }
  }

  updateBackground(dt) {
    const w = this.logicalWidth;
    const h = this.logicalHeight;

    // Flowing water animation offset
    this.waterFlowOffset = (this.waterFlowOffset + dt * 58) % 28;

    // Drift monsoon clouds slowly across the sky
    for (const cloud of this.clouds) {
      cloud.x += cloud.speed * dt;
      if (cloud.x > w + 220) {
        cloud.x = -220;
      }
    }

    // Animate falling rain streaks
    for (const drop of this.raindrops) {
      drop.x += drop.drift * dt;
      drop.y += drop.speed * dt;

      if (drop.y > h + drop.length || drop.x < -drop.length) {
        drop.x = Math.random() * (w + 180);
        drop.y = -drop.length - Math.random() * 60;
      }
    }

    // Expand subtle rain ripples on flooded paddy surfaces
    for (const ripple of this.waterRipples) {
      ripple.phase = (ripple.phase + dt * ripple.speed) % 1;
    }
  }

  /* ------------------------------------------------------------------------
     Rendering Pipeline
     ------------------------------------------------------------------------ */

  render() {
    const ctx = this.ctx;
    this.buttons = [];

    // 1. Background layer
    this.renderBackground(ctx);

    // 2. Gameplay objects layer
    this.renderGameplayObjects(ctx);

    // 3. HUD / Screen overlay layer
    this.renderHUD(ctx);
  }

  /**
   * Layer 1: Hillside paddy sluice environment.
   */
  renderBackground(ctx) {
    this.renderSkyAndClouds(ctx);
    this.renderDistantHills(ctx);
    this.renderPaddyTerraces(ctx);
    this.renderIrrigationChannels(ctx);
    this.renderSluiceGates(ctx);
    this.renderRocksAndRice(ctx);
    this.renderRainAndMist(ctx);
  }

  renderSkyAndClouds(ctx) {
    const w = this.logicalWidth;
    const h = this.logicalHeight;
    const c = GAME_CONFIG.colors;

    // Overcast monsoon sky gradient (deeper & stormier on Level 2+)
    const isStormy = this.state && this.state.selectedLevel >= 2;
    const sky = ctx.createLinearGradient(0, 0, 0, 360);
    sky.addColorStop(0, isStormy ? "#12232c" : c.skyTop);
    sky.addColorStop(0.58, isStormy ? "#25404d" : c.skyMid);
    sky.addColorStop(1, isStormy ? "#49666b" : c.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Subtle diffused sun break through clouds
    const glow = ctx.createRadialGradient(w * 0.5, 130, 20, w * 0.5, 130, 340);
    glow.addColorStop(0, "rgba(210, 232, 224, 0.2)");
    glow.addColorStop(1, "rgba(210, 232, 224, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, 360);

    // Drifting monsoon cloud puffs
    ctx.save();
    for (const cloud of this.clouds) {
      ctx.fillStyle = `rgba(214, 229, 232, ${cloud.alpha})`;
      ctx.beginPath();
      const s = cloud.scale;
      ctx.ellipse(cloud.x, cloud.y, 72 * s, 26 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(cloud.x - 42 * s, cloud.y + 8 * s, 48 * s, 20 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(cloud.x + 48 * s, cloud.y + 10 * s, 54 * s, 22 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  renderDistantHills(ctx) {
    const w = this.logicalWidth;

    // Far misty mountain ridge
    ctx.fillStyle = "#3f6968";
    ctx.beginPath();
    ctx.moveTo(0, 330);
    ctx.quadraticCurveTo(180, 175, 390, 255);
    ctx.quadraticCurveTo(640, 155, 890, 248);
    ctx.quadraticCurveTo(1110, 180, w, 240);
    ctx.lineTo(w, 360);
    ctx.lineTo(0, 360);
    ctx.closePath();
    ctx.fill();

    // Mid lush green hills
    ctx.fillStyle = "#345e47";
    ctx.beginPath();
    ctx.moveTo(0, 330);
    ctx.quadraticCurveTo(220, 225, 480, 290);
    ctx.quadraticCurveTo(760, 210, 1020, 282);
    ctx.quadraticCurveTo(1180, 240, w, 275);
    ctx.lineTo(w, 380);
    ctx.lineTo(0, 380);
    ctx.closePath();
    ctx.fill();

    // Atmospheric mist band separating hills from terraces
    const mist = ctx.createLinearGradient(0, 255, 0, 355);
    mist.addColorStop(0, "rgba(182, 210, 208, 0)");
    mist.addColorStop(0.65, "rgba(182, 210, 208, 0.22)");
    mist.addColorStop(1, "rgba(182, 210, 208, 0)");
    ctx.fillStyle = mist;
    ctx.fillRect(0, 255, w, 100);
  }

  renderPaddyTerraces(ctx) {
    const w = this.logicalWidth;
    const terraces = [
      { y: 332, waterH: 52, bundH: 18, waterTop: "#4f8d96", waterBot: "#3a717a", soil: "#4c3f30", grass: "#497d3a" },
      { y: 402, waterH: 68, bundH: 20, waterTop: "#48858e", waterBot: "#346872", soil: "#46382a", grass: "#427335" },
      { y: 490, waterH: 84, bundH: 22, waterTop: "#407a84", waterBot: "#2d5d67", soil: "#3f3225", grass: "#3b6930" },
      { y: 596, waterH: 102, bundH: 22, waterTop: "#366c77", waterBot: "#254e58", soil: "#362b20", grass: "#315b29" },
    ];

    for (const t of terraces) {
      // Flooded paddy water surface
      const grad = ctx.createLinearGradient(0, t.y, 0, t.y + t.waterH);
      grad.addColorStop(0, t.waterTop);
      grad.addColorStop(1, t.waterBot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, t.y, w, t.waterH);

      // Soft sky shimmer across paddy water
      ctx.fillStyle = "rgba(210, 240, 244, 0.1)";
      ctx.fillRect(0, t.y + 4, w, Math.max(8, t.waterH * 0.22));

      // Earthen terrace bund / soil embankment
      ctx.fillStyle = t.soil;
      ctx.fillRect(0, t.y + t.waterH, w, t.bundH);

      // Lush grassy lip along top of the bund
      ctx.fillStyle = t.grass;
      ctx.fillRect(0, t.y + t.waterH - 3, w, 7);
    }

    // Subtle expanding rain ripples on the paddy water
    ctx.save();
    ctx.lineWidth = 1.1;
    for (const r of this.waterRipples) {
      const alpha = (1 - r.phase) * 0.28;
      ctx.strokeStyle = `rgba(218, 244, 248, ${alpha})`;
      ctx.beginPath();
      ctx.ellipse(
        r.x,
        r.y,
        r.radius * (0.4 + r.phase * 1.1),
        r.radius * 0.34 * (0.4 + r.phase * 1.1),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  renderIrrigationChannels(ctx) {
    // Vertical sluice channels connecting terrace layers
    const channels = [
      { x: 228, y: 332, w: 34, h: 162 },
      { x: 1018, y: 402, w: 34, h: 194 },
      { x: 623, y: 490, w: 34, h: 230 },
    ];

    for (const ch of channels) {
      // Stone/earth channel walls
      ctx.fillStyle = "#2f2a24";
      ctx.fillRect(ch.x - 5, ch.y, ch.w + 10, ch.h);

      // Animated water pressure level inside the channel
      const pressureRatio = this.state.waterPressure / GAME_CONFIG.water.overflowThreshold;
      const isWarning = this.state.waterPressure >= GAME_CONFIG.water.warningThreshold;

      // Flowing channel water base (shifts brighter/urgent as pressure rises)
      const waterGrad = ctx.createLinearGradient(ch.x, 0, ch.x + ch.w, 0);
      waterGrad.addColorStop(0, isWarning ? "#2e7e8f" : "#2f6e7c");
      waterGrad.addColorStop(0.5, isWarning ? "#9de4f2" : "#67bacb");
      waterGrad.addColorStop(1, isWarning ? "#2e7e8f" : "#2f6e7c");
      ctx.fillStyle = waterGrad;
      ctx.fillRect(ch.x - pressureRatio * 3, ch.y, ch.w + pressureRatio * 6, ch.h);

      // Rising sheen near channel top rim
      const riseH = Math.max(6, ch.h * pressureRatio);
      ctx.fillStyle = isWarning
        ? `rgba(235, 110, 95, ${0.14 + 0.1 * Math.sin(this.elapsedTime * 7)})`
        : "rgba(180, 238, 248, 0.16)";
      ctx.fillRect(ch.x, ch.y + ch.h - riseH, ch.w, riseH);

      // Animated flowing streaks
      ctx.save();
      ctx.beginPath();
      ctx.rect(ch.x, ch.y, ch.w, ch.h);
      ctx.clip();

      ctx.strokeStyle = "rgba(225, 248, 252, 0.55)";
      ctx.lineWidth = 2;
      for (let y = ch.y - 28 + this.waterFlowOffset; y < ch.y + ch.h + 28; y += 28) {
        ctx.beginPath();
        ctx.moveTo(ch.x + 9, y);
        ctx.lineTo(ch.x + 9, y + 14);
        ctx.moveTo(ch.x + ch.w - 9, y + 12);
        ctx.lineTo(ch.x + ch.w - 9, y + 25);
        ctx.stroke();
      }
      ctx.restore();

      // Splash foam at the bottom outlet of each channel
      const foamY = ch.y + ch.h - 4;
      ctx.fillStyle = "rgba(226, 246, 250, 0.45)";
      ctx.beginPath();
      ctx.ellipse(ch.x + ch.w / 2, foamY, ch.w * 0.72, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  renderSluiceGates(ctx) {
    const gates = [
      { x: 245, y: 382 },
      { x: 1035, y: 468 },
      { x: 640, y: 572 },
    ];

    for (const g of gates) {
      ctx.save();
      // Shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
      ctx.fillRect(g.x - 28, g.y + 10, 56, 8);

      // Wooden gate planks
      ctx.fillStyle = "#6e4c2e";
      ctx.fillRect(g.x - 20, g.y - 24, 40, 32);

      // Horizontal plank lines
      ctx.strokeStyle = "#472f1b";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(g.x - 20, g.y - 14);
      ctx.lineTo(g.x + 20, g.y - 14);
      ctx.moveTo(g.x - 20, g.y - 4);
      ctx.lineTo(g.x + 20, g.y - 4);
      ctx.stroke();

      // Vertical timber posts
      ctx.fillStyle = "#523720";
      ctx.fillRect(g.x - 26, g.y - 36, 9, 48);
      ctx.fillRect(g.x + 17, g.y - 36, 9, 48);

      // Top crossbeam
      ctx.fillStyle = "#7d5836";
      ctx.fillRect(g.x - 32, g.y - 40, 64, 9);

      // Small iron bolts / brackets
      ctx.fillStyle = "#2b3236";
      ctx.fillRect(g.x - 24, g.y - 38, 4, 4);
      ctx.fillRect(g.x + 20, g.y - 38, 4, 4);
      ctx.restore();
    }
  }

  renderRocksAndRice(ctx) {
    // River rocks along the earthen bunds
    ctx.save();
    for (const rock of this.rocks) {
      ctx.fillStyle = "#5a6361";
      ctx.beginPath();
      ctx.ellipse(rock.x, rock.y, rock.rx, rock.ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(215, 226, 224, 0.25)";
      ctx.beginPath();
      ctx.ellipse(rock.x - rock.rx * 0.25, rock.y - rock.ry * 0.28, rock.rx * 0.45, rock.ry * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Gently swaying rice plants
    ctx.save();
    ctx.lineCap = "round";
    for (const tuft of this.riceTufts) {
      const sway = Math.sin(this.elapsedTime * 1.9 + tuft.phase) * 3.5;
      ctx.strokeStyle = tuft.shade;
      ctx.lineWidth = 2;

      ctx.beginPath();
      // Left blade
      ctx.moveTo(tuft.x, tuft.y);
      ctx.quadraticCurveTo(tuft.x - 4, tuft.y - tuft.height * 0.6, tuft.x - 6 + sway, tuft.y - tuft.height);
      // Center blade
      ctx.moveTo(tuft.x, tuft.y);
      ctx.quadraticCurveTo(tuft.x + sway * 0.4, tuft.y - tuft.height * 0.65, tuft.x + sway, tuft.y - tuft.height - 3);
      // Right blade
      ctx.moveTo(tuft.x, tuft.y);
      ctx.quadraticCurveTo(tuft.x + 4, tuft.y - tuft.height * 0.55, tuft.x + 7 + sway, tuft.y - tuft.height + 1);
      ctx.stroke();
    }
    ctx.restore();
  }

  renderRainAndMist(ctx) {
    // Diagonal monsoon rain streaks (heavier on Level 2+)
    const isStormy = this.state && this.state.selectedLevel >= 2;
    ctx.save();
    ctx.strokeStyle = isStormy ? "rgba(215, 240, 248, 0.36)" : GAME_CONFIG.colors.rain;
    ctx.lineWidth = isStormy ? 1.65 : 1.25;
    ctx.beginPath();
    for (const drop of this.raindrops) {
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - drop.length * 0.28, drop.y + drop.length);
      if (isStormy) {
        // Extra parallel storm streak
        ctx.moveTo(drop.x + 18, drop.y - 12);
        ctx.lineTo(drop.x + 18 - drop.length * 0.3, drop.y + drop.length - 12);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  spawnParticles(x, y, color, count = 10) {
    if (this.particles.length > 50) return;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 45 + Math.random() * 95;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 25,
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
        size: 2.5 + Math.random() * 2.5,
        color,
      });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt; // subtle gravity
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  renderParticles(ctx) {
    if (this.particles.length === 0) return;
    ctx.save();
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Layer 2: Gameplay objects (terrace-sluice abacus board).
   */
  renderGameplayObjects(ctx) {
    const screen = this.screens.getScreen();
    if (
      screen !== SCREENS.GAMEPLAY &&
      screen !== SCREENS.PAUSE &&
      screen !== SCREENS.VICTORY &&
      screen !== SCREENS.GAME_OVER
    ) {
      return;
    }

    if (this.abacus) {
      this.abacus.isSplitLane = this.state.selectedLevel >= 2;
      this.abacus.draw(ctx);
    }
    this.renderParticles(ctx);
  }

  /**
   * Layer 3: HUD and active screen UI overlays.
   */
  renderHUD(ctx) {
    const screen = this.screens.getScreen();

    switch (screen) {
      case SCREENS.MAIN_MENU:
        this.renderMainMenu(ctx);
        break;
      case SCREENS.LEVEL_SELECT:
        this.renderLevelSelect(ctx);
        break;
      case SCREENS.INSTRUCTIONS:
        this.renderInstructions(ctx);
        break;
      case SCREENS.GAMEPLAY:
        this.renderGameplayHUD(ctx);
        break;
      case SCREENS.PAUSE:
        this.renderPauseOverlay(ctx);
        break;
      case SCREENS.VICTORY:
        this.renderResultOverlay(ctx, "Victory", "Level complete!");
        break;
      case SCREENS.GAME_OVER:
        this.renderResultOverlay(ctx, "Game Over", "Try again when the rain clears.");
        break;
      default:
        break;
    }

    // Subtle status bar in the bottom-left for Phase 2 verification
    ctx.save();
    ctx.fillStyle = "rgba(110, 198, 217, 0.65)";
    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(
      `Screen: ${SCREEN_LABELS[screen]} | FPS: ${this.fps} | Logical: ${this.logicalWidth}x${this.logicalHeight} | Display: ${this.displayWidth}x${this.displayHeight}`,
      20,
      this.logicalHeight - 16
    );
    ctx.restore();
  }

  renderMainMenu(ctx) {
    const cx = this.logicalWidth / 2;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.fillStyle = GAME_CONFIG.colors.textPrimary;
    ctx.font = '600 64px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(GAME_CONFIG.title, cx, 215);

    ctx.fillStyle = GAME_CONFIG.colors.textMuted;
    ctx.font = '400 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Quiet rhythms beneath the monsoon veranda", cx, 270);
    ctx.restore();

    this.drawButton(ctx, cx - 140, 330, 280, 52, "Play", () => {
      this.setScreen(SCREENS.GAMEPLAY);
    });
    this.drawButton(ctx, cx - 140, 396, 280, 52, "Level Select", () => {
      this.setScreen(SCREENS.LEVEL_SELECT);
    });
    this.drawButton(ctx, cx - 140, 462, 280, 52, "Instructions", () => {
      this.setScreen(SCREENS.INSTRUCTIONS);
    });
  }

  renderInstructions(ctx) {
    this.drawModalCard(ctx, 640, 420, "How to Play", "Master the monsoon terrace-sluice abacus.");
    const cx = this.logicalWidth / 2;
    const lines = [
      "• Click & drag beads along vertical rails (or Arrow / WASD / Tab keys).",
      "• Slide 5-beads down and 1-beads up toward the center rail to add values.",
      "• Match every column sum to its gold T:value badge above the rod.",
      "• Watch the Ledger timer and Runoff % gauge to avoid locks or overflow.",
      "• Level 2+: Split lanes rotate gravity clockwise every 5 valid actions.",
    ];
    ctx.save();
    ctx.fillStyle = GAME_CONFIG.colors.textPrimary;
    ctx.font = '400 16px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => {
      ctx.fillText(line, cx - 280, 315 + i * 34);
    });
    ctx.restore();

    this.drawButton(ctx, cx - 120, 502, 240, 46, "Back to Menu", () => {
      this.setScreen(SCREENS.MAIN_MENU);
    });
  }

  renderLevelSelect(ctx) {
    const cx = this.logicalWidth / 2;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = GAME_CONFIG.colors.textPrimary;
    ctx.font = '600 42px "Segoe UI", system-ui, sans-serif';
    ctx.fillText("Select Level", cx, 130);
    ctx.restore();

    const cols = 3;
    const btnW = 190;
    const btnH = 88;
    const gap = 28;
    const gridW = cols * btnW + (cols - 1) * gap;
    const startX = cx - gridW / 2;
    const startY = 200;

    for (let i = 0; i < this.state.levelsUnlocked; i++) {
      const level = i + 1;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = startX + col * (btnW + gap);
      const y = startY + row * (btnH + gap);

      this.drawButton(ctx, x, y, btnW, btnH, `Level ${level}`, () => {
        this.state.initLevel(level, this.abacus);
        this.setScreen(SCREENS.GAMEPLAY);
      });
    }

    this.drawButton(ctx, cx - 120, 460, 240, 50, "Back to Menu", () => {
      this.setScreen(SCREENS.MAIN_MENU);
    });
  }

  renderGameplayHUD(ctx) {
    const w = this.logicalWidth;
    const t = Math.max(0, Math.ceil(this.state.ledgerTimeRemaining));
    const mins = Math.floor(t / 60);
    const secs = String(t % 60).padStart(2, "0");
    const isLowTime =
      t <= 15 || this.state.ledgerTimeRemaining <= this.state.ledgerTimeMax * 0.25;
    const pulse = isLowTime ? 0.55 + 0.45 * Math.sin(this.elapsedTime * 8) : 1;

    // Polished top HUD backdrop strip (keeps all metrics crisp without obstructing the board)
    ctx.save();
    ctx.fillStyle = "rgba(8, 19, 25, 0.72)";
    ctx.fillRect(0, 0, w, 74);
    ctx.strokeStyle = "rgba(110, 198, 217, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 74);
    ctx.lineTo(w, 74);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    // Level & Score
    ctx.fillStyle = GAME_CONFIG.colors.textPrimary;
    ctx.font = '700 17px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`LVL ${this.state.selectedLevel}`, 24, 28);
    ctx.fillStyle = "rgba(143, 169, 179, 0.9)";
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`SCORE ${this.state.score}`, 24, 52);

    // Balanced objectives & Action count
    ctx.fillStyle = GAME_CONFIG.colors.accentBrass;
    ctx.font = '600 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      `BAL ${this.state.completedObjectives}/${this.state.totalObjectives}`,
      128,
      28
    );
    ctx.fillStyle = "rgba(232, 241, 242, 0.78)";
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`ACT ${this.state.playerActions}`, 128, 52);

    // Ledger Lock Countdown timer
    ctx.fillStyle = this.state.isLedgerLocked
      ? "#eb6e5f"
      : isLowTime
      ? `rgba(235, 110, 95, ${pulse})`
      : GAME_CONFIG.colors.accentRain;
    ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      this.state.isLedgerLocked ? "LOCKED" : `LEDGER ${mins}:${secs}`,
      238,
      38
    );

    // Water pressure gauge
    const pressure = Math.round(this.state.waterPressure);
    const isWarning = pressure >= GAME_CONFIG.water.warningThreshold;
    const isSafe = pressure < GAME_CONFIG.water.safeThreshold;
    const barX = 432;
    const barY = 29;
    const barW = 160;
    const barH = 18;
    const pressurePulse = isWarning ? 0.65 + 0.35 * Math.sin(this.elapsedTime * 8) : 1;

    ctx.fillStyle = "rgba(11, 24, 31, 0.85)";
    ctx.strokeStyle = isWarning ? `rgba(235, 110, 95, ${pressurePulse})` : "rgba(110, 198, 217, 0.45)";
    ctx.lineWidth = 1.75;
    this.roundRect(ctx, barX, barY, barW, barH, 6);
    ctx.fill();
    ctx.stroke();

    const fillW = Math.max(0, (barW - 4) * (pressure / GAME_CONFIG.water.overflowThreshold));
    ctx.fillStyle = isSafe
      ? "#4aaec4"
      : isWarning
      ? "#eb6e5f"
      : "#e0b04e";
    if (fillW > 0) {
      this.roundRect(ctx, barX + 2, barY + 2, fillW, barH - 4, 4);
      ctx.fill();
    }

    ctx.fillStyle = isWarning ? "#ffada3" : GAME_CONFIG.colors.textPrimary;
    ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`Runoff ${pressure}%`, barX + barW + 12, 44);

    // Gravity direction & rotation counter badge
    const gDir = this.state.gravityDirection;
    const gSym = GRAVITY_SYMBOLS[gDir] || "↓";
    const gFlash = this.state.gravityFlashTimer > 0;
    const gLabel = this.state.gravityRotationEnabled
      ? `G:${gSym} ${gDir.toUpperCase()} (${this.state.gravityActionCounter}/${this.state.gravityActionsPerRotation})`
      : `G:${gSym} FIXED`;
    ctx.fillStyle = gFlash ? "#ffe082" : "rgba(232, 241, 242, 0.85)";
    ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(gLabel, 750, 44);
    ctx.restore();

    // Brief golden border flash when gravity rotates
    if (gFlash) {
      ctx.save();
      ctx.strokeStyle = `rgba(255, 224, 130, ${this.state.gravityFlashTimer * 1.1})`;
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, this.logicalWidth - 8, this.logicalHeight - 8);
      ctx.restore();
    }

    // Top-right HUD controls (Mute toggle + Pause)
    this.drawButton(
      ctx,
      w - 224,
      16,
      58,
      42,
      this.audio.isMuted ? "🔇" : "🔊",
      () => {
        this.audio.unlock();
        this.audio.toggleMute();
      }
    );
    this.drawButton(ctx, w - 156, 16, 120, 42, "Pause", () => {
      this.setScreen(SCREENS.PAUSE);
    });

    // Level 1 guided tutorial overlay
    if (
      this.state.selectedLevel === 1 &&
      !this.tutorialComplete &&
      this.tutorialStep < TUTORIAL_STEPS.length
    ) {
      const step = TUTORIAL_STEPS[this.tutorialStep];

      // Auto-advance interactive steps when the player performs them
      if (step.id === "select" && this.abacus && this.abacus.selectedBead && this.abacus.selectedBead.id === "c0_h0") {
        this.tutorialStep += 1;
      } else if (step.id === "slide" && this.abacus && this.abacus.calculateColumnSum(0) >= 5) {
        this.tutorialStep += 1;
      } else if (step.id === "balance" && this.abacus && this.abacus.getColumnStatus(0) === "balanced") {
        this.tutorialComplete = true;
      }

      if (!this.tutorialComplete && this.tutorialStep < TUTORIAL_STEPS.length) {
        const active = TUTORIAL_STEPS[this.tutorialStep];

        // Pulse ring around the relevant tutorial bead
        if (active.highlightBeadId && this.abacus) {
          const targetBead = this.abacus.beads.find((b) => b.id === active.highlightBeadId);
          if (targetBead) {
            const p = 0.55 + 0.45 * Math.sin(this.elapsedTime * 7);
            ctx.save();
            ctx.strokeStyle = `rgba(110, 224, 160, ${p})`;
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.ellipse(
              targetBead.x,
              targetBead.y,
              targetBead.radiusX + 10,
              targetBead.radiusY + 10,
              0,
              0,
              Math.PI * 2
            );
            ctx.stroke();
            ctx.restore();
          }
        }

        // Compact tutorial banner near the bottom edge
        const bw = 640;
        const bh = 62;
        const bx = (w - bw) / 2;
        const by = this.logicalHeight - 98;
        ctx.save();
        ctx.fillStyle = "rgba(11, 24, 31, 0.92)";
        ctx.strokeStyle = "rgba(110, 224, 160, 0.7)";
        ctx.lineWidth = 1.75;
        this.roundRect(ctx, bx, by, bw, bh, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#7ee0a8";
        ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(
          `TUTORIAL ${this.tutorialStep + 1}/${TUTORIAL_STEPS.length} — ${active.title}`,
          bx + 18,
          by + 20
        );

        ctx.fillStyle = GAME_CONFIG.colors.textPrimary;
        ctx.font = '400 14px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(active.text, bx + 18, by + 42);
        ctx.restore();

        this.drawButton(
          ctx,
          bx + bw - 102,
          by + 15,
          86,
          32,
          this.tutorialStep === 0 ? "Next" : "Skip",
          () => {
            if (this.tutorialStep === 0) {
              this.tutorialStep += 1;
            } else {
              this.tutorialComplete = true;
            }
          }
        );
      }
    }

    // Small state-preview controls for Phase 2 verification
    this.drawButton(ctx, w - 420, 20, 120, 42, "Victory", () => {
      this.setScreen(SCREENS.VICTORY);
    });
    this.drawButton(ctx, w - 288, 20, 120, 42, "Game Over", () => {
      this.setScreen(SCREENS.GAME_OVER);
    });
  }

  renderPauseOverlay(ctx) {
    const heading = this.confirmingRestart ? "Restart Level?" : "Paused";
    const sub = this.confirmingRestart
      ? "Current progress on this level will reset."
      : "Take a breath while the rain falls.";
    this.drawModalCard(ctx, 440, 390, heading, sub);

    const cx = this.logicalWidth / 2;
    if (this.confirmingRestart) {
      this.drawButton(ctx, cx - 125, 340, 250, 46, "Confirm Restart", () => {
        this.confirmingRestart = false;
        this.state.resetLevel(this.abacus);
        this.setScreen(SCREENS.GAMEPLAY);
      });
      this.drawButton(ctx, cx - 125, 398, 250, 46, "Cancel", () => {
        this.confirmingRestart = false;
      });
      return;
    }

    this.drawButton(ctx, cx - 125, 316, 250, 44, "Resume", () => {
      this.setScreen(SCREENS.GAMEPLAY);
    });
    this.drawButton(ctx, cx - 125, 370, 250, 44, "Restart Level", () => {
      this.confirmingRestart = true;
    });
    this.drawButton(
      ctx,
      cx - 125,
      424,
      250,
      44,
      this.audio.isMuted ? "Audio: Muted" : "Audio: On",
      () => {
        this.audio.unlock();
        this.audio.toggleMute();
      }
    );
    this.drawButton(ctx, cx - 125, 478, 250, 44, "Main Menu", () => {
      this.setScreen(SCREENS.MAIN_MENU);
    });
  }

  renderResultOverlay(ctx, heading, subtitle) {
    const isVictory = this.screens.is(SCREENS.VICTORY);
    const reason = isVictory
      ? `Score: ${this.state.score}  •  Actions: ${this.state.playerActions}`
      : this.state.isOverflowing
      ? `Channel Overflow!  •  Balanced: ${this.state.completedObjectives}/${this.state.totalObjectives}`
      : `Ledger Locked!  •  Balanced: ${this.state.completedObjectives}/${this.state.totalObjectives}`;

    this.drawModalCard(ctx, 500, 348, heading, subtitle);

    const cx = this.logicalWidth / 2;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isVictory ? "#7ee0a8" : "#ffada3";
    ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(reason, cx, 326);
    ctx.restore();

    let btnY = 358;
    if (isVictory && this.state.selectedLevel < this.state.levelsUnlocked) {
      const nextLevel = this.state.selectedLevel + 1;
      this.drawButton(ctx, cx - 135, btnY, 270, 46, `Continue to Level ${nextLevel}`, () => {
        this.state.initLevel(nextLevel, this.abacus);
        this.setScreen(SCREENS.GAMEPLAY);
      });
      btnY += 56;
    }

    this.drawButton(ctx, cx - 135, btnY, 270, 46, isVictory ? "Play Again" : "Retry", () => {
      this.state.resetLevel(this.abacus);
      this.setScreen(SCREENS.GAMEPLAY);
    });
    this.drawButton(ctx, cx - 135, btnY + 56, 270, 46, "Main Menu", () => {
      this.setScreen(SCREENS.MAIN_MENU);
    });
  }

  drawModalCard(ctx, cardW, cardH, heading, subtitle) {
    const w = this.logicalWidth;
    const h = this.logicalHeight;
    const x = (w - cardW) / 2;
    const y = (h - cardH) / 2;

    ctx.save();
    ctx.fillStyle = "rgba(6, 14, 19, 0.58)";
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = GAME_CONFIG.colors.panelBg;
    ctx.strokeStyle = GAME_CONFIG.colors.panelBorder;
    ctx.lineWidth = 2;
    this.roundRect(ctx, x, y, cardW, cardH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = GAME_CONFIG.colors.textPrimary;
    ctx.font = '600 40px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(heading, w / 2, y + 66);

    ctx.fillStyle = GAME_CONFIG.colors.textMuted;
    ctx.font = '400 18px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(subtitle, w / 2, y + 112);
    ctx.restore();
  }

  drawButton(ctx, x, y, w, h, label, onClick) {
    const isHovered = this.isPointInButton(
      this.input.pointerX,
      this.input.pointerY,
      { x, y, w, h }
    );

    ctx.save();
    ctx.fillStyle = isHovered
      ? GAME_CONFIG.colors.buttonHover
      : GAME_CONFIG.colors.buttonBg;
    ctx.strokeStyle = isHovered
      ? GAME_CONFIG.colors.accentRain
      : GAME_CONFIG.colors.panelBorder;
    ctx.lineWidth = 1.75;
    this.roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = GAME_CONFIG.colors.textPrimary;
    ctx.font = '500 19px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + w / 2, y + h / 2);
    ctx.restore();

    this.buttons.push({ x, y, w, h, label, onClick });
  }

  roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  /* ------------------------------------------------------------------------
     Game Loop (requestAnimationFrame)
     ------------------------------------------------------------------------ */

  startLoop() {
    if (this.state.isRunning) return;
    this.state.isRunning = true;
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  stopLoop() {
    this.state.isRunning = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  loop(timestamp) {
    if (!this.state.isRunning) return;

    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const dt = Math.min(Math.max(rawDt, 0), GAME_CONFIG.maxDeltaTime);

    this.update(dt);
    this.render();

    this.rafId = requestAnimationFrame(this.loop);
  }
}

/* ==========================================================================
   Game Initialization Function
   ========================================================================== */

function initMonsoonAbacus() {
  const canvas = document.getElementById("game-canvas");
  if (!canvas) {
    console.error("Monsoon Abacus: Canvas element #game-canvas not found.");
    return null;
  }

  const game = new Game(canvas);
  game.init();
  return game;
}

// Launch when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    window.monsoonAbacus = initMonsoonAbacus();
  });
} else {
  window.monsoonAbacus = initMonsoonAbacus();
}
