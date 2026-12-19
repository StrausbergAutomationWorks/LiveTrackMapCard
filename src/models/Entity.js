
import { layerLabel } from "../util/LayerLabel.js";
import { attr, escapeHtml } from "../util/Html.js";
import { DivIcon, LatLng, Map, Marker, Polyline } from "leaflet";
import { PLACE } from "../services/path/place.js";
import Circle from "./Circle.js";
import GeoJson from "./GeoJson.js";
import Logger from "../util/Logger.js"
import EntityConfig, { layerOffset, parseAlternateSeconds, parseLabelPlacement, parseMarkerAlternate, parseMarkerColor, parseMarkerShape, parseMarkerSymbol, parseRingWidth } from "../configs/EntityConfig.js";
import EntityHistoryManager from "./EntityHistoryManager.js";
import TimelineEntry from "./TimelineEntry.js";
import { aircraftHtml, clockOptions } from "../util/AircraftBox.js";
import { HoverBox, obstaclesOf } from "../util/HoverBox.js";
import { freeHeight } from "../util/ClickBox.js";
import { hoverHtml, isAircraft, titleLine, HOVER_REFRESH_MS } from "../util/HoverLabel.js";
import { infoOf, infoHtml, INFO_POPUP } from "../util/InfoPopup.js";
import { hasExtras, extrasHtml, photoOf } from "../util/MarkerExtras.js";
import { lookupOf, lookedUp, askPhoto } from "../util/PhotoLookup.js";
import { apiPath, appendPosition, trackColor, trackOf, trackPoints, TRACK_OPACITY, TRACK_WEIGHT } from "../util/TrackLine.js";
import { lateness } from "../util/Lateness.js";
import { metres, pathAt, trackRoute } from "../util/TrackPath.js";
import { canvasMarkerFor } from "../markers/CanvasMarkerLayer.js";
import { cullMarker } from "../markers/MarkerCull.js";
import { bandMarker, placement } from "../markers/MarkerPlacement.js";
import { arrowAttributeFor, threatLook } from "../util/Threat.js";
import { ConfidenceRing, ringRadius } from "../util/ConfidenceRing.js";
import { MarkerLines } from "../util/MarkerLines.js";

/**
 * The custom element every marker is built from. index.js registers it under
 * this name; anything that looks a marker up by tag must use this constant, or
 * it queries an element this card never defines and silently finds nothing.
 */
export const MARKER_TAG = "live-track-map-card-entity-marker";

/**
 * Entity ids already warned about having no position, for the life of the
 * page. `latLng` runs on every update for every entity, and warned EVERY time:
 * 109,846 warnings in one tab (backlog 233, Lee's screenshot 2026-09-19).
 * Kept per id, not per Entity object, because the card rebuilds Entity
 * objects for the same id.
 */
const warnedNoPosition = new Set();

/**
 * Warn that an entity has no position, once per entity id.
 * @param {string} id
 * @returns {boolean} whether it warned this time
 */
export function warnNoPositionOnce(id) {
  if (warnedNoPosition.has(id)) return false;
  warnedNoPosition.add(id);
  Logger.warn("Entity: " + id + " has no latitude & longitude; skipping marker (warned once per entity)");
  return true;
}

/** Tests only: forget every warning given. */
export function _resetNoPositionWarnings() {
  warnedNoPosition.clear();
}

/**
 * @param {unknown} v
 * @returns {boolean} true for a number that is not NaN or infinite
 */
const isFiniteNumber = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * The shortest drawn segment, in metres, whose direction a picture faces
 * while it slides (Ships item 270, the turn order). Below it a bearing
 * between two points is noise and none is used (06_MAP_CONTRACT.md D3c-iii:
 * omit rather than approximate); the picture keeps the emitter's angle.
 *
 * MEASURED on the Chicago River capture of 2026-09-28 (bin\ltmc270_jitter.py,
 * 1,001 moving pairs): the bearing of a segment against the heading the
 * vessel reported differs by a median 78 deg under 10 m, 56 deg at 10-20 m,
 * 29 deg at 20-30 m, and 14-15 deg from 30 m up - the same as at 50-100 m.
 */
export const TRAVEL_BEARING_MIN_M = 30;

/**
 * A RAIL MOVE ALONG ITS LINE SLIDES OVER THE EMITTER'S OWN SEGMENT
 * (06_MAP_CONTRACT.md D3c), not only over the 'auto' rule's browser gap. Lee, 2026-10-20 02:24, on Madrid:
 * trains "apparently achieve super sonic speeds". MEASURED that night on the
 * live card (Commuter Rail 20_Research/SHAPE_PATHS_20261020.md section 6):
 * Renfe's positions stand 1-2 minutes and then catch up 1-10 km
 * (segment_duration_s p50 121 s, max 401 s); 'auto' slid that in at most
 * 30 s - 4 km drawn at 480 km/h for a train that averaged 120 - and PLACED
 * the first move after the page opened, kilometres in one frame (3 of the 4
 * jumps pinned to an entity, each with previous_*, a 42 s segment and a
 * track_path, arriving 3-5 s after its fix).
 *
 * So, with position_transition 'auto', a move of an entity on map_layer
 * "rail" whose previous_* is within SEGMENT_FROM_M of where the marker was
 * last sent, and which slides along a track route (track_path, D3c-v), lasts
 * segment_duration_s (at most SEGMENT_SLIDE_MAX_S) or the 'auto' time,
 * whichever is longer: the train is drawn at the speed it averaged between
 * its two fixes, and never faster than before. Anything else keeps the 'auto'
 * rule. CORRECTED the same night by the A/B replay (Madrid's recorded states
 * through both built cards, bin\ltmc280_look\index_es_ab.html): the first
 * build slid for what was LEFT of the segment since observed_at, and for
 * every move. A fix delivered nearly as late as its segment was long (a 22 s
 * segment, 21 s late) then slid 3.5 km in about a second, and a move with no
 * track route slid straight across country for minutes (a 321 s segment, 2.5
 * km off the line). Rail only:
 * Ships' segments are p50 240 s, p90 720 s, max 1,441 s on the same night,
 * and a vessel drawn up to 24 minutes behind its fix is that integration's
 * call; Aircraft's are about 14 s, where the two rules agree.
 */
export const SEGMENT_FROM_M = 50;
export const SEGMENT_SLIDE_MAX_S = 600;

/**
 * Initial great-circle bearing from `a` to `b`, degrees clockwise from north,
 * 0 <= result < 360. Across the antimeridian as well: only differences of
 * longitude enter, through sin and cos.
 * @param {{lat: number, lng: number}} a
 * @param {{lat: number, lng: number}} b
 * @returns {number}
 */
export function initialBearing(a, b) {
  const rad = Math.PI / 180;
  const p1 = a.lat * rad, p2 = b.lat * rad, dl = (b.lng - a.lng) * rad;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) / rad) % 360 + 360) % 360;
}

/**
 * Where a marker seen for the FIRST time should start, so that a card opened
 * mid-segment shows the object where a card open all along would have it,
 * instead of holding it still until the integration's next update.
 *
 * The entity publishes the segment it has just completed
 * (06_MAP_CONTRACT.md D3c): `previous_latitude`/`previous_longitude`, the
 * newest fix (its position) observed at `observed_at`, and
 * `segment_duration_s` between them. A card open all along started sliding
 * previous -> current when that fix arrived and finishes one segment later.
 * So, with f = (now - observed_at) / segment_duration_s clamped to 0..1:
 * start at previous + f * (current - previous), slide the remaining
 * (1 - f) * segment_duration_s. f >= 1 means that slide is already over:
 * no catch-up, the marker is placed at current.
 *
 * CLOCKS. `now` is the BROWSER's wall clock and `observed_at` was stamped by
 * the SERVER, or by the source behind it; the two can disagree by seconds or
 * more. The clamp absorbs it: a browser behind the server gives a negative
 * elapsed time and f = 0, a slide over the whole segment; a browser ahead
 * gives a larger f, a shorter slide, or none. Neither draws the object
 * anywhere off the segment between its two observed fixes.
 *
 * Returns null - place the marker at current and do not move it, which is
 * what the contract requires when previous_* is absent - when any of
 * previous_latitude, previous_longitude, segment_duration_s is missing, not
 * a number or not finite; when either coordinate is out of range; when
 * segment_duration_s is not positive; when observed_at is missing or does not
 * parse; or when f >= 1. previous_observed_at is NOT read: segment_duration_s
 * is the interval, and the formula needs nothing else.
 * @param {{[key: string]: unknown}} attributes the entity's attributes
 * @param {number} nowMs browser wall clock, ms since the epoch
 * @returns {{previous: {lat: number, lng: number}, fraction: number,
 *   elapsedSeconds: number, remainingSeconds: number}|null}
 */
export function catchUpFromPrevious(attributes, nowMs) {
  const a = attributes ?? {};
  const lat = a.previous_latitude, lng = a.previous_longitude;
  const seg = a.segment_duration_s;
  if (!isFiniteNumber(lat) || !isFiniteNumber(lng) || !isFiniteNumber(seg)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || seg <= 0) return null;
  if (typeof a.observed_at !== "string" || !isFiniteNumber(nowMs)) return null;
  const observedMs = Date.parse(a.observed_at);
  if (!Number.isFinite(observedMs)) return null;
  const fraction = Math.min(1, Math.max(0, (nowMs - observedMs) / 1000 / seg));
  if (fraction >= 1) return null;
  return {
    previous: { lat, lng },
    fraction,
    elapsedSeconds: fraction * seg,
    remainingSeconds: (1 - fraction) * seg,
  };
}

