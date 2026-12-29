/**
 * Zombium - Pure Game State & Logic
 * Rule: ZERO DOM or <canvas> calls anywhere in this file.
 */
const ZombiumGame = (function () {
  "use strict";

  const SAVE_VERSION = 1;
  const MAX_LOG_ENTRIES = 180;
  const VIEW_CONE_HALF_RAD = (60 * Math.PI) / 180; // 120-degree total viewcone
  const TWILIGHT_HALF_WINDOW = 30; // 60-min fade centered on sunrise/sunset
  const DEFAULT_MINUTES_PER_TURN = 5;
  const DEFAULT_TIME_SCALE = 24; // 1 real hour = 24 game hours
  const DEFAULT_MOVE_COOLDOWN_MS = 250; // ~4 tiles/sec
  const ACTOR_RADIUS = 0.32; // circle collision radius in tile units

  function keyOf(x, y) {
    return x + "," + y;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function createInitialState(data, options) {
    const opts = options || {};
    const startMonth = clamp(parseInt(opts.startMonth, 10) || 1, 1, 12);
    const maxDay = data.monthDays2026[startMonth - 1];
    const startDay = clamp(parseInt(opts.startDay, 10) || 1, 1, maxDay);
    const rawStep = parseInt(opts.minutesPerTurn, 10);
    const minutesPerTurn =
      !isNaN(rawStep) && rawStep >= 1 && rawStep <= 1440
        ? rawStep
        : DEFAULT_MINUTES_PER_TURN;
    const rawScale = parseFloat(opts.timeScale);
    const timeScale =
      !isNaN(rawScale) && rawScale >= 0 && rawScale <= 1440
        ? rawScale
        : DEFAULT_TIME_SCALE;

    const map = data.rawMap.map((row) => row.split(""));
    const height = map.length;
    const width = map[0].length;

    const entities = data.startingEntities.map((entry, idx) => {
      const tpl = data.entityTemplates[entry.template];
      return {
        id: entry.template + "_" + idx,
        kind: tpl.kind,
        name: tpl.name,
        glyph: tpl.glyph,
        color: tpl.color,
        x: entry.x,
        y: entry.y,
        fx: entry.x + 0.5,
        fy: entry.y + 0.5,
        hp: tpl.hp,
        maxHp: tpl.hp,
        damage: tpl.damage,
        friendly: Boolean(tpl.friendly),
        desc: tpl.desc
      };
    });

    const groundItems = data.startingLoot.map((entry, idx) => ({
      id: entry.itemId + "_" + idx,
      itemId: entry.itemId,
      x: entry.x,
      y: entry.y
    }));

    const state = {
      version: SAVE_VERSION,
      turn: 1,
      day: 1,
      month: startMonth, // 1..12
      dayOfMonth: startDay, // 1..daysInMonth
      year: 2026,
      minutesPerTurn,
      timeScale,
      minuteAccum: 0,
      moveCooldownMs: DEFAULT_MOVE_COOLDOWN_MS,
      minutes: 8 * 60 + 15, // 08:15 (standard time, no DST)
      sectorName: "Ashford Outskirts",
      width,
      height,
      map,
      player: {
        x: data.startingPlayer.x,
        y: data.startingPlayer.y,
        fx: data.startingPlayer.x + 0.5,
        fy: data.startingPlayer.y + 0.5,
        hp: data.startingPlayer.hp,
        maxHp: data.startingPlayer.maxHp,
        stamina: data.startingPlayer.stamina,
        maxStamina: data.startingPlayer.maxStamina,
        hunger: data.startingPlayer.hunger,
        maxHunger: data.startingPlayer.maxHunger,
        thirst: data.startingPlayer.thirst,
        maxThirst: data.startingPlayer.maxThirst,
        flashlightOn: data.startingPlayer.flashlightOn,
        facingAngle: 0, // radians; 0 = east
        inventory: data.startingPlayer.inventory.slice(),
        hotbar: [null, null, null, null, null, null], // 6 manual hotbar slots (inventory indices or null)
        equippedSlot: null, // 0-based hotbar slot index or null (bare hands)
        kills: 0,
        infinite: {
          hp: false,
          stamina: false,
          hunger: false,
          thirst: false
        }
      },
      debugClickTeleport: false,
      debugShowPerf: false,
      debugMenuInfo: false,
      debugNoClip: false,
      debugMode: false,
      deathReason: "",
      entities,
      groundItems,
      explored: {},
      visible: {},
      log: data.introLog.map((l) => ({
        turn: 1,
        text: l.text,
        kind: l.kind || "info"
      })),
      gameOver: false,
      lastEvent: null
    };

    computeVisibility(state, data);
    return state;
  }

  function addLog(state, text, kind) {
    const normalizedKind = kind || "info";
    const windowStart = Math.max(0, state.log.length - 3);
    for (let i = state.log.length - 1; i >= windowStart; i--) {
      const entry = state.log[i];
      if (entry.text === text && entry.kind === normalizedKind) {
        entry.count = Math.min(99, (entry.count || 1) + 1);
        entry.turn = state.turn;
        return;
      }
    }
    state.log.push({
      turn: state.turn,
      text,
      kind: normalizedKind,
      count: 1
    });
    if (state.log.length > MAX_LOG_ENTRIES) {
      state.log.splice(0, state.log.length - MAX_LOG_ENTRIES);
    }
  }

  function getTileDef(state, data, x, y) {
    if (y < 0 || y >= state.height || x < 0 || x >= state.width) {
      return null;
    }
    const ch = state.map[y][x];
    return data.tiles[ch] || data.tiles["."];
  }

  function getEntityAt(state, x, y) {
    for (let i = 0; i < state.entities.length; i++) {
      const e = state.entities[i];
      if (e.x === x && e.y === y) return e;
    }
    return null;
  }

  function getItemsAt(state, x, y) {
    return state.groundItems.filter((g) => g.x === x && g.y === y);
  }

  function isWalkable(state, data, x, y) {
    const def = getTileDef(state, data, x, y);
    return Boolean(def && def.walkable);
  }

  function blocksVision(def) {
    if (!def) return true; // map border always blocks vision
    if (def.walkable) return false; // all walkable tiles are see-through
    return Boolean(def.opaque);
  }

  function hasLineOfSight(state, data, x0, y0, x1, y1) {
    // Never see past map border
    if (x1 < 0 || y1 < 0 || x1 >= state.width || y1 >= state.height) {
      return false;
    }

    let dx = Math.abs(x1 - x0);
    let dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    let x = x0;
    let y = y0;
    let treeCount = 0;

    while (true) {
      if (x === x1 && y === y1) return true;

      if (!(x === x0 && y === y0)) {
        const def = getTileDef(state, data, x, y);
        if (blocksVision(def)) return false;
        if (def.foliage) {
          treeCount += 1;
          if (treeCount >= 2) return false; // can see through 1 tree, not 2
        }
      }

      const prevX = x;
      const prevY = y;
      const e2 = 2 * err;
      const stepX = e2 > -dy;
      const stepY = e2 < dx;

      // Prevent diagonal rays from peeking through solid corner pairs
      if (stepX && stepY) {
        const sideA = getTileDef(state, data, prevX + sx, prevY);
        const sideB = getTileDef(state, data, prevX, prevY + sy);
        if (blocksVision(sideA) && blocksVision(sideB)) {
          return false;
        }
        // Also respect two flanking trees blocking a diagonal peek
        if (sideA && sideA.foliage && sideB && sideB.foliage) {
          return false;
        }
      }

      if (stepX) {
        err -= dy;
        x += sx;
      }
      if (stepY) {
        err += dx;
        y += sy;
      }

      if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
        return false;
      }
    }
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function getDaylightInfo(state, data) {
    const m = clamp(state.month || 1, 1, 12);
    const maxDay = data.monthDays2026[m - 1];
    const d = clamp(state.dayOfMonth || 1, 1, maxDay);
    const sun = data.sunTable2026[m - 1][d - 1];
    const mins = ((state.minutes % 1440) + 1440) % 1440;

    const riseStart = sun.rise - TWILIGHT_HALF_WINDOW;
    const riseEnd = sun.rise + TWILIGHT_HALF_WINDOW;
    const setStart = sun.set - TWILIGHT_HALF_WINDOW;
    const setEnd = sun.set + TWILIGHT_HALF_WINDOW;

    let daylight = 0;
    let phase = "Night";
    if (mins < riseStart || mins > setEnd) {
      daylight = 0;
      phase = "Night";
    } else if (mins <= riseEnd) {
      daylight = smoothstep(riseStart, riseEnd, mins);
      phase = "Sunrise";
    } else if (mins < setStart) {
      daylight = 1;
      phase = "Day";
    } else {
      daylight = 1 - smoothstep(setStart, setEnd, mins);
      phase = "Sunset";
    }

    const y = typeof state.year === "number" ? state.year : 2026;
    return {
      month: m,
      dayOfMonth: d,
      year: y,
      rise: sun.rise,
      set: sun.set,
      riseText: formatClock(sun.rise),
      setText: formatClock(sun.set),
      daylight,
      phase,
      dateText: data.monthShortNames[m - 1] + " " + d + ", " + y
    };
  }

  function getVisionRadius(state, data) {
    const hasTorch = state.player.inventory.indexOf("flashlight") !== -1;
    const dl = getDaylightInfo(state, data).daylight;
    const base = Math.round(5 + dl * 4); // 5 at full night -> 9 at full day
    // Flashlight gives no boost when daylight > 75% (full day, late sunrise, early sunset)
    const bonus =
      dl <= 0.75 && hasTorch && state.player.flashlightOn
        ? Math.round(3 - dl * 1)
        : 0;
    return Math.round((base + bonus) * 1.5); // +50% aim/viewcone distance
  }

  function normalizeAngle(rad) {
    while (rad > Math.PI) rad -= Math.PI * 2;
    while (rad < -Math.PI) rad += Math.PI * 2;
    return rad;
  }

  function isWithinViewCone(facingAngle, px, py, tx, ty) {
    if (tx === px && ty === py) return true;
    const angleToTile = Math.atan2(ty - py, tx - px);
    const diff = Math.abs(normalizeAngle(angleToTile - facingAngle));
    return diff <= VIEW_CONE_HALF_RAD + 0.01;
  }

  function computeVisibility(state, data) {
    state.visible = {};
    const radius = getVisionRadius(state, data);
    const px = state.player.x;
    const py = state.player.y;
    const facing =
      typeof state.player.facingAngle === "number" ? state.player.facingAngle : 0;

    const minX = Math.max(0, px - radius);
    const maxX = Math.min(state.width - 1, px + radius);
    const minY = Math.max(0, py - radius);
    const maxY = Math.min(state.height - 1, py + radius);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dist = Math.hypot(x - px, y - py);
        if (
          dist <= radius + 0.35 &&
          isWithinViewCone(facing, px, py, x, y) &&
          hasLineOfSight(state, data, px, py, x, y)
        ) {
          const k = keyOf(x, y);
          state.visible[k] = true;
          state.explored[k] = true;
        }
      }
    }

    // Reveal walls/doors directly bordering visible hallway/room tiles inside the cone
    const visSnapshot = Object.keys(state.visible);
    for (let i = 0; i < visSnapshot.length; i++) {
      const parts = visSnapshot[i].split(",");
      const vx = parseInt(parts[0], 10);
      const vy = parseInt(parts[1], 10);
      const vDef = getTileDef(state, data, vx, vy);
      if (!vDef || !vDef.walkable) continue;

      const nbrs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let n = 0; n < 4; n++) {
        const nx = vx + nbrs[n][0];
        const ny = vy + nbrs[n][1];
        const nDef = getTileDef(state, data, nx, ny);
        if (nDef && nDef.opaque && Math.hypot(nx - px, ny - py) <= radius + 0.6) {
          const nk = keyOf(nx, ny);
          state.visible[nk] = true;
          state.explored[nk] = true;
        }
      }
    }
  }

  function setFacingAngle(state, data, angleRad) {
    if (typeof angleRad !== "number" || isNaN(angleRad)) return;
    state.player.facingAngle = normalizeAngle(angleRad);
    computeVisibility(state, data);
  }

  function getWeaponDamage(state, data) {
    let best = 8;
    for (let i = 0; i < state.player.inventory.length; i++) {
      const def = data.items[state.player.inventory[i]];
      if (def && def.damage && def.damage > best) {
        best = def.damage;
      }
    }
    return best;
  }

  function ensureDebugDefaults(state) {
    if (!state.player.infinite) {
      state.player.infinite = {
        hp: false,
        stamina: false,
        hunger: false,
        thirst: false
      };
    }
    if (typeof state.debugClickTeleport !== "boolean") {
      state.debugClickTeleport = false;
    }
    if (typeof state.debugShowPerf !== "boolean") {
      state.debugShowPerf = false;
    }
    if (typeof state.debugMenuInfo !== "boolean") {
      state.debugMenuInfo = false;
    }
    if (typeof state.debugNoClip !== "boolean") {
      state.debugNoClip = false;
    }
    if (typeof state.debugMode !== "boolean") {
      state.debugMode = false;
    }
    if (typeof state.deathReason !== "string") {
      state.deathReason = "";
    }
    if (state.player.equippedSlot === undefined) {
      state.player.equippedSlot = null;
    }
    if (!Array.isArray(state.player.hotbar) || state.player.hotbar.length !== 6) {
      state.player.hotbar = [null, null, null, null, null, null];
    }
    if (typeof state.player.facingAngle !== "number") {
      state.player.facingAngle = 0;
    }
    if (typeof state.month !== "number" || state.month < 1 || state.month > 12) {
      state.month = 1;
    }
    if (typeof state.dayOfMonth !== "number" || state.dayOfMonth < 1) {
      state.dayOfMonth = 1;
    }
    if (typeof state.year !== "number" || state.year < 1) {
      state.year = 2026;
    }
    if (typeof state.minutesPerTurn !== "number" || state.minutesPerTurn < 1) {
      state.minutesPerTurn = DEFAULT_MINUTES_PER_TURN;
    }
    if (typeof state.timeScale !== "number" || isNaN(state.timeScale) || state.timeScale < 0) {
      state.timeScale = DEFAULT_TIME_SCALE;
    }
    if (typeof state.minuteAccum !== "number" || isNaN(state.minuteAccum)) {
      state.minuteAccum = 0;
    }
    if (typeof state.moveCooldownMs !== "number" || isNaN(state.moveCooldownMs) || state.moveCooldownMs < 0) {
      state.moveCooldownMs = DEFAULT_MOVE_COOLDOWN_MS;
    }
    if (typeof state.player.fx !== "number") state.player.fx = state.player.x + 0.5;
    if (typeof state.player.fy !== "number") state.player.fy = state.player.y + 0.5;
    for (let i = 0; i < state.entities.length; i++) {
      const e = state.entities[i];
      if (typeof e.fx !== "number") e.fx = e.x + 0.5;
      if (typeof e.fy !== "number") e.fy = e.y + 0.5;
    }
  }

  /**
   * Exact circle-vs-tile-AABB exterior separation.
   * Ensures neither the player nor any zombie can ever clip into a blocked tile
   * or leave the map border.
   */
  function resolveTileCollision(state, data, fx, fy, radius) {
    let x = clamp(fx, radius, state.width - radius);
    let y = clamp(fy, radius, state.height - radius);

    const minTx = Math.max(0, Math.floor(x - radius) - 1);
    const maxTx = Math.min(state.width - 1, Math.floor(x + radius) + 1);
    const minTy = Math.max(0, Math.floor(y - radius) - 1);
    const maxTy = Math.min(state.height - 1, Math.floor(y + radius) + 1);

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (isWalkable(state, data, tx, ty)) continue;

        const nearestX = clamp(x, tx, tx + 1);
        const nearestY = clamp(y, ty, ty + 1);
        const dx = x - nearestX;
        const dy = y - nearestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < radius * radius) {
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            x += (dx / dist) * push;
            y += (dy / dist) * push;
          } else {
            // Center somehow inside tile: push out along nearest exterior face
            const left = Math.abs(x - tx);
            const right = Math.abs(tx + 1 - x);
            const top = Math.abs(y - ty);
            const bottom = Math.abs(ty + 1 - y);
            const m = Math.min(left, right, top, bottom);
            if (m === left) x = tx - radius;
            else if (m === right) x = tx + 1 + radius;
            else if (m === top) y = ty - radius;
            else y = ty + 1 + radius;
          }
        }
      }
    }

    x = clamp(x, radius, state.width - radius);
    y = clamp(y, radius, state.height - radius);
    return { fx: x, fy: y };
  }

  /**
   * Smooth free-movement for the player (tiles/sec = 1000 / moveCooldownMs).
   * Returns true if player moved, opened a door, or interacted.
   */
  function movePlayerSmooth(state, data, dirX, dirY, dtMs, isSprinting) {
    ensureDebugDefaults(state);
    if (state.gameOver || (dirX === 0 && dirY === 0)) return false;

    const len = Math.hypot(dirX, dirY);
    const nx = dirX / len;
    const ny = dirY / len;
    const canSprint =
      Boolean(isSprinting) &&
      (state.player.infinite.stamina || state.player.stamina > 0);
    const sprintSpeed = 1000 / Math.max(80, state.moveCooldownMs || DEFAULT_MOVE_COOLDOWN_MS);
    const inWater =
      state.map[state.player.y] && state.map[state.player.y][state.player.x] === "~";
    const speedMult = inWater ? 0.25 : 1.0;
    const playerSpeed = (canSprint ? sprintSpeed : sprintSpeed * 0.5) * speedMult;
    const stepDist = playerSpeed * (dtMs / 1000);

    const prevTileX = state.player.x;
    const prevTileY = state.player.y;

    // Resolve X then Y for clean exterior wall-sliding (bypassed in noclip mode)
    let pos;
    if (state.debugNoClip) {
      pos = {
        fx: clamp(state.player.fx + nx * stepDist, ACTOR_RADIUS, state.width - ACTOR_RADIUS),
        fy: clamp(state.player.fy + ny * stepDist, ACTOR_RADIUS, state.height - ACTOR_RADIUS)
      };
    } else {
      pos = resolveTileCollision(
        state,
        data,
        state.player.fx + nx * stepDist,
        state.player.fy,
        ACTOR_RADIUS
      );
      pos = resolveTileCollision(
        state,
        data,
        pos.fx,
        pos.fy + ny * stepDist,
        ACTOR_RADIUS
      );
    }

    const moved = Math.hypot(pos.fx - state.player.fx, pos.fy - state.player.fy) > 1e-4;
    if (!moved) return false;

    state.player.fx = pos.fx;
    state.player.fy = pos.fy;
    state.player.x = Math.floor(pos.fx);
    state.player.y = Math.floor(pos.fy);

    // Only sprinting drains stamina; walking keeps stamina constant (halved rate: 7/sec)
    if (canSprint && !state.player.infinite.stamina) {
      state.player.stamina = clamp(
        state.player.stamina - (dtMs / 1000) * 7,
        0,
        state.player.maxStamina
      );
    }

    // Tile-entry updates (turn counter & visibility)
    if (state.player.x !== prevTileX || state.player.y !== prevTileY) {
      state.lastEvent = "step";
      advanceTurn(state, data, 0);
    }
    return true;
  }

  function addMinutesToClock(state, data, wholeMinutes) {
    if (!wholeMinutes || wholeMinutes <= 0) return false;
    state.minutes += wholeMinutes;
    while (state.minutes >= 24 * 60) {
      state.minutes -= 24 * 60;
      state.day += 1;
      state.dayOfMonth += 1;
      const daysInMonth = data.monthDays2026[state.month - 1];
      if (state.dayOfMonth > daysInMonth) {
        state.dayOfMonth = 1;
        state.month += 1;
        if (state.month > 12) {
          state.month = 1;
          state.year += 1;
        }
      }
      addLog(
        state,
        "A new day begins: " +
          data.monthShortNames[state.month - 1] +
          " " +
          state.dayOfMonth +
          ", " +
          state.year +
          " (Day " +
          state.day +
          ").",
        "story"
      );
    }
    return true;
  }

  /**
   * Advances real-time clock in 1-minute integer steps.
   * Default timeScale = 24 (1 real hour = 24 game hours -> 1 game minute per 2.5 real sec).
   * Returns true if at least 1 game minute ticked.
   */
  function tickRealtimeClock(state, data, dtMs, isMoving) {
    ensureDebugDefaults(state);
    if (state.gameOver || state.timeScale <= 0) return false;
    const gameMinutesPerMs = state.timeScale / (60 * 1000);
    state.minuteAccum += dtMs * gameMinutesPerMs;
    const whole = Math.floor(state.minuteAccum);
    if (whole >= 1) {
      state.minuteAccum -= whole;
      addMinutesToClock(state, data, whole);
      // Regenerate 2 stamina per in-game minute while stopped
      if (!isMoving && !state.player.infinite.stamina) {
        state.player.stamina = clamp(
          state.player.stamina + whole * 2,
          0,
          state.player.maxStamina
        );
      }
      computeVisibility(state, data);
      return true;
    }
    return false;
  }

  /**
   * Advances turn counter and stamina/survival stats.
   * Movement/looting/combat no longer add time to the day by default.
   * Pass optional `minutesOverride` for timed actions (e.g. reading a book, upgrading a tool).
   */
  function advanceTurn(state, data, staminaCost, minutesOverride) {
    ensureDebugDefaults(state);
    state.turn += 1;
    if (typeof minutesOverride === "number" && minutesOverride > 0) {
      addMinutesToClock(state, data, Math.round(minutesOverride));
    }

    if (typeof staminaCost === "number" && !state.player.infinite.stamina) {
      state.player.stamina = clamp(
        state.player.stamina - staminaCost,
        0,
        state.player.maxStamina
      );
    }

    if (state.turn % 4 === 0) {
      if (!state.player.infinite.hunger) {
        state.player.hunger = clamp(state.player.hunger - 1, 0, state.player.maxHunger);
      }
      if (!state.player.infinite.thirst) {
        state.player.thirst = clamp(state.player.thirst - 2, 0, state.player.maxThirst);
      }
    }

    const starving = !state.player.infinite.hunger && state.player.hunger === 0;
    const dehydrated = !state.player.infinite.thirst && state.player.thirst === 0;
    if (starving || dehydrated) {
      if (!state.player.infinite.hp) {
        state.player.hp = clamp(state.player.hp - 2, 0, state.player.maxHp);
      }
      addLog(state, "Dehydration and hunger sap your strength (-2 HP).", "danger");
    }

    computeVisibility(state, data);

    if (!state.player.infinite.hp && state.player.hp <= 0) {
      state.player.hp = 0;
      state.gameOver = true;
      state.deathReason = "Starvation / Dehydration";
      state.lastEvent = "gameover";
      addLog(
        state,
        "You collapse from starvation and dehydration on Day " + state.day + ".",
        "danger"
      );
    }
  }

  // Full BFS pathfinder returning an array of waypoint tiles [{x, y}, ...]
  function findFullPath(state, data, startX, startY, goalX, goalY, selfId) {
    if (startX === goalX && startY === goalY) return [];
    const MAX_VISITED = 320;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1]
    ];

    const queue = [{ x: startX, y: startY }];
    const visited = {};
    const parent = {};
    const startKey = keyOf(startX, startY);
    visited[startKey] = true;
    let expanded = 0;

    while (queue.length > 0 && expanded < MAX_VISITED) {
      const curr = queue.shift();
      expanded += 1;

      for (let i = 0; i < dirs.length; i++) {
        const dx = dirs[i][0];
        const dy = dirs[i][1];
        const nx = curr.x + dx;
        const ny = curr.y + dy;
        const nk = keyOf(nx, ny);

        if (nx === goalX && ny === goalY) {
          parent[nk] = curr;
          const path = [];
          let step = { x: nx, y: ny };
          while (step && keyOf(step.x, step.y) !== startKey) {
            path.unshift(step);
            step = parent[keyOf(step.x, step.y)];
          }
          return path;
        }

        if (visited[nk]) continue;
        if (!isWalkable(state, data, nx, ny)) continue;

        if (dx !== 0 && dy !== 0) {
          if (
            !isWalkable(state, data, curr.x + dx, curr.y) ||
            !isWalkable(state, data, curr.x, curr.y + dy)
          ) {
            continue;
          }
        }

        const blocker = getEntityAt(state, nx, ny);
        if (blocker && blocker.id !== selfId) continue;

        visited[nk] = true;
        parent[nk] = curr;
        queue.push({ x: nx, y: ny });
      }
    }

    return null;
  }

  // BFS pathfinder so creatures navigate cleanly around walls, wrecks, fences, and each other
  function findNextStep(state, data, startX, startY, goalX, goalY, selfId) {
    const MAX_VISITED = 260;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1]
    ];

    const queue = [{ x: startX, y: startY, firstStep: null }];
    const visited = {};
    visited[keyOf(startX, startY)] = true;
    let expanded = 0;

    while (queue.length > 0 && expanded < MAX_VISITED) {
      const curr = queue.shift();
      expanded += 1;

      for (let i = 0; i < dirs.length; i++) {
        const dx = dirs[i][0];
        const dy = dirs[i][1];
        const nx = curr.x + dx;
        const ny = curr.y + dy;

        if (nx === goalX && ny === goalY) {
          return curr.firstStep || { x: nx, y: ny };
        }

        const k = keyOf(nx, ny);
        if (visited[k]) continue;
        if (!isWalkable(state, data, nx, ny)) continue;

        // Strict no-corner-cutting so creatures align cleanly with doorways and never snag
        if (dx !== 0 && dy !== 0) {
          if (
            !isWalkable(state, data, curr.x + dx, curr.y) ||
            !isWalkable(state, data, curr.x, curr.y + dy)
          ) {
            continue;
          }
        }

        const blocker = getEntityAt(state, nx, ny);
        if (blocker && blocker.id !== selfId) continue;

        visited[k] = true;
        queue.push({
          x: nx,
          y: ny,
          firstStep: curr.firstStep || { x: nx, y: ny }
        });
      }
    }

    return null;
  }

  /**
   * Real-time creature AI:
   * - Sprinters (runner): move at 1x player speed (state.moveCooldownMs)
   * - Shamblers: move at 1/2 player speed (state.moveCooldownMs * 2)
   * Returns true if any entity moved or attacked.
   */
  function blocksDiagonalAttack(state, data, x, y) {
    const def = getTileDef(state, data, x, y);
    if (!def) return true;
    if (def.walkable) return false;
    // Tall/solid obstructions block diagonal attacks; low/flat impassables (river, fence, etc.) do not
    return Boolean(def.opaque || def.foliage);
  }

  function updateEntitiesRealtime(state, data, dtMs) {
    ensureDebugDefaults(state);
    if (state.gameOver) return false;

    const pfx = state.player.fx;
    const pfy = state.player.fy;
    const px = state.player.x;
    const py = state.player.y;
    const playerSpeed = 1000 / Math.max(80, state.moveCooldownMs || DEFAULT_MOVE_COOLDOWN_MS);
    const dtSec = dtMs / 1000;
    let changed = false;

    for (let i = 0; i < state.entities.length; i++) {
      const e = state.entities[i];
      if (e.friendly) continue;

      if (typeof e.attackCooldownMs !== "number") e.attackCooldownMs = 0;
      e.attackCooldownMs = Math.max(0, e.attackCooldownMs - dtMs);

      const dist = Math.hypot(pfx - e.fx, pfy - e.fy);
      const canSeePlayer =
        dist <= 9.5 && hasLineOfSight(state, data, e.x, e.y, px, py);

      if (canSeePlayer) {
        e.lastKnownTarget = { x: px, y: py };
      }

      // If player is out of sight and no last-known target/path remains, idle
      const hasActivePath = Array.isArray(e.cachedPath) && e.cachedPath.length > 0;
      if (!canSeePlayer && !e.lastKnownTarget && !hasActivePath) continue;

      const isDiagonal = Math.abs(px - e.x) === 1 && Math.abs(py - e.y) === 1;
      const diagBlocked =
        isDiagonal &&
        (blocksDiagonalAttack(state, data, e.x, py) ||
          blocksDiagonalAttack(state, data, px, e.y));

      if (canSeePlayer && dist <= 0.95 && !diagBlocked) {
        if (e.attackCooldownMs > 0) continue;
        e.attackCooldownMs = e.kind === "runner" ? 500 : 800;

        if (!Array.isArray(state.pendingSwipes)) state.pendingSwipes = [];
        state.pendingSwipes.push({
          fx: e.fx,
          fy: e.fy,
          angle: Math.atan2(pfy - e.fy, pfx - e.fx),
          halfCone: (35 * Math.PI) / 180,
          range: 0.95,
          durationMs: 120,
          color: e.kind === "runner" ? "rgba(255, 100, 90," : "rgba(140, 235, 110,"
        });

        if (state.player.infinite && state.player.infinite.hp) {
          addLog(
            state,
            e.name + " claws at you, but bounces off harmlessly (HP: INF).",
            "system"
          );
          changed = true;
          continue;
        }
        state.player.hp = clamp(state.player.hp - e.damage, 0, state.player.maxHp);
        state.lastEvent = "hit";
        addLog(
          state,
          e.name + " claws at you for " + e.damage + " damage!",
          "danger"
        );
        changed = true;
        if (state.player.hp <= 0) {
          state.player.hp = 0;
          state.gameOver = true;
          state.deathReason = "Killed by a " + e.name;
          state.lastEvent = "gameover";
          addLog(
            state,
            "You collapse into the wet asphalt. Your story ends on Day " + state.day + ".",
            "danger"
          );
          break;
        }
        continue;
      }

      // Recompute path every 0.75s (shambler) or 0.5s (runner) while chasing target.
      // Always keep following the OLD path until the new one is fully calculated & valid.
      const repathInterval = e.kind === "runner" ? 500 : 750;
      if (!Array.isArray(e.cachedPath)) e.cachedPath = [];
      if (typeof e.repathAccumMs !== "number") e.repathAccumMs = repathInterval;
      e.repathAccumMs += dtMs;

      if (canSeePlayer && e.repathAccumMs >= repathInterval) {
        e.repathAccumMs = 0;
        const nextPath = findFullPath(state, data, e.x, e.y, px, py, e.id);
        if (nextPath && nextPath.length > 0) {
          e.cachedPath = nextPath;
        }
      } else if (!canSeePlayer && e.lastKnownTarget && e.cachedPath.length === 0) {
        const lkPath = findFullPath(
          state,
          data,
          e.x,
          e.y,
          e.lastKnownTarget.x,
          e.lastKnownTarget.y,
          e.id
        );
        if (lkPath && lkPath.length > 0) {
          e.cachedPath = lkPath;
        } else {
          e.lastKnownTarget = null;
        }
      }

      // Advance along cached path waypoints
      while (
        e.cachedPath.length > 0 &&
        Math.hypot(e.cachedPath[0].x + 0.5 - e.fx, e.cachedPath[0].y + 0.5 - e.fy) < 0.25
      ) {
        e.cachedPath.shift();
      }

      if (e.cachedPath.length === 0 && !canSeePlayer) {
        e.lastKnownTarget = null;
        continue;
      }

      const activeWp = e.cachedPath.length > 0 ? e.cachedPath[0] : null;
      const entInWater = state.map[e.y] && state.map[e.y][e.x] === "~";
      // Player walk speed (0.5 * sprint) is 20% faster than shambler -> shambler = sprint * (0.5 / 1.2)
      const speed =
        (e.kind === "runner" ? playerSpeed : playerSpeed * (0.5 / 1.2)) *
        (entInWater ? 0.25 : 1.0);
      const targetX = activeWp ? activeWp.x + 0.5 : pfx;
      const targetY = activeWp ? activeWp.y + 0.5 : pfy;
      const vx = targetX - e.fx;
      const vy = targetY - e.fy;
      const vLen = Math.hypot(vx, vy);
      if (vLen > 0.01) {
        const step = Math.min(vLen, speed * dtSec);
        const dirX = vx / vLen;
        const dirY = vy / vLen;
        let pos = resolveTileCollision(
          state,
          data,
          e.fx + dirX * step,
          e.fy,
          ACTOR_RADIUS
        );
        pos = resolveTileCollision(
          state,
          data,
          pos.fx,
          pos.fy + dirY * step,
          ACTOR_RADIUS
        );

        let movedDist = Math.hypot(pos.fx - e.fx, pos.fy - e.fy);
        // Corner sidestep: if snagged on a tile corner, try the cardinal axis that shortens path to player
        if (movedDist < step * 0.25) {
          const candA = resolveTileCollision(state, data, e.fx, e.fy + Math.sign(vy || pfy - e.fy) * step, ACTOR_RADIUS);
          const candB = resolveTileCollision(state, data, e.fx + Math.sign(vx || pfx - e.fx) * step, e.fy, ACTOR_RADIUS);
          const distA = Math.hypot(pfx - candA.fx, pfy - candA.fy);
          const distB = Math.hypot(pfx - candB.fx, pfy - candB.fy);
          const moveA = Math.hypot(candA.fx - e.fx, candA.fy - e.fy);
          const moveB = Math.hypot(candB.fx - e.fx, candB.fy - e.fy);
          if (moveA > moveB && moveA > 1e-4 && distA <= distB + 0.5) {
            pos = candA;
            movedDist = moveA;
          } else if (moveB > 1e-4) {
            pos = candB;
            movedDist = moveB;
          }
        }

        if (movedDist > 1e-4) {
          e.fx = pos.fx;
          e.fy = pos.fy;
          e.x = Math.floor(pos.fx);
          e.y = Math.floor(pos.fy);
          changed = true;
        }
      }
    }

    if (changed) {
      computeVisibility(state, data);
    }
    return changed;
  }

  function movePlayer(state, data, dx, dy) {
    state.lastEvent = null;
    if (state.gameOver) return { ok: false, reason: "gameover" };

    // Diagonal slide: if a flanking tile (e.g. river to the right on SE) is blocked,
    // redirect cleanly along the open cardinal axis (e.g. S) instead of squeezing/failing.
    if (dx !== 0 && dy !== 0) {
      const horizOpen = isWalkable(state, data, state.player.x + dx, state.player.y);
      const vertOpen = isWalkable(state, data, state.player.x, state.player.y + dy);
      if (!horizOpen && vertOpen) {
        dx = 0;
      } else if (!vertOpen && horizOpen) {
        dy = 0;
      } else if (!horizOpen && !vertOpen) {
        const cornerDef = getTileDef(state, data, state.player.x + dx, state.player.y + dy);
        addLog(
          state,
          (cornerDef ? cornerDef.name : "Blocked terrain") + " blocks your path.",
          "muted"
        );
        return { ok: false };
      }
    }

    const nx = state.player.x + dx;
    const ny = state.player.y + dy;
    const tileDef = getTileDef(state, data, nx, ny);

    if (!tileDef) {
      addLog(state, "Thick pinewoods and rubble block the edge of the sector.", "muted");
      return { ok: false };
    }

    const entity = getEntityAt(state, nx, ny);
    if (entity) {
      if (entity.friendly) {
        addLog(
          state,
          entity.name + " nods quietly. \"Keep your torch low after dark, friend.\"",
          "story"
        );
        state.lastEvent = "talk";
        return { ok: true };
      }

      const dmg = getWeaponDamage(state, data);
      entity.hp -= dmg;
      state.lastEvent = "attack";
      if (entity.hp <= 0) {
        addLog(
          state,
          "You strike down the " + entity.name + " for " + dmg + " damage!",
          "combat"
        );
        state.entities = state.entities.filter((e) => e.id !== entity.id);
        state.player.kills += 1;
      } else {
        addLog(
          state,
          "You hit the " + entity.name + " for " + dmg + " damage (" + entity.hp + " HP left).",
          "combat"
        );
      }
      advanceTurn(state, data, 4);
      return { ok: true };
    }

    if (tileDef.door) {
      state.map[ny][nx] = "/";
      state.lastEvent = "door";
      addLog(state, "You pry open the heavy door with a low creak.", "info");
      advanceTurn(state, data, 2);
      return { ok: true };
    }

    if (!tileDef.walkable) {
      addLog(state, tileDef.name + " blocks your path.", "muted");
      return { ok: false };
    }

    state.player.x = nx;
    state.player.y = ny;
    state.lastEvent = "step";

    const itemsHere = getItemsAt(state, nx, ny);
    if (itemsHere.length > 0) {
      const names = itemsHere
        .map((g) => (data.items[g.itemId] ? data.items[g.itemId].name : g.itemId))
        .join(", ");
      addLog(state, "You spot on the ground: " + names + ". (Press G or type 'take')", "loot");
    } else if (state.map[ny][nx] === ":") {
      addLog(state, "Rubble crunches loudly beneath your boots.", "muted");
    }

    advanceTurn(state, data, 1);
    return { ok: true };
  }

  function waitTurn(state, data, minutesOverride) {
    state.lastEvent = null;
    if (state.gameOver) return { ok: false };
    state.player.stamina = clamp(
      state.player.stamina + 8,
      0,
      state.player.maxStamina
    );
    state.lastEvent = "wait";
    addLog(state, "You hold still and listen to the wind through empty streets.", "muted");
    advanceTurn(state, data, 0, minutesOverride);
    return { ok: true };
  }

  function pickupItem(state, data) {
    state.lastEvent = null;
    if (state.gameOver) return { ok: false };
    const itemsHere = getItemsAt(state, state.player.x, state.player.y);
    if (itemsHere.length === 0) {
      if (state.map[state.player.y][state.player.x] === "C") {
        addLog(state, "This supply crate is empty.", "muted");
      } else {
        addLog(state, "There is nothing useful to pick up right here.", "muted");
      }
      return { ok: false };
    }

    const picked = itemsHere[0];
    state.groundItems = state.groundItems.filter((g) => g.id !== picked.id);
    state.player.inventory.push(picked.itemId);
    const def = data.items[picked.itemId];
    state.lastEvent = "loot";
    addLog(state, "Picked up " + (def ? def.name : picked.itemId) + ".", "loot");
    advanceTurn(state, data, 1);
    return { ok: true };
  }

  function useItem(state, data, index) {
    state.lastEvent = null;
    if (state.gameOver) return { ok: false };
    if (index < 0 || index >= state.player.inventory.length) {
      addLog(state, "No such item in your pack.", "muted");
      return { ok: false };
    }

    const itemId = state.player.inventory[index];
    const def = data.items[itemId];
    if (!def) return { ok: false };

    if (itemId === "flashlight") {
      return toggleFlashlight(state, data);
    }

    if (def.type === "medical") {
      state.player.hp = clamp(state.player.hp + def.heal, 0, state.player.maxHp);
      state.player.inventory.splice(index, 1);
      addLog(state, "Used " + def.name + ". Restored " + def.heal + " HP.", "good");
      state.lastEvent = "use";
      advanceTurn(state, data, 0, def.durationMinutes);
      return { ok: true };
    }

    if (def.type === "food") {
      state.player.hunger = clamp(
        state.player.hunger + def.hunger,
        0,
        state.player.maxHunger
      );
      state.player.inventory.splice(index, 1);
      addLog(state, "Ate " + def.name + ". Restored " + def.hunger + " Hunger.", "good");
      state.lastEvent = "use";
      advanceTurn(state, data, 0, def.durationMinutes);
      return { ok: true };
    }

    if (def.type === "drink") {
      state.player.thirst = clamp(
        state.player.thirst + def.thirst,
        0,
        state.player.maxThirst
      );
      state.player.stamina = clamp(
        state.player.stamina + (def.stamina || 0),
        0,
        state.player.maxStamina
      );
      state.player.inventory.splice(index, 1);
      addLog(
        state,
        "Drank " + def.name + ". Restored " + def.thirst + " Thirst.",
        "good"
      );
      state.lastEvent = "use";
      advanceTurn(state, data, 0, def.durationMinutes);
      return { ok: true };
    }

    if (itemId === "radio") {
      addLog(
        state,
        "Static crackles: \"...anyone near Ashford... hold the north bridge...\" then silence.",
        "story"
      );
      state.lastEvent = "use";
      return { ok: true };
    }

    addLog(state, def.name + ": " + def.desc, "info");
    return { ok: true };
  }

  function dropItem(state, data, index) {
    state.lastEvent = null;
    if (state.gameOver) return { ok: false };
    if (index < 0 || index >= state.player.inventory.length) {
      addLog(state, "No such item to drop.", "muted");
      return { ok: false };
    }
    const itemId = state.player.inventory.splice(index, 1)[0];
    state.groundItems.push({
      id: itemId + "_drop_" + state.turn + "_" + index,
      itemId,
      x: state.player.x,
      y: state.player.y
    });
    const def = data.items[itemId];
    addLog(state, "Dropped " + (def ? def.name : itemId) + ".", "muted");
    computeVisibility(state, data);
    return { ok: true };
  }

  function toggleFlashlight(state, data) {
    if (state.player.inventory.indexOf("flashlight") === -1) {
      addLog(state, "You are not carrying a flashlight.", "muted");
      return { ok: false };
    }
    state.player.flashlightOn = !state.player.flashlightOn;
    addLog(
      state,
      "Flashlight clicked " + (state.player.flashlightOn ? "ON." : "OFF."),
      "info"
    );
    state.lastEvent = "click";
    computeVisibility(state, data);
    return { ok: true };
  }

  function lookAround(state, data) {
    const px = state.player.x;
    const py = state.player.y;
    const tile = getTileDef(state, data, px, py);
    addLog(state, "You stand on " + tile.name + " (" + px + ", " + py + "). " + tile.desc, "info");

    const nearbyItems = getItemsAt(state, px, py);
    if (nearbyItems.length > 0) {
      addLog(
        state,
        "At your feet: " +
          nearbyItems.map((g) => data.items[g.itemId].name).join(", ") +
          ".",
        "loot"
      );
    }

    const visibleThreats = state.entities.filter(
      (e) => !e.friendly && state.visible[keyOf(e.x, e.y)]
    );
    if (visibleThreats.length > 0) {
      addLog(
        state,
        "Threats in sight: " + visibleThreats.map((e) => e.name).join(", ") + ".",
        "danger"
      );
    }
    return { ok: true };
  }

  function searchArea(state, data) {
    state.lastEvent = null;
    if (state.gameOver) return { ok: false };
    const here = getItemsAt(state, state.player.x, state.player.y);
    if (here.length > 0) {
      return pickupItem(state, data);
    }
    if (state.map[state.player.y][state.player.x] === "C") {
      addLog(state, "You pry into the supply crate, but it's already empty.", "muted");
    } else {
      addLog(state, "You rummage through debris nearby, but find nothing new.", "muted");
    }
    advanceTurn(state, data, 2);
    return { ok: true };
  }

  /**
   * Interact with an adjacent (including diagonal) or current tile when hovered with [E].
   * Supports: opening/closing doors, looting crates & ground items.
   */
  function interactAtTile(state, data, tx, ty) {
    ensureDebugDefaults(state);
    state.lastEvent = null;
    if (state.gameOver) return { ok: false };
    if (tx < 0 || ty < 0 || tx >= state.width || ty >= state.height) return { ok: false };

    const distX = Math.abs(tx - state.player.x);
    const distY = Math.abs(ty - state.player.y);
    if (distX > 2 || distY > 2) {
      addLog(state, "Too far away to interact (max reach: 2 tiles).", "muted");
      return { ok: false };
    }

    const ch = state.map[ty][tx];
    const itemsHere = getItemsAt(state, tx, ty);

    // 1. Ground items / crate loot
    if (itemsHere.length > 0) {
      const picked = itemsHere[0];
      state.groundItems = state.groundItems.filter((g) => g.id !== picked.id);
      state.player.inventory.push(picked.itemId);
      const def = data.items[picked.itemId];
      state.lastEvent = "loot";
      addLog(state, "Picked up " + (def ? def.name : picked.itemId) + ".", "loot");
      advanceTurn(state, data, 1);
      return { ok: true };
    }

    // 2. Closed door -> Open
    if (ch === "+") {
      state.map[ty][tx] = "/";
      state.lastEvent = "door";
      addLog(state, "You open the heavy door.", "info");
      computeVisibility(state, data);
      return { ok: true };
    }

    // 3. Open door -> Close (if unoccupied)
    if (ch === "/") {
      const occupied =
        (state.player.x === tx && state.player.y === ty) ||
        Boolean(getEntityAt(state, tx, ty));
      if (occupied) {
        addLog(state, "Something is blocking the doorway.", "muted");
        return { ok: false };
      }
      state.map[ty][tx] = "+";
      state.lastEvent = "door";
      addLog(state, "You shut the heavy door.", "info");
      computeVisibility(state, data);
      return { ok: true };
    }

    // 4. Empty supply crate
    if (ch === "C") {
      addLog(state, "This supply crate is empty.", "muted");
      return { ok: false };
    }

    addLog(state, "Nothing to interact with there.", "muted");
    return { ok: false };
  }

  function toggleEquipSlot(state, data, slotIndex) {
    ensureDebugDefaults(state);
    const invIdx =
      slotIndex >= 0 && slotIndex < state.player.hotbar.length
        ? state.player.hotbar[slotIndex]
        : null;
    if (invIdx === null || invIdx < 0 || invIdx >= state.player.inventory.length) {
      // Clicking or pressing an empty slot unequips
      if (state.player.equippedSlot !== null) {
        state.player.equippedSlot = null;
        addLog(state, "Unequipped item (bare hands).", "muted");
      }
      return { ok: true, equippedSlot: null };
    }
    if (state.player.equippedSlot === slotIndex) {
      state.player.equippedSlot = null;
      addLog(state, "Unequipped item (bare hands).", "muted");
    } else {
      state.player.equippedSlot = slotIndex;
      const itemId = state.player.inventory[invIdx];
      const def = data.items[itemId];
      addLog(
        state,
        "Active [" + (slotIndex + 1) + "] " + (def ? def.name : itemId) + ".",
        "info"
      );
    }
    state.lastEvent = "click";
    return { ok: true, equippedSlot: state.player.equippedSlot };
  }

  function toggleInventoryHotbar(state, data, invIndex) {
    ensureDebugDefaults(state);
    if (invIndex < 0 || invIndex >= state.player.inventory.length) return { ok: false };
    const existingSlot = state.player.hotbar.indexOf(invIndex);
    const itemId = state.player.inventory[invIndex];
    const def = data.items[itemId];
    const name = def ? def.name : itemId;

    if (existingSlot !== -1) {
      state.player.hotbar[existingSlot] = null;
      if (state.player.equippedSlot === existingSlot) {
        state.player.equippedSlot = null;
      }
      addLog(state, "Removed " + name + " from hotbar slot " + (existingSlot + 1) + ".", "muted");
      return { ok: true, slot: null };
    }

    const emptySlot = state.player.hotbar.indexOf(null);
    if (emptySlot === -1) {
      addLog(state, "All 6 hotbar slots are full. Unequip an item first.", "muted");
      return { ok: false };
    }

    state.player.hotbar[emptySlot] = invIndex;
    addLog(state, "Equipped " + name + " to hotbar slot " + (emptySlot + 1) + ".", "info");
    return { ok: true, slot: emptySlot };
  }

  function attackWithEquipped(state, data, targetTile) {
    ensureDebugDefaults(state);
    state.lastEvent = null;
    if (state.gameOver) return { ok: false, cooldownMs: 0, swipe: null };

    const slot = state.player.equippedSlot;
    const invIdx =
      slot !== null && slot >= 0 && slot < state.player.hotbar.length
        ? state.player.hotbar[slot]
        : null;
    const itemId =
      invIdx !== null && invIdx >= 0 && invIdx < state.player.inventory.length
        ? state.player.inventory[invIdx]
        : null;
    const def = itemId ? data.items[itemId] : null;
    const isWeapon = Boolean(def && def.damage);
    const dmg = isWeapon ? def.damage : 8;
    const weaponLabel = isWeapon ? def.name : "bare hands";
    const cooldownMs = isWeapon && def.attackCooldownMs ? def.attackCooldownMs : 500;

    const pfx = typeof state.player.fx === "number" ? state.player.fx : state.player.x + 0.5;
    const pfy = typeof state.player.fy === "number" ? state.player.fy : state.player.y + 0.5;
    let aimAngle =
      typeof state.player.facingAngle === "number" ? state.player.facingAngle : 0;
    if (targetTile && typeof targetTile.x === "number" && typeof targetTile.y === "number") {
      aimAngle = Math.atan2(targetTile.y + 0.5 - pfy, targetTile.x + 0.5 - pfx);
    }

    const halfCone = (30 * Math.PI) / 180; // 60-degree total attack cone
    const maxRange = 1.35; // ~1-tile melee reach accounting for actor radius
    const swipe = {
      angle: aimAngle,
      halfCone,
      range: maxRange,
      durationMs: 100
    };

    const hits = [];
    for (let i = 0; i < state.entities.length; i++) {
      const e = state.entities[i];
      if (e.friendly) continue;
      const efx = typeof e.fx === "number" ? e.fx : e.x + 0.5;
      const efy = typeof e.fy === "number" ? e.fy : e.y + 0.5;
      const dist = Math.hypot(efx - pfx, efy - pfy);
      // Include enemy body radius so backing away never causes visual hits to miss
      if (dist > maxRange + ACTOR_RADIUS) continue;

      const angleToEnemy = Math.atan2(efy - pfy, efx - pfx);
      const diff = Math.abs(normalizeAngle(angleToEnemy - aimAngle));
      if (diff <= halfCone) {
        hits.push(e);
      }
    }

    if (hits.length === 0) {
      state.lastEvent = "click";
      return { ok: false, cooldownMs, swipe };
    }

    state.lastEvent = "attack";
    const deadIds = {};
    for (let i = 0; i < hits.length; i++) {
      const target = hits[i];
      target.hp -= dmg;
      if (target.hp <= 0) {
        deadIds[target.id] = true;
        state.player.kills += 1;
        addLog(
          state,
          "You kill the " + target.name + " with " + weaponLabel + " (" + dmg + " dmg)!",
          "combat"
        );
      } else {
        addLog(
          state,
          "Hit " + target.name + " with " + weaponLabel + " for " + dmg + " dmg (" + target.hp + " HP left).",
          "combat"
        );
      }
    }
    state.entities = state.entities.filter((e) => !deadIds[e.id]);
    advanceTurn(state, data, 3);
    return { ok: true, cooldownMs, swipe };
  }

  function teleportPlayer(state, data, x, y) {
    ensureDebugDefaults(state);
    state.lastEvent = null;
    if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
      addLog(state, "[DEBUG] Coordinates (" + x + ", " + y + ") are out of bounds.", "danger");
      return { ok: false };
    }
    state.player.x = x;
    state.player.y = y;
    state.player.fx = x + 0.5;
    state.player.fy = y + 0.5;
    computeVisibility(state, data);
    addLog(state, "[DEBUG] Teleported to (" + x + ", " + y + ").", "system");
    state.lastEvent = "click";
    return { ok: true };
  }

  function setStatValue(state, statName, rawVal) {
    ensureDebugDefaults(state);
    const valStr = String(rawVal || "").toLowerCase();
    const map = {
      hp: { key: "hp", maxKey: "maxHp", label: "HP" },
      health: { key: "hp", maxKey: "maxHp", label: "HP" },
      stam: { key: "stamina", maxKey: "maxStamina", label: "Stamina" },
      stamina: { key: "stamina", maxKey: "maxStamina", label: "Stamina" },
      hunger: { key: "hunger", maxKey: "maxHunger", label: "Hunger" },
      thirst: { key: "thirst", maxKey: "maxThirst", label: "Thirst" }
    };

    const meta = map[statName];
    if (!meta) return false;

    if (valStr === "inf" || valStr === "infinite" || valStr === "max") {
      if (valStr === "max") {
        state.player.infinite[meta.key] = false;
        state.player[meta.key] = state.player[meta.maxKey];
        addLog(state, "[DEBUG] " + meta.label + " restored to " + state.player[meta.maxKey] + ".", "system");
      } else {
        state.player.infinite[meta.key] = true;
        state.player[meta.key] = state.player[meta.maxKey];
        if (meta.key === "hp") {
          state.gameOver = false;
        }
        addLog(state, "[DEBUG] " + meta.label + " set to INF (infinite).", "system");
      }
      return true;
    }

    const num = parseInt(valStr, 10);
    if (isNaN(num) || num < 0) {
      addLog(state, "[DEBUG] Usage: debug " + meta.key + " <number|inf|max>", "muted");
      return false;
    }

    state.player.infinite[meta.key] = false;
    if (num > state.player[meta.maxKey]) {
      state.player[meta.maxKey] = num;
    }
    state.player[meta.key] = num;

    if (meta.key === "hp" && num > 0 && state.gameOver) {
      state.gameOver = false;
      state.lastEvent = "revive";
    } else if (meta.key === "hp" && num === 0) {
      state.gameOver = true;
      state.deathReason = "HP set to 0 via debug command";
      state.lastEvent = "gameover";
    }

    addLog(
      state,
      "[DEBUG] " + meta.label + " set to " + state.player[meta.key] + "/" + state.player[meta.maxKey] + ".",
      "system"
    );
    return true;
  }

  function runDebugCommand(state, data, args) {
    ensureDebugDefaults(state);
    state.lastEvent = null;
    const sub = (args[0] || "help").toLowerCase();

    if (sub === "help" || sub === "?") {
      addLog(state, "=== DEBUG COMMANDS ===", "title");
      addLog(state, "  debug tp                 - Toggle click-to-teleport            | debug date <m> <d>     - Set month & day", "system");
      addLog(state, "  debug tp <x> <y>         - Teleport directly to tile (x, y)    | debug time <HH:MM>     - Set clock time (24h, no DST)", "system");
      addLog(state, "  debug hp <num|inf|max>   - Set HP or infinite HP               | debug timescale <hrs>  - Game hrs / real hr (0=pause)", "system");
      addLog(state, "  debug stam <num|inf>     - Set Stamina or infinite             | debug cooldown <ms>    - Move cooldown ms (default 250)", "system");
      addLog(state, "  debug hunger <num|inf>   - Set Hunger or infinite              | debug step <minutes>   - Timed-action default minutes", "system");
      addLog(state, "  debug thirst <num|inf>   - Set Thirst or infinite              | debug perf             - Toggle FPS/perf HUD (alias: fps)", "system");
      addLog(state, "  debug god                - Toggle infinite for ALL vitals      | debug inspect          - Extra right-click menu info", "system");
      addLog(state, "  debug revive             - Revive player & refill vitals       | debug give <itemId>    - Add item (see 'debug items')", "system");
      addLog(state, "  debug reveal             - Reveal entire map                   | debug items            - List valid item IDs", "system");
      addLog(state, "  debug spawn <kind> [x y] - Spawn shambler / runner / survivor  | debug killall          - Remove all hostile infected", "system");
      addLog(state, "  debug noclip             - Toggle walking through solid tiles    | debug on / off         - Shorten commands (omit 'debug ')", "system");
      return { ok: true };
    }

    if (sub === "inspect" || sub === "menu") {
      state.debugMenuInfo = !state.debugMenuInfo;
      addLog(
        state,
        "[DEBUG] Right-click menu extra info " + (state.debugMenuInfo ? "ENABLED." : "DISABLED."),
        "system"
      );
      return { ok: true };
    }

    if (sub === "on") {
      state.debugMode = true;
      addLog(state, "[DEBUG] Short debug command mode ENABLED. Type commands without 'debug ' (e.g. 'noclip', 'god', 'perf').", "system");
      return { ok: true };
    }

    if (sub === "off") {
      state.debugMode = false;
      addLog(state, "[DEBUG] Short debug command mode DISABLED.", "system");
      return { ok: true };
    }

    if (sub === "noclip") {
      state.debugNoClip = !state.debugNoClip;
      addLog(state, "[DEBUG] Noclip " + (state.debugNoClip ? "ENABLED." : "DISABLED."), "system");
      return { ok: true };
    }

    if (sub === "perf" || sub === "fps" || sub === "performance") {
      state.debugShowPerf = !state.debugShowPerf;
      addLog(
        state,
        "[DEBUG] Performance overlay " + (state.debugShowPerf ? "ENABLED." : "DISABLED."),
        "system"
      );
      return { ok: true };
    }

    if (sub === "timescale" || sub === "rate" || sub === "speed") {
      const rate = parseFloat(args[1]);
      if (isNaN(rate) || rate < 0 || rate > 1440) {
        addLog(
          state,
          "[DEBUG] Usage: debug timescale <game hrs per real hr, 0-1440> (current: " +
            state.timeScale +
            ")",
          "muted"
        );
        return { ok: false };
      }
      state.timeScale = rate;
      addLog(
        state,
        rate === 0
          ? "[DEBUG] Real-time clock PAUSED."
          : "[DEBUG] Time scale set to " + rate + " game hrs / real hr.",
        "system"
      );
      return { ok: true };
    }

    if (sub === "cooldown" || sub === "cd") {
      const ms = parseInt(args[1], 10);
      if (isNaN(ms) || ms < 0 || ms > 5000) {
        addLog(
          state,
          "[DEBUG] Usage: debug cooldown <ms 0-5000> (current: " +
            state.moveCooldownMs +
            "ms)",
          "muted"
        );
        return { ok: false };
      }
      state.moveCooldownMs = ms;
      addLog(state, "[DEBUG] Movement/action cooldown set to " + ms + " ms.", "system");
      return { ok: true };
    }

    if (sub === "date") {
      if (args.length < 3) {
        addLog(state, "[DEBUG] Usage: debug date <month 1-12|jan..dec> <day>", "muted");
        return { ok: false };
      }
      const mToken = args[1].toLowerCase();
      let monthNum = parseInt(mToken, 10);
      if (isNaN(monthNum)) {
        const idx = data.monthShortNames.findIndex(
          (n) => n.toLowerCase() === mToken.slice(0, 3)
        );
        monthNum = idx >= 0 ? idx + 1 : -1;
      }
      if (monthNum < 1 || monthNum > 12) {
        addLog(state, "[DEBUG] Invalid month '" + args[1] + "'. Use 1-12 or name (e.g. oct).", "muted");
        return { ok: false };
      }
      const maxDay = data.monthDays2026[monthNum - 1];
      const dayNum = clamp(parseInt(args[2], 10) || 1, 1, maxDay);
      state.month = monthNum;
      state.dayOfMonth = dayNum;
      computeVisibility(state, data);
      const info = getDaylightInfo(state, data);
      addLog(
        state,
        "[DEBUG] Date set to " +
          info.dateText +
          " (Sunrise " +
          info.riseText +
          ", Sunset " +
          info.setText +
          ").",
        "system"
      );
      return { ok: true };
    }

    if (sub === "time") {
      const m = /^(\d{1,2}):(\d{2})$/.exec(args[1] || "");
      if (!m) {
        addLog(state, "[DEBUG] Usage: debug time <HH:MM> (e.g. debug time 17:30)", "muted");
        return { ok: false };
      }
      const hh = clamp(parseInt(m[1], 10), 0, 23);
      const mm = clamp(parseInt(m[2], 10), 0, 59);
      state.minutes = hh * 60 + mm;
      computeVisibility(state, data);
      const info = getDaylightInfo(state, data);
      addLog(
        state,
        "[DEBUG] Time set to " +
          formatClock(state.minutes) +
          " (" +
          info.phase +
          ", daylight " +
          Math.round(info.daylight * 100) +
          "%).",
        "system"
      );
      return { ok: true };
    }

    if (sub === "step" || sub === "min" || sub === "timestep") {
      const mins = parseInt(args[1], 10);
      if (isNaN(mins) || mins < 1 || mins > 1440) {
        addLog(state, "[DEBUG] Usage: debug step <minutes 1-1440>", "muted");
        return { ok: false };
      }
      state.minutesPerTurn = mins;
      addLog(state, "[DEBUG] Time per move/action set to " + mins + " minute(s).", "system");
      return { ok: true };
    }

    if (sub === "tp" || sub === "teleport") {
      if (args.length >= 3) {
        const tx = parseInt(args[1], 10);
        const ty = parseInt(args[2], 10);
        if (isNaN(tx) || isNaN(ty)) {
          addLog(state, "[DEBUG] Usage: debug tp <x> <y>  (or just 'debug tp' to toggle click mode)", "muted");
          return { ok: false };
        }
        return teleportPlayer(state, data, tx, ty);
      }
      state.debugClickTeleport = !state.debugClickTeleport;
      addLog(
        state,
        "[DEBUG] Click-to-teleport " +
          (state.debugClickTeleport ? "ENABLED. Left-click any tile on the map." : "DISABLED."),
        "system"
      );
      return { ok: true };
    }

    if (sub === "hp" || sub === "health" || sub === "stam" || sub === "stamina" || sub === "hunger" || sub === "thirst") {
      if (!args[1]) {
        addLog(state, "[DEBUG] Usage: debug " + sub + " <number|inf|max>", "muted");
        return { ok: false };
      }
      return { ok: setStatValue(state, sub, args[1]) };
    }

    if (sub === "god") {
      const turningOn = !(
        state.player.infinite.hp &&
        state.player.infinite.stamina &&
        state.player.infinite.hunger &&
        state.player.infinite.thirst
      );
      state.player.infinite.hp = turningOn;
      state.player.infinite.stamina = turningOn;
      state.player.infinite.hunger = turningOn;
      state.player.infinite.thirst = turningOn;
      if (turningOn) {
        state.player.hp = state.player.maxHp;
        state.player.stamina = state.player.maxStamina;
        state.player.hunger = state.player.maxHunger;
        state.player.thirst = state.player.maxThirst;
        if (state.gameOver) {
          state.gameOver = false;
          state.lastEvent = "revive";
        }
      }
      addLog(
        state,
        "[DEBUG] God mode (all stats INF) " + (turningOn ? "ENABLED." : "DISABLED."),
        "system"
      );
      return { ok: true };
    }

    if (sub === "revive") {
      state.gameOver = false;
      state.player.hp = state.player.maxHp;
      state.player.stamina = state.player.maxStamina;
      state.player.hunger = state.player.maxHunger;
      state.player.thirst = state.player.maxThirst;
      state.lastEvent = "revive";
      addLog(state, "[DEBUG] Player revived and vitals restored.", "good");
      return { ok: true };
    }

    if (sub === "reveal") {
      for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
          state.explored[keyOf(x, y)] = true;
        }
      }
      addLog(state, "[DEBUG] Entire sector revealed.", "system");
      return { ok: true };
    }

    if (sub === "items") {
      addLog(state, "[DEBUG] Item IDs: " + Object.keys(data.items).join(", "), "system");
      return { ok: true };
    }

    if (sub === "give") {
      const id = (args[1] || "").toLowerCase();
      if (!data.items[id]) {
        addLog(
          state,
          "[DEBUG] Unknown item '" + id + "'. Use 'debug items' to list valid IDs.",
          "muted"
        );
        return { ok: false };
      }
      state.player.inventory.push(id);
      addLog(state, "[DEBUG] Added " + data.items[id].name + " to inventory.", "loot");
      return { ok: true };
    }

    if (sub === "spawn") {
      const kind = (args[1] || "shambler").toLowerCase();
      const tpl = data.entityTemplates[kind];
      if (!tpl) {
        addLog(
          state,
          "[DEBUG] Unknown entity '" + kind + "'. Try: shambler, runner, survivor.",
          "muted"
        );
        return { ok: false };
      }
      const sx = args.length >= 4 ? parseInt(args[2], 10) : state.player.x + 1;
      const sy = args.length >= 4 ? parseInt(args[3], 10) : state.player.y;
      if (isNaN(sx) || isNaN(sy) || sx < 0 || sy < 0 || sx >= state.width || sy >= state.height) {
        addLog(state, "[DEBUG] Invalid spawn coordinates.", "muted");
        return { ok: false };
      }
      state.entities.push({
        id: kind + "_dbg_" + state.turn + "_" + state.entities.length,
        kind: tpl.kind,
        name: tpl.name,
        glyph: tpl.glyph,
        color: tpl.color,
        x: sx,
        y: sy,
        hp: tpl.hp,
        maxHp: tpl.hp,
        damage: tpl.damage,
        friendly: Boolean(tpl.friendly),
        desc: tpl.desc
      });
      addLog(state, "[DEBUG] Spawned " + tpl.name + " at (" + sx + ", " + sy + ").", "system");
      return { ok: true };
    }

    if (sub === "killall") {
      const before = state.entities.length;
      state.entities = state.entities.filter((e) => e.friendly);
      const removed = before - state.entities.length;
      addLog(state, "[DEBUG] Cleared " + removed + " hostile entities.", "system");
      return { ok: true };
    }

    addLog(state, "[DEBUG] Unknown debug command '" + sub + "'. Type 'debug' for help.", "muted");
    return { ok: false };
  }

  function runCommand(state, data, rawInput) {
    const text = String(rawInput || "").trim();
    if (!text) return { ok: false };

    addLog(state, "> " + text, "command");
    const parts = text.toLowerCase().split(/\s+/);
    const cmd = parts[0];

    if (cmd === "look" || cmd === "l") {
      return lookAround(state, data);
    }
    if (cmd === "inv" || cmd === "inventory" || cmd === "i") {
      if (state.player.inventory.length === 0) {
        addLog(state, "Your pack is empty.", "muted");
      } else {
        const list = state.player.inventory
          .map((id, idx) => "[" + (idx + 1) + "] " + data.items[id].name)
          .join(", ");
        addLog(state, "Inventory: " + list, "info");
      }
      return { ok: true };
    }
    if (cmd === "stats" || cmd === "status") {
      addLog(
        state,
        "HP " +
          state.player.hp +
          "/" +
          state.player.maxHp +
          " | Stamina " +
          state.player.stamina +
          " | Hunger " +
          state.player.hunger +
          " | Thirst " +
          state.player.thirst +
          " | Kills " +
          state.player.kills,
        "info"
      );
      return { ok: true };
    }
    if (cmd === "debug") {
      return runDebugCommand(state, data, parts.slice(1));
    }
    const DEBUG_SHORT_CMDS = [
      "tp", "teleport", "hp", "health", "stam", "stamina", "hunger", "thirst",
      "god", "revive", "reveal", "give", "items", "spawn", "killall",
      "date", "time", "timescale", "rate", "speed", "cooldown", "cd",
      "step", "min", "timestep", "perf", "performance", "fps",
      "inspect", "menu", "noclip"
    ];
    if (state.debugMode && DEBUG_SHORT_CMDS.indexOf(cmd) !== -1) {
      return runDebugCommand(state, data, parts);
    }
    if (cmd === "clear") {
      state.log = [];
      addLog(state, "Console cleared.", "muted");
      return { ok: true };
    }
    if (cmd === "help" || cmd === "?") {
      addLog(
        state,
        "Console commands (info only): look, inv, stats, debug, clear, help. Use keyboard/buttons to move & act.",
        "system"
      );
      return { ok: true };
    }

    addLog(state, "Unknown command '" + cmd + "'. Type 'help' for options.", "muted");
    return { ok: false };
  }

  function findInventoryIndex(state, data, query) {
    if (!query) return -1;
    const asNum = parseInt(query, 10);
    if (!isNaN(asNum) && String(asNum) === query) {
      return asNum - 1;
    }
    for (let i = 0; i < state.player.inventory.length; i++) {
      const id = state.player.inventory[i];
      const def = data.items[id];
      if (id.toLowerCase().indexOf(query) !== -1) return i;
      if (def && def.name.toLowerCase().indexOf(query) !== -1) return i;
    }
    return -1;
  }

  function getTileInfo(state, data, x, y) {
    if (x < 0 || y < 0 || x >= state.width || y >= state.height) return null;
    const k = keyOf(x, y);
    const isVisible = Boolean(state.visible[k]);
    const isExplored = Boolean(state.explored[k]);

    if (!isExplored) {
      return {
        x,
        y,
        visibility: "unexplored",
        title: "Unknown Ground",
        glyph: " ",
        desc: "Shrouded in darkness. Move closer to reveal this tile.",
        walkable: null,
        entity: null,
        items: []
      };
    }

    const tileDef = getTileDef(state, data, x, y);
    const isPlayer = state.player.x === x && state.player.y === y;
    const entity = isVisible ? getEntityAt(state, x, y) : null;
    const items = isVisible
      ? getItemsAt(state, x, y).map((g) => data.items[g.itemId] || { name: g.itemId })
      : [];

    return {
      x,
      y,
      visibility: isVisible ? "visible" : "memory",
      title: isPlayer ? "You (@)" : tileDef.name,
      glyph: tileDef.glyph,
      desc: tileDef.desc,
      walkable: tileDef.walkable,
      opaque: Boolean(tileDef.opaque),
      isPlayer,
      entity: entity
        ? {
            name: entity.name,
            hp: entity.hp,
            maxHp: entity.maxHp,
            friendly: entity.friendly,
            desc: entity.desc
          }
        : null,
      items
    };
  }

  function formatClock(minutes) {
    const h = Math.floor(minutes / 60) % 24;
    const m = minutes % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  }

  function serializeState(state) {
    return JSON.stringify(state);
  }

  function deserializeState(raw, data) {
    try {
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!parsed || typeof parsed !== "object") return null;
      if (!parsed.map || !parsed.player || !Array.isArray(parsed.entities)) {
        return null;
      }
      parsed.version = SAVE_VERSION;
      ensureDebugDefaults(parsed);
      computeVisibility(parsed, data);
      return parsed;
    } catch (_err) {
      return null;
    }
  }

  return {
    createInitialState,
    movePlayer,
    movePlayerSmooth,
    waitTurn,
    pickupItem,
    useItem,
    dropItem,
    toggleFlashlight,
    lookAround,
    searchArea,
    interactAtTile,
    toggleEquipSlot,
    toggleInventoryHotbar,
    attackWithEquipped,
    runCommand,
    teleportPlayer,
    setFacingAngle,
    getVisionRadius,
    getDaylightInfo,
    tickRealtimeClock,
    updateEntitiesRealtime,
    advanceTurn,
    getTileInfo,
    formatClock,
    serializeState,
    deserializeState
  };
})();
