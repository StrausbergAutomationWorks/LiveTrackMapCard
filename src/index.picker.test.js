/**
 * @jest-environment jsdom
 */
/* global require */
import { describe, expect, it, jest, beforeEach } from "@jest/globals";

// Backlog 214: index.js pushed to window.customCards without creating it, so
// when no other card had created the list the push threw AFTER the elements
// were defined, and the card was missing from the card picker.

jest.mock("./components/MapCard.js", () => ({ __esModule: true, default: class extends globalThis.HTMLElement {} }));
jest.mock("./components/MapCardEntityMarker.js", () => ({ __esModule: true, default: class extends globalThis.HTMLElement {} }));
// ⚠ Rendering a LitElement under babel-jest fails inside lit-html ("_k is not
// defined", measured 2026-11-15, backlog 345): the filter card's logic is
// tested in util/GroupFilter.test.js and its rendering on the look page.
jest.mock("./components/GroupFilterCard.js", () => ({ __esModule: true, default: class extends globalThis.HTMLElement {} }));
jest.mock("./models/Entity.js", () => ({ __esModule: true, MARKER_TAG: "ltmc-test-marker" }));

const load = () => jest.isolateModules(() => { require("./index.js"); });

beforeEach(() => { delete window.customCards; jest.spyOn(console, "info").mockImplementation(() => {}); });

describe("card picker registration", () => {
  it("creates the list when nothing has, and registers the card in it", () => {
    expect(window.customCards).toBeUndefined();
    expect(load).not.toThrow();
    expect(Array.isArray(window.customCards)).toBe(true);
    expect(window.customCards.map((c) => c.type)).toEqual(["live-track-map-card", "live-track-map-filter-card"]);
  });

  it("defines the filter card's element (backlog 345)", () => {
    load();
    expect(customElements.get("live-track-map-filter-card")).toBeDefined();
  });

  it("keeps the cards another card registered first", () => {
    window.customCards = [{ type: "someone-elses-card" }];
    load();
    expect(window.customCards.map((c) => c.type)).toEqual(["someone-elses-card", "live-track-map-card", "live-track-map-filter-card"]);
  });

  it("registers the Live Track dashboard once, for Add dashboard (backlog 413)", () => {
    delete window.customStrategies;
    load();
    expect(customElements.get("ll-strategy-dashboard-live-track")).toBeDefined();
    expect((window.customStrategies ?? []).length).toBeLessThanOrEqual(1);
  });
});
