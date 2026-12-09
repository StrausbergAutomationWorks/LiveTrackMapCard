import { describe, expect, it, jest, beforeEach } from "@jest/globals";

// 06_MAP_CONTRACT_OVERLAYS.md D12 as amended 2026-12-08: a publisher may name `zone_info_url`, a path under /api/;
// every key in `zones` is then clickable, and a click asks `<path>/<key>` once with the viewer's own sign-in. The
// popup opens at once titled with the key's event and fills when the answer comes; one answer per key for 60 s;
// never a request without a click. Precedence: live `zone_info` > `zone_info_url` > the file's `info`.
// And D12 as amended 2026-12-09: a clickable shape answers only when nothing is drawn over it under the pointer.
// Each test names the rule it pins.

jest.mock("leaflet", () => {
  const mk = (kind) => jest.fn((opts) => ({ kind, opts }));
  return {
    __esModule: true,
    default: {
      svg: mk("svg"),
      canvas: mk("canvas"),
      DomEvent: { stop: jest.fn() },
      layerGroup: jest.fn((layers, opts) => {
        const g = {
          opts, layers: [...layers],
          clearLayers: jest.fn(() => { g.layers = []; return g; }),
          addLayer: jest.fn((l) => { g.layers.push(l); return g; }),
          remove: jest.fn(() => g),
          eachLayer: jest.fn((fn) => { g.layers.forEach(fn); return g; }),
          on: jest.fn(() => g),
        };
        return g;
      }),
      geoJSON: jest.fn((data, opts) => {
        const l = { data, opts, bringToFront: jest.fn(), popup: null, handlers: {}, open: false, openedAt: null, _openPopup: () => {} };
        l.bindPopup = jest.fn((html, o) => { l.popup = { html, o }; return l; });
        l.setPopupContent = jest.fn((html) => { l.popup.html = html; return l; });
        l.openPopup = jest.fn((ll) => { l.open = true; l.openedAt = ll; l.shownOnOpen = l.popup.html; return l; });
        l.isPopupOpen = jest.fn(() => l.open);
        l.off = jest.fn(() => l);
        l.on = jest.fn((ev, fn) => { l.handlers[ev] = fn; return l; });
        return l;
      }),
    },
  };
});

import L from "leaflet";
import ShapeLayersService, {
  buildDrawList, zoneInfoUrlOf, askableKey, askPath, askedHtml, eventInfo, ANSWER_MS, INFO_POPUP,
  INFO_TITLE_MAX, INFO_TEXT_MAX, _resetShapeCache,
} from "./ShapeLayersRenderService.js";

const AREA = (x) => ({ type: "Polygon", coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 0]]] });
const LINE = { type: "LineString", coordinates: [[0, 0], [10, 1]] };
const FILE = {
  meta: {},
  shapes: { "forecast/ILZ014": AREA(0), "county/WAC045": AREA(2), "fire/HIZ328": AREA(4), "marine/line": LINE, "only/infile": AREA(6) },
  info: { "forecast/ILZ014": { title: "From the file", text: "file text" } },
};
const URL = "/api/example_publisher/zone_info";
const STYLES = { "Winter Storm Warning": { color: "#FF69B4", priority: 3 }, "Flood Watch": { color: "#2E8B57", priority: 9 }, "Red Flag Warning": { color: "#FF1493", priority: 5 } };
const ZONES = { "forecast/ILZ014": "Winter Storm Warning", "county/WAC045": "Flood Watch", "fire/HIZ328": "Red Flag Warning" };
const pub = (over = {}) => ({
  state: "3",
  attributes: { friendly_name: "Alerts", shapes_url: "/x/shapes/aaaaaaaaaaaa/z.json", zones: ZONES, styles: STYLES, zone_info_url: URL, ...over },
});
const okFetch = (json = FILE) => jest.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(json) }));
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
const overlays = () => ({ addOverlay: jest.fn(() => true), removeOverlay: jest.fn() });
const ANSWER = { title: "Winter Storm Warning, and 2 more", text: "Winter Storm Warning issued December 8\nby NWS Chicago IL" };

