import L from "leaflet";
import { escapeHtml } from "./Html.js";

/**
 * The countdown box at the top of the map (06_MAP_CONTRACT.md D4j `warning_list`, added 2026-12-03), first for
 * ballistic missiles (decided 2026-11-29 00:49 item 2: "a marker AND a warning list with time to arrival"; 2026-12-02
 * 20:50 item 7: "a collapsible box at the top of the map. The box starts collapsed, opens upon hover and stays open
 * with a click").
 *
 * - A publisher is any entity whose `warning_list` is a list (by attribute shape, as D12 rule 1): items
 *   `{title, kind, sources, arrival_at}`, `arrival_at` an instant already less the sources' delay. The box's name is
 *   `warning_list_title`, else the entity's friendly name.
 * - One box per publisher, at the top centre of the map, collapsed to its name and count. It opens while the
 *   pointer is over it and stays open after a click until the next click. Each row counts down to its arrival, then
 *   reads "time passed" until the publisher drops it; a row with a `value` in place of an arrival shows that text
 *   (D4j as amended 2026-12-06), after the timed rows. The rows are re-counted every second while the box has any;
 *   the entity's state is never touched.
 * - No publisher, an empty list, or the entity unavailable: no box.
 */
export const PASSED_TEXT = "time passed";
export const BOX_CLASS = "ltmc-warning-box";
export const TICK_MS = 1000;
/** Where the first box sits, the gap between boxes, and the height used when a box has none yet (not laid out). */
export const BOX_TOP_PX = 10;
export const BOX_GAP_PX = 6;
export const BOX_MIN_HEIGHT_PX = 28;

/**
 * The usable rows of a `warning_list`: a title and a parseable arrival, soonest first, then (D4j as amended
 * 2026-12-06) rows that carry a `value` string in place of an arrival, in the publisher's order. A row with both
 * counts down. Anything else is skipped.
 * @param {*} list
 * @returns {{title: string, kind: string, sources: string, at: ?number, value: ?string}[]}
 */
export function warningRows(list) {
  if (!Array.isArray(list)) return [];
  const timed = [], untimed = [];
  for (const it of list) {
    if (!it || typeof it !== "object" || typeof it.title !== "string" || it.title.trim() === "") continue;
    const at = typeof it.arrival_at === "string" ? Date.parse(it.arrival_at) : NaN;
    const value = typeof it.value === "string" && it.value.trim() !== "" ? it.value.trim() : null;
    if (!Number.isFinite(at) && value === null) continue;
    const row = {
      title: it.title.trim(),
      kind: typeof it.kind === "string" ? it.kind : "",
      sources: typeof it.sources === "string" ? it.sources : "",
      at: Number.isFinite(at) ? at : null,
      value: Number.isFinite(at) ? null : value,
    };
    (row.at !== null ? timed : untimed).push(row);
  }
  return [...timed.sort((a, b) => a.at - b.at || a.title.localeCompare(b.title)), ...untimed];
}

/**
 * The publishers among the states: entities whose `warning_list` is a list and whose state is not unavailable.
 * @param {object} states hass.states
 * @returns {{id: string, name: string, rows: object[]}[]}
 */
