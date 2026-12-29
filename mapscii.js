/**
 * Zombium - MapSCII-inspired Braille & Classic ASCII Vector Map Renderer
 * Strict top-down view, 2x4 Braille sub-pixel grid per cell, 3-tier Zoom LOD,
 * hybrid crisp vector detail at ultra-close zoom, Cohen-Sutherland clipping,
 * spatial grid indexing, multi-chain OSM coastline ocean stitcher,
 * smart building=yes classifier, and wall-crossing-safe collision.
 */
const ZombiumMapSCII = (function () {
  "use strict";

  // Tighter cell pitch (8x12) eliminates inter-row vertical gap shimmer
  const CELL_W = 8;
  const CELL_H = 12;
  const MIN_ZOOM = 0.04;
  const MAX_ZOOM = 250.0;
  const VECTOR_DETAIL_ZOOM = 5.0; // Switch building/road strokes to crisp vector at zoom >= 5x

  // Layer priority IDs in sub-pixel buffer (higher overwrites lower)
  const L_BG = 0;
  const L_LAND = 1;
  const L_FOREST = 2;
  const L_PARK = 3;
  const L_OCEAN = 4;
  const L_WATER = 5;
  const L_COAST = 6;
  const L_BORDER = 7;
  const L_STREET = 8;
  const L_MAJOR = 9;
  const L_HIGHWAY = 10;
  // Building color groups
  const L_BLDG_UTIL = 11;
  const L_BLDG_RES = 12;
  const L_BLDG_IND = 13;
  const L_BLDG_SHOP = 14;
  const L_BLDG_CIVIC = 15;
  const L_BLDG_RELIG = 16;

  // Color palette:
  // Land = light green, Forests/greenspaces = dark green,
  // Ocean interiors = dark blue, Rivers & ocean borders = light blue,
  // Roads = unchanged, Buildings = grouped by category.
  const PALETTE = {
    [L_LAND]: "#3d6b47",        // light green landmass
    [L_FOREST]: "#1b3d24",      // dark green forests/greenspaces
    [L_PARK]: "#224f2d",        // dark green parks
    [L_OCEAN]: "#11304f",       // dark blue ocean/fjord interior
    [L_WATER]: "#18466e",       // dark blue inland water interior
    [L_COAST]: "#6cc4f0",       // light blue rivers & ocean borders
    [L_BORDER]: "#7e6b4a",
    [L_STREET]: "#7a828c",
    [L_MAJOR]: "#b8a88a",
    [L_HIGHWAY]: "#e0b865",
    [L_BLDG_UTIL]: "#8f9ba8",   // garages, sheds, barns, outbuildings
    [L_BLDG_RES]: "#dfd0ad",    // houses, apartments, cabins
    [L_BLDG_IND]: "#cf7355",    // industrial, warehouse, service
    [L_BLDG_SHOP]: "#e6ad55",   // retail, commercial, office, kiosk
    [L_BLDG_CIVIC]: "#6ec2e0",  // civic, school, kindergarten, university
    [L_BLDG_RELIG]: "#b892e3"   // church, chapel, religious
  };

  const ASCII_GLYPHS = {
    [L_LAND]: "·",
    [L_FOREST]: "♣",
    [L_PARK]: "░",
    [L_OCEAN]: "~",
    [L_WATER]: "~",
    [L_COAST]: "≈",
    [L_BORDER]: "·",
    [L_STREET]: "·",
    [L_MAJOR]: "+",
    [L_HIGHWAY]: "═",
    [L_BLDG_UTIL]: "#",
    [L_BLDG_RES]: "#",
    [L_BLDG_IND]: "#",
    [L_BLDG_SHOP]: "#",
    [L_BLDG_CIVIC]: "#",
    [L_BLDG_RELIG]: "#"
  };

  const BRAILLE_BITS = [
    [0x01, 0x08],
    [0x02, 0x10],
    [0x04, 0x20],
    [0x40, 0x80]
  ];

  const LABEL_STYLES = {
    region: { color: "#9da8b5", font: "bold 13px", upper: true },
    town: { color: "#f2d283", font: "bold 13px", upper: true },
    district: { color: "#c2ccd6", font: "bold 11px", upper: false },
    water: { color: "#7ccbf2", font: "italic 11px", upper: false },
    zone: { color: "#67a875", font: "11px", upper: false },
    park: { color: "#79c78a", font: "11px", upper: false },
    road: { color: "#d6c5a3", font: "10px", upper: false },
    poi: { color: "#eef3f8", font: "bold 11px", upper: false }
  };

  const camera = {
    centerX: 0,
    centerY: 0,
    zoom: 1.0
  };

  const player = {
    x: 0,
    y: 0,
    radius: 0.1125 // 1/4 size (~0.45m radius)
  };

  let brailleMode = true;
  let subBuf = null;
  let subBufW = 0;
  let subBufH = 0;

  function getBuildingGroup(kind) {
    const k = String(kind || "").toLowerCase();
    if (
      k === "house" || k === "semidetached_house" || k === "terrace" ||
      k === "apartments" || k === "cabin" || k === "detached" ||
      k === "bungalow" || k === "residential" || k === "hut" || k === "hotel"
    ) {
      return { group: "residential", layer: L_BLDG_RES, color: PALETTE[L_BLDG_RES] };
    }
    if (k === "retail" || k === "commercial" || k === "office" || k === "kiosk") {
      return { group: "commercial", layer: L_BLDG_SHOP, color: PALETTE[L_BLDG_SHOP] };
    }
    if (
      k === "industrial" || k === "warehouse" || k === "service" ||
      k === "transportation" || k === "bunker"
    ) {
      return { group: "industrial", layer: L_BLDG_IND, color: PALETTE[L_BLDG_IND] };
    }
    if (
      k === "civic" || k === "school" || k === "kindergarten" ||
      k === "university" || k === "sports_centre" || k === "toilets"
    ) {
      return { group: "civic", layer: L_BLDG_CIVIC, color: PALETTE[L_BLDG_CIVIC] };
    }
    if (k === "church" || k === "chapel" || k === "religious" || k === "kingdom_hall") {
      return { group: "religious", layer: L_BLDG_RELIG, color: PALETTE[L_BLDG_RELIG] };
    }
    return { group: "utility", layer: L_BLDG_UTIL, color: PALETTE[L_BLDG_UTIL] };
  }

  function getLODTier(zoom) {
    if (zoom < 1.05) return 0; // Far (Region)
    if (zoom < 2.6) return 1;  // Mid (Area)
    return 2;                  // Close (Street + Buildings)
  }

  function getLODLabel(tier, zoom) {
    if (zoom >= VECTOR_DETAIL_ZOOM) return "Ultra-Close (Vector)";
    if (tier === 0) return "Far (Region)";
    if (tier === 1) return "Mid (Area)";
    return "Close (Street)";
  }

  function worldToScreen(wx, wy, viewW, viewH) {
    return {
      x: viewW / 2 + (wx - camera.centerX) * camera.zoom,
      y: viewH / 2 + (wy - camera.centerY) * camera.zoom
    };
  }

  function screenToWorld(sx, sy, viewW, viewH) {
    return {
      x: camera.centerX + (sx - viewW / 2) / camera.zoom,
      y: camera.centerY + (sy - viewH / 2) / camera.zoom
    };
  }

  function setZoom(nextZoom, anchorX, anchorY, viewW, viewH) {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    const ax = typeof anchorX === "number" ? anchorX : viewW / 2;
    const ay = typeof anchorY === "number" ? anchorY : viewH / 2;
    const before = screenToWorld(ax, ay, viewW, viewH);
    camera.zoom = clamped;
    const after = screenToWorld(ax, ay, viewW, viewH);
    camera.centerX += before.x - after.x;
    camera.centerY += before.y - after.y;
  }

  function panByPixels(dx, dy) {
    camera.centerX -= dx / camera.zoom;
    camera.centerY -= dy / camera.zoom;
  }

  function resetView() {
    camera.centerX = 0;
    camera.centerY = 0;
    camera.zoom = 1.0;
  }

  function fitToWorld(worldData, viewW, viewH) {
    if (!worldData || !worldData.bounds) {
      resetView();
      return;
    }
    const b = worldData.bounds;
    const bw = Math.max(1, b[2] - b[0]);
    const bh = Math.max(1, b[3] - b[1]);
    camera.centerX = (b[0] + b[2]) / 2;
    camera.centerY = (b[1] + b[3]) / 2;
    const fitZoom = Math.min((viewW * 0.9) / bw, (viewH * 0.9) / bh);
    camera.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fitZoom));
  }

  function toggleBrailleMode() {
    brailleMode = !brailleMode;
    return brailleMode;
  }

  function isBrailleMode() {
    return brailleMode;
  }

  function getCameraInfo() {
    const tier = getLODTier(camera.zoom);
    return {
      zoom: camera.zoom,
      tier,
      lodLabel: getLODLabel(tier, camera.zoom),
      centerX: Math.round(camera.centerX),
      centerY: Math.round(camera.centerY),
      brailleMode
    };
  }

  // Geometry helpers
  function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect =
        yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function polygonAreaSqMeters(poly) {
    let a = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
    }
    // 1 world unit = 4m -> 1 sq world unit = 16 m^2
    return Math.abs(a * 0.5) * 16;
  }

  function distToSegmentSq(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 1e-9 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = x1 + t * dx;
    const cy = y1 + t * dy;
    return { d2: (px - cx) * (px - cx) + (py - cy) * (py - cy), cx, cy };
  }

  function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    function ccw(p1x, p1y, p2x, p2y, p3x, p3y) {
      return (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
    }
    return (
      ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
      ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
    );
  }

  // Spatial grid index for O(1) building queries during render & collision
  function buildBuildingGrid(buildings, cellSize) {
    const grid = {};
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b.bbox) continue;
      const gx0 = Math.floor(b.bbox[0] / cellSize);
      const gx1 = Math.floor(b.bbox[2] / cellSize);
      const gy0 = Math.floor(b.bbox[1] / cellSize);
      const gy1 = Math.floor(b.bbox[3] / cellSize);
      for (let gy = gy0; gy <= gy1; gy++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const k = gx + "," + gy;
          if (!grid[k]) grid[k] = [];
          grid[k].push(i);
        }
      }
    }
    return { cellSize, cells: grid };
  }

  function queryBuildingGrid(worldData, x0, y0, x1, y1) {
    if (!worldData || !worldData.buildingGrid) return worldData ? worldData.buildings || [] : [];
    const g = worldData.buildingGrid;
    const cs = g.cellSize;
    const gx0 = Math.floor(x0 / cs);
    const gx1 = Math.floor(x1 / cs);
    const gy0 = Math.floor(y0 / cs);
    const gy1 = Math.floor(y1 / cs);
    const seen = {};
    const out = [];
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const bucket = g.cells[gx + "," + gy];
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (!seen[idx]) {
            seen[idx] = true;
            out.push(worldData.buildings[idx]);
          }
        }
      }
    }
    return out;
  }

  // Multi-chain OSM coastline-to-ocean stitcher (handles fjords with both west & east banks cleanly!)
  function stitchCoastlinesToOcean(segments, bounds) {
    const bx0 = bounds[0], by0 = bounds[1], bx1 = bounds[2], by1 = bounds[3];
    const chains = segments.map(function (seg) { return seg.slice(); });
    const EPS = 0.08;

    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < chains.length; i++) {
        const a = chains[i];
        const aEnd = a[a.length - 1];
        for (let j = 0; j < chains.length; j++) {
          if (i === j) continue;
          const b = chains[j];
          const bStart = b[0];
          if (Math.hypot(aEnd[0] - bStart[0], aEnd[1] - bStart[1]) <= EPS) {
            chains[i] = a.concat(b.slice(1));
            chains.splice(j, 1);
            merged = true;
            break;
          }
        }
        if (merged) break;
      }
    }

    function snapToBBox(pt) {
      const dTop = Math.abs(pt[1] - by0);
      const dRight = Math.abs(pt[0] - bx1);
      const dBottom = Math.abs(pt[1] - by1);
      const dLeft = Math.abs(pt[0] - bx0);
      const m = Math.min(dTop, dRight, dBottom, dLeft);
      if (m === dTop) return { pt: [pt[0], by0], t: (pt[0] - bx0) / Math.max(1, bx1 - bx0) };
      if (m === dRight) return { pt: [bx1, pt[1]], t: 1 + (pt[1] - by0) / Math.max(1, by1 - by0) };
      if (m === dBottom) return { pt: [pt[0], by1], t: 2 + (bx1 - pt[0]) / Math.max(1, bx1 - bx0) };
      return { pt: [bx0, pt[1]], t: 3 + (by1 - pt[1]) / Math.max(1, by1 - by0) };
    }

    const corners = [
      [bx1, by0],
      [bx1, by1],
      [bx0, by1],
      [bx0, by0]
    ];

    const openChains = [];
    const polys = [];

    for (let i = 0; i < chains.length; i++) {
      const ch = chains[i];
      if (ch.length < 2) continue;
      const first = ch[0];
      const last = ch[ch.length - 1];
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= EPS) {
        polys.push(ch);
      } else {
        openChains.push({
          pts: ch,
          start: snapToBBox(first),
          end: snapToBBox(last),
          used: false
        });
      }
    }

    // Walk clockwise along bbox from each chain's END to the NEXT chain's START
    // so opposing fjord shores connect cleanly into the exact ocean channel!
    for (let i = 0; i < openChains.length; i++) {
      if (openChains[i].used) continue;
      const poly = [];
      let curIdx = i;
      let guard = 0;

      while (curIdx !== -1 && guard <= openChains.length + 1) {
        guard += 1;
        const c = openChains[curIdx];
        c.used = true;
        poly.push(c.start.pt);
        for (let p = 0; p < c.pts.length; p++) poly.push(c.pts[p]);
        poly.push(c.end.pt);

        // Find the next chain whose start.t is closest clockwise after c.end.t
        const eT = c.end.t;
        let bestIdx = -1;
        let bestDelta = Infinity;
        for (let j = 0; j < openChains.length; j++) {
          let delta = openChains[j].start.t - eT;
          if (delta <= 1e-6) delta += 4;
          if (delta < bestDelta) {
            bestDelta = delta;
            bestIdx = j;
          }
        }
        if (bestIdx === -1) break;

        // Add any bbox corners passed between eT and nextStart.t
        let curT = eT;
        const targetT = eT + bestDelta;
        for (let step = 0; step < 5; step++) {
          const nextCornerVal = Math.floor(curT) + 1;
          if (nextCornerVal < targetT - 1e-6) {
            poly.push(corners[Math.floor(curT) % 4]);
            curT = nextCornerVal;
          } else {
            break;
          }
        }

        if (bestIdx === i) break; // Closed the ocean loop cleanly!
        curIdx = openChains[bestIdx].used ? -1 : bestIdx;
      }

      if (poly.length >= 3) {
        polys.push(poly);
      }
    }

    return polys;
  }

  // Multi-signal classifier for generic building=yes polygons
  function classifyGenericBuildings(buildings, zones, rivers, waterBodies, buildingGrid) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (String(b.kind).toLowerCase() !== "yes") continue;

      const area = polygonAreaSqMeters(b.poly);
      const bw = Math.max(0.1, (b.bbox[2] - b.bbox[0]) * 4); // meters
      const bh = Math.max(0.1, (b.bbox[3] - b.bbox[1]) * 4);
      const aspect = Math.max(bw, bh) / Math.min(bw, bh);
      const cx = (b.bbox[0] + b.bbox[2]) / 2;
      const cy = (b.bbox[1] + b.bbox[3]) / 2;

      // Deterministic hash for tie-breaking
      const hash = Math.abs(Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453) % 1;

      // Check nearby typed buildings within ~40m (10 world units)
      const nearby = queryBuildingGrid({ buildings, buildingGrid }, cx - 10, cy - 10, cx + 10, cy + 10);
      let nearHouse = false, nearFarm = false, nearComm = false, touching = false;
      for (let n = 0; n < nearby.length; n++) {
        const nb = nearby[n];
        if (nb === b) continue;
        const nk = String(nb.kind).toLowerCase();
        if (nk === "house" || nk === "semidetached_house" || nk === "terrace") nearHouse = true;
        if (nk === "farm" || nk === "farm_auxiliary" || nk === "barn") nearFarm = true;
        if (nk === "commercial" || nk === "retail" || nk === "industrial" || nk === "warehouse") nearComm = true;
        if (
          nb.bbox[0] <= b.bbox[2] + 0.3 && nb.bbox[2] >= b.bbox[0] - 0.3 &&
          nb.bbox[1] <= b.bbox[3] + 0.3 && nb.bbox[3] >= b.bbox[1] - 0.3
        ) {
          touching = true;
        }
      }

      // Check if inside/near forest
      let inForest = false;
      for (let z = 0; z < zones.length; z++) {
        const zn = zones[z];
        if (zn.kind !== "forest" || !zn.bbox) continue;
        if (cx >= zn.bbox[0] - 2 && cx <= zn.bbox[2] + 2 && cy >= zn.bbox[1] - 2 && cy <= zn.bbox[3] + 2) {
          if (pointInPolygon(cx, cy, zn.poly)) { inForest = true; break; }
        }
      }

      // Check if right on water/coastline (< 16m = 4 world units)
      let nearWater = false;
      for (let r = 0; r < rivers.length; r++) {
        const rb = rivers[r].bbox;
        if (rb && cx >= rb[0] - 4 && cx <= rb[2] + 4 && cy >= rb[1] - 4 && cy <= rb[3] + 4) {
          nearWater = true; break;
        }
      }
      if (!nearWater) {
        for (let w = 0; w < waterBodies.length; w++) {
          const wb = waterBodies[w].bbox;
          if (wb && cx >= wb[0] - 4 && cx <= wb[2] + 4 && cy >= wb[1] - 4 && cy <= wb[3] + 4) {
            nearWater = true; break;
          }
        }
      }

      let inferred = "house";
      if (nearWater && area <= 60) {
        inferred = "boathouse";
      } else if (area < 16) {
        inferred = hash < 0.7 ? "shed" : "hut";
      } else if (area < 50) {
        if (aspect > 2.4) inferred = "garages";
        else if (inForest && !nearHouse) inferred = "cabin";
        else if (nearHouse) inferred = hash < 0.65 ? "garage" : (hash < 0.88 ? "shed" : "greenhouse");
        else inferred = hash < 0.55 ? "garage" : "shed";
      } else if (area < 95) {
        if (aspect > 2.4) inferred = "garages";
        else if (inForest && !nearHouse) inferred = "cabin";
        else if (nearFarm) inferred = "barn";
        else inferred = hash < 0.6 ? "cabin" : "house";
      } else if (area < 240) {
        if (nearFarm) inferred = "barn";
        else if (nearComm) inferred = "commercial";
        else if (touching && aspect > 1.7) inferred = "semidetached_house";
        else inferred = "house";
      } else {
        if (nearFarm) inferred = "barn";
        else if (nearComm) inferred = "warehouse";
        else if (aspect > 2.2) inferred = "terrace";
        else inferred = "commercial";
      }

      b.kind = inferred;
      b.groupInfo = getBuildingGroup(inferred);
      b.props.building = inferred;
      b.props["building:inferred"] = "from yes (" + Math.round(area) + " m²)";
    }
  }

  function fromGeoJSON(geojson, townTitle) {
    if (!geojson || !Array.isArray(geojson.features)) return null;

    let minLon = Infinity, maxLon = -Infinity;
    let minLat = Infinity, maxLat = -Infinity;

    function scanRing(ring) {
      for (let i = 0; i < ring.length; i++) {
        const lon = ring[i][0], lat = ring[i][1];
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }

    for (let i = 0; i < geojson.features.length; i++) {
      const g = geojson.features[i].geometry;
      if (!g || !g.coordinates) continue;
      if (g.type === "LineString") scanRing(g.coordinates);
      else if (g.type === "Polygon" && g.coordinates[0]) scanRing(g.coordinates[0]);
      else if (g.type === "MultiPolygon") {
        for (let p = 0; p < g.coordinates.length; p++) {
          if (g.coordinates[p][0]) scanRing(g.coordinates[p][0]);
        }
      }
    }

    if (!isFinite(minLon)) return null;

    const cLon = (minLon + maxLon) / 2;
    const cLat = (minLat + maxLat) / 2;
    const cosLat = Math.cos((cLat * Math.PI) / 180);
    const scaleLat = 111320 / 4;
    const scaleLon = scaleLat * cosLat;

    function projectCoords(coords) {
      const out = new Array(coords.length);
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (let i = 0; i < coords.length; i++) {
        const x = (coords[i][0] - cLon) * scaleLon;
        const y = -(coords[i][1] - cLat) * scaleLat;
        out[i] = [x, y];
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
      return { pts: out, bbox: [bx0, by0, bx1, by1] };
    }

    function inferDefaultFloors(kind) {
      const k = String(kind || "").toLowerCase();
      if (k === "apartments") return 3;
      if (
        k === "house" || k === "semidetached_house" || k === "terrace" ||
        k === "farm" || k === "commercial" || k === "retail" ||
        k === "office" || k === "school" || k === "hotel" ||
        k === "university" || k === "civic" || k === "church" ||
        k === "religious" || k === "sports_centre" || k === "detached"
      ) return 2;
      return 1;
    }

    function enrichBuildingProps(rawProps) {
      const out = Object.assign({}, rawProps);
      if (out["building:levels"] !== undefined && out["building:levels"] !== "") {
        out.floors = String(out["building:levels"]);
      } else {
        out.floors = String(inferDefaultFloors(out.building)) + " (est.)";
      }
      return out;
    }

    const waterBodies = [];
    const oceanPolys = [];
    const islandPolys = [];
    const coastSegments = [];
    const rivers = [];
    const borders = [];
    const zones = [];
    const roads = [];
    const buildings = [];
    const miscFeatures = [];
    const namedRoads = {};
    const labels = [
      {
        text: townTitle || "SVELVIK",
        x: 0,
        y: 0,
        minTier: 0,
        maxTier: 1,
        priority: 100,
        style: "town"
      }
    ];

    for (let i = 0; i < geojson.features.length; i++) {
      const f = geojson.features[i];
      const props = f.properties || {};
      const g = f.geometry;
      if (!g || !g.coordinates) continue;

      if (g.type === "LineString") {
        const proj = projectCoords(g.coordinates);
        if (props.natural === "coastline") {
          coastSegments.push(proj.pts);
          rivers.push({
            name: props.name || "Coastline",
            width: 3,
            minTier: 0,
            pts: proj.pts,
            bbox: proj.bbox,
            props: Object.assign({}, props)
          });
        } else if (props.waterway) {
          rivers.push({
            name: props.name || "Waterway",
            width: props.waterway === "river" ? 6 : 2.5,
            minTier: 1,
            pts: proj.pts,
            bbox: proj.bbox,
            props: Object.assign({}, props)
          });
        } else if (props.highway) {
          const hw = String(props.highway);
          let kind = "street", minTier = 2, prio = 40;
          if (hw === "motorway" || hw === "trunk" || hw === "primary") {
            kind = "highway"; minTier = 0; prio = 70;
          } else if (hw === "secondary" || hw === "tertiary") {
            kind = "major"; minTier = 1; prio = 55;
          }
          roads.push({
            kind,
            name: props.name || "",
            minTier,
            pts: proj.pts,
            bbox: proj.bbox,
            props: Object.assign({}, props)
          });
          if (props.name) {
            const len = Math.hypot(proj.bbox[2] - proj.bbox[0], proj.bbox[3] - proj.bbox[1]);
            const prev = namedRoads[props.name];
            if (!prev || len > prev.len) {
              const mid = proj.pts[Math.floor(proj.pts.length / 2)];
              namedRoads[props.name] = {
                text: props.name, x: mid[0], y: mid[1],
                minTier: kind === "highway" ? 1 : 2, maxTier: 2,
                priority: prio, style: "road", len
              };
            }
          }
        }
      } else if (g.type === "Point" && Array.isArray(g.coordinates)) {
        if (Object.keys(props).length > 0) {
          const px = (g.coordinates[0] - cLon) * scaleLon;
          const py = -(g.coordinates[1] - cLat) * scaleLat;
          miscFeatures.push({
            title: props.name || props.amenity || props.tourism || props.man_made || props.place || "Point",
            geomType: "Point", pt: [px, py], bbox: [px, py, px, py],
            props: Object.assign({}, props)
          });
        }
      } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
        for (let p = 0; p < g.coordinates.length; p++) {
          if (!g.coordinates[p] || !g.coordinates[p][0]) continue;
          const proj = projectCoords(g.coordinates[p][0]);
          if (props.natural === "water" || props.waterway) {
            waterBodies.push({ name: props.name || "Water", poly: proj.pts, bbox: proj.bbox, props: Object.assign({}, props) });
          } else if (props.natural === "wood" || props.landuse === "forest") {
            zones.push({ kind: "forest", name: props.name || "Forest", minTier: 0, poly: proj.pts, bbox: proj.bbox, props: Object.assign({}, props) });
          } else if (props.building) {
            buildings.push({
              name: props.name || "", kind: props.building,
              groupInfo: getBuildingGroup(props.building),
              poly: proj.pts, bbox: proj.bbox,
              props: enrichBuildingProps(props)
            });
          } else if (Object.keys(props).length > 0) {
            miscFeatures.push({
              title: props.name || props.amenity || props.landuse || props.man_made || props.leisure || "Area",
              geomType: "Polygon", poly: proj.pts, bbox: proj.bbox,
              props: Object.assign({}, props)
            });
          }
        }
      } else if (g.type === "Polygon" && g.coordinates[0]) {
        const proj = projectCoords(g.coordinates[0]);
        if (props.natural === "water" || props.waterway) {
          waterBodies.push({ name: props.name || "Water", poly: proj.pts, bbox: proj.bbox, props: Object.assign({}, props) });
        } else if (props.natural === "wood" || props.landuse === "forest") {
          zones.push({ kind: "forest", name: props.name || "Forest", minTier: 0, poly: proj.pts, bbox: proj.bbox, props: Object.assign({}, props) });
        } else if (props.leisure === "park" || props.leisure === "pitch") {
          zones.push({ kind: "park", name: props.name || "Park", minTier: 0, poly: proj.pts, bbox: proj.bbox, props: Object.assign({}, props) });
        } else if (props.natural === "coastline") {
          islandPolys.push({ name: props.name || "Island", poly: proj.pts, bbox: proj.bbox, props: Object.assign({}, props) });
          rivers.push({ name: props.name || "Island", width: 2.5, minTier: 0, pts: proj.pts, bbox: proj.bbox, props: Object.assign({}, props) });
        } else if (props.building) {
          buildings.push({
            name: props.name || "", kind: props.building,
            groupInfo: getBuildingGroup(props.building),
            poly: proj.pts, bbox: proj.bbox,
            props: enrichBuildingProps(props)
          });
          if (props.name) {
            labels.push({
              text: props.name,
              x: (proj.bbox[0] + proj.bbox[2]) / 2,
              y: (proj.bbox[1] + proj.bbox[3]) / 2,
              minTier: 2, maxTier: 2, priority: 52, style: "poi"
            });
          }
        } else if (Object.keys(props).length > 0) {
          miscFeatures.push({
            title: props.name || props.amenity || props.landuse || props.man_made || props.leisure || props.power || props.tourism || "Feature",
            geomType: "Polygon", poly: proj.pts, bbox: proj.bbox,
            props: Object.assign({}, props)
          });
        }
      }
    }

    Object.keys(namedRoads).forEach(function (k) { labels.push(namedRoads[k]); });

    const bx0 = (minLon - cLon) * scaleLon;
    const bx1 = (maxLon - cLon) * scaleLon;
    const by0 = -(maxLat - cLat) * scaleLat;
    const by1 = -(minLat - cLat) * scaleLat;
    const bounds = [bx0, by0, bx1, by1];
    borders.push({
      name: townTitle || "Svelvik",
      pts: [[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1], [bx0, by0]]
    });

    if (coastSegments.length > 0) {
      const stitched = stitchCoastlinesToOcean(coastSegments, bounds);
      for (let s = 0; s < stitched.length; s++) {
        oceanPolys.push({
          name: "Fjord / Ocean",
          poly: stitched[s],
          bbox: bounds,
          props: { natural: "water", water: "fjord / ocean" }
        });
      }
    }

    const buildingGrid = buildBuildingGrid(buildings, 20);
    classifyGenericBuildings(buildings, zones, rivers, waterBodies, buildingGrid);

    return {
      waterBodies,
      oceanPolys,
      islandPolys,
      rivers,
      borders,
      zones,
      roads,
      buildings,
      buildingGrid,
      miscFeatures,
      labels,
      bounds
    };
  }

  // Wall-edge collision (allows interior teleports, prevents crossing ANY wall even between close buildings!)
  function resolveWallEdges(nx, ny, radius, nearbyBuildings) {
    let x = nx;
    let y = ny;
    const r2 = radius * radius;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < nearbyBuildings.length; i++) {
        const b = nearbyBuildings[i];
        if (b.bbox && (x + radius < b.bbox[0] || x - radius > b.bbox[2] || y + radius < b.bbox[1] || y - radius > b.bbox[3])) {
          continue;
        }
        const poly = b.poly;
        if (!poly || poly.length < 3) continue;
        for (let j = 0; j < poly.length; j++) {
          const a = poly[j];
          const c = poly[(j + 1) % poly.length];
          const res = distToSegmentSq(x, y, a[0], a[1], c[0], c[1]);
          if (res.d2 < r2) {
            const dx = x - res.cx;
            const dy = y - res.cy;
            const dist = Math.sqrt(res.d2);
            if (dist > 1e-6) {
              const push = radius - dist;
              x += (dx / dist) * push;
              y += (dy / dist) * push;
            } else {
              const ex = c[0] - a[0], ey = c[1] - a[1];
              const elen = Math.hypot(ex, ey) || 1;
              x += (-ey / elen) * radius;
              y += (ex / elen) * radius;
            }
          }
        }
      }
    }
    return { x, y };
  }

  function crossedAnyWall(x0, y0, x1, y1, nearbyBuildings) {
    for (let i = 0; i < nearbyBuildings.length; i++) {
      const poly = nearbyBuildings[i].poly;
      if (!poly || poly.length < 3) continue;
      for (let j = 0; j < poly.length; j++) {
        const a = poly[j];
        const c = poly[(j + 1) % poly.length];
        if (segmentsIntersect(x0, y0, x1, y1, a[0], a[1], c[0], c[1])) {
          return true;
        }
      }
    }
    return false;
  }

  function movePlayer(dirX, dirY, dtMs, worldData, isSprinting) {
    if (dirX === 0 && dirY === 0) return false;
    const len = Math.hypot(dirX, dirY);
    const nx = dirX / len;
    const ny = dirY / len;
    const baseSpeed = Math.max(2.5, Math.min(35, 22 / Math.sqrt(Math.max(0.25, camera.zoom))));
    const worldSpeed = isSprinting ? baseSpeed * 4 : baseSpeed;
    const step = worldSpeed * (dtMs / 1000);
    const subSteps = Math.max(1, Math.ceil(step / (player.radius * 0.7)));
    const subDist = step / subSteps;

    const pad = step + player.radius + 2;
    const nearby = queryBuildingGrid(worldData, player.x - pad, player.y - pad, player.x + pad, player.y + pad);

    for (let s = 0; s < subSteps; s++) {
      const prevX = player.x;
      const prevY = player.y;

      // Try full move, then X-only / Y-only slide; reject any step that crosses a wall!
      const cand = resolveWallEdges(prevX + nx * subDist, prevY + ny * subDist, player.radius, nearby);
      if (!crossedAnyWall(prevX, prevY, cand.x, cand.y, nearby)) {
        player.x = cand.x;
        player.y = cand.y;
      } else {
        const candX = resolveWallEdges(prevX + nx * subDist, prevY, player.radius, nearby);
        const candY = resolveWallEdges(prevX, prevY + ny * subDist, player.radius, nearby);
        if (!crossedAnyWall(prevX, prevY, candX.x, candX.y, nearby) && Math.abs(candX.x - prevX) > 1e-5) {
          player.x = candX.x;
          player.y = candX.y;
        } else if (!crossedAnyWall(prevX, prevY, candY.x, candY.y, nearby) && Math.abs(candY.y - prevY) > 1e-5) {
          player.x = candY.x;
          player.y = candY.y;
        }
      }
    }

    camera.centerX = player.x;
    camera.centerY = player.y;
    return true;
  }

  function teleportPlayerToScreen(sx, sy, viewW, viewH, worldData) {
    const w = screenToWorld(sx, sy, viewW, viewH);
    const nearby = queryBuildingGrid(worldData, w.x - 2, w.y - 2, w.x + 2, w.y + 2);
    const res = resolveWallEdges(w.x, w.y, player.radius, nearby);
    player.x = res.x;
    player.y = res.y;
    camera.centerX = player.x;
    camera.centerY = player.y;
  }

  function centerOnPlayer() {
    camera.centerX = player.x;
    camera.centerY = player.y;
  }

  function pickFeatureAtScreen(sx, sy, viewW, viewH, worldData) {
    if (!worldData) return null;
    const w = screenToWorld(sx, sy, viewW, viewH);
    const tier = getLODTier(camera.zoom);

    // 1. Buildings (Close LOD) via spatial grid
    if (tier >= 2) {
      const bCands = queryBuildingGrid(worldData, w.x - 1, w.y - 1, w.x + 1, w.y + 1);
      for (let i = bCands.length - 1; i >= 0; i--) {
        const b = bCands[i];
        if (b.bbox && (w.x < b.bbox[0] || w.x > b.bbox[2] || w.y < b.bbox[1] || w.y > b.bbox[3])) continue;
        if (pointInPolygon(w.x, w.y, b.poly)) {
          return {
            title: b.name || ("Building (" + (b.kind || "yes") + ")"),
            props: b.props || { building: b.kind || "yes" }
          };
        }
      }
    }

    // 2. Roads
    const hitTol = Math.max(8 / camera.zoom, 0.8);
    const hitTol2 = hitTol * hitTol;
    if (Array.isArray(worldData.roads)) {
      for (let i = worldData.roads.length - 1; i >= 0; i--) {
        const rd = worldData.roads[i];
        if (tier < rd.minTier) continue;
        if (rd.bbox && (w.x + hitTol < rd.bbox[0] || w.x - hitTol > rd.bbox[2] || w.y + hitTol < rd.bbox[1] || w.y - hitTol > rd.bbox[3])) continue;
        for (let j = 0; j < rd.pts.length - 1; j++) {
          const res = distToSegmentSq(w.x, w.y, rd.pts[j][0], rd.pts[j][1], rd.pts[j + 1][0], rd.pts[j + 1][1]);
          if (res.d2 <= hitTol2) {
            return { title: rd.name || ("Road (" + (rd.kind || "street") + ")"), props: rd.props || { highway: rd.kind } };
          }
        }
      }
    }

    // 3. Rivers / Waterways / Coastlines
    if (Array.isArray(worldData.rivers)) {
      for (let i = worldData.rivers.length - 1; i >= 0; i--) {
        const r = worldData.rivers[i];
        if (tier < r.minTier) continue;
        for (let j = 0; j < r.pts.length - 1; j++) {
          const res = distToSegmentSq(w.x, w.y, r.pts[j][0], r.pts[j][1], r.pts[j + 1][0], r.pts[j + 1][1]);
          if (res.d2 <= hitTol2) {
            return { title: r.name || "Waterway", props: r.props || { waterway: "stream" } };
          }
        }
      }
    }

    // 4. Inland water bodies
    if (Array.isArray(worldData.waterBodies)) {
      for (let i = worldData.waterBodies.length - 1; i >= 0; i--) {
        const wb = worldData.waterBodies[i];
        if (wb.bbox && (w.x < wb.bbox[0] || w.x > wb.bbox[2] || w.y < wb.bbox[1] || w.y > wb.bbox[3])) continue;
        if (pointInPolygon(w.x, w.y, wb.poly)) {
          return { title: wb.name || "Body of Water", props: wb.props || { natural: "water" } };
        }
      }
    }

    // 5. Greenspaces (Forests & Parks)
    if (Array.isArray(worldData.zones)) {
      for (let i = worldData.zones.length - 1; i >= 0; i--) {
        const z = worldData.zones[i];
        if (tier < z.minTier) continue;
        if (z.bbox && (w.x < z.bbox[0] || w.x > z.bbox[2] || w.y < z.bbox[1] || w.y > z.bbox[3])) continue;
        if (pointInPolygon(w.x, w.y, z.poly)) {
          return { title: z.name || (z.kind === "park" ? "Park" : "Woodland / Forest"), props: z.props || { natural: z.kind } };
        }
      }
    }

    // 5.5 Misc features
    if (Array.isArray(worldData.miscFeatures)) {
      for (let i = worldData.miscFeatures.length - 1; i >= 0; i--) {
        const mf = worldData.miscFeatures[i];
        if (mf.geomType === "Point" && mf.pt) {
          const d2 = (w.x - mf.pt[0]) * (w.x - mf.pt[0]) + (w.y - mf.pt[1]) * (w.y - mf.pt[1]);
          if (d2 <= hitTol2) return { title: mf.title, props: mf.props };
        } else if (mf.poly) {
          if (mf.bbox && (w.x < mf.bbox[0] || w.x > mf.bbox[2] || w.y < mf.bbox[1] || w.y > mf.bbox[3])) continue;
          if (pointInPolygon(w.x, w.y, mf.poly)) return { title: mf.title, props: mf.props };
        }
      }
    }

    // 6. Stitched ocean / fjord polygons
    if (Array.isArray(worldData.oceanPolys)) {
      let onIsland = false;
      if (Array.isArray(worldData.islandPolys)) {
        for (let i = 0; i < worldData.islandPolys.length; i++) {
          if (pointInPolygon(w.x, w.y, worldData.islandPolys[i].poly)) { onIsland = true; break; }
        }
      }
      if (!onIsland) {
        for (let i = 0; i < worldData.oceanPolys.length; i++) {
          if (pointInPolygon(w.x, w.y, worldData.oceanPolys[i].poly)) {
            return { title: worldData.oceanPolys[i].name || "Fjord / Ocean", props: worldData.oceanPolys[i].props || { natural: "water" } };
          }
        }
      }
    }

    return null;
  }

  // Sub-pixel buffer & Cohen-Sutherland line clipper (eliminates close-zoom FPS drops!)
  function ensureBuffer(w, h) {
    if (subBuf && subBufW === w && subBufH === h) {
      subBuf.fill(0);
      return;
    }
    subBufW = w;
    subBufH = h;
    subBuf = new Uint8Array(w * h);
  }

  function plotSub(x, y, layerId, forceOverwrite) {
    if (x < 0 || y < 0 || x >= subBufW || y >= subBufH) return;
    const idx = y * subBufW + x;
    if (forceOverwrite || layerId > subBuf[idx]) {
      subBuf[idx] = layerId;
    }
  }

  function drawSubDisk(cx, cy, r, layerId) {
    const ri = Math.max(0, Math.min(5, Math.round(r)));
    if (ri === 0) {
      plotSub(cx, cy, layerId);
      return;
    }
    const r2 = ri * ri;
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy <= r2 + 0.25) {
          plotSub(cx + dx, cy + dy, layerId);
        }
      }
    }
  }

  // Cohen-Sutherland clip to [-pad..subW+pad, -pad..subH+pad]
  function clipSubLine(x0, y0, x1, y1, pad) {
    const xmin = -pad, ymin = -pad, xmax = subBufW - 1 + pad, ymax = subBufH - 1 + pad;
    function code(x, y) {
      let c = 0;
      if (x < xmin) c |= 1;
      else if (x > xmax) c |= 2;
      if (y < ymin) c |= 4;
      else if (y > ymax) c |= 8;
      return c;
    }
    let c0 = code(x0, y0);
    let c1 = code(x1, y1);
    for (let iter = 0; iter < 12; iter++) {
      if ((c0 | c1) === 0) return [x0, y0, x1, y1];
      if ((c0 & c1) !== 0) return null;
      const out = c0 !== 0 ? c0 : c1;
      let x = 0, y = 0;
      if (out & 8) { x = x0 + ((x1 - x0) * (ymax - y0)) / (y1 - y0); y = ymax; }
      else if (out & 4) { x = x0 + ((x1 - x0) * (ymin - y0)) / (y1 - y0); y = ymin; }
      else if (out & 2) { y = y0 + ((y1 - y0) * (xmax - x0)) / (x1 - x0); x = xmax; }
      else { y = y0 + ((y1 - y0) * (xmin - x0)) / (x1 - x0); x = xmin; }
      if (out === c0) { x0 = x; y0 = y; c0 = code(x0, y0); }
      else { x1 = x; y1 = y; c1 = code(x1, y1); }
    }
    return null;
  }

  function drawSubLine(x0, y0, x1, y1, layerId, thickness, dashed) {
    const clipped = clipSubLine(x0, y0, x1, y1, Math.ceil(thickness) + 2);
    if (!clipped) return;

    let ix0 = Math.round(clipped[0]);
    let iy0 = Math.round(clipped[1]);
    const ix1 = Math.round(clipped[2]);
    const iy1 = Math.round(clipped[3]);

    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;
    let step = 0;

    while (true) {
      if (!dashed || (step % 8) < 4) {
        if (thickness <= 0.6) plotSub(ix0, iy0, layerId);
        else drawSubDisk(ix0, iy0, thickness, layerId);
      }
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; ix0 += sx; }
      if (e2 < dx) { err += dx; iy0 += sy; }
      step += 1;
    }
  }

  function fillSubPolygon(pts, layerId, stippleMod, forceOverwrite) {
    if (!pts || pts.length < 3) return;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].y < minY) minY = pts[i].y;
      if (pts[i].y > maxY) maxY = pts[i].y;
    }
    const yStart = Math.max(0, Math.floor(minY));
    const yEnd = Math.min(subBufH - 1, Math.ceil(maxY));
    const nodes = [];

    for (let y = yStart; y <= yEnd; y++) {
      nodes.length = 0;
      const fy = y + 0.5;
      let j = pts.length - 1;
      for (let i = 0; i < pts.length; i++) {
        const yi = pts[i].y, yj = pts[j].y;
        if ((yi < fy && yj >= fy) || (yj < fy && yi >= fy)) {
          nodes.push(pts[i].x + ((fy - yi) / (yj - yi)) * (pts[j].x - pts[i].x));
        }
        j = i;
      }
      nodes.sort(function (a, b) { return a - b; });
      for (let k = 0; k < nodes.length - 1; k += 2) {
        const xStart = Math.max(0, Math.ceil(nodes[k]));
        const xEnd = Math.min(subBufW - 1, Math.floor(nodes[k + 1]));
        for (let x = xStart; x <= xEnd; x++) {
          if (!stippleMod || ((x + y * 2) % stippleMod) === 0) {
            plotSub(x, y, layerId, forceOverwrite);
          }
        }
      }
    }
  }

  function strokeSubPolygon(pts, layerId, thickness, dashed) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      drawSubLine(a.x, a.y, b.x, b.y, layerId, thickness, dashed);
    }
  }

  // Main render pass
  function render(ctx, viewW, viewH, worldData) {
    ctx.fillStyle = "#0b0e11";
    ctx.fillRect(0, 0, viewW, viewH);
    if (!worldData) return;

    const cols = Math.ceil(viewW / CELL_W);
    const rows = Math.ceil(viewH / CELL_H);
    const subW = cols * 2;
    const subH = rows * 4;
    ensureBuffer(subW, subH);

    const scaleX = subW / (cols * CELL_W);
    const scaleY = subH / (rows * CELL_H);
    const tier = getLODTier(camera.zoom);
    const ultraClose = camera.zoom >= VECTOR_DETAIL_ZOOM;

    // Snap camera to whole sub-pixel increments for Braille pass to eliminate vertical shimmer
    const snapCenterX = Math.round(camera.centerX * camera.zoom * scaleX) / (camera.zoom * scaleX);
    const snapCenterY = Math.round(camera.centerY * camera.zoom * scaleY) / (camera.zoom * scaleY);

    function projectSnapped(worldPts) {
      const out = new Array(worldPts.length);
      for (let i = 0; i < worldPts.length; i++) {
        const sx = viewW / 2 + (worldPts[i][0] - snapCenterX) * camera.zoom;
        const sy = viewH / 2 + (worldPts[i][1] - snapCenterY) * camera.zoom;
        out[i] = { x: sx * scaleX, y: sy * scaleY };
      }
      return out;
    }

    const vpTL = screenToWorld(-24, -24, viewW, viewH);
    const vpBR = screenToWorld(viewW + 24, viewH + 24, viewW, viewH);
    function inViewport(bbox) {
      if (!bbox) return true;
      return bbox[2] >= vpTL.x && bbox[0] <= vpBR.x && bbox[3] >= vpTL.y && bbox[1] <= vpBR.y;
    }

    // 0. Base light-green landmass inside dataset bounds
    if (worldData.bounds) {
      const b = worldData.bounds;
      const landPts = projectSnapped([[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]);
      fillSubPolygon(landPts, L_LAND, 4);
    }

    // 1. Forests & Greenspaces (dark green)
    for (let i = 0; i < worldData.zones.length; i++) {
      const z = worldData.zones[i];
      if (tier < z.minTier || !inViewport(z.bbox)) continue;
      const pts = projectSnapped(z.poly);
      const layer = z.kind === "park" ? L_PARK : L_FOREST;
      fillSubPolygon(pts, layer, 2);
      strokeSubPolygon(pts, layer, 0, false);
    }

    // 2. Stitched Ocean / Fjord interiors (dark blue) + Islands punched back to light green land
    if (Array.isArray(worldData.oceanPolys)) {
      for (let i = 0; i < worldData.oceanPolys.length; i++) {
        const pts = projectSnapped(worldData.oceanPolys[i].poly);
        fillSubPolygon(pts, L_OCEAN, 2);
      }
    }
    if (Array.isArray(worldData.islandPolys)) {
      for (let i = 0; i < worldData.islandPolys.length; i++) {
        const ip = worldData.islandPolys[i];
        if (!inViewport(ip.bbox)) continue;
        fillSubPolygon(projectSnapped(ip.poly), L_LAND, 3, true);
      }
    }

    // 3. Inland water bodies (dark blue fill + light blue border)
    for (let i = 0; i < worldData.waterBodies.length; i++) {
      const wb = worldData.waterBodies[i];
      if (!inViewport(wb.bbox)) continue;
      const pts = projectSnapped(wb.poly);
      fillSubPolygon(pts, L_WATER, 2);
      strokeSubPolygon(pts, L_COAST, 0.5, false);
    }

    // 4. Rivers & Ocean Coastline Borders (light blue, capped thickness for high FPS)
    for (let i = 0; i < worldData.rivers.length; i++) {
      const r = worldData.rivers[i];
      if (tier < r.minTier || !inViewport(r.bbox)) continue;
      const pts = projectSnapped(r.pts);
      const riverRad = Math.min(4, Math.max(0.5, (r.width * camera.zoom * scaleX) * 0.35));
      for (let j = 0; j < pts.length - 1; j++) {
        drawSubLine(pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y, L_COAST, riverRad, false);
      }
    }

    // 5. Outer Border
    for (let i = 0; i < worldData.borders.length; i++) {
      const pts = projectSnapped(worldData.borders[i].pts);
      for (let j = 0; j < pts.length - 1; j++) {
        drawSubLine(pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y, L_BORDER, 0, true);
      }
    }

    // 6. Roads (Braille pass when below ultra-close vector zoom)
    if (!ultraClose) {
      for (let i = 0; i < worldData.roads.length; i++) {
        const rd = worldData.roads[i];
        if (tier < rd.minTier || !inViewport(rd.bbox)) continue;
        const pts = projectSnapped(rd.pts);
        let layer = L_STREET, thick = 0;
        if (rd.kind === "highway") { layer = L_HIGHWAY; thick = tier >= 2 ? 0.9 : 0.6; }
        else if (rd.kind === "major") { layer = L_MAJOR; thick = tier >= 2 ? 0.6 : 0; }
        for (let j = 0; j < pts.length - 1; j++) {
          drawSubLine(pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y, layer, thick, false);
        }
      }
    }

    // 7. Buildings (Close LOD via spatial grid — Braille below ultra-close, crisp vector at ultra-close)
    const visibleBuildings =
      tier >= 2 ? queryBuildingGrid(worldData, vpTL.x, vpTL.y, vpBR.x, vpBR.y) : [];

    if (tier >= 2 && !ultraClose) {
      for (let i = 0; i < visibleBuildings.length; i++) {
        const b = visibleBuildings[i];
        if (!inViewport(b.bbox)) continue;
        const pts = projectSnapped(b.poly);
        const layer = b.groupInfo ? b.groupInfo.layer : L_BLDG_UTIL;
        fillSubPolygon(pts, layer, 3);
        strokeSubPolygon(pts, layer, 0, false);
      }
    }

    // 8. Blit Braille (2x4) or Classic ASCII cells
    ctx.font =
      (brailleMode ? "13px" : "11px") +
      ' "Cascadia Mono", "Consolas", "DejaVu Sans Mono", "Courier New", monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    let lastColor = "";
    for (let cy = 0; cy < rows; cy++) {
      const syBase = cy * 4;
      const py = cy * CELL_H;
      for (let cx = 0; cx < cols; cx++) {
        const sxBase = cx * 2;
        let mask = 0;
        let topLayer = 0;

        for (let r = 0; r < 4; r++) {
          const rowOff = (syBase + r) * subW + sxBase;
          const v0 = subBuf[rowOff];
          const v1 = subBuf[rowOff + 1];
          if (v0 !== 0) {
            mask |= BRAILLE_BITS[r][0];
            if (v0 > topLayer) topLayer = v0;
          }
          if (v1 !== 0) {
            mask |= BRAILLE_BITS[r][1];
            if (v1 > topLayer) topLayer = v1;
          }
        }
        if (mask === 0) continue;

        const color = PALETTE[topLayer] || "#8b949e";
        if (color !== lastColor) {
          ctx.fillStyle = color;
          lastColor = color;
        }
        ctx.fillText(
          brailleMode ? String.fromCharCode(0x2800 | mask) : (ASCII_GLYPHS[topLayer] || "·"),
          cx * CELL_W,
          py
        );
      }
    }

    // 8.2 Hybrid crisp vector roads & building outlines at ultra-close zoom (>= 15x)
    if (ultraClose) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let i = 0; i < worldData.roads.length; i++) {
        const rd = worldData.roads[i];
        if (!inViewport(rd.bbox)) continue;
        ctx.strokeStyle =
          rd.kind === "highway" ? PALETTE[L_HIGHWAY]
          : rd.kind === "major" ? PALETTE[L_MAJOR]
          : PALETTE[L_STREET];
        ctx.lineWidth = rd.kind === "highway" ? 4 : (rd.kind === "major" ? 2.5 : 1.5);
        ctx.beginPath();
        for (let j = 0; j < rd.pts.length; j++) {
          const sp = worldToScreen(rd.pts[j][0], rd.pts[j][1], viewW, viewH);
          if (j === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        }
        ctx.stroke();
      }

      for (let i = 0; i < visibleBuildings.length; i++) {
        const b = visibleBuildings[i];
        if (!inViewport(b.bbox)) continue;
        const col = b.groupInfo ? b.groupInfo.color : PALETTE[L_BLDG_UTIL];
        ctx.beginPath();
        for (let j = 0; j < b.poly.length; j++) {
          const sp = worldToScreen(b.poly[j][0], b.poly[j][1], viewW, viewH);
          if (j === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        }
        ctx.closePath();
        ctx.fillStyle = "rgba(18, 22, 27, 0.55)";
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8.5 Constant-size readable labels (priority-sorted, skip overlaps)
    const activeLabels = worldData.labels
      .filter(function (lb) { return tier >= lb.minTier && tier <= lb.maxTier; })
      .sort(function (a, b) { return (b.priority || 0) - (a.priority || 0); });

    const occupied = [];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < activeLabels.length; i++) {
      const lb = activeLabels[i];
      const sp = worldToScreen(lb.x, lb.y, viewW, viewH);
      if (sp.x < -60 || sp.x > viewW + 60 || sp.y < -20 || sp.y > viewH + 20) continue;

      const st = LABEL_STYLES[lb.style] || LABEL_STYLES.poi;
      const text = st.upper ? lb.text.toUpperCase() : lb.text;
      ctx.font = st.font + ' "Cascadia Mono", "Consolas", "Courier New", monospace';
      const tw = ctx.measureText(text).width;
      const th = 14;
      const box = { x0: sp.x - tw / 2 - 6, y0: sp.y - th / 2 - 3, x1: sp.x + tw / 2 + 6, y1: sp.y + th / 2 + 3 };

      let overlaps = false;
      for (let j = 0; j < occupied.length; j++) {
        const o = occupied[j];
        if (box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0) { overlaps = true; break; }
      }
      if (overlaps) continue;
      occupied.push(box);

      ctx.fillStyle = "rgba(11, 14, 17, 0.82)";
      ctx.fillRect(sp.x - tw / 2 - 4, sp.y - th / 2 - 1, tw + 8, th + 2);
      ctx.fillStyle = st.color;
      ctx.fillText(text, sp.x, sp.y + 0.5);
    }

    // 8.7 Small vector player icon (1/4 size)
    const pScreen = worldToScreen(player.x, player.y, viewW, viewH);
    const pRad = Math.max(2.5, Math.min(8, player.radius * camera.zoom));
    ctx.save();
    ctx.beginPath();
    ctx.arc(pScreen.x, pScreen.y, pRad, 0, Math.PI * 2);
    ctx.fillStyle = "#f7f3d6";
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = "#d6b05c";
    ctx.stroke();
    ctx.restore();

    // 9. Compact bottom-left LOD & controls status pill
    const infoText =
      "LOD: " + getLODLabel(tier, camera.zoom) +
      " · " + (brailleMode ? "Braille" : "ASCII") +
      " · Click: Teleport · WASD (Shift=4x): Move · Arrows: Pan · Right-Click: Inspect";
    ctx.font = '11px "Cascadia Mono", "Consolas", "Courier New", monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    const infoW = ctx.measureText(infoText).width;
    ctx.fillStyle = "rgba(11, 14, 17, 0.86)";
    ctx.fillRect(10, viewH - 28, infoW + 14, 20);
    ctx.strokeStyle = "#303842";
    ctx.lineWidth = 1;
    ctx.strokeRect(10.5, viewH - 27.5, infoW + 13, 19);
    ctx.fillStyle = "#b8c2cc";
    ctx.fillText(infoText, 17, viewH - 13);
  }

  return {
    render,
    fromGeoJSON,
    pickFeatureAtScreen,
    movePlayer,
    teleportPlayerToScreen,
    centerOnPlayer,
    fitToWorld,
    worldToScreen,
    screenToWorld,
    setZoom,
    panByPixels,
    resetView,
    toggleBrailleMode,
    isBrailleMode,
    getCameraInfo
  };
})();
