/**
 * The click box opens clear of what lies over the map (06_MAP_CONTRACT.md D4b): the overview panel, the zoom, locate
 * and layer buttons, the credits.
 *
 * Leaflet moves the map when a popup opens, just far enough to bring it inside the map's edges. It knows nothing of
 * what lies over the map, so in a narrow window the box opened partly behind the panel and the zoom buttons, its
 * title and route under them. Here the map moves by the least that leaves the box clear of those too, and for every
 * popup of the card: an aircraft's, a ship's, a warning area's.
 */
import { DomUtil, Point, Popup } from "leaflet";
import { obstaclesOf } from "./HoverBox.js";

/** Between the box and what lies over the map, px. A box is moved only once it is covered, and then this far off. */
export const CLEARANCE = 8;
/** How often one opening may look again after moving the map: the panel can have changed, or the map may not go there. */
const LOOKS = 3;

/**
 * Where a box goes so that nothing lies over it, as near as can be to where it is. All in the map container's pixels.
 * @param {{x: number, y: number, w: number, h: number}} box where Leaflet has it
 * @param {{w: number, h: number}} view the map's size
 * @param {{x: number, y: number}} pad kept free along the map's edges
 * @param {{x0: number, y0: number, x1: number, y1: number}[]} [obstacles] what lies over the map
 * @returns {{x: number, y: number}} its top left corner; where it is now when that is good, or cannot be bettered
 */
export function clearPlace(box, view, pad, obstacles = []) {
  const covered = (p, grow) => obstacles.reduce((sum, o) => sum
    + Math.max(0, Math.min(p.x + box.w, o.x1 + grow) - Math.max(p.x, o.x0 - grow))
    * Math.max(0, Math.min(p.y + box.h, o.y1 + grow) - Math.max(p.y, o.y0 - grow)), 0);
  // The start wins when the box is larger than the map: its first lines are the ones to read.
  const inX = (v) => Math.max(pad.x, Math.min(v, view.w - box.w - pad.x));
  const inY = (v) => Math.max(pad.y, Math.min(v, view.h - box.h - pad.y));
  const here = { x: inX(box.x), y: inY(box.y) };
  if (covered(here, 0) < 1) return here;
  // Beside, above or below each obstacle: the nearest clear place has one of these for each of its two edges.
  const xs = [here.x], ys = [here.y];
  for (const o of obstacles) {
    xs.push(inX(o.x1 + CLEARANCE), inX(o.x0 - CLEARANCE - box.w));
    ys.push(inY(o.y1 + CLEARANCE), inY(o.y0 - CLEARANCE - box.h));
  }
  let best = { ...here, hidden: covered(here, CLEARANCE - 1), far: 0 };
  for (const x of xs) {
    for (const y of ys) {
      const p = { x, y, hidden: covered({ x, y }, CLEARANCE - 1), far: (x - here.x) ** 2 + (y - here.y) ** 2 };
      if (p.hidden < best.hidden - 1 || (p.hidden < best.hidden + 1 && p.far < best.far)) best = p;
    }
  }
  return { x: best.x, y: best.y };
}

/**
 * The most height a box can have somewhere on the map with nothing over it: the whole map's beside a panel, less
 * below one in a window too narrow for both, or above the overview's sheet on a phone.
 * @param {number} w the box's width
 * @param {{w: number, h: number}} view the map's size
 * @param {{x0: number, y0: number, x1: number, y1: number}[]} obstacles
 * @returns {number} px
 */
export function freeHeight(w, view, obstacles) {
  const inX = (v) => Math.max(0, Math.min(v, view.w - w));
  let best = 0;
  for (const x of [0, view.w, ...obstacles.flatMap((o) => [o.x1, o.x0 - w])].map(inX)) {
    let from = 0;
    for (const o of obstacles.filter((b) => b.x0 < x + w && b.x1 > x).sort((a, b) => a.y0 - b.y0)) {
      best = Math.max(best, Math.min(o.y0, view.h) - from);
      from = Math.max(from, o.y1);
    }
    best = Math.max(best, view.h - from);
  }
  return best;
}

const leaflet = { adjustPan: Popup.prototype._adjustPan, onAdd: Popup.prototype.onAdd, getEvents: Popup.prototype.getEvents };

Popup.include({
  onAdd(map) {
    this._ltmcHeld = this._ltmcPanning = false;
    return leaflet.onAdd.call(this, map);
  },

  getEvents() {
    return { ...leaflet.getEvents.call(this), dragstart: this._ltmcHold };
  },

  /** The viewer moved the map: it stays where they put it, and an open box no longer pulls it along. */
  _ltmcHold() {
    this._ltmcHeld = true;
  },

  /** Leaflet calls this when the box opens, when its content changes and when its marker moves. */
  _adjustPan() {
    if (this.options.keepInView) leaflet.adjustPan.call(this);
    else if (this.options.autoPan && !this._ltmcHeld && !this._ltmcPanning) this._ltmcClear(LOOKS);
  },

  /**
   * Move the map so that the box is clear, and look again when the map has come to rest.
   * @param {number} looks how often it may still look
   */
  _ltmcClear(looks) {
    const map = this._map, el = this._container, size = map.getSize(), pad = new Point(...[].concat(this.options.autoPanPadding));
    const h = el.offsetHeight + (parseInt(DomUtil.getStyle(el, "marginBottom"), 10) || 0);
    const at = map.layerPointToContainerPoint(DomUtil.getPosition(el).add(new Point(this._containerLeft, -h - this._containerBottom)));
    const to = clearPlace({ x: at.x, y: at.y, w: this._containerWidth, h }, { w: size.x, h: size.y }, pad, obstaclesOf(map.getContainer()));
    const by = new Point(at.x - to.x, at.y - to.y).round();
    if (!by.x && !by.y) return;
    map._panAnim?.stop();
    this._ltmcPanning = true;
    map.once("moveend", () => {
      this._ltmcPanning = false;
      if (this._map === map && !this._ltmcHeld && looks > 1) this._ltmcClear(looks - 1);
    });
    map.fire("autopanstart").panBy(by);
  },
});