export default class Entity {
  /** @type {EntityConfig} */
  config;
  /** 
   * @private 
   * @type {Marker} 
   */
  marker;
  /** 
   * @private 
   * @type {object} 
   */
  hass;
  /** 
   * @private 
   * @type {Map}
   */
  map;
  /**
   * @private 
   * @type {string} 
   */
  _currentTitle;
  /**
   * The picture the marker element was last given, so update() can tell
   * when the entity starts serving a different one.
   * @private
   * @type {string|null}
   */
  _currentPicture;
  /**
   * The continuous angle last computed by rotationDegrees().
   * @private
   * @type {number|undefined}
   */
  _rotation;
  /**
   * The bearing of the slide in progress (0..360), or null: no slide, or a
   * drawn segment under TRAVEL_BEARING_MIN_M. Set by _slide(), cleared when
   * the slide ends or is settled. rotationDegrees() decides whether to use it.
   * @private
   * @type {number|null}
   */
  _travel = null;
  /**
   * The angle the marker element was last given.
   * @private
   * @type {number|null}
   */
  _currentRotation;
  /**
   * The picture's turn in progress on screen (card SSOT section 53): the
   * linear CSS transition from `from` to `to`, started at `at`
   * (performance.now()), lasting `ms`. Null before the first angle is
   * written and after the angle is cleared.
   * @private
   * @type {{from: number, to: number, at: number, ms: number}|null}
   */
  _turn = null;
  /**
   * The continuous angle last computed by arrowDegrees().
   * @private
   * @type {number|undefined}
   */
  _arrow;
  /**
   * The arrow angle and label colour the marker element was last given.
   * @private
   * @type {number|null|undefined}
   */
  _currentArrow;
  /**
   * @private
   * @type {string|null|undefined}
   */
  _currentLabelColor;
  /**
   * The styling (markerStyling) the marker element was last given.
   * @private
   * @type {{[attr: string]: string}|undefined}
   */
  _currentStyling;
  /**
   * The fill the marker element was last given.
   * @private
   * @type {string|undefined}
   */
  _currentColor;
  /** 
   * @private
   * @type {boolean} 
   */
  darkMode;
  /**
   * @private
   * @type {Circle}
   */
  circle;
  /**
   * The uncertainty ring (D3 `position_confidence_m`, util/ConfidenceRing.js).
   * @private
   * @type {ConfidenceRing}
   */
  _ring = new ConfidenceRing();
  /**
   * The trail, the destination line and the fade (D4k `marker_trail`, `marker_destination`, `marker_fade`;
   * util/MarkerLines.js).
   * @private
   * @type {MarkerLines}
   */
  _lines = new MarkerLines();
  /**
   * The threat look (util/Threat.js) the marker element was last given.
   * @private
   * @type {object|undefined}
   */
  _currentThreat;
  /**
   * @private
   * @type {GeoJson}
   */
  geoJson;
  /**
   * @private
   * @type {EntityHistoryManager}
   */
  historyManager;
  /** 
   * @private 
   * @type {TimelineEntry} 
   */
  currentTimelineEntry;
  /**
   * @private
   * @type {LatLng}
   */
  _currentLatLng;
  /**
   * @private
   * @type {LatLng}
   */
  _lastSetLatLng;
  /**
   * The animation frame of a marker slide in progress.
   * @private
   * @type {number|null}
   */
  _transitionFrame = null;
  /**
   * The slide in progress, for a fix that arrives before it ends: its points,
   * the metres along them, when it started and how long it lasts (ms).
   * @private
   * @type {{pts: Array<{lat: number, lng: number}>, cum: number[], total: number, started: number, duration: number}|null}
   */
  _sliding = null;
  /**
   * When this entity's position last changed, for position_transition 'auto'.
   * @private
   * @type {number|undefined}
   */
  _lastMoveAt;
  /**
   * Set by remove(). A removed entity never draws again.
   * @type {boolean}
   */
  removed = false;

  constructor(config, hass, map, historyService, dateRangeManager, linkedEntityService, darkMode) {
    this.config = config;
    this.hass = hass;
    this.map = map;
    this.darkMode = darkMode;

    if (this.display == "state" || this.display == "attribute") {
      this._currentTitle = this.title;
    }
    this.circle = new Circle(this.config.circleConfig, this);
    this.geoJson = new GeoJson(this.config.geoJsonConfig, this);
    this.historyManager = new EntityHistoryManager(this, historyService, dateRangeManager, linkedEntityService);
  }

  get id() {
    return this.config.id;
  }

  get display() {
    return this.config.display;
  }



  /** @returns {object} */
  get state() {
    const stateObj = this.hass.states[this.id];
    // An entity Home Assistant has just removed is still in the card's list
    // until auto-entities catches up; formatEntityState() reads .attributes
    // off what it is given and throws on undefined.
    if (!stateObj) return this.currentTimelineEntry?.state.s ?? "";
    return this.hass.formatEntityState(stateObj, this.currentTimelineEntry?.state.s) ?? this.hass.formatEntityState(stateObj);
  }

  /** @returns {{[key: string]: object}} */
  get attributes() {
    return this.currentTimelineEntry?.state.a ?? this.hass.states[this.id]?.attributes ?? {};
  }

  /** 
   * @private 
   * @returns {string}
   */
  get picture() {
    // If no configured picture, fallback to entity picture
    let picture = this.config.picture ?? this.attributes.entity_picture;
    // Skip if neither found and return null
    return picture ? this.hass.hassUrl(picture) : null;
  }

  /**
   * The picture the marker should show: none for display modes that draw an
   * icon or a text label instead.
   * @private
   * @returns {string|null}
   */
  get markerPicture() {
    if (this.display == "icon") {
      return null;
    }
    if (this.display == "state" || this.display == "attribute") {
      return this.barePicture;
    }
    return this.picture;
  }

  /**
   * The picture drawn BARE (06_MAP_CONTRACT.md D4a-picture; Lee 2026-10-15,
   * VR's night-train figures and the mokki): under `display: state` or
   * `attribute`, the entity's OWN `entity_picture`, with no disc and no ring
   * behind it, not clipped, its label as a heading tag and its delay beside
   * it. A dashboard `picture:` stays ignored in those modes, as before, and
   * an entity sending no picture keeps its label marker.
   * @returns {string|null}
   */
  get barePicture() {
    if (this.display != "state" && this.display != "attribute") return null;
    const own = this.attributes.entity_picture;
    return typeof own === "string" && own.trim() !== "" ? this.hass.hassUrl(own.trim()) : null;
  }

  /**
   * The altitude the ground shadow is cast from (06_MAP_CONTRACT.md
   * D4a-shadow), in metres rounded to 50 so a few metres of climb do not
   * rewrite the marker every update: the entity's `altitude_m` when the
   * marker draws a picture, else empty and no shadow. Only an emitter of
   * flying things sends `altitude_m` (Live Track Aircraft today).
   * @returns {string}
   */
  get groundShadowAltitude() {
    if (!this.markerPicture) return "";
    const raw = this.attributes.altitude_m;
    if (raw == null || typeof raw === "boolean" || String(raw).trim() === "") return "";
    const a = Number(raw);
    if (!Number.isFinite(a)) return "";
    return String(Math.round(Math.max(0, a) / 50) * 50);
  }

  /**
   * The marker's fill: the dashboard's `color` if one is configured, else
   * the entity's `marker_color` attribute if it is valid
   * (05_SHARED_LESSONS.md D4a), else the neutral fallback.
   *
   * Read per update, not at config time: an integration may start sending a
   * colour after the marker exists (a vessel's type arriving, say).
   * @returns {string}
   */
  get markerColor() {
    return this.config.configuredColor
      ?? parseMarkerColor(this.attributes.marker_color)
      ?? this.config.color;
  }

  /**
   * The label's text colour, or null for the default (white on a fill).
   *
   * The dashboard's `label_color` wins, as `color` wins for the fill. The
   * entity's `marker_label_color` (06_MAP_CONTRACT.md D4a rule 6, amended
   * 2026-09-20) is used only when the FILL is the entity's own too: an
   * emitter picks its label colour against its own fill, so under a
   * dashboard `color:` it could be unreadable - #7F281F on a dashboard's
   * dark red, say. A dashboard that overrides the fill and wants a coloured
   * label sets `label_color` as well.
   * @returns {string|null}
   */
  get markerLabelColor() {
    if (this.config.configuredLabelColor) return this.config.configuredLabelColor;
    return this._emitterColor("marker_label_color");
  }

  /**
   * A colour the EMITTER chose for its marker's appearance, from attribute
   * `key`, or null. Same form as marker_color (06_MAP_CONTRACT.md D4a rule
   * 2). Ignored under a dashboard `color:`: an emitter picks these as a set
   * against its own fill, and a set half-applied to someone else's fill is
   * a guess. Each integration styles its markers by emitting these; the card
   * holds no per-integration styling (Lee, 2026-09-20).
   * @private
   * @param {string} key attribute name
   * @returns {string|null}
   */
  _emitterColor(key) {
    if (this.config.configuredColor) return null;
    return parseMarkerColor(this.attributes[key]);
  }

  /**
   * `marker_label_outline_color`: a colour as _emitterColor, or "none" for
   * no outline on the label at all (06_MAP_CONTRACT.md D4a; Lee 2026-10-10
   * 00:46: "Drop number outlines on Surfliner, Caltrans").
   * @private
   * @returns {string|null}
   */
  _labelOutlineColor() {
    if (this.config.configuredColor) return null;
    const v = this.attributes.marker_label_outline_color;
    if (typeof v === "string" && v.trim().toLowerCase() === "none") return "none";
    return parseMarkerColor(v);
  }

