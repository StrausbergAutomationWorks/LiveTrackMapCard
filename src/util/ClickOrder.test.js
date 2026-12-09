import { describe, expect, it, jest } from "@jest/globals";
import { answerOver } from "./ClickOrder.js";

// 06_MAP_CONTRACT_OVERLAYS.md D12 as amended 2026-12-09 (D19 rule 4 with it): a canvas marker under the pointer
// answers a shape's click first, then a dot; when either does, the shape stays shut.

const E = { layerPoint: { x: 1, y: 2 }, containerPoint: { x: 3, y: 4 } };

describe("answerOver", () => {
  it("a canvas marker under the pointer answers; the dots are not asked", () => {
    const markerAt = jest.fn(() => true);
    const points = { openAt: jest.fn(() => true) };
    expect(answerOver("map", E, points, markerAt)).toBe(true);
    expect(markerAt).toHaveBeenCalledWith("map", E.layerPoint);
    expect(points.openAt).not.toHaveBeenCalled();
  });

  it("no marker: a dot under the pointer answers, asked at the container point", () => {
    const points = { openAt: jest.fn(() => true) };
    expect(answerOver("map", E, points, () => false)).toBe(true);
    expect(points.openAt).toHaveBeenCalledWith(E.containerPoint);
  });

  it("neither: the shape answers", () => {
    expect(answerOver("map", E, { openAt: () => false }, () => false)).toBe(false);
    expect(answerOver("map", E, { openAt: () => undefined }, () => false)).toBe(false);
  });

  it("no point service, or no event: nothing breaks, the shape answers", () => {
    expect(answerOver("map", E, null, () => false)).toBe(false);
    expect(answerOver("map", E, {}, () => false)).toBe(false);
    const markerAt = jest.fn(() => false);
    expect(answerOver("map", null, { openAt: (cp) => cp !== undefined }, markerAt)).toBe(false);
    expect(markerAt).toHaveBeenCalledWith("map", undefined);
  });
});
