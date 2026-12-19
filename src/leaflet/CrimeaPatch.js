import { CRIMEA_LINE } from "./crimeaLine.js";

/**
 * Crimea on OpenStreetMap's standard tiles (2026-12-18).
 *
 * Those tiles draw a country border across Crimea's north and, at zoom 5 and 6,
 * name it "Республика Крым". Every free raster map drawn from OpenStreetMap's
 * data draws that border (six looked at, 2026-12-19), so no other tile address
 * puts it right. Crimea is Ukraine: on the tiles concerned, and only those, the
 * border is taken out and the line any two oblasts have put in its place, and
 * the label reads "Автономна Республіка Крим", as the same tiles write it
 * themselves at zoom 7.
 *
 * - Only for OpenStreetMap's standard tiles (usesOsmStandard). A dashboard's
 *   own `tile_layer_url` is drawn as it comes.
 * - The border, the names written along it and the old label: those pixels
 *   take the colours round them, so land, water and roads close over them.
 * - Nothing else on a tile changes, and a tile that cannot be read back is
 *   shown as it came.
 */

const SIZE = 256;
export const MIN_ZOOM = 5;
export const LABEL_MAX_ZOOM = 6;
/** Where the tiles write the label: its centre, the same at zoom 5, 6 and 7 (read off the tiles 2026-12-19). */
export const LABEL = Object.freeze({ lat: 45.235, lng: 34.43, lines: ["Автономна", "Республіка", "Крим"] });
/** The box the old label fills, in pixels from its centre: half its width and half its height. */
const LABEL_BOX = { x: 32, y: 16 };
/** From this zoom the tiles write the names of both sides along the line ("Россия", "Республика Крым"): they go too. */
export const NAMES_MIN_ZOOM = 11;
/** How far from the line that lettering reaches, pixels. */
const NAMES_REACH = 17;
const LINE_COLOUR = "rgba(141, 97, 141, 0.6)";
const LABEL_COLOUR = "#8d618b";

/**
 * Half the width, in pixels, of the strip the tiles' border covers at a zoom, its pale halo included.
 * @param {number} z zoom
 * @returns {number} pixels
 */
export function borderHalfWidth(z) {
  if (z <= 6) return 2.5;
  if (z === 7) return 3;
  if (z <= 9) return 4;
  if (z <= 11) return 5;
  return z <= 13 ? 6 : 7.5;
}

/**
 * @param {string} url a tile address with {z}, {x} and {y}
 * @returns {boolean} true for OpenStreetMap's standard tiles
 */
export function usesOsmStandard(url) {
  return typeof url === "string" && /^https?:\/\/([abc]\.|\{s\}\.)?tile\.openstreetmap\.org\/\{z\}\/\{x\}\/\{y\}\.png$/.test(url);
}

/**
 * @param {number} lat latitude
 * @param {number} lng longitude
 * @param {number} z zoom
 * @returns {[number, number]} pixels from the top left of the world at that zoom
 */
export function project(lat, lng, z) {
  const n = SIZE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}

/**
 * @param {string} text an encoded polyline at 5 decimals
 * @returns {Array<[number, number]>} [latitude, longitude] points
 */
export function decode(text) {
  const out = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let shift = 0;
    let v = 0;
    let b;
    do {
      b = text.charCodeAt(i++) - 63;
      v |= (b & 31) << shift;
      shift += 5;
    } while (b >= 32);
    return v & 1 ? ~(v >> 1) : v >> 1;
  };
  while (i < text.length) {
    lat += next();
    lng += next();
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}

let points = null;
const byZoom = new Map();

/**
 * The line in world pixels at a zoom, worked out once.
 * @param {number} z zoom
 * @returns {Array<[number, number]>} points
 */
function lineAt(z) {
  points ??= decode(CRIMEA_LINE);
  if (!byZoom.has(z)) byZoom.set(z, points.map(([la, lo]) => project(la, lo, z)));
  return byZoom.get(z);
}

/**
 * Whether a tile shows the border or the old label.
 * @param {{x: number, y: number, z: number}} coords the tile
 * @returns {boolean} true when the tile is to be changed
 */
export function concerns({ x, y, z }) {
  if (!(z >= MIN_ZOOM)) return false;
  const left = x * SIZE;
  const top = y * SIZE;
  const near = (a, b, mx, my) => a > left - mx && a < left + SIZE + mx && b > top - my && b < top + SIZE + my;
  if (z <= LABEL_MAX_ZOOM && near(...project(LABEL.lat, LABEL.lng, z), 40, 24)) return true;
  const m = z >= NAMES_MIN_ZOOM ? NAMES_REACH + 3 : borderHalfWidth(z) + 1;
  const line = lineAt(z);
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    if (Math.max(ax, bx) > left - m && Math.min(ax, bx) < left + SIZE + m
        && Math.max(ay, by) > top - m && Math.min(ay, by) < top + SIZE + m) return true;
  }
  return false;
}

