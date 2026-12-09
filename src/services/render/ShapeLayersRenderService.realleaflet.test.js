import L from "leaflet";
import { describe, expect, it, jest, afterEach } from "@jest/globals";
import ShapeLayersService from "./ShapeLayersRenderService.js";

// With the REAL Leaflet (the other shape tests mock it): a clickable shape's popup is bound, but Leaflet's own
// open-on-click (Layer.bindPopup adds `click: _openPopup`) is taken off, so only the card's handler decides
// (06_MAP_CONTRACT_OVERLAYS.md D12 as amended 2026-12-09). If a Leaflet upgrade renames that method, the off()
// finds nothing and these tests fail rather than the shape quietly opening under a marker again.

const FEATURE = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } };
const overlays = () => ({ addOverlay: jest.fn(() => true), removeOverlay: jest.fn() });
let div, map;

/**
 * A real map in jsdom, sized; the shape's layer is fired on directly.
 * @returns {object}
 */
function realMap() {
  div = document.createElement("div");
  Object.defineProperty(div, "clientWidth", { value: 800 });
  Object.defineProperty(div, "clientHeight", { value: 600 });
  document.body.appendChild(div);
  map = L.map(div, { animate: false, zoomAnimation: false, fadeAnimation: false }).setView([0.5, 0.5], 8);
  return map;
}
afterEach(() => { map?.remove(); div?.remove(); map = null; div = null; });

describe("a clickable shape with the real Leaflet", () => {
  it("one click listener, the card's; the popup carries the text and still closes on remove", () => {
    const l = L.geoJSON(FEATURE, { interactive: true });
    const svc = new ShapeLayersService({}, undefined, undefined, overlays());
    svc._clickable(l, { event: "E", info: { title: "T", text: "x" } });
    expect(typeof l._openPopup).toBe("function");
    expect(l._events.click).toHaveLength(1);
    expect(l._events.click[0].fn).not.toBe(l._openPopup);
    expect(l.getPopup().getContent()).toBe('<div class="ltmc-shape-info"><b>T</b><br>x</div>');
    expect(l.listens("remove")).toBe(true);
  });

  // `_stopped` on the DOM event is what keeps Leaflet's Map._fireDOMEvent from handing the click on to the map.
  it("a click with something over it opens nothing; without, the popup opens at the click; both are stopped", () => {
    realMap();
    const l = L.geoJSON(FEATURE, { interactive: true });
    l.addTo(map);
    const svc = new ShapeLayersService(map, undefined, undefined, overlays());
    svc._clickable(l, { event: "E", info: { title: "T", text: "" } });
    const fire = () => {
      const originalEvent = new MouseEvent("click");
      l.fire("click", { latlng: L.latLng(0.5, 0.5), layerPoint: L.point(1, 1), containerPoint: L.point(1, 1), originalEvent }, true);
      return originalEvent;
    };
    svc.over = () => true;
    const e1 = fire();
    expect(l.isPopupOpen()).toBe(false);
    expect(e1._stopped).toBe(true);
    svc.over = () => false;
    const e2 = fire();
    expect(l.isPopupOpen()).toBe(true);
    expect(e2._stopped).toBe(true);
    expect(l.getPopup().getLatLng()).toEqual(L.latLng(0.5, 0.5));
  });
});
