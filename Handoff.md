# Zombium — Project Handoff

This document explains the current state of **Zombium**, its architecture, key design decisions, known issues/unfinished items, and next steps so another developer or AI agent can pick up seamlessly.

---

## 1. Project Concept & Hard Constraints

**Zombium** is a 100% offline-capable, top-down survival & exploration game built with a hybrid `<canvas>` map + dark-terminal HTML/CSS UI (vitals, inventory, hotbar, MUD-style event log, and context menus).

### Non-Negotiable Architecture Rules
- **Vanilla HTML / CSS / JS only:** No bundlers, no build step, no frameworks, no Node.js required during development.
- **100% offline `file://` compatible:**
  - Always use relative paths (`./game.js`, `./style.css`), never leading slashes (`/game.js`).
  - **No `fetch()` calls** for local `.json` / `.geojson` / `.txt` files—all data lives in `.js` files assigning to globals (`ZOMBIUM_DATA`, `window.MAP_DATA`).
  - No ES `import`/`export` modules (avoids `file://` CORS errors). Scripts are loaded in order via `<script>` tags in `index.html`.
- **Separation of concerns:**
  - `game.js` holds pure game state and logic (**zero DOM or `<canvas>` calls**).
  - `render.js` reads state to paint `<canvas>`, update DOM panels, handle input, audio, and saves.
  - `data.js` & `Svelvik-0.2-export.js` hold static world/item/map data.
  - `mapscii.js` is the standalone MapSCII-style vector map renderer.
- **Electron & browser safety:**
  - **No `alert()`, `confirm()`, or `prompt()`** — all dialogs use the in-page HTML `#modal-backdrop`.
  - Saves are wrapped inside `saveGame(data)` / `loadGame()` (`localStorage`) plus JSON **Export / Import** buttons.
  - Web Audio is unlocked only after a user click or keypress.
  - Canvas resolution scales properly with `window.devicePixelRatio` and `ResizeObserver`.

---

## 2. File Map & Script Load Order

Loaded in `index.html` in this exact order:

| File | Size | Role |
| --- | ---: | --- |
| `index.html` | ~5.7 KB | App shell: topbar (mode selector, zoom/center, SFX, Save/Load/Export/Import/New), `<canvas id="map-canvas">`, `#perf-hud`, bottom-left `#hotbar`, right sidebar (Vitals, Inventory, Field Notes), bottom console log + input, `#context-menu`, `#modal-backdrop`. |
| `style.css` | ~12.4 KB | Dark terminal theme, responsive CSS grid, vitals bars, hotbar slots, right-click context menu, modal form styles. |
| `Svelvik-0.2-export.js` | ~3.85 MB | Cleaned OpenStreetMap Overpass GeoJSON for **Svelvik, Norway** (`9,802` features: `7,459` buildings, `1,662` highways, `336` waterways, `160` inland water polygons, `152` forests/woods, `28` coastline features) wrapped as `window.MAP_DATA=...;`. *(Note: `Svelvik-0.1-export.js` is an older, unused export left in the folder and ignored by `index.html`.)* |
| `data.js` | ~36 KB | Global `ZOMBIUM_DATA`: 16 tile definitions (with 4×4 Unicode/Braille `art` & `rowColors`), 8 items (with weapon cooldowns), 3 entity templates (`shambler`, `runner`, `survivor`), procedurally assembled `96×48` starter sector (*Ashford Outskirts + Municipal Annex*), exact 365-day **2026 New York, NY U.S. Naval Observatory sunrise/sunset table** (Standard Time, no DST), and fallback `mapsciiWorld` demo town. |
| `game.js` | ~69 KB | Global `ZombiumGame`: pure playable-mode state, smooth continuous movement (`fx`, `fy`), circle-vs-tile-AABB collision, 120° viewcone + LOS (no corner peeking, see through 1 tree not 2), real-time 1-minute clock + daylight curve, BFS full-path zombie AI with last-known-position chasing, 60° instant melee swipe cone, 6-slot manual hotbar, `E` interaction (2-tile reach), serialization, and `debug` command system. |
| `mapscii.js` | ~52 KB | Global `ZombiumMapSCII`: MapSCII-inspired strict top-down vector renderer (`2×4` Braille sub-pixel buffer + Classic ASCII toggle), GeoJSON importer (`fromGeoJSON`), multi-chain OSM coastline-to-ocean stitcher, 6 building color groups, multi-signal `building=yes` classifier, spatial grid index, Cohen–Sutherland line clipper, hybrid vector mode at `>= 5.0x` zoom, constant-size overlap-free labels, and vector player with wall-edge-only collision. |
| `render.js` | ~65 KB | Main UI/canvas controller: switches between `mapMode = "mapscii"` (startup default) and `"playable"`, offscreen sprite cache for playable tiles, `requestAnimationFrame` loop, keyboard/mouse handlers, right-click & double-click feature inspectors, perf HUD (`debug perf`), modals, Web Audio SFX, and Save/Load/Export/Import. |
| `README.md` | ~2.1 KB | Overview, controls, milestones, and OSM ODbL attribution (`Map data © OpenStreetMap contributors`). |