/**
 * A service drawn from one publisher, with a stub callApi and a clock.
 * @param {object} [o]
 * @param {object} [o.attrs] the publisher's attributes over the defaults
 * @param {Function} [o.answer] what callApi returns, given the path
 * @param {object} [o.file] the shape file
 * @returns {Promise<{svc: object, callApi: Function, clock: {t: number}, layer: Function, hass: object}>}
 */
async function drawn({ attrs = {}, answer = () => Promise.resolve(ANSWER), file = FILE } = {}) {
  const clock = { t: 1_000_000 };
  const svc = new ShapeLayersService({}, undefined, undefined, overlays(), { fetch: okFetch(file), now: () => clock.t });
  const callApi = jest.fn((method, path) => answer(path, method));
  const hass = { states: { "sensor.alerts": pub(attrs) }, callApi };
  svc.render(hass);
  await flush();
  const layer = (key) => {
    const items = buildDrawList(hass.states["sensor.alerts"].attributes, file.shapes, file.info).items;
    const i = items.findIndex((it) => it.key === key);
    return svc.publishers.get("sensor.alerts").group.layers[i];
  };
  return { svc, callApi, clock, layer, hass };
}
const click = (layer, e = {}) => layer.handlers.click({ latlng: { lat: 1, lng: 2 }, layerPoint: { x: 1, y: 1 }, containerPoint: { x: 1, y: 1 }, ...e });

let warn;
beforeEach(() => {
  _resetShapeCache();
  jest.clearAllMocks();
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});

describe("zone_info_url: the path rule (D4h's)", () => {
  it("a path under /api/ of letters, digits, _, -, / is taken", () => {
    expect(zoneInfoUrlOf({ zone_info_url: URL })).toBe(URL);
    expect(zoneInfoUrlOf({ zone_info_url: "/api/" + "a".repeat(195) })).toHaveLength(200);
  });

  it.each([
    ["no /api/", "/example_publisher/zone_info"], ["a dot-dot", "/api/x/../y"], ["a space", "/api/x y"],
    ["an empty segment", "/api/x//y"], ["a trailing slash", "/api/x/"], ["201 characters", "/api/" + "a".repeat(196)],
    ["a query", "/api/x?y=1"], ["not a string", 7], ["absent", undefined], ["empty", ""],
  ])("%s is no zone_info_url", (_why, v) => {
    expect(zoneInfoUrlOf({ zone_info_url: v })).toBeNull();
  });

  it("a key goes after the path only with the same characters, no empty segment", () => {
    for (const k of ["forecast/ILZ014", "county/WAC045", "a", "a_b-c/9"]) expect(askableKey(k)).toBe(true);
    for (const k of ["a//b", "/a", "a/", "a b", "a/../b", "a.b", "a?b", "", 3, null, "a".repeat(201)]) expect(askableKey(k)).toBe(false);
  });

  it("the request path drops /api/ and keeps the key's slash as it is, not encoded", () => {
    expect(askPath({ ask: { url: URL, key: "forecast/ILZ014" } })).toBe("example_publisher/zone_info/forecast/ILZ014");
  });
});

