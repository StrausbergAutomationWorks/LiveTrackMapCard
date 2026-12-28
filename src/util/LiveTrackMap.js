/**
 * The ready-made Live Track map: what the card picker inserts and what the Live Track dashboard shows (backlog 413).
 * It names no module, so whatever is installed appears, and a module added later appears without an edit.
 */
import { LIVE_TRACK_SOURCE } from "./LiveTrackDefaults.js";
import { metresBetween } from "./EntityFilter.js";

/** Open on the home when something tracked is this near; otherwise fit the map to what is tracked. */
const NEAR_HOME_M = 300000;
const HOME_ZOOM = 9;

/**
 * @param {object} hass
 * @returns {boolean} whether any Live Track object is within NEAR_HOME_M of the home
 */
function tracksNearHome(hass) {
  const { latitude, longitude } = hass?.config ?? {};
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  let any = false;
  for (const id in hass?.states ?? {}) {
    const a = hass.states[id]?.attributes;
    if (typeof a?.source !== "string" || !a.source.startsWith(LIVE_TRACK_SOURCE)) continue;
    if (!Number.isFinite(a.latitude) || !Number.isFinite(a.longitude)) continue;
    any = true;
    if (metresBetween(latitude, longitude, a.latitude, a.longitude) <= NEAR_HOME_M) return true;
  }
  return !any; // nothing tracked yet: the home is the only sensible place to look
}

/**
 * @param {object} hass
 * @returns {object} a card config
 */
export function liveTrackMapConfig(hass) {
  const c = {
    type: "custom:live-track-map-card",
    entity_filter: {
      include: [
        { domain: "geo_location", attributes: { source: `${LIVE_TRACK_SOURCE}*` } },
        // People and their devices are context: the map never zooms out to fit someone who is away.
        { domain: "person", options: { size: 44, position_transition: "auto", focus_on_fit: false } },
        { domain: "device_tracker", has_position: true, away_from_person_m: 100, options: { size: 44, position_transition: "auto", focus_on_fit: false } },
        { entity_id: "zone.home", options: { size: 36, focus_on_fit: false } },
      ],
      exclude: [{ state: "unavailable" }],
    },
  };
  if (tracksNearHome(hass)) {
    c.x = hass.config.latitude;
    c.y = hass.config.longitude;
    c.zoom = HOME_ZOOM;
  }
  return c;
}
