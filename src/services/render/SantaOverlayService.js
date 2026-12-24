import L from "leaflet";
import Logger from "../../util/Logger.js";
import { escapeHtml } from "../../util/Html.js";
import { santaAt } from "../../santa/SantaFlight.js";
import { SANTA_SVG, SHADOW_SVG, ART_BOX, ART_ANCHOR } from "../../santa/santaArt.js";

/**
 * Santa on the map, from 10:00 UTC on 24 December until he is home. Drawn by the card alone, from the clock
 * (santa/SantaFlight.js): no entity, no feed, no request. A "Santa" checkbox joins the layer list at take-off and leaves it
 * at landing; the viewer's choice is remembered like any overlay's. Outside the flight there is nothing but a slow timer.
 * Nothing here may stop the map: any failure takes Santa away and leaves the rest.
 */

/** The checkbox label, and the key the viewer's choice is kept under: never rename it. */
export const SANTA_NAME = "Santa";
export const SANTA_PANE = "ltmcSanta";
/** How often take-off and landing are looked for, and he is moved while out of view. */
export const TICK_MS = 1000;
/** The team's width in px: [from this zoom up, width]. */
export const WIDTHS = Object.freeze([[7, 250], [4, 200], [0, 150]]);

/** Where his shadow falls, right and down, as a share of the team's width: on a roof, and at his full height. */
export const SHADOW_NEAR = Object.freeze([0.01, 0.025]);
export const SHADOW_FAR = Object.freeze([0.14, 0.28]);

export const SANTA_CSS = `
  .ltmc-santa { width: 0 !important; height: 0 !important; }
  .ltmc-santa-team { position: absolute; left: 0; top: 0; width: 0; height: 0; transition: transform 0.5s ease-out; }
  .ltmc-santa svg { position: absolute; display: block; max-width: none; overflow: visible;
    filter: drop-shadow(1px 0 0 #fff) drop-shadow(-1px 0 0 #fff) drop-shadow(0 1px 0 #fff) drop-shadow(0 -1px 0 #fff); }
  .ltmc-santa-shadow { position: absolute; left: 0; top: 0; width: 0; height: 0; opacity: 0.24; pointer-events: none; }
  .ltmc-santa-shadow svg { filter: brightness(0) blur(2px); }
  .ltmc-santa-glow { animation: ltmc-santa-glow 1.2s linear infinite; }
  .ltmc-santa-nose { animation: ltmc-santa-nose 1.2s linear infinite; }
  .ltmc-santa-shadow .ltmc-santa-nose { animation: none; }
  @keyframes ltmc-santa-glow { 0%, 55% { opacity: 1; } 62%, 93% { opacity: 0; } 100% { opacity: 1; } }
  @keyframes ltmc-santa-nose { 0%, 55% { fill: #ff1a1a; } 62%, 93% { fill: #6e1414; } 100% { fill: #ff1a1a; } }
  @media (prefers-reduced-motion: reduce) { .ltmc-santa-glow, .ltmc-santa-nose { animation: none; } .ltmc-santa-team { transition: none; } }
`;

/**
 * `santa`: absent or true offers him, ticked; false (or "off") never does; `{show: false}` offers him unticked.
 * @param {*} input the card's `santa`
 * @returns {{enabled: boolean, show: boolean}}
 */
export function parseSantaOption(input) {
  if (input === false || input === "off") return { enabled: false, show: false };
  return { enabled: true, show: !(input && typeof input === "object" && input.show === false) };
}

/**
 * @param {number} zoom
 * @returns {number} the team's width, px
 */
export function widthAt(zoom) {
  return (WIDTHS.find(([z]) => zoom >= z) ?? WIDTHS[WIDTHS.length - 1])[1];
}

/**
 * The hover box's lines.
 * @param {ReturnType<typeof santaAt>} s
 * @param {number} now ms
 * @returns {string} HTML
 */
