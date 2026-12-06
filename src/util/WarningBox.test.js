import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import L from "leaflet";
import { BOX_CLASS, BOX_GAP_PX, BOX_MIN_HEIGHT_PX, BOX_TOP_PX, PASSED_TEXT, TICK_MS, WarningBox, countdown, warningPublishers,
  warningRows } from "./WarningBox.js";

// 06_MAP_CONTRACT.md D4j `warning_list` (2026-12-03): the countdown box at the top of the map.
const T0 = Date.parse("2027-01-15T08:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const item = (title, inS, extra = {}) => ({ title, kind: "ballistic", sources: "Feed A, Feed B", arrival_at: iso(T0 + inS * 1000), ...extra });
const states = (list, extra = {}) => ({
  "sensor.ballistics": { state: String(list.length), attributes: { friendly_name: "Ballistics", warning_list: list, ...extra } },
  "sensor.other": { state: "1", attributes: { friendly_name: "Other" } },
});

describe("warningRows", () => {
  it("soonest first; a row needs a title and a parseable arrival", () => {
    const rows = warningRows([item("B", 90), item("A", 30), { title: "", arrival_at: iso(T0) }, { title: "C", arrival_at: "soon" },
      { title: "D" }, null, "x", item("E", 30, { kind: 5, sources: null })]);
    expect(rows.map((r) => r.title)).toEqual(["A", "E", "B"]);
    expect(rows[1]).toEqual({ title: "E", kind: "", sources: "", at: T0 + 30000, value: null });
    expect(warningRows("x")).toEqual([]);
  });

  it("D4j as amended 2026-12-06: a `value` in place of an arrival, after the timed rows, in the publisher's order", () => {
    const rows = warningRows([{ title: "Gamma", value: "12" }, item("Timed", 30), { title: "Alpha", value: "3" },
      { title: "Blank", value: "  " }, { title: "Number", value: 5 }, { ...item("Both", 60), value: "9" }]);
    expect(rows.map((r) => [r.title, r.at === null ? r.value : "timed"])).toEqual(
      [["Timed", "timed"], ["Both", "timed"], ["Gamma", "12"], ["Alpha", "3"]]);
    expect(rows[1].value).toBeNull();
    expect(rows[2]).toEqual({ title: "Gamma", kind: "", sources: "", at: null, value: "12" });
  });
});

describe("warningPublishers", () => {
  it("found by attribute shape; named by warning_list_title, else friendly_name", () => {
    expect(warningPublishers(states([item("A", 30)])).map((p) => [p.id, p.name, p.rows.length])).toEqual([["sensor.ballistics", "Ballistics", 1]]);
    expect(warningPublishers(states([], { warning_list_title: "Ballistic missiles" }))[0].name).toBe("Ballistic missiles");
  });

  it("unavailable, unknown or not a list: none", () => {
    const s = states([item("A", 30)]);
    s["sensor.ballistics"].state = "unavailable";
    expect(warningPublishers(s)).toEqual([]);
    s["sensor.ballistics"].state = "unknown";
    expect(warningPublishers(s)).toEqual([]);
    expect(warningPublishers({ x: { state: "1", attributes: { warning_list: "A" } } })).toEqual([]);
    expect(warningPublishers(null)).toEqual([]);
  });
});

describe("countdown", () => {
  it("minutes and seconds, hours when needed, then time passed", () => {
    expect(countdown(T0 + 185000, T0)).toBe("in 3:05");
    expect(countdown(T0 + 500, T0)).toBe("in 0:01");
    expect(countdown(T0 + 3729000, T0)).toBe("in 1:02:09");
    expect(countdown(T0, T0)).toBe(PASSED_TEXT);
    expect(countdown(T0 - 60000, T0)).toBe(PASSED_TEXT);
    expect(PASSED_TEXT).toBe("time passed");
  });
});

describe("the box", () => {
  let el, map, now;
  beforeEach(() => {
    jest.useFakeTimers();
    el = document.createElement("div");
    document.body.appendChild(el);
    map = L.map(el).setView([50, 30], 6);
    now = T0;
  });
  afterEach(() => {
    jest.useRealTimers();
    map.remove();
    el.remove();
  });
  const boxes = () => [...el.querySelectorAll("." + BOX_CLASS)];
  const make = () => new WarningBox(map, { now: () => now });

  it("collapsed at first: its name and count, no rows", () => {
    const w = make();
    w.render({ states: states([item("Missile one", 185), item("Missile two", 400)]) });
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0].textContent).toContain("Ballistics (2)");
    expect(boxes()[0].textContent).not.toContain("Missile two");
    expect(boxes()[0].getAttribute("aria-expanded")).toBe("false");
  });

  it("opens on hover and closes when the pointer leaves", () => {
    const w = make();
    w.render({ states: states([item("Missile two", 185)]) });
    boxes()[0].dispatchEvent(new Event("mouseenter"));
    expect(boxes()[0].textContent).toContain("Missile two in 3:05");
    boxes()[0].dispatchEvent(new Event("mouseleave"));
    expect(boxes()[0].textContent).not.toContain("Missile two");
  });

  it("a click keeps it open past the pointer leaving; a second click closes it", () => {
    const w = make();
    w.render({ states: states([item("Missile two", 185)]) });
    const b = boxes()[0];
    b.dispatchEvent(new Event("mouseenter"));
    b.click();
    b.dispatchEvent(new Event("mouseleave"));
    expect(w.isOpen("sensor.ballistics")).toBe(true);
    b.click();
    expect(w.isOpen("sensor.ballistics")).toBe(false);
  });

  it("an open box counts down every second, then reads time passed", () => {
    const w = make();
    w.render({ states: states([item("Missile two", 2)]) });
    boxes()[0].click();
    expect(boxes()[0].textContent).toContain("in 0:02");
    now += 1000; jest.advanceTimersByTime(TICK_MS);
    expect(boxes()[0].textContent).toContain("in 0:01");
    now += 1500; jest.advanceTimersByTime(TICK_MS);
    expect(boxes()[0].textContent).toContain(PASSED_TEXT);
  });

  it("an empty list or no publisher: no box; it comes and goes with the list", () => {
    const w = make();
    w.render({ states: states([]) });
    expect(boxes()).toHaveLength(0);
    w.render({ states: states([item("Missile two", 60)]) });
    expect(boxes()).toHaveLength(1);
    w.render({ states: {} });
    expect(boxes()).toHaveLength(0);
  });

  it("a value row shows its value, escaped, and never a countdown", () => {
    const w = make();
    w.render({ states: states([{ title: "Gamma", value: "12" }, { title: "Delta", value: "<i>3</i>" }], { warning_list_title: "Reached" }) });
    expect(boxes()[0].textContent).toContain("Reached (2)");
    boxes()[0].click();
    expect(boxes()[0].textContent).toContain("Gamma 12");
    expect(boxes()[0].textContent).toContain("Delta <i>3</i>");
    expect(boxes()[0].querySelector("i")).toBeNull();
    expect(boxes()[0].textContent).not.toContain(PASSED_TEXT);
  });

  it("two boxes stack by their drawn height: an opened box is never covered by the next", () => {
    const w = make();
    const two = { ...states([item("Missile two", 60)]),
      "sensor.reached": { state: "1", attributes: { warning_list_title: "Reached", warning_list: [{ title: "Gamma", value: "2" }] } } };
    w.render({ states: two });
    const [first, second] = boxes();
    expect(first.dataset.publisher).toBe("sensor.ballistics");
    expect(first.style.top).toBe(`${BOX_TOP_PX}px`);
    expect(second.style.top).toBe(`${BOX_TOP_PX + BOX_MIN_HEIGHT_PX + BOX_GAP_PX}px`);
    Object.defineProperty(first, "offsetHeight", { configurable: true, get: () => 120 });
    first.click();
    expect(second.style.top).toBe(`${BOX_TOP_PX + 120 + BOX_GAP_PX}px`);
  });

  it("text from the entity is escaped", () => {
    const w = make();
    w.render({ states: states([item("<img src=x onerror=alert(1)>", 60)], { warning_list_title: "<b>x</b>" }) });
    boxes()[0].click();
    expect(boxes()[0].querySelector("img")).toBeNull();
    expect(boxes()[0].textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("a click on the box never reaches the map; dispose takes it away and stops the clock", () => {
    const w = make();
    const clicked = jest.fn();
    map.on("click", clicked);
    w.render({ states: states([item("Missile two", 60)]) });
    boxes()[0].click();
    expect(clicked).not.toHaveBeenCalled();
    w.dispose();
    expect(boxes()).toHaveLength(0);
    expect(jest.getTimerCount()).toBe(0);
  });
});
