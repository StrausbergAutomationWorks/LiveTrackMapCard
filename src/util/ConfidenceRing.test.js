import { describe, expect, it, jest } from "@jest/globals";

jest.mock("leaflet", () => {
  class Circle {
    constructor(at, opts) {
      this.at = at;
      this.opts = opts;
      this.r = opts.radius;
      this.map = null;
    }
    addTo(map) { this.map = map; map.added.push(this); return this; }
    remove() { if (this.map) this.map.removed.push(this); this.map = null; }
    setLatLng(at) { this.at = at; }
    setRadius(r) { this.r = r; }
    getRadius() { return this.r; }
  }
  return { Circle };
});

import { ConfidenceRing, RING_STYLE, ringRadius } from "./ConfidenceRing.js";

// 06_MAP_CONTRACT.md D3, `position_confidence_m` drawn (2026-12-03): grey, inside clear, not interactive, moving
// with the marker.
const map = () => ({ added: [], removed: [] });
/**
 * A stand-in Leaflet marker that records its `move` listeners.
 * @param {{lat: number, lng: number}} at
 * @returns {object}
 */
function marker(at = { lat: 50, lng: 30 }) {
  const handlers = {};
  return {
    at,
    getLatLng() { return this.at; },
    on: jest.fn((ev, fn) => { handlers[ev] = fn; }),
    off: jest.fn((ev) => { delete handlers[ev]; }),
    move(to) { this.at = to; handlers.move?.({ latlng: to }); },
    handlers,
  };
}

describe("ringRadius", () => {
  it("a positive finite number of metres, else none", () => {
    expect(ringRadius({ position_confidence_m: 4000 })).toBe(4000);
    expect(ringRadius({ position_confidence_m: 0.5 })).toBe(0.5);
    for (const v of [0, -1, NaN, Infinity, "4000", null, undefined, true]) {
      expect(ringRadius({ position_confidence_m: v })).toBeNull();
    }
    expect(ringRadius(null)).toBeNull();
  });
});

describe("the ring", () => {
  it("grey, inside clear, not interactive", () => {
    expect(RING_STYLE).toEqual({ color: "#8A8F96", weight: 2, opacity: 0.9, fill: false, interactive: false });
    const m = map(), r = new ConfidenceRing();
    r.sync(m, marker(), 4000);
    expect(m.added).toHaveLength(1);
    expect(r.circle.opts).toEqual({ radius: 4000, ...RING_STYLE });
    expect(r.circle.at).toEqual({ lat: 50, lng: 30 });
  });

  it("follows the marker as it is drawn, slides included", () => {
    const m = map(), r = new ConfidenceRing(), mk = marker();
    r.sync(m, mk, 4000);
    mk.move({ lat: 50.1, lng: 30.2 });
    expect(r.circle.at).toEqual({ lat: 50.1, lng: 30.2 });
  });

  it("listens on a canvas marker's own DOM marker", () => {
    const m = map(), r = new ConfidenceRing(), dom = marker();
    const wrapper = { dom, getLatLng: () => dom.getLatLng() };
    r.sync(m, wrapper, 4000);
    dom.move({ lat: 49, lng: 31 });
    expect(r.circle.at).toEqual({ lat: 49, lng: 31 });
  });

  it("a new radius resizes; the same one leaves it; none removes it and stops listening", () => {
    const m = map(), r = new ConfidenceRing(), mk = marker();
    r.sync(m, mk, 4000);
    const c = r.circle;
    r.sync(m, mk, 10000);
    expect(r.circle).toBe(c);
    expect(c.r).toBe(10000);
    r.sync(m, mk, null);
    expect(r.circle).toBeNull();
    expect(m.removed).toEqual([c]);
    expect(mk.off).toHaveBeenCalledWith("move", expect.any(Function));
    expect(mk.handlers.move).toBeUndefined();
  });

  it("a new marker: the old one is let go, the new one followed", () => {
    const m = map(), r = new ConfidenceRing(), a = marker(), b = marker({ lat: 1, lng: 2 });
    r.sync(m, a, 4000);
    r.sync(m, b, 4000);
    expect(a.handlers.move).toBeUndefined();
    b.move({ lat: 3, lng: 4 });
    expect(r.circle.at).toEqual({ lat: 3, lng: 4 });
    a.move({ lat: 9, lng: 9 });
    expect(r.circle.at).toEqual({ lat: 3, lng: 4 });
  });

  it("no map or no marker: nothing drawn", () => {
    const r = new ConfidenceRing();
    r.sync(null, marker(), 4000);
    expect(r.circle).toBeNull();
    const m = map();
    r.sync(m, null, 4000);
    expect(m.added).toHaveLength(0);
  });

  it("remove() takes it off and is safe twice", () => {
    const m = map(), r = new ConfidenceRing(), mk = marker();
    r.sync(m, mk, 4000);
    r.remove();
    r.remove();
    expect(m.removed).toHaveLength(1);
    expect(r.circle).toBeNull();
  });
});
