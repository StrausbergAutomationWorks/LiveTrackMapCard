import { describe, expect, it } from "@jest/globals";
import { liveTrackDefaults, withLiveTrackDefaults } from "./LiveTrackDefaults.js";
import EntityFilter, { parseEntityFilter } from "./EntityFilter.js";

const st = (attributes, state = "5") => ({ state, attributes });
const PIC = { color: "transparent", position_transition: "auto", rotation_attribute: "icon_rotation_deg", rotation_transition: 3 };
const LAB = { attribute: "marker_label", display: "attribute", position_transition: "auto" };
const ARROW = { ...LAB, arrow_attribute: "icon_rotation_deg", rotation_transition: 3 };

// The live map's rules, read from the dashboard 2026-12-27: with no option written, the card must draw the same.
const LIVE = [
  [{ source: "live_track_aircraft", marker_shape: "pill" }, { ...LAB, size: 28 }],
  [{ source: "live_track_aircraft" }, { ...PIC, size: 60 }],
  [{ source: "live_track_salt" }, { ...PIC, size: 60 }],
  [{ source: "live_track_ships" }, { ...PIC, size: 60 }],
  [{ source: "live_track_intercity_rail", operator: "brightline" }, { ...ARROW, size: 28 }],
  [{ source: "live_track_intercity_rail", marker_shape: "pill" }, { ...ARROW, size: 28 }],
  [{ source: "live_track_intercity_rail", marker_shape: "bus" }, { ...ARROW, size: 28 }],
  [{ source: "live_track_intercity_rail", operator: "amtrak", marker_shape: "star" }, { ...ARROW, size: 46 }],
  [{ source: "live_track_other", map_layer: "air_warfare" }, { ...PIC, size: 36 }],
  [{ source: "live_track_commuter_rail" }, { ...ARROW, size: 28 }],
  [{ source: "live_track_weather" }, { ...ARROW, size: 28 }],
  [{ source: "live_track_something_new" }, { ...ARROW, size: 28 }],
  // Live Track Transit: a ferry is a picture that turns, everything else a label (the live map's rule of 2026-12-28).
  [{ source: "live_track_transit", map_layer: "water" }, { ...ARROW, size: 60, rotation_attribute: "icon_rotation_deg" }],
  [{ source: "live_track_transit", map_layer: "rail", marker_shape: "square" }, { ...ARROW, size: 28 }],
  [{ source: "live_track_transit", map_layer: "road" }, { ...ARROW, size: 28 }],
  [{ source: "live_track_transit" }, { ...ARROW, size: 28 }],
  [{ source: "live_track_something_new", map_layer: "water" }, { ...ARROW, size: 28 }],
];

describe("liveTrackDefaults", () => {
  it.each(LIVE)("%j is drawn as on the live map", (attrs, want) => {
    expect(liveTrackDefaults(st(attrs))).toEqual(want);
  });
  it("leaves everything else alone", () => {
    for (const a of [{}, { source: "geo_json_events" }, { source: "gps" }, { source: 5 }, undefined]) expect(liveTrackDefaults({ attributes: a })).toBeNull();
    expect(liveTrackDefaults(undefined)).toBeNull();
  });
});

describe("in entity_filter", () => {
  const filter = (options) => new EntityFilter(parseEntityFilter({ include: [{ domain: "geo_location", ...(options ? { options } : {}) }] }));
  const ship = st({ source: "live_track_ships" });

  it("a rule without options draws a ship as the live map does (the Ships README's rule)", () => {
    const f = filter();
    f.update({ "geo_location.a": ship });
    expect(f.entries()).toEqual([{ ...PIC, size: 60, entity: "geo_location.a" }]);
  });
  it("a written option wins, one by one", () => {
    const f = filter({ size: 40, color: "#112233" });
    f.update({ "geo_location.a": ship });
    expect(f.entries()[0]).toEqual({ ...PIC, size: 40, color: "#112233", entity: "geo_location.a" });
  });
  it("a ferry keeps its route tag's own colours: no color is written for it", () => {
    const f = filter();
    f.update({ "geo_location.f": st({ source: "live_track_transit", map_layer: "water" }) });
    expect(f.entries()[0]).toMatchObject({ size: 60, rotation_attribute: "icon_rotation_deg", attribute: "marker_label" });
    expect(f.entries()[0]).not.toHaveProperty("color");
  });
  it("the live map's ferry rule, which names no arrow_attribute, keeps its tag on the side the ferry is heading", () => {
    const f = filter({ ...LAB, size: 60, rotation_attribute: "icon_rotation_deg", rotation_transition: 3 });
    f.update({ "geo_location.f": st({ source: "live_track_transit", map_layer: "water" }) });
    expect(f.entries()[0]).toMatchObject({ arrow_attribute: "icon_rotation_deg", rotation_attribute: "icon_rotation_deg" });
  });
  it("another integration's entity gets nothing", () => {
    const f = filter();
    f.update({ "geo_location.q": st({ source: "usgs" }) });
    expect(f.entries()).toEqual([{ entity: "geo_location.q" }]);
  });
  it("the look follows the entity, and the entry stays the same object while it does not change", () => {
    const f = filter();
    f.update({ "geo_location.a": st({ source: "live_track_aircraft" }) });
    const first = f.entries()[0], v = f.version;
    expect(f.update({ "geo_location.a": st({ source: "live_track_aircraft" }, "6") })).toBe(false);
    expect(f.entries()[0]).toBe(first);
    expect(f.version).toBe(v);
    expect(f.update({ "geo_location.a": st({ source: "live_track_aircraft", marker_shape: "pill" }) })).toBe(true);
    expect(f.entries()[0]).toEqual({ ...LAB, size: 28, entity: "geo_location.a" });
  });
});

describe("withLiveTrackDefaults (entities: lists)", () => {
  const states = { "geo_location.a": st({ source: "live_track_ships" }), "person.x": st({ source: "device_tracker.y" }) };
  it("fills a plain id and a mapping, and keeps what is written", () => {
    expect(withLiveTrackDefaults("geo_location.a", states)).toEqual({ ...PIC, size: 60, entity: "geo_location.a" });
    expect(withLiveTrackDefaults({ entity: "geo_location.a", size: 20 }, states)).toMatchObject({ size: 20, color: "transparent" });
  });
  it("returns anything else untouched", () => {
    const p = { entity: "person.x" };
    expect(withLiveTrackDefaults(p, states)).toBe(p);
    expect(withLiveTrackDefaults("geo_location.gone", states)).toBe("geo_location.gone");
    expect(withLiveTrackDefaults(null, states)).toBeNull();
  });
});
