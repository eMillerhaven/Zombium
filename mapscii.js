/**
 * Zombium - MapSCII-inspired Braille & Classic ASCII Vector Map Renderer
 * Strict top-down view, 2x4 Braille sub-pixel grid per cell, 3-tier Zoom LOD,
 * constant-size overlap-free labels, and zero external dependencies.
 */
const ZombiumMapSCII = (function () {
  "use strict";

  // Terminal cell geometry (each cell = 2x4 Braille sub-pixels)
  const CELL_W = 8;
  const CELL_H = 14;
  const MIN_ZOOM = 0.04; // Zoom out far enough to fit entire region/map
  const MAX_ZOOM = 40.0; // Deep zoom right into individual house outlines

  // Layer priority IDs in sub-pixel buffer (higher overwrites lower)
  const L_BG = 0;
  const L_FOREST = 1;
  const L_PARK = 2;
  const L_WATER = 3;
  const L_COAST = 4;
  const L_BORDER = 5;
  const L_STREET = 6;
  const L_MAJOR = 7;
  const L_HIGHWAY = 8;
  const L_BLDG_FILL = 9;
  const L_BLDG_EDGE = 10;

  // Restrained, high-contrast dark terminal palette
  const PALETTE = {
    [L_FOREST]: "#2d5938",
    [L_PARK]: "#3b7548",
    [L_WATER]: "#275b80",
    [L_COAST]: "#5ea4d4",
    [L_BORDER]: "#7e6b4a",
    [L_STREET]: "#7a828c",
    [L_MAJOR]: "#b8a88a",
    [L_HIGHWAY]: "#e0b865",
    [L_BLDG_FILL]: "#3d4652",
    [L_BLDG_EDGE]: "#c7d1dc"
  };

  // Classic ASCII / block glyph mapping per layer when Braille is toggled off
  const ASCII_GLYPHS = {
    [L_FOREST]: "♣",
    [L_PARK]: "░",
    [L_WATER]: "~",
    [L_COAST]: "≈",
    [L_BORDER]: "·",
    [L_STREET]: "·",
    [L_MAJOR]: "+",
    [L_HIGHWAY]: "═",
    [L_BLDG_FILL]: "▒",
    [L_BLDG_EDGE]: "#"
  };

  // Unicode Braille dot bits for (subCol 0..1, subRow 0..3)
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
    water: { color: "#6cb6eb", font: "italic 11px", upper: false },
    zone: { color: "#67a875", font: "11px", upper: false },
    park: { color: "#79c78a", font: "11px", upper: false },
    road: { color: "#d6c5a3", font: "10px", upper: false },
    poi: { color: "#eef3f8", font: "bold 11px", upper: false }
  };

  // Camera state (world units centered on viewport)
  const camera = {
    centerX: 45,
    centerY: -20,
    zoom: 1.35 // world-to-screen pixels multiplier
  };

  let brailleMode = true;
  let subBuf = null;
  let subBufW = 0;
  let subBufH = 0;

  function getLODTier(zoom) {
    if (zoom < 1.05) return 0; // Far (World / Region)
    if (zoom < 2.6) return 1; // Mid (Area / Sector)
    return 2; // Close (Local / Street + House Outlines)
  }

  function getLODLabel(tier) {
    if (tier === 0) return "Far (Region)";
    if (tier === 1) return "Mid (Area)";
    return "Close (Street)";
  }

  // Centralized coordinate helpers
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
    camera.zoom = 1.15;
  }

  /**
   * Convert a GeoJSON FeatureCollection (e.g. OpenStreetMap / Overpass export)
   * into the MapSCII vector world structure with accurate cos(lat) projection
   * and precomputed bounding boxes for fast viewport culling.
   */
  function fromGeoJSON(geojson, townTitle) {
    if (!geojson || !Array.isArray(geojson.features)) return null;

    let minLon = Infinity, maxLon = -Infinity;
    let minLat = Infinity, maxLat = -Infinity;

    function scanRing(ring) {
      for (let i = 0; i < ring.length; i++) {
        const lon = ring[i][0];
        const lat = ring[i][1];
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
    // 1 world unit = 4 meters (keeps 3.5km town in ~[-440..440])
    const scaleLat = 111320 / 4;
    const scaleLon = scaleLat * cosLat;

    function projectCoords(coords) {
      const out = new Array(coords.length);
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (let i = 0; i < coords.length; i++) {
        const x = (coords[i][0] - cLon) * scaleLon;
        const y = -(coords[i][1] - cLat) * scaleLat; // north = negative Y on screen
        out[i] = [x, y];
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
      return { pts: out, bbox: [bx0, by0, bx1, by1] };
    }

    const waterBodies = [];
    const rivers = [];
    const borders = [];
    const zones = [];
    const roads = [];
    const buildings = [];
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
          rivers.push({
            name: props.name || "Coastline",
            width: 3,
            minTier: 0,
            pts: proj.pts,
            bbox: proj.bbox
          });
        } else if (props.waterway) {
          rivers.push({
            name: props.name || "Waterway",
            width: props.waterway === "river" ? 8 : 3,
            minTier: 1,
            pts: proj.pts,
            bbox: proj.bbox
          });
        } else if (props.highway) {
          const hw = String(props.highway);
          let kind = "street";
          let minTier = 2;
          let prio = 40;
          if (hw === "motorway" || hw === "trunk" || hw === "primary") {
            kind = "highway";
            minTier = 0;
            prio = 70;
          } else if (hw === "secondary" || hw === "tertiary") {
            kind = "major";
            minTier = 1;
            prio = 55;
          }
          roads.push({
            kind,
            name: props.name || "",
            minTier,
            pts: proj.pts,
            bbox: proj.bbox
          });
          if (props.name) {
            const len = Math.hypot(
              proj.bbox[2] - proj.bbox[0],
              proj.bbox[3] - proj.bbox[1]
            );
            const prev = namedRoads[props.name];
            if (!prev || len > prev.len) {
              const mid = proj.pts[Math.floor(proj.pts.length / 2)];
              namedRoads[props.name] = {
                text: props.name,
                x: mid[0],
                y: mid[1],
                minTier: kind === "highway" ? 1 : 2,
                maxTier: 2,
                priority: prio,
                style: "road",
                len
              };
            }
          }
        }
      } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
        for (let p = 0; p < g.coordinates.length; p++) {
          if (!g.coordinates[p] || !g.coordinates[p][0]) continue;
          const proj = projectCoords(g.coordinates[p][0]);
          if (props.natural === "water" || props.waterway) {
            waterBodies.push({ name: props.name || "Water", poly: proj.pts, bbox: proj.bbox });
          } else if (props.natural === "wood" || props.landuse === "forest") {
            zones.push({ kind: "forest", name: props.name || "Forest", minTier: 1, poly: proj.pts, bbox: proj.bbox });
          } else if (props.building) {
            buildings.push({
              name: props.name || "",
              kind: props.building,
              poly: proj.pts,
              bbox: proj.bbox,
              props: Object.assign({}, props)
            });
          }
        }
      } else if (g.type === "Polygon" && g.coordinates[0]) {
        const proj = projectCoords(g.coordinates[0]);
        if (props.natural === "water" || props.waterway) {
          waterBodies.push({
            name: props.name || "Water",
            poly: proj.pts,
            bbox: proj.bbox
          });
        } else if (props.natural === "wood" || props.landuse === "forest") {
          zones.push({
            kind: "forest",
            name: props.name || "Forest",
            minTier: 1,
            poly: proj.pts,
            bbox: proj.bbox
          });
        } else if (props.leisure === "park" || props.leisure === "pitch") {
          zones.push({
            kind: "park",
            name: props.name || "Park",
            minTier: 1,
            poly: proj.pts,
            bbox: proj.bbox
          });
        } else if (props.building) {
          buildings.push({
            name: props.name || "",
            kind: props.building,
            poly: proj.pts,
            bbox: proj.bbox,
            props: Object.assign({}, props)
          });
          if (props.name) {
            labels.push({
              text: props.name,
              x: (proj.bbox[0] + proj.bbox[2]) / 2,
              y: (proj.bbox[1] + proj.bbox[3]) / 2,
              minTier: 2,
              maxTier: 2,
              priority: 52,
              style: "poi"
            });
          }
        }
      }
    }

    Object.keys(namedRoads).forEach(function (k) {
      labels.push(namedRoads[k]);
    });

    // Subtle outer dataset boundary box
    const bx0 = (minLon - cLon) * scaleLon;
    const bx1 = (maxLon - cLon) * scaleLon;
    const by0 = -(maxLat - cLat) * scaleLat;
    const by1 = -(minLat - cLat) * scaleLat;
    borders.push({
      name: townTitle || "Svelvik",
      pts: [[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1], [bx0, by0]]
    });

    return {
      waterBodies,
      rivers,
      borders,
      zones,
      roads,
      buildings,
      labels,
      bounds: [bx0, by0, bx1, by1]
    };
  }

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

  /**
   * Pick a building under screen coords (sx, sy) when zoomed in close enough
   * that only a few buildings are shown (zoom >= 3.0 / Close LOD).
   */
  function pickBuildingAtScreen(sx, sy, viewW, viewH, worldData) {
    if (!worldData || !Array.isArray(worldData.buildings)) return null;
    if (getLODTier(camera.zoom) < 2 || camera.zoom < 3.0) return null;

    const w = screenToWorld(sx, sy, viewW, viewH);
    for (let i = worldData.buildings.length - 1; i >= 0; i--) {
      const b = worldData.buildings[i];
      if (b.bbox) {
        if (w.x < b.bbox[0] || w.x > b.bbox[2] || w.y < b.bbox[1] || w.y > b.bbox[3]) {
          continue;
        }
      }
      if (pointInPolygon(w.x, w.y, b.poly)) {
        return b;
      }
    }
    return null;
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
      lodLabel: getLODLabel(tier),
      centerX: Math.round(camera.centerX),
      centerY: Math.round(camera.centerY),
      brailleMode
    };
  }

  // Sub-pixel buffer rasterizers
  function ensureBuffer(w, h) {
    if (subBuf && subBufW === w && subBufH === h) {
      subBuf.fill(0);
      return;
    }
    subBufW = w;
    subBufH = h;
    subBuf = new Uint8Array(w * h);
  }

  function plotSub(x, y, layerId) {
    if (x < 0 || y < 0 || x >= subBufW || y >= subBufH) return;
    const idx = y * subBufW + x;
    if (layerId > subBuf[idx]) {
      subBuf[idx] = layerId;
    }
  }

  function drawSubDisk(cx, cy, r, layerId) {
    const ri = Math.max(0, Math.round(r));
    if (ri === 0) {
      plotSub(cx, cy, layerId);
      return;
    }
    const r2 = r * r;
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy <= r2 + 0.25) {
          plotSub(cx + dx, cy + dy, layerId);
        }
      }
    }
  }

  function drawSubLine(x0, y0, x1, y1, layerId, thickness, dashed) {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);

    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;
    let step = 0;

    while (true) {
      if (!dashed || (step % 8) < 4) {
        if (thickness <= 0.6) {
          plotSub(ix0, iy0, layerId);
        } else {
          drawSubDisk(ix0, iy0, thickness, layerId);
        }
      }
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        ix0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        iy0 += sy;
      }
      step += 1;
    }
  }

  function fillSubPolygon(pts, layerId, stippleMod) {
    if (!pts || pts.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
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
        const yi = pts[i].y;
        const yj = pts[j].y;
        if ((yi < fy && yj >= fy) || (yj < fy && yi >= fy)) {
          const xi = pts[i].x;
          const xj = pts[j].x;
          nodes.push(xi + ((fy - yi) / (yj - yi)) * (xj - xi));
        }
        j = i;
      }
      nodes.sort(function (a, b) { return a - b; });
      for (let k = 0; k < nodes.length - 1; k += 2) {
        const xStart = Math.max(0, Math.ceil(nodes[k]));
        const xEnd = Math.min(subBufW - 1, Math.floor(nodes[k + 1]));
        for (let x = xStart; x <= xEnd; x++) {
          if (!stippleMod || ((x + y * 2) % stippleMod) === 0) {
            plotSub(x, y, layerId);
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

  function projectToSub(worldPts, viewW, viewH, scaleX, scaleY) {
    const out = new Array(worldPts.length);
    for (let i = 0; i < worldPts.length; i++) {
      const sp = worldToScreen(worldPts[i][0], worldPts[i][1], viewW, viewH);
      out[i] = { x: sp.x * scaleX, y: sp.y * scaleY };
    }
    return out;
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

    // Compute world-space viewport bounds for fast culling on large OSM datasets
    const vpTL = screenToWorld(-20, -20, viewW, viewH);
    const vpBR = screenToWorld(viewW + 20, viewH + 20, viewW, viewH);
    function inViewport(bbox) {
      if (!bbox) return true;
      return bbox[2] >= vpTL.x && bbox[0] <= vpBR.x && bbox[3] >= vpTL.y && bbox[1] <= vpBR.y;
    }

    // 1. Zones (Forests & Parks) — stippled so they never overwhelm labels/roads
    for (let i = 0; i < worldData.zones.length; i++) {
      const z = worldData.zones[i];
      if (tier < z.minTier || !inViewport(z.bbox)) continue;
      const pts = projectToSub(z.poly, viewW, viewH, scaleX, scaleY);
      const layer = z.kind === "park" ? L_PARK : L_FOREST;
      fillSubPolygon(pts, layer, z.kind === "park" ? 3 : 4);
      strokeSubPolygon(pts, layer, 0, false);
    }

    // 2. Water bodies (Bay & Lake) + crisp coastline edge
    for (let i = 0; i < worldData.waterBodies.length; i++) {
      const wb = worldData.waterBodies[i];
      if (!inViewport(wb.bbox)) continue;
      const pts = projectToSub(wb.poly, viewW, viewH, scaleX, scaleY);
      fillSubPolygon(pts, L_WATER, 2);
      strokeSubPolygon(pts, L_COAST, 0.5, false);
    }

    // 3. Rivers
    for (let i = 0; i < worldData.rivers.length; i++) {
      const r = worldData.rivers[i];
      if (tier < r.minTier || !inViewport(r.bbox)) continue;
      const pts = projectToSub(r.pts, viewW, viewH, scaleX, scaleY);
      const riverRad = Math.max(0.6, (r.width * camera.zoom * scaleX) * 0.45);
      for (let j = 0; j < pts.length - 1; j++) {
        drawSubLine(pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y, L_COAST, riverRad, false);
      }
    }

    // 4. County / Region Border (dashed)
    for (let i = 0; i < worldData.borders.length; i++) {
      const b = worldData.borders[i];
      const pts = projectToSub(b.pts, viewW, viewH, scaleX, scaleY);
      for (let j = 0; j < pts.length - 1; j++) {
        drawSubLine(pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y, L_BORDER, 0, true);
      }
    }

    // 5. Roads (LOD-gated: primary at Far, secondary at Mid, all local streets at Close)
    for (let i = 0; i < worldData.roads.length; i++) {
      const rd = worldData.roads[i];
      if (tier < rd.minTier || !inViewport(rd.bbox)) continue;
      const pts = projectToSub(rd.pts, viewW, viewH, scaleX, scaleY);
      let layer = L_STREET;
      let thick = 0;
      if (rd.kind === "highway") {
        layer = L_HIGHWAY;
        thick = tier >= 2 ? 0.95 : 0.65;
      } else if (rd.kind === "major") {
        layer = L_MAJOR;
        thick = tier >= 2 ? 0.65 : 0;
      }
      for (let j = 0; j < pts.length - 1; j++) {
        drawSubLine(pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y, layer, thick, false);
      }
    }

    // 6. Building & House Outlines (Close zoom only — strict top-down footprints)
    if (tier >= 2) {
      for (let i = 0; i < worldData.buildings.length; i++) {
        const b = worldData.buildings[i];
        if (!inViewport(b.bbox)) continue;
        const pts = projectToSub(b.poly, viewW, viewH, scaleX, scaleY);
        fillSubPolygon(pts, L_BLDG_FILL, 3);
        strokeSubPolygon(pts, L_BLDG_EDGE, 0, false);
      }
    }

    // 7. Render Braille (2x4) or Classic ASCII/Block cells to canvas
    ctx.font =
      (brailleMode ? "13px" : "12px") +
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
        const glyph = brailleMode
          ? String.fromCharCode(0x2800 | mask)
          : ASCII_GLYPHS[topLayer] || "·";
        ctx.fillText(glyph, cx * CELL_W, py);
      }
    }

    // 8. Constant-size readable labels (priority-sorted, skip overlapping labels)
    const activeLabels = worldData.labels
      .filter(function (lb) {
        return tier >= lb.minTier && tier <= lb.maxTier;
      })
      .sort(function (a, b) {
        return (b.priority || 0) - (a.priority || 0);
      });

    const occupied = [];
    const PAD_X = 6;
    const PAD_Y = 3;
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

      const box = {
        x0: sp.x - tw / 2 - PAD_X,
        y0: sp.y - th / 2 - PAD_Y,
        x1: sp.x + tw / 2 + PAD_X,
        y1: sp.y + th / 2 + PAD_Y
      };

      let overlaps = false;
      for (let j = 0; j < occupied.length; j++) {
        const o = occupied[j];
        if (box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      occupied.push(box);

      // Subtle dark pill backing so labels remain crisp over Braille dots
      ctx.fillStyle = "rgba(11, 14, 17, 0.82)";
      ctx.fillRect(sp.x - tw / 2 - 4, sp.y - th / 2 - 1, tw + 8, th + 2);
      ctx.fillStyle = st.color;
      ctx.fillText(text, sp.x, sp.y + 0.5);
    }

    // 9. Compact bottom-left LOD & controls status pill
    const infoText =
      "LOD: " +
      getLODLabel(tier) +
      " · Mode: " +
      (brailleMode ? "Braille (2x4)" : "Classic ASCII") +
      " · Drag / WASD / Arrows: Pan · Wheel / +/-: Zoom";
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
    pickBuildingAtScreen,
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
