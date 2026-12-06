import { afterEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("leaflet", () => {
  class Polyline {
    constructor(latlngs, opts) {
      this.latlngs = latlngs;
      this.opts = { ...opts };
      this.map = null;
    }
    addTo(map) { this.map = map; map.added.push(this); return this; }
    remove() { if (this.map) this.map.removed.push(this); this.map = null; }
    setLatLngs(l) { this.latlngs = l; }
    setStyle(s) { Object.assign(this.opts, s); }
  }
  return { Polyline };
});

import { DEST_STYLE, FADE_TICK_MS, LINE_COLOR_DEFAULT, MarkerLines, TRAIL_POINTS_MAX, TRAIL_STYLE, destinationOf,
  fadeFactor, fadeOf, fadingCount, lineColor, trailOf } from "./MarkerLines.js";

// 06_MAP_CONTRACT.md D4k (2026-12-06): a trail, a dashed destination line and a fade drawn from two instants.
const T0 = Date.parse("2027-01-15T08:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const map = () => ({ added: [], removed: [] });
/**
 * A stand-in Leaflet marker that records its `move` listeners and its opacity.
 * @param {{lat: number, lng: number}} at
 * @returns {object}
 */
function marker(at = { lat: 50, lng: 30 }) {
  const handlers = {};
  return {
    at, opacity: 1,
    getLatLng() { return this.at; },
    setOpacity(o) { this.opacity = o; },
    on: jest.fn((ev, fn) => { handlers[ev] = fn; }),
    off: jest.fn((ev) => { delete handlers[ev]; }),
    move(to) { this.at = to; handlers.move?.({ latlng: to }); },
    handlers,
  };
}
const fade = (fromS, untilS, min = 0.2) => ({ from: iso(T0 + fromS * 1000), until: iso(T0 + untilS * 1000), min });

afterEach(() => jest.useRealTimers());

describe("reading the attributes", () => {
  it("trailOf: well-formed pairs only, the newest TRAIL_POINTS_MAX, none when empty", () => {
    expect(trailOf([[49, 30], [49.5, "x"], [91, 0], null, [49.6, 30.1, 5]])).toEqual([[49, 30], [49.6, 30.1]]);
    expect(trailOf([])).toBeNull();
    expect(trailOf("x")).toBeNull();
    const long = Array.from({ length: TRAIL_POINTS_MAX + 5 }, (_, i) => [10 + i * 0.01, 20]);
    expect(trailOf(long)).toHaveLength(TRAIL_POINTS_MAX);
    expect(trailOf(long)[0]).toEqual(long[5]);
  });

  it("destinationOf and lineColor", () => {
    expect(destinationOf([50.4, 30.5])).toEqual([50.4, 30.5]);
    for (const v of [null, [50], ["50", 30], [100, 0], "x"]) expect(destinationOf(v)).toBeNull();
    expect(lineColor({ marker_trail_color: "#0B77C2" })).toBe("#0B77C2");
    for (const c of ["red", "#123", 5, undefined]) expect(lineColor({ marker_trail_color: c })).toBe(LINE_COLOR_DEFAULT);
  });

  it("fadeOf: two instants that parse, `until` not before `from`, a floor from 0 to 1", () => {
    expect(fadeOf(fade(300, 3600))).toEqual({ from: T0 + 300000, until: T0 + 3600000, min: 0.2 });
    expect(fadeOf(fade(120, 120))).toEqual({ from: T0 + 120000, until: T0 + 120000, min: 0.2 });
    for (const v of [null, [], fade(600, 300), fade(0, 10, 1.5), fade(0, 10, "0.2"), { from: "soon", until: iso(T0), min: 0.2 }]) {
      expect(fadeOf(v)).toBeNull();
    }
  });

  it("fadeFactor: full, then a straight line down to the floor, then the floor", () => {
    const f = fadeOf(fade(300, 3600));
    expect(fadeFactor(f, T0)).toBe(1);
    expect(fadeFactor(f, T0 + 300000)).toBe(1);
    expect(fadeFactor(f, T0 + 1950000)).toBeCloseTo(0.6, 9);
    expect(fadeFactor(f, T0 + 3600000)).toBe(0.2);
    expect(fadeFactor(f, T0 + 9e6)).toBe(0.2);
    expect(fadeFactor(fadeOf(fade(120, 120)), T0 + 120001)).toBe(0.2);
    expect(fadeFactor(null, T0)).toBe(1);
  });
});

describe("the lines", () => {
  it("a thin trail from its oldest point to the marker as drawn; a dashed line to the destination; one colour", () => {
    const m = map(), l = new MarkerLines();
    l.sync(m, marker(), { marker_trail: [[49, 29], [49.5, 29.5]], marker_destination: [51, 31], marker_trail_color: "#0B77C2" }, T0);
    expect(m.added).toHaveLength(2);
    expect(l.trail.latlngs).toEqual([[49, 29], [49.5, 29.5], [50, 30]]);
    expect(l.trail.opts).toEqual({ ...TRAIL_STYLE, color: "#0B77C2" });
    expect(l.dest.latlngs).toEqual([[50, 30], [51, 31]]);
    expect(l.dest.opts).toEqual({ ...DEST_STYLE, color: "#0B77C2" });
    expect(TRAIL_STYLE.interactive).toBe(false);
    expect(DEST_STYLE.interactive).toBe(false);
    expect(DEST_STYLE.dashArray).toBeTruthy();
    expect(TRAIL_STYLE.weight).toBe(1.5);
  });

  it("both follow the marker as it is drawn, slides included", () => {
    const m = map(), l = new MarkerLines(), mk = marker();
    l.sync(m, mk, { marker_trail: [[49, 29]], marker_destination: [51, 31] }, T0);
    mk.move({ lat: 50.2, lng: 30.3 });
    expect(l.trail.latlngs).toEqual([[49, 29], [50.2, 30.3]]);
    expect(l.dest.latlngs).toEqual([[50.2, 30.3], [51, 31]]);
  });

  it("listens on a canvas marker's own DOM marker", () => {
    const m = map(), l = new MarkerLines(), dom = marker();
    l.sync(m, { dom, getLatLng: () => dom.getLatLng() }, { marker_trail: [[49, 29]] }, T0);
    dom.move({ lat: 49.9, lng: 30.1 });
    expect(l.trail.latlngs.at(-1)).toEqual([49.9, 30.1]);
  });

  it("each line goes when it stops being published; nothing published removes both and stops listening", () => {
    const m = map(), l = new MarkerLines(), mk = marker();
    l.sync(m, mk, { marker_trail: [[49, 29]], marker_destination: [51, 31] }, T0);
    const dest = l.dest;
    l.sync(m, mk, { marker_trail: [[49, 29], [49.1, 29.1]] }, T0);
    expect(l.dest).toBeNull();
    expect(m.removed).toEqual([dest]);
    expect(l.trail.latlngs).toHaveLength(3);
    l.sync(m, mk, {}, T0);
    expect(l.trail).toBeNull();
    expect(mk.handlers.move).toBeUndefined();
  });

  it("no map or no marker: nothing drawn; remove() is safe twice", () => {
    const l = new MarkerLines();
    l.sync(null, marker(), { marker_trail: [[49, 29]] }, T0);
    expect(l.trail).toBeNull();
    const m = map();
    l.sync(m, null, { marker_trail: [[49, 29]] }, T0);
    expect(m.added).toHaveLength(0);
    l.sync(m, marker(), { marker_trail: [[49, 29]] }, T0);
    l.remove();
    l.remove();
    expect(m.removed).toHaveLength(1);
  });
});

describe("the fade", () => {
  it("the picture and both lines together, from the two instants", () => {
    const m = map(), l = new MarkerLines(), mk = marker();
    const attrs = { marker_trail: [[49, 29]], marker_destination: [51, 31], marker_fade: fade(300, 3600) };
    l.sync(m, mk, attrs, T0 + 1950000);
    expect(mk.opacity).toBeCloseTo(0.6, 9);
    expect(l.trail.opts.opacity).toBeCloseTo(TRAIL_STYLE.opacity * 0.6, 9);
    expect(l.dest.opts.opacity).toBeCloseTo(DEST_STYLE.opacity * 0.6, 9);
    l.remove();
    expect(mk.opacity).toBe(1);
  });

  it("re-evaluated on one clock, with no new state", () => {
    jest.useFakeTimers();
    jest.setSystemTime(T0 + 300000);
    const m = map(), l = new MarkerLines(), mk = marker();
    l.sync(m, mk, { marker_fade: fade(300, 3600) });
    expect(mk.opacity).toBe(1);
    expect(fadingCount()).toBe(1);
    jest.setSystemTime(T0 + 3600000);
    jest.advanceTimersByTime(FADE_TICK_MS);
    expect(mk.opacity).toBe(0.2);
    l.remove();
    expect(fadingCount()).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("a fade alone needs no line; when it stops, the picture is back to full", () => {
    const m = map(), l = new MarkerLines(), mk = marker();
    l.sync(m, mk, { marker_fade: fade(0, 10) }, T0 + 20000);
    expect(m.added).toHaveLength(0);
    expect(mk.opacity).toBe(0.2);
    l.sync(m, mk, { marker_trail: [[49, 29]] }, T0 + 20000);
    expect(mk.opacity).toBe(1);
    expect(fadingCount()).toBe(0);
    l.remove();
  });

  it("no fade: the picture's opacity is never touched", () => {
    const m = map(), l = new MarkerLines(), mk = marker();
    mk.opacity = 0.5;
    l.sync(m, mk, { marker_trail: [[49, 29]] }, T0);
    l.remove();
    expect(mk.opacity).toBe(0.5);
  });
});
