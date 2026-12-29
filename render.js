/**
 * Zombium - Canvas & DOM Renderer
 * Reads game state and handles input, pan/zoom, hover tooltip, audio, and saves.
 */
(function () {
  "use strict";

  const SAVE_STORAGE_KEY = "zombium_save_v1";
  const BASE_TILE_W = 24;
  const BASE_TILE_H = 26;
  const MIN_ZOOM = 0.55;
  const MAX_ZOOM = 2.6;
  const MOVE_COOLDOWN_MS = 250;
  const ACTION_COOLDOWN_MS = 250;
  const CHORD_WINDOW_MS = 85;
  const ENTITY_FADE_MS = 500;

  // Save/Load wrappers required for offline & future Electron compatibility
  function saveGame(data) {
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, data);
      return true;
    } catch (_err) {
      return false;
    }
  }

  function loadGame() {
    try {
      return localStorage.getItem(SAVE_STORAGE_KEY);
    } catch (_err) {
      return null;
    }
  }

  // DOM References
  const canvas = document.getElementById("map-canvas");
  const ctx = canvas.getContext("2d");
  const mapViewport = document.getElementById("map-viewport");
  const hoverTooltip = document.getElementById("hover-tooltip");

  const elClock = document.getElementById("hud-clock");
  const elTurn = document.getElementById("hud-turn");
  const elSector = document.getElementById("hud-sector");
  const elZoomLabel = document.getElementById("zoom-label");
  const elHpBar = document.getElementById("bar-hp");
  const elHpText = document.getElementById("val-hp");
  const elStamBar = document.getElementById("bar-stam");
  const elStamText = document.getElementById("val-stam");
  const elHungerBar = document.getElementById("bar-hunger");
  const elHungerText = document.getElementById("val-hunger");
  const elThirstBar = document.getElementById("bar-thirst");
  const elThirstText = document.getElementById("val-thirst");
  const elKills = document.getElementById("val-kills");
  const elTorchBadge = document.getElementById("badge-torch");
  const elMapHint = document.getElementById("map-hint");
  const elPerfHud = document.getElementById("perf-hud");
  const elHotbar = document.getElementById("hotbar");
  const elContextMenu = document.getElementById("context-menu");
  const elInventory = document.getElementById("inventory-list");
  const elObjective = document.getElementById("objective-text");
  const elLog = document.getElementById("console-log");
  const elCmdForm = document.getElementById("cmd-form");
  const elCmdInput = document.getElementById("cmd-input");

  const btnZoomOut = document.getElementById("btn-zoom-out");
  const btnZoomIn = document.getElementById("btn-zoom-in");
  const btnCenter = document.getElementById("btn-center");
  const elMapModeSelect = document.getElementById("map-mode-select");
  const btnBrailleMode = document.getElementById("btn-braille-mode");
  const btnAudio = document.getElementById("btn-audio");
  const btnSave = document.getElementById("btn-save");
  const btnLoad = document.getElementById("btn-load");
  const btnExport = document.getElementById("btn-export");
  const btnImport = document.getElementById("btn-import");
  const btnNew = document.getElementById("btn-new");
  const fileImport = document.getElementById("file-import");

  const btnActLook = document.getElementById("act-look");
  const btnActTake = document.getElementById("act-take");
  const btnActSearch = document.getElementById("act-search");
  const btnActWait = document.getElementById("act-wait");
  const btnActLight = document.getElementById("act-light");

  const modalBackdrop = document.getElementById("modal-backdrop");
  const modalTitle = document.getElementById("modal-title");
  const modalBody = document.getElementById("modal-body");
  const modalActions = document.getElementById("modal-actions");

  // State & Camera
  let mapMode = "playable"; // "playable" | "mapscii"
  const activeVectorWorld =
    typeof ZombiumMapSCII !== "undefined" && typeof window.MAP_DATA !== "undefined"
      ? ZombiumMapSCII.fromGeoJSON(window.MAP_DATA, "SVELVIK") || ZOMBIUM_DATA.mapsciiWorld
      : ZOMBIUM_DATA.mapsciiWorld;
  const vectorWorldTitle =
    typeof window.MAP_DATA !== "undefined" ? "Svelvik, Norway (MapSCII)" : "Ashford County (MapSCII)";
  let state = ZombiumGame.createInitialState(ZOMBIUM_DATA);
  const camera = {
    offsetX: 0,
    offsetY: 0,
    zoom: 1.25
  };

  let viewWidth = 800;
  let viewHeight = 480;
  let hoverTile = null;
  let lastMouse = { clientX: 0, clientY: 0, inside: false };
  let isPanning = false;
  let panStart = { x: 0, y: 0, ox: 0, oy: 0 };
  let cmdHistory = [];
  let cmdHistoryIdx = -1;
  let deathModalShown = false;
  let lastMoveTime = 0;
  let lastActionTime = 0;
  let nextAttackAllowedAt = 0;
  let activeSwipe = null; // { angle, halfCone, range, startedAt, durationMs }
  const entitySwipes = [];
  let playerDamageFlashUntil = 0;
  const pressedPanKeys = new Set();
  const pressedMoveKeys = new Set();
  let leftShiftDown = false;
  let pendingMoveTimer = null;
  let lastLogSig = "";
  const entityFade = {}; // id -> { alpha, x, y, color, glyph, friendly }
  const perfStats = {
    fps: 0,
    frames: 0,
    lastSampleTs: performance.now(),
    renderMs: 0,
    lastFrameMs: 0
  };

  // Audio (unlocked only after user click/keypress)
  let audioCtx = null;
  let audioEnabled = false;

  function unlockAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(function () {});
    }
  }

  function playTone(freq, duration, type, gainVal) {
    if (!audioEnabled || !audioCtx || audioCtx.state !== "running") return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type || "triangle";
      osc.frequency.value = freq;
      gain.gain.value = gainVal || 0.04;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      const now = audioCtx.currentTime;
      osc.start(now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.stop(now + duration);
    } catch (_err) {
      // Ignore audio failures silently
    }
  }

  function playEventSound(evt) {
    if (!evt) return;
    if (evt === "step") playTone(125, 0.04, "sine", 0.02);
    else if (evt === "door") playTone(180, 0.09, "triangle", 0.035);
    else if (evt === "attack") playTone(150, 0.08, "sawtooth", 0.04);
    else if (evt === "hit") playTone(92, 0.14, "sawtooth", 0.05);
    else if (evt === "loot" || evt === "use") playTone(440, 0.09, "sine", 0.03);
    else if (evt === "click") playTone(560, 0.04, "square", 0.02);
  }

  // Centralized coordinate math (single source of truth)
  function screenToTile(mouseX, mouseY) {
    const tileW = BASE_TILE_W * camera.zoom;
    const tileH = BASE_TILE_H * camera.zoom;
    const tx = Math.floor((mouseX - camera.offsetX) / tileW);
    const ty = Math.floor((mouseY - camera.offsetY) / tileH);
    return { x: tx, y: ty };
  }

  function screenToWorld(mouseX, mouseY) {
    const tileW = BASE_TILE_W * camera.zoom;
    const tileH = BASE_TILE_H * camera.zoom;
    return {
      x: (mouseX - camera.offsetX) / tileW,
      y: (mouseY - camera.offsetY) / tileH
    };
  }

  function updateFacingFromMouse(mx, my) {
    const world = screenToWorld(mx, my);
    const pfx = typeof state.player.fx === "number" ? state.player.fx : state.player.x + 0.5;
    const pfy = typeof state.player.fy === "number" ? state.player.fy : state.player.y + 0.5;
    const angle = Math.atan2(world.y - pfy, world.x - pfx);
    const prev =
      typeof state.player.facingAngle === "number" ? state.player.facingAngle : 0;
    if (Math.abs(angle - prev) > 0.015) {
      ZombiumGame.setFacingAngle(state, ZOMBIUM_DATA, angle);
    }
  }

  function centerCameraOnPlayer() {
    const tileW = BASE_TILE_W * camera.zoom;
    const tileH = BASE_TILE_H * camera.zoom;
    const pfx = typeof state.player.fx === "number" ? state.player.fx : state.player.x + 0.5;
    const pfy = typeof state.player.fy === "number" ? state.player.fy : state.player.y + 0.5;
    camera.offsetX = Math.round(viewWidth / 2 - pfx * tileW);
    camera.offsetY = Math.round(viewHeight / 2 - pfy * tileH);
  }

  function setZoom(nextZoom, anchorX, anchorY) {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    const ax = typeof anchorX === "number" ? anchorX : viewWidth / 2;
    const ay = typeof anchorY === "number" ? anchorY : viewHeight / 2;

    const beforeTileW = BASE_TILE_W * camera.zoom;
    const beforeTileH = BASE_TILE_H * camera.zoom;
    const worldX = (ax - camera.offsetX) / beforeTileW;
    const worldY = (ay - camera.offsetY) / beforeTileH;

    camera.zoom = clamped;

    const afterTileW = BASE_TILE_W * camera.zoom;
    const afterTileH = BASE_TILE_H * camera.zoom;
    camera.offsetX = Math.round(ax - worldX * afterTileW);
    camera.offsetY = Math.round(ay - worldY * afterTileH);

    elZoomLabel.textContent = Math.round(camera.zoom * 100) + "%";
    renderMap();
  }

  function resizeCanvas() {
    const rect = mapViewport.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    viewWidth = Math.max(200, Math.floor(rect.width));
    viewHeight = Math.max(180, Math.floor(rect.height));

    canvas.width = Math.floor(viewWidth * dpr);
    canvas.height = Math.floor(viewHeight * dpr);
    canvas.style.width = viewWidth + "px";
    canvas.style.height = viewHeight + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (camera.offsetX === 0 && camera.offsetY === 0) {
      centerCameraOnPlayer();
    }
    renderMap();
  }

  // In-page modal (replaces alert/confirm/prompt)
  function showModal(options) {
    modalTitle.textContent = options.title || "Notice";
    modalBody.innerHTML = "";
    if (options.contentNode) {
      modalBody.appendChild(options.contentNode);
    } else {
      modalBody.textContent = options.body || "";
    }
    modalActions.innerHTML = "";

    const actions = options.actions || [{ label: "OK", primary: true }];
    actions.forEach(function (act) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = act.label;
      btn.className = "btn" + (act.primary ? " btn-primary" : "") + (act.danger ? " btn-danger" : "");
      btn.addEventListener("click", function () {
        closeModal();
        if (typeof act.onClick === "function") act.onClick();
      });
      modalActions.appendChild(btn);
    });

    modalBackdrop.classList.remove("hidden");
  }

  function closeModal() {
    modalBackdrop.classList.add("hidden");
  }

  // Offscreen sprite cache: pre-renders each 4x4 tile/item/entity once per zoom level
  let spriteCacheKey = "";
  const spriteCache = { tiles: {}, items: {}, entities: {}, player: null, dead: null };

  function renderArtToCanvas(art, fallbackGlyph, w, h, fg, bg, applyVibrance, rowColors) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const octx = c.getContext("2d");
    if (applyVibrance && "filter" in octx) {
      octx.filter = "saturate(1.25) brightness(1.92)";
    }
    if (bg) {
      octx.fillStyle = bg;
      octx.fillRect(0, 0, w, h);
    }
    const subFontSize = Math.max(5, Math.round((h / 4) * 1.15));
    octx.font =
      subFontSize +
      'px "Cascadia Mono", "Consolas", "DejaVu Sans Mono", "Courier New", monospace';
    octx.textAlign = "center";
    octx.textBaseline = "middle";
    octx.fillStyle = fg;

    if (!art || !art.length) {
      octx.fillText(fallbackGlyph || "?", w / 2, h / 2 + 0.5);
    } else {
      const subW = w / 4;
      const subH = h / 4;
      for (let r = 0; r < 4; r++) {
        const row = art[r];
        if (!row) continue;
        octx.fillStyle = rowColors && rowColors[r] ? rowColors[r] : fg;
        for (let cIdx = 0; cIdx < 4; cIdx++) {
          const ch = row[cIdx];
          if (!ch || ch === " ") continue;
          octx.fillText(ch, (cIdx + 0.5) * subW, (r + 0.5) * subH);
        }
      }
    }
    return c;
  }

  function renderCircleSprite(w, h, fill, stroke, eyeColor) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const octx = c.getContext("2d");
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.max(3, Math.min(w, h) * 0.34);
    octx.beginPath();
    octx.arc(cx, cy, r, 0, Math.PI * 2);
    octx.fillStyle = fill;
    octx.fill();
    octx.lineWidth = Math.max(1.25, r * 0.18);
    octx.strokeStyle = stroke;
    octx.stroke();

    if (eyeColor) {
      const eyeR = Math.max(1.1, r * 0.18);
      const eyeOffX = r * 0.34;
      const eyeOffY = r * 0.16;
      octx.fillStyle = eyeColor;
      octx.beginPath();
      octx.arc(cx - eyeOffX, cy - eyeOffY, eyeR, 0, Math.PI * 2);
      octx.arc(cx + eyeOffX, cy - eyeOffY, eyeR, 0, Math.PI * 2);
      octx.fill();
    }
    return c;
  }

  function ensureSpriteCache(w, h) {
    const key = w + "x" + h;
    if (key === spriteCacheKey) return;
    spriteCacheKey = key;
    spriteCache.tiles = {};
    spriteCache.items = {};
    spriteCache.entities = {};

    Object.keys(ZOMBIUM_DATA.tiles).forEach(function (ch) {
      const def = ZOMBIUM_DATA.tiles[ch];
      spriteCache.tiles[ch] = renderArtToCanvas(
        def.art,
        def.glyph,
        w,
        h,
        def.fg,
        def.bg,
        true,
        def.rowColors
      );
    });
    Object.keys(ZOMBIUM_DATA.items).forEach(function (id) {
      const def = ZOMBIUM_DATA.items[id];
      spriteCache.items[id] = renderArtToCanvas(def.art, def.glyph, w, h, def.color, null, false);
    });
    // Simple clear circles for zombies/creatures and player (red eyes on runners, black on shamblers)
    spriteCache.entities.shambler = renderCircleSprite(w, h, "#6fd45b", "#1f471a", "#0d0f10");
    spriteCache.entities.runner = renderCircleSprite(w, h, "#3fb950", "#b83b32", "#ff3b30");
    spriteCache.entities.survivor = renderCircleSprite(w, h, "#6ec4e8", "#18465c", null);
    spriteCache.player = renderCircleSprite(w, h, "#f7f3d6", "#d6b05c");
    spriteCache.dead = renderCircleSprite(w, h, "#ff7b72", "#5c1a1a");
  }

  // Canvas Map Renderer (fast cached drawImage blits)
  function renderMap() {
    const _renderStart = performance.now();

    if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
      ZombiumMapSCII.render(ctx, viewWidth, viewHeight, activeVectorWorld);
      const info = ZombiumMapSCII.getCameraInfo();
      elZoomLabel.textContent = info.zoom.toFixed(info.zoom < 1 ? 2 : 1) + "x";
      perfStats.renderMs = performance.now() - _renderStart;
      return;
    }

    ctx.fillStyle = "#0b0e11";
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    const tileW = BASE_TILE_W * camera.zoom;
    const tileH = BASE_TILE_H * camera.zoom;
    const drawW = Math.ceil(tileW);
    const drawH = Math.ceil(tileH);
    ensureSpriteCache(drawW, drawH);

    const startCol = Math.max(0, Math.floor(-camera.offsetX / tileW) - 1);
    const endCol = Math.min(
      state.width - 1,
      Math.ceil((viewWidth - camera.offsetX) / tileW) + 1
    );
    const startRow = Math.max(0, Math.floor(-camera.offsetY / tileH) - 1);
    const endRow = Math.min(
      state.height - 1,
      Math.ceil((viewHeight - camera.offsetY) / tileH) + 1
    );

    // Draw base terrain tiles from offscreen cache (zero per-frame ctx.filter!)
    for (let y = startRow; y <= endRow; y++) {
      for (let x = startCol; x <= endCol; x++) {
        const k = x + "," + y;
        const isVisible = Boolean(state.visible[k]);
        const isExplored = Boolean(state.explored[k]);
        if (!isExplored) continue;

        const ch = state.map[y][x];
        const sprite = spriteCache.tiles[ch] || spriteCache.tiles["."];
        const sx = Math.round(camera.offsetX + x * tileW);
        const sy = Math.round(camera.offsetY + y * tileH);

        ctx.drawImage(sprite, sx, sy, drawW, drawH);

        if (isVisible) {
          const dist = Math.hypot(x - state.player.x, y - state.player.y);
          ctx.fillStyle =
            state.player.flashlightOn && dist <= 5.5
              ? "rgba(255, 232, 148, 0.03)"
              : "rgba(255, 255, 255, 0.015)";
          ctx.fillRect(sx, sy, drawW, drawH);
        } else {
          ctx.fillStyle = "rgba(8, 11, 16, 0.11)";
          ctx.fillRect(sx, sy, drawW, drawH);
        }
      }
    }

    // Draw ground items from cache
    for (let i = 0; i < state.groundItems.length; i++) {
      const g = state.groundItems[i];
      if (!state.visible[g.x + "," + g.y]) continue;
      const itemSprite = spriteCache.items[g.itemId];
      if (!itemSprite) continue;
      const sx = Math.round(camera.offsetX + g.x * tileW);
      const sy = Math.round(camera.offsetY + g.y * tileH);
      ctx.drawImage(itemSprite, sx, sy, drawW, drawH);
    }

    // Draw entities (visible at full alpha; out-of-cone creatures fade out at last-seen tile)
    const aliveIds = {};
    for (let i = 0; i < state.entities.length; i++) {
      const e = state.entities[i];
      aliveIds[e.id] = true;
      if (state.visible[e.x + "," + e.y]) {
        entityFade[e.id] = {
          alpha: 1,
          x: e.x,
          y: e.y,
          fx: typeof e.fx === "number" ? e.fx : e.x + 0.5,
          fy: typeof e.fy === "number" ? e.fy : e.y + 0.5,
          kind: e.kind
        };
      }
    }

    Object.keys(entityFade).forEach(function (id) {
      const f = entityFade[id];
      if (!f || f.alpha <= 0.01) {
        delete entityFade[id];
        return;
      }
      if (!aliveIds[id] && state.visible[f.x + "," + f.y]) {
        delete entityFade[id];
        return;
      }
      const entSprite = spriteCache.entities[f.kind];
      if (!entSprite) return;
      const efx = typeof f.fx === "number" ? f.fx : f.x + 0.5;
      const efy = typeof f.fy === "number" ? f.fy : f.y + 0.5;
      const sx = camera.offsetX + (efx - 0.5) * tileW;
      const sy = camera.offsetY + (efy - 0.5) * tileH;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, f.alpha));
      ctx.drawImage(entSprite, sx, sy, drawW, drawH);
      ctx.restore();
    });

    // Draw Player (smooth continuous position)
    const pfx = typeof state.player.fx === "number" ? state.player.fx : state.player.x + 0.5;
    const pfy = typeof state.player.fy === "number" ? state.player.fy : state.player.y + 0.5;
    const px = camera.offsetX + (pfx - 0.5) * tileW;
    const py = camera.offsetY + (pfy - 0.5) * tileH;
    ctx.drawImage(
      state.gameOver ? spriteCache.dead : spriteCache.player,
      px,
      py,
      drawW,
      drawH
    );

    // Red flash overlay when player takes damage
    if (performance.now() < playerDamageFlashUntil) {
      const cx = px + tileW / 2;
      const cy = py + tileH / 2;
      const r = Math.max(3, Math.min(drawW, drawH) * 0.36);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 55, 45, 0.65)";
      ctx.fill();
      ctx.restore();
    }

    // Ambient day/night lighting overlay fading around sunrise/sunset
    const dlInfo = ZombiumGame.getDaylightInfo(state, ZOMBIUM_DATA);
    const darkness = 1 - dlInfo.daylight; // 0 = full day, 1 = full night
    const isTwilight = dlInfo.phase === "Sunrise" || dlInfo.phase === "Sunset";
    const twilightWeight = isTwilight ? Math.sin(dlInfo.daylight * Math.PI) : 0;

    if (dlInfo.daylight > 0.05) {
      // Subtle warm sunlit lift in daytime so day vs night is clearly distinct
      ctx.fillStyle = "rgba(255, 240, 200, " + (dlInfo.daylight * 0.065).toFixed(3) + ")";
      ctx.fillRect(0, 0, viewWidth, viewHeight);
    }

    if (darkness > 0.01) {
      // Strong cool blue-black tint at night so darkness is unmistakable
      const nightAlpha = darkness * 0.72;
      ctx.fillStyle = "rgba(3, 6, 16, " + nightAlpha.toFixed(3) + ")";
      ctx.fillRect(0, 0, viewWidth, viewHeight);

      // Soft, muted peach-amber sunrise/sunset twilight fade
      if (twilightWeight > 0.02) {
        const warmAlpha = twilightWeight * 0.14;
        ctx.fillStyle = "rgba(218, 152, 110, " + warmAlpha.toFixed(3) + ")";
        ctx.fillRect(0, 0, viewWidth, viewHeight);
      }

      // Soft flashlight radial glow around player when daylight <= 75%
      const hasTorch = state.player.inventory.indexOf("flashlight") !== -1;
      if (dlInfo.daylight <= 0.75 && hasTorch && state.player.flashlightOn) {
        const cx = px + tileW / 2;
        const cy = py + tileH / 2;
        const grad = ctx.createRadialGradient(
          cx,
          cy,
          tileW * 0.4,
          cx,
          cy,
          tileW * 8.5
        );
        grad.addColorStop(0, "rgba(255, 230, 155, " + (0.26 * darkness).toFixed(3) + ")");
        grad.addColorStop(0.55, "rgba(255, 210, 125, " + (0.09 * darkness).toFixed(3) + ")");
        grad.addColorStop(1, "rgba(255, 210, 125, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, viewWidth, viewHeight);
      }
    }

    // Exterior tile-edge border along the outer perimeter of the viewcone
    ctx.save();
    ctx.strokeStyle = "rgba(235, 240, 246, 0.34)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let y = startRow; y <= endRow; y++) {
      for (let x = startCol; x <= endCol; x++) {
        if (!state.visible[x + "," + y]) continue;
        const sx = Math.round(camera.offsetX + x * tileW) + 0.5;
        const sy = Math.round(camera.offsetY + y * tileH) + 0.5;
        const ex = sx + Math.ceil(tileW);
        const ey = sy + Math.ceil(tileH);

        if (!state.visible[x + "," + (y - 1)]) {
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, sy);
        }
        if (!state.visible[x + "," + (y + 1)]) {
          ctx.moveTo(sx, ey);
          ctx.lineTo(ex, ey);
        }
        if (!state.visible[(x - 1) + "," + y]) {
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx, ey);
        }
        if (!state.visible[(x + 1) + "," + y]) {
          ctx.moveTo(ex, sy);
          ctx.lineTo(ex, ey);
        }
      }
    }
    ctx.stroke();
    ctx.restore();

    // Zombie attack swipe arcs (matching zombie attack range 0.95)
    const nowPerf = performance.now();
    for (let i = entitySwipes.length - 1; i >= 0; i--) {
      const sw = entitySwipes[i];
      const elapsed = nowPerf - sw.startedAt;
      if (elapsed >= sw.durationMs) {
        entitySwipes.splice(i, 1);
        continue;
      }
      const progress = Math.max(0, Math.min(1, elapsed / sw.durationMs));
      const sx = camera.offsetX + sw.fx * tileW;
      const sy = camera.offsetY + sw.fy * tileH;
      const rad = sw.range * ((tileW + tileH) / 2);
      const startAngle = sw.angle + sw.halfCone;
      const endAngle = startAngle - sw.halfCone * 2 * progress;
      const alpha = (1 - progress * 0.65) * 0.55;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.arc(sx, sy, rad, startAngle, endAngle, true);
      ctx.closePath();
      ctx.fillStyle = sw.color + " " + alpha.toFixed(3) + ")";
      ctx.fill();
      ctx.restore();
    }

    // Counter-clockwise 60-degree melee swipe arc (100ms)
    if (activeSwipe) {
      const elapsed = performance.now() - activeSwipe.startedAt;
      if (elapsed >= activeSwipe.durationMs) {
        activeSwipe = null;
      } else {
        const progress = Math.max(0, Math.min(1, elapsed / activeSwipe.durationMs));
        const cx = px + tileW / 2;
        const cy = py + tileH / 2;
        const rad = activeSwipe.range * ((tileW + tileH) / 2);
        const startAngle = activeSwipe.angle + activeSwipe.halfCone;
        const endAngle = startAngle - activeSwipe.halfCone * 2 * progress;
        const alpha = (1 - progress * 0.65) * 0.55;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, rad, startAngle, endAngle, true); // true = counter-clockwise
        ctx.closePath();
        ctx.fillStyle = "rgba(255, 244, 210, " + alpha.toFixed(3) + ")";
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, " + Math.min(1, alpha * 1.4).toFixed(3) + ")";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(endAngle) * rad, cy + Math.sin(endAngle) * rad);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw subtle hover reticle
    if (hoverTile && hoverTile.x >= 0 && hoverTile.y >= 0 && hoverTile.x < state.width && hoverTile.y < state.height) {
      const hx = Math.round(camera.offsetX + hoverTile.x * tileW);
      const hy = Math.round(camera.offsetY + hoverTile.y * tileH);
      ctx.strokeStyle = "#d6b05c";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(hx + 0.75, hy + 0.75, Math.max(1, tileW - 1.5), Math.max(1, tileH - 1.5));
    }

    perfStats.renderMs = performance.now() - _renderStart;
  }

  function updatePerfHud() {
    if (!elPerfHud) return;
    if (!state.debugShowPerf) {
      elPerfHud.classList.add("hidden");
      return;
    }
    elPerfHud.classList.remove("hidden");
    const visCount = Object.keys(state.visible).length;
    const expCount = Object.keys(state.explored).length;
    const totalTiles = state.width * state.height;
    elPerfHud.textContent =
      "FPS:      " + perfStats.fps + "\n" +
      "Frame:    " + perfStats.lastFrameMs.toFixed(1) + " ms\n" +
      "Render:   " + perfStats.renderMs.toFixed(2) + " ms\n" +
      "Visible:  " + visCount + " / " + totalTiles + "\n" +
      "Explored: " + expCount + " / " + totalTiles + "\n" +
      "Entities: " + state.entities.length + "\n" +
      "Zoom:     " + Math.round(camera.zoom * 100) + "%";
  }

  // DOM Panel Renderer (Order: time · date · day · turn)
  function renderUI() {
    const dlInfo = ZombiumGame.getDaylightInfo(state, ZOMBIUM_DATA);
    elClock.textContent =
      ZombiumGame.formatClock(state.minutes) +
      " (" +
      dlInfo.phase +
      ") · " +
      dlInfo.dateText +
      " · Day " +
      state.day;
    elClock.title =
      "Sunrise: " +
      dlInfo.riseText +
      " · Sunset: " +
      dlInfo.setText +
      " (Standard Time, no DST) · Daylight: " +
      Math.round(dlInfo.daylight * 100) +
      "% · Scale: " +
      (typeof state.timeScale === "number" ? state.timeScale : 24) +
      " game hrs/real hr · Cooldown: " +
      (typeof state.moveCooldownMs === "number" ? state.moveCooldownMs : MOVE_COOLDOWN_MS) +
      "ms";
    if (elTurn) elTurn.textContent = "Turn " + state.turn;
    elSector.textContent = state.sectorName;
    elZoomLabel.textContent = Math.round(camera.zoom * 100) + "%";

    const inf = state.player.infinite || {};
    updateBar(elHpBar, elHpText, state.player.hp, state.player.maxHp, inf.hp);
    updateBar(elStamBar, elStamText, state.player.stamina, state.player.maxStamina, inf.stamina);
    updateBar(elHungerBar, elHungerText, state.player.hunger, state.player.maxHunger, inf.hunger);
    updateBar(elThirstBar, elThirstText, state.player.thirst, state.player.maxThirst, inf.thirst);
    elKills.textContent = String(state.player.kills);

    if (elMapHint) {
      elMapHint.textContent = state.debugClickTeleport
        ? "DEBUG TP ACTIVE: Left-click any tile to teleport · Right-drag: Pan · Type 'debug tp' to exit"
        : "WASD/Arrows: Move · Wheel: Zoom · Right-drag / Shift+drag: Pan · Hover: Inspect";
      elMapHint.classList.toggle("hint-debug", Boolean(state.debugClickTeleport));
    }

    const hasTorch = state.player.inventory.indexOf("flashlight") !== -1;
    elTorchBadge.textContent =
      hasTorch && state.player.flashlightOn ? "Torch: ON" : "Torch: OFF";
    elTorchBadge.className =
      "badge " + (hasTorch && state.player.flashlightOn ? "badge-on" : "badge-off");

    elObjective.textContent = ZOMBIUM_DATA.objectiveText;

    // Hotbar / equipped inventory slots (bottom-left of map)
    if (elHotbar) {
      elHotbar.innerHTML = "";
      const HOTBAR_SLOTS = 6;
      const hotbar = Array.isArray(state.player.hotbar)
        ? state.player.hotbar
        : [null, null, null, null, null, null];
      for (let s = 0; s < HOTBAR_SLOTS; s++) {
        const slotEl = document.createElement("button");
        slotEl.type = "button";
        const invIdx = hotbar[s];
        const itemId =
          invIdx !== null && invIdx >= 0 && invIdx < state.player.inventory.length
            ? state.player.inventory[invIdx]
            : null;
        const def = itemId ? ZOMBIUM_DATA.items[itemId] : null;
        const isActive = state.player.equippedSlot === s;
        slotEl.className = "hotbar-slot" + (isActive ? " active" : "");

        const num = document.createElement("span");
        num.className = "hotbar-num";
        num.textContent = String(s + 1);
        slotEl.appendChild(num);

        const label = document.createElement("span");
        label.className = "hotbar-label";
        label.textContent = def ? def.name : "Empty";
        if (def) label.style.color = def.color;
        slotEl.appendChild(label);

        (function (slotIdx) {
          slotEl.addEventListener("click", function () {
            unlockAudio();
            ZombiumGame.toggleEquipSlot(state, ZOMBIUM_DATA, slotIdx);
            slotEl.blur();
            postAction();
          });
        })(s);

        elHotbar.appendChild(slotEl);
      }
    }

    // Inventory list
    elInventory.innerHTML = "";
    if (state.player.inventory.length === 0) {
      const empty = document.createElement("div");
      empty.className = "inv-empty";
      empty.textContent = "Pack is empty.";
      elInventory.appendChild(empty);
    } else {
      state.player.inventory.forEach(function (itemId, idx) {
        const def = ZOMBIUM_DATA.items[itemId] || { name: itemId, glyph: "?", color: "#ccc", desc: "" };
        const row = document.createElement("div");
        row.className = "inv-item";
        row.title = def.desc;

        const name = document.createElement("span");
        name.className = "inv-name";
        name.innerHTML =
          '<span class="inv-glyph" style="color:' +
          def.color +
          '">' +
          def.glyph +
          "</span> " +
          def.name;

        const actions = document.createElement("span");
        actions.className = "inv-actions";

        const hotbarArr = Array.isArray(state.player.hotbar) ? state.player.hotbar : [];
        const onHotbar = hotbarArr.indexOf(idx) !== -1;
        const equipBtn = document.createElement("button");
        equipBtn.type = "button";
        equipBtn.className = "btn btn-xs" + (onHotbar ? " btn-primary" : "");
        equipBtn.textContent = onHotbar ? "Unequip" : "Equip";
        equipBtn.addEventListener("click", function () {
          unlockAudio();
          ZombiumGame.toggleInventoryHotbar(state, ZOMBIUM_DATA, idx);
          postAction();
        });
        actions.appendChild(equipBtn);

        const useBtn = document.createElement("button");
        useBtn.type = "button";
        useBtn.className = "btn btn-xs";
        useBtn.textContent = itemId === "flashlight" ? "Toggle" : "Use";
        useBtn.addEventListener("click", function () {
          unlockAudio();
          ZombiumGame.useItem(state, ZOMBIUM_DATA, idx);
          postAction();
        });

        const dropBtn = document.createElement("button");
        dropBtn.type = "button";
        dropBtn.className = "btn btn-xs btn-muted";
        dropBtn.textContent = "Drop";
        dropBtn.addEventListener("click", function () {
          unlockAudio();
          ZombiumGame.dropItem(state, ZOMBIUM_DATA, idx);
          postAction();
        });

        actions.appendChild(useBtn);
        actions.appendChild(dropBtn);
        row.appendChild(name);
        row.appendChild(actions);
        elInventory.appendChild(row);
      });
    }

    // Console log: preserve scroll position when user scrolled up to read history
    const tailSig = state.log
      .slice(-3)
      .map(function (e) { return e.turn + ":" + e.text + ":" + (e.count || 1); })
      .join("||");
    const sig = state.log.length + "|" + tailSig;
    if (sig !== lastLogSig) {
      lastLogSig = sig;
      const wasNearBottom =
        elLog.scrollHeight - elLog.scrollTop - elLog.clientHeight < 28;
      const prevScrollTop = elLog.scrollTop;

      elLog.innerHTML = "";
      state.log.forEach(function (entry) {
        const line = document.createElement("div");
        line.className = "log-line log-" + (entry.kind || "info");
        line.textContent = entry.text;
        if (entry.count && entry.count > 1) {
          const countBadge = document.createElement("span");
          countBadge.className = "log-repeat";
          countBadge.textContent = " [x" + Math.min(99, entry.count) + "]";
          line.appendChild(countBadge);
        }
        elLog.appendChild(line);
      });

      if (wasNearBottom) {
        elLog.scrollTop = elLog.scrollHeight;
      } else {
        elLog.scrollTop = prevScrollTop;
      }
    }
  }

  function updateBar(barEl, textEl, val, max, isInf) {
    if (isInf) {
      barEl.style.width = "100%";
      textEl.textContent = "INF";
      barEl.classList.add("bar-inf");
      return;
    }
    barEl.classList.remove("bar-inf");
    const safeVal = Math.max(0, Math.round(val));
    const safeMax = Math.max(1, Math.round(max));
    const pct = Math.max(0, Math.min(100, Math.round((safeVal / safeMax) * 100)));
    barEl.style.width = pct + "%";
    textEl.textContent = safeVal + "/" + safeMax;
  }

  // Always-present cursor tooltip removed (info now lives in right-click context menu)
  function updateTooltip() {
    hoverTooltip.classList.remove("visible");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function postAction() {
    if (state.lastEvent === "revive" || !state.gameOver) {
      deathModalShown = false;
    }
    if (state.lastEvent === "hit") {
      playerDamageFlashUntil = performance.now() + 180;
      centerCameraOnPlayer();
    }
    if (Array.isArray(state.pendingSwipes) && state.pendingSwipes.length > 0) {
      const nowSwipe = performance.now();
      while (state.pendingSwipes.length > 0) {
        const s = state.pendingSwipes.shift();
        s.startedAt = nowSwipe;
        entitySwipes.push(s);
      }
    }
    playEventSound(state.lastEvent);
    renderMap();
    renderUI();
    updateTooltip();
    if (state.lastEvent === "gameover" && !deathModalShown) {
      deathModalShown = true;
      showModal({
        title: "You Died",
        body:
          (state.deathReason ? state.deathReason + ". " : "") +
          "You survived until Day " + state.day + " (" + state.player.kills + " infected killed).",
        actions: [
          {
            label: "Start New Run",
            primary: true,
            onClick: function () {
              state = ZombiumGame.createInitialState(ZOMBIUM_DATA);
              deathModalShown = false;
              centerCameraOnPlayer();
              postAction();
            }
          },
          { label: "Inspect Map" }
        ]
      });
    }
  }

  // Event Wiring
  canvas.addEventListener("mousemove", function (e) {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    lastMouse.clientX = e.clientX;
    lastMouse.clientY = e.clientY;
    lastMouse.inside = true;

    if (isPanning) {
      if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
        const dx = e.clientX - panStart.x;
        const dy = e.clientY - panStart.y;
        panStart.x = e.clientX;
        panStart.y = e.clientY;
        ZombiumMapSCII.panByPixels(dx, dy);
        renderMap();
        return;
      }
      camera.offsetX = Math.round(panStart.ox + (e.clientX - panStart.x));
      camera.offsetY = Math.round(panStart.oy + (e.clientY - panStart.y));
      renderMap();
      hoverTooltip.classList.remove("visible");
      return;
    }

    if (mapMode === "mapscii") return;

    hoverTile = screenToTile(mx, my);
    if (
      contextMenuTile &&
      (!hoverTile || hoverTile.x !== contextMenuTile.x || hoverTile.y !== contextMenuTile.y)
    ) {
      hideContextMenu();
    }
    updateFacingFromMouse(mx, my);
    renderMap();
    updateTooltip();
  });

  canvas.addEventListener("mouseleave", function () {
    lastMouse.inside = false;
    hoverTile = null;
    isPanning = false;
    hoverTooltip.classList.remove("visible");
    renderMap();
  });

  let rightClickStart = null;
  let contextMenuTile = null;

  function hideContextMenu() {
    contextMenuTile = null;
    if (elContextMenu) elContextMenu.classList.add("hidden");
  }

  function showContextMenu(clientX, clientY, tile) {
    if (!elContextMenu || !tile) return;
    contextMenuTile = { x: tile.x, y: tile.y };
    const info = ZombiumGame.getTileInfo(state, ZOMBIUM_DATA, tile.x, tile.y);
    if (!info) return;

    let html =
      '<div class="tt-header">' +
      '<span class="tt-title">' + escapeHtml(info.title) + "</span>" +
      '<span class="tt-coords">[' + info.x + ", " + info.y + "]</span></div>" +
      '<div class="cm-desc">' + escapeHtml(info.desc) + "</div>";

    if (info.visibility === "memory") {
      html += '<div class="tt-tag tt-muted">Last remembered</div>';
    } else if (info.walkable === false) {
      html += '<div class="tt-tag tt-warn">Blocked</div>';
    }

    if (info.entity) {
      html +=
        '<div class="tt-section">' +
        '<strong class="' + (info.entity.friendly ? "tt-good" : "tt-danger") + '">' +
        escapeHtml(info.entity.name) + "</strong> (" +
        info.entity.hp + "/" + info.entity.maxHp + " HP)<br>" +
        '<span class="tt-sub">' + escapeHtml(info.entity.desc) + "</span></div>";
    }

    if (info.items && info.items.length > 0) {
      html +=
        '<div class="tt-section tt-loot">Loot: ' +
        info.items.map(function (it) { return escapeHtml(it.name); }).join(", ") +
        "</div>";
    }

    if (state.debugMenuInfo) {
      html +=
        '<div class="cm-meta">' +
        "Walkable: " + String(info.walkable) + "<br>" +
        "Opaque: " + String(info.opaque) +
        "</div>";
    }

    elContextMenu.innerHTML = html;
    elContextMenu.classList.remove("hidden");

    const rect = elContextMenu.getBoundingClientRect();
    let x = clientX + 6;
    let y = clientY + 6;
    if (x + rect.width + 8 > window.innerWidth) x = clientX - rect.width - 6;
    if (y + rect.height + 8 > window.innerHeight) y = clientY - rect.height - 6;
    elContextMenu.style.left = Math.max(8, x) + "px";
    elContextMenu.style.top = Math.max(8, y) + "px";
  }

  function triggerAttack(targetTile) {
    const now = performance.now();
    if (now < nextAttackAllowedAt) return;
    const res = ZombiumGame.attackWithEquipped(state, ZOMBIUM_DATA, targetTile);
    if (res && res.cooldownMs) {
      nextAttackAllowedAt = now + res.cooldownMs;
    }
    if (res && res.swipe) {
      activeSwipe = {
        angle: res.swipe.angle,
        halfCone: res.swipe.halfCone,
        range: res.swipe.range,
        startedAt: now,
        durationMs: res.swipe.durationMs || 100
      };
    }
    postAction();
  }

  let leftClickStart = null;

  function showVectorFeaturePopup(clientX, clientY, feat) {
    if (!feat || !elContextMenu) return;
    const props = feat.props || {};
    const keys = Object.keys(props);
    let rowsHtml = "";
    for (let i = 0; i < keys.length; i++) {
      rowsHtml +=
        "<div><strong>" +
        escapeHtml(keys[i]) +
        ":</strong> " +
        escapeHtml(String(props[keys[i]])) +
        "</div>";
    }
    elContextMenu.innerHTML =
      '<div class="cm-title">' + escapeHtml(feat.title || "Feature") + "</div>" +
      '<div class="cm-desc">' + (rowsHtml || "No additional tags.") + "</div>";
    elContextMenu.classList.remove("hidden");

    const cmRect = elContextMenu.getBoundingClientRect();
    let x = clientX + 8;
    let y = clientY + 8;
    if (x + cmRect.width + 8 > window.innerWidth) x = clientX - cmRect.width - 8;
    if (y + cmRect.height + 8 > window.innerHeight) y = clientY - cmRect.height - 8;
    elContextMenu.style.left = Math.max(8, x) + "px";
    elContextMenu.style.top = Math.max(8, y) + "px";
  }

  canvas.addEventListener("mousedown", function (e) {
    unlockAudio();
    hideContextMenu();
    if (mapMode === "mapscii") {
      if (e.button === 0) {
        leftClickStart = { x: e.clientX, y: e.clientY };
      } else if (e.button === 2) {
        rightClickStart = { x: e.clientX, y: e.clientY };
      }
      if (e.button === 0 || e.button === 1 || e.button === 2) {
        isPanning = true;
        panStart = { x: e.clientX, y: e.clientY, ox: 0, oy: 0 };
        e.preventDefault();
      }
      return;
    }
    if (e.button === 2) {
      rightClickStart = { x: e.clientX, y: e.clientY };
      isPanning = true;
      panStart = { x: e.clientX, y: e.clientY, ox: camera.offsetX, oy: camera.offsetY };
      e.preventDefault();
      return;
    }
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      isPanning = true;
      panStart = { x: e.clientX, y: e.clientY, ox: camera.offsetX, oy: camera.offsetY };
      e.preventDefault();
      return;
    }
    if (e.button === 0) {
      const rect = canvas.getBoundingClientRect();
      const target = screenToTile(e.clientX - rect.left, e.clientY - rect.top);
      if (state.debugClickTeleport) {
        ZombiumGame.teleportPlayer(state, ZOMBIUM_DATA, target.x, target.y);
        postAction();
      } else {
        triggerAttack(target);
      }
    }
  });

  window.addEventListener("mouseup", function (e) {
    if (e.button === 0 && leftClickStart && mapMode === "mapscii") {
      const movedDist = Math.hypot(
        e.clientX - leftClickStart.x,
        e.clientY - leftClickStart.y
      );
      leftClickStart = null;
      if (movedDist < 6 && typeof ZombiumMapSCII !== "undefined") {
        const rect = canvas.getBoundingClientRect();
        ZombiumMapSCII.teleportPlayerToScreen(
          e.clientX - rect.left,
          e.clientY - rect.top,
          viewWidth,
          viewHeight,
          activeVectorWorld
        );
        renderMap();
      }
    }
    if (e.button === 2 && rightClickStart) {
      const movedDist = Math.hypot(
        e.clientX - rightClickStart.x,
        e.clientY - rightClickStart.y
      );
      rightClickStart = null;
      if (movedDist < 6) {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
          const feat = ZombiumMapSCII.pickFeatureAtScreen(
            mx,
            my,
            viewWidth,
            viewHeight,
            activeVectorWorld
          );
          if (feat) {
            showVectorFeaturePopup(e.clientX, e.clientY, feat);
          }
        } else {
          const tile = screenToTile(mx, my);
          showContextMenu(e.clientX, e.clientY, tile);
        }
      }
    }
    if (isPanning) {
      isPanning = false;
      updateTooltip();
    }
  });

  canvas.addEventListener("dblclick", function (e) {
    if (mapMode !== "mapscii" || typeof ZombiumMapSCII === "undefined") return;
    const rect = canvas.getBoundingClientRect();
    const feat = ZombiumMapSCII.pickFeatureAtScreen(
      e.clientX - rect.left,
      e.clientY - rect.top,
      viewWidth,
      viewHeight,
      activeVectorWorld
    );
    if (feat) {
      showVectorFeaturePopup(e.clientX, e.clientY, feat);
    }
  });

  window.addEventListener("click", function (e) {
    if (elContextMenu && !elContextMenu.classList.contains("hidden")) {
      if (!elContextMenu.contains(e.target)) {
        hideContextMenu();
      }
    }
    // Blur clicked UI buttons so keyboard movement never gets trapped on a button
    if (e.target && e.target.tagName === "BUTTON") {
      e.target.blur();
    }
  });

  canvas.addEventListener("contextmenu", function (e) {
    e.preventDefault();
  });

  canvas.addEventListener(
    "wheel",
    function (e) {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
        const info = ZombiumMapSCII.getCameraInfo();
        // 1/4 original scroll zoom speed (4.5% per notch instead of 18%)
        const factor = e.deltaY < 0 ? 1.045 : 1 / 1.045;
        ZombiumMapSCII.setZoom(info.zoom * factor, mx, my, viewWidth, viewHeight);
        renderMap();
        return;
      }
      const delta = e.deltaY < 0 ? 0.035 : -0.035;
      setZoom(camera.zoom + delta, mx, my);
      hoverTile = screenToTile(mx, my);
      updateTooltip();
    },
    { passive: false }
  );

  const moveKeyMap = {
    w: [0, -1],
    W: [0, -1],
    k: [0, -1],
    s: [0, 1],
    S: [0, 1],
    j: [0, 1],
    a: [-1, 0],
    A: [-1, 0],
    h: [-1, 0],
    d: [1, 0],
    D: [1, 0],
    l: [1, 0],
    y: [-1, -1],
    u: [1, -1],
    b: [-1, 1],
    n: [1, 1]
  };
  const panKeySet = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

  function computeChordVector() {
    let dx = 0;
    let dy = 0;
    pressedMoveKeys.forEach(function (k) {
      const vec = moveKeyMap[k];
      if (!vec) return;
      dx += vec[0];
      dy += vec[1];
    });
    return { dx: Math.sign(dx), dy: Math.sign(dy) };
  }

  function getEffectiveCooldown() {
    return typeof state.moveCooldownMs === "number"
      ? state.moveCooldownMs
      : MOVE_COOLDOWN_MS;
  }

  function executeMoveVector(dx, dy) {
    if (dx === 0 && dy === 0) return;
    const now = Date.now();
    if (now - lastMoveTime < getEffectiveCooldown()) return;
    const res = ZombiumGame.movePlayer(state, ZOMBIUM_DATA, dx, dy);
    if (res && res.ok) {
      lastMoveTime = now;
    }
    centerCameraOnPlayer();
    postAction();
  }

  function canRunRepeatableAction() {
    const now = Date.now();
    if (now - lastActionTime < getEffectiveCooldown()) return false;
    lastActionTime = now;
    return true;
  }

  window.addEventListener("keyup", function (e) {
    if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift") leftShiftDown = false;
    pressedPanKeys.delete(e.key);
    pressedMoveKeys.delete(e.key);
    pressedMoveKeys.delete(e.key.toLowerCase());
    pressedMoveKeys.delete(e.key.toUpperCase());
  });

  window.addEventListener("blur", function () {
    leftShiftDown = false;
    pressedPanKeys.clear();
    pressedMoveKeys.clear();
    if (pendingMoveTimer) {
      clearTimeout(pendingMoveTimer);
      pendingMoveTimer = null;
    }
  });

  // Keyboard controls
  window.addEventListener("keydown", function (e) {
    unlockAudio();
    if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift") leftShiftDown = true;

    if (e.key === "Escape") {
      hideContextMenu();
      if (!modalBackdrop.classList.contains("hidden")) {
        closeModal();
        return;
      }
      if (document.activeElement === elCmdInput) {
        elCmdInput.blur();
      }
      return;
    }

    // Do not hijack typing inside the command input
    if (document.activeElement === elCmdInput) {
      return;
    }

    if (e.key === "Enter" || e.key === "/") {
      e.preventDefault();
      elCmdInput.focus();
      return;
    }

    if (panKeySet.has(e.key)) {
      e.preventDefault();
      pressedPanKeys.add(e.key);
      return;
    }

    if (moveKeyMap[e.key]) {
      e.preventDefault();
      pressedMoveKeys.add(e.key);
      return;
    }

    // Number keys 1-6 equip/unequip hotbar slots
    if (e.key >= "1" && e.key <= "6") {
      const slotIdx = parseInt(e.key, 10) - 1;
      ZombiumGame.toggleEquipSlot(state, ZOMBIUM_DATA, slotIdx);
      postAction();
      return;
    }

    if (e.key === " ") {
      e.preventDefault();
      triggerAttack(hoverTile);
    } else if (e.key === ".") {
      e.preventDefault();
      if (!canRunRepeatableAction()) return;
      ZombiumGame.waitTurn(state, ZOMBIUM_DATA);
      postAction();
    } else if (e.key === "e" || e.key === "E") {
      if (!canRunRepeatableAction()) return;
      if (hoverTile) {
        ZombiumGame.interactAtTile(state, ZOMBIUM_DATA, hoverTile.x, hoverTile.y);
      } else {
        ZombiumGame.interactAtTile(state, ZOMBIUM_DATA, state.player.x, state.player.y);
      }
      postAction();
    } else if (e.key === "g" || e.key === "G") {
      if (!canRunRepeatableAction()) return;
      ZombiumGame.pickupItem(state, ZOMBIUM_DATA);
      postAction();
    } else if (e.key === "f" || e.key === "F") {
      if (!canRunRepeatableAction()) return;
      ZombiumGame.toggleFlashlight(state, ZOMBIUM_DATA);
      postAction();
    } else if (e.key === "c" || e.key === "C") {
      if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
        ZombiumMapSCII.resetView();
      } else {
        centerCameraOnPlayer();
      }
      renderMap();
    } else if (e.key === "+" || e.key === "=") {
      if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
        const info = ZombiumMapSCII.getCameraInfo();
        ZombiumMapSCII.setZoom(info.zoom * 1.22, viewWidth / 2, viewHeight / 2, viewWidth, viewHeight);
        renderMap();
      } else {
        setZoom(camera.zoom + 0.15);
      }
    } else if (e.key === "-") {
      if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
        const info = ZombiumMapSCII.getCameraInfo();
        ZombiumMapSCII.setZoom(info.zoom / 1.22, viewWidth / 2, viewHeight / 2, viewWidth, viewHeight);
        renderMap();
      } else {
        setZoom(camera.zoom - 0.15);
      }
    }
  });

  // Command input
  elCmdForm.addEventListener("submit", function (e) {
    e.preventDefault();
    unlockAudio();
    const raw = elCmdInput.value.trim();
    if (!raw) return;

    cmdHistory.unshift(raw);
    if (cmdHistory.length > 30) cmdHistory.pop();
    cmdHistoryIdx = -1;

    ZombiumGame.runCommand(state, ZOMBIUM_DATA, raw);
    elCmdInput.value = "";
    centerCameraOnPlayer();
    postAction();
  });

  elCmdInput.addEventListener("keydown", function (e) {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (cmdHistoryIdx + 1 < cmdHistory.length) {
        cmdHistoryIdx += 1;
        elCmdInput.value = cmdHistory[cmdHistoryIdx];
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (cmdHistoryIdx > 0) {
        cmdHistoryIdx -= 1;
        elCmdInput.value = cmdHistory[cmdHistoryIdx];
      } else {
        cmdHistoryIdx = -1;
        elCmdInput.value = "";
      }
    }
  });

  // Quick action buttons (guarded in case panel is removed)
  if (btnActLook) btnActLook.addEventListener("click", function () {
    unlockAudio();
    ZombiumGame.lookAround(state, ZOMBIUM_DATA);
    postAction();
  });
  if (btnActTake) btnActTake.addEventListener("click", function () {
    unlockAudio();
    ZombiumGame.pickupItem(state, ZOMBIUM_DATA);
    postAction();
  });
  if (btnActSearch) btnActSearch.addEventListener("click", function () {
    unlockAudio();
    ZombiumGame.searchArea(state, ZOMBIUM_DATA);
    postAction();
  });
  if (btnActWait) btnActWait.addEventListener("click", function () {
    unlockAudio();
    ZombiumGame.waitTurn(state, ZOMBIUM_DATA);
    postAction();
  });
  if (btnActLight) btnActLight.addEventListener("click", function () {
    unlockAudio();
    ZombiumGame.toggleFlashlight(state, ZOMBIUM_DATA);
    postAction();
  });

  // Map mode selector (Playable Map vs MapSCII Vector Prototype)
  function applyMapMode(nextMode) {
    mapMode = nextMode === "mapscii" ? "mapscii" : "playable";
    hideContextMenu();
    pressedMoveKeys.clear();
    pressedPanKeys.clear();
    isPanning = false;
    const isVec = mapMode === "mapscii";
    if (elHotbar) elHotbar.classList.toggle("hidden", isVec);
    if (btnBrailleMode) btnBrailleMode.classList.toggle("hidden", !isVec);
    if (elSector) {
      elSector.textContent = isVec ? vectorWorldTitle : state.sectorName;
    }
    if (isVec && typeof ZombiumMapSCII !== "undefined") {
      ZombiumMapSCII.fitToWorld(activeVectorWorld, viewWidth, viewHeight);
    }
    if (!isVec) {
      elZoomLabel.textContent = Math.round(camera.zoom * 100) + "%";
    }
    renderMap();
  }

  if (elMapModeSelect) {
    elMapModeSelect.addEventListener("change", function () {
      applyMapMode(elMapModeSelect.value);
      elMapModeSelect.blur();
    });
  }

  if (btnBrailleMode) {
    btnBrailleMode.addEventListener("click", function () {
      if (typeof ZombiumMapSCII === "undefined") return;
      const on = ZombiumMapSCII.toggleBrailleMode();
      btnBrailleMode.textContent = on ? "Braille: ON" : "ASCII Mode";
      renderMap();
    });
  }

  // Top bar controls
  btnZoomOut.addEventListener("click", function () {
    if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
      const info = ZombiumMapSCII.getCameraInfo();
      ZombiumMapSCII.setZoom(info.zoom / 1.25, viewWidth / 2, viewHeight / 2, viewWidth, viewHeight);
      renderMap();
    } else {
      setZoom(camera.zoom - 0.15);
    }
  });
  btnZoomIn.addEventListener("click", function () {
    if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
      const info = ZombiumMapSCII.getCameraInfo();
      ZombiumMapSCII.setZoom(info.zoom * 1.25, viewWidth / 2, viewHeight / 2, viewWidth, viewHeight);
      renderMap();
    } else {
      setZoom(camera.zoom + 0.15);
    }
  });
  btnCenter.addEventListener("click", function () {
    if (mapMode === "mapscii" && typeof ZombiumMapSCII !== "undefined") {
      ZombiumMapSCII.fitToWorld(activeVectorWorld, viewWidth, viewHeight);
    } else {
      centerCameraOnPlayer();
    }
    renderMap();
  });
  btnAudio.addEventListener("click", function () {
    unlockAudio();
    audioEnabled = !audioEnabled;
    btnAudio.textContent = audioEnabled ? "SFX: On" : "SFX: Off";
    playTone(440, 0.06, "sine", 0.03);
  });

  btnSave.addEventListener("click", function () {
    const ok = saveGame(ZombiumGame.serializeState(state));
    showModal({
      title: ok ? "Game Saved" : "Save Failed",
      body: ok
        ? "Progress saved locally to browser storage."
        : "Browser storage is unavailable in this environment. Try Export JSON instead."
    });
  });

  btnLoad.addEventListener("click", function () {
    const raw = loadGame();
    if (!raw) {
      showModal({
        title: "No Save Found",
        body: "No local save exists yet. Click Save or import a JSON file."
      });
      return;
    }
    const loaded = ZombiumGame.deserializeState(raw, ZOMBIUM_DATA);
    if (!loaded) {
      showModal({
        title: "Corrupt Save",
        body: "The saved data could not be read."
      });
      return;
    }
    state = loaded;
    deathModalShown = Boolean(state.gameOver);
    lastLogSig = "";
    Object.keys(entityFade).forEach(function (k) { delete entityFade[k]; });
    centerCameraOnPlayer();
    postAction();
    showModal({ title: "Game Loaded", body: "Resumed from your local save." });
  });

  btnExport.addEventListener("click", function () {
    const json = ZombiumGame.serializeState(state);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "zombium-day" + state.day + "-turn" + state.turn + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  btnImport.addEventListener("click", function () {
    fileImport.value = "";
    fileImport.click();
  });

  fileImport.addEventListener("change", function (e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      const loaded = ZombiumGame.deserializeState(reader.result, ZOMBIUM_DATA);
      if (!loaded) {
        showModal({
          title: "Import Failed",
          body: "Selected file is not a valid Zombium JSON save."
        });
        return;
      }
      state = loaded;
      centerCameraOnPlayer();
      postAction();
      showModal({ title: "Save Imported", body: "Loaded " + file.name + "." });
    };
    reader.readAsText(file);
  });

  btnNew.addEventListener("click", function () {
    const wrap = document.createElement("div");
    wrap.className = "new-game-form";

    const intro = document.createElement("p");
    intro.className = "modal-note";
    intro.textContent = "Any unsaved progress from the current run will be lost.";
    wrap.appendChild(intro);

    const monthRow = document.createElement("label");
    monthRow.className = "form-row";
    monthRow.innerHTML = "<span>Start Month</span>";
    const monthSelect = document.createElement("select");
    monthSelect.className = "form-input";
    ZOMBIUM_DATA.monthNames.forEach(function (name, idx) {
      const opt = document.createElement("option");
      opt.value = String(idx + 1);
      opt.textContent = name;
      if (idx + 1 === (state.month || 1)) opt.selected = true;
      monthSelect.appendChild(opt);
    });
    monthRow.appendChild(monthSelect);
    wrap.appendChild(monthRow);

    const dayRow = document.createElement("label");
    dayRow.className = "form-row";
    dayRow.innerHTML = "<span>Start Day</span>";
    const dayInput = document.createElement("input");
    dayInput.type = "number";
    dayInput.min = "1";
    dayInput.max = String(ZOMBIUM_DATA.monthDays2026[(state.month || 1) - 1]);
    dayInput.value = String(state.dayOfMonth || 1);
    dayInput.className = "form-input";
    dayRow.appendChild(dayInput);
    wrap.appendChild(dayRow);

    monthSelect.addEventListener("change", function () {
      const m = parseInt(monthSelect.value, 10) || 1;
      const maxD = ZOMBIUM_DATA.monthDays2026[m - 1];
      dayInput.max = String(maxD);
      if (parseInt(dayInput.value, 10) > maxD) {
        dayInput.value = String(maxD);
      }
    });

    const scaleRow = document.createElement("label");
    scaleRow.className = "form-row";
    scaleRow.innerHTML = "<span>Game Hrs / Real Hr</span>";
    const scaleInput = document.createElement("input");
    scaleInput.type = "number";
    scaleInput.min = "0";
    scaleInput.max = "1440";
    scaleInput.step = "1";
    scaleInput.value = String(typeof state.timeScale === "number" ? state.timeScale : 24);
    scaleInput.className = "form-input";
    scaleRow.appendChild(scaleInput);
    wrap.appendChild(scaleRow);

    const stepRow = document.createElement("label");
    stepRow.className = "form-row";
    stepRow.innerHTML = "<span>Timed Action (min)</span>";
    const stepInput = document.createElement("input");
    stepInput.type = "number";
    stepInput.min = "1";
    stepInput.max = "1440";
    stepInput.value = String(state.minutesPerTurn || 5);
    stepInput.className = "form-input";
    stepRow.appendChild(stepInput);
    wrap.appendChild(stepRow);

    showModal({
      title: "Start New Game",
      contentNode: wrap,
      actions: [
        {
          label: "Start Run",
          danger: true,
          onClick: function () {
            const startMonth = parseInt(monthSelect.value, 10) || 1;
            const startDay = parseInt(dayInput.value, 10) || 1;
            const minutesPerTurn = parseInt(stepInput.value, 10) || 5;
            const rawScale = parseFloat(scaleInput.value);
            const timeScale = isNaN(rawScale) ? 24 : rawScale;
            state = ZombiumGame.createInitialState(ZOMBIUM_DATA, {
              startMonth,
              startDay,
              minutesPerTurn,
              timeScale
            });
            deathModalShown = false;
            lastLogSig = "";
            Object.keys(entityFade).forEach(function (k) { delete entityFade[k]; });
            centerCameraOnPlayer();
            postAction();
          }
        },
        { label: "Cancel" }
      ]
    });
  });

  // Resize handling
  window.addEventListener("resize", resizeCanvas);
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(mapViewport);
  }

  // Initial boot — open directly to Vector Map (MapSCII)
  resizeCanvas();
  centerCameraOnPlayer();
  if (elMapModeSelect) elMapModeSelect.value = "mapscii";
  applyMapMode("mapscii");
  renderUI();

  // Real-time game loop (1-minute clock steps + independent zombie pacing + creature fade)
  let lastFrameTs = performance.now();
  function gameLoop(nowTs) {
    const dtMs = Math.min(200, Math.max(0, nowTs - lastFrameTs));
    lastFrameTs = nowTs;

    // Pause playable game while viewing the MapSCII vector prototype;
    // WASD moves player (colliding with building walls & snapping camera), Arrows pan camera
    const typingInConsole = document.activeElement === elCmdInput;
    const modalOpen = modalBackdrop && !modalBackdrop.classList.contains("hidden");
    if (mapMode === "mapscii") {
      let vecChanged = false;
      if (!typingInConsole && !modalOpen && typeof ZombiumMapSCII !== "undefined") {
        const chord = computeChordVector();
        if (chord.dx !== 0 || chord.dy !== 0) {
          ZombiumMapSCII.movePlayer(chord.dx, chord.dy, dtMs, activeVectorWorld, leftShiftDown);
          vecChanged = true;
        } else {
          const panSpeed = 420 * (dtMs / 1000);
          let pxDelta = 0;
          let pyDelta = 0;
          if (pressedPanKeys.has("ArrowUp")) pyDelta += panSpeed;
          if (pressedPanKeys.has("ArrowDown")) pyDelta -= panSpeed;
          if (pressedPanKeys.has("ArrowLeft")) pxDelta += panSpeed;
          if (pressedPanKeys.has("ArrowRight")) pxDelta -= panSpeed;
          if (pxDelta !== 0 || pyDelta !== 0) {
            ZombiumMapSCII.panByPixels(pxDelta, pyDelta);
            vecChanged = true;
          }
        }
      }
      if (vecChanged) renderMap();
      perfStats.lastFrameMs = dtMs;
      perfStats.frames += 1;
      if (nowTs - perfStats.lastSampleTs >= 500) {
        perfStats.fps = Math.round(
          (perfStats.frames * 1000) / Math.max(1, nowTs - perfStats.lastSampleTs)
        );
        perfStats.frames = 0;
        perfStats.lastSampleTs = nowTs;
        updatePerfHud();
      }
      requestAnimationFrame(gameLoop);
      return;
    }

    // Fade creatures smoothly out once they leave the active viewcone
    let fadingChanged = false;
    const visById = {};
    for (let i = 0; i < state.entities.length; i++) {
      const e = state.entities[i];
      if (state.visible[e.x + "," + e.y]) visById[e.id] = true;
    }
    Object.keys(entityFade).forEach(function (id) {
      if (visById[id]) return;
      const f = entityFade[id];
      if (!f) return;
      f.alpha -= dtMs / ENTITY_FADE_MS;
      fadingChanged = true;
      if (f.alpha <= 0) {
        delete entityFade[id];
      }
    });

    // Pause clock, free movement & AI while typing in the console
    let playerMoved = false;
    let clockTicked = false;
    let entitiesChanged = false;

    if (!typingInConsole && !modalOpen) {
      const chord = computeChordVector();
      if (chord.dx !== 0 || chord.dy !== 0) {
        playerMoved = ZombiumGame.movePlayerSmooth(
          state,
          ZOMBIUM_DATA,
          chord.dx,
          chord.dy,
          dtMs,
          leftShiftDown
        );
        if (playerMoved) {
          centerCameraOnPlayer();
        }
      }
      clockTicked = ZombiumGame.tickRealtimeClock(state, ZOMBIUM_DATA, dtMs, playerMoved);
      entitiesChanged = ZombiumGame.updateEntitiesRealtime(state, ZOMBIUM_DATA, dtMs);
    }

    let cameraPanned = false;
    if (!typingInConsole && !modalOpen && pressedPanKeys.size > 0) {
      const panSpeed = 420 * (dtMs / 1000);
      if (pressedPanKeys.has("ArrowUp")) { camera.offsetY += panSpeed; cameraPanned = true; }
      if (pressedPanKeys.has("ArrowDown")) { camera.offsetY -= panSpeed; cameraPanned = true; }
      if (pressedPanKeys.has("ArrowLeft")) { camera.offsetX += panSpeed; cameraPanned = true; }
      if (pressedPanKeys.has("ArrowRight")) { camera.offsetX -= panSpeed; cameraPanned = true; }
    }

    if (entitiesChanged) {
      postAction();
    } else if (playerMoved || clockTicked) {
      renderMap();
      renderUI();
      updateTooltip();
    } else if (
      cameraPanned ||
      fadingChanged ||
      activeSwipe ||
      entitySwipes.length > 0 ||
      performance.now() < playerDamageFlashUntil
    ) {
      renderMap();
    }

    // Update FPS & lightweight perf stats twice per second
    perfStats.lastFrameMs = dtMs;
    perfStats.frames += 1;
    if (nowTs - perfStats.lastSampleTs >= 500) {
      perfStats.fps = Math.round(
        (perfStats.frames * 1000) / Math.max(1, nowTs - perfStats.lastSampleTs)
      );
      perfStats.frames = 0;
      perfStats.lastSampleTs = nowTs;
      updatePerfHud();
    } else if (elPerfHud && state.debugShowPerf && elPerfHud.classList.contains("hidden")) {
      updatePerfHud();
    } else if (elPerfHud && !state.debugShowPerf && !elPerfHud.classList.contains("hidden")) {
      updatePerfHud();
    }

    requestAnimationFrame(gameLoop);
  }
  requestAnimationFrame(gameLoop);
})();