---

## 3. How the Two Map Modes Work Together

The top-bar dropdown (`#map-mode-select`) switches seamlessly between two modes sharing the same `<canvas>` and `requestAnimationFrame` loop in `render.js`. **On startup, the app opens directly to `Vector Map (MapSCII)`.**

### Mode A: Vector Map (`mapMode === "mapscii"`, Default Startup)
Designed as the prototype for moving Zombium away from strict tile grids onto real-world OSM vector towns (currently **Svelvik, Norway** from `Svelvik-0.2-export.js`).

- **Projection & Scale:** `fromGeoJSON()` projects `(lon, lat)` around the dataset centroid with `cos(centerLat)` longitude correction (`1 world unit = 4 meters`).
- **Rendering Pipeline (`ZombiumMapSCII.render`):**
  1. **Braille / ASCII Pass (`8×12` px cells = `2×4` sub-pixels):** Rasterizes base light-green landmass (`L_LAND`), dark-green forests/parks (`L_FOREST`, `L_PARK`), dark-blue stitched ocean/fjord interiors (`L_OCEAN`), islands punched back to land, inland water (`L_WATER`), light-blue rivers & coastlines (`L_COAST`), roads (`L_STREET`, `L_MAJOR`, `L_HIGHWAY`), and color-coded buildings into a `Uint8Array` sub-pixel buffer, then packs each `2×4` block into Unicode Braille (`U+2800`–`U+28FF`) or Classic ASCII glyphs (`#btn-braille-mode` toggle).
  2. **Camera Sub-Pixel Snapping:** Snaps the Braille pass to whole sub-pixel steps to prevent vertical inter-row shimmer.
  3. **Zoom LOD (`0.04x` to `250.0x`):**
     - **Far (`< 1.05x`):** Landmass, stitched ocean, forests/greenspaces, coastlines, primary highways, town label.
     - **Mid (`1.05x–2.6x`):** Adds secondary/tertiary roads, waterways, highway labels.
     - **Close (`>= 2.6x`):** Adds local/service streets, all building footprints (via `buildingGrid` spatial index), POI/street labels.
     - **Ultra-Close Vector (`>= 5.0x`, `VECTOR_DETAIL_ZOOM`):** Switches roads and building footprints from Braille to crisp native `<canvas>` vector strokes (`lineWidth = 2`), keeping outlines razor-sharp up to `250.0x` (where a single house fills the screen).
  4. **Constant-Size Non-Overlapping Labels:** Sorted by priority; skips any label whose bounding box collides with an already-drawn label.
- **Coastline-to-Ocean Stitcher (`stitchCoastlinesToOcean`):**
  - Chains the 25 directed OSM `natural=coastline` segments by matching endpoints, then walks clockwise along the dataset bounding box from each chain's `end` to the **next** chain's `start`. This correctly handles opposing fjord shores (west bank + east bank of Drammensfjord) without flooding land.
