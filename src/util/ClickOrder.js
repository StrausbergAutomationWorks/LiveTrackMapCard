import { answerAt } from "../markers/CanvasMarkerLayer.js";

/**
 * Who answers a click on a clickable shape (06_MAP_CONTRACT_OVERLAYS.md D12 as amended 2026-12-09, D19 rule 4 with
 * it): anything drawn over the shape under the pointer, never the shape and it together.
 *
 * A marker drawn in the DOM is in a marker pane above every shape, so the browser itself sends it the click and the
 * shape never sees it. A marker drawn on a canvas is not an element: the browser sends its click to the shape
 * beneath, and only the card can tell it was there (CanvasMarkerLayer.topHit, the same test a click on the bare map
 * uses). Measured 2026-12-09 on the look page: Chrome promotes it to its DOM marker on the mousemove before a click
 * or a tap, so the click usually lands on the marker anyway; a click with no mousemove before it reached the shape
 * alone. A D19 dot is drawn on a canvas above the shapes too (PointLayersRenderService.openAt).
 *
 * Markers are drawn above dots, so a marker answers first.
 * @param {object} map the Leaflet map
 * @param {?{layerPoint: object, containerPoint: object}} e the shape's click
 * @param {?{openAt: Function}} points the card's PointLayersService
 * @param {Function} [markerAt] for tests: answerAt
 * @returns {boolean} something under the pointer answered, so the shape stays shut
 */
export function answerOver(map, e, points, markerAt = answerAt) {
  if (markerAt(map, e?.layerPoint)) return true;
  return Boolean(points?.openAt?.(e?.containerPoint));
}
