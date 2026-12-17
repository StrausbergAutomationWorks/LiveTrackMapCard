/**
 * An aircraft's own click box (06_MAP_CONTRACT.md D4l): what the integration knows, in one place, photo or not.
 *
 * Home Assistant's dialog for a `geo_location` shows its distance and its history and keeps every attribute behind its
 * menu, so a click on an aircraft without a photo told the viewer nothing about it. Every aircraft answers a click with
 * this box now: the flight, the route with its time and airports, then the type, registration, operator, hex code,
 * altitude, speed and the rest, then the photo (D4g, D4i) and "Details", which opens that dialog.
 *
 * Only published attributes are shown, and an absent one leaves no row. Feed text is escaped.
 */
import { airportLines, detailLine, flightText, registrationText, sourceText, typeText } from "./HoverLabel.js";
import { escapeHtml } from "./InfoPopup.js";

const FT_PER_M = 3.28084;
const KMH_PER_KT = 1.852;
const LEVEL_MS = 2.5;                                  // under about 500 ft a minute is level
const POINTS16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const whole = (v) => Math.round(v).toLocaleString("en-US");

/**
 * The altitude as pilots and as everyone else read it, and which way it is going.
 * @param {object} a attributes
 * @returns {string|null}
 */
function altitudeText(a) {
  const m = num(a?.altitude_m);
  if (m === null) return null;
  const rate = num(a?.vertical_rate_ms);
  const way = str(a?.climb_status) ?? (rate === null ? null : rate > LEVEL_MS ? "climbing" : rate < -LEVEL_MS ? "descending" : "level");
  return `${whole(m * FT_PER_M)} ft (${whole(m)} m)${way ? `, ${way}` : ""}`;
}

/**
 * How this viewer's Home Assistant writes a time of day: their 12 or 24 hour choice, and the server's zone when they
 * chose it. Anything not chosen is the browser's.
 * @param {object} hass
 * @returns {object} Intl.DateTimeFormat options
 */
export function clockOptions(hass) {
  const out = {}, locale = hass?.locale;
  if (locale?.time_format === "12") out.hour12 = true;
  if (locale?.time_format === "24") out.hourCycle = "h23";
  if (locale?.time_zone === "server" && str(hass?.config?.time_zone)) out.timeZone = hass.config.time_zone;
  return out;
}

/**
 * @param {*} iso an instant
 * @param {object} options clockOptions
 * @returns {string|null} its time of day
 */
function clock(iso, options) {
  const t = typeof iso === "string" ? Date.parse(iso) : NaN;
  return Number.isFinite(t)
    ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", ...options }) : null;
}

/**
 * The box's rows: what is known, in order, as plain text.
 * @param {object} a attributes
 * @param {object} [options] clockOptions
 * @returns {[string, string][]}
 */
export function aircraftRows(a, options = {}) {
  const code = str(a?.aircraft_type), type = typeText(a);
  const speed = num(a?.speed_kmh), course = num(a?.course_deg) ?? num(a?.heading_deg);
  const callsign = str(a?.callsign), hex = str(a?.identity);
  return [
    ["Type", type && code && !type.includes(code) ? `${type} (${code})` : type],
    ["Registration", registrationText(a)],
    ["Operator", str(a?.operator) ?? str(a?.airline_short)],
    ["Call sign", callsign && callsign !== flightText(a) ? callsign : null],
    ["Hex code", hex && (a?.identity_hidden === true ? `${hex.toUpperCase()} (temporary, for privacy)` : hex.toUpperCase())],
    ["Altitude", altitudeText(a)],
    ["Speed", speed === null ? null : `${whole(speed / KMH_PER_KT)} kt (${whole(speed)} km/h)`],
    ["Direction", course === null ? null
      : `${POINTS16[Math.round((((course % 360) + 360) % 360) / 22.5) % 16]} (${Math.round(((course % 360) + 360) % 360)}°)`],
    ["Squawk", str(a?.squawk)],
    ["Last heard", clock(a?.last_seen ?? a?.observed_at, options)],
  ].filter((r) => r[1]);
}

/**
 * The box above its photo, as HTML, every text escaped.
 * @param {object} a attributes
 * @param {string} title the hover box's first line
 * @param {number} nowMs epoch milliseconds
 * @param {object} [options] clockOptions
 * @returns {string}
 */
export function aircraftHtml(a, title, nowMs, options = {}) {
  const line = detailLine(a, nowMs), names = airportLines(a), source = sourceText(a);
  const route = line ? `<div class="ltmc-route"><b>${escapeHtml(line)}</b>`
    + names.map((n) => `<br>${escapeHtml(n)}`).join("")
    + (source ? `<div class="ltmc-route-source">Route from ${escapeHtml(source)}</div>` : "") + `</div>` : "";
  const rows = aircraftRows(a, options).map(([k, v]) => `<tr><th>${k}</th><td>${escapeHtml(v)}</td></tr>`).join("");
  return `<div class="ltmc-aircraft"><div class="ltmc-title">${escapeHtml(title)}</div>${route}`
    + (rows ? `<table>${rows}</table>` : "") + `</div>`;
}
