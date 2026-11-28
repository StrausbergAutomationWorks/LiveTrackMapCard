import { describe, expect, it, jest } from "@jest/globals";

jest.mock("lit", () => {
  const join = (v) => (Array.isArray(v) ? v.join("") : String(v ?? ""));
  const tpl = (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? join(values[i]) : ""), "");
  return { LitElement: class {}, html: tpl, svg: tpl, css: tpl, unsafeCSS: (s) => s };
});

import MapCardEntityMarker, {
  PILL_CHAR_PX, PILL_PAD_PX, arrowSize, badgeMinWidth, headingTag, pillEdgePx, pillLeftStyle, pillPulseStyle, pillWidthPx,
} from "./MapCardEntityMarker.js";
import { MARKER_SHAPES, parseMarkerShape } from "../configs/EntityConfig.js";
import { isPlain } from "../markers/CanvasMarkerLayer.js";
import { LATE_COLOR, LATENESS_CSS } from "../util/Lateness.js";

// 06_MAP_CONTRACT.md D4a-pill (2026-11-28): the Netherlands' Intercity trains from 13 December 2026,
// a stadium as tall as the rule's size (28 px) and as wide as its label. Colours from the research note: IC5 in NS's
// blue 0067B3 with a white ring inside a black one, labels outlined in the fill.
const BLUE = "#0067B3", WHITE = "#FFFFFF", BLACK = "#000000";
const render = (props) => {
  const m = new MapCardEntityMarker();
  Object.assign(m, { size: 28, title: "IC240", prefix: "", suffix: "", label: "", color: BLUE, ringColor: BLACK,
    ringWidth: "2", innerRingColor: WHITE, innerRingWidth: "1.5", labelColor: WHITE, labelOutline: BLUE, shape: "pill",
    symbol: "", labelPlacement: "", symbolColor: "", symbolOutline: "", rotationTransition: "3", arrow: "",
    arrowColor: "", arrowOutline: "", delayBadge: "", delayLevel: "", pulse: "", ...props });
  return m.render();
};
const markerStyle = (out) => (out.match(/<div\s+class="marker pill[^"]*"\s+style="([^"]*)"/) || [])[1];
const frame = (out) => (out.match(/<div class="arrow-frame" style="([^"]*)">/) || [])[1];
const arrowTop = (out) => Number((out.match(/<svg class="arrow"[^>]*style="top: (-?[\d.]+)px;/) || [])[1]);

describe("the pill: a contract shape", () => {
  it("is read exactly, as every shape", () => {
    expect(MARKER_SHAPES).toContain("pill");
    expect(parseMarkerShape("pill")).toBe("pill");
    for (const v of ["Pill", " pill", "pill ", "PILL", "stadium"]) expect(parseMarkerShape(v)).toBeNull();
  });

  it("never goes to the canvas: a pill is always a DOM marker", () => {
    const plain = { color: BLUE, "ring-color": "", "ring-width": "" };
    expect(isPlain(plain)).toBe(true);
    expect(isPlain({ ...plain, shape: "pill" })).toBe(false);
  });
});

describe("pillWidthPx: as wide as its label, never narrower than tall", () => {
  it("the estimate is 8.4 px a character and 9 px each side", () => {
    expect([PILL_CHAR_PX, PILL_PAD_PX]).toEqual([8.4, 9]);
    expect(pillWidthPx("IC240", 28)).toBe(60);
    expect(pillWidthPx("ICD38", 32)).toBe(60);
    expect(pillWidthPx("IC5", 28)).toBe(43);
    expect(pillWidthPx(12345, 28)).toBe(60);
  });

  it("a short or empty label: as wide as tall", () => {
    expect(pillWidthPx("IC5", 46)).toBe(46);
    expect(pillWidthPx("", 28)).toBe(28);
    expect(pillWidthPx(null, 28)).toBe(28);
    expect(pillWidthPx(undefined, 28)).toBe(28);
    expect(pillWidthPx("1", 28)).toBe(28);
  });
});

describe("pillEdgePx: the stadium's edge along a bearing", () => {
  // 60 x 28: half 30 x 14, the flat sides 16 either side of the centre.
  it("north and south the half height, east and west the half width", () => {
    expect(pillEdgePx(0, 60, 28)).toBeCloseTo(14, 9);
    expect(pillEdgePx(180, 60, 28)).toBeCloseTo(14, 9);
    expect(pillEdgePx(90, 60, 28)).toBeCloseTo(30, 9);
    expect(pillEdgePx(270, 60, 28)).toBeCloseTo(30, 9);
  });

  it("on a flat side, and on an end's half circle", () => {
    expect(pillEdgePx(45, 60, 28)).toBeCloseTo(14 * Math.SQRT2, 9);
    // 60 degrees misses the flat side (28 x sin 60 = 24.2 > 16): the end circle, centre (16, 0), radius 14.
    const s = Math.sin(Math.PI / 3);
    expect(pillEdgePx(60, 60, 28)).toBeCloseTo(s * 16 + Math.sqrt(s * s * 256 - 256 + 196), 9);
  });

  it("every bearing lands ON the stadium, and the two parts meet at the corner", () => {
    for (let deg = 0; deg < 360; deg += 1) {
      const r = pillEdgePx(deg, 60, 28), t = (deg * Math.PI) / 180;
      const x = Math.abs(Math.sin(t)) * r, y = Math.abs(Math.cos(t)) * r;
      if (x <= 16 + 1e-9) expect(y).toBeCloseTo(14, 6);
      else expect(Math.hypot(x - 16, y)).toBeCloseTo(14, 6);
    }
    const corner = (Math.atan2(16, 14) * 180) / Math.PI;
    expect(pillEdgePx(corner, 60, 28)).toBeCloseTo(Math.hypot(16, 14), 6);
    expect(pillEdgePx(corner + 1e-6, 60, 28)).toBeCloseTo(Math.hypot(16, 14), 4);
  });

  it("accumulated angles and strings; not a number is north; a circle is round", () => {
    expect(pillEdgePx(450, 60, 28)).toBeCloseTo(30, 9);
    expect(pillEdgePx(-90, 60, 28)).toBeCloseTo(30, 9);
    expect(pillEdgePx("90", 60, 28)).toBeCloseTo(30, 9);
    expect(pillEdgePx("x", 60, 28)).toBeCloseTo(14, 9);
    expect(pillEdgePx(undefined, 60, 28)).toBeCloseTo(14, 9);
    for (const deg of [0, 33, 90, 200]) expect(pillEdgePx(deg, 28, 28)).toBeCloseTo(14, 9);
  });
});

describe("the pill is centred on its position", () => {
  it("pillLeftStyle shifts a pill wider than the icon box by half the difference", () => {
    expect(pillLeftStyle(60, 28)).toBe(" left: -16px;");
    expect(pillLeftStyle(43, 28)).toBe(" left: -7.5px;");
    expect(pillLeftStyle(28, 28)).toBe("");
    expect(pillLeftStyle(20, 28)).toBe("");
  });

  it("the render carries the width, the height and the shift", () => {
    const st = markerStyle(render({}));
    expect(st).toContain("height: 28px; width: 60px; left: -16px;");
    expect(markerStyle(render({ title: "1" }))).toContain("height: 28px; width: 28px;");
    expect(markerStyle(render({ title: "1" }))).not.toContain("left:");
  });
});

describe("the pill's look: the disc's own keys", () => {
  it("fill, ring and width, inner ring, label colour and outline", () => {
    const st = markerStyle(render({}));
    expect(st).toContain(`background-color: ${BLUE}; border-color: ${BLACK}; border-width: 2px; box-shadow: inset 0 0 0 1.5px ${WHITE};`);
    expect(st).toContain(`color: ${WHITE};`);
    expect(st).toMatch(new RegExp(`text-shadow: [^;]*${BLUE}`));
  });

  it("the label inside, no star, shamrock or maple drawn", () => {
    const out = render({});
    expect(out).toMatch(/class="marker pill /);
    expect(out).toContain("IC240");
    for (const s of ["star-shape", "shamrock-shape", "maple-shape", "disc-symbol"]) expect(out).not.toContain(s);
  });

  it("a dark dashboard keeps the emitter's fill (inline wins over .marker.dark)", () => {
    const out = render({ extraCssClasses: "dark" });
    expect(out).toMatch(/class="marker pill dark"/);
    expect(markerStyle(out)).toContain(`background-color: ${BLUE};`);
  });

  it("a picture or an icon wins", () => {
    expect(render({ picture: "/x.png" })).not.toContain("marker pill");
    expect(render({ icon: "mdi:train" })).not.toContain("marker pill");
  });

  it("the styles: a stadium (its pulse: 'the stall pulse on a pill' below)", () => {
    const styles = MapCardEntityMarker.styles.join("\n");
    expect(styles).toMatch(/\.marker\.pill \{\s*border-radius: 999px;\s*white-space: nowrap;\s*\}/);
  });
});

describe("the pill's arrow sits on the stadium's edge", () => {
  const { w, h } = arrowSize(28);

  it("a frame as wide as the pill, centred on it, turned to the bearing", () => {
    const f = frame(render({ arrow: "90" }));
    expect(f).toContain("rotate(90deg)");
    expect(f).toContain("inset: auto; left: 50%; top: 50%; width: 60px; height: 60px; margin-left: -30px; margin-top: -30px;");
  });

  it("east: on the end, 30 px out; north: on the flat side, 14 px out", () => {
    expect([w, h]).toEqual([13, 10]);
    expect(arrowTop(render({ arrow: "90" }))).toBe(30 - 30 - h);
    expect(arrowTop(render({ arrow: "0" }))).toBe(30 - 14 - h);
    expect(arrowTop(render({ arrow: "45" }))).toBeCloseTo(30 - 14 * Math.SQRT2 - h, 2);
  });

  it("the disc's colours: its own, else the fill; its outline, else dark", () => {
    expect(render({ arrow: "90", arrowColor: "#FF0000", arrowOutline: WHITE })).toContain(`fill="#FF0000"\n                stroke="${WHITE}"`);
    expect(render({ arrow: "90" })).toContain(`fill="${BLUE}"\n                stroke="rgba(0, 0, 0, 0.8)"`);
  });

  it("no angle, no arrow", () => {
    expect(render({ arrow: "" })).not.toContain("arrow-frame");
  });
});

describe("the delay badge on a pill", () => {
  const box = (out) => Number((out.match(/<span class="label-with-badge" style="min-width: ([\d.]+)px;">/) || [])[1]);

  it("its box is at least the pill's width, so the badge starts past the pill", () => {
    expect(box(render({ delayBadge: "+12", delayLevel: "amber" }))).toBe(60);
    expect(badgeMinWidth(28, false, "2", 60)).toBe(60);
  });

  it("with an arrow, past the arrow's reach on both sides as well", () => {
    // 60 + 2 x (arrow 10 + ring 2) = 84.
    expect(box(render({ arrow: "90", delayBadge: "+12", delayLevel: "amber" }))).toBe(84);
    expect(badgeMinWidth(28, true, "2", 60)).toBe(84);
  });

  it("with a prefix and suffix the whole label's box is the pill's width too", () => {
    expect(box(render({ prefix: "P", suffix: "S", delayBadge: "+7", delayLevel: "amber" }))).toBe(60);
  });

  it("the disc is unchanged without a width", () => {
    expect(badgeMinWidth(28, true, "2")).toBe(52);
    expect(badgeMinWidth(28, false, "2", undefined)).toBe(28);
  });

  it("drawn in the lateness colour after the label", () => {
    expect(render({ delayBadge: "+12", delayLevel: "amber" }))
      .toMatch(new RegExp(`IC240<span class="delay-badge" style="color: ${LATE_COLOR};[^"]*">\\+12</span>`));
  });

  it("on time: nothing", () => {
    const out = render({});
    expect(out).not.toContain("delay-badge");
    expect(out).not.toContain("label-with-badge");
  });
});

describe("the stall pulse on a pill", () => {
  it("a late, stalled pill pulses outside its drawn ring, with its own horizontal scale", () => {
    // Ring 2 drawn 2 px: the box starts 4 px out, 68 x 36; 1 + 0.8 x 36/68 = 1.424, held still 1 + 0.4 x 36/68.
    const out = render({ delayBadge: "+12", delayLevel: "amber", pulse: "true" });
    expect(out).toContain(`<div class="stall-pulse" style="inset: -4px; border-color: ${LATE_COLOR}; --ltmc-pulse-sx: 1.424; --ltmc-pulse-sx-rm: 1.212;"></div>`);
  });

  it("pillPulseStyle: it grows by the same pixels sideways as up and down, animated and held still", () => {
    for (const [w, size, out] of [[60, 28, 4], [43, 28, 3], [120, 28, 5], [60, 32, 2]]) {
      const m = pillPulseStyle(w, size, out).match(/--ltmc-pulse-sx: ([\d.]+); --ltmc-pulse-sx-rm: ([\d.]+);/);
      const W = w + 2 * out, H = size + 2 * out;
      expect(W * (Number(m[1]) - 1)).toBeCloseTo(H * 0.8, 1);
      expect(W * (Number(m[2]) - 1)).toBeCloseTo(H * 0.4, 1);
    }
    expect(pillPulseStyle(28, 28, 4)).toBe("");
    expect(pillPulseStyle(20, 28, 4)).toBe("");
  });

  it("a pill no wider than tall (a heading tag) pulses as the disc", () => {
    const out = render({ labelPlacement: "heading", arrow: "90", delayBadge: "+12", delayLevel: "amber", pulse: "true" });
    expect(out).toContain(`<div class="stall-pulse" style="inset: -4px; border-color: ${LATE_COLOR};"></div>`);
  });

  it("its own keyframes and held-still rule read the scale; the disc's are untouched", () => {
    const styles = MapCardEntityMarker.styles.join("\n");
    expect(styles).toMatch(/\.marker\.pill \.stall-pulse \{\s*border-radius: 999px;\s*animation-name: ltmc-stall-pulse-pill;\s*\}/);
    expect(styles).toMatch(/@keyframes ltmc-stall-pulse-pill \{\s*0% \{ transform: scale\(1\); opacity: 1; \}\s*80% \{ transform: scale\(var\(--ltmc-pulse-sx, 1\.8\), 1\.8\); opacity: 0; \}\s*100% \{ transform: scale\(var\(--ltmc-pulse-sx, 1\.8\), 1\.8\); opacity: 0; \}/);
    expect(styles).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.marker\.pill \.stall-pulse \{\s*animation: none;\s*transform: scale\(var\(--ltmc-pulse-sx-rm, 1\.4\), 1\.4\);/);
    expect(LATENESS_CSS).toContain("80% { transform: scale(1.8); opacity: 0; }");
    expect(LATENESS_CSS).toContain("transform: scale(1.4);");
  });

  it("not stalled, or not late: none", () => {
    expect(render({ delayBadge: "+12", delayLevel: "amber" })).not.toContain("stall-pulse");
    expect(render({ pulse: "true" })).not.toContain("stall-pulse");
  });
});

describe("a pill with its label as a heading tag", () => {
  const tagged = (props) => render({ labelPlacement: "heading", arrow: "90", ...props });

  it("nothing inside: the pill stays `size` wide, unshifted, with no arrow", () => {
    const out = tagged({});
    expect(markerStyle(out)).toContain("height: 28px; width: 28px;");
    expect(markerStyle(out)).not.toContain("left:");
    expect(out).not.toContain("arrow-frame");
  });

  it("the tag outside on the heading's side, placed as on the disc", () => {
    const out = tagged({});
    const g = headingTag("90", 28, "IC240");
    expect(out).toContain(`<div class="heading-tag" style="left: calc(50% + ${g.x}px); top: calc(50% + ${g.y}px);`);
    expect(out).toMatch(/>IC240<\/div>/);
  });

  it("the delay opposite the tag", () => {
    const out = tagged({ delayBadge: "+7", delayLevel: "amber" });
    const g = headingTag(270, 28, "+7", true);
    expect(out).toContain(`<span class="heading-delay" style="left: calc(50% + ${g.x}px); top: calc(50% + ${g.y}px);`);
    expect(out).not.toContain("label-with-badge");
  });
});
