/**
 * @jest-environment jsdom
 */
import { describe, expect, it } from "@jest/globals";
import Strategy from "./LiveTrackDashboardStrategy.js";
import { liveTrackMapConfig } from "../util/LiveTrackMap.js";
import EntityFilter, { parseEntityFilter } from "../util/EntityFilter.js";

const ship = (latitude, longitude, source = "live_track_ships") => ({ state: "5", attributes: { source, latitude, longitude } });
const hass = (states) => ({ config: { latitude: -33.9, longitude: 151.2 }, states });

describe("the Live Track dashboard", () => {
  it("has the map in a panel view and the filters in a second", async () => {
    const d = await Strategy.generate({ type: "custom:live-track" }, hass({}));
    expect(d.title).toBe("Live Track");
    expect(d.views.map((v) => [v.path, v.type, v.cards.map((c) => c.type)])).toEqual([
      ["map", "panel", ["custom:live-track-map-card"]], ["filters", undefined, ["custom:live-track-map-filter-card"]]]);
  });
  it("takes map options over its own, but stays this card; filters: false drops the view", async () => {
    const d = await Strategy.generate({ map: { zoom: 5, theme_mode: "dark", type: "map" }, filters: false }, hass({}));
    expect(d.views).toHaveLength(1);
    expect(d.views[0].cards[0]).toMatchObject({ type: "custom:live-track-map-card", zoom: 5, theme_mode: "dark" });
  });
  it("survives odd options and a bare hass", async () => {
    for (const c of [undefined, null, { map: "x" }, { map: [1] }]) await expect(Strategy.generate(c, {})).resolves.toHaveProperty("views");
  });
  it("is never run again because the entity registry changed: every arriving ship changes it", () => {
    expect(Strategy.shouldRegenerate({}, { entities: 1 }, { entities: 2 })).toBe(false);
    expect(Strategy.registryDependencies).toEqual([]);
  });
});

describe("where the map opens", () => {
  it("at home when something tracked is near, or nothing is tracked yet", () => {
    for (const s of [{}, { "geo_location.a": ship(-33.8, 151.3) }]) expect(liveTrackMapConfig(hass(s))).toMatchObject({ x: -33.9, y: 151.2, zoom: 9 });
  });
  it("on what is tracked when all of it is far away", () => {
    const c = liveTrackMapConfig(hass({ "geo_location.a": ship(41.7, -87.5), "geo_location.q": ship(-33.9, 151.2, "usgs") }));
    expect(c).not.toHaveProperty("x");
    expect(c).not.toHaveProperty("zoom");
  });
});

it("the filter is valid and picks Live Track's own, whatever is installed, and no other source", () => {
  const f = new EntityFilter(parseEntityFilter(liveTrackMapConfig(hass({})).entity_filter));
  f.update({ "geo_location.a": ship(1, 1), "geo_location.b": ship(1, 1, "live_track_future"), "geo_location.q": ship(1, 1, "usgs"),
    "geo_location.gone": { state: "unavailable", attributes: { source: "live_track_ships" } }, "zone.home": { state: "0", attributes: {} }, "zone.work": { state: "0", attributes: {} } });
  expect(f.entries().map((e) => e.entity)).toEqual(["geo_location.a", "geo_location.b", "zone.home"]);
});
