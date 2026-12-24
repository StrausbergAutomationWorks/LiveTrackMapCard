import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import L from "leaflet";
import SantaOverlayService, { parseSantaOption, widthAt, shadowAt, santaLabel, SANTA_NAME, SANTA_PANE, SANTA_CSS, TICK_MS } from "./SantaOverlayService.js";
import TileLayersService, { OVERLAY_STORAGE_PREFIX } from "./TileLayersRenderService.js";
import { STOPS, LANDING_S } from "../../santa/santaRoute.js";
import { santaAt } from "../../santa/SantaFlight.js";
import Logger from "../../util/Logger.js";

// Real Leaflet and the real layer control; the clock and the frames are driven by hand.
const T0 = Date.UTC(2026, 11, 24, 10);
const KEY = OVERLAY_STORAGE_PREFIX + SANTA_NAME;
const roof = STOPS.find((s) => s[0] === "Chicago");
let clock, frames, map, layers, store, svc;

const make = (option, { controlled = true, reduced = false } = {}) => {
  layers = new TileLayersService(map, [], [], null, null, null, store, controlled, false);
  svc = new SantaOverlayService(map, option, layers, { now: () => clock, reducedMotion: () => reduced });
  svc.setup();
  return svc;
};
const go = (s) => { clock = T0 + s * 1000; jest.advanceTimersByTime(TICK_MS); };
const boxes = () => [...map.getContainer().querySelectorAll(".leaflet-control-layers-overlays label")].filter((l) => l.textContent.trim() === SANTA_NAME);
const santa = () => map.getContainer().querySelectorAll(".ltmc-santa");

beforeEach(() => {
  jest.useFakeTimers();
  clock = T0 - 5000;
  frames = [];
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  globalThis.cancelAnimationFrame = () => { frames = []; };
  const kept = new Map();
  store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: 800 });
  Object.defineProperty(el, "clientHeight", { value: 600 });
  document.body.appendChild(el);
  map = L.map(el, { zoomAnimation: false }).setView([41.88, -87.63], 8);
});
afterEach(() => { svc?.cleanup(); map.remove(); document.body.innerHTML = ""; jest.useRealTimers(); jest.restoreAllMocks(); });

describe("the checkbox", () => {
  it("is there from take-off to landing only, ticked", () => {
    make();
    expect([boxes().length, santa().length]).toEqual([0, 0]);
    go(0);
    expect([boxes().length, santa().length]).toEqual([1, 1]);
    expect(boxes()[0].querySelector("input").checked).toBe(true);
    go(LANDING_S);
    expect([boxes().length, santa().length]).toEqual([0, 0]);
  });

  it("hides and brings back Santa, and is remembered", () => {
    make();
    go(10);
    boxes()[0].querySelector("input").click();
    expect([santa().length, store.getItem(KEY)]).toEqual([0, "0"]);
    boxes()[0].querySelector("input").click();
    expect([santa().length, store.getItem(KEY)]).toEqual([1, "1"]);
  });

  it("stays off for a viewer who turned him off", () => {
    store.setItem(KEY, "0");
    make();
    go(10);
    expect([boxes().length, santa().length]).toEqual([1, 0]);
  });

  it("landing and teardown are not stored as the viewer's choice", () => {
    make();
    go(10);
    go(LANDING_S);
    svc.cleanup();
    expect(store.getItem(KEY)).toBeNull();
  });

  it("without a layer control he is simply drawn, and goes at landing", () => {
    make(undefined, { controlled: false });
    go(10);
    expect(santa().length).toBe(1);
    go(LANDING_S);
    expect(santa().length).toBe(0);
  });
});

describe("the option", () => {
  it("santa: false never offers him", () => {
    make(false);
    go(10);
    expect([svc.timer, boxes().length, santa().length]).toEqual([null, 0, 0]);
  });
  it("santa: {show: false} offers him unticked", () => {
    make({ show: false });
    go(10);
    expect([boxes().length, santa().length]).toEqual([1, 0]);
  });
  it.each([[undefined, true, true], [true, true, true], [null, true, true], ["off", false, false], [{ show: true }, true, true]])(
    "%p", (v, enabled, show) => expect(parseSantaOption(v)).toEqual({ enabled, show }));
});