  /**
   * The marker's emitter-chosen styling beyond fill and label colour, as the
   * marker element's attribute names -> values ("" = the card's default):
   * label-outline (`marker_label_outline_color`, default dark), arrow-color
   * (`marker_arrow_color`, default the fill), arrow-outline
   * (`marker_arrow_outline_color`, default dark), ring-color
   * (`marker_ring_color`, default the fill - the ring is there today, in the
   * fill's own colour, and so unseen) and ring-width (`marker_ring_width`,
   * CSS px, fractions allowed, default 1). The width belongs to the same set, so it too is
   * ignored under a dashboard `color:`. So is shape (`marker_shape`, "star" or
   * the disc): a star is drawn in the emitter's colours, which a dashboard
   * fill has replaced. Likewise the maple leaf's colours, symbol-color
   * (`marker_symbol_color`) and symbol-outline (`marker_symbol_outline_color`),
   * and label-placement (`marker_label_placement`, "heading" or inside): the
   * heading tag is drawn in the emitter's band colour. And symbol
   * (`marker_symbol`, "star" or the label): the star is drawn in the
   * emitter's symbol colours.
   * @returns {{[attr: string]: string}}
   */
  get markerStyling() {
    const width = this.config.configuredColor ? null : parseRingWidth(this.attributes.marker_ring_width);
    const innerWidth = this.config.configuredColor ? null : parseRingWidth(this.attributes.marker_inner_ring_width);
    const shape = this.config.configuredColor ? null : parseMarkerShape(this.attributes.marker_shape);
    const placement = this.config.configuredColor ? null : parseLabelPlacement(this.attributes.marker_label_placement);
    const symbol = this.config.configuredColor ? null : parseMarkerSymbol(this.attributes.marker_symbol);
    const alt = this.config.configuredColor ? null : parseMarkerAlternate(this.attributes.marker_alternate);
    return {
      "shape": shape ?? "",
      "symbol": symbol ?? "",
      // The second look and its seconds, URI-encoded JSON so it sits in a
      // double-quoted attribute and the in-place regex update (no quotes in it).
      "alternate": alt ? encodeURIComponent(JSON.stringify({ ...alt, s: parseAlternateSeconds(this.attributes.marker_alternate_s) })) : "",
      "label-placement": placement ?? "",
      "symbol-color": this._emitterColor("marker_symbol_color") ?? "",
      "symbol-outline": this._emitterColor("marker_symbol_outline_color") ?? "",
      "label-outline": this._labelOutlineColor() ?? "",
      "arrow-color": this._emitterColor("marker_arrow_color") ?? "",
      "arrow-outline": this._emitterColor("marker_arrow_outline_color") ?? "",
      "ring-color": this._emitterColor("marker_ring_color") ?? "",
      "ring-width": width == null ? "" : String(width),
      // D4a-inner-ring (the Enterprise, Lee 2026-11-09): a thin ring just inside the ring, the same width rule.
      "inner-ring-color": this._emitterColor("marker_inner_ring_color") ?? "",
      "inner-ring-width": innerWidth == null ? "" : String(innerWidth),
    };
  }

  /**
   * The delay badge and the stall pulse, as the marker element's attribute
   * names -> values (06_MAP_CONTRACT.md D4c, backlog 275; util/Lateness.js).
   * Data, not styling: unlike markerStyling it is NOT dropped under a
   * dashboard `color:`, since a train is just as late in someone else's fill.
   * @returns {{"delay-badge": string, "delay-level": string, "pulse": string}}
   */
  get markerLateness() {
    return lateness(this.attributes);
  }

  /**
   * The angle an ARROW on the marker's edge points along, or null for no
   * arrow (backlog 238). Continuous for the same reason as
   * rotationDegrees(), with its own running angle.
   *
   * No value means no arrow (D0). Holding a bearing while the object is at
   * rest is the EMITTER's job (06_MAP_CONTRACT.md D4, `icon_rotation_basis:
   * held`), so the card draws exactly what the attribute says.
   * @returns {number|null}
   */
  /**
   * The marker's stacking offset (06_MAP_CONTRACT.md D10): a dashboard
   * `z_index_offset` wins; else the offset of the entity's `map_layer`;
   * else 0. Read from the attributes on every update, so it follows the
   * entity rather than being fixed when the marker was built.
   * @returns {number}
   */
  get zIndexOffset() {
    return this.config.zIndexOffset ?? layerOffset(this.attributes?.map_layer);
  }

  arrowDegrees() {
    // The dashboard's arrow_attribute; a threat's course_deg without one (util/Threat.js).
    const attr = arrowAttributeFor(this.config.arrowAttribute, this.attributes);
    if (!attr) return null;
    const reported = Entity._angleOf(this.attributes[attr]);
    if (reported === null) return null;
    // TURN ORDER for the arrow too (Lee 2026-10-09 17:44: "the headings are
    // changed to the heading they will have when they are done
    // transitioning"): while the marker slides the arrow points along the
    // leg it is drawn moving on; on arrival, the emitter's angle.
    const raw = this._travel !== null ? this._travel : reported;
    this._arrow = Entity._continue(this._arrow, raw);
    return this._arrow;
  }

  /**
   * A finite angle from a number or a numeric string, else null.
   * @private
   * @param {unknown} value
   * @returns {number|null}
   */
  static _angleOf(value) {
    if (typeof value !== "number" && !(typeof value === "string" && value.trim() !== "")) {
      return null;
    }
    const raw = Number(value);
    return Number.isFinite(raw) ? raw : null;
  }

  /**
   * The next angle in a continuous sequence: the first normalised to 0..360,
   * each later one the previous plus the shortest turn to `raw`.
   * @private
   * @param {number|undefined} previous
   * @param {number} raw
   * @returns {number}
   */
  static _continue(previous, raw) {
    if (previous === undefined) return ((raw % 360) + 360) % 360;
    return previous + ((((raw - previous) % 360) + 540) % 360) - 180;
  }

  /**
   * The angle to turn the marker's picture by, in degrees, or null when
   * rotation is not configured or the attribute holds no usable number.
   *
   * KEPT CONTINUOUS ON PURPOSE. A CSS transition interpolates the number it
   * is given, so a bearing crossing north - 350 to 10 - written as 10 would
   * turn the marker 340 degrees backwards. Each call adds the shortest delta
   * to the last angle instead, giving 370. A missing value returns null but
   * keeps the last angle, so the turn stays short when the value returns.
   *
   * TURN ORDER (Ships item 270). While the marker slides, the picture faces
   * the way it is being drawn moving - the bearing of the segment - and on
   * arrival turns to the emitter's angle. Before this a vessel turned to its
   * final heading when the update arrived and then travelled, sideways or
   * backwards when heading and travel disagreed (by more than 45 deg on 14%
   * of the river capture's moving pairs). The travel bearing replaces the
   * emitter's angle only when the picture is being turned at all (the
   * attribute holds a number: a picture the emitter does not rotate is never
   * turned by the card) and travelFacingAllowed() says so.
   * @returns {number|null}
   */
  rotationDegrees() {
    const attr = this.config.rotationAttribute;
    if (!attr) return null;
    const reported = Entity._angleOf(this.attributes[attr]);
    if (reported === null) return null;
    const raw = this._travel !== null && this.travelFacingAllowed ? this._travel : reported;
    // From the angle the picture is AT, not the last number written (section
    // 53): an update writes the reported angle and a slide starting in the
    // same moment writes the travel bearing; a picture still turning toward
    // the first must take the short way from where it is.
    const from = this._turn ? Entity._shownAngle(this._turn, performance.now()) : this._rotation;
    this._rotation = Entity._continue(from, raw);
    return this._rotation;
  }

  /**
   * Where a linear turn is at `now`: `from` before it starts, `to` once done.
   * @private
   * @param {{from: number, to: number, at: number, ms: number}} turn
   * @param {number} now performance.now()
   * @returns {number}
   */
  static _shownAngle(turn, now) {
    if (!(turn.ms > 0)) return turn.to;
    const f = Math.min(1, Math.max(0, (now - turn.at) / turn.ms));
    return turn.from + (turn.to - turn.from) * f;
  }

  /**
   * Record that the element was just given `to`: the turn now runs from
   * the angle on screen to `to` over rotation-transition seconds. A cleared
   * angle (no transform) ends it. `fresh`: a newly built element, which
   * shows `to` at once.
   * @private
   * @param {number|null} to
   * @param {boolean} [fresh]
   */
  _noteTurn(to, fresh = false) {
    if (to === null || to === undefined || to === "") { this._turn = null; return; }
    const now = performance.now();
    const secs = Number(this.config.rotationTransition);
    const ms = !fresh && Number.isFinite(secs) && secs > 0 ? secs * 1000 : 0;
    const from = this._turn && !fresh ? Entity._shownAngle(this._turn, now) : to;
    this._turn = { from, to, at: now, ms };
  }

  /**
   * May the picture face the direction of travel while it slides? Not when
   * the emitter says:
   *
   * - `icon_counter_rotated: true` - the picture carries something drawn
   *   upright FOR the published angle (Live Track Ships' medical and SAR
   *   symbols, the sailboat's rig: `icons.UPRIGHT`, the `s=` in the picture
   *   URL). Turned to any other angle it tips. Only a JSON true counts, the
   *   same strictness as position_jump.
   *
   * `icon_rotation_basis: "held"` no longer stops it (Lee, 2026-09-29): a boat
   * reports held while it eases into or out of its slip, and a move of 30 m or
   * more is that, not jitter (river capture: 148 held or sub-1 km/h moves of
   * 30 m or more, 85 of them 100-965 m). Under 30 m the floor in
   * _segmentBearing already keeps mooring jitter from turning the picture.
   * @returns {boolean}
   */
  get travelFacingAllowed() {
    const a = this.attributes ?? {};
    return a.icon_counter_rotated !== true;
  }

  /**
   * The bearing a slide from `from` to `to` faces, or null when the segment
   * is shorter than TRAVEL_BEARING_MIN_M.
   * @private
   * @param {{lat: number, lng: number}} from
   * @param {{lat: number, lng: number}} to
   * @returns {number|null}
   */
  _segmentBearing(from, to) {
    if (!from || !to) return null;
    const d = this.map?.distance?.(from, to);
    if (!Number.isFinite(d) || d < TRAVEL_BEARING_MIN_M) return null;
    return initialBearing(from, to);
  }

  /** @returns {LatLng} */
  get latLng() {
    if (this.config.fixedX && this.config.fixedY) {
      return new LatLng(this.config.fixedX, this.config.fixedY);
    }

    if (this._currentLatLng) {
      return this._currentLatLng;
    }

    // Do we have Lng/Lat directly?
    if (this.attributes.latitude && this.attributes.longitude) {
      return new LatLng(this.attributes.latitude, this.attributes.longitude);
    }

    // Get Lat/Lng of entity. Some entities such as "person" define device_trackers allowing
    // multiple lat/lng sources to be used. This method will call down through these looking for a
    // lat/lng value if none is defined on the parent entity.
    // If any, see if we can get a lng/lat from one instead
    let subTrackerIds = this.attributes.device_trackers ?? []
    for (let t = 0; t < subTrackerIds.length; t++) {
      const entity = this.hass.states[subTrackerIds[t]];
      if (entity?.attributes?.latitude && entity.attributes.longitude) {
        return new LatLng(entity.attributes.latitude, entity.attributes.longitude);
      }
    }

    if (this._lastSetLatLng) {
      return this._lastSetLatLng;
    }

    if (this.config.fallbackX && this.config.fallbackY) {
      return new LatLng(this.config.fallbackX, this.config.fallbackY);
    }

    warnNoPositionOnce(this.id);
    return null;
  }

