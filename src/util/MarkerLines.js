// A marker's trail, its destination line and its fade (06_MAP_CONTRACT.md D4k, added 2026-12-06). The emitter sends
// positions and two instants; the card draws:
//
// * `marker_trail`: [[lat, lon], ...], oldest first, real reports only. A thin line from its oldest point through the
//   rest to the marker as DRAWN (so a moved marker stays joined to its last report).
// * `marker_destination`: [lat, lon]. A dashed line from the marker as drawn to that point; no label.
// * `marker_trail_color`: both lines' colour (#RRGGBB), else a grey.
// * `marker_fade`: {from, until, min}, two ISO instants and a floor. Full strength until `from`, then down in a straight
//   line to `min` at `until`, and `min` after it; the picture, the trail and the destination line together.
//   Re-evaluated every FADE_TICK_MS by one clock for the whole page, so nothing waits for a new state.
//
// Both lines are not interactive and sit in Leaflet's overlay pane, beneath every marker. They follow the marker as
// drawn: Leaflet fires `move` on every setLatLng, slides included, and a canvas marker moves its DOM marker too
// (as ConfidenceRing.js). They go when the marker is removed or hidden, or stops publishing them.
import { Polyline } from "leaflet";

export const LINE_COLOR_DEFAULT = "#52555F";
export const TRAIL_STYLE = Object.freeze({ weight: 1.5, opacity: 0.6, interactive: false, lineJoin: "round", lineCap: "round" });
export const DEST_STYLE = Object.freeze({ weight: 1.5, opacity: 0.6, dashArray: "6 6", interactive: false, lineCap: "round" });
export const TRAIL_POINTS_MAX = 200;
export const FADE_TICK_MS = 5000;

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * @param {*} p
 * @returns {boolean} a [lat, lon] pair of finite numbers in range
 */
function isPoint(p) {
  return Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
    && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
}

/**
 * `marker_trail` -> [[lat, lon], ...], the well-formed points only, the newest TRAIL_POINTS_MAX; null for none.
 * @param {*} v
 * @returns {?number[][]}
 */
export function trailOf(v) {
  if (!Array.isArray(v)) return null;
  const out = v.filter(isPoint).map((p) => [p[0], p[1]]);
  if (!out.length) return null;
  return out.length > TRAIL_POINTS_MAX ? out.slice(out.length - TRAIL_POINTS_MAX) : out;
}

/**
 * `marker_destination` -> [lat, lon], or null.
 * @param {*} v
 * @returns {?number[]}
 */
export function destinationOf(v) {
  return isPoint(v) ? [v[0], v[1]] : null;
}

/**
 * Both lines' colour: `marker_trail_color` when it is #RRGGBB, else the default grey.
 * @param {object} attrs
 * @returns {string}
 */
export function lineColor(attrs) {
  const c = attrs?.marker_trail_color;
  return typeof c === "string" && HEX.test(c.trim()) ? c.trim() : LINE_COLOR_DEFAULT;
}

/**
 * `marker_fade` -> {from, until, min} in epoch ms, or null. Both instants must parse and `until` must not come before
 * `from`; `min` a number from 0 to 1.
 * @param {*} v
 * @returns {?{from: number, until: number, min: number}}
 */
export function fadeOf(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const from = typeof v.from === "string" ? Date.parse(v.from) : NaN;
  const until = typeof v.until === "string" ? Date.parse(v.until) : NaN;
  const min = v.min;
  if (!Number.isFinite(from) || !Number.isFinite(until) || until < from) return null;
  if (typeof min !== "number" || !Number.isFinite(min) || min < 0 || min > 1) return null;
  return { from, until, min };
}

/**
 * How strong to draw at `now`: 1 before `from`, then a straight line down to `min` at `until`, `min` after it.
 * @param {?{from: number, until: number, min: number}} fade
 * @param {number} now epoch ms
 * @returns {number}
 */
export function fadeFactor(fade, now) {
  if (!fade) return 1;
  if (now <= fade.from) return 1;
  if (now >= fade.until) return fade.min;
  return 1 - (1 - fade.min) * ((now - fade.from) / (fade.until - fade.from));
}

/** The one clock that re-fades every faded marker on the page. */
const fading = new Set();
let clock;