- **Building Classification & Floors:**
  - **6 color groups:** Residential (`#dfd0ad`), Utility/Outbuildings (`#8f9ba8`), Commercial/Shops (`#e6ad55`), Industrial (`#cf7355`), Civic/Government (`#6ec2e0`), Religious (`#b892e3`).
  - **`building=yes` auto-classifier (`classifyGenericBuildings`):** Infers types for the `398` generic `building=yes` polygons using area (`m²`), aspect ratio, touching walls, forest containment, water proximity, and neighboring typed buildings; tags them with `building:inferred`.
  - **Floors:** Uses `building:levels` when present (`152` buildings in Svelvik), otherwise assigns a typed estimate (`floors: "2 (est.)"`, etc.).
- **Vector Player & Controls:**
  - Small circle (`radius = 0.1125` world units).
  - **Left-click (no drag):** Teleports player to clicked point. Allows teleporting **inside** buildings; only nudges if clicking directly onto a wall edge.
  - **`WASD` (+ `Shift` for 4× sprint):** Moves player with sub-stepped wall-edge collision (`resolveWallEdges` + `crossedAnyWall` guard so converging walls between close buildings can never squeeze the player through a wall), snapping camera to player.
  - **Arrow keys / Drag:** Pan camera freely; moving with `WASD` snaps camera back to player.
  - **Right-click (or Double-click):** `pickFeatureAtScreen()` inspects **any** feature with `key=value` tags (buildings, roads, waterways, coastlines, inland water, stitched ocean/fjord, forests/parks, and `miscFeatures` like `amenity`, `landuse`, `man_made`, `power`, `tourism`, `Point` POIs).

### Mode B: Playable Map (`mapMode === "playable"`)
The earlier full survival gameplay prototype on the `96×48` tile map (paused automatically while viewing Vector Map).

- **Movement & Collision:** Smooth off-grid `(fx, fy)` coordinates (`ACTOR_RADIUS = 0.32`), circle-vs-tile-AABB exterior collision, `WASD` walk (20% faster than shamblers, 0 stamina drain), `Left Shift` sprint (2× walk, drains `7` stamina/sec, disabled at 0 stamina; regens `2` stamina/in-game-min when stopped), water (`~`) slows to `25%`.
- **Vision & Lighting:** 120° mouse-aimed viewcone (`VIEW_CONE_HALF_RAD = 60°`), no corner peeking, all walkable tiles + windows (`w`) + fences (`F`) see-through, trees (`T`) see-through for 1 tile not 2, hallway wall reveal, exterior perimeter border on visible tiles, and real-time day/night fade tied to the 2026 NYC sunrise/sunset table (`24` game hrs / real hr default, 1-minute steps). Flashlight starts OFF and gives no boost above `75%` daylight.
- **Combat & AI:** Left-click or `Space` triggers an instant 60° melee arc check (`crowbar` 1.0s cooldown, bare hands 0.5s) with a 100ms counter-clockwise swipe animation. Zombies (`shambler` and `runner`) pathfind via full cached BFS paths (`750` ms / `500` ms repath), sidestep corners, follow last-known player position when LOS breaks, fade out over `500` ms when leaving viewcone, and emit attack swipe cones.
- **Inventory & Console:** 6-slot manual hotbar (`1`–`6`, no auto-equip; `Equip`/`Unequip` in Inventory sidebar), `E` interacts within 2 tiles, right-click inspects tiles, console auto-pauses when focused (info + `debug` commands only; `debug on` enables short commands without `debug `; repeat messages collapse with `[xN]` over a 3-message window).

---

## 4. Key Decisions Made