describe("buildDrawList: precedence live zone_info > zone_info_url > the file's info", () => {
  it("with zone_info_url every zones key carries `ask` and no file info; keys only in the file are not drawn", () => {
    const { items } = buildDrawList(pub().attributes, FILE.shapes, FILE.info);
    expect(items.map((i) => i.key).sort()).toEqual(Object.keys(ZONES).sort());
    for (const it of items) {
      expect(it.ask).toEqual({ url: URL, key: it.key });
      expect(it.info).toBeUndefined();
    }
  });

  it("a live zone_info entry wins: info, no ask; an invalid entry leaves the ask", () => {
    const attrs = pub({ zone_info: { "forecast/ILZ014": { title: "Live" }, "county/WAC045": { title: "  " } } }).attributes;
    const byKey = Object.fromEntries(buildDrawList(attrs, FILE.shapes, FILE.info).items.map((i) => [i.key, i]));
    expect(byKey["forecast/ILZ014"].info).toEqual({ title: "Live", text: "" });
    expect(byKey["forecast/ILZ014"].ask).toBeUndefined();
    expect(byKey["county/WAC045"].ask).toEqual({ url: URL, key: "county/WAC045" });
  });

  it("an invalid zone_info_url is absent: the file's info as before, nothing asked", () => {
    const { items } = buildDrawList(pub({ zone_info_url: "/example_publisher/zone_info" }).attributes, FILE.shapes, FILE.info);
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(byKey["forecast/ILZ014"].info).toEqual({ title: "From the file", text: "file text" });
    expect(items.every((i) => !("ask" in i))).toBe(true);
  });

  it("a key that cannot follow the path is asked nothing and keeps the file's info", () => {
    const shapes = { ...FILE.shapes, "odd key": AREA(8) };
    const infos = { "odd key": { title: "Odd" } };
    const { items } = buildDrawList(pub({ zones: { "odd key": "Flood Watch" } }).attributes, shapes, infos);
    expect(items[0].ask).toBeUndefined();
    expect(items[0].info).toEqual({ title: "Odd", text: "" });
  });

  it("drawing order is unchanged by zone_info_url", () => {
    const plain = buildDrawList(pub({ zone_info_url: undefined }).attributes, FILE.shapes).items.map((i) => i.key);
    const asked = buildDrawList(pub().attributes, FILE.shapes).items.map((i) => i.key);
    expect(asked).toEqual(plain);
    expect(asked).toEqual(["county/WAC045", "fire/HIZ328", "forecast/ILZ014"]);
  });

  it("polygons are untouched by zone_info_url: their own info only", () => {
    const attrs = pub({ polygons: [{ event: "Flood Watch", ...AREA(9) }, { event: "Flood Watch", ...AREA(10), info: { title: "P" } }] }).attributes;
    const polys = buildDrawList(attrs, FILE.shapes).items.filter((i) => i.kind === "polygon");
    expect(polys.map((p) => p.info ?? null)).toEqual([null, { title: "P", text: "" }]);
    expect(polys.every((p) => !("ask" in p))).toBe(true);
  });
});