/** Start the shared fade clock when some marker is fading and it is not running. */
function startClock() {
  if (clock !== undefined || !fading.size) return;
  clock = setInterval(() => {
    const now = Date.now();
    for (const lines of fading) lines.applyFade(now);
  }, FADE_TICK_MS);
}

/** Stop the shared fade clock when no marker is fading. */
function stopClockIfIdle() {
  if (clock !== undefined && !fading.size) {
    clearInterval(clock);
    clock = undefined;
  }
}

/** @returns {number} how many markers the clock is fading (for tests) */
export function fadingCount() {
  return fading.size;
}

export class MarkerLines {
  constructor() {
    /** @type {Polyline|null} */
    this.trail = null;
    /** @type {Polyline|null} */
    this.dest = null;
    this._points = [];
    this._destPoint = null;
    this._fade = null;
    this._marker = null;
    this._src = null;
    this._onMove = (e) => {
      if (!e || !e.latlng) return;
      const at = [e.latlng.lat, e.latlng.lng];
      if (this.trail) this.trail.setLatLngs([...this._points, at]);
      if (this.dest) this.dest.setLatLngs([at, this._destPoint]);
    };
  }

  /**
   * Draw, move, recolour or remove the lines, and set the fade, for this marker and these attributes.
   * @param {object} map Leaflet map
   * @param {object|null} marker the entity's marker (a Leaflet marker, or a canvas marker wrapping one)
   * @param {object} attrs the entity's attributes
   * @param {number} [now] epoch ms
   */
  sync(map, marker, attrs, now = Date.now()) {
    const pts = trailOf(attrs?.marker_trail);
    const dp = destinationOf(attrs?.marker_destination);
    const fade = fadeOf(attrs?.marker_fade);
    if (!map || !marker || (!pts && !dp && !fade)) {
      this.remove();
      return;
    }
    const src = marker.dom ?? marker;
    if (src !== this._src) {
      this._detach();
      if (typeof src.on === "function") src.on("move", this._onMove);
      this._src = src;
    }
    this._marker = marker;
    const ll = marker.getLatLng();
    const at = [ll.lat, ll.lng];
    const color = lineColor(attrs);
    this._points = pts ?? [];
    if (pts) {
      if (!this.trail) this.trail = new Polyline([...pts, at], { ...TRAIL_STYLE, color }).addTo(map);
      else {
        this.trail.setLatLngs([...pts, at]);
        this.trail.setStyle({ color });
      }
    } else {
      this._removeLine("trail");
    }
    this._destPoint = dp;
    if (dp) {
      if (!this.dest) this.dest = new Polyline([at, dp], { ...DEST_STYLE, color }).addTo(map);
      else {
        this.dest.setLatLngs([at, dp]);
        this.dest.setStyle({ color });
      }
    } else {
      this._removeLine("dest");
    }
    const hadFade = this._fade !== null;
    this._fade = fade;
    if (fade) {
      fading.add(this);
      startClock();
    } else {
      fading.delete(this);
      stopClockIfIdle();
      if (hadFade) this._setMarkerOpacity(1);
    }
    this.applyFade(now);
  }

  /**
   * Set the fade for `now` on the picture and both lines.
   * @param {number} now epoch ms
   * @returns {number} the strength drawn
   */
  applyFade(now) {
    const f = fadeFactor(this._fade, now);
    this.trail?.setStyle({ opacity: TRAIL_STYLE.opacity * f });
    this.dest?.setStyle({ opacity: DEST_STYLE.opacity * f });
    if (this._fade) this._setMarkerOpacity(f);
    return f;
  }

  _setMarkerOpacity(f) {
    const m = this._marker?.dom ?? this._marker;
    if (m && typeof m.setOpacity === "function") m.setOpacity(f);
  }

  _removeLine(name) {
    this[name]?.remove();
    this[name] = null;
  }

  _detach() {
    if (this._src && typeof this._src.off === "function") this._src.off("move", this._onMove);
    this._src = null;
  }

  /** Take the lines off the map, stop following and stop fading. */
  remove() {
    this._detach();
    this._removeLine("trail");
    this._removeLine("dest");
    if (this._fade) this._setMarkerOpacity(1);
    this._fade = null;
    this._marker = null;
    fading.delete(this);
    stopClockIfIdle();
  }
}
