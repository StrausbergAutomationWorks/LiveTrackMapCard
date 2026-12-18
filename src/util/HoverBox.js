/**
 * The hover box keeps itself inside the map (06_MAP_CONTRACT.md D4b).
 *
 * Leaflet opens a tooltip on the side it is told and lets the map's edge cut it off. Opened upward, a box with a photo
 * is about 215 px tall, so for a marker in the top of the map its first lines, the flight and the route, were cut away
 * and only the photo was left. Here the box goes above its marker when it fits there, else below, else beside it,
 * slides along the edge to stay on the map, and keeps clear of the map's own controls and the overview panel.
 */
import { DomUtil, Point, Tooltip } from "leaflet";

/** Between the box and the map's edge, px. */
export const EDGE_PAD = 4;
/** Leaflet's stylesheet moves a tooltip this far off its marker, for the little arrow, px. */
export const ARROW = 6;
/** The arrow stays this far from the box's corners, px. */
const ARROW_INSET = 12;

/**
 * How much of a box cannot be seen, px²: outside the view, or under an obstacle.
 * @param {{x: number, y: number}} p the box's top left corner
 * @param {{w: number, h: number}} box
 * @param {{w: number, h: number}} view
 * @param {{x0: number, y0: number, x1: number, y1: number}[]} obstacles
 * @returns {number}
 */
function hidden(p, box, view, obstacles) {
  const over = (x0, y0, x1, y1) => Math.max(0, Math.min(p.x + box.w, x1) - Math.max(p.x, x0))
    * Math.max(0, Math.min(p.y + box.h, y1) - Math.max(p.y, y0));
  let out = box.w * box.h - over(0, 0, view.w, view.h);
  for (const o of obstacles) out += over(o.x0, o.y0, o.x1, o.y1);
  return out;
}

/**
 * Where the box goes. All in the map container's pixels; the result is the box as SEEN, its arrow's margin included.
 * @param {{x: number, y: number}} at the marker's centre
 * @param {number} gap from the marker's centre to the arrow's tip
 * @param {{w: number, h: number}} box
 * @param {{w: number, h: number}} view the map's size
 * @param {{x0: number, y0: number, x1: number, y1: number}[]} [obstacles] what lies over the map
 * @returns {{side: string, x: number, y: number, tip: number}} `tip`: how far the arrow is off the box's middle
 */
export function placeBox(at, gap, box, view, obstacles = []) {
  // The start wins when the box is larger than the map: its first lines are the ones to read.
  const slide = (v, len, size) => Math.max(EDGE_PAD, Math.min(v, size - len - EDGE_PAD));
  const x = slide(at.x - box.w / 2, box.w, view.w);
  const y = slide(at.y - box.h / 2, box.h, view.h);
  const off = gap + ARROW;
  let best = null;
  for (const c of [
    { side: "top", x, y: at.y - off - box.h },
    { side: "bottom", x, y: at.y + off },
    { side: "right", x: at.x + off, y },
    { side: "left", x: at.x - off - box.w, y },
  ]) {
    const h = hidden(c, box, view, obstacles);
    if (best === null || h < best.h - 1) best = { ...c, h };   // in this order when two are as good
    if (best.h < 1) break;
  }
  const along = best.side === "top" || best.side === "bottom"
    ? [at.x - (best.x + box.w / 2), box.w] : [at.y - (best.y + box.h / 2), box.h];
  const room = Math.max(0, along[1] / 2 - ARROW_INSET);
  return { side: best.side, x: best.x, y: best.y, tip: Math.max(-room, Math.min(room, along[0])) };
}

/**
 * What lies over the map: its controls and the card's own buttons, and the overview panel beside it.
 * @param {HTMLElement} container the map's container
 * @returns {{x0: number, y0: number, x1: number, y1: number}[]} in the container's pixels
 */
export function obstaclesOf(container) {
  const c = container.getBoundingClientRect();
  // The locate and grouping buttons are the card's own, straight in the map's element.
  const found = [...container.querySelectorAll(".leaflet-control, :scope > ha-icon-button")];
  const overview = container.getRootNode?.()?.querySelector?.("#overview");
  // On a phone the panel is a sheet along the bottom, in the page's top layer: the element around it has no size.
  if (overview) found.push(overview.shadowRoot?.querySelector(".sheet") ?? overview);
  const out = [];
  for (const el of found) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      out.push({ x0: r.left - c.left, y0: r.top - c.top, x1: r.right - c.left, y1: r.bottom - c.top });
    }
  }
  return out;
}

/** A Leaflet tooltip placed by placeBox. Option `gap`: from the marker's centre to the arrow's tip, px. */
export const HoverBox = Tooltip.extend({
  _setPosition(pos) {
    const map = this._map, el = this._container;
    const at = map.layerPointToContainerPoint(pos), size = map.getSize();
    const p = placeBox(at, this.options.gap ?? 0, { w: el.offsetWidth, h: el.offsetHeight }, { w: size.x, h: size.y },
      obstaclesOf(map.getContainer()));
    for (const side of ["top", "bottom", "left", "right"]) el.classList.toggle(`leaflet-tooltip-${side}`, side === p.side);
    el.style.setProperty("--ltmc-tip", `${Math.round(p.tip)}px`);
    // Leaflet's stylesheet adds the arrow's margin on this side: the element sits that much short of where it is seen.
    const m = { top: [0, ARROW], bottom: [0, -ARROW], left: [ARROW, 0], right: [-ARROW, 0] }[p.side];
    DomUtil.setPosition(el, pos.add(new Point(Math.round(p.x - at.x + m[0]), Math.round(p.y - at.y + m[1]))));
  },
});
