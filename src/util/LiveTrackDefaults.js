/**
 * How the card draws a Live Track entity when the dashboard does not say (backlog 413, 2026-12-27).
 *
 * Until then every option had to be pasted from a README, and one README left them out: each ship sat on a grey
 * disc and pointed north, whatever its heading. These are the options of the map this card was tuned on. A
 * dashboard's own option always wins, one by one, so nothing written is ever overruled.
 *
 * The objects are shared and frozen: the same look is the same object, so EntityFilter can tell by identity
 * whether an entity's look changed.
 */

import { THREAT_LAYER } from "./Threat.js";

const PICTURE = { color: "transparent", position_transition: "auto", rotation_attribute: "icon_rotation_deg", rotation_transition: 3 };
const LABEL = { display: "attribute", attribute: "marker_label", position_transition: "auto" };
const LABEL_ARROW = { ...LABEL, arrow_attribute: "icon_rotation_deg", rotation_transition: 3 };

const LOOKS = Object.freeze({
  picture: Object.freeze({ ...PICTURE, size: 60 }),
  threat: Object.freeze({ ...PICTURE, size: 36 }),
  pill: Object.freeze({ ...LABEL, size: 28 }),
  label: Object.freeze({ ...LABEL_ARROW, size: 28 }),
  train: Object.freeze({ ...LABEL_ARROW, size: 46 }),
  // A picture that turns AND shows its label, as a tag beside it (display attribute draws it bare). No arrow is drawn on
  // a picture: `arrow_attribute` puts the tag on the side it is heading. No `color`: that would drop the tag's own.
  ferry: Object.freeze({ ...LABEL_ARROW, size: 60, rotation_attribute: "icon_rotation_deg" }),
});

/** Every Live Track module's `source` starts with this. */
export const LIVE_TRACK_SOURCE = "live_track_";

/**
 * @param {object} st a state object
 * @returns {object|null} the default options (shared, frozen), or null for anything that is not Live Track's
 */
export function liveTrackDefaults(st) {
  const a = st?.attributes;
  const source = a?.source;
  if (typeof source !== "string" || !source.startsWith(LIVE_TRACK_SOURCE)) return null;
  if (a.map_layer === THREAT_LAYER) return LOOKS.threat;
  switch (source) {
    case "live_track_aircraft": return a.marker_shape === "pill" ? LOOKS.pill : LOOKS.picture;
    case "live_track_salt":
    case "live_track_ships": return LOOKS.picture;
    case "live_track_intercity_rail":
      return a.marker_shape === "pill" || a.marker_shape === "bus" || a.operator === "brightline" ? LOOKS.label : LOOKS.train;
    case "live_track_transit": return a.map_layer === "water" ? LOOKS.ferry : LOOKS.label;
    default: return LOOKS.label;
  }
}

/**
 * An `entities:` entry with the defaults under its own options. An entry that gets none is returned as it is.
 * @param {object|string} ent the entry as written
 * @param {object} states hass.states
 * @returns {object|string}
 */
export function withLiveTrackDefaults(ent, states) {
  const plain = typeof ent === "string" || ent instanceof String;
  const id = plain ? String(ent) : ent?.entity;
  const look = typeof id === "string" ? liveTrackDefaults(states?.[id]) : null;
  if (!look) return ent;
  return plain ? { ...look, entity: id } : { ...look, ...ent };
}