  setup(clusterGroup = null) {
    // Only add marker if GeoJSON is not configured to hide it and we have a
    // position. Missing/unknown coords used to throw here and abort the rest
    // of the card (#91, #173).
    if (!this.config.geoJsonConfig?.hideMarker && this.latLng) {
      const catchUp = this._catchUpPlan();
      // Built already facing the catch-up's travel, rather than built at the
      // emitter's angle and turned the moment its slide starts.
      if (catchUp) this._travel = this._catchUpBearing(catchUp);
      this.marker = this.createMapMarker(catchUp?.start);

      // Bind distance tooltip if configured
      if (this.config.distanceEntity) {
        this.marker.bindTooltip('', {
          permanent: true,
          direction: 'top',
          offset: [0, -this.config.size / 2 - 5],
          className: 'distance-tooltip'
        });
        this.updateDistanceTooltip(this.hass);
      }

      if (clusterGroup) {
        Logger.debug("[Entity] Adding marker for " + this.id + " to cluster group");
        clusterGroup.addLayer(this.marker);
      } else {
        Logger.debug("[Entity] Adding marker for " + this.id + " directly to map");
        this.marker.addTo(this.map);
      }
      // Initialize last set position to prevent immediate update
      this._lastSetLatLng = this.latLng;
      // Known before the catch-up starts, so its slide takes the cluster path.
      this._clusterGroup = clusterGroup;
      // Added to the map or cluster group first, so the slide moves a marker
      // that is already there.
      if (catchUp) this._startCatchUp(catchUp);
    }
    this.historyManager.setup();
    this.circle.setup();
    this._syncRing();
    this._syncLines();
    this.geoJson.setup();
  }

  /** @param {TimelineEntry} entry */
  react(entry) {
    if (entry.entityId == this.id) {
      this.currentTimelineEntry = entry;
    }
    this._currentLatLng = new LatLng(entry.latitude, entry.longitude);
  }

  /**
   * The entity's name as a marker shows it. Home Assistant puts the device's name in front of it ("Air Warfare Crimean
   * Bridge road"); the marker leaves that off, as the layer list does (util/LayerLabel.js).
   * @returns {string} the name, or the entity id without one
   */
  get friendlyName() {
    if (typeof this.attributes.friendly_name !== "string") return this.attributes.friendly_name ?? this.id;
    return layerLabel(this.hass, this.id, null).name;
  }

  /** @returns {string} */
  get title() {
    // Use custom label if provided
    if (this.config.label) {
      return this.config.label;
    }
    if (this.display == "state") {
      return this.state;
    }
    if (this.display == "attribute") {
      const stateObj = this.hass.states[this.id];
      // Same guard as `state`: formatEntityAttributeValue() reads
      // .attributes and throws on a removed entity.
      if (!stateObj) return "";
      return this.hass.formatEntityAttributeValue(stateObj, this.config.attribute);
    }
    const title = this.friendlyName;
    if (title.length < 5) {
      return title;
    }
    const regex = /[ _/-]/;
    return title
      .split(regex)
      .map((part) => part[0])
      .join("")
      .substr(0, 3)
      .toUpperCase();
  }

  /** @returns {string} */
  get tooltip() {
    return this.friendlyName ?? "";
  }

  /**
   * The hover box as HTML (util/HoverLabel.js): callsign or line name, else
   * the tooltip text, and under it the route or next station with its ETA.
   * Both lines are escaped; a Leaflet tooltip renders its content as HTML.
   * @param {number} nowMs epoch milliseconds
   * @returns {string}
   */
  tooltipHtml(nowMs = Date.now()) {
    this._askPhoto();
    return hoverHtml(this._photoAttrs(), this.tooltip, nowMs);
  }

  /**
   * D4i (backlog 361): the attributes with a looked-up photo in `marker_photo`, when the entity carries none of
   * its own and the lookup has answered with one. Otherwise the attributes as they are.
   * @returns {object}
   */
  _photoAttrs() {
    const a = this.attributes;
    if (!a || photoOf(a.marker_photo)) return a;
    const path = lookupOf(a.marker_photo_lookup);
    const photo = path ? lookedUp(path) : undefined;
    return photo ? { ...a, marker_photo: photo } : a;
  }

  /**
   * D4i: the hover box opened; ask for the photo once (PhotoLookup keeps the answer for the page). When it
   * arrives, the open hover box is redrawn with it and the click popup is bound if it was not.
   * @private
   */
  _askPhoto() {
    const a = this.attributes;
    if (!a || photoOf(a.marker_photo)) return;
    const path = lookupOf(a.marker_photo_lookup);
    if (!path) return;
    const asked = askPhoto(this.hass, path);
    if (!asked) return;
    asked.then((ok) => {
      if (!ok || this.removed) return;
      this.refreshTooltip();
      this.refreshMarkerPopup();
      // An aircraft's box that is open already gets its photo (D4l); its buttons are answered on the popup itself.
      if (this._hasAircraftBox() && this.marker?.isPopupOpen?.()) this.marker.getPopup?.()?.update();
    });
  }

  /** Redraw the hover label if it is open: new attributes, or the clock. */
  refreshTooltip() {
    const marker = this.marker;
    if (marker?.isTooltipOpen?.()) marker.getTooltip()?.update();
  }

  /**
   * Redraw the open hover label every HOVER_REFRESH_MS.
   * @private
   * @param {object} marker the marker whose label opened
   */
  _startTooltipClock(marker) {
    this._stopTooltipClock();
    this._tooltipClock = setInterval(() => {
      // The marker may have been replaced or removed without a close event
      // reaching us; a clock for a marker no longer ours stops itself.
      if (this.marker !== marker || !marker.isTooltipOpen()) {
        this._stopTooltipClock();
        return;
      }
      marker.getTooltip()?.update();
    }, HOVER_REFRESH_MS);
  }

  /** @private */
  _stopTooltipClock() {
    if (this._tooltipClock) {
      clearInterval(this._tooltipClock);
      this._tooltipClock = null;
    }
  }

  get icon() {
    return this.config.icon ?? this.attributes.icon;
  }

  /**
   * Format distance value for display
   * @param {number} meters - Distance in meters
   * @param {string} unit - Unit preference (km, mi, or auto)
   * @returns {string} Formatted distance string
   */
  formatDistance(meters, unit) {
    if (!meters || isNaN(meters)) return '';
    const m = parseFloat(meters);
    
    if (unit === 'mi') {
      const miles = m / 1609.344;
      return miles < 0.1 ? Math.round(m * 3.28084) + ' ft' : miles.toFixed(1) + ' mi';
    }
    
    // Default to km/m (metric)
    if (unit === 'km' || unit === 'auto') {
      return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';
    }
    
    // Fallback
    if (m >= 1000) return (m / 1000).toFixed(1) + ' km';
    return Math.round(m) + ' m';
  }

  /**
   * Update the distance tooltip content from linked entity
   * @param {object} hass - Home Assistant object
   */
  updateDistanceTooltip(hass) {
    if (!this.config.distanceEntity || !this.marker) return;
    
    const entity = hass?.states?.[this.config.distanceEntity];
    if (entity && entity.state) {
      const distance = this.formatDistance(entity.state, this.config.distanceUnit);
      if (distance) {
        this.marker.setTooltipContent(escapeHtml(distance));
      }
    }
  }

  /**
   * Take everything this entity put on the map off it again: marker, circle,
   * GeoJSON, history trail and history stream.
   * @param {object|null} clusterGroup the cluster group markers currently live in
   * @param {{unsubscribeHistory: boolean}} options unsubscribeHistory: false
   *   when another marker of the same entity still uses the history stream
   */
  remove(clusterGroup = null, { unsubscribeHistory = true } = {}) {
    this._settleSlide();
    this._stopTooltipClock();
    this.removed = true;
    if (this._onZoomEnd) {
      this.map.off("zoomend", this._onZoomEnd);
      this._onZoomEnd = null;
    }
    if (this.marker) {
      if (clusterGroup?.hasLayer?.(this.marker)) {
        clusterGroup.removeLayer(this.marker);
      }
      this.marker.remove();
      this.marker = null;
    }
    this.circle.remove();
    this._ring.remove();
    this._lines.remove();
    this.geoJson.remove();
    this.historyManager.remove({ unsubscribe: unsubscribeHistory });
    this._removeTrack();
  }

  /**
   * Take the marker off the map, keeping the entity usable.
   *
   * For an entity the page still holds but Home Assistant no longer has
   * (HaStaleStateService). Unlike remove(), nothing is torn down for good:
   * if the entity returns, the next update() finds no marker and builds one
   * through the same first-sight path as an entity recovering from
   * unavailable, catch-up included. The last position is forgotten so a
   * returning entity is placed, not slid from where it vanished.
   * @param {object|null} clusterGroup the cluster group markers currently live in
   */
  hide(clusterGroup = null) {
    this._removeTrack();
    this._lines.remove();
    if (!this.marker) return;
    this._settleSlide();
    this._stopTooltipClock();
    if (clusterGroup?.hasLayer?.(this.marker)) {
      clusterGroup.removeLayer(this.marker);
    }
    this.marker.remove();
    this.marker = null;
    this._lastSetLatLng = null;
    this._lastMoveAt = undefined;
  }