1. **Offscreen Sprite Cache for Playable Mode:** Pre-renders 4×4 Unicode/Braille tiles once per zoom level with brightness/saturation baked in (`brightness(1.92)`), eliminating per-frame `ctx.filter` and 16× `fillText()` overhead.
2. **Kept All "Questionable" OSM Tags in `Svelvik-0.2-export.js`:** Stripped only clearly redundant OSM admin metadata (`@id`, `ref:bygningsnr`, `source`, `wikidata`, `image`, `piste:*`, etc.), cutting size from `12.35 MB` → `3.85 MB` (`-68.8%`) while keeping `building:levels`, `roof:levels`, `surface`, `maxspeed`, `lit`, `bridge`, `tunnel`, `ele`, `amenity`, `leaf_type`, etc. intact for future gameplay systems.
3. **Hybrid Braille + Vector Rendering (`>= 5.0x`):** Keeps the MapSCII Braille aesthetic at region/town/neighborhood scales while switching roads & buildings to crisp `<canvas>` vector paths at street/house zoom (`5.0x–250.0x`), solving both close-zoom FPS drops and vertical Braille aliasing.
4. **Wall-Edge-Only Collision + Segment-Crossing Guard:** Lets the player teleport inside buildings without being ejected while preventing close adjacent buildings from squeezing the player through walls during `WASD` movement.

---

## 5. Known Issues, Limitations & Unfinished Work

- **Two Disconnected Worlds:** `Playable Map` (`game.js`) and `Vector Map` (`mapscii.js`) are currently separate prototypes. The vector map has **no zombies, loot, viewcone, day/night lighting, doors/interiors, or inventory interaction yet**—only the small player dot, building wall collision, and right-click feature inspector.
- **No Doors in OSM Building Polygons:** Because OSM building footprints are closed polygons with no doorway gaps, you can currently only enter a building on the Vector Map by **left-click teleporting** inside it (walking in/out through walls is blocked).
- **OSM Coastline Edge Cases:** Multi-chain stitching works well for Svelvik's fjord, though tiny coastal inlets or exports with disconnected/reversed coastline fragments in other OSM regions could still need manual fallback or pre-clipped ocean polygons.
- **Large File Size (`Svelvik-0.2-export.js` is `3.85 MB`):** Still uses 7-decimal coordinates (~1 cm precision). Rounding coordinates to 5 decimal places (~1.1 m) and stripping any unneeded "unsure" tags later would shrink it by another ~40–50%.
- **Unused Legacy File:** `Svelvik-0.1-export.js` (`1.74 MB`) is still in the repo root (not loaded by `index.html`) and can be deleted once no longer needed.
- **Right Sidebar & Topbar in Vector Mode:** In Vector Map mode, the right sidebar still displays the playable-mode Vitals/Inventory/Field Notes (paused), and `Save`/`Load`/`New` operate on the playable-mode `state` rather than the vector-map player position.
- **No Automated Tests / No Node.js on This Machine:** Syntax & data validation were done via PowerShell and manual browser testing in `index.html`.

---

## 6. Recommended Next Steps

1. **Decide on Unifying the Two Modes:** Port the playable game systems (**120° viewcone + LOS raycasting against building walls, day/night lighting, zombies with vector/navmesh or grid-overlay pathfinding, combat swipes, and loot**) onto the **MapSCII Vector Map** so Svelvik becomes the real playable world.
2. **Procedural Building Entrances & Interiors:** Generate at least one doorway gap on the street-facing wall of every building polygon (oriented toward the nearest road segment) so the player can walk in and out naturally without click-teleporting, and use `floors` (`building:levels`) for multi-story interiors.
3. **Final Tag & Coordinate Pruning Pass:** Once you decide which of the kept OSM tags (`surface`, `lit`, `bridge`, `ele`, `amenity`, `building:levels`, etc.) you want for gameplay, strip the rest and round coordinates to 5 decimal places to make `Svelvik-0.2-export.js` leaner and faster to load.
4. **Vector Map Polish:**
   - Optional legend showing the 6 building color groups.
   - Surface/road-type speed modifiers (e.g., `asphalt` vs `gravel` vs `water`) using the kept `surface` tags.
   - Clean up unused `Svelvik-0.1-export.js` and sync `README.md` with the latest controls.
