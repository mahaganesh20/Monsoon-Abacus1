/**
 * Monsoon Abacus
 * Phase 2: Canvas Rendering and Screen Management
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
  colors: {
    skyTop: "#122933",
    skyMid: "#193a47",
    skyBottom: "#0a161d",
    horizon: "#0d1f28",
    rain: "rgba(170, 224, 238, 0.22)",
    panelBg: "rgba(11, 24, 31, 0.82)",
    panelBorder: "rgba(110, 198, 217, 0.28)",
    accentRain: "#6ec6d9",
    accentBrass: "#d4a853",
    textPrimary: "#e8f1f2",
    textMuted: "#8fa9b3",
    buttonBg: "rgba(25, 52, 64, 0.9)",
    buttonHover: "rgba(42, 82, 98, 0.95)",
  },
});

const SCREENS = Object.freeze({
  LOADING: "loading",
  MAIN_MENU: "main_menu",
  LEVEL_SELECT: "level_select",
  GAMEPLAY: "gameplay",
  PAUSE: "pause",
  VICTORY: "victory",
  GAME_OVER: "game_over",
});

const SCREEN_LABELS = Object.freeze({
  [SCREENS.LOADING]: "Loading",
  [SCREENS.MAIN_MENU]: "Main Menu",
  [SCREENS.LEVEL_SELECT]: "Level Selection",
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
    // Screen & Game State
    // ----------------------------------------------------------------------
    this.screens = new ScreenManager(SCREENS.LOADING);
    this.state = {
      isRunning: false,
      loadingProgress: 0,
      selectedLevel: 1,
      score: 0,
      combo: 0,
      levelsUnlocked: 6,
    };

    // Background ambience (rain streaks)
    this.raindrops = this.createRaindrops();

    // Interactive UI buttons rebuilt per active screen (in logical coords)
    this.buttons = [];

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
    this.canvas.style.cursor = hoveringButton ? "pointer" : "default";
  }

  handlePointerDown(event) {
    const pos = this.toLogicalCoords(event.clientX, event.clientY);
    this.input.pointerX = pos.x;
    this.input.pointerY = pos.y;
    this.input.isPointerDown = true;

    for (const btn of this.buttons) {
      if (this.isPointInButton(pos.x, pos.y, btn)) {
        btn.onClick();
        break;
      }
    }
  }

  handlePointerUp() {
    this.input.isPointerDown = false;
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

    // Pause rain animation while on the Pause screen
    if (!this.screens.is(SCREENS.PAUSE)) {
      this.updateBackground(dt);
    }
  }

  updateBackground(dt) {
    const w = this.logicalWidth;
    const h = this.logicalHeight;

    for (const drop of this.raindrops) {
      drop.x += drop.drift * dt;
      drop.y += drop.speed * dt;

      if (drop.y > h + drop.length || drop.x < -drop.length) {
        drop.x = Math.random() * (w + 180);
        drop.y = -drop.length - Math.random() * 60;
      }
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
   * Layer 1: Atmospheric monsoon background.
   */
  renderBackground(ctx) {
    const w = this.logicalWidth;
    const h = this.logicalHeight;
    const c = GAME_CONFIG.colors;

    // Sky gradient
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, c.skyTop);
    gradient.addColorStop(0.55, c.skyMid);
    gradient.addColorStop(1, c.skyBottom);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    // Soft ambient glow behind the central veranda frame
    const glow = ctx.createRadialGradient(
      w * 0.5,
      h * 0.42,
      40,
      w * 0.5,
      h * 0.42,
      w * 0.48
    );
    glow.addColorStop(0, "rgba(110, 198, 217, 0.12)");
    glow.addColorStop(1, "rgba(110, 198, 217, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Subtle rain streaks
    ctx.save();
    ctx.strokeStyle = c.rain;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const drop of this.raindrops) {
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - drop.length * 0.22, drop.y + drop.length);
    }
    ctx.stroke();
    ctx.restore();

    // Distant horizon silhouette / veranda ledge
    ctx.fillStyle = c.horizon;
    ctx.fillRect(0, h - 108, w, 108);

    ctx.strokeStyle = "rgba(212, 168, 83, 0.18)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h - 108);
    ctx.lineTo(w, h - 108);
    ctx.stroke();
  }

  /**
   * Layer 2: Gameplay objects (abacus frame placeholder for active gameplay).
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

    const w = this.logicalWidth;
    const h = this.logicalHeight;

    // Placeholder abacus frame silhouette centered in logical space
    const frameW = 760;
    const frameH = 340;
    const frameX = (w - frameW) / 2;
    const frameY = (h - frameH) / 2 + 12;

    ctx.save();
    ctx.fillStyle = "rgba(18, 34, 42, 0.72)";
    ctx.strokeStyle = "rgba(212, 168, 83, 0.45)";
    ctx.lineWidth = 3;
    this.roundRect(ctx, frameX, frameY, frameW, frameH, 16);
    ctx.fill();
    ctx.stroke();

    // Horizontal rods placeholder
    const rows = 5;
    ctx.strokeStyle = "rgba(143, 169, 179, 0.35)";
    ctx.lineWidth = 2;
    for (let i = 1; i <= rows; i++) {
      const y = frameY + (frameH / (rows + 1)) * i;
      ctx.beginPath();
      ctx.moveTo(frameX + 36, y);
      ctx.lineTo(frameX + frameW - 36, y);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(232, 241, 242, 0.65)";
    ctx.font = '500 20px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `Level ${this.state.selectedLevel} — Gameplay Area (Phase 2)`,
      w / 2,
      frameY - 26
    );
    ctx.restore();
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

    this.drawButton(ctx, cx - 140, 330, 280, 56, "Play", () => {
      this.setScreen(SCREENS.GAMEPLAY);
    });
    this.drawButton(ctx, cx - 140, 404, 280, 56, "Level Select", () => {
      this.setScreen(SCREENS.LEVEL_SELECT);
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
        this.state.selectedLevel = level;
        this.setScreen(SCREENS.GAMEPLAY);
      });
    }

    this.drawButton(ctx, cx - 120, 460, 240, 50, "Back to Menu", () => {
      this.setScreen(SCREENS.MAIN_MENU);
    });
  }

  renderGameplayHUD(ctx) {
    const w = this.logicalWidth;

    ctx.save();
    ctx.fillStyle = GAME_CONFIG.colors.textPrimary;
    ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`Level ${this.state.selectedLevel}`, 36, 44);
    ctx.fillStyle = GAME_CONFIG.colors.accentBrass;
    ctx.fillText(`Score: ${this.state.score}`, 150, 44);
    ctx.restore();

    // Top-right HUD controls
    this.drawButton(ctx, w - 156, 20, 120, 42, "Pause", () => {
      this.setScreen(SCREENS.PAUSE);
    });

    // Small state-preview controls for Phase 2 verification
    this.drawButton(ctx, w - 420, 20, 120, 42, "Victory", () => {
      this.setScreen(SCREENS.VICTORY);
    });
    this.drawButton(ctx, w - 288, 20, 120, 42, "Game Over", () => {
      this.setScreen(SCREENS.GAME_OVER);
    });
  }

  renderPauseOverlay(ctx) {
    this.drawModalCard(ctx, 440, 340, "Paused", "Take a breath while the rain falls.");

    const cx = this.logicalWidth / 2;
    this.drawButton(ctx, cx - 125, 340, 250, 48, "Resume", () => {
      this.setScreen(SCREENS.GAMEPLAY);
    });
    this.drawButton(ctx, cx - 125, 402, 250, 48, "Level Select", () => {
      this.setScreen(SCREENS.LEVEL_SELECT);
    });
    this.drawButton(ctx, cx - 125, 464, 250, 48, "Main Menu", () => {
      this.setScreen(SCREENS.MAIN_MENU);
    });
  }

  renderResultOverlay(ctx, heading, subtitle) {
    this.drawModalCard(ctx, 460, 300, heading, subtitle);

    const cx = this.logicalWidth / 2;
    this.drawButton(ctx, cx - 125, 355, 250, 48, "Play Again", () => {
      this.setScreen(SCREENS.GAMEPLAY);
    });
    this.drawButton(ctx, cx - 125, 417, 250, 48, "Main Menu", () => {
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
