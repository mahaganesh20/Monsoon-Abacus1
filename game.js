/**
 * Monsoon Abacus
 * Phase 3: Hillside Paddy Sluice Environment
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

    // Background ambience & hillside paddy environment data
    this.raindrops = this.createRaindrops();
    this.clouds = this.createClouds();
    this.riceTufts = this.createRiceTufts();
    this.waterRipples = this.createWaterRipples();
    this.rocks = this.createRocks();
    this.waterFlowOffset = 0;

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

    // Overcast monsoon sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, 360);
    sky.addColorStop(0, c.skyTop);
    sky.addColorStop(0.58, c.skyMid);
    sky.addColorStop(1, c.skyBottom);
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

      // Flowing channel water base
      const waterGrad = ctx.createLinearGradient(ch.x, 0, ch.x + ch.w, 0);
      waterGrad.addColorStop(0, "#2f6e7c");
      waterGrad.addColorStop(0.5, "#67bacb");
      waterGrad.addColorStop(1, "#2f6e7c");
      ctx.fillStyle = waterGrad;
      ctx.fillRect(ch.x, ch.y, ch.w, ch.h);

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
    // Diagonal monsoon rain streaks
    ctx.save();
    ctx.strokeStyle = GAME_CONFIG.colors.rain;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const drop of this.raindrops) {
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - drop.length * 0.22, drop.y + drop.length);
    }
    ctx.stroke();
    ctx.restore();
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