/**
 * Marks the pixels within `half` of the line.
 * @param {Uint8Array} mask one byte a pixel, set to `value` where marked
 * @param {Array<[number, number]>} line the line in the tile's own pixels
 * @param {number} half pixels
 * @param {number} value what to mark with
 */
export function markLine(mask, line, half, value = 1) {
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - half));
    const x1 = Math.min(SIZE - 1, Math.ceil(Math.max(ax, bx) + half));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - half));
    const y1 = Math.min(SIZE - 1, Math.ceil(Math.max(ay, by) + half));
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        const f = Math.min(1, Math.max(0, ((cx - ax) * dx + (cy - ay) * dy) / len2));
        if (Math.hypot(cx - ax - f * dx, cy - ay - f * dy) <= half) mask[py * SIZE + px] = value;
      }
    }
  }
}

/**
 * Marks the lettering of boundary names, which the tiles write in one purple with a pale halo, where `where` allows.
 * @param {{data: Uint8ClampedArray}} image the tile's pixels
 * @param {Uint8Array} mask set to 1 where marked
 * @param {Function} where (x, y) => boolean, the pixels that may be lettering
 */
export function markLettering(image, mask, where) {
  const d = image.data;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!where(x, y)) continue;
      const i = (y * SIZE + x) * 4;
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
      // Purple, dark, and no bluer than red: the pale purple of works areas and the border over water are not.
      if (!(r - g >= 14 && b - g >= 10 && b - r <= 8 && r + g + b < 620)) continue;
      for (let v = Math.max(0, y - 2); v <= Math.min(SIZE - 1, y + 2); v++) {
        for (let u = Math.max(0, x - 2); u <= Math.min(SIZE - 1, x + 2); u++) mask[v * SIZE + u] = 1;
      }
    }
  }
}

const RAYS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

/**
 * Closes the picture over the marked pixels: each takes the nearest unmarked colours in eight directions, the nearer
 * the more. A pixel with none in reach keeps its own.
 * @param {{data: Uint8ClampedArray}} image the tile's pixels, changed in place
 * @param {Uint8Array} mask 1 where a pixel is to go
 */
export function closeOver(image, mask) {
  const src = new Uint8ClampedArray(image.data);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!mask[y * SIZE + x]) continue;
      const sum = [0, 0, 0];
      let all = 0;
      for (const [dx, dy] of RAYS) {
        for (let r = 1; r <= 30; r++) {
          const u = x + dx * r;
          const v = y + dy * r;
          if (u < 0 || v < 0 || u >= SIZE || v >= SIZE) break;
          if (mask[v * SIZE + u]) continue;
          const w = 1 / (r * r * (dx && dy ? 2 : 1));
          for (let c = 0; c < 3; c++) sum[c] += src[(v * SIZE + u) * 4 + c] * w;
          all += w;
          break;
        }
      }
      if (all) for (let c = 0; c < 3; c++) image.data[(y * SIZE + x) * 4 + c] = sum[c] / all;
    }
  }
}

/**
 * Draws a tile with the border and the label put right.
 * @param {object} ctx the canvas's 2D context, 256 by 256
 * @param {object} img the tile as loaded
 * @param {{x: number, y: number, z: number}} coords the tile
 */
export function drawPatched(ctx, img, coords) {
  const { x, y, z } = coords;
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  const image = ctx.getImageData(0, 0, SIZE, SIZE);      // throws when the tile may not be read back
  const left = x * SIZE;
  const top = y * SIZE;
  const line = lineAt(z).map(([px, py]) => [px - left, py - top]);
  const mask = new Uint8Array(SIZE * SIZE);
  if (z >= NAMES_MIN_ZOOM) {
    const band = new Uint8Array(SIZE * SIZE);
    markLine(band, line, NAMES_REACH);
    markLettering(image, mask, (px, py) => band[py * SIZE + px] === 1);
  }
  markLine(mask, line, borderHalfWidth(z));
  const [lx, ly] = project(LABEL.lat, LABEL.lng, z);
  const cx = lx - left;
  const cy = ly - top;
  const labelled = z <= LABEL_MAX_ZOOM;
  if (labelled) {
    markLettering(image, mask, (px, py) => Math.abs(px - cx) <= LABEL_BOX.x && Math.abs(py - cy) <= LABEL_BOX.y);
  }
  closeOver(image, mask);
  ctx.putImageData(image, 0, 0);

  ctx.save();
  ctx.strokeStyle = LINE_COLOUR;
  ctx.lineWidth = z <= 7 ? 0.8 : z <= 10 ? 1.2 : 1.8;
  ctx.setLineDash(z <= 7 ? [4, 2] : [8, 3]);
  ctx.lineJoin = "round";
  ctx.beginPath();
  line.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.stroke();
  ctx.restore();

  if (labelled) {
    ctx.save();
    ctx.font = "italic 10px 'Noto Sans', 'Open Sans', Roboto, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
    ctx.fillStyle = LABEL_COLOUR;
    LABEL.lines.forEach((t, i) => {
      const ty = cy + (i - 1) * 12;
      ctx.strokeText(t, cx, ty);
      ctx.fillText(t, cx, ty);
    });
    ctx.restore();
  }
}
