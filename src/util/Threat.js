// Threats in flight on the shared map: their status and course on the picture (06_MAP_CONTRACT.md D2
// `course_source`, D4a-state, D10 `air_warfare`; added 2026-12-03). The emitter sends what it knows; the card
// decides the look:
//
// * `marker_state` `eliminated`: an X over the picture. `lost`: the picture faded, a signal-lost badge.
// * `course_unknown: true` (only a JSON true): a "?" over the picture, which is not turned.
// * A picture on the `air_warfare` layer carries its course as an arrow outside its disc (a picture is clipped to
//   its disc and turns itself, so the card's ordinary arrow is never drawn on one); `course_source: "presumed"`
//   draws that arrow faded with a dashed edge.
//
// A marker with any of these is drawn in the DOM, never on the canvas (CanvasMarkerLayer.isPlain).

/** D10's layer for threats in flight and their carriers. */
export const THREAT_LAYER = "air_warfare";
/** D4a-state's values; anything else is no state. */
export const MARKER_STATES = Object.freeze(["eliminated", "lost"]);
/** How faded a lost marker's picture is (decided 2026-12-02 21:35: "about 40% opacity"). */
export const LOST_OPACITY = 0.4;
/** A presumed course's arrow (decided 2026-11-29 00:07: "look different than one with an actual course"). */
export const PRESUMED_ARROW_OPACITY = 0.55;
export const PRESUMED_ARROW_DASH = "1.6 1.1";
/** The overlays' ink and casing: dark on a white edge, readable on any tile and on any icon colour. */
export const THREAT_INK = "#1B1B1B";
export const THREAT_CASING = "#FFFFFF";

/**
 * The marker attributes a threat's look needs, from the entity's attributes: empty strings for "none", as every
 * other marker attribute (Entity.createMapMarker writes them, MapCardEntityMarker reads them).
 * @param {object} attrs the entity's attributes
 * @param {boolean} hasPicture whether the marker draws a picture
 * @returns {{state: string, "no-course": string, "course-presumed": string, "picture-arrow": string}}
 */
export function threatLook(attrs, hasPicture) {
  const a = attrs && typeof attrs === "object" ? attrs : {};
  const state = MARKER_STATES.includes(a.marker_state) ? a.marker_state : "";
  const noCourse = a.course_unknown === true;
  return {
    state,
    "no-course": noCourse ? "true" : "",
    "course-presumed": a.course_source === "presumed" ? "true" : "",
    // No arrow without a course, and none on a target that is down.
    "picture-arrow": hasPicture && a.map_layer === THREAT_LAYER && !noCourse && state !== "eliminated" ? "true" : "",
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