describe("drawn: zones asked on a click", () => {
  it("every zones key is interactive, its popup bound with the event as the title, Leaflet's own open taken off", async () => {
    const { svc } = await drawn();
    const layers = svc.publishers.get("sensor.alerts").group.layers;
    expect(layers).toHaveLength(3);
    for (const l of layers) {
      expect(l.opts.interactive).toBe(true);
      expect(l.off).toHaveBeenCalledWith("click", l._openPopup, l);
      expect(l.popup.o).toBe(INFO_POPUP);
    }
    expect(layers.map((l) => l.popup.html)).toEqual([
      '<div class="ltmc-shape-info"><b>Flood Watch</b></div>',
      '<div class="ltmc-shape-info"><b>Red Flag Warning</b></div>',
      '<div class="ltmc-shape-info"><b>Winter Storm Warning</b></div>',
    ]);
  });

  it("a click asks once, GET, the path without /api/ and the key's slash as it is; the popup is open BEFORE the answer", async () => {
    let resolve;
    const { layer, callApi } = await drawn({ answer: () => new Promise((r) => { resolve = r; }) });
    const l = layer("forecast/ILZ014");
    click(l);
    expect(callApi.mock.calls).toEqual([["GET", "example_publisher/zone_info/forecast/ILZ014"]]);
    expect(l.openPopup).toHaveBeenCalledWith({ lat: 1, lng: 2 });
    expect(l.shownOnOpen).toBe('<div class="ltmc-shape-info"><b>Winter Storm Warning</b></div>');
    resolve(ANSWER);
    await flush();
    expect(l.popup.html).toBe('<div class="ltmc-shape-info"><b>Winter Storm Warning, and 2 more</b><br>Winter Storm Warning issued December 8<br>by NWS Chicago IL</div>');
  });

  it("a click on the file-only key is impossible: it is not drawn; a zone never asks on render, state or zones changes", async () => {
    const { svc, callApi, hass } = await drawn();
    for (let i = 0; i < 3; i++) svc.render({ ...hass, states: { "sensor.alerts": pub({ zones: { ...ZONES, "only/infile": "Flood Watch" } }) } });
    svc.render({ ...hass, states: { "sensor.alerts": pub() } });
    await flush();
    expect(callApi).not.toHaveBeenCalled();
    expect(svc.publishers.get("sensor.alerts").group.layers.every((l) => !("mouseover" in l.handlers) && !("mousemove" in l.handlers))).toBe(true);
  });

  it.each([
    ["title only", { title: "T only" }, '<div class="ltmc-shape-info"><b>T only</b></div>'],
    ["text only: the event stays the title", { text: "x\ny" }, '<div class="ltmc-shape-info"><b>Winter Storm Warning</b><br>x<br>y</div>'],
    ["both, with HTML escaped", { title: "<b>A</b>", text: "<script>1</script>" }, '<div class="ltmc-shape-info"><b>&lt;b&gt;A&lt;/b&gt;</b><br>&lt;script&gt;1&lt;/script&gt;</div>'],
  ])("answer %s", async (_why, answer, html) => {
    const { layer } = await drawn({ answer: () => Promise.resolve(answer) });
    const l = layer("forecast/ILZ014");
    click(l);
    await flush();
    expect(l.popup.html).toBe(html);
  });

  it("an over-long answer is cut at 200 and 4,000 characters", async () => {
    const { layer } = await drawn({ answer: () => Promise.resolve({ title: "t".repeat(INFO_TITLE_MAX + 9), text: "x".repeat(INFO_TEXT_MAX + 9) }) });
    const l = layer("forecast/ILZ014");
    click(l);
    await flush();
    expect(l.popup.html).toBe(`<div class="ltmc-shape-info"><b>${"t".repeat(INFO_TITLE_MAX)}</b><br>${"x".repeat(INFO_TEXT_MAX)}</div>`);
  });

  it.each([
    ["neither part", {}], ["non-strings", { title: 3, text: ["a"] }], ["blank", { title: " ", text: "" }],
    ["not an object", "text"], ["null", null], ["an array", [1]],
  ])("a malformed answer (%s) leaves the event's title alone, with one warning", async (_why, answer) => {
    const { layer } = await drawn({ answer: () => Promise.resolve(answer) });
    const l = layer("forecast/ILZ014");
    click(l);
    await flush();
    expect(l.popup.html).toBe('<div class="ltmc-shape-info"><b>Winter Storm Warning</b></div>');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a 404, an error, or a callApi that throws: the event's title stays; one warning per path for the page", async () => {
    const { layer, clock, callApi } = await drawn({ answer: () => Promise.reject({ status_code: 404, body: { message: "Not found" } }) });
    const l = layer("forecast/ILZ014");
    for (let i = 0; i < 3; i++) {
      click(l);
      await flush();
      clock.t += ANSWER_MS;
    }
    expect(callApi).toHaveBeenCalledTimes(3);
    expect(l.popup.html).toBe('<div class="ltmc-shape-info"><b>Winter Storm Warning</b></div>');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("HTTP 404");
    const t = await drawn({ answer: () => { throw new Error("no connection"); } });
    const l2 = t.layer("county/WAC045");
    expect(() => click(l2)).not.toThrow();
    await flush();
    expect(l2.popup.html).toBe('<div class="ltmc-shape-info"><b>Flood Watch</b></div>');
  });

  it("one answer per key for 60 s: a click within asks nothing and shows it at once; after 60 s it asks again", async () => {
    const { layer, callApi, clock } = await drawn();
    const l = layer("forecast/ILZ014");
    click(l);
    await flush();
    l.open = false;
    clock.t += ANSWER_MS - 1;
    click(l);
    expect(callApi).toHaveBeenCalledTimes(1);
    expect(l.shownOnOpen).toContain("and 2 more");
    clock.t += 1;
    click(l);
    expect(callApi).toHaveBeenCalledTimes(2);
  });

  it("an answer older than 60 s is never shown while the new one is asked: the popup opens with the event again", async () => {
    let n = 0;
    const resolvers = [];
    const { layer, clock } = await drawn({ answer: () => (n++ === 0 ? Promise.resolve(ANSWER) : new Promise((r) => resolvers.push(r))) });
    const l = layer("forecast/ILZ014");
    click(l);
    await flush();
    expect(l.popup.html).toContain("and 2 more");
    clock.t += ANSWER_MS;
    click(l);
    expect(l.shownOnOpen).toBe('<div class="ltmc-shape-info"><b>Winter Storm Warning</b></div>');
    resolvers[0]({ title: "Newer" });
    await flush();
    expect(l.popup.html).toBe('<div class="ltmc-shape-info"><b>Newer</b></div>');
  });

  it("a request already out is waited on, never repeated; a different key asks", async () => {
    let resolve;
    const { layer, callApi } = await drawn({ answer: (path) => (path.endsWith("ILZ014") ? new Promise((r) => { resolve = r; }) : Promise.resolve({ title: "B" })) });
    const a = layer("forecast/ILZ014");
    click(a);
    click(a);
    expect(callApi).toHaveBeenCalledTimes(1);
    click(layer("county/WAC045"));
    expect(callApi).toHaveBeenCalledTimes(2);
    expect(callApi.mock.calls[1][1]).toBe("example_publisher/zone_info/county/WAC045");
    resolve(ANSWER);
    await flush();
    expect(a.popup.html).toContain("and 2 more");
  });

  it("a popup closed before the answer is not filled or reopened", async () => {
    let resolve;
    const { layer } = await drawn({ answer: () => new Promise((r) => { resolve = r; }) });
    const l = layer("forecast/ILZ014");
    click(l);
    l.open = false;
    resolve(ANSWER);
    await flush();
    expect(l.setPopupContent).toHaveBeenCalledTimes(1); // only the title, before opening
    expect(l.openPopup).toHaveBeenCalledTimes(1);
  });

  it("a live zone_info entry for the key: no request, the live text shown", async () => {
    const { layer, callApi } = await drawn({ attrs: { zone_info: { "forecast/ILZ014": { title: "Live", text: "now" } } } });
    const l = layer("forecast/ILZ014");
    expect(l.popup.html).toBe('<div class="ltmc-shape-info"><b>Live</b><br>now</div>');
    click(l);
    await flush();
    expect(callApi).not.toHaveBeenCalled();
    expect(l.popup.html).toBe('<div class="ltmc-shape-info"><b>Live</b><br>now</div>');
  });

  it("the file's info under a zone_info_url: the fetched text shows, the file's never does", async () => {
    const { layer } = await drawn({ answer: () => Promise.resolve({ title: "Fetched" }) });
    const l = layer("forecast/ILZ014");
    expect(l.popup.html).not.toContain("From the file");
    click(l);
    expect(l.shownOnOpen).not.toContain("From the file");
    await flush();
    expect(l.popup.html).toBe('<div class="ltmc-shape-info"><b>Fetched</b></div>');
  });

  it("a zone whose geometry is a line is asked through its band", async () => {
    const { svc, callApi } = await drawn({ attrs: { zones: { "marine/line": "Flood Watch" } } });
    const [line, band] = svc.publishers.get("sensor.alerts").group.layers;
    expect(line.opts.interactive).toBe(false);
    expect(band.opts.interactive).toBe(true);
    click(band);
    expect(callApi.mock.calls[0][1]).toBe("example_publisher/zone_info/marine/line");
  });

  it("a disposed service fills nothing", async () => {
    let resolve;
    const { svc, layer } = await drawn({ answer: () => new Promise((r) => { resolve = r; }) });
    const l = layer("forecast/ILZ014");
    click(l);
    svc.disposed = true;
    resolve(ANSWER);
    await flush();
    expect(l.popup.html).toBe('<div class="ltmc-shape-info"><b>Winter Storm Warning</b></div>');
  });
});

