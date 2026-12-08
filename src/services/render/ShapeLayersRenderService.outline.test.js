import { describe, expect, it, jest, beforeEach } from "@jest/globals";

// 06_MAP_CONTRACT_OVERLAYS.md D12 as amended 2026-12-07: an event's style may
// carry `outline`, the colour its AREAS are stroked in, filled in `color`.
// Absent or not `#RRGGBB`: stroked in `color`, as before. Lines ignore it.

jest.mock("leaflet", () => {
  const mk = (kind) => jest.fn((opts) => ({ kind, opts }));
  return {
    __esModule: true,
    default: {
      svg: mk("svg"),
      canvas: mk("canvas"),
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
      geoJSON: jest.fn((data, opts) => ({ data, opts, bringToFront: jest.fn(), bindPopup: jest.fn(), on: jest.fn() })),
    },
  };
});

import L from "leaflet";
import ShapeLayersService, { buildDrawList, styleFor, UNKNOWN_STYLE, _resetShapeCache } from "./ShapeLayersRenderService.js";

const RED = "#C62828";
const YELLOW = "#FFEB3B";
const SQUARE = [[[0, 0], [1, 0], [1, 1], [0, 0]]];
const SHAPES = { A: { type: "Polygon", coordinates: SQUARE }, B: { type: "MultiPolygon", coordinates: [SQUARE] },
  L: { type: "LineString", coordinates: [[0, 0], [1, 1]] } };

const pub = (styles, extra = {}) => ({
  state: "2",
  attributes: { zones: {}, styles, polygons: [], ...extra },
});

/**
 * Renders one publisher and returns what Leaflet was asked to draw.
 * @param {object} state the publisher's state
 * @returns {Array<[string, object]>} [geometry type, style] per geoJSON layer, in order
 */
function drawn(state) {
  const overlays = { addOverlay: jest.fn(), removeOverlay: jest.fn() };
  const svc = new ShapeLayersService({}, undefined, undefined, overlays, { fetch: jest.fn() });
  svc.render({ states: { "sensor.p": state } });
  return L.geoJSON.mock.calls.map(([d, o]) => [d.geometry.type, o.style()]);
}

describe("D12 amended 2026-12-07: an area's outline colour", () => {
  beforeEach(() => { _resetShapeCache(); jest.clearAllMocks(); });

  it("styleFor keeps a #RRGGBB outline beside colour, priority and casing", () => {
    expect(styleFor("y", { y: { color: YELLOW, priority: 6, outline: RED } })).toEqual({ color: YELLOW, priority: 6, outline: RED });
    expect(styleFor("y", { y: { color: YELLOW, priority: 6, outline: "#c62828" } }).outline).toBe("#c62828");
    expect(styleFor("y", { y: { color: YELLOW, priority: 6, casing: "#000000", outline: RED } }))
      .toEqual({ color: YELLOW, priority: 6, casing: "#000000", outline: RED });
  });

  it("an outline that is not #RRGGBB is dropped and the style stands", () => {
    for (const bad of ["red", "#C6282", "#C628288", "C62828", "#GGGGGG", 7, null, ["#C62828"], { c: RED }]) {
      expect(styleFor("y", { y: { color: YELLOW, priority: 6, outline: bad } })).toEqual({ color: YELLOW, priority: 6 });
    }
  });

  it("an event whose colour or priority is not valid falls to grey and loses its outline", () => {
    expect(styleFor("y", { y: { color: "yellow", priority: 6, outline: RED } })).toEqual({ ...UNKNOWN_STYLE });
    expect(styleFor("y", { y: { color: YELLOW, priority: "6", outline: RED } })).toEqual({ ...UNKNOWN_STYLE });
    expect(styleFor("x", { y: { color: YELLOW, priority: 6, outline: RED } })).toEqual({ ...UNKNOWN_STYLE });
  });

  it("buildDrawList carries the outline on zones and on polygons", () => {
    const styles = { y: { color: YELLOW, priority: 6, outline: RED }, r: { color: RED, priority: 7 } };
    const { items } = buildDrawList({ styles, zones: { A: "y", B: "r" },
      polygons: [{ event: "y", type: "Polygon", coordinates: SQUARE }] }, SHAPES);
    expect(items.map((i) => [i.kind, i.key, i.outline])).toEqual([["zone", "B", undefined], ["zone", "A", RED], ["polygon", null, RED]]);
  });

  it("an area is stroked in its outline and filled in its colour", () => {
    const out = drawn(pub({ y: { color: YELLOW, priority: 6, outline: RED } },
      { polygons: [{ event: "y", type: "Polygon", coordinates: SQUARE }, { event: "y", type: "MultiPolygon", coordinates: [SQUARE] }] }));
    expect(out).toHaveLength(2);
    for (const [, st] of out) {
      expect(st.color).toBe(RED);
      expect(st.fillColor).toBe(YELLOW);
      expect(st.weight).toBe(2);
      expect(st.opacity).toBe(0.9);
      expect(st.fillOpacity).toBe(0.25);
    }
  });

  it("without an outline, an area is stroked in its colour, as before", () => {
    const [[, st]] = drawn(pub({ r: { color: RED, priority: 7 } }, { polygons: [{ event: "r", type: "Polygon", coordinates: SQUARE }] }));
    expect(st.color).toBe(RED);
    expect(st.fillColor).toBe(RED);
  });

  it("a line ignores the outline: its colour is its stroke, its casing beneath", () => {
    const out = drawn(pub({ l: { color: "#00E5FF", priority: 1, casing: "#000000", outline: RED } },
      { polygons: [{ event: "l", type: "LineString", coordinates: [[0, 0], [1, 1]] }] }));
    expect(out).toEqual([
      ["LineString", { color: "#000000", weight: 4, opacity: 0.9, fill: false }],
      ["LineString", { color: "#00E5FF", weight: 2, opacity: 0.9, fill: false }]]);
  });

  it("the outline and fill of one event stay apart from another event's", () => {
    const out = drawn(pub({ y: { color: YELLOW, priority: 6, outline: RED }, a: { color: "#1565C0", priority: 8 } },
      { polygons: [{ event: "y", type: "Polygon", coordinates: SQUARE }, { event: "a", type: "Polygon", coordinates: SQUARE }] }));
    expect(out.map(([, s]) => [s.color, s.fillColor])).toEqual([["#1565C0", "#1565C0"], [RED, YELLOW]]);
  });
});
