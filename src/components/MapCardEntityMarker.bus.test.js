import { describe, expect, it, jest } from "@jest/globals";

jest.mock("lit", () => {
  const join = (v) => (Array.isArray(v) ? v.join("") : String(v ?? ""));
  const tpl = (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? join(values[i]) : ""), "");
  return { LitElement: class {}, html: tpl, svg: tpl, css: tpl, unsafeCSS: (s) => s };
});

import MapCardEntityMarker, {
  BUS_GLASS, BUS_WHEEL_DROP, arrowSize, busEdgePx, busFacesWest, busParts, busWidthPx,
} from "./MapCardEntityMarker.js";
import { MARKER_SHAPES, parseMarkerShape } from "../configs/EntityConfig.js";
import { isPlain } from "../markers/CanvasMarkerLayer.js";

// 06_MAP_CONTRACT.md D4a-bus (2026-12-21): a railroad's replacement bus, first DSB's, in the colour of the line it
// replaces.
const RED = "#E63511", BLACK = "#000000";
const render = (props) => {
  const m = new MapCardEntityMarker();
  Object.assign(m, { size: 28, title: "91844", prefix: "", suffix: "", label: "", color: RED, ringColor: BLACK,
    ringWidth: "3", innerRingColor: "", innerRingWidth: "", labelColor: BLACK, labelOutline: "none", shape: "bus",
    symbol: "", labelPlacement: "", symbolColor: "", symbolOutline: "", rotationTransition: "3", arrow: "",
    arrowColor: "", arrowOutline: "", delayBadge: "", delayLevel: "", pulse: "", ...props });
  return m.render();
};

describe("the bus: a contract shape", () => {
  it("is read exactly, and never goes to the canvas", () => {
    expect(MARKER_SHAPES).toContain("bus");
    expect(parseMarkerShape("bus")).toBe("bus");
    for (const v of ["Bus", " bus", "coach"]) expect(parseMarkerShape(v)).toBeNull();
    expect(isPlain({ color: RED, "ring-color": "", "ring-width": "", shape: "bus" })).toBe(false);
  });

  it("a picture or an icon wins", () => {
    expect(render({ picture: "/x.png" })).not.toContain("bus-shape");
    expect(render({ icon: "mdi:bus" })).not.toContain("bus-shape");
  });
});

describe("its size", () => {
  it("as wide as its label and windscreen, never under twice its height", () => {
    expect(busWidthPx("91844", 28)).toBe(67);
    expect(busWidthPx("1901", 28)).toBe(59);
    expect(busWidthPx("7", 28)).toBe(56);
    expect(busWidthPx(null, 28)).toBe(56);
  });

  it("centred on its position", () => {
    expect(render({})).toContain("height: 28px; width: 67px; left: -19.5px;");
  });

  it("the body and its outline stay inside the box, the wheels below it", () => {
    for (const [w, h, line] of [[67, 28, 3], [56, 28, 1], [130, 46, 4]]) {
      const b = busParts(w, h, line);
      const n = (b.body + b.glass).match(/-?[\d.]+/g).map(Number);
      n.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(line / 2 - 0.01);
        expect(v).toBeLessThanOrEqual((i % 2 ? h : w) - line / 2 + 0.01);
      });
      expect(b.wheels[0]).toBeGreaterThan(b.wheelR);
      expect(b.wheels[1]).toBeLessThan(w - b.wheelR);
      expect(b.wheelY + b.wheelR + 0.5).toBeLessThanOrEqual(h * (1 + BUS_WHEEL_DROP) + 0.05 * h);
    }
  });
});

describe("its look", () => {
  it("the fill, the ring's colour and drawn width, the windscreen, the number", () => {
    const out = render({});
    expect(out).toMatch(new RegExp(`fill="${RED}" stroke="${BLACK}" stroke-width="3"`));
    expect(out).toContain(BUS_GLASS);
    expect(out).toMatch(/<span class="bus-label" style="left: -5.5px;">91844<\/span>/);
  });

  it("without a ring colour the outline is the fill", () => {
    expect(render({ ringColor: "" })).toContain(`fill="${RED}" stroke="${RED}"`);
  });

  it("no dark square behind it", () => {
    expect(String(MapCardEntityMarker.styles)).toMatch(/\.marker\.bus\.dark \{\s*background: transparent;/);
  });
});

describe("it faces the way it runs, upright", () => {
  it("east or west of north; due north, due south or no bearing: east", () => {
    for (const d of [270, 200, 340, -90, 630, "181"]) expect(busFacesWest(d)).toBe(true);
    for (const d of [90, 0, 180, 360, 450, "", null, undefined, "x"]) expect(busFacesWest(d)).toBe(false);
  });

  it("the drawing is mirrored, the number is not and moves behind the windscreen", () => {
    const out = render({ arrow: "270" });
    expect(out).toMatch(/class="bus-shape"[^>]*style="transform: scaleX\(-1\);"/);
    expect(out).toMatch(/<span class="bus-label" style="left: 5.5px;">91844/);
    expect(render({ arrow: "90" })).not.toContain("scaleX(-1)");
  });
});

describe("the arrow", () => {
  it("on the body's edge, and below the wheels to the south", () => {
    expect(busEdgePx(0, 67, 28)).toBeCloseTo(14, 9);
    expect(busEdgePx(90, 67, 28)).toBeCloseTo(33.5, 6);
    expect(busEdgePx(270, 67, 28)).toBeCloseTo(33.5, 6);
    expect(busEdgePx(180, 67, 28)).toBeCloseTo(14 + 5.3, 6);
    expect(busEdgePx("x", 67, 28)).toBeCloseTo(14, 9);
    expect(render({ arrow: "0" })).toContain("arrow-frame");
  });

  it("at every bearing both ends of its base are clear of the body and the wheels", () => {
    const half = arrowSize(28).w / 2;
    for (let deg = 0; deg < 360; deg += 1) {
      const t = (deg * Math.PI) / 180, d = busEdgePx(deg, 67, 28);
      const ends = [-half, half].map((s) => [d * Math.sin(t) + s * Math.cos(t), -d * Math.cos(t) + s * Math.sin(t)]);
      const top = ends.every(([, y]) => y <= -14 + 1e-6), bottom = ends.every(([, y]) => y >= 14 + 5.3 - 1e-6);
      const side = ends.every(([x]) => x >= 33.5 - 1e-6) || ends.every(([x]) => x <= -33.5 + 1e-6);
      expect(top || bottom || side).toBe(true);
    }
    expect(render({})).not.toContain("arrow-frame");
  });
});

describe("lateness and the heading tag, as on a pill", () => {
  it("the badge starts past the bus; the stall pulse grows evenly", () => {
    const out = render({ delayBadge: "+12", delayLevel: "amber", pulse: "true" });
    expect(out).toMatch(/label-with-badge" style="min-width: 67px;"/);
    expect(out).toMatch(/stall-pulse"[^>]*--ltmc-pulse-sx:/);
  });

  it("its label as a tag: an empty body at its least width", () => {
    const out = render({ labelPlacement: "heading", arrow: "90" });
    expect(out).toContain("width: 56px");
    expect(out).not.toContain("bus-label");
  });
});