describe("helpers", () => {
  it("an answer is kept 60 s, the contract's figure", () => {
    expect(ANSWER_MS).toBe(60_000);
  });

  it("eventInfo: the event, trimmed and cut as a title", () => {
    expect(eventInfo(" Gale Warning ")).toEqual({ title: "Gale Warning", text: "" });
    expect(eventInfo("g".repeat(300)).title).toHaveLength(INFO_TITLE_MAX);
    expect(eventInfo("")).toEqual({ title: "", text: "" });
  });
  it("askedHtml: the answer, or the event alone", () => {
    expect(askedHtml({ event: "E" }, null)).toBe('<div class="ltmc-shape-info"><b>E</b></div>');
    expect(askedHtml({ event: "E" }, { title: "", text: "t" })).toBe('<div class="ltmc-shape-info"><b>E</b><br>t</div>');
    expect(askedHtml({ event: "E" }, { title: "A", text: "" })).toBe('<div class="ltmc-shape-info"><b>A</b></div>');
  });
});

describe("the click order (D12 as amended 2026-12-09)", () => {
  const kinds = {
    "a zone asked on a click": { attrs: {}, key: "forecast/ILZ014" },
    "a zone with live zone_info": { attrs: { zone_info: { "forecast/ILZ014": { title: "Live" } } }, key: "forecast/ILZ014" },
    "a zone with the file's info": { attrs: { zone_info_url: undefined }, key: "forecast/ILZ014" },
  };

  it.each(Object.keys(kinds))("%s: something drawn over it answers alone; no popup, no request; the click stopped", async (name) => {
    const { attrs, key } = kinds[name];
    const { svc, layer, callApi } = await drawn({ attrs });
    const over = jest.fn(() => true);
    svc.over = over;
    const l = layer(key);
    const e = { latlng: { lat: 5, lng: 6 }, layerPoint: { x: 10, y: 20 }, containerPoint: { x: 11, y: 21 } };
    l.handlers.click(e);
    expect(over).toHaveBeenCalledWith(e);
    expect(L.DomEvent.stop).toHaveBeenCalledWith(e);
    expect(l.openPopup).not.toHaveBeenCalled();
    expect(callApi).not.toHaveBeenCalled();
  });

  it.each(Object.keys(kinds))("%s: nothing over it, the shape answers at the click", async (name) => {
    const { attrs, key } = kinds[name];
    const { svc, layer } = await drawn({ attrs });
    svc.over = jest.fn(() => false);
    const l = layer(key);
    click(l, { latlng: { lat: 7, lng: 8 } });
    expect(l.openPopup).toHaveBeenCalledWith({ lat: 7, lng: 8 });
    expect(L.DomEvent.stop).toHaveBeenCalledTimes(1);
  });

  it("polygons with info and a line's band follow the same order", async () => {
    const { svc } = await drawn({ attrs: { zones: {}, polygons: [{ event: "Flood Watch", ...AREA(9), info: { title: "P" } }, { event: "Flood Watch", ...LINE, info: { title: "L" } }] } });
    const [area, line, band] = svc.publishers.get("sensor.alerts").group.layers;
    expect(Object.keys(line.handlers)).toEqual([]);
    svc.over = jest.fn(() => true);
    click(area);
    click(band);
    expect(svc.over).toHaveBeenCalledTimes(2);
    expect(area.openPopup).not.toHaveBeenCalled();
    expect(band.openPopup).not.toHaveBeenCalled();
    svc.over = jest.fn(() => false);
    click(area);
    click(band);
    expect(area.openPopup).toHaveBeenCalledTimes(1);
    expect(band.openPopup).toHaveBeenCalledTimes(1);
  });

  it("a truthy answer that is not true still counts; undefined does not", async () => {
    const { svc, layer } = await drawn({ attrs: { zone_info_url: undefined } });
    const l = layer("forecast/ILZ014");
    svc.over = () => 1;
    click(l);
    expect(l.openPopup).not.toHaveBeenCalled();
    svc.over = () => undefined;
    click(l);
    expect(l.openPopup).toHaveBeenCalledTimes(1);
  });
});
