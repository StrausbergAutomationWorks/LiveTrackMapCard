// Threats in flight on the shared map: their status and course on the picture (06_MAP_CONTRACT.md D2
// `course_source`, D4a-state, D10 `air_warfare`; added 2026-12-03, changed 2026-12-03 18:00). The emitter
// sends what it knows; the card decides the look:
//
// * `marker_state` `eliminated`: an X over the picture. `lost`: a signal-lost badge. The card does NOT fade a lost
//   picture: the emitter sends a faded one, its outline at full strength, so even a lost icon reads on any map.
// * `course_unknown: true` (only a JSON true): a "?" over the picture.
// * A reported course has no arrow: the picture turns to it (the dashboard's `rotation_attribute`). A presumed
//   course (`course_source: "presumed"`) on the `air_warfare` layer gets a HOLLOW arrow, outline only, outside the
//   disc (a picture is clipped to its disc, so the card's ordinary arrow is never drawn on one).
//
// * `marker_fade` (D4k, 2026-12-06): the marker's opacity is set from two instants (util/MarkerLines.js), which
//   only a DOM marker can take.
//
// A marker with any of these is drawn in the DOM, never on the canvas (CanvasMarkerLayer.isPlain).
import { fadeOf } from "./MarkerLines.js";

/** D10's layer for threats in flight and their carriers. */
export const THREAT_LAYER = "air_warfare";
/** D4a-state's values; anything else is no state. */
export const MARKER_STATES = Object.freeze(["eliminated", "lost"]);
/** The signal-lost badge: this share of the marker across, never under the floor (decided 18:00: "readable at map size"). */
export const LOST_BADGE_SCALE = 0.6;
export const LOST_BADGE_MIN = 18;
/** The presumed course's hollow arrow: the ink's and the white casing's widths, in the arrow's 10-unit box. */
export const HOLLOW_LINE = 1.0;
export const HOLLOW_CASING = 2.2;
/** The overlays' ink and casing: dark on a white edge, readable on any tile and on any icon colour. */
export const THREAT_INK = "#1B1B1B";
export const THREAT_CASING = "#FFFFFF";

/**
 * The marker attributes a threat's look needs, from the entity's attributes: empty strings for "none", as every
 * other marker attribute (Entity.createMapMarker writes them, MapCardEntityMarker reads them).
 * @param {object} attrs the entity's attributes
 * @param {boolean} hasPicture whether the marker draws a picture
 * @returns {{state: string, "no-course": string, "picture-arrow": string, fade: string}}
 */
export function threatLook(attrs, hasPicture) {
  const a = attrs && typeof attrs === "object" ? attrs : {};
  const state = MARKER_STATES.includes(a.marker_state) ? a.marker_state : "";
  const noCourse = a.course_unknown === true;
  return {
    state,
    "no-course": noCourse ? "true" : "",
    // Only a presumed course; none without a course, and none on a target that is down.
    "picture-arrow": hasPicture && a.map_layer === THREAT_LAYER && a.course_source === "presumed" && !noCourse
      && state !== "eliminated" ? "true" : "",
    // A fade from two instants: kept in the DOM, where its opacity can be set.
    fade: fadeOf(a.marker_fade) ? "true" : "",
  };
}

/**
 * The attribute an arrow is read from: the dashboard's `arrow_attribute`, else, for a threat, its `course_deg`
 * (D2: the direction of travel), else none.
 * @param {string|null|undefined} configured the dashboard's arrow_attribute
 * @param {object} attrs the entity's attributes
 * @returns {string|null}
 */
export function arrowAttributeFor(configured, attrs) {
  if (configured) return configured;
  return attrs && attrs.map_layer === THREAT_LAYER ? "course_deg" : null;
}
