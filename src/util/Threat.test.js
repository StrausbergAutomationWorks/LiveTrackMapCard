import { describe, expect, it } from "@jest/globals";
import { MARKER_STATES, THREAT_LAYER, arrowAttributeFor, threatLook } from "./Threat.js";

// 06_MAP_CONTRACT.md D4a-state, D2 `course_source`, D10 `air_warfare` (2026-12-03).
const NONE = { state: "", "no-course": "", "course-presumed": "", "picture-arrow": "" };

describe("threatLook", () => {
  it("nothing for an ordinary entity, picture or not", () => {
    expect(threatLook({}, true)).toEqual(NONE);
    expect(threatLook({ map_layer: "air", course_deg: 90 }, true)).toEqual(NONE);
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

  it("course_source presumed, exactly", () => {
    expect(threatLook({ course_source: "presumed" }, true)["course-presumed"]).toBe("true");
    for (const v of ["reported", "Presumed", true, ""]) expect(threatLook({ course_source: v }, true)["course-presumed"]).toBe("");
  });

  it("the arrow: a picture on the air_warfare layer, with a course, not down", () => {
    expect(THREAT_LAYER).toBe("air_warfare");
    const t = { map_layer: "air_warfare" };
    expect(threatLook(t, true)["picture-arrow"]).toBe("true");
    expect(threatLook({ ...t, marker_state: "lost" }, true)["picture-arrow"]).toBe("true");
    expect(threatLook(t, false)["picture-arrow"]).toBe("");
    expect(threatLook({ map_layer: "air" }, true)["picture-arrow"]).toBe("");
    expect(threatLook({ ...t, course_unknown: true }, true)["picture-arrow"]).toBe("");
    expect(threatLook({ ...t, marker_state: "eliminated" }, true)["picture-arrow"]).toBe("");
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