  async update(clusterGroup = null) {
    if (this.removed) return;
    // Entity recovered a position after being unknown/unavailable.
    //
    // This is first sight too, and gets the same catch-up as setup(): the
    // viewer has seen no marker for this entity, exactly as when setup()
    // makes one. Which of the two paths an entity takes depends on the
    // DASHBOARD, not on the object - a map that lists unavailable entities
    // meets a recovery here; one that excludes them (railair-map, backlog
    // 234) meets the same recovery as a new entity in setup(). Treating the
    // two differently would make motion depend on a filter. The recreate
    // paths below and in _recreateMarker() are NOT first sight - they
    // replace a marker the viewer is already watching - and get no catch-up.
    if (!this.marker && !this.config.geoJsonConfig?.hideMarker && this.latLng) {
      const catchUp = this._catchUpPlan();
      if (catchUp) this._travel = this._catchUpBearing(catchUp);
      this.marker = this.createMapMarker(catchUp?.start);
      if (clusterGroup) {
        clusterGroup.addLayer(this.marker);
      } else {
        this.marker.addTo(this.map);
      }
      this._clusterGroup = clusterGroup;
      this._lastSetLatLng = this.latLng;
      if (catchUp) this._startCatchUp(catchUp);
    }

    // Only update marker if it exists (not hidden by GeoJSON config)
    if (this.marker) {
      // Recreate the marker when the display title changes (state/attribute modes).
      const titleChanged = (this.display == "state" || this.display == "attribute") && this.title != this._currentTitle;
      if (titleChanged) {
        Logger.debug("[Entity] recreating marker for " + this.id + " (title change)");
        // When recreating marker, we need to track if it was in a cluster
        const wasInCluster = clusterGroup && clusterGroup.hasLayer(this.marker);
        this._settleSlide();
        this.marker.remove();
        this.marker = this.createMapMarker();
        if (wasInCluster) {
          clusterGroup.addLayer(this.marker);
        } else if (clusterGroup) {
          clusterGroup.addLayer(this.marker);
        } else {
          this.marker.addTo(this.map);
        }
        this._currentTitle = this.title;
      }

      this.refreshMarkerPopup();
      this._refreshAircraftBox();
      this.refreshMarkerPicture();
      this.refreshMarkerRotation();
      this.refreshMarkerColor();
      this.refreshMarkerLabelColor();
      this.refreshMarkerArrow();
      this.refreshMarkerStyling();
      this.refreshMarkerLateness();
      this.refreshMarkerGroundShadow();
      this.refreshMarkerThreat();
      this.refreshMarkerZIndex();
      this.refreshTooltip();
      this.updateMarkerPosition();
    }

    this.historyManager.update();
    this.circle.update();
    this._syncRing();
    this._syncLines();
    this.geoJson.update();
    this._growTrack();
  }

  /**
   * D4h (backlog 348): show or hide this marker's track. Fetched once, on the viewer's click, with their own
   * sign-in; drawn as one line from the oldest real fix to the marker's position.
   * @returns {Promise<boolean>} whether a track is now shown
   */
  async toggleTrack() {
    if (this._track) {
      this._removeTrack();
      return false;
    }
    const path = trackOf(this.attributes?.marker_track);
    if (!path || this._trackLoading || typeof this.hass?.callApi !== "function") return false;
    this._trackLoading = true;
    try {
      const answer = await this.hass.callApi("GET", apiPath(path));
      if (this.removed || this._track) return Boolean(this._track);
      const latlngs = trackPoints(answer);
      appendPosition(latlngs, this.attributes?.latitude, this.attributes?.longitude);
      const line = new Polyline(latlngs, {
        color: trackColor(this.attributes), weight: TRACK_WEIGHT, opacity: TRACK_OPACITY,
        interactive: false, lineJoin: "round", lineCap: "round",
      }).addTo(this.map);
      this._track = { path, latlngs, line };
      return true;
    } catch (err) {
      Logger.warn(`[LiveTrackMapCard] track for ${this.id} not fetched: ${err?.message ?? err}`);
      return false;
    } finally {
      this._trackLoading = false;
    }
  }

  /** Take the track off the map. */
  _removeTrack() {
    if (!this._track) return;
    this.map.removeLayer(this._track.line);
    this._track = null;
  }

  /**
   * A shown track follows the marker: each new published position (a real fix) is added to its end. A marker
   * that stops publishing a track, or publishes another, loses the one drawn.
   */
  _growTrack() {
    if (!this._track) return;
    if (trackOf(this.attributes?.marker_track) !== this._track.path) {
      this._removeTrack();
      return;
    }
    if (appendPosition(this._track.latlngs, this.attributes?.latitude, this.attributes?.longitude)) {
      this._track.line.setLatLngs(this._track.latlngs);
    }
  }

  /**
   * Give an existing marker the entity's current picture.
   *
   * The picture is baked into the marker element when the marker is built,
   * and the recreate conditions in update() never fire for a picture marker,
   * so without this an entity serving a changing image (a rotated icon, say)
   * keeps the image it had when its marker was made.
   *
   * The marker is deliberately NOT recreated: that would cancel any position
   * transition in flight. `picture` is a reactive property on the marker
   * element, so setting the attribute re-renders it in place.
   */
  refreshMarkerPicture() {
    if (!this.marker) return;
    const wanted = this.markerPicture;
    if (wanted == this._currentPicture) return;

    this._setMarkerAttribute("picture", wanted ?? "");
    this._setMarkerAttribute("bare-picture", this.barePicture ? "true" : "");
    this._currentPicture = wanted;
  }

  /**
   * Give an existing marker the entity's current angle. Same reasoning as
   * refreshMarkerPicture(): in place, never a rebuild. `rotation` is a
   * reactive property on the marker element and its CSS transition does the
   * turning.
   */
  refreshMarkerRotation() {
    if (!this.marker) return;
    const wanted = this.rotationDegrees();
    if (wanted == this._currentRotation) return;
    this._setMarkerAttribute("rotation", wanted ?? "");
    this._currentRotation = wanted;
    this._noteTurn(wanted);
  }

  /**
   * Give an existing marker the entity's current fill. In place, never a
   * rebuild, for the same reason as the picture: a rebuild cancels a slide.
   * `color` is a reactive property on the marker element.
   */
  refreshMarkerColor() {
    if (!this.marker) return;
    const wanted = this.markerColor;
    if (wanted == this._currentColor) return;
    this._setMarkerAttribute("color", wanted);
    this._currentColor = wanted;
  }

  /**
   * Give an existing marker the entity's current label colour. In place, as
   * refreshMarkerColor(). An empty attribute means the default.
   */
  refreshMarkerLabelColor() {
    if (!this.marker) return;
    const wanted = this.markerLabelColor;
    if (wanted == this._currentLabelColor) return;
    this._setMarkerAttribute("label-color", wanted ?? "");
    this._currentLabelColor = wanted;
  }

  /**
   * Give an existing marker the entity's current styling (markerStyling).
   * In place, as the fill; only the attributes that changed are written.
   */
  /**
   * Give an existing marker the entity's current stacking offset, in place.
   * Leaflet's setZIndexOffset only re-orders; the marker is not rebuilt, so
   * a slide in flight carries on.
   */
  refreshMarkerZIndex() {
    const offset = this.zIndexOffset;
    if (offset === this._currentZIndex) return;
    this._currentZIndex = offset;
    this.marker?.setZIndexOffset?.(offset);
  }

  refreshMarkerStyling() {
    if (!this.marker) return;
    const wanted = this.markerStyling;
    const had = this._currentStyling ?? {};
    for (const [name, value] of Object.entries(wanted)) {
      if (had[name] !== value) this._setMarkerAttribute(name, value);
    }
    this._currentStyling = wanted;
  }

  /**
   * Give an existing marker the entity's current lateness (markerLateness),
   * re-decided on every update: in place, only what changed, never a rebuild,
   * so a slide in flight carries on.
   */
  refreshMarkerLateness() {
    if (!this.marker) return;
    const wanted = this.markerLateness;
    const had = this._currentLateness ?? {};
    for (const [name, value] of Object.entries(wanted)) {
      if (had[name] !== value) this._setMarkerAttribute(name, value);
    }
    this._currentLateness = wanted;
  }

  /**
   * Give an existing marker the entity's current ground-shadow altitude. In
   * place, never a rebuild, so a slide in flight carries on; the marker's CSS
   * transition eases the shadow to its new place.
   */
  refreshMarkerGroundShadow() {
    if (!this.marker) return;
    const wanted = this.groundShadowAltitude;
    if (wanted === this._currentGroundShadow) return;
    this._setMarkerAttribute("ground-shadow", wanted);
    this._currentGroundShadow = wanted;
  }

  /**
   * A threat's look (06_MAP_CONTRACT.md D4a-state, D2 `course_source`; util/Threat.js): its state, its "?" and its
   * course arrow, as marker attributes.
   * @returns {{state: string, "no-course": string, "picture-arrow": string}}
   */
  get threatLook() {
    return threatLook(this.attributes, Boolean(this.markerPicture));
  }

  /**
   * Give an existing marker the entity's current threat look. In place, never a rebuild; a canvas marker given a
   * state or an arrow goes to the DOM (CanvasMarkerLayer.isPlain).
   */
  refreshMarkerThreat() {
    if (!this.marker) return;
    const wanted = this.threatLook;
    const was = this._currentThreat || {};
    for (const k of Object.keys(wanted)) {
      if (was[k] !== wanted[k]) this._setMarkerAttribute(k, wanted[k]);
    }
    this._currentThreat = wanted;
  }

  /**
   * Draw, move or remove the uncertainty ring (D3 `position_confidence_m`) for the current marker.
   * @private
   */
  _syncRing() {
    try {
      this._ring.sync(this.map, this.marker, ringRadius(this.attributes));
    } catch (e) {
      Logger.error("[Entity] uncertainty ring failed for " + this.id, e);
    }
  }

  /**
   * Draw, move or remove the trail and the destination line, and set the fade (D4k), for the current marker.
   * @private
   */
  _syncLines() {
    try {
      this._lines.sync(this.map, this.marker, this.attributes);
    } catch (e) {
      Logger.error("[Entity] trail or fade failed for " + this.id, e);
    }
  }

  /**
   * Give an existing marker the entity's current arrow angle. In place, as
   * refreshMarkerRotation(); the arrow's CSS transition does the turning.
   */
  refreshMarkerArrow() {
    if (!this.marker) return;
    const wanted = this.arrowDegrees();
    if (wanted == this._currentArrow) return;
    this._setMarkerAttribute("arrow", wanted ?? "");
    this._currentArrow = wanted;
  }
  /**
   * Does a click open the popup: D4e's `marker_info`, D4g's photo or links, or an aircraft's own box (D4l)?
   * @returns {boolean}
   */
  _wantsPopup() {
    return infoOf(this.attributes?.marker_info) !== null || hasExtras(this._photoAttrs()) || this._hasAircraftBox();
  }

  /**
   * An aircraft answers a click with its own box (D4l), unless the dashboard gives it another tap action.
   * @returns {boolean}
   */
  _hasAircraftBox() {
    return isAircraft(this.attributes) && (this.config.tapAction?.action ?? "more-info") === "more-info";
  }

