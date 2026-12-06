import { describe, expect, it, jest } from "@jest/globals";

jest.mock("lit", () => {
  const join = (v) => (Array.isArray(v) ? v.join("") : String(v ?? ""));
  const tpl = (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? join(values[i]) : ""), "");
  return { LitElement: class {}, html: tpl, svg: tpl, css: tpl, unsafeCSS: (s) => s };
});

import MapCardEntityMarker from "./MapCardEntityMarker.js";
import { isPlain } from "../markers/CanvasMarkerLayer.js";
import { HOLLOW_CASING, HOLLOW_LINE, LOST_BADGE_MIN, LOST_BADGE_SCALE, THREAT_CASING, THREAT_INK } from "../util/Threat.js";

// 06_MAP_CONTRACT.md D4a-state and D2 `course_source` (2026-12-03; decided 18:00: the hollow arrow for a presumed course,
// a bigger lost badge, a lost picture not faded by the card): what is drawn over a threat's picture.
const render = (props) => {
  const m = new MapCardEntityMarker();
  Object.assign(m, { size: 60, title: "", prefix: "", suffix: "", label: "", color: "transparent", ringColor: "",
    ringWidth: "", innerRingColor: "", innerRingWidth: "", labelColor: "", labelOutline: "", shape: "", symbol: "",
    labelPlacement: "", symbolColor: "", symbolOutline: "", rotationTransition: "3", arrow: "", arrowColor: "",
    arrowOutline: "", delayBadge: "", delayLevel: "", pulse: "", picture: "/t/drone_piston.svg", rotation: "45",
    groundShadow: "2000", markerState: "", noCourse: "", pictureArrow: "", ...props });
  return m.render();
};
const overlay = (out) => (out.match(/<div class="threat-overlay"[\s\S]*$/) || [""])[0];
const markerStyle = (out) => (out.match(/<div\s+class="marker picture[^"]*"\s+style="([^"]*)"/) || [])[1] || "";

describe("an ordinary picture marker is drawn exactly as before", () => {
  it("no overlay, no fading", () => {
    const out = render({});
    expect(out).not.toContain("threat-overlay");
    expect(markerStyle(out)).not.toContain("opacity:");
    expect(render({ picture: "", markerState: "lost", noCourse: "true" })).not.toContain("threat-overlay");
  });
});

describe("the presumed course's arrow outside the disc", () => {
  it("drawn with picture-arrow and an angle, turned by it", () => {
    const out = overlay(render({ pictureArrow: "true", arrow: "135" }));
    expect(out).toContain("threat-arrow");
    expect(out).toMatch(/class="arrow-frame" style="[^"]*rotate\(135deg\)/);
  });

  it("hollow: outline only, the ink over a white casing, never faded or filled", () => {
    const out = overlay(render({ pictureArrow: "true", arrow: "135" }));
    const paths = [...out.matchAll(/<path d="M5[^>]*>/g)].map((m) => m[0]);
    expect(paths).toHaveLength(2);
    for (const p of paths) expect(p).toContain('fill="none"');
    expect(paths[0]).toContain(`stroke="${THREAT_CASING}" stroke-width="${HOLLOW_CASING}"`);
    expect(paths[1]).toContain(`stroke="${THREAT_INK}" stroke-width="${HOLLOW_LINE}"`);
    expect(HOLLOW_CASING).toBeGreaterThan(HOLLOW_LINE);
    expect(out).not.toMatch(/arrow-frame" style="[^"]*opacity/);
    expect(out).not.toContain("stroke-dasharray");
  });

  it("none without an angle, or without picture-arrow", () => {
    expect(render({ pictureArrow: "true", arrow: "" })).not.toContain("threat-arrow");
    expect(render({ arrow: "135" })).not.toContain("threat-arrow");
  });

  // lit binds only attribute VALUES, text and child content: a binding that adds an attribute (inside the tag,
  // outside any quotes) renders nothing in the built card. The string mock above cannot see that, so every overlay
  // template is checked for it directly (found on the look page 2026-12-03: a presumed dash was missing).
  it("every binding in the overlay is an attribute value or content", () => {
    const seen = [];
    const lit = jest.requireMock("lit");
    const orig = lit.html;
    lit.html = (strings, ...values) => { seen.push(strings); return orig(strings, ...values); };
    try {
      for (const state of ["lost", "eliminated"]) {
        const m = new MapCardEntityMarker();
        Object.assign(m, { size: 60, picture: "/p.svg", arrow: "135", rotationTransition: "3", pictureArrow: "true",
          noCourse: "true", markerState: state });
        m._threatOverlay();
      }
    } finally { lit.html = orig; }
    expect(seen.length).toBeGreaterThanOrEqual(5);
    for (const strings of seen) {
      let inTag = false, quote = null;
      strings.forEach((s, i) => {
        for (const ch of s) {
          if (quote) { if (ch === quote) quote = null; }
          else if (inTag) { if (ch === '"' || ch === "'") quote = ch; else if (ch === ">") inTag = false; }
          else if (ch === "<") inTag = true;
        }
        if (i < strings.length - 1) expect({ binding: i, inTag, quote }).not.toEqual({ binding: i, inTag: true, quote: null });
      });
    }
  });
});

describe("the states", () => {
  it("eliminated: an X", () => {
    const out = overlay(render({ markerState: "eliminated" }));
    expect(out).toContain("threat-x");
    expect(out).not.toContain("threat-lost");
  });

  it("lost: the badge; the picture NOT faded by the card (the emitter sends a faded picture), its shadow kept", () => {
    const out = render({ markerState: "lost" });
    expect(markerStyle(out)).not.toContain("opacity:");
    expect(markerStyle(out)).toContain("drop-shadow");
    expect(overlay(out)).toContain("threat-lost");
  });

  it("the lost badge: three-fifths of the marker across, at least 18 px, over the upper-right corner", () => {
    expect(LOST_BADGE_SCALE).toBe(0.6);
    expect(LOST_BADGE_MIN).toBe(18);
    // 60 px: 36 across, 11 px out (round(36 x 0.3)); 24 px: 18 (the floor), 5 px out.
    expect(overlay(render({ markerState: "lost" }))).toMatch(/class="threat-lost" width="36" height="36"[^>]*style="right: -11px; top: -11px;"/);
    expect(overlay(render({ markerState: "lost", size: 24 }))).toMatch(/class="threat-lost" width="18" height="18"[^>]*style="right: -5px; top: -5px;"/);
  });

  it("no course: a ? at the centre", () => {
    const out = overlay(render({ noCourse: "true" }));
    expect(out).toContain("threat-q");
    expect(out).toContain(">?</text>");
    // round(60 x 0.48) = 29 px across, centred: (60 - 29) / 2.
    expect(out).toMatch(/class="threat-q"[^>]*style="left: 15.5px; top: 15.5px;"/);
  });

  it("other values draw nothing", () => {
    expect(render({ markerState: "hit_target", noCourse: "yes", pictureArrow: "1", arrow: "90" })).not.toContain("threat-overlay");
  });
});

describe("the canvas", () => {
  const plain = { picture: "/t/drone_piston.svg", color: "transparent" };
  it("a picture with none of these stays on it; any one sends it to the DOM", () => {
    expect(isPlain(plain)).toBe(true);
    expect(isPlain({ ...plain, state: "lost" })).toBe(false);
    expect(isPlain({ ...plain, state: "eliminated" })).toBe(false);
    expect(isPlain({ ...plain, "no-course": "true" })).toBe(false);
    expect(isPlain({ ...plain, "picture-arrow": "true" })).toBe(false);
    // D4k (2026-12-06): a fade is set on the DOM marker
    expect(isPlain({ ...plain, fade: "true" })).toBe(false);
    expect(isPlain({ ...plain, fade: "" })).toBe(isPlain(plain));
    expect(isPlain({ ...plain, state: "", "no-course": "", "picture-arrow": "" })).toBe(true);
  });
});
