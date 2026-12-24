import { TAKEOFF_UTC, HOME, LANDING_S, STOPS } from "./santaRoute.js";

/**
 * Where Santa is: a pure function of the clock, so every card in the world shows him in the same place. No feed, no
 * network, no state. The route repeats every year from 10:00 UTC on 24 December (santaRoute.js).
 */

const RAD = Math.PI / 180;
/** The steepest the team climbs or dives on the map, degrees. */
export const MAX_TILT_DEG = 25;
/** How long he takes to climb to his full height, and to come down from it, seconds (a quarter of a shorter leg). */
export const CLIMB_S = 15;

/**
 * This year's flight.
 * @param {number} now ms since the epoch
 * @returns {{takeoff: number, landing: number}} ms since the epoch
 */
export function flightOf(now) {
  const [month, day, hour] = TAKEOFF_UTC;
  const takeoff = Date.UTC(new Date(now).getUTCFullYear(), month, day, hour);
  return { takeoff, landing: takeoff + LANDING_S * 1000 };
}

/**
 * @param {number} now ms since the epoch
 * @returns {boolean} whether he is out
 */
export function isFlying(now) {
  const { takeoff, landing } = flightOf(now);
  return now >= takeoff && now < landing;
}

/**
 * A point on the great circle from a to b. It crosses the date line and the pole as the globe does.
 * @param {number[]} a latitude, longitude
 * @param {number[]} b latitude, longitude
 * @param {number} f 0 at a, 1 at b
 * @returns {number[]} latitude, longitude in [-180, 180]
 */
export function along(a, b, f) {
  const vec = ([lat, lng]) => [Math.cos(lat * RAD) * Math.cos(lng * RAD), Math.cos(lat * RAD) * Math.sin(lng * RAD), Math.sin(lat * RAD)];
  const p = vec(a), q = vec(b);
  const w = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (w < 1e-9) return [a[0], a[1]];
  const s = Math.sin((1 - f) * w) / Math.sin(w), t = Math.sin(f * w) / Math.sin(w);
  const [x, y, z] = [0, 1, 2].map((i) => s * p[i] + t * q[i]);
  return [Math.atan2(z, Math.hypot(x, y)) / RAD, Math.atan2(y, x) / RAD];
}

/**
 * @param {number[]} a latitude, longitude
 * @param {number[]} b latitude, longitude
 * @returns {number} the first bearing from a to b, radians clockwise from north
 */
function bearing(a, b) {
  const dl = (b[1] - a[1]) * RAD;
  return Math.atan2(
    Math.sin(dl) * Math.cos(b[0] * RAD),
    Math.cos(a[0] * RAD) * Math.sin(b[0] * RAD) - Math.sin(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.cos(dl),
  );
}

/** Every stop, home at both ends: [name, latitude, longitude, arrives, leaves]. */
const LEGS = [[...HOME, 0, 0], ...STOPS, [...HOME, LANDING_S, LANDING_S]];

/**
 * @param {number} now ms since the epoch
 * @returns {{lat: number, lng: number, west: boolean, tilt: number, stopped: boolean, high: number, last: string, next: string, arrives: number, home: boolean}|null}
 *   null while he is not out. `tilt` is degrees nose-down; `high` 0 on a roof to 1 at his full height; `arrives` the next stop's time in ms; `home` that it is home
 */
export function santaAt(now) {
  if (!isFlying(now)) return null;
  const { takeoff } = flightOf(now);
  const t = (now - takeoff) / 1000;
  // The last stop he has reached.
  let lo = 0, hi = LEGS.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (LEGS[mid][3] <= t) lo = mid; else hi = mid - 1;
  }
  const from = LEGS[lo], to = LEGS[lo + 1];
  const a = [from[1], from[2]], b = [to[1], to[2]];
  const stopped = t < from[4];
  const share = stopped ? 0 : (t - from[4]) / (to[3] - from[4]);
  const f = share * share * (3 - 2 * share); // gentle away from a roof and onto the next
  const at = stopped ? a : along(a, b, f);
  const course = stopped || f > 0.999 ? bearing(a, b) : bearing(at, b);
  const climb = Math.min(CLIMB_S, (to[3] - from[4]) / 4);
  const up = stopped ? 0 : Math.min(1, (t - from[4]) / climb, (to[3] - t) / climb);
  // At a stop the team already looks the way it will leave. One facing a leg: he never flips in mid-air.
  const west = Math.sin(bearing(a, b)) < 0;
  const down = Math.atan2(-Math.cos(course), Math.abs(Math.sin(course))) / RAD;
  return {
    lat: at[0], lng: at[1], west, stopped,
    tilt: stopped ? 0 : Math.min(MAX_TILT_DEG, Math.max(-MAX_TILT_DEG, down)),
    high: up * up * (3 - 2 * up),
    last: from[0], next: to[0], arrives: takeoff + to[3] * 1000, home: lo + 1 === LEGS.length - 1,
  };
}
