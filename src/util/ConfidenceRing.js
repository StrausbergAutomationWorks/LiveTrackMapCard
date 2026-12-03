// The uncertainty ring (06_MAP_CONTRACT.md D3 `position_confidence_m`, drawn since 2026-12-03): a grey circle of
// that radius in metres around the marker, its inside clear, not interactive, under the markers (Leaflet's
// overlayPane, beneath every marker pane), moving with the marker. Decided 2026-11-29 00:49 item 5: "drawn as an outer
// grey ring around the icon"; 2026-12-02 21:06: "let the grey ring show the approximation".
//
// It follows the marker as DRAWN: Leaflet fires `move` on every setLatLng, slides included, and a canvas marker
// moves its DOM marker too (CanvasMarkerLayer: `this.dom.setLatLng`), so the ring listens there.
import { Circle } from "leaflet";

export const RING_STYLE = Object.freeze({
  color: "#8A8F96",
  weight: 2,
  opacity: 0.9,
  fill: false,
  interactive: false,
});

/**
 * The ring's radius in metres: a positive finite number, else none (D0: omitted is none).
 * @param {object} attrs
 * @returns {number|null}
 */
export function ringRadius(attrs) {
  const n = attrs ? attrs.position_confidence_m : undefined;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export class ConfidenceRing {
  constructor() {
    /** @type {Circle|null} */
    this.circle = null;
    this._src = null;
    this._onMove = (e) => {
      if (this.circle && e && e.latlng) this.circle.setLatLng(e.latlng);
    };
  }

  /**
   * Draw, move, resize or remove the ring for this marker and radius.
   * @param {object} map Leaflet map
   * @param {object|null} marker the entity's marker (a Leaflet marker, or a canvas marker wrapping one)
   * @param {number|null} radius metres, or null for none
   */
  sync(map, marker, radius) {
    if (!map || !marker || !(radius > 0)) {
      this.remove();
      return;
    }
    const src = marker.dom ?? marker;
    if (src !== this._src) {
      this._detach();
      if (typeof src.on === "function") src.on("move", this._onMove);
      this._src = src;
    }
    const at = marker.getLatLng();
    if (!this.circle) {
      this.circle = new Circle(at, { radius, ...RING_STYLE });
      this.circle.addTo(map);
    } else {
      this.circle.setLatLng(at);
      if (this.circle.getRadius() !== radius) this.circle.setRadius(radius);
    }
  }

  _detach() {
    if (this._src && typeof this._src.off === "function") this._src.off("move", this._onMove);
    this._src = null;
  }

  /** Take the ring off the map and stop following. */
  remove() {
    this._detach();
    this.circle?.remove();
    this.circle = null;
  }
}
