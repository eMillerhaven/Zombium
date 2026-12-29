# Zombium

An offline-first ASCII survival map & MUD-style text adventure built with plain HTML, CSS, and vanilla JavaScript.

## Structure

- `index.html` — Layout, `<canvas>` map viewport, HTML panels, tooltip, and in-page modals.
- `style.css` — Dark terminal theme and responsive layout.
- `data.js` — Maps, tile definitions, item tables, entities, and lore as plain JS objects (`ZOMBIUM_DATA`).
- `game.js` — Pure game state, movement, line-of-sight, combat, inventory, and MUD command parser (`ZombiumGame`). Zero DOM/canvas calls.
- `render.js` — Canvas rendering, centralized `screenToTile(mouseX, mouseY)`, hover tooltip clamping, audio, and `saveGame(data)` / `loadGame()` + JSON Export/Import.

## Running & Testing

- **Offline:** Double-click `index.html` directly (works over `file://` with no build step or server).
- **Live preview:** Use VS Code's **Live Server** extension (`Go Live`).

## Controls

- **Move / Bump:** `WASD`, Arrow Keys, or Vi-keys (`h/j/k/l/y/u/b/n`)
- **Wait a turn:** `.` or `Space`
- **Pick up loot:** `G`
- **Toggle flashlight:** `F`
- **Zoom map:** Mouse wheel, `+` / `-`, or top-bar buttons
- **Pan map:** Right-drag, Middle-drag, or `Shift` + Left-drag
- **Center camera:** `C` or **Center** button
- **Focus command prompt:** `Enter` or `/`

### Console Commands

`help`, `look`, `n/s/e/w/ne/nw/se/sw`, `go <dir>`, `take`, `search`, `use <# or name>`, `drop <# or name>`, `light`, `wait`, `inv`, `stats`, `clear`

## Milestones

- [x] Starter architecture (`index.html`, `style.css`, `data.js`, `game.js`, `render.js`)
- [x] Canvas ASCII map with zoom, pan, `devicePixelRatio` scaling, and line-of-sight
- [x] Dynamic cursor-following hover tooltip with viewport clamping
- [x] MUD console, inventory actions, vitals, local save, and JSON Export/Import
- [ ] Multiple sectors & transitions
- [ ] Expanded crafting, dialogue trees, and randomized loot tables
- [ ] Deeper sound effects & ambient audio (user-gesture gated)
- [ ] Optional Electron Windows `.exe` wrapper for final release

## Attribution

Map data © OpenStreetMap contributors (ODbL).