export function warningPublishers(states) {
  const out = [];
  for (const [id, s] of Object.entries(states || {})) {
    const a = s?.attributes;
    if (!a || !Array.isArray(a.warning_list) || s.state === "unavailable" || s.state === "unknown") continue;
    const t = typeof a.warning_list_title === "string" && a.warning_list_title.trim() !== "" ? a.warning_list_title.trim()
      : typeof a.friendly_name === "string" && a.friendly_name.trim() !== "" ? a.friendly_name.trim() : id;
    out.push({ id, name: t, rows: warningRows(a.warning_list) });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * "in 3:05", "in 1:02:09", or "time passed".
 * @param {number} at the arrival, epoch ms
 * @param {number} now epoch ms
 * @returns {string}
 */
export function countdown(at, now) {
  const s = Math.ceil((at - now) / 1000);
  if (!(s > 0)) return PASSED_TEXT;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `in ${h}:${pad(m)}:${pad(sec)}` : `in ${m}:${pad(sec)}`;
}

const BOX_STYLE = "position: absolute; left: 50%; transform: translateX(-50%); z-index: 1000; max-width: 92%;" +
  " background: rgba(255, 255, 255, 0.95); color: #1B1B1B; border: 2px solid #86145E; border-radius: 8px;" +
  " box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4); font: 13px/1.35 sans-serif; padding: 4px 10px; cursor: pointer;";

export class WarningBox {
  /**
   * @param {L.Map} map
   * @param {{now?: () => number}} [options]
   */
  constructor(map, options = {}) {
    this.map = map;
    this.now = options.now ?? (() => Date.now());
    /** @type {Map<string, {el: HTMLElement, pinned: boolean, hover: boolean, pub: object}>} */
    this.boxes = new globalThis.Map();
    this.timer = undefined;
  }

  /**
   * Bring the boxes up to date with the states.
   * @param {object} hass
   */
  render(hass) {
    const host = this.map?.getContainer?.();
    if (!host) return;
    const pubs = warningPublishers(hass?.states).filter((p) => p.rows.length > 0);
    const keep = new Set(pubs.map((p) => p.id));
    for (const [id, b] of this.boxes) {
      if (!keep.has(id)) {
        b.el.remove();
        this.boxes.delete(id);
      }
    }
    pubs.forEach((pub) => {
      let b = this.boxes.get(pub.id);
      if (!b) {
        b = { el: this._make(pub.id), pinned: false, hover: false, pub };
        host.appendChild(b.el);
        this.boxes.set(pub.id, b);
      }
      b.pub = pub;
      this._draw(b);
    });
    this._order = pubs.map((p) => p.id);
    this._layout();
    this._tick();
  }

  /**
   * Stack the boxes down from the top, each under the one above at its drawn height, so an opened box is never
   * covered by the next (two publishers since 2026-12-06; they sat 34 px apart before).
   */
  _layout() {
    let y = BOX_TOP_PX;
    for (const id of this._order ?? []) {
      const b = this.boxes.get(id);
      if (!b) continue;
      b.el.style.top = `${y}px`;
      y += (b.el.offsetHeight || BOX_MIN_HEIGHT_PX) + BOX_GAP_PX;
    }
  }

  _make(id) {
    const el = L.DomUtil.create("div", `${BOX_CLASS} leaflet-control`);
    el.setAttribute("style", BOX_STYLE);
    el.setAttribute("role", "region");
    el.dataset.publisher = id;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
    el.addEventListener("mouseenter", () => this._set(id, { hover: true }));
    el.addEventListener("mouseleave", () => this._set(id, { hover: false }));
    el.addEventListener("click", () => {
      const b = this.boxes.get(id);
      if (b) this._set(id, { pinned: !b.pinned });
    });
    return el;
  }

  _set(id, change) {
    const b = this.boxes.get(id);
    if (!b) return;
    Object.assign(b, change);
    this._draw(b);
    this._layout();
    this._tick();
  }

  /**
   * @param {string} id the publisher's entity id
   * @returns {boolean} whether the box shows its rows
   */
  isOpen(id) {
    const b = this.boxes.get(id);
    return Boolean(b && (b.pinned || b.hover));
  }

  _draw(b) {
    const open = b.pinned || b.hover;
    const now = this.now();
    const head = `<div class="ltmc-warning-head"><b>${escapeHtml(b.pub.name)}</b> (${b.pub.rows.length})</div>`;
    const rows = open ? b.pub.rows.map((r) => {
      const left = r.at !== null ? countdown(r.at, now) : r.value;
      const sub = [r.kind, r.sources].filter((x) => x).map(escapeHtml).join(" · ");
      return `<div class="ltmc-warning-row"><b>${escapeHtml(r.title)}</b> <span class="ltmc-warning-left">${escapeHtml(left)}</span>` +
        (sub ? `<div class="ltmc-warning-sub" style="font-size: 11px; color: #555;">${sub}</div>` : "") + "</div>";
    }).join("") : "";
    b.el.setAttribute("aria-expanded", String(open));
    b.el.innerHTML = head + rows;
  }

  _tick() {
    const any = [...this.boxes.values()].some((b) => b.pinned || b.hover);
    if (any && this.timer === undefined) {
      this.timer = setInterval(() => {
        for (const b of this.boxes.values()) if (b.pinned || b.hover) this._draw(b);
        if (![...this.boxes.values()].some((b) => b.pinned || b.hover)) this._stop();
      }, TICK_MS);
    } else if (!any) {
      this._stop();
    }
  }

  _stop() {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  dispose() {
    this._stop();
    for (const b of this.boxes.values()) b.el.remove();
    this.boxes.clear();
  }
}