  /**
   * The click popup: an aircraft's own box (D4l) or D4e's text, then D4g's photo, credit and links, and "Details",
   * which opens Home Assistant's own dialog for the entity (the click no longer does). Content is a function: read on
   * open, and again when a photo arrives.
   * @param {object} marker
   */
  _bindPopup(marker) {
    marker.bindPopup(() => {
      const info = infoOf(this.attributes?.marker_info);
      const attrs = this._photoAttrs();   // D4i: a looked-up photo counts as the entity's own
      if (this._hasAircraftBox()) {
        this._fitPopup(marker);
        return this._aircraftHtml() + (info ? infoHtml(info) : "") + extrasHtml(attrs, undefined, Boolean(this._track));
      }
      if (!hasExtras(attrs)) return info ? infoHtml(info) : "";
      // D4e's text carries its own title; otherwise the popup is named as the hover box is (it closes now)
      const shown = Boolean(this._track);
      return info ? infoHtml(info) + extrasHtml(attrs, undefined, shown)
        : extrasHtml(attrs, titleLine(attrs ?? {}, this.tooltip), shown);
    }, { ...INFO_POPUP, offset: [0, -this.config.size / 2] });
    if (marker._ltmcPopupWired) return;   // refreshMarkerPopup may bind again; the handlers stay
    marker._ltmcPopupWired = true;
    // The hover box must not sit behind the popup. Leaflet 1.9 opens a hover tooltip on `click` as well as on
    // mouseover (leaflet-src.js _initTooltipInteractions), after the popup's own click handler: close it a tick later.
    marker.on("tooltipopen", () => this._closeHoverBehindPopup(marker));
    marker.on("popupopen", (e) => {
      marker.closeTooltip?.();
      this._askPhoto();   // D4i: a tap on a phone opens this without a hover before it
      const box = e.popup?.getElement?.();
      if (!box) return;
      // On the popup, not on its buttons: the content is written again when a photo arrives, and the popup stays.
      box.onclick = (ev) => {
        if (ev.target?.closest?.(".ltmc-track-button")) {
          // D4h: "Track" fetches and draws the track, "Hide track" takes it off; the popup closes so the line shows.
          marker.closePopup();
          this.toggleTrack();
        } else if (ev.target?.closest?.(".ltmc-details-button")) {
          marker.closePopup();
          this._openDialog();
        }
      };
    });
  }

  /**
   * The hover box closes a tick after it opens while the click popup is open. Called here for a page element's marker,
   * and by CanvasMarker, which takes the marker's own tooltip handlers off and puts its own on.
   * @param {object} marker
   */
  _closeHoverBehindPopup(marker) {
    if (marker.isPopupOpen?.()) setTimeout(() => { if (marker.isPopupOpen?.()) marker.closeTooltip(); }, 0);
  }

  /**
   * Open Home Assistant's own dialog for this entity. ! ASKED FROM THE CARD, NEVER FROM THE MARKER: a marker drawn on
   * the canvas has no element of its own (CanvasMarker.getElement answers a stand-in that cannot dispatch), and a
   * hovered one loses its element when its popup closes, so "Details" closed the popup and opened nothing
   * (seen live 2026-12-17). CanvasMarkerLayer._tap asks the same way.
   */
  _openDialog() {
    const container = this.map.getContainer();
    const ev = new Event("hass-action", { bubbles: true, composed: true });
    ev.detail = { config: { entity: this.id, tap_action: { action: "more-info" } }, action: "tap" };
    (container.getRootNode?.()?.host ?? container).dispatchEvent(ev);
  }

  /**
   * The aircraft's box above its photo (D4l).
   * @returns {string}
   */
  _aircraftHtml() {
    const a = this.attributes ?? {};
    return aircraftHtml(a, titleLine(a, this.tooltip), Date.now(), clockOptions(this.hass));
  }

  /**
   * The aircraft's box is taller than a text popup: as tall as the map leaves room for clear of the
   * overview and the buttons, and it scrolls beyond that.
   * Set while Leaflet reads the content, before it lays the popup out.
   * @param {object} marker
   */
  _fitPopup(marker) {
    const popup = marker.getPopup?.();
    const size = this.map.getSize?.(), box = this.map.getContainer?.();
    if (!popup || !size?.y) return;
    const AIRCRAFT_BOX_WIDTH = 330;   // 280 px of lines (MapCard's stylesheet) in Leaflet's frame
    const height = box?.getBoundingClientRect ? freeHeight(AIRCRAFT_BOX_WIDTH, { w: size.x, h: size.y }, obstaclesOf(box)) : size.y;
    popup.options.maxHeight = Math.max(160, height - 90);
  }

  /**
   * An open box follows its aircraft: the lines are written again, the photo and the buttons are left alone.
   */
  _refreshAircraftBox() {
    if (!this.marker?.isPopupOpen?.() || !this._hasAircraftBox()) return;
    const el = this.marker.getPopup?.()?.getElement?.()?.querySelector(".ltmc-aircraft");
    if (el) el.outerHTML = this._aircraftHtml();
  }

  /**
   * A photo or link can arrive after the marker was made (Ships looks the photo up): bind or drop the popup in
   * place, and tell the marker element whether a click is the popup's (MapCardEntityMarker._badgeTap).
   */
  refreshMarkerPopup() {
    if (!this.marker) return;
    const wanted = this._wantsPopup();
    if (wanted === this._hasPopup) return;
    if (wanted) this._bindPopup(this.marker);
    else this.marker.unbindPopup?.();
    this._setMarkerAttribute("info", wanted ? "true" : "");
    this._hasPopup = wanted;
  }

  /**
   * Set an attribute on the live marker element AND in the DivIcon's stored
   * html. Leaflet re-parses that html whenever it rebuilds the icon - leaving
   * a cluster, for instance - so a value written only to the element reverts.
   * @private
   * @param {string} name attribute name, as written in createMapMarker()
   * @param {string|number} value
   */
  _setMarkerAttribute(name, value) {
    const text = String(value);
    this.marker.getElement?.()?.querySelector(MARKER_TAG)?.setAttribute(name, text);
    const iconOptions = this.marker.options?.icon?.options;
    if (iconOptions && typeof iconOptions.html === "string") {
      // Anchored on the preceding whitespace so `rotation` cannot match
      // inside `rotation-transition` or any other *-rotation attribute.
      const pattern = new RegExp(`(\\s)${name}="[^"]*"`);
      iconOptions.html = iconOptions.html.replace(pattern, (_, ws) => `${ws}${name}="${attr(text)}"`);
    }
  }

  updateMarkerPosition() {
    if (!this.marker) return;
    const newLatLng = this.latLng;
    if (!newLatLng) return;
    const threshold = this.config.positionUpdateThreshold;
    // Update position only if it has changed significantly (configurable threshold in meters)
    if (!this._lastSetLatLng || this.map.distance(this._lastSetLatLng, newLatLng) > threshold) {
      // Water tiles round a fix on screen, for this slide or the next one.
      try { this._pathFollower()?.want(newLatLng, this.attributes); } catch { /* never stops the map */ }
      this._moveMarkerTo(this._lastSetLatLng, newLatLng);
      this._lastSetLatLng = newLatLng;
    }
  }

  /**
   * Has the emitter declared THIS position discontinuous with the last one it
   * published? `position_jump: true` (06_MAP_CONTRACT.md D4a) means the fix
   * did not get here by travelling - the emitter's tracker dropped its old
   * endpoint - so sliding would draw a journey that never happened.
   *
   * Brightline's terminal snap is the case it was built for: ~313 km in one
   * update, which at `position_transition: 60` was a minute-long cruise
   * across Florida, through Lake Okeechobee and the swamps and somebody's
   * neighbourhood (Lee, 2026-09-20).
   *
   * ⚠ Only a JSON `true` counts. A string "true", 1, or "yes" is NOT a flag
   * and is ignored, the same strictness rule 2 applies to colours - a
   * mistyped attribute must not silently disable animation.
   * @returns {boolean}
   */
  get positionJump() {
    return this.attributes?.position_jump === true;
  }

  /**
   * Move the marker, over position_transition seconds if configured.
   *
   * The threshold in updateMarkerPosition() decides WHETHER to move; this
   * decides HOW, so jitter below the threshold never animates. With no
   * previous position there is nothing to slide from and the marker is
   * placed; `position_jump: true` places it too, see positionJump. A slide
   * starts from where the marker is DRAWN, so a position that
   * arrives mid-slide carries on from there instead of jumping.
   * @private
   * @param {LatLng|null} from the last position the marker was sent to
   * @param {LatLng} to
   */
  _moveMarkerTo(from, to) {
    const auto = this._transitionSeconds();
    const segment = auto === 0 && Entity._prefersReducedMotion() ? null : this._segmentSeconds(from);
    // Read before the slide is cancelled: what is left of it to draw.
    const left = this._slideRemainder();
    this._cancelTransition();
    const paths = this._pathFollower();
    if (!from || (!auto && segment === null) || this.positionJump) {
      this.marker.setLatLng(this._drawnAt(to));
      this._endClusterMove();
      // A slide cut short by a placement leaves no travel to face.
      this._arrive();
      return;
    }
    let route = null;
    let onTrack = false;
    if (paths) {
      try {
        route = paths.plan(this.marker.getLatLng?.() ?? from, to, this.attributes);
      } catch {
        route = null;
      }
    }
    if (!route) {
      // The emitter's own line, when it publishes one (06_MAP_CONTRACT.md
      // D3c-v route hint; util/TrackPath.js): along the track, not across.
      route = trackRoute(this.attributes?.track_path, this.marker.getLatLng?.() ?? from, to);
      // A fix arriving mid-slide: the marker carries on along what is left of
      // the old slide, then the new path from where that one ends. Measured
      // 2026-10-20 on Madrid's published fixes (bin\ltmc_seg_survey.py): with
      // slides as long as their segments, 28 of 55 next fixes arrive mid-slide,
      // the marker then a median 0.5 km and up to 3 km behind the new path's
      // start - past TRACK_PATH_JOIN_M, a straight slide off the line.
      if (left) {
        const onward = trackRoute(this.attributes?.track_path, left[left.length - 1], to);
        if (onward) route = [...left, ...onward.slice(1)];
      }
      onTrack = route !== null;
    }
    if (route === PLACE) {
      // No way round over water: placed at its fix, never slid across land.
      this.marker.setLatLng(this._drawnAt(to));
      this._endClusterMove();
      this._arrive();
      return;
    }
    const seconds = onTrack && segment !== null ? Math.max(auto, segment) : auto;
    if (!seconds) {
      // The first move after the page opened, with no track route to time
      // by the emitter's segment: placed, as before.
      this.marker.setLatLng(this._drawnAt(to));
      this._endClusterMove();
      this._arrive();
      return;
    }
    this._slide(from, to, seconds, route);
  }

