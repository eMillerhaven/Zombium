/**
 * Zombium - Static World Data
 * Plain JS objects only (no fetch(), works 100% offline via file://).
 */
const ZOMBIUM_DATA = (function () {
  "use strict";

  const tiles = {
    ".": {
      id: "road",
      glyph: ".",
      art: [
        "· ⡀ ",
        " ⠁ ·",
        "⠒ · ",
        "  ⠂ "
      ],
      name: "Cracked Asphalt",
      fg: "#6f7782",
      bg: "#15181c",
      walkable: true,
      opaque: false,
      desc: "Weathered pavement littered with grit and faded lane paint."
    },
    ",": {
      id: "grass",
      glyph: ",",
      art: [
        "⢀⡄ ⡀",
        "⠈⠁⢀⡄",
        "⡄ ⠈⠁",
        "⠁⡀ ⡄"
      ],
      name: "Overgrown Grass",
      fg: "#4e7a52",
      bg: "#101712",
      walkable: true,
      opaque: false,
      desc: "Dry knee-high weeds swaying softly in the stale breeze."
    },
    "T": {
      id: "tree",
      glyph: "T",
      art: [
        " ⣠⣦ ",
        "⣴⣿⣿⣦",
        "⠈⢻⡟⠁",
        " ⢸⡇ "
      ],
      rowColors: ["#2f6b43", "#2f6b43", "#2f6b43", "#8a5a3c"],
      name: "Dead Pine",
      fg: "#2f6b43",
      bg: "#0e1510",
      walkable: false,
      opaque: false,
      foliage: true,
      desc: "A gnarled pine choked with pale lichen. You can see past one tree, but not two."
    },
    "#": {
      id: "wall",
      glyph: "#",
      art: [
        "▛▀▀▜",
        "▌▄▄▐",
        "▌▀▀▐",
        "▙▄▄▟"
      ],
      name: "Concrete Wall",
      fg: "#9aa2ac",
      bg: "#262b31",
      walkable: false,
      opaque: true,
      desc: "Reinforced masonry stained with rainwater and soot."
    },
    "+": {
      id: "door",
      glyph: "+",
      art: [
        "╔══╗",
        "║  ║",
        "║ ∙║",
        "╚══╝"
      ],
      name: "Heavy Door",
      fg: "#c89f63",
      bg: "#221d16",
      walkable: false,
      opaque: true,
      door: true,
      desc: "A latched wooden door. Bump into it or press E/walk to force it open."
    },
    "/": {
      id: "door_open",
      glyph: "/",
      art: [
        "╔═  ",
        "║   ",
        "║   ",
        "╚═  "
      ],
      name: "Open Doorway",
      fg: "#9c7b4d",
      bg: "#171410",
      walkable: true,
      opaque: false,
      desc: "The doorway stands ajar, letting a faint draft drift through."
    },
    "~": {
      id: "water",
      glyph: "~",
      art: [
        "≈  ≈",
        " ≈≈ ",
        "≈  ≈",
        " ≈≈ "
      ],
      name: "Murky River",
      fg: "#3c7da6",
      bg: "#0c1922",
      walkable: true,
      opaque: false,
      desc: "Slow-moving dark water smelling of rust and silt. Wadeable, but slows movement to 25%."
    },
    "=": {
      id: "bridge",
      glyph: "=",
      art: [
        "╤══╤",
        "│┼┼│",
        "│┼┼│",
        "╧══╧"
      ],
      name: "Timber Bridge",
      fg: "#9b7a52",
      bg: "#1c1813",
      walkable: true,
      opaque: false,
      desc: "Warped planks bolted across steel girders. Creaks underfoot."
    },
    "o": {
      id: "car",
      glyph: "o",
      art: [
        " ▄▄ ",
        "▐██▌",
        "▐▀▀▌",
        "▀  ▀"
      ],
      name: "Abandoned Wreck",
      fg: "#b85d4c",
      bg: "#1b1717",
      walkable: false,
      opaque: false,
      desc: "A rusted sedan with shattered windows and flat tires."
    },
    ":": {
      id: "rubble",
      glyph: ":",
      art: [
        "▄ ⠁⡀",
        "⠈▚ ▄",
        "⡀▄ ⠁",
        "⠈ ▀ "
      ],
      name: "Rubble",
      fg: "#7c7770",
      bg: "#181715",
      walkable: true,
      opaque: false,
      desc: "Broken cinderblocks and glass shards. Crunch loudly if stepped on."
    },
    "b": {
      id: "floor",
      glyph: ".",
      art: [
        "┌─┬─",
        "│ │ ",
        "├─┼─",
        "│ │ "
      ],
      name: "Tile Floor",
      fg: "#626973",
      bg: "#191c20",
      walkable: true,
      opaque: false,
      desc: "Dusty linoleum marked with muddy boot prints."
    },
    "S": {
      id: "safehouse",
      glyph: ".",
      art: [
        "═╤══",
        "══╤═",
        "╤═══",
        "═══╤"
      ],
      name: "Safehouse Floor",
      fg: "#7fa67e",
      bg: "#141d15",
      walkable: true,
      opaque: false,
      desc: "Reinforced plank flooring. It feels slightly safer here."
    },
    "H": {
      id: "clinic",
      glyph: "+",
      art: [
        "·┼·┼",
        "┼·┼·",
        "·┼·┼",
        "┼·┼·"
      ],
      name: "Clinic Floor",
      fg: "#8ec5d6",
      bg: "#121e22",
      walkable: true,
      opaque: false,
      desc: "Cold sterile tiles smelling faintly of antiseptic."
    },
    "C": {
      id: "crate",
      glyph: "C",
      art: [
        "┌──┐",
        "│╲╱│",
        "│╱╲│",
        "└──┘"
      ],
      name: "Supply Crate",
      fg: "#d6b05c",
      bg: "#211c12",
      walkable: true,
      opaque: false,
      desc: "A weathered wooden crate. Use 'search' or 'take' to inspect it."
    },
    "F": {
      id: "fence",
      glyph: "F",
      art: [
        "╳╳╳╳",
        "╳╳╳╳",
        "╳╳╳╳",
        "╳╳╳╳"
      ],
      name: "Chain-Link Fence",
      fg: "#8c96a4",
      bg: "#13171b",
      walkable: false,
      opaque: false,
      desc: "Rusted wire mesh. You can see right through it, but you cannot pass."
    },
    "w": {
      id: "window",
      glyph: "=",
      art: [
        "┌──┐",
        "│╱ │",
        "│ ╱│",
        "└──┘"
      ],
      name: "Cracked Window",
      fg: "#79c0ff",
      bg: "#18232d",
      walkable: false,
      opaque: false,
      desc: "Dirty reinforced glass. Blocks movement, but lets light and sight through."
    }
  };

  const items = {
    crowbar: {
      id: "crowbar",
      name: "Crowbar",
      glyph: ")",
      art: [
        "    ",
        "╭───",
        "│  ┘",
        "    "
      ],
      color: "#c5ccd4",
      type: "weapon",
      damage: 18,
      attackCooldownMs: 1000,
      weight: 2.0,
      desc: "A bent red steel bar. Reliable for cracking skulls and doors."
    },
    flashlight: {
      id: "flashlight",
      name: "Flashlight",
      glyph: "*",
      art: [
        "    ",
        "▄▄▄▜",
        "▀▀▀▟",
        "    "
      ],
      color: "#f0d46a",
      type: "tool",
      weight: 0.6,
      desc: "A scuffed aluminum torch. Toggle with [F] or 'light' to extend vision."
    },
    bandage: {
      id: "bandage",
      name: "Bandage",
      glyph: "!",
      art: [
        "    ",
        "┌──┐",
        "│┼┼│",
        "└──┘"
      ],
      color: "#e6edf3",
      type: "medical",
      heal: 25,
      weight: 0.2,
      desc: "Clean gauze strip. Stops bleeding and restores 25 HP."
    },
    medkit: {
      id: "medkit",
      name: "Field Medkit",
      glyph: "!",
      art: [
        " ┌┐ ",
        "╔╪╪╗",
        "║✚✚║",
        "╚══╝"
      ],
      color: "#ff7b72",
      type: "medical",
      heal: 55,
      weight: 1.0,
      desc: "Sealed trauma pouch with sutures and antiseptic. Restores 55 HP."
    },
    canned_food: {
      id: "canned_food",
      name: "Canned Beans",
      glyph: "%",
      art: [
        " ▄▄ ",
        "▐▀▀▌",
        "▐══▌",
        " ▀▀ "
      ],
      color: "#d99b52",
      type: "food",
      hunger: 35,
      weight: 0.8,
      desc: "Unlabeled tin, still intact. Restores 35 Hunger."
    },
    water_bottle: {
      id: "water_bottle",
      name: "Water Bottle",
      glyph: "%",
      art: [
        " ▗▖ ",
        " ▐▌ ",
        "▐██▌",
        " ▀▀ "
      ],
      color: "#58a6ff",
      type: "drink",
      thirst: 40,
      stamina: 15,
      weight: 0.7,
      desc: "Mostly clear drinking water. Restores 40 Thirst and 15 Stamina."
    },
    radio: {
      id: "radio",
      name: "Crank Radio",
      glyph: "?",
      art: [
        "   │",
        "┌──┴",
        "│▒∘│",
        "└──┘"
      ],
      color: "#7ee787",
      type: "quest",
      weight: 0.9,
      desc: "Picks up faint static on Channel 4—maybe a survivor signal out east."
    },
    keycard: {
      id: "keycard",
      name: "Clinic Keycard",
      glyph: "-",
      art: [
        "    ",
        "┌──┐",
        "│▀▀│",
        "└──┘"
      ],
      color: "#79c0ff",
      type: "key",
      weight: 0.1,
      desc: "Plastic access badge marked 'ASHFORD CLINIC - EAST WING'."
    }
  };

  const entityTemplates = {
    shambler: {
      kind: "shambler",
      name: "Shambler",
      glyph: "z",
      art: [
        " ⣠⡀ ",
        "⢀⣾⡄ ",
        " ⣷  ",
        " ⠏⠹ "
      ],
      color: "#7fbf5b",
      hp: 36,
      damage: 11,
      xp: 15,
      desc: "A slow, rotting corpse drawn to footsteps and light."
    },
    runner: {
      kind: "runner",
      name: "Hollow Runner",
      glyph: "Z",
      art: [
        " ⢠⡄ ",
        "⠋⣿⠊ ",
        "⢀⣿⡀ ",
        "⠊  ⠑"
      ],
      color: "#e06c5c",
      hp: 26,
      damage: 15,
      xp: 25,
      desc: "Gaunt and twitching. Hits harder and closes distance fast."
    },
    survivor: {
      kind: "survivor",
      name: "Watchman Mara",
      glyph: "N",
      art: [
        " ⣠⡄ ",
        "⢰⣿⡆ ",
        " ⣿∙ ",
        " ┘└ "
      ],
      color: "#6ec4e8",
      hp: 60,
      damage: 0,
      friendly: true,
      desc: "A weary scout huddled inside the safehouse, tending a dim lantern."
    }
  };

  const playerArt = [
    " ⣠⡄ ",
    "⢀⣿⡀ ",
    " ⣿  ",
    " ┘└ "
  ];

  // 96 x 48 sector (4x area): Ashford Outskirts + Eastern Annex
  const MAP_W = 96;
  const MAP_H = 48;
  const baseSector = [
    "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT",
    "TTT,,,,,,T,,,,,,,~~~,,,,,,,,T,,,,,,,,,,,,,,,TTTT",
    "TT,,,,,,,,,,,,,,,~~~,,,,,,,,,T,,,,########,,,,TT",
    "TT,,#######,,,,,~~~,,,,,,,,,,,,,,,#HHHHHH#,,,,TT",
    "TT,,#SSSSSw,,,,,~~~,,,,T,,,,,,,,,,#HCHHH+#,,,,TT",
    "TT,,#SSSSS+..,,,~~~,,,,,,,,,,,,,,,#HHHHHH#,,,,TT",
    "TT,,#SSSSS#..,,,~~~,,,,,,o,,,,,,,,###+####,,,,TT",
    "TT,,###+###..,,,~~~,,,,,,,,,,,,,,,..,..,..,,,,TT",
    "TT,,,,,.,...,===~~~===............,..o.,..,,,,TT",
    "TT,,,.........===~~~===...o.......,..,..,,,,,TTT",
    "TT,,,.o.,.....,,~~~,,,,FF,:,......,..,..,,,,,,TT",
    "TT,,,.,.,,,,,,.,~~~,,,,..,:,..######+###,,,,,,TT",
    "TT,,,.,.,,,,,,.,~~~,,,,,,,:...#bbbbbbbb#,,,,,,TT",
    "TT,,,,.,######+,~~~,,,,,,,,,,,#bbCbbbbb#,,,T,,TT",
    "TT,,,,,#bbbbbb#,~~~,,,,,T,,,,,#bbbbbbbb#,,TTT,TT",
    "TT,,T,,#bbCbbb+,~~~,,,,,,,,,,,####+#####,,,,,,TT",
    "TT,,TT,#bbbbbb#,~~~,,,,,,,,,,,,,,,..,,,o,,,,,,TT",
    "TT,,,,,###+####,~~~,,,,o,,,,,,,,,,..,,,,,,,,,,TT",
    "TT,,,,,,,,,..,===~~~===...........,.T,,,,,,,,,TT",
    "TT,,,,o,,,,..,===~~~===...:,......,TTT,,,,,,,,TT",
    "TT,,,,,,,,,T,,,,~~~,,,,,,,,T,,,,,,,,,,,,,,,,,,TT",
    "TTT,,,,,,,TT,,,,~~~,,,,,,,,TT,,,,,,,T,,,,,,,,TTT",
    "TTTT,,,,,TTT,,,,~~~,,,,,,,,TTT,,,,,TTT,,,,,,TTTT",
    "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT"
  ];

  const grid = Array.from({ length: MAP_H }, function (_, y) {
    return Array.from({ length: MAP_W }, function (_, x) {
      if (x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) return "T";
      if (x <= 1 || y <= 1 || x >= MAP_W - 2 || y >= MAP_H - 2) {
        return (x + y) % 5 === 0 ? "T" : ",";
      }
      return ",";
    });
  });

  function setCell(x, y, ch) {
    if (y > 0 && y < MAP_H - 1 && x > 0 && x < MAP_W - 1) grid[y][x] = ch;
  }

  function fillRect(x0, y0, w, h, ch) {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) setCell(x, y, ch);
    }
  }

  function drawBox(x0, y0, w, h, wallCh, floorCh) {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const edge = x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1;
        setCell(x, y, edge ? wallCh : floorCh);
      }
    }
  }

  // Stamp starter sector into upper-left (0..47, 0..23), opening its east/south edges
  for (let y = 0; y < baseSector.length; y++) {
    for (let x = 0; x < baseSector[y].length; x++) {
      let ch = baseSector[y][x];
      if ((y === 23 || x === 47) && y > 0 && x > 0) ch = ",";
      setCell(x, y, ch);
    }
  }

  // Continue river southward through x=16..18
  for (let y = 22; y < MAP_H - 1; y++) {
    setCell(16, y, "~");
    setCell(17, y, "~");
    setCell(18, y, "~");
  }

  // Main east-west road & north-south avenue
  fillRect(36, 8, 52, 2, ".");
  fillRect(36, 18, 52, 2, ".");
  fillRect(35, 16, 2, 26, ".");
  fillRect(14, 34, 70, 2, ".");
  // Southern bridge across river
  fillRect(14, 33, 7, 4, "=");
  fillRect(16, 33, 3, 4, "=");

  // Scattered eastern/southern pine groves & wrecks
  const treeClusters = [
    [52, 4, 4, 3], [78, 3, 6, 4], [24, 28, 4, 3], [8, 28, 4, 4],
    [40, 41, 6, 3], [86, 26, 5, 5], [26, 40, 5, 3], [6, 39, 5, 4]
  ];
  treeClusters.forEach(function (c) {
    for (let y = c[1]; y < c[1] + c[3]; y++) {
      for (let x = c[0]; x < c[0] + c[2]; x++) {
        if ((x * 7 + y * 13) % 3 !== 0) setCell(x, y, "T");
      }
    }
  });
  setCell(48, 9, "o");
  setCell(62, 19, "o");
  setCell(30, 35, "o");
  setCell(72, 34, "o");
  setCell(54, 10, ":");
  setCell(55, 10, ":");
  setCell(36, 28, ":");
  setCell(48, 24, "F");
  setCell(49, 24, "F");
  setCell(50, 24, "F");

  // Multi-room Municipal Annex (52..82, 23..40) — 5 rooms + central hallway
  drawBox(52, 23, 31, 18, "#", "b");
  // Exterior windows & entrances
  setCell(56, 23, "w"); setCell(64, 23, "w"); setCell(74, 23, "w");
  setCell(56, 40, "w"); setCell(70, 40, "w"); setCell(78, 40, "w");
  setCell(52, 27, "w"); setCell(82, 36, "w");
  setCell(52, 34, "+"); // West main entrance off road
  setCell(66, 23, "+"); // North entrance
  setCell(66, 40, "+"); // South entrance
  setCell(82, 31, "+"); // East side entrance

  // Central horizontal hallway wall lines (hallway rows 31..32)
  for (let x = 53; x <= 81; x++) {
    setCell(x, 30, "#");
    setCell(x, 33, "#");
  }
  // Vertical room dividers
  for (let y = 24; y <= 29; y++) {
    setCell(62, y, "#"); // Lobby | Office
    setCell(72, y, "#"); // Office | Supply Room
  }
  for (let y = 34; y <= 39; y++) {
    setCell(63, y, "#"); // Break Room | Infirmary
    setCell(73, y, "#"); // Infirmary | Storage
  }
  // Infirmary sterile floor
  fillRect(64, 34, 9, 6, "H");

  // Interior doors connecting all 5 rooms to the hallway
  setCell(57, 30, "+"); // Lobby door
  setCell(66, 30, "+"); // Office door
  setCell(76, 30, "+"); // North Supply door
  setCell(58, 33, "+"); // Break Room door
  setCell(68, 33, "+"); // Infirmary door
  setCell(77, 33, "+"); // South Storage door
  // Hallway connectors near main doors
  setCell(52, 31, "+"); setCell(52, 32, "+");
  setCell(66, 30, "+"); setCell(66, 33, "+");

  // Crates inside the multi-room building
  setCell(75, 25, "C");
  setCell(79, 27, "C");
  setCell(69, 37, "C");
  setCell(78, 36, "C");
  setCell(55, 36, "C");

  const rawMap = grid.map(function (row) { return row.join(""); });

  const startingPlayer = {
    x: 7,
    y: 5,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    hunger: 85,
    maxHunger: 100,
    thirst: 80,
    maxThirst: 100,
    flashlightOn: false,
    inventory: ["crowbar", "flashlight", "bandage", "water_bottle"]
  };

  const startingEntities = [
    { template: "survivor", x: 5, y: 4 },
    { template: "shambler", x: 11, y: 9 },
    { template: "shambler", x: 24, y: 9 },
    { template: "shambler", x: 28, y: 12 },
    { template: "runner", x: 35, y: 8 },
    { template: "shambler", x: 39, y: 17 },
    { template: "shambler", x: 26, y: 19 },
    { template: "runner", x: 37, y: 4 },
    // Extended map & Municipal Annex threats
    { template: "shambler", x: 46, y: 14 },
    { template: "runner", x: 58, y: 19 },
    { template: "shambler", x: 35, y: 28 },
    { template: "shambler", x: 60, y: 31 },
    { template: "runner", x: 67, y: 27 },
    { template: "shambler", x: 75, y: 37 },
    { template: "shambler", x: 24, y: 35 }
  ];

  const startingLoot = [
    { itemId: "canned_food", x: 10, y: 15 },
    { itemId: "water_bottle", x: 33, y: 13 },
    { itemId: "medkit", x: 36, y: 4 },
    { itemId: "radio", x: 6, y: 6 },
    { itemId: "keycard", x: 32, y: 12 },
    { itemId: "bandage", x: 24, y: 18 },
    { itemId: "canned_food", x: 37, y: 16 },
    // Municipal Annex crates
    { itemId: "canned_food", x: 75, y: 25 },
    { itemId: "water_bottle", x: 79, y: 27 },
    { itemId: "medkit", x: 69, y: 37 },
    { itemId: "bandage", x: 78, y: 36 },
    { itemId: "radio", x: 55, y: 36 }
  ];

  const introLog = [
    { text: "=== ZOMBIUM :: ASHFORD OUTSKIRTS ===", kind: "title" },
    {
      text: "Day 14 since the sirens stopped. Rain drums lightly on the safehouse roof.",
      kind: "story"
    },
    {
      text: "Watchman Mara whispers: \"Bridge to the east is still standing. Check the diner and the clinic for supplies before nightfall.\"",
      kind: "story"
    },
    {
      text: "Move with WASD / Arrows. Hover the map to inspect tiles. Type 'help' in the console for commands.",
      kind: "system"
    }
  ];

  const objectiveText =
    "Explore Ashford Outskirts across the murky river. Search the Diner (south-east) and Clinic (north-east) for food, water, and a medkit.";

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const monthShortNames = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];
  const monthDays2026 = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  // Exact 2026 New York, NY (W073 55, N40 44) U.S. Naval Observatory table
  // Zone: 5h West of Greenwich (Standard Time, NO daylight saving time).
  // Format: [monthIndex][dayIndex] = [riseHHMM, setHHMM]
  const rawSunTable2026 = [
    // Jan (31)
    ["0720 1639","0720 1640","0720 1641","0720 1642","0720 1643","0720 1644","0720 1645","0720 1646","0719 1647","0719 1648","0719 1649","0719 1650","0718 1651","0718 1652","0718 1653","0717 1654","0717 1655","0716 1656","0716 1658","0715 1659","0714 1700","0714 1701","0713 1702","0712 1704","0712 1705","0711 1706","0710 1707","0709 1708","0708 1710","0707 1711","0707 1712"],
    // Feb (28)
    ["0706 1713","0705 1715","0704 1716","0703 1717","0701 1718","0700 1720","0659 1721","0658 1722","0657 1723","0656 1724","0655 1726","0653 1727","0652 1728","0651 1729","0649 1731","0648 1732","0647 1733","0645 1734","0644 1735","0643 1737","0641 1738","0640 1739","0638 1740","0637 1741","0636 1742","0634 1744","0633 1745","0631 1746"],
    // Mar (31)
    ["0629 1747","0628 1748","0626 1749","0625 1750","0623 1752","0622 1753","0620 1754","0619 1755","0617 1756","0615 1757","0614 1758","0612 1759","0610 1800","0609 1801","0607 1802","0606 1804","0604 1805","0602 1806","0601 1807","0559 1808","0557 1809","0556 1810","0554 1811","0552 1812","0551 1813","0549 1814","0547 1815","0546 1816","0544 1817","0542 1818","0541 1819"],
    // Apr (30)
    ["0539 1820","0537 1822","0536 1823","0534 1824","0533 1825","0531 1826","0529 1827","0528 1828","0526 1829","0525 1830","0523 1831","0521 1832","0520 1833","0518 1834","0517 1835","0515 1836","0514 1837","0512 1838","0511 1839","0509 1840","0508 1841","0506 1843","0505 1844","0504 1845","0502 1846","0501 1847","0459 1848","0458 1849","0457 1850","0456 1851"],
    // May (31)
    ["0454 1852","0453 1853","0452 1854","0450 1855","0449 1856","0448 1857","0447 1858","0446 1859","0445 1900","0444 1901","0443 1902","0441 1903","0440 1904","0440 1905","0439 1906","0438 1907","0437 1908","0436 1909","0435 1910","0434 1911","0433 1912","0433 1913","0432 1913","0431 1914","0430 1915","0430 1916","0429 1917","0429 1918","0428 1918","0428 1919","0427 1920"],
    // June (30)
    ["0427 1921","0426 1921","0426 1922","0426 1923","0425 1924","0425 1924","0425 1925","0424 1925","0424 1926","0424 1926","0424 1927","0424 1927","0424 1928","0424 1928","0424 1929","0424 1929","0424 1929","0424 1930","0424 1930","0424 1930","0425 1930","0425 1931","0425 1931","0425 1931","0426 1931","0426 1931","0426 1931","0427 1931","0427 1931","0428 1931"],
    // July (31)
    ["0428 1931","0429 1931","0429 1930","0430 1930","0430 1930","0431 1930","0432 1929","0432 1929","0433 1929","0434 1928","0434 1928","0435 1927","0436 1927","0437 1926","0437 1926","0438 1925","0439 1924","0440 1924","0441 1923","0442 1922","0442 1921","0443 1921","0444 1920","0445 1919","0446 1918","0447 1917","0448 1916","0449 1915","0450 1914","0451 1913","0451 1912"],
    // Aug (31)
    ["0452 1911","0453 1910","0454 1909","0455 1908","0456 1906","0457 1905","0458 1904","0459 1903","0500 1902","0501 1900","0502 1859","0503 1858","0504 1856","0505 1855","0506 1854","0507 1852","0508 1851","0509 1849","0510 1848","0511 1846","0512 1845","0513 1843","0514 1842","0515 1840","0516 1839","0517 1837","0518 1836","0519 1834","0520 1833","0521 1831","0522 1829"],
    // Sept (30)
    ["0523 1828","0524 1826","0525 1825","0526 1823","0527 1821","0528 1820","0529 1818","0530 1816","0531 1815","0532 1813","0533 1811","0534 1810","0534 1808","0535 1806","0536 1805","0537 1803","0538 1801","0539 1759","0540 1758","0541 1756","0542 1754","0543 1753","0544 1751","0545 1749","0546 1748","0547 1746","0548 1744","0549 1743","0550 1741","0551 1739"],
    // Oct (31)
    ["0552 1738","0553 1736","0554 1734","0555 1733","0556 1731","0557 1729","0558 1728","0600 1726","0601 1725","0602 1723","0603 1721","0604 1720","0605 1718","0606 1717","0607 1715","0608 1714","0609 1712","0610 1711","0611 1709","0612 1708","0614 1706","0615 1705","0616 1704","0617 1702","0618 1701","0619 1659","0620 1658","0621 1657","0623 1656","0624 1654","0625 1653"],
    // Nov (30)
    ["0626 1652","0627 1651","0628 1650","0630 1648","0631 1647","0632 1646","0633 1645","0634 1644","0636 1643","0637 1642","0638 1641","0639 1640","0640 1639","0641 1638","0643 1638","0644 1637","0645 1636","0646 1635","0647 1635","0648 1634","0650 1633","0651 1633","0652 1632","0653 1632","0654 1631","0655 1631","0656 1630","0657 1630","0658 1629","0659 1629"],
    // Dec (31)
    ["0700 1629","0701 1629","0702 1628","0703 1628","0704 1628","0705 1628","0706 1628","0707 1628","0708 1628","0709 1628","0710 1628","0710 1628","0711 1629","0712 1629","0713 1629","0713 1629","0714 1630","0715 1630","0715 1631","0716 1631","0716 1631","0717 1632","0717 1632","0718 1633","0718 1634","0718 1634","0719 1635","0719 1636","0719 1636","0719 1637","0720 1638"]
  ];

  function hhmmToMinutes(str) {
    const h = parseInt(str.slice(0, 2), 10);
    const m = parseInt(str.slice(2, 4), 10);
    return h * 60 + m;
  }

  const sunTable2026 = rawSunTable2026.map(function (monthRows) {
    return monthRows.map(function (pair) {
      const parts = pair.split(" ");
      return {
        rise: hhmmToMinutes(parts[0]),
        set: hhmmToMinutes(parts[1])
      };
    });
  });

  // =========================================================================
  // MapSCII-inspired Vector Town Dataset (strict top-down, world coords)
  // World spans roughly [-520..520, -340..340], town center around (0, 0).
  // =========================================================================
  const mapsciiWorld = (function () {
    // Helper to create an axis-aligned rectangular footprint polygon
    function rectPoly(x, y, w, h) {
      return [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h]
      ];
    }

    // L-shaped house/building footprint
    function lPoly(x, y, w, h, cutW, cutH) {
      return [
        [x, y],
        [x + w, y],
        [x + w, y + h - cutH],
        [x + w - cutW, y + h - cutH],
        [x + w - cutW, y + h],
        [x, y + h]
      ];
    }

    // Water bodies (polygons filled at all LODs; coastline outlined)
    const waterBodies = [
      {
        name: "Ashford Sound",
        poly: [
          [-560, 220], [-420, 208], [-310, 195], [-210, 212], [-125, 192],
          [-55, 178], [15, 188], [85, 172], [155, 160], [220, 138],
          [290, 122], [360, 92], [430, 58], [495, 15], [560, -25],
          [560, 380], [-560, 380]
        ]
      },
      {
        name: "Mirror Lake",
        poly: [
          [-345, -185], [-295, -215], [-230, -205], [-195, -172],
          [-205, -128], [-252, -108], [-318, -118], [-355, -150]
        ]
      }
    ];

    // Winding river & tributary (polylines with world-space width)
    const rivers = [
      {
        name: "Ashford River",
        width: 14,
        minTier: 0,
        pts: [
          [-165, -340], [-145, -265], [-115, -205], [-88, -145],
          [-72, -88], [-64, -30], [-68, 28], [-58, 84],
          [-44, 138], [-32, 188]
        ]
      },
      {
        name: "Mill Creek",
        width: 6,
        minTier: 1,
        pts: [
          [-225, -135], [-175, -115], [-128, -96], [-72, -88]
        ]
      }
    ];

    // County / region outer border (shown at all LODs, prominent at Far zoom)
    const borders = [
      {
        name: "Ashford County",
        pts: [
          [-470, -290], [-120, -305], [220, -295], [445, -255],
          [480, -80], [455, 25], [340, 108], [185, 158],
          [10, 186], [-210, 206], [-440, 202], [-485, 40], [-470, -290]
        ]
      }
    ];

    // Forest, marsh & park patches (Mid + Close)
    const zones = [
      {
        kind: "forest",
        name: "Pinewood Ridge",
        minTier: 0,
        poly: [
          [-440, -265], [-230, -275], [-185, -230], [-220, -210],
          [-305, -225], [-365, -190], [-375, -115], [-435, -105]
        ]
      },
      {
        kind: "forest",
        name: "Oak Hill Woods",
        minTier: 1,
        poly: [
          [205, -225], [375, -215], [415, -125], [375, -45],
          [275, -38], [215, -95], [190, -165]
        ]
      },
      {
        kind: "forest",
        name: "Cedar Marsh",
        minTier: 1,
        poly: [
          [-410, 65], [-265, 55], [-215, 118], [-255, 178],
          [-385, 175], [-425, 125]
        ]
      },
      {
        kind: "park",
        name: "Ashford Commons",
        minTier: 1,
        poly: rectPoly(18, -32, 54, 42)
      }
    ];

    // Roads: tier 1 = highways/major, tier 2 = secondary/local streets
    const roads = [
      // Highways (visible at Mid + Close)
      {
        kind: "highway",
        name: "Route 9",
        minTier: 1,
        pts: [
          [8, -335], [10, -220], [10, -90], [10, 0],
          [10, 95], [8, 182]
        ]
      },
      {
        kind: "highway",
        name: "Riverfront Blvd",
        minTier: 1,
        pts: [
          [-460, 12], [-290, 16], [-155, 18], [-66, 18],
          [10, 18], [115, 18], [235, 12], [375, -18], [465, -52]
        ]
      },
      {
        kind: "highway",
        name: "Harbor Pkwy",
        minTier: 1,
        pts: [
          [10, 96], [95, 96], [175, 84], [250, 56], [335, 12], [375, -18]
        ]
      },
      // Major town streets (Mid + Close)
      {
        kind: "major",
        name: "Main St",
        minTier: 1,
        pts: [[-28, -96], [170, -96]]
      },
      {
        kind: "major",
        name: "Oak Ave",
        minTier: 1,
        pts: [[92, -140], [92, 118]]
      },
      {
        kind: "major",
        name: "Mill Rd",
        minTier: 1,
        pts: [[-215, -48], [-115, -48], [-115, 115]]
      },
      {
        kind: "major",
        name: "Clinic Way",
        minTier: 1,
        pts: [[148, -135], [148, 86]]
      },
      // Local residential streets (Close only)
      { kind: "street", name: "1st St", minTier: 2, pts: [[10, -64], [148, -64]] },
      { kind: "street", name: "2nd St", minTier: 2, pts: [[10, -36], [148, -36]] },
      { kind: "street", name: "3rd St", minTier: 2, pts: [[10, 56], [148, 56]] },
      { kind: "street", name: "Elm Ln", minTier: 2, pts: [[52, -130], [52, -36]] },
      { kind: "street", name: "Birch Ct", minTier: 2, pts: [[52, 18], [52, 96]] },
      { kind: "street", name: "Cedar Rd", minTier: 2, pts: [[-195, -16], [-115, -16]] },
      { kind: "street", name: "Westside Ave", minTier: 2, pts: [[-165, -80], [-165, 82]] },
      { kind: "street", name: "Dockside Ln", minTier: 2, pts: [[92, 96], [92, 148], [168, 134]] }
    ];

    // Building & House Outlines (strictly top-down footprints, Close zoom only)
    const buildings = [
      // Civic & Downtown landmarks
      { name: "Town Hall", kind: "civic", poly: rectPoly(18, -88, 26, 18) },
      { name: "Old Library", kind: "civic", poly: rectPoly(60, -88, 24, 16) },
      { name: "Ashford Clinic", kind: "civic", poly: lPoly(102, -88, 36, 20, 12, 8) },
      { name: "Fire Station", kind: "civic", poly: rectPoly(18, -58, 24, 16) },
      { name: "General Store", kind: "shop", poly: rectPoly(102, -58, 22, 16) },
      { name: "Corner Diner", kind: "shop", poly: rectPoly(128, -58, 14, 14) },
      { name: "Rail Depot", kind: "civic", poly: rectPoly(-26, -78, 26, 14) },
      { name: "Warehouse", kind: "shop", poly: rectPoly(102, 108, 34, 20) },
      { name: "Harbor Pier Shed", kind: "shop", poly: rectPoly(142, 106, 20, 14) },
      { name: "Safehouse", kind: "civic", poly: rectPoly(-104, -36, 20, 16) },

      // Residential houses along Elm Ln & 1st St (Northside)
      { kind: "house", poly: rectPoly(18, -122, 11, 9) },
      { kind: "house", poly: rectPoly(33, -122, 12, 9) },
      { kind: "house", poly: rectPoly(60, -122, 11, 10) },
      { kind: "house", poly: rectPoly(75, -122, 11, 9) },
      { kind: "house", poly: rectPoly(18, -109, 12, 8) },
      { kind: "house", poly: rectPoly(34, -109, 11, 8) },
      { kind: "house", poly: rectPoly(60, -109, 12, 8) },
      { kind: "house", poly: rectPoly(76, -109, 10, 8) },

      // Houses along 2nd St & Oak Ave
      { kind: "house", poly: rectPoly(102, -30, 11, 9) },
      { kind: "house", poly: rectPoly(117, -30, 12, 9) },
      { kind: "house", poly: rectPoly(133, -30, 10, 9) },
      { kind: "house", poly: rectPoly(102, -14, 12, 10) },
      { kind: "house", poly: rectPoly(118, -14, 11, 9) },
      { kind: "house", poly: rectPoly(133, -14, 10, 10) },

      // Houses south of Riverfront Blvd (Birch Ct & 3rd St)
      { kind: "house", poly: rectPoly(18, 26, 11, 9) },
      { kind: "house", poly: rectPoly(33, 26, 12, 9) },
      { kind: "house", poly: rectPoly(18, 40, 12, 9) },
      { kind: "house", poly: rectPoly(34, 40, 10, 9) },
      { kind: "house", poly: rectPoly(60, 26, 11, 10) },
      { kind: "house", poly: rectPoly(75, 26, 11, 9) },
      { kind: "house", poly: rectPoly(60, 41, 12, 9) },
      { kind: "house", poly: rectPoly(76, 41, 10, 9) },
      { kind: "house", poly: rectPoly(102, 26, 12, 9) },
      { kind: "house", poly: rectPoly(118, 26, 11, 9) },
      { kind: "house", poly: rectPoly(133, 26, 10, 9) },
      { kind: "house", poly: rectPoly(102, 41, 11, 9) },
      { kind: "house", poly: rectPoly(117, 41, 12, 9) },

      // Houses along 3rd St & Harbor Pkwy
      { kind: "house", poly: rectPoly(18, 64, 12, 10) },
      { kind: "house", poly: rectPoly(34, 64, 11, 9) },
      { kind: "house", poly: rectPoly(60, 64, 12, 9) },
      { kind: "house", poly: rectPoly(76, 64, 10, 10) },
      { kind: "house", poly: rectPoly(18, 79, 11, 9) },
      { kind: "house", poly: rectPoly(33, 79, 12, 9) },
      { kind: "house", poly: rectPoly(60, 79, 11, 9) },
      { kind: "house", poly: rectPoly(75, 79, 11, 9) },

      // Westside cottages across Ashford River (Mill Rd / Westside Ave)
      { kind: "house", poly: rectPoly(-155, -70, 12, 9) },
      { kind: "house", poly: rectPoly(-138, -70, 11, 9) },
      { kind: "house", poly: rectPoly(-155, -36, 12, 10) },
      { kind: "house", poly: rectPoly(-138, -36, 11, 9) },
      { kind: "house", poly: rectPoly(-190, -34, 12, 9) },
      { kind: "house", poly: rectPoly(-155, 28, 12, 10) },
      { kind: "house", poly: rectPoly(-138, 28, 11, 9) },
      { kind: "house", poly: rectPoly(-155, 46, 11, 9) },
      { kind: "house", poly: rectPoly(-138, 46, 12, 9) }
    ];

    // Constant-size labels with LOD visibility (minTier..maxTier) and priority
    const labels = [
      // Tier 0: World / Region (Far)
      { text: "ASHFORD", x: 52, y: -12, minTier: 0, maxTier: 1, priority: 100, style: "town" },
      { text: "ASHFORD COUNTY", x: -12, y: -255, minTier: 0, maxTier: 0, priority: 95, style: "region" },
      { text: "ASHFORD SOUND", x: 65, y: 245, minTier: 0, maxTier: 1, priority: 90, style: "water" },
      { text: "MIRROR LAKE", x: -275, y: -162, minTier: 0, maxTier: 1, priority: 85, style: "water" },
      { text: "PINEWOOD RIDGE", x: -345, y: -235, minTier: 0, maxTier: 1, priority: 80, style: "zone" },

      // Tier 1: Area / Sector (Mid)
      { text: "Ashford River", x: -68, y: -145, minTier: 1, maxTier: 2, priority: 75, style: "water" },
      { text: "Oak Hill Woods", x: 305, y: -130, minTier: 1, maxTier: 1, priority: 70, style: "zone" },
      { text: "Cedar Marsh", x: -325, y: 120, minTier: 1, maxTier: 1, priority: 68, style: "zone" },
      { text: "Ashford Commons", x: 45, y: -11, minTier: 1, maxTier: 2, priority: 72, style: "park" },
      { text: "Northside", x: 52, y: -118, minTier: 1, maxTier: 1, priority: 66, style: "district" },
      { text: "Old Town", x: 74, y: 54, minTier: 1, maxTier: 1, priority: 65, style: "district" },
      { text: "Westside", x: -148, y: -8, minTier: 1, maxTier: 1, priority: 64, style: "district" },
      { text: "Harbor District", x: 155, y: 112, minTier: 1, maxTier: 1, priority: 62, style: "district" },
      { text: "Route 9", x: 10, y: -185, minTier: 1, maxTier: 2, priority: 60, style: "road" },
      { text: "Riverfront Blvd", x: 225, y: 10, minTier: 1, maxTier: 2, priority: 58, style: "road" },
      { text: "Harbor Pkwy", x: 215, y: 68, minTier: 1, maxTier: 2, priority: 56, style: "road" },

      // Tier 2: Local / Street & Building POIs (Close)
      { text: "Ashford Bridge", x: -66, y: 18, minTier: 2, maxTier: 2, priority: 55, style: "poi" },
      { text: "Town Hall", x: 31, y: -79, minTier: 2, maxTier: 2, priority: 54, style: "poi" },
      { text: "Ashford Clinic", x: 120, y: -78, minTier: 2, maxTier: 2, priority: 53, style: "poi" },
      { text: "Old Library", x: 72, y: -80, minTier: 2, maxTier: 2, priority: 50, style: "poi" },
      { text: "Fire Station", x: 30, y: -50, minTier: 2, maxTier: 2, priority: 49, style: "poi" },
      { text: "General Store", x: 113, y: -50, minTier: 2, maxTier: 2, priority: 48, style: "poi" },
      { text: "Corner Diner", x: 135, y: -51, minTier: 2, maxTier: 2, priority: 47, style: "poi" },
      { text: "Rail Depot", x: -13, y: -71, minTier: 2, maxTier: 2, priority: 46, style: "poi" },
      { text: "Safehouse", x: -94, y: -28, minTier: 2, maxTier: 2, priority: 52, style: "poi" },
      { text: "Warehouse", x: 119, y: 118, minTier: 2, maxTier: 2, priority: 45, style: "poi" },
      { text: "Main St", x: 72, y: -96, minTier: 2, maxTier: 2, priority: 42, style: "road" },
      { text: "Oak Ave", x: 92, y: 0, minTier: 2, maxTier: 2, priority: 41, style: "road" },
      { text: "Elm Ln", x: 52, y: -82, minTier: 2, maxTier: 2, priority: 39, style: "road" },
      { text: "Birch Ct", x: 52, y: 56, minTier: 2, maxTier: 2, priority: 38, style: "road" },
      { text: "Mill Rd", x: -115, y: 45, minTier: 2, maxTier: 2, priority: 40, style: "road" }
    ];

    return {
      waterBodies,
      rivers,
      borders,
      zones,
      roads,
      buildings,
      labels
    };
  })();

  return {
    tiles,
    items,
    entityTemplates,
    playerArt,
    rawMap,
    startingPlayer,
    startingEntities,
    startingLoot,
    introLog,
    objectiveText,
    monthNames,
    monthShortNames,
    monthDays2026,
    sunTable2026,
    mapsciiWorld
  };
})();
