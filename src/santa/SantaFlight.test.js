import { describe, expect, it } from "@jest/globals";
import { STOPS, HOME, LANDING_S } from "./santaRoute.js";
import { santaAt, isFlying, flightOf, along, MAX_TILT_DEG } from "./SantaFlight.js";

const T0 = Date.UTC(2026, 11, 24, 10);
const at = (s) => santaAt(T0 + s * 1000);
const km = (a, b) => {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
};

describe("santaRoute", () => {
  it("is in order, on the globe, and home after the last stop", () => {
    expect(STOPS.length).toBe(500);
    let t = 0;
    for (const [name, lat, lng, arrives, leaves] of STOPS) {
      expect(name).toMatch(/\S/);
      expect(Math.abs(lat)).toBeLessThan(85);
      expect(Math.abs(lng)).toBeLessThanOrEqual(180);
      expect(arrives).toBeGreaterThan(t);
      expect(leaves).toBeGreaterThan(arrives);
      t = leaves;
    }
    expect(LANDING_S).toBeGreaterThan(t);
  });

  it.each([
    ["Kiritimati", 14], ["Chatham Islands", 13.75], ["Tokyo", 9], ["Kathmandu", 5.75], ["Kyiv", 2], ["Kharkiv", 2], ["Odesa", 2], ["Lviv", 2],
    ["Copenhagen", 1], ["London", 0], ["Nuuk", -2], ["New York City", -5], ["Chicago", -6], ["Honolulu", -10],
  ])("%s is reached in the first hour of 25 December, its own time", (name, offset) => {
    const [, , , arrives] = STOPS.find((s) => s[0] === name);
    const local = new Date(T0 + arrives * 1000 + offset * 3600000);
    expect([local.getUTCDate(), local.getUTCHours()]).toEqual([25, 0]);
  });
});

describe("santaAt", () => {
  it("is out from take-off to landing and at no other time, every year", () => {
    expect(at(-0.001)).toBeNull();
    expect(at(LANDING_S)).toBeNull();
    expect(at(LANDING_S - 1)).not.toBeNull();
    expect(santaAt(Date.UTC(2026, 6, 1))).toBeNull();
    for (const y of [2026, 2027, 2028, 2040]) {
      expect(isFlying(Date.UTC(y, 11, 24, 9, 59, 59))).toBe(false);
      expect(isFlying(Date.UTC(y, 11, 24, 10))).toBe(true);
      expect(flightOf(Date.UTC(y, 11, 25)).takeoff).toBe(Date.UTC(y, 11, 24, 10));
    }
  });

  it("starts and ends at home", () => {
    expect(at(0)).toMatchObject({ last: "North Pole", next: "Kiritimati", home: false });
    expect(km(at(0), { lat: HOME[1], lng: HOME[2] })).toBeLessThan(1);
    const end = at(LANDING_S - 0.01);
    expect(end).toMatchObject({ next: "North Pole", home: true });
    expect(km(end, { lat: HOME[1], lng: HOME[2] })).toBeLessThan(1);
  });

  it("stands on every stop while he is there, and names the next", () => {
    STOPS.forEach(([name, lat, lng, arrives, leaves], i) => {
      const s = at((arrives + leaves) / 2);
      expect(s).toMatchObject({ lat, lng, stopped: true, tilt: 0, last: name, next: STOPS[i + 1]?.[0] ?? "North Pole" });
    });
  });

  it("never jumps: every second of the flight joins the one before, the date line included", () => {
    let prev = at(0), worst = 0;
    for (let t = 1; t < LANDING_S; t++) {
      const s = at(t);
      worst = Math.max(worst, km(prev, s));
      if (Math.abs(s.tilt) > MAX_TILT_DEG || !Number.isFinite(s.lat + s.lng + s.tilt)) throw new Error(`bad at ${t}`);
      prev = s;
    }
    expect(worst).toBeLessThan(60);
  });

  it("faces the way he flies on every leg", () => {
    STOPS.slice(0, -1).forEach(([, , lng, , leaves], i) => {
      const [, , next, arrives] = STOPS[i + 1];
      const d = ((next - lng + 540) % 360) - 180;
      if (Math.abs(d) > 0.5) expect([i, at((leaves + arrives) / 2).west]).toEqual([i, d < 0]);
    });
  });

  it("is on the roof at a stop, at his full height mid-leg, and climbs and comes down without a step", () => {
    STOPS.slice(0, -1).forEach(([, , , arrives, leaves], i) => {
      expect(at((arrives + leaves) / 2).high).toBe(0);
      expect(at((leaves + STOPS[i + 1][3]) / 2).high).toBe(1);
      expect(at(leaves + 0.1).high).toBeLessThan(0.01);
      expect(at(STOPS[i + 1][3] - 0.1).high).toBeLessThan(0.01);
    });
  });

  it("goes nose down southward and nose up northward", () => {
    const leg = (a, b) => { const i = STOPS.findIndex((s, k) => s[0] === a && STOPS[k + 1]?.[0] === b); expect(i).toBeGreaterThan(-1); return at((STOPS[i][4] + STOPS[i + 1][3]) / 2); };
    expect(leg("Qaqortoq", "Grytviken").tilt).toBe(MAX_TILT_DEG);
    expect(leg("Santiago", "St. John's").tilt).toBe(-MAX_TILT_DEG);
  });
});

describe("along", () => {
  it("crosses the date line the short way", () => {
    const [lat, lng] = along([0, 179], [0, -179], 0.5);
    expect(lat).toBeCloseTo(0);
    expect(Math.abs(lng)).toBeCloseTo(180);
  });
  it("stays put between two equal points", () => expect(along([10, 20], [10, 20], 0.4)).toEqual([10, 20]));
});