  /**
   * The card's path-follower for this map (item 270 part 2), or null. Set on
   * the Leaflet map by MapCard; absent in tests and when switched off.
   * @private
   * @returns {object|null}
   */
  _pathFollower() {
    return this.map?.ltmcPathFollower ?? null;
  }

  /**
   * Where to draw a fix: the fix, or the nearest water when a boat's fix sits
   * on land (PathFollower.place). Display only.
   * @private
   * @param {LatLng} to
   * @returns {LatLng}
   */
  _drawnAt(to) {
    const paths = this._pathFollower();
    if (!paths) return to;
    try {
      const at = paths.place(to, this.attributes);
      return at && (at.lat !== to.lat || at.lng !== to.lng) ? new LatLng(at.lat, at.lng) : to;
    } catch {
      return to;
    }
  }

  /**
   * A marker standing still is redrawn where _drawnAt() puts its fix now:
   * called when water tiles arrive or the zoom crosses path_min_zoom. Not
   * during a slide, which ends where it planned to.
   */
  refreshDrawnPosition() {
    if (!this.marker || this._transitionFrame || !this._lastSetLatLng) return;
    // Only water objects are ever drawn off their fix; nothing else is touched.
    if (!this._pathFollower() || this.attributes?.map_layer !== "water") return;
    const at = this._drawnAt(this._lastSetLatLng);
    const cur = this.marker.getLatLng?.();
    if (!cur || (cur.lat === at.lat && cur.lng === at.lng)) return;
    this._beginClusterMove();
    this.marker.setLatLng(at);
    this._endClusterMove();
  }

  /**
   * The first-sight catch-up for a marker about to be created, or null to
   * place it at its current position and hold it there.
   *
   * Only when position_transition is configured and the user has not asked
   * for reduced motion - the same gate as any other slide - and only when the
   * position comes from the entity's own latitude/longitude attributes,
   * which is what previous_* describes. A fixed position, a history-playback
   * entry or a device_tracker's position gets none. The fraction itself is
   * catchUpFromPrevious(); a start within positionUpdateThreshold of the
   * current position is not worth a slide.
   * @private
   * @returns {{start: LatLng, elapsedSeconds: number, remainingSeconds: number, route: Array<{lat: number, lng: number}>|null}|null}
   */
  _catchUpPlan() {
    if (!this._transitionConfigured() || Entity._prefersReducedMotion()) return null;
    // A declared jump is not a segment to catch up along, even if the emitter
    // sent previous_* with it.
    if (this.positionJump) return null;
    if (this.config.fixedX && this.config.fixedY) return null;
    if (this.currentTimelineEntry || this._currentLatLng) return null;
    const attrs = this.attributes;
    if (!(attrs.latitude && attrs.longitude)) return null;
    const plan = catchUpFromPrevious(attrs, Date.now());
    if (!plan) return null;
    const to = this.latLng;
    // On the emitter's line when it publishes this segment's track_path
    // (TrackPath.pathAt), else on the straight line between the two fixes.
    const along = pathAt(attrs.track_path, plan.previous, to, plan.fraction);
    const start = along
      ? new LatLng(along.start.lat, along.start.lng)
      : new LatLng(
        plan.previous.lat + (to.lat - plan.previous.lat) * plan.fraction,
        plan.previous.lng + (to.lng - plan.previous.lng) * plan.fraction,
      );
    const threshold = this.config.positionUpdateThreshold;
    if (Number.isFinite(threshold) && this.map.distance(start, to) <= threshold) return null;
    return { start, elapsedSeconds: plan.elapsedSeconds, remainingSeconds: plan.remainingSeconds,
      route: along ? [start, ...along.route.slice(1)] : null };
  }

  /**
   * Run a catch-up planned by _catchUpPlan() on the marker just created at
   * its start. For 'auto', the segment is recorded as having begun when the
   * fix was observed, so the NEXT update's slide is measured over a real
   * segment rather than over the time since the page opened.
   * @private
   * @param {{start: LatLng, elapsedSeconds: number, remainingSeconds: number, route: Array<{lat: number, lng: number}>|null}} plan
   */
  _startCatchUp(plan) {
    this._lastMoveAt = performance.now() - plan.elapsedSeconds * 1000;
    this._cancelTransition();
    this._slide(plan.start, this.latLng, plan.remainingSeconds, plan.route);
  }

  /**
   * The way a catch-up first faces: along its first leg on the line, or
   * along the straight line to the fix.
   * @private
   * @param {{start: LatLng, route: Array<{lat: number, lng: number}>|null}} plan
   * @returns {number|null}
   */
  _catchUpBearing(plan) {
    return plan.route && plan.route.length > 2
      ? this._routeBearing(plan.route, 0)
      : this._segmentBearing(plan.start, this.latLng);
  }

  /**
   * position_transition is on: 'auto' or a positive number of seconds.
   * The same reading as _transitionSeconds(), which EntityConfig has already
   * normalised, without its side effect on _lastMoveAt.
   * @private
   * @returns {boolean}
   */
  _transitionConfigured() {
    const cfg = this.config.positionTransition;
    if (cfg === "auto") return true;
    const n = Number(cfg);
    return Number.isFinite(n) && n > 0;
  }

