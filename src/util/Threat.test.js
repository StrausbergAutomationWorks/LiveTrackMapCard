import { describe, expect, it } from "@jest/globals";
import { MARKER_STATES, THREAT_LAYER, arrowAttributeFor, threatLook } from "./Threat.js";

// 06_MAP_CONTRACT.md D4a-state, D2 `course_source`, D10 `air_warfare` (2026-12-03; decided 18:00: an arrow only for a
// presumed course, the picture turning to a reported one).
const NONE = { state: "", "no-course": "", "picture-arrow": "", fade: "" };

describe("threatLook", () => {
  it("nothing for an ordinary entity, picture or not", () => {
    expect(threatLook({}, true)).toEqual(NONE);
    expect(threatLook({ map_layer: "air", course_deg: 90, course_source: "presumed" }, true)).toEqual(NONE);
    expect(threatLook(null, false)).toEqual(NONE);
    expect(threatLook(undefined, true)).toEqual(NONE);
  });

  it("the two states, exactly; anything else is none", () => {
    expect(MARKER_STATES).toEqual(["eliminated", "lost"]);
    expect(threatLook({ marker_state: "eliminated" }, true).state).toBe("eliminated");
    expect(threatLook({ marker_state: "lost" }, true).state).toBe("lost");
    for (const v of ["Lost", " lost", "hit_target", "active", true, 1, null, ""]) {
      expect(threatLook({ marker_state: v }, true).state).toBe("");
    }
  });

  it("course_unknown only as a JSON true", () => {
    expect(threatLook({ course_unknown: true }, true)["no-course"]).toBe("true");
    for (const v of ["true", 1, "yes", false, null]) expect(threatLook({ course_unknown: v }, true)["no-course"]).toBe("");
  });

  it("the arrow: a picture on the air_warfare layer with a PRESUMED course, not down", () => {
    expect(THREAT_LAYER).toBe("air_warfare");
    const t = { map_layer: "air_warfare", course_source: "presumed" };
    expect(threatLook(t, true)["picture-arrow"]).toBe("true");
    expect(threatLook({ ...t, marker_state: "lost" }, true)["picture-arrow"]).toBe("true");
    expect(threatLook(t, false)["picture-arrow"]).toBe("");
    expect(threatLook({ ...t, map_layer: "air" }, true)["picture-arrow"]).toBe("");
    expect(threatLook({ ...t, course_unknown: true }, true)["picture-arrow"]).toBe("");
    expect(threatLook({ ...t, marker_state: "eliminated" }, true)["picture-arrow"]).toBe("");
  });

  it("a reported course, or any other course_source, has no arrow: the picture turns to it", () => {
    for (const v of ["reported", "Presumed", "derived", true, "", undefined]) {
      expect(threatLook({ map_layer: "air_warfare", course_source: v }, true)["picture-arrow"]).toBe("");
    }
  });
});

describe("fade (D4k, 2026-12-06)", () => {
  it("a valid marker_fade keeps the marker in the DOM; anything else does not", () => {
    const f = { from: "2027-01-15T08:05:00Z", until: "2027-01-15T09:00:00Z", min: 0.2 };
    expect(threatLook({ marker_fade: f }, true).fade).toBe("true");
    expect(threatLook({ marker_fade: f }, false).fade).toBe("true");
    for (const v of [null, "x", { ...f, min: 2 }, { ...f, until: "2027-01-15T08:00:00Z" }, { from: f.from }]) {
      expect(threatLook({ marker_fade: v }, true).fade).toBe("");
    }
  });
});

describe("arrowAttributeFor", () => {
  it("the dashboard's wins; a threat's course_deg; else none", () => {
    expect(arrowAttributeFor("heading_deg", { map_layer: "air_warfare" })).toBe("heading_deg");
    expect(arrowAttributeFor(null, { map_layer: "air_warfare" })).toBe("course_deg");
    expect(arrowAttributeFor(undefined, { map_layer: "air" })).toBeNull();
    expect(arrowAttributeFor("", null)).toBeNull();
  });
});
