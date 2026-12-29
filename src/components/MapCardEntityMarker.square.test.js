import { describe, expect, it, jest } from "@jest/globals";

jest.mock("lit", () => {
  const join = (v) => (Array.isArray(v) ? v.join("") : String(v ?? ""));
  const tpl = (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? join(values[i]) : ""), "");
  return { LitElement: class {}, html: tpl, svg: tpl, css: tpl, unsafeCSS: (s) => s };
});

import MapCardEntityMarker, { SQUARE_RADIUS, arrowSize, squareEdgePx, squareWidthPx } from "./MapCardEntityMarker.js";
import { MARKER_SHAPES, parseMarkerShape } from "../configs/EntityConfig.js";
import { isPlain } from "../markers/CanvasMarkerLayer.js";
import { LATE_COLOR } from "../util/Lateness.js";

// 06_MAP_CONTRACT.md D4a-square (2026-12-28): Sydney's trains, metro and trams, a rounded square in the line's colour
// with a white edge.
const TEAL = "#168388", WHITE = "#FFFFFF";
const render = (props) => {
  const m = new MapCardEntityMarker();
  Object.assign(m, { size: 28, title: "M1", prefix: "", suffix: "", label: "", color: TEAL, ringColor: WHITE,
    ringWidth: "2", innerRingColor: "", innerRingWidth: "", labelColor: WHITE, labelOutline: "none", shape: "square",
    symbol: "", labelPlacement: "", symbolColor: "", symbolOutline: "", rotationTransition: "3", arrow: "",
    arrowColor: "", arrowOutline: "", delayBadge: "", delayLevel: "", pulse: "", ...props });
  return m.render();
};
const style = (out) => (out.match(/<div\s+class="marker square[^"]*"\s+style="([^"]*)"/) || [])[1];

describe("the square: a contract shape", () => {
  it("is read exactly and is never a canvas marker", () => {
    expect(MARKER_SHAPES).toContain("square");
    expect(parseMarkerShape("square")).toBe("square");
    for (const v of ["Square", " square", "box"]) expect(parseMarkerShape(v)).toBeNull();
    expect(isPlain({ color: TEAL, "ring-color": "", "ring-width": "", shape: "square" })).toBe(false);
  });

  it("square for a line of one or two characters, wider for a longer one", () => {
    expect([squareWidthPx("M1", 28), squareWidthPx("", 28), squareWidthPx(null, 28)]).toEqual([28, 28, 28]);
    expect(squareWidthPx("NLR", 28)).toBe(35);
    expect(style(render({ title: "NLR" }))).toContain("width: 35px; border-radius: 6.16px; left: -3.5px;");
  });

  it("the disc's own keys: fill, ring, label", () => {
    const st = style(render({}));
    expect(st).toContain(`background-color: ${TEAL}; border-color: ${WHITE}; border-width: 2px;`);
    expect(st).toContain(`color: ${WHITE}; text-shadow: none;`);
    expect(st).toContain("height: 28px; width: 28px; border-radius: 6.16px;");
    expect(render({})).toContain("M1");
  });

  it("a picture or an icon wins", () => {
    expect(render({ picture: "/x.png" })).not.toContain("marker square");
    expect(render({ icon: "mdi:tram" })).not.toContain("marker square");
  });
});

describe("the square's arrow", () => {
  it("its base never cuts the rounded box, at any bearing", () => {
    for (const w of [28, 35]) for (let deg = 0; deg < 360; deg += 1) {
      const d = squareEdgePx(deg, w, 28), t = (deg * Math.PI) / 180, r = 28 * SQUARE_RADIUS;
      const u = [Math.sin(t), -Math.cos(t)];
      let reach = -Infinity;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        reach = Math.max(reach, sx * (w / 2 - r) * u[0] + sy * (14 - r) * u[1] + r);
      }
      expect(d).toBeCloseTo(reach, 9);
    }
  });

  it("on the sides at 14 px, nearer than a sharp corner at 45 degrees; no angle, no arrow", () => {
    expect(squareEdgePx(0, 28, 28)).toBeCloseTo(14, 9);
    expect(squareEdgePx("90", 28, 28)).toBeCloseTo(14, 9);
    expect(squareEdgePx(-45, 28, 28)).toBeLessThan(14 * Math.SQRT2);
    expect(render({ arrow: "0" })).toContain(`style="top: ${-arrowSize(28).h}px;`);
    expect(render({ arrow: "" })).not.toContain("arrow-frame");
  });
});

describe("lateness and the heading tag, as on a pill", () => {
  it("the badge past the square and its arrow, the pulse outside its edge", () => {
    const out = render({ title: "NLR", arrow: "90", delayBadge: "+12", delayLevel: "amber", pulse: "true" });
    expect(out).toContain('class="label-with-badge" style="min-width: 59px;"');
    expect(out).toContain(`<div class="stall-pulse" style="inset: -4px; border-color: ${LATE_COLOR}; --ltmc-pulse-sx:`);
  });

  it("with a heading tag it stays square and empty", () => {
    const out = render({ title: "NLR", labelPlacement: "heading", arrow: "90" });
    expect(style(out)).toContain("height: 28px; width: 28px;");
    expect(out).toContain("heading-tag");
    expect(out).not.toContain("arrow-frame");
  });
});