  /**
   * Slide the marker from where it is DRAWN to `to` over `seconds`: in a
   * straight line, or along `route` when the path-follower gave one (item
   * 270 part 2). A route's last point is where the marker ends - the fix, or
   * the nearest water to it. While sliding the picture faces the leg it is
   * on (a leg under TRAVEL_BEARING_MIN_M keeps the facing it had): a write
   * per leg, never per frame.
   * @private
   * @param {LatLng} from used only when the marker cannot report its position
   * @param {LatLng} to
   * @param {number} seconds
   * @param {Array<{lat: number, lng: number}>|null} [route]
   */
  _slide(from, to, seconds, route = null) {
    const start = this.marker.getLatLng?.() ?? from;
    let pts = Array.isArray(route) && route.length >= 2 ? route.slice() : [start, to];
    // A route is planned from where the marker is drawn; if it starts
    // elsewhere (a start snapped into water) the first leg joins it.
    if (pts[0].lat !== start.lat || pts[0].lng !== start.lng) pts = [start, ...pts];
    const end = pts[pts.length - 1];
    const finalLatLng = (end.lat === to.lat && end.lng === to.lng) ? to : new LatLng(end.lat, end.lng);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + (this._legLength(pts[i - 1], pts[i])));
    const total = cum[cum.length - 1];
    const duration = seconds * 1000;
    const started = performance.now();
    this._sliding = { pts, cum, total, started, duration };
    this._beginClusterMove();
    // Face the way the marker is DRAWN moving. The picture's own CSS
    // transition does the turning.
    let leg = 0;
    this._travel = pts.length > 2 ? this._routeBearing(pts, 0) : this._segmentBearing(start, finalLatLng);
    this.refreshMarkerRotation();
    this.refreshMarkerArrow();
    const step = (now) => {
      this._transitionFrame = null;
      if (!this.marker || this.removed) return;
      const f = Math.min(1, Math.max(0, (now - started) / duration));
      if (f >= 1) {
        this.marker.setLatLng(finalLatLng);
        this._endClusterMove();
        this._arrive();
        return;
      }
      if (pts.length === 2 || !(total > 0)) {
        const a = pts[0], b = pts[pts.length - 1];
        this.marker.setLatLng([a.lat + (b.lat - a.lat) * f, a.lng + (b.lng - a.lng) * f]);
      } else {
        const d = f * total;
        while (leg < pts.length - 2 && cum[leg + 1] <= d) {
          leg++;
          const b = this._routeBearing(pts, leg);
          if (b !== null && b !== this._travel) { this._travel = b; this.refreshMarkerRotation(); this.refreshMarkerArrow(); }
        }
        const span = cum[leg + 1] - cum[leg];
        const g = span > 0 ? (d - cum[leg]) / span : 1;
        const a = pts[leg], b = pts[leg + 1];
        this.marker.setLatLng([a.lat + (b.lat - a.lat) * g, a.lng + (b.lng - a.lng) * g]);
      }
      this._transitionFrame = requestAnimationFrame(step);
    };
    this._transitionFrame = requestAnimationFrame(step);
  }

  /**
   * Metres along one leg; the map's own distance when it has one.
   * @private
   * @param {{lat: number, lng: number}} a
   * @param {{lat: number, lng: number}} b
   * @returns {number}
   */
  _legLength(a, b) {
    const d = this.map?.distance?.(a, b);
    if (Number.isFinite(d)) return d;
    return Math.hypot(b.lat - a.lat, (b.lng - a.lng) * Math.cos(a.lat * Math.PI / 180)) * 111320;
  }

  /**
   * The bearing of leg i of a route, or, if that leg is shorter than
   * TRAVEL_BEARING_MIN_M, the facing already held (null for none yet).
   * @private
   * @param {Array<{lat: number, lng: number}>} pts
   * @param {number} i
   * @returns {number|null}
   */
  _routeBearing(pts, i) {
    const b = this._segmentBearing(pts[i], pts[i + 1]);
    return b === null ? this._travel ?? null : b;
  }

  /**
   * The slide is over, or there was none: the picture turns to the
   * emitter's angle. A write only if that differs from what is drawn.
   * @private
   */
  _arrive() {
    if (this._travel === null) return;
    this._travel = null;
    this.refreshMarkerRotation();
    this.refreshMarkerArrow();
  }

  /** @private */
  _cancelTransition() {
    if (this._transitionFrame) {
      cancelAnimationFrame(this._transitionFrame);
      this._transitionFrame = null;
    }
  }

  /**
   * Backlog 231. markercluster answers every `move` of a member marker with
   * removeLayer + addLayer (its _childMarkerMoved -> _moveChild), which
   * rebuilds the marker's DOM - on every frame of a slide, ~17 times a
   * second, and the rotation transition never ran. The library has a path
   * for a marker that moves continuously and is re-indexed once: a DRAG.
   * While `__dragStart` holds the position the group indexed, moves are
   * ignored; `dragend` re-indexes from there to wherever the marker is.
   * A slide uses exactly that path. Nothing happens off a cluster group.
   * @private
   */
  _beginClusterMove() {
    const m = this.marker;
    const cg = this._clusterGroup;
    if (!m || !cg || !cg.hasLayer?.(m)) return;
    // Kept across an interrupted slide: it is where the GROUP last indexed
    // the marker, not where the marker is drawn.
    if (m.__dragStart === undefined) m.__dragStart = m.getLatLng();
  }

  /**
   * Re-index a marker moved by _beginClusterMove() at its current position,
   * once, through the library's own dragend handler. A no-op otherwise.
   * @private
   */
  _endClusterMove() {
    const m = this.marker;
    if (!m || m.__dragStart === undefined) return;
    m.fire?.("dragend");
    // Off the group (its handler detached) the flag would linger.
    if (m.__dragStart !== undefined) delete m.__dragStart;
  }

  /**
   * Stop any slide and re-index the marker where it is drawn. Before the
   * marker leaves its group: markercluster finds a member in its distance
   * grid by POSITION, so removing one indexed elsewhere leaves a stale entry.
   * @private
   */
  _settleSlide() {
    this._cancelTransition();
    this._endClusterMove();
    // No write: the marker is about to leave, or be rebuilt at the
    // emitter's angle.
    this._travel = null;
  }

  /**
   * Slide duration in seconds, 0 for none. 'auto' uses the time since this
   * entity's previous position change, capped at 30 s, so the marker is
   * still moving when the next one arrives; update rates vary from seconds
   * to minutes by source. Called once per position change, which is what
   * 'auto' measures. Honours the user's reduced-motion setting.
   * @private
   * @returns {number}
   */
  /**
   * A rail move's slide time from the emitter's own segment, in seconds, or
   * null for the 'auto' rule (SEGMENT_FROM_M above says when and why). Used
   * only when the move follows a track route; _moveMarkerTo() decides that.
   * @private
   * @param {LatLng|null} from the last position the marker was sent to
   * @returns {number|null}
   */
  _segmentSeconds(from) {
    if (this.config.positionTransition !== "auto") return null;
    // A declared jump never gets here as a slide: _moveMarkerTo places it.
    if (this.attributes?.map_layer !== "rail" || !from) return null;
    const a = this.attributes;
    const seg = a.segment_duration_s;
    if (!isFiniteNumber(seg) || seg <= 0) return null;
    if (!isFiniteNumber(a.previous_latitude) || !isFiniteNumber(a.previous_longitude)) return null;
    if (metres({ lat: a.previous_latitude, lng: a.previous_longitude }, from) > SEGMENT_FROM_M) return null;
    return Math.min(seg, SEGMENT_SLIDE_MAX_S);
  }

  /**
   * What is left of the slide in progress, from where the marker is drawn to
   * where that slide ends, or null with no slide running.
   * @private
   * @returns {Array<{lat: number, lng: number}>|null}
   */
  _slideRemainder() {
    const sl = this._sliding;
    if (!this._transitionFrame || !sl || !this.marker?.getLatLng) return null;
    const f = Math.min(1, Math.max(0, (performance.now() - sl.started) / sl.duration));
    if (f >= 1) return null;
    const d = f * sl.total;
    let leg = 0;
    while (leg < sl.pts.length - 2 && sl.cum[leg + 1] <= d) leg++;
    const at = this.marker.getLatLng();
    return [{ lat: at.lat, lng: at.lng }, ...sl.pts.slice(leg + 1)];
  }

  _transitionSeconds() {
    const now = performance.now();
    const previous = this._lastMoveAt;
    this._lastMoveAt = now;
    if (Entity._prefersReducedMotion()) return 0;
    const cfg = this.config.positionTransition;
    if (cfg === "auto") {
      // undefined, not falsy: _startCatchUp() can set it to 0 or below.
      if (previous === undefined) return 0;
      const gap = (now - previous) / 1000;
      if (gap < 0.5) return 0;
      return Math.min(gap, 30);
    }
    const n = Number(cfg);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /**
   * @private
   * @returns {boolean}
   */
  static _prefersReducedMotion() {
    return typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  }

  /**
   * @private
   * @param {LatLng} [at] where to create it; the current position if omitted.
   *   Only the first-sight catch-up passes one.
   * @returns {Marker}
   */
  createMapMarker(at = this.latLng) {
    // Map capacity (card SSOT 2026-10-25): with the canvas on, a plain look is drawn on its
    // D10 class's canvas and every other marker sits in its class's pane; with culling on, a
    // DOM marker off screen leaves the map. EntitiesRenderService sets which apply
    // (MarkerPlacement.setupPlacement): neither with clustering on.
    const dom = this._createDomMarker(at);
    const how = placement(this.map);
    if (!how.canvas && !how.cull) return dom;
    try {
      if (how.canvas) bandMarker(dom, this.map);
      const wrap = how.cull ? (m) => cullMarker(m, this.map) : null;
      if (how.canvas) {
        const c = canvasMarkerFor(dom, this, MARKER_TAG, wrap);
        if (c) return c;
      }
      if (wrap) return wrap(dom);
    } catch (e) {
      Logger.error("[Entity] canvas or culling failed for " + this.id + "; plain DOM marker used", e);
    }
    return dom;
  }

  /**
   * The card's own DOM marker, which a canvas marker wraps and falls back to.
   * @private
   * @param {LatLng} [at]
   * @returns {Marker}
   */
  _createDomMarker(at = this.latLng) {
    Logger.debug("[MarkerEntity] Creating marker for " + this.id + " with display mode " + this.display);
    let icon = this.icon;
    const picture = this.markerPicture;
    if (this.display == "state" || this.display == "attribute") {
      icon = null;
    }
    this._currentPicture = picture;
    const rotation = this.rotationDegrees();
    this._currentRotation = rotation;
    this._noteTurn(rotation, true);
    const color = this.markerColor;
    this._currentColor = color;
    const labelColor = this.markerLabelColor;
    this._currentLabelColor = labelColor;
    const arrow = this.arrowDegrees();
    this._currentArrow = arrow;
    const styling = this.markerStyling;
    this._currentStyling = styling;
    const late = this.markerLateness;
    this._currentLateness = late;
    const threat = this.threatLook;
    this._currentThreat = threat;
    const shadowAlt = this.groundShadowAltitude;
    this._currentGroundShadow = shadowAlt;
    const zIndexOffset = this.zIndexOffset;
    this._currentZIndex = zIndexOffset;

    const extraCssClasses = this.darkMode ? "dark" : "";
    // The place pill (`display: pill`) was folded into the people, devices and
    // zones drawn as Home Assistant draws them (presence/, Lee 2026-11-19).
    const s = this.config.size;

    // `marker_info` (D4e), or a photo or links (D4g, backlog 346): a click opens a popup here instead of the
    // entity dialog; the popup's "Details" opens the dialog.
    const hasInfo = this._wantsPopup();
    const marker = new Marker(at, {
      icon: new DivIcon({
        html: `
          <${MARKER_TAG}
            entity-id="${attr(this.id)}"
            title="${attr(this.title)}"
            label="${attr(this.config.label ?? "")}"
            prefix="${attr(this.config.prefix)}"
            suffix="${attr(this.config.suffix)}"
            tooltip="${attr(this.tooltip)}"
            icon="${attr(icon ?? "")}"
            picture="${attr(picture ?? "")}"
            bare-picture="${attr(this.barePicture ? "true" : "")}"
            ground-shadow="${attr(shadowAlt)}"
            rotation="${attr(rotation ?? "")}"
            rotation-transition="${attr(this.config.rotationTransition ?? 0)}"
            color="${attr(color)}"
            label-color="${attr(labelColor ?? "")}"
            arrow="${attr(arrow ?? "")}"
            label-outline="${attr(styling["label-outline"])}"
            arrow-color="${attr(styling["arrow-color"])}"
            arrow-outline="${attr(styling["arrow-outline"])}"
            ring-color="${attr(styling["ring-color"])}"
            ring-width="${attr(styling["ring-width"])}"
            inner-ring-color="${attr(styling["inner-ring-color"])}"
            inner-ring-width="${attr(styling["inner-ring-width"])}"
            shape="${attr(styling["shape"])}"
            symbol="${attr(styling["symbol"])}"
            alternate="${attr(styling["alternate"])}"
            label-placement="${attr(styling["label-placement"])}"
            symbol-color="${attr(styling["symbol-color"])}"
            symbol-outline="${attr(styling["symbol-outline"])}"
            delay-badge="${attr(late["delay-badge"])}"
            delay-level="${attr(late["delay-level"])}"
            pulse="${attr(late["pulse"])}"
            state="${attr(threat["state"])}"
            no-course="${attr(threat["no-course"])}"
            picture-arrow="${attr(threat["picture-arrow"])}"
            fade="${attr(threat["fade"])}"
            style="${attr(this.config.css)}"
            size="${attr(this.config.size)}"
            extra-css-classes="${attr(extraCssClasses)}"
            tap-action='${attr(JSON.stringify(this.config.tapAction))}'
            info="${attr(hasInfo ? "true" : "")}"
          ></${MARKER_TAG}>
        `,
        iconSize: [s, s],
        iconAnchor: [s / 2, s / 2],
        className: ''
      }),
      zIndexOffset
    });
    // Instant hover label: a Leaflet tooltip opens on mouseover with no delay,
    // unlike the native `title` attribute (which the browser holds ~1s). The
    // distance feature (setup) rebinds a permanent tooltip when configured.
    // Content is a FUNCTION: Leaflet calls it on every open and update(), so
    // the next-station minutes are worked out when shown, not when bound.
    if (hasInfo) this._bindPopup(marker);
    this._hasPopup = hasInfo;
    if (!this.config.distanceEntity) {
      // HoverBox: above the marker when it fits there, else where it does (D4b, 2026-12-17).
      const box = new HoverBox({ direction: "top", gap: this.config.size / 2 + 4 });
      box.setContent(() => this.tooltipHtml());
      marker.bindTooltip(box);
      marker.on("tooltipopen", () => this._startTooltipClock(marker));
      marker.on("tooltipclose", () => this._stopTooltipClock());
    }
    return marker;
  }
}