describe("the marker", () => {
  it("stands on Chicago when he is there, in his own pane", () => {
    make();
    go((roof[3] + roof[4]) / 2);
    expect(svc.marker.getLatLng()).toMatchObject({ lat: roof[1], lng: roof[2] });
    expect(map.getPane(SANTA_PANE).contains(santa()[0])).toBe(true);
  });

  it("is mirrored flying west and not flying east", () => {
    make();
    const i = STOPS.indexOf(roof);
    const team = () => santa()[0].querySelector(".ltmc-santa-team").style.transform;
    const west = STOPS.findIndex((s, k) => k > i && santaAt(T0 + (s[4] + 5) * 1000).west);
    const east = STOPS.findIndex((s, k) => k > i && !santaAt(T0 + (s[4] + 5) * 1000).west);
    go(STOPS[west][4] + 5);
    expect(team()).toMatch(/^scaleX\(-1\) rotate/);
    go(STOPS[east][4] + 5);
    expect(team()).toMatch(/^rotate/);
  });

  it("is drawn on the copy of the world in view", () => {
    map.setView([-44, 183], 5);
    make();
    go(STOPS[1][3] + 5);
    expect(svc.marker.getLatLng().lng).toBeCloseTo(STOPS[1][2] + 360, 5);
    map.setView([-44, -177], 5);
    expect(svc.marker.getLatLng().lng).toBeCloseTo(STOPS[1][2], 5);
  });

  it("goes over the date line without a jump on the screen", () => {
    map.setView([-44, 180], 6);
    make();
    go(STOPS[1][4]);
    const signs = new Set();
    let was = null;
    for (let t = STOPS[1][4]; t < STOPS[2][3]; t++) {
      clock = T0 + t * 1000;
      svc._draw();
      signs.add(Math.sign(santaAt(clock).lng));
      const x = map.latLngToContainerPoint(svc.marker.getLatLng()).x;
      if (was !== null) expect(Math.abs(x - was)).toBeLessThan(5);
      was = x;
    }
    expect([...signs].sort()).toEqual([-1, 1]);
  });

  it("runs every frame in view, once a second out of view or with reduced motion", () => {
    make();
    go(roof[3] + 1);
    expect(frames.length).toBe(1);
    frames.splice(0).forEach((f) => f());
    expect(frames.length).toBe(1);
    svc.cleanup();
    frames = [];
    make(undefined, { reduced: true });
    expect([santa().length, frames.length]).toEqual([1, 0]);
    svc.cleanup();
    map.setView([0, 60], 8);
    make();
    expect([santa().length, frames.length]).toEqual([1, 0]);
  });

  it("holds still while the map zooms, then takes the new zoom's size", () => {
    make();
    go(roof[4] + 20);
    const was = svc.marker.getLatLng();
    map.fire("zoomstart");
    go(roof[4] + 40);
    expect(svc.marker.getLatLng()).toEqual(was);
    map.setView([41.88, -87.63], 3);
    expect(svc.marker.getLatLng()).not.toEqual(was);
    expect(santa()[0].querySelector("svg").style.width).toBe("150px");
  });

  it("casts a shadow close by on a roof and far off in flight, down and right whichever way he faces", () => {
    make();
    const shadow = () => santa()[0].querySelector(".ltmc-santa-shadow").style.transform;
    const px = (h) => `translate(${shadowAt(h, 250).map((v) => `${v.toFixed(1)}px`).join(", ")})`;
    go(roof[3] + 5);
    expect(shadow()).toBe(px(0));
    go(roof[4] + 40);
    expect([svc.west, shadow()]).toEqual([true, px(1)]);
    expect(shadowAt(1, 250)).toEqual([35, 70]);
    expect(santa()[0].querySelectorAll(".ltmc-santa-shadow .ltmc-santa-glow, .ltmc-santa-shadow defs").length).toBe(0);
    expect(santa()[0].querySelectorAll(".ltmc-santa-nose").length).toBe(2);
  });

  it("sizes", () => expect([0, 3, 4, 6, 7, 18].map(widthAt)).toEqual([150, 150, 200, 200, 250, 250]));

  it("says where he was and where he is going, and keeps it current", () => {
    make();
    go(roof[3] + 5);
    svc.marker.fire("click");
    const text = () => map.getPane("tooltipPane").textContent;
    expect(text()).toContain("On a roof in Chicago");
    go(roof[4] + 5);
    expect(text()).toContain("Last stop: Chicago");
    expect(santaLabel(santaAt(T0 + (LANDING_S - 600) * 1000), T0 + (LANDING_S - 600) * 1000)).toContain("Home to the North Pole in 10 min");
    expect(santaLabel({ stopped: false, last: "<b>x", next: "y", arrives: 1000 }, 0)).toContain("&lt;b&gt;x");
  });
});

describe("a failure", () => {
  it("takes Santa away and nothing else", () => {
    const error = jest.spyOn(Logger, "error").mockImplementation(() => {});
    make();
    go(10);
    svc.marker.setLatLng = () => { throw new Error("sleigh"); };
    expect(() => go(12)).not.toThrow();
    expect(error).toHaveBeenCalledTimes(1);
    expect([svc.disposed, santa().length, boxes().length, svc.timer]).toEqual([true, 0, 0, null]);
    expect(() => map.setView([0, 0], 3)).not.toThrow();
  });
  it("cleanup leaves no pane and is safe twice", () => {
    make();
    go(10);
    svc.cleanup();
    svc.cleanup();
    expect(map.getContainer().querySelector(".leaflet-ltmcSanta-pane")).toBeNull();
  });
});

it("the styles still the nose and the turn for reduced motion", () => expect(SANTA_CSS).toMatch(/prefers-reduced-motion: reduce/));