export function santaLabel(s, now) {
  const min = Math.floor((s.arrives - now) / 60000);
  const when = min < 1 ? "in under a minute" : `in ${min} min`;
  const next = s.home ? `Home to the ${s.next} ${when}` : `Next: ${s.next} ${when}`;
  const line = s.stopped ? `On a roof in ${s.last}` : `Last stop: ${s.last}`;
  return [`<b>Santa Claus</b>`, escapeHtml(line), escapeHtml(next)].join("<br>");
}

/** His shadow under him; it takes the team's turn, and falls the same way whichever way he faces. */
const PICTURE = `<div class="ltmc-santa-shadow"><div class="ltmc-santa-team">${SHADOW_SVG}</div></div><div class="ltmc-santa-team">${SANTA_SVG}</div>`;

/**
 * Where the shadow is drawn from him, px. The higher he is, the farther off.
 * @param {number} high 0 on a roof to 1
 * @param {number} width the team's width, px
 * @returns {number[]} right, down
 */
export function shadowAt(high, width) {
  return [0, 1].map((i) => (SHADOW_NEAR[i] + (SHADOW_FAR[i] - SHADOW_NEAR[i]) * high) * width);
}

export default class SantaOverlayService {
  /**
   * @param {object} map Leaflet map
   * @param {*} option the card's `santa`
   * @param {{addOverlay: Function, removeOverlay: Function}} overlays the layer control (TileLayersService)
   * @param {{now?: Function, reducedMotion?: Function}} [deps] for tests
   */
  constructor(map, option, overlays, deps = {}) {
    this.map = map;
    this.opt = parseSantaOption(option);
    this.overlays = overlays;
    this.now = deps.now ?? (() => Date.now());
    this.reducedMotion = deps.reducedMotion ?? (() => Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches));
    this.group = null;
    this.marker = null;
    this.timer = null;
    this.frame = null;
    this.zooming = false;
    this.disposed = false;
    this._onZoomStart = () => { this.zooming = true; };
    this._onZoomEnd = () => { this.zooming = false; this._guard(() => { this._size(); this._draw(); }); };
    this._onMove = () => this._guard(() => this._draw());
  }

  /** Look now, then every second. Never throws. */
  setup() {
    if (!this.opt.enabled || this.disposed || this.timer !== null) return;
    this.timer = setInterval(() => this._guard(() => this._tick()), TICK_MS);
    this._guard(() => this._tick());
  }

  /** @param {Function} work what to do; a failure ends Santa, never the map */
  _guard(work) {
    if (this.disposed) return;
    try {
      work();
    } catch (e) {
      Logger.error("[Santa] failed; the map goes on without him", e);
      this.cleanup();
    }
  }

  _tick() {
    const flying = santaAt(this.now()) !== null;
    if (flying && !this.group) {
      this.group = L.layerGroup([]);
      this.group.on("add", () => this._guard(() => this._start()));
      this.group.on("remove", () => this._stop());
      this.overlays.addOverlay(this.group, SANTA_NAME, this.opt.show);
    } else if (!flying && this.group) {
      this._withdraw();
    }
    if (this.marker) this._draw();
  }

  /** He is on the map: the marker, and the map's events. */
  _start() {
    if (this.marker) return;
    const s = santaAt(this.now());
    if (!s) return;
    // Leaflet still answers with a pane that cleanup() took out of the page.
    if (!this.map.getPane(SANTA_PANE)?.isConnected) this.map.createPane(SANTA_PANE);
    this.marker = L.marker(this._near(s), {
      pane: SANTA_PANE,
      keyboard: false,
      icon: L.divIcon({ className: "ltmc-santa", html: PICTURE, iconSize: [0, 0] }),
    });
    this.marker.bindTooltip(() => { const at = this.now(), p = santaAt(at); return p ? santaLabel(p, at) : SANTA_NAME; }, { direction: "top", offset: [0, -28] });
    this.marker.on("click", () => this.marker?.openTooltip());
    this.group.addLayer(this.marker);
    this.map.on("zoomstart", this._onZoomStart);
    this.map.on("zoomend", this._onZoomEnd);
    this.map.on("moveend", this._onMove);
    this._size();
    this._draw();
  }

  /** He is off the map (unticked, landed or torn down). */
  _stop() {
    if (this.frame !== null) { cancelAnimationFrame(this.frame); this.frame = null; }
    this.map?.off("zoomstart", this._onZoomStart);
    this.map?.off("zoomend", this._onZoomEnd);
    this.map?.off("moveend", this._onMove);
    this.zooming = false;
    if (this.marker) { const m = this.marker; this.marker = null; this.group?.removeLayer(m); }
  }

  /**
   * His position on the copy of the world nearest the middle of the view: Leaflet's worlds repeat, a marker does not.
   * @param {{lat: number, lng: number}} s
   * @returns {number[]}
   */
  _near(s) {
    const mid = this.map.getCenter().lng;
    return [s.lat, s.lng + 360 * Math.round((mid - s.lng) / 360)];
  }

  /** Move, turn and face him; keep going every frame while he is in view. */
  _draw() {
    if (!this.marker || this.zooming) return;
    const now = this.now();
    const s = santaAt(now);
    if (!s) return;
    const at = this._near(s);
    this.marker.setLatLng(at);
    const el = this.marker.getElement();
    const teams = el ? [...el.querySelectorAll(".ltmc-santa-team")] : [];
    const turn = `${s.west ? "scaleX(-1) " : ""}rotate(${s.tilt.toFixed(1)}deg)`;
    if (teams.length && this.turn !== turn) {
      for (const team of teams) {
        // A flip is at once: easing from one side to the other would fold the team flat.
        if (this.west !== s.west) { team.style.transition = "none"; team.style.transform = turn; void team.offsetWidth; team.style.transition = ""; }
        team.style.transform = turn;
      }
      this.turn = turn;
      this.west = s.west;
    }
    const fall = shadowAt(s.high, widthAt(this.map.getZoom())).map((px) => `${px.toFixed(1)}px`).join(", ");
    const shadow = el?.querySelector(".ltmc-santa-shadow");
    if (shadow && this.fall !== fall) { shadow.style.transform = `translate(${fall})`; this.fall = fall; }
    // The words change by the second; the picture by the frame.
    const second = Math.floor(now / 1000);
    if (second !== this.second && this.marker.isTooltipOpen()) this.marker.setTooltipContent(santaLabel(s, now));
    this.second = second;
    if (this.frame === null && !this.reducedMotion() && this.map.getBounds().pad(0.5).contains(at)) {
      this.frame = requestAnimationFrame(() => { this.frame = null; this._guard(() => this._draw()); });
    }
  }

  /** The team's size for this zoom, its sleigh on the position. */
  _size() {
    this.turn = undefined;
    this.fall = undefined;
    const w = widthAt(this.map.getZoom());
    const k = w / ART_BOX[2];
    for (const svg of this.marker?.getElement()?.querySelectorAll("svg") ?? []) {
      svg.style.width = `${w}px`;
      svg.style.height = `${ART_BOX[3] * k}px`;
      svg.style.left = `${(ART_BOX[0] - ART_ANCHOR[0]) * k}px`;
      svg.style.top = `${(ART_BOX[1] - ART_ANCHOR[1]) * k}px`;
    }
  }

  /** Landed: the checkbox first, so leaving the map is not stored as the viewer's choice. */
  _withdraw() {
    const g = this.group;
    if (!g) return;
    this.overlays?.removeOverlay(g);
    g.remove();
    this.group = null;
  }

  /** Teardown: the timer, the marker, the checkbox and the pane. */
  cleanup() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    try {
      this._withdraw();
      this._stop();
      this.map?.getPane?.(SANTA_PANE)?.remove?.();
    } catch (e) {
      Logger.error("[Santa] cleanup", e);
    }
  }
}
